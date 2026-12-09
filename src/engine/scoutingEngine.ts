import { GameState, Player, TradeProposal } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall, isBowlerOption } from './playerUtils';
import { generatePlayer } from '../data/playerGenerator';
import { gameEvents } from './eventBus';
import { MAX_OVERSEAS, MAX_SQUAD_SIZE } from './auctionEngine';

export function getTradePlayerValue(p: Player): number {
  const ovr = getPlayerOverall(p);
  const base = Math.pow(Math.max(1, ovr - 45), 1.65);
  const ageMult = p.age <= 24 ? 1.08 : p.age >= 35 ? 0.90 : 1.0;
  return base * ageMult;
}

export function processDailyScouting(state: GameState, rng: SeededRNG): void {
  const userTeam = state.teams[state.userTeamId];
  if (!userTeam) return;

  const freePool = state.domesticPoolIds
    .map((id) => state.players[id])
    .filter((p) => p && !p.isRetired && p.contract.teamId === null);

  for (const scout of userTeam.scouts) {
    if (!scout.assignedPool) continue;
    // Filter pool by scout assignment
    const matches = freePool.filter((p) => {
      if (scout.assignedPool === 'OVERSEAS_T20') return p.isOverseas;
      if (scout.assignedPool === 'U19') return !p.isOverseas && p.age <= 20;
      return !p.isOverseas;
    });

    if (matches.length === 0) continue;

    // Update 4 players per day per scout
    for (let i = 0; i < 4; i++) {
      const target = rng.pick(matches);
      const existing = state.scoutReports[target.id];
      const currentKnowledge = existing?.knowledgeLevel ?? 0;
      if (currentKnowledge >= 100) continue;

      const gain = Math.round(8 + (scout.judgingAbility - 60) * 0.25);
      const newKnowledge = Math.min(100, currentKnowledge + gain);
      const trueOvr = getPlayerOverall(target);
      const truePot = target.hidden.potential;

      // Narrow uncertainty range as knowledge approaches 100
      const spreadOvr = Math.max(0, Math.round(((100 - newKnowledge) / 100) * 14 * (1 - (scout.judgingAbility - 50) * 0.005)));
      const spreadPot = Math.max(1, Math.round(((100 - newKnowledge) / 100) * 18 * (1 - (scout.judgingPotential - 50) * 0.005)));

      state.scoutReports[target.id] = {
        playerId: target.id,
        knowledgeLevel: newKnowledge,
        estimatedOverallMin: Math.max(40, trueOvr - spreadOvr),
        estimatedOverallMax: Math.min(98, trueOvr + spreadOvr),
        estimatedPotentialMin: Math.max(45, truePot - spreadPot),
        estimatedPotentialMax: Math.min(99, truePot + spreadPot),
        lastUpdatedDay: state.clock.day,
        notes:
          truePot >= 84
            ? 'High-ceiling prospect with strong IPL potential.'
            : trueOvr >= 74
            ? 'Ready-made squad contributor.'
            : 'Developing domestic depth option.',
      };
    }
  }
}

export function generateYouthIntake(state: GameState, rng: SeededRNG, count = 25): Player[] {
  const newPlayers: Player[] = [];
  const usedNames = new Set(Object.values(state.players).map((p) => p.name));
  let idx = Object.keys(state.players).length + 1;

  for (let i = 0; i < count; i++) {
    const pid = `p_regen_${state.clock.seasonNumber}_${idx++}`;
    const player = generatePlayer(rng, pid, {
      tier: i < 5 ? 'DOMESTIC' : 'YOUTH',
      isOverseas: i < 4 ? true : false,
      usedNames,
    });
    state.players[pid] = player;
    state.domesticPoolIds.push(pid);
    newPlayers.push(player);
  }
  return newPlayers;
}

