import {
  BowlingMatchupRel,
  BowlingSplit,
  BowlingStatProfile,
  BowlPhase,
  LiveBowlingSplit,
  Player,
  PlayerRole,
  StatDerivedBowling,
  StatBowlingMatchup,
} from './types';

/**
 * Stat-driven bowling model.
 *
 * Source of truth: real career bowling splits by phase (powerplay / middle / death) +
 * live in-game accrual.
 *   stats --(Bayesian shrinkage)--> per-phase per-ball rates --> StatBowlingMatchup (used by match engine)
 *                                                             \-> ratings 1-99 (used by UI, auction, selection)
 *
 * No bowling stat is ever derived from a rating, so there is no circularity.
 */

type BowlStyle = 'pace' | 'spin';
type RoleGroup = 'pace_bowler' | 'spin_bowler' | 'all_rounder';

interface RateSet {
  wicket: number;   // wickets per ball
  economy: number;  // runs per over
  dot: number;      // dot balls per ball
  boundary: number; // (fours+sixes) per ball
  wide: number;     // wides per ball
  noBall: number;   // no balls per ball
}

// League-wide baseline per ball by phase (ball-weighted across the IPL 2027 pool).
const LEAGUE: Record<BowlPhase, RateSet> = {
  powerplay: { wicket: 0.0440, economy: 9.45, dot: 0.555, boundary: 0.195, wide: 0.032, noBall: 0.0075 },
  middleOvers: { wicket: 0.0510, economy: 8.55, dot: 0.605, boundary: 0.150, wide: 0.021, noBall: 0.0045 },
  deathOvers: { wicket: 0.0620, economy: 10.95, dot: 0.440, boundary: 0.305, wide: 0.040, noBall: 0.0110 },
};

// Priors by role group: assumed performance before seeing much data.
const PRIORS: Record<RoleGroup, Record<BowlPhase, RateSet>> = {
  pace_bowler: {
    powerplay: { wicket: 0.0460, economy: 9.30, dot: 0.540, boundary: 0.200, wide: 0.030, noBall: 0.009 },
    middleOvers: { wicket: 0.0520, economy: 8.45, dot: 0.590, boundary: 0.155, wide: 0.020, noBall: 0.005 },
    deathOvers: { wicket: 0.0600, economy: 10.80, dot: 0.430, boundary: 0.310, wide: 0.038, noBall: 0.012 },
  },
  spin_bowler: {
    powerplay: { wicket: 0.0400, economy: 9.60, dot: 0.580, boundary: 0.185, wide: 0.034, noBall: 0.006 },
    middleOvers: { wicket: 0.0500, economy: 8.65, dot: 0.625, boundary: 0.140, wide: 0.022, noBall: 0.004 },
    deathOvers: { wicket: 0.0580, economy: 11.10, dot: 0.460, boundary: 0.295, wide: 0.042, noBall: 0.010 },
  },
  all_rounder: {
    powerplay: { wicket: 0.0430, economy: 9.50, dot: 0.560, boundary: 0.190, wide: 0.031, noBall: 0.008 },
    middleOvers: { wicket: 0.0500, economy: 8.60, dot: 0.600, boundary: 0.150, wide: 0.021, noBall: 0.005 },
    deathOvers: { wicket: 0.0600, economy: 11.00, dot: 0.445, boundary: 0.300, wide: 0.039, noBall: 0.011 },
  },
};

// Prior strength in balls: how many balls of "group average" we blend in.
// Wickets are rare/noisy -> strongest shrinkage.
const K_WICKET = 120;
const K_ECONOMY = 120;
const K_DOT = 90;
const K_BOUNDARY = 90;
const K_WIDE = 160;
const K_NOBALL = 220;

// Rating scale anchors.
const LEAGUE_ECON = 9.6;
const LEAGUE_SR = 21.0;

export function roleGroup(role: PlayerRole): RoleGroup {
  if (role === 'PACE_BOWLER') return 'pace_bowler';
  if (role === 'SPIN_BOWLER') return 'spin_bowler';
  return 'all_rounder';
}

