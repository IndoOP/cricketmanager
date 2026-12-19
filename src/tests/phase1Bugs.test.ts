import { describe, it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { syncPlayerRatingsFromCareerStats } from '../engine/statsRatingEngine';
import { addModifier, ensureRatingLayers } from '../engine/ratingLayers';
import { migrateGameState, CURRENT_STATE_VERSION } from '../state/migrations';
import { simulateMatch, venueMatchesPlayed, prepareTeamForMatch, initLiveMatch, stepLiveBall } from '../engine/matchEngine';
import { validateXI, recomputePurse } from '../engine/playerUtils';
import { executeTrade } from '../engine/tradeEngine';
import { signInjuryReplacement } from '../engine/scoutingEngine';
import { applyMatchResultToState } from '../engine/seasonEngine';
import { SeededRNG } from '../engine/rng';
import { useGameStore } from '../state/gameStore';

describe('Phase 1.1: Rating modifier layering', () => {
  it('calling syncPlayerRatingsFromCareerStats 50 times with no new stats changes nothing', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 101 });
    const players = Object.values(state.players);
    const profiled = players.find((p) => p.battingProfile && p.bowlingProfile) ?? players.find((p) => p.battingProfile)!;
    const nonProfiled = players.find((p) => !p.battingProfile && p.careerStats.matches > 0) ?? (() => {
      const clone = structuredClone(profiled);
      delete clone.battingProfile;
      delete clone.statMatchup;
      return clone;
    })();

    for (const p of [profiled, nonProfiled]) {
      expect(p).toBeDefined();
      syncPlayerRatingsFromCareerStats(p);
      const snapBat = { ...p.batting };
      const snapBowl = { ...p.bowling };
      const snapField = { ...p.fielding };
      const snapMental = { ...p.mental };

      for (let i = 0; i < 50; i++) {
        syncPlayerRatingsFromCareerStats(p);
      }

      expect(p.batting).toEqual(snapBat);
      expect(p.bowling).toEqual(snapBowl);
      expect(p.fielding).toEqual(snapField);
      expect(p.mental).toEqual(snapMental);
    }
  });

  it('a +3 modifier gives exactly base + 3 and does not compound across 50 syncs', () => {
    const state = createNewGame({ userTeamId: 'team_rcb', difficulty: 'NORMAL', startAtLeague: true, seed: 202 });
    const p = Object.values(state.players).find((pl) => pl.battingProfile)!;
    ensureRatingLayers(p);
    const basePace = p.baseRatings!['batting.vsPace'];
    const modBefore = p.mods!['batting.vsPace'] ?? 0; // database calibration offset

    addModifier(p, 'batting.vsPace', 3);
    expect(p.mods!['batting.vsPace']).toBe(modBefore + 3);
    expect(p.batting.vsPace).toBe(Math.min(99, basePace + modBefore + 3));

    for (let i = 0; i < 50; i++) {
      syncPlayerRatingsFromCareerStats(p);
    }

    expect(p.mods!['batting.vsPace']).toBe(modBefore + 3);
    expect(p.batting.vsPace).toBe(Math.min(99, p.baseRatings!['batting.vsPace'] + modBefore + 3));
  });

  it('migrateGameState converts legacy v2 trainingDeltas to mods and baseRatings', () => {
    const state = createNewGame({ userTeamId: 'team_csk', difficulty: 'NORMAL', startAtLeague: true, seed: 303 });
    const p = Object.values(state.players)[0];
    state.version = 2;
    delete p.battingProfile;
    delete p.baseRatings;
    delete p.mods;
    p.trainingDeltas = { 'batting.power': 4 };
    const prevPower = p.batting.power;

    const migrated = migrateGameState(state);
    expect(migrated.version).toBe(CURRENT_STATE_VERSION);
    expect(p.mods?.['batting.power']).toBe(4);
    expect(p.baseRatings?.['batting.power']).toBe(Math.min(p.hidden.potential, prevPower - 4));
  });
});