export function evaluateAndSubmitTrade(
  state: GameState,
  fromTeamId: string,
  toTeamId: string,
  offeredPlayerIds: string[],
  requestedPlayerIds: string[],
  cashAdjustmentCr: number
): { accepted: boolean; reason: string; proposal: TradeProposal } {
  const fromTeam = state.teams[fromTeamId];
  const toTeam = state.teams[toTeamId];
  const offeredIds = Array.from(new Set(offeredPlayerIds));
  const requestedIds = Array.from(new Set(requestedPlayerIds));
  const cashCr = Number.isFinite(cashAdjustmentCr) ? Math.max(0, Number(cashAdjustmentCr.toFixed(2))) : 0;

  const proposal: TradeProposal = {
    id: `trade_${state.clock.day}_${state.tradeProposals.length + 1}`,
    fromTeamId,
    toTeamId,
    offeredPlayerIds: offeredIds,
    requestedPlayerIds: requestedIds,
    cashAdjustmentCr: cashCr,
    status: 'REJECTED',
    dayCreated: state.clock.day,
  };

  if (!state.tradeWindowOpen) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: 'The trade window is currently closed.', proposal };
  }

  if (!fromTeam || !toTeam || fromTeamId === toTeamId) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: 'Invalid trade teams.', proposal };
  }

  if (offeredIds.length === 0 || requestedIds.length === 0) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: 'Select at least one player from each team.', proposal };
  }

  // Ownership & anti-duplication validation
  for (const id of offeredIds) {
    if (!fromTeam.squadIds.includes(id) || toTeam.squadIds.includes(id) || state.players[id]?.contract.teamId !== fromTeamId) {
      state.tradeProposals.unshift(proposal);
      return { accepted: false, reason: 'One or more offered players are no longer in your squad.', proposal };
    }
  }
  for (const id of requestedIds) {
    if (!toTeam.squadIds.includes(id) || fromTeam.squadIds.includes(id) || state.players[id]?.contract.teamId !== toTeamId) {
      state.tradeProposals.unshift(proposal);
      return { accepted: false, reason: 'One or more requested players are no longer in the target squad.', proposal };
    }
  }

  // Purse validation (including salary difference + cash)
  const offeredSalary = offeredIds.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  const requestedSalary = requestedIds.reduce((s, id) => s + (state.players[id]?.contract.salaryCr ?? 0), 0);
  const newFromPurse = fromTeam.finances.purseRemainingCr + offeredSalary - requestedSalary - cashCr;
  const newToPurse = toTeam.finances.purseRemainingCr + requestedSalary - offeredSalary + cashCr;
  if (newFromPurse < 0) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: `Insufficient purse (${fromTeam.shortName} would drop below 0 Cr).`, proposal };
  }
  if (newToPurse < 0) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: `${toTeam.shortName} cannot absorb the extra salary cap hit.`, proposal };
  }

  // Squad size & overseas limits
  const newFromSquad = fromTeam.squadIds.filter((id) => !offeredIds.includes(id)).concat(requestedIds);
  const newToSquad = toTeam.squadIds.filter((id) => !requestedIds.includes(id)).concat(offeredIds);
  if (newToSquad.length > MAX_SQUAD_SIZE || newFromSquad.length > MAX_SQUAD_SIZE) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: 'Squad size would exceed 25 players.', proposal };
  }
  const fromOverseas = newFromSquad.filter((id) => state.players[id]?.isOverseas).length;
  const toOverseas = newToSquad.filter((id) => state.players[id]?.isOverseas).length;
  if (fromOverseas > MAX_OVERSEAS) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: `${fromTeam.shortName} would exceed the ${MAX_OVERSEAS}-overseas squad limit.`, proposal };
  }
  if (toOverseas > MAX_OVERSEAS) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: `${toTeam.shortName} rejected: would exceed the ${MAX_OVERSEAS}-overseas squad limit.`, proposal };
  }

  // Roster balance protection for AI team
  const toKeepers = newToSquad.filter((id) => {
    const p = state.players[id];
    return p && (p.role === 'WICKETKEEPER' || p.fielding.wicketkeeping >= 55);
  }).length;
  const toBowlers = newToSquad.filter((id) => state.players[id] && isBowlerOption(state.players[id])).length;
  if (toKeepers < 1 || toBowlers < 5) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: `${toTeam.shortName} rejected: cannot compromise wicketkeeper/bowling depth.`, proposal };
  }

  // Franchise star / untouchable protection + realistic non-linear valuation
  const toSorted = [...toTeam.squadIds]
    .map((id) => state.players[id])
    .filter(Boolean)
    .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a));
  const top2Ids = new Set(toSorted.slice(0, 2).map((p) => p.id));

  const bestOfferedOvr = Math.max(...offeredIds.map((id) => (state.players[id] ? getPlayerOverall(state.players[id]) : 0)));
  for (const reqId of requestedIds) {
    const reqP = state.players[reqId];
    if (!reqP) continue;
    const reqOvr = getPlayerOverall(reqP);
    const isFranchiseCornerstone = reqOvr >= 83 || reqId === toTeam.captainId || top2Ids.has(reqId);
    if (isFranchiseCornerstone && bestOfferedOvr < reqOvr - 2) {
      state.tradeProposals.unshift(proposal);
      return {
        accepted: false,
        reason: `${toTeam.shortName} considers ${reqP.name} (${reqOvr} OVR) untouchable without an elite ${reqOvr - 2}+ OVR player in return.`,
        proposal,
      };
    }
  }

  const offeredPlayerVal = offeredIds.reduce((s, id) => {
    const p = state.players[id];
    return s + (p ? getTradePlayerValue(p) : 0);
  }, 0);
  const requestedVal = requestedIds.reduce((s, id) => {
    const p = state.players[id];
    return s + (p ? getTradePlayerValue(p) : 0);
  }, 0);

  // Cash can bridge at most 20% of a player's value (prevents 4 Cr + bench player exploits)
  const cappedCashVal = Math.min(cashCr * 10, requestedVal * 0.20);
  const totalOfferedVal = offeredPlayerVal + cappedCashVal;

  if (totalOfferedVal < requestedVal * 1.05) {
    state.tradeProposals.unshift(proposal);
    return {
      accepted: false,
      reason: `${toTeam.shortName} rejected: offered package falls short of ${requestedIds.map((id) => state.players[id]?.name).join(', ')}'s market value.`,
      proposal,
    };
  }

  // Execute trade cleanly with zero duplication
  proposal.status = 'ACCEPTED';
  fromTeam.squadIds = Array.from(new Set(newFromSquad));
  toTeam.squadIds = Array.from(new Set(newToSquad));

  for (const id of offeredIds) {
    if (state.players[id]) state.players[id].contract.teamId = toTeamId;
  }
  for (const id of requestedIds) {
    if (state.players[id]) state.players[id].contract.teamId = fromTeamId;
  }

  fromTeam.finances.playerWagesCr = Number((fromTeam.finances.playerWagesCr - offeredSalary + requestedSalary).toFixed(2));
  toTeam.finances.playerWagesCr = Number((toTeam.finances.playerWagesCr - requestedSalary + offeredSalary).toFixed(2));
  fromTeam.finances.purseRemainingCr = Number(newFromPurse.toFixed(2));
  toTeam.finances.purseRemainingCr = Number(newToPurse.toFixed(2));

  const stripFromTeam = (team: typeof fromTeam, removed: string[]) => {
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
  stripFromTeam(fromTeam, offeredIds);
  stripFromTeam(toTeam, requestedIds);

  state.tradeProposals.unshift(proposal);
  gameEvents.emit('TRADE_COMPLETED', { fromTeamId, toTeamId });

  return { accepted: true, reason: `Trade accepted by ${toTeam.shortName}!`, proposal };
}

