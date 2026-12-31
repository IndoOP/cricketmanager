// Player-driven moves: trade requests, release-to-auction requests and franchise approaches.
// Pure TypeScript, seeded RNG only.

import {
  GameState, MoveReasonKey, Player, PlayerMoveRequest, PlayerRole, Team,
} from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall, isBowlerOption, recomputePurse } from './playerUtils';
import { MAX_OVERSEAS, MAX_SQUAD_SIZE } from './auctionEngine';
import {
  aiStrict, analyzeSquadHoles, cashValueCr, computeLeagueSeasonContext, evaluateTradeFairness, executeTrade, expireStaleTradeOffers,
} from './tradeEngine';
import { syncFreeAgentPool } from './scoutingEngine';
import { gameEvents } from './eventBus';

const ROUND_COOLDOWN_DAYS = 2;
const REQUEST_LIFETIME_DAYS = 10;
const PLAYER_REQUEST_COOLDOWN_DAYS = 25;
const APPROACH_COOLDOWN_DAYS = 10;
const MAX_PENDING_FOR_USER = 3;
const MAX_NEW_AI_MOVES_PER_ROUND = 2;

/* ------------------------------------------------------------------ personality ---- */

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

/** Stable personality derived from the player's id (no extra saved fields needed). */
export function playerTraits(p: Player, teamIds: string[]) {
  const sorted = [...teamIds].sort();
  return {
    ambition: 0.3 + hash01(p.id + ':amb') * 0.9,
    loyalty: hash01(p.id + ':loy'),
    greed: 0.3 + hash01(p.id + ':gre') * 0.9,
    favouriteTeamId: sorted[Math.floor(hash01(p.id + ':fav') * sorted.length)] ?? null,
  };
}

/* ------------------------------------------------------------------ club appeal ---- */

interface Ctx { strengthPct: Record<string, number>; maxBrand: number; teamIds: string[]; }

function top14Avg(state: GameState, team: Team): number {
  const ovrs = team.squadIds.map((id) => state.players[id]).filter(Boolean).map((p) => getPlayerOverall(p)).sort((a, b) => b - a).slice(0, 14);
  return ovrs.reduce((s, v) => s + v, 0) / Math.max(1, ovrs.length);
}

function buildCtx(state: GameState): Ctx {
  const teams = Object.values(state.teams);
  const ranked = teams.map((t) => ({ id: t.id, v: top14Avg(state, t) })).sort((a, b) => a.v - b.v);
  const strengthPct: Record<string, number> = {};
  ranked.forEach((r, i) => { strengthPct[r.id] = ranked.length > 1 ? i / (ranked.length - 1) : 0.5; });
  return { strengthPct, maxBrand: Math.max(1, ...teams.map((t) => t.board.brandValueCr)), teamIds: teams.map((t) => t.id) };
}

const sameGroup = (a: Player, b: Player) => a.role === b.role || (isBowlerOption(a) && isBowlerOption(b));

/** How attractive `team` is to this player, split by reason. Higher = better. */
function appealParts(state: GameState, ctx: Ctx, p: Player, team: Team, current: boolean): Record<MoveReasonKey, number> {
  const t = playerTraits(p, ctx.teamIds);
  const ovr = getPlayerOverall(p);
  const mates = team.squadIds.map((id) => state.players[id]).filter((m): m is Player => !!m && m.id !== p.id);
  const betterAtRole = mates.filter((m) => sameGroup(m, p) && getPlayerOverall(m) > ovr).length;

  let playingTime = Math.max(-9, Math.min(6, (2 - betterAtRole) * 3));
  if (current) {
    playingTime += team.playingXIIds.includes(p.id) ? 3 : -3;
    if (p.seasonStats.matches === 0 && state.clock.phase !== 'OFF_SEASON') playingTime -= 2;
  }

  const expected = Math.max(0.5, (ovr - 55) * 0.45);
  let money: number;
  if (current) money = p.contract.salaryCr < expected * 0.7 ? -6 * t.greed : 2;
  else money = (team.finances.purseRemainingCr >= expected ? 5 : team.finances.purseRemainingCr >= expected / 2 ? 1 : -4) * t.greed;

  const mates2 = mates.filter((m) => m.nationality === p.nationality).length;
  const leadership = p.mental.leadership >= 70 && ovr >= 72
    ? (team.captainId && state.players[team.captainId] && getPlayerOverall(state.players[team.captainId]!) < ovr - 2 ? 4 : team.captainId ? 0 : 3) * t.ambition
    : 0;

  return {
    TITLE_CHANCES: (ctx.strengthPct[team.id] - 0.5) * 20 * t.ambition,
    PLAYING_TIME: playingTime,
    MONEY: money,
    HOME_CLUB: (t.favouriteTeamId === team.id ? 6 : 0) + (p.previousTeamId === team.id ? 3 : 0),
    COMPATRIOTS: p.isOverseas ? Math.min(4, mates2 * 1.5) : 0,
    LEADERSHIP: current && team.captainId === p.id ? 6 : leadership,
    BRAND: (team.board.brandValueCr / ctx.maxBrand - 0.5) * 8,
    FACILITIES: ((team.facilities.trainingGround + team.facilities.academy + team.facilities.medicalCenter + team.facilities.stadium) / 4 - 3) * 1.5,
  };
}

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

