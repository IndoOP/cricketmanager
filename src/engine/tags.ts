import { BowlPhase, PitchType, Player, PlayerTag, TagId } from './types';

export interface TagDefinition {
  id: TagId;
  name: string;
  shortLabel: string;
  description: string;
  isNegative: boolean;
  category: 'BATTING' | 'BOWLING' | 'MENTAL' | 'PHYSICAL';
}

export const TAG_REGISTRY: Record<TagId, TagDefinition> = {
  BIG_MATCH: {
    id: 'BIG_MATCH',
    name: 'Big Match Player',
    shortLabel: 'Big Match',
    description: 'Raises output and lowers dismissal variance in playoffs and high-stakes chases.',
    isNegative: false,
    category: 'MENTAL',
  },
  SPIN_SMASHER: {
    id: 'SPIN_SMASHER',
    name: 'Spin Smasher',
    shortLabel: 'Spin Smash',
    description: 'Attacks spin with higher boundary and rotation rates, especially on turning pitches.',
    isNegative: false,
    category: 'BATTING',
  },
  PACE_BASHER: {
    id: 'PACE_BASHER',
    name: 'Pace Basher',
    shortLabel: 'Pace Bash',
    description: 'Punishes pace bowling with elevated boundary and strike-rotation rates.',
    isNegative: false,
    category: 'BATTING',
  },
  PP_PRO_BAT: {
    id: 'PP_PRO_BAT',
    name: 'Powerplay Enforcer',
    shortLabel: 'PP Bat',
    description: 'Scores faster and protects wicket better during overs 1–6.',
    isNegative: false,
    category: 'BATTING',
  },
  PP_PRO_BOWL: {
    id: 'PP_PRO_BOWL',
    name: 'Powerplay Specialist',
    shortLabel: 'PP Bowl',
    description: 'Generates extra new-ball wicket threat and restricts boundaries in overs 1–6.',
    isNegative: false,
    category: 'BOWLING',
  },
  DEATH_PRO_BAT: {
    id: 'DEATH_PRO_BAT',
    name: 'Death Hitter',
    shortLabel: 'Death Bat',
    description: 'Excels in overs 16–20 with higher boundary and six-hitting output.',
    isNegative: false,
    category: 'BATTING',
  },
  DEATH_PRO_BOWL: {
    id: 'DEATH_PRO_BOWL',
    name: 'Death Specialist',
    shortLabel: 'Death Bowl',
    description: 'Improves yorker execution and curbs death-over boundaries.',
    isNegative: false,
    category: 'BOWLING',
  },
  ANCHOR: {
    id: 'ANCHOR',
    name: 'Anchor',
    shortLabel: 'Anchor',
    description: 'Reduces dismissal risk and keeps singles flowing through the middle overs.',
    isNegative: false,
    category: 'BATTING',
  },
  FINISHER: {
    id: 'FINISHER',
    name: 'Finisher',
    shortLabel: 'Finisher',
    description: 'Delivers explosive boundaries in the closing overs.',
    isNegative: false,
    category: 'BATTING',
  },
  CHASER: {
    id: 'CHASER',
    name: 'Master Chaser',
    shortLabel: 'Chaser',
    description: 'Thrives in 2nd-innings chases with calmer shot selection and cleaner hitting.',
    isNegative: false,
    category: 'MENTAL',
  },
  CLUTCH: {
    id: 'CLUTCH',
    name: 'Clutch',
    shortLabel: 'Clutch',
    description: 'Steps up under high required-rate pressure and tight finishes.',
    isNegative: false,
    category: 'MENTAL',
  },
  STRUGGLES_VS_SPIN: {
    id: 'STRUGGLES_VS_SPIN',
    name: 'Struggles vs Spin',
    shortLabel: 'vs Spin -',
    description: 'Faces higher dismissal risk and fewer boundaries against spin bowlers.',
    isNegative: true,
    category: 'BATTING',
  },
  STRUGGLES_VS_PACE: {
    id: 'STRUGGLES_VS_PACE',
    name: 'Struggles vs Pace',
    shortLabel: 'vs Pace -',
    description: 'Faces higher dismissal risk and fewer boundaries against pace bowlers.',
    isNegative: true,
    category: 'BATTING',
  },
  CHOKER: {
    id: 'CHOKER',
    name: 'Choker',
    shortLabel: 'Choker',
    description: 'Underperforms under playoff or tight-chase pressure.',
    isNegative: true,
    category: 'MENTAL',
  },
  INJURY_PRONE: {
    id: 'INJURY_PRONE',
    name: 'Injury-Prone',
    shortLabel: 'Fragile',
    description: 'Higher susceptibility to soft-tissue and workload injuries.',
    isNegative: true,
    category: 'PHYSICAL',
  },
};

