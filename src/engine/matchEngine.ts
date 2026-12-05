import {
  BallEvent,
  BallOutcomeType,
  BatterInnings,
  BowlerSpell,
  DismissalType,
  InningsScorecard,
  MatchApproach,
  MatchResult,
  Partnership,
  Player,
  Team,
  Venue,
  WagonWheelPoint,
} from './types';
import { SeededRNG } from './rng';
import { formatOvers, getBowlingRating, isBowlerOption, isSpinStyle, validateXI } from './playerUtils';
import { autoPickPlayingXI } from '../data/dbLoader';

export interface MatchInput {
  matchId: string;
  seasonNumber: number;
  stage: MatchResult['stage'];
  homeTeam: Team;
  awayTeam: Team;
  venue: Venue;
  players: Record<string, Player>;
  rng: SeededRNG;
}

export interface BowlerCounter {
  player: Player;
  balls: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  maidens: number;
}

interface BallProbabilityContext {
  over: number;
  totalOvers: number;
  legalBalls: number;
  wickets: number;
  totalRuns: number;
  targetRuns?: number;
  ballsSinceLastWicket: number;
  batterBallsFaced: number;
  freeHitNext: boolean;
  dewActive: boolean;
  pitchWear: number;
  striker: Player;
  bowler: Player;
  venue: Venue;
  approach: MatchApproach;
}

interface ResolvedBallOutcome {
  outcome: BallOutcomeType;
  isLegal: boolean;
  runsBatter: number;
  runsExtras: number;
  extraType?: BallEvent['extraType'];
  isWicket: boolean;
  dismissalType?: DismissalType;
  dismissedEnd: 'STRIKER' | 'NON_STRIKER';
  fielder?: Player;
  drsReviewed: boolean;
  drsOverturned: boolean;
  freeHitNext: boolean;
  drsReviewsLeft: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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
      const auto = autoPickPlayingXI(team, players);
      xiIds = auto.playingXIIds;
      impactIds = auto.impactPlayerIds;
      const repairedErrors = validateXI(team, players, xiIds);
      if (repairedErrors.length > 0) {
        throw new Error(`Invalid Playing XI for ${team.name}: ${repairedErrors.join(' ')}`);
      }
    } else {
      throw new Error(`Invalid Playing XI for ${team.name}: ${errors.join(' ')}`);
    }
  }

  return { xiIds, impactIds };
}

function getApproachMultiplier(approach: MatchApproach): { runAggression: number; wicketRisk: number } {
  switch (approach) {
    case 'AGGRESSIVE':
      return { runAggression: 1.15, wicketRisk: 1.16 };
    case 'ANCHOR':
      return { runAggression: 0.87, wicketRisk: 0.78 };
    case 'BALANCED':
    default:
      return { runAggression: 1.0, wicketRisk: 1.0 };
  }
}

/**
 * Shared ball-outcome probability model used by both quick sim and live sim.
 */
