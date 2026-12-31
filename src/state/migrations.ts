import { GameState } from '../engine/types';
import { syncFreeAgentPool } from '../engine/scoutingEngine';
import { repairSquadIntegrity } from '../engine/auctionEngine';
import { ALL_RATING_KEYS, getPlayerAttr, recomputeRatings } from '../engine/ratingLayers';

export const CURRENT_STATE_VERSION = 8;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Migrates any saved GameState to CURRENT_STATE_VERSION.
 * Safe to call repeatedly (idempotent).
 */
export function migrateGameState(raw: GameState): GameState {
  const state = raw;
  const ver = state.version ?? 1;
  // Older saves treated a workload recommendation as an availability lock.
  for (const p of Object.values(state.players ?? {})) {
    if (p.absence === 'Bowling rest') delete p.absence;
  }

  if (ver < 3) {
    for (const p of Object.values(state.players ?? {})) {
      const mods: Record<string, number> = { ...(p.mods ?? {}) };
      if (!p.mods && p.trainingDeltas) {
        for (const [key, delta] of Object.entries(p.trainingDeltas)) {
          if (typeof delta === 'number' && delta !== 0) {
            mods[key] = Math.min(15, Math.round(delta));
          }
        }
      }

      const baseRatings: Record<string, number> = { ...(p.baseRatings ?? {}) };
      const potential = p.hidden?.potential ?? 99;

      for (const key of ALL_RATING_KEYS) {
        if (baseRatings[key] !== undefined) continue;
        const [group, field] = key.split('.');
        if (group === 'batting' && p.battingProfile?.base && field in p.battingProfile.base) {
          baseRatings[key] = (p.battingProfile.base as unknown as Record<string, number>)[field];
        } else if (group === 'bowling' && p.bowlingProfile?.base && field in p.bowlingProfile.base) {
          baseRatings[key] = (p.bowlingProfile.base as unknown as Record<string, number>)[field];
        } else {
          const current = getPlayerAttr(p, key);
          const mod = mods[key] ?? 0;
          baseRatings[key] = clamp(Math.round(current - mod), 1, potential);
        }
      }

      p.mods = mods;
      p.baseRatings = baseRatings;
      recomputeRatings(p);
    }

    for (const t of Object.values(state.teams ?? {})) {
      if (t.finances && t.finances.purseAdjustmentCr === undefined) {
        const expectedCapMinusWages = t.finances.salaryCapCr - t.finances.playerWagesCr;
        t.finances.purseAdjustmentCr = Number((t.finances.purseRemainingCr - expectedCapMinusWages).toFixed(2));
      }
    }

    state.version = 3;
  }

  if (ver < 4) {
    for (const p of Object.values(state.players ?? {})) {
      if (Array.isArray(p.seasonHistory)) {
        for (const sh of p.seasonHistory) {
          if (!sh.stats) {
            sh.partial = true;
          }
        }
      }
    }
    state.version = 4;
  }

  if (ver < 5) {
    // Recover players who vanished at season rollover (expired/released/unsold and in no list).
    if (state.players && state.teams && Array.isArray(state.domesticPoolIds)) syncFreeAgentPool(state);
    state.version = 5;
  }

  if (ver < 6) {
    // Repair players duplicated across squads by pre-auction trades in older saves.
    if (state.players && state.teams) repairSquadIntegrity(state);
    state.version = 6;
  }

  if (ver < 7) {
    // Skill and role views are derived on demand, including for legacy players.
    for (const p of Object.values(state.players ?? {})) p.duels ??= {};
    for(const r of Object.values(state.scoutReports??{})) if(r.estimatedPotentialMin===r.estimatedPotentialMax){
      const centre=Math.round(r.estimatedPotentialMin/5)*5
      r.estimatedPotentialMin=Math.max(0,centre-3)
      r.estimatedPotentialMax=Math.min(100,centre+3)
    }
    state.version = 7;
  }
  if(ver<8){
    state.manager??={expires:state.clock.seasonNumber+1,since:state.clock.seasonNumber,appointments:1,dismissals:0,years:[]}
    if(state.sacked&&!state.jobOffers?.length)state.jobOffers=Object.values(state.teams).filter(t=>t.id!==state.userTeamId).slice(0,3).map(t=>({teamId:t.id,target:t.board.target}))
    state.version=8
  }
  return state;
}
