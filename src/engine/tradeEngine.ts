// AI trade & squad-hole engine for IPL Manager.
// Pure TypeScript — zero UI imports. Seeded RNG throughout so trade offers are reproducible.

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
import { MAX_OVERSEAS, MAX_SQUAD_SIZE } from './auctionEngine';
import { getTradePlayerValue } from './scoutingEngine';
import { gameEvents } from './eventBus';

const FAIRNESS_MIN = 0.90; // offered package must be worth at least 90% of what is requested
const FAIRNESS_MAX = 1.12; // ...and at most 112% (keeps offers "fair", not lopsided)
const CASH_VALUE_CAP = 0.20; // cash can bridge at most 20% of requested value
const MAX_AI_OFFERS_PER_SEASON = 8;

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
): { ok: boolean; error?: string } {
  const fromTeam = state.teams[fromTeamId];
  const toTeam = state.teams[toTeamId];
  if (!fromTeam || !toTeam || fromTeamId === toTeamId) return { ok: false, error: 'Invalid trade teams.' };
  if (!state.tradeWindowOpen) return { ok: false, error: 'Trade window is closed.' };
  if (offeredIds.length === 0 || requestedIds.length === 0) {
    return { ok: false, error: 'Select at least one player from each side.' };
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
  const newFromPurse = fromTeam.finances.purseRemainingCr + offeredSalary - requestedSalary - cashCr;
  const newToPurse = toTeam.finances.purseRemainingCr + requestedSalary - offeredSalary + cashCr;
  if (newFromPurse < -0.01) return { ok: false, error: `${fromTeam.shortName} purse would go negative.` };
  if (newToPurse < -0.01) return { ok: false, error: `${toTeam.shortName} cannot absorb the salary.` };
  const newFromSquad = fromTeam.squadIds.filter((id) => !offeredIds.includes(id)).concat(requestedIds);
  const newToSquad = toTeam.squadIds.filter((id) => !requestedIds.includes(id)).concat(offeredIds);
  if (newFromSquad.length > MAX_SQUAD_SIZE || newToSquad.length > MAX_SQUAD_SIZE) {
    return { ok: false, error: 'Squad would exceed 25 players.' };
  }
  const fromOverseas = newFromSquad.filter((id) => state.players[id]?.isOverseas).length;
  const toOverseas = newToSquad.filter((id) => state.players[id]?.isOverseas).length;
  if (fromOverseas > MAX_OVERSEAS) return { ok: false, error: `${fromTeam.shortName} would exceed overseas cap.` };
  if (toOverseas > MAX_OVERSEAS) return { ok: false, error: `${toTeam.shortName} would exceed overseas cap.` };
  const toKeepers = countKeepers(newToSquad, state.players);
  const toBowlers = countBowlers(newToSquad, state.players);
  const fromKeepers = countKeepers(newFromSquad, state.players);
  const fromBowlers = countBowlers(newFromSquad, state.players);
  if (toKeepers < 1 || toBowlers < 5) return { ok: false, error: `${toTeam.shortName} would lose keeper/bowling depth.` };
  if (fromKeepers < 1 || fromBowlers < 5) return { ok: false, error: `${fromTeam.shortName} would lose keeper/bowling depth.` };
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
): { ok: boolean; reason: string; fairness: number; offeredVal: number; requestedVal: number } {
  const fromTeam = state.teams[fromTeamId];
  const toTeam = state.teams[toTeamId];
  const validation = validateTradeDetails(state, fromTeamId, toTeamId, offeredIds, requestedIds, cashCr);
  if (!validation.ok) return { ok: false, reason: validation.error!, fairness: 0, offeredVal: 0, requestedVal: 0 };

  const offeredVal = offeredIds.reduce((s, id) => s + getTradePlayerValue(state.players[id]!), 0);
  const requestedVal = requestedIds.reduce((s, id) => {
    const p = state.players[id];
    if (!p) return s;
    const baseVal = getTradePlayerValue(p);
    return s + (p.availableForTrade ? baseVal * 0.9 : baseVal);
  }, 0);
  const cappedCashVal = Math.min(cashCr * 10, requestedVal * CASH_VALUE_CAP);
  const totalOffered = offeredVal + cappedCashVal;
  const fairness = requestedVal > 0 ? totalOffered / requestedVal : 0;

  // Cornerstone protection: don't strip a franchise's top-2 or captain unless value matches.
  const toSorted = [...toTeam.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a));
  const top2Ids = new Set(toSorted.slice(0, 2).map((p) => p!.id));
  const bestOfferedOvr = Math.max(...offeredIds.map((id) => getPlayerOverall(state.players[id]!)));
  for (const reqId of requestedIds) {
    const reqP = state.players[reqId];
    if (!reqP) continue;
    const reqOvr = getPlayerOverall(reqP);
    const isCornerstone = reqOvr >= 83 || reqId === toTeam.captainId || top2Ids.has(reqId);
    if (isCornerstone && bestOfferedOvr < reqOvr - 2) {
      return {
        ok: false,
        reason: `${toTeam.shortName} considers ${reqP.name} untouchable without an elite player in return.`,
        fairness,
        offeredVal,
        requestedVal,
      };
    }
  }

  const minFairness = Number((FAIRNESS_MIN * (DIFFICULTY_MODIFIERS[state.difficulty ?? 'NORMAL'].tradePremium / 1.05)).toFixed(3));
  if (fairness < minFairness) {
    return {
      ok: false,
      reason: `${toTeam.shortName} rejected: the package is worth ${(fairness * 100).toFixed(0)}% of what is requested (too low).`,
      fairness,
      offeredVal,
      requestedVal,
    };
  }
  if (fairness > FAIRNESS_MAX) {
    return {
      ok: false,
      reason: `${toTeam.shortName} rejected: the package is worth ${(fairness * 100).toFixed(0)}% of what is requested (too generous / unbalanced).`,
      fairness,
      offeredVal,
      requestedVal,
    };
  }

  return { ok: true, reason: 'Trade is fair and balanced.', fairness, offeredVal, requestedVal };
}

