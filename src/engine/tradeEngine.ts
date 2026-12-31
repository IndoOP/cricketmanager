// AI trade & squad-hole engine for IPL Manager.
// Pure TypeScript — zero UI imports. Seeded RNG throughout so trade offers are reproducible.

import {bulletin} from './career'
import {
  GameState,
  Player,
  PlayerRole,
  Team,
  TradeProposal,
  TrainingFocus,
} from './types';
import { SeededRNG } from './rng';
import { DIFFICULTY_MODIFIERS, getPlayerOverall, isBowlerOption, recomputePurse } from './playerUtils';
import { MAX_OVERSEAS, MAX_SQUAD_SIZE, MIN_SQUAD_SIZE } from './auctionEngine';
import { getTradePlayerValue } from './scoutingEngine';
import { gameEvents } from './eventBus';

const FAIRNESS_MIN = 0.90; // offered package must be worth at least 90% of what is requested
const FAIRNESS_MAX = 1.12; // ...and at most 112% (keeps offers "fair", not lopsided)
const CASH_VALUE_CAP = 0.20; // cash can bridge at most 20% of requested value
export interface TradeOptions {
  /** Teams that must satisfy purse / squad / overseas limits even before the auction (AI-initiated deals). */
  strictTeamIds?: string[];
  /** false when the caller already holds a proposal record for this deal (accepting a pending offer). */
  record?: boolean;
}

/**
 * Before the auction (retention window and the off-season) clubs may trade freely and fix purse,
 * overseas and squad-size problems afterwards by releasing players; those limits are enforced when
 * retentions are confirmed. Once the auction is done the limits apply to every trade again.
 */
export function isPreAuction(state: GameState): boolean {
  return !!state.offSeason || (state.auction.isActive && state.auction.phase === 'RETENTION');
}

/** AI clubs never rely on the pre-auction relaxation: they must stay valid when THEY initiate a deal. */
export function aiStrict(state: GameState, ...teamIds: string[]): TradeOptions {
  return { strictTeamIds: teamIds.filter((id) => !state.teams[id]?.isUserControlled) };
}

const MAX_AI_OFFERS_PER_ROUND = 4;
const MAX_PENDING_OFFERS_TO_USER = 3;
const OFFER_COOLDOWN_DAYS = 3;
const OFFER_LIFETIME_DAYS = 6;
const MAX_PLAYERS_PER_SIDE = 5;
/** Trade-value points per ₹1 Cr in all-cash deals (so an OVR-80 player costs about ₹14 Cr). */
const CASH_TO_VALUE = 25;

/** Fair market price (₹ Cr) for a player in an all-cash deal. */
export function cashValueCr(p: Player): number {
  return Math.max(0.5, Math.round((getTradePlayerValue(p) / CASH_TO_VALUE) * 10) / 10);
}

/** Suggested price for a whole package of players (what a seller would call fair). */
export function suggestCashPriceCr(state: GameState, playerIds: string[]): number {
  const total = playerIds.reduce((s, id) => {
    const p = state.players[id];
    if (!p) return s;
    return s + cashValueCr(p) * (p.availableForTrade ? 0.9 : 1);
  }, 0);
  return Math.round(total * 10) / 10;
}

export interface SquadNeed {
  role: PlayerRole;
  count: number;
  urgency: 'LOW' | 'MED' | 'HIGH';
  reason: string;
}

/** How many players of each role a balanced 25-man squad wants. */
const ROLE_TARGETS: Record<PlayerRole, number> = {
  OPENER: 3,
  TOP_ORDER: 4,
  MIDDLE_ORDER: 4,
  FINISHER: 2,
  WICKETKEEPER: 2,
  ALL_ROUNDER_PACE: 2,
  ALL_ROUNDER_SPIN: 2,
  PACE_BOWLER: 4,
  SPIN_BOWLER: 3,
};

const BOWLER_ROLES: PlayerRole[] = [
  'PACE_BOWLER',
  'SPIN_BOWLER',
  'ALL_ROUNDER_PACE',
  'ALL_ROUNDER_SPIN',
];
const BATTER_ROLES: PlayerRole[] = [
  'OPENER',
  'TOP_ORDER',
  'MIDDLE_ORDER',
  'FINISHER',
  'ALL_ROUNDER_PACE',
  'ALL_ROUNDER_SPIN',
];

export function countRole(squadIds: string[], players: Record<string, Player>, role: PlayerRole): number {
  return squadIds.filter((id) => players[id]?.role === role).length;
}

export function countBowlers(squadIds: string[], players: Record<string, Player>): number {
  return squadIds.filter((id) => {
    const p = players[id];
    return p && isBowlerOption(p);
  }).length;
}

export function countKeepers(squadIds: string[], players: Record<string, Player>): number {
  return squadIds.filter((id) => {
    const p = players[id];
    return p && (p.role === 'WICKETKEEPER' || p.fielding.wicketkeeping >= 55);
  }).length;
}