export function computeBallProbabilities(ctx: BallProbabilityContext): {
  outcomes: BallOutcomeType[];
  weights: number[];
} {
  const {
    over,
    totalOvers,
    legalBalls,
    wickets,
    totalRuns,
    targetRuns,
    ballsSinceLastWicket,
    batterBallsFaced,
    freeHitNext,
    dewActive,
    pitchWear,
    striker,
    bowler,
    venue,
    approach,
  } = ctx;

  const isSpin = isSpinStyle(bowler.bowlingStyle);
  const ppOvers = Math.min(6, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.floor(totalOvers * 0.75);
  const isPowerplay = over < ppOvers;
  const isDeath = over >= deathStart;

  const { runAggression, wicketRisk } = getApproachMultiplier(approach);

  // Effective batter & bowler ratings
  const effectiveBatSkill =
    (isSpin ? striker.batting.vsSpin : striker.batting.vsPace) * 0.56 +
    striker.batting.timing * 0.24 +
    striker.batting.power * 0.20;

  const effectiveBowlSkill = isSpin
    ? bowler.bowling.spin * 0.45 + bowler.bowling.accuracy * 0.35 + bowler.bowling.variations * 0.20
    : bowler.bowling.speed * 0.24 +
      bowler.bowling.swing * (isPowerplay ? 0.24 : 0.10) +
      bowler.bowling.seam * 0.20 +
      bowler.bowling.accuracy * 0.26 +
      bowler.bowling.deathSkill * (isDeath ? 0.26 : 0.06);

  // Form & smooth fatigue penalty (kicks in only above 40 fatigue)
  const formMod = (striker.form - 50) * 0.14 - (bowler.form - 50) * 0.12;
  const batFatiguePenalty = Math.max(0, striker.fatigue - 40) * 0.14;
  const bowlFatiguePenalty = Math.max(0, bowler.fatigue - 40) * 0.16;
  const fatigueMod = -batFatiguePenalty + bowlFatiguePenalty;

  const pitchFactor = venue.battingFriendly * (isSpin ? 1 / venue.spinAssist : 1 / venue.paceAssist) * (1 - pitchWear);
  const dewFactor = dewActive ? (isSpin ? 1.12 : 1.05) : 1.0;

  // Situation & chase pressure
  let pressureMod = 1.0;
  let chaseAggression = 1.0;
  const totalBallsLimit = totalOvers * 6;
  if (targetRuns !== undefined) {
    const runsNeeded = targetRuns - totalRuns;
    const ballsLeft = Math.max(1, totalBallsLimit - legalBalls);
    const rrr = (runsNeeded / ballsLeft) * 6;
    if (rrr > 11.5) {
      chaseAggression = 1.20;
      pressureMod = 1.14 - (striker.mental.composure - 65) * 0.004;
    } else if (rrr > 9.0) {
      chaseAggression = 1.10;
      pressureMod = 1.04;
    } else if (rrr < 6.5) {
      chaseAggression = 0.92;
      pressureMod = 0.88;
    }
  }

  // Strong exponential/logistic skill curves
  const rawDiff = (effectiveBatSkill - effectiveBowlSkill + formMod + fatigueMod) / 20;
  const skillWicketMult = clamp(Math.exp(-rawDiff * 0.44), 0.36, 2.35);
  const skillRunMult = clamp(Math.exp(rawDiff * 0.22), 0.65, 1.55);
  const powerMult = clamp(Math.exp(((striker.batting.power - 68) / 25) * 0.38), 0.72, 1.48);
  const boundarySizeMult = clamp(1 + (65 - venue.boundarySizeMeters) * 0.012, 0.85, 1.18);

  // Phase multipliers (Target: PP ~8-9 RPO, Middle ~7.5-8.5 RPO, Death ~10-11 RPO)
  const wicketsInHand = 10 - wickets;
  const phaseFourMult = isPowerplay ? 1.12 : isDeath ? (wicketsInHand >= 5 ? 1.28 : 1.12) : 0.88;
  const phaseSixMult = isPowerplay ? 0.96 : isDeath ? (wicketsInHand >= 5 ? 1.75 : 1.40) : 0.84;
  const phaseWicketMult = isPowerplay ? 0.90 : isDeath ? 1.16 : 0.88;

  // Collapse stabilization, settled batter survival, & bowling breakthrough pressure
  let pacingWicketMult = 1.0;
  let pacingSixMult = 1.0;
  let pacingOneMult = 1.0;

  if (ballsSinceLastWicket <= 6 || (wickets >= 3 && over < 12)) {
    const stabilize = clamp(0.65 - (striker.mental.composure - 70) * 0.004, 0.48, 0.72);
    pacingWicketMult *= stabilize;
    pacingSixMult *= 0.72;
    pacingOneMult *= 1.18;
  }

  if (batterBallsFaced >= 15 && batterBallsFaced <= 35) {
    pacingWicketMult *= 0.72;
  } else if (batterBallsFaced > 35) {
    pacingWicketMult *= 0.65;
  } else if (batterBallsFaced < 3 && over < 16) {
    pacingSixMult *= 0.78;
    pacingOneMult *= 1.08;
  }

  if (ballsSinceLastWicket >= 42) {
    pacingWicketMult *= 1.38;
  } else if (ballsSinceLastWicket >= 24) {
    pacingWicketMult *= 1.22;
  }

  // Extras
  const wideProb = Math.max(0.012, 0.034 - (bowler.bowling.accuracy - 60) * 0.0005 + (dewActive ? 0.008 : 0));
  const noBallProb = Math.max(0.003, 0.008 - (bowler.bowling.accuracy - 60) * 0.00015);
  const byeProb = 0.004;
  const legByeProb = 0.012;

  const wicketProb = freeHitNext
    ? 0.004
    : clamp(
        (0.059 * skillWicketMult * wicketRisk * pressureMod * phaseWicketMult * pacingWicketMult * (1 + pitchWear * 0.5)) /
          dewFactor,
        0.014,
        0.18
      );

  const sixProb = clamp(
    0.041 * skillRunMult * powerMult * boundarySizeMult * runAggression * chaseAggression * phaseSixMult * pacingSixMult * pitchFactor * dewFactor,
    0.008,
    0.20
  );
  const fourProb = clamp(
    0.095 * skillRunMult * boundarySizeMult * runAggression * chaseAggression * phaseFourMult * pitchFactor * dewFactor,
    0.030,
    0.25
  );
  const threeProb = 0.006;
  const twoProb = clamp(0.068 + (striker.batting.running - 65) * 0.001, 0.035, 0.11);
  const oneProb = clamp((0.35 + (striker.batting.timing - 65) * 0.0018) * pacingOneMult, 0.20, 0.48);

  const nonDotSum = wideProb + noBallProb + byeProb + legByeProb + wicketProb + sixProb + fourProb + threeProb + twoProb + oneProb;
  const dotProb = Math.max(0.10, 1 - nonDotSum);

  return {
    outcomes: ['DOT', 'ONE', 'TWO', 'THREE', 'FOUR', 'SIX', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE', 'WICKET'],
    weights: [dotProb, oneProb, twoProb, threeProb, fourProb, sixProb, wideProb, noBallProb, byeProb, legByeProb, wicketProb],
  };
}

/**
 * Shared ball outcome resolver (handles dropped catches, DRS, run-outs on either end, byes/leg-byes).
 */
export function rollAndResolveBall(params: {
  outcomes: BallOutcomeType[];
  weights: number[];
  bowler: Player;
  bowlXI: Player[];
  keeper: Player;
  freeHitNext: boolean;
  drsReviewsLeft: number;
  rng: SeededRNG;
}): ResolvedBallOutcome {
  const { outcomes, weights, bowler, bowlXI, keeper, freeHitNext, drsReviewsLeft, rng } = params;
  let outcome = rng.weightedPick(outcomes, weights);

  const isSpin = isSpinStyle(bowler.bowlingStyle);
  const avgFielding = bowlXI.reduce((s, p) => s + p.fielding.catching, 0) / Math.max(1, bowlXI.length);

  let drsReviewed = false;
  let drsOverturned = false;
  let dismissalType: DismissalType | undefined;
  let dismissedEnd: 'STRIKER' | 'NON_STRIKER' = 'STRIKER';
  let fielder: Player | undefined;
  let newDrsLeft = drsReviewsLeft;

  if (outcome === 'WICKET') {
    if (freeHitNext) {
      dismissalType = 'RUN_OUT';
    } else {
      const dismissalPool: DismissalType[] = isSpin
        ? ['CAUGHT', 'BOWLED', 'LBW', 'STUMPED', 'RUN_OUT']
        : ['CAUGHT', 'BOWLED', 'LBW', 'RUN_OUT'];
      const dWeights = isSpin ? [50, 18, 16, 10, 6] : [58, 22, 14, 6];
      dismissalType = rng.weightedPick(dismissalPool, dWeights);
    }

    if (dismissalType === 'CAUGHT') {
      const dropChance = Math.max(0.04, 0.15 - (avgFielding - 60) * 0.003);
      if (rng.chance(dropChance)) {
        outcome = rng.chance(0.6) ? 'ONE' : 'TWO';
        dismissalType = undefined;
      } else {
        fielder = rng.pick(bowlXI);
      }
    } else if (dismissalType === 'STUMPED') {
      fielder = keeper;
    } else if (dismissalType === 'RUN_OUT') {
      fielder = rng.pick(bowlXI);
      dismissedEnd = rng.chance(0.55) ? 'STRIKER' : 'NON_STRIKER';
    }

    if (outcome === 'WICKET' && newDrsLeft > 0 && (dismissalType === 'LBW' || dismissalType === 'CAUGHT') && rng.chance(0.26)) {
      drsReviewed = true;
      if (rng.chance(0.32)) {
        drsOverturned = true;
        outcome = 'DOT';
        dismissalType = undefined;
        fielder = undefined;
      } else {
        newDrsLeft--;
      }
    }
  }

  if (outcome === 'WIDE') {
    return {
      outcome,
      isLegal: false,
      runsBatter: 0,
      runsExtras: 1,
      extraType: 'WIDE',
      isWicket: false,
      dismissedEnd: 'STRIKER',
      drsReviewed,
      drsOverturned,
      freeHitNext,
      drsReviewsLeft: newDrsLeft,
    };
  }

  if (outcome === 'NO_BALL') {
    return {
      outcome,
      isLegal: false,
      runsBatter: 0,
      runsExtras: 1,
      extraType: 'NO_BALL',
      isWicket: false,
      dismissedEnd: 'STRIKER',
      drsReviewed,
      drsOverturned,
      freeHitNext: true,
      drsReviewsLeft: newDrsLeft,
    };
  }

  if (outcome === 'BYE' || outcome === 'LEG_BYE') {
    const extraRuns = rng.weightedPick([1, 2, 4], [75, 15, 10]);
    return {
      outcome,
      isLegal: true,
      runsBatter: 0,
      runsExtras: extraRuns,
      extraType: outcome === 'BYE' ? 'BYE' : 'LEG_BYE',
      isWicket: false,
      dismissedEnd: 'STRIKER',
      drsReviewed,
      drsOverturned,
      freeHitNext: false,
      drsReviewsLeft: newDrsLeft,
    };
  }

  let runsBatter = 0;
  if (outcome === 'ONE') runsBatter = 1;
  else if (outcome === 'TWO') runsBatter = 2;
  else if (outcome === 'THREE') runsBatter = 3;
  else if (outcome === 'FOUR') runsBatter = 4;
  else if (outcome === 'SIX') runsBatter = 6;
  else if (outcome === 'WICKET' && dismissalType === 'RUN_OUT') {
    runsBatter = rng.chance(0.6) ? 1 : 0; // Completed run(s) before run-out
  }

  return {
    outcome,
    isLegal: true,
    runsBatter,
    runsExtras: 0,
    isWicket: outcome === 'WICKET',
    dismissalType,
    dismissedEnd,
    fielder,
    drsReviewed,
    drsOverturned,
    freeHitNext: false,
    drsReviewsLeft: newDrsLeft,
  };
}

/**
 * Shared AI bowler selector respecting the maxOversPerBowler cap strictly.
 */
export function chooseBowlerForOver(
  over: number,
  totalOvers: number,
  bowlingTeam: Team,
  bowlers: BowlerCounter[],
  lastBowlerId: string | null,
  striker: Player,
  maxOversPerBowler: number,
  rng: SeededRNG
): BowlerCounter {
  const underCap = bowlers.filter((b) => Math.floor(b.balls / 6) < maxOversPerBowler);
  const nonConsecutive = underCap.filter((b) => b.player.id !== lastBowlerId);
  const pool = nonConsecutive.length > 0 ? nonConsecutive : underCap;

  if (pool.length === 0) {
    throw new Error(`No eligible bowlers remaining under the ${maxOversPerBowler}-over cap for ${bowlingTeam.name}.`);
  }

  const ppOvers = Math.min(6, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.floor(totalOvers * 0.75);
  const isPowerplay = over < ppOvers;
  const isDeath = over >= deathStart;
  const plan = bowlingTeam.tactics.bowlingPlan;
  const oversRemainingInInnings = Math.max(1, totalOvers - over);

  const scored = pool.map((b) => {
    const p = b.player;
    const isSpin = isSpinStyle(p.bowlingStyle);
    const oversBowled = Math.floor(b.balls / 6);
    const oversLeftForBowler = maxOversPerBowler - oversBowled;
    let score = getBowlingRating(p);

    // Prevent stranding a bowler with too many overs left at the end of innings
    if (oversLeftForBowler >= Math.ceil(oversRemainingInInnings / 2) && oversRemainingInInnings <= 4) {
      score += 25;
    }

    if (isPowerplay) {
      if (!isSpin) score += p.bowling.swing * 0.25 + 8;
      else score -= 6;
      if (plan.powerplayBowlerIds.includes(p.id)) score += 18;
    } else if (isDeath) {
      score += p.bowling.deathSkill * 0.35;
      if (isSpin) score -= 8;
      if (plan.deathBowlerIds.includes(p.id)) score += 20;
    } else {
      if (isSpin) score += 8;
      if (plan.middleBowlerIds.includes(p.id)) score += 15;
    }

    if (bowlingTeam.tactics.saveBestDeathBowler && !isDeath && p.bowling.deathSkill >= 78 && oversBowled >= 2) {
      score -= 14;
    }

    if (bowlingTeam.tactics.preferSpinVsLeftHanders && striker.battingHand === 'LHB' && p.bowlingStyle === 'OB') {
      score += 10;
    }

    if (b.balls >= 12 && b.runs / (b.balls / 6) > 11.5) {
      score -= 10;
    }

    score += rng.float(-4, 4);
    return { bowler: b, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].bowler;
}

function generateWagonWheel(outcome: BallOutcomeType, battingHand: 'RHB' | 'LHB', rng: SeededRNG): WagonWheelPoint | undefined {
  if (
    outcome === 'DOT' ||
    outcome === 'WIDE' ||
    outcome === 'NO_BALL' ||
    outcome === 'BYE' ||
    outcome === 'LEG_BYE' ||
    outcome === 'WICKET'
  ) {
    return undefined;
  }
  const runs = outcome === 'ONE' ? 1 : outcome === 'TWO' ? 2 : outcome === 'THREE' ? 3 : outcome === 'FOUR' ? 4 : 6;
  let angle = rng.int(0, 359);
  if (battingHand === 'LHB') angle = (360 - angle) % 360;
  const distancePct =
    outcome === 'SIX'
      ? rng.int(88, 100)
      : outcome === 'FOUR'
      ? rng.int(78, 92)
      : outcome === 'THREE'
      ? rng.int(60, 78)
      : outcome === 'TWO'
      ? rng.int(45, 68)
      : rng.int(22, 55);
  return {
    angleDeg: angle,
    distancePct,
    runs,
    isBoundary: runs >= 4,
  };
}

function buildCommentary(
  over: number,
  ballInOver: number,
  bowler: Player,
  batter: Player,
  outcome: BallOutcomeType,
  runsExtras: number,
  dismissalType?: DismissalType,
  fielder?: Player,
  drsOverturned?: boolean
): string {
  const ov = `${over}.${ballInOver}`;
  const bName = bowler.name.split(' ').slice(-1)[0];
  const batName = batter.name.split(' ').slice(-1)[0];

  if (drsOverturned) {
    return `${ov} ${bName} to ${batName}, HUGE APPEAL... given out! ${batName} reviews immediately — Ball-tracking shows it's missing! NOT OUT!`;
  }

  switch (outcome) {
    case 'DOT':
      return `${ov} ${bName} to ${batName}, dot ball. Tight line on off stump, defended back.`;
    case 'ONE':
      return `${ov} ${bName} to ${batName}, 1 run. Pushed into the gap for a quick single.`;
    case 'TWO':
      return `${ov} ${bName} to ${batName}, 2 runs. Worked neatly through mid-wicket, good running.`;
    case 'THREE':
      return `${ov} ${bName} to ${batName}, 3 runs! Placed in the deep, they sprint back for three.`;
    case 'FOUR':
      return `${ov} ${bName} to ${batName}, FOUR! Cracked away through the covers, races to the fence!`;
    case 'SIX':
      return `${ov} ${bName} to ${batName}, SIX! Clean strike, launched high over deep mid-wicket!`;
    case 'WIDE':
      return `${ov} ${bName} to ${batName}, WIDE. Strays down the leg side.`;
    case 'NO_BALL':
      return `${ov} ${bName} to ${batName}, NO BALL! Overstepped, free hit coming up!`;
    case 'BYE':
      return `${ov} ${bName} to ${batName}, ${runsExtras} bye${runsExtras > 1 ? 's' : ''}. Beats the bat and keeper!`;
    case 'LEG_BYE':
      return `${ov} ${bName} to ${batName}, ${runsExtras} leg bye${runsExtras > 1 ? 's' : ''}. Deflected off the pad.`;
    case 'WICKET': {
      const fName = fielder ? fielder.name.split(' ').slice(-1)[0] : 'fielder';
      if (dismissalType === 'BOWLED') return `${ov} ${bName} to ${batName}, OUT! BOWLED HIM! Timber disturbed!`;
      if (dismissalType === 'LBW') return `${ov} ${bName} to ${batName}, OUT! LBW! Plumb in front of middle stump!`;
      if (dismissalType === 'STUMPED') return `${ov} ${bName} to ${batName}, OUT! STUMPED! Beaten in flight, ${fName} whips off the bails!`;
      if (dismissalType === 'RUN_OUT') return `${ov} ${bName} to ${batName}, OUT! RUN OUT! Direct hit from ${fName} catches ${batName} short!`;
      return `${ov} ${bName} to ${batName}, OUT! CAUGHT by ${fName}! Mistimed lofted shot straight to the fielder.`;
    }
  }
}

function computeAwardsAndRatings(
  innings1: InningsScorecard,
  innings2: InningsScorecard,
  winnerId: string | null
): { playerRatings: Record<string, number>; manOfTheMatchId: string } {
  const batScoreMap = new Map<string, number>();
  const bowlScoreMap = new Map<string, number>();
  const impactMap = new Map<string, number>();

  for (const inn of [innings1, innings2]) {
    const isWinBat = inn.battingTeamId === winnerId;
    for (const b of inn.batters) {
      if (b.balls === 0 && !b.isOut) continue;
      const batDelta = b.runs * 0.06 + (b.strikeRate > 150 && b.runs >= 20 ? 1.0 : 0) + (isWinBat ? 0.4 : 0);
      batScoreMap.set(b.playerId, (batScoreMap.get(b.playerId) ?? 0) + batDelta);
      const imp = b.runs * 1.1 + b.sixes * 2 + (isWinBat ? 15 : 0);
      impactMap.set(b.playerId, (impactMap.get(b.playerId) ?? 0) + imp);
    }

    const isWinBowl = inn.bowlingTeamId === winnerId;
    for (const bw of inn.bowlers) {
      const bowlDelta = bw.wickets * 1.15 + (bw.economy < 7.0 ? 1.0 : bw.economy > 10.5 ? -0.8 : 0) + (isWinBowl ? 0.4 : 0);
      bowlScoreMap.set(bw.playerId, (bowlScoreMap.get(bw.playerId) ?? 0) + bowlDelta);
      const imp = bw.wickets * 24 + (bw.economy < 7 ? 18 : 0) + (isWinBowl ? 15 : 0);
      impactMap.set(bw.playerId, (impactMap.get(bw.playerId) ?? 0) + imp);
    }
  }

  const allPids = new Set([...batScoreMap.keys(), ...bowlScoreMap.keys()]);
  const playerRatings: Record<string, number> = {};
  for (const pid of allPids) {
    const combined = 5.0 + (batScoreMap.get(pid) ?? 0) + (bowlScoreMap.get(pid) ?? 0);
    playerRatings[pid] = clamp(Number(combined.toFixed(1)), 1.0, 10.0);
  }

  let bestImpact = -1;
  let momId = innings1.batters[0]?.playerId ?? '';
  for (const [pid, imp] of impactMap.entries()) {
    if (imp > bestImpact) {
      bestImpact = imp;
      momId = pid;
    }
  }

  return { playerRatings, manOfTheMatchId: momId };
}

function simulateInnings(params: {
  inningsNum: 1 | 2 | 3 | 4;
  battingTeam: Team;
  bowlingTeam: Team;
  batXIIds?: string[];
  batImpactIds?: string[];
  bowlXIIds?: string[];
  bowlImpactIds?: string[];
  venue: Venue;
  players: Record<string, Player>;
  totalOvers: number;
  targetRuns?: number;
  dewActive: boolean;
  pitchWear: number;
  rng: SeededRNG;
  allBalls: BallEvent[];
}): InningsScorecard {
  const {
    inningsNum,
    battingTeam,
    bowlingTeam,
    batXIIds,
    batImpactIds,
    bowlXIIds,
    bowlImpactIds,
    venue,
    players,
    totalOvers,
    targetRuns,
    dewActive,
    pitchWear,
    rng,
    allBalls,
  } = params;

  const maxOversPerBowler = totalOvers <= 2 ? 1 : Math.max(1, Math.ceil(totalOvers / 5));

  const batOrder = (batXIIds ?? battingTeam.playingXIIds).map((id) => players[id]).filter(Boolean);
  const batErrors = validateXI(battingTeam, players, batOrder.map((p) => p.id));
  if (batErrors.length > 0) {
    throw new Error(`Invalid batting XI for ${battingTeam.name}: ${batErrors.join(' ')}`);
  }

  const bowlXI = (bowlXIIds ?? bowlingTeam.playingXIIds).map((id) => players[id]).filter(Boolean);
  const bowlErrors = validateXI(bowlingTeam, players, bowlXI.map((p) => p.id));
  if (bowlErrors.length > 0) {
    throw new Error(`Invalid bowling XI for ${bowlingTeam.name}: ${bowlErrors.join(' ')}`);
  }

  const activeBowlersPool = [...bowlXI]
    .filter(isBowlerOption)
    .sort((a, b) => getBowlingRating(b) - getBowlingRating(a));

  const bowlerMap = new Map<string, BowlerCounter>();
  for (const p of activeBowlersPool) {
    bowlerMap.set(p.id, {
      player: p,
      balls: 0,
      runs: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      maidens: 0,
    });
  }

  let impactPlayerUsedId: string | undefined;
  let impactPlayerReplacedId: string | undefined;
  let bowlImpactUsed = false;

  const keeper = players[bowlingTeam.wicketkeeperId ?? ''] ?? bowlXI[0];

  const batterStats = new Map<string, BatterInnings>();
  for (const p of batOrder) {
    batterStats.set(p.id, {
      playerId: p.id,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissalText: 'not out',
      strikeRate: 0,
    });
  }

  let striker = { player: batOrder[0], runs: 0, balls: 0, fours: 0, sixes: 0 };
  let nonStriker = { player: batOrder[1], runs: 0, balls: 0, fours: 0, sixes: 0 };
  let nextBatterIdx = 2;

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let ballsSinceLastWicket = 12;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;
  let drsReviewsLeft = 2;
  let freeHitNext = false;

  const partnerships: Partnership[] = [];
  let currentPartnership: Partnership = {
    batter1Id: striker.player.id,
    batter2Id: nonStriker.player.id,
    runs: 0,
    balls: 0,
    wicketNumber: 1,
  };

  const fallOfWickets: InningsScorecard['fallOfWickets'] = [];
  const overSummaries: InningsScorecard['overSummaries'] = [];

  let lastBowlerId: string | null = null;
  const ppOvers = Math.min(6, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.floor(totalOvers * 0.75);

  for (let over = 0; over < totalOvers; over++) {
    if (wickets >= 10 || (targetRuns !== undefined && totalRuns >= targetRuns)) break;

    // Batting Impact Player check (respects 4 overseas cap)
    const batImpactCandidates = batImpactIds ?? battingTeam.impactPlayerIds;
    const batOverseasCount = batOrder.filter((p) => p.isOverseas).length;
    if (!impactPlayerUsedId && over >= 10 && wickets >= 4 && batImpactCandidates.length > 0 && nextBatterIdx < 11) {
      const subId = batImpactCandidates.find((id) => {
        const sub = players[id];
        return sub && !batOrder.some((b) => b.id === id) && (batOverseasCount < 4 || !sub.isOverseas);
      });
      const sub = subId ? players[subId] : undefined;
      if (sub) {
        const replaced = batOrder[batOrder.length - 1];
        batOrder[batOrder.length - 1] = sub;
        batterStats.set(sub.id, {
          playerId: sub.id,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          isOut: false,
          dismissalText: 'not out',
          strikeRate: 0,
        });
        impactPlayerUsedId = sub.id;
        impactPlayerReplacedId = replaced.id;
      }
    }

    // Bowling Impact Player check (2nd innings, respects 4 overseas cap)
    const bowlImpactCandidates = bowlImpactIds ?? bowlingTeam.impactPlayerIds;
    const bowlOverseasCount = bowlXI.filter((p) => p.isOverseas).length;
    if (inningsNum === 2 && !bowlImpactUsed && over >= 8 && bowlImpactCandidates.length > 0) {
      const subId = bowlImpactCandidates.find((id) => {
        const sub = players[id];
        return (
          sub &&
          isBowlerOption(sub) &&
          !bowlXI.some((b) => b.id === id) &&
          (bowlOverseasCount < 4 || !sub.isOverseas)
        );
      });
      const sub = subId ? players[subId] : undefined;
      if (sub) {
        bowlXI.push(sub);
        bowlerMap.set(sub.id, {
          player: sub,
          balls: 0,
          runs: 0,
          wickets: 0,
          wides: 0,
          noBalls: 0,
          maidens: 0,
        });
        bowlImpactUsed = true;
      }
    }

    const bowlerObj = chooseBowlerForOver(
      over,
      totalOvers,
      bowlingTeam,
      Array.from(bowlerMap.values()),
      lastBowlerId,
      striker.player,
      maxOversPerBowler,
      rng
    );
    const bowler = bowlerObj.player;

    let overRuns = 0;
    let overWickets = 0;
    let ballInOver = 0;
    let safetyCounter = 0;

    while (ballInOver < 6 && safetyCounter < 15) {
      safetyCounter++;
      if (wickets >= 10 || (targetRuns !== undefined && totalRuns >= targetRuns)) break;

      const approach =
        over < ppOvers
          ? battingTeam.tactics.powerplayApproach
          : over >= deathStart
          ? battingTeam.tactics.deathApproach
          : battingTeam.tactics.middleApproach;

      const { outcomes, weights } = computeBallProbabilities({
        over,
        totalOvers,
        legalBalls,
        wickets,
        totalRuns,
        targetRuns,
        ballsSinceLastWicket,
        batterBallsFaced: striker.balls,
        freeHitNext,
        dewActive,
        pitchWear,
        striker: striker.player,
        bowler,
        venue,
        approach,
      });

      const resolved = rollAndResolveBall({
        outcomes,
        weights,
        bowler,
        bowlXI,
        keeper,
        freeHitNext,
        drsReviewsLeft,
        rng,
      });

      freeHitNext = resolved.freeHitNext;
      drsReviewsLeft = resolved.drsReviewsLeft;

      const facingBatter = striker.player;
      const nonFacingBatter = nonStriker.player;

      if (!resolved.isLegal) {
        if (resolved.extraType === 'WIDE') {
          wides += resolved.runsExtras;
          bowlerObj.wides++;
        } else {
          noBalls += resolved.runsExtras;
          bowlerObj.noBalls++;
        }
        bowlerObj.runs += resolved.runsExtras;
        totalRuns += resolved.runsExtras;
        overRuns += resolved.runsExtras;
      } else {
        ballInOver++;
        legalBalls++;
        ballsSinceLastWicket++;
        bowlerObj.balls++;
        striker.balls++;
        currentPartnership.balls++;

        if (resolved.extraType === 'BYE') byes += resolved.runsExtras;
        else if (resolved.extraType === 'LEG_BYE') legByes += resolved.runsExtras;

        const rBat = resolved.runsBatter;
        const rExt = resolved.runsExtras;
        if (resolved.outcome === 'FOUR') striker.fours++;
        else if (resolved.outcome === 'SIX') striker.sixes++;

        striker.runs += rBat;
        totalRuns += rBat + rExt;
        overRuns += rBat + rExt;
        bowlerObj.runs += rBat; // Byes/leg-byes not charged to bowler
        currentPartnership.runs += rBat + rExt;

        const totalCompleted = rBat + rExt;
        if (totalCompleted % 2 === 1) {
          [striker, nonStriker] = [nonStriker, striker];
        }

        if (resolved.isWicket && resolved.dismissalType) {
          wickets++;
          overWickets++;
          ballsSinceLastWicket = 0;
          if (resolved.dismissalType !== 'RUN_OUT') {
            bowlerObj.wickets++;
          }

          // Determine which batter was dismissed (striker vs non-striker on run-out)
          const outBatterObj =
            resolved.dismissedEnd === 'NON_STRIKER'
              ? nonStriker.player.id === nonFacingBatter.id
                ? nonStriker
                : striker
              : striker.player.id === facingBatter.id
              ? striker
              : nonStriker;

          const bStat = batterStats.get(outBatterObj.player.id)!;
          bStat.runs = outBatterObj.runs;
          bStat.balls = outBatterObj.balls;
          bStat.fours = outBatterObj.fours;
          bStat.sixes = outBatterObj.sixes;
          bStat.isOut = true;
          bStat.dismissalType = resolved.dismissalType;
          bStat.bowlerId = bowler.id;
          bStat.fielderId = resolved.fielder?.id;
          bStat.strikeRate = outBatterObj.balls > 0 ? Number(((outBatterObj.runs / outBatterObj.balls) * 100).toFixed(1)) : 0;
          bStat.dismissalText =
            resolved.dismissalType === 'BOWLED'
              ? `b ${bowler.name}`
              : resolved.dismissalType === 'LBW'
              ? `lbw b ${bowler.name}`
              : resolved.dismissalType === 'STUMPED'
              ? `st ${resolved.fielder?.name ?? 'wk'} b ${bowler.name}`
              : resolved.dismissalType === 'RUN_OUT'
              ? `run out (${resolved.fielder?.name ?? 'sub'})`
              : `c ${resolved.fielder?.name ?? 'sub'} b ${bowler.name}`;

          fallOfWickets.push({
            wicket: wickets,
            runs: totalRuns,
            overText: formatOvers(legalBalls),
            batterId: outBatterObj.player.id,
          });

          partnerships.push({ ...currentPartnership });

          if (nextBatterIdx < batOrder.length) {
            const nextP = batOrder[nextBatterIdx++];
            const fresh = { player: nextP, runs: 0, balls: 0, fours: 0, sixes: 0 };
            if (outBatterObj === striker) striker = fresh;
            else nonStriker = fresh;

            currentPartnership = {
              batter1Id: striker.player.id,
              batter2Id: nonStriker.player.id,
              runs: 0,
              balls: 0,
              wicketNumber: wickets + 1,
            };
          }
        }
      }

      const commentary = buildCommentary(
        over,
        Math.max(1, ballInOver),
        bowler,
        facingBatter,
        resolved.outcome,
        resolved.runsExtras,
        resolved.dismissalType,
        resolved.fielder,
        resolved.drsOverturned
      );

      allBalls.push({
        innings: inningsNum,
        over,
        ballInOver: Math.max(1, ballInOver),
        batterId: facingBatter.id,
        nonStrikerId: nonFacingBatter.id,
        bowlerId: bowler.id,
        outcome: resolved.outcome,
        runsBatter: resolved.runsBatter,
        runsExtras: resolved.runsExtras,
        extraType: resolved.extraType,
        isWicket: resolved.isWicket,
        dismissalType: resolved.dismissalType,
        fielderId: resolved.fielder?.id,
        drsReviewed: resolved.drsReviewed,
        drsOverturned: resolved.drsOverturned,
        commentary,
        wagonWheel: generateWagonWheel(resolved.outcome, facingBatter.battingHand, rng),
      });
    }

    if (overRuns === 0 && ballInOver === 6) {
      bowlerObj.maidens++;
    }

    overSummaries.push({
      over: over + 1,
      runs: overRuns,
      wickets: overWickets,
      totalRuns,
    });

    [striker, nonStriker] = [nonStriker, striker];
    lastBowlerId = bowler.id;
  }

  for (const active of [striker, nonStriker]) {
    const st = batterStats.get(active.player.id);
    if (st && !st.isOut) {
      st.runs = active.runs;
      st.balls = active.balls;
      st.fours = active.fours;
      st.sixes = active.sixes;
      st.strikeRate = active.balls > 0 ? Number(((active.runs / active.balls) * 100).toFixed(1)) : 0;
    }
  }
  if (currentPartnership.balls > 0 && wickets < 10) {
    partnerships.push({ ...currentPartnership });
  }

  const bowlers: BowlerSpell[] = Array.from(bowlerMap.values())
    .filter((b) => b.balls > 0 || b.wides > 0 || b.noBalls > 0)
    .map((b) => ({
      playerId: b.player.id,
      balls: b.balls,
      oversText: formatOvers(b.balls),
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      wides: b.wides,
      noBalls: b.noBalls,
      economy: b.balls > 0 ? Number(((b.runs / b.balls) * 6).toFixed(2)) : 0,
    }));

  return {
    battingTeamId: battingTeam.id,
    bowlingTeamId: bowlingTeam.id,
    totalRuns,
    wickets,
    balls: legalBalls,
    oversText: formatOvers(legalBalls),
    extras: {
      wides,
      noBalls,
      byes,
      legByes,
      total: wides + noBalls + byes + legByes,
    },
    batters: Array.from(batterStats.values()),
    bowlers,
    partnerships,
    fallOfWickets,
    overSummaries,
    impactPlayerUsedId,
    impactPlayerReplacedId,
    dewActive,
    targetRuns,
  };
}

export function simulateMatch(input: MatchInput): MatchResult {
  const { matchId, seasonNumber, stage, homeTeam, awayTeam, venue, players, rng } = input;
  const allBalls: BallEvent[] = [];

  const tossWinner = rng.chance(0.5) ? homeTeam : awayTeam;
  const tossLoser = tossWinner.id === homeTeam.id ? awayTeam : homeTeam;
  const dewExpected = rng.chance(venue.dewFactor);
  const tossDecision: 'BAT' | 'BOWL' =
    dewExpected || venue.battingFriendly >= 1.05 ? (rng.chance(0.72) ? 'BOWL' : 'BAT') : rng.chance(0.55) ? 'BOWL' : 'BAT';

  const batFirst = tossDecision === 'BAT' ? tossWinner : tossLoser;
  const bowlFirst = tossDecision === 'BAT' ? tossLoser : tossWinner;

  const batFirstPlan = resolveTeamXIForToss(batFirst, true, players);
  const bowlFirstPlan = resolveTeamXIForToss(bowlFirst, false, players);

  const rainAffected = rng.chance(0.04);
  const totalOvers = rainAffected ? rng.pick([15, 16, 18]) : 20;

  const innings1 = simulateInnings({
    inningsNum: 1,
    battingTeam: batFirst,
    bowlingTeam: bowlFirst,
    batXIIds: batFirstPlan.xiIds,
    batImpactIds: batFirstPlan.impactIds,
    bowlXIIds: bowlFirstPlan.xiIds,
    bowlImpactIds: bowlFirstPlan.impactIds,
    venue,
    players,
    totalOvers,
    dewActive: false,
    pitchWear: 0,
    rng,
    allBalls,
  });

  const targetRuns = rainAffected ? Math.round(innings1.totalRuns * 1.02) + 1 : innings1.totalRuns + 1;

  const innings2 = simulateInnings({
    inningsNum: 2,
    battingTeam: bowlFirst,
    bowlingTeam: batFirst,
    batXIIds: bowlFirstPlan.xiIds,
    batImpactIds: bowlFirstPlan.impactIds,
    bowlXIIds: batFirstPlan.xiIds,
    bowlImpactIds: batFirstPlan.impactIds,
    venue,
    players,
    totalOvers,
    targetRuns,
    dewActive: dewExpected,
    pitchWear: 0.08,
    rng,
    allBalls,
  });

  let winnerId: string | null = null;
  let marginText = '';
  let superOverPlayed = false;

  if (innings2.totalRuns >= targetRuns) {
    winnerId = bowlFirst.id;
    const wicketsRemaining = 10 - innings2.wickets;
    marginText = `${bowlFirst.shortName} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
  } else if (innings2.totalRuns < targetRuns - 1) {
    winnerId = batFirst.id;
    const runMargin = targetRuns - 1 - innings2.totalRuns;
    marginText = `${batFirst.shortName} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
  } else {
    superOverPlayed = true;
    const so1 = simulateInnings({
      inningsNum: 3,
      battingTeam: bowlFirst,
      bowlingTeam: batFirst,
      batXIIds: bowlFirstPlan.xiIds,
      bowlXIIds: batFirstPlan.xiIds,
      venue,
      players,
      totalOvers: 1,
      dewActive: dewExpected,
      pitchWear: 0.08,
      rng,
      allBalls,
    });
    const so2 = simulateInnings({
      inningsNum: 4,
      battingTeam: batFirst,
      bowlingTeam: bowlFirst,
      batXIIds: batFirstPlan.xiIds,
      bowlXIIds: bowlFirstPlan.xiIds,
      venue,
      players,
      totalOvers: 1,
      targetRuns: so1.totalRuns + 1,
      dewActive: dewExpected,
      pitchWear: 0.08,
      rng,
      allBalls,
    });

    if (so2.totalRuns > so1.totalRuns) {
      winnerId = batFirst.id;
      marginText = `${batFirst.shortName} won via Super Over (${so2.totalRuns} vs ${so1.totalRuns})`;
    } else if (so1.totalRuns > so2.totalRuns) {
      winnerId = bowlFirst.id;
      marginText = `${bowlFirst.shortName} won via Super Over (${so1.totalRuns} vs ${so2.totalRuns})`;
    } else {
      winnerId = rng.chance(0.5) ? batFirst.id : bowlFirst.id;
      marginText = `${winnerId === batFirst.id ? batFirst.shortName : bowlFirst.shortName} won on Super Over boundary count`;
    }
  }

  const { playerRatings, manOfTheMatchId } = computeAwardsAndRatings(innings1, innings2, winnerId);

  return {
    matchId,
    seasonNumber,
    stage,
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    venueId: venue.id,
    tossWinnerId: tossWinner.id,
    tossDecision,
    rainAffected,
    reducedOvers: rainAffected ? totalOvers : undefined,
    superOverPlayed,
    innings1,
    innings2,
    winnerId,
    marginText,
    manOfTheMatchId,
    playerRatings,
    balls: allBalls,
  };
}

// ============================================================================
// Interactive Live Ball-by-Ball Match Session (Unified with Quick Sim)
// ============================================================================

export interface LiveInningsState {
  inningsNum: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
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
}

export interface LiveMatchState {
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
  rngState: number;
  finishedResult: MatchResult | null;
}

function createLiveInnings(
  inningsNum: 1 | 2,
  battingTeam: Team,
  bowlingTeam: Team,
  players: Record<string, Player>,
  dewActive: boolean,
  targetRuns: number | undefined,
  rng: SeededRNG
): LiveInningsState {
  const batPlan = resolveTeamXIForToss(battingTeam, inningsNum === 1, players);
  const bowlPlan = resolveTeamXIForToss(bowlingTeam, inningsNum === 2, players);

  const batOrder = batPlan.xiIds.map((id) => players[id]).filter(Boolean);
  const batOrderIds = batOrder.map((p) => p.id);

  const bowlXI = bowlPlan.xiIds.map((id) => players[id]).filter(Boolean);
  const bowlXIIds = bowlXI.map((p) => p.id);

  const sortedBowlers = [...bowlXI]
    .filter(isBowlerOption)
    .sort((a, b) => getBowlingRating(b) - getBowlingRating(a));

  const bowlerStats: LiveInningsState['bowlerStats'] = {};
  for (const p of sortedBowlers) {
    bowlerStats[p.id] = { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 };
  }

  const batterStats: Record<string, BatterInnings> = {};
  for (const p of batOrder) {
    batterStats[p.id] = {
      playerId: p.id,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissalText: 'not out',
      strikeRate: 0,
    };
  }

  const openingBowler = sortedBowlers.find((p) => !isSpinStyle(p.bowlingStyle)) ?? sortedBowlers[0];

  return {
    inningsNum,
    battingTeamId: battingTeam.id,
    bowlingTeamId: bowlingTeam.id,
    batOrderIds,
    bowlXIIds,
    strikerId: batOrderIds[0],
    nonStrikerId: batOrderIds[1],
    nextBatterIdx: 2,
    currentBowlerId: openingBowler.id,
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
    currentPartnership: {
      batter1Id: batOrderIds[0],
      batter2Id: batOrderIds[1],
      runs: 0,
      balls: 0,
      wicketNumber: 1,
    },
    fallOfWickets: [],
    overSummaries: [],
    currentOverBalls: [],
    freeHitNext: false,
    drsReviewsLeft: 2,
    dewActive,
    targetRuns,
    completed: false,
  };
}

export function initLiveMatch(input: MatchInput): LiveMatchState {
  const { matchId, seasonNumber, stage, homeTeam, awayTeam, venue, players, rng } = input;
  const tossWinner = rng.chance(0.5) ? homeTeam : awayTeam;
  const tossLoser = tossWinner.id === homeTeam.id ? awayTeam : homeTeam;
  const dewExpected = rng.chance(venue.dewFactor);
  const tossDecision: 'BAT' | 'BOWL' =
    dewExpected || venue.battingFriendly >= 1.05 ? (rng.chance(0.72) ? 'BOWL' : 'BAT') : rng.chance(0.55) ? 'BOWL' : 'BAT';

  const batFirst = tossDecision === 'BAT' ? tossWinner : tossLoser;
  const bowlFirst = tossDecision === 'BAT' ? tossLoser : tossWinner;

  const inn1 = createLiveInnings(1, batFirst, bowlFirst, players, false, undefined, rng);

  return {
    matchId,
    seasonNumber,
    stage,
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    venueId: venue.id,
    tossWinnerId: tossWinner.id,
    tossDecision,
    totalOvers: 20,
    dewExpected,
    currentInnings: 1,
    innings1: inn1,
    innings2: null,
    balls: [],
    awaitingBowlerSelection: false,
    liveBattingApproach: null,
    liveFieldPreset: null,
    rngState: rng.getState(),
    finishedResult: null,
  };
}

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
  if (inn.currentPartnership.balls > 0 && inn.wickets < 10) {
    partnerships.push({ ...inn.currentPartnership });
  }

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
  };
}

export function getEligibleLiveBowlers(live: LiveMatchState): string[] {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2!;
  const maxBalls = Math.ceil(live.totalOvers / 5) * 6;
  const underCap = Object.entries(inn.bowlerStats)
    .filter(([, st]) => st.balls < maxBalls)
    .map(([pid]) => pid);
  const nonConsecutive = underCap.filter((pid) => pid !== inn.lastBowlerId);
  return nonConsecutive.length > 0 ? nonConsecutive : underCap;
}

export function getAvailableNextBatters(live: LiveMatchState): string[] {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn) return [];
  return inn.batOrderIds.filter(
    (pid) => pid !== inn.strikerId && pid !== inn.nonStrikerId && !inn.batterStats[pid]?.isOut
  );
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
  const chosenId = batterId && available.includes(batterId) ? batterId : available[0];
  if (inn.strikerId === live.dismissedBatterId) {
    inn.strikerId = chosenId;
  } else if (inn.nonStrikerId === live.dismissedBatterId) {
    inn.nonStrikerId = chosenId;
  } else {
    inn.strikerId = chosenId;
  }
  inn.currentPartnership = {
    batter1Id: inn.strikerId,
    batter2Id: inn.nonStrikerId,
    runs: 0,
    balls: 0,
    wicketNumber: inn.wickets + 1,
  };
  live.awaitingBatterSelection = false;
  live.dismissedBatterId = undefined;
}

export function applyUserImpactSub(
  live: LiveMatchState,
  userTeamId: string,
  subId: string,
  replacedId: string
): void {
  if (live.userImpactSub) return;
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn) return;

  live.userImpactSub = { subId, replacedId };
  inn.impactPlayerUsedId = subId;
  inn.impactPlayerReplacedId = replacedId;

  if (inn.battingTeamId === userTeamId) {
    const idx = inn.batOrderIds.indexOf(replacedId);
    if (idx >= 0) inn.batOrderIds[idx] = subId;
    const oldStat = inn.batterStats[replacedId];
    if (oldStat && oldStat.balls === 0 && !oldStat.isOut) {
      delete inn.batterStats[replacedId];
    }
    inn.batterStats[subId] = {
      playerId: subId,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      isOut: false,
      dismissalText: 'not out',
      strikeRate: 0,
    };
  } else if (inn.bowlingTeamId === userTeamId) {
    const idx = inn.bowlXIIds.indexOf(replacedId);
    if (idx >= 0) inn.bowlXIIds[idx] = subId;
    if (inn.bowlerStats[replacedId] && inn.bowlerStats[replacedId].balls === 0) {
      delete inn.bowlerStats[replacedId];
    }
    inn.bowlerStats[subId] = { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 };
  }
}

export function stepLiveBall(
  live: LiveMatchState,
  teams: Record<string, Team>,
  players: Record<string, Player>,
  venue: Venue,
  userTeamId: string
): LiveMatchState {
  if (live.finishedResult) return live;
  const rng = new SeededRNG(live.rngState);

  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2!;
  const battingTeam = teams[inn.battingTeamId];
  const bowlingTeam = teams[inn.bowlingTeamId];
  const striker = players[inn.strikerId];
  const nonStriker = players[inn.nonStrikerId];
  const bowler = players[inn.currentBowlerId];

  if (!striker || !nonStriker || !bowler) return live;

  const ppOvers = Math.min(6, Math.ceil(live.totalOvers * 0.3));
  const deathStart = Math.floor(live.totalOvers * 0.75);
  const pitchWear = inn.inningsNum === 2 ? 0.08 : 0;

  const approach =
    inn.battingTeamId === userTeamId && live.liveBattingApproach
      ? live.liveBattingApproach
      : inn.over < ppOvers
      ? battingTeam.tactics.powerplayApproach
      : inn.over >= deathStart
      ? battingTeam.tactics.deathApproach
      : battingTeam.tactics.middleApproach;

  const stBat = inn.batterStats[striker.id];
  const { outcomes, weights } = computeBallProbabilities({
    over: inn.over,
    totalOvers: live.totalOvers,
    legalBalls: inn.legalBalls,
    wickets: inn.wickets,
    totalRuns: inn.totalRuns,
    targetRuns: inn.targetRuns,
    ballsSinceLastWicket: inn.ballsSinceLastWicket ?? 12,
    batterBallsFaced: stBat?.balls ?? 0,
    freeHitNext: inn.freeHitNext,
    dewActive: inn.dewActive,
    pitchWear,
    striker,
    bowler,
    venue,
    approach,
  });

  const bowlXI = inn.bowlXIIds.map((id) => players[id]).filter(Boolean);
  const keeper = players[bowlingTeam.wicketkeeperId ?? ''] ?? bowlXI[0];

  const resolved = rollAndResolveBall({
    outcomes,
    weights,
    bowler,
    bowlXI,
    keeper,
    freeHitNext: inn.freeHitNext,
    drsReviewsLeft: inn.drsReviewsLeft,
    rng,
  });

  inn.freeHitNext = resolved.freeHitNext;
  inn.drsReviewsLeft = resolved.drsReviewsLeft;

  const facingBatter = striker;
  const nonFacingBatter = nonStriker;
  const bwStat = inn.bowlerStats[bowler.id];

  if (!resolved.isLegal) {
    if (resolved.extraType === 'WIDE') {
      inn.extras.wides += resolved.runsExtras;
      bwStat.wides++;
      inn.currentOverBalls.push('Wd');
    } else {
      inn.extras.noBalls += resolved.runsExtras;
      bwStat.noBalls++;
      inn.currentOverBalls.push('NB');
    }
    inn.extras.total += resolved.runsExtras;
    bwStat.runs += resolved.runsExtras;
    inn.totalRuns += resolved.runsExtras;
    inn.overRuns += resolved.runsExtras;
  } else {
    inn.ballInOver++;
    inn.legalBalls++;
    inn.ballsSinceLastWicket = (inn.ballsSinceLastWicket ?? 12) + 1;
    bwStat.balls++;
    stBat.balls++;
    inn.currentPartnership.balls++;

    if (resolved.extraType === 'BYE') {
      inn.extras.byes += resolved.runsExtras;
      inn.extras.total += resolved.runsExtras;
    } else if (resolved.extraType === 'LEG_BYE') {
      inn.extras.legByes += resolved.runsExtras;
      inn.extras.total += resolved.runsExtras;
    }

    const rBat = resolved.runsBatter;
    const rExt = resolved.runsExtras;
    if (resolved.outcome === 'FOUR') stBat.fours++;
    else if (resolved.outcome === 'SIX') stBat.sixes++;

    stBat.runs += rBat;
    stBat.strikeRate = stBat.balls > 0 ? Number(((stBat.runs / stBat.balls) * 100).toFixed(1)) : 0;
    inn.totalRuns += rBat + rExt;
    inn.overRuns += rBat + rExt;
    bwStat.runs += rBat;
    inn.currentPartnership.runs += rBat + rExt;

    inn.currentOverBalls.push(
      resolved.isWicket
        ? 'W'
        : resolved.outcome === 'DOT'
        ? '•'
        : resolved.extraType === 'BYE'
        ? `${rExt}B`
        : resolved.extraType === 'LEG_BYE'
        ? `${rExt}LB`
        : String(rBat)
    );

    if ((rBat + rExt) % 2 === 1) {
      [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
    }

    if (resolved.isWicket && resolved.dismissalType) {
      inn.wickets++;
      inn.overWickets++;
      inn.ballsSinceLastWicket = 0;
      if (resolved.dismissalType !== 'RUN_OUT') bwStat.wickets++;

      const dismissedId = resolved.dismissedEnd === 'NON_STRIKER' ? nonFacingBatter.id : facingBatter.id;
      const outStat = inn.batterStats[dismissedId];
      if (outStat) {
        outStat.isOut = true;
        outStat.dismissalType = resolved.dismissalType;
        outStat.bowlerId = bowler.id;
        outStat.fielderId = resolved.fielder?.id;
        outStat.dismissalText =
          resolved.dismissalType === 'BOWLED'
            ? `b ${bowler.name}`
            : resolved.dismissalType === 'LBW'
            ? `lbw b ${bowler.name}`
            : resolved.dismissalType === 'STUMPED'
            ? `st ${resolved.fielder?.name ?? 'wk'} b ${bowler.name}`
            : resolved.dismissalType === 'RUN_OUT'
            ? `run out (${resolved.fielder?.name ?? 'sub'})`
            : `c ${resolved.fielder?.name ?? 'sub'} b ${bowler.name}`;
      }

      inn.fallOfWickets.push({
        wicket: inn.wickets,
        runs: inn.totalRuns,
        overText: formatOvers(inn.legalBalls),
        batterId: dismissedId,
      });
      inn.partnerships.push({ ...inn.currentPartnership });

      const availableBatters = inn.batOrderIds.filter(
        (pid) => pid !== inn.strikerId && pid !== inn.nonStrikerId && !inn.batterStats[pid]?.isOut
      );
      if (inn.wickets < 10 && availableBatters.length > 0) {
        if (inn.battingTeamId === userTeamId) {
          live.awaitingBatterSelection = true;
          live.dismissedBatterId = dismissedId;
        } else {
          const nextId = availableBatters[0];
          if (inn.strikerId === dismissedId) inn.strikerId = nextId;
          else inn.nonStrikerId = nextId;
          inn.currentPartnership = {
            batter1Id: inn.strikerId,
            batter2Id: inn.nonStrikerId,
            runs: 0,
            balls: 0,
            wicketNumber: inn.wickets + 1,
          };
        }
      }
    }
  }

  const commentary = buildCommentary(
    inn.over,
    Math.max(1, inn.ballInOver),
    bowler,
    facingBatter,
    resolved.outcome,
    resolved.runsExtras,
    resolved.dismissalType,
    resolved.fielder,
    resolved.drsOverturned
  );

  live.balls.push({
    innings: inn.inningsNum,
    over: inn.over,
    ballInOver: Math.max(1, inn.ballInOver),
    batterId: facingBatter.id,
    nonStrikerId: nonFacingBatter.id,
    bowlerId: bowler.id,
    outcome: resolved.outcome,
    runsBatter: resolved.runsBatter,
    runsExtras: resolved.runsExtras,
    extraType: resolved.extraType,
    isWicket: resolved.isWicket,
    dismissalType: resolved.dismissalType,
    fielderId: resolved.fielder?.id,
    drsReviewed: resolved.drsReviewed,
    drsOverturned: resolved.drsOverturned,
    commentary,
    wagonWheel: generateWagonWheel(resolved.outcome, facingBatter.battingHand, rng),
  });

  // End of over
  if (resolved.isLegal && inn.ballInOver === 6) {
    if (inn.overRuns === 0) bwStat.maidens++;
    inn.overSummaries.push({
      over: inn.over + 1,
      runs: inn.overRuns,
      wickets: inn.overWickets,
      totalRuns: inn.totalRuns,
    });
    inn.over++;
    inn.ballInOver = 0;
    inn.overRuns = 0;
    inn.overWickets = 0;
    inn.currentOverBalls = [];
    inn.lastBowlerId = inn.currentBowlerId;
    [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];

    // Pick next bowler using chooseBowlerForOver for AI, or pause for user
    if (inn.over < live.totalOvers && inn.wickets < 10) {
      if (inn.bowlingTeamId === userTeamId) {
        live.awaitingBowlerSelection = true;
      } else {
        const counters: BowlerCounter[] = Object.entries(inn.bowlerStats).map(([pid, st]) => ({
          player: players[pid],
          ...st,
        }));
        const chosen = chooseBowlerForOver(
          inn.over,
          live.totalOvers,
          bowlingTeam,
          counters,
          inn.lastBowlerId,
          players[inn.strikerId],
          Math.ceil(live.totalOvers / 5),
          rng
        );
        inn.currentBowlerId = chosen.player.id;
      }
    }
  }

  // Check innings end
  const chased = inn.targetRuns !== undefined && inn.totalRuns >= inn.targetRuns;
  if (inn.wickets >= 10 || inn.over >= live.totalOvers || chased) {
    inn.completed = true;
    live.awaitingBowlerSelection = false;
    live.awaitingBatterSelection = false;
    live.dismissedBatterId = undefined;
    if (live.currentInnings === 1) {
      live.currentInnings = 2;
      const batSecond = teams[inn.bowlingTeamId];
      const bowlSecond = teams[inn.battingTeamId];
      live.innings2 = createLiveInnings(2, batSecond, bowlSecond, players, live.dewExpected, inn.totalRuns + 1, rng);
      if (live.userImpactSub) {
        const { subId, replacedId } = live.userImpactSub;
        const inn2 = live.innings2;
        if (inn2.battingTeamId === userTeamId) {
          const idx = inn2.batOrderIds.indexOf(replacedId);
          const swapIdx = idx >= 0 ? idx : inn2.batOrderIds.length - 1;
          const actualReplaced = inn2.batOrderIds[swapIdx];
          inn2.batOrderIds[swapIdx] = subId;
          if (actualReplaced) delete inn2.batterStats[actualReplaced];
          inn2.batterStats[subId] = {
            playerId: subId,
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            isOut: false,
            dismissalText: 'not out',
            strikeRate: 0,
          };
          if (inn2.strikerId === actualReplaced) inn2.strikerId = subId;
          if (inn2.nonStrikerId === actualReplaced) inn2.nonStrikerId = subId;
          inn2.currentPartnership = {
            batter1Id: inn2.strikerId,
            batter2Id: inn2.nonStrikerId,
            runs: 0,
            balls: 0,
            wicketNumber: 1,
          };
        } else if (inn2.bowlingTeamId === userTeamId) {
          const idx = inn2.bowlXIIds.indexOf(replacedId);
          const swapIdx = idx >= 0 ? idx : inn2.bowlXIIds.length - 1;
          const actualReplaced = inn2.bowlXIIds[swapIdx];
          inn2.bowlXIIds[swapIdx] = subId;
          if (actualReplaced) delete inn2.bowlerStats[actualReplaced];
          inn2.bowlerStats[subId] = { balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 };
          if (inn2.currentBowlerId === actualReplaced) {
            const alt = Object.keys(inn2.bowlerStats).find((id) => id !== subId) ?? subId;
            inn2.currentBowlerId = alt;
          }
        }
      }
    } else {
      const sc1 = liveInningsToScorecard(live.innings1);
      const sc2 = liveInningsToScorecard(live.innings2!);
      const target = sc1.totalRuns + 1;
      let winnerId: string | null = null;
      let marginText = '';
      let superOverPlayed = false;

      if (sc2.totalRuns >= target) {
        winnerId = sc2.battingTeamId;
        const wRem = 10 - sc2.wickets;
        marginText = `${teams[winnerId].shortName} won by ${wRem} wicket${wRem === 1 ? '' : 's'}`;
      } else if (sc2.totalRuns < sc1.totalRuns) {
        winnerId = sc1.battingTeamId;
        const rRem = sc1.totalRuns - sc2.totalRuns;
        marginText = `${teams[winnerId].shortName} won by ${rRem} run${rRem === 1 ? '' : 's'}`;
      } else {
        // Real 1-over Super Over simulation
        superOverPlayed = true;
        const batFirstTeam = teams[sc1.battingTeamId];
        const bowlFirstTeam = teams[sc2.battingTeamId];
        const soBalls: BallEvent[] = [];
        const so1 = simulateInnings({
          inningsNum: 3,
          battingTeam: bowlFirstTeam,
          bowlingTeam: batFirstTeam,
          batXIIds: live.innings2!.batOrderIds,
          bowlXIIds: live.innings1.bowlXIIds,
          venue,
          players,
          totalOvers: 1,
          dewActive: live.dewExpected,
          pitchWear: 0.08,
          rng,
          allBalls: soBalls,
        });
        const so2 = simulateInnings({
          inningsNum: 4,
          battingTeam: batFirstTeam,
          bowlingTeam: bowlFirstTeam,
          batXIIds: live.innings1.batOrderIds,
          bowlXIIds: live.innings2!.bowlXIIds,
          venue,
          players,
          totalOvers: 1,
          targetRuns: so1.totalRuns + 1,
          dewActive: live.dewExpected,
          pitchWear: 0.08,
          rng,
          allBalls: soBalls,
        });
        live.balls.push(...soBalls);
        if (so2.totalRuns > so1.totalRuns) {
          winnerId = batFirstTeam.id;
          marginText = `${batFirstTeam.shortName} won via Super Over (${so2.totalRuns} vs ${so1.totalRuns})`;
        } else if (so1.totalRuns > so2.totalRuns) {
          winnerId = bowlFirstTeam.id;
          marginText = `${bowlFirstTeam.shortName} won via Super Over (${so1.totalRuns} vs ${so2.totalRuns})`;
        } else {
          winnerId = rng.chance(0.5) ? batFirstTeam.id : bowlFirstTeam.id;
          marginText = `${teams[winnerId].shortName} won on Super Over boundary count`;
        }
      }

      const { playerRatings, manOfTheMatchId } = computeAwardsAndRatings(sc1, sc2, winnerId);

      live.finishedResult = {
        matchId: live.matchId,
        seasonNumber: live.seasonNumber,
        stage: live.stage,
        homeTeamId: live.homeTeamId,
        awayTeamId: live.awayTeamId,
        venueId: live.venueId,
        tossWinnerId: live.tossWinnerId,
        tossDecision: live.tossDecision,
        rainAffected: false,
        superOverPlayed,
        innings1: sc1,
        innings2: sc2,
        winnerId,
        marginText,
        manOfTheMatchId,
        playerRatings,
        balls: live.balls,
      };
    }
  }

  live.rngState = rng.getState();
  return live;
}
