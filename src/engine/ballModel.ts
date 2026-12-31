// The single-delivery model: what is bowled, how it is played, and what happens.
//
// Pipeline for every ball
//   1. Batter INTENT      — approach, phase, required rate, wickets in hand, settling in, dot-ball pressure.
//   2. DELIVERY           — yorker / bouncer / slower ball / flighted... chosen from phase, bowler skills, then
//                           EXECUTED well or badly (skill, fatigue, wet ball).
//   3. OUTCOME PROBABILITY — batter & bowler stat matchups (odds-ratio style), pitch + weather evolution,
//                           field setting, delivery effect (mean-preserving), extras.
//   4. RESOLUTION         — dismissal mode follows the delivery; catches can be dropped; run-outs are a separate
//                           hazard on run attempts; fielders save runs / overthrow; umpire errors and DRS.
//   5. FLAVOUR            — shot played, wagon-wheel direction, speed, commentary.

import {context,distribution,matchup,skills} from './intelligence'
import {favouredShot,signature,historyEdge,lengthBand} from './individuality'
import {
  BallOutcomeType,
  BowlPhase,
  CaughtKind,
  DeliveryType,
  DismissalType,
  FieldPreset,
  MatchApproach,
  Player,
  ShotType,
  Venue,
  WagonWheelPoint,
  BallEvent,
} from './types';
import { SeededRNG } from './rng';
import { getStatMatchup } from './battingStats';
import { getStatBowlingMatchup } from './bowlingStats';
import { isSpinStyle } from './playerUtils';
import { LiveConditions } from './conditions';
import { getTagEngineMods } from './tags';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Global calibration knobs, tuned against multi-thousand-match simulations (scripts/calibrate.ts).
 * The *Base values are the probability of each outcome per ball for an average batter facing an average
 * bowler in neutral conditions; everything else in the model is a multiplier around them.
 */
export const STAT_MODEL = {
  bowlRef: 80,      // effective bowler rating that is "league average" (only for players without stat profiles)
  wicketBase: 0.058,
  fourBase: 0.120,
  sixBase: 0.048,
  oneBase: 0.289,
  twoBase: 0.062,
  // Phase multipliers: [powerplay, middle, death (>=5 wickets in hand), death (<5 in hand)]
  phaseFour: [1.01, 0.77, 1.57, 1.36],
  phaseSix: [0.93, 0.82, 2.35, 1.99],
  phaseWk: [.98, .98, 1.30],
  phaseOne: [0.98, 1.12, 0.96],
  venuePow: 0.75,   // compresses the combined venue (batting-friendliness x boundary size) effect
  wideBase: 0.046,
  lbwScale: 0.6,    // scales LBW in the dismissal mix (the rest becomes caught/bowled)
  chaseAggr: 0.025, // how strongly the required-rate gap drives chasing aggression
  chaseRisk: 0.012,
  dewScale: 0.5,    // strength of dew effects on the ball (1 = full); applied via conditions.DEW_SCALE
  wicketCal: 0.7,   // scale on stat-derived dismissal rates (the batter pool's mean wicketRel is ~1.3)
  fourCal: 1.0,
  sixCal: 1.0,
  rotCal: 1.0,
};

/** League-average bowler matchup values per phase. Stat matchups are divided by these so they centre on 1. */
export type BowlNorm = Record<BowlPhase, { wk: number; econ: number; dot: number; bnd: number }>;

const bowlNormCache = new WeakMap<object, BowlNorm>();

export function computeBowlNorm(players: Record<string, Player>): BowlNorm {
  const cached = bowlNormCache.get(players);
  if (cached) return cached;
  const phases: BowlPhase[] = ['powerplay', 'middleOvers', 'deathOvers'];
  const out = {} as BowlNorm;
  for (const ph of phases) {
    let wk = 0, econ = 0, dot = 0, bnd = 0, n = 0;
    for (const p of Object.values(players)) {
      if (p.bowlingStyle === 'NONE') continue;
      const m = getStatBowlingMatchup(p, ph);
      if (!m) continue;
      wk += m.wicketRel; econ += m.economyRel; dot += m.dotRel; bnd += m.boundaryRel; n++;
    }
    out[ph] = n > 0 ? { wk: wk / n, econ: econ / n, dot: dot / n, bnd: bnd / n } : { wk: 1, econ: 1, dot: 1, bnd: 1 };
  }
  bowlNormCache.set(players, out);
  return out;
}

export type Intent = 'DEFEND' | 'BUILD' | 'ATTACK' | 'ALL_OUT';

export interface PhaseInfo {
  isPowerplay: boolean;
  isDeath: boolean;
  key: BowlPhase;
  ppOvers: number;
  deathStart: number;
}