/** Analyse a squad and return prioritised holes the team should look to fill. */
export function analyzeSquadHoles(
  team: Team,
  players: Record<string, Player>,
  leagueContext: { medianSeasonRuns: number; medianSeasonWickets: number } | null = null,
): SquadNeed[] {
  const squad = team.squadIds;
  const needs: SquadNeed[] = [];

  const add = (role: PlayerRole, count: number, urgency: SquadNeed['urgency'], reason: string) => {
    if (count > 0) needs.push({ role, count, urgency, reason });
  };

  // Hard roster requirements first.
  const wkCount = countKeepers(squad, players);
  if (wkCount < 1) add('WICKETKEEPER', 1, 'HIGH', 'No recognised wicketkeeper in squad.');
  else if (wkCount === 1) add('WICKETKEEPER', 1, 'MED', 'Only one wicketkeeper; no cover.');

  const bowlCount = countBowlers(squad, players);
  if (bowlCount < 5) add('PACE_BOWLER', 5 - bowlCount, 'HIGH', `Bowling depth thin (${bowlCount} options).`);
  else if (bowlCount < 6) add('SPIN_BOWLER', 1, 'MED', 'Could use another bowling option.');

  // Role coverage vs targets.
  for (const role of Object.keys(ROLE_TARGETS) as PlayerRole[]) {
    const have = countRole(squad, players, role);
    const target = ROLE_TARGETS[role];
    if (have >= target) continue;
    let urgency: SquadNeed['urgency'] = 'LOW';
    if (role === 'WICKETKEEPER') urgency = 'MED';
    else if (BOWLER_ROLES.includes(role) && bowlCount < 6) urgency = 'HIGH';
    else if (BATTER_ROLES.includes(role) && have === 0) urgency = 'HIGH';
    add(role, target - have, urgency, `Only ${have} of ${target} desired ${role.replace('_', ' ')}s.`);
  }

  // Season performance analysis: if the team under-performed with bat or ball,
  // prioritise filling those holes so the squad is rebalanced next season.
  if (leagueContext) {
    const teamRuns = squad.reduce((s, id) => s + (players[id]?.seasonStats.runs ?? 0), 0);
    const teamWickets = squad.reduce((s, id) => s + (players[id]?.seasonStats.wickets ?? 0), 0);
    const battingWeak = teamRuns < leagueContext.medianSeasonRuns * 0.85;
    const bowlingWeak = teamWickets < leagueContext.medianSeasonWickets * 0.85;

    if (battingWeak) {
      const batNeed = needs.find((n) => BATTER_ROLES.includes(n.role));
      if (batNeed) batNeed.urgency = 'HIGH';
      else add('TOP_ORDER', 1, 'HIGH', 'Team under-performed with the bat this season.');
    }
    if (bowlingWeak) {
      const bowlNeed = needs.find((n) => BOWLER_ROLES.includes(n.role));
      if (bowlNeed) bowlNeed.urgency = 'HIGH';
      else add('PACE_BOWLER', 1, 'HIGH', 'Team under-performed with the ball this season.');
    }
  }

  // Sort: HIGH first, then by count descending.
  const rank = { HIGH: 0, MED: 1, LOW: 2 };
  return needs.sort((a, b) => rank[a.urgency] - rank[b.urgency] || b.count - a.count);
}

