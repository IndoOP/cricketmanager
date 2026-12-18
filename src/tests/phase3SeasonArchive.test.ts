import { describe, expect, it } from 'vitest';
import { advanceSingleDay, createNewGame } from '../engine/seasonEngine';
import { migrateGameState, CURRENT_STATE_VERSION } from '../state/migrations';

describe('Phase 3: Full Season-Wise Stats Archive', () => {
  it('archives full PlayerSeasonStats and standings into Season 2 without data loss', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 777, startAtLeague: true });

    let guard = 0;
    while (state.clock.seasonNumber === 1 && guard < 420) {
      advanceSingleDay(state, true);
      guard++;
    }

    expect(state.clock.seasonNumber).toBe(2);
    expect(state.history.length).toBe(1);

    const s1History = state.history[0];
    expect(s1History.seasonNumber).toBe(1);
    expect(s1History.standings).toBeDefined();
    expect(s1History.standings!.length).toBe(Object.keys(state.teams).length);
    expect(s1History.playoffResults).toBeDefined();
    expect(s1History.playoffResults!.length).toBeGreaterThanOrEqual(4);

    // Every player who played in Season 1 has full stats snapshot in seasonHistory[0].stats
    const playersWithS1 = Object.values(state.players).filter(
      (p) => (p.seasonHistory?.length ?? 0) > 0 && p.seasonHistory![0].seasonNumber === 1
    );
    expect(playersWithS1.length).toBeGreaterThan(50);

    const orangePlayer = state.players[s1History.orangeCapPlayerId];
    expect(orangePlayer).toBeDefined();
    const s1Entry = orangePlayer.seasonHistory!.find((h) => h.seasonNumber === 1);
    expect(s1Entry).toBeDefined();
    expect(s1Entry!.partial).toBeUndefined();
    expect(s1Entry!.ovrAtEnd).toBeGreaterThan(0);
    expect(s1Entry!.stats).toBeDefined();
    expect(s1Entry!.stats!.runs).toBe(s1History.orangeCapRuns);
    expect(s1Entry!.stats!.fours + s1Entry!.stats!.sixes).toBeGreaterThan(0);
    expect(s1Entry!.stats!.highScore).toBeGreaterThan(0);

    // Current seasonStats were reset for Season 2
    expect(orangePlayer.seasonStats.runs).toBe(0);
    expect(orangePlayer.seasonStats.matches).toBe(0);
  });

  it('marks legacy seasonHistory entries without stats as partial on migration', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 101, startAtLeague: true });
    const firstPlayer = Object.values(state.players)[0];
    state.version = 3;
    firstPlayer.seasonHistory = [
      {
        seasonNumber: 1,
        teamId: 'team_mi',
        matches: 14,
        runs: 450,
        balls: 310,
        wickets: 0,
        economy: 0,
        strikeRate: 145.2,
        mvpPoints: 320,
      },
    ];

    const migrated = migrateGameState(state);
    expect(migrated.version).toBe(CURRENT_STATE_VERSION);
    expect(firstPlayer.seasonHistory[0].partial).toBe(true);
  });
});
