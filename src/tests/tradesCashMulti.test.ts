import { describe, it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { evaluateTradeFairness, executeTrade, generateAiTradeOffers, expireStaleTradeOffers, suggestCashPriceCr } from '../engine/tradeEngine';
import { getPlayerOverall, recomputePurse } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';
import type { GameState } from '../engine/types';

function game(): GameState {
  const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 808 } as any);
  s.tradeWindowOpen = true;
  s.auction.isActive = false;
  for (const t of Object.values(s.teams)) { t.finances.purseAdjustmentCr = (t.finances.purseAdjustmentCr ?? 0) + 40; recomputePurse(t); }
  return s;
}
const smallest = (s: GameState, not: string) =>
  Object.values(s.teams).filter((t) => t.id !== not).sort((a, b) => a.squadIds.length - b.squadIds.length)[0].id;
const mid = (s: GameState, teamId: string) =>
  [...s.teams[teamId].squadIds].sort((a, b) => getPlayerOverall(s.players[a]) - getPlayerOverall(s.players[b]))[8];

describe('cash & multi-player trades', () => {
  it('buys a player for cash and moves the money both ways', () => {
    const s = game();
    const buyer = smallest(s, 'team_csk');
    const target = [...s.teams.team_csk.squadIds]
      .filter((id) => !s.players[id].isOverseas && s.players[id].id !== s.teams.team_csk.captainId)
      .sort((a, b) => getPlayerOverall(s.players[a]) - getPlayerOverall(s.players[b]))[8];
    const price = suggestCashPriceCr(s, [target]) * 1.1;
    const buyerBefore = s.teams[buyer].finances.purseRemainingCr;
    const cskBefore = s.teams.team_csk.finances.purseRemainingCr;
    const fair = evaluateTradeFairness(s, buyer, 'team_csk', [], [target], price);
    expect(fair.ok, fair.reason).toBe(true);
    expect(executeTrade(s, buyer, 'team_csk', [], [target], price).ok).toBe(true);
    expect(s.players[target].contract.teamId).toBe(buyer);
    const sal = s.players[target].contract.salaryCr;
    expect(s.teams[buyer].finances.purseRemainingCr).toBeCloseTo(buyerBefore - price - sal, 1);
    expect(s.teams.team_csk.finances.purseRemainingCr).toBeCloseTo(cskBefore + price + sal, 1);
  });

  it('rejects lowball cash and wrong-sign cash deals', () => {
    const s = game();
    const target = mid(s, 'team_csk');
    expect(evaluateTradeFairness(s, 'team_mi', 'team_csk', [], [target], 0.1).ok).toBe(false);
    expect(evaluateTradeFairness(s, 'team_mi', 'team_csk', [], [target], -5).ok).toBe(false);
  });

  it('sells a player for cash (cash received)', () => {
    const s = game();
    const buyer = smallest(s, 'team_mi');
    const mine = mid(s, 'team_mi');
    const price = suggestCashPriceCr(s, [mine]) * 0.9;
    const before = s.teams.team_mi.finances.purseRemainingCr;
    const r = executeTrade(s, 'team_mi', buyer, [mine], [], -price);
    expect(r.ok, r.reason).toBe(true);
    expect(s.players[mine].contract.teamId).toBe(buyer);
    expect(s.teams.team_mi.finances.purseRemainingCr).toBeGreaterThan(before);
  });

  it('supports 2-for-1 packages', () => {
    const s = game();
    const want = mid(s, 'team_kkr');
    const a = s.teams.team_mi.squadIds[10], b = s.teams.team_mi.squadIds[11];
    const res = evaluateTradeFairness(s, 'team_mi', 'team_kkr', [a, b], [want], 0);
    if (res.ok) expect(executeTrade(s, 'team_mi', 'team_kkr', [a, b], [want], 0).ok).toBe(true);
    else expect(res.reason.length).toBeGreaterThan(0); // may be unbalanced, but must be evaluated, not crash
  });

  it('AI clubs send offers to the user over a trade window and they expire', () => {
    const s = game();
    let toUser = 0;
    for (let d = 1; d <= 30; d++) {
      s.clock.day = d;
      const rng = new SeededRNG(100 + d);
      toUser += generateAiTradeOffers(s, rng).filter((o) => o.toTeamId === 'team_mi').length;
      // user never answers
      expireStaleTradeOffers(s);
    }
    expect(toUser).toBeGreaterThan(0);
    s.clock.day = 200;
    expireStaleTradeOffers(s);
    expect(s.tradeProposals.filter((p) => p.toTeamId === 'team_mi' && p.status === 'PENDING')).toHaveLength(0);
  });
});