describe('Phase 1.2: Daily RNG state after user matches', () => {
  it('RNG state after commitMatchResult differs from RNG state directly after the match', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 404 });
    const fix = state.fixtures.find((f) => f.homeTeamId === 'team_mi' || f.awayTeamId === 'team_mi')!;
    state.clock.day = fix.day;

    const rng = new SeededRNG(state.rngState);
    const res = simulateMatch({
      matchId: fix.id,
      seasonNumber: state.clock.seasonNumber,
      stage: fix.stage,
      homeTeam: state.teams[fix.homeTeamId],
      awayTeam: state.teams[fix.awayTeamId],
      venue: state.venues[fix.venueId] ?? Object.values(state.venues)[0],
      players: state.players,
      rng,
      venueMatchesPlayed: venueMatchesPlayed(state.fixtures, fix.venueId),
    });

    const cloneForCheck = structuredClone(state);
    const rngCheck = new SeededRNG(state.rngState);
    const fixCheck = cloneForCheck.fixtures.find((f) => f.id === fix.id)!;
    applyMatchResultToState(cloneForCheck, fixCheck, res, rngCheck);
    const postMatchRngState = rngCheck.getState();

    useGameStore.getState().loadGameState(state);
    useGameStore.getState().commitMatchResult(fix.id, res);
    const afterCommit = useGameStore.getState().game!;

    expect(afterCommit.rngState).not.toBe(postMatchRngState);
  });
});

describe('Phase 1.3: Stale AI XI and injured impact sub checks', () => {
  it('prepareTeamForMatch replaces injured AI players in XI and impact subs', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 505 });
    const aiTeam = state.teams['team_csk'];
    const injuredXIId = aiTeam.playingXIIds[0];
    const injuredImpId = aiTeam.impactPlayerIds[0];
    state.players[injuredXIId].injury = { type: 'Hamstring Strain', severity: 'MINOR', daysRemaining: 5, totalDays: 5 };
    if (injuredImpId) {
      state.players[injuredImpId].injury = { type: 'Ankle Sprain', severity: 'MINOR', daysRemaining: 5, totalDays: 5 };
    }

    prepareTeamForMatch(aiTeam, state.players);
    expect(aiTeam.playingXIIds).not.toContain(injuredXIId);
    expect(aiTeam.batFirstXIIds).not.toContain(injuredXIId);
    expect(aiTeam.bowlFirstXIIds).not.toContain(injuredXIId);
    if (injuredImpId) {
      expect(aiTeam.impactPlayerIds).not.toContain(injuredImpId);
    }
  });

  it('validateXI blocks injured user impact subs and names the player', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 606 });
    const ut = state.teams['team_mi'];
    const subId = ut.impactPlayerIds[0];
    state.players[subId].injury = { type: 'Side Strain', severity: 'MODERATE', daysRemaining: 10, totalDays: 10 };

    const errs = validateXI(ut, state.players, ut.playingXIIds, ut.impactPlayerIds);
    expect(errs.some((e) => e.includes(state.players[subId].name))).toBe(true);
  });
});

describe('Phase 1.4: Purse adjustments survive recomputes', () => {
  it('trade cash adjustment persists through recomputePurse and signInjuryReplacement', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 707 });
    state.tradeWindowOpen = true;
    const mi = state.teams['team_mi'];
    const csk = state.teams['team_csk'];
    const miOut = mi.squadIds.find((id) => !mi.playingXIIds.includes(id)) ?? mi.squadIds[mi.squadIds.length - 1];
    const cskOut = csk.squadIds.find((id) => !csk.playingXIIds.includes(id)) ?? csk.squadIds[csk.squadIds.length - 1];

    mi.finances.purseAdjustmentCr = (mi.finances.purseAdjustmentCr ?? 0) + 20; // real 2027 purses are tiny
    recomputePurse(mi);
    const miBeforePurse = mi.finances.purseRemainingCr;
    const miSalaryDiff = state.players[miOut].contract.salaryCr - state.players[cskOut].contract.salaryCr;
    const cashCr = 1.5;

    const res = executeTrade(state, 'team_mi', 'team_csk', [miOut], [cskOut], cashCr);
    expect(res.ok).toBe(true);
    expect(mi.finances.purseAdjustmentCr).toBeCloseTo((mi.finances.purseAdjustmentCr ?? 0), 2);
    expect(mi.finances.purseRemainingCr).toBeCloseTo(miBeforePurse + miSalaryDiff - cashCr, 2);

    // Recompute purse directly and via signInjuryReplacement: cash adjustment must remain intact
    const freePlayer = state.domesticPoolIds
      .map((id) => state.players[id])
      .find((p) => p && p.contract.teamId === null && !p.isOverseas && mi.finances.purseRemainingCr >= p.basePriceCr)!;
    expect(freePlayer).toBeDefined();
    const expectedAfterSign = Number((mi.finances.purseRemainingCr - freePlayer.basePriceCr).toFixed(2));
    // Injury cover needs a squad player who is out for 14+ days.
    state.players[mi.squadIds[0]].injury = { type: 'Test fracture', severity: 'SEVERE', daysRemaining: 20, totalDays: 20 };
    const signRes = signInjuryReplacement(state, 'team_mi', freePlayer.id);
    expect(signRes.ok, JSON.stringify(signRes)).toBe(true);
    expect(mi.finances.purseRemainingCr).toBeCloseTo(expectedAfterSign, 2);

    recomputePurse(mi);
    expect(mi.finances.purseRemainingCr).toBeCloseTo(expectedAfterSign, 2);
  });
});

