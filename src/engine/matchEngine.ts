// Match engine v2.
//
// ONE state machine drives every match:
//   * simulateMatch()  — quick sim: initialise, then step every ball with AI making all decisions.
//   * initLiveMatch() / stepLiveBall() — the interactive Match Center: the same step function, but when
//     the user's team is bowling the engine pauses for bowler selection, and when batting for the next batter.
// Because both paths share the step function, a quick sim and a live sim with the same seed are IDENTICAL.
//
// Per-ball physics lives in ballModel.ts, pitch/weather in conditions.ts, rain rules in dls.ts,
// AI captaincy in matchAI.ts, ratings/report in matchReport.ts.

import {rhythm} from './individuality'
import {
  BallEvent,
  BatterInnings,
  BowlerSpell,
  DlsSummary,
  FieldPreset,
  InningsScorecard,
  MatchApproach,
  MatchConditions,
  MatchResult,
  Partnership,
  Player,
  RainInterruption,
  Team,
  Venue,
  Fixture,
} from './types';
import { SeededRNG } from './rng';
import { formatOvers, getBattingRating, getBowlingRating, isBowlerOption, isSpinStyle, validateXI } from './playerUtils';
import { autoPickPlayingXI, prepareTeamForMatch } from '../data/dbLoader';
export { prepareTeamForMatch };
import { decideTossAI, generateConditions, liveConditions } from './conditions';
import { BallEnv, BowlNorm, BowlerPlan, STAT_MODEL, buildCommentary, computeBowlNorm, phaseOf, simulateDelivery } from './ballModel';
import {
  BowlerCounter,
  aiNextBatter,
  chooseBowlerForOver,
  chooseFieldPresetAI,
  pickSuperOverBatters,
  pickSuperOverBowler,
  planImpact,
} from './matchAI';
import { resourcePct, revisedTarget, team1Resources, winProbabilityBatFirst } from './dls';
import { buildMatchReport, computeAwardsAndRatings } from './matchReport';

export { STAT_MODEL, chooseBowlerForOver };
export type { BowlerCounter };

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Conditions + toss, drawn before anyone decides to bat or bowl (so the UI can show the pitch report first). */
export interface MatchSetup {
  conditions: MatchConditions;
  tossWinnerId: string;
  /** RNG state after the setup draws; the match continues from here. */
  rngState: number;
}

export interface MatchInput {
  matchId: string;
  seasonNumber: number;
  stage: MatchResult['stage'];
  homeTeam: Team;
  awayTeam: Team;
  venue: Venue;
  players: Record<string, Player>;
  rng: SeededRNG;
  /** Matches already played at this venue this season (the strip wears through a season). */
  venueMatchesPlayed?: number;
  /** Toss winner's decision, when a human made it. Otherwise the AI captain decides. */
  tossDecision?: 'BAT' | 'BOWL';
  /** Output of prepareMatch(), if the caller already showed the pitch report / toss. */
  setup?: MatchSetup;
}

export interface LiveInningsState {
  inningsNum: 1 | 2 | 3 | 4; // 3 & 4 are super-over innings
  battingTeamId: string;
  bowlingTeamId: string;
  entrySlots?: Record<string,number>;
  batOrderIds: string[];
  bowlXIIds: string[];
  strikerId: string;
  nonStrikerId: string;
  nextBatterIdx: number;
  currentBowlerId: string;
  lastBowlerId: string | null;
  bowlerStats: Record<string, { balls: number; runs: number; wickets: number; maidens: number; wides: number; noBalls: number }>;
  batterStats: Record<string, BatterInnings>;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  ballsSinceLastWicket: number;
  over: number;
  ballInOver: number;
  overRuns: number;
  overWickets: number;
  extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
  partnerships: Partnership[];
  currentPartnership: Partnership;
  fallOfWickets: InningsScorecard['fallOfWickets'];
  overSummaries: InningsScorecard['overSummaries'];
  currentOverBalls: string[];
  freeHitNext: boolean;
  drsReviewsLeft: number;
  dewActive: boolean;
  targetRuns?: number;
  impactPlayerUsedId?: string;
  impactPlayerReplacedId?: string;
  completed: boolean;
  // ---- v2 ----
  /** Overs this innings is currently scheduled for (rain can shorten it). */
  scheduledOvers: number;
  /** Field setting in force. */
  fieldPreset: FieldPreset;
  /** Fielding-side reviews remaining (for wrongly-given not-outs). */
  fieldReviewsLeft: number;
  /** Consecutive scoreless legal balls. */
  dotStreak: number;
  dewPeak: number;
  maxWickets: number;
  isSuperOver: boolean;
  soRound?: number;
  /** Players replaced by an impact sub: they take no further part. */
  subbedOutIds: string[];
  /** Bowler currently on consecutive wickets (hat-trick tracking). */
  hatTrick: { bowlerId: string; count: number } | null;
  orders?:import('./ballModel').BowlingOrders;
  nextIn?:string;
  bowlerPlan?: BowlerPlan;
  timeoutsLeft?: number;
  timeoutOversLeft?: number;
}

export interface LiveMatchState {
  nominatedSubs?:Record<string,string[]>;
  matchId: string;
  seasonNumber: number;
  stage: MatchResult['stage'];
  homeTeamId: string;
  awayTeamId: string;
  venueId: string;
  tossWinnerId: string;
  tossDecision: 'BAT' | 'BOWL';
  totalOvers: number;
  dewExpected: boolean;
  currentInnings: 1 | 2;
  innings1: LiveInningsState;
  innings2: LiveInningsState | null;
  balls: BallEvent[];
  awaitingBowlerSelection: boolean;
  awaitingBatterSelection?: boolean;
  dismissedBatterId?: string;
  userImpactSub?: { subId: string; replacedId: string };
  liveBattingApproach: MatchApproach | null;
  liveFieldPreset: string | null;
  batterIntents?: Record<string, MatchApproach>;
  rngState: number;
  finishedResult: MatchResult | null;
  // ---- v2 ----
  conditions: MatchConditions;
  tossNote: string;
  /** Expected score of a full fresh innings here (for win probability). */
  expectedFull: number;
  /** League-average bowler matchup values, so stat matchups centre on 1. */
  bowlNorm: BowlNorm;
  interruptions: RainInterruption[];
  rainApplied: boolean;
  /** Set if innings 1 was shortened mid-way (for resource accounting). */
  team1Cut?: { fromOvers: number; toOvers: number; oversBowled: number; wickets: number };
  /** Team 1's resource percentage, set when innings 2 starts. */
  r1?: number;
  dls?: DlsSummary;
  /** Impact substitutions made so far, by team id. */
  impact: Record<string, { subId: string; replacedId: string }>;
  /** Transient: the super-over innings being played. */
  superOverInn?: LiveInningsState | null;
  superOverText: string[];
  superOverRounds: number;
}

interface Ctx {
  teams: Record<string, Team>;
  players: Record<string, Player>;
  venue: Venue;
  userTeamId: string;
}

// ---------------------------------------------------------------------------
// Setup helpers
// ---------------------------------------------------------------------------

/** How many matches (this season) have already been played at the venue. */
export function venueMatchesPlayed(fixtures: Fixture[], venueId: string): number {
  let n = 0;
  for (const f of fixtures) if (f.played && f.venueId === venueId) n++;
  return n;
}

