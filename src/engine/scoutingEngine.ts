import {graduate} from './pathways'
import {profile} from './intelligence'
import { GameState, Player } from './types';
import { SeededRNG } from './rng';
import { DIFFICULTY_MODIFIERS, getBattingRating, getBowlingRating, getPlayerOverall, recomputePurse } from './playerUtils';
import { ensureRatingLayers } from './ratingLayers';
import { generatePlayer } from '../data/playerGenerator';
import { gameEvents } from './eventBus';
import { MAX_OVERSEAS, MAX_SQUAD_SIZE } from './auctionEngine';

// Five-point bands keep a fully scouted player's ceiling private.
function potentialBand(value:number){
  const centre=Math.round(value/5)*5
  return {potMin:Math.max(0,centre-3),potMax:Math.min(100,centre+3)}
}
function regionalBonus(region:string,p:Player){
 if(p.isOverseas)return region==='OVERSEAS'?5:0
 const origin=p.development?.origin??''
 const zone=/mumbai|gujarat|goa/i.test(origin)?'WEST':/bengal|odisha|assam/i.test(origin)?'EAST':
 /delhi|punjab|haryana/i.test(origin)?'NORTH':/kerala|karnataka|tamil/i.test(origin)?'SOUTH':''
 return zone?Number(region==='INDIA_'+zone)*5:region==='OVERSEAS'?0:2
}

export function scoutSummary(s:GameState,p:Player){
 const k=getKnownRatings(s,p.id)
 const value=Math.max(p.basePriceCr,Math.exp((k.ovrMid-65)/7)*(p.age<25?1.2:1))
 const brief=k.displayOvr+' OVR / potential '+k.potMin+'-'+k.potMax+' / '+k.knowledge+'% known / ~'+value.toFixed(1)+' Cr'
 if(k.knowledge<25)return brief+' / Scout further'
 const c=profile(p)
 const fields=p.role.endsWith('BOWLER')?c.bowl:c.bat
 const grades=Object.entries(fields).filter(([name])=>!['spin','seam','speed','swing'].includes(name)|| (c.spin?name==='spin':name!=='spin'))
   .map(([name,v])=>({name,v:v+stableNormal(p.id+name)*(100-k.knowledge)*.12})).sort((a,b)=>b.v-a.v)
 const weak=grades[grades.length-1].name
 return brief+' / '+[c.primary,...c.secondary].slice(0,2).map(r=>r[0]).join(', ')+' / Strong: '+grades[0].name+' / Work on '+weak+' in training'
}

