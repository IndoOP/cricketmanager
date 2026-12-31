import { describe, expect, it } from 'vitest';
import { createNewGame, advanceSingleDay } from '../engine/seasonEngine';
import { canTeamBid, fastForwardAuction, prepareRetentionPhase } from '../engine/auctionEngine';
import { evolve, gateIncome, hire, invest, reconsider, settle, weekly } from '../engine/career';
import { historyEdge, identity, lengthBand, rhythm } from '../engine/individuality';
import { generateConditions } from '../engine/conditions';
import { SeededRNG } from '../engine/rng';
import type { BallEvent } from '../engine/types';

function game() {
  return createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 111 });
}
describe('Player identity and management', () => {
  it('separates equal ratings and rewards established partnerships without unbounded effects', () => {
    const s = game(),
      [p, b, m] = s.teams.team_mi.squadIds.map((id) => s.players[id]);
    const twins = Array.from({ length: 20 }, (_, n) => identity({ ...p, id: 'clone' + n }));
    expect(new Set(twins.map((x) => x.bat)).size).toBeGreaterThan(2);
    p.duels = { [b.id]: [50, 15, 7] };
    const bad = historyEdge(p, b, m);
    expect(bad).toBeLessThan(0);
    p.pairs = { [m.id]: 220 };
    expect(historyEdge(p, b, m)).toBeGreaterThan(bad);
    expect(lengthBand('YORKER', false)).toBe(0);
    const e = { innings: 1, batterId: p.id, runsExtras: 0, runsBatter: 6 } as BallEvent;
    expect(rhythm(Array(8).fill(e), 1, p.id)).toBe(10);
    expect(rhythm([e], 2, p.id)).toBe(0);
  });
  it('persists analytics after raw AI ball logs are released', () => {
    const s = game();
    for (let day = 0; day < 7; day++) advanceSingleDay(s, true);
    const players = Object.values(s.players).filter((p) => p.splits?.bat);
    expect(players.length).toBeGreaterThan(0);
    for (const p of players) {
      expect(p.splits!.bat[0]).toBe(Object.values(p.duels!).reduce((n, v) => n + v[0], 0));
      expect(p.splits!.bat[5]).toBeGreaterThan(0);
    }
    expect(Object.values(s.players).some((p) => p.lengths?.some(Boolean))).toBe(true);
  });
  it('enforces maximum bids, simulates a copy, and archives one result per year', () => {
    const s = game(),
      t = s.teams.team_mi,
      p = Object.values(s.players).find((p) => !p.contract.teamId)!;
    prepareRetentionPhase(s, 'MINI');
    t.bidLimits = { [p.id]: 1 };
    expect(canTeamBid(t, p, 1.1, s.players)).toBe(false);
    const copy = structuredClone(s);
    fastForwardAuction(copy, new SeededRNG(copy.rngState));
    expect(s.auction.phase).toBe('RETENTION');
    expect(copy.auction.phase).toBe('COMPLETED');
    expect(copy.marketHistory).toHaveLength(1);
    expect(copy.marketHistory![0].power).toHaveLength(10);
  });
  it('makes training, call-ups and retirement talks change the player', () => {
    const s = game(),
      t = s.teams.team_mi,
      p = s.players[t.squadIds[0]];
    p.role = 'MIDDLE_ORDER';
    p.development = { goal: 'OPENER' };
    p.injury = null;
    p.absence = undefined;
    for (let i = 0; i < 10; i++) weekly(s);
    expect(p.role).toBe('MIDDLE_ORDER');
    p.pathway={battingGames:3};
    weekly(s);
    expect(p.role).toBe('OPENER');
    p.age = 21;
    p.isUncapped = true;
    p.seasonStats.runs = 425;
    evolve(s, p, t);
    expect(p.isUncapped).toBe(false);
    expect(p.development.event).toBe('Breakthrough season');
    p.age = 35;
    p.morale = 70;
    p.development.talks = s.clock.seasonNumber;
    expect(reconsider(s, p)).toBe(true);
    expect(reconsider(s, p)).toBe(false);
  });
  it('accounts for seats, staff costs, medical costs and the sponsor once', () => {
    const s = game(),
      t = s.teams.team_mi;
    t.finances.clubBalanceCr = 50;
    const original = gateIncome(t, false);
    expect(invest(s, 'capacity')).toBe(true);
    expect(gateIncome(t, false)).toBeGreaterThan(original);
    expect(invest(s, 'medical')).toBe(true);
    expect(invest(s, 'medical')).toBe(false);
    expect(hire(s, t.staff[0].id)).toBe(true);
    expect(hire(s, t.staff[0].id)).toBe(false);
    expect(t.finances.clubBalanceCr).toBe(35);
    t.policy!.sponsor = 'Guaranteed';
    expect(settle(s, t)).toBe(2.5);
    expect(t.policy!.sponsor).toBeUndefined();
    const venue = s.venues[t.homeVenueId];
    const dry = generateConditions(venue, new SeededRNG(2), { preparation: 'Dry' });
    expect(dry.pitch.dryness).toBeGreaterThanOrEqual(generateConditions(venue, new SeededRNG(2)).pitch.dryness);
  });
});