function resolveTeamXIForToss(
  team: Team,
  isBattingFirst: boolean,
  players: Record<string, Player>
): { xiIds: string[]; impactIds: string[] } {
  const preferredXI = isBattingFirst ? team.batFirstXIIds : team.bowlFirstXIIds;
  const preferredImpact = isBattingFirst ? team.batFirstImpactIds : team.bowlFirstImpactIds;

  let xiIds = preferredXI && preferredXI.length > 0 ? preferredXI : team.playingXIIds;
  let impactIds = preferredImpact && preferredImpact.length > 0 ? preferredImpact : team.impactPlayerIds;

  const errors = validateXI(team, players, xiIds);
  if (errors.length > 0) {
    if (!team.isUserControlled) {
      // An AI club must never stop a match: take the best legal XI we can build. If rules still cannot be
      // met (e.g. no fit keeper at all) the engine's emergency keeper handles it.
      const auto = autoPickPlayingXI(team, players);
      xiIds = auto.playingXIIds;
      impactIds = auto.impactPlayerIds;
    } else {
      throw new Error(`Invalid Playing XI for ${team.name}: ${errors.join(' ')}`);
    }
  }
  return { xiIds, impactIds };
}

/** Draw the conditions and the toss. Call before initLiveMatch() to show a pitch report and let a human choose. */
export function prepareMatch(input: Pick<MatchInput, 'stage' | 'homeTeam' | 'awayTeam' | 'venue' | 'rng' | 'venueMatchesPlayed'>): MatchSetup {
  const { stage, homeTeam, awayTeam, venue, rng } = input;
  const conditions = generateConditions(venue, rng, {
    venueMatchesPlayed: input.venueMatchesPlayed ?? 0,
    allowAbandon: stage === 'LEAGUE',
    preparation:homeTeam.homeVenueId===venue.id?homeTeam.policy?.pitch:undefined,
  });
  const tossWinnerId = rng.chance(0.5) ? homeTeam.id : awayTeam.id;
  return { conditions, tossWinnerId, rngState: rng.getState() };
}

function teamStrengths(team: Team, players: Record<string, Player>): { bowling: number; batting: number } {
  const xi = team.playingXIIds.map((id) => players[id]).filter(Boolean);
  const bowl = xi.filter(isBowlerOption).map(getBowlingRating).sort((a, b) => b - a).slice(0, 5);
  const bat = xi.map(getBattingRating).sort((a, b) => b - a).slice(0, 7);
  const avg = (a: number[]): number => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 60);
  return { bowling: avg(bowl), batting: avg(bat) };
}

function captainLeadership(team: Team, players: Record<string, Player>): number {
  const c = team.captainId ? players[team.captainId] : undefined;
  return c ? c.mental.leadership : 60;
}

function keeperOf(team: Team, xi: Player[]): Player {
  const byId = team.wicketkeeperId ? xi.find((p) => p.id === team.wicketkeeperId) : undefined;
  if (byId) return byId;
  const recognised = xi.find((p) => p.role === 'WICKETKEEPER');
  if (recognised) return recognised;
  // Emergency keeper: the XI player with the best gloves.
  return [...xi].sort((a, b) => b.fielding.wicketkeeping - a.fielding.wicketkeeping)[0] ?? xi[0];
}

// ---------------------------------------------------------------------------
// Innings construction
// ---------------------------------------------------------------------------

type ImpactRec = { subId: string; replacedId: string };

function applyImpactToIds(ids: string[], rec?: ImpactRec): string[] {
  if (!rec) return [...ids];
  const out = [...ids];
  const idx = out.indexOf(rec.replacedId);
  if (out.includes(rec.subId)) return out;
  if (idx >= 0) out[idx] = rec.subId;
  else out[out.length - 1] = rec.subId;
  return out;
}

function newBatterStat(id: string): BatterInnings {
  return { playerId: id, runs: 0, balls: 0, fours: 0, sixes: 0, isOut: false, dismissalText: 'not out', strikeRate: 0 };
}

// In a shortened game only the remainder can bowl an extra over.
export function remainingQuota(inn:LiveInningsState,id:string){
  const base=Math.floor(inn.scheduledOvers/5)*6
  const used=inn.bowlerStats[id]?.balls??0
  const extended=Object.values(inn.bowlerStats).filter(s=>s.balls>base).length
  const extra=used>base||extended<inn.scheduledOvers%5
  return Math.max(0,base+(extra?6:0)-used)
}

function counters(inn: LiveInningsState, players: Record<string, Player>): BowlerCounter[] {
  return Object.entries(inn.bowlerStats)
    .filter(([pid]) => players[pid] && !inn.subbedOutIds.includes(pid))
    .map(([pid, st]) => ({ player: players[pid], ...st }));
}

/** Choose the next bowler, never throwing: if everyone is capped (rain cut the quota) fall back to the least-bowled. */
function pickBowler(
  inn: LiveInningsState,
  over: number,
  bowlingTeam: Team,
  striker: Player,
  players: Record<string, Player>,
  conds: MatchConditions,
  rng: SeededRNG
): string {
  const all=counters(inn,players)
  const eligible=all.filter(b=>remainingQuota(inn,b.player.id)>0)
  const cs=eligible.length?eligible:all
  const cap = Math.ceil(inn.scheduledOvers / 5);
  const cond = liveConditions(conds, inn.inningsNum > 2 ? 2 : inn.inningsNum, over);
  try {
    return chooseBowlerForOver(over, inn.scheduledOvers, bowlingTeam, cs, inn.lastBowlerId, striker, cap, rng, cond).player.id;
  } catch {
    const sorted = [...cs].sort((a, b) => a.balls - b.balls);
    return (sorted.find((b) => b.player.id !== inn.lastBowlerId) ?? sorted[0]).player.id;
  }
}

function createLiveInnings(a: {
  inningsNum: 1 | 2;
  battingTeam: Team;
  bowlingTeam: Team;
  players: Record<string, Player>;
  scheduledOvers: number;
  targetRuns?: number;
  impact: Record<string, ImpactRec>;
  conditions: MatchConditions;
  rng: SeededRNG;
}): LiveInningsState {
  const { inningsNum, battingTeam, bowlingTeam, players, scheduledOvers, targetRuns, impact, conditions, rng } = a;
  const batPlan = resolveTeamXIForToss(battingTeam, inningsNum === 1, players);
  const bowlPlan = resolveTeamXIForToss(bowlingTeam, inningsNum === 2, players);

  const batOrderIds = applyImpactToIds(batPlan.xiIds, impact[battingTeam.id]).filter((id) => players[id]);
  const bowlXIIds = applyImpactToIds(bowlPlan.xiIds, impact[bowlingTeam.id]).filter((id) => players[id]);
  const bowlXI = bowlXIIds.map((id) => players[id]);

  const sortedBowlers = [...bowlXI].filter(isBowlerOption).sort((x, y) => getBowlingRating(y) - getBowlingRating(x));
  const bowlerStats: LiveInningsState['bowlerStats'] = {};
  for (const p of sortedBowlers) bowlerStats[p.id] = { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 };

  const batterStats: Record<string, BatterInnings> = {};
  for (const id of batOrderIds) batterStats[id] = newBatterStat(id);

  const inn: LiveInningsState = {
    inningsNum,
    battingTeamId: battingTeam.id,
    bowlingTeamId: bowlingTeam.id,
    batOrderIds,
    bowlXIIds,
    strikerId: batOrderIds[0],
    nonStrikerId: batOrderIds[1],
    nextBatterIdx: 2,
    currentBowlerId: sortedBowlers[0].id,
    lastBowlerId: null,
    bowlerStats,
    batterStats,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    ballsSinceLastWicket: 12,
    over: 0,
    ballInOver: 0,
    overRuns: 0,
    overWickets: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    partnerships: [],
    currentPartnership: { batter1Id: batOrderIds[0], batter2Id: batOrderIds[1], runs: 0, balls: 0, wicketNumber: 1 },
    fallOfWickets: [],
    overSummaries: [],
    currentOverBalls: [],
    freeHitNext: false,
    drsReviewsLeft: 2,
    dewActive: false,
    targetRuns,
    completed: false,
    scheduledOvers,
    fieldPreset: 'BALANCED',
    fieldReviewsLeft: 2,
    dotStreak: 0,
    dewPeak: 0,
    maxWickets: 10,
    isSuperOver: false,
    subbedOutIds: [],
    hatTrick: null,
  };
  const imp = impact[battingTeam.id] ?? impact[bowlingTeam.id];
  if (imp) {
    inn.impactPlayerUsedId = imp.subId;
    inn.impactPlayerReplacedId = imp.replacedId;
  }
  // Opening bowler, chosen like any other over.
  inn.currentBowlerId = pickBowler(inn, 0, bowlingTeam, players[inn.strikerId], players, conditions, rng);
  return inn;
}

