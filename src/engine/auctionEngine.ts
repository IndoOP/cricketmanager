import { AuctionState, GameState, Player, Team } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall, isBowlerOption } from './playerUtils';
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
  if (team.squadIds.length >= MAX_SQUAD_SIZE) return false;
  if (player.isOverseas) {
    const overseasCount = team.squadIds.filter((id) => players[id]?.isOverseas).length;
    if (overseasCount >= MAX_OVERSEAS) return false;
  }
  const slotsLeftToMin = Math.max(0, MIN_SQUAD_SIZE - team.squadIds.length - 1);
  const reserveNeeded = slotsLeftToMin * 0.3;
  return team.finances.purseRemainingCr - nextBidCr >= reserveNeeded;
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

    const roleCounts: Record<string, number> = {};
    for (const p of squad) {
      roleCounts[p.role] = (roleCounts[p.role] ?? 0) + 1;
    }

    const scored = queuePlayers
      .filter((p) => !p.isOverseas || osSlotsLeft > 0)
      .map((p) => {
        const ovr = getPlayerOverall(p);
        let score = ovr;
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
    plans[team.id] = targets;
  }

  return plans;
}

export function evaluatePlayerAuctionValue(
  team: Team,
  player: Player,
  players: Record<string, Player>,
  rng: SeededRNG,
  auction?: AuctionState
): number {
  const ovr = getPlayerOverall(player);
  const baseValue = Math.max(0.2, Math.pow(Math.max(0, ovr - 56) / 10, 2.05) * 1.15);

  let mult = 1.0;
  // Age curve
  if (player.age <= 24) mult *= 1.15;
  else if (player.age >= 33) mult *= 0.78;

  // Strategy profile
  if (team.aiStrategy === 'BUY_STARS' && ovr >= 82) mult *= 1.25;
  if (team.aiStrategy === 'VALUE_HUNTER' && ovr >= 78) mult *= 0.85;
  if (team.aiStrategy === 'YOUTH_FOCUS' && player.age <= 23) mult *= 1.25;
  if (team.aiStrategy === 'BOWLING_HEAVY' && (player.role === 'PACE_BOWLER' || player.role === 'SPIN_BOWLER')) {
    mult *= 1.2;
  }

  // Positional need & squad-hole aggression
  const squad = team.squadIds.map((id) => players[id]).filter(Boolean);
  const sameRoleCount = squad.filter((p) => p.role === player.role).length;
  const wkCount = squad.filter((p) => p.role === 'WICKETKEEPER').length;
  const bowlerCount = squad.filter(isBowlerOption).length;

  if (player.role === 'WICKETKEEPER' && wkCount === 0 && ovr >= 68) {
    mult *= 1.48;
  } else if (isBowlerOption(player) && bowlerCount < 5 && ovr >= 68) {
    mult *= 1.38;
  } else if (sameRoleCount === 0) {
    mult *= 1.30;
  } else if (sameRoleCount === 1 && ovr >= 74) {
    mult *= 1.12;
  } else if (sameRoleCount >= 3) {
    mult *= 0.62;
  }

  // Scarcity boost when few quality players of this role remain in queue
  if (auction && ovr >= 74) {
    const qualityLeft = auction.playerQueue
      .map((id) => players[id])
      .filter((p) => p && p.role === player.role && getPlayerOverall(p) >= 74).length;
    if (qualityLeft <= 3 && sameRoleCount < 2) {
      mult *= 1.18;
    }
  }

  // Target-list awareness across entire auction queue
  const targets = auction?.teamTargets?.[team.id];
  if (targets && targets.length > 0 && auction) {
    if (targets.includes(player.id)) {
      mult *= 1.28; // High conviction on planned target
    } else {
      const remainingTargets = targets.filter((tid) => auction.playerQueue.includes(tid)).length;
      if (remainingTargets >= 3 && squad.length >= 10) {
        mult *= 0.72; // Save purse for upcoming planned targets
      }
    }
  }

  // Budget-per-remaining-slot comfort so teams spend purse competitively instead of hoarding
  const slotsRemaining = Math.max(1, MIN_SQUAD_SIZE - squad.length);
  const pursePerSlot = team.finances.purseRemainingCr / slotsRemaining;
  const purseFactor = Math.min(1.55, Math.max(0.55, pursePerSlot / 4.2));
  mult *= purseFactor;

  // Organic bidding-war noise
  mult *= rng.float(0.88, 1.20);

  return Number(Math.max(player.basePriceCr, Math.min(25.0, baseValue * mult)).toFixed(2));
}

