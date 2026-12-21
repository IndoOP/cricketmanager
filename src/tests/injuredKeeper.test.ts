import { describe, it, expect } from 'vitest';
import { createNewGame, advanceSingleDay } from '../engine/seasonEngine';
import { autoPickPlayingXI } from '../data/dbLoader';
import { validateXI } from '../engine/playerUtils';

function injureKeepers(s: ReturnType<typeof createNewGame>, teamId: string) {
  const team = s.teams[teamId];
  let n = 0;
  for (const id of team.squadIds) {
    const p = s.players[id];
    if (p.role === 'WICKETKEEPER' || p.fielding.wicketkeeping >= 55) {
      p.injury = { type: 'Side Strain', severity: 'MODERATE', daysRemaining: 40, totalDays: 40 };
      n++;
    }
  }
  return n;
}

describe('a club whose only keeper is injured can still play', () => {
  it('auto-picks an emergency keeper', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 12 } as any);
    expect(injureKeepers(s, 'team_dc')).toBeGreaterThan(0);
    const dc = s.teams.team_dc;
    const sel = autoPickPlayingXI(dc, s.players);
    expect(sel.playingXIIds).toHaveLength(11);
    expect(sel.playingXIIds.every((id) => !s.players[id].injury)).toBe(true);
    const keeper = s.players[sel.wicketkeeperId!];
    expect(sel.playingXIIds).toContain(keeper.id);
    // he is the best gloves available in the XI
    const best = Math.max(...sel.playingXIIds.map((id) => s.players[id].fielding.wicketkeeping));
    expect(keeper.fielding.wicketkeeping).toBe(best);
    expect(validateXI({ ...dc, wicketkeeperId: sel.wicketkeeperId } as any, s.players, sel.playingXIIds).filter((e) => e.includes('wicketkeeper'))).toHaveLength(0);
  });

  it('matches involving that club complete instead of throwing', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 12 } as any);
    injureKeepers(s, 'team_dc');
    const played = () => s.fixtures.filter((f) => f.played && (f.homeTeamId === 'team_dc' || f.awayTeamId === 'team_dc')).length;
    let guard = 0;
    while (played() < 4 && guard++ < 80) {
      for (const id of s.teams.team_dc.squadIds) {
        const p = s.players[id];
        if ((p.role === 'WICKETKEEPER' || p.fielding.wicketkeeping >= 55) && !p.injury) p.injury = { type: 'Side Strain', severity: 'MODERATE', daysRemaining: 40, totalDays: 40 };
      }
      expect(() => advanceSingleDay(s, true)).not.toThrow();
    }
    expect(played()).toBeGreaterThanOrEqual(4);
  });
});