/** Execute a fair trade (fairness must already be confirmed by the caller). */
export function executeTrade(
  state: GameState,
  fromTeamId: string,
  toTeamId: string,
  offeredIds: string[],
  requestedIds: string[],
  cashCr: number,
): { ok: boolean; reason: string } {
  const validation = validateTradeDetails(state, fromTeamId, toTeamId, offeredIds, requestedIds, cashCr) as ValidatedTrade;
  if (!validation.ok) return { ok: false, reason: validation.error! };

  const fromTeam = state.teams[fromTeamId]!;
  const toTeam = state.teams[toTeamId]!;
  const offeredIdsUnique = Array.from(new Set(offeredIds));
  const requestedIdsUnique = Array.from(new Set(requestedIds));
  const cashCr2 = Number.isFinite(cashCr) ? Math.max(0, Number(cashCr.toFixed(2))) : 0;

  const offeredSalary = offeredIdsUnique.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  const requestedSalary = requestedIdsUnique.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);

  fromTeam.squadIds = validation.newFromSquad;
  toTeam.squadIds = validation.newToSquad;
  for (const id of offeredIdsUnique) if (state.players[id]) state.players[id].contract.teamId = toTeamId;
  for (const id of requestedIdsUnique) if (state.players[id]) state.players[id].contract.teamId = fromTeamId;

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

  const proposal: TradeProposal = {
    id: `trade_${state.clock.day}_${state.tradeProposals.length + 1}`,
    fromTeamId,
    toTeamId,
    offeredPlayerIds: offeredIdsUnique,
    requestedPlayerIds: requestedIdsUnique,
    cashAdjustmentCr: cashCr2,
    status: 'ACCEPTED',
    dayCreated: state.clock.day,
  };
  state.tradeProposals.unshift(proposal);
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
    if (countKeepers(trialSquad, state.players) < 1) continue;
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
  offeredId: string | null;
  requestedId: string | null;
  cashCr: number;
  reason: string;
};

/** Build a single fair trade offer plan for an AI team to fill its biggest hole. */
function buildAiOffer(
  state: GameState,
  team: Team,
  players: Record<string, Player>,
  rng: SeededRNG,
  context: { medianSeasonRuns: number; medianSeasonWickets: number },
): OfferPlan | null {
  const needs = analyzeSquadHoles(team, players, context);
  if (needs.length === 0) return null;
  const hole = needs[0];
  const wantedRole = hole.role;

  // Find a target team that has a spare player of the wanted role.
  const otherTeams = Object.values(state.teams).filter((t) => t.id !== team.id && t.id !== state.userTeamId || t.id !== team.id);
  // Include user as a possible target (AI may offer to user), and other AI teams.
  const targets = Object.values(state.teams).filter((t) => t.id !== team.id);
  rng.shuffle(targets.map((t) => t.id));

  for (const target of targets) {
    const requestedId = pickTargetPlayer(state, team.id, target.id, wantedRole);
    if (!requestedId) continue;
    const reqP = state.players[requestedId]!;
    const reqOvr = getPlayerOverall(reqP);

    // Offer one of our own expendable players of a similar role / value.
    const offeredId = pickSparePlayer(state, team.id, [wantedRole]);
    if (!offeredId) continue;
    const offP = state.players[offeredId]!;
    const offOvr = getPlayerOverall(offP);

    // Cash bridges the gap: AI pays if our player is weaker; receives if stronger.
    const offVal = getTradePlayerValue(offP);
    const reqVal = getTradePlayerValue(reqP);
    let cashCr = 0; // positive = fromTeam (AI) pays toTeam
    if (reqVal > offVal) cashCr = Math.min(5, Math.round((reqVal - offVal) * 0.6 * 10) / 10);
    else if (offVal > reqVal * 1.05) cashCr = -Math.min(5, Math.round((offVal - reqVal) * 0.6 * 10) / 10);

    const fairness = evaluateTradeFairness(state, team.id, target.id, [offeredId], [requestedId], cashCr);
    if (!fairness.ok) {
      // Retune cash once to nudge into fairness band.
      const targetVal = reqVal * (FAIRNESS_MIN + FAIRNESS_MAX) / 2;
      cashCr = Math.round((targetVal - offVal) / 10 * 10) / 10;
      cashCr = Math.max(-5, Math.min(5, cashCr));
    }
    return {
      fromTeamId: team.id,
      toTeamId: target.id,
      offeredId,
      requestedId,
      cashCr,
      reason: `${team.shortName} seeks a ${wantedRole.replace('_', ' ')} (${reqP.name}, OVR ${reqOvr}); offering ${offP.name} (OVR ${offOvr})${
        cashCr > 0 ? ` + ₹${cashCr.toFixed(1)} Cr` : cashCr < 0 ? ` + ₹${Math.abs(cashCr).toFixed(1)} Cr received` : ''
      }.`,
    };
  }
  return null;
}

