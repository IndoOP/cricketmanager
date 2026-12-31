import {objectives} from './director'
import {bulletin} from './career'
import {balance as squadBalance,coverage,preference,projection} from './recruitment'
import {balance,deficit,demand,negotiate,calendar} from './club'
import { AuctionState, DifficultyLevel, GameState, Player, Team } from './types';
import { SeededRNG } from './rng';
import { DIFFICULTY_MODIFIERS, getPlayerOverall, isBowlerOption, recomputePurse } from './playerUtils';
import { stableNormal, syncFreeAgentPool } from './scoutingEngine';
import { autoPickPlayingXI } from '../data/dbLoader';
import { gameEvents } from './eventBus';

export const RETENTION_SLABS_CR = [18, 14, 11, 18, 14];
export const UNCAPPED_RETENTION_CR = 4;
export const MAX_SQUAD_SIZE = 25;
export const MIN_SQUAD_SIZE = 18;
export const MAX_OVERSEAS = 8;

const SET_ORDER: Player['auctionSet'][] = [
  'MARQUEE',
  'BATTERS',
  'ALL_ROUNDERS',
  'WICKETKEEPERS',
  'FAST_BOWLERS',
  'SPINNERS',
  'UNCAPPED',
];

export function getBidIncrement(currentBidCr: number): number {
  if (currentBidCr < 1) return 0.1;
  if (currentBidCr < 2) return 0.2;
  if (currentBidCr < 5) return 0.25;
  if (currentBidCr < 10) return 0.5;
  return 0.5;
}

export function canTeamBid(team: Team, player: Player, nextBidCr: number, players: Record<string, Player>): boolean {
  if(nextBidCr>(team.bidLimits?.[player.id]??Infinity))return false
  if (team.squadIds.length >= MAX_SQUAD_SIZE) return false;
  if (player.isOverseas) {
    const overseasCount = team.squadIds.filter((id) => players[id]?.isOverseas).length;
    if (overseasCount >= MAX_OVERSEAS) return false;
  }
  const slotsLeftToMin = Math.max(0, MIN_SQUAD_SIZE - team.squadIds.length - 1);
  const reserveNeeded = slotsLeftToMin * 0.3;
  return team.finances.purseRemainingCr - nextBidCr + 1e-8 >= reserveNeeded;
}

export function buildAiAuctionTargetPlans(state: GameState, includeUser = false): Record<string, string[]> {
  const plans: Record<string, string[]> = {};
  const queuePlayers = state.auction.playerQueue
    .map((id) => state.players[id])
    .filter(Boolean);

  for (const team of Object.values(state.teams)) {
    if (!includeUser && team.id === state.userTeamId) continue;

    const squad = team.squadIds.map((id) => state.players[id]).filter(Boolean);
    const overseasCount = squad.filter((p) => p.isOverseas).length;
    const slotsNeeded = Math.max(2, MIN_SQUAD_SIZE - squad.length + 2);
    const osSlotsLeft = Math.max(0, MAX_OVERSEAS - overseasCount);

    const missing=squadBalance(squad)
    const roleCounts: Record<string, number> = {};
    for (const p of squad) {
      roleCounts[p.role] = (roleCounts[p.role] ?? 0) + 1;
    }

    const scored = queuePlayers
      .filter((p) => !p.isOverseas || osSlotsLeft > 0)
      .map((p) => {
        const ovr = getPlayerOverall(p);
        const estimate=p.careerStats.matches<30?Math.round(ovr+stableNormal(team.id+p.id)*4):ovr
        let score = estimate+preference(team,p)+Math.min(9,coverage(p,p.careerStats.matches<30?estimate:undefined).filter(k=>missing[k]>0).length*2);
        const count = roleCounts[p.role] ?? 0;
        if (count === 0) score += 14;
        else if (count === 1) score += 6;
        else if (count >= 3) score -= 12;

        if (team.aiStrategy === 'BUY_STARS' && ovr >= 80) score += 10;
        if (team.aiStrategy === 'VALUE_HUNTER' && p.basePriceCr <= 1.0 && ovr >= 70) score += 9;
        if (team.aiStrategy === 'YOUTH_FOCUS' && p.age <= 23) score += 10;
        if (team.aiStrategy === 'BOWLING_HEAVY' && (p.role === 'PACE_BOWLER' || p.role === 'SPIN_BOWLER')) {
          score += 9;
        }
        return { id: p.id, score, isOverseas: p.isOverseas };
      })
      .sort((a, b) => b.score - a.score);

    const targets: string[] = [];
    let osPicked = 0;
    const targetQuota = Math.min(slotsNeeded + 4, 14);
    for (const item of scored) {
      if (targets.length >= targetQuota) break;
      if (item.isOverseas) {
        if (osPicked >= osSlotsLeft) continue;
        osPicked++;
      }
      targets.push(item.id);
    }
    const planned = Object.keys(team.bidLimits ?? {}).filter(id => state.auction.playerQueue.includes(id));
    plans[team.id] = planned.length ? planned : targets;
  }

  return plans;
}

// ---------------------------------------------------------------------------
// Market model
// ---------------------------------------------------------------------------
//
// Prices are set by a player's STANDING IN THE POOL (ratings are compressed, so an absolute rating curve
// misprices everyone), scaled by a self-calibrating market factor (money available / value on offer), and
// then bent by each franchise's own needs, strategy and budget. Each team's valuation for a lot is drawn
// once, when the player goes on the block, so it cannot flicker from tick to tick.

/** Market tuning knobs (calibrated with scripts/auctionAudit.ts). */
export const AUCTION_TUNING = {
  /** Slots per team the market expects to be filled with real (non-filler) buys. */
  targetSquad: 21,
  /** Price curve: value = base * exp(slope * z) where z is standing in the pool. */
  base: 0.85,
  slope: 0.78,
  /** Share of discretionary purse one player may take (squad < 10 / < 16 / fuller). */
  shareCap: [0.3, 0.4, 0.55] as [number, number, number],
  /** Maximum extra willingness from a long bidding war. */
  maxHeat: 0.1,
  /** Rich teams skip players worth less than this fraction of their money per open slot (keeps slots for quality). */
  slotDiscipline: 0.35,
};
const FILLER_COST_CR = 0.3;

