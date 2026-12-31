import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { initLiveMatch, simulateMatch } from '../engine/matchEngine';
import { SeededRNG } from '../engine/rng';
import { MatchCenterScreen } from '../ui/screens/MatchCenterScreen';

const state = vi.hoisted(() => ({}));
vi.mock('../state/gameStore', () => ({
  useGameStore: (select?: (value: unknown) => unknown) => select ? select(state) : state,
}));

it('shows mobile batting and bowling for a live match and both innings selectors after completion', () => {
  const game = createNewGame({ userTeamId: 'team_mi', startAtLeague: true, seed: 42, difficulty: 'NORMAL' });
  const fixture = game.fixtures.find(f => [f.homeTeamId, f.awayTeamId].includes(game.userTeamId))!;
  const input = {
    matchId: fixture.id, seasonNumber: 1, stage: fixture.stage,
    homeTeam: game.teams[fixture.homeTeamId], awayTeam: game.teams[fixture.awayTeamId],
    venue: game.venues[fixture.venueId], players: game.players, rng: new SeededRNG(23),
  };
  Object.assign(state, { game, activeMatchFixtureId: fixture.id, liveMatch: initLiveMatch(input) });
  const live = renderToStaticMarkup(<MatchCenterScreen />);
  expect(live.split('id="match-insights"')[1]).toContain('aria-label="Scorecard"');
  fixture.result = simulateMatch(input);
  fixture.played = true;
  Object.assign(state, { liveMatch: null });
  const result = renderToStaticMarkup(<MatchCenterScreen />);
  const card = result.split('aria-label="Scorecard"')[1].split('</section>')[0];
  expect(card).toContain('1st Innings');
  expect(card).toContain('2nd Innings');
  expect(card).toContain('>Batting</h3>');
  expect(card).toContain('>Bowling</h3>');
});
