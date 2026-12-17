import { describe, expect, it } from 'vitest';
import fullDb from '../../ipl2027_full_database.json';
import { SeededRNG } from '../engine/rng';
import { createInitialDatabase } from '../data/dbLoader';
import { simulateMatch } from '../engine/matchEngine';
import { getStatMatchup, refreshBattingFromStats } from '../engine/battingStats';
import { getStatBowlingMatchup, refreshBowlingFromStats, attachBowlingProfile } from '../engine/bowlingStats';
import { syncPlayerRatingsFromCareerStats } from '../engine/statsRatingEngine';
import { addModifier } from '../engine/ratingLayers';
import { applyGroomingGrowth, offSeasonGrooming } from '../engine/seasonEngine';
import { isBowlerOption, getBowlingRating, getPlayerOverall } from '../engine/playerUtils';

// Everything now comes from the single ipl2027_full_database.json.
const dbPlayers = (fullDb as any).players as any[];
const raw = {
  players: dbPlayers
    .filter((e) => e.battingProfile)
    .map((e) => ({ key: e.key, name: e.name, battingVsPace: e.battingProfile.pace, battingVsSpin: e.battingProfile.spin })),
};
const bowlRaw = {
  players: dbPlayers
    .filter((e) => e.bowlingProfile)
    .map((e) => ({
      key: e.key,
      name: e.name,
      bowlingStats: {
        phaseStats: {
          powerplay: e.bowlingProfile.powerplay,
          middleOvers: e.bowlingProfile.middleOvers,
          deathOvers: e.bowlingProfile.deathOvers,
        },
      },
    })),
};

function corr(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, x) => s + x, 0) / n;
  const mb = b.reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}

