import { describe, it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { needsSimulatedCareer, simulateCareerForPlayer } from '../engine/simulatedCareer';
import { syncPlayerRatingsFromCareerStats } from '../engine/statsRatingEngine';
import { computeStatMatchup } from '../engine/battingStats';
import { ALL_RATING_KEYS, getPlayerAttr } from '../engine/ratingLayers';
import { createEmptySeasonStats, getPlayerOverall } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';
import type { Player } from '../engine/types';

/** Mimics what the editor creates: ratings only, no history, no layers. */
function blank(from: Player, id: string, tweak: (p: Player) => void): Player {
  const p = structuredClone(from);
  p.id = id; p.name = id; p.age = 27; p.isUncapped = false;
  p.careerStats = { ...createEmptySeasonStats(), seasons: 0, titles: 0, momAwards: 0 } as Player['careerStats'];
  p.seasonStats = createEmptySeasonStats();
  p.seasonHistory = [];
  delete p.battingProfile; delete p.bowlingProfile; delete p.baseRatings; delete p.mods; delete p.statMatchup; delete p.statBowlingMatchup;
  p.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };
  tweak(p);
  return p;
}

const setBat = (p: Player, v: number) => { for (const k of Object.keys(p.batting) as (keyof Player['batting'])[]) p.batting[k] = v; };
const setBowl = (p: Player, v: number) => { for (const k of Object.keys(p.bowling) as (keyof Player['bowling'])[]) p.bowling[k] = v; };

describe('simulated stats for newly created players', () => {
  const game = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed: 8 } as any);
  const batterTemplate = Object.values(game.players).find((p) => p.role === 'MIDDLE_ORDER')!;
  const allRounder = Object.values(game.players).find((p) => p.role === 'ALL_ROUNDER_PACE')!;

  it('builds believable stats that follow the ratings', () => {
    const star = blank(batterTemplate, 'star', (p) => setBat(p, 86));
    const weak = blank(batterTemplate, 'weak', (p) => setBat(p, 52));
    expect(needsSimulatedCareer(star)).toBe(true);
    simulateCareerForPlayer(star, new SeededRNG(1));
    simulateCareerForPlayer(weak, new SeededRNG(1));
    expect(needsSimulatedCareer(star)).toBe(false);
    const avg = (p: Player) => p.careerStats.runs / Math.max(1, p.careerStats.innings - p.careerStats.notOuts);
    const sr = (p: Player) => (p.careerStats.runs / p.careerStats.balls) * 100;
    expect(avg(star)).toBeGreaterThan(avg(weak) + 8);
    expect(sr(star)).toBeGreaterThan(sr(weak));
    expect(avg(star)).toBeLessThan(60);
    expect(sr(star)).toBeGreaterThan(120);
    expect(sr(star)).toBeLessThan(190);
    // the splits sum to the career totals and give the engine a usable matchup
    const bp = star.battingProfile!;
    expect(bp.pace.runs + bp.spin.runs).toBe(star.careerStats.runs);
    expect(bp.pace.ballsFaced + bp.spin.ballsFaced).toBe(star.careerStats.balls);
    expect(computeStatMatchup(star)).toBeTruthy();
  });

  it('bowlers get phase splits that add up and follow accuracy', () => {
    const tight = blank(allRounder, 'tight', (p) => { setBowl(p, 84); p.bowling.deathSkill = 88; });
    const loose = blank(allRounder, 'loose', (p) => setBowl(p, 48));
    simulateCareerForPlayer(tight, new SeededRNG(2));
    simulateCareerForPlayer(loose, new SeededRNG(2));
    const bp = tight.bowlingProfile!;
    const balls = bp.powerplay.balls + bp.middleOvers.balls + bp.deathOvers.balls;
    expect(Math.abs(balls - tight.careerStats.ballsBowled)).toBeLessThanOrEqual(2);
    const econ = (p: Player) => p.careerStats.runsConceded / (p.careerStats.ballsBowled / 6);
    expect(econ(tight)).toBeLessThan(econ(loose));
    expect(tight.careerStats.wickets).toBeGreaterThan(loose.careerStats.wickets);
  });

  it('ratings stay exactly as entered, and do not fall after a few matches', () => {
    for (const [id, p0] of [
      ['a', blank(batterTemplate, 'a', (p) => setBat(p, 80))],
      ['b', blank(allRounder, 'b', (p) => { setBat(p, 70); setBowl(p, 75); p.mental.composure = 90; p.fielding.catching = 85; })],
    ] as const) {
      const p = p0;
      const entered: Record<string, number> = {};
      simulateCareerForPlayer(p, new SeededRNG(3));
      for (const k of ALL_RATING_KEYS) entered[k] = getPlayerAttr(p, k);
      // visible ratings after simulation == what was entered (anchoring)
      const ovr0 = getPlayerOverall(p);
      for (let m = 0; m < 3; m++) {
        p.careerStats.matches++;
        // a quiet match: a few balls faced / bowled, as the live accrual would record
        if (p.battingProfile) { p.battingProfile.live.pace.balls += 12; p.battingProfile.live.pace.runs += 14; p.battingProfile.live.spin.balls += 6; p.battingProfile.live.spin.runs += 6; }
        syncPlayerRatingsFromCareerStats(p);
      }
      const drift = Math.max(...ALL_RATING_KEYS.map((k) => Math.abs(getPlayerAttr(p, k) - entered[k])));
      expect(drift, id).toBeLessThanOrEqual(2);
      expect(Math.abs(getPlayerOverall(p) - ovr0), id).toBeLessThanOrEqual(1);
    }
  });
});
