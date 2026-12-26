import { describe, it, expect } from 'vitest';
import { createNewGame, advanceSingleDay } from '../engine/seasonEngine';
import { prepareRetentionPhase, finalizeRetentionsAndStartAuction } from '../engine/auctionEngine';
import { calendar, domestic, demand, negotiate, derby } from '../engine/club';
import { SeededRNG } from '../engine/rng';
import { autoPickPlayingXI } from '../data/dbLoader';
import { validateXI, recomputePurse, isBowlerOption } from '../engine/playerUtils';
function game() {
  return createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 52 });
}
describe('club management', () => {
  it('settles counter offers, honours the purse and sends walkouts to auction', () => {
    const s = game(),
      t = s.teams[s.userTeamId];
    prepareRetentionPhase(s, 'MINI');
    const [p, q] = t.squadIds.map((id) => s.players[id]);
    p.contract.yearsRemaining = q.contract.yearsRemaining = 0;
    t.finances.purseAdjustmentCr = 30;
    recomputePurse(t);
    const budget = t.finances.purseRemainingCr + p.contract.salaryCr;
    const ask = demand(p);
    expect(negotiate(s, p, 1000, 1)).toBe('Over cap');
    expect(negotiate(s, p, ask.salary * 0.6, ask.years)).toBe('Refused');
    expect(negotiate(s, p, ask.salary * 0.9, ask.years)).toBe('Counter');
    expect(negotiate(s, p, p.talk!.target, ask.years)).toBe('Signed');
    expect(t.finances.purseRemainingCr + p.contract.salaryCr).toBeCloseTo(budget);
    for (let i = 0; i < 3; i++) negotiate(s, q, Math.max(0.2, demand(q).salary * 0.7), 3);
    expect(q.talk?.status).toBe('Walked');
    finalizeRetentionsAndStartAuction(s, new SeededRNG(3));
    expect(t.squadIds).toContain(p.id);
    expect(q.contract.teamId).toBeNull();
  });
  it('blocks international absences but leaves bowling rest optional', () => {
    const s = game(),
      t = s.teams[s.userTeamId];
    const a = t.squadIds.map((id) => s.players[id]);
    const p = a.find((x) => x.isOverseas)!;
    p.nationality = 'C';
    s.clock.day = 26;
    const b = a.find((x) => !x.isOverseas && isBowlerOption(x))!;
    b.load = [
      { day: 24, balls: 24 },
      { day: 25, balls: 24 },
    ];
    calendar(s);
    expect(p.absence).toBe('International series');
    expect(b.absence).toBeUndefined();
    const xi = autoPickPlayingXI(t, s.players);
    expect(xi.playingXIIds).toHaveLength(11);
    expect(xi.playingXIIds).not.toContain(p.id);
    expect(validateXI(t, s.players, [b.id]).some(error => error.includes(b.name))).toBe(false);
    expect(validateXI(t, s.players, [p.id])).toEqual(
      expect.arrayContaining([expect.stringContaining('International')]),
    );
    s.clock.day = 35;
    calendar(s);
    expect(p.absence || b.absence).toBeFalsy();
  });
  it('preserves team tables and player seasons, including unused players', () => {
    const s = game(),
      year = s.clock.seasonNumber;
    domestic(s);
    expect(Object.values(s.players).some((p) => p.domestic?.games === 1 && p.hype)).toBe(true);
    expect(derby('team_mi', 'team_csk')).toBe(true);
    for (let i = 0; i < 100 && s.clock.seasonNumber === year; i++) advanceSingleDay(s, true);
    expect(s.archive?.[0].table).toHaveLength(Object.keys(s.teams).length);
    expect(
      Object.values(s.players).some((p) =>
        p.seasonHistory?.some((h) => h.seasonNumber === year && h.matches === 0),
      ),
    ).toBe(true);
    expect(s.bulletins?.length).toBeGreaterThan(10);
  });
});