/** League-wide season performance medians, used to spot under-performing teams. */
export function computeLeagueSeasonContext(state: GameState): { medianSeasonRuns: number; medianSeasonWickets: number } {
  const rows = Object.values(state.teams).map((t) => ({
    runs: t.squadIds.reduce((s, id) => s + (state.players[id]?.seasonStats.runs ?? 0), 0),
    wickets: t.squadIds.reduce((s, id) => s + (state.players[id]?.seasonStats.wickets ?? 0), 0),
  }));
  const median = (vals: number[]) => {
    const s = [...vals].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  return { medianSeasonRuns: median(rows.map((r) => r.runs)), medianSeasonWickets: median(rows.map((r) => r.wickets)) };
}

/** Structural validation only (ownership, cap, purse). No one-sided value rule. */
function validateTradeDetails(
  state: GameState,
  fromTeamId: string,
  toTeamId: string,
  offeredIds: string[],
  requestedIds: string[],
  cashCr: number,
  opts: TradeOptions = {},
): { ok: boolean; error?: string } {
  const fromTeam = state.teams[fromTeamId];
  const toTeam = state.teams[toTeamId];
  if (!fromTeam || !toTeam || fromTeamId === toTeamId) return { ok: false, error: 'Invalid trade teams.' };
  if (!state.tradeWindowOpen) return { ok: false, error: 'Trade window is closed.' };
  if (offeredIds.length === 0 && requestedIds.length === 0) {
    return { ok: false, error: 'Select at least one player.' };
  }
  if (offeredIds.length > MAX_PLAYERS_PER_SIDE || requestedIds.length > MAX_PLAYERS_PER_SIDE) {
    return { ok: false, error: `At most ${MAX_PLAYERS_PER_SIDE} players per side.` };
  }
  if (new Set(offeredIds).size !== offeredIds.length || new Set(requestedIds).size !== requestedIds.length) {
    return { ok: false, error: 'A player is listed twice.' };
  }
  if (!Number.isFinite(cashCr)) return { ok: false, error: 'Invalid cash amount.' };
  if (offeredIds.length === 0 && cashCr <= 0) {
    return { ok: false, error: 'A cash purchase needs a positive cash offer.' };
  }
  if (requestedIds.length === 0 && cashCr >= 0) {
    return { ok: false, error: 'Selling players for cash needs a price (cash received).' };
  }
  for (const id of offeredIds) {
    if (!fromTeam.squadIds.includes(id) || toTeam.squadIds.includes(id) || state.players[id]?.contract.teamId !== fromTeamId) {
      return { ok: false, error: 'An offered player is no longer in the sending squad.' };
    }
  }
  for (const id of requestedIds) {
    if (!toTeam.squadIds.includes(id) || fromTeam.squadIds.includes(id) || state.players[id]?.contract.teamId !== toTeamId) {
      return { ok: false, error: 'A requested player is no longer in the receiving squad.' };
    }
  }
  const offeredSalary = offeredIds.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  const requestedSalary = requestedIds.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  const pre = isPreAuction(state);
  const relaxed = (teamId: string) => pre && !(opts.strictTeamIds ?? []).includes(teamId);
  const newFromPurse = fromTeam.finances.purseRemainingCr + offeredSalary - requestedSalary - cashCr;
  const newToPurse = toTeam.finances.purseRemainingCr + requestedSalary - offeredSalary + cashCr;
  if (!relaxed(fromTeamId) && newFromPurse < -0.01) return { ok: false, error: `${fromTeam.shortName} purse would go negative.` };
  if (!relaxed(toTeamId) && newToPurse < -0.01) return { ok: false, error: `${toTeam.shortName} cannot absorb the salary.` };
  const newFromSquad = fromTeam.squadIds.filter((id) => !offeredIds.includes(id)).concat(requestedIds);
  const newToSquad = toTeam.squadIds.filter((id) => !requestedIds.includes(id)).concat(offeredIds);
  if ((!relaxed(fromTeamId) && newFromSquad.length > MAX_SQUAD_SIZE) || (!relaxed(toTeamId) && newToSquad.length > MAX_SQUAD_SIZE)) {
    return { ok: false, error: 'Squad would exceed 25 players.' };
  }
  const fromOverseas = newFromSquad.filter((id) => state.players[id]?.isOverseas).length;
  const toOverseas = newToSquad.filter((id) => state.players[id]?.isOverseas).length;
  if (!relaxed(fromTeamId) && fromOverseas > MAX_OVERSEAS) return { ok: false, error: `${fromTeam.shortName} would exceed overseas cap.` };
  if (!relaxed(toTeamId) && toOverseas > MAX_OVERSEAS) return { ok: false, error: `${toTeam.shortName} would exceed overseas cap.` };
  if (newFromSquad.length < Math.min(MIN_SQUAD_SIZE, fromTeam.squadIds.length)) {
    return { ok: false, error: `${fromTeam.shortName} would drop below ${MIN_SQUAD_SIZE} players.` };
  }
  if (newToSquad.length < Math.min(MIN_SQUAD_SIZE, toTeam.squadIds.length)) {
    return { ok: false, error: `${toTeam.shortName} would drop below ${MIN_SQUAD_SIZE} players.` };
  }
  const toKeepers = countKeepers(newToSquad, state.players);
  const toBowlers = countBowlers(newToSquad, state.players);
  const fromKeepers = countKeepers(newFromSquad, state.players);
  const fromBowlers = countBowlers(newFromSquad, state.players);
  // AI clubs also keep a backup keeper (one injury must not leave them without a legal XI).
  const minKeepers = (team: Team, currentSquad: string[]) =>
    team.isUserControlled ? 1 : Math.min(2, countKeepers(currentSquad, state.players));
  if (toKeepers < Math.max(1, minKeepers(toTeam, toTeam.squadIds)) || toBowlers < 5) return { ok: false, error: `${toTeam.shortName} would lose keeper/bowling depth.` };
  if (fromKeepers < Math.max(1, minKeepers(fromTeam, fromTeam.squadIds)) || fromBowlers < 5) return { ok: false, error: `${fromTeam.shortName} would lose keeper/bowling depth.` };
  return { ok: true, newFromSquad, newToSquad, newFromPurse, newToPurse } as any;
}

interface ValidatedTrade extends ReturnType<typeof validateTradeDetails> {
  newFromSquad: string[];
  newToSquad: string[];
  newFromPurse: number;
  newToPurse: number;
}

/** Symmetric fairness check: is the offered package worth roughly what's requested? */
export function evaluateTradeFairness(
  state: GameState,
  fromTeamId: string,
  toTeamId: string,
  offeredIds: string[],
  requestedIds: string[],
  cashCr: number,
  opts: TradeOptions = {},
): { ok: boolean; reason: string; fairness: number; offeredVal: number; requestedVal: number } {
  const fromTeam = state.teams[fromTeamId];
  const toTeam = state.teams[toTeamId];
  const validation = validateTradeDetails(state, fromTeamId, toTeamId, offeredIds, requestedIds, cashCr, opts);
  if (!validation.ok) return { ok: false, reason: validation.error!, fairness: 0, offeredVal: 0, requestedVal: 0 };

  const offeredVal = offeredIds.reduce((s, id) => s + getTradePlayerValue(state.players[id]!), 0);
  const playersRequestedVal = requestedIds.reduce((s, id) => {
    const p = state.players[id];
    if (!p) return s;
    const baseVal = getTradePlayerValue(p);
    return s + (p.availableForTrade ? baseVal * 0.9 : baseVal);
  }, 0);

  const isCashBuy = offeredIds.length === 0;   // fromTeam buys players for cash
  const isCashSell = requestedIds.length === 0; // fromTeam sells players for cash
  let offeredTotal: number;
  let requestedVal: number;
  if (isCashBuy) {
    offeredTotal = cashCr * CASH_TO_VALUE;
    requestedVal = playersRequestedVal;
  } else if (isCashSell) {
    offeredTotal = offeredVal;
    requestedVal = -cashCr * CASH_TO_VALUE; // the price asked
  } else {
    const cappedCashVal = Math.min(cashCr * 10, playersRequestedVal * CASH_VALUE_CAP);
    offeredTotal = offeredVal + cappedCashVal;
    requestedVal = playersRequestedVal;
  }
  const fairness = requestedVal > 0 ? offeredTotal / requestedVal : 0;

  // Cornerstone protection: don't strip a franchise's top-2 or captain unless value matches.
  const toSorted = [...toTeam.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(b!) - getPlayerOverall(a!));
  const top2Ids = new Set(toSorted.slice(0, 2).map((p) => p!.id));
  const bestOfferedOvr = offeredIds.length ? Math.max(...offeredIds.map((id) => getPlayerOverall(state.players[id]!))) : -Infinity;
  for (const reqId of requestedIds) {
    const reqP = state.players[reqId];
    if (!reqP) continue;
    const reqOvr = getPlayerOverall(reqP);
    const isCornerstone = reqOvr >= 83 || reqId === toTeam.captainId || top2Ids.has(reqId);
    if (!isCornerstone) continue;
    if (isCashBuy) {
      // A franchise will only sell a cornerstone for cash at a heavy premium.
      if (fairness < 1.4) {
        return {
          ok: false,
          reason: `${toTeam.shortName} will not sell ${reqP.name} for cash unless the price is at least 40% above market.`,
          fairness, offeredVal: offeredTotal, requestedVal,
        };
      }
    } else if (bestOfferedOvr < reqOvr - 2) {
      return {
        ok: false,
        reason: `${toTeam.shortName} considers ${reqP.name} untouchable without an elite player in return.`,
        fairness, offeredVal, requestedVal,
      };
    }
  }

  const minFairness = Number((FAIRNESS_MIN * (DIFFICULTY_MODIFIERS[state.difficulty ?? 'NORMAL'].tradePremium / 1.05)).toFixed(3));
  if (fairness < minFairness) {
    return {
      ok: false,
      reason: isCashBuy
        ? `${toTeam.shortName} rejected: the cash offered is only ${(fairness * 100).toFixed(0)}% of their asking price.`
        : isCashSell
          ? `${toTeam.shortName} rejected: the players are worth only ${(fairness * 100).toFixed(0)}% of the price asked.`
          : `${toTeam.shortName} rejected: the package is worth ${(fairness * 100).toFixed(0)}% of what is requested (too low).`,
      fairness, offeredVal: offeredTotal, requestedVal,
    };
  }
  // Swap deals must also be balanced; a pure cash deal has no upper limit (a buyer happily gets a bargain).
  if (!isCashBuy && !isCashSell && fairness > FAIRNESS_MAX) {
    return {
      ok: false,
      reason: `${toTeam.shortName} rejected: the package is worth ${(fairness * 100).toFixed(0)}% of what is requested (too generous / unbalanced).`,
      fairness, offeredVal, requestedVal,
    };
  }

  return { ok: true, reason: 'Trade is fair and balanced.', fairness, offeredVal: isCashBuy ? offeredTotal : offeredVal, requestedVal };
}

export function dealKind(offeredIds: string[], requestedIds: string[]): NonNullable<TradeProposal['kind']> {
  if (offeredIds.length === 0) return 'CASH_BUY';
  if (requestedIds.length === 0) return 'CASH_SELL';
  return offeredIds.length > 1 || requestedIds.length > 1 ? 'MULTI' : 'SWAP';
}

/** Execute a fair trade (fairness must already be confirmed by the caller). */
export function executeTrade(
  state: GameState,
  fromTeamId: string,
  toTeamId: string,
  offeredIds: string[],
  requestedIds: string[],
  cashCr: number,
  opts: TradeOptions = {},
): { ok: boolean; reason: string } {
  const validation = validateTradeDetails(state, fromTeamId, toTeamId, offeredIds, requestedIds, cashCr, opts) as ValidatedTrade;
  if (!validation.ok) return { ok: false, reason: validation.error! };

  const fromTeam = state.teams[fromTeamId]!;
  const toTeam = state.teams[toTeamId]!;
  const offeredIdsUnique = Array.from(new Set(offeredIds));
  const requestedIdsUnique = Array.from(new Set(requestedIds));
  // Signed: positive = fromTeam pays toTeam, negative = fromTeam receives cash.
  const cashCr2 = Number.isFinite(cashCr) ? Number(cashCr.toFixed(2)) : 0;

  const offeredSalary = offeredIdsUnique.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  const requestedSalary = requestedIdsUnique.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);

  fromTeam.squadIds = validation.newFromSquad;
  toTeam.squadIds = validation.newToSquad;
  for (const id of offeredIdsUnique) if (state.players[id]) state.players[id].contract.teamId = toTeamId;
  for (const id of requestedIdsUnique) if (state.players[id]) state.players[id].contract.teamId = fromTeamId;
  for (const id of [...offeredIdsUnique, ...requestedIdsUnique]) {
    const pl = state.players[id];
    if (pl) { pl.availableForTrade = false; pl.previousTeamId = pl.contract.teamId === toTeamId ? fromTeamId : toTeamId; }
  }

  fromTeam.finances.playerWagesCr = Number((fromTeam.finances.playerWagesCr - offeredSalary + requestedSalary).toFixed(2));
  toTeam.finances.playerWagesCr = Number((toTeam.finances.playerWagesCr - requestedSalary + offeredSalary).toFixed(2));
  fromTeam.finances.purseAdjustmentCr = Number(((fromTeam.finances.purseAdjustmentCr ?? 0) - cashCr2).toFixed(2));
  toTeam.finances.purseAdjustmentCr = Number(((toTeam.finances.purseAdjustmentCr ?? 0) + cashCr2).toFixed(2));
  recomputePurse(fromTeam);
  recomputePurse(toTeam);

  const strip = (team: Team, removed: string[]) => {
    const rm = new Set(removed);
    team.playingXIIds = team.playingXIIds.filter((id) => !rm.has(id));
    team.impactPlayerIds = team.impactPlayerIds.filter((id) => !rm.has(id));
    if (team.batFirstXIIds) team.batFirstXIIds = team.batFirstXIIds.filter((id) => !rm.has(id));
    if (team.bowlFirstXIIds) team.bowlFirstXIIds = team.bowlFirstXIIds.filter((id) => !rm.has(id));
    if (team.batFirstImpactIds) team.batFirstImpactIds = team.batFirstImpactIds.filter((id) => !rm.has(id));
    if (team.bowlFirstImpactIds) team.bowlFirstImpactIds = team.bowlFirstImpactIds.filter((id) => !rm.has(id));
    if (team.captainId && rm.has(team.captainId)) team.captainId = null;
    if (team.viceCaptainId && rm.has(team.viceCaptainId)) team.viceCaptainId = null;
    if (team.wicketkeeperId && rm.has(team.wicketkeeperId)) team.wicketkeeperId = null;
  };
  strip(fromTeam, offeredIdsUnique);
  strip(toTeam, requestedIdsUnique);

  // During the retention window the auction keeps a "retained" list per club. Keep it in step with
  // the squads, otherwise traded players come back (duplicated) or acquired players are released.
  if (state.auction.isActive && state.auction.phase === 'RETENTION') {
    const rb = state.auction.retainedByTeam;
    const drop = (teamId: string, ids: string[]) => {
      if (rb[teamId]) rb[teamId] = rb[teamId].filter((x) => !ids.includes(x));
    };
    const add = (teamId: string, ids: string[]) => {
      if (state.auction.type !== 'MINI') return; // MEGA: the manager picks retentions explicitly
      rb[teamId] = Array.from(new Set([...(rb[teamId] ?? []), ...ids]));
    };
    drop(fromTeamId, offeredIdsUnique); drop(toTeamId, requestedIdsUnique);
    add(fromTeamId, requestedIdsUnique); add(toTeamId, offeredIdsUnique);
  }

  if (opts.record !== false) {
    state.tradeProposals.unshift({
      id: `trade_${state.clock.day}_${state.tradeProposals.length + 1}`,
      fromTeamId,
      toTeamId,
      offeredPlayerIds: offeredIdsUnique,
      requestedPlayerIds: requestedIdsUnique,
      cashAdjustmentCr: cashCr2,
      status: 'ACCEPTED',
      dayCreated: state.clock.day,
      kind: dealKind(offeredIdsUnique, requestedIdsUnique),
    });
  }
  bulletin(state,fromTeam.shortName+' and '+toTeam.shortName+' complete a trade',[...offeredIdsUnique,...requestedIdsUnique].map(id=>state.players[id].name+' to '+state.teams[state.players[id].contract.teamId!].shortName).join(' · '))
  gameEvents.emit('TRADE_COMPLETED', { fromTeamId, toTeamId });

  return { ok: true, reason: `Trade completed between ${fromTeam.shortName} and ${toTeam.shortName}.` };
}

