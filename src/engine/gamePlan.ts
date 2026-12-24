import {
  BatterPlanEntry,
  BatterPlanRole,
  MatchApproach,
  Player,
  Team,
  Venue,
} from './types';
import { isBowlerOption, isSpinStyle } from './playerUtils';
import { simulateMatch } from './matchEngine';
import { SeededRNG } from './rng';

export interface BattingPlanRecommendation {
  playerId: string;
  entry: BatterPlanEntry;
}

export function computeBattingPlan(
  team: Team,
  players: Record<string, Player>,
  oppTeam: Team | null,
  venue: Venue | null
): Record<string, BatterPlanEntry> {
  const xi = (team.batFirstXIIds?.length === 11 ? team.batFirstXIIds : team.playingXIIds)
    .map((id) => players[id])
    .filter((p): p is Player => Boolean(p));

  const oppXI = oppTeam
    ? oppTeam.playingXIIds.map((id) => players[id]).filter((p): p is Player => Boolean(p))
    : [];
  const oppSpinCount = oppXI.filter((p) => isBowlerOption(p) && isSpinStyle(p.bowlingStyle)).length;
  const isTurning = venue?.pitchType === 'TURNING' || (venue?.spinAssist ?? 1) >= 1.1;

  const out: Record<string, BatterPlanEntry> = {};

  xi.forEach((p, idx) => {
    const order = idx + 1;
    const hasTag = (id: string) => Boolean(p.tags?.some((t) => t.id === id));

    let role: BatterPlanRole = 'ATTACKER';
    let approach: MatchApproach = 'BALANCED';
    let entryWindow = order <= 2 ? 'Overs 1–6' : order <= 4 ? 'Overs 3–11' : order <= 6 ? 'Overs 10–17' : 'Overs 15–20';
    let note = 'Play to match tempo';

    if (order <= 2) {
      if (hasTag('PP_PRO_BAT') || p.batting.power >= 80 || p.archetype === 'AGGRESSIVE') {
        role = 'PP_ENFORCER';
        approach = 'AGGRESSIVE';
        note = 'Maximize fielding restrictions in PP';
      } else {
        role = 'ANCHOR';
        approach = 'BALANCED';
        note = 'See off new ball & rotate strike';
      }
    } else if (order <= 5) {
      if (hasTag('SPIN_SMASHER') || (p.batting.vsSpin >= 80 && (isTurning || oppSpinCount >= 2))) {
        role = 'SPIN_HITTER';
        approach = 'AGGRESSIVE';
        note = isTurning ? 'Target spin on turning surface' : 'Matchup edge vs opposition spin';
      } else if (hasTag('ANCHOR') || p.batting.temperament >= 80) {
        role = 'ANCHOR';
        approach = 'ANCHOR';
        note = 'Hold innings together through middle overs';
      } else {
        role = 'ATTACKER';
        approach = 'BALANCED';
        note = 'Keep run rate ticking above 8.5';
      }
    } else {
      if (hasTag('FINISHER') || hasTag('DEATH_PRO_BAT') || p.batting.power >= 80) {
        role = 'FINISHER';
        approach = 'AGGRESSIVE';
        note = 'Launch in death overs';
      } else {
        role = 'ANCHOR';
        approach = 'BALANCED';
        note = 'Support set batter & rotate strike';
      }
    }

    out[p.id] = { role, approach, entryWindow, note };
  });

  return out;
}

function scoreBowlerForOver(
  bowler: Player,
  overIdx: number,
  oppBatters: Player[],
  venue: Venue | null
): number {
  const isPP = overIdx < 6;
  const isDeath = overIdx >= 15;
  const isSpin = isSpinStyle(bowler.bowlingStyle);
  const hasTag = (id: string) => Boolean(bowler.tags?.some((t) => t.id === id));

  let score = 50;
  const b = bowler.bowling;

  if (isPP) {
    score += b.swing * 0.45 + b.accuracy * 0.3 + (isSpin ? -8 : 8);
    if (hasTag('PP_PRO_BOWL')) score += 14;
  } else if (isDeath) {
    score += b.deathSkill * 0.55 + b.variations * 0.25 + b.accuracy * 0.2 + (isSpin ? -10 : 6);
    if (hasTag('DEATH_PRO_BOWL')) score += 16;
  } else {
    score += (isSpin ? b.spin * 0.45 : b.seam * 0.35) + b.accuracy * 0.35 + b.variations * 0.2;
  }

  // Venue / dew forecast
  if (venue) {
    if (isSpin) {
      score += (venue.spinAssist - 1) * 45;
      if (venue.dewFactor >= 0.55 && overIdx >= 10) score -= 9;
    } else {
      score += (venue.paceAssist - 1) * 40;
    }
  }

  // Matchup vs opposition top/middle batters
  if (oppBatters.length > 0) {
    const avgOppVsType =
      oppBatters.reduce((s, bat) => s + (isSpin ? bat.batting.vsSpin : bat.batting.vsPace), 0) / oppBatters.length;
    score += (75 - avgOppVsType) * 0.25;
  }

  // Fatigue penalty
  score -= Math.max(0, bowler.fatigue - 45) * 0.25;

  return score;
}

