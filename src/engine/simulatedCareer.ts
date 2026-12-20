import { Player } from './types';
import { SeededRNG } from './rng';
import { isBowlerOption, isSpinStyle } from './playerUtils';
import { attachBattingProfile, RawStatsEntry } from './battingStats';
import { attachBowlingProfile, RawBowlingSplit, RawBowlingStatsEntry } from './bowlingStats';
import { anchorRatingsToCurrent, deriveCareerStatsFromAttributes } from './statsRatingEngine';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** True when a player has no real or simulated history yet (a freshly created custom player). */
export function needsSimulatedCareer(p: Player): boolean {
  return (p.careerStats?.matches ?? 0) === 0 && !p.battingProfile && !p.bowlingProfile;
}

/**
 * Gives a brand-new player a believable T20 history that MATCHES his ratings:
 *   ratings -> career totals -> pace/spin batting splits + phase bowling splits (the same shape as the
 *   shipped database), then anchors the ratings so the first matches cannot pull them down.
 *
 * Without this a new player has no stats, and after a match or two the game re-derives his ratings from
 * (almost) nothing and they collapse.
 */
export function simulateCareerForPlayer(p: Player, rng: SeededRNG): void {
  const cs = deriveCareerStatsFromAttributes(p, rng);
  p.careerStats = cs;

  /* ---------------- batting: split career totals into vs-pace / vs-spin ---------------- */
  const dismissals = Math.max(1, cs.innings - cs.notOuts);
  // Specialists score faster and get out less against the type they are rated higher against.
  const edge = clamp((p.batting.vsPace - p.batting.vsSpin) * 0.006, -0.18, 0.18);
  const ballsP = Math.round(cs.balls * 0.62);
  const ballsS = cs.balls - ballsP;
  const wRunP = ballsP * (1 + edge);
  const wRunS = ballsS * (1 - edge);
  const runsP = Math.round(cs.runs * (wRunP / Math.max(1, wRunP + wRunS)));
  const runsS = cs.runs - runsP;
  const wDisP = ballsP * (1 - edge);
  const wDisS = ballsS * (1 + edge);
  const disP = Math.min(dismissals, Math.max(0, Math.round(dismissals * (wDisP / Math.max(1, wDisP + wDisS)))));
  const disS = dismissals - disP;
  const dotRate = clamp(0.38 - (p.batting.timing - 50) * 0.0025, 0.22, 0.5);

  const split = (balls: number, runs: number, dis: number, innings: number) => {
    const share = cs.runs > 0 ? runs / cs.runs : 0;
    const fours = Math.round(cs.fours * share);
    const sixes = Math.round(cs.sixes * share);
    const dots = Math.max(0, Math.min(Math.round(balls * dotRate), balls - fours - sixes));
    return { matches: cs.matches, innings, runs, ballsFaced: balls, dismissals: dis, fours, sixes, dotBalls: dots };
  };
  const batRaw: RawStatsEntry = {
    key: p.id,
    name: p.name,
    battingVsPace: split(ballsP, runsP, disP, Math.max(1, Math.round(cs.innings * 0.94))),
    battingVsSpin: split(ballsS, runsS, disS, Math.max(1, Math.round(cs.innings * 0.82))),
  };
  attachBattingProfile(p, batRaw, true);

  /* ---------------- bowling: split into powerplay / middle / death ---------------- */
  if (isBowlerOption(p) && cs.ballsBowled > 0) {
    const spin = isSpinStyle(p.bowlingStyle);
    const death = clamp((spin ? 0.12 : 0.26) + (p.bowling.deathSkill - 50) * 0.002, 0.07, 0.4);
    const pp = clamp(spin ? 0.2 : 0.32, 0.1, 0.4);
    const share = { powerplay: pp, middleOvers: 1 - pp - death, deathOvers: death };
    const econMult = { powerplay: 1.0, middleOvers: 0.93, deathOvers: clamp(1.2 - (p.bowling.deathSkill - 50) * 0.004, 0.95, 1.35) };
    const wktMult = { powerplay: 0.9, middleOvers: spin ? 1.15 : 1.0, deathOvers: 1.0 };
    const keys = ['powerplay', 'middleOvers', 'deathOvers'] as const;

    const rawRuns = keys.map((k) => (cs.ballsBowled * share[k]) / 6 * econMult[k]);
    const rawWkts = keys.map((k) => share[k] * wktMult[k]);
    const sumRuns = rawRuns.reduce((a, b) => a + b, 0);
    const sumWkts = rawWkts.reduce((a, b) => a + b, 0);
    const dotRate = clamp(0.4 + (p.bowling.accuracy - 50) * 0.003, 0.3, 0.55);

    const phase = {} as Record<(typeof keys)[number], RawBowlingSplit>;
    keys.forEach((k, i) => {
      const balls = Math.round(cs.ballsBowled * share[k]);
      const runs = Math.round((cs.runsConceded * rawRuns[i]) / sumRuns);
      phase[k] = {
        matches: cs.matches,
        innings: Math.max(1, Math.round((cs.bowlingInnings ?? 0) * 0.9)),
        overs: Number((balls / 6).toFixed(1)),
        balls,
        maidens: Math.round((cs.maidens * share[k])),
        runsConceded: runs,
        wickets: Math.round((cs.wickets * rawWkts[i]) / sumWkts),
        dotBalls: Math.round(balls * dotRate),
        foursConceded: Math.round(runs * 0.34 / 4),
        sixesConceded: Math.round(runs * 0.2 / 6),
        wides: Math.round(balls * 0.02),
        noBalls: Math.round(balls * 0.004),
      };
    });
    const bowlRaw: RawBowlingStatsEntry = { key: p.id, name: p.name, bowlingStats: { phaseStats: phase } };
    attachBowlingProfile(p, bowlRaw, true);
  }

  // Ratings stay exactly as entered; the gap to the stat-derived values becomes a permanent offset.
  anchorRatingsToCurrent(p);
}
