import { Player } from './types';
import { computeStatMatchup } from './battingStats';
import { computeStatBowlingMatchup } from './bowlingStats';

export const MOD_LIMITS = {
  min: -25,
  max: 20,
} as const;

export const ALL_RATING_KEYS = [
  'batting.vsPace',
  'batting.vsSpin',
  'batting.power',
  'batting.timing',
  'batting.running',
  'batting.temperament',
  'bowling.speed',
  'bowling.swing',
  'bowling.seam',
  'bowling.spin',
  'bowling.accuracy',
  'bowling.variations',
  'bowling.deathSkill',
  'fielding.catching',
  'fielding.ground',
  'fielding.throwing',
  'fielding.wicketkeeping',
  'mental.composure',
  'mental.bigMatch',
  'mental.leadership',
  'mental.consistency',
  'physical.stamina',
] as const;

export type RatingKey = (typeof ALL_RATING_KEYS)[number];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function getPlayerAttr(p: Player, key: string): number {
  const [group, field] = key.split('.');
  const container = (p as unknown as Record<string, Record<string, number> | undefined>)[group];
  if (!container || !(field in container)) return 50;
  return container[field];
}

export function setPlayerAttr(p: Player, key: string, value: number): void {
  const [group, field] = key.split('.');
  const container = (p as unknown as Record<string, Record<string, number> | undefined>)[group];
  if (!container || !(field in container)) return;
  container[field] = clamp(Math.round(value), 1, 99);
}

/**
 * Ensures `p.baseRatings` and `p.mods` are initialized without double-counting
 * any legacy `trainingDeltas`.
 */
export function ensureRatingLayers(p: Player): void {
  if (!p.mods) {
    const mods: Record<string, number> = {};
    if (p.trainingDeltas) {
      for (const [k, v] of Object.entries(p.trainingDeltas)) {
        if (typeof v === 'number' && v !== 0) {
          mods[k] = clamp(Math.round(v), MOD_LIMITS.min, 15);
        }
      }
    }
    p.mods = mods;
  }

  if (!p.baseRatings) {
    const base: Record<string, number> = {};
    for (const key of ALL_RATING_KEYS) {
      const current = getPlayerAttr(p, key);
      const mod = p.mods[key] ?? 0;
      base[key] = clamp(Math.round(current - mod), 1, 99);
    }
    p.baseRatings = base;
  }
}

/**
 * Recomputes every visible rating from `baseRatings[key] + (mods[key] ?? 0)`
 * and refreshes statMatchup / statBowlingMatchup when profiles exist.
 */
export function recomputeRatings(p: Player): void {
  ensureRatingLayers(p);
  const base = p.baseRatings!;
  const mods = p.mods!;

  for (const key of ALL_RATING_KEYS) {
    const b = base[key] ?? getPlayerAttr(p, key);
    const m = mods[key] ?? 0;
    setPlayerAttr(p, key, clamp(Math.round(b + m), 1, 99));
  }

  if (p.battingProfile) {
    p.statMatchup = computeStatMatchup(p);
  }
  if (p.bowlingProfile) {
    p.statBowlingMatchup = computeStatBowlingMatchup(p);
  }
}

/**
 * The ONLY way to apply training, growth, or ageing changes to a player's ratings.
 */
export function addModifier(p: Player, key: string, amount: number): number {
  ensureRatingLayers(p);
  const prev = p.mods![key] ?? 0;
  // Database calibration offsets can exceed the training limits; never yank them back to the limit.
  const next = clamp(Math.round(prev + amount), Math.min(MOD_LIMITS.min, prev), Math.max(MOD_LIMITS.max, prev));
  p.mods![key] = next;
  recomputeRatings(p);
  return next - prev;
}

/**
 * Sets a single base rating (used by stat refresh / DB editor) without touching mods.
 */
export function setBaseRating(p: Player, key: string, value: number): void {
  ensureRatingLayers(p);
  p.baseRatings![key] = clamp(Math.round(value), 1, 99);
}