const REASON_TEXT: Record<MoveReasonKey, string> = {
  TITLE_CHANCES: 'better title chances',
  PLAYING_TIME: 'a guaranteed place in the XI',
  MONEY: 'a bigger contract',
  HOME_CLUB: 'a chance to play for his boyhood / former club',
  COMPATRIOTS: 'compatriots in the dressing room',
  LEADERSHIP: 'a leadership role',
  BRAND: 'a bigger brand',
  FACILITIES: 'better facilities',
};

interface Appeal { diff: number; reasons: string[]; }

/** Net pull of `dest` over the current club (positive = wants to move). */
function appealDiff(state: GameState, ctx: Ctx, p: Player, current: Team, dest: Team): Appeal {
  const cur = appealParts(state, ctx, p, current, true);
  const des = appealParts(state, ctx, p, dest, false);
  const t = playerTraits(p, ctx.teamIds);
  const gains = (Object.keys(des) as MoveReasonKey[])
    .map((k) => ({ k, d: des[k] - cur[k] }))
    .sort((a, b) => b.d - a.d);
  const reasons = gains.filter((g) => g.d >= 3).slice(0, 3).map((g) => REASON_TEXT[g.k]);
  // Staying carries loyalty + contentment; leaving a long contract is harder.
  const stickiness = t.loyalty * 8 + (p.happiness - 60) / 8 + (p.contract.yearsRemaining >= 3 ? 2 : 0);
  return { diff: sum(des) - sum(cur) - stickiness, reasons };
}

function unhappyReasons(state: GameState, ctx: Ctx, p: Player, team: Team): string[] {
  const cur = appealParts(state, ctx, p, team, true);
  const r: string[] = [];
  if (cur.PLAYING_TIME <= -3) r.push('is not getting enough game time');
  if (cur.MONEY <= -3) r.push('feels underpaid');
  if(p.room?.club===team.id&&p.room.concern)r.push(p.room.concern)
  if (p.happiness < 40) r.push('is unhappy at the club');
  return r;
}

/* ------------------------------------------------------------------ helpers ---- */

function userPendingCount(state: GameState): number {
  return (state.moveRequests ?? []).filter((r) => r.status === 'PENDING' && r.fromTeamId === state.userTeamId).length;
}

function canJoin(state: GameState, team: Team, p: Player): boolean {
  if (team.squadIds.length >= MAX_SQUAD_SIZE) return false;
  if (p.isOverseas && team.squadIds.filter((id) => state.players[id]?.isOverseas).length >= MAX_OVERSEAS) return false;
  return true;
}

function isCornerstone(state: GameState, team: Team, p: Player): boolean {
  if (team.captainId === p.id) return true;
  const rank = [...team.squadIds].map((id) => state.players[id]).filter(Boolean)
    .sort((a, b) => getPlayerOverall(b!) - getPlayerOverall(a!)).findIndex((x) => x!.id === p.id);
  return rank >= 0 && rank < 3;
}

function newId(state: GameState): string {
  return `move_${state.clock.seasonNumber}_${state.clock.day}_${(state.moveRequests?.length ?? 0) + 1}`;
}

