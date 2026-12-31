// AI "captain" decisions used by the match engine: who bowls, who bats next, how the field is set,
// when to use the impact player, and who goes out for a super over.
// Pure functions of match state. The only randomness is a little judgement noise in bowler choice.

import {context,matchup} from './intelligence'
import { FieldPreset, Player, Team } from './types';
import { SeededRNG } from './rng';
import { getBattingRating, getBowlingRating, isBowlerOption, isSpinStyle } from './playerUtils';
import { getStatBowlingMatchup } from './bowlingStats';
import { LiveConditions } from './conditions';
import { PhaseInfo, phaseOf } from './ballModel';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface BowlerCounter {
  player: Player;
  balls: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  maidens: number;
}

export function chooseBowlerForOver(
  over: number,
  totalOvers: number,
  bowlingTeam: Team,
  bowlers: BowlerCounter[],
  lastBowlerId: string | null,
  striker: Player,
  maxOversPerBowler: number,
  rng: SeededRNG,
  cond?: LiveConditions
): BowlerCounter {
  const underCap = bowlers.filter((b) => Math.floor(b.balls / 6) < maxOversPerBowler);
  const nonConsecutive = underCap.filter((b) => b.player.id !== lastBowlerId);
  const pool = nonConsecutive.length > 0 ? nonConsecutive : underCap;

  if (pool.length === 0) {
    throw new Error(`No eligible bowlers remaining under the ${maxOversPerBowler}-over cap for ${bowlingTeam.name}.`);
  }

  // Respect explicit 20-over grid assignment if eligible
  const plannedId = bowlingTeam.tactics.overPlan?.[over];
  if (plannedId) {
    const plannedBowler = pool.find((b) => b.player.id === plannedId);
    if (plannedBowler) return plannedBowler;
  }

  const ph = phaseOf(over, totalOvers);
  const plan = bowlingTeam.tactics.bowlingPlan;
  const oversRemainingInInnings = Math.max(1, totalOvers - over);

  const scored = pool.map((b) => {
    const p = b.player;
    const isSpin = isSpinStyle(p.bowlingStyle);
    const oversBowled = Math.floor(b.balls / 6);
    const oversLeftForBowler = maxOversPerBowler - oversBowled;
    const phases=context(p).phases
    const fit=phases[ph.isPowerplay?0:ph.isDeath?2:1]
    let score = getBowlingRating(p)*.66+fit*.34-matchup(striker,p).edge*.25
    if(!ph.isDeath&&over>6&&phases[2]>=80&&oversLeftForBowler<=2)score-=12

    // Don't strand a bowler with too many overs left at the end of the innings.
    if (oversLeftForBowler >= Math.ceil(oversRemainingInInnings / 2) && oversRemainingInInnings <= 4) score += 25;

    if (ph.isPowerplay) {
      score += phases[0]*.23;
      if (plan.powerplayBowlerIds.includes(p.id)) score += 18;
    } else if (ph.isDeath) {
      score += p.bowling.deathSkill * 0.35;
      if (isSpin) score -= 8;
      if (plan.deathBowlerIds.includes(p.id)) score += 20;
    } else {
      if (isSpin) score += 8;
      if (plan.middleBowlerIds.includes(p.id)) score += 15;
    }

    // The matchup score already includes sample-weighted duel history.
    if(!ph.isDeath && oversLeftForBowler <= (bowlingTeam.reserve?.[p.id]??0))score-=100
    if (bowlingTeam.tactics.saveBestDeathBowler && !ph.isDeath && p.bowling.deathSkill >= 78 && oversBowled >= 2) score -= 14;
    if (bowlingTeam.tactics.preferSpinVsLeftHanders && striker.battingHand === 'LHB' && p.bowlingStyle === 'OB') score += 10;
    if (b.balls >= 12 && b.runs / (b.balls / 6) > 11.5) score -= 10;

    // Real stat profile for this phase.
    const bm = getStatBowlingMatchup(p, ph.key);
    if (bm) score += clamp((1 - bm.economyRel) * 20, -8, 8) + clamp((bm.wicketRel - 1) * 8, -4, 6);

    // Conditions: turn and dew for spinners, movement for quicks.
    if (cond) {
      if (isSpin) score += clamp((cond.spinMove - 1) * 22, -8, 9) - cond.dew * 10;
      else score += clamp((cond.paceMove - 1) * 22, -8, 9) + (ph.isPowerplay ? cond.swing * 8 : 0);
    }

    score += rng.float(-4, 4);
    return { bowler: b, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].bowler;
}

/** Choose who comes in next. Normally the next in the order, but a late wicket sends a hitter up the order. */
export function aiNextBatter(
  availableIds: string[],
  players: Record<string, Player>,
  over: number,
  totalOvers: number,
  requiredRate: number | null, bowler?:Player, slot=3
): string {
  if (availableIds.length <= 1) return availableIds[0];
  const ph = phaseOf(over, totalOvers);
  const desperate = requiredRate !== null && requiredRate > 11 && over >= totalOvers * 0.5;
  if (!bowler && !ph.isDeath && !desperate) return availableIds[0];
  const cands = availableIds.slice(0, 3);
  const score = (id: string): number => {
    const p = players[id];
    if (!p) return 0;
    const fit=bowler?context(p).positions[slot-1]??60:60
    const edge=bowler?matchup(p,bowler).edge:0
    if(!ph.isDeath&&!desperate)return getBattingRating(p)+fit*.35+edge*.42
    return getBattingRating(p) + edge*.32 + p.batting.power * 0.25 + (p.archetype === 'FINISHER' ? 6 : 0);
  };
  let best = cands[0];
  let bestScore = score(best) + 5; // order has a little inertia
  for (const id of cands.slice(1)) {
    if (score(id) > bestScore) {
      best = id;
      bestScore = score(id);
    }
  }
  return best;
}

/** Dynamic field setting for AI captains, starting from the team's tactics. */
export function chooseFieldPresetAI(
  team: Team,
  ph: PhaseInfo,
  overSummaries: { runs: number; wickets: number }[],
  strikerBalls: number
): FieldPreset {
  const base = ph.isPowerplay ? team.tactics.powerplayField : ph.isDeath ? team.tactics.deathField : team.tactics.middleField;
  const recent = overSummaries.slice(-2);
  const conceded = recent.reduce((s, o) => s + o.runs, 0);
  const wk = recent.reduce((s, o) => s + o.wickets, 0);
  if (wk >= 2) return ph.isDeath ? 'BALANCED' : 'ATTACKING';
  if (strikerBalls < 6 && !ph.isDeath) return 'ATTACKING';
  if (conceded >= 24) return ph.isDeath ? 'DEATH_CONTAIN' : 'DEFENSIVE';
  return base;
}

// ---------------------------------------------------------------------------
// Impact player
// ---------------------------------------------------------------------------

export interface ImpactPick {
  subId: string;
  replacedId: string;
}

function overseasCount(ids: string[], players: Record<string, Player>): number {
  return ids.filter((id) => players[id]?.isOverseas).length;
}

/**
 * Decide whether (and how) the AI uses its impact player.
 * role 'BOWL': bring in a better bowler for the weakest bowling option who has nothing left to do.
 * role 'BAT':  bring in a better batter for the player least likely to bat.
 */
export function planImpact(
  role: 'BAT' | 'BOWL',
  xiIds: string[],
  impactIds: string[],
  keeperId: string | null,
  players: Record<string, Player>
): ImpactPick | null {
  const xi = xiIds.map((id) => players[id]).filter(Boolean);
  const subs = impactIds.map((id) => players[id]).filter((p): p is Player => Boolean(p) && !p.absence && !p.injury && !xiIds.includes(p.id) && (!p.isOverseas||overseasCount(xiIds,players)<4));
  if (subs.length === 0 || xi.length === 0) return null;

  const rate = role === 'BOWL' ? (p: Player): number => getBowlingRating(p) : (p: Player): number => getBattingRating(p);
  const eligible = subs.filter((s) => (role === 'BOWL' ? isBowlerOption(s) : true));
  if (eligible.length === 0) return null;
  const best = eligible.reduce((a, b) => (rate(b) > rate(a) ? b : a));

  const topBowlers = new Set(
    [...xi]
      .filter(isBowlerOption)
      .sort((a, b) => getBowlingRating(b) - getBowlingRating(a))
      .slice(0, 5)
      .map((p) => p.id)
  );
  const replaceable = xi.filter((p) => p.id !== keeperId && (role === 'BAT' || !topBowlers.has(p.id)));
  if (replaceable.length === 0) return null;
  const weakest = replaceable.reduce((a, b) => (rate(b) < rate(a) ? b : a));

  const margin = role === 'BOWL' ? 4 : 6;
  if (rate(best) - rate(weakest) < margin) return null;

  return { subId: best.id, replacedId: weakest.id };
}

// ---------------------------------------------------------------------------
// Super over
// ---------------------------------------------------------------------------

export function pickSuperOverBatters(xiIds: string[], players: Record<string, Player>, excluded: Set<string>): string[] {
  const xi = xiIds.map((id) => players[id]).filter(Boolean);
  const pool = xi.filter((p) => !excluded.has(p.id));
  const use = pool.length >= 3 ? pool : xi;
  return [...use]
    .sort((a, b) => getBattingRating(b) + b.batting.power * 0.25 - (getBattingRating(a) + a.batting.power * 0.25))
    .slice(0, 3)
    .map((p) => p.id);
}

export function pickSuperOverBowler(xiIds: string[], players: Record<string, Player>, excluded: Set<string>): string {
  const xi = xiIds.map((id) => players[id]).filter((p): p is Player => Boolean(p) && isBowlerOption(p));
  const pool = xi.filter((p) => !excluded.has(p.id));
  const use = pool.length > 0 ? pool : xi;
  return use.reduce((a, b) => (getBowlingRating(b) + b.bowling.deathSkill * 0.4 > getBowlingRating(a) + a.bowling.deathSkill * 0.4 ? b : a)).id;
}
