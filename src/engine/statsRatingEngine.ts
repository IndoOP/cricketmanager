import { SeededRNG } from './rng';
import { Player, PlayerCareerStats } from './types';
import { isBowlerOption, isSpinStyle } from './playerUtils';
import { refreshBattingFromStats } from './battingStats';
import { refreshBowlingFromStats } from './bowlingStats';
import { ALL_RATING_KEYS, ensureRatingLayers, getPlayerAttr, recomputeRatings, setBaseRating } from './ratingLayers';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Generates realistic initial T20 career stats for a player based on their
 * calibrated attributes, role, and age when no external career stats are loaded.
 */
export function deriveCareerStatsFromAttributes(p: Player, rng: SeededRNG): PlayerCareerStats {
  const batOvr =
    p.batting.vsPace * 0.24 +
    p.batting.vsSpin * 0.22 +
    p.batting.power * 0.20 +
    p.batting.timing * 0.20 +
    p.batting.temperament * 0.10 +
    p.batting.running * 0.04;

  const isSpin = isSpinStyle(p.bowlingStyle);
  const bowlOvr = isBowlerOption(p)
    ? isSpin
      ? p.bowling.spin * 0.30 +
        p.bowling.accuracy * 0.28 +
        p.bowling.variations * 0.24 +
        p.bowling.deathSkill * 0.12 +
        p.bowling.speed * 0.06
      : p.bowling.speed * 0.20 +
        p.bowling.swing * 0.16 +
        p.bowling.seam * 0.16 +
        p.bowling.accuracy * 0.24 +
        p.bowling.variations * 0.10 +
        p.bowling.deathSkill * 0.14
    : 20;

  const experienceFactor = clamp((p.age - 18) * 10 + (p.isUncapped ? 0 : 40), 12, 240);
  const matches = Math.max(8, Math.round(experienceFactor * rng.float(0.75, 1.15)));

  const isPureBowler = p.role === 'PACE_BOWLER' || p.role === 'SPIN_BOWLER';
  const isAllRounder = p.role === 'ALL_ROUNDER_PACE' || p.role === 'ALL_ROUNDER_SPIN';

  // Batting career stats
  const batInningsRate = isPureBowler ? 0.25 : isAllRounder ? 0.78 : 0.92;
  const innings = Math.max(isPureBowler ? 2 : 6, Math.round(matches * batInningsRate));
  const notOutRate = isPureBowler ? 0.42 : p.role === 'FINISHER' || isAllRounder ? 0.24 : 0.13;
  const notOuts = Math.min(innings - 1, Math.round(innings * notOutRate));
  const dismissals = Math.max(1, innings - notOuts);

  const targetAvg = isPureBowler
    ? 5 + Math.max(0, (batOvr - 40) * 0.35)
    : 14 + Math.max(0, (batOvr - 45) * 0.56);
  const targetSR = isPureBowler
    ? 105 + Math.max(0, (batOvr - 35) * 0.65)
    : 112 + Math.max(0, (p.batting.power * 0.55 + p.batting.timing * 0.45 - 45) * 1.15);

  const runs = Math.max(innings * 2, Math.round(dismissals * targetAvg));
  // balls = runs / SR * 100. (This was clamped to >= runs, which silently capped every strike rate at 100.)
  const balls = Math.max(Math.ceil(runs / 3), Math.round((runs / Math.max(80, targetSR)) * 100));
  const sixes = Math.round(runs * (0.025 + Math.max(0, (p.batting.power - 50) * 0.0005)));
  const fours = Math.round(runs * (0.082 + Math.max(0, (p.batting.timing - 50) * 0.0003)));
  const hundreds = targetAvg >= 30 && !isPureBowler ? Math.floor((innings * Math.max(0, batOvr - 72)) / 650) : 0;
  const fifties = isPureBowler ? 0 : Math.max(0, Math.round((innings * Math.max(0.03, (batOvr - 52) * 0.0055))));
  const highScore = isPureBowler
    ? clamp(12 + (batOvr - 35) * 0.5, 10, 42)
    : hundreds > 0
    ? clamp(100 + (batOvr - 70) * 0.9, 100, 124)
    : clamp(32 + (batOvr - 45) * 1.45, 25, 98);

  // Bowling career stats
  let ballsBowled = 0;
  let runsConceded = 0;
  let wickets = 0;
  let maidens = 0;
  let bestBowlingWickets = 0;
  let bestBowlingRuns = 999;
  let fourWickets = 0;
  let fiveWickets = 0;
  let bowlingInnings = 0;

  if (isBowlerOption(p)) {
    const bowlInningsRate = isPureBowler ? 0.95 : 0.72;
    bowlingInnings = Math.max(3, Math.round(matches * bowlInningsRate));
    const avgOversPerInn = isPureBowler ? 3.5 : 2.5;
    ballsBowled = Math.max(18, Math.round(bowlingInnings * avgOversPerInn * 6));

    const targetEcon = clamp(10.2 - (p.bowling.accuracy - 45) * 0.068, 6.4, 10.4);
    const targetBowlSR = clamp(28.5 - (bowlOvr - 45) * 0.28, 13.8, 32.0);
    runsConceded = Math.round((ballsBowled / 6) * targetEcon);
    wickets = Math.max(1, Math.round(ballsBowled / targetBowlSR));
    maidens = Math.max(0, Math.round((bowlingInnings * Math.max(0, p.bowling.accuracy - 65)) / 400));
    fourWickets = wickets >= 40 ? Math.floor((wickets * Math.max(0, bowlOvr - 68)) / 500) : 0;
    fiveWickets = wickets >= 80 && bowlOvr >= 80 ? Math.floor((wickets * Math.max(0, bowlOvr - 78)) / 700) : 0;
    bestBowlingWickets = fiveWickets > 0 ? 5 : fourWickets > 0 ? 4 : Math.min(3, wickets);
    bestBowlingRuns = clamp(34 - (bowlOvr - 60) * 0.35, 13, 38);
  }

  const catches = Math.max(0, Math.round(matches * (0.28 + (p.fielding.catching - 50) * 0.004)));
  const stumpings = p.role === 'WICKETKEEPER' ? Math.max(0, Math.round(matches * 0.11)) : 0;
  const runOuts = Math.max(0, Math.round(matches * 0.055));

  return {
    matches,
    innings,
    runs,
    balls,
    fours,
    sixes,
    highScore,
    notOuts,
    fifties,
    hundreds,
    oversBowled: Number((ballsBowled / 6).toFixed(1)),
    ballsBowled,
    runsConceded,
    wickets,
    maidens,
    bestBowlingWickets,
    bestBowlingRuns,
    fourWickets,
    fiveWickets,
    bowlingInnings,
    catches,
    stumpings,
    runOuts,
    mvpPoints: Math.round(runs * 0.5 + wickets * 14),
    seasons: Math.max(1, Math.round(matches / 14)),
    titles: 0,
    momAwards: Math.max(0, Math.round(matches * 0.05)),
  };
}

