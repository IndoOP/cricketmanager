// Rain rules (DLS-style) and win probability.
//
// The official Duckworth-Lewis-Stern tables are proprietary, so this module implements the same published
// *method* — a resource percentage R(overs left, wickets lost) with team-1 / team-2 resource accounting —
// on a resource table fitted to THIS game's own match engine (see scripts/collectDls.ts and scripts/fitDls.py).
// That makes revised targets self-consistent: a team that really would score 60% of an innings' runs with
// 12 overs and 3 wickets in hand is given 60% of the resources.

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * R(u, w) = Z0[w] * (1 - exp(-B[w] * u)); u = overs left, w = wickets lost.
 * Fitted to ~7,600 simulated first innings (expected runs still to come from each state) with scripts/fitDls.py.
 * Re-fit whenever the ball model is re-calibrated.
 */
export const DLS_Z0: number[] = [321.8, 274.3, 227.4, 183.1, 143.8, 110.5, 82.3, 60.4, 42.9, 30.0];
export const DLS_B: number[] = [0.041, 0.049, 0.059, 0.074, 0.096, 0.122, 0.149, 0.173, 0.192, 0.210];

function rawResource(oversLeft: number, w: number): number {
  return DLS_Z0[w] * (1 - Math.exp(-DLS_B[w] * oversLeft));
}

/** Expected runs still to come; forced monotonic so losing a wicket can never add resources. */
function absResource(oversLeft: number, wicketsLost: number): number {
  if (oversLeft <= 0 || wicketsLost >= 10) return 0;
  const w = clamp(Math.floor(wicketsLost), 0, 9);
  let r = rawResource(oversLeft, 0);
  for (let k = 1; k <= w; k++) r = Math.min(r, rawResource(oversLeft, k));
  return r;
}

const FULL = absResource(20, 0);

/** Percentage of a fresh 20-over innings' scoring resources left with `oversLeft` overs and `wicketsLost` down. */
export function resourcePct(oversLeft: number, wicketsLost: number): number {
  return (100 * absResource(oversLeft, wicketsLost)) / FULL;
}

/**
 * Team 1's total resources for its innings.
 * `cut` is set if the innings was shortened part-way through: it was scheduled for `fromOvers`, cut to `toOvers`
 * when `oversBowled` overs had been bowled with `wickets` down.
 */
export function team1Resources(
  scheduledOvers: number,
  cut?: { fromOvers: number; toOvers: number; oversBowled: number; wickets: number }
): number {
  if (!cut) return resourcePct(scheduledOvers, 0);
  const lost =
    resourcePct(cut.fromOvers - cut.oversBowled, cut.wickets) - resourcePct(cut.toOvers - cut.oversBowled, cut.wickets);
  return resourcePct(cut.fromOvers, 0) - Math.max(0, lost);
}

/** Team 2's total resources, accounting for an optional mid-innings cut (same arguments as team1Resources). */
export const team2Resources = team1Resources;

/**
 * Revised target (runs needed to WIN). `par = S1 x R2/R1` when team 2 has fewer resources; when it has more,
 * the excess is converted at the average-score rate `g`.
 */
export function revisedTarget(s1: number, r1: number, r2: number, g: number): number {
  if (r2 <= r1) return Math.floor((s1 * r2) / r1) + 1;
  return Math.floor(s1 + (g * (r2 - r1)) / 100) + 1;
}

/** Par score at a stoppage: what team 2 needed to be at, given the resources it has used so far. */
export function parScoreAtStop(s1: number, r1: number, r2Total: number, r2Remaining: number, g: number): number {
  const used = r2Total - r2Remaining;
  if (r2Total <= r1) return Math.floor((s1 * used) / r1);
  return Math.floor(((s1 + (g * (r2Total - r1)) / 100) * used) / r2Total);
}

// ---------------------------------------------------------------------------
// Win probability
// ---------------------------------------------------------------------------

/** Standard normal CDF (Abramowitz-Stegun 7.1.26). */
export function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

export interface WinProbInput {
  inningsNum: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  scheduledOvers: number;
  /** Chase only: runs still needed to win (>0). */
  needed?: number;
  /** Expected score of a full fresh 20-over innings in these conditions. */
  expectedFull: number;
  /** Quality of the batters still to come relative to an average side (~0.85 - 1.15). */
  batFactor: number;
}

/** Probability (0-1) that the team batting FIRST wins, from the current state. */
export function winProbabilityBatFirst(i: WinProbInput): number {
  const oversLeft = Math.max(0, i.scheduledOvers - i.legalBalls / 6);
  const res = resourcePct(oversLeft, i.wickets);
  const sigmaFull = 0.165 * i.expectedFull;

  if (i.inningsNum === 2) {
    const needed = i.needed ?? 0;
    if (needed <= 0) return 0;
    if (res <= 0 || i.wickets >= 10) return 1;
    // Runs still obtainable: share of a fresh innings' resources, scaled to this innings' length.
    const scale = i.scheduledOvers / 20;
    const mu = i.expectedFull * (res / 100) * clamp(i.batFactor, 0.8, 1.2) * (scale < 1 ? 0.98 + 0.02 * scale : 1);
    const sigma = Math.max(1.2, sigmaFull * Math.sqrt(res / 100));
    const chaseWin = phi((mu - needed + 0.5) / sigma);
    return clamp(1 - chaseWin, 0.001, 0.999);
  }

  const projected = i.runs + i.expectedFull * (res / 100) * clamp(i.batFactor, 0.8, 1.2) * (i.scheduledOvers / 20 < 1 ? 1 : 1);
  const chaseExpected = i.expectedFull * (i.scheduledOvers / 20 < 1 ? 0.9 + 0.1 * (i.scheduledOvers / 20) : 1) * 0.985;
  const sigma = Math.sqrt((sigmaFull * Math.sqrt(res / 100)) ** 2 + sigmaFull ** 2);
  return clamp(phi((projected - chaseExpected) / sigma), 0.01, 0.99);
}