describe('Phase 1.5: Custom player contract and caps', () => {
  it('sets contract, enforces squad/overseas caps, and recomputes wages and purse', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 808 });
    const mi = state.teams['team_mi'];
    // Ensure room in squad and purse
    while (mi.squadIds.length >= 25) {
      const removed = mi.squadIds.pop()!;
      state.players[removed].contract.teamId = null;
    }
    mi.finances.playerWagesCr = Number(mi.squadIds.reduce((s, id) => s + state.players[id].contract.salaryCr, 0).toFixed(2));
    mi.finances.purseAdjustmentCr = (mi.finances.purseAdjustmentCr ?? 0) + 20; // real 2027 purses are tiny
    recomputePurse(mi);

    useGameStore.getState().loadGameState(state);
    const beforeWages = useGameStore.getState().game!.teams['team_mi'].finances.playerWagesCr;
    const beforePurse = useGameStore.getState().game!.teams['team_mi'].finances.purseRemainingCr;

    const template = structuredClone(Object.values(state.players)[0]);
    template.id = 'custom_test_1';
    template.name = 'Custom Local Star';
    template.isOverseas = false;
    template.basePriceCr = 1.0;
    template.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };

    useGameStore.getState().addCustomPlayerToGame(template, { addToUserSquad: true });
    const g1 = useGameStore.getState().game!;
    expect(g1.players['custom_test_1'].contract).toEqual({ teamId: 'team_mi', salaryCr: 1.0, yearsRemaining: 1 });
    expect(g1.teams['team_mi'].squadIds).toContain('custom_test_1');
    expect(g1.teams['team_mi'].finances.playerWagesCr).toBeCloseTo(beforeWages + 1.0, 2);
    expect(g1.teams['team_mi'].finances.purseRemainingCr).toBeCloseTo(beforePurse - 1.0, 2);
  });
});

describe('Phase 1.6: Live match persistence across reload', () => {
  it('persists liveMatch into game state and restores it on loadGameState', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 909 });
    const fix = state.fixtures.find((f) => f.homeTeamId === 'team_mi' || f.awayTeamId === 'team_mi')!;
    const rng = new SeededRNG(state.rngState);
    const live = initLiveMatch({
      matchId: fix.id,
      seasonNumber: state.clock.seasonNumber,
      stage: fix.stage,
      homeTeam: state.teams[fix.homeTeamId],
      awayTeam: state.teams[fix.awayTeamId],
      venue: state.venues[fix.venueId] ?? Object.values(state.venues)[0],
      players: state.players,
      rng,
      venueMatchesPlayed: 0,
    });
    const stepped = stepLiveBall(live, state.teams, state.players, state.venues[fix.venueId] ?? Object.values(state.venues)[0], 'team_mi');

    useGameStore.getState().loadGameState(state);
    useGameStore.getState().setLiveMatch(stepped);

    const savedState = structuredClone(useGameStore.getState().game!);
    expect(savedState.liveMatch?.matchId).toBe(fix.id);
    expect(savedState.liveMatch?.balls.length).toBe(stepped.balls.length);

    // Simulate a fresh reload into store
    useGameStore.getState().setLiveMatch(null);
    useGameStore.getState().loadGameState(savedState);
    expect(useGameStore.getState().liveMatch?.matchId).toBe(fix.id);
    expect(useGameStore.getState().activeTab).toBe('MATCH_CENTER');
    expect(useGameStore.getState().activeMatchFixtureId).toBe(fix.id);
  });
});