/** Deterministic pseudo-random number in [0, 1) from a few strings: the same franchise always rates a player the same way. */
function stableNoise(a: string, b: string, salt: number): number {
  let h = 2166136261 ^ salt;
  const str = `${a}|${b}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function computePoolStats(pool: Player[]): { mean: number; sd: number } {
  const ovrs = pool.map(getPlayerOverall).sort((x, y) => y - x).slice(0, 200);
  if (ovrs.length === 0) return { mean: 66, sd: 4 };
  const mean = ovrs.reduce((x, y) => x + y, 0) / ovrs.length;
  const sd = Math.sqrt(ovrs.reduce((x, y) => x + (y - mean) ** 2, 0) / ovrs.length);
  return { mean, sd: Math.max(2, sd) };
}

/** Price (Cr) a player is worth at market factor 1, from where he stands in the pool. */
export function intrinsicValue(player: Player, stats: { mean: number; sd: number },rating=getPlayerOverall(player)): number {
  const z = (rating - stats.mean) / stats.sd;
  return Math.min(30, AUCTION_TUNING.base * Math.exp(AUCTION_TUNING.slope * z));
}

function discretionaryPurse(team: Team): number {
  const reserve = Math.max(0, MIN_SQUAD_SIZE - team.squadIds.length) * FILLER_COST_CR;
  return Math.max(0, team.finances.purseRemainingCr - reserve);
}

/**
 * Re-balance the price level to the money that is actually left. If teams are flush relative to the quality still
 * on offer, prices rise; if purses are thin, they fall. This is what makes teams spend their purses realistically.
 */
export function refreshMarket(state: GameState): void {
  const a = state.auction;
  const stats = a.poolStats ?? { mean: 66, sd: 4 };
  let money = 0;
  let slots = 0;
  for (const t of Object.values(state.teams)) {
    const need = Math.max(0, Math.min(AUCTION_TUNING.targetSquad, MAX_SQUAD_SIZE) - t.squadIds.length);
    slots += need;
    money += discretionaryPurse(t);
  }
  // Overseas places are capped, so only that many overseas players can ever be bought: don't count the rest as demand.
  let overseasRoom = 0;
  for (const t of Object.values(state.teams)) {
    overseasRoom += Math.max(0, MAX_OVERSEAS - t.squadIds.filter((id) => state.players[id]?.isOverseas).length);
  }
  const ids = a.currentPlayerId ? [a.currentPlayerId, ...a.playerQueue] : [...a.playerQueue];
  const ranked = ids
    .map((id) => state.players[id])
    .filter(Boolean)
    .map((p) => ({ v: intrinsicValue(p, stats), os: p.isOverseas }))
    .sort((x, y) => y.v - x.v);
  let demand = 0;
  let counted = 0;
  let osCounted = 0;
  for (const r of ranked) {
    if (counted >= Math.max(1, slots)) break;
    if (r.os) {
      if (osCounted >= overseasRoom) continue;
      osCounted++;
    }
    demand += r.v;
    counted++;
  }
  a.marketFactor = Number(Math.max(0.5, Math.min(3.5, money / Math.max(1e-6, demand))).toFixed(3));
  a.marketPursePerSlot = Number((money / Math.max(1, slots)).toFixed(3));
  a.lotsSinceRefresh = 0;
}

export function evaluatePlayerAuctionValue(
  team: Team,
  player: Player,
  players: Record<string, Player>,
  _rng?: SeededRNG,
  auction?: AuctionState,
  difficulty: DifficultyLevel = 'NORMAL'
): number {
  const ovr = getPlayerOverall(player)+(player.careerStats.matches<30?stableNormal(team.id+player.id)*4:0);
  const stats = auction?.poolStats ?? { mean: 66, sd: 4 };
  let value = intrinsicValue(player, stats,ovr) * (auction?.marketFactor ?? 1.25);
  if (!team.isUserControlled) {
    value *= DIFFICULTY_MODIFIERS[difficulty].aiBidMult;
    if (player.careerStats.matches < 30) {
      const noise = Math.max(0.75, Math.min(1.25, 1 + stableNormal(`${team.id}:${player.id}`) * 0.08));
      value *= noise;
    }
  }

  let mult = 1.0;
  mult *= 1 + ((player.hype??50)-50)/200
  // Age curve
  if (player.age <= 24) mult *= 1.35;
  else if (player.age >= 33) mult *= 0.65;

  mult*=1+preference(team,player)*.022+(projection(player)-getPlayerOverall(player))*.008
  if(player.injury||player.recurrence)mult*=.87
  // Strategy profile
  if (team.aiStrategy === 'BUY_STARS' && ovr >= stats.mean + 2 * stats.sd * 0.75) mult *= 1.22;
  if (team.aiStrategy === 'VALUE_HUNTER' && ovr >= stats.mean + 2 * stats.sd * 0.75) mult *= 0.88;
  if (team.aiStrategy === 'YOUTH_FOCUS' && player.age <= 23) mult *= 1.22;
  if (team.aiStrategy === 'BOWLING_HEAVY' && (player.role === 'PACE_BOWLER' || player.role === 'SPIN_BOWLER')) mult *= 1.18;

  // Positional need
  const squad = team.squadIds.map((id) => players[id]).filter(Boolean);
  if(squad.length>=6){
    const missing=squadBalance(squad)
    const fit=coverage(player,player.careerStats.matches<30?ovr:undefined).filter(k=>missing[k]>0&&k!=='Depth'&&k!=='Domestic')
    mult*=1+Math.min(.18,.06*fit.length)
  }
  if(deficit([...squad,player])<deficit(squad)) mult*=1.45;
  const sameRoleCount = squad.filter((p) => p.role === player.role).length;
  const wkCount = squad.filter((p) => p.role === 'WICKETKEEPER').length;
  const bowlerCount = squad.filter(isBowlerOption).length;
  const goodEnough = ovr >= stats.mean - 0.5 * stats.sd;

  if (player.role === 'WICKETKEEPER' && wkCount === 0 && goodEnough) mult *= 1.4;
  else if (isBowlerOption(player) && bowlerCount < 5 && goodEnough) mult *= 1.3;
  else if (sameRoleCount === 0) mult *= 1.22;
  else if (sameRoleCount === 1 && ovr >= stats.mean) mult *= 1.1;
  else if (sameRoleCount >= 3) mult *= 0.65;

  // Overseas slots are precious: don't burn one on a marginal player
  if (player.isOverseas) {
    const os = squad.filter((p) => p.isOverseas).length;
    if (os >= MAX_OVERSEAS - 2 && ovr < stats.mean + stats.sd) mult *= 0.6;
  }

  // Scarcity boost when few quality players of this role remain in the queue
  if (auction) {
    const strong = stats.mean + 0.7 * stats.sd;
    if (ovr >= strong) {
      const qualityLeft = auction.playerQueue
        .map((id) => players[id])
        .filter((p) => p && p.role === player.role && getPlayerOverall(p) >= strong).length;
      if (qualityLeft <= 3 && sameRoleCount < 2) mult *= 1.15;
    }
  }

  // Target-list awareness across the whole queue
  if(team.bidLimits?.[player.id]!=null)mult*=1.2
  const targets = auction?.teamTargets?.[team.id];
  if (targets && targets.length > 0 && auction) {
    if (targets.includes(player.id)) mult *= 1.25;
    else {
      const remainingTargets = targets.filter((tid) => auction.playerQueue.includes(tid)).length;
      if (remainingTargets >= 3 && squad.length >= 10) mult *= 0.78;
    }
  }

  // Liquidity: a team with more money per open slot than the market average spends more freely, and vice versa
  const slotsOpen = Math.max(1, Math.min(AUCTION_TUNING.targetSquad, MAX_SQUAD_SIZE) - squad.length);
  const disc = discretionaryPurse(team);
  const marketPerSlot = auction?.marketPursePerSlot ?? 4;
  const liquidity = Math.min(1.45, Math.max(0.7, Math.sqrt(disc / slotsOpen / Math.max(0.5, marketPerSlot))));
  mult *= liquidity;

  // This franchise's own taste (stable for the whole auction: it is not re-rolled every bid)
  const taste = 0.9 + 0.22 * stableNoise(team.id, player.id, 17);
  value *= mult * taste;

  // Nobody puts the whole purse on one player; the cap loosens as the squad fills up
  const shareCap = squad.length < 10 ? AUCTION_TUNING.shareCap[0] : squad.length < 16 ? AUCTION_TUNING.shareCap[1] : AUCTION_TUNING.shareCap[2];
  value = Math.min(value, disc * shareCap);

  // A team that still needs bodies will always pay base price for a useful player...
  if (squad.length < MIN_SQUAD_SIZE - 2 && goodEnough) value = Math.max(value, player.basePriceCr);

  // ...but a well-funded team keeps its last slots open for quality instead of filling them with cheap players early.
  const openToMax = Math.max(1, MAX_SQUAD_SIZE - squad.length);
  const moneyPerSlot = disc / openToMax;
  if (squad.length >= MIN_SQUAD_SIZE - 4 && value < moneyPerSlot * AUCTION_TUNING.slotDiscipline) value = 0;

  return Number(Math.max(0, Math.min(26, value)).toFixed(2));
}

/** Every team's private valuation for the lot now on the block. */
export function computeLotValues(state: GameState): Record<string, number> {
  const a = state.auction;
  const out: Record<string, number> = {};
  const player = a.currentPlayerId ? state.players[a.currentPlayerId] : null;
  if (!player) return out;
  for (const team of Object.values(state.teams)) {
    out[team.id] = evaluatePlayerAuctionValue(team, player, state.players, undefined, a, state.difficulty);
  }
  a.lotValues = out;
  return out;
}

export function prepareRetentionPhase(state: GameState, type: 'MEGA' | 'MINI'): void {
  for(const t of Object.values(state.teams))delete t.bidLimits
  const rtmRemaining: Record<string, number> = {};
  const retainedByTeam: Record<string, string[]> = {};

  for (const tid of Object.keys(state.teams)) {
    // In MINI auction, pre-select the team's current post-retention squad
    retainedByTeam[tid] = type === 'MINI' ? [...state.teams[tid].squadIds] : [];
    rtmRemaining[tid] = type === 'MEGA' ? 2 : 0;
  }

  state.auction = {
    isActive: true,
    type,
    phase: 'RETENTION',
    rtmRemainingByTeam: rtmRemaining,
    retainedByTeam,
    playerQueue: [],
    unsoldPool: [],
    currentPlayerId: null,
    currentBidCr: 0,
    highestBidderTeamId: null,
    bidHistory: [],
    passedTeamIds: [],
    timerSeconds: 10,
    soldLog: [],
    awaitingRtmTeamId: null,
  };
}

export function toggleUserRetention(state: GameState, playerId: string): { ok: boolean; error?: string } {
  const team = state.teams[state.userTeamId];
  const current = state.auction.retainedByTeam[team.id] ?? [];
  if(state.players[playerId]?.talk?.status==='Walked')return {ok:false,error:'The player ended talks.'}
  const maxRetain = state.auction.type === 'MEGA' ? 5 : MAX_SQUAD_SIZE;
  if (current.includes(playerId)) {
    state.auction.retainedByTeam[team.id] = current.filter((id) => id !== playerId);
    return { ok: true };
  }
  if (current.length >= maxRetain) {
    return { ok: false, error: `Maximum ${maxRetain} players can be retained.` };
  }
  state.auction.retainedByTeam[team.id] = [...current, playerId];
  return { ok: true };
}

/**
 * Guarantees every player is on exactly one squad, and that squad matches his contract. Repairs
 * saves/trades that left a player in two squads (or listed on a club he does not belong to).
 * Returns the number of fixes made.
 */
export function repairSquadIntegrity(state: GameState): number {
  let fixes = 0;
  const holders = new Map<string, string[]>();
  for (const team of Object.values(state.teams)) {
    const unique = Array.from(new Set(team.squadIds)).filter((id) => {
      const p = state.players[id];
      return p && !p.isRetired;
    });
    if (unique.length !== team.squadIds.length) fixes++;
    team.squadIds = unique;
    for (const id of unique) holders.set(id, [...(holders.get(id) ?? []), team.id]);
  }
  const touched = new Set<string>();
  for (const [id, teams] of holders) {
    const p = state.players[id];
    const owner = p.contract.teamId && teams.includes(p.contract.teamId) ? p.contract.teamId : teams[0];
    if (teams.length > 1) {
      for (const tid of teams) {
        if (tid !== owner) {
          state.teams[tid].squadIds = state.teams[tid].squadIds.filter((x) => x !== id);
          touched.add(tid);
          fixes++;
        }
      }
    }
    if (p.contract.teamId !== owner) { p.contract.teamId = owner; touched.add(owner); fixes++; }
  }
  for (const tid of touched) {
    const team = state.teams[tid];
    team.finances.playerWagesCr = Number(team.squadIds.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0).toFixed(2));
    recomputePurse(team);
  }
  return fixes;
}

export interface RetentionProblem { code: 'SQUAD' | 'OVERSEAS' | 'PURSE'; message: string; }

/** The retained list for a team, limited to players who really are on his squad. */
function validRetained(state: GameState, teamId: string): string[] {
  const team = state.teams[teamId];
  return (state.auction.retainedByTeam[teamId] ?? []).filter(
    (id) => team.squadIds.includes(id) && state.players[id]?.contract.teamId === teamId && !state.players[id]?.isRetired,
  );
}

function retentionStats(state: GameState, teamId: string, kept: string[]) {
  const team = state.teams[teamId];
  const keptSet = new Set(kept);
  const releasedSalary = team.squadIds.filter((id) => !keptSet.has(id)).reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  return {
    size: kept.length,
    overseas: kept.filter((id) => state.players[id]?.isOverseas).length,
    purse: team.finances.purseRemainingCr + releasedSalary,
  };
}

/**
 * MINI auctions: the squad you take into the auction must fit the rules. Trades made before the auction
 * may break them (that is allowed); this lists what must be fixed by releasing players.
 */
export function getRetentionProblems(state: GameState, teamId: string): RetentionProblem[] {
  if (state.auction.type !== 'MINI' || !state.teams[teamId]) return [];
  const st = retentionStats(state, teamId, validRetained(state, teamId));
  const out: RetentionProblem[] = [];
  if (st.size > MAX_SQUAD_SIZE) out.push({ code: 'SQUAD', message: `Squad has ${st.size} players — release ${st.size - MAX_SQUAD_SIZE} (max ${MAX_SQUAD_SIZE}).` });
  if (st.overseas > MAX_OVERSEAS) out.push({ code: 'OVERSEAS', message: `${st.overseas} overseas players — release ${st.overseas - MAX_OVERSEAS} (max ${MAX_OVERSEAS}).` });
  if (st.purse < -0.01) out.push({ code: 'PURSE', message: `Purse would be ₹${st.purse.toFixed(1)} Cr — release salary worth at least ₹${(-st.purse).toFixed(1)} Cr.` });
  return out;
}

/** Releases the least valuable players until a MINI squad fits squad size, overseas cap and purse. */
function enforceRetentionLimits(state: GameState, teamId: string, kept: Set<string>): string[] {
  if (state.auction.type !== 'MINI') return [];
  const removed: string[] = [];
  const value = (id: string) => {
    const p = state.players[id];
    return getPlayerOverall(p) + (p.age <= 23 ? 3 : 0) - p.contract.salaryCr * 0.8;
  };
  const dropWorst = (ids: string[]) => {
    const worst = [...ids].sort((a, b) => value(a) - value(b))[0];
    if (!worst) return false;
    kept.delete(worst);
    removed.push(worst);
    return true;
  };
  let guard = 0;
  while (guard++ < 60) {
    const st = retentionStats(state, teamId, [...kept]);
    if (st.size > MAX_SQUAD_SIZE) { if (!dropWorst([...kept])) break; continue; }
    if (st.overseas > MAX_OVERSEAS) { if (!dropWorst([...kept].filter((id) => state.players[id]?.isOverseas))) break; continue; }
    if (st.purse < -0.01) { if (!dropWorst([...kept])) break; continue; }
    break;
  }
  return removed;
}

export function finalizeRetentionsAndStartAuction(state: GameState, rng: SeededRNG, autoRetainUser = false): void {
  const auction = state.auction;
  repairSquadIntegrity(state);

  // AI teams pick their retentions (and the user's team too, when auto-completing without having chosen any)
  for (const team of Object.values(state.teams)) {
    if (team.id !== state.userTeamId || autoRetainUser) {
      if (auction.type === 'MINI') {
        const stats = auction.poolStats ?? computePoolStats(Object.values(state.players).filter((p) => !p.isRetired));
        const marketFactor = auction.marketFactor ?? 1.25;
        const squadPlayers = team.squadIds
          .map((id) => state.players[id])
          .filter((p): p is Player => Boolean(p && !p.isRetired));
        const best14 = new Set(
          [...squadPlayers]
            .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a))
            .slice(0, 14)
            .map((p) => p.id)
        );
        const candidates = squadPlayers
          .filter((p) => !best14.has(p.id))
          .map((p) => {
            const value = intrinsicValue(p, stats) * marketFactor;
            const salary = p.contract.salaryCr;
            const releaseScore =
              salary / Math.max(value, 0.2) +
              (p.age >= 33 ? 0.6 : 0) -
              (p.age <= 23 ? 0.5 : 0);
            return { p, value, salary, releaseScore };
          })
          .sort((a, b) => b.releaseScore - a.releaseScore);

        const minRelease = rng.int(3, 8);
        const releaseSet = new Set<string>();
        for (const c of candidates) {
          if (team.squadIds.length - releaseSet.size <= 15) break;
          if (c.salary > 1.8 * c.value || releaseSet.size < minRelease) {
            releaseSet.add(c.p.id);
          }
        }
        auction.retainedByTeam[team.id] = team.squadIds.filter((id) => !releaseSet.has(id));
      } else {
        const maxKeep = rng.int(3, 5);
        const sorted = [...team.squadIds]
          .map((id) => state.players[id])
          .filter((p) => p && !p.isRetired)
          .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a));
        auction.retainedByTeam[team.id] = sorted.slice(0, maxKeep).map((p) => p.id);
      }
    }

    const maxKeepAllowed = auction.type === 'MEGA' ? 5 : MAX_SQUAD_SIZE;
    // Only players who really are on this squad can be kept (trades during the window change squads).
    const keptIds = new Set(validRetained(state, team.id).slice(0, maxKeepAllowed));
    // Trades before the auction may break purse / overseas / squad limits; fix what is still broken.
    if(auction.type==='MINI') for(const id of keptIds){
      const p=state.players[id]
      if(p.contract.yearsRemaining>0)continue
      if(team.id!==state.userTeamId||autoRetainUser){
        const ask=demand(p)
        const ceiling=Math.max(p.contract.salaryCr*1.2,intrinsicValue(p,auction.poolStats??computePoolStats(Object.values(state.players)))*1.3)
        negotiate(state,p,Math.min(ceiling,ask.salary),ask.years)
      }
      if(!p.contract.yearsRemaining)keptIds.delete(id)
    }
    const autoReleased = enforceRetentionLimits(state, team.id, keptIds);
    auction.retainedByTeam[team.id]=[...keptIds]
    if (autoReleased.length > 0 && team.id === state.userTeamId) {
      state.inbox.unshift({
        id: `msg_retention_autofix_${state.clock.seasonNumber}`,
        day: state.clock.day,
        seasonNumber: state.clock.seasonNumber,
        category: 'AUCTION',
        title: 'Squad adjusted before the auction',
        body: `Your retained squad broke the purse / overseas / squad-size rules, so these players were released to the auction: ${autoReleased.map((id) => state.players[id]?.name).join(', ')}. You keep RTM rights where the auction allows.`,
        isRead: false,
      });
    }
    const releasedIds = team.squadIds.filter((id) => !keptIds.has(id));

    // Release non-retained players to auction pool & refund salary in MINI auction
    let releasedSalary = 0;
    for (const pid of releasedIds) {
      const p = state.players[pid];
      if (p) {
        releasedSalary += p.contract.salaryCr;
        p.previousTeamId = team.id;
        p.contract.teamId = null;
        p.contract.yearsRemaining = 0;
        p.contract.isRetained = false;
      }
    }

    team.squadIds = Array.from(keptIds);

    // Apply retention salaries if MEGA auction, or preserve/refund purse in MINI auction
    if (auction.type === 'MEGA') {
      let cappedIdx = 0;
      let totalCost = 0;
      for (const pid of team.squadIds) {
        const p = state.players[pid];
        if (!p) continue;
        const cost = p.isUncapped
          ? UNCAPPED_RETENTION_CR
          : RETENTION_SLABS_CR[Math.min(cappedIdx++, RETENTION_SLABS_CR.length - 1)];
        p.contract.salaryCr = cost;
        p.contract.yearsRemaining = 3;
        p.contract.isRetained = true;
        totalCost += cost;
      }
      team.finances.playerWagesCr = Number(totalCost.toFixed(2));
      team.finances.purseAdjustmentCr = 0;
      recomputePurse(team);
      auction.rtmRemainingByTeam[team.id] = Math.max(0, 5 - team.squadIds.length);
    } else {
      // Expired contracts have already been negotiated or released.
      team.finances.playerWagesCr = Number(Math.max(0, team.finances.playerWagesCr - releasedSalary).toFixed(2));
      recomputePurse(team);
    }
  }

  // Build ordered auction queue prioritizing official auction pool (auc_*), released players,
  // and the best 60 free players by 0.6*OVR + 0.4*potential.
  const allFree = Object.values(state.players).filter((p) => !p.isRetired && p.contract.teamId === null);
  const top60FreeIds = new Set(
    [...allFree]
      .sort(
        (a, b) =>
          0.6 * getPlayerOverall(b) + 0.4 * projection(b) -
          (0.6 * getPlayerOverall(a) + 0.4 * projection(a))
      )
      .slice(0, 60)
      .map((p) => p.id)
  );
  const pool = allFree.filter(
    (p) => p.id.startsWith('auc_') || getPlayerOverall(p) >= 58 || top60FreeIds.has(p.id)
  );

  const orderedQueue: string[] = [];
  for (const setName of SET_ORDER) {
    const inSet = rng.shuffle(pool.filter((p) => p.auctionSet === setName));
    orderedQueue.push(...inSet.map((p) => p.id));
  }

  const queueLimit = state.careerMode === 'LEGACY' ? orderedQueue.length : 500;
  if(state.rules&&state.rules.marquee>0){
    const priority=[...pool].sort((a,b)=>getPlayerOverall(b)-getPlayerOverall(a)).slice(0,state.rules.marquee).map(p=>p.id)
    auction.marqueeIds=priority
    auction.playerQueue=[...priority,...orderedQueue.filter(id=>!priority.includes(id))].slice(0,queueLimit)
  }else auction.playerQueue = orderedQueue.slice(0, queueLimit);
  // Retention previews may have included players another club has kept.
  const limits = state.teams[state.userTeamId].bidLimits;
  if (limits) for (const id of Object.keys(limits)) {
    if (!auction.playerQueue.includes(id)) delete limits[id];
  }
  auction.poolStats = computePoolStats(auction.playerQueue.map((id) => state.players[id]).filter(Boolean));
  refreshMarket(state);
  auction.teamTargets = buildAiAuctionTargetPlans(state);
  auction.phase = 'LIVE';
  advanceToNextAuctionPlayer(state);
}

export function advanceToNextAuctionPlayer(state: GameState): void {
  const auction = state.auction;
  if (auction.playerQueue.length === 0) {
    if (auction.phase === 'LIVE' && auction.unsoldPool.length > 0) {
      // Accelerated round: re-offer unsold players that at least one franchise could still legally sign, best first.
      auction.phase = 'ACCELERATED';
      const teams = Object.values(state.teams);
      const sellable = auction.unsoldPool
        .map((id) => state.players[id])
        .filter((p) => p && teams.some((t) => canTeamBid(t, p, p.basePriceCr, state.players)))
        .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a))
        .slice(0, 120);
      auction.playerQueue = sellable.map((p) => p.id);
      auction.unsoldPool = [];
      if (auction.playerQueue.length === 0) {
        completeAuction(state);
        return;
      }
      refreshMarket(state);
    } else {
      completeAuction(state);
      return;
    }
  }

  const nextId = auction.playerQueue.shift() ?? null;
  if (!nextId) {
    completeAuction(state);
    return;
  }

  const player = state.players[nextId];
  auction.currentPlayerId = nextId;
  auction.currentBidCr = player ? player.basePriceCr : 0.2;
  auction.highestBidderTeamId = null;
  auction.bidHistory = [];
  auction.passedTeamIds = [];
  auction.timerSeconds = state.rules?.seconds??10;
  auction.awaitingRtmTeamId = null;
  auction.rtmStage = null;
  auction.rtmOriginalPriceCr = undefined;

  auction.lotsSinceRefresh = (auction.lotsSinceRefresh ?? 0) + 1;
  if (auction.marketFactor === undefined || auction.lotsSinceRefresh >= 10) refreshMarket(state);
  computeLotValues(state);
}

export function placeAuctionBid(state: GameState, teamId: string): boolean {
  const auction = state.auction;
  if (auction.planning || !auction.currentPlayerId || !auction.isActive) return false;
  const player = state.players[auction.currentPlayerId];
  const team = state.teams[teamId];
  if (!player || !team) return false;
  if (auction.highestBidderTeamId === teamId) return false;

  const nextAmount =
    auction.highestBidderTeamId === null
      ? player.basePriceCr
      : Number((auction.currentBidCr + getBidIncrement(auction.currentBidCr)).toFixed(2));

  if (!canTeamBid(team, player, nextAmount, state.players)) return false;

  auction.currentBidCr = nextAmount;
  auction.highestBidderTeamId = teamId;
  auction.bidHistory.push({
    teamId,
    amountCr: nextAmount,
    timestamp: Date.now(),
  });
  auction.timerSeconds = (state.rules?.seconds??10)-2;
  return true;
}

// On other lots, leave room for planned purchases plus minimum squad fillers.
function preservesPlan(s: GameState, team: Team, player: Player, price: number) {
  const limits = team.bidLimits;
  if (!team.isUserControlled || !limits || limits[player.id] != null) return true;
  let slots = MAX_SQUAD_SIZE - team.squadIds.length - 1;
  let overseas = MAX_OVERSEAS - team.squadIds.filter(id => s.players[id].isOverseas).length - Number(player.isOverseas);
  let reserve = 0;
  let count = 0;
  for (const [id, cap] of Object.entries(limits)) {
    const target = s.players[id];
    if (!target || cap < target.basePriceCr || target.contract.teamId || !s.auction.playerQueue.includes(id)) continue;
    if (--slots < 0 || (target.isOverseas && --overseas < 0)) return false;
    reserve += cap;
    count++;
  }
  reserve += Math.max(0, MIN_SQUAD_SIZE - team.squadIds.length - 1 - count) * FILLER_COST_CR;
  return price + reserve <= team.finances.purseRemainingCr + 1e-8;
}

export function stepAiAuctionTick(
  state: GameState,
  rng: SeededRNG,
  autoBidUser = false
): 'BID' | 'SOLD' | 'UNSOLD' | 'WAITING' {
  const auction = state.auction;
  if (auction.planning || !auction.currentPlayerId || !auction.isActive || auction.awaitingRtmTeamId) return 'WAITING';
  const player = state.players[auction.currentPlayerId];
  if (!player) return 'WAITING';

  const nextAmount =
    auction.highestBidderTeamId === null
      ? player.basePriceCr
      : Number((auction.currentBidCr + getBidIncrement(auction.currentBidCr)).toFixed(2));

  // Eligible bidding teams
  const aiTeams = Object.values(state.teams).filter(
    (t) =>
      (autoBidUser || t.id !== state.userTeamId) &&
      (t.squadIds.length < MAX_SQUAD_SIZE - 1 || (t.isUserControlled && t.bidLimits?.[player.id] != null)) &&
      t.id !== auction.highestBidderTeamId &&
      !auction.passedTeamIds.includes(t.id) &&
      canTeamBid(t, player, nextAmount, state.players) &&
      preservesPlan(state, t, player, nextAmount)
  );

  // Each team's valuation is fixed for the lot; a long bidding war adds a little heat (never more than +10%).
  const values = auction.lotValues ?? computeLotValues(state);
  const heat = Math.min(AUCTION_TUNING.maxHeat, 0.012 * Math.max(0, auction.bidHistory.length - 5));

  const interested: { team: Team; weight: number }[] = [];
  for (const t of aiTeams) {
    const premium=t.aiStrategy==='BUY_STARS'?1.45:t.aiStrategy==='VALUE_HUNTER'?.45:t.aiStrategy==='YOUTH_FOCUS'&&player.age<=23?1.35:1
    const ceiling = t.bidLimits?.[player.id] ?? ((values[t.id] ?? 0) * (1 + heat*premium));
    if (nextAmount <= ceiling) {
      // Teams with the most headroom are the most eager to raise the paddle.
      interested.push({ team: t, weight: Math.max(0.05, (ceiling - nextAmount) / Math.max(0.2, nextAmount) + 0.08) });
    }
  }

  if (interested.length > 0) {
    const bidder = rng.weightedPick(
      interested.map((i) => i.team),
      interested.map((i) => i.weight)
    );
    placeAuctionBid(state, bidder.id);
    return 'BID';
  }

  // If user also passed (or no AI interested and timer expired), resolve hammer
  if (auction.passedTeamIds.includes(state.userTeamId) || auction.timerSeconds <= 0) {
    const r = resolveCurrentAuctionLot(state, !autoBidUser);
    return r === 'AWAITING_RTM' ? 'WAITING' : r;
  }

  auction.timerSeconds = Math.max(0, auction.timerSeconds - 2);
  return 'WAITING';
}

export function userPassCurrentLot(state: GameState): void {
  if (!state.auction.passedTeamIds.includes(state.userTeamId)) {
    state.auction.passedTeamIds.push(state.userTeamId);
  }
}

export function skipAndSimulateCurrentLot(state: GameState, rng: SeededRNG): 'SOLD' | 'UNSOLD' {
  if (!state.auction.currentPlayerId || !state.auction.isActive) return 'UNSOLD';
  userPassCurrentLot(state);
  const startPlayerId = state.auction.currentPlayerId;
  let safety = 0;
  while (state.auction.currentPlayerId === startPlayerId && safety < 600) {
    safety++;
    const res = stepAiAuctionTick(state, rng);
    if (res === 'SOLD' || res === 'UNSOLD') {
      return res;
    }
    if (state.auction.awaitingRtmTeamId) {
      const r = resolveCurrentAuctionLot(state, false);
      return r === 'UNSOLD' ? 'UNSOLD' : 'SOLD';
    }
  }
  if (state.auction.currentPlayerId === startPlayerId) {
    const r = resolveCurrentAuctionLot(state, false);
    return r === 'UNSOLD' ? 'UNSOLD' : 'SOLD';
  }
  return 'SOLD';
}

export function skipUntilPlayer(
  state: GameState,
  targetPlayerId: string,
  rng: SeededRNG
): { skippedCount: number; soldCount: number; unsoldCount: number } {
  let skippedCount = 0;
  let soldCount = 0;
  let unsoldCount = 0;

  while (
    state.auction.isActive &&
    state.auction.currentPlayerId &&
    state.auction.currentPlayerId !== targetPlayerId &&
    state.auction.playerQueue.includes(targetPlayerId) &&
    skippedCount < 350
  ) {
    const res = skipAndSimulateCurrentLot(state, rng);
    skippedCount++;
    if (res === 'SOLD') soldCount++;
    else unsoldCount++;
  }

  return { skippedCount, soldCount, unsoldCount };
}

function finalizeLotSale(
  state: GameState,
  pid: string,
  buyerId: string,
  priceCr: number,
  viaRtm: boolean
): 'SOLD' {
  const auction = state.auction;
  const player = state.players[pid];
  const team = state.teams[buyerId];
  if (team && player) {
    team.squadIds.push(pid);
    team.finances.playerWagesCr = Number((team.finances.playerWagesCr + priceCr).toFixed(2));
    recomputePurse(team);

    player.contract = {
      teamId: buyerId,
      salaryCr: priceCr,
      yearsRemaining: 3,
    };

    auction.soldLog.push({
      playerId: pid,
      teamId: buyerId,
      priceCr,
      viaRtm,
    });
    gameEvents.emit('BID_WON', { playerId: pid, teamId: buyerId, priceCr, viaRtm });
  }
  auction.awaitingRtmTeamId = null;
  auction.rtmStage = null;
  auction.rtmOriginalPriceCr = undefined;
  advanceToNextAuctionPlayer(state);
  return 'SOLD';
}

function computeAiFinalRaise(
  winner: Team,
  player: Player,
  currentPrice: number,
  winnerVal: number,
  players: Record<string, Player>
): number {
  if (winnerVal <= currentPrice) return currentPrice;
  const step = getBidIncrement(currentPrice);
  const candidate = Number(Math.min(winnerVal, currentPrice + step * 2).toFixed(2));
  if (candidate > currentPrice && canTeamBid(winner, player, candidate, players)) {
    return candidate;
  }
  return currentPrice;
}

export function resolveCurrentAuctionLot(
  state: GameState,
  allowPauseForUserRtm = true
): 'SOLD' | 'UNSOLD' | 'AWAITING_RTM' {
  const auction = state.auction;
  const pid = auction.currentPlayerId;
  if (!pid) return 'UNSOLD';

  const player = state.players[pid];
  const winnerId = auction.highestBidderTeamId;

  if (winnerId && player && state.teams[winnerId]) {
    const winnerTeam = state.teams[winnerId];
    const prevId = player.previousTeamId;
    const prevTeam = prevId ? state.teams[prevId] : undefined;
    const rtmEligible =
      auction.type === 'MEGA' &&
      Boolean(prevId && prevId !== winnerId && prevTeam) &&
      (auction.rtmRemainingByTeam[prevId!] ?? 0) > 0 &&
      canTeamBid(prevTeam!, player, auction.currentBidCr, state.players);

    if (rtmEligible && prevId && prevTeam) {
      const prevVal =
        prevTeam.bidLimits?.[pid] ?? auction.lotValues?.[prevId] ??
        evaluatePlayerAuctionValue(prevTeam, player, state.players, undefined, auction, state.difficulty);
      const winnerVal =
        winnerTeam.bidLimits?.[pid] ?? auction.lotValues?.[winnerId] ??
        evaluatePlayerAuctionValue(winnerTeam, player, state.players, undefined, auction, state.difficulty);

      if (allowPauseForUserRtm && (prevTeam.isUserControlled || winnerTeam.isUserControlled)) {
        if (prevTeam.isUserControlled) {
          auction.awaitingRtmTeamId = prevId;
          auction.rtmStage = 'AWAITING_INVOKE';
          auction.rtmOriginalPriceCr = auction.currentBidCr;
          return 'AWAITING_RTM';
        }
        // prevTeam is AI, winner is user
        if (auction.currentBidCr <= prevVal) {
          auction.awaitingRtmTeamId = prevId;
          auction.rtmStage = 'AWAITING_RAISE';
          auction.rtmOriginalPriceCr = auction.currentBidCr;
          return 'AWAITING_RTM';
        }
        // AI declines RTM
        return finalizeLotSale(state, pid, winnerId, auction.currentBidCr, false);
      }

      // Automated RTM resolution (AI vs AI or fast-forward)
      if (auction.currentBidCr <= prevVal && preservesPlan(state, prevTeam, player, auction.currentBidCr)) {
        const offer = computeAiFinalRaise(winnerTeam, player, auction.currentBidCr, winnerVal, state.players);
        const raised = preservesPlan(state, winnerTeam, player, offer) ? offer : auction.currentBidCr;
        if (raised <= 1.1 * prevVal && preservesPlan(state, prevTeam, player, raised) && canTeamBid(prevTeam, player, raised, state.players)) {
          auction.rtmRemainingByTeam[prevId] = Math.max(0, (auction.rtmRemainingByTeam[prevId] ?? 1) - 1);
          return finalizeLotSale(state, pid, prevId, raised, true);
        }
        return finalizeLotSale(state, pid, winnerId, raised, false);
      }
    }

    return finalizeLotSale(state, pid, winnerId, auction.currentBidCr, false);
  } else {
    auction.unsoldPool.push(pid);
    advanceToNextAuctionPlayer(state);
    return 'UNSOLD';
  }
}

export function respondUserRtmInvoke(state: GameState, invoke: boolean): 'SOLD' | 'AWAITING_MATCH' {
  const auction = state.auction;
  const pid = auction.currentPlayerId;
  const prevId = auction.awaitingRtmTeamId;
  const winnerId = auction.highestBidderTeamId;
  if (!pid || !prevId || !winnerId) return 'SOLD';

  const player = state.players[pid];
  const prevTeam = state.teams[prevId];
  const winnerTeam = state.teams[winnerId];
  if (!player || !prevTeam || !winnerTeam) return 'SOLD';

  if (!invoke || !canTeamBid(prevTeam, player, auction.currentBidCr, state.players)) {
    return finalizeLotSale(state, pid, winnerId, auction.currentBidCr, false);
  }

  const winnerVal =
    auction.lotValues?.[winnerId] ??
    evaluatePlayerAuctionValue(winnerTeam, player, state.players, undefined, auction, state.difficulty);
  const raised = computeAiFinalRaise(winnerTeam, player, auction.currentBidCr, winnerVal, state.players);

  if (raised > auction.currentBidCr) {
    auction.currentBidCr = raised;
    auction.rtmStage = 'AWAITING_MATCH';
    return 'AWAITING_MATCH';
  }

  auction.rtmRemainingByTeam[prevId] = Math.max(0, (auction.rtmRemainingByTeam[prevId] ?? 1) - 1);
  return finalizeLotSale(state, pid, prevId, auction.currentBidCr, true);
}

export function submitUserRtmRaise(state: GameState, finalPriceCr: number): 'SOLD' {
  const auction = state.auction;
  const pid = auction.currentPlayerId;
  const prevId = auction.awaitingRtmTeamId;
  const winnerId = auction.highestBidderTeamId;
  if (!pid || !prevId || !winnerId) return 'SOLD';

  const player = state.players[pid];
  const prevTeam = state.teams[prevId];
  const winnerTeam = state.teams[winnerId];
  if (!player || !prevTeam || !winnerTeam) return 'SOLD';

  let finalPrice = Math.max(auction.currentBidCr, Number(finalPriceCr.toFixed(2)));
  if (!canTeamBid(winnerTeam, player, finalPrice, state.players)) {
    finalPrice = auction.currentBidCr;
  }
  auction.currentBidCr = finalPrice;

  const prevVal =
    auction.lotValues?.[prevId] ??
    evaluatePlayerAuctionValue(prevTeam, player, state.players, undefined, auction, state.difficulty);
  if (finalPrice <= 1.1 * prevVal && canTeamBid(prevTeam, player, finalPrice, state.players)) {
    auction.rtmRemainingByTeam[prevId] = Math.max(0, (auction.rtmRemainingByTeam[prevId] ?? 1) - 1);
    return finalizeLotSale(state, pid, prevId, finalPrice, true);
  }

  return finalizeLotSale(state, pid, winnerId, finalPrice, false);
}

export function respondUserRtmMatch(state: GameState, match: boolean): 'SOLD' {
  const auction = state.auction;
  const pid = auction.currentPlayerId;
  const prevId = auction.awaitingRtmTeamId;
  const winnerId = auction.highestBidderTeamId;
  if (!pid || !prevId || !winnerId) return 'SOLD';

  const player = state.players[pid];
  const prevTeam = state.teams[prevId];
  if (!player || !prevTeam) return 'SOLD';

  if (match && canTeamBid(prevTeam, player, auction.currentBidCr, state.players)) {
    auction.rtmRemainingByTeam[prevId] = Math.max(0, (auction.rtmRemainingByTeam[prevId] ?? 1) - 1);
    return finalizeLotSale(state, pid, prevId, auction.currentBidCr, true);
  }
  return finalizeLotSale(state, pid, winnerId, auction.currentBidCr, false);
}

export function fastForwardAuction(state: GameState, rng: SeededRNG): void {
  let safety = 0;
  state.auction.planning = false;
  let userPlanBuilt = false;
  while (state.auction.isActive && state.auction.phase !== 'COMPLETED' && safety < 120000) {
    safety++;
    if (state.auction.phase === 'RETENTION') {
      // Auto-complete: a manager who has not chosen retentions gets the same sensible default as the AI franchises,
      // instead of silently losing the whole squad. Any retentions the user did choose are honoured.
      const userChose = (state.auction.retainedByTeam[state.userTeamId] ?? []).length > 0;
      finalizeRetentionsAndStartAuction(state, rng, state.auction.type === 'MEGA' && !userChose);
      state.auction.teamTargets = buildAiAuctionTargetPlans(state, true);
      userPlanBuilt = true;
      continue;
    }
    if (!userPlanBuilt) {
      state.auction.teamTargets = buildAiAuctionTargetPlans(state, true);
      userPlanBuilt = true;
    }
    const res = stepAiAuctionTick(state, rng, true);
    if (res === 'WAITING') {
      resolveCurrentAuctionLot(state, false);
    }
  }
  if (state.auction.isActive) completeAuction(state);
}

export function completeAuction(state: GameState): void {
  state.auction.isActive = false;
  state.auction.planning = false;
  state.auction.phase = 'COMPLETED';
  state.auction.currentPlayerId = null;

  // Ensure every team meets minimum 18 players from remaining unsold/domestic pool
  const freePlayers = Object.values(state.players)
    .filter((p) => !p.isRetired && p.contract.teamId === null)
    .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a));

  for (const team of Object.values(state.teams)) {
    while (team.squadIds.length < MIN_SQUAD_SIZE) {
      const overseasCount = team.squadIds.filter((id) => state.players[id]?.isOverseas).length;
      const bowlerCount = team.squadIds.filter((id) => state.players[id] && isBowlerOption(state.players[id])).length;
      const wkCount = team.squadIds.filter((id) => state.players[id]?.role === 'WICKETKEEPER').length;
      const needBowler = bowlerCount < 6;
      const needWk = wkCount < 1;
      let candidateIdx = freePlayers.findIndex(
        (p) =>
          p.contract.teamId === null &&
          (!p.isOverseas || overseasCount < MAX_OVERSEAS) &&
          canTeamBid(team, p, p.basePriceCr, state.players) &&
          (!needWk || p.role === 'WICKETKEEPER') &&
          (!needBowler || isBowlerOption(p))
      );
      if (candidateIdx === -1) {
        candidateIdx = freePlayers.findIndex(
          (p) =>
            p.contract.teamId === null &&
            (!p.isOverseas || overseasCount < MAX_OVERSEAS) &&
            canTeamBid(team, p, p.basePriceCr, state.players)
        );
      }
      if (candidateIdx === -1) break;
      const p = freePlayers.splice(candidateIdx, 1)[0];
      p.contract = { teamId: team.id, salaryCr: p.basePriceCr, yearsRemaining: 1 };
      team.squadIds.push(p.id);
      team.finances.playerWagesCr = Number((team.finances.playerWagesCr + p.basePriceCr).toFixed(2));
      recomputePurse(team);
    }

    // Guarantee at least 6 bowling options in every squad (if space remains)
    while (
      team.squadIds.length < MAX_SQUAD_SIZE &&
      team.squadIds.filter((id) => state.players[id] && isBowlerOption(state.players[id])).length < 6
    ) {
      const overseasCount = team.squadIds.filter((id) => state.players[id]?.isOverseas).length;
      const candidateIdx = freePlayers.findIndex(
        (p) =>
          p.contract.teamId === null &&
          isBowlerOption(p) &&
          (!p.isOverseas || overseasCount < MAX_OVERSEAS) &&
          canTeamBid(team, p, p.basePriceCr, state.players)
      );
      if (candidateIdx === -1) break;
      const p = freePlayers.splice(candidateIdx, 1)[0];
      p.contract = { teamId: team.id, salaryCr: p.basePriceCr, yearsRemaining: 1 };
      team.squadIds.push(p.id);
      team.finances.playerWagesCr = Number((team.finances.playerWagesCr + p.basePriceCr).toFixed(2));
      recomputePurse(team);
    }

    balance(state,team)
    const sel = autoPickPlayingXI(team, state.players);
    team.playingXIIds = sel.playingXIIds;
    team.impactPlayerIds = sel.impactPlayerIds;
    team.batFirstXIIds = [...sel.playingXIIds];
    team.batFirstImpactIds = [...sel.impactPlayerIds];
    team.bowlFirstXIIds = [...sel.playingXIIds];
    team.bowlFirstImpactIds = [...sel.impactPlayerIds];
    team.captainId = sel.captainId;
    team.viceCaptainId = sel.viceCaptainId;
    team.wicketkeeperId = sel.wicketkeeperId;
  }

  calendar(state)
  const archive=state.marketHistory??=[]
  const year=state.clock.seasonNumber
  const stats=state.auction.poolStats??computePoolStats(Object.values(state.players))
  if(!archive.some(x=>x.year===year))archive.push({
    year,type:state.auction.type,
    sales:state.auction.soldLog.map(x=>[x.playerId,x.teamId,x.priceCr,Number(intrinsicValue(state.players[x.playerId],stats).toFixed(2))]),
    power:Object.values(state.teams).map((t):[string,number]=>[t.id,Number((t.playingXIIds.reduce((v,id)=>v+getPlayerOverall(state.players[id]),0)/Math.max(1,t.playingXIIds.length)).toFixed(1))]).sort((a,b)=>b[1]-a[1])
  })
  objectives(state)
  const club=state.teams[state.userTeamId]
  bulletin(state,club.shortName+' set season objective',club.board.target.replaceAll('_',' ')+' · Captain '+(state.players[club.captainId??'']?.name??'undecided'))
  const topSale=[...state.auction.soldLog].sort((a,b)=>b.priceCr-a.priceCr)[0]
  if(topSale)bulletin(state,'Top auction signing',state.teams[topSale.teamId].name+' signed '+state.players[topSale.playerId].name+' for ₹'+topSale.priceCr+' Cr.')
  // Post auction grade to inbox
  const userTeam = state.teams[state.userTeamId];
  const avgOvr = Math.round(
    userTeam.squadIds.reduce((s, id) => s + getPlayerOverall(state.players[id]), 0) /
      Math.max(1, userTeam.squadIds.length)
  );
  const grade = avgOvr >= 77 ? 'A+' : avgOvr >= 74 ? 'A' : avgOvr >= 71 ? 'B+' : 'B';

  state.inbox.unshift({
    id: `msg_auction_done_${state.clock.seasonNumber}`,
    day: state.clock.day,
    seasonNumber: state.clock.seasonNumber,
    category: 'AUCTION',
    title: `Auction Complete — Squad Grade: ${grade}`,
    body: `You finished the auction with ${userTeam.squadIds.length} players and ₹${userTeam.finances.purseRemainingCr.toFixed(
      2
    )} Cr remaining in the purse. Average squad OVR: ${avgOvr}.`,
    isRead: false,
  });

  // Unsold / released players must stay discoverable as free agents.
  syncFreeAgentPool(state);
}