export function phaseOf(over: number, totalOvers: number): PhaseInfo {
  const ppOvers = Math.min(6, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.floor(totalOvers * 0.75);
  const isDeath = over >= deathStart;
  const isPowerplay = !isDeath && over < ppOvers;
  return { isPowerplay, isDeath, ppOvers, deathStart, key: isDeath ? 'deathOvers' : isPowerplay ? 'powerplay' : 'middleOvers' };
}

export type BowlingOrders = {line?:'Auto'|'Stumps'|'Wide';length?:'Auto'|'Full'|'Good'|'Short'; aggression?:'Contain'|'Balanced'|'Attack'}
export type BowlerPlan = 'SWING' | 'VARIATIONS' | 'NORMAL' | 'YORKERS' | 'SHORT' | 'INTO_PADS' | 'WIDE_LINE';

export interface BallEnv {
  orders?:BowlingOrders;
  position?:number;
  trend?:number
  batCaptain?:number
  reviewBias?:number
  fieldBias?:number
  executionBonus?:number
  over: number;
  totalOvers: number;
  legalBalls: number;
  wickets: number;
  totalRuns: number;
  targetRuns?: number;
  ballsSinceLastWicket: number;
  strikerBalls: number;
  strikerRuns: number;
  strikerDotStreak: number;
  bowlerBalls: number;
  striker: Player;
  nonStriker: Player;
  bowler: Player;
  keeper: Player;
  strikerComposureShift?: number;
  /** Everyone in the field including the bowler and keeper. */
  fielders: Player[];
  venue: Venue;
  cond: LiveConditions;
  freeHit: boolean;
  approach: MatchApproach;
  field: FieldPreset;
  captainLeadership: number;
  /** Venue/conditions-adjusted expected runs per over. */
  expectedRpo: number;
  isSuperOver: boolean;
  bowlNorm: BowlNorm;
  batReviewsLeft: number;
  fieldReviewsLeft: number;
  bowlerPlan?: BowlerPlan;
  isPlayoff?: boolean;
  strikerApproachOverride?: MatchApproach;
}

export interface DeliveryResult {
  expectedBat?:number
  expectedCharge?:number
  missed?:boolean
  xRuns?:number
  xWickets?:number
  length?:number
  delivery: DeliveryType;
  speedKph: number;
  intent: Intent;
  outcome: BallOutcomeType;
  isLegal: boolean;
  runsBatter: number;
  runsExtras: number;
  extraType?: BallEvent['extraType'];
  isWicket: boolean;
  dismissalType?: DismissalType;
  caughtKind?: CaughtKind;
  dismissedEnd: 'STRIKER' | 'NON_STRIKER';
  fielder?: Player;
  dropped: boolean;
  droppedBy?: Player;
  overthrows: number;
  shot?: ShotType;
  wagonWheel?: WagonWheelPoint;
  region?: string;
  drsReviewed: boolean;
  drsOverturned: boolean;
  reviewBy?: 'BAT' | 'FIELD';
  freeHitNext: boolean;
  batReviewsLeft: number;
  fieldReviewsLeft: number;
}

// ---------------------------------------------------------------------------
// Field presets & fielding quality
// ---------------------------------------------------------------------------

interface FieldFx { wk: number; four: number; six: number; one: number; two: number }

const FIELD_FX: Record<FieldPreset, FieldFx> = {
  ATTACKING: { wk: 1.14, four: 1.1, six: 1.02, one: 1.08, two: 0.95 },
  BALANCED: { wk: 1, four: 1, six: 1, one: 1, two: 1 },
  DEFENSIVE: { wk: 0.9, four: 0.86, six: 0.97, one: 0.92, two: 1 },
  DEATH_CONTAIN: { wk: 0.95, four: 0.78, six: 0.92, one: 1.1, two: 1.15 },
};

const blend = (m: number, t: number): number => 1 + (m - 1) * t;

/** Field effect with fielding restrictions: in the powerplay only two men may be out, so defensive fields are half as effective. */
export function fieldEffect(preset: FieldPreset, isPowerplay: boolean, isDeath: boolean): FieldFx {
  const f = FIELD_FX[preset];
  let t = 1;
  if (isPowerplay) t = preset === 'ATTACKING' ? 0.6 : 0.45;
  const fx: FieldFx = {
    wk: blend(f.wk, t),
    four: blend(f.four, t),
    six: blend(f.six, t),
    one: blend(f.one, t),
    two: blend(f.two, t),
  };
  // An attacking field in the death overs leaves the boundary open.
  if (isDeath && preset === 'ATTACKING') {
    fx.four *= 1.1;
    fx.six *= 1.08;
  }
  return fx;
}

export function avgRating(players: Player[], pick: (p: Player) => number): number {
  if (players.length === 0) return 65;
  return players.reduce((s, p) => s + pick(p), 0) / players.length;
}

// ---------------------------------------------------------------------------
// Intent
// ---------------------------------------------------------------------------

function approachMult(a: MatchApproach): { aggr: number; risk: number } {
  if (a === 'ROTATE') return {aggr:.91,risk:.92};
  if (a === 'ALL_OUT') return {aggr:1.42,risk:1.5};
  if (a === 'AGGRESSIVE') return { aggr: 1.15, risk: 1.16 };
  if (a === 'ANCHOR') return { aggr: 0.87, risk: 0.78 };
  return { aggr: 1, risk: 1 };
}

export function batterIntent(env: BallEnv): { aggr: number; risk: number; intent: Intent } {
  const { aggr: a0, risk: r0 } = approachMult(env.strikerApproachOverride ?? env.approach);
  let aggr = a0;
  let risk = r0;
  const wih = 10 - env.wickets;
  const ph = phaseOf(env.over, env.totalOvers);

  // Chasing: the gap between the required rate and what is normal here drives intent.
  let gap = 0;
  const effComposure = clamp(env.striker.mental.composure + (env.strikerComposureShift ?? 0), 1, 99);
  if (env.targetRuns !== undefined) {
    const ballsLeft = Math.max(1, env.totalOvers * 6 - env.legalBalls);
    const rrr = ((env.targetRuns - env.totalRuns) / ballsLeft) * 6;
    gap = clamp(rrr - env.expectedRpo, -4, 6);
    aggr *= Math.exp(STAT_MODEL.chaseAggr * gap);
    risk *= Math.exp(STAT_MODEL.chaseRisk * gap);
    if (rrr > 11.5) risk *= clamp(1.06 - (effComposure - 65) * 0.004, 0.9, 1.2);
  }

  // Freedom with wickets in hand.
  aggr *= 0.88 + 0.027 * wih;

  // Rebuilding straight after a wicket.
  if (env.ballsSinceLastWicket < 12) {
    const t = env.ballsSinceLastWicket / 12;
    const reb = clamp(0.8 - (effComposure - 70) * 0.002, 0.7, 0.88);
    aggr *= reb + (1 - reb) * t;
    risk *= 0.78 + 0.22 * t;
  }

  // Dot-ball pressure: batters start to hunt after 3+ dots.
  if (env.strikerDotStreak >= 3) {
    const k = Math.min(env.strikerDotStreak - 2, 4);
    aggr *= 1 + 0.05 * k;
    risk *= 1 + 0.04 * k;
  }

  // Free hit: swing for the fences.
  if (env.freeHit) aggr *= 1.3;

  const pattern=env.striker.statMatchup ? (env.striker.archetype==='FINISHER'?4:env.striker.archetype==='ANCHOR'?3:env.striker.archetype==='AGGRESSIVE'?0:1):signature(env.striker)%5
  const trait=[env.strikerBalls<10?.085:-.025,-.035,env.strikerDotStreak>=2?.105:-.015,env.strikerBalls<14?-.085:.025,ph.isDeath?.095:-.025][pattern]
  aggr*=1+trait+(env.trend??0)*.003
  risk*=1+trait*.45+(env.isPlayoff?clamp((67-env.striker.mental.bigMatch)*.003,-.085,.1):0)
  // Archetype.
  const arch = env.striker.archetype;
  if (arch === 'ANCHOR') aggr *= env.strikerBalls < 20 ? 0.93 : 1.0;
  else if (arch === 'AGGRESSIVE') aggr *= 1.06;
  else if (arch === 'FINISHER') aggr *= ph.isDeath ? 1.1 : 0.96;

  const intent: Intent = aggr > 1.45 ? 'ALL_OUT' : aggr > 1.12 ? 'ATTACK' : aggr < 0.88 ? 'DEFEND' : 'BUILD';
  return { aggr: clamp(aggr, 0.55, 1.9), risk: clamp(risk, 0.5, 1.7), intent };
}

/** New batters are vulnerable; settled ones are not. */
function settledness(balls: number): number {
  return 0.8 + 0.75 * Math.exp(-balls / 8);
}

// ---------------------------------------------------------------------------
// Delivery selection & execution
// ---------------------------------------------------------------------------

interface Fx { wk: number; four: number; six: number; one: number; wide: number; nb: number }

const DELIVERY_FX: Record<DeliveryType, { ok: Fx; miss: Fx }> = {
  YORKER: { ok: { wk: 1.35, four: 0.55, six: 0.3, one: 1.0, wide: 0.8, nb: 0.8 }, miss: { wk: 0.7, four: 2.4, six: 2.6, one: 0.8, wide: 1.2, nb: 3.0 } },
  WIDE_YORKER: { ok: { wk: 0.7, four: 0.4, six: 0.25, one: 0.85, wide: 2.4, nb: 0.8 }, miss: { wk: 0.5, four: 1.7, six: 1.4, one: 1.0, wide: 3.2, nb: 1.5 } },
  FULL: { ok: { wk: 1.15, four: 1.15, six: 1.0, one: 1.0, wide: 0.9, nb: 1.0 }, miss: { wk: 0.6, four: 2.0, six: 1.6, one: 0.9, wide: 0.9, nb: 1.5 } },
  GOOD_LENGTH: { ok: { wk: 1.1, four: 0.75, six: 0.6, one: 0.95, wide: 0.9, nb: 0.9 }, miss: { wk: 0.85, four: 1.5, six: 1.3, one: 1.0, wide: 1.2, nb: 1.0 } },
  SHORT: { ok: { wk: 1.0, four: 0.7, six: 0.95, one: 0.85, wide: 1.3, nb: 1.5 }, miss: { wk: 0.9, four: 2.2, six: 2.2, one: 0.8, wide: 1.6, nb: 1.5 } },
  SLOWER: { ok: { wk: 1.35, four: 0.75, six: 0.75, one: 0.95, wide: 1.2, nb: 0.9 }, miss: { wk: 0.8, four: 1.8, six: 1.7, one: 0.9, wide: 1.5, nb: 1.2 } },
  FLIGHTED: { ok: { wk: 1.15, four: 1.0, six: 1.15, one: 1.0, wide: 0.8, nb: 0.5 }, miss: { wk: 0.7, four: 1.8, six: 1.9, one: 0.9, wide: 1.0, nb: 2.0 } },
  STOCK_SPIN: { ok: { wk: 1.05, four: 0.8, six: 0.75, one: 1.0, wide: 0.9, nb: 0.6 }, miss: { wk: 0.7, four: 1.8, six: 1.4, one: 1.0, wide: 1.2, nb: 1.0 } },
  QUICKER: { ok: { wk: 1.2, four: 0.8, six: 0.7, one: 1.0, wide: 1.0, nb: 0.6 }, miss: { wk: 0.7, four: 1.7, six: 1.6, one: 0.9, wide: 1.3, nb: 1.0 } },
  VARIATION: { ok: { wk: 1.5, four: 0.8, six: 0.8, one: 1.0, wide: 1.3, nb: 0.7 }, miss: { wk: 0.7, four: 1.9, six: 1.8, one: 0.9, wide: 2.0, nb: 1.3 } },
};

type Mix = { type: DeliveryType; w: number }[];

function deliveryMix(
  bowler: Player,
  isSpin: boolean,
  ph: PhaseInfo,
  cond: LiveConditions,
  intent: Intent,
  plan: BowlerPlan = 'NORMAL'
): Mix {
  const b = bowler.bowling;
  if (isSpin) {
    const mix: Mix = [
      { type: 'FLIGHTED', w: 0.25 },
      { type: 'STOCK_SPIN', w: 0.45 },
      { type: 'QUICKER', w: ph.isDeath || ph.isPowerplay ? 0.22 : 0.15 },
      { type: 'VARIATION', w: 0.1 + clamp((b.variations - 60) * 0.004, -0.04, 0.1) },
    ];
    if (intent === 'ATTACK' || intent === 'ALL_OUT') mix[2].w *= 1.4; // bowl flatter to hitters
    if (plan === 'YORKERS') mix[2].w *= 2.2;
    else if (plan === 'SHORT') mix[0].w *= 2.2;
    else if (plan === 'INTO_PADS') mix[1].w *= 2.0;
    else if (plan === 'WIDE_LINE') mix[3].w *= 2.2;
    return mix;
  }
  const base: Record<BowlPhase, number[]> = {
    // GOOD, FULL, SHORT, SLOWER, YORKER, WIDE_YORKER
    powerplay: [0.44, 0.27, 0.14, 0.07, 0.06, 0.02],
    middleOvers: [0.46, 0.15, 0.12, 0.15, 0.08, 0.04],
    deathOvers: [0.14, 0.14, 0.13, 0.2, 0.3, 0.09],
  };
  const w = [...base[ph.key]];
  w[1] *= 1 + 0.6 * cond.swing + (ph.isPowerplay ? (b.swing - 60) * 0.006 : 0); // swing bowlers pitch it up
  w[2] *= clamp(0.8 + (b.speed - 60) * 0.008, 0.6, 1.3);
  w[3] *= clamp(0.7 + (b.variations - 60) * 0.012, 0.4, 1.6);
  const dsk = clamp(0.7 + (b.deathSkill - 60) * 0.012, 0.4, 1.6);
  w[4] *= dsk;
  w[5] *= dsk;
  if (intent === 'ATTACK' || intent === 'ALL_OUT') {
    w[4] *= 1.15;
    w[5] *= 1.3;
    w[3] *= 1.15;
  }
  if (plan === 'YORKERS') w[4] *= 2.4;
  else if (plan === 'SHORT') w[2] *= 2.4;
  else if (plan === 'INTO_PADS') w[1] *= 2.1;
  else if (plan === 'WIDE_LINE') w[5] *= 2.4;
  const types: DeliveryType[] = ['GOOD_LENGTH', 'FULL', 'SHORT', 'SLOWER', 'YORKER', 'WIDE_YORKER'];
  return types.map((type, i) => ({ type, w: w[i] }));
}

function execSkill(bowler: Player, d: DeliveryType): number {
  const b = bowler.bowling;
  switch (d) {
    case 'YORKER':
    case 'WIDE_YORKER':
      return b.deathSkill * 0.55 + b.accuracy * 0.45;
    case 'FULL':
      return b.accuracy * 0.7 + b.swing * 0.3;
    case 'GOOD_LENGTH':
      return b.accuracy;
    case 'SHORT':
      return b.accuracy * 0.5 + b.speed * 0.5;
    case 'SLOWER':
      return b.variations * 0.6 + b.accuracy * 0.4;
    case 'FLIGHTED':
    case 'STOCK_SPIN':
      return b.spin * 0.4 + b.accuracy * 0.6;
    case 'QUICKER':
      return b.accuracy * 0.8 + b.spin * 0.2;
    case 'VARIATION':
      return b.variations * 0.6 + b.spin * 0.4;
  }
}

function execProb(bowler: Player, d: DeliveryType, cond: LiveConditions, tiredPts: number): number {
  const s = execSkill(bowler, d) - tiredPts;
  const sensitive = d === 'YORKER' || d === 'WIDE_YORKER' || d === 'FLIGHTED' || d === 'STOCK_SPIN' || d === 'VARIATION';
  const wet = sensitive ? cond.execMult : Math.sqrt(cond.execMult);
  return clamp((0.64 + (s - 65) * 0.006) * wet, 0.3, 0.9);
}

function bowlerSpeed(bowler: Player, d: DeliveryType, isSpin: boolean, rng: SeededRNG): number {
  if (isSpin) {
    const base = 74 + bowler.bowling.spin * 0.14;
    const off = d === 'QUICKER' ? 10 : d === 'FLIGHTED' ? -6 : d === 'VARIATION' ? 2 : 0;
    return Math.round(base + off + rng.float(-2.5, 2.5));
  }
  const base = 112 + bowler.bowling.speed * 0.4;
  const off = d === 'SLOWER' ? -17 : d === 'YORKER' ? 1 : d === 'WIDE_YORKER' ? -2 : d === 'SHORT' ? -2 : d === 'FULL' ? 0 : 0;
  return Math.round(base + off + rng.float(-3, 3));
}

// ---------------------------------------------------------------------------
// Outcome probabilities
// ---------------------------------------------------------------------------

export interface Probs {
  outcomes: BallOutcomeType[];
  weights: number[];
  wicketChance: number;
}

interface ProbDetail extends Probs {
  delivery: DeliveryType;
  executed: boolean;
  intent: Intent;
}

const OUTCOMES: BallOutcomeType[] = ['DOT', 'ONE', 'TWO', 'THREE', 'FOUR', 'SIX', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE', 'WICKET'];

export function computeProbs(env: BallEnv, rng: SeededRNG): ProbDetail {
  const { striker, bowler, venue, cond } = env;
  const isSpin = isSpinStyle(bowler.bowlingStyle);
  const ph = phaseOf(env.over, env.totalOvers);
  const { aggr, risk, intent } = batterIntent(env);

  // ---- skills ------------------------------------------------------------
  const batSkill = (isSpin ? striker.batting.vsSpin : striker.batting.vsPace) * 0.56 + striker.batting.timing * 0.24 + striker.batting.power * 0.2;
  const bowlSkill = isSpin
    ? bowler.bowling.spin * 0.45 + bowler.bowling.accuracy * 0.35 + bowler.bowling.variations * 0.2
    : bowler.bowling.speed * 0.24 +
      bowler.bowling.swing * (ph.isPowerplay ? 0.24 : 0.1) +
      bowler.bowling.seam * 0.2 +
      bowler.bowling.accuracy * 0.26 +
      bowler.bowling.deathSkill * (ph.isDeath ? 0.26 : 0.06);

  const bowlerOvers = env.bowlerBalls / 6;
  const tiredPts = Math.max(0, bowlerOvers - 1.5) * (0.9 + 1.4 * cond.heatStress) * (1 - bowler.physical.stamina / 160) * 1.4;
  const formMod = (striker.form - 50) * 0.14 - (bowler.form - 50) * 0.12;
  const moraleMod = (striker.morale - 50) * 0.05 - (bowler.morale - 50) * 0.05;
  const batFatigue = Math.max(0, striker.fatigue - 40) * 0.14 + Math.max(0, env.strikerBalls - 25) * 0.04 * (0.5 + cond.heatStress);
  const bowlFatigue = Math.max(0, bowler.fatigue - 40) * 0.16;
  const duel=matchup(striker,bowler)
  let ctxEdge = (formMod + moraleMod - batFatigue + bowlFatigue + tiredPts) / 20 + historyEdge(striker,bowler,env.nonStriker,duel.history)+(env.trend??0)*.004; // + helps the batter

  const sm = getStatMatchup(striker, isSpin);
  const bm = getStatBowlingMatchup(bowler, ph.key);

  // Batter side (relative to league average for this bowler type)
  const batEdge = (batSkill - 66) / 20;
  // Live splits include the same match context modelled here. Shrink them as they accumulate
  // to prevent winning or losing streaks feeding their full effect into every future ball.
  const liveBat=striker.battingProfile?.live[isSpin?'spin':'pace'].balls??0
  const batWeight=1-.36*liveBat/(liveBat+130)
  const liveBowl=bowler.bowlingProfile?.live[ph.key].balls??0
  const bowlWeight=1-.55*liveBowl/(liveBowl+80)
  const batWk = sm ? Math.pow(sm.wicketRel,batWeight) * STAT_MODEL.wicketCal : clamp(Math.exp(-batEdge * 0.44), 0.36, 2.35);
  const batFour = sm ? Math.pow(sm.fourRel,batWeight) * STAT_MODEL.fourCal : 1;
  const batSix = sm ? Math.pow(sm.sixRel,batWeight) * STAT_MODEL.sixCal : clamp(Math.exp(((striker.batting.power - 68) / 25) * 0.38), 0.72, 1.48);
  const batRot = sm ? Math.pow(sm.rotRel, 0.8*batWeight) * STAT_MODEL.rotCal : 1 + (striker.batting.timing - 65) * 0.005;
  const batRun = sm ? 1 : clamp(Math.exp(batEdge * 0.22), 0.65, 1.55);

  // Bowler side (relative to league average for this phase)
  let bowlWk: number, bowlBoundary: number, bowlDot: number, bowlRun: number;
  if (bm) {
    const nrm = env.bowlNorm[ph.key];
    bowlWk = Math.pow(bm.wicketRel / nrm.wk, 0.9*bowlWeight);
    bowlBoundary = Math.pow(bm.boundaryRel / nrm.bnd, 0.8*bowlWeight);
    bowlDot = Math.pow(bm.dotRel / nrm.dot,bowlWeight);
    bowlRun = Math.pow(bm.economyRel / nrm.econ, 0.3*bowlWeight);
  } else {
    const be = (bowlSkill - STAT_MODEL.bowlRef) / 20;
    bowlWk = Math.exp(be * 0.44);
    bowlBoundary = Math.exp(-be * 0.25);
    bowlDot = Math.exp(be * 0.1);
    bowlRun = Math.exp(-be * 0.22);
  }

  // Left/right angle: left-arm pace into right-handers, leg spin into left-handers, off spin away from left-handers.
  const lh = striker.battingHand === 'LHB';
  let angle = 1;
  const bs = bowler.bowlingStyle;
  if (bs === 'LAF' || bs === 'LAFM') angle = lh ? 0.97 : 1.04;
  else if (bs === 'OB') angle = lh ? 0.95 : 1.03;
  else if (bs === 'LB' || bs === 'LWS') angle = lh ? 1.04 : 0.99;
  else if (bs === 'SLA') angle = lh ? 1.03 : 0.99;
  const lrCombo = env.striker.battingHand !== env.nonStriker.battingHand ? 1.03 : 1;

  const isChase = env.targetRuns !== undefined;
  const ballsLeft = Math.max(1, env.totalOvers * 6 - env.legalBalls);
  const runsNeeded = isChase ? Math.max(0, env.targetRuns! - env.totalRuns) : 0;
  const rrr = isChase ? (runsNeeded / ballsLeft) * 6 : 0;
  const isTightChase = isChase && (rrr >= 9.5 || (ballsLeft <= 24 && runsNeeded <= 45));
  const tagMods = getTagEngineMods({
    striker,
    bowler,
    phase: ph.key,
    isSpin,
    isChase,
    isTightChase,
    isPlayoff: Boolean(env.isPlayoff),
    pitchType: venue.pitchType,
  });

  // ---- delivery layer (mean-preserving) ----------------------------------
  const mix = deliveryMix(bowler, isSpin, ph, cond, intent, env.bowlerPlan ?? 'NORMAL');
  const orders=env.orders
  const attack=orders?.aggression==='Attack'?1:orders?.aggression==='Contain'?-1:0
  for(const m of mix){
    if(env.bowlerPlan==='VARIATIONS'&&['SLOWER','VARIATION'].includes(m.type)) m.w*=2.7
    if(env.bowlerPlan==='SWING'&&m.type==='FULL') m.w*=2.5
    if(orders?.length==='Full'&&['FULL','FLIGHTED'].includes(m.type) ||
       orders?.length==='Short'&&['SHORT','QUICKER'].includes(m.type) ||
       orders?.length==='Good'&&['GOOD_LENGTH','STOCK_SPIN'].includes(m.type)) m.w*=1.9
  }
  const signatureBall=bowler.statBowlingMatchup?[bowler.bowling.accuracy,bowler.bowling.variations,bowler.bowling.speed,isSpin?bowler.bowling.spin:bowler.bowling.deathSkill].reduce((best,x,i,arr)=>x>arr[best]?i:best,0):(signature(bowler)>>>6)%4
  const preference=(isSpin?['STOCK_SPIN','VARIATION','QUICKER','FLIGHTED']:['GOOD_LENGTH','SLOWER','SHORT','YORKER'])[signatureBall]
  for(const choice of mix)if(choice.type===preference)choice.w*=1.65
  const wsum = mix.reduce((s, m) => s + m.w, 0);
  const mean: Fx = { wk: 0, four: 0, six: 0, one: 0, wide: 0, nb: 0 };
  const keys: (keyof Fx)[] = ['wk', 'four', 'six', 'one', 'wide', 'nb'];
  const probs: number[] = [];
  for (const m of mix) {
    const e = clamp(execProb(bowler, m.type, cond, tiredPts) * tagMods.bowlExec+(env.executionBonus??0), 0.3, 0.94);
    const fx = DELIVERY_FX[m.type];
    const pw = m.w / wsum;
    for (const k of keys) mean[k] += pw * (e * fx.ok[k] + (1 - e) * fx.miss[k]);
    probs.push(e);
  }
  // Draw the delivery, then whether it was executed.
  let r = rng.next() * wsum;
  let idx = 0;
  for (let i = 0; i < mix.length; i++) {
    if (r < mix[i].w) { idx = i; break; }
    r -= mix[i].w;
    idx = i;
  }
  const delivery = mix[idx].type;
  const a=context(striker), o=context(bowler), b=a.bat, w=o.bowl
  const phase=ph.isPowerplay?0:ph.isDeath?2:1
  const fit=a.positions[(env.position??4)-1]??75
  const phaseFit=o.phases[phase]-Math.max(...o.phases)
  const variation=delivery==='SLOWER'||delivery==='VARIATION'
  const handling=delivery==='SHORT'?b.shortBall:delivery.includes('YORKER')?b.yorker:
    variation?b.selection:isSpin?b.vsSpin:ph.isPowerplay?b.newBall:b.technique
  const execution=variation?(w.slower+w.disguise)/2:delivery.includes('YORKER')?w.yorker:w.accuracy
  const special=variation&&o.traits.includes('Variation specialist')?4:0
  const executed = rng.chance(clamp(probs[idx]+(execution-70+special)*.002,.22,.96))
  const pressure=ph.isDeath||env.wickets>=6
  const opening=env.strikerBalls<7
  const trait=(opening?(a.traits.includes('Slow starter')?-4:a.traits.includes('Explosive starter')?4:0):0)
    -(delivery==='SHORT'&&a.traits.includes('Short-ball vulnerability')?6:0)
    -(opening&&o.traits.includes('Mystery spin')?5:0)
    +(a.traits.includes('360 hitter')&&env.bowlerPlan==='WIDE_LINE'?7:0)
  const surface=isSpin?cond.turn*(w.spin-b.vsSpin)-cond.dew*6:
    cond.swing*(w.swing-b.swing)+cond.bounce*(w.speed-b.shortBall)*.4
  const mental=(pressure?b.composure-w.composure+a.mind.determination-o.mind.determination:0)
    +a.mind.tactical-o.mind.tactical+b.adaptability-w.adaptability
  const edge=(fit-85)*.22-phaseFit*.42+(duel.edge-duel.history)*.23+
    (handling-execution)*.19+trait-surface*.35+mental*.04+
    (striker.physical.fitness-bowler.physical.fitness)*.08
  ctxEdge+=clamp(edge/40,-.5,.5)
  if(env.bowlerPlan==='SWING'&&!isSpin) ctxEdge+=.05-cond.swing*w.swing*.004
  if(env.bowlerPlan==='YORKERS') ctxEdge+=clamp((72-w.yorker)/110,-.13,.2)
  if(env.bowlerPlan==='VARIATIONS') ctxEdge+=clamp((70-w.disguise)/130,-.1,.16)
  const dfx = executed ? DELIVERY_FX[delivery].ok : DELIVERY_FX[delivery].miss;
  const dm = (k: keyof Fx): number => dfx[k] / mean[k];

  // ---- context multipliers -----------------------------------------------
  const field = fieldEffect(env.field, ph.isPowerplay, ph.isDeath);
  const wih = 10 - env.wickets;
  const pf = STAT_MODEL.phaseFour, ps = STAT_MODEL.phaseSix, pw = STAT_MODEL.phaseWk;
  const phaseFour = ph.isPowerplay ? pf[0] : ph.isDeath ? (wih >= 5 ? pf[2] : pf[3]) : pf[1];
  const phaseSix = ph.isPowerplay ? ps[0] : ph.isDeath ? (wih >= 5 ? ps[2] : ps[3]) : ps[1];
  const phaseWk = ph.isPowerplay ? pw[0] : ph.isDeath ? pw[2] : pw[1];
  const boundaryMult = clamp(1 + (65 - venue.boundarySizeMeters) * 0.012, 0.85, 1.18);
  const assist = isSpin ? venue.spinAssist : venue.paceAssist;
  const moveMult = isSpin ? cond.spinMove : cond.paceMove;
  const leaderMult = 1 + clamp((env.captainLeadership - 60) * 0.0008, -0.03, 0.03);

  // ---- probabilities -----------------------------------------------------
  const wideBase = Math.max(0.012, STAT_MODEL.wideBase - (bowler.bowling.accuracy - 60) * 0.0005) * (ph.isDeath ? 1.2 : ph.isPowerplay ? 1.05 : 0.9);
  const wide = clamp(wideBase * (orders?.line==='Wide'?1.55:orders?.line==='Stumps'?.8:1) * cond.looseMult * dm('wide'), 0.006, 0.12);
  const nb = clamp(Math.max(0.003, 0.008 - (bowler.bowling.accuracy - 60) * 0.00015) * cond.looseMult * dm('nb'), 0.001, 0.05);
  const keeperBye = clamp(1 + (75 - env.keeper.fielding.wicketkeeping) * 0.01, 0.6, 1.6);
  const bye = 0.004 * keeperBye;
  const legBye = 0.012;

  const settle = settledness(env.strikerBalls);
  let wicket = STAT_MODEL.wicketBase * batWk * bowlWk * tagMods.batWk * tagMods.bowlWk * Math.exp(-ctxEdge * 0.44) * risk * phaseWk * settle * assist * moveMult * field.wk * leaderMult * dm('wk');
  wicket *= (1+(1-bowlWeight)*.045)*(1+attack*.14)*(orders?.line==='Stumps'?1.08:orders?.line==='Wide'?.92:1) / angle;
  // Bound the extreme tails when live splits and match form describe the same streak.
  const experience=liveBat/(liveBat+100)
  // A tailender under pressure can still survive. Compress only the compounded
  // high-risk tail rather than suppressing differences at ordinary wicket rates.
  if(wicket>.09)wicket=.09+(wicket-.09)*.5
  const wicketFloor=.012+experience*.009
  wicket = env.freeHit ? 0 : clamp(wicket,wicketFloor,.15);

  // As observed splits replace imported priors, restore phase scoring after shrinkage.
  const phaseCorrection=1+(1-bowlWeight)*(ph.isPowerplay?.005:ph.isDeath?.02:.15)
  const venueBat = phaseCorrection*(1+attack*.085)*(orders?.line==='Wide'?1.06-w.accuracy*.0016:orders?.line==='Stumps'?1.04:1)*Math.pow(venue.battingFriendly * boundaryMult, STAT_MODEL.venuePow);
  const six = clamp(
    STAT_MODEL.sixBase * batSix * bowlBoundary * tagMods.batBoundary * tagMods.bowlBoundary * batRun * bowlRun * Math.exp(ctxEdge * 0.22) * Math.pow(aggr, 1.2) * phaseSix * venueBat * Math.pow(cond.batEase, 1.3) * field.six * dm('six') * lrCombo,
    0.006,
    0.22-experience*.045
  );
  const four = clamp(
    STAT_MODEL.fourBase * batFour * bowlBoundary * tagMods.batBoundary * tagMods.bowlBoundary * batRun * bowlRun * Math.exp(ctxEdge * 0.22) * aggr * phaseFour * venueBat * cond.batEase * field.four * dm('four') * lrCombo * angle,
    0.03,
    0.27-experience*.03
  );
  const three = 0.006;
  const two = clamp((STAT_MODEL.twoBase + (striker.batting.running - 65) * 0.001) * clamp(1+(venue.boundarySizeMeters-65)*.009,.85,1.2) * field.two * Math.pow(aggr, 0.3), 0.035, 0.12);
  const rotAdj = ((env.strikerApproachOverride??env.approach)==='ROTATE'?1.13:1) / Math.max(0.5, Math.pow(aggr, 0.35)); // attacking batters rotate less, defending ones more
  const one = clamp((a.traits.includes('Gap finder')?1.07:a.traits.includes('Boundary dependent')?.93:1)*STAT_MODEL.oneBase * batRot * tagMods.batRot * Math.pow(bowlDot, -0.75) * rotAdj * field.one * dm('one') * STAT_MODEL.phaseOne[ph.isPowerplay ? 0 : ph.isDeath ? 2 : 1], 0.18, 0.5);

  const sum = wide + nb + bye + legBye + wicket + six + four + three + two + one;
  const dot = Math.max(0.1, 1 - sum);
  const weights=distribution([dot, one, two, three, four, six, wide, nb, bye, legBye, wicket])
  return {
    outcomes: OUTCOMES,
    weights,
    wicketChance: weights[10],
    delivery,
    executed,
    intent,
  };
}

// ---------------------------------------------------------------------------
// Dismissals
// ---------------------------------------------------------------------------

type Mode = 'BOWLED' | 'LBW' | 'BEHIND' | 'RING' | 'DEEP' | 'CAB' | 'STUMPED' | 'HIT';
const MODES: Mode[] = ['BOWLED', 'LBW', 'BEHIND', 'RING', 'DEEP', 'CAB', 'STUMPED', 'HIT'];

const MODE_W: Record<DeliveryType, number[]> = {
  YORKER: [0.38, 0.3, 0.02, 0.08, 0.06, 0.14, 0, 0.003],
  WIDE_YORKER: [0.05, 0, 0.25, 0.1, 0.5, 0.1, 0, 0],
  FULL: [0.2, 0.14, 0.22, 0.18, 0.12, 0.14, 0, 0.002],
  GOOD_LENGTH: [0.13, 0.06, 0.36, 0.2, 0.17, 0.08, 0, 0.002],
  SHORT: [0.02, 0.01, 0.22, 0.12, 0.55, 0.07, 0, 0.01],
  SLOWER: [0.08, 0.07, 0.1, 0.25, 0.42, 0.08, 0, 0.002],
  FLIGHTED: [0.1, 0.06, 0.06, 0.14, 0.38, 0.06, 0.2, 0.002],
  STOCK_SPIN: [0.15, 0.13, 0.16, 0.22, 0.22, 0.05, 0.07, 0.002],
  QUICKER: [0.27, 0.26, 0.1, 0.16, 0.12, 0.07, 0.02, 0.002],
  VARIATION: [0.24, 0.2, 0.12, 0.14, 0.12, 0.05, 0.13, 0.002],
};

function pickMode(delivery: DeliveryType, intent: Intent, cond: LiveConditions, rng: SeededRNG): Mode {
  const w = [...MODE_W[delivery]];
  // indices: 0 BOWLED 1 LBW 2 BEHIND 3 RING 4 DEEP 5 CAB 6 STUMPED 7 HIT
  if (intent === 'ATTACK' || intent === 'ALL_OUT') {
    w[4] *= 1.35; w[6] *= 1.5; w[0] *= 0.9; w[1] *= 0.9;
  } else if (intent === 'DEFEND') {
    w[2] *= 1.2; w[1] *= 1.2; w[4] *= 0.7; w[6] *= 0.5;
  }
  w[0] *= cond.keepingLow;
  w[1] *= cond.keepingLow * STAT_MODEL.lbwScale;
  w[2] *= 1 + (cond.bounce - 0.5) * 0.5;
  return rng.weightedPick(MODES, w);
}

function pickFielder(pool: Player[], rng: SeededRNG): Player {
  const w = pool.map((p) => Math.max(5, p.fielding.catching));
  return rng.weightedPick(pool, w);
}

function dropChance(kind: CaughtKind, f: Player, cond: LiveConditions): number {
  const base: Record<CaughtKind, number> = { BEHIND: 0.05, SLIP: 0.13, RING: 0.06, DEEP: 0.12, BOWLER: 0.15 };
  const skill = kind === 'BEHIND' ? skills(f).field.stumping - 10 : (f.fielding.catching*3+skills(f).field.reflexes)/4;
  return clamp((base[kind] - (skill - 65) * 0.003) * cond.dropMult, 0.02, 0.3);
}

// ---------------------------------------------------------------------------
// Shots, wagon wheel & regions
// ---------------------------------------------------------------------------

type W<T> = [T, number][];

function pickW<T>(rng: SeededRNG, table: W<T>): T {
  return rng.weightedPick(table.map((t) => t[0]), table.map((t) => t[1]));
}

function shotFor(outcome: BallOutcomeType, d: DeliveryType, isSpin: boolean, rng: SeededRNG): ShotType {
  if (outcome === 'DOT') {
    return isSpin ? pickW<ShotType>(rng, [['DEFENCE', 60], ['LEAVE', 15], ['SWEEP', 15], ['EDGE', 10]]) : pickW<ShotType>(rng, [['DEFENCE', 45], ['LEAVE', 30], ['DRIVE', 15], ['EDGE', 10]]);
  }
  if (outcome === 'ONE' || outcome === 'TWO' || outcome === 'THREE') {
    return isSpin
      ? pickW<ShotType>(rng, [['SWEEP', 20], ['FLICK', 25], ['DRIVE', 25], ['CUT', 15], ['GLANCE', 15]])
      : pickW<ShotType>(rng, [['DRIVE', 25], ['FLICK', 25], ['GLANCE', 15], ['CUT', 15], ['PULL', 10], ['DEFENCE', 10]]);
  }
  const six = outcome === 'SIX';
  switch (d) {
    case 'YORKER': case 'WIDE_YORKER':
      return six ? pickW<ShotType>(rng, [['SCOOP', 45], ['SLOG', 35], ['LOFTED_DRIVE', 20]]) : pickW<ShotType>(rng, [['SCOOP', 25], ['FLICK', 35], ['DRIVE', 20], ['SLOG', 20]]);
    case 'FULL':
      return six ? pickW<ShotType>(rng, [['LOFTED_DRIVE', 50], ['SLOG', 35], ['FLICK', 15]]) : pickW<ShotType>(rng, [['DRIVE', 55], ['LOFTED_DRIVE', 15], ['FLICK', 20], ['SLOG', 10]]);
    case 'SHORT':
      return six ? pickW<ShotType>(rng, [['PULL', 50], ['HOOK', 25], ['UPPERCUT', 25]]) : pickW<ShotType>(rng, [['PULL', 50], ['HOOK', 15], ['UPPERCUT', 20], ['CUT', 15]]);
    case 'SLOWER':
      return six ? pickW<ShotType>(rng, [['SLOG', 50], ['LOFTED_DRIVE', 50]]) : pickW<ShotType>(rng, [['LOFTED_DRIVE', 25], ['DRIVE', 25], ['SLOG', 25], ['CUT', 25]]);
    case 'FLIGHTED': case 'STOCK_SPIN': case 'QUICKER': case 'VARIATION':
      return six ? pickW<ShotType>(rng, [['LOFTED_DRIVE', 45], ['SLOG', 35], ['SWEEP', 20]]) : pickW<ShotType>(rng, [['SWEEP', 30], ['REVERSE_SWEEP', 10], ['DRIVE', 25], ['CUT', 20], ['SLOG', 15]]);
    default:
      return six ? pickW<ShotType>(rng, [['SLOG', 40], ['LOFTED_DRIVE', 30], ['PULL', 30]]) : pickW<ShotType>(rng, [['DRIVE', 35], ['CUT', 25], ['PULL', 10], ['SLOG', 15], ['EDGE', 15]]);
  }
}

// Wagon wheel angles for a RIGHT-hander, top-down, bowler's end at the top: 270 = straight, off side on the right.
const SHOT_ANGLE: Record<ShotType, [number, number, number][]> = {
  DEFENCE: [[270, 25, 0.5], [245, 15, 0.25], [295, 15, 0.25]],
  LEAVE: [[270, 20, 1]],
  DRIVE: [[270, 12, 0.3], [315, 18, 0.4], [295, 10, 0.15], [245, 12, 0.15]],
  LOFTED_DRIVE: [[270, 16, 0.5], [300, 14, 0.25], [245, 14, 0.25]],
  CUT: [[355, 20, 0.6], [25, 18, 0.4]],
  UPPERCUT: [[35, 12, 1]],
  PULL: [[205, 18, 0.55], [180, 15, 0.45]],
  HOOK: [[150, 16, 1]],
  SWEEP: [[190, 20, 0.6], [150, 16, 0.4]],
  REVERSE_SWEEP: [[25, 20, 1]],
  FLICK: [[200, 20, 0.7], [225, 14, 0.3]],
  GLANCE: [[140, 16, 1]],
  SLOG: [[215, 18, 0.7], [240, 14, 0.3]],
  SCOOP: [[125, 18, 1]],
  EDGE: [[40, 25, 0.6], [135, 20, 0.4]],
};

function wagon(shot: ShotType, outcome: BallOutcomeType, hand: 'RHB' | 'LHB', rng: SeededRNG): { w: WagonWheelPoint; region: string } {
  const table = SHOT_ANGLE[shot];
  const [c, sd] = (() => {
    const pick = rng.weightedPick(table, table.map((t) => t[2]));
    return [pick[0], pick[1]];
  })();
  let ang = (c + rng.normal(0, sd * 0.6) + 360) % 360;
  const region = regionName(ang);
  if (hand === 'LHB') ang = (180 - ang + 360) % 360; // mirror: off side flips to the other side
  const runs = outcome === 'ONE' ? 1 : outcome === 'TWO' ? 2 : outcome === 'THREE' ? 3 : outcome === 'FOUR' ? 4 : outcome === 'SIX' ? 6 : 0;
  const distancePct =
    outcome === 'SIX' ? rng.int(88, 100) : outcome === 'FOUR' ? rng.int(78, 92) : outcome === 'THREE' ? rng.int(60, 78) : outcome === 'TWO' ? rng.int(45, 68) : rng.int(12, 50);
  return { w: { angleDeg: Math.round(ang), distancePct, runs, isBoundary: runs >= 4 }, region };
}

export function regionName(a: number): string {
  if (a >= 250 && a < 290) return 'down the ground';
  if (a >= 290 && a < 325) return 'through the covers';
  if (a >= 325 || a < 15) return 'past point';
  if (a >= 15 && a < 70) return 'to third man';
  if (a >= 70 && a < 110) return 'past the keeper';
  if (a >= 110 && a < 150) return 'to fine leg';
  if (a >= 150 && a < 190) return 'to square leg';
  if (a >= 190 && a < 235) return 'over midwicket';
  return 'towards long-on';
}

// ---------------------------------------------------------------------------
// The delivery itself
// ---------------------------------------------------------------------------

export function simulateDelivery(env: BallEnv, rng: SeededRNG): DeliveryResult {
  const { bowler, striker, cond } = env;
  const isSpin = isSpinStyle(bowler.bowlingStyle);
  const p = computeProbs(env, rng);
  const speedKph = bowlerSpeed(bowler, p.delivery, isSpin, rng);
  const ph = phaseOf(env.over, env.totalOvers);

  let outcome = rng.weightedPick(p.outcomes, p.weights);
  let dismissalType: DismissalType | undefined;
  let caughtKind: CaughtKind | undefined;
  let fielder: Player | undefined;
  let dismissedEnd: 'STRIKER' | 'NON_STRIKER' = 'STRIKER';
  let dropped = false;
  let droppedBy: Player | undefined;
  let drsReviewed = false;
  let drsOverturned = false;
  let reviewBy: 'BAT' | 'FIELD' | undefined;
  let batLeft = env.batReviewsLeft;
  let fieldLeft = env.fieldReviewsLeft;
  let overthrows = 0;

  const expectedBat=p.weights[1]+2*p.weights[2]+3*p.weights[3]+4*p.weights[4]+6*p.weights[5]
  const base = (extra: Partial<DeliveryResult>): DeliveryResult => ({
    delivery:p.delivery,
    missed:!p.executed,
    length:lengthBand(p.delivery,p.executed),
    expectedBat,expectedCharge:expectedBat+p.weights[6]+p.weights[7],
    xRuns:p.weights.reduce((v,w,i)=>v+w*[0,1,2,3,4,6,1,1,1,1,0][i],0),
    xWickets:p.wicketChance,
    speedKph,
    intent: p.intent,
    outcome,
    isLegal: true,
    runsBatter: 0,
    runsExtras: 0,
    isWicket: false,
    dismissedEnd: 'STRIKER',
    dropped,
    droppedBy,
    overthrows: 0,
    drsReviewed,
    drsOverturned,
    reviewBy,
    freeHitNext: false,
    batReviewsLeft: batLeft,
    fieldReviewsLeft: fieldLeft,
    ...extra,
  });

  // ---- extras ------------------------------------------------------------
  if (outcome === 'WIDE') {
    return base({ isLegal: false, runsExtras: 1, extraType: 'WIDE', freeHitNext: env.freeHit });
  }
  if (outcome === 'NO_BALL') {
    return base({ isLegal: false, runsExtras: 1, extraType: 'NO_BALL', freeHitNext: true });
  }
  if (outcome === 'BYE' || outcome === 'LEG_BYE') {
    const runsExtras = rng.weightedPick([1, 2, 4], [75, 15, 10]);
    return base({ runsExtras, extraType: outcome === 'BYE' ? 'BYE' : 'LEG_BYE' });
  }

  // ---- bowler-credited wicket -------------------------------------------
  if (outcome === 'WICKET') {
    const mode = pickMode(p.delivery, p.intent, cond, rng);
    const others = env.fielders.filter((f) => f.id !== env.keeper.id && f.id !== bowler.id);
    const fieldPool = others.length > 0 ? others : env.fielders;

    if (mode === 'BOWLED') dismissalType = 'BOWLED';
    else if (mode === 'LBW') dismissalType = 'LBW';
    else if (mode === 'HIT') dismissalType = 'HIT_WICKET';
    else if (mode === 'STUMPED') { dismissalType = 'STUMPED'; fielder = env.keeper; }
    else {
      dismissalType = 'CAUGHT';
      if (mode === 'BEHIND') {
        caughtKind = rng.chance(0.72) ? 'BEHIND' : 'SLIP';
        fielder = caughtKind === 'BEHIND' ? env.keeper : pickFielder(fieldPool, rng);
      } else if (mode === 'CAB') {
        caughtKind = 'BOWLER';
        fielder = bowler;
      } else {
        caughtKind = mode === 'RING' ? 'RING' : 'DEEP';
        fielder = pickFielder(fieldPool, rng);
      }
      if (rng.chance(dropChance(caughtKind, fielder, cond))) {
        dropped = true;
        droppedBy = fielder;
        outcome = rng.weightedPick<BallOutcomeType>(['ONE', 'TWO', 'DOT', 'FOUR'], [50, 20, 20, 10]);
        dismissalType = undefined;
        fielder = undefined;
      }
    }

    // Umpire & DRS: only LBW and caught-behind are genuinely reviewable.
    const reviewable = outcome === 'WICKET' && (dismissalType === 'LBW' || caughtKind === 'BEHIND');
    if (reviewable) {
      if (rng.chance(0.07)) {
        // Umpire wrongly says not out. The fielding captain may review.
        if (fieldLeft > 0 && rng.chance(clamp(.65+(env.captainLeadership-65)*.004+(env.fieldBias??0)-(fieldLeft===1&&!ph.isDeath?.15:0),.12,.97))) {
          drsReviewed = true;
          reviewBy = 'FIELD';
          if (rng.chance(0.8)) drsOverturned = true; // decision changed to OUT
          else fieldLeft--;
          if (!drsOverturned) {
            outcome = 'DOT';
            dismissalType = undefined; caughtKind = undefined; fielder = undefined;
          }
        } else {
          outcome = 'DOT';
          dismissalType = undefined; caughtKind = undefined; fielder = undefined;
        }
      } else if (batLeft > 0 && rng.chance(clamp((dismissalType==='LBW'?.3:.22)+(env.reviewBias??0)+((env.batCaptain??65)-65)*.002-(batLeft===1&&!ph.isDeath?.12:0),.03,.85))) {
        drsReviewed = true;
        reviewBy = 'BAT';
        if (rng.chance(0.2)) {
          drsOverturned = true; // decision changed to NOT OUT
          outcome = 'DOT';
          dismissalType = undefined; caughtKind = undefined; fielder = undefined;
        } else {
          batLeft--;
        }
      }
    }
  }

  // ---- run-scoring outcomes ----------------------------------------------
  let runsBatter = 0;
  let runOut = false;
  if (outcome === 'ONE') runsBatter = 1;
  else if (outcome === 'TWO') runsBatter = 2;
  else if (outcome === 'THREE') runsBatter = 3;
  else if (outcome === 'FOUR') runsBatter = 4;
  else if (outcome === 'SIX') runsBatter = 6;

  const groundQ = avgRating(env.fielders, (f) => f.fielding.ground);
  const throwQ = avgRating(env.fielders, (f) => f.fielding.throwing*.8+(f.fielding.throwing+f.physical.stamina)*.1);

  if (outcome === 'FOUR') {
    // Sliding stop on the rope.
    const save = clamp(0.05 + (groundQ - 65) * 0.002, 0.02, 0.1) * (env.field === 'DEFENSIVE' || env.field === 'DEATH_CONTAIN' ? 1.3 : 1);
    if (rng.chance(save)) { outcome = 'THREE'; runsBatter = 3; }
  } else if (outcome === 'TWO') {
    const save = clamp(0.1 + (groundQ + throwQ - 130) * 0.003, 0.04, 0.2);
    if (rng.chance(save)) { outcome = 'ONE'; runsBatter = 1; }
  }

  if (outcome === 'ONE' || outcome === 'TWO' || outcome === 'THREE') {
    const attempt = outcome === 'ONE' ? 1 : outcome === 'TWO' ? 1.9 : 2.6;
    const runningQ = (striker.batting.running + env.nonStriker.batting.running) / 2;
    let pRO = 0.005 * attempt * Math.exp(-(runningQ - 65) * 0.012) * Math.exp((throwQ - 65) * 0.01);
    if (ph.isDeath) pRO *= 1.25;
    if (env.targetRuns !== undefined && ((env.targetRuns - env.totalRuns) / Math.max(1, env.totalOvers * 6 - env.legalBalls)) * 6 > 11) pRO *= 1.2;
    if (rng.chance(clamp(pRO, 0, 0.08))) {
      runOut = true;
      outcome = 'WICKET';
      dismissalType = 'RUN_OUT';
      const thrower = rng.weightedPick(env.fielders, env.fielders.map((f) => Math.max(5, f.fielding.throwing)));
      fielder = thrower;
      dismissedEnd = rng.chance(0.55) ? 'STRIKER' : 'NON_STRIKER';
      runsBatter = outcome === 'WICKET' ? (attempt >= 2.6 ? 2 : attempt >= 1.9 ? 1 : 0) : runsBatter;
    } else if (rng.chance(0.012 * Math.exp(-(throwQ - 65) * 0.01))) {
      // Overthrow.
      overthrows = rng.chance(0.12) ? 4 : 1;
      runsBatter += overthrows;
    }
  }

  const isWicket = outcome === 'WICKET';
  let shot: ShotType | undefined;
  let wagonWheel: WagonWheelPoint | undefined;
  let region: string | undefined;
  if (!isWicket) {
    const shotOutcome = overthrows ? 'ONE' : outcome;
    shot = shotFor(shotOutcome, p.delivery, isSpin, rng);
    // Turn a compatible scoring stroke into the batter's signature shot.
    if(shotOutcome==='FOUR'||shotOutcome==='SIX'){
      const fav=favouredShot(striker)
      const short=p.delivery==='SHORT'
      if(short&&(fav==='PULL'||(fav==='CUT'&&shotOutcome==='FOUR')))shot=fav
      if(isSpin&&fav==='SWEEP'&&p.delivery!=='QUICKER')shot=fav
      if(!short&&(p.delivery==='FULL'||p.delivery==='GOOD_LENGTH'||p.delivery==='FLIGHTED')){
        if(fav==='DRIVE'||fav==='LOFTED_DRIVE')shot=shotOutcome==='SIX'?'LOFTED_DRIVE':fav
        else if(fav==='FLICK')shot=fav
      }
    }
    if (outcome === 'ONE' || outcome === 'TWO' || outcome === 'THREE' || outcome === 'FOUR' || outcome === 'SIX') {
      const wg = wagon(shot, outcome, striker.battingHand, rng);
      wagonWheel = wg.w;
      region = wg.region;
    }
  } else if (dismissalType === 'CAUGHT' || dismissalType === 'LBW' || dismissalType === 'BOWLED') {
    shot = dismissalType === 'CAUGHT' ? (caughtKind === 'BEHIND' ? 'EDGE' : caughtKind === 'DEEP' ? 'SLOG' : 'LOFTED_DRIVE') : dismissalType === 'LBW' ? 'DEFENCE' : 'DRIVE';
  }

  if (runOut) {
    // A run-out is not a bowler wicket and not a boundary; free-hit run-outs are allowed.
  }

  return base({
    outcome,
    isLegal: true,
    runsBatter,
    isWicket,
    dismissalType: isWicket ? dismissalType : undefined,
    caughtKind: isWicket ? caughtKind : dropped ? caughtKind : undefined,
    dismissedEnd,
    fielder: isWicket ? fielder : undefined,
    dropped,
    droppedBy,
    overthrows,
    shot,
    wagonWheel,
    region,
    freeHitNext: false,
  });
}

// ---------------------------------------------------------------------------
// Commentary
// ---------------------------------------------------------------------------

const last = (n: string): string => n.split(' ').slice(-1)[0];

const DEL_TXT: Record<DeliveryType, string[]> = {
  YORKER: ['a yorker', 'in the blockhole', 'full and at the toes'],
  WIDE_YORKER: ['a wide yorker', 'full and wide outside off'],
  FULL: ['full and driveable', 'pitched up', 'a full ball'],
  GOOD_LENGTH: ['on a good length', 'back of a length', 'just short of a good length'],
  SHORT: ['a short ball', 'a bouncer', 'banged in short'],
  SLOWER: ['a slower ball', 'a back-of-the-hand slower one', 'a cutter'],
  FLIGHTED: ['flighted up', 'tossed up', 'a loopy delivery'],
  STOCK_SPIN: ['on a good length, turning', 'fired in with some turn', 'a stock ball'],
  QUICKER: ['a quicker, flatter one', 'darted in flat', 'a skiddy arm-ball'],
  VARIATION: ['a googly', 'a variation out of the hand', 'a carrom ball'],
};

export interface CommentaryCtx {
  over: number;
  ballInOver: number;
  bowler: Player;
  batter: Player;
  res: DeliveryResult;
  executed?: boolean;
  note?: string;
}

export function buildCommentary(c: CommentaryCtx, rng: SeededRNG): string {
  const { res, bowler, batter } = c;
  const ov = `${c.over}.${c.ballInOver}`;
  const b = last(bowler.name);
  const t = last(batter.name);
  const intended=rng.pick(DEL_TXT[res.delivery])
  const dtxt=res.missed&&res.delivery.includes('YORKER')?'missed yorker, a full toss':res.missed&&res.delivery==='SLOWER'?'slower ball telegraphed':intended;
  const spd = `${res.speedKph}km/h`;
  const head = `${ov} ${b} to ${t}, ${spd}`;
  const f = res.fielder ? last(res.fielder.name) : 'fielder';
  const reg = res.region ?? '';

  if (res.drsReviewed && res.reviewBy === 'BAT' && res.drsOverturned) {
    return `${head}, given OUT! ${t} reviews straight away — ball-tracking and UltraEdge say NOT OUT. Reprieve!`;
  }
  if (res.drsReviewed && res.reviewBy === 'FIELD' && res.drsOverturned && res.isWicket) {
    return `${head}, not out says the umpire — ${b}'s side review! Decision overturned: ${t} has to go.`;
  }
  if (res.dropped) {
    return `${head}, ${dtxt}. DROPPED! ${res.droppedBy ? last(res.droppedBy.name) : f} puts down a straightforward chance${res.runsBatter ? `, ${res.runsBatter} run${res.runsBatter > 1 ? 's' : ''}` : ''}.`;
  }

  switch (res.outcome) {
    case 'DOT':
      return `${head}, ${dtxt}. ${rng.pick(['No run.', 'Defended solidly.', 'Beats the bat!', 'Left alone.', 'Pushed to the fielder, no run.'])}`;
    case 'ONE':
    case 'TWO':
    case 'THREE': {
      const n = res.runsBatter;
      const ot = res.overthrows ? ` Overthrow! ${res.overthrows} extra.` : '';
      return `${head}, ${n} run${n > 1 ? 's' : ''}. ${rng.pick(['Worked', 'Pushed', 'Nudged', 'Clipped'])} ${reg || 'into the gap'}.${ot}`;
    }
    case 'FOUR':
      return `${head}, FOUR! ${dtxt}, ${rng.pick(['cracked', 'timed beautifully', 'punched', 'smashed'])} ${reg || 'to the rope'}!${c.executed === false ? ' Poorly executed, put away.' : ''}`;
    case 'SIX':
      return `${head}, SIX! ${dtxt}, ${rng.pick(['launched', 'creamed', 'dispatched', 'smoked'])} ${reg || 'into the stands'}!`;
    case 'WIDE':
      return `${head}, WIDE. ${rng.pick(['Strays down leg.', 'Too wide outside off.', 'Misses the line completely.', 'Sprayed, a free run.'])}`;
    case 'NO_BALL':
      return `${head}, NO BALL! ${rng.pick(['Overstepped.', 'Waist-high full toss.', 'Front foot over the line.'])} Free hit coming up!`;
    case 'BYE':
      return `${head}, ${res.runsExtras} bye${res.runsExtras > 1 ? 's' : ''}. Beats everyone!`;
    case 'LEG_BYE':
      return `${head}, ${res.runsExtras} leg bye${res.runsExtras > 1 ? 's' : ''}. Off the pads.`;
    case 'WICKET': {
      switch (res.dismissalType) {
        case 'BOWLED':
          return `${head}, ${dtxt}. OUT! BOWLED! ${t}'s stumps are shattered.`;
        case 'LBW':
          return `${head}, ${dtxt}. OUT! LBW! Struck in front, finger goes up${res.drsReviewed ? ' — and the review confirms it' : ''}.`;
        case 'STUMPED':
          return `${head}, ${dtxt}. OUT! STUMPED! ${f} whips off the bails — ${t} is beaten in flight.`;
        case 'RUN_OUT':
          return `${head}, RUN OUT! Direct hit from ${f}, ${t === last(res.fielder?.name ?? '') ? 'and' : ''} a mix-up in the middle.`;
        case 'HIT_WICKET':
          return `${head}, OUT! HIT WICKET! ${t} loses his balance and dislodges the bails.`;
        default: {
          if (res.caughtKind === 'BEHIND') return `${head}, ${dtxt}. OUT! CAUGHT BEHIND! A thin edge and ${f} takes it cleanly.`;
          if (res.caughtKind === 'SLIP') return `${head}, ${dtxt}. OUT! CAUGHT in the slips by ${f}!`;
          if (res.caughtKind === 'BOWLER') return `${head}, ${dtxt}. OUT! Caught & bowled by ${b}!`;
          if (res.caughtKind === 'DEEP') return `${head}, ${dtxt}. OUT! Skied and CAUGHT by ${f} in the deep!`;
          return `${head}, ${dtxt}. OUT! Mistimed and CAUGHT by ${f}.`;
        }
      }
    }
  }
}