/** Respond to a pending trade offer (used by AI auto-response and the user). */
export function respondToTradeOffer(
  state: GameState,
  proposalId: string,
  accept: boolean,
): { ok: boolean; reason: string; proposal?: TradeProposal } {
  const idx = state.tradeProposals.findIndex((p) => p.id === proposalId);
  if (idx === -1) return { ok: false, reason: 'Trade offer not found.' };
  const proposal = state.tradeProposals[idx];
  if (proposal.status !== 'PENDING') return { ok: false, reason: 'Trade offer already resolved.' };

  if (!accept) {
    proposal.status = 'REJECTED';
    return { ok: true, reason: 'Trade offer rejected.', proposal };
  }

  const res = executeTrade(
    state,
    proposal.fromTeamId,
    proposal.toTeamId,
    proposal.offeredPlayerIds,
    proposal.requestedPlayerIds,
    proposal.cashAdjustmentCr,
    { ...aiStrict(state, proposal.fromTeamId, proposal.toTeamId), record: false },
  );
  if (!res.ok) {
    proposal.status = 'REJECTED';
    return { ok: false, reason: res.reason, proposal };
  }
  proposal.status = 'ACCEPTED';
  return { ok: true, reason: 'Trade offer accepted.', proposal };
}

/** Pick a player the owning team can spare (not a cornerstone/captain, preferably surplus role). */
function pickSparePlayer(
  state: GameState,
  teamId: string,
  avoidRoles: PlayerRole[] = [],
): string | null {
  const team = state.teams[teamId];
  if (!team) return null;
  const sorted = [...team.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(a!) - getPlayerOverall(b!)); // lowest OVR first = most expendable
  const top2 = new Set([...team.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(b!) - getPlayerOverall(a!))
    .slice(0, 2)
    .map((p) => p!.id));
  for (const p of sorted) {
    if (!p) continue;
    if (p.id === team.captainId || top2.has(p.id)) continue;
    if (avoidRoles.includes(p.role)) continue;
    // Don't leave the team short of keepers/bowlers.
    const trialSquad = team.squadIds.filter((id) => id !== p.id);
    if (countKeepers(trialSquad, state.players) < Math.min(2, countKeepers(team.squadIds, state.players))) continue;
    if (countBowlers(trialSquad, state.players) < 5) continue;
    return p.id;
  }
  return null;
}

