import { GameState, Player, TradeProposal } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall } from './playerUtils';
import { generatePlayer } from '../data/playerGenerator';
import { gameEvents } from './eventBus';
import { MAX_OVERSEAS, MAX_SQUAD_SIZE } from './auctionEngine';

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

  const proposal: TradeProposal = {
    id: `trade_${state.clock.day}_${Object.keys(state.tradeProposals).length + 1}`,
    fromTeamId,
    toTeamId,
    offeredPlayerIds,
    requestedPlayerIds,
    cashAdjustmentCr,
    status: 'REJECTED',
    dayCreated: state.clock.day,
  };

  if (!state.tradeWindowOpen) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: 'The trade window is currently closed.', proposal };
  }

  const offeredVal =
    offeredPlayerIds.reduce((s, id) => {
      const p = state.players[id];
      return s + (p ? getPlayerOverall(p) + (p.age <= 24 ? 4 : 0) : 0);
    }, 0) +
    cashAdjustmentCr * 2.5;

  const requestedVal = requestedPlayerIds.reduce((s, id) => {
    const p = state.players[id];
    return s + (p ? getPlayerOverall(p) + (p.age <= 24 ? 4 : 0) : 0);
  }, 0);

  if (offeredVal < requestedVal - 3) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: `${toTeam.shortName} rejected: offered package falls short of fair value.`, proposal };
  }

  // Check overseas & squad limits
  const newToSquadSize = toTeam.squadIds.length - requestedPlayerIds.length + offeredPlayerIds.length;
  const newFromSquadSize = fromTeam.squadIds.length - offeredPlayerIds.length + requestedPlayerIds.length;
  if (newToSquadSize > MAX_SQUAD_SIZE || newFromSquadSize > MAX_SQUAD_SIZE) {
    state.tradeProposals.unshift(proposal);
    return { accepted: false, reason: 'Squad size would exceed 25 players.', proposal };
  }

  // Execute trade
  proposal.status = 'ACCEPTED';
  fromTeam.squadIds = fromTeam.squadIds.filter((id) => !offeredPlayerIds.includes(id)).concat(requestedPlayerIds);
  toTeam.squadIds = toTeam.squadIds.filter((id) => !requestedPlayerIds.includes(id)).concat(offeredPlayerIds);

  for (const id of offeredPlayerIds) {
    if (state.players[id]) state.players[id].contract.teamId = toTeamId;
  }
  for (const id of requestedPlayerIds) {
    if (state.players[id]) state.players[id].contract.teamId = fromTeamId;
  }

  fromTeam.finances.purseRemainingCr = Number((fromTeam.finances.purseRemainingCr - cashAdjustmentCr).toFixed(2));
  toTeam.finances.purseRemainingCr = Number((toTeam.finances.purseRemainingCr + cashAdjustmentCr).toFixed(2));

  fromTeam.playingXIIds = fromTeam.playingXIIds.filter((id) => !offeredPlayerIds.includes(id));
  toTeam.playingXIIds = toTeam.playingXIIds.filter((id) => !requestedPlayerIds.includes(id));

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
