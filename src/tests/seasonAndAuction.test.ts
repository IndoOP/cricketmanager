import { describe, expect, it } from 'vitest';
import { advanceSingleDay, createNewGame } from '../engine/seasonEngine';
import { fastForwardAuction, MAX_OVERSEAS, MAX_SQUAD_SIZE, MIN_SQUAD_SIZE } from '../engine/auctionEngine';
import { SeededRNG } from '../engine/rng';

describe('Auction & Full Season Integration', () => {
  it('completes a full Mega Auction enforcing squad size, overseas cap, and purse limits', () => {
    const state = createNewGame({ userTeamId: 'team_rcb', seed: 2026, startAtLeague: false });
    state.auction.type = 'MEGA';
    fastForwardAuction(state, new SeededRNG(state.rngState));

    expect(state.auction.phase).toBe('COMPLETED');
    for (const team of Object.values(state.teams)) {
      expect(team.squadIds.length).toBeGreaterThanOrEqual(MIN_SQUAD_SIZE);
      expect(team.squadIds.length).toBeLessThanOrEqual(MAX_SQUAD_SIZE);
      const overseas = team.squadIds.filter((id) => state.players[id]?.isOverseas).length;
      expect(overseas).toBeLessThanOrEqual(MAX_OVERSEAS);
      expect(team.finances.purseRemainingCr).toBeGreaterThanOrEqual(-0.01);
      expect(team.playingXIIds.length).toBe(11);
    }
  });

  it('simulates a complete Season 1 from Day 1 through Playoffs into Season 2', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 555, startAtLeague: false });

    // Keep the user's hand-picked XI valid without auto-picking "optimal" players.
    // Only injured players are swapped for fit squad players; no optimal XI is chosen.
    const repairUserXI = (s: typeof state) => {
      const t = s.teams[s.userTeamId];
      if (!t) return;
      const xiLists: string[][] = [
        t.playingXIIds,
        ...(t.batFirstXIIds ? [t.batFirstXIIds] : []),
        ...(t.bowlFirstXIIds ? [t.bowlFirstXIIds] : []),
      ];
      for (const xi of xiLists) {
        for (let i = 0; i < xi.length; i++) {
          const pid = xi[i];
          const p = s.players[pid];
          if (!p || !p.injury) continue;
          const replacement = t.squadIds.find(
            (id) =>
              id !== pid &&
              !xi.includes(id) &&
              s.players[id]?.injury === null &&
              s.players[id]?.isOverseas === p.isOverseas
          );
          if (replacement) xi[i] = replacement;
        }
      }
    };

    let safety = 0;
    while (state.clock.seasonNumber === 1 && safety < 120) {
      safety++;
      repairUserXI(state);
      advanceSingleDay(state, true);
    }

    expect(state.clock.seasonNumber).toBe(2);
    expect(state.history.length).toBe(1);
    const s1 = state.history[0];
    expect(s1.championTeamId).toBeTruthy();
    expect(s1.orangeCapRuns).toBeGreaterThan(250);
    expect(s1.purpleCapWickets).toBeGreaterThan(10);
    expect(state.standings.length).toBe(10);
    expect(state.fixtures.length).toBe(70); // Fresh Season 2 fixtures
  });
});