/** Pick a desirable player from another team to request (fills a hole, not their cornerstone). */
function pickTargetPlayer(
  state: GameState,
  fromTeamId: string,
  toTeamId: string,
  wantedRole: PlayerRole,
): string | null {
  const toTeam = state.teams[toTeamId];
  const fromTeam = state.teams[fromTeamId];
  if (!toTeam || !fromTeam) return null;
  const candidates = toTeam.squadIds
    .map((id) => state.players[id])
    .filter(Boolean)
    .filter((p) => p.role === wantedRole || BOWLER_ROLES.includes(wantedRole) && isBowlerOption(p))
    .filter((p) => p.id !== toTeam.captainId);
  if (candidates.length === 0) return null;
  // Prefer players stronger than what the from-team has at that role, but not the other team's top-2.
  const top2 = new Set([...toTeam.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(b!) - getPlayerOverall(a!))
    .slice(0, 2)
    .map((p) => p!.id));
  const nonCornerstone = candidates.filter((p) => !top2.has(p.id) && getPlayerOverall(p) < 83);
  const pool = nonCornerstone.length > 0 ? nonCornerstone : candidates;
  // Pick the strongest spare the from-team can afford roughly; choose by OVR descending with some randomness handled by caller.
  return pool.sort((a, b) => getPlayerOverall(b!) - getPlayerOverall(a!))[0]?.id ?? null;
}