function inbox(state: GameState, id: string, title: string, body: string, actionRequired = false) {
  state.inbox.unshift({
    id, day: state.clock.day, seasonNumber: state.clock.seasonNumber, category: 'TRANSFER',
    title, body, isRead: false, actionRequired,
  });
}

/** Take a player off a club and into the free-agent pool (auction-eligible, with RTM rights). */
export function releasePlayerToPool(state: GameState, playerId: string): boolean {
  const p = state.players[playerId];
  const teamId = p?.contract.teamId;
  const team = teamId ? state.teams[teamId] : undefined;
  if (!p || !team) return false;
  team.squadIds = team.squadIds.filter((id) => id !== playerId);
  team.playingXIIds = team.playingXIIds.filter((id) => id !== playerId);
  team.impactPlayerIds = team.impactPlayerIds.filter((id) => id !== playerId);
  for (const k of ['batFirstXIIds', 'bowlFirstXIIds', 'batFirstImpactIds', 'bowlFirstImpactIds'] as const) {
    if (team[k]) team[k] = team[k]!.filter((id) => id !== playerId);
  }
  if (team.captainId === playerId) team.captainId = null;
  if (team.viceCaptainId === playerId) team.viceCaptainId = null;
  if (team.wicketkeeperId === playerId) team.wicketkeeperId = null;
  delete team.trainingPlans[playerId];
  team.finances.playerWagesCr = Number(Math.max(0, team.finances.playerWagesCr - p.contract.salaryCr).toFixed(2));
  recomputePurse(team);
  if (state.auction?.retainedByTeam?.[team.id]) {
    state.auction.retainedByTeam[team.id] = state.auction.retainedByTeam[team.id].filter((id) => id !== playerId);
  }
  p.previousTeamId = team.id;
  p.contract = { ...p.contract, teamId: null, yearsRemaining: 0, isRetained: false };
  p.availableForTrade = false;
  syncFreeAgentPool(state);
  return true;
}

/** AI club completes a cash purchase of a player who wants to join them. */
function tryCashMove(state: GameState, destId: string, pid: string): boolean {
  const p = state.players[pid];
  const club = p?.contract.teamId;
  if (!p || !club) return false;
  const base = cashValueCr(p);
  for (const mult of [0.9, 1.05, 1.25]) {
    const price = Math.round(base * mult * 10) / 10;
    const strict = aiStrict(state, destId, club);
    if (evaluateTradeFairness(state, destId, club, [], [pid], price, strict).ok) {
      return executeTrade(state, destId, club, [], [pid], price, strict).ok;
    }
  }
  return false;
}

/* ------------------------------------------------------------------ AI-owned decisions ---- */

function aiClubDecides(state: GameState, rng: SeededRNG, req: PlayerMoveRequest): void {
  const p = state.players[req.playerId];
  const club = state.teams[req.fromTeamId];
  if (!p || !club) { req.status = 'EXPIRED'; return; }
  const cornerstone = isCornerstone(state, club, p);
  const wantsOut = p.happiness < 35;
  const chance = req.kind === 'TRADE'
    ? (cornerstone ? (wantsOut ? 0.4 : 0.05) : 0.75)
    : (cornerstone ? (wantsOut ? 0.3 : 0.03) : 0.5);
  if (!rng.chance(chance)) {
    req.status = 'DENIED';
    req.resolution = `${club.shortName} refused to let ${p.name} go.`;
    p.moveDenials = (p.moveDenials ?? 0) + 1;
    return;
  }
  if (req.kind === 'RELEASE') {
    const ok = releasePlayerToPool(state, p.id);
    req.status = ok ? 'GRANTED' : 'DENIED';
    req.resolution = ok ? `${club.shortName} released ${p.name} into the auction.` : 'Release failed.';
  } else {
    const dest = req.destinationTeamId ? state.teams[req.destinationTeamId] : undefined;
    const moved = !!dest && canJoin(state, dest, p) && tryCashMove(state, dest.id, p.id);
    if (moved) {
      req.status = 'GRANTED';
      req.resolution = `${p.name} joined ${dest!.shortName} from ${club.shortName}.`;
    } else {
      p.availableForTrade = true; // listed: any club can now buy him at a discount
      req.status = 'GRANTED';
      req.resolution = `${club.shortName} listed ${p.name} as available for trade.`;
    }
  }
  if (getPlayerOverall(p) >= 72 && req.status === 'GRANTED') {
    inbox(state, `msg_move_news_${req.id}`, 'Transfer news', req.resolution!);
  }
  gameEvents.emit('TRADE_OFFER_SENT', { fromTeamId: req.destinationTeamId ?? req.fromTeamId, toTeamId: req.fromTeamId });
}

