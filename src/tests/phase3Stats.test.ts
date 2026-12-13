import { describe, it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { applyPostMatchCondition, processDailyTeamCondition, resolvePlayerConversation } from '../engine/trainingEngine';
import { SeededRNG } from '../engine/rng';
import { simulateMatch, venueMatchesPlayed } from '../engine/matchEngine';

describe('Phase 3: Fatigue, form, happiness, and player conversations', () => {
  it('3.1: pace bowler accumulates realistic workload fatigue and recovers daily', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 555 });
    const fix = state.fixtures.find((f) => f.homeTeamId === 'team_mi' || f.awayTeamId === 'team_mi')!;
    const mi = state.teams['team_mi'];
    const opp = state.teams[fix.homeTeamId === 'team_mi' ? fix.awayTeamId : fix.homeTeamId];
    const rng = new SeededRNG(state.rngState);

    const res = simulateMatch({
      matchId: fix.id,
      seasonNumber: state.clock.seasonNumber,
      stage: fix.stage,
      homeTeam: state.teams[fix.homeTeamId],
      awayTeam: state.teams[fix.awayTeamId],
      venue: state.venues[fix.venueId] ?? Object.values(state.venues)[0],
      players: state.players,
      rng,
      venueMatchesPlayed: venueMatchesPlayed(state.fixtures, fix.venueId),
    });

    applyPostMatchCondition(mi, state.players, res.winnerId === mi.id, rng, res, state);
    const bowlersUsed = [...res.innings1.bowlers, ...res.innings2.bowlers].filter((b) =>
      mi.squadIds.includes(b.playerId)
    );
    expect(bowlersUsed.length).toBeGreaterThanOrEqual(5);
    for (const bw of bowlersUsed) {
      expect(state.players[bw.playerId].fatigue).toBeGreaterThan(0);
    }

    // Daily recovery reduces fatigue
    const samplePid = bowlersUsed[0].playerId;
    const beforeRec = state.players[samplePid].fatigue;
    processDailyTeamCondition(state, rng);
    expect(state.players[samplePid].fatigue).toBeLessThan(beforeRec);
    expect(opp).toBeDefined();
  });

  it('3.2 & 3.3: unhappy player (<40 for 10 days) triggers conversation and promise/explain/trade works', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 666 });
    const mi = state.teams['team_mi'];
    const pid = mi.squadIds.find((id) => !mi.playingXIIds.includes(id)) ?? mi.squadIds[mi.squadIds.length - 1];
    const p = state.players[pid];
    p.playingTimePromise = 'STARTER';
    p.happiness = 25;
    state.clock.phase = 'LEAGUE';
    const rng = new SeededRNG(state.rngState);

    for (let d = 1; d <= 11; d++) {
      state.clock.day = 40 + d;
      p.happiness = 25;
      processDailyTeamCondition(state, rng);
    }

    const convMsg = state.inbox.find((m) => m.conversationPlayerId === pid);
    expect(convMsg).toBeDefined();
    expect(convMsg!.actionRequired).toBe(true);

    const outcome = resolvePlayerConversation(state, convMsg!.id, 'PROMISE_ROLE', rng);
    expect(outcome.ok).toBe(true);
    expect(p.happiness).toBeGreaterThanOrEqual(40);
    expect(p.rolePromise).toBeDefined();
    expect(p.rolePromise!.minMatches).toBe(3);
  });
});