/** Replace a player by an impact sub in an innings that is already under way. Returns false if not possible right now. */
function applyImpactSwap(
  inn: LiveInningsState,
  teamId: string,
  subId: string,
  replacedId: string,
  players?: Record<string, Player>
): boolean {
  const xi=inn.battingTeamId===teamId?inn.batOrderIds:inn.bowlXIIds
  if(!xi.includes(replacedId)||xi.includes(subId))return false
  if(players){
    const sub=players[subId]
    if(!sub||sub.injury||sub.absence||sub.contract.teamId!==teamId)return false
    if(sub.isOverseas&&xi.filter(id=>players[id]?.isOverseas).length>=4)return false
    if(inn.bowlingTeamId===teamId&&replacedId===inn.currentBowlerId&&!isBowlerOption(sub))return false
  }
  if (inn.battingTeamId === teamId) {
    if (replacedId === inn.strikerId || replacedId === inn.nonStrikerId) return false;
    const st = inn.batterStats[replacedId];
    const idx = inn.batOrderIds.indexOf(replacedId);
    if (inn.batOrderIds.includes(subId)) return false;
    if (st && st.balls === 0 && !st.isOut && idx >= 0) {
      inn.batOrderIds[idx] = subId;
      delete inn.batterStats[replacedId];
    } else {
      inn.batOrderIds.push(subId); // the replaced player has already batted; the sub bats at the end
    }
    inn.batterStats[subId] = newBatterStat(subId);
  } else if (inn.bowlingTeamId === teamId) {
    if (replacedId === inn.currentBowlerId && inn.ballInOver !== 0) return false;
    const idx = inn.bowlXIIds.indexOf(replacedId);
    if (idx < 0 || inn.bowlXIIds.includes(subId)) return false;
    inn.bowlXIIds[idx] = subId;
    inn.subbedOutIds.push(replacedId);
    // Only a genuine bowling option joins the attack; a specialist batter is just a fielder.
    const sub = players?.[subId];
    const canBowl = !players || (sub !== undefined && isBowlerOption(sub));
    if (canBowl) inn.bowlerStats[subId] = { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 };
    if (replacedId === inn.currentBowlerId) {
      if (!canBowl) return false;
      inn.currentBowlerId = subId;
    }
  } else return false;
  inn.impactPlayerUsedId = subId;
  inn.impactPlayerReplacedId = replacedId;
  return true;
}

// ---------------------------------------------------------------------------
// Match initialisation
// ---------------------------------------------------------------------------

export function initLiveMatch(input: MatchInput): LiveMatchState {
  const { matchId, seasonNumber, stage, homeTeam, awayTeam, venue, players, rng } = input;
  prepareTeamForMatch(homeTeam, players);
  prepareTeamForMatch(awayTeam, players);

  let setup = input.setup;
  if (setup) rng.setState(setup.rngState);
  else setup = prepareMatch(input);
  const conditions = setup.conditions;

  const tossWinner = setup.tossWinnerId === homeTeam.id ? homeTeam : awayTeam;
  const tossLoser = tossWinner.id === homeTeam.id ? awayTeam : homeTeam;

  let tossDecision: 'BAT' | 'BOWL';
  let tossNote: string;
  if (input.tossDecision) {
    tossDecision = input.tossDecision;
    tossNote = tossDecision === 'BOWL' ? 'Chose to field.' : 'Chose to bat.';
  } else {
    const ts = teamStrengths(tossWinner, players);
    const d = decideTossAI(
      conditions,
      venue,
      { bowlingStrength: ts.bowling, battingStrength: ts.batting, captainLeadership: captainLeadership(tossWinner, players) },
      rng
    );
    tossDecision = d.decision;
    tossNote = d.note;
  }

  const batFirst = tossDecision === 'BAT' ? tossWinner : tossLoser;
  const bowlFirst = tossDecision === 'BAT' ? tossLoser : tossWinner;
  const turn=(conditions.report.spin-conditions.report.pace)*.06
  prepareTeamForMatch(batFirst,players,turn-(conditions.report.dewExpectation==='HEAVY'?3:0))
  prepareTeamForMatch(bowlFirst,players,turn)

  // Pre-match rain delay shortens both innings.
  const interruptions: RainInterruption[] = [];
  let totalOvers = 20;
  let rainApplied = false;
  const rain = conditions.rain;
  if (rain && rain.kind === 'PRE_MATCH') {
    totalOvers = Math.max(5, 20 - rain.oversLost);
    rainApplied = true;
    interruptions.push({
      innings: 1,
      kind: 'PRE_MATCH',
      atOver: 0,
      oversBefore: 20,
      oversAfter: totalOvers,
      note: `Rain delayed the start: the match was reduced to ${totalOvers} overs a side.`,
    });
  }

  const impact: Record<string, ImpactRec> = {};
  const inn1 = createLiveInnings({
    inningsNum: 1,
    battingTeam: batFirst,
    bowlingTeam: bowlFirst,
    players,
    scheduledOvers: totalOvers,
    impact,
    conditions,
    rng,
  });

  const expectedFull = venue.parScore + 28 * (conditions.pitch.pace - conditions.baseline.pace);

  const live: LiveMatchState = {
    nominatedSubs:{[batFirst.id]:resolveTeamXIForToss(batFirst,true,players).impactIds,[bowlFirst.id]:resolveTeamXIForToss(bowlFirst,false,players).impactIds},
    matchId,
    seasonNumber,
    stage,
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    venueId: venue.id,
    tossWinnerId: tossWinner.id,
    tossDecision,
    totalOvers,
    dewExpected: conditions.dew.intensity > 0,
    currentInnings: 1,
    innings1: inn1,
    innings2: null,
    balls: [],
    awaitingBowlerSelection: false,
    liveBattingApproach: null,
    liveFieldPreset: null,
    rngState: rng.getState(),
    finishedResult: null,
    conditions,
    tossNote,
    expectedFull,
    bowlNorm: computeBowlNorm(players),
    interruptions,
    rainApplied,
    impact,
    superOverInn: null,
    superOverText: [],
    superOverRounds: 0,
  };

  // A washout ends the match before it begins (league games only).
  if (rain && rain.kind === 'WASHOUT') {
    const inn2 = createLiveInnings({
      inningsNum: 2,
      battingTeam: bowlFirst,
      bowlingTeam: batFirst,
      players,
      scheduledOvers: 20,
      targetRuns: 1,
      impact,
      conditions,
      rng,
    });
    live.innings2 = inn2;
    live.finishedResult = buildResult(live, { teams: { [homeTeam.id]: homeTeam, [awayTeam.id]: awayTeam }, players, venue, userTeamId: '' }, null, 'No result — rain washed out the match', true);
    live.rngState = rng.getState();
  }
  return live;
}

// ---------------------------------------------------------------------------
// Scorecards
// ---------------------------------------------------------------------------