/* ------------------------------------------------------------------ the daily round ---- */

export function expireMoveRequests(state: GameState): void {
  for (const r of state.moveRequests ?? []) {
    if (r.status === 'PENDING' && (state.clock.day > r.expiresDay || !state.tradeWindowOpen)) {
      r.status = 'EXPIRED';
      r.resolution = 'The moment passed.';
    }
  }
}

function windowOpen(state: GameState): boolean {
  return state.tradeWindowOpen && (!state.auction.isActive || state.auction.phase === 'RETENTION');
}

export function processPlayerMoves(state: GameState, rng: SeededRNG, force = false): PlayerMoveRequest[] {
  state.moveRequests ??= [];
  expireMoveRequests(state);
  if (!windowOpen(state)) return [];
  const stamp = state.clock.seasonNumber * 1000 + state.clock.day;
  if (!force && state.moveRoundLastDay !== undefined && stamp - state.moveRoundLastDay < ROUND_COOLDOWN_DAYS) return [];
  state.moveRoundLastDay = stamp;

  const ctx = buildCtx(state);
  const created: PlayerMoveRequest[] = [];
  let aiMoves = 0;

  const push = (req: PlayerMoveRequest) => { state.moveRequests!.unshift(req); created.push(req); };

  /* 1. Players who want out on their own. */
  const everyone = rng.shuffle(Object.values(state.players).filter((p) => !p.isRetired && p.contract.teamId && state.teams[p.contract.teamId]));
  for (const p of everyone) {
    const club = state.teams[p.contract.teamId!];
    const isUser = club.isUserControlled;
    if (isUser ? userPendingCount(state) >= MAX_PENDING_FOR_USER : aiMoves >= MAX_NEW_AI_MOVES_PER_ROUND) continue;
    if (p.injury && p.injury.severity !== 'MINOR') continue;
    if (state.clock.day - (p.lastMoveRequestDay ?? -999) < PLAYER_REQUEST_COOLDOWN_DAYS && p.lastMoveRequestDay !== undefined) continue;
    if ((state.moveRequests ?? []).some((r) => r.playerId === p.id && r.status === 'PENDING')) continue;

    const t = playerTraits(p, ctx.teamIds);
    const benched = !club.playingXIIds.includes(p.id);
    const chance = 0.012 * (1 + Math.max(0, 55 - p.happiness) / 8) * (benched ? 1.6 : 1) * (1.2 - t.loyalty * 0.8) * (1 + (p.moveDenials ?? 0));
    if (!rng.chance(Math.min(0.35, chance))) continue;

    // Best destination that would actually take him.
    let best: { team: Team; a: Appeal } | null = null;
    for (const dest of Object.values(state.teams)) {
      if (dest.id === club.id || !canJoin(state, dest, p)) continue;
      const a = appealDiff(state, ctx, p, club, dest);
      if (!best || a.diff > best.a.diff) best = { team: dest, a };
    }
    if (!best) continue;
    const unhappy = unhappyReasons(state, ctx, p, club);
    if (best.a.diff < 8 && !(p.happiness < 35 && best.a.diff > 0)) continue;

    const wantsAuction = (p.room?.club===club.id&&!!p.room.concern&&p.room.trust<42) || p.contract.yearsRemaining <= 1 && t.ambition > 0.55 && getPlayerOverall(p) >= 68 && rng.chance(0.5);
    const reasons = wantsAuction
      ? ['wants to test the auction market', ...best.a.reasons]
      : [...unhappy.map((u) => u), ...best.a.reasons.map((r) => `is drawn to ${best!.team.shortName} for ${r}`)];
    const req: PlayerMoveRequest = {
      id: newId(state), playerId: p.id, kind: wantsAuction ? 'RELEASE' : 'TRADE', origin: 'PLAYER',
      fromTeamId: club.id, destinationTeamId: wantsAuction ? null : best.team.id,
      reasons: reasons.length ? reasons : ['wants a fresh start'],
      status: 'PENDING', dayCreated: state.clock.day, seasonNumber: state.clock.seasonNumber,
      expiresDay: state.clock.day + REQUEST_LIFETIME_DAYS,
    };
    p.lastMoveRequestDay = state.clock.day;
    push(req);
    if (isUser) {
      inbox(state, `msg_${req.id}`,
        req.kind === 'RELEASE' ? `${p.name} wants to be released` : `${p.name} wants to leave`,
        req.kind === 'RELEASE'
          ? `${p.name} has asked to be released into the auction: ${req.reasons.join(', ')}. Decide in Scouting & Transfers → Trade Window.`
          : `${p.name} ${req.reasons.join(', ')}${best.team ? ` and would like to join ${best.team.name}` : ''}. Decide in Scouting & Transfers → Trade Window.`,
        true);
    } else {
      aiMoves++;
      aiClubDecides(state, rng, req);
    }
  }

  /* 2. Franchises approaching players (tapping up). AI clubs with holes look around, the user's players included. */
  const ctxLeague = computeLeagueSeasonContext(state);
  const suitors = rng.shuffle(Object.values(state.teams).filter((t) => !t.isUserControlled));
  for (const suitor of suitors) {
    if (!rng.chance(0.4)) continue;
    const needs = analyzeSquadHoles(suitor, state.players, ctxLeague);
    if (needs.length === 0) continue;
    const wanted = needs[0].role as PlayerRole;
    const targets = Object.values(state.players).filter((p) => {
      if (p.isRetired || !p.contract.teamId || p.contract.teamId === suitor.id) return false;
      if (p.role !== wanted && !(isBowlerOption(p) && ['PACE_BOWLER', 'SPIN_BOWLER'].includes(wanted))) return false;
      if ((state.clock.day - (p.lastApproachDay ?? -999)) < APPROACH_COOLDOWN_DAYS && p.lastApproachDay !== undefined) return false;
      if ((state.moveRequests ?? []).some((r) => r.playerId === p.id && r.status === 'PENDING')) return false;
      return canJoin(state, suitor, p) && getPlayerOverall(p) >= 62;
    }).sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a)).slice(0, 12);

    for (const p of rng.shuffle(targets)) {
      const owner = state.teams[p.contract.teamId!];
      const toUser = owner.isUserControlled;
      if (toUser && userPendingCount(state) >= MAX_PENDING_FOR_USER) continue;
      if (!toUser && aiMoves >= MAX_NEW_AI_MOVES_PER_ROUND) continue;
      const a = appealDiff(state, ctx, p, owner, suitor);
      p.lastApproachDay = state.clock.day;
      if (a.diff < 2 + rng.float(0, 3)) {
        if (toUser) inbox(state, `msg_rebuff_${p.id}_${state.clock.day}`, `${p.name} turned down ${suitor.shortName}`, `${suitor.shortName} approached ${p.name}, but he is happy where he is.`);
        continue;
      }
      const kind: PlayerMoveRequest['kind'] = p.contract.yearsRemaining <= 1 && rng.chance(0.4) ? 'RELEASE' : 'TRADE';
      const req: PlayerMoveRequest = {
        id: newId(state), playerId: p.id, kind, origin: 'SUITOR', fromTeamId: owner.id,
        destinationTeamId: suitor.id,
        reasons: a.reasons.length ? a.reasons : ['a fresh challenge'],
        status: 'PENDING', dayCreated: state.clock.day, seasonNumber: state.clock.seasonNumber,
        expiresDay: state.clock.day + REQUEST_LIFETIME_DAYS,
      };
      push(req);
      if (toUser) {
        inbox(state, `msg_${req.id}`, `${suitor.shortName} approached ${p.name}`,
          `${suitor.name} have approached ${p.name} (OVR ${getPlayerOverall(p)}) about ${kind === 'RELEASE' ? 'asking for release into the auction' : 'a move to them'}. He is tempted by ${req.reasons.join(', ')}. Decide in Scouting & Transfers → Trade Window.`, true);
      } else {
        aiMoves++;
        aiClubDecides(state, rng, req);
      }
      break; // one approach per club per round
    }
  }
  return created;
}