type OfferPlan = {
  fromTeamId: string;
  toTeamId: string;
  offeredIds: string[];
  requestedIds: string[];
  cashCr: number; // signed: positive = fromTeam pays toTeam
  note: string;
};

const roundTo = (n: number, step = 0.1) => Math.round(n / step) * step;

/** Players on `teamId` that another club could reasonably ask for (never captain / top-2). */
function tradableTargets(state: GameState, teamId: string, wantedRole: PlayerRole, preferListed: boolean): Player[] {
  const team = state.teams[teamId];
  if (!team) return [];
  const top2 = new Set([...team.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(b!) - getPlayerOverall(a!))
    .slice(0, 2)
    .map((p) => p!.id));
  return team.squadIds
    .map((id) => state.players[id]!)
    .filter(Boolean)
    .filter((p) => p.role === wantedRole || (BOWLER_ROLES.includes(wantedRole) && isBowlerOption(p)))
    .filter((p) => p.id !== team.captainId && !top2.has(p.id) && getPlayerOverall(p) < 83 && !p.injury)
    .sort((a, b) => {
      if (preferListed && !!a.availableForTrade !== !!b.availableForTrade) return a.availableForTrade ? -1 : 1;
      return getPlayerOverall(b) - getPlayerOverall(a);
    });
}