export function stableHash(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function stableNormal(seedStr: string): number {
  const h1 = stableHash(seedStr);
  const h2 = stableHash(seedStr + ':2');
  const u1 = Math.max(1e-6, (h1 % 1000000) / 1000000);
  const u2 = (h2 % 1000000) / 1000000;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export interface KnownRatingsView {
  exact: boolean;
  knowledge: number;
  ovrMin: number;
  ovrMax: number;
  ovrMid: number;
  potMin: number;
  potMax: number;
  batMin: number;
  batMax: number;
  bowlMin: number;
  bowlMax: number;
  displayOvr: string;
}

export function getKnownRatings(state: GameState, playerId: string): KnownRatingsView {
  const p = state.players[playerId];
  if (!p) {
    return {
      exact: true,
      knowledge: 100,
      ovrMin: 50,
      ovrMax: 50,
      ovrMid: 50,
      potMin: 50,
      potMax: 50,
      batMin: 50,
      batMax: 50,
      bowlMin: 50,
      bowlMax: 50,
      displayOvr: '50',
    };
  }
  const userTeam = state.teams[state.userTeamId];
  const trueOvr = getPlayerOverall(p);
  const truePot = p.hidden.potential;
  const trueBat = getBattingRating(p);
  const trueBowl = getBowlingRating(p);
  const report = state.scoutReports[playerId];
  const knowledge = report?.knowledgeLevel ?? 0;

  const isExact =
    Boolean(userTeam?.squadIds.includes(playerId)) ||
    p.careerStats.matches >= 30 ||
    knowledge >= 100;

  if (isExact) {
    return {
      exact: true,
      knowledge: 100,
      ovrMin: trueOvr,
      ovrMax: trueOvr,
      ovrMid: trueOvr,
      ...potentialBand(truePot),
      batMin: trueBat,
      batMax: trueBat,
      bowlMin: trueBowl,
      bowlMax: trueBowl,
      displayOvr: String(trueOvr),
    };
  }

  const bestScout = userTeam?.scouts.slice().sort((a, b) => b.judgingAbility - a.judgingAbility)[0];
  const scoutId = bestScout?.id ?? state.userTeamId;
  const judging = bestScout?.judgingAbility ?? 65;
  const judgingPot = bestScout?.judgingPotential ?? 65;
  const errMult = DIFFICULTY_MODIFIERS[state.difficulty ?? 'NORMAL'].scoutErrorMult;
  const k = knowledge / 100;

  const biasOvr = stableNormal(`${scoutId}:${playerId}`) * 10 * (1 - judging / 150) * errMult;
  const mid = Math.max(35, Math.min(96, Math.round(trueOvr + biasOvr * (1 - k))));
  const half = Math.max(1, Math.round((14-judging*.07) * (1 - k) * errMult) + 1);
  const ovrMin = Math.max(35, mid - half);
  const ovrMax = Math.min(98, mid + half);

  const biasPot = stableNormal(`${scoutId}:pot:${playerId}`) * 10 * (1 - judgingPot / 150) * errMult;
  const potMid = Math.max(40, Math.min(98, Math.round(truePot + biasPot * (1 - k))));
  const potHalf = Math.max(3, Math.round((17-judgingPot*.08) * (1 - k) * errMult) + 1);

  const batMid = Math.max(25, Math.min(96, Math.round(trueBat + biasOvr * (1 - k))));
  const bowlMid = Math.max(25, Math.min(96, Math.round(trueBowl + biasOvr * (1 - k))));

  return {
    exact: false,
    knowledge,
    ovrMin,
    ovrMax,
    ovrMid: mid,
    potMin: Math.max(40, potMid - potHalf),
    potMax: Math.min(99, potMid + potHalf),
    batMin: Math.max(20, batMid - half),
    batMax: Math.min(98, batMid + half),
    bowlMin: Math.max(20, bowlMid - half),
    bowlMax: Math.min(98, bowlMid + half),
    displayOvr: `${ovrMin}-${ovrMax}`,
  };
}

export function queueScoutTarget(state: GameState, playerId: string): { ok: boolean; message: string } {
  const userTeam = state.teams[state.userTeamId];
  const player = state.players[playerId];
  if (!userTeam || !player) return { ok: false, message: 'Player not found.' };
  if (
    userTeam.squadIds.includes(playerId) ||
    player.careerStats.matches >= 30 ||
    (state.scoutReports[playerId]?.knowledgeLevel ?? 0) >= 100
  ) {
    return { ok: true, message: `${player.name} is already fully known.` };
  }
  if (userTeam.scouts.some((s) => s.targetPlayerIds?.includes(playerId))) {
    return { ok: true, message: `${player.name} is already in your scouting queue.` };
  }
  const suitability=(s:typeof userTeam.scouts[number])=>s.judgingAbility*.65+s.judgingPotential*.35+regionalBonus(s.region,player)*2
  const scouts = [...userTeam.scouts].sort((a, b) => suitability(b)-suitability(a));
  if (scouts.length === 0) return { ok: false, message: 'No scouts available.' };

  let chosen = scouts.find((s) => (s.targetPlayerIds?.length ?? 0) < 2);
  if (!chosen) {
    chosen = scouts[0];
    chosen.targetPlayerIds = (chosen.targetPlayerIds ?? []).slice(1);
  }
  chosen.targetPlayerIds = [...(chosen.targetPlayerIds ?? []), playerId];
  return { ok: true, message: `${chosen.name} assigned to scout ${player.name} (15-30% per day).` };
}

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
    // 1. Targeted assignments (max 2 per scout, +15 to +30 knowledge per day)
    const targets = [...(scout.targetPlayerIds ?? [])];
    const remainingTargets: string[] = [];
    for (const pid of targets.slice(0, 2)) {
      const target = state.players[pid];
      if (!target) continue;
      const existing = state.scoutReports[pid];
      const currentKnowledge = existing?.knowledgeLevel ?? 0;
      if (currentKnowledge >= 100) continue;
      const gain = Math.min(30,Math.round(regionalBonus(scout.region,target) + 15 + Math.max(0, Math.min(1, (scout.judgingAbility - 50) / 50)) * 15));
      const newKnowledge = Math.min(100, currentKnowledge + gain);
      state.scoutReports[pid] = buildScoutReport(state, scout.id, scout.judgingAbility, scout.judgingPotential, target, newKnowledge);
      if (newKnowledge < 100) remainingTargets.push(pid);
    }
    scout.targetPlayerIds = remainingTargets;

    if (!scout.assignedPool) continue;
    const matches = freePool.filter((p) => {
      if (scout.assignedPool === 'OVERSEAS_T20') return p.isOverseas;
      if (scout.assignedPool === 'U19') return !p.isOverseas && p.age <= 20;
      return !p.isOverseas;
    });

    if (matches.length === 0) continue;

    // General pool scouting (fewer updates if busy with targeted assignments)
    const poolCount = Math.max(1, 3 - remainingTargets.length);
    for (let i = 0; i < poolCount; i++) {
      const target = rng.pick(matches);
      const existing = state.scoutReports[target.id];
      const currentKnowledge = existing?.knowledgeLevel ?? 0;
      if (currentKnowledge >= 100) continue;

      const gain = Math.max(1,regionalBonus(scout.region,target)+Math.round(8 + (scout.judgingAbility - 60) * 0.25));
      const newKnowledge = Math.min(100, currentKnowledge + gain);
      state.scoutReports[target.id] = buildScoutReport(state, scout.id, scout.judgingAbility, scout.judgingPotential, target, newKnowledge);
    }
  }
}