/* ------------------------------------------------------------------ the manager's decisions ---- */

export type MoveAction = 'GRANT' | 'DENY' | 'CONVINCE';

export function resolveMoveRequest(
  state: GameState, id: string, action: MoveAction, rng: SeededRNG,
): { ok: boolean; message: string } {
  const req = (state.moveRequests ?? []).find((r) => r.id === id);
  if (!req || req.status !== 'PENDING') return { ok: false, message: 'This request is no longer open.' };
  const p = state.players[req.playerId];
  const team = state.teams[req.fromTeamId];
  if (!p || !team || p.contract.teamId !== team.id) { req.status = 'EXPIRED'; return { ok: false, message: 'Player is no longer at the club.' }; }
  const t = playerTraits(p, Object.keys(state.teams));

  if (action === 'DENY') {
    req.status = 'DENIED';
    if (req.origin === 'PLAYER') {
      p.happiness = Math.max(5, p.happiness - 12);
      p.moveDenials = (p.moveDenials ?? 0) + 1;
      if (p.moveDenials >= 2) { p.morale = Math.max(5, p.morale - 15); p.form = Math.max(5, p.form - 8); }
    } else {
      p.happiness = Math.max(5, p.happiness - 3);
    }
    req.resolution = `You refused. ${p.name} ${p.moveDenials && p.moveDenials >= 2 ? 'is now unsettled and his form will suffer.' : 'is disappointed.'}`;
    return { ok: true, message: req.resolution };
  }

  if (action === 'CONVINCE') {
    if (req.persuadeTried) return { ok: false, message: 'You already tried talking to him.' };
    req.persuadeTried = true;
    const captain = team.captainId ? state.players[team.captainId] : undefined;
    const chance = Math.min(0.85, 0.2 + t.loyalty * 0.3 + p.hidden.professionalism / 300 + (captain?.mental.leadership ?? 60) / 400 + (p.happiness >= 50 ? 0.1 : 0) - (req.origin === 'SUITOR' ? 0 : 0.05));
    if (rng.chance(chance)) {
      req.status = 'DENIED';
      p.happiness = Math.min(99, p.happiness + 8);
      p.lastMoveRequestDay = state.clock.day;
      req.resolution = `${p.name} was persuaded to stay.`;
      return { ok: true, message: req.resolution };
    }
    p.happiness = Math.max(5, p.happiness - 5);
    return { ok: false, message: `${p.name} is not convinced. You can still grant or refuse.` };
  }

  // GRANT
  if (!windowOpen(state)) return { ok: false, message: 'The trade window is closed.' };
  if (req.kind === 'RELEASE') {
    if (!releasePlayerToPool(state, p.id)) return { ok: false, message: 'Release failed.' };
    req.status = 'GRANTED';
    req.resolution = `${p.name} released into the auction. You keep RTM rights where the auction allows.`;
    inbox(state, `msg_${req.id}_granted`, `${p.name} released`, req.resolution);
    return { ok: true, message: req.resolution };
  }

  // TRADE: list him, and let the interested club make a cash bid.
  p.availableForTrade = true;
  req.status = 'GRANTED';
  const dest = req.destinationTeamId ? state.teams[req.destinationTeamId] : undefined;
  let msg = `${p.name} is now listed for trade.`;
  if (dest && canJoin(state, dest, p)) {
    for (const mult of [1.0, 1.1]) {
      const price = Math.round(cashValueCr(p) * 0.9 * mult * 10) / 10;
      if (evaluateTradeFairness(state, dest.id, team.id, [], [p.id], price).ok) {
        state.tradeProposals.unshift({
          id: `trade_${state.clock.day}_${state.tradeProposals.length + 1}`,
          fromTeamId: dest.id, toTeamId: team.id, offeredPlayerIds: [], requestedPlayerIds: [p.id],
          cashAdjustmentCr: price, status: 'PENDING', dayCreated: state.clock.day, kind: 'CASH_BUY',
          expiresDay: state.clock.day + 6,
          note: `${dest.shortName} bid ₹${price.toFixed(1)} Cr for ${p.name}, who wants to join them.`,
        });
        msg = `${p.name} is listed and ${dest.shortName} tabled a ₹${price.toFixed(1)} Cr bid — see Incoming Offers.`;
        break;
      }
    }
  }
  req.resolution = msg;
  return { ok: true, message: msg };
}

