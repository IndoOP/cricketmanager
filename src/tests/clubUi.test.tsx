import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect, vi } from 'vitest';
import type { GameState } from '../engine/types';
import { createNewGame } from '../engine/seasonEngine';
import { prepareRetentionPhase } from '../engine/auctionEngine';
import { ClubPanel } from '../ui/components/ClubPanel';

let game: GameState;
vi.mock('../state/gameStore', () => ({
  useGameStore: (select: (state: {game: GameState}) => unknown) => select({game}),
}));

it('renders club, medical, match and renewal panels for a live squad', () => {
  game = createNewGame({ userTeamId: 'team_mi', startAtLeague: true, seed: 42, difficulty: 'NORMAL' });
  const player = game.players[game.teams.team_mi.squadIds[0]];
  player.injury = {type:'Strain', severity:'MINOR', daysRemaining:2, totalDays:6};
  expect(renderToStaticMarkup(<ClubPanel view="desk" />)).toContain('Career records');
  expect(renderToStaticMarkup(<ClubPanel view="squad" />)).toContain('Rush return');
  const report = renderToStaticMarkup(<ClubPanel view="match" opponent="team_csk" mode="BAT_FIRST" />);
  expect(report).toContain('Derby');
  expect(report.match(/aria-label="XI slot /g)).toHaveLength(11);
  prepareRetentionPhase(game, 'MINI');
  player.contract.yearsRemaining = 0;
  expect(renderToStaticMarkup(<ClubPanel view="contracts" />)).toContain('Salary in crore');
});