function liveInningsToScorecard(inn: LiveInningsState): InningsScorecard {
  const bowlers: BowlerSpell[] = Object.entries(inn.bowlerStats)
    .filter(([, b]) => b.balls > 0 || b.wides > 0 || b.noBalls > 0)
    .map(([pid, b]) => ({
      playerId: pid,
      balls: b.balls,
      oversText: formatOvers(b.balls),
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      wides: b.wides,
      noBalls: b.noBalls,
      economy: b.balls > 0 ? Number(((b.runs / b.balls) * 6).toFixed(2)) : 0,
    }));

  const partnerships = [...inn.partnerships];
  if (inn.currentPartnership.balls > 0 && inn.wickets < inn.maxWickets) partnerships.push({ ...inn.currentPartnership });

  return {
    battingTeamId: inn.battingTeamId,
    bowlingTeamId: inn.bowlingTeamId,
    totalRuns: inn.totalRuns,
    wickets: inn.wickets,
    balls: inn.legalBalls,
    oversText: formatOvers(inn.legalBalls),
    extras: { ...inn.extras },
    batters: inn.batOrderIds.map((id) => inn.batterStats[id]).filter(Boolean),
    bowlers,
    partnerships,
    fallOfWickets: inn.fallOfWickets,
    overSummaries: inn.overSummaries,
    impactPlayerUsedId: inn.impactPlayerUsedId,
    impactPlayerReplacedId: inn.impactPlayerReplacedId,
    dewActive: inn.dewActive,
    targetRuns: inn.targetRuns,
    scheduledOvers: inn.scheduledOvers,
    dewPeak: Number(inn.dewPeak.toFixed(2)),
  };
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

function activeInn(live: LiveMatchState): LiveInningsState {
  return live.superOverInn ?? (live.currentInnings === 1 ? live.innings1 : live.innings2!);
}

export function getEligibleLiveBowlers(live: LiveMatchState): string[] {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2!;
  const entries = Object.entries(inn.bowlerStats).filter(([pid]) => !inn.subbedOutIds.includes(pid));
  const underCap = entries.filter(([id]) => remainingQuota(inn,id)>0).map(([pid]) => pid);
  const pool = underCap.length > 0 ? underCap : entries.sort((a, b) => a[1].balls - b[1].balls).map(([pid]) => pid);
  const nonConsecutive = pool.filter((pid) => pid !== inn.lastBowlerId);
  return nonConsecutive.length > 0 ? nonConsecutive : pool;
}

export function getAvailableNextBatters(live: LiveMatchState): string[] {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn) return [];
  return inn.batOrderIds.filter((pid) => pid !== inn.strikerId && pid !== inn.nonStrikerId && !inn.batterStats[pid]?.isOut);
}

export function selectNextLiveBatter(live: LiveMatchState, batterId?: string): void {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn) return;
  const available = getAvailableNextBatters(live);
  if (available.length === 0) {
    live.awaitingBatterSelection = false;
    live.dismissedBatterId = undefined;
    return;
  }
  const chosenId = batterId && available.includes(batterId) ? batterId : inn.nextIn && available.includes(inn.nextIn)?inn.nextIn:available[0];
  inn.nextIn=undefined;
  (inn.entrySlots ??= {})[chosenId] = inn.wickets+2;
  if (inn.strikerId === live.dismissedBatterId) inn.strikerId = chosenId;
  else if (inn.nonStrikerId === live.dismissedBatterId) inn.nonStrikerId = chosenId;
  else inn.strikerId = chosenId;
  inn.currentPartnership = { batter1Id: inn.strikerId, batter2Id: inn.nonStrikerId, runs: 0, balls: 0, wicketNumber: inn.wickets + 1 };
  live.awaitingBatterSelection = false;
  live.dismissedBatterId = undefined;
}

/**
 * The user's impact substitution. Applies to the current innings now and to the other innings when it starts.
 * Whether it has been used is tracked per TEAM (live.impact), never per innings, so the opposition's substitution
 * can never hide your option. Returns false if the swap isn't possible right now (e.g. replacing a batter at the crease).
 */
export function applyUserImpactSub(
  live: LiveMatchState,
  userTeamId: string,
  subId: string,
  replacedId: string,
  players?: Record<string, Player>
): boolean {
  if (live.userImpactSub || live.impact[userTeamId]) return false;
  if(live.nominatedSubs&&!live.nominatedSubs[userTeamId]?.includes(subId))return false;
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn) return false;
  if (!applyImpactSwap(inn, userTeamId, subId, replacedId, players)) return false;
  live.userImpactSub = { subId, replacedId };
  live.impact[userTeamId] = { subId, replacedId };
  return true;
}

/** Has this team already used its impact player in this match? */
export function hasUsedImpact(live: LiveMatchState, teamId: string): boolean {
  return Boolean(live.impact[teamId]);
}

// ---------------------------------------------------------------------------
// The ball
// ---------------------------------------------------------------------------

function remainingBatFactor(inn: LiveInningsState, players: Record<string, Player>): number {
  const ids = [inn.strikerId, inn.nonStrikerId];
  for (const id of inn.batOrderIds) {
    if (ids.length >= 6) break;
    if (id !== inn.strikerId && id !== inn.nonStrikerId && !inn.batterStats[id]?.isOut) ids.push(id);
  }
  let s = 0;
  let n = 0;
  for (const id of ids) {
    const p = players[id];
    if (!p) continue;
    s += getBattingRating(p);
    n++;
  }
  return n ? clamp(1 + (s / n - 62) / 150, 0.86, 1.14) : 1;
}

function winProb(live: LiveMatchState, inn: LiveInningsState, players: Record<string, Player>): number {
  if (inn.isSuperOver) return 50;
  const needed = inn.targetRuns !== undefined ? inn.targetRuns - inn.totalRuns : undefined;
  const p = winProbabilityBatFirst({
    inningsNum: inn.inningsNum === 1 ? 1 : 2,
    runs: inn.totalRuns,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    scheduledOvers: inn.scheduledOvers,
    needed,
    expectedFull: live.expectedFull,
    batFactor: remainingBatFactor(inn, players),
  });
  return Math.round(p * 100);
}

function dismissalText(
  type: NonNullable<BallEvent['dismissalType']>,
  bowler: Player,
  fielder: Player | undefined,
  caughtKind: BallEvent['caughtKind'],
  keeperId: string
): string {
  switch (type) {
    case 'BOWLED':
      return `b ${bowler.name}`;
    case 'LBW':
      return `lbw b ${bowler.name}`;
    case 'STUMPED':
      return `st †${fielder?.name ?? 'wk'} b ${bowler.name}`;
    case 'RUN_OUT':
      return `run out (${fielder?.name ?? 'sub'})`;
    case 'HIT_WICKET':
      return `hit wicket b ${bowler.name}`;
    default:
      if (caughtKind === 'BOWLER') return `c & b ${bowler.name}`;
      return `c ${fielder && fielder.id === keeperId ? '†' : ''}${fielder?.name ?? 'sub'} b ${bowler.name}`;
  }
}

/** A rain stoppage at the start of an over in the current innings. */
function handleRainStop(live: LiveMatchState, inn: LiveInningsState, ctx: Ctx): void {
  const ev = live.conditions.rain;
  if (!ev || live.rainApplied) return;

  if (ev.kind === 'FIRST_INNINGS' && inn.inningsNum === 1 && inn.over === ev.atOver) {
    const before = inn.scheduledOvers;
    const after = Math.max(inn.over + 2, before - ev.oversLost);
    if (after >= before) return;
    live.team1Cut = { fromOvers: before, toOvers: after, oversBowled: inn.over, wickets: inn.wickets };
    inn.scheduledOvers = after;
    live.totalOvers = after;
    live.rainApplied = true;
    live.interruptions.push({
      innings: 1,
      kind: ev.kind,
      atOver: inn.over,
      oversBefore: before,
      oversAfter: after,
      note: `Rain stopped play after ${inn.over} overs of the first innings; both innings were cut to ${after} overs.`,
    });
  } else if (ev.kind === 'SECOND_INNINGS' && inn.inningsNum === 2 && inn.over === ev.atOver) {
    const before = inn.scheduledOvers;
    const after = Math.max(inn.over + 2, before - ev.oversLost);
    if (after >= before) return;
    const r1 = live.r1 ?? 100;
    const r2Total = team1Resources(before, { fromOvers: before, toOvers: after, oversBowled: inn.over, wickets: inn.wickets });
    const target = revisedTarget(live.innings1.totalRuns, r1, r2Total, ctx.venue.parScore);
    inn.scheduledOvers = after;
    inn.targetRuns = target;
    live.totalOvers = after;
    live.rainApplied = true;
    live.dls = {
      method: 'DLS method',
      originalTarget: live.innings1.totalRuns + 1,
      revisedTarget: target,
      team2Overs: after,
      team1Resources: Number(r1.toFixed(1)),
      team2Resources: Number(r2Total.toFixed(1)),
    };
    live.interruptions.push({
      innings: 2,
      kind: ev.kind,
      atOver: inn.over,
      oversBefore: before,
      oversAfter: after,
      note: `Rain interrupted the chase after ${inn.over} overs; the target was revised to ${target} from ${after} overs.`,
    });
  }
}

