import { describe, it, expect } from 'vitest';
import { createNewGame, advanceSingleDay } from '../engine/seasonEngine';
import { syncFreeAgentPool } from '../engine/scoutingEngine';
import { migrateGameState } from '../state/migrations';
import type { GameState } from '../engine/types';

function playSeason(s: GameState) {
  const season = s.clock.seasonNumber;
  let guard = 0;
  while (s.clock.seasonNumber === season && guard++ < 420) advanceSingleDay(s, true);
}

/** Every non-retired player must be on exactly one squad OR in the free-agent pool. */
function findLost(s: GameState): string[] {
  const onSquad = new Set(Object.values(s.teams).flatMap((t) => t.squadIds));
  const pool = new Set(s.domesticPoolIds);
  return Object.values(s.players)
    .filter((p) => !p.isRetired && !onSquad.has(p.id) && !pool.has(p.id))
    .map((p) => p.name);
}

describe('players no longer vanish at season rollover', () => {
  it('keeps expiring contracts on the squad for the retention window, and nobody is lost', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 42 });
    const squadBefore = new Set(Object.values(s.teams).flatMap((t) => t.squadIds));
    const retiringAges: number[] = [];
    playSeason(s);

    expect(s.clock.phase).toBe('RETENTION_WINDOW');
    const inSquad = new Set(Object.values(s.teams).flatMap((t) => t.squadIds));
    const gone = [...squadBefore].filter((id) => !inSquad.has(id)).map((id) => s.players[id]);
    // The only players allowed to leave a squad at rollover are those who retired.
    expect(gone.filter((p) => !p.isRetired).map((p) => p.name)).toEqual([]);
    gone.forEach((p) => retiringAges.push(p.age - 1));
    // Retirees are realistic: nobody retires in their prime and the number is modest.
    expect(Math.min(...retiringAges, 99)).toBeGreaterThanOrEqual(32);
    expect(gone.length).toBeLessThan(squadBefore.size * 0.15);
    expect(findLost(s)).toEqual([]);

    // Expired contracts are still on the retention list.
    const expired = Object.values(s.teams).flatMap((t) => t.squadIds).filter((id) => s.players[id].contract.yearsRemaining === 0);
    expect(expired.length).toBeGreaterThan(0);
  });

  it('stays consistent across three seasons including the auctions', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 7 });
    for (let i = 0; i < 3; i++) {
      playSeason(s);
      expect(findLost(s), `after season ${i + 1}`).toEqual([]);
      for (const t of Object.values(s.teams)) {
        for (const id of t.squadIds) {
          expect(s.players[id].isRetired).toBeFalsy();
          expect(s.players[id].contract.teamId).toBe(t.id);
        }
      }
    }
  });

  it('migration recovers players already orphaned in an old save', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 5 });
    const t = s.teams.team_csk;
    const id = t.squadIds[3];
    t.squadIds = t.squadIds.filter((x) => x !== id); // simulate the old bug
    s.players[id].contract.teamId = null;
    s.domesticPoolIds = s.domesticPoolIds.filter((x) => x !== id);
    expect(findLost(s)).toContain(s.players[id].name);
    s.version = 4;
    const m = migrateGameState(s);
    expect(findLost(m)).toEqual([]);
    expect(syncFreeAgentPool(m)).toBe(0); // idempotent
  });
});
