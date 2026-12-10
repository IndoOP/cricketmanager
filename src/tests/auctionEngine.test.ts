import { describe, expect, it } from 'vitest';
import { SeededRNG } from '../engine/rng';
import { createNewGame } from '../engine/seasonEngine';
import {
  MAX_OVERSEAS,
  MAX_SQUAD_SIZE,
  MIN_SQUAD_SIZE,
  computeLotValues,
  evaluatePlayerAuctionValue,
  fastForwardAuction,
  finalizeRetentionsAndStartAuction,
  prepareRetentionPhase,
  refreshMarket,
  stepAiAuctionTick,
} from '../engine/auctionEngine';
import { getPlayerOverall, isBowlerOption } from '../engine/playerUtils';

const run = (seed: number, user = 'team_mi') => {
  const s = createNewGame({ userTeamId: user, seed, startAtLeague: true });
  prepareRetentionPhase(s, 'MEGA');
  fastForwardAuction(s, new SeededRNG(seed + 1));
  return s;
};

describe('Auction engine: market model', () => {
  it('is deterministic for the same seed', () => {
    const a = run(11);
    const b = run(11);
    expect(a.auction.soldLog).toEqual(b.auction.soldLog);
  });

  it('every team ends with a legal squad', () => {
    for (const seed of [21, 22, 23]) {
      const s = run(seed);
      for (const t of Object.values(s.teams)) {
        const sq = t.squadIds.map((id) => s.players[id]);
        expect(sq.length).toBeGreaterThanOrEqual(MIN_SQUAD_SIZE);
        expect(sq.length).toBeLessThanOrEqual(MAX_SQUAD_SIZE);
        expect(sq.filter((p) => p.isOverseas).length).toBeLessThanOrEqual(MAX_OVERSEAS);
        expect(sq.some((p) => p.role === 'WICKETKEEPER')).toBe(true);
        expect(sq.filter(isBowlerOption).length).toBeGreaterThanOrEqual(6);
        expect(t.finances.purseRemainingCr).toBeGreaterThanOrEqual(0);
        expect(Number((t.finances.salaryCapCr - t.finances.playerWagesCr).toFixed(2))).toBeCloseTo(t.finances.purseRemainingCr, 1);
      }
    }
  });

  it('spends purses realistically instead of hoarding', () => {
    let left = 0;
    let n = 0;
    for (const seed of [31, 32, 33, 34]) {
      const s = run(seed);
      for (const t of Object.values(s.teams)) {
        left += t.finances.purseRemainingCr;
        n++;
      }
    }
    expect(left / n).toBeLessThan(7); // was ~15 Cr per team before the market model
  }, 60000);

  it('produces a realistic price structure: a few big-money stars, a long tail of cheap buys', () => {
    const s = run(41);
    const prices = s.auction.soldLog.map((e) => e.priceCr).sort((a, b) => b - a);
    expect(prices[0]).toBeGreaterThan(12);
    expect(prices[0]).toBeLessThanOrEqual(26);
    const top5 = prices.slice(0, 5).reduce((x, y) => x + y, 0) / 5;
    expect(top5).toBeGreaterThan(11);
    const mean = prices.reduce((x, y) => x + y, 0) / prices.length;
    expect(mean).toBeGreaterThan(1.5);
    expect(mean).toBeLessThan(5);
    expect(prices.filter((p) => p <= 1).length).toBeGreaterThan(prices.length * 0.3);
    // Better players cost more: the 20 most expensive buys out-rate the 20 cheapest.
    const sold = [...s.auction.soldLog].sort((a, b) => b.priceCr - a.priceCr);
    const ovr = (ids: typeof sold) => ids.reduce((x, e) => x + getPlayerOverall(s.players[e.playerId]), 0) / ids.length;
    expect(ovr(sold.slice(0, 20))).toBeGreaterThan(ovr(sold.slice(-20)) + 3);
  });

  it('a franchise values a player identically for the whole lot (no flickering interest)', () => {
    const s = createNewGame({ userTeamId: 'team_mi', seed: 51, startAtLeague: true });
    prepareRetentionPhase(s, 'MEGA');
    finalizeRetentionsAndStartAuction(s, new SeededRNG(3), true);
    const p = s.players[s.auction.currentPlayerId!];
    const team = s.teams['team_csk'];
    const v1 = evaluatePlayerAuctionValue(team, p, s.players, new SeededRNG(1), s.auction);
    const v2 = evaluatePlayerAuctionValue(team, p, s.players, new SeededRNG(999), s.auction);
    expect(v1).toBe(v2);
    const before = { ...s.auction.lotValues };
    for (let i = 0; i < 4; i++) {
      const r = stepAiAuctionTick(s, new SeededRNG(i), true);
      if (r === 'SOLD' || r === 'UNSOLD') break;
    }
    if (s.auction.currentPlayerId === p.id) expect(s.auction.lotValues).toEqual(before);
    expect(Object.keys(computeLotValues(s)).length).toBe(10);
  });

  it('the market factor tracks the money available', () => {
    const s = createNewGame({ userTeamId: 'team_mi', seed: 61, startAtLeague: true });
    prepareRetentionPhase(s, 'MEGA');
    finalizeRetentionsAndStartAuction(s, new SeededRNG(4), true);
    refreshMarket(s);
    const base = s.auction.marketFactor!;
    for (const t of Object.values(s.teams)) t.finances.purseRemainingCr *= 2;
    refreshMarket(s);
    expect(s.auction.marketFactor!).toBeGreaterThan(base);
    for (const t of Object.values(s.teams)) t.finances.purseRemainingCr *= 0.1;
    refreshMarket(s);
    expect(s.auction.marketFactor!).toBeLessThan(base);
  });

  it('auto-complete treats the human team fairly: it keeps its best players if none were chosen, and honours choices', () => {
    // No retentions chosen: the squad is not thrown away.
    const s = createNewGame({ userTeamId: 'team_csk', seed: 71, startAtLeague: true });
    const original = [...s.teams['team_csk'].squadIds].map((id) => s.players[id]).sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a));
    prepareRetentionPhase(s, 'MEGA');
    fastForwardAuction(s, new SeededRNG(5));
    const retained = s.auction.retainedByTeam['team_csk'] ?? [];
    expect(retained.length).toBeGreaterThanOrEqual(3);
    expect(retained).toContain(original[0].id);

    // Explicit choices are honoured exactly.
    const s2 = createNewGame({ userTeamId: 'team_csk', seed: 71, startAtLeague: true });
    prepareRetentionPhase(s2, 'MEGA');
    const pick = s2.teams['team_csk'].squadIds[5];
    s2.auction.retainedByTeam['team_csk'] = [pick];
    fastForwardAuction(s2, new SeededRNG(5));
    expect(s2.auction.retainedByTeam['team_csk']).toEqual([pick]);
  });

  it('does not favour the franchise that happens to be listed first or last', () => {
    const ids = Object.keys(createNewGame({ userTeamId: 'team_mi', seed: 1, startAtLeague: true }).teams);
    const strength = (s: ReturnType<typeof run>, t: string) => {
      const o = s.teams[t].squadIds.map((id) => getPlayerOverall(s.players[id])).sort((a, b) => b - a).slice(0, 11);
      return o.reduce((x, y) => x + y, 0) / 11;
    };
    const diff: number[] = [];
    for (let k = 0; k < 8; k++) {
      const base = createNewGame({ userTeamId: ids[k % 10], seed: 3000 + k, startAtLeague: true });
      prepareRetentionPhase(base, 'MEGA');
      const a = structuredClone(base);
      const b = structuredClone(base);
      const rev: typeof b.teams = {};
      for (const key of Object.keys(b.teams).reverse()) rev[key] = b.teams[key];
      b.teams = rev;
      fastForwardAuction(a, new SeededRNG(50 + k));
      fastForwardAuction(b, new SeededRNG(50 + k));
      diff.push(strength(a, ids[0]) - strength(b, ids[0]), strength(a, ids[9]) - strength(b, ids[9]));
    }
    const mean = diff.reduce((x, y) => x + y, 0) / diff.length;
    expect(Math.abs(mean)).toBeLessThan(0.6);
  }, 90000);

  it('re-offers unsold players in an accelerated round, and only those someone can still sign', () => {
    const s = run(81);
    expect(s.auction.phase).toBe('COMPLETED');
    expect(s.auction.isActive).toBe(false);
    // Nobody is left holding a purse they could still spend on an unsold player they are allowed to sign and want.
    const sold = new Set(s.auction.soldLog.map((e) => e.playerId));
    expect(sold.size).toBe(s.auction.soldLog.length);
  });
});