function startSecondInnings(live: LiveMatchState, ctx: Ctx, rng: SeededRNG): void {
  const inn1 = live.innings1;
  const batSecond = ctx.teams[inn1.bowlingTeamId];
  const bowlSecond = ctx.teams[inn1.battingTeamId];
  const s1 = inn1.totalRuns;
  const n1 = inn1.scheduledOvers;

  const r1 = live.team1Cut ? team1Resources(20, live.team1Cut) : resourcePct(n1, 0);
  let n2 = n1;
  const ev = live.conditions.rain;
  if (ev && ev.kind === 'INNINGS_BREAK' && !live.rainApplied) {
    n2 = Math.max(5, n1 - ev.oversLost);
    live.rainApplied = true;
    live.interruptions.push({
      innings: 2,
      kind: ev.kind,
      atOver: 0,
      oversBefore: n1,
      oversAfter: n2,
      note: `Rain at the innings break cut the chase to ${n2} overs.`,
    });
  }
  const r2 = resourcePct(n2, 0);
  const target = revisedTarget(s1, r1, r2, ctx.venue.parScore);
  live.r1 = r1;
  live.totalOvers = n2;
  if (live.interruptions.length > 0) {
    live.dls = {
      method: 'DLS method',
      originalTarget: s1 + 1,
      revisedTarget: target,
      team2Overs: n2,
      team1Resources: Number(r1.toFixed(1)),
      team2Resources: Number(r2.toFixed(1)),
    };
  }

  live.currentInnings = 2;
  live.innings2 = createLiveInnings({
    inningsNum: 2,
    battingTeam: batSecond,
    bowlingTeam: bowlSecond,
    players: ctx.players,
    scheduledOvers: n2,
    targetRuns: target,
    impact: live.impact,
    conditions: live.conditions,
    rng,
  });

  // AI captains plan their impact player now (user decides for themselves).
  const inn2 = live.innings2;
  for (const [role, team] of [['BAT', batSecond], ['BOWL', bowlSecond]] as const) {
    if (team.id === ctx.userTeamId || live.impact[team.id]) continue;
    const plan = resolveTeamXIForToss(team, role === 'BOWL', ctx.players);
    const xi = role === 'BAT' ? inn2.batOrderIds : inn2.bowlXIIds;
    const pick = planImpact(role, xi, plan.impactIds, team.wicketkeeperId, ctx.players);
    if (pick && applyImpactSwap(inn2, team.id, pick.subId, pick.replacedId, ctx.players)) {
      live.impact[team.id] = pick;
      if (role === 'BOWL') inn2.currentBowlerId = pickBowler(inn2, 0, team, ctx.players[inn2.strikerId], ctx.players, live.conditions, rng);
    }
  }
}

