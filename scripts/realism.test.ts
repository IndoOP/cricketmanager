import { needs, deficit } from '../src/engine/club';
import { it, vi, expect } from 'vitest';
import * as engine from '../src/engine/matchEngine';
import { createNewGame, advanceSingleDay } from '../src/engine/seasonEngine';
import { fastForwardAuction } from '../src/engine/auctionEngine';
import { SeededRNG } from '../src/engine/rng';
import { getPlayerOverall } from '../src/engine/playerUtils';
it('reports ten seasons and 500 full length matches', () => {
  const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed: 42 });
  let n = 0,
    t = 0,
    c = 0,
    f = 0,
    b = 0,
    d = 0,
    w = 0,
    r = 0,
    p = [0, 0, 0],
    l = [0, 0, 0];
  let checks = 0,
    gaps = 0,
    absent = 0,
    rested = 0;
  const original = engine.simulateMatch;
  const spy = vi.spyOn(engine, 'simulateMatch').mockImplementation((input) => {
    const m = original(input);
    for (const team of [input.homeTeam, input.awayTeam]) {
      for (const id of team.squadIds) {
        const reason = input.players[id]?.absence;
        absent += Number(reason === 'International series');
        rested += Number(reason === 'Bowling rest');
      }
      if (team.playingXIIds.length !== 11) throw Error(team.id + ' short XI on day ' + s.clock.day);
    }
    if (n < 500 && m.winnerId && !m.dls && !m.reducedOvers) {
      n++;
      t += Number(m.winnerId === m.tossWinnerId);
      c += Number(m.winnerId === m.innings2.battingTeamId);
      f += m.innings1.totalRuns;
      w += m.innings1.wickets + m.innings2.wickets;
      for (const x of m.balls) {
        if (x.innings > 2) continue;
        const j = x.over < 6 ? 0 : x.over < 15 ? 1 : 2,
          u = x.runsBatter + x.runsExtras;
        if (x.extraType !== 'WIDE' && x.extraType !== 'NO_BALL') l[j]++;
        p[j] += x.extraType === 'BYE' || x.extraType === 'LEG_BYE' ? x.runsBatter : u;
        r += u;
        d += Number(!u);
        if ([4, 6].includes(x.runsBatter) && !x.overthrows) b += x.runsBatter;
      }
    }
    return m;
  });
  function report(name: string, value: number, min: number, max: number) {
    console.log(value >= min && value <= max ? 'OK' : 'FLAG', name, value.toFixed(3), min, 'to', max);
  }
  for (let year = 1; year <= 10; year++) {
    const season = s.clock.seasonNumber;
    let measured = false;
    for (let day = 0; day < 420 && season === s.clock.seasonNumber; day++) {
      if (s.auction.isActive) {
        const rng = new SeededRNG(s.rngState);
        fastForwardAuction(s, rng);
        s.rngState = rng.getState();
      }
      if (!measured && s.fixtures.some((x) => x.played)) {
        const a = Object.values(s.players).filter((x) => !x.isRetired && x.contract.teamId);
        report('S' + year + ' age', a.reduce((v, x) => v + x.age, 0) / a.length, 25, 30);
        report('S' + year + ' OVR', a.reduce((v, x) => v + getPlayerOverall(x), 0) / a.length, 65, 77);
        for (const t of Object.values(s.teams))
          if (!t.isUserControlled) {
            const squad = t.squadIds.map((id) => s.players[id]);
            checks++;
            if (deficit(squad)) {
              gaps++;
              console.log('FLAG squad', t.id, needs(squad));
            }
          }
        measured = true;
      }
      advanceSingleDay(s, true);
    }
    expect(s.clock.seasonNumber).toBe(season + 1);
  }
  spy.mockRestore();
  const balls = l.reduce((a, b) => a + b);
  report('first', f / n, 188, 198);
  report('RR', (6 * r) / balls, 9.45, 10);
  report('boundary %', (100 * b) / r, 62, 66);
  report('dots %', (100 * d) / balls, 31, 34);
  report('PP', (6 * p[0]) / l[0], 9.2, 10.1);
  report('middle', (6 * p[1]) / l[1], 8.6, 9.4);
  report('death', (6 * p[2]) / l[2], 10.5, 11.2);
  report('wickets', w / (2 * n), 5.8, 6.5);
  report('toss %', (100 * t) / n, 44, 61);
  report('chase %', (100 * c) / n, 50, 65);
  console.log(
    n,
    'matches sampled ·',
    checks - gaps,
    'of',
    checks,
    'balanced AI squads ·',
    absent,
    'international and',
    rested,
    'workload absences across ten seasons',
  );
  expect(checks).toBe(90);
  expect(absent).toBeGreaterThan(0);
  expect(rested).toBeGreaterThan(0);
  expect(gaps).toBe(0);
  expect(n).toBe(500);
}, 300000);