/** Try to build one fair offer from an AI club to `target`, in a randomly chosen shape. */
function buildAiOfferTo(
  state: GameState,
  team: Team,
  target: Team,
  wantedRole: PlayerRole,
  rng: SeededRNG,
): OfferPlan | null {
  const candidates = tradableTargets(state, target.id, wantedRole, target.isUserControlled);
  if (candidates.length === 0) return null;
  // Mostly the best candidate, sometimes the next one so offers vary.
  const reqP = candidates[Math.min(candidates.length - 1, rng.chance(0.35) ? 1 : 0)];
  const reqVal = getTradePlayerValue(reqP);
  const shapes = rng.shuffle(['CASH_BUY', 'SWAP', 'MULTI'] as const);

  for (const shape of shapes) {
    if (shape === 'CASH_BUY') {
      const price = roundTo(cashValueCr(reqP) * (reqP.availableForTrade ? 1 : 1.05 + rng.next() * 0.1));
      if (price > team.finances.purseRemainingCr - reqP.contract.salaryCr) continue;
      const plan: OfferPlan = {
        fromTeamId: team.id, toTeamId: target.id, offeredIds: [], requestedIds: [reqP.id], cashCr: price,
        note: `${team.shortName} are prepared to pay ₹${price.toFixed(1)} Cr cash for ${reqP.name} (${formatRoleShort(reqP)}).`,
      };
      if (evaluateTradeFairness(state, plan.fromTeamId, plan.toTeamId, [], plan.requestedIds, price, aiStrict(state, plan.fromTeamId, plan.toTeamId)).ok) return plan;
    } else if (shape === 'SWAP') {
      const offeredId = pickSparePlayer(state, team.id, [wantedRole]);
      if (!offeredId) continue;
      const offP = state.players[offeredId]!;
      const gap = reqVal - getTradePlayerValue(offP);
      let cash = gap > 0 ? Math.min(5, roundTo(gap * 0.06 * (10 / 10))) : -Math.min(5, roundTo(-gap * 0.06));
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = evaluateTradeFairness(state, team.id, target.id, [offeredId], [reqP.id], cash, aiStrict(state, team.id, target.id));
        if (res.ok) {
          return {
            fromTeamId: team.id, toTeamId: target.id, offeredIds: [offeredId], requestedIds: [reqP.id], cashCr: cash,
            note: `${team.shortName} want ${reqP.name} and offer ${offP.name}${cash > 0 ? ` plus ₹${cash.toFixed(1)} Cr` : cash < 0 ? ` and ask for ₹${(-cash).toFixed(1)} Cr back` : ''}.`,
          };
        }
        // Nudge cash toward the middle of the fairness band and retry once.
        const needed = reqVal * ((FAIRNESS_MIN + FAIRNESS_MAX) / 2) - getTradePlayerValue(offP);
        cash = Math.max(-5, Math.min(5, roundTo(needed / 10)));
      }
    } else {
      const first = pickSparePlayer(state, team.id, [wantedRole]);
      if (!first) continue;
      const rest = { ...state, teams: { ...state.teams, [team.id]: { ...team, squadIds: team.squadIds.filter((id) => id !== first) } } } as GameState;
      const second = pickSparePlayer(rest, team.id, [wantedRole]);
      if (!second) continue;
      const offered = [first, second];
      const sum = offered.reduce((s, id) => s + getTradePlayerValue(state.players[id]!), 0);
      const cash = sum < reqVal ? Math.min(5, roundTo((reqVal - sum) / 10)) : 0;
      if (evaluateTradeFairness(state, team.id, target.id, offered, [reqP.id], cash, aiStrict(state, team.id, target.id)).ok) {
        const names = offered.map((id) => state.players[id]!.name).join(' & ');
        return {
          fromTeamId: team.id, toTeamId: target.id, offeredIds: offered, requestedIds: [reqP.id], cashCr: cash,
          note: `${team.shortName} offer ${names}${cash > 0 ? ` plus ₹${cash.toFixed(1)} Cr` : ''} for ${reqP.name}.`,
        };
      }
    }
  }
  return null;
}

function formatRoleShort(p: Player): string {
  return p.role.replace(/_/g, ' ').toLowerCase();
}

/** Lapse offers that are past their deadline (or all of them when the window has closed). */
export function expireStaleTradeOffers(state: GameState): number {
  let n = 0;
  for (const tr of state.tradeProposals) {
    if (tr.status !== 'PENDING') continue;
    const stale = !state.tradeWindowOpen || (tr.expiresDay !== undefined && state.clock.day > tr.expiresDay);
    if (stale) { tr.status = 'EXPIRED'; n++; }
  }
  return n;
}

/**
 * AI-initiated offers. Runs every few days while the trade window is open (not once per season).
 * Clubs with holes shop around; the user's club is a first-class target, especially for players
 * the user has listed as available.
 */
export function generateAiTradeOffers(state: GameState, rng: SeededRNG, force = false): TradeProposal[] {
  if (!state.tradeWindowOpen || state.auction.isActive) return [];
  const stamp = state.clock.seasonNumber * 1000 + state.clock.day;
  if (!force && state.aiTradeOffersLastDay !== undefined && stamp - state.aiTradeOffersLastDay < OFFER_COOLDOWN_DAYS) return [];
  state.aiTradeOffersLastDay = stamp;
  state.aiTradeOffersSeason = state.clock.seasonNumber;

  const context = computeLeagueSeasonContext(state);
  const created: TradeProposal[] = [];
  const countPendingToUser = () =>
    state.tradeProposals.filter((p) => p.status === 'PENDING' && p.toTeamId === state.userTeamId).length;

  const aiTeams = rng.shuffle(Object.values(state.teams).filter((t) => !t.isUserControlled));
  const user = state.teams[state.userTeamId];

  for (const team of aiTeams) {
    if (created.length >= MAX_AI_OFFERS_PER_ROUND) break;
    if (!rng.chance(0.55)) continue;
    const needs = analyzeSquadHoles(team, state.players, context);
    if (needs.length === 0) continue;
    const wantedRole = needs[0].role;

    // Target order: the user first about half the time (if they have room in their inbox), then random clubs.
    const others = rng.shuffle(Object.values(state.teams).filter((t) => t.id !== team.id));
    if (user && rng.chance(0.5)) others.sort((a, b) => Number(b.isUserControlled) - Number(a.isUserControlled));

    for (const target of others) {
      if (target.isUserControlled && countPendingToUser() >= MAX_PENDING_OFFERS_TO_USER) continue;
      const alreadyPending = state.tradeProposals.some(
        (p) => p.status === 'PENDING' && p.fromTeamId === team.id && p.toTeamId === target.id,
      );
      if (alreadyPending) continue;
      const plan = buildAiOfferTo(state, team, target, wantedRole, rng);
      if (!plan) continue;

      const proposal: TradeProposal = {
        id: `trade_${state.clock.day}_${state.tradeProposals.length + 1}`,
        fromTeamId: plan.fromTeamId,
        toTeamId: plan.toTeamId,
        offeredPlayerIds: plan.offeredIds,
        requestedPlayerIds: plan.requestedIds,
        cashAdjustmentCr: plan.cashCr,
        status: 'PENDING',
        dayCreated: state.clock.day,
        kind: dealKind(plan.offeredIds, plan.requestedIds),
        expiresDay: state.clock.day + OFFER_LIFETIME_DAYS,
        note: plan.note,
      };
      state.tradeProposals.unshift(proposal);
      created.push(proposal);

      if (plan.toTeamId === state.userTeamId) {
        state.inbox.unshift({
          id: `msg_trade_offer_${proposal.id}`,
          day: state.clock.day,
          seasonNumber: state.clock.seasonNumber,
          category: 'TRANSFER',
          title: `Trade offer from ${team.shortName}`,
          body: `${plan.note} The offer lapses in ${OFFER_LIFETIME_DAYS} days. Respond in Scouting & Transfers → Trade Window.`,
          isRead: false,
          actionRequired: true,
        });
      } else {
        gameEvents.emit('TRADE_OFFER_SENT', { fromTeamId: plan.fromTeamId, toTeamId: plan.toTeamId });
      }
      break; // one offer per club per round
    }
  }
  return created;
}