describe('Stats-driven batting ratings & engine', () => {
  const db = createInitialDatabase(new SeededRNG(123), 'team_mi');
  const byName = new Map(Object.values(db.players).map((p) => [p.name, p]));

  it('attaches real pace/spin splits to every player in the stats file', () => {
    let attached = 0;
    for (const r of raw.players) {
      const p = byName.get(r.name);
      expect(p, r.name).toBeDefined();
      expect(p!.battingProfile?.pace.ballsFaced).toBe(r.battingVsPace.ballsFaced);
      expect(p!.battingProfile?.spin.dismissals).toBe(r.battingVsSpin.dismissals);
      attached++;
    }
    expect(attached).toBe(raw.players.length);
  });

  it('derives ratings from stats: better real numbers => higher rating', () => {
    const rows = raw.players
      .filter((r) => r.battingVsPace.ballsFaced >= 400)
      .map((r) => ({
        rating: byName.get(r.name)!.batting.vsPace,
        impact: 0.5 * (r.battingVsPace.runs / Math.max(1, r.battingVsPace.dismissals)) / 25.4 +
          0.5 * (r.battingVsPace.runs / r.battingVsPace.ballsFaced) * 100 / 137.8,
      }));
    expect(corr(rows.map((x) => x.rating), rows.map((x) => x.impact))).toBeGreaterThan(0.8); // curated file ratings track real stats, not identically
  });

  it('shrinks small samples toward the role prior (a 20-ball cameo cannot make a superstar)', () => {
    const p = Object.values(db.players).find((x) => x.battingProfile && x.role === 'PACE_BOWLER')!;
    const bp = p.battingProfile!;
    bp.pace = { ...bp.pace, ballsFaced: 12, runs: 40, dismissals: 0, fours: 4, sixes: 3, dotBalls: 2 };
    refreshBattingFromStats(p);
    const m = getStatMatchup(p, false)!;
    expect(m.sixRel).toBeLessThan(1.6);
    expect(p.batting.vsPace).toBeLessThan(70);
  });

  it('keeps pace-vs-spin specialisation in the engine matchup', () => {
    let checked = 0, agree = 0;
    for (const r of raw.players) {
      const pace = r.battingVsPace, spin = r.battingVsSpin;
      if (pace.ballsFaced < 350 || spin.ballsFaced < 350) continue;
      const p = byName.get(r.name)!;
      const wPace = pace.dismissals / pace.ballsFaced, wSpin = spin.dismissals / spin.ballsFaced;
      if (Math.abs(wPace - wSpin) / Math.max(wPace, wSpin) < 0.12) continue;
      const mp = getStatMatchup(p, false)!, ms = getStatMatchup(p, true)!;
      // Curated database ratings add a per-player offset on top of the stats, so require the
      // real-stat specialisation to win for the large majority rather than for every player.
      if ((mp.wicketRel > ms.wicketRel) === (wPace > wSpin)) agree++;
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
    expect(agree / checked).toBeGreaterThan(0.8);
  });

  it('simulated batters reproduce their real strike rate and average', () => {
    const rng = new SeededRNG(2027);
    const teamIds = Object.keys(db.teams);
    const venueIds = Object.keys(db.venues);
    const agg = new Map<string, { runs: number; balls: number; outs: number }>();
    for (let i = 0; i < 1500; i++) {
      const res = simulateMatch({
        matchId: `s${i}`, seasonNumber: 1, stage: 'LEAGUE',
        homeTeam: db.teams[teamIds[i % 10]], awayTeam: db.teams[teamIds[(i + 3) % 10]],
        venue: db.venues[venueIds[i % venueIds.length]], players: db.players, rng,
      });
      for (const inn of [res.innings1, res.innings2]) {
        for (const b of inn.batters) {
          const a = agg.get(b.playerId) ?? { runs: 0, balls: 0, outs: 0 };
          a.runs += b.runs; a.balls += b.balls; if (b.isOut) a.outs++;
          agg.set(b.playerId, a);
        }
      }
    }
    const simSR: number[] = [], realSR: number[] = [], simAvg: number[] = [], realAvg: number[] = [];
    for (const r of raw.players) {
      const p = byName.get(r.name)!;
      const a = agg.get(p.id);
      const rb = r.battingVsPace.ballsFaced + r.battingVsSpin.ballsFaced;
      if (!a || a.balls < 400 || rb < 600 || a.outs < 15) continue;
      const rr = r.battingVsPace.runs + r.battingVsSpin.runs;
      const rd = r.battingVsPace.dismissals + r.battingVsSpin.dismissals;
      simSR.push((a.runs / a.balls) * 100); realSR.push((rr / rb) * 100);
      simAvg.push(a.runs / a.outs); realAvg.push(rr / Math.max(1, rd));
    }
    console.log(`[Sim vs real] n=${simSR.length} corr SR=${corr(simSR, realSR).toFixed(2)} corr Avg=${corr(simAvg, realAvg).toFixed(2)}`);
    expect(simSR.length).toBeGreaterThan(40);
    expect(corr(simSR, realSR)).toBeGreaterThan(0.5);
    expect(corr(simAvg, realAvg)).toBeGreaterThan(0.5);
  }, 60000);

  it('learns from games played and preserves training offsets', () => {
    const p = Object.values(db.players).find((x) => x.battingProfile && x.role === 'OPENER')!;
    const before = p.batting.power;
    const offsetBefore = p.batting.power - p.battingProfile!.base.power; // database calibration offset
    addModifier(p, 'batting.power', 4); // simulated training gain
    p.battingProfile!.live.pace = { runs: 0, balls: 200, dismissals: 10, fours: 0, sixes: 0, dots: 120 };
    syncPlayerRatingsFromCareerStats(p);
    expect(p.batting.power).toBeLessThan(before + 4); // poor live form drags the derived base down
    expect(p.batting.power - p.battingProfile!.base.power).toBe(offsetBefore + 4); // calibration + training offset kept
  });

  describe('Stats-driven bowling ratings & engine', () => {
    const bowlByName = new Map(Object.values(db.players).map((p) => [p.name, p]));

    it('attaches real bowling phase splits to bowlers in the stats file', () => {
      let attached = 0;
      for (const r of bowlRaw.players) {
        const p = bowlByName.get(r.name);
        if (!p || !isBowlerOption(p)) continue;
        const rawEntry = bowlRaw.players.find((x) => x.name === r.name);
        if (!rawEntry) continue;
        expect(p.bowlingProfile?.powerplay.balls).toBe(rawEntry.bowlingStats.phaseStats.powerplay.balls);
        expect(p.bowlingProfile?.deathOvers.wickets).toBe(rawEntry.bowlingStats.phaseStats.deathOvers.wickets);
        expect(p.statBowlingMatchup).toBeDefined();
        attached++;
      }
      expect(attached).toBeGreaterThan(50);
    });

    it('derives bowling ratings from stats: better economy/wickets => higher rating', () => {
      const rows: { rating: number; impact: number }[] = [];
      for (const r of bowlRaw.players) {
        const p = bowlByName.get(r.name);
        if (!p || !p.bowlingProfile) continue;
        const pp = (r as any).bowlingStats.phaseStats.powerplay;
        const mid = (r as any).bowlingStats.phaseStats.middleOvers;
        const dec = (r as any).bowlingStats.phaseStats.deathOvers;
        const totalBalls = pp.balls + mid.balls + dec.balls;
        if (totalBalls < 200) continue;
        const totalWkts = pp.wickets + mid.wickets + dec.wickets;
        const totalRuns = pp.runsConceded + mid.runsConceded + dec.runsConceded;
        const econ = totalBalls > 0 ? (totalRuns / totalBalls) * 6 : 12;
        const sr = totalWkts > 0 ? totalBalls / totalWkts : 50;
        const impact = (30 - econ) * 2 + (40 - sr) * 0.8;
        rows.push({ rating: getBowlingRating(p), impact });
      }
      expect(rows.length).toBeGreaterThan(20);
      expect(corr(rows.map((x) => x.rating), rows.map((x) => x.impact))).toBeGreaterThan(0.6);
    });

    it('engine matchup reflects bowler phase stats (death specialist concedes less in death)', () => {
      let checked = 0;
      for (const r of bowlRaw.players) {
        const p = bowlByName.get(r.name);
        if (!p || !p.bowlingProfile) continue;
        const dec = (r as any).bowlingStats.phaseStats.deathOvers;
        const mid = (r as any).bowlingStats.phaseStats.middleOvers;
        if (dec.balls < 100 || mid.balls < 100) continue;
        const mp = getStatBowlingMatchup(p, 'deathOvers')!;
        const mm = getStatBowlingMatchup(p, 'middleOvers')!;
        expect(mp.economyRel).toBeGreaterThan(0);
        expect(mm.economyRel).toBeGreaterThan(0);
        // economyRel is phase-normalized; death specialists should have lower death economyRel
        const decEcon = (dec.runsConceded / dec.balls) * 6;
        const midEcon = (mid.runsConceded / mid.balls) * 6;
        if (Math.abs(decEcon - midEcon) > 2.0) {
          const decRelAdj = decEcon / 10.95;
          const midRelAdj = midEcon / 8.55;
          // Allow tolerance for shrinkage/clamping
          expect(mp.economyRel < mm.economyRel + 0.1).toBe(decRelAdj < midRelAdj + 0.1);
        }
        checked++;
      }
      expect(checked).toBeGreaterThan(5);
    });

    it('preserves training offsets when refreshing bowling from stats', () => {
      const p = Object.values(db.players).find((x) => x.bowlingProfile && x.role === 'PACE_BOWLER')!;
      const before = p.bowling.deathSkill;
      const offsetBefore = p.bowling.deathSkill - p.bowlingProfile!.base.deathSkill;
      addModifier(p, 'bowling.deathSkill', 5); // simulated training gain
      p.bowlingProfile!.live.deathOvers = { balls: 120, runsConceded: 180, wickets: 2, dots: 50, foursConceded: 6, sixesConceded: 4, wides: 2, noBalls: 0 };
      refreshBowlingFromStats(p);
      expect(p.bowling.deathSkill - p.bowlingProfile!.base.deathSkill).toBe(offsetBefore + 5);
    });
  });

  describe('Grooming mechanism', () => {
    it('initializes grooming state for uncapped players', () => {
      const uncapped = Object.values(db.players).filter((p) => p.isUncapped);
      const withGrooming = uncapped.filter((p) => p.grooming !== undefined);
      expect(withGrooming.length).toBeGreaterThan(0);
      for (const p of withGrooming) {
        expect(p.grooming!.stage).toBeOneOf(['PROSPECT', 'DEVELOPING', 'BREAKOUT', 'STAR']);
        expect(p.grooming!.potentialRealized).toBeGreaterThanOrEqual(0);
        expect(p.grooming!.potentialRealized).toBeLessThanOrEqual(100);
      }
    });

    it('applies post-match grooming growth for good performances', () => {
      const p = Object.values(db.players).find((x) => x.isUncapped && x.grooming) as any;
      if (!p) return; // no uncapped player in this DB seed
      const beforeOvr = getPlayerOverall(p);
      const matchedIds = new Set<string>([p.id]);
      // Fake a strong match result
      const fakeResult = {
        innings1: {
          batters: [{ playerId: p.id, runs: 45, balls: 30, fours: 4, sixes: 2, isOut: false }],
          bowlers: [],
        } as any,
        innings2: { batters: [], bowlers: [] } as any,
      };
      applyGroomingGrowth(db as any, fakeResult as any, matchedIds);
      expect(getPlayerOverall(p)).toBeGreaterThanOrEqual(beforeOvr);
      expect(p.grooming!.potentialRealized).toBeGreaterThan(0);
    });

    it('promotes grooming stage based on OVR and seasons tracked', () => {
      const p = Object.values(db.players).find((x) => x.grooming && x.grooming.stage === 'PROSPECT') as any;
      if (!p) return;
      p.grooming.seasonsTracked = 2;
      p.grooming.stage = 'DEVELOPING';
      // Artificially boost OVR above promotion threshold (>= 75)
      p.batting.vsPace = 85;
      p.batting.vsSpin = 85;
      p.batting.power = 80;
      p.batting.timing = 80;
      p.batting.temperament = 75;
      p.batting.running = 75;
      p.bowling.speed = 85;
      p.bowling.swing = 80;
      p.bowling.seam = 80;
      p.bowling.spin = 80;
      p.bowling.accuracy = 80;
      p.bowling.variations = 75;
      p.bowling.deathSkill = 75;
      p.mental.composure = 75;
      p.mental.consistency = 75;
      p.mental.bigMatch = 75;
      p.fielding.catching = 75;
      p.fielding.ground = 75;
      p.fielding.throwing = 75;
      offSeasonGrooming(db as any);
      expect(p.grooming.stage).toBe('BREAKOUT');
    });

    it('marks ceiling reached when OVR equals potential', () => {
      const p = Object.values(db.players).find((x) => x.grooming && x.grooming.stage === 'PROSPECT') as any;
      if (!p) return;
      p.hidden.potential = 60;
      p.batting.vsPace = 60;
      p.batting.vsSpin = 60;
      p.batting.power = 60;
      p.batting.timing = 60;
      p.batting.temperament = 60;
      p.batting.running = 60;
      offSeasonGrooming(db as any);
      expect(p.grooming!.ceilingReached).toBe(true);
    });
  });
});
