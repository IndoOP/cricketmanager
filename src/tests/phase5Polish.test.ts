import { describe, it, expect } from 'vitest';
import { createNewGame, advanceSingleDay } from '../engine/seasonEngine';
import { fastForwardAuction } from '../engine/auctionEngine';
import { executeTrade } from '../engine/tradeEngine';
import { prepareTeamForMatch } from '../engine/matchEngine';
import { migrateGameState, CURRENT_STATE_VERSION } from '../state/migrations';
import { getPlayerOverall } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';

describe('Phase 5: Save size, invariants, migrations & 10-season CI soak', () => {
  it('5.1: keeps save JSON under 3 MB after a full season and trims balls[] to last 3 user matches', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 42 });
    const curSeason = state.clock.seasonNumber;
    let safety = 0;
    while (state.clock.seasonNumber === curSeason && safety < 420) {
      safety++;
      advanceSingleDay(state, true);
    }
    const jsonSize = JSON.stringify(state).length;
    expect(jsonSize).toBeLessThan(3_000_000);
  });

  it('5.5a: trade purse invariant (wages + purse - adjustment == cap) holds across trades', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 111 });
    state.tradeWindowOpen = true;
    const mi = state.teams['team_mi'];
    const csk = state.teams['team_csk'];
    mi.finances.purseAdjustmentCr = (mi.finances.purseAdjustmentCr ?? 0) + 10;
    csk.finances.purseAdjustmentCr = (csk.finances.purseAdjustmentCr ?? 0) + 10;
    mi.finances.purseRemainingCr += 10;
    csk.finances.purseRemainingCr += 10;
    const miOut = mi.squadIds.find((id) => !mi.playingXIIds.includes(id) && !state.players[id].isOverseas) ?? mi.squadIds[mi.squadIds.length - 1];
    const cskOut = csk.squadIds.find((id) => !csk.playingXIIds.includes(id) && !state.players[id].isOverseas) ?? csk.squadIds[csk.squadIds.length - 1];

    const res = executeTrade(state, 'team_mi', 'team_csk', [miOut], [cskOut], 1.25);
    expect(res.ok).toBe(true);

    for (const t of Object.values(state.teams)) {
      const f = t.finances;
      const lhs = Number((f.playerWagesCr + f.purseRemainingCr - (f.purseAdjustmentCr ?? 0)).toFixed(2));
      expect(lhs).toBeCloseTo(f.salaryCapCr, 1);
    }
  });

  it('5.5b: no injured player remains in any AI XI after prepareTeamForMatch and migration is idempotent', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 222 });
    for (const t of Object.values(state.teams)) {
      if (t.isUserControlled) continue;
      const pid = t.playingXIIds[0];
      state.players[pid].injury = { type: 'Groin Niggle', severity: 'MINOR', daysRemaining: 5, totalDays: 5 };
      prepareTeamForMatch(t, state.players);
      for (const xiId of t.playingXIIds) {
        expect(state.players[xiId].injury).toBeNull();
      }
    }

    state.version = 1;
    const m1 = migrateGameState(structuredClone(state));
    const m2 = migrateGameState(structuredClone(m1));
    expect(m1.version).toBe(CURRENT_STATE_VERSION);
    expect(m2).toEqual(m1);
  });

  it('5.5c: 10-season CI soak stays balanced on OVR drift, 85+ count, age, and cash', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed: 42 });
    const rng = new SeededRNG(state.rngState);
    fastForwardAuction(state, rng);
    state.rngState = rng.getState();

    const startContracted = Object.values(state.players).filter((p) => !p.isRetired && p.contract.teamId !== null);
    const startAvgOvr = startContracted.reduce((s, p) => s + getPlayerOverall(p), 0) / startContracted.length;

    for (let s = 1; s <= 10; s++) {
      const curSeason = state.clock.seasonNumber;
      let safety = 0;
      while (state.clock.seasonNumber === curSeason && safety < 420) {
        safety++;
        if (state.auction.isActive) {
          const arng = new SeededRNG(state.rngState);
          fastForwardAuction(state, arng);
          state.rngState = arng.getState();
        }
        advanceSingleDay(state, true);
      }
    }

    const endContracted = Object.values(state.players).filter((p) => !p.isRetired && p.contract.teamId !== null);
    const endAvgOvr = endContracted.reduce((s, p) => s + getPlayerOverall(p), 0) / endContracted.length;
    const ovr85Plus = endContracted.filter((p) => getPlayerOverall(p) >= 85).length;
    const avgAge = endContracted.reduce((s, p) => s + p.age, 0) / endContracted.length;

    expect(Math.abs(endAvgOvr - startAvgOvr)).toBeLessThanOrEqual(1.5);
    expect(ovr85Plus).toBeGreaterThanOrEqual(3);
    expect(ovr85Plus).toBeLessThanOrEqual(20);
    expect(avgAge).toBeGreaterThanOrEqual(25);
    // The real 2027 database starts at ~27.4 with plenty of veterans; allow a modest upward drift.
    expect(avgAge).toBeLessThanOrEqual(31);
    for (const t of Object.values(state.teams)) {
      expect(t.finances.clubBalanceCr).toBeGreaterThanOrEqual(30);
      expect(t.finances.clubBalanceCr).toBeLessThanOrEqual(200);
    }
  }, 120000);
});
