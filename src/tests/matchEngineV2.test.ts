import { describe, expect, it } from 'vitest';
import { SeededRNG } from '../engine/rng';
import { createInitialDatabase } from '../data/dbLoader';
import {
  LiveMatchState,
  MatchInput,
  applyUserImpactSub,
  getEligibleLiveBowlers,
  hasUsedImpact,
  initLiveMatch,
  prepareMatch,
  selectNextLiveBatter,
  simulateMatch,
  stepLiveBall,
} from '../engine/matchEngine';
import { fieldEffect, phaseOf, regionName } from '../engine/ballModel';
import { generateConditions, liveConditions, derivePitchProfile } from '../engine/conditions';
import { resourcePct, revisedTarget, team1Resources, winProbabilityBatFirst } from '../engine/dls';
import { RainEvent } from '../engine/types';
import { isBowlerOption } from '../engine/playerUtils';
import { applyMatchResultToState, createNewGame } from '../engine/seasonEngine';

function makeInput(seed: number, venueId = 'ven_wankhede', stage: MatchInput['stage'] = 'LEAGUE'): MatchInput {
  const db = createInitialDatabase(new SeededRNG(11), 'team_mi');
  return {
    matchId: `t${seed}`,
    seasonNumber: 1,
    stage,
    homeTeam: db.teams['team_mi'],
    awayTeam: db.teams['team_csk'],
    venue: db.venues[venueId],
    players: db.players,
    rng: new SeededRNG(seed),
  };
}

function withRain(seed: number, rain: RainEvent | null, venueId = 'ven_wankhede') {
  const input = makeInput(seed, venueId);
  const setup = prepareMatch(input);
  setup.conditions.rain = rain;
  return simulateMatch({ ...input, setup });
}

describe('Quick sim and live sim share one engine', () => {
  it('produces a bit-identical match for the same seed', () => {
    for (const seed of [1, 7, 99]) {
      const quick = simulateMatch(makeInput(seed));
      const input = makeInput(seed);
      let live: LiveMatchState = initLiveMatch(input);
      const teams = { [input.homeTeam.id]: input.homeTeam, [input.awayTeam.id]: input.awayTeam };
      let guard = 0;
      while (!live.finishedResult && guard++ < 1500) live = stepLiveBall(live, teams, input.players, input.venue, '');
      expect(live.finishedResult).not.toBeNull();
      const r = live.finishedResult!;
      expect(r.innings1.totalRuns).toBe(quick.innings1.totalRuns);
      expect(r.innings2.totalRuns).toBe(quick.innings2.totalRuns);
      expect(r.winnerId).toBe(quick.winnerId);
      expect(r.balls.length).toBe(quick.balls.length);
      expect(r.marginText).toBe(quick.marginText);
    }
  });

  it('prepareMatch + initLiveMatch(setup) continues the same random stream as a direct sim', () => {
    const direct = simulateMatch(makeInput(5));
    const input = makeInput(5);
    const setup = prepareMatch(input);
    const viaSetup = simulateMatch({ ...input, setup });
    expect(viaSetup.innings1.totalRuns).toBe(direct.innings1.totalRuns);
    expect(viaSetup.winnerId).toBe(direct.winnerId);
  });

  it('respects a human toss decision', () => {
    const input = makeInput(3);
    const setup = prepareMatch(input);
    const winner = setup.tossWinnerId;
    const bat = initLiveMatch({ ...input, setup, rng: new SeededRNG(3), tossDecision: 'BAT' });
    expect(bat.tossWinnerId).toBe(winner);
    expect(bat.tossDecision).toBe('BAT');
    expect(bat.innings1.battingTeamId).toBe(winner);
    const bowl = initLiveMatch({ ...input, setup, rng: new SeededRNG(3), tossDecision: 'BOWL' });
    expect(bowl.innings1.bowlingTeamId).toBe(winner);
  });
});

