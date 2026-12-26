import { expect, it } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { applyPostMatchCondition, processDailyTeamCondition, shouldRecommendRest } from '../engine/trainingEngine';
import { calendar } from '../engine/club';
import { SeededRNG } from '../engine/rng';
import { validateXI } from '../engine/playerUtils';
import type { MatchResult } from '../engine/types';
import { migrateGameState } from '../state/migrations';

function setup() {
  const s = createNewGame({ userTeamId: 'team_mi', seed: 345, careerMode: 'TIMELINE' });
  const t = s.teams[s.userTeamId];
  const p = t.squadIds.map(id => s.players[id]).find(x => x.name === 'Jasprit Bumrah')!;
  return { s, t, p };
}

it('allows a healthy pacer to bowl four overs in each of 14 scheduled league games', () => {
  const { s, t, p } = setup();
  const rng = new SeededRNG(88);
  const games = s.fixtures.filter(f => f.stage === 'LEAGUE' && [f.homeTeamId,f.awayTeamId].includes(t.id))
    .sort((a,b) => a.day-b.day);
  expect(games).toHaveLength(14);
  for (const f of games) {
    while (s.clock.day < f.day) {
      processDailyTeamCondition(s,rng);
      s.clock.day++;
    }
    calendar(s);
    expect(p.absence).toBeUndefined();
    expect(p.injury).toBeFalsy();
    expect(shouldRecommendRest(p)).toBe(false);
    const other = t.id === f.homeTeamId ? f.awayTeamId : f.homeTeamId;
    const match = {
      stage:'LEAGUE', matchId:f.id,
      innings1:{battingTeamId:other,bowlingTeamId:t.id,batters:[],bowlers:[{playerId:p.id,balls:24,runs:28,wickets:1}]},
      innings2:{battingTeamId:t.id,bowlingTeamId:other,batters:[],bowlers:[]},
    } as unknown as MatchResult;
    (p.load ??= []).push({day:f.day,balls:24});
    applyPostMatchCondition(t,s.players,true,rng,match,s);
    expect(shouldRecommendRest(p)).toBe(false);
  }
  expect(p.injury).toBeFalsy();
});

it('recommends rest only at elevated risk and still permits selection', () => {
  const { s,t,p } = setup();
  p.fatigue = 80;
  p.physical.injuryProneness = 15;
  expect(shouldRecommendRest(p)).toBe(false);
  p.physical.injuryProneness = 70;
  expect(shouldRecommendRest(p)).toBe(true);
  expect(t.playingXIIds).toContain(p.id);
  expect(validateXI(t,s.players,t.playingXIIds)).toEqual([]);
  p.fatigue = 0;
  p.riskDays = 10;
  expect(shouldRecommendRest(p)).toBe(true);
  p.absence = 'International series';
  expect(shouldRecommendRest(p)).toBe(false);
});

it('clears only obsolete bowling locks on loading a save', () => {
  const {s,t,p} = setup();
  const other = s.players[t.squadIds.find(id => id !== p.id)!];
  p.absence = 'Bowling rest';
  other.absence = 'International series';
  const loaded = migrateGameState(s);
  expect(loaded.players[p.id].absence).toBeUndefined();
  expect(loaded.players[other.id].absence).toBe('International series');
});