export function stepBall(live: LiveMatchState, ctx: Ctx, rng: SeededRNG): void {
  if (live.finishedResult) return;
  const inn = activeInn(live);
  const so = inn.isSuperOver;
  const battingTeam = ctx.teams[inn.battingTeamId];
  const bowlingTeam = ctx.teams[inn.bowlingTeamId];
  const striker = ctx.players[inn.strikerId];
  const nonStriker = ctx.players[inn.nonStrikerId];
  const bowler = ctx.players[inn.currentBowlerId];
  if (!striker || !nonStriker || !bowler) return;

  if (!so && inn.ballInOver === 0) handleRainStop(live, inn, ctx);

  const sched = inn.scheduledOvers;
  const cond = so ? liveConditions(live.conditions, 2, 19) : liveConditions(live.conditions, inn.inningsNum, inn.over);
  inn.dewActive = cond.dew > 0.15;
  inn.dewPeak = Math.max(inn.dewPeak, cond.dew);
  const ph = phaseOf(inn.over, sched);

  const approach: MatchApproach = so
    ? 'AGGRESSIVE'
    : live.batterIntents?.[striker.id]
    ? live.batterIntents[striker.id]
    : inn.battingTeamId === ctx.userTeamId && live.liveBattingApproach
    ? live.liveBattingApproach
    : ph.isPowerplay
    ? battingTeam.tactics.powerplayApproach
    : ph.isDeath
    ? battingTeam.tactics.deathApproach
    : battingTeam.tactics.middleApproach;

  const stBat = inn.batterStats[striker.id];
  const userBowling = inn.bowlingTeamId === ctx.userTeamId;
  const trend=rhythm(live.balls,inn.inningsNum,striker.id)
  const adapting=!userBowling&&!so&&stBat.balls>=4&&trend>=4
  const field: FieldPreset = adapting&&!ph.isPowerplay?'DEFENSIVE':so
    ? 'DEATH_CONTAIN'
    : userBowling
    ? ((live.liveFieldPreset as FieldPreset | null) ??
      (ph.isPowerplay ? bowlingTeam.tactics.powerplayField : ph.isDeath ? bowlingTeam.tactics.deathField : bowlingTeam.tactics.middleField))
    : chooseFieldPresetAI(bowlingTeam, ph, inn.overSummaries, stBat.balls);
  inn.fieldPreset = field;

  const bowlXI = inn.bowlXIIds.map((id) => ctx.players[id]).filter(Boolean);
  const keeper = keeperOf(bowlingTeam, bowlXI);

  const env: BallEnv = {
    orders: inn.orders,
    position: inn.entrySlots?.[striker.id] ?? inn.batOrderIds.indexOf(striker.id)+1,
    over: inn.over,
    totalOvers: sched,
    legalBalls: inn.legalBalls,
    wickets: inn.wickets,
    totalRuns: inn.totalRuns,
    targetRuns: inn.targetRuns,
    ballsSinceLastWicket: inn.ballsSinceLastWicket,
    strikerBalls: stBat.balls,
    strikerRuns: stBat.runs,
    strikerDotStreak: inn.dotStreak,
    bowlerBalls: inn.bowlerStats[bowler.id].balls,
    striker,
    nonStriker,
    bowler,
    keeper,
    strikerComposureShift:
      ctx.teams[inn.battingTeamId]?.dressingRoomCohesion > 75
        ? 3
        : ctx.teams[inn.battingTeamId]?.dressingRoomCohesion < 45
        ? -3
        : 0,
    fielders: bowlXI,
    venue: ctx.venue,
    cond,
    freeHit: inn.freeHitNext,
    approach,
    field,
    captainLeadership: captainLeadership(bowlingTeam, ctx.players),
    expectedRpo: (live.expectedFull / 20) * (1 + 0.012 * (20 - sched)),
    isSuperOver: so,
    bowlNorm: live.bowlNorm,
    batReviewsLeft: inn.drsReviewsLeft,
    fieldReviewsLeft: inn.fieldReviewsLeft,
    trend,
    batCaptain:captainLeadership(battingTeam,ctx.players),
    reviewBias:battingTeam.policy?.reviews==='Conserve'?-.14:battingTeam.policy?.reviews==='Assertive'?.18:0,
    fieldBias:bowlingTeam.policy?.reviews==='Conserve'?-.14:bowlingTeam.policy?.reviews==='Assertive'?.18:0,
    executionBonus:bowlingTeam.policy?.focus==='Execution'?.055:0,
    bowlerPlan: adapting?(ph.isDeath?'YORKERS':striker.batting.power>74?'WIDE_LINE':'SHORT'):(inn.bowlerPlan??'NORMAL'),
    isPlayoff: live.stage !== 'LEAGUE',
    strikerApproachOverride: live.batterIntents?.[striker.id] ?? (userBowling?undefined:live.liveBattingApproach) ?? battingTeam.tactics.battingPlan?.[striker.id]?.approach,
  };

  const res = simulateDelivery(env, rng);
  inn.freeHitNext = res.freeHitNext;
  inn.drsReviewsLeft = res.batReviewsLeft;
  inn.fieldReviewsLeft = res.fieldReviewsLeft;

  const bwStat = inn.bowlerStats[bowler.id];
  let note: string | undefined;

  if (!res.isLegal) {
    if (res.extraType === 'WIDE') {
      inn.extras.wides += res.runsExtras;
      bwStat.wides++;
      inn.currentOverBalls.push('Wd');
    } else {
      inn.extras.noBalls += res.runsExtras;
      bwStat.noBalls++;
      inn.currentOverBalls.push('NB');
    }
    inn.extras.total += res.runsExtras;
    bwStat.runs += res.runsExtras;
    inn.totalRuns += res.runsExtras;
    inn.overRuns += res.runsExtras;
  } else {
    inn.ballInOver++;
    inn.legalBalls++;
    inn.ballsSinceLastWicket++;
    bwStat.balls++;
    stBat.balls++;
    inn.currentPartnership.balls++;

    if (res.extraType === 'BYE') {
      inn.extras.byes += res.runsExtras;
      inn.extras.total += res.runsExtras;
    } else if (res.extraType === 'LEG_BYE') {
      inn.extras.legByes += res.runsExtras;
      inn.extras.total += res.runsExtras;
    }

    const rBat = res.runsBatter;
    const rExt = res.runsExtras;
    const runsBefore = stBat.runs;
    if (res.outcome === 'FOUR') stBat.fours++;
    else if (res.outcome === 'SIX') stBat.sixes++;
    stBat.runs += rBat;
    stBat.strikeRate = stBat.balls > 0 ? Number(((stBat.runs / stBat.balls) * 100).toFixed(1)) : 0;
    if (runsBefore < 100 && stBat.runs >= 100) note = 'HUNDRED';
    else if (runsBefore < 50 && stBat.runs >= 50) note = 'FIFTY';

    inn.totalRuns += rBat + rExt;
    inn.overRuns += rBat + rExt;
    bwStat.runs += rBat;
    inn.currentPartnership.runs += rBat + rExt;
    inn.dotStreak = rBat + rExt === 0 && !res.isWicket ? inn.dotStreak + 1 : 0;

    inn.currentOverBalls.push(
      res.isWicket ? 'W' : res.outcome === 'DOT' ? '•' : res.extraType === 'BYE' ? `${rExt}B` : res.extraType === 'LEG_BYE' ? `${rExt}LB` : String(rBat)
    );

    if ((rBat + rExt) % 2 === 1) [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];

    if (res.isWicket && res.dismissalType) {
      inn.wickets++;
      inn.overWickets++;
      inn.ballsSinceLastWicket = 0;
      inn.dotStreak = 0;
      if (res.dismissalType !== 'RUN_OUT') {
        bwStat.wickets++;
        inn.hatTrick = inn.hatTrick && inn.hatTrick.bowlerId === bowler.id ? { bowlerId: bowler.id, count: inn.hatTrick.count + 1 } : { bowlerId: bowler.id, count: 1 };
        if (inn.hatTrick.count === 3) note = 'HAT-TRICK';
      } else inn.hatTrick = null;

      const dismissedId = res.dismissedEnd === 'NON_STRIKER' ? nonStriker.id : striker.id;
      const outStat = inn.batterStats[dismissedId];
      if (outStat) {
        outStat.isOut = true;
        outStat.dismissalType = res.dismissalType;
        outStat.bowlerId = bowler.id;
        outStat.fielderId = res.fielder?.id;
        outStat.dismissalText = dismissalText(res.dismissalType, bowler, res.fielder, res.caughtKind, keeper.id);
      }
      inn.fallOfWickets.push({ wicket: inn.wickets, runs: inn.totalRuns, overText: formatOvers(inn.legalBalls), batterId: dismissedId });
      inn.partnerships.push({ ...inn.currentPartnership });

      const available = inn.batOrderIds.filter((pid) => pid !== inn.strikerId && pid !== inn.nonStrikerId && !inn.batterStats[pid]?.isOut);
      if (inn.wickets < inn.maxWickets && available.length > 0) {
        if (inn.battingTeamId === ctx.userTeamId && !so) {
          live.awaitingBatterSelection = true;
          live.dismissedBatterId = dismissedId;
        } else {
          const ballsLeft = Math.max(1, sched * 6 - inn.legalBalls);
          const rrr = inn.targetRuns !== undefined ? ((inn.targetRuns - inn.totalRuns) / ballsLeft) * 6 : null;
          const nextId = so ? available[0] : aiNextBatter(available, ctx.players, inn.over, sched, rrr,bowler,inn.wickets+2);
          (inn.entrySlots ??= {})[nextId] = inn.wickets+2;
          if (inn.strikerId === dismissedId) inn.strikerId = nextId;
          else inn.nonStrikerId = nextId;
          inn.currentPartnership = { batter1Id: inn.strikerId, batter2Id: inn.nonStrikerId, runs: 0, balls: 0, wicketNumber: inn.wickets + 1 };
        }
      }
    } else if (!res.isWicket) {
      inn.hatTrick = null;
    }
  }

  if (res.drsReviewed && !note) note = 'DRS';
  if (res.dropped && !note) note = 'DROPPED';

  const ballInOverShown = Math.max(1, inn.ballInOver);
  const commentary = buildCommentary({ over: inn.over, ballInOver: ballInOverShown, bowler, batter: striker, res }, rng);

  const event: BallEvent = {
    innings: inn.inningsNum,
    over: inn.over,
    ballInOver: ballInOverShown,
    batterId: striker.id,
    nonStrikerId: nonStriker.id,
    bowlerId: bowler.id,
    outcome: res.outcome,
    runsBatter: res.runsBatter,
    runsExtras: res.runsExtras,
    extraType: res.extraType,
    isWicket: res.isWicket,
    dismissalType: res.dismissalType,
    fielderId: res.fielder?.id,
    drsReviewed: res.drsReviewed,
    reviewBy:res.reviewBy,
    length:res.length,
    missed:res.missed||undefined,
    confidence:50+trend*3,
    expectedBat:res.expectedBat,expectedCharge:res.expectedCharge,
    battingOrder:env.strikerApproachOverride??env.approach,
    bowlingOrder:[env.bowlerPlan,inn.orders?.aggression,field].filter(Boolean).join(' / '),
    pressure:ph.isDeath||inn.wickets>=6||(env.targetRuns!==undefined&&(env.targetRuns-env.totalRuns)*6>10*(sched*6-env.legalBalls)),
    xRuns:Number(res.xRuns?.toFixed(3)),
    xWickets:Number(res.xWickets?.toFixed(4)),
    drsOverturned: res.drsOverturned,
    commentary,
    wagonWheel: res.wagonWheel,
    delivery: res.delivery,
    shot: res.shot,
    speedKph: res.speedKph,
    caughtKind: res.caughtKind,
    dropped: res.dropped || undefined,
    overthrows: res.overthrows || undefined,
    field,
    note,
  };
  if (so) event.soRound = inn.soRound;
  live.balls.push(event);

  // ---- end of over ------------------------------------------------------
  if (res.isLegal && inn.ballInOver === 6) {
    if (inn.overRuns === 0) bwStat.maidens++;
    inn.overSummaries.push({ over: inn.over + 1, runs: inn.overRuns, wickets: inn.overWickets, totalRuns: inn.totalRuns });
    inn.over++;
    inn.ballInOver = 0;
    inn.overRuns = 0;
    inn.overWickets = 0;
    inn.currentOverBalls = [];
    inn.lastBowlerId = inn.currentBowlerId;
    // Keep the manager's plan until it is changed.
    if ((inn.timeoutOversLeft ?? 0) > 0) inn.timeoutOversLeft = inn.timeoutOversLeft! - 1;
    [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];

    // AI impact batter when a side batting first is in trouble.
    if (!so && inn.inningsNum === 1 && inn.battingTeamId !== ctx.userTeamId && !live.impact[inn.battingTeamId] && inn.over >= 8 && inn.wickets >= 4) {
      const plan = resolveTeamXIForToss(battingTeam, true, ctx.players);
      const pick = planImpact('BAT', inn.batOrderIds, plan.impactIds, battingTeam.wicketkeeperId, ctx.players);
      if (pick && applyImpactSwap(inn, inn.battingTeamId, pick.subId, pick.replacedId, ctx.players)) live.impact[inn.battingTeamId] = pick;
    }

    if (inn.over < inn.scheduledOvers && inn.wickets < inn.maxWickets) {
      if (userBowling && !so) {
        live.awaitingBowlerSelection = true;
      } else {
        inn.currentBowlerId = pickBowler(inn, inn.over, bowlingTeam, ctx.players[inn.strikerId], ctx.players, live.conditions, rng);
      }
    }
  }

  // ---- win probability ---------------------------------------------------
  if (!so && (res.isLegal || (inn.targetRuns!==undefined && inn.totalRuns>=inn.targetRuns))) event.wp = winProb(live, inn, ctx.players);

  // ---- innings end ---------------------------------------------------------
  const exhausted =
    inn.wickets < inn.maxWickets &&
    res.isWicket &&
    inn.batOrderIds.filter((pid) => pid !== inn.strikerId && pid !== inn.nonStrikerId && !inn.batterStats[pid]?.isOut).length === 0 &&
    inn.batterStats[inn.strikerId]?.isOut;
  const chased = inn.targetRuns !== undefined && inn.totalRuns >= inn.targetRuns;
  if (inn.wickets >= inn.maxWickets || inn.over >= inn.scheduledOvers || chased || exhausted) {
    inn.completed = true;
    live.awaitingBowlerSelection = false;
    live.awaitingBatterSelection = false;
    live.dismissedBatterId = undefined;
    if (so) return; // super-over innings are driven by runSuperOvers
    if (live.currentInnings === 1) {
      startSecondInnings(live, ctx, rng);
    } else {
      finishMatch(live, ctx, rng);
    }
  }
}

