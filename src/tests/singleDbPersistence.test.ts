import { describe, it, expect } from 'vitest';
import fullDb from '../../ipl2027_full_database.json';
import { createInitialDatabase } from '../data/dbLoader';
import { SeededRNG } from '../engine/rng';
import { syncPlayerRatingsFromCareerStats } from '../engine/statsRatingEngine';
import { ALL_RATING_KEYS, getPlayerAttr } from '../engine/ratingLayers';
import { Player } from '../engine/types';

type Entry = { key: string; name: string; batting: Record<string, number>; bowling: Record<string, number> };

function load() {
  return createInitialDatabase(new SeededRNG(2027), 'team_mi').players;
}

describe('single-file database + persistent ratings', () => {
  it('loads ratings from ipl2027_full_database.json exactly', () => {
    const players = Object.values(load());
    const byKey = new Map<string, Player>();
    for (const p of players) byKey.set(p.contract.teamId ? `${p.contract.teamId}:${p.name}` : p.id, p);
    let checked = 0;
    for (const e of (fullDb as unknown as { players: Entry[] }).players) {
      const p = byKey.get(e.key);
      if (!p) continue;
      for (const k of Object.keys(e.batting)) expect(p.batting[k as keyof Player['batting']]).toBe(e.batting[k]);
      for (const k of Object.keys(e.bowling)) expect(p.bowling[k as keyof Player['bowling']]).toBe(e.bowling[k]);
      checked++;
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('ratings do not change after post-match refreshes', () => {
    const players = Object.values(load());
    const before = players.map((p) => ALL_RATING_KEYS.map((k) => getPlayerAttr(p, k)));
    players.forEach((p) => { p.careerStats.matches++; syncPlayerRatingsFromCareerStats(p); });
    let maxDrift = 0;
    players.forEach((p, i) => ALL_RATING_KEYS.forEach((k, j) => {
      maxDrift = Math.max(maxDrift, Math.abs(getPlayerAttr(p, k) - before[i][j]));
    }));
    expect(maxDrift).toBeLessThanOrEqual(1);
  });

  it('is deterministic for a given seed', () => {
    const a = load(); const b = load();
    expect(Object.keys(a)).toEqual(Object.keys(b));
    for (const id of Object.keys(a)) expect(a[id].name).toBe(b[id].name);
  });
});
