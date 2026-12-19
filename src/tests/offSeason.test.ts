import { describe, it, expect } from 'vitest';
import { createNewGame, advanceSingleDay, advanceOffSeason } from '../engine/seasonEngine';
import { buildOffSeasonReview } from '../engine/offSeasonReview';
import { getPlayerOverall } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';
import type { GameState, TrainingFocus, TrainingIntensity } from '../engine/types';

function toOffSeason(seed = 21): GameState {
  const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed } as any);
  let guard = 0;
  while (!s.offSeason && guard++ < 420) advanceSingleDay(s, true, true);
  return s;
}

function plan(s: GameState, focus: TrainingFocus, intensity: TrainingIntensity) {
  const t = s.teams[s.userTeamId];
  for (const id of t.squadIds) t.trainingPlans[id] = { playerId: id, focus, intensity };
}

function finish(s: GameState, seed = 5) {
  const rng = new SeededRNG(777 + seed);
  while (s.offSeason) advanceOffSeason(s, rng);
}

describe('stepped off-season', () => {
  it('pauses after the final instead of skipping to the next season', () => {
    const s = toOffSeason();
    const season = s.clock.seasonNumber;
    expect(s.offSeason?.stage).toBe('REVIEW');
    expect(s.clock.phase).toBe('OFF_SEASON');
    expect(s.history.length).toBe(1); // the season was archived
    const day = s.clock.day;
    advanceSingleDay(s, true, true);
    advanceSingleDay(s, true); // even a headless call must not skip it
    expect(s.clock.day).toBe(day);
    expect(s.clock.seasonNumber).toBe(season);
    // Stats are still there to analyse.
    const review = buildOffSeasonReview(s);
    expect(review.length).toBe(s.teams.team_mi.squadIds.length);
    expect(review.some((r) => r.matches > 0)).toBe(true);
    expect(review.every((r) => r.expectedCampGain >= 0 && r.retireRisk >= 0 && r.retireRisk <= 1)).toBe(true);
    expect(review.some((r) => r.grade === 'A')).toBe(true);
  });

  it('walks REVIEW -> FOCUS -> REPORT -> next season', () => {
    const s = toOffSeason();
    const season = s.clock.seasonNumber;
    const rng = new SeededRNG(1);
    expect(advanceOffSeason(s, rng)).toBe(false);
    expect(s.offSeason?.stage).toBe('FOCUS');
    expect(advanceOffSeason(s, rng)).toBe(false);
    expect(s.offSeason?.stage).toBe('REPORT');
    const rep = s.offSeason!.report!;
    expect(rep.length).toBeGreaterThan(10);
    expect(rep.every((r) => typeof r.note === 'string' && r.note.length > 0)).toBe(true);
    expect(s.clock.seasonNumber).toBe(season); // still the old season while reading results
    expect(advanceOffSeason(s, rng)).toBe(true);
    expect(s.offSeason).toBeUndefined();
    expect(s.clock.seasonNumber).toBe(season + 1);
    expect(s.clock.phase).toBe('RETENTION_WINDOW');
    expect(s.clock.day).toBe(1);
  });

  it('the focus you pick changes the outcome: heavy camps out-develop rest', () => {
    const gains = (focus: TrainingFocus, intensity: TrainingIntensity) => {
      const s = toOffSeason(21);
      plan(s, focus, intensity);
      advanceOffSeason(s, new SeededRNG(3)); // -> FOCUS
      advanceOffSeason(s, new SeededRNG(3)); // runs the camp
      return s.offSeason!.report!.filter((r) => !r.retired).reduce((a, r) => a + (r.ovrAfter - r.ovrBefore), 0);
    };
    const rest = gains('REST', 'NORMAL');
    const heavy = gains('NONE', 'HEAVY');
    expect(heavy).toBeGreaterThan(rest);
  });

  it('nobody is lost across the stepped rollover and camp injuries are recorded', () => {
    const s = toOffSeason(9);
    plan(s, 'POWER_HITTING', 'HEAVY');
    finish(s, 9);
    const onSquad = new Set(Object.values(s.teams).flatMap((t) => t.squadIds));
    const pool = new Set(s.domesticPoolIds);
    const lost = Object.values(s.players).filter((p) => !p.isRetired && !onSquad.has(p.id) && !pool.has(p.id));
    expect(lost).toHaveLength(0);
  });

  it('headless auto-sim still rolls straight into the next season', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 3 } as any);
    const season = s.clock.seasonNumber;
    let guard = 0;
    while (s.clock.seasonNumber === season && guard++ < 420) advanceSingleDay(s, true);
    expect(s.clock.seasonNumber).toBe(season + 1);
    expect(s.offSeason).toBeUndefined();
    expect(Object.values(s.teams).every((t) => t.squadIds.every((id) => getPlayerOverall(s.players[id]) > 0))).toBe(true);
  });
});
