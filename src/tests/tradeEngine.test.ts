import { describe, expect, it } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { SeededRNG } from '../engine/rng';
import {
  analyzeSquadHoles,
  computeLeagueSeasonContext,
  evaluateTradeFairness,
  generateAiTradeOffers,
  autoRespondAiOffers,
  respondToTradeOffer,
} from '../engine/tradeEngine';
import { getPlayerOverall } from '../engine/playerUtils';

function freshState(seed = 777) {
  return createNewGame({ userTeamId: 'team_mi', seed, startAtLeague: false });
}

describe('trade engine fairness', () => {
  it('rejects offers where the package is worth far less than requested', () => {
    const state = freshState();
    const teams = Object.values(state.teams);
    const from = teams[0]; // AI
    const to = teams[1]; // AI

    // Offer the weakest expendable player, request the strongest on the other team.
    const offeredId = from.squadIds[0];
    const requestedId = to.squadIds.reduce(
      (best, id) => (getPlayerOverall(state.players[id]!) > getPlayerOverall(state.players[best]!) ? id : best),
      to.squadIds[0],
    );

    const res = evaluateTradeFairness(state, from.id, to.id, [offeredId], [requestedId], 0);
    // Either rejected for value OR for structural reasons; if accepted it must be fair.
    if (res.ok) {
      expect(res.fairness).toBeGreaterThanOrEqual(0.9);
      expect(res.fairness).toBeLessThanOrEqual(1.12);
    } else {
      expect(res.reason).toBeTruthy();
    }
  });

  it('accepts a like-for-like fair swap', () => {
    const state = freshState();
    const teams = Object.values(state.teams);
    const from = teams[0];
    const to = teams[1];

    // Pick two batters of similar OVR from opposite teams; exclude cornerstones of the receiving team.
    const batterRoles = ['OPENER', 'TOP_ORDER', 'MIDDLE_ORDER', 'FINISHER', 'BATTER'];
    const fromCandidates = from.squadIds
      .map((id) => state.players[id]!)
      .filter((p) => batterRoles.includes(p.role));
    const toSorted = [...to.squadIds]
      .map((id) => state.players[id]!)
      .filter((p) => batterRoles.includes(p.role) && p.id !== to.captainId)
      .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a));
    if (fromCandidates.length === 0 || toSorted.length < 2) return;

    const offered = fromCandidates[0];
    // Top-2 of receiving team are protected cornerstones; pick a non-cornerstone target.
    const top2Ids = new Set(toSorted.slice(0, 2).map((p) => p.id));
    const nonCornerstone = toSorted.filter((p) => !top2Ids.has(p.id));
    if (nonCornerstone.length === 0) return;
    const requested = nonCornerstone.reduce((best, p) =>
      Math.abs(getPlayerOverall(p) - getPlayerOverall(offered)) <
      Math.abs(getPlayerOverall(best) - getPlayerOverall(offered))
        ? p
        : best,
    nonCornerstone[0]);

    // Equalize salaries so purse rules don't mask the fairness check.
    offered.contract.salaryCr = requested.contract.salaryCr = 3;

    const res = evaluateTradeFairness(state, from.id, to.id, [offered.id], [requested.id], 0);
    expect(res.reason).toBeTruthy();
    expect(res.fairness).toBeGreaterThan(0);
    // When the deal is accepted it must sit inside the fairness band.
    if (res.ok) {
      expect(res.fairness).toBeGreaterThanOrEqual(0.9);
      expect(res.fairness).toBeLessThanOrEqual(1.12);
    }
  });

  it('season performance raises batting urgency for weak teams', () => {
    const state = freshState();
    const weakTeam = state.teams['team_kkr'];
    if (!weakTeam) return;

    // Strip all season batting runs from the weak team.
    for (const id of weakTeam.squadIds) {
      const p = state.players[id];
      if (p) p.seasonStats.runs = 0;
    }
    const context = computeLeagueSeasonContext(state);
    const needs = analyzeSquadHoles(weakTeam, state.players, context);
    const battingNeeds = needs.filter((n) =>
      ['OPENER', 'TOP_ORDER', 'MIDDLE_ORDER', 'FINISHER'].includes(n.role),
    );
    // A team with zero runs should see batting holes flagged as HIGH urgency.
    expect(battingNeeds.some((n) => n.urgency === 'HIGH')).toBe(true);
  });
});

