import { describe, expect, it } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { evaluatePlayerTags, getTagEngineMods } from '../engine/tags';
import { ensureGroomingState, getGroomingReport, processMonthlyDevelopment } from '../engine/trainingEngine';
import {
  autoOptimiseBowlingGrid,
  computeBattingPlan,
  evaluateGamePlan,
  migrateBowlingPlanToOverGrid,
  validateAndScoreBowlingGrid,
} from '../engine/gamePlan';
import { SeededRNG } from '../engine/rng';
import { getPlayerOverall } from '../engine/playerUtils';

describe('Phase 4: Role Tags & Engine Multipliers', () => {
  it('evaluates tags and applies bounded multipliers in ballModel context', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 42, startAtLeague: true });
    const players = Object.values(state.players);
    const batter = players.find((p) => p.batting.vsSpin >= 80) ?? players[0];
    const bowler = players.find((p) => p.bowlingStyle === 'LB' || p.bowlingStyle === 'OB') ?? players[1];

    batter.batting.vsSpin = 88;
    batter.mental.bigMatch = 90;
    batter.mental.composure = 85;
    evaluatePlayerTags(batter, 1);

    expect(batter.tags?.some((t) => t.id === 'SPIN_SMASHER')).toBe(true);
    expect(batter.tags?.some((t) => t.id === 'BIG_MATCH')).toBe(true);

    const mods = getTagEngineMods({
      striker: batter,
      bowler,
      phase: 'middleOvers',
      isSpin: true,
      isChase: true,
      isTightChase: true,
      isPlayoff: true,
      pitchType: 'TURNING',
    });

    expect(mods.batBoundary).toBeGreaterThan(1.0);
    expect(mods.batBoundary).toBeLessThanOrEqual(1.18);
    expect(mods.batWk).toBeLessThan(1.0);
    expect(mods.batWk).toBeGreaterThanOrEqual(0.85);
  });
});

describe('Phase 5: Grooming V2', () => {
  it('grows high-OVR players above 78 with mentor & path and produces grooming report', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 99, startAtLeague: true });
    const team = state.teams[state.userTeamId];
    const p = state.players[team.squadIds[0]];
    p.age = 22;
    p.hidden.potential = 92;
    p.hidden.developmentRate = 90;
    p.xp = 350;
    const g = ensureGroomingState(p);
    g.developmentPath = 'SPIN_HITTER';
    g.mentorId = 'COACH';
    team.trainingPlans[p.id] = { playerId: p.id, focus: 'SPIN_HITTING', intensity: 'HEAVY' };

    const beforeOvr = getPlayerOverall(p);
    processMonthlyDevelopment(state, new SeededRNG(99));
    const afterOvr = getPlayerOverall(p);

    expect(afterOvr).toBeGreaterThanOrEqual(beforeOvr);
    expect(p.tagProgress?.SPIN_SMASHER ?? 0).toBeGreaterThan(0);

    const report = getGroomingReport(state, p);
    expect(report.isUncertain).toBe(false);
    expect(report.mentorName).toBe('Specialist Coach');

    // Non-user player with 0 scouting knowledge shows uncertainty
    const otherTeam = Object.values(state.teams).find((t) => t.id !== state.userTeamId)!;
    const otherP = state.players[otherTeam.squadIds[0]];
    const oppReport = getGroomingReport(state, otherP);
    expect(oppReport.isUncertain).toBe(true);
  });
});

describe('Phase 6: Game Plan Decider', () => {
  it('auto-optimises a valid 20-over bowling grid, migrates legacy plans, and evaluates deterministically', () => {
    const state = createNewGame({ userTeamId: 'team_mi', seed: 123, startAtLeague: true });
    const userTeam = state.teams[state.userTeamId];
    const oppTeam = Object.values(state.teams).find((t) => t.id !== state.userTeamId)!;
    const venue = Object.values(state.venues)[0];

    const batPlan = computeBattingPlan(userTeam, state.players, oppTeam, venue);
    expect(Object.keys(batPlan).length).toBeGreaterThanOrEqual(11);

    const grid = autoOptimiseBowlingGrid(userTeam, state.players, oppTeam, venue);
    expect(grid.length).toBe(20);
    const validation = validateAndScoreBowlingGrid(grid, userTeam, state.players, venue);
    expect(validation.score).toBeGreaterThanOrEqual(70);

    // No bowler > 4 overs and no consecutive overs
    for (let ov = 1; ov < 20; ov++) {
      if (grid[ov] && grid[ov - 1]) {
        expect(grid[ov]).not.toBe(grid[ov - 1]);
      }
    }
    for (const cnt of Object.values(validation.oversPerBowler)) {
      expect(cnt).toBeLessThanOrEqual(4);
    }

    // Legacy migration
    userTeam.tactics.overPlan = undefined;
    const migrated = migrateBowlingPlanToOverGrid(userTeam, state.players);
    expect(migrated.length).toBe(20);

    // Deterministic plan evaluation (small N=20 for fast unit test)
    userTeam.tactics.overPlan = grid;
    userTeam.tactics.battingPlan = batPlan;
    const eval1 = evaluateGamePlan({ userTeam, oppTeam, players: state.players, venue, seed: 555, nMatches: 20 });
    const eval2 = evaluateGamePlan({ userTeam, oppTeam, players: state.players, venue, seed: 555, nMatches: 20 });
    expect(eval1.withPlan.winPct).toBe(eval2.withPlan.winPct);
    expect(eval1.withPlan.avgScore).toBe(eval2.withPlan.avgScore);
  });
});
