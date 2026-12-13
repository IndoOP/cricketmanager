import { describe, it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { getKnownRatings, queueScoutTarget, processDailyScouting } from '../engine/scoutingEngine';
import { getPlayerOverall } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';
import {
  finalizeRetentionsAndStartAuction,
  resolveCurrentAuctionLot,
  respondUserRtmInvoke,
  respondUserRtmMatch,
} from '../engine/auctionEngine';
import { initLiveMatch, stepLiveBall, callStrategicTimeout } from '../engine/matchEngine';
import { signInjuryReplacement } from '../engine/scoutingEngine';
import { evaluateAchievements, computeSeasonAwards, isHallOfFameEligible } from '../engine/legacyEngine';
import { PRESS_CONFERENCE_POOL, pickContextualPressQuestion } from '../engine/pressPool';

describe('Phase 4.1: Scouting fog of war & targeted queue', () => {
  it('across 500 players at 30% knowledge, range midpoint differs from true OVR in most cases', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed: 777 });
    const candidates = Object.values(state.players)
      .filter((p) => !state.teams['team_mi'].squadIds.includes(p.id))
      .slice(0, 500);

    let differentMid = 0;
    let checked = 0;
    for (const p of candidates) {
      p.careerStats.matches = 5; // force < 30 matches so fog applies
      state.scoutReports[p.id] = {
        playerId: p.id,
        knowledgeLevel: 30,
        estimatedOverallMin: 50,
        estimatedOverallMax: 70,
        estimatedPotentialMin: 55,
        estimatedPotentialMax: 75,
        lastUpdatedDay: 1,
        notes: 'Test report',
      };
      const known = getKnownRatings(state, p.id);
      const trueOvr = getPlayerOverall(p);
      expect(known.exact).toBe(false);
      checked++;
      if (known.ovrMid !== trueOvr) differentMid++;
    }
    expect(checked).toBeGreaterThanOrEqual(400);
    expect(differentMid).toBeGreaterThan(checked * 0.6);
  });

  it('targeted scouting advances knowledge +15..30/day', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed: 888 });
    const target = Object.values(state.players).find(
      (p) => !state.teams['team_mi'].squadIds.includes(p.id) && p.careerStats.matches < 30
    )!;
    target.careerStats.matches = 5;
    delete state.scoutReports[target.id];

    const q = queueScoutTarget(state, target.id);
    expect(q.ok).toBe(true);
    processDailyScouting(state, new SeededRNG(state.rngState));
    const report = state.scoutReports[target.id];
    expect(report).toBeDefined();
    expect(report.knowledgeLevel).toBeGreaterThanOrEqual(15);
    expect(report.knowledgeLevel).toBeLessThanOrEqual(30);
  });
});

describe('Phase 4.2: Right-to-Match (RTM)', () => {
  it('previous team is tracked on release and user can invoke and match RTM', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed: 999 });
    const rng = new SeededRNG(state.rngState);
    // Keep 3 MI players so MI has 2 RTMs
    state.auction.retainedByTeam['team_mi'] = state.teams['team_mi'].squadIds.slice(0, 3);
    finalizeRetentionsAndStartAuction(state, rng);

    const miReleased = Object.values(state.players).find(
      (p) => p.previousTeamId === 'team_mi' && state.auction.playerQueue.includes(p.id)
    );
    expect(miReleased).toBeDefined();
    expect(state.auction.rtmRemainingByTeam['team_mi']).toBe(2);

    // Put that player on the block with CSK as highest bidder
    state.auction.currentPlayerId = miReleased!.id;
    state.auction.highestBidderTeamId = 'team_csk';
    state.auction.currentBidCr = 4.0;

    const r = resolveCurrentAuctionLot(state, true);
    expect(r).toBe('AWAITING_RTM');
    expect(state.auction.awaitingRtmTeamId).toBe('team_mi');
    expect(state.auction.rtmStage).toBe('AWAITING_INVOKE');

    const r2 = respondUserRtmInvoke(state, true);
    if (r2 === 'AWAITING_MATCH') {
      respondUserRtmMatch(state, true);
    }

    const sold = state.auction.soldLog.find((s) => s.playerId === miReleased!.id)!;
    expect(sold).toBeDefined();
    expect(sold.teamId).toBe('team_mi');
    expect(sold.viaRtm).toBe(true);
    expect(state.auction.rtmRemainingByTeam['team_mi']).toBe(1);
  });
});