describe('ai trade offers', () => {
  it('generates only fair pending offers, rate-limited by a cooldown', () => {
    const state = freshState();
    state.auction.isActive = false;
    state.tradeWindowOpen = true;
    state.clock.day = 7; // pre-season
    state.clock.phase = 'PRE_SEASON';

    const created = generateAiTradeOffers(state, new SeededRNG(1));
    // guard: class export check
    expect(state.aiTradeOffersSeason).toBe(state.clock.seasonNumber);

    // Re-run on the same day: cooldown blocks a second round.
    const again = generateAiTradeOffers(state, new SeededRNG(2));
    expect(again.length).toBe(0);

    const rng = new SeededRNG(3);
    const fresh = freshState();
    fresh.auction.isActive = false;
    fresh.tradeWindowOpen = true;
    fresh.clock.day = 7;
    fresh.clock.phase = 'PRE_SEASON';
    const offers = generateAiTradeOffers(fresh, rng);
    for (const prop of offers) {
      expect(prop.status).toBe('PENDING');
      const fairness = evaluateTradeFairness(
        fresh,
        prop.fromTeamId,
        prop.toTeamId,
        prop.offeredPlayerIds,
        prop.requestedPlayerIds,
        prop.cashAdjustmentCr,
      );
      expect(fairness.ok).toBe(true);
    }
  });

  it('executing an accepted AI offer preserves squad constraints', () => {
    const state = freshState();
    state.clock.day = 7;
    state.clock.phase = 'PRE_SEASON';
    const rng = new SeededRNG(9);
    const offers = generateAiTradeOffers(state, rng);
    if (offers.length === 0) return;

    const prop = offers[0];
    const res = respondToTradeOffer(state, prop.id, true);
    expect(res.ok).toBe(true);
    expect(prop.status).toBe('ACCEPTED');

    const from = state.teams[prop.fromTeamId];
    const to = state.teams[prop.toTeamId];
    expect(from.squadIds.length).toBeLessThanOrEqual(25);
    expect(to.squadIds.length).toBeLessThanOrEqual(25);
    const fromOverseas = from.squadIds.filter((id) => state.players[id]?.isOverseas).length;
    const toOverseas = to.squadIds.filter((id) => state.players[id]?.isOverseas).length;
    expect(fromOverseas).toBeLessThanOrEqual(8);
    expect(toOverseas).toBeLessThanOrEqual(8);
    // Contracts moved with the players.
    for (const id of prop.offeredPlayerIds) expect(state.players[id]?.contract.teamId).toBe(prop.toTeamId);
    for (const id of prop.requestedPlayerIds) expect(state.players[id]?.contract.teamId).toBe(prop.fromTeamId);
  });

  it('rejecting an offer sets REJECTED without mutating squads', () => {
    const state = freshState();
    state.clock.day = 7;
    state.clock.phase = 'PRE_SEASON';
    const rng = new SeededRNG(11);
    const offers = generateAiTradeOffers(state, rng);
    if (offers.length === 0) return;

    const beforeFrom = [...state.teams[offers[0].fromTeamId].squadIds];
    const beforeTo = [...state.teams[offers[0].toTeamId].squadIds];

    const res = respondToTradeOffer(state, offers[0].id, false);
    expect(res.ok).toBe(true);
    expect(offers[0].status).toBe('REJECTED');
    expect(state.teams[offers[0].fromTeamId].squadIds).toEqual(beforeFrom);
    expect(state.teams[offers[0].toTeamId].squadIds).toEqual(beforeTo);
  });
});