export function autoOptimiseBowlingGrid(
  team: Team,
  players: Record<string, Player>,
  oppTeam: Team | null,
  venue: Venue | null
): (string | null)[] {
  const xi = (team.bowlFirstXIIds?.length === 11 ? team.bowlFirstXIIds : team.playingXIIds)
    .map((id) => players[id])
    .filter((p): p is Player => Boolean(p && !p.injury && !p.absence));

  const bowlers = xi.filter((p) => isBowlerOption(p));
  const pool = bowlers.length >= 5 ? bowlers : xi.slice(0, 6);
  const oppBatters = oppTeam
    ? oppTeam.playingXIIds.map((id) => players[id]).filter((p): p is Player => Boolean(p))
    : [];

  const grid: (string | null)[] = Array(20).fill(null);
  const counts: Record<string, number> = {};
  for (const p of pool) counts[p.id] = 0;

  // Assign death overs (16-20) first, then PP (1-6), then middle (7-15) so specialists aren't burned early
  const orderOfAssignment = [
    19, 18, 17, 16, 15,
    0, 1, 2, 3, 4, 5,
    6, 7, 8, 9, 10, 11, 12, 13, 14,
  ];

  for (const ov of orderOfAssignment) {
    const prevBowler = ov > 0 ? grid[ov - 1] : null;
    const nextBowler = ov < 19 ? grid[ov + 1] : null;

    const candidates = pool
      .filter((b) => (counts[b.id] ?? 0) < 4 && b.id !== prevBowler && b.id !== nextBowler)
      .sort((a, b) => scoreBowlerForOver(b, ov, oppBatters, venue) - scoreBowlerForOver(a, ov, oppBatters, venue));

    const chosen = candidates[0] ?? pool.find((b) => (counts[b.id] ?? 0) < 4);
    if (chosen) {
      grid[ov] = chosen.id;
      counts[chosen.id] = (counts[chosen.id] ?? 0) + 1;
    }
  }

  return grid;
}

export function migrateBowlingPlanToOverGrid(team: Team, players: Record<string, Player>): (string | null)[] {
  if (team.tactics.overPlan && team.tactics.overPlan.length === 20) {
    return team.tactics.overPlan;
  }
  const { powerplayBowlerIds, middleBowlerIds, deathBowlerIds } = team.tactics.bowlingPlan;
  const xiSet = new Set(team.playingXIIds);
  const fallback = team.playingXIIds.filter((id) => players[id] && isBowlerOption(players[id]));

  const pp = powerplayBowlerIds.filter((id) => xiSet.has(id));
  const mid = middleBowlerIds.filter((id) => xiSet.has(id));
  const death = deathBowlerIds.filter((id) => xiSet.has(id));

  const grid: (string | null)[] = Array(20).fill(null);
  const counts: Record<string, number> = {};

  for (let ov = 0; ov < 20; ov++) {
    const pref = ov < 6 ? pp : ov >= 15 ? death : mid;
    const candidates = [...pref, ...fallback].filter(
      (id, idx, arr) => arr.indexOf(id) === idx && (counts[id] ?? 0) < 4 && (ov === 0 || grid[ov - 1] !== id)
    );
    if (candidates[0]) {
      grid[ov] = candidates[0];
      counts[candidates[0]] = (counts[candidates[0]] ?? 0) + 1;
    }
  }
  return grid;
}

export function validateAndScoreBowlingGrid(
  overPlan: (string | null)[],
  team: Team,
  players: Record<string, Player>,
  venue: Venue | null
): { score: number; warnings: string[]; oversPerBowler: Record<string, number> } {
  const warnings: string[] = [];
  const oversPerBowler: Record<string, number> = {};
  let score = 85;
  let unassigned = 0;
  let consecutiveCount = 0;

  for (let ov = 0; ov < 20; ov++) {
    const id = overPlan[ov];
    if (!id || !players[id]) {
      unassigned++;
      continue;
    }
    oversPerBowler[id] = (oversPerBowler[id] ?? 0) + 1;
    if (ov > 0 && overPlan[ov - 1] === id) {
      consecutiveCount++;
    }
  }

  if (unassigned > 0) {
    warnings.push(`${unassigned} over(s) unassigned (AI will fill during match).`);
    score -= unassigned * 2;
  }
  if (consecutiveCount > 0) {
    warnings.push(`${consecutiveCount} consecutive over violation(s) detected.`);
    score -= consecutiveCount * 10;
  }
  for (const [id, cnt] of Object.entries(oversPerBowler)) {
    if (cnt > 4) {
      warnings.push(`${players[id]?.name ?? id} assigned ${cnt} overs (max 4).`);
      score -= (cnt - 4) * 12;
    }
  }

  // Check if a death specialist has 0 death overs
  const xiBowlers = team.playingXIIds.map((id) => players[id]).filter((p): p is Player => Boolean(p && isBowlerOption(p)));
  const deathBowlers = xiBowlers.filter((b) => b.bowling.deathSkill >= 82 || b.tags?.some((t) => t.id === 'DEATH_PRO_BOWL'));
  const deathOversAssigned = new Set(overPlan.slice(15, 20).filter(Boolean));
  for (const db of deathBowlers) {
    if (!deathOversAssigned.has(db.id)) {
      warnings.push(`Death specialist ${db.name} has no overs in 16–20.`);
      score -= 6;
    }
  }

  // Venue spin/pace fit check
  if (venue && venue.dewFactor >= 0.6) {
    const lateSpin = overPlan.slice(12, 20).filter((id) => id && players[id] && isSpinStyle(players[id].bowlingStyle)).length;
    if (lateSpin >= 4) {
      warnings.push(`Heavy dew forecast (${Math.round(venue.dewFactor * 100)}%) — ${lateSpin} spin overs in 13–20 is risky.`);
      score -= 5;
    }
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    warnings,
    oversPerBowler,
  };
}