export function prepareRetentionPhase(state: GameState, type: 'MEGA' | 'MINI'): void {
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

export function finalizeRetentionsAndStartAuction(state: GameState, rng: SeededRNG): void {
  const auction = state.auction;

  // AI teams pick their retentions
  for (const team of Object.values(state.teams)) {
    if (team.id !== state.userTeamId) {
      if (auction.type === 'MINI') {
        auction.retainedByTeam[team.id] = [...team.squadIds];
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
    const keptIds = new Set((auction.retainedByTeam[team.id] ?? []).slice(0, maxKeepAllowed));
    const releasedIds = team.squadIds.filter((id) => !keptIds.has(id));

    // Release non-retained players to auction pool & refund salary in MINI auction
    let releasedSalary = 0;
    for (const pid of releasedIds) {
      const p = state.players[pid];
      if (p) {
        releasedSalary += p.contract.salaryCr;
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
      team.finances.purseRemainingCr = Number((team.finances.salaryCapCr - totalCost).toFixed(2));
      auction.rtmRemainingByTeam[team.id] = Math.max(0, 5 - team.squadIds.length);
    } else {
      team.finances.purseRemainingCr = Number((team.finances.purseRemainingCr + releasedSalary).toFixed(2));
      team.finances.playerWagesCr = Number((team.finances.salaryCapCr - team.finances.purseRemainingCr).toFixed(2));
    }
  }

  // Build ordered auction queue prioritizing official auction pool (auc_*) and released players
  const pool = Object.values(state.players).filter(
    (p) => !p.isRetired && p.contract.teamId === null && (p.id.startsWith('auc_') || getPlayerOverall(p) >= 58)
  );

  const orderedQueue: string[] = [];
  for (const setName of SET_ORDER) {
    const inSet = rng.shuffle(pool.filter((p) => p.auctionSet === setName));
    orderedQueue.push(...inSet.map((p) => p.id));
  }

  auction.playerQueue = orderedQueue.slice(0, 500);
  auction.teamTargets = buildAiAuctionTargetPlans(state);
  auction.phase = 'LIVE';
  advanceToNextAuctionPlayer(state);
}

export function advanceToNextAuctionPlayer(state: GameState): void {
  const auction = state.auction;
  if (auction.playerQueue.length === 0) {
    if (auction.phase === 'LIVE' && auction.unsoldPool.length > 0) {
      auction.phase = 'ACCELERATED';
      auction.playerQueue = auction.unsoldPool.slice(0, 35);
      auction.unsoldPool = [];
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
  auction.timerSeconds = 10;
  auction.awaitingRtmTeamId = null;
}

export function placeAuctionBid(state: GameState, teamId: string): boolean {
  const auction = state.auction;
  if (!auction.currentPlayerId || !auction.isActive) return false;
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
  auction.timerSeconds = 8;
  return true;
}

export function stepAiAuctionTick(
  state: GameState,
  rng: SeededRNG,
  autoBidUser = false
): 'BID' | 'SOLD' | 'UNSOLD' | 'WAITING' {
  const auction = state.auction;
  if (!auction.currentPlayerId || !auction.isActive) return 'WAITING';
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
      t.id !== auction.highestBidderTeamId &&
      !auction.passedTeamIds.includes(t.id) &&
      canTeamBid(t, player, nextAmount, state.players)
  );

  const interested: Team[] = [];
  for (const t of aiTeams) {
    const val = evaluatePlayerAuctionValue(t, player, state.players, rng, auction);
    if (nextAmount <= val) {
      interested.push(t);
    }
  }

  if (interested.length > 0) {
    const bidder = rng.pick(interested);
    placeAuctionBid(state, bidder.id);
    return 'BID';
  }

  // If user also passed (or no AI interested and timer expired), resolve hammer
  if (auction.passedTeamIds.includes(state.userTeamId) || auction.timerSeconds <= 0) {
    return resolveCurrentAuctionLot(state);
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
  while (state.auction.currentPlayerId === startPlayerId && safety < 200) {
    safety++;
    const res = stepAiAuctionTick(state, rng);
    if (res === 'SOLD' || res === 'UNSOLD') {
      return res;
    }
  }
  if (state.auction.currentPlayerId === startPlayerId) {
    return resolveCurrentAuctionLot(state);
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

export function resolveCurrentAuctionLot(state: GameState): 'SOLD' | 'UNSOLD' {
  const auction = state.auction;
  const pid = auction.currentPlayerId;
  if (!pid) return 'UNSOLD';

  const player = state.players[pid];
  const winnerId = auction.highestBidderTeamId;

  if (winnerId && player && state.teams[winnerId]) {
    const team = state.teams[winnerId];
    team.squadIds.push(pid);
    team.finances.playerWagesCr = Number((team.finances.playerWagesCr + auction.currentBidCr).toFixed(2));
    team.finances.purseRemainingCr = Number((team.finances.salaryCapCr - team.finances.playerWagesCr).toFixed(2));

    player.contract = {
      teamId: winnerId,
      salaryCr: auction.currentBidCr,
      yearsRemaining: 3,
    };

    auction.soldLog.push({
      playerId: pid,
      teamId: winnerId,
      priceCr: auction.currentBidCr,
    });
    gameEvents.emit('BID_WON', { playerId: pid, teamId: winnerId, priceCr: auction.currentBidCr, viaRtm: false });
    advanceToNextAuctionPlayer(state);
    return 'SOLD';
  } else {
    auction.unsoldPool.push(pid);
    advanceToNextAuctionPlayer(state);
    return 'UNSOLD';
  }
}

export function fastForwardAuction(state: GameState, rng: SeededRNG): void {
  let safety = 0;
  let userPlanBuilt = false;
  while (state.auction.isActive && state.auction.phase !== 'COMPLETED' && safety < 5000) {
    safety++;
    if (state.auction.phase === 'RETENTION') {
      finalizeRetentionsAndStartAuction(state, rng);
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
      resolveCurrentAuctionLot(state);
    }
  }
  completeAuction(state);
}

export function completeAuction(state: GameState): void {
  state.auction.isActive = false;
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
          team.finances.purseRemainingCr >= p.basePriceCr &&
          (!needWk || p.role === 'WICKETKEEPER') &&
          (!needBowler || isBowlerOption(p))
      );
      if (candidateIdx === -1) {
        candidateIdx = freePlayers.findIndex(
          (p) =>
            p.contract.teamId === null &&
            (!p.isOverseas || overseasCount < MAX_OVERSEAS) &&
            team.finances.purseRemainingCr >= p.basePriceCr
        );
      }
      if (candidateIdx === -1) break;
      const p = freePlayers.splice(candidateIdx, 1)[0];
      p.contract = { teamId: team.id, salaryCr: p.basePriceCr, yearsRemaining: 1 };
      team.squadIds.push(p.id);
      team.finances.playerWagesCr = Number((team.finances.playerWagesCr + p.basePriceCr).toFixed(2));
      team.finances.purseRemainingCr = Number((team.finances.salaryCapCr - team.finances.playerWagesCr).toFixed(2));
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
          team.finances.purseRemainingCr >= p.basePriceCr
      );
      if (candidateIdx === -1) break;
      const p = freePlayers.splice(candidateIdx, 1)[0];
      p.contract = { teamId: team.id, salaryCr: p.basePriceCr, yearsRemaining: 1 };
      team.squadIds.push(p.id);
      team.finances.playerWagesCr = Number((team.finances.playerWagesCr + p.basePriceCr).toFixed(2));
      team.finances.purseRemainingCr = Number((team.finances.salaryCapCr - team.finances.playerWagesCr).toFixed(2));
    }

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
}