// ---------------------------------------------------------------------------
// Finish: result, super over, report
// ---------------------------------------------------------------------------

function newSuperOverInnings(
  live: LiveMatchState,
  ctx: Ctx,
  battingTeamId: string,
  bowlingTeamId: string,
  batXI: string[],
  bowlXI: string[],
  round: number,
  inningsNum: 3 | 4,
  target: number | undefined,
  excludedBat: Set<string>,
  excludedBowl: Set<string>
): LiveInningsState {
  const bats = pickSuperOverBatters(batXI, ctx.players, excludedBat);
  const bowlerId = pickSuperOverBowler(bowlXI, ctx.players, excludedBowl);
  const batterStats: Record<string, BatterInnings> = {};
  for (const id of bats) batterStats[id] = newBatterStat(id);
  return {
    inningsNum,
    battingTeamId,
    bowlingTeamId,
    batOrderIds: bats,
    bowlXIIds: bowlXI,
    strikerId: bats[0],
    nonStrikerId: bats[1],
    nextBatterIdx: 2,
    currentBowlerId: bowlerId,
    lastBowlerId: null,
    bowlerStats: { [bowlerId]: { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 } },
    batterStats,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    ballsSinceLastWicket: 12,
    over: 0,
    ballInOver: 0,
    overRuns: 0,
    overWickets: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    partnerships: [],
    currentPartnership: { batter1Id: bats[0], batter2Id: bats[1], runs: 0, balls: 0, wicketNumber: 1 },
    fallOfWickets: [],
    overSummaries: [],
    currentOverBalls: [],
    freeHitNext: false,
    drsReviewsLeft: 1,
    dewActive: live.conditions.dew.intensity > 0.3,
    targetRuns: target,
    completed: false,
    scheduledOvers: 1,
    fieldPreset: 'DEATH_CONTAIN',
    fieldReviewsLeft: 1,
    dotStreak: 0,
    dewPeak: 0,
    maxWickets: 2,
    isSuperOver: true,
    soRound: round,
    subbedOutIds: [],
    hatTrick: null,
  };
}

function runSuperOvers(live: LiveMatchState, ctx: Ctx, rng: SeededRNG): { winnerId: string; marginText: string } {
  const inn1 = live.innings1;
  const inn2 = live.innings2!;
  const batFirstId = inn1.battingTeamId; // batted first in the match
  const bowlFirstId = inn2.battingTeamId;
  const xi: Record<string, { bat: string[]; bowl: string[] }> = {
    [batFirstId]: { bat: inn1.batOrderIds, bowl: inn2.bowlXIIds },
    [bowlFirstId]: { bat: inn2.batOrderIds, bowl: inn1.bowlXIIds },
  };
  const used: Record<string, { bats: Set<string>; bowlers: Set<string> }> = {
    [batFirstId]: { bats: new Set(), bowlers: new Set() },
    [bowlFirstId]: { bats: new Set(), bowlers: new Set() },
  };
  const short = (id: string): string => ctx.teams[id].shortName;

  let first = bowlFirstId; // the side that batted second bats first in the Super Over
  let winnerId = '';
  let marginText = '';
  let rounds = 0;
  const boundaries: Record<string, number> = { [batFirstId]: 0, [bowlFirstId]: 0 };
  const lostW: Record<string, number> = { [batFirstId]: 0, [bowlFirstId]: 0 };

  for (let round = 1; round <= 4; round++) {
    rounds = round;
    const second = first === batFirstId ? bowlFirstId : batFirstId;
    const results: Record<string, { runs: number; wk: number }> = {};

    const play = (batId: string, bowlId: string, num: 3 | 4, target?: number): void => {
      const si = newSuperOverInnings(live, ctx, batId, bowlId, xi[batId].bat, xi[bowlId].bowl, round, num, target, used[batId].bats, used[bowlId].bowlers);
      live.superOverInn = si;
      const before = live.balls.length;
      let guard = 0;
      while (!si.completed && guard++ < 40) stepBall(live, ctx, rng);
      live.superOverInn = null;
      for (const b of live.balls.slice(before)) if (b.outcome === 'FOUR' || b.outcome === 'SIX') boundaries[batId]++;
      for (const id of si.batOrderIds) if (si.batterStats[id]?.isOut) used[batId].bats.add(id);
      used[bowlId].bowlers.add(si.currentBowlerId);
      results[batId] = { runs: si.totalRuns, wk: si.wickets };
      lostW[batId] += si.wickets;
    };

    play(first, second, 3);
    play(second, first, 4, results[first].runs + 1);
    const ra = results[first];
    const rb = results[second];
    live.superOverText.push(`Super Over${round > 1 ? ` ${round}` : ''}: ${short(first)} ${ra.runs}/${ra.wk}, ${short(second)} ${rb.runs}/${rb.wk}.`);
    if (ra.runs !== rb.runs) {
      winnerId = ra.runs > rb.runs ? first : second;
      const w = ra.runs > rb.runs ? ra : rb;
      const l = ra.runs > rb.runs ? rb : ra;
      marginText = `${short(winnerId)} won via Super Over${round > 1 ? ` (round ${round})` : ''} (${w.runs} vs ${l.runs})`;
      break;
    }
    first = second; // the team that batted second goes first next time
  }
  if (!winnerId) {
    // Still tied after four Super Overs: boundary count, then fewer wickets, then the toss of a coin.
    const [a, b] = [batFirstId, bowlFirstId];
    if (boundaries[a] !== boundaries[b]) winnerId = boundaries[a] > boundaries[b] ? a : b;
    else if (lostW[a] !== lostW[b]) winnerId = lostW[a] < lostW[b] ? a : b;
    else winnerId = rng.chance(0.5) ? a : b;
    marginText = `${short(winnerId)} won on Super Over boundary count`;
  }
  live.superOverRounds = rounds;
  return { winnerId, marginText };
}

