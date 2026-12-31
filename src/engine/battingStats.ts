import {
  BattingSplit,
  BattingStatProfile,
  LiveBattingSplit,
  MatchupRel,
  Player,
  PlayerRole,
  StatDerivedBatting,
  StatMatchup,
} from './types';
import { ensureRatingLayers, recomputeRatings, setBaseRating } from './ratingLayers';

/**
 * Stat-driven batting model.
 *
 * Source of truth: real career splits vs pace and vs spin (+ live in-game accrual).
 *   stats --(Bayesian shrinkage)--> per-ball rates --> StatMatchup  (used by the match engine)
 *                                                  \-> ratings 1-99 (used by UI, auction, selection)
 *
 * No batting stat is ever derived from a rating, so there is no circularity.
 */

type BowlerKind = 'pace' | 'spin';
type RoleGroup = 'bat' | 'ar' | 'bowler';

interface RateSet {
  wicket: number; // dismissals per ball
  four: number;   // fours per ball
  six: number;    // sixes per ball
  rot: number;    // share of balls that are not dots and not boundaries (1s, 2s, 3s)
  rpb: number;    // runs per ball
}

// League-wide baseline per ball (all 465 players in the IPL 2027 pool, ball-weighted).
const LEAGUE: Record<BowlerKind, RateSet> = {
  pace: { wicket: 0.0543, four: 0.1214, six: 0.04746, rot: 0.4383, rpb: 1.3775 },
  spin: { wicket: 0.0537, four: 0.1225, six: 0.04772, rot: 0.4988, rpb: 1.3902 },
};

// Priors by role group: what we assume about a batter before seeing (much of) his data.
const PRIORS: Record<RoleGroup, Record<BowlerKind, RateSet>> = {
  bat: {
    pace: { wicket: 0.0483, four: 0.1257, six: 0.0533, rot: 0.4242, rpb: 1.444 },
    spin: { wicket: 0.0479, four: 0.1264, six: 0.0534, rot: 0.4894, rpb: 1.451 },
  },
  ar: {
    pace: { wicket: 0.0536, four: 0.1156, six: 0.0403, rot: 0.4552, rpb: 1.311 },
    spin: { wicket: 0.0525, four: 0.1181, six: 0.0414, rot: 0.5064, rpb: 1.338 },
  },
  bowler: {
    pace: { wicket: 0.0889, four: 0.1167, six: 0.0391, rot: 0.4595, rpb: 1.233 },
    spin: { wicket: 0.089, four: 0.1156, six: 0.0372, rot: 0.5249, rpb: 1.227 },
  },
};

// Prior strength in balls: how many balls of "group average" we blend in.
// Dismissals are rare/noisy so they need the strongest shrinkage.
const K_WICKET = 150;
const K_BOUNDARY = 120;
const K_ROT = 80;
const K_RPB = 120;

// Rating scale anchors (see deriveBattingFromProfile).
const LEAGUE_AVG = 25.4;
const LEAGUE_SR = 137.8;