function bowlStyle(style: Player['bowlingStyle']): BowlStyle {
  return style === 'OB' || style === 'LB' || style === 'SLA' || style === 'LWS' ? 'spin' : 'pace';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function shrink(events: number, balls: number, prior: number, k: number): number {
  return (events + prior * k) / (balls + k);
}

export function emptyLiveBowling(): LiveBowlingSplit {
  return { balls: 0, runsConceded: 0, wickets: 0, dots: 0, foursConceded: 0, sixesConceded: 0, wides: 0, noBalls: 0 };
}

/** Career split + live accrual → shrunk per-ball rates for a phase. */
function effectiveRates(split: BowlingSplit, live: LiveBowlingSplit, prior: RateSet): RateSet & { balls: number } {
  const balls = split.balls + live.balls;
  const wickets = split.wickets + live.wickets;
  const dots = split.dotBalls + live.dots;
  const boundaries = split.foursConceded + split.sixesConceded + live.foursConceded + live.sixesConceded;
  const runs = split.runsConceded + live.runsConceded;
  const wides = split.wides + live.wides;
  const noBalls = split.noBalls + live.noBalls;
  return {
    balls,
    wicket: shrink(wickets, balls, prior.wicket, K_WICKET),
    economy: shrink(runs * 6, balls, prior.economy * 6, K_ECONOMY) / 6,
    dot: shrink(dots, balls, prior.dot, K_DOT),
    boundary: shrink(boundaries, balls, prior.boundary, K_BOUNDARY),
    wide: shrink(wides, balls, prior.wide, K_WIDE),
    noBall: shrink(noBalls, balls, prior.noBall, K_NOBALL),
  };
}

function toRel(r: RateSet & { balls: number }, league: RateSet): BowlingMatchupRel {
  return {
    wicketRel: clamp(r.wicket / league.wicket, 0.35, 2.6),
    economyRel: clamp(r.economy / league.economy, 0.55, 1.85),
    dotRel: clamp(r.dot / league.dot, 0.5, 1.6),
    boundaryRel: clamp(r.boundary / league.boundary, 0.4, 2.4),
    ballsSample: r.balls,
  };
}

/** Career + live bowling splits → per-phase matchup rels. */
export function computeStatBowlingMatchup(p: Player): StatBowlingMatchup | undefined {
  const bp = p.bowlingProfile;
  if (!bp) return undefined;
  const g = roleGroup(p.role);
  const bs = bowlStyle(p.bowlingStyle);
  const phase = (phase: BowlPhase) => {
    const pr = PRIORS[g][phase];
    const eff = effectiveRates(bp[phase], bp.live[phase], pr);
    // Pace/spin prior adjustment: spin is more dot-heavy/less wicket in PP, more wicket in middle.
    const league = LEAGUE[phase];
    return toRel(eff, league);
  };
  return {
    powerplay: phase('powerplay'),
    middleOvers: phase('middleOvers'),
    deathOvers: phase('deathOvers'),
  };
}

/** Ratings (1-99) derived purely from the stat profile. */
export function deriveBowlingFromProfile(p: Player): StatDerivedBowling | undefined {
  const bp = p.bowlingProfile;
  if (!bp) return undefined;
  const g = roleGroup(p.role);
  const bs = bowlStyle(p.bowlingStyle);

  const phase = (phase: BowlPhase) => effectiveRates(bp[phase], bp.live[phase], PRIORS[g][phase]);
  const pp = phase('powerplay');
  const mid = phase('middleOvers');
  const dec = phase('deathOvers');

  const ballsByPhase = [pp.balls, mid.balls, dec.balls];
  const totalBalls = ballsByPhase.reduce((a, b) => a + b, 0);
  const w = (b: number) => totalBalls > 0 ? b / totalBalls : 1 / 3;

  const blend = (f: (r: RateSet) => number) =>
    clamp(f(pp) * w(pp.balls) + f(mid) * w(mid.balls) + f(dec) * w(dec.balls), 0, 99);

  // Wicket-taking: lower wickets-per-ball = worse. Map to 1-99.
  const wicketSkill = blend((r) => {
    const z = (r.wicket - LEAGUE[pp && 'powerplay'].wicket) / 0.02;
    return clamp(72 + 14 * z, 22, 97);
  });

  // Economy: lower economy = better.
  const econSkill = blend((r) => {
    const z = (LEAGUE[pp && 'powerplay'].economy - r.economy) / 1.5;
    return clamp(72 + 12 * z, 22, 97);
  });

  // Dot ball ability: higher dots = better control.
  const dotSkill = blend((r) => {
    const z = (r.dot - LEAGUE[pp && 'powerplay'].dot) / 0.05;
    return clamp(72 + 14 * z, 25, 96);
  });

  const paceWeight = bs === 'pace' ? 1 : 0;
  const spinWeight = bs === 'spin' ? 1 : 0;

  return {
    speed: clamp(
      Math.round(paceWeight * (5 + econSkill * 0.35 + wicketSkill * 0.35 + dotSkill * 0.20) +
        spinWeight * (8 + econSkill * 0.25 + wicketSkill * 0.25 + dotSkill * 0.20)),
      20, 97,
    ),
    swing: clamp(
      Math.round(paceWeight * (12 + wicketSkill * 0.40 + econSkill * 0.20 + dotSkill * 0.15) +
        spinWeight * 25),
      20, 97,
    ),
    seam: clamp(
      Math.round(paceWeight * (12 + wicketSkill * 0.40 + econSkill * 0.20 + dotSkill * 0.15) +
        spinWeight * 25),
      20, 97,
    ),
    spin: clamp(
      Math.round(spinWeight * (10 + wicketSkill * 0.45 + econSkill * 0.20 + dotSkill * 0.15) +
        paceWeight * 25),
      20, 97,
    ),
    accuracy: clamp(
      Math.round(econSkill * 0.60 + dotSkill * 0.30 + wicketSkill * 0.10),
      30, 96,
    ),
    variations: clamp(
      Math.round(wicketSkill * 0.55 + econSkill * 0.25 + dotSkill * 0.20),
      25, 95,
    ),
    deathSkill: clamp(
      Math.round(econSkill * 0.45 + wicketSkill * 0.35 + dotSkill * 0.20 +
        (dec.wicket / Math.max(0.01, dec.economy / 6) > LEAGUE.deathOvers.wicket / LEAGUE.deathOvers.economy * 6 ? 4 : -4)),
      25, 96,
    ),
  };
}

export interface RawBowlingSplit {
  matches: number;
  innings: number;
  overs: number;
  balls: number;
  maidens: number;
  runsConceded: number;
  wickets: number;
  dotBalls: number;
  foursConceded: number;
  sixesConceded: number;
  wides: number;
  noBalls: number;
}

export interface RawBowlingStatsEntry {
  key: string;
  name: string;
  bowlingStats: {
    phaseStats: {
      powerplay: RawBowlingSplit;
      middleOvers: RawBowlingSplit;
      deathOvers: RawBowlingSplit;
    };
  };
}

function pickSplit(r: RawBowlingSplit): BowlingSplit {
  return {
    matches: r.matches ?? 0,
    innings: r.innings ?? 0,
    overs: r.overs ?? 0,
    balls: r.balls ?? 0,
    maidens: r.maidens ?? 0,
    runsConceded: r.runsConceded ?? 0,
    wickets: r.wickets ?? 0,
    dotBalls: r.dotBalls ?? 0,
    foursConceded: r.foursConceded ?? 0,
    sixesConceded: r.sixesConceded ?? 0,
    wides: r.wides ?? 0,
    noBalls: r.noBalls ?? 0,
  };
}

/**
 * Attach the imported bowling splits to a player. When `keepCurrentRatings` is true
 * (e.g. the user hand-edited ratings), current ratings are left alone and the difference
 * vs stat-derived ratings becomes the player's offset.
 */
export function attachBowlingProfile(p: Player, raw: RawBowlingStatsEntry, keepCurrentRatings = false): void {
  const ps = raw.bowlingStats.phaseStats;
  const profile: BowlingStatProfile = {
    powerplay: pickSplit(ps.powerplay),
    middleOvers: pickSplit(ps.middleOvers),
    deathOvers: pickSplit(ps.deathOvers),
    live: {
      powerplay: emptyLiveBowling(),
      middleOvers: emptyLiveBowling(),
      deathOvers: emptyLiveBowling(),
    },
    base: { speed: 0, swing: 0, seam: 0, spin: 0, accuracy: 0, variations: 0, deathSkill: 0 },
  };
  p.bowlingProfile = profile;

  // Seed career totals from the real bowling splits.
  const cs = p.careerStats;
  const pp = profile.powerplay;
  const mid = profile.middleOvers;
  const dec = profile.deathOvers;
  cs.matches = Math.max(cs.matches, pp.matches, mid.matches, dec.matches);
  cs.ballsBowled = pp.balls + mid.balls + dec.balls;
  cs.oversBowled = Number((cs.ballsBowled / 6).toFixed(1));
  cs.runsConceded = pp.runsConceded + mid.runsConceded + dec.runsConceded;
  cs.wickets = pp.wickets + mid.wickets + dec.wickets;
  cs.maidens = pp.maidens + mid.maidens + dec.maidens;
  cs.seasons = Math.max(cs.seasons, Math.round(cs.matches / 14));

  const derived = deriveBowlingFromProfile(p)!;
  profile.base = derived;
  if (!keepCurrentRatings) {
    p.bowling.speed = derived.speed;
    p.bowling.swing = derived.swing;
    p.bowling.seam = derived.seam;
    p.bowling.spin = derived.spin;
    p.bowling.accuracy = derived.accuracy;
    p.bowling.variations = derived.variations;
    p.bowling.deathSkill = derived.deathSkill;
  }
  p.statBowlingMatchup = computeStatBowlingMatchup(p);
}

/**
 * Recompute stat-derived ratings + matchup from profile (career + live).
 * Training/ageing offsets (current rating - previous base) are preserved on top of the new base.
 */
export function refreshBowlingFromStats(p: Player): void {
  const bp = p.bowlingProfile;
  if (!bp) return;
  const next = deriveBowlingFromProfile(p)!;
  const prev = bp.base;
  const keys: (keyof StatDerivedBowling)[] = ['speed', 'swing', 'seam', 'spin', 'accuracy', 'variations', 'deathSkill'];
  for (const k of keys) {
    const offset = p.bowling[k] - prev[k];
    p.bowling[k] = clamp(Math.round(next[k] + offset), 1, 99);
  }
  bp.base = next;
  p.statBowlingMatchup = computeStatBowlingMatchup(p);
}

/** Record one ball bowled in a phase into the live profile. */
export function accrueLiveBowlingBall(
  p: Player,
  phase: BowlPhase,
  runsConceded: number,
  isWicket: boolean,
  isDot: boolean,
  isFour: boolean,
  isSix: boolean,
  isWide: boolean,
  isNoBall: boolean
): void {
  const bp = p.bowlingProfile;
  if (!bp) return;
  const l = bp.live[phase];
  l.balls++;
  l.runsConceded += runsConceded;
  if (isWicket) l.wickets++;
  if (isDot) l.dots++;
  if (isFour) l.foursConceded++;
  if (isSix) l.sixesConceded++;
  if (isWide) l.wides++;
  if (isNoBall) l.noBalls++;
}

/**
 * Engine-facing matchup for a bowler in a phase, adjusted for training/ageing offsets.
 * Returns undefined when the player has no stat profile (engine falls back to ratings).
 */
export function getStatBowlingMatchup(p: Player, phase: BowlPhase): BowlingMatchupRel | undefined {
  const sm = p.statBowlingMatchup;
  const bp = p.bowlingProfile;
  if (!sm || !bp) return undefined;
  const m = sm[phase];
  const bKey = phase === 'powerplay' ? 'deathSkill' : phase === 'deathOvers' ? 'deathSkill' : 'accuracy';
  const off = p.bowling[bKey] - bp.base[bKey];
  return {
    wicketRel: m.wicketRel * Math.exp(off * 0.015),
    economyRel: m.economyRel * Math.exp(-off * 0.012),
    dotRel: m.dotRel * Math.exp(off * 0.008),
    boundaryRel: m.boundaryRel * Math.exp(-off * 0.010),
    ballsSample: m.ballsSample,
  };
}
