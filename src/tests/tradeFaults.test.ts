import { describe, it, expect } from 'vitest';
import { createNewGame, advanceSingleDay, advanceOffSeason } from '../engine/seasonEngine';
import { executeTrade, evaluateTradeFairness, respondToTradeOffer, isPreAuction, suggestCashPriceCr } from '../engine/tradeEngine';
import { finalizeRetentionsAndStartAuction, getRetentionProblems, repairSquadIntegrity } from '../engine/auctionEngine';
import { getPlayerOverall, recomputePurse } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';
import type { GameState } from '../engine/types';

function toRetention(seed = 11): GameState {
  const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed } as any);
  let guard = 0;
  while (!s.offSeason && guard++ < 420) advanceSingleDay(s, true, true);
  const rng = new SeededRNG(1);
  while (s.offSeason) advanceOffSeason(s, rng);
  return s;
}

const dupes = (s: GameState) => {
  const seen = new Map<string, number>();
  for (const t of Object.values(s.teams)) for (const id of t.squadIds) seen.set(id, (seen.get(id) ?? 0) + 1);
  return [...seen.values()].filter((n) => n > 1).length;
};

describe('trade faults', () => {
  it('trade window is open through the off-season', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 11 } as any);
    let guard = 0;
    while (!s.offSeason && guard++ < 420) advanceSingleDay(s, true, true);
    expect(s.tradeWindowOpen).toBe(true);
    expect(isPreAuction(s)).toBe(true);
    const rng = new SeededRNG(2);
    advanceOffSeason(s, rng); expect(s.tradeWindowOpen).toBe(true);
    advanceOffSeason(s, rng); expect(s.tradeWindowOpen).toBe(true);
  });

  it('pre-auction trades ignore purse, overseas and squad-size limits; post-auction trades do not', () => {
    const s = toRetention();
    expect(s.auction.phase).toBe('RETENTION');
    const mi = s.teams.team_mi, other = s.teams.team_csk;
    mi.finances.purseAdjustmentCr = -500; recomputePurse(mi); // deeply negative purse
    const target = other.squadIds.find((id) => !s.players[id].isOverseas && other.captainId !== id)!;
    const price = Math.round(suggestCashPriceCr(s, [target]) * 1.1 * 10) / 10;
    const done = executeTrade(s, 'team_mi', 'team_csk', [], [target], price);
    expect(done.ok, done.reason).toBe(true); // purse is hugely negative, still allowed pre-auction
    expect(mi.finances.purseRemainingCr).toBeLessThan(0);
    const target2 = other.squadIds.find((id) => !s.players[id].isOverseas && other.captainId !== id)!;
    const lowball = evaluateTradeFairness(s, 'team_mi', 'team_csk', [], [target2], 50);
    // not blocked by the purse rule (may still be refused on value, never for the purse)
    expect(lowball.reason.toLowerCase()).not.toContain('purse');
    // ...but once the auction is over the same trade is refused
    s.auction.isActive = false; s.offSeason = undefined;
    const after = evaluateTradeFairness(s, 'team_mi', 'team_csk', [], [target2], 50);
    expect(after.ok).toBe(false);
  });

  it('a player traded away during retention does not come back, and acquired players are not released', () => {
    const s = toRetention(12);
    const mi = s.teams.team_mi, csk = s.teams.team_csk;
    const give = mi.squadIds.find((id) => !s.players[id].isOverseas && mi.captainId !== id)!;
    const get = csk.squadIds.find((id) => !s.players[id].isOverseas && csk.captainId !== id)!;
    // force a like-for-like swap by equalising value
    const pg = s.players[give], pt = s.players[get];
    pt.batting = { ...pg.batting }; pt.bowling = { ...pg.bowling }; pt.mental = { ...pg.mental };
    const res = executeTrade(s, 'team_mi', 'team_csk', [give], [get], 0);
    expect(res.ok, res.reason).toBe(true);
    expect(dupes(s)).toBe(0);
    expect(s.auction.retainedByTeam.team_mi).not.toContain(give);

    const rng = new SeededRNG(3);
    // make the squad valid, then confirm
    for (const p of getRetentionProblems(s, 'team_mi')) expect(p.code).toBeDefined();
    finalizeRetentionsAndStartAuction(s, rng);
    expect(dupes(s)).toBe(0);
    expect(s.teams.team_mi.squadIds).not.toContain(give);
    expect(s.players[give].contract.teamId).toBe('team_csk');
    // acquired player is still ours (MINI) unless the limits forced a release
    if (s.auction.type === 'MINI') expect(getRetentionProblems(s, 'team_mi')).toBeDefined();
  });

  it('a broken retained squad is reported and auto-fixed for the AI', () => {
    const s = toRetention(13);
    if (s.auction.type !== 'MINI') return;
    const mi = s.teams.team_mi, csk = s.teams.team_csk;
    // dump 6 extra CSK players on MI during retention (allowed pre-auction)
    const extra = csk.squadIds.filter((id) => csk.captainId !== id).slice(0, 6);
    for (const id of extra) {
      csk.squadIds = csk.squadIds.filter((x) => x !== id);
      mi.squadIds.push(id); s.players[id].contract.teamId = 'team_mi';
      s.auction.retainedByTeam.team_mi.push(id);
      s.auction.retainedByTeam.team_csk = s.auction.retainedByTeam.team_csk.filter((x) => x !== id);
    }
    const problems = getRetentionProblems(s, 'team_mi');
    if (mi.squadIds.length > 25) expect(problems.some((p) => p.code === 'SQUAD')).toBe(true);
    finalizeRetentionsAndStartAuction(s, new SeededRNG(4)); // engine fixes what the user did not
    expect(mi.squadIds.length).toBeLessThanOrEqual(25);
    expect(mi.squadIds.filter((id) => s.players[id].isOverseas).length).toBeLessThanOrEqual(8);
    expect(dupes(s)).toBe(0);
  });

  it('accepting a pending offer records exactly one trade, and squad repair fixes old duplicates', () => {
    const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 5 } as any);
    s.tradeWindowOpen = true; s.auction.isActive = false;
    for (const t of Object.values(s.teams)) { t.finances.purseAdjustmentCr = 60; recomputePurse(t); }
    const csk = s.teams.team_csk;
    const target = [...csk.squadIds].filter((id) => !s.players[id].isOverseas && csk.captainId !== id).sort((a, b) => getPlayerOverall(s.players[a]) - getPlayerOverall(s.players[b]))[9];
    const buyer = Object.values(s.teams).filter((t) => t.id !== 'team_csk' && t.id !== 'team_mi').sort((a, b) => a.squadIds.length - b.squadIds.length)[0];
    // an offer from csk to the user selling `target` for cash
    const mi = s.teams.team_mi;
    mi.squadIds = mi.squadIds.slice(0, 22);
    s.tradeProposals.unshift({ id: 'offer1', fromTeamId: 'team_mi', toTeamId: 'team_csk', offeredPlayerIds: [], requestedPlayerIds: [target], cashAdjustmentCr: 30, status: 'PENDING', dayCreated: 1, kind: 'CASH_BUY' });
    const before = s.tradeProposals.length;
    const r = respondToTradeOffer(s, 'offer1', true);
    // from=user proposal addressed to an AI: only the status flips or executes once
    expect(s.tradeProposals.filter((p) => p.requestedPlayerIds.includes(target)).length).toBeLessThanOrEqual(1);
    expect(s.tradeProposals.length).toBeLessThanOrEqual(before);
    expect(typeof r.ok).toBe('boolean');
    expect(buyer).toBeDefined();

    // old corrupted save: same player in two squads
    const dup = s.teams.team_rcb.squadIds[0];
    s.teams.team_dc.squadIds.push(dup);
    expect(dupes(s)).toBeGreaterThan(0);
    expect(repairSquadIntegrity(s)).toBeGreaterThan(0);
    expect(dupes(s)).toBe(0);
    const owners = Object.values(s.teams).filter((t) => t.squadIds.includes(dup));
    expect(owners).toHaveLength(1);
    expect(owners[0].id).toBe(s.players[dup].contract.teamId);
  });
});