describe('Pitch, weather and evolution', () => {
  it('generates conditions deterministically and within valid ranges', () => {
    const db = createInitialDatabase(new SeededRNG(2), 'team_mi');
    const a = generateConditions(db.venues['ven_chepauk'], new SeededRNG(8));
    const b = generateConditions(db.venues['ven_chepauk'], new SeededRNG(8));
    expect(a).toEqual(b);
    for (const k of ['hardness', 'grass', 'dryness', 'pace', 'evenness'] as const) {
      expect(a.pitch[k]).toBeGreaterThanOrEqual(0);
      expect(a.pitch[k]).toBeLessThanOrEqual(1);
    }
    const r = a.report;
    for (const v of [r.pace, r.swing, r.spin, r.batting, r.bounce, r.rainChance]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });

  it('gives turning venues a spinnier strip than flat ones, on average', () => {
    const db = createInitialDatabase(new SeededRNG(2), 'team_mi');
    const rng = new SeededRNG(4);
    let chepauk = 0, chinna = 0;
    for (let i = 0; i < 80; i++) {
      chepauk += generateConditions(db.venues['ven_chepauk'], rng).report.spin;
      chinna += generateConditions(db.venues['ven_chinnaswamy'], rng).report.spin;
    }
    expect(chepauk / 80).toBeGreaterThan(chinna / 80 + 15);
    expect(derivePitchProfile(db.venues['ven_chepauk']).dryness).toBeGreaterThan(derivePitchProfile(db.venues['ven_mullanpur']).dryness);
  });

  it('new-ball swing fades, turn grows with wear, and dew arrives only in the chase', () => {
    const db = createInitialDatabase(new SeededRNG(2), 'team_mi');
    const c = generateConditions(db.venues['ven_eden'], new SeededRNG(21));
    c.dew = { intensity: 1, onsetOver: 4 };
    const early = liveConditions(c, 1, 0);
    const late = liveConditions(c, 1, 15);
    expect(early.swing).toBeGreaterThan(late.swing * 3);
    expect(late.wear).toBeGreaterThan(early.wear);
    const inn2Late = liveConditions(c, 2, 18);
    expect(inn2Late.wear).toBeGreaterThan(late.wear);
    expect(liveConditions(c, 1, 19).dew).toBe(0);
    expect(inn2Late.dew).toBeGreaterThan(0.9);
    // A wet ball hurts spinners and makes batting easier.
    expect(inn2Late.spinMove).toBeLessThan(liveConditions({ ...c, dew: { intensity: 0, onsetOver: 99 } }, 2, 18).spinMove);
    expect(inn2Late.batEase).toBeGreaterThan(liveConditions({ ...c, dew: { intensity: 0, onsetOver: 99 } }, 2, 18).batEase);
    expect(inn2Late.dropMult).toBeGreaterThan(1);
  });

  it('playoff matches are never washed out', () => {
    const db = createInitialDatabase(new SeededRNG(2), 'team_mi');
    const rng = new SeededRNG(9);
    for (let i = 0; i < 3000; i++) {
      const c = generateConditions(db.venues['ven_chinnaswamy'], rng, { allowAbandon: false });
      expect(c.rain?.kind).not.toBe('WASHOUT');
    }
  });

  it('wagon-wheel regions cover the circle', () => {
    expect(regionName(270)).toBe('down the ground');
    expect(regionName(300)).toBe('through the covers');
    expect(regionName(200)).toBe('over midwicket');
  });
});

describe('Rain rules and DLS-style resources', () => {
  it('resources fall with overs and wickets, and wickets never add resources', () => {
    expect(resourcePct(20, 0)).toBeCloseTo(100, 5);
    for (let w = 0; w < 9; w++) {
      for (let u = 1; u <= 20; u++) {
        expect(resourcePct(u, w + 1)).toBeLessThanOrEqual(resourcePct(u, w) + 1e-9);
        expect(resourcePct(u, w)).toBeGreaterThanOrEqual(resourcePct(u - 1, w));
      }
    }
    expect(resourcePct(0, 0)).toBe(0);
    expect(resourcePct(10, 10)).toBe(0);
  });

  it('revises targets sensibly', () => {
    const r15 = resourcePct(15, 0);
    expect(revisedTarget(180, 100, 100, 180)).toBe(181);
    const t15 = revisedTarget(180, 100, r15, 180);
    expect(t15).toBeLessThan(181);
    expect(t15).toBeGreaterThan(120);
    // Same resources, same target.
    expect(revisedTarget(150, 80, 80, 180)).toBe(151);
    // More resources than team 1 had pushes the target up.
    expect(revisedTarget(100, 60, 70, 180)).toBeGreaterThan(101);
    // A cut chase leaves fewer resources than an uncut one.
    expect(team1Resources(20, { fromOvers: 20, toOvers: 14, oversBowled: 8, wickets: 2 })).toBeLessThan(100);
  });

  it('a pre-match delay shortens both innings', () => {
    const res = withRain(31, { kind: 'PRE_MATCH', atOver: 0, oversLost: 8 });
    expect(res.innings1.scheduledOvers).toBe(12);
    expect(res.innings2.scheduledOvers).toBe(12);
    expect(res.rainAffected).toBe(true);
    expect(res.reducedOvers).toBe(12);
    expect(res.interruptions?.[0].kind).toBe('PRE_MATCH');
    expect(res.balls.filter((b) => b.innings <= 2).every((b) => b.over < 12)).toBe(true);
    expect(res.innings1.balls).toBeLessThanOrEqual(72);
  });

  it('rain at the innings break cuts the chase and revises the target', () => {
    const res = withRain(32, { kind: 'INNINGS_BREAK', atOver: 0, oversLost: 5 });
    expect(res.innings2.scheduledOvers).toBe(15);
    expect(res.dls).toBeDefined();
    expect(res.dls!.team2Overs).toBe(15);
    expect(res.dls!.revisedTarget).toBeLessThanOrEqual(res.dls!.originalTarget);
    expect(res.innings2.targetRuns).toBe(res.dls!.revisedTarget);
    expect(res.balls.filter((b) => b.innings === 2).every((b) => b.over < 15)).toBe(true);
    if (!res.superOverPlayed) expect(res.marginText).toContain('DLS');
  });

  it('rain mid-chase revises the target part-way through', () => {
    let seen = 0;
    for (let seed = 40; seed < 70 && seen < 3; seed++) {
      const res = withRain(seed, { kind: 'SECOND_INNINGS', atOver: 6, oversLost: 4 });
      if (!res.dls) continue; // the chase finished before the break
      seen++;
      expect(res.innings2.scheduledOvers).toBe(16);
      expect(res.dls.team2Overs).toBe(16);
      expect(res.dls.revisedTarget).not.toBe(res.dls.originalTarget);
      expect(res.interruptions?.[0].kind).toBe('SECOND_INNINGS');
      expect(res.balls.filter((b) => b.innings === 2).every((b) => b.over < 16)).toBe(true);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('rain in the first innings cuts both innings to the same length', () => {
    let seen = 0;
    for (let seed = 80; seed < 110 && seen < 3; seed++) {
      const res = withRain(seed, { kind: 'FIRST_INNINGS', atOver: 8, oversLost: 6 });
      if (!res.rainAffected) continue;
      seen++;
      expect(res.innings1.scheduledOvers).toBe(14);
      expect(res.innings2.scheduledOvers).toBe(14);
      expect(res.dls).toBeDefined();
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('a washout is a no-result with no balls bowled, and the table records it', () => {
    const res = withRain(12, { kind: 'WASHOUT', atOver: 0, oversLost: 20 });
    expect(res.abandoned).toBe(true);
    expect(res.winnerId).toBeNull();
    expect(res.balls.length).toBe(0);
    expect(res.marginText).toContain('No result');

    const state = createNewGame({ userTeamId: 'team_mi', seed: 5, startAtLeague: true });
    const fix = state.fixtures.find((f) => f.stage === 'LEAGUE')!;
    const wash = { ...res, matchId: fix.id, homeTeamId: fix.homeTeamId, awayTeamId: fix.awayTeamId, venueId: fix.venueId };
    applyMatchResultToState(state, fix, wash, new SeededRNG(1));
    const rows = [state.standings.find((r) => r.teamId === fix.homeTeamId)!, state.standings.find((r) => r.teamId === fix.awayTeamId)!];
    for (const row of rows) {
      expect(row.noResult).toBe(1);
      expect(row.points).toBe(1);
    }
  });
});

describe('Ball-level behaviour', () => {
  it('field presets trade wickets and boundaries as designed', () => {
    const att = fieldEffect('ATTACKING', false, false);
    const def = fieldEffect('DEFENSIVE', false, false);
    const dc = fieldEffect('DEATH_CONTAIN', false, true);
    expect(att.wk).toBeGreaterThan(def.wk);
    expect(att.four).toBeGreaterThan(def.four);
    expect(dc.four).toBeLessThan(1);
    expect(dc.one).toBeGreaterThan(1);
    // Fielding restrictions: a defensive field is half as effective in the powerplay.
    const ppDef = fieldEffect('DEFENSIVE', true, false);
    expect(1 - ppDef.four).toBeLessThan(1 - def.four);
    expect(phaseOf(0, 20).isPowerplay).toBe(true);
    expect(phaseOf(16, 20).isDeath).toBe(true);
    expect(phaseOf(0, 1).isDeath).toBe(true); // a super over is all death overs
  });

  it('a user-set field really changes outcomes (live, bowling side fixed)', () => {
    const boundaryRate = (preset: 'ATTACKING' | 'DEFENSIVE'): number => {
      let balls = 0, bnd = 0;
      for (let seed = 0; seed < 60; seed++) {
        const input = makeInput(500 + seed);
        const teams = { [input.homeTeam.id]: input.homeTeam, [input.awayTeam.id]: input.awayTeam };
        let live = initLiveMatch(input);
        const userId = live.innings1.bowlingTeamId;
        live.liveFieldPreset = preset;
        let guard = 0;
        while (live.currentInnings === 1 && !live.finishedResult && guard++ < 400) {
          if (live.awaitingBowlerSelection) {
            live.innings1.currentBowlerId = getEligibleLiveBowlers(live)[0];
            live.awaitingBowlerSelection = false;
          }
          live = stepLiveBall(live, teams, input.players, input.venue, userId);
        }
        for (const b of live.balls) {
          if (b.innings !== 1 || b.extraType === 'WIDE' || b.extraType === 'NO_BALL') continue;
          balls++;
          if (b.outcome === 'FOUR' || b.outcome === 'SIX') bnd++;
        }
      }
      return bnd / balls;
    };
    expect(boundaryRate('DEFENSIVE')).toBeLessThan(boundaryRate('ATTACKING'));
  });

  it('records delivery, shot, speed and field on every ball and a coherent wagon wheel', () => {
    const res = simulateMatch(makeInput(77));
    for (const b of res.balls.slice(0, 120)) {
      expect(b.delivery).toBeDefined();
      expect(b.speedKph).toBeGreaterThan(60);
      expect(b.speedKph).toBeLessThan(160);
      expect(b.field).toBeDefined();
      if (b.outcome === 'FOUR' || b.outcome === 'SIX') {
        expect(b.wagonWheel?.isBoundary).toBe(true);
        expect(b.shot).toBeDefined();
      }
    }
  });

  it('dismissals are consistent: fielders credited, keeper only for behind/stumped', () => {
    for (let seed = 200; seed < 215; seed++) {
      const res = simulateMatch(makeInput(seed));
      for (const b of res.balls) {
        if (!b.isWicket) continue;
        if (b.dismissalType === 'BOWLED' || b.dismissalType === 'LBW') expect(b.fielderId).toBeUndefined();
        if (b.dismissalType === 'CAUGHT' || b.dismissalType === 'STUMPED') expect(b.fielderId).toBeDefined();
      }
      for (const inn of [res.innings1, res.innings2]) {
        const outs = inn.batters.filter((x) => x.isOut).length;
        expect(outs).toBe(inn.wickets);
        expect(inn.fallOfWickets.length).toBe(inn.wickets);
        // Scorecard adds up.
        const batRuns = inn.batters.reduce((s, x) => s + x.runs, 0);
        expect(batRuns + inn.extras.total).toBe(inn.totalRuns);
        const bowlRuns = inn.bowlers.reduce((s, x) => s + x.runs, 0);
        expect(bowlRuns + inn.extras.byes + inn.extras.legByes).toBe(inn.totalRuns);
      }
    }
  });
});

describe('Results, win probability and reports', () => {
  it('win probability ends at the right extreme and the report has a headline', () => {
    let checked = 0;
    for (let seed = 300; seed < 340; seed++) {
      const res = simulateMatch(makeInput(seed, 'ven_eden'));
      expect(res.report?.headline.length).toBeGreaterThan(5);
      if (res.superOverPlayed || res.abandoned) continue;
      const last = [...res.balls].reverse().find((b) => b.innings === 2 && b.wp !== undefined);
      expect(last).toBeDefined();
      const batFirstWon = res.winnerId === res.innings1.battingTeamId;
      if (batFirstWon) expect(last!.wp).toBeGreaterThanOrEqual(99);
      else expect(last!.wp).toBeLessThanOrEqual(1);
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('win probability moves sensibly with the match state', () => {
    const base = { inningsNum: 2 as const, wickets: 2, legalBalls: 60, scheduledOvers: 20, expectedFull: 180, batFactor: 1, runs: 80 };
    const easy = winProbabilityBatFirst({ ...base, needed: 40 }); // chasing team very likely to win
    const hard = winProbabilityBatFirst({ ...base, needed: 150 });
    expect(easy).toBeLessThan(0.15);
    expect(hard).toBeGreaterThan(0.85);
    const early = winProbabilityBatFirst({ inningsNum: 1, runs: 0, wickets: 0, legalBalls: 0, scheduledOvers: 20, expectedFull: 180, batFactor: 1 });
    expect(early).toBeGreaterThan(0.35);
    expect(early).toBeLessThan(0.65);
    const flying = winProbabilityBatFirst({ inningsNum: 1, runs: 120, wickets: 1, legalBalls: 60, scheduledOvers: 20, expectedFull: 180, batFactor: 1 });
    expect(flying).toBeGreaterThan(early);
  });

  it('super overs are real: three batters, one bowler, two wickets, repeated until a winner', () => {
    // All runs use the same database. Only team sheets and the RNG mutate during a match.
    const db=createInitialDatabase(new SeededRNG(11),'team_mi')
    let found = 0;
    for (let seed = 1; seed < 1500 && found < 2; seed++) {
      const res = simulateMatch({
        matchId: 't'+seed, seasonNumber: 1, stage: 'LEAGUE',
        homeTeam: structuredClone(db.teams.team_mi), awayTeam: structuredClone(db.teams.team_csk),
        venue: db.venues[seed % 2 ? 'ven_chinnaswamy' : 'ven_wankhede'],
        players: db.players, rng: new SeededRNG(seed)
      });
      if (!res.superOverPlayed) continue;
      found++;
      expect(res.winnerId).not.toBeNull();
      expect(res.superOverText?.length).toBeGreaterThan(0);
      expect(res.marginText).toContain('Super Over');
      const so = res.balls.filter((b) => b.innings > 2);
      expect(so.length).toBeGreaterThan(0);
      for (const inn of [3, 4]) {
        for (const round of new Set(so.filter((b) => b.innings === inn).map((b) => b.soRound))) {
          const part = so.filter((b) => b.innings === inn && b.soRound === round);
          expect(part.filter((b) => b.extraType !== 'WIDE' && b.extraType !== 'NO_BALL').length).toBeLessThanOrEqual(6);
          expect(part.filter((b) => b.isWicket).length).toBeLessThanOrEqual(2);
          expect(new Set(part.map((b) => b.bowlerId)).size).toBe(1);
          expect(new Set(part.flatMap((b) => [b.batterId, b.nonStrikerId])).size).toBeLessThanOrEqual(3);
        }
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('AI captains use the impact player coherently', () => {
    let used = 0;
    for (let seed = 600; seed < 660; seed++) {
      const res = simulateMatch(makeInput(seed));
      for (const inn of [res.innings1, res.innings2]) {
        if (!inn.impactPlayerUsedId) continue;
        used++;
        expect(inn.impactPlayerUsedId).not.toBe(inn.impactPlayerReplacedId);
      }
      if (res.innings2.impactPlayerReplacedId) {
        // The replaced player takes no part in the second innings.
        const replaced = res.innings2.impactPlayerReplacedId;
        expect(res.balls.filter((b) => b.innings === 2).some((b) => b.bowlerId === replaced)).toBe(false);
      }
    }
    expect(used).toBeGreaterThan(10);
  });

  it("the opposition's impact player never blocks the user's in the 2nd innings", () => {
    let batChecked = 0;
    let bowlChecked = 0;
    for (let seed = 700; seed < 800 && (batChecked < 2 || bowlChecked < 2); seed++) {
      const input = makeInput(seed);
      const teams = { [input.homeTeam.id]: input.homeTeam, [input.awayTeam.id]: input.awayTeam };
      let live = initLiveMatch(input);
      // Reserve one side for the human instead of relying on one AI declining its swap.
      const human = input.homeTeam.id;
      while (live.currentInnings === 1 && !live.finishedResult) {
        if (live.awaitingBatterSelection) selectNextLiveBatter(live);
        if (live.awaitingBowlerSelection) {
          live.innings1.currentBowlerId = getEligibleLiveBowlers(live)[0];
          live.awaitingBowlerSelection = false;
        }
        live = stepLiveBall(live, teams, input.players, input.venue, human);
      }
      const inn2 = live.innings2;
      if (!inn2 || live.finishedResult) continue;
      const used = Object.keys(live.impact);
      if (used.length !== 1) continue; // we want: exactly one side (the AI) has used its impact player
      const aiId = used[0];
      const userId = aiId === inn2.battingTeamId ? inn2.bowlingTeamId : inn2.battingTeamId;
      expect(inn2.impactPlayerUsedId).toBeDefined(); // the innings DOES carry an impact sub: the AI's
      expect(userId).toBe(human);
      expect(hasUsedImpact(live, userId)).toBe(false);

      const team = teams[userId];
      const firstBat = userId === live.innings1.battingTeamId;
      const benchIds = (firstBat ? team.batFirstImpactIds : team.bowlFirstImpactIds) ?? team.impactPlayerIds;
      const userBatting = userId === inn2.battingTeamId;
      const xi = userBatting ? inn2.batOrderIds : inn2.bowlXIIds;
      const sub = benchIds.map((id) => input.players[id]).find((p) => p && !xi.includes(p.id));
      if (!sub) continue;
      const replaced = [...xi].reverse().find((id) => id !== team.wicketkeeperId)!;

      const ok = applyUserImpactSub(live, userId, sub.id, replaced, input.players);
      expect(ok).toBe(true);
      expect(hasUsedImpact(live, userId)).toBe(true);
      expect(live.userImpactSub).toEqual({ subId: sub.id, replacedId: replaced });
      expect(live.impact[aiId]).toBeDefined(); // the opposition's record is untouched
      if (userBatting) {
        expect(inn2.batOrderIds).toContain(sub.id);
        batChecked++;
      } else {
        expect(inn2.bowlXIIds).toContain(sub.id);
        expect(inn2.bowlXIIds).not.toContain(replaced);
        // A pure batter joins the XI as a fielder only: he is never added to the bowling attack.
        if (!isBowlerOption(sub)) expect(inn2.bowlerStats[sub.id]).toBeUndefined();
        else expect(inn2.bowlerStats[sub.id]).toBeDefined();
        bowlChecked++;
      }
      // A second attempt is refused.
      expect(applyUserImpactSub(live, userId, sub.id, replaced, input.players)).toBe(false);
      // The match still completes cleanly.
      let guard = 0;
      while (!live.finishedResult && guard++ < 1500) live = stepLiveBall(live, teams, input.players, input.venue, '');
      expect(live.finishedResult).not.toBeNull();
    }
    expect(batChecked + bowlChecked).toBeGreaterThan(0);
  });

  it('live play: a user bowling side is asked to choose a bowler every over', () => {
    const input = makeInput(901);
    const teams = { [input.homeTeam.id]: input.homeTeam, [input.awayTeam.id]: input.awayTeam };
    let live = initLiveMatch(input);
    const userId = live.innings1.bowlingTeamId;
    let pauses = 0;
    let guard = 0;
    while (live.currentInnings === 1 && guard++ < 400) {
      if (live.awaitingBowlerSelection) {
        pauses++;
        live.innings1.currentBowlerId = getEligibleLiveBowlers(live)[0];
        live.awaitingBowlerSelection = false;
      }
      live = stepLiveBall(live, teams, input.players, input.venue, userId);
    }
    const overs = live.innings1.over;
    expect(pauses).toBeGreaterThanOrEqual(overs - 1 - 1);
    expect(pauses).toBeLessThanOrEqual(overs);
  });

  it('live play: a user batting side picks the next batter after a wicket', () => {
    const input = makeInput(902);
    const teams = { [input.homeTeam.id]: input.homeTeam, [input.awayTeam.id]: input.awayTeam };
    let live = initLiveMatch(input);
    const userId = live.innings1.battingTeamId;
    let guard = 0;
    let picks = 0;
    while (live.currentInnings === 1 && guard++ < 400) {
      if (live.awaitingBatterSelection) {
        picks++;
        selectNextLiveBatter(live);
      }
      live = stepLiveBall(live, teams, input.players, input.venue, userId);
    }
    expect(picks).toBeGreaterThan(0);
  });
});

describe('Engine v2 calibration (800 matches)', () => {
  it('sits inside real T20 ranges', () => {
    const db = createInitialDatabase(new SeededRNG(123), 'team_mi');
    const rng = new SeededRNG(4321);
    const teamIds = Object.keys(db.teams);
    const venueIds = Object.keys(db.venues);
    let n = 0, r1 = 0, w1 = 0, chaseWins = 0, decided = 0, bowlFirst = 0, wides = 0, innCount = 0, caught = 0, outs = 0, bowled = 0, lbw = 0;
    const phase = { pp: [0, 0], mid: [0, 0], death: [0, 0] };
    for (let i = 0; i < 800; i++) {
      const res = simulateMatch({
        matchId: `v${i}`, seasonNumber: 1, stage: 'LEAGUE',
        homeTeam: db.teams[teamIds[i % 10]], awayTeam: db.teams[teamIds[(i + 3) % 10]],
        venue: db.venues[venueIds[i % venueIds.length]], players: db.players, rng, venueMatchesPlayed: i % 6,
      });
      if (res.rainAffected || res.abandoned) continue;
      n++;
      r1 += res.innings1.totalRuns; w1 += res.innings1.wickets;
      if (res.tossDecision === 'BOWL') bowlFirst++;
      if (res.winnerId) { decided++; if (res.winnerId === res.innings2.battingTeamId) chaseWins++; }
      for (const inn of [res.innings1, res.innings2]) { wides += inn.extras.wides; innCount++; }
      for (const b of res.balls) {
        if (b.innings > 2) continue;
        const legal = b.extraType !== 'WIDE' && b.extraType !== 'NO_BALL';
        const k = b.over < 6 ? phase.pp : b.over < 15 ? phase.mid : phase.death;
        k[0] += b.runsBatter + b.runsExtras; if (legal) k[1]++;
        if (b.isWicket && b.dismissalType !== 'RUN_OUT') {
          outs++;
          if (b.dismissalType === 'CAUGHT') caught++;
          else if (b.dismissalType === 'BOWLED') bowled++;
          else if (b.dismissalType === 'LBW') lbw++;
        }
      }
    }
    const rpo = (k: number[]): number => (k[0] / k[1]) * 6;
    expect(r1 / n).toBeGreaterThan(168);
    expect(r1 / n).toBeLessThan(192);
    expect(w1 / n).toBeGreaterThan(5.5);
    expect(w1 / n).toBeLessThan(6.6);
    expect(rpo(phase.death)).toBeGreaterThan(rpo(phase.mid) + 1.5);
    expect(rpo(phase.pp)).toBeGreaterThan(rpo(phase.mid));
    expect(rpo(phase.pp)).toBeGreaterThan(8.6);
    expect(rpo(phase.pp)).toBeLessThan(10.6);
    expect(rpo(phase.death)).toBeGreaterThan(10);
    expect(rpo(phase.death)).toBeLessThan(12.5);
    expect(chaseWins / decided).toBeGreaterThan(0.47);
    expect(chaseWins / decided).toBeLessThan(0.61);
    expect(bowlFirst / n).toBeGreaterThan(0.5);
    expect(bowlFirst / n).toBeLessThan(0.78);
    expect(wides / innCount).toBeGreaterThan(3.2);
    expect(wides / innCount).toBeLessThan(6.5);
    // Dismissal mix (excluding run-outs): caught ~ 65-75%, bowled ~ 14-22%, lbw ~ 4-11%.
    expect(caught / outs).toBeGreaterThan(0.6);
    expect(caught / outs).toBeLessThan(0.78);
    expect(bowled / outs).toBeGreaterThan(0.12);
    expect(bowled / outs).toBeLessThan(0.24);
    expect(lbw / outs).toBeGreaterThan(0.035);
    expect(lbw / outs).toBeLessThan(0.12);
  }, 60000);

  it('keeps venue character: Chinnaswamy out-scores Ekana by a wide margin', () => {
    const db = createInitialDatabase(new SeededRNG(123), 'team_mi');
    const rng = new SeededRNG(11);
    const ids = Object.keys(db.teams);
    const avg = (venueId: string): number => {
      let s = 0, c = 0;
      for (let i = 0; i < 150; i++) {
        const res = simulateMatch({
          matchId: `k${i}`, seasonNumber: 1, stage: 'QUALIFIER_1',
          homeTeam: db.teams[ids[i % 10]], awayTeam: db.teams[ids[(i + 4) % 10]],
          venue: db.venues[venueId], players: db.players, rng,
        });
        if (res.rainAffected) continue;
        s += res.innings1.totalRuns; c++;
      }
      return s / c;
    };
    expect(avg('ven_chinnaswamy')).toBeGreaterThan(avg('ven_ekana') + 25);
  }, 60000);

  it('dew helps chasers: chases succeed more often on dewy nights', () => {
    const db = createInitialDatabase(new SeededRNG(123), 'team_mi');
    const rng = new SeededRNG(2);
    const ids = Object.keys(db.teams);
    let dewW = 0, dewN = 0, dryW = 0, dryN = 0;
    for (let i = 0; i < 700; i++) {
      const home = db.teams[ids[i % 10]], away = db.teams[ids[(i + 5) % 10]];
      const venue = db.venues['ven_wankhede'];
      const setup = prepareMatch({ stage: 'QUALIFIER_1', homeTeam: home, awayTeam: away, venue, rng });
      const heavy = i % 2 === 0;
      setup.conditions.rain = null;
      setup.conditions.dew = heavy ? { intensity: 1, onsetOver: 2 } : { intensity: 0, onsetOver: 99 };
      const res = simulateMatch({ matchId: `w${i}`, seasonNumber: 1, stage: 'QUALIFIER_1', homeTeam: home, awayTeam: away, venue, players: db.players, rng, setup, tossDecision: 'BAT' });
      const chased = res.winnerId === res.innings2.battingTeamId;
      if (heavy) { dewN++; if (chased) dewW++; } else { dryN++; if (chased) dryW++; }
    }
    expect(dewW / dewN).toBeGreaterThan(dryW / dryN + 0.03);
  }, 60000);
});
