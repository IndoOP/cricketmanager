import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SeededRNG } from '../engine/rng';
import { createInitialDatabase } from '../data/dbLoader';
import { initLiveMatch, simulateMatch, stepLiveBall } from '../engine/matchEngine';
import { FieldControl, LiveConditionsStrip, MatchReportCard, PitchReportCard, WinProbChart } from '../ui/components/MatchInsights';

describe('Match insight components render real engine output', () => {
  const db = createInitialDatabase(new SeededRNG(5), 'team_mi');
  const input = () => ({
    matchId: 'ui1',
    seasonNumber: 1,
    stage: 'LEAGUE' as const,
    homeTeam: db.teams['team_mi'],
    awayTeam: db.teams['team_rcb'],
    venue: db.venues['ven_chinnaswamy'],
    players: db.players,
    rng: new SeededRNG(42),
  });

  it('renders the pitch report, live strip, field control, chart and match report', () => {
    const res = simulateMatch(input());
    expect(res.conditions).toBeDefined();
    const html1 = renderToString(<PitchReportCard report={res.conditions!.report} venueName="Test Ground" />);
    expect(html1).toContain('Pitch &amp; Conditions Report');
    expect(html1).toContain('Expected par');

    const first = db.teams[res.innings1.battingTeamId];
    const second = db.teams[res.innings2.battingTeamId];
    const html2 = renderToString(<MatchReportCard result={res} first={first} second={second} />);
    expect(html2).toContain('Match Report');
    expect(html2).toContain(res.report!.headline.slice(0, 12).replace(/&/g, '&amp;').replace(/'/g, '&#x27;'));
    expect(html2).toContain('Win probability');

    let live = initLiveMatch(input());
    const teams = { team_mi: input().homeTeam, team_rcb: input().awayTeam };
    for (let i = 0; i < 40; i++) live = stepLiveBall(live, teams, db.players, input().venue, '');
    const html3 = renderToString(<LiveConditionsStrip live={live} />);
    expect(html3).toContain('Pitch wear');
    const html4 = renderToString(<FieldControl current="BALANCED" override={null} onChange={() => {}} />);
    expect(html4).toContain('Death contain');
    const html5 = renderToString(<WinProbChart balls={live.balls} firstTeam={first} secondTeam={second} />);
    expect(html5).toContain('svg');
  });
});