/** Generate AI-initiated trade offers for this season (once per season, post-auction). */
export function generateAiTradeOffers(state: GameState, rng: SeededRNG): TradeProposal[] {
  if (state.aiTradeOffersSeason === state.clock.seasonNumber) return [];
  if (!state.tradeWindowOpen) return [];

  const context = computeLeagueSeasonContext(state);
  const created: TradeProposal[] = [];
  let made = 0;

  const aiTeams = Object.values(state.teams).filter((t) => !t.isUserControlled);
  // Order teams: those with bigger holes / worse season position first.
  const context2 = context;
  const ordered = [...aiTeams].sort((a, b) => {
    const aHoles = analyzeSquadHoles(a, state.players, context2).length;
    const bHoles = analyzeSquadHoles(b, state.players, context2).length;
    return bHoles - aHoles;
  });

  for (const team of ordered) {
    if (made >= MAX_AI_OFFERS_PER_SEASON) break;
    const plan = buildAiOffer(state, team, state.players, rng, context2);
    if (!plan) continue;
    const res = evaluateTradeFairness(
      state,
      plan.fromTeamId,
      plan.toTeamId,
      [plan.offeredId!],
      [plan.requestedId!],
      plan.cashCr,
    );
    if (!res.ok) continue;

    const proposal: TradeProposal = {
      id: `trade_${state.clock.day}_${state.tradeProposals.length + 1}`,
      fromTeamId: plan.fromTeamId,
      toTeamId: plan.toTeamId,
      offeredPlayerIds: [plan.offeredId!],
      requestedPlayerIds: [plan.requestedId!],
      cashAdjustmentCr: plan.cashCr,
      status: 'PENDING',
      dayCreated: state.clock.day,
    };
    state.tradeProposals.unshift(proposal);
    created.push(proposal);
    made++;

    // Notify the user if an AI team is offering them a trade.
    if (plan.toTeamId === state.userTeamId) {
      const fromT = state.teams[plan.fromTeamId];
      const reqP = state.players[plan.requestedId!];
      const offP = state.players[plan.offeredId!];
      state.inbox.unshift({
        id: `msg_trade_offer_${proposal.id}`,
        day: state.clock.day,
        seasonNumber: state.clock.seasonNumber,
        category: 'TRANSFER',
        title: `Trade Offer from ${fromT?.shortName}`,
        body: `${fromT?.shortName} want ${reqP?.name} (OVR ${getPlayerOverall(reqP)}) in exchange for ${offP?.name} (OVR ${getPlayerOverall(offP)})${
          plan.cashCr > 0 ? `, plus ₹${plan.cashCr.toFixed(1)} Cr from them` : plan.cashCr < 0 ? `, plus ₹${Math.abs(plan.cashCr).toFixed(1)} Cr from you` : ''
        }. Fair? Respond in the Trades screen.`,
        isRead: false,
        actionRequired: true,
      });
    } else {
      gameEvents.emit('TRADE_OFFER_SENT', { fromTeamId: plan.fromTeamId, toTeamId: plan.toTeamId });
    }
  }

  state.aiTradeOffersSeason = state.clock.seasonNumber;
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
      const res = executeTrade(state, proposal.fromTeamId, proposal.toTeamId, proposal.offeredPlayerIds, proposal.requestedPlayerIds, proposal.cashAdjustmentCr);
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