/** The user approaches a player at another club (tapping up). */
export function approachPlayer(
  state: GameState, playerId: string, purpose: 'TRADE' | 'RELEASE', rng: SeededRNG,
): { ok: boolean; message: string } {
  state.moveRequests ??= [];
  const p = state.players[playerId];
  const user = state.teams[state.userTeamId];
  const club = p?.contract.teamId ? state.teams[p.contract.teamId] : undefined;
  if (!p || !club || !user || club.id === user.id) return { ok: false, message: 'You can only approach players at other clubs.' };
  if (!windowOpen(state)) return { ok: false, message: 'Approaches are only allowed while the trade window is open.' };
  if (purpose === 'TRADE' && !canJoin(state, user, p)) return { ok: false, message: 'Your squad could not take him (25-man or overseas limit).' };
  if (p.lastApproachDay !== undefined && state.clock.day - p.lastApproachDay < APPROACH_COOLDOWN_DAYS) {
    return { ok: false, message: `${p.name} was approached recently. Try again in a few days.` };
  }
  p.lastApproachDay = state.clock.day;

  const ctx = buildCtx(state);
  const a = appealDiff(state, ctx, p, club, user);
  const reputationBoost = ((state.managerReputation ?? 50) - 50) / 8;
  const need = purpose === 'TRADE' ? 3 : 8;
  const interested = a.diff + reputationBoost + rng.float(-3, 3) >= need;

  const base: PlayerMoveRequest = {
    id: newId(state), playerId, kind: purpose, origin: 'SUITOR', fromTeamId: club.id,
    destinationTeamId: user.id, reasons: a.reasons, status: 'DENIED',
    dayCreated: state.clock.day, seasonNumber: state.clock.seasonNumber, expiresDay: state.clock.day,
  };
  if (!interested) {
    base.resolution = `${p.name} is not tempted by ${user.shortName}.`;
    state.moveRequests.unshift(base);
    return { ok: false, message: base.resolution };
  }

  // The player is open to it; now his club decides.
  const cornerstone = isCornerstone(state, club, p);
  const clubChance = purpose === 'TRADE' ? (cornerstone ? 0.1 : 0.8) : (cornerstone ? 0.05 : 0.55);
  if (!rng.chance(clubChance)) {
    base.resolution = `${p.name} is keen, but ${club.shortName} refused to let him go${cornerstone ? ' — he is a cornerstone player' : ''}.`;
    p.moveDenials = (p.moveDenials ?? 0) + 1;
    state.moveRequests.unshift(base);
    return { ok: false, message: base.resolution };
  }
  base.status = 'GRANTED';
  if (purpose === 'RELEASE') {
    releasePlayerToPool(state, p.id);
    base.resolution = `${club.shortName} released ${p.name} into the auction at his request${a.reasons.length ? ` (drawn by ${a.reasons.join(', ')})` : ''}. Bid for him there.`;
  } else {
    p.availableForTrade = true;
    base.resolution = `${p.name} asked to join you${a.reasons.length ? ` (drawn by ${a.reasons.join(', ')})` : ''} and ${club.shortName} listed him. Make a cash offer in the Trades composer.`;
  }
  state.moveRequests.unshift(base);
  inbox(state, `msg_${base.id}`, `${p.name}: approach successful`, base.resolution);
  return { ok: true, message: base.resolution };
}

/** Summary used by the UI to show how tempted a player would be by the user's club. */
export function previewApproach(state: GameState, playerId: string): { diff: number; reasons: string[] } | null {
  const p = state.players[playerId];
  const club = p?.contract.teamId ? state.teams[p.contract.teamId] : undefined;
  const user = state.teams[state.userTeamId];
  if (!p || !club || !user || club.id === user.id) return null;
  const a = appealDiff(state, buildCtx(state), p, club, user);
  return { diff: Math.round(a.diff * 10) / 10, reasons: a.reasons };
}