/** AI auto-responds to pending offers addressed to AI teams; returns number resolved. */
export function autoRespondAiOffers(state: GameState, rng: SeededRNG): number {
  let resolved = 0;
  const pending = [...state.tradeProposals].filter((p) => p.status === 'PENDING' && !state.teams[p.toTeamId]?.isUserControlled);
  for (const proposal of pending) {
    const team = state.teams[proposal.toTeamId];
    if (!team) continue;
    // AI accepts if fair AND it fills one of its holes; otherwise rejects.
    const fairness = evaluateTradeFairness(
      state,
      proposal.fromTeamId,
      proposal.toTeamId,
      proposal.offeredPlayerIds,
      proposal.requestedPlayerIds,
      proposal.cashAdjustmentCr,
      aiStrict(state, proposal.fromTeamId, proposal.toTeamId),
    );
    let accept = fairness.ok;
    if (accept) {
      const needs = analyzeSquadHoles(team, state.players);
      const requestedRoles = new Set(proposal.requestedPlayerIds.map((id) => state.players[id]?.role).filter(Boolean));
      const fillsHole = needs.some((n) => requestedRoles.has(n.role as PlayerRole));
      // Accept fair offers; slightly prefer ones that fill a hole.
      accept = fillsHole || rng.chance(0.7);
    }
    if (accept) {
      const res = executeTrade(state, proposal.fromTeamId, proposal.toTeamId, proposal.offeredPlayerIds, proposal.requestedPlayerIds, proposal.cashAdjustmentCr, { ...aiStrict(state, proposal.fromTeamId, proposal.toTeamId), record: false });
      if (res.ok) proposal.status = 'ACCEPTED';
      else proposal.status = 'REJECTED';
    } else {
      proposal.status = 'REJECTED';
    }
    resolved++;
    if (proposal.status === 'ACCEPTED') gameEvents.emit('TRADE_COMPLETED', { fromTeamId: proposal.fromTeamId, toTeamId: proposal.toTeamId });
  }
  return resolved;
}

/** AI squads manage their own training optimally each off-season: assign a focus to
 * every squad player lacking a plan, based on role and weakest attribute. */
export function assignAiTrainingPlans(team: Team, players: Record<string, Player>): number {
  let count = 0;
  for (const pid of team.squadIds) {
    const p = players[pid];
    if (!p || p.injury || team.trainingPlans[pid]) continue;
    let focus: TrainingFocus = 'NONE';
    if (p.role === 'PACE_BOWLER') {
      const w = Math.min(p.bowling.accuracy, p.bowling.deathSkill, p.bowling.seam, p.bowling.speed);
      focus = w === p.bowling.deathSkill ? 'DEATH_BOWLING' : w === p.bowling.seam ? 'BOWLING_PACE_SEAM' : 'BOWLING_ACCURACY';
    } else if (p.role === 'SPIN_BOWLER') {
      const w = Math.min(p.bowling.accuracy, p.bowling.spin, p.bowling.variations);
      focus = w === p.bowling.accuracy ? 'BOWLING_ACCURACY' : 'BOWLING_SPIN_VARIATIONS';
    } else if (p.role === 'ALL_ROUNDER_PACE' || p.role === 'ALL_ROUNDER_SPIN') {
      const batWeak = Math.min(p.batting.vsPace, p.batting.vsSpin, p.batting.power);
      const bowlWeak = Math.min(p.bowling.accuracy, p.bowling.variations, p.bowling.deathSkill);
      focus = bowlWeak < batWeak ? 'BOWLING_ALL_ROUND' : 'POWER_HITTING';
    } else {
      const w = Math.min(p.batting.vsPace, p.batting.vsSpin, p.batting.power, p.batting.timing);
      focus = w === p.batting.vsSpin ? 'BATTING_SPIN' : w === p.batting.power ? 'POWER_HITTING' : 'BATTING_PACE';
    }
    team.trainingPlans[pid] = {
      playerId: pid,
      focus,
      intensity: p.age <= 24 && p.fatigue < 35 ? 'HEAVY' : 'NORMAL',
    };
    count++;
  }
  return count;
}