export const ALL_TAG_IDS = Object.keys(TAG_REGISTRY) as TagId[];

/**
 * Single centralized config for all tag & mental.bigMatch multipliers in ballModel.ts.
 * Multipliers are kept small and bounded so league calibration remains intact.
 */
export const TAG_ENGINE_CONFIG = {
  bigMatchAttrWeight: 0.0018, // (mental.bigMatch - 65) * weight in playoffs/tight chases
  spinSmasher: { boundaryPerLevel: 0.035, rotPerLevel: 0.025, turningPitchBonus: 0.025 },
  paceBasher: { boundaryPerLevel: 0.035, rotPerLevel: 0.025 },
  ppProBat: { boundaryPerLevel: 0.03, wkReducePerLevel: 0.025 },
  ppProBowl: { wkBoostPerLevel: 0.035, boundaryReducePerLevel: 0.03 },
  deathProBat: { boundaryPerLevel: 0.04, rotPerLevel: 0.02 },
  deathProBowl: { execBoostPerLevel: 0.025, boundaryReducePerLevel: 0.035, wkBoostPerLevel: 0.025 },
  anchor: { wkReducePerLevel: 0.04, rotPerLevel: 0.025 },
  finisher: { boundaryPerLevel: 0.04, rotPerLevel: 0.02 },
  chaser: { boundaryPerLevel: 0.03, wkReducePerLevel: 0.03 },
  clutch: { boundaryPerLevel: 0.035, wkReducePerLevel: 0.035 },
  bigMatchTag: { boundaryPerLevel: 0.03, wkReducePerLevel: 0.03, bowlWkPerLevel: 0.03 },
  strugglesVsSpin: { boundaryPenaltyPerLevel: 0.035, wkIncreasePerLevel: 0.04 },
  strugglesVsPace: { boundaryPenaltyPerLevel: 0.035, wkIncreasePerLevel: 0.04 },
  choker: { boundaryPenaltyPerLevel: 0.035, wkIncreasePerLevel: 0.04, bowlBndIncreasePerLevel: 0.035 },
  minMult: 0.85,
  maxMult: 1.18,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function getTagLevel(player: Player, id: TagId): 0 | 1 | 2 | 3 {
  const found = player.tags?.find((t) => t.id === id);
  return found ? found.level : 0;
}

function upsertTag(
  tags: PlayerTag[],
  id: TagId,
  level: 1 | 2 | 3,
  seasonNumber: number
): void {
  const existing = tags.find((t) => t.id === id);
  if (existing) {
    existing.level = level;
  } else {
    tags.push({ id, level, earnedSeason: seasonNumber });
  }
}

function removeTag(tags: PlayerTag[], id: TagId): void {
  const idx = tags.findIndex((t) => t.id === id);
  if (idx !== -1) tags.splice(idx, 1);
}

/**
 * Evaluates unlock, upgrade (1->2->3), and shedding rules for a player's role tags
 * using career splits, live accrual, grooming counters, and attributes.
 */
export function evaluatePlayerTags(player: Player, seasonNumber: number): void {
  const tags: PlayerTag[] = player.tags ? [...player.tags.map((t) => ({ ...t }))] : [];
  const progress: Partial<Record<TagId, number>> = { ...(player.tagProgress ?? {}) };

  const g = player.grooming;
  const bp = player.battingProfile;
  const bwp = player.bowlingProfile;

  const spinBalls = (bp ? bp.spin.ballsFaced + bp.live.spin.balls : 0) + (g?.spinBallsFaced ?? 0);
  const spinRuns = bp ? bp.spin.runs + bp.live.spin.runs : 0;
  const spinSR = spinBalls > 0 ? (spinRuns / spinBalls) * 100 : 0;

  const paceBalls = (bp ? bp.pace.ballsFaced + bp.live.pace.balls : 0) + (g?.paceBallsFaced ?? 0);
  const paceRuns = bp ? bp.pace.runs + bp.live.pace.runs : 0;
  const paceSR = paceBalls > 0 ? (paceRuns / paceBalls) * 100 : 0;

  const ppBallsBowled = (bwp ? bwp.powerplay.balls + bwp.live.powerplay.balls : 0) + (g?.ppBallsBowled ?? 0);
  const ppRunsConceded = bwp ? bwp.powerplay.runsConceded + bwp.live.powerplay.runsConceded : 0;
  const ppEcon = ppBallsBowled > 0 ? ppRunsConceded / (ppBallsBowled / 6) : 99;

  const deathBallsBowled = (bwp ? bwp.deathOvers.balls + bwp.live.deathOvers.balls : 0) + (g?.deathBallsBowled ?? 0);
  const deathRunsConceded = bwp ? bwp.deathOvers.runsConceded + bwp.live.deathOvers.runsConceded : 0;
  const deathEcon = deathBallsBowled > 0 ? deathRunsConceded / (deathBallsBowled / 6) : 99;

  const isBowler = player.bowlingStyle !== 'NONE';
  const careerSR = player.careerStats.balls > 0 ? (player.careerStats.runs / player.careerStats.balls) * 100 : 0;

  // 1. Spin Smasher / Struggles vs Spin
  if (player.batting.vsSpin >= 80 || (spinBalls >= 120 && spinSR >= 142)) {
    const lvl: 1 | 2 | 3 = player.batting.vsSpin >= 90 || (spinBalls >= 300 && spinSR >= 152) ? 3 : player.batting.vsSpin >= 84 ? 2 : 1;
    upsertTag(tags, 'SPIN_SMASHER', lvl, seasonNumber);
    removeTag(tags, 'STRUGGLES_VS_SPIN');
    progress.SPIN_SMASHER = 100;
  } else if (player.batting.vsSpin <= 56 && (spinBalls >= 60 ? spinSR < 112 : true)) {
    upsertTag(tags, 'STRUGGLES_VS_SPIN', player.batting.vsSpin <= 48 ? 2 : 1, seasonNumber);
    removeTag(tags, 'SPIN_SMASHER');
  } else {
    removeTag(tags, 'STRUGGLES_VS_SPIN');
    progress.SPIN_SMASHER = Math.min(99, Math.round((player.batting.vsSpin / 80) * 100));
  }

  // 2. Pace Basher / Struggles vs Pace
  if (player.batting.vsPace >= 82 || (paceBalls >= 150 && paceSR >= 145)) {
    const lvl: 1 | 2 | 3 = player.batting.vsPace >= 91 || (paceBalls >= 400 && paceSR >= 154) ? 3 : player.batting.vsPace >= 85 ? 2 : 1;
    upsertTag(tags, 'PACE_BASHER', lvl, seasonNumber);
    removeTag(tags, 'STRUGGLES_VS_PACE');
    progress.PACE_BASHER = 100;
  } else if (player.batting.vsPace <= 56 && (paceBalls >= 60 ? paceSR < 115 : true)) {
    upsertTag(tags, 'STRUGGLES_VS_PACE', player.batting.vsPace <= 48 ? 2 : 1, seasonNumber);
    removeTag(tags, 'PACE_BASHER');
  } else {
    removeTag(tags, 'STRUGGLES_VS_PACE');
    progress.PACE_BASHER = Math.min(99, Math.round((player.batting.vsPace / 82) * 100));
  }

  // 3. Powerplay Pro (Bat)
  if ((player.role === 'OPENER' || player.role === 'TOP_ORDER') && player.batting.power >= 78 && player.batting.timing >= 78) {
    const lvl: 1 | 2 | 3 = player.batting.power >= 88 ? 3 : player.batting.power >= 82 ? 2 : 1;
    upsertTag(tags, 'PP_PRO_BAT', lvl, seasonNumber);
  }

  // 4. Powerplay Pro (Bowl)
  if (isBowler && ((ppBallsBowled >= 90 && ppEcon <= 7.4) || (player.bowling.swing >= 82 && player.bowling.accuracy >= 80))) {
    const lvl: 1 | 2 | 3 = player.bowling.swing >= 88 || (ppBallsBowled >= 240 && ppEcon <= 6.8) ? 3 : 2;
    upsertTag(tags, 'PP_PRO_BOWL', lvl, seasonNumber);
  }

  // 5. Death Specialist (Bat) & Finisher
  if ((player.role === 'FINISHER' || player.batting.power >= 84) && player.batting.power >= 80) {
    const lvl: 1 | 2 | 3 = player.batting.power >= 91 ? 3 : player.batting.power >= 85 ? 2 : 1;
    upsertTag(tags, 'DEATH_PRO_BAT', lvl, seasonNumber);
    if (player.role === 'FINISHER' || careerSR >= 145) {
      upsertTag(tags, 'FINISHER', lvl, seasonNumber);
    }
  }

  // 6. Death Specialist (Bowl)
  if (isBowler && (player.bowling.deathSkill >= 82 || (deathBallsBowled >= 90 && deathEcon <= 8.8))) {
    const lvl: 1 | 2 | 3 = player.bowling.deathSkill >= 90 || (deathBallsBowled >= 200 && deathEcon <= 8.1) ? 3 : player.bowling.deathSkill >= 85 ? 2 : 1;
    upsertTag(tags, 'DEATH_PRO_BOWL', lvl, seasonNumber);
    progress.DEATH_PRO_BOWL = 100;
  } else if (isBowler) {
    progress.DEATH_PRO_BOWL = Math.min(99, Math.round((player.bowling.deathSkill / 82) * 100));
  }

  // 7. Anchor
  if ((player.archetype === 'ANCHOR' || player.batting.temperament >= 82) && player.batting.timing >= 78 && player.role !== 'PACE_BOWLER' && player.role !== 'SPIN_BOWLER') {
    const lvl: 1 | 2 | 3 = player.batting.temperament >= 90 ? 3 : player.batting.temperament >= 85 ? 2 : 1;
    upsertTag(tags, 'ANCHOR', lvl, seasonNumber);
  }

  // 8. Big Match Player / Choker
  if (player.mental.bigMatch >= 83 && player.mental.composure >= 78) {
    const lvl: 1 | 2 | 3 = player.mental.bigMatch >= 92 ? 3 : player.mental.bigMatch >= 87 ? 2 : 1;
    upsertTag(tags, 'BIG_MATCH', lvl, seasonNumber);
    removeTag(tags, 'CHOKER');
  } else if (player.mental.bigMatch <= 50 && player.mental.composure <= 55) {
    upsertTag(tags, 'CHOKER', 1, seasonNumber);
    removeTag(tags, 'BIG_MATCH');
  } else {
    removeTag(tags, 'CHOKER');
  }

  // 9. Chaser & Clutch
  if (player.mental.composure >= 82 && (player.careerStats.matches >= 15 || player.batting.temperament >= 76)) {
    const lvl: 1 | 2 | 3 = player.mental.composure >= 90 ? 3 : 2;
    upsertTag(tags, 'CHASER', lvl, seasonNumber);
  }
  if ((g?.clutchBalls ?? 0) >= 60 || (player.mental.composure >= 84 && player.mental.bigMatch >= 82)) {
    const lvl: 1 | 2 | 3 = (g?.clutchBalls ?? 0) >= 180 || player.mental.bigMatch >= 90 ? 3 : 2;
    upsertTag(tags, 'CLUTCH', lvl, seasonNumber);
  }

  // 10. Injury-Prone
  if (player.physical.injuryProneness >= 75) {
    upsertTag(tags, 'INJURY_PRONE', player.physical.injuryProneness >= 88 ? 2 : 1, seasonNumber);
  } else {
    removeTag(tags, 'INJURY_PRONE');
  }

  player.tags = tags;
  player.tagProgress = progress;
}

export interface TagEngineMods {
  batBoundary: number;
  batRot: number;
  batWk: number;
  bowlWk: number;
  bowlBoundary: number;
  bowlExec: number;
}

export function getTagEngineMods(params: {
  striker: Player;
  bowler: Player;
  phase: BowlPhase;
  isSpin: boolean;
  isChase: boolean;
  isTightChase: boolean;
  isPlayoff: boolean;
  pitchType: PitchType;
}): TagEngineMods {
  const { striker, bowler, phase, isSpin, isChase, isTightChase, isPlayoff, pitchType } = params;
  const cfg = TAG_ENGINE_CONFIG;

  let batBoundary = 1;
  let batRot = 1;
  let batWk = 1;
  let bowlWk = 1;
  let bowlBoundary = 1;
  let bowlExec = 1;

  // --- Batting tags ---
  if (isSpin) {
    const smash = getTagLevel(striker, 'SPIN_SMASHER');
    if (smash > 0) {
      const pitchBonus = pitchType === 'TURNING' ? cfg.spinSmasher.turningPitchBonus : 0;
      batBoundary *= 1 + smash * cfg.spinSmasher.boundaryPerLevel + pitchBonus;
      batRot *= 1 + smash * cfg.spinSmasher.rotPerLevel;
    }
    const struggle = getTagLevel(striker, 'STRUGGLES_VS_SPIN');
    if (struggle > 0) {
      batBoundary *= 1 - struggle * cfg.strugglesVsSpin.boundaryPenaltyPerLevel;
      batWk *= 1 + struggle * cfg.strugglesVsSpin.wkIncreasePerLevel;
    }
  } else {
    const bash = getTagLevel(striker, 'PACE_BASHER');
    if (bash > 0) {
      batBoundary *= 1 + bash * cfg.paceBasher.boundaryPerLevel;
      batRot *= 1 + bash * cfg.paceBasher.rotPerLevel;
    }
    const struggle = getTagLevel(striker, 'STRUGGLES_VS_PACE');
    if (struggle > 0) {
      batBoundary *= 1 - struggle * cfg.strugglesVsPace.boundaryPenaltyPerLevel;
      batWk *= 1 + struggle * cfg.strugglesVsPace.wkIncreasePerLevel;
    }
  }

  if (phase === 'powerplay') {
    const ppBat = getTagLevel(striker, 'PP_PRO_BAT');
    if (ppBat > 0) {
      batBoundary *= 1 + ppBat * cfg.ppProBat.boundaryPerLevel;
      batWk *= 1 - ppBat * cfg.ppProBat.wkReducePerLevel;
    }
  } else if (phase === 'middleOvers') {
    const anchor = getTagLevel(striker, 'ANCHOR');
    if (anchor > 0) {
      batWk *= 1 - anchor * cfg.anchor.wkReducePerLevel;
      batRot *= 1 + anchor * cfg.anchor.rotPerLevel;
    }
  } else if (phase === 'deathOvers') {
    const deathBat = getTagLevel(striker, 'DEATH_PRO_BAT');
    if (deathBat > 0) {
      batBoundary *= 1 + deathBat * cfg.deathProBat.boundaryPerLevel;
      batRot *= 1 + deathBat * cfg.deathProBat.rotPerLevel;
    }
    const finisher = getTagLevel(striker, 'FINISHER');
    if (finisher > 0) {
      batBoundary *= 1 + finisher * cfg.finisher.boundaryPerLevel;
      batRot *= 1 + finisher * cfg.finisher.rotPerLevel;
    }
  }

  if (isChase) {
    const chaser = getTagLevel(striker, 'CHASER');
    if (chaser > 0) {
      batBoundary *= 1 + chaser * cfg.chaser.boundaryPerLevel;
      batWk *= 1 - chaser * cfg.chaser.wkReducePerLevel;
    }
  }

  if (isPlayoff || isTightChase) {
    // mental.bigMatch attribute directly affects high-stakes situations
    const bigMatchDelta = clamp((striker.mental.bigMatch - 65) * cfg.bigMatchAttrWeight, -0.06, 0.06);
    batBoundary *= 1 + bigMatchDelta;
    batWk *= 1 - bigMatchDelta;

    const bmTag = getTagLevel(striker, 'BIG_MATCH');
    if (bmTag > 0) {
      batBoundary *= 1 + bmTag * cfg.bigMatchTag.boundaryPerLevel;
      batWk *= 1 - bmTag * cfg.bigMatchTag.wkReducePerLevel;
    }
    const clutch = getTagLevel(striker, 'CLUTCH');
    if (clutch > 0) {
      batBoundary *= 1 + clutch * cfg.clutch.boundaryPerLevel;
      batWk *= 1 - clutch * cfg.clutch.wkReducePerLevel;
    }
    const choker = getTagLevel(striker, 'CHOKER');
    if (choker > 0) {
      batBoundary *= 1 - choker * cfg.choker.boundaryPenaltyPerLevel;
      batWk *= 1 + choker * cfg.choker.wkIncreasePerLevel;
    }
  }

  // --- Bowling tags ---
  if (phase === 'powerplay') {
    const ppBowl = getTagLevel(bowler, 'PP_PRO_BOWL');
    if (ppBowl > 0) {
      bowlWk *= 1 + ppBowl * cfg.ppProBowl.wkBoostPerLevel;
      bowlBoundary *= 1 - ppBowl * cfg.ppProBowl.boundaryReducePerLevel;
    }
  } else if (phase === 'deathOvers') {
    const deathBowl = getTagLevel(bowler, 'DEATH_PRO_BOWL');
    if (deathBowl > 0) {
      bowlExec *= 1 + deathBowl * cfg.deathProBowl.execBoostPerLevel;
      bowlBoundary *= 1 - deathBowl * cfg.deathProBowl.boundaryReducePerLevel;
      bowlWk *= 1 + deathBowl * cfg.deathProBowl.wkBoostPerLevel;
    }
  }

  if (isPlayoff || isTightChase) {
    const bowlBigMatchDelta = clamp((bowler.mental.bigMatch - 65) * cfg.bigMatchAttrWeight, -0.06, 0.06);
    bowlWk *= 1 + bowlBigMatchDelta;
    bowlBoundary *= 1 - bowlBigMatchDelta * 0.8;

    const bmBowl = getTagLevel(bowler, 'BIG_MATCH');
    if (bmBowl > 0) {
      bowlWk *= 1 + bmBowl * cfg.bigMatchTag.bowlWkPerLevel;
    }
    const chokerBowl = getTagLevel(bowler, 'CHOKER');
    if (chokerBowl > 0) {
      bowlBoundary *= 1 + chokerBowl * cfg.choker.bowlBndIncreasePerLevel;
    }
  }

  return {
    batBoundary: clamp(batBoundary, cfg.minMult, cfg.maxMult),
    batRot: clamp(batRot, cfg.minMult, cfg.maxMult),
    batWk: clamp(batWk, cfg.minMult, cfg.maxMult),
    bowlWk: clamp(bowlWk, cfg.minMult, cfg.maxMult),
    bowlBoundary: clamp(bowlBoundary, cfg.minMult, cfg.maxMult),
    bowlExec: clamp(bowlExec, cfg.minMult, cfg.maxMult),
  };
}
