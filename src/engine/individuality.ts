import type { BallEvent, GameState, Player, Performance, MatchResult } from './types';
import { isSpinStyle } from './playerUtils';

const clamp = (v: number, n: number) => Math.min(n, Math.max(-n, v));
export function signature(p: Player) {
  let h = 2166136261;
  for (const c of p.id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export const batStyles = ['Fast starter', 'Gap finder', 'Counterpuncher', 'Patient builder', 'Late accelerator'];
export const bowlStyles = ['Control', 'Change of pace', 'Hard lengths', 'Wicket hunter'];
export const personalities = ['Ambitious', 'Loyal', 'Composed', 'Driven', 'Independent'];
export function favouredShot(p: Player) {
  const id = signature(p);
  if (p.batting.timing >= p.batting.power + 7) return 'DRIVE';
  if (p.batting.vsSpin >= p.batting.vsPace + 6) return 'SWEEP';
  if (p.batting.power >= p.batting.timing + 8) return 'LOFTED_DRIVE';
  return (['PULL', 'CUT', 'FLICK', 'DRIVE', 'LOFTED_DRIVE'] as const)[(id >>> 9) % 5];
}
export function identity(p: Player) {
  const n = signature(p);
  return {
    shot: favouredShot(p),
    bat: batStyles[n % 5],
    bowl: bowlStyles[(n >>> 6) % 4],
    personality: personalities[(n >>> 12) % 5],
  };
}
export function historyEdge(p: Player, b: Player, mate: Player) {
  const [balls, runs, outs] = p.duels?.[b.id] ?? [0, 0, 0];
  const familiarity = Math.min(1, (p.pairs?.[mate.id] ?? 0) / 160);
  return clamp((runs - 1.55 * balls - 5 * (outs - 0.05 * balls)) / (balls + 34), 0.15) + 0.045 * familiarity;
}
export function rhythm(events: BallEvent[], innings: number, id: string) {
  let score = 0;
  for (let i = events.length - 1; i >= Math.max(0, events.length - 8); i--) {
    const e = events[i];
    if (e.innings !== innings) break;
    const scale = e.batterId === id ? 1 : 0.4;
    score += e.isWicket ? -5 : e.runsBatter >= 4 ? 3 * scale : e.runsBatter + e.runsExtras === 0 ? -scale : 0;
  }
  return clamp(score, 10);
}
export const lengthLabels = ['Full toss', 'Yorker', 'Full', 'Good', 'Short'];
export function lengthBand(type: string, hit: boolean) {
  if (type.includes('YORKER')) return hit ? 1 : 0;
  if (type === 'SLOWER' && !hit) return 2;
  if (type === 'SHORT') return hit ? 4 : 3;
  if (type === 'FULL' || type === 'FLIGHTED') return hit ? 2 : 3;
  return hit ? 3 : 4;
}
function add(p: Player, key: string, e: BallEvent, bowling: boolean) {
  const splits = (p.splits ??= {});
  const v: Performance = (splits[key] ??= [0, 0, 0, 0, 0, 0, 0]);
  const legal = e.extraType !== 'WIDE' && e.extraType !== 'NO_BALL';
  const charge = bowling && (e.extraType === 'WIDE' || e.extraType === 'NO_BALL') ? e.runsExtras : 0;
  v[0] += Number(legal);
  v[1] += e.runsBatter + charge;
  v[2] += Number(e.isWicket && e.dismissalType !== 'RUN_OUT');
  v[3] += Number(legal && !e.runsBatter && !e.runsExtras);
  v[4] += Number(e.outcome === 'FOUR' || e.outcome === 'SIX');
  v[5] = Math.round((v[5] + (e.xRuns ?? 0)) * 1000) / 1000;
  v[6] = Math.round((v[6] + (e.xWickets ?? 0)) * 10000) / 10000;
}
export function logMatch(s: GameState, m: MatchResult) {
  for (const e of m.balls) {
    if (e.innings > 2) continue;
    const p = s.players[e.batterId],
      b = s.players[e.bowlerId],
      mate = s.players[e.nonStrikerId];
    if (!p || !b || !mate) continue;
    const legal = e.extraType !== 'WIDE' && e.extraType !== 'NO_BALL';
    const line = ((p.duels ??= {})[b.id] ??= [0, 0, 0]);
    line[0] += Number(legal);
    line[1] += e.runsBatter;
    line[2] += Number(e.isWicket && e.dismissalType !== 'RUN_OUT');
    if (legal)
      for (const [first, other] of [
        [p, mate],
        [mate, p],
      ]) {
        const links = (first.pairs ??= {});
        links[other.id] = (links[other.id] ?? 0) + 1;
      }
    for (const key of ['bat', isSpinStyle(b.bowlingStyle) ? 'spin' : 'pace', 'at:' + m.venueId])
      add(p, key, e, false);
    for (const key of ['bowl', 'bowled:' + m.venueId]) add(b, key, e, true);
    if (e.length != null) (b.lengths ??= [0, 0, 0, 0, 0])[e.length]++;
    if (e.wagonWheel && e.runsBatter)
      (p.zones ??= Array(12).fill(0))[Math.floor(((e.wagonWheel.angleDeg + 465) % 360) / 30)] += e.runsBatter;
  }
}