function buildResult(live: LiveMatchState, ctx: Ctx, winnerId: string | null, marginText: string, abandoned: boolean): MatchResult {
  const sc1 = liveInningsToScorecard(live.innings1);
  const sc2 = liveInningsToScorecard(live.innings2!);

  const playerTeam: Record<string, string> = {};
  for (const inn of [live.innings1, live.innings2!]) {
    for (const id of inn.batOrderIds) playerTeam[id] = inn.battingTeamId;
    for (const id of inn.bowlXIIds) playerTeam[id] = inn.bowlingTeamId;
  }

  const { playerRatings, manOfTheMatchId } = abandoned
    ? { playerRatings: {}, manOfTheMatchId: '' }
    : computeAwardsAndRatings(sc1, sc2, winnerId, playerTeam);

  const tossWinner = ctx.teams[live.tossWinnerId];
  const endWear = liveConditions(live.conditions, 2, Math.max(0, live.innings2!.scheduledOvers - 1)).wear;
  const report = buildMatchReport({
    sc1,
    sc2,
    winnerId,
    marginText,
    teams: ctx.teams,
    players: ctx.players,
    balls: live.balls,
    conditions: live.conditions,
    interruptions: live.interruptions,
    dls: live.dls,
    superOverText: live.superOverText,
    tossNote: live.tossNote,
    tossWinnerName: tossWinner?.shortName ?? '',
    manOfTheMatchId,
    abandoned,
  });

  const minOvers = Math.min(live.innings1.scheduledOvers, live.innings2!.scheduledOvers);
  return {
    matchId: live.matchId,
    seasonNumber: live.seasonNumber,
    stage: live.stage,
    homeTeamId: live.homeTeamId,
    awayTeamId: live.awayTeamId,
    venueId: live.venueId,
    tossWinnerId: live.tossWinnerId,
    tossDecision: live.tossDecision,
    rainAffected: live.interruptions.length > 0 || abandoned,
    reducedOvers: minOvers < 20 ? minOvers : undefined,
    superOverPlayed: live.superOverRounds > 0,
    innings1: sc1,
    innings2: sc2,
    winnerId,
    marginText,
    manOfTheMatchId,
    playerRatings,
    balls: live.balls,
    conditions: {
      pitchType: ctx.venue.pitchType,
      report: live.conditions.report,
      weather: live.conditions.weather,
      dewIntensity: Number(live.conditions.dew.intensity.toFixed(2)),
      dewOnsetOver: live.conditions.dew.onsetOver,
      endWear: Number(endWear.toFixed(2)),
      tossNote: live.tossNote,
    },
    interruptions: live.interruptions.length ? live.interruptions : undefined,
    dls: live.dls,
    report,
    abandoned: abandoned || undefined,
    superOverRounds: live.superOverRounds || undefined,
    superOverText: live.superOverText.length ? live.superOverText : undefined,
  };
}

function finishMatch(live: LiveMatchState, ctx: Ctx, rng: SeededRNG): void {
  const inn1 = live.innings1;
  const inn2 = live.innings2!;
  const target = inn2.targetRuns ?? inn1.totalRuns + 1;
  const dlsTag = live.dls ? ' (DLS method)' : '';
  const short = (id: string): string => ctx.teams[id].shortName;

  let winnerId: string;
  let marginText: string;
  if (inn2.totalRuns >= target) {
    winnerId = inn2.battingTeamId;
    const wRem = 10 - inn2.wickets;
    marginText = `${short(winnerId)} won by ${wRem} wicket${wRem === 1 ? '' : 's'}${dlsTag}`;
  } else if (inn2.totalRuns < target - 1) {
    winnerId = inn1.battingTeamId;
    const rRem = target - 1 - inn2.totalRuns;
    marginText = `${short(winnerId)} won by ${rRem} run${rRem === 1 ? '' : 's'}${dlsTag}`;
  } else {
    const so = runSuperOvers(live, ctx, rng);
    winnerId = so.winnerId;
    marginText = so.marginText;
  }
  live.finishedResult = buildResult(live, ctx, winnerId, marginText, false);
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

export function stepLiveBall(
  live: LiveMatchState,
  teams: Record<string, Team>,
  players: Record<string, Player>,
  venue: Venue,
  userTeamId: string
): LiveMatchState {
  if (live.finishedResult) return live;
  const rng = new SeededRNG(live.rngState);
  stepBall(live, { teams, players, venue, userTeamId }, rng);
  live.rngState = rng.getState();
  return live;
}

/** Quick sim: the same engine, with the AI making every decision. */
export function simulateMatch(input: MatchInput): MatchResult {
  const { homeTeam, awayTeam, venue, players, rng } = input;
  const live = initLiveMatch(input);
  if (live.finishedResult) return live.finishedResult;
  const ctx: Ctx = { teams: { [homeTeam.id]: homeTeam, [awayTeam.id]: awayTeam }, players, venue, userTeamId: '' };
  let guard = 0;
  while (!live.finishedResult && guard++ < 1200) stepBall(live, ctx, rng);
  if (!live.finishedResult) throw new Error('Match did not finish');
  return live.finishedResult;
}

export { isSpinStyle };
export type { BowlerPlan };

/**
 * Call one of up to 2 strategic timeouts per innings:
 * resets partnership dot-ball pressure for 2 overs and provides Analyst advice.
 */
export function callStrategicTimeout(
  live: LiveMatchState,
  userTeamId: string,
  teams: Record<string, Team>,
  players: Record<string, Player>
): { ok: boolean; advice: string } {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn || inn.completed) return { ok: false, advice: 'Innings already completed.' };
  const left = inn.timeoutsLeft ?? 2;
  if (left <= 0) return { ok: false, advice: 'No strategic timeouts remaining this innings.' };

  inn.timeoutsLeft = left - 1;
  inn.timeoutOversLeft = 2;
  inn.dotStreak = 0;

  const team = teams[userTeamId];
  const analyst = team?.staff.find((s) => s.role === 'ANALYST');
  const analystRating = analyst?.rating ?? 70;
  const striker = players[inn.strikerId];
  const bowler = players[inn.currentBowlerId];

  let advice = 'Hold composure and execute your phase plan for the next 2 overs.';
  if (analystRating >= 75 && striker && bowler) {
    if (inn.battingTeamId === userTeamId) {
      const weak = striker.batting.vsSpin < striker.batting.vsPace - 5 ? 'spin' : 'pace';
      advice = `Analyst (${analystRating}): ${striker.name} prefers ${weak === 'spin' ? 'pace' : 'spin'} — rotate strike early and target the boundary ball.`;
    } else {
      const weak = striker.batting.vsSpin < striker.batting.vsPace - 4 ? 'spinners' : 'pace';
      const planHint = striker.batting.temperament < 68 ? 'YORKERS' : 'WIDE_LINE';
      advice = `Analyst (${analystRating}): ${striker.name} is vulnerable to ${weak}; try ${planHint} plan against them.`;
    }
  } else if (striker && bowler) {
    advice = `Analyst (${analystRating}): Reset tempo against ${bowler.name} and watch the pitch pace.`;
  }

  return { ok: true, advice };
}