export function roleGroup(role: PlayerRole): RoleGroup {
  if (role === 'PACE_BOWLER' || role === 'SPIN_BOWLER') return 'bowler';
  if (role === 'ALL_ROUNDER_PACE' || role === 'ALL_ROUNDER_SPIN') return 'ar';
  return 'bat';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function shrink(events: number, balls: number, prior: number, k: number): number {
  return (events + prior * k) / (balls + k);
}

export function emptyLive(): LiveBattingSplit {
  return { runs: 0, balls: 0, dismissals: 0, fours: 0, sixes: 0, dots: 0 };
}

/** Career split + live accrual → shrunk per-ball rates. */
function effectiveRates(split: BattingSplit, live: LiveBattingSplit, prior: RateSet): RateSet & { balls: number } {
  const balls = split.ballsFaced + live.balls;
  const dismissals = split.dismissals + live.dismissals;
  const fours = split.fours + live.fours;
  const sixes = split.sixes + live.sixes;
  const dots = split.dotBalls + live.dots;
  const runs = split.runs + live.runs;
  const rotBalls = Math.max(0, balls - dots - fours - sixes);
  return {
    balls,
    wicket: shrink(dismissals, balls, prior.wicket, K_WICKET),
    four: shrink(fours, balls, prior.four, K_BOUNDARY),
    six: shrink(sixes, balls, prior.six, K_BOUNDARY),
    rot: shrink(rotBalls, balls, prior.rot, K_ROT),
    rpb: shrink(runs, balls, prior.rpb, K_RPB),
  };
}

function toRel(r: RateSet & { balls: number }, league: RateSet): MatchupRel {
  // Bound serialized precision of derived ratios while retaining the original ball counts.
  const ratio = (value: number, lo: number, hi: number) => Number(clamp(value, lo, hi).toFixed(6));
  return {
    wicketRel: ratio(r.wicket / league.wicket, 0.35, 2.4),
    fourRel: ratio(r.four / league.four, 0.4, 2.2),
    sixRel: ratio(r.six / league.six, 0.25, 3.2),
    rotRel: ratio(r.rot / league.rot, 0.7, 1.35),
    ballsSample: r.balls,
  };
}

export function computeStatMatchup(p: Player): StatMatchup | undefined {
  const bp = p.battingProfile;
  if (!bp) return undefined;
  const g = roleGroup(p.role);
  const pace = effectiveRates(bp.pace, bp.live.pace, PRIORS[g].pace);
  const spin = effectiveRates(bp.spin, bp.live.spin, PRIORS[g].spin);
  return { pace: toRel(pace, LEAGUE.pace), spin: toRel(spin, LEAGUE.spin) };
}

/** Ratings (1-99) derived purely from the stat profile. */
export function deriveBattingFromProfile(p: Player): StatDerivedBatting | undefined {
  const bp = p.battingProfile;
  if (!bp) return undefined;
  const g = roleGroup(p.role);
  const pace = effectiveRates(bp.pace, bp.live.pace, PRIORS[g].pace);
  const spin = effectiveRates(bp.spin, bp.live.spin, PRIORS[g].spin);

  const skill = (r: RateSet): number => {
    const avg = r.rpb / Math.max(0.01, r.wicket); // runs per dismissal
    const sr = r.rpb * 100;
    const z = 0.55 * ((avg - LEAGUE_AVG) / 8) + 0.45 * ((sr - LEAGUE_SR) / 13);
    return clamp(66 + 13 * z, 22, 92);
  };

  const paceW = pace.balls / Math.max(1, pace.balls + spin.balls);
  const blend = (a: number, b: number) => a * paceW + b * (1 - paceW);
  const wicketRel = blend(pace.wicket / LEAGUE.pace.wicket, spin.wicket / LEAGUE.spin.wicket);
  const sixRel = blend(pace.six / LEAGUE.pace.six, spin.six / LEAGUE.spin.six);
  const fourRel = blend(pace.four / LEAGUE.pace.four, spin.four / LEAGUE.spin.four);
  const rotRel = blend(pace.rot / LEAGUE.pace.rot, spin.rot / LEAGUE.spin.rot);

  return {
    vsPace: Math.round(skill(pace)),
    vsSpin: Math.round(skill(spin)),
    power: Math.round(clamp(58 + 40 * Math.log(Math.max(0.2, sixRel)), 25, 92)),
    timing: Math.round(clamp(64 + 40 * Math.log(Math.max(0.3, 0.6 * fourRel + 0.4 * rotRel)), 25, 92)),
    temperament: Math.round(clamp(66 - 34 * Math.log(Math.max(0.3, wicketRel)), 25, 92)),
  };
}

export interface RawSplit {
  matches: number;
  innings: number;
  runs: number;
  ballsFaced: number;
  dismissals: number;
  fours: number;
  sixes: number;
  dotBalls: number;
}

export interface RawStatsEntry {
  key: string;
  name: string;
  battingVsPace: RawSplit;
  battingVsSpin: RawSplit;
}

function pickSplit(r: RawSplit): BattingSplit {
  return {
    matches: r.matches,
    innings: r.innings,
    runs: r.runs,
    ballsFaced: r.ballsFaced,
    dismissals: r.dismissals,
    fours: r.fours,
    sixes: r.sixes,
    dotBalls: r.dotBalls,
  };
}

/**
 * Attach the imported splits to a player. When `keepCurrentRatings` is true (e.g. the user
 * hand-edited ratings in the database editor) current ratings are left alone and the
 * difference vs the stat-derived ratings becomes the player's offset.
 */
export function attachBattingProfile(p: Player, raw: RawStatsEntry, keepCurrentRatings = false): void {
  const profile: BattingStatProfile = {
    pace: pickSplit(raw.battingVsPace),
    spin: pickSplit(raw.battingVsSpin),
    live: { pace: emptyLive(), spin: emptyLive() },
    base: { vsPace: 0, vsSpin: 0, power: 0, timing: 0, temperament: 0 },
  };
  p.battingProfile = profile;

  // Seed career totals from the real splits (instead of inventing them from ratings).
  const cs = p.careerStats;
  cs.matches = Math.max(raw.battingVsPace.matches, raw.battingVsSpin.matches);
  cs.innings = Math.max(raw.battingVsPace.innings, raw.battingVsSpin.innings);
  cs.runs = raw.battingVsPace.runs + raw.battingVsSpin.runs;
  cs.balls = raw.battingVsPace.ballsFaced + raw.battingVsSpin.ballsFaced;
  cs.fours = raw.battingVsPace.fours + raw.battingVsSpin.fours;
  cs.sixes = raw.battingVsPace.sixes + raw.battingVsSpin.sixes;
  cs.seasons = Math.max(1, Math.round(cs.matches / 14));

  const derived = deriveBattingFromProfile(p)!;
  profile.base = derived;
  ensureRatingLayers(p);
  const keys: (keyof StatDerivedBatting)[] = ['vsPace', 'vsSpin', 'power', 'timing', 'temperament'];
  for (const k of keys) {
    setBaseRating(p, `batting.${k}`, derived[k]);
    if (!keepCurrentRatings && p.mods) {
      delete p.mods[`batting.${k}`];
    }
  }
  recomputeRatings(p);
}

/**
 * Recompute stat-derived ratings + matchup from profile (career + live).
 * Writes ONLY to `baseRatings`, then calls `recomputeRatings` so `mods` never compound.
 */
export function refreshBattingFromStats(p: Player): void {
  const bp = p.battingProfile;
  if (!bp) return;
  const next = deriveBattingFromProfile(p)!;
  bp.base = next;
  const keys: (keyof StatDerivedBatting)[] = ['vsPace', 'vsSpin', 'power', 'timing', 'temperament'];
  for (const k of keys) {
    setBaseRating(p, `batting.${k}`, next[k]);
  }
  recomputeRatings(p);
}

/** Record one ball faced against a bowler type into the live profile. */
export function accrueLiveBall(
  p: Player,
  kind: BowlerKind,
  runsBatter: number,
  isFour: boolean,
  isSix: boolean
): void {
  const bp = p.battingProfile;
  if (!bp) return;
  const l = bp.live[kind];
  l.balls++;
  l.runs += runsBatter;
  if (isFour) l.fours++;
  else if (isSix) l.sixes++;
  else if (runsBatter === 0) l.dots++;
}

export function accrueLiveDismissal(p: Player, kind: BowlerKind): void {
  const bp = p.battingProfile;
  if (!bp) return;
  bp.live[kind].dismissals++;
}

/**
 * Engine-facing matchup for a striker vs a bowler type, adjusted for training/ageing offsets.
 * Returns undefined when the player has no stat profile (engine falls back to ratings).
 */
export function getStatMatchup(p: Player, isSpinBowler: boolean): MatchupRel | undefined {
  const sm = p.statMatchup;
  const bp = p.battingProfile;
  if (!sm || !bp) return undefined;
  const m = isSpinBowler ? sm.spin : sm.pace;
  const vsKey = isSpinBowler ? 'vsSpin' : 'vsPace';
  const offVs = p.mods ? (p.mods[`batting.${vsKey}`] ?? 0) : (p.batting[vsKey] - bp.base[vsKey]);
  const offTemper = p.mods ? (p.mods['batting.temperament'] ?? 0) : (p.batting.temperament - bp.base.temperament);
  const offPower = p.mods ? (p.mods['batting.power'] ?? 0) : (p.batting.power - bp.base.power);
  const offTiming = p.mods ? (p.mods['batting.timing'] ?? 0) : (p.batting.timing - bp.base.timing);
  return {
    wicketRel: m.wicketRel * Math.exp(-(offVs * 0.6 + offTemper * 0.4) * 0.02),
    fourRel: m.fourRel * Math.exp(offTiming * 0.012 + offVs * 0.006),
    sixRel: m.sixRel * Math.exp(offPower * 0.02),
    rotRel: m.rotRel * Math.exp(offTiming * 0.004),
    ballsSample: m.ballsSample,
  };
}