export interface PlanEvalResult {
  nMatches: number;
  withPlan: { winPct: number; avgScore: number };
  baseline: { winPct: number; avgScore: number };
  deltaWinPct: number;
  deltaScore: number;
  insights: string[];
}

export function evaluateGamePlan(params: {
  userTeam: Team;
  oppTeam: Team;
  players: Record<string, Player>;
  venue: Venue;
  seed: number;
  nMatches?: number;
}): PlanEvalResult {
  const { userTeam, oppTeam, players, venue, seed } = params;
  const nMatches = params.nMatches ?? 200;

  const baselineTeam: Team = {
    ...userTeam,
    tactics: {
      ...userTeam.tactics,
      powerplayApproach: 'BALANCED',
      middleApproach: 'BALANCED',
      deathApproach: 'BALANCED',
      overPlan: undefined,
      battingPlan: undefined,
    },
  };

  let planWins = 0;
  let planRuns = 0;
  let baseWins = 0;
  let baseRuns = 0;

  for (let i = 0; i < nMatches; i++) {
    const matchSeed = seed + i * 7919;

    const rPlan = simulateMatch({
      matchId: `eval_plan_${i}`,
      seasonNumber: 1,
      stage: 'LEAGUE',
      homeTeam: userTeam,
      awayTeam: oppTeam,
      venue,
      players,
      rng: new SeededRNG(matchSeed),
    });
    if (rPlan.winnerId === userTeam.id) planWins++;
    const planInn = rPlan.innings1.battingTeamId === userTeam.id ? rPlan.innings1 : rPlan.innings2;
    planRuns += planInn?.totalRuns ?? 0;

    const rBase = simulateMatch({
      matchId: `eval_base_${i}`,
      seasonNumber: 1,
      stage: 'LEAGUE',
      homeTeam: baselineTeam,
      awayTeam: oppTeam,
      venue,
      players,
      rng: new SeededRNG(matchSeed),
    });
    if (rBase.winnerId === userTeam.id) baseWins++;
    const baseInn = rBase.innings1.battingTeamId === userTeam.id ? rBase.innings1 : rBase.innings2;
    baseRuns += baseInn?.totalRuns ?? 0;
  }

  const withWinPct = Number(((planWins / nMatches) * 100).toFixed(1));
  const baseWinPct = Number(((baseWins / nMatches) * 100).toFixed(1));
  const withAvgScore = Number((planRuns / nMatches).toFixed(1));
  const baseAvgScore = Number((baseRuns / nMatches).toFixed(1));
  const deltaWinPct = Number((withWinPct - baseWinPct).toFixed(1));
  const deltaScore = Number((withAvgScore - baseAvgScore).toFixed(1));

  const insights: string[] = [];
  if (deltaWinPct >= 1.5) insights.push(`Plan boosts win probability by +${deltaWinPct}% over default tactics.`);
  else if (deltaWinPct <= -1.5) insights.push(`Current plan trails balanced baseline by ${deltaWinPct}% — check bowler matchups or batting tempo.`);
  else insights.push(`Win probability is within ${Math.abs(deltaWinPct)}% of baseline.`);

  if (deltaScore >= 3) insights.push(`Batting instructions add +${deltaScore} expected runs.`);
  else if (deltaScore <= -3) insights.push(`Batting instructions reduce expected score by ${deltaScore} runs.`);

  if (venue.dewFactor >= 0.55) insights.push(`Venue dew (${Math.round(venue.dewFactor * 100)}%) favours pace in late overs.`);
  if (venue.pitchType === 'TURNING') insights.push(`Turning pitch favours spin bowlers and spin-hitting batters.`);

  return {
    nMatches,
    withPlan: { winPct: withWinPct, avgScore: withAvgScore },
    baseline: { winPct: baseWinPct, avgScore: baseAvgScore },
    deltaWinPct,
    deltaScore,
    insights,
  };
}