export function signInjuryReplacement(state: GameState, teamId: string, playerId: string): { ok: boolean; error?: string } {
  const team = state.teams[teamId];
  const player = state.players[playerId];
  if (!team || !player || player.contract.teamId !== null) {
    return { ok: false, error: 'Player is not available.' };
  }
  if (team.squadIds.length >= MAX_SQUAD_SIZE) {
    return { ok: false, error: 'Squad is already at the 25-player limit.' };
  }
  if (player.isOverseas) {
    const ov = team.squadIds.filter((id) => state.players[id]?.isOverseas).length;
    if (ov >= MAX_OVERSEAS) return { ok: false, error: 'Overseas cap (8) reached.' };
  }
  if (team.finances.purseRemainingCr < player.basePriceCr) {
    return { ok: false, error: 'Insufficient purse remaining.' };
  }

  player.contract = {
    teamId,
    salaryCr: player.basePriceCr,
    yearsRemaining: 1,
  };
  team.squadIds.push(playerId);
  team.finances.playerWagesCr = Number((team.finances.playerWagesCr + player.basePriceCr).toFixed(2));
  team.finances.purseRemainingCr = Number((team.finances.salaryCapCr - team.finances.playerWagesCr).toFixed(2));
  state.domesticPoolIds = state.domesticPoolIds.filter((id) => id !== playerId);
  gameEvents.emit('CONTRACT_SIGNED', { playerId, teamId, salaryCr: player.basePriceCr, years: 1 });
  return { ok: true };
}