describe('Phase 4.3: Match-day tactics, timeouts & bowler plans', () => {
  it('strategic timeout resets dotStreak, consumes 1 timeout, and returns Analyst advice', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 121 });
    const fix = state.fixtures.find((f) => f.homeTeamId === 'team_mi' || f.awayTeamId === 'team_mi')!;
    const live = initLiveMatch({
      matchId: fix.id,
      seasonNumber: state.clock.seasonNumber,
      stage: fix.stage,
      homeTeam: state.teams[fix.homeTeamId],
      awayTeam: state.teams[fix.awayTeamId],
      venue: state.venues[fix.venueId] ?? Object.values(state.venues)[0],
      players: state.players,
      rng: new SeededRNG(state.rngState),
      venueMatchesPlayed: 0,
    });
    live.innings1.dotStreak = 5;
    const res = callStrategicTimeout(live, 'team_mi', state.teams, state.players);
    expect(res.ok).toBe(true);
    expect(live.innings1.dotStreak).toBe(0);
    expect(live.innings1.timeoutsLeft).toBe(1);
    expect(live.innings1.timeoutOversLeft).toBe(2);
    expect(res.advice.length).toBeGreaterThan(10);

    // Bowler plan & per-batter intent step cleanly without error
    live.innings1.bowlerPlan = 'YORKERS';
    live.batterIntents = { [live.innings1.strikerId]: 'AGGRESSIVE' };
    const stepped = stepLiveBall(live, state.teams, state.players, state.venues[fix.venueId] ?? Object.values(state.venues)[0], 'team_mi');
    expect(stepped.balls.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 4.4, 4.5 & 4.6: Legacy, Awards, Start-at-league, Injury cover & Press Pool', () => {
  it('achievements, awards, and Hall of Fame formula work as specified', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 321 });
    state.teams['team_mi'].titles = 1;
    const unlocked = evaluateAchievements(state);
    expect(unlocked.length).toBeGreaterThanOrEqual(1);
    expect(state.achievements).toContain('FIRST_TITLE');

    const awards = computeSeasonAwards(Object.values(state.players));
    expect(awards).toBeDefined();

    const legend = Object.values(state.players)[0];
    legend.careerStats.runs = 6000;
    expect(isHallOfFameEligible(legend)).toBe(true);
  });

  it('startAtLeague produces 18-25 player squads and injury replacement requires 14+ day injury', () => {
    const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 654 });
    for (const t of Object.values(state.teams)) {
      expect(t.squadIds.length).toBeGreaterThanOrEqual(18);
      expect(t.squadIds.length).toBeLessThanOrEqual(25);
    }

    const mi = state.teams['team_mi'];
    if (mi.squadIds.length >= 25) {
      const rm = mi.squadIds.pop()!;
      state.players[rm].contract.teamId = null;
    }
    mi.finances.purseRemainingCr = Math.max(mi.finances.purseRemainingCr, 5);
    const freeP = state.domesticPoolIds.map((id) => state.players[id]).find((p) => p && !p.isOverseas && p.contract.teamId === null)!;
    const resBlocked = signInjuryReplacement(state, 'team_mi', freeP.id);
    expect(resBlocked.ok).toBe(false);

    // Give a 15-day injury to a squad player
    state.players[state.teams['team_mi'].squadIds[0]].injury = {
      type: 'Lower Back Stress',
      severity: 'SEVERE',
      daysRemaining: 15,
      totalDays: 15,
    };
    const resAllowed = signInjuryReplacement(state, 'team_mi', freeP.id);
    expect(resAllowed.ok).toBe(true);

    expect(PRESS_CONFERENCE_POOL.length).toBeGreaterThanOrEqual(20);
    const q = pickContextualPressQuestion(state, new SeededRNG(state.rngState));
    expect(q.options.length).toBe(3);
  });
});