/**
 * Overhauls a player's in-match ratings directly from their T20 careerStats
 * using sample-size Bayesian shrinkage so stats drive match performance.
 */
export function syncPlayerRatingsFromCareerStats(p: Player): void {
  ensureRatingLayers(p);
  const base = p.baseRatings!;

  // Players with real pace/spin splits are fully stat-driven for batting (see battingStats.ts).
  if (p.battingProfile) {
    refreshBattingFromStats(p);
  } else {
    const cs = p.careerStats;
    if (!cs || cs.matches <= 0) {
      if (p.bowlingProfile) refreshBowlingFromStats(p);
      return;
    }

    const isPureBowler = p.role === 'PACE_BOWLER' || p.role === 'SPIN_BOWLER';
    const isAllRounder = p.role === 'ALL_ROUNDER_PACE' || p.role === 'ALL_ROUNDER_SPIN';

    // --- 1. Batting Ratings from Career Stats ---
    if (cs.innings > 0 && cs.balls > 0) {
      const dismissals = Math.max(1, cs.innings - cs.notOuts);
      const rawAvg = cs.runs / dismissals;
      const rawSR = (cs.runs / cs.balls) * 100;
      const milestoneRate = (cs.hundreds * 2 + cs.fifties) / cs.innings;
      const boundaryRate = (cs.fours * 4 + cs.sixes * 6) / Math.max(1, cs.runs);

      const priorAvg = isPureBowler ? 8 : isAllRounder ? 20 : 23;
      const priorSR = isPureBowler ? 112 : 124;
      const sampleWeight = Math.min(1, cs.innings / 22);

      const effAvg = priorAvg * (1 - sampleWeight) + rawAvg * sampleWeight;
      const effSR = priorSR * (1 - sampleWeight) + rawSR * sampleWeight;

      // Map effAvg (10..40) -> 38..85 and effSR (110..165) -> 62..92
      const avgScore = 38 + (effAvg - 10) * 1.55;
      const srScore = 62 + (effSR - 110) * 0.55;
      const milestoneBonus = Math.min(6, milestoneRate * 18) * sampleWeight;
      const boundaryBonus = Math.min(5, Math.max(0, (boundaryRate - 0.52) * 22)) * sampleWeight;

      const coreBat = avgScore * 0.54 + srScore * 0.46 + milestoneBonus * 0.35;

      // Preserve subtle vsPace vs vsSpin specialization ratio from baseRatings
      const paceBias = (base['batting.vsPace'] ?? p.batting.vsPace) - (base['batting.vsSpin'] ?? p.batting.vsSpin);
      const clampedBias = Math.max(-6, Math.min(6, paceBias));

      setBaseRating(p, 'batting.vsPace', clamp(coreBat + clampedBias * 0.5, 22, 88));
      setBaseRating(p, 'batting.vsSpin', clamp(coreBat - clampedBias * 0.5, 22, 88));
      setBaseRating(p, 'batting.timing', clamp(avgScore * 0.48 + srScore * 0.52 + milestoneBonus * 0.35, 22, 88));
      setBaseRating(p, 'batting.power', clamp(srScore * 0.72 + avgScore * 0.28 + boundaryBonus, 20, 88));
      setBaseRating(p, 'batting.temperament', clamp(avgScore * 0.80 + milestoneBonus * 1.1 + (isPureBowler ? 0 : 8), 25, 88));
    }

    // --- 2. Bowling Ratings ---
    if (p.bowlingProfile) {
      refreshBowlingFromStats(p);
    } else if (isBowlerOption(p) && cs.ballsBowled >= 12) {
      const overs = cs.ballsBowled / 6;
      const rawEcon = cs.runsConceded / Math.max(1, overs);
      const rawSR = cs.ballsBowled / Math.max(1, cs.wickets);
      const rawBowlAvg = cs.runsConceded / Math.max(1, cs.wickets);
      const haulBonus = Math.min(6, ((cs.fourWickets ?? 0) * 1.5 + (cs.fiveWickets ?? 0) * 3) / Math.max(1, overs / 60));

      const priorEcon = isPureBowler ? 8.6 : 9.1;
      const priorSR = isPureBowler ? 23.0 : 25.5;
      const priorBowlAvg = isPureBowler ? 33.0 : 38.0;
      const bowlWeight = Math.min(1, overs / 45);

      const effEcon = priorEcon * (1 - bowlWeight) + rawEcon * bowlWeight;
      const effSR = priorSR * (1 - bowlWeight) + rawSR * bowlWeight;
      const effBowlAvg = priorBowlAvg * (1 - bowlWeight) + rawBowlAvg * bowlWeight;

      // Lower economy (6.5..9.5) -> higher accuracy (85..42)
      const econScore = 85 - (effEcon - 6.5) * 14.0;
      // Lower SR (14..28) -> higher wicket-taking (92..58)
      const srScore = 92 - (effSR - 14.0) * 2.4;
      // Lower BowlAvg (16..40) -> higher overall bowling (90..54)
      const avgScore = 90 - (effBowlAvg - 16.0) * 1.5;

      const coreBowl = econScore * 0.36 + srScore * 0.34 + avgScore * 0.30 + haulBonus;

      setBaseRating(p, 'bowling.accuracy', clamp(econScore * 0.72 + avgScore * 0.28, 35, 88));
      setBaseRating(p, 'bowling.variations', clamp(coreBowl * 0.96 + haulBonus * 0.5, 35, 88));
      setBaseRating(p, 'bowling.deathSkill', clamp(econScore * 0.55 + srScore * 0.45, 35, 88));

      if (isSpinStyle(p.bowlingStyle)) {
        setBaseRating(p, 'bowling.spin', clamp(srScore * 0.52 + avgScore * 0.48 + haulBonus * 0.4, 38, 88));
      } else {
        setBaseRating(p, 'bowling.speed', clamp(srScore * 0.50 + avgScore * 0.50 + haulBonus * 0.3, 40, 88));
        setBaseRating(p, 'bowling.swing', clamp(coreBowl * 0.95, 35, 88));
        setBaseRating(p, 'bowling.seam', clamp(coreBowl * 0.95, 35, 88));
      }
    }

    // --- 3. Fielding & Mental Ratings from Career Stats ---
    const catchesPerMatch = cs.catches / cs.matches;
    setBaseRating(p, 'fielding.catching', clamp(52 + catchesPerMatch * 65, 45, 90));
    if (p.role === 'WICKETKEEPER') {
      const stPerMatch = cs.stumpings / cs.matches;
      setBaseRating(p, 'fielding.wicketkeeping', clamp(65 + stPerMatch * 120 + catchesPerMatch * 25, 60, 91));
    }

    const expBonus = Math.min(12, (cs.matches / 200) * 12);
    const batSkill = ((base['batting.vsPace'] ?? p.batting.vsPace) + (base['batting.timing'] ?? p.batting.timing)) / 2;
    const bowlSkill = isBowlerOption(p)
      ? ((base['bowling.accuracy'] ?? p.bowling.accuracy) + (base['bowling.deathSkill'] ?? p.bowling.deathSkill)) / 2
      : 25;
    const primarySkill = Math.max(batSkill, bowlSkill);

    setBaseRating(p, 'mental.composure', clamp(primarySkill * 0.78 + expBonus + 6, 42, 90));
    setBaseRating(p, 'mental.consistency', clamp(primarySkill * 0.76 + expBonus + 5, 40, 90));
    setBaseRating(p, 'mental.bigMatch', clamp(primarySkill * 0.75 + expBonus + 6, 40, 90));
  }

  if (p.bowlingProfile) {
    refreshBowlingFromStats(p);
  }

  recomputeRatings(p);
}