function buildScoutReport(
  state: GameState,
  scoutId: string,
  judgingAbility: number,
  judgingPotential: number,
  target: Player,
  newKnowledge: number
) {
  const trueOvr = getPlayerOverall(target);
  const truePot = target.hidden.potential;
  const errMult = DIFFICULTY_MODIFIERS[state.difficulty ?? 'NORMAL'].scoutErrorMult;
  const k = newKnowledge / 100;
  const biasOvr = stableNormal(`${scoutId}:${target.id}`) * 10 * (1 - judgingAbility / 150) * errMult;
  const midOvr = Math.max(35, Math.min(96, Math.round(trueOvr + biasOvr * (1 - k))));
  const spreadOvr = newKnowledge >= 100 ? 0 : Math.max(1, Math.round((14-judgingAbility*.07) * (1 - k) * errMult) + 1);

  const biasPot = stableNormal(`${scoutId}:pot:${target.id}`) * 10 * (1 - judgingPotential / 150) * errMult;
  const midPot = Math.max(40, Math.min(98, Math.round(truePot + biasPot * (1 - k))));
  const spreadPot = Math.max(3, Math.round((17-judgingPotential*.08) * (1 - k) * errMult) + 1);

  return {
    playerId: target.id,
    knowledgeLevel: newKnowledge,
    estimatedOverallMin: Math.max(35, midOvr - spreadOvr),
    estimatedOverallMax: Math.min(98, midOvr + spreadOvr),
    estimatedPotentialMin: k===1?potentialBand(truePot).potMin:Math.max(40, midPot - spreadPot),
    estimatedPotentialMax: k===1?potentialBand(truePot).potMax:Math.min(99, midPot + spreadPot),
    lastUpdatedDay: state.clock.day,
    notes:
      midPot >= 84
        ? 'High-ceiling prospect with strong IPL potential.'
        : trueOvr >= 74
        ? 'Ready-made squad contributor.'
        : 'Developing domestic depth option.',
  };
}

export function generateYouthIntake(state: GameState, rng: SeededRNG, count = 20): Player[] {
  const intakeCount = Math.max(20, count);
  const newPlayers: Player[] = [];
  const usedNames = new Set(Object.values(state.players).map((p) => p.name));
  let idx = Object.keys(state.players).length + 1;
  const hasEliteProspect = rng.chance(0.25);

  for (let i = 0; i < intakeCount; i++) {
    const pid = `p_regen_${state.clock.seasonNumber}_${idx++}`;
    const player = generatePlayer(rng, pid, {
      tier: i < 14 ? 'DOMESTIC' : 'YOUTH',
      isOverseas: i < 4 ? true : false,
      usedNames,
    });
    const basePot = Math.max(55, Math.min(85, Math.round(rng.normal(70, 8))));
    player.hidden.potential = i === 0 && hasEliteProspect ? rng.int(88, 94) : Math.max(getPlayerOverall(player), basePot);
    graduate(player);
    ensureRatingLayers(player);
    state.players[pid] = player;
    state.domesticPoolIds.push(pid);
    newPlayers.push(player);
  }
  return newPlayers;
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
  const hasLongTermInjury = team.squadIds.some((id) => (state.players[id]?.injury?.daysRemaining ?? 0) >= 14);
  if (team.squadIds.length >= 18 && !hasLongTermInjury) {
    return { ok: false, error: 'Injury replacement is only permitted when a squad player is out for 14+ days.' };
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
  recomputePurse(team);
  state.domesticPoolIds = state.domesticPoolIds.filter((id) => id !== playerId);
  gameEvents.emit('CONTRACT_SIGNED', { playerId, teamId, salaryCr: player.basePriceCr, years: 1 });
  return { ok: true };
}

/**
 * Every non-retired player without a club must be discoverable (Scouting pool) and eligible for the
 * next auction. Players released, expired or left unsold used to end up in neither list and
 * effectively vanished. Returns how many were (re)added.
 */
export function syncFreeAgentPool(state: GameState): number {
  const inPool = new Set(state.domesticPoolIds);
  const onSquad = new Set(Object.values(state.teams).flatMap((t) => t.squadIds));
  let added = 0;
  for (const p of Object.values(state.players)) {
    if (p.isRetired || p.contract.teamId !== null || onSquad.has(p.id) || inPool.has(p.id)) continue;
    state.domesticPoolIds.push(p.id);
    inPool.add(p.id);
    added++;
  }
  return added;
}
