import { describe, expect, it } from 'vitest';
import { SeededRNG } from '../engine/rng';
import { createInitialDatabase } from '../data/dbLoader';
import { initLiveMatch, simulateMatch, stepLiveBall } from '../engine/matchEngine';
import { getBattingRating, validateXI } from '../engine/playerUtils';
import { advanceSingleDay, createNewGame } from '../engine/seasonEngine';

describe('Match Simulation Engine & Calibration', () => {
  it('is 100% deterministic for the same seed', () => {
    const db1 = createInitialDatabase(new SeededRNG(42), 'team_mi');
    const db2 = createInitialDatabase(new SeededRNG(42), 'team_mi');

    const res1 = simulateMatch({
      matchId: 'm1',
      seasonNumber: 1,
      stage: 'LEAGUE',
      homeTeam: db1.teams['team_mi'],
      awayTeam: db1.teams['team_csk'],
      venue: db1.venues['ven_wankhede'],
      players: db1.players,
      rng: new SeededRNG(999),
    });

    const res2 = simulateMatch({
      matchId: 'm1',
      seasonNumber: 1,
      stage: 'LEAGUE',
      homeTeam: db2.teams['team_mi'],
      awayTeam: db2.teams['team_csk'],
      venue: db2.venues['ven_wankhede'],
      players: db2.players,
      rng: new SeededRNG(999),
    });

    expect(res1.innings1.totalRuns).toBe(res2.innings1.totalRuns);
    expect(res1.innings2.totalRuns).toBe(res2.innings2.totalRuns);
    expect(res1.winnerId).toBe(res2.winnerId);
    expect(res1.balls.length).toBe(res2.balls.length);
  });

  it('validates XIs and rejects invalid lineups (10 players, 5 overseas, injured, no keeper)', () => {
    const db = createInitialDatabase(new SeededRNG(101), 'team_mi');
    const team = db.teams['team_mi'];
    const validXI = [...team.playingXIIds];
    expect(validateXI(team, db.players, validXI)).toEqual([]);

    // 10 players
    expect(validateXI(team, db.players, validXI.slice(0, 10)).length).toBeGreaterThan(0);

    // Injured player
    const injuredId = validXI[0];
    db.players[injuredId].injury = { type: 'Hamstring', severity: 'MINOR', daysRemaining: 5, totalDays: 5 };
    expect(validateXI(team, db.players, validXI).some((e) => e.includes('Injured'))).toBe(true);
    db.players[injuredId].injury = null;

    // 5 overseas
    const fiveOS = Object.values(db.players)
      .filter((p) => p.isOverseas)
      .slice(0, 5)
      .map((p) => p.id);
    const nonOS = validXI.filter((id) => !db.players[id].isOverseas).slice(0, 6);
    expect(validateXI(team, db.players, [...fiveOS, ...nonOS]).some((e) => e.includes('overseas'))).toBe(true);

    // No keeper
    const noWK = Object.values(db.players)
      .filter((p) => p.role !== 'WICKETKEEPER' && p.fielding.wicketkeeping < 55 && !p.isOverseas)
      .slice(0, 11)
      .map((p) => p.id);
    const savedWK = team.wicketkeeperId;
    team.wicketkeeperId = null;
    expect(validateXI(team, db.players, noWK).some((e) => e.includes('wicketkeeper'))).toBe(true);
    team.wicketkeeperId = savedWK;
  });

  it('meets IPL T20 calibration targets across 2,000 simulated matches', () => {
    const db = createInitialDatabase(new SeededRNG(123), 'team_mi');
    const rng = new SeededRNG(777);
    const teamIds = Object.keys(db.teams);
    const venueIds = Object.keys(db.venues);

    let totalInn1Runs = 0;
    let totalInn1Wickets = 0;
    let count = 0;

    let ppRuns = 0, ppBalls = 0;
    let midRuns = 0, midBalls = 0;
    let deathRuns = 0, deathBalls = 0;

    const batterRuns = new Map<string, number>();
    const batterOuts = new Map<string, number>();

    for (let i = 0; i < 2000; i++) {
      const t1 = db.teams[teamIds[i % 10]];
      const t2 = db.teams[teamIds[(i + 3) % 10]];
      const v = db.venues[venueIds[i % venueIds.length]];
      const res = simulateMatch({
        matchId: `cal_${i}`,
        seasonNumber: 1,
        stage: 'LEAGUE',
        homeTeam: t1,
        awayTeam: t2,
        venue: v,
        players: db.players,
        rng,
      });

      if (!res.rainAffected) {
        totalInn1Runs += res.innings1.totalRuns;
        totalInn1Wickets += res.innings1.wickets;
        count++;

        for (const b of res.balls) {
          if (b.innings > 2) continue;
          const r = b.runsBatter + b.runsExtras;
          const isLegal = b.extraType !== 'WIDE' && b.extraType !== 'NO_BALL';
          if (b.over < 6) {
            ppRuns += r;
            if (isLegal) ppBalls++;
          } else if (b.over < 15) {
            midRuns += r;
            if (isLegal) midBalls++;
          } else {
            deathRuns += r;
            if (isLegal) deathBalls++;
          }
        }
      }

      for (const inn of [res.innings1, res.innings2]) {
        for (const bat of inn.batters) {
          if (bat.balls === 0 && !bat.isOut) continue;
          batterRuns.set(bat.playerId, (batterRuns.get(bat.playerId) ?? 0) + bat.runs);
          if (bat.isOut) batterOuts.set(bat.playerId, (batterOuts.get(bat.playerId) ?? 0) + 1);
        }
      }
    }

    const avgInn1Runs = totalInn1Runs / count;
    const avgInn1Wickets = totalInn1Wickets / count;
    const ppRpo = (ppRuns / ppBalls) * 6;
    const midRpo = (midRuns / midBalls) * 6;
    const deathRpo = (deathRuns / deathBalls) * 6;

    // Elite vs Weak batter average ratio (top quartile vs bottom quartile by batting rating, min 30 outs)
    const qualified = Array.from(batterOuts.entries())
      .filter(([, outs]) => outs >= 30)
      .map(([pid, outs]) => ({
        pid,
        rating: getBattingRating(db.players[pid]),
        avg: (batterRuns.get(pid) ?? 0) / outs,
      }))
      .sort((a, b) => b.rating - a.rating);

    const qSize = Math.max(5, Math.floor(qualified.length * 0.25));
    const eliteAvg = qualified.slice(0, qSize).reduce((s, x) => s + x.avg, 0) / qSize;
    const weakAvg = qualified.slice(-qSize).reduce((s, x) => s + x.avg, 0) / qSize;
    const eliteWeakRatio = eliteAvg / weakAvg;

    console.log(
      `[2K Calibration N=${count}] Avg 1st Inn: ${avgInn1Runs.toFixed(1)}/${avgInn1Wickets.toFixed(2)} | PP: ${ppRpo.toFixed(2)} | Mid: ${midRpo.toFixed(2)} | Death: ${deathRpo.toFixed(2)} | EliteAvg: ${eliteAvg.toFixed(1)} vs WeakAvg: ${weakAvg.toFixed(1)} (Ratio ${eliteWeakRatio.toFixed(2)})`
    );

    expect(avgInn1Runs).toBeGreaterThanOrEqual(170);
    expect(avgInn1Runs).toBeLessThanOrEqual(190);
    expect(avgInn1Wickets).toBeGreaterThanOrEqual(5.5);
    expect(avgInn1Wickets).toBeLessThanOrEqual(6.5);
    expect(deathRpo).toBeGreaterThan(midRpo);
    expect(eliteWeakRatio).toBeGreaterThanOrEqual(1.6);
  }, 120000);

  it('keeps average XI fatigue under 70 after a 14-match league season', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 4242, startAtLeague: true });
    let safety = 0;
    while (state.clock.phase !== 'PLAYOFFS' && safety < 80) {
      safety++;
      advanceSingleDay(state, true);
    }

    const userTeam = state.teams[state.userTeamId];
    const avgFatigue =
      userTeam.playingXIIds.reduce((s, id) => s + (state.players[id]?.fatigue ?? 0), 0) /
      userTeam.playingXIIds.length;
    console.log(`[Fatigue Check] Post-14-match Avg XI Fatigue: ${avgFatigue.toFixed(1)}%`);
    expect(avgFatigue).toBeLessThan(70);
  }, 120000);

  it('produces statistically similar run averages between quick sim and live sim (within 3%)', () => {
    const db = createInitialDatabase(new SeededRNG(321), 'team_mi');
    const teamIds = Object.keys(db.teams);
    const venueIds = Object.keys(db.venues);

    let quickTotal = 0;
    let liveTotal = 0;
    const N = 200;

    for (let i = 0; i < N; i++) {
      const home = db.teams[teamIds[i % 10]];
      const away = db.teams[teamIds[(i + 1) % 10]];
      const venue = db.venues[venueIds[i % venueIds.length]];

      const qRes = simulateMatch({
        matchId: `q_${i}`,
        seasonNumber: 1,
        stage: 'LEAGUE',
        homeTeam: home,
        awayTeam: away,
        venue,
        players: db.players,
        rng: new SeededRNG(1000 + i),
      });
      quickTotal += qRes.innings1.totalRuns;

      let live = initLiveMatch({
        matchId: `l_${i}`,
        seasonNumber: 1,
        stage: 'LEAGUE',
        homeTeam: home,
        awayTeam: away,
        venue,
        players: db.players,
        rng: new SeededRNG(5000 + i),
      });
      let s = 0;
      while (!live.finishedResult && s < 400) {
        s++;
        live = stepLiveBall(live, db.teams, db.players, venue, '');
      }
      liveTotal += live.finishedResult!.innings1.totalRuns;
    }

    const qAvg = quickTotal / N;
    const lAvg = liveTotal / N;
    const pctDiff = Math.abs(qAvg - lAvg) / qAvg;
    console.log(`[Quick vs Live N=${N}] Quick Avg: ${qAvg.toFixed(1)} | Live Avg: ${lAvg.toFixed(1)} | Diff: ${(pctDiff * 100).toFixed(2)}%`);
    expect(pctDiff).toBeLessThan(0.03);
  }, 120000);
});