/**
 * Makes the player's CURRENT visible ratings permanent across post-match stat refreshes.
 *
 * Every match re-derives `baseRatings` from stats (see syncPlayerRatingsFromCareerStats). If the
 * visible ratings came from a hand-calibrated database/editor, the first refresh would silently
 * replace them with the stat-derived numbers (ratings "drop after one match", edits vanish).
 * Here we run that same refresh once, then store the gap between the database values and the
 * stat-derived base as `mods`, so base + mods == database values now AND after every later refresh.
 */
export function anchorRatingsToCurrent(p: Player): void {
  const target: Record<string, number> = {};
  for (const key of ALL_RATING_KEYS) target[key] = getPlayerAttr(p, key);

  p.baseRatings = undefined;
  p.mods = undefined;
  ensureRatingLayers(p); // base := visible values, mods := {}

  // Probe what the first post-match refresh will produce (it needs matches >= 1 to touch fielding/mental).
  const cs = p.careerStats;
  const origMatches = cs.matches;
  if (cs.matches <= 0) cs.matches = 1;
  syncPlayerRatingsFromCareerStats(p);
  cs.matches = origMatches;

  const mods: Record<string, number> = {};
  for (const key of ALL_RATING_KEYS) {
    const diff = Math.round(target[key] - (p.baseRatings![key] ?? target[key]));
    if (diff !== 0) mods[key] = diff;
  }
  p.mods = mods;
  recomputeRatings(p); // visible == target again
}
