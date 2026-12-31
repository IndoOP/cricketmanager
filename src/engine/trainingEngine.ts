import {developmentFactor,retireToStaff} from './pathways'
import {reconsider} from './career'
import { DevelopmentPath, GameState, GroomingState, MatchResult, Player, PlayerTrainingPlan, TagId, Team, TrainingFocus } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall, isBowlerOption, isSpinStyle, recomputePurse } from './playerUtils';
import { gameEvents } from './eventBus';
import { addModifier, getPlayerAttr } from './ratingLayers';
import { isHallOfFameEligible } from './legacyEngine';
import { evaluatePlayerTags } from './tags';

export const DEVELOPMENT_CONFIG = {
  seasonCap: 3,
  xpDivisor: 76,
  attrTrainingCap: 86,
  intensityMult: { LIGHT: 0.6, NORMAL: 1.0, HEAVY: 1.3 },
  matchBaseXp: 2,
  matchXpPerBallFaced: 0.08,
  matchXpPerBallBowled: 0.12,
  matchPlayoffBonusXp: 2,
  retirementStartAge: 32, // retirement becomes possible after this age...
  retirementSlope: 0.10,  // ...and rises 10% per year (33: 10%, 35: 30%, 38: 60%)
  forcedRetirementAge: 41,
  minYouthIntake: 20,
} as const;

export const CAMP_CONFIG = {
  /** XP a normal-intensity camp adds (about six weeks of daily training). */
  baseXp: 45,
  heavyInjuryChance: 0.05,
} as const;

export const FATIGUE_CONFIG = {
  matchBase: 6,
  paceBallCost: 0.45,
  spinBallCost: 0.3,
  facedBallCost: 0.16,
  keeperBonus: 3,
  awayBonus: 2,
  baseDailyRecovery: 7,
  fitnessCoachFactor: 0.06,
  medicalLevelFactor: 0.4,
  restMultiplier: 2,
  baseMatchInjuryProb: 0.004,
  fatigueInjurySlope: 0.06,
} as const;

// A full pace spell costs about 17 points before stamina and travel.
function matchInjuryProbability(p: Player): number {
  const recurrence = p.riskDays ? (p.riskDays > 7 ? 12 : 4) : 1;
  const strain = 1 + Math.max(0, p.fatigue - 45) * FATIGUE_CONFIG.fatigueInjurySlope;
  return FATIGUE_CONFIG.baseMatchInjuryProb * recurrence * (p.physical.injuryProneness / 50) * strain;
}

// Advisory only. Selection stays with the manager, even during a busy week.
export function shouldRecommendRest(p: Player): boolean {
  if (p.injury || p.absence) return false;
  return (p.fatigue >= 65 || (p.riskDays ?? 0) > 0) && matchInjuryProbability(p) >= 0.01;
}

function getRelevantCoachRating(
  focus: TrainingFocus,
  head: number,
  bat: number,
  bowl: number,
  field: number,
  fitness: number
): number {
  switch (focus) {
    case 'STRIKE_ROTATION':
    case 'BATTING_PACE':
    case 'BATTING_SPIN':
    case 'POWER_HITTING':
    case 'POWERPLAY_BATTING':
    case 'DEATH_BATTING':
    case 'SPIN_HITTING':
      return bat;
    case 'CHANGE_OF_PACE':
    case 'BOWLING_ACCURACY':
    case 'BOWLING_PACE_SEAM':
    case 'BOWLING_SPIN_VARIATIONS':
    case 'BOWLING_ALL_ROUND':
    case 'DEATH_BOWLING':
      return bowl;
    case 'FIELDING':
      return field;
    case 'FITNESS':
      return fitness;
    default:
      return head;
  }
}

function pickWeightedDevAttribute(player: Player, focus: TrainingFocus, rng: SeededRNG): string | null {
  const isBowler = isBowlerOption(player);
  const isSpin = isSpinStyle(player.bowlingStyle);
  let pool: string[];
  switch (focus) {
    case 'STRIKE_ROTATION':
      pool=['batting.timing','batting.running','batting.temperament'];break;
    case 'CHANGE_OF_PACE':
      pool=isBowler?['bowling.variations','bowling.accuracy','bowling.variations']:['batting.timing'];break;
    case 'BATTING_PACE':
      pool = ['batting.vsPace', 'batting.timing', 'batting.temperament'];
      break;
    case 'BATTING_SPIN':
      pool = ['batting.vsSpin', 'batting.temperament', 'batting.timing'];
      break;
    case 'POWER_HITTING':
      pool = ['batting.power', 'batting.timing', 'batting.vsPace'];
      break;
    case 'POWERPLAY_BATTING':
      pool = ['batting.power', 'batting.timing', 'batting.vsPace'];
      break;
    case 'DEATH_BATTING':
      pool = ['batting.power', 'mental.composure', 'batting.running'];
      break;
    case 'SPIN_HITTING':
      pool = ['batting.vsSpin', 'batting.power', 'batting.timing'];
      break;
    case 'BOWLING_ACCURACY':
      pool = isBowler ? ['bowling.accuracy', 'bowling.variations', 'bowling.deathSkill'] : ['batting.timing', 'fielding.ground'];
      break;
    case 'BOWLING_PACE_SEAM':
      pool = isBowler && !isSpin ? ['bowling.swing', 'bowling.seam', 'bowling.speed', 'bowling.accuracy'] : ['bowling.accuracy', 'fielding.ground'];
      break;
    case 'BOWLING_SPIN_VARIATIONS':
      pool = isBowler && isSpin ? ['bowling.spin', 'bowling.variations', 'bowling.accuracy'] : ['bowling.accuracy', 'fielding.ground'];
      break;
    case 'BOWLING_ALL_ROUND':
      pool = isBowler
        ? isSpin
          ? ['bowling.spin', 'bowling.accuracy', 'bowling.variations']
          : ['bowling.seam', 'bowling.swing', 'bowling.accuracy', 'bowling.deathSkill']
        : ['batting.timing', 'batting.vsPace'];
      break;
    case 'DEATH_BOWLING':
      pool = isBowler ? ['bowling.deathSkill', 'bowling.accuracy', 'bowling.variations'] : ['batting.power', 'mental.composure'];
      break;
    case 'FIELDING':
      pool = ['fielding.catching', 'fielding.ground', 'fielding.throwing'];
      break;
    case 'FITNESS':
      pool = ['physical.stamina', 'batting.running', 'fielding.ground'];
      break;
    default:
      if (player.role === 'PACE_BOWLER') {
        pool = ['bowling.accuracy', 'bowling.seam', 'bowling.swing', 'bowling.deathSkill', 'bowling.speed'];
      } else if (player.role === 'SPIN_BOWLER') {
        pool = ['bowling.spin', 'bowling.accuracy', 'bowling.variations', 'bowling.deathSkill'];
      } else if (player.role === 'ALL_ROUNDER_PACE' || player.role === 'ALL_ROUNDER_SPIN') {
        pool = isSpin
          ? ['batting.vsPace', 'batting.power', 'bowling.spin', 'bowling.accuracy']
          : ['batting.vsPace', 'batting.power', 'bowling.seam', 'bowling.accuracy'];
      } else if (player.role === 'WICKETKEEPER') {
        pool = ['batting.vsPace', 'batting.vsSpin', 'batting.timing', 'fielding.wicketkeeping'];
      } else {
        pool = ['batting.vsPace', 'batting.vsSpin', 'batting.power', 'batting.timing', 'batting.temperament'];
      }
      break;
  }
  const path = player.grooming?.developmentPath;
  if (path === 'POWER_HITTER') pool = [...pool, 'batting.power', 'batting.vsPace'];
  else if (path === 'ANCHOR') pool = [...pool, 'batting.temperament', 'batting.timing'];
  else if (path === 'DEATH_SPECIALIST') pool = [...pool, isBowler ? 'bowling.deathSkill' : 'batting.power', 'mental.composure'];
  else if (path === 'SPIN_HITTER') pool = [...pool, 'batting.vsSpin', 'batting.power'];
  else if (path === 'PP_ENFORCER') pool = [...pool, isBowler ? 'bowling.swing' : 'batting.power', 'batting.timing'];

  const eligible = pool.filter((k) => getPlayerAttr(player, k) < DEVELOPMENT_CONFIG.attrTrainingCap);
  if (eligible.length === 0) return null;
  return rng.pick(eligible);
}

const INJURY_TYPES: { type: string; severity: 'MINOR' | 'MODERATE' | 'SEVERE'; minDays: number; maxDays: number }[] = [
  { type: 'Hamstring Strain', severity: 'MINOR', minDays: 4, maxDays: 9 },
  { type: 'Side Strain', severity: 'MODERATE', minDays: 10, maxDays: 18 },
  { type: 'Groin Niggle', severity: 'MINOR', minDays: 3, maxDays: 7 },
  { type: 'Shoulder Soreness', severity: 'MODERATE', minDays: 8, maxDays: 16 },
  { type: 'Lower Back Stress', severity: 'SEVERE', minDays: 20, maxDays: 38 },
  { type: 'Ankle Sprain', severity: 'MINOR', minDays: 5, maxDays: 11 },
];

export function processDailyTeamCondition(state: GameState, rng: SeededRNG): string[] {
  const improvedIds: string[] = [];

  for (const team of Object.values(state.teams)) {
    const fitnessCoach = team.staff.find((s) => s.role === 'FITNESS_COACH');
    const headCoach = team.staff.find((s) => s.role === 'HEAD_COACH');
    const batCoach = team.staff.find((s) => s.role === 'BATTING_COACH');
    const bowlCoach = team.staff.find((s) => s.role === 'BOWLING_COACH');
    const fieldCoach = team.staff.find((s) => s.role === 'FIELDING_COACH');

    const medicalBonus = team.facilities.medicalCenter * 0.08+(team.policy?.medical?.15:0);
    const trainingGroundBonus = team.facilities.trainingGround * 0.12;

    for (const pid of team.squadIds) {
      const player = state.players[pid];
      if (!player) continue;

      // 1. Injury recovery
      if(team.policy?.focus==="Recovery")player.fatigue=Math.max(0,player.fatigue-1)
      if(player.riskDays)player.riskDays--
      if (player.injury) {
        const extraHeal = rng.chance(medicalBonus + ((fitnessCoach?.rating ?? 60) - 60) * 0.004) ? 1 : 0;
        player.injury.daysRemaining = Math.max(0, player.injury.daysRemaining - 1 - extraHeal - Number(player.rehab==="PHYSIO" && player.injury.daysRemaining%3===0));
        player.fatigue = Math.max(0, player.fatigue - 10);
        if (player.injury.daysRemaining === 0) {
          player.recurrence={...player.injury}
          player.riskDays=player.rehab==='REST'?3:7
          player.rehab=undefined
          player.injury = null;
          player.physical.fitness = Math.max(82, player.physical.fitness);
          gameEvents.emit('PLAYER_RECOVERED', { playerId: pid, teamId: team.id });
          if (team.id === state.userTeamId) {
            state.inbox.unshift({
              id: `msg_rec_${state.clock.day}_${pid}`,
              day: state.clock.day,
              seasonNumber: state.clock.seasonNumber,
              category: 'MEDICAL',
              title: `${player.name} cleared for selection`,
              body: `Medical staff have cleared ${player.name} to return to full training and match selection.`,
              isRead: false,
            });
          }
        }
        continue;
      }

      // 2. Training plan & fatigue
      const plan: PlayerTrainingPlan = team.trainingPlans[pid] ?? {
        playerId: pid,
        focus: 'NONE',
        intensity: 'NORMAL',
      };

      const dailyRec =
        FATIGUE_CONFIG.baseDailyRecovery +
        Math.max(0, (fitnessCoach?.rating ?? 65) - 60) * FATIGUE_CONFIG.fitnessCoachFactor +
        team.facilities.medicalCenter * FATIGUE_CONFIG.medicalLevelFactor;

      if (plan.focus === 'REST') {
        const restRecovery = dailyRec * FATIGUE_CONFIG.restMultiplier;
        player.fatigue = Math.max(0, Number((player.fatigue - restRecovery).toFixed(1)));
        player.physical.fitness = Math.min(100, player.physical.fitness + 3);
      } else {
        const intensityLoad = plan.intensity === 'HEAVY' ? 2.0 : plan.intensity === 'LIGHT' ? -0.5 : 0;
        player.fatigue = Math.max(0, Math.min(100, Number((player.fatigue - dailyRec + intensityLoad).toFixed(1))));
      }

      // 3. Training injury risk (if high fatigue + heavy intensity)
      const injuryRisk =
        (player.fatigue > 75 ? 0.012 : 0.0015) *
        (plan.intensity === 'HEAVY' ? 1.8 : plan.intensity === 'LIGHT' ? 0.4 : 1.0) *
        (player.physical.injuryProneness / 50) *
        (1 - medicalBonus * 0.5);

      if (plan.focus !== 'REST' && rng.chance(injuryRisk)) {
        const inj = rng.pick(INJURY_TYPES);
        const days = Math.max(2, Math.round(rng.int(inj.minDays, inj.maxDays) * (1 - medicalBonus * 0.3)));
        player.injury = {
          type: inj.type,
          severity: inj.severity,
          daysRemaining: days,
          totalDays: days,
        };
        gameEvents.emit('PLAYER_INJURED', { playerId: pid, teamId: team.id, injuryType: inj.type, days });
        if (team.id === state.userTeamId) {
          state.inbox.unshift({
            id: `msg_inj_${state.clock.day}_${pid}`,
            day: state.clock.day,
            seasonNumber: state.clock.seasonNumber,
            category: 'MEDICAL',
            title: `Injury Alert: ${player.name}`,
            body: `${player.name} suffered a ${inj.type} (${inj.severity}) in training and is expected to be out for ${days} days.`,
            isRead: false,
          });
        }
        continue;
      }

      // 4. Daily XP accumulation (monthly tick converts XP into OVR gains)
      if (plan.focus !== 'REST') {
        const intensity = DEVELOPMENT_CONFIG.intensityMult[plan.intensity];
        const relevantCoach = getRelevantCoachRating(
          plan.focus,
          headCoach?.rating ?? 70,
          batCoach?.rating ?? 70,
          bowlCoach?.rating ?? 70,
          fieldCoach?.rating ?? 70,
          fitnessCoach?.rating ?? 70
        );
        const coach = 1 + (relevantCoach - 70) * 0.008;
        const facilityLevel = player.age <= 21 ? team.facilities.academy : team.facilities.trainingGround;
        const facility = 1 + 0.06 * (facilityLevel - 1);
        player.xp = (player.xp ?? 0) + intensity * coach * facility;
        if (plan.focus === 'FITNESS') {
          player.physical.fitness = Math.min(100, player.physical.fitness + 1.5);
        }
      }

      // 5. Playing time happiness & morale drift (10% toward target daily)
      const isStarter = team.playingXIIds.includes(pid);
      const isSub = team.impactPlayerIds.includes(pid);
      let happinessTarget = 70;
      if(player.room?.club===team.id)happinessTarget+=(player.room.trust+player.room.role+player.room.opportunity-180)*.1
      if (player.playingTimePromise === 'STARTER') {
        happinessTarget += isStarter ? 10 : state.clock.phase === 'LEAGUE' ? -25 : 0;
      } else if (player.playingTimePromise === 'ROTATION') {
        happinessTarget += isStarter || isSub ? 10 : state.clock.phase === 'LEAGUE' ? -12 : 0;
      }
      const expectedValueCr = Math.max(0.5, (getPlayerOverall(player) - 55) * 0.45);
      if (player.contract.salaryCr > 0 && player.contract.salaryCr < expectedValueCr * 0.5) {
        happinessTarget -= 10;
      }
      happinessTarget = Math.max(10, Math.min(98, happinessTarget));
      player.happiness = Math.max(
        10,
        Math.min(99, Number((player.happiness + (happinessTarget - player.happiness) * 0.1).toFixed(1)))
      );

      // 6. Unhappy player conversations & role promise tracking
      if (team.id === state.userTeamId) {
        if (player.happiness < 40) {
          player.unhappyDays = (player.unhappyDays ?? 0) + 1;
          if (player.unhappyDays >= 10 && state.clock.day - (player.lastConversationDay ?? -999) >= 14) {
            player.lastConversationDay = state.clock.day;
            state.inbox.unshift({
              id: `msg_conv_${state.clock.day}_${pid}`,
              day: state.clock.day,
              seasonNumber: state.clock.seasonNumber,
              category: 'MEDIA',
              title: `Player Concern: ${player.name}`,
              body: `${player.name} is unhappy with their current situation (Happiness ${Math.round(player.happiness)}). How would you like to respond?`,
              isRead: false,
              actionRequired: true,
              conversationPlayerId: pid,
              conversationOptions: [
                { id: 'PROMISE_ROLE', label: 'Promise a regular role (next 25 days)' },
                { id: 'EXPLAIN_HONESTLY', label: 'Explain squad situation honestly' },
                { id: 'LIST_FOR_TRADE', label: 'Make available for trade' },
              ],
            });
          }
        } else {
          player.unhappyDays = 0;
        }

        if (player.rolePromise && state.clock.day >= player.rolePromise.deadlineDay) {
          const playedSince = player.careerStats.matches - player.rolePromise.startMatches;
          if (playedSince < player.rolePromise.minMatches) {
            player.happiness = Math.max(5, player.happiness - 30);
            if(player.room)player.room.trust=Math.max(1,player.room.trust-12)
            team.dressingRoomCohesion = Math.max(10, team.dressingRoomCohesion - 5);
            state.inbox.unshift({
              id: `msg_promise_broken_${state.clock.day}_${pid}`,
              day: state.clock.day,
              seasonNumber: state.clock.seasonNumber,
              category: 'BOARD',
              title: `Broken Promise: ${player.name}`,
              body: `${player.name} only featured in ${playedSince} match(es) against the promised ${player.rolePromise.minMatches}. Happiness (-30) and dressing room cohesion (-5) dropped.`,
              isRead: false,
            });
          }
          player.rolePromise = null;
        }
      }
    }

    // Update dressing room cohesion
    const avgHappiness =
      team.squadIds.reduce((s, id) => s + (state.players[id]?.happiness ?? 70), 0) /
      Math.max(1, team.squadIds.length);
    team.dressingRoomCohesion = Math.round(team.dressingRoomCohesion * 0.8 + avgHappiness * 0.2);
  }

  if (improvedIds.length > 0) {
    gameEvents.emit('TRAINING_COMPLETED', { day: state.clock.day, improvedPlayerIds: improvedIds });
  }
  return improvedIds;
}

export function ensureGroomingState(player: Player): GroomingState {
  if (!player.grooming) {
    const ovr = getPlayerOverall(player);
    player.grooming = {
      stage: player.isUncapped
        ? (player.careerStats.matches > 20 ? 'DEVELOPING' : 'PROSPECT')
        : ovr >= 84
        ? 'STAR'
        : 'BREAKOUT',
      careerArc: player.age <= 24 ? 'RISING' : player.age <= 31 ? 'PEAK' : 'VETERAN',
      developmentPath: 'NONE',
      mentorId: null,
      isOnDomesticLoan: false,
      seasonsTracked: 0,
      ballsFaced: 0,
      ballsBowled: 0,
      matchesPlayed: 0,
      paceBallsFaced: 0,
      spinBallsFaced: 0,
      ppBallsBowled: 0,
      midBallsBowled: 0,
      deathBallsBowled: 0,
      clutchBalls: 0,
      potentialRealized: Math.min(100, Math.round((ovr / Math.max(1, player.hidden.potential)) * 100)),
      lastGrowthDay: 0,
      growthHistory: [],
      trainingFocusHistory: [],
      ceilingReached: ovr >= player.hidden.potential,
    };
  } else if (!player.grooming.careerArc) {
    player.grooming.careerArc = player.age <= 24 ? 'RISING' : player.age <= 31 ? 'PEAK' : 'VETERAN';
  }
  return player.grooming;
}

const FOCUS_TAG_MAP: Partial<Record<TrainingFocus, TagId>> = {
  POWERPLAY_BATTING: 'PP_PRO_BAT',
  DEATH_BATTING: 'DEATH_PRO_BAT',
  SPIN_HITTING: 'SPIN_SMASHER',
  BATTING_SPIN: 'SPIN_SMASHER',
  BATTING_PACE: 'PACE_BASHER',
  POWER_HITTING: 'FINISHER',
  DEATH_BOWLING: 'DEATH_PRO_BOWL',
  BOWLING_PACE_SEAM: 'PP_PRO_BOWL',
};

const PATH_TAG_MAP: Partial<Record<DevelopmentPath, TagId>> = {
  POWER_HITTER: 'PACE_BASHER',
  ANCHOR: 'ANCHOR',
  DEATH_SPECIALIST: 'DEATH_PRO_BOWL',
  SPIN_HITTER: 'SPIN_SMASHER',
  PP_ENFORCER: 'PP_PRO_BAT',
};

export function processMonthlyDevelopment(state: GameState, rng: SeededRNG): string[] {
  const improvedIds: string[] = [];
  for (const team of Object.values(state.teams)) {
    const teamMatchesPlayed = Math.max(0, ...team.squadIds.map((id) => state.players[id]?.seasonStats.matches ?? 0));
    const academyBonus = 1 + Math.max(0, (team.facilities?.academy ?? 1) - 1) * 0.06;

    for (const pid of team.squadIds) {
      const p = state.players[pid];
      if (!p || p.isRetired) continue;
      const g = ensureGroomingState(p);
      g.careerArc = p.age <= 24 ? 'RISING' : p.age <= 31 ? 'PEAK' : 'VETERAN';

      const ovr = getPlayerOverall(p);
      const room = Math.max(0, p.hidden.potential - ovr);
      const focus = team.trainingPlans[pid]?.focus ?? 'NONE';

      // Domestic loan grants steady match XP
      if (g.isOnDomesticLoan && !p.injury) {
        p.xp = (p.xp ?? 0) + 14;
      }

      // Advance tag progress from training focus, development path, and mentor
      const targetTag = FOCUS_TAG_MAP[focus] ?? PATH_TAG_MAP[g.developmentPath ?? 'NONE'];
      if (targetTag) {
        p.tagProgress = p.tagProgress ?? {};
        let tagStep = 10;
        if (g.mentorId === 'COACH') tagStep += 4;
        else if (g.mentorId && state.players[g.mentorId]) {
          const mentor = state.players[g.mentorId];
          if (mentor.tags?.some((t) => t.id === targetTag)) tagStep += 5;
          else tagStep += 2;
        }
        if (g.isOnDomesticLoan) tagStep += 3;
        const nextProg = Math.min(100, (p.tagProgress[targetTag] ?? 0) + tagStep);
        p.tagProgress[targetTag] = nextProg;
        if (nextProg >= 100 && !p.tags?.some((t) => t.id === targetTag)) {
          p.tags = [...(p.tags ?? []), { id: targetTag, level: 1, earnedSeason: state.clock.seasonNumber }];
        }
      }

      if (room === 0) {
        p.xp = 0;
        g.ceilingReached = true;
        continue;
      }

      const ageRate =
        p.age <= 21 ? 1.0 : p.age <= 24 ? 0.78 : p.age <= 27 ? 0.5 : p.age <= 30 ? 0.25 : 0.08;
      const xp = p.xp ?? 0;
      let gain = (xp / DEVELOPMENT_CONFIG.xpDivisor) * ageRate * (p.hidden.developmentRate / 70) * Math.min(1, room / 10);

      gain*=developmentFactor(p)
      // Facility academy bonus for young players
      if (p.age <= 23) gain *= academyBonus*(team.policy?.focus==='Youth'?1.25:1);
      if(team.policy?.focus==='Recovery')gain*=.92;

      // Mentor bonus (bounded +15%..+25%)
      if (g.mentorId === 'COACH') {
        gain *= 1.15;
      } else if (g.mentorId && state.players[g.mentorId]) {
        const mentor = state.players[g.mentorId];
        const mentorSkill = (mentor.mental.leadership + mentor.hidden.professionalism) / 200;
        gain *= 1 + Math.min(0.25, 0.1 + mentorSkill * 0.15);
      }

      // Playing time matters: benched players develop slower unless on domestic loan
      if (teamMatchesPlayed >= 4 && p.seasonStats.matches === 0 && !g.isOnDomesticLoan) {
        gain *= 0.65;
      }

      if (ovr >= 82) gain *= 0.35;
      else if (ovr >= 76) gain *= 0.65;

      const seasonGained = p.seasonOvrGained ?? 0;
      gain = Math.min(gain, room, Math.max(0, DEVELOPMENT_CONFIG.seasonCap - seasonGained));
      const total = gain + (p.xpCarry ?? 0);
      const targetSteps = Math.floor(total);
      p.xpCarry = Number((total - targetSteps).toFixed(4));
      p.xp = 0;

      if (targetSteps <= 0) continue;

      const targetOvr = Math.min(p.hidden.potential, ovr + targetSteps);
      let safety = 0;
      while (getPlayerOverall(p) < targetOvr && safety < 24) {
        safety++;
        const key = pickWeightedDevAttribute(p, focus, rng);
        if (!key) break;
        const applied = addModifier(p, key, 1);
        if (applied <= 0) break;
      }
      const gainedOvr = Math.max(0, getPlayerOverall(p) - ovr);
      if (gainedOvr > 0) {
        p.seasonOvrGained = seasonGained + gainedOvr;
        improvedIds.push(pid);
      }
      g.potentialRealized = Math.min(100, Math.round((getPlayerOverall(p) / Math.max(1, p.hidden.potential)) * 100));
      evaluatePlayerTags(p, state.clock.seasonNumber);
    }
  }
  if (improvedIds.length > 0) {
    gameEvents.emit('TRAINING_COMPLETED', { day: state.clock.day, improvedPlayerIds: improvedIds });
  }
  return improvedIds;
}

export interface GroomingReport {
  potentialRealizedPct: number;
  stageLabel: string;
  careerArc: 'RISING' | 'PEAK' | 'VETERAN';
  bottleneck: string;
  recommendedFocus: TrainingFocus;
  path: DevelopmentPath;
  mentorName: string | null;
  isUncertain: boolean;
  isOnDomesticLoan: boolean;
}

export function getGroomingReport(game: GameState, player: Player): GroomingReport {
  const g = player.grooming;
  const ovr = getPlayerOverall(player);
  const isUserTeam = player.contract.teamId === game.userTeamId;
  const rep = game.scoutReports?.[player.id];
  const isUncertain = !isUserTeam && (rep?.knowledgeLevel ?? 0) < 80;

  const potentialRealizedPct = isUncertain
    ? Math.min(95, Math.max(40, Math.round((ovr / Math.max(1, ovr + 8)) * 100)))
    : Math.min(100, Math.round((ovr / Math.max(1, player.hidden.potential)) * 100));

  const careerArc: 'RISING' | 'PEAK' | 'VETERAN' =
    g?.careerArc ?? (player.age <= 24 ? 'RISING' : player.age <= 31 ? 'PEAK' : 'VETERAN');

  let bottleneck = 'None — progressing well';
  if (player.injury) bottleneck = `Injured (${player.injury.daysRemaining}d remaining)`;
  else if (ovr >= player.hidden.potential && !isUncertain) bottleneck = 'Potential ceiling reached';
  else if (player.age >= 32) bottleneck = 'Age curve slowing physical/reflex gains';
  else if (player.seasonStats.matches === 0 && !g?.isOnDomesticLoan) bottleneck = 'Lack of match time (consider XI rotation or Domestic Loan)';
  else if (player.hidden.professionalism < 55 && !isUncertain) bottleneck = 'Low professionalism reduces training consistency';
  else if (!g?.mentorId && player.age <= 24) bottleneck = 'No mentor assigned — pair with a senior or coach';

  const isBowler = isBowlerOption(player);
  const isSpin = isSpinStyle(player.bowlingStyle);
  let recommendedFocus: TrainingFocus = 'FITNESS';
  if (shouldRecommendRest(player)) recommendedFocus = 'REST';
  else if (isBowler) {
    recommendedFocus = isSpin
      ? 'BOWLING_SPIN_VARIATIONS'
      : player.bowling.deathSkill < player.bowling.accuracy
      ? 'DEATH_BOWLING'
      : 'BOWLING_PACE_SEAM';
  } else if (player.batting.vsSpin < player.batting.vsPace - 6) {
    recommendedFocus = 'SPIN_HITTING';
  } else if (player.role === 'FINISHER') {
    recommendedFocus = 'DEATH_BATTING';
  } else if (player.role === 'OPENER') {
    recommendedFocus = 'POWERPLAY_BATTING';
  } else {
    recommendedFocus = 'BATTING_PACE';
  }

  let mentorName: string | null = null;
  if (g?.mentorId === 'COACH') mentorName = 'Specialist Coach';
  else if (g?.mentorId && game.players[g.mentorId]) mentorName = game.players[g.mentorId].name;

  return {
    potentialRealizedPct,
    stageLabel: g?.stage ?? (player.isUncapped ? 'PROSPECT' : careerArc),
    careerArc,
    bottleneck,
    recommendedFocus,
    path: g?.developmentPath ?? 'NONE',
    mentorName,
    isUncertain,
    isOnDomesticLoan: Boolean(g?.isOnDomesticLoan),
  };
}

export function autoAssignBenchTraining(team: Team, players: Record<string, Player>): number {
  let count = 0;
  const xiSet = new Set([...team.playingXIIds, ...(team.batFirstXIIds ?? []), ...(team.bowlFirstXIIds ?? [])]);
  for (const pid of team.squadIds) {
    if (xiSet.has(pid)) continue;
    const p = players[pid];
    if (!p || p.injury) continue;

    let focus: TrainingFocus = 'FITNESS';
    if (shouldRecommendRest(p)) {
      focus = 'REST';
    } else if (p.role === 'PACE_BOWLER') {
      const minStat = Math.min(p.bowling.accuracy, p.bowling.deathSkill, p.bowling.seam);
      focus =
        minStat === p.bowling.deathSkill
          ? 'DEATH_BOWLING'
          : minStat === p.bowling.seam
          ? 'BOWLING_PACE_SEAM'
          : 'BOWLING_ALL_ROUND';
    } else if (p.role === 'SPIN_BOWLER') {
      const minStat = Math.min(p.bowling.accuracy, p.bowling.spin, p.bowling.variations);
      focus = minStat === p.bowling.accuracy ? 'BOWLING_ACCURACY' : 'BOWLING_SPIN_VARIATIONS';
    } else if (p.role === 'ALL_ROUNDER_PACE' || p.role === 'ALL_ROUNDER_SPIN') {
      const batWeak = Math.min(p.batting.vsPace, p.batting.vsSpin, p.batting.power);
      const bowlWeak = Math.min(p.bowling.accuracy, p.bowling.variations, p.bowling.deathSkill);
      focus = bowlWeak < batWeak ? 'BOWLING_ALL_ROUND' : p.batting.power < p.batting.vsPace ? 'POWER_HITTING' : 'BATTING_PACE';
    } else {
      const minBat = Math.min(p.batting.vsPace, p.batting.vsSpin, p.batting.power);
      focus = minBat === p.batting.vsSpin ? 'BATTING_SPIN' : minBat === p.batting.power ? 'POWER_HITTING' : 'BATTING_PACE';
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

export function applyPostMatchCondition(
  team: Team,
  players: Record<string, Player>,
  won: boolean,
  rng: SeededRNG,
  matchResult?: MatchResult,
  state?: GameState
): void {
  const ballsFacedMap = new Map<string, number>();
  const ballsBowledMap = new Map<string, number>();
  const participantIds = new Set<string>(team.playingXIIds);

  if (matchResult) {
    for (const inn of [matchResult.innings1, matchResult.innings2]) {
      if (inn.battingTeamId === team.id) {
        for (const b of inn.batters) {
          ballsFacedMap.set(b.playerId, (ballsFacedMap.get(b.playerId) ?? 0) + b.balls);
          if (b.balls > 0 || b.isOut) participantIds.add(b.playerId);
        }
        if (inn.impactPlayerUsedId) participantIds.add(inn.impactPlayerUsedId);
      }
      if (inn.bowlingTeamId === team.id) {
        for (const bw of inn.bowlers) {
          ballsBowledMap.set(bw.playerId, (ballsBowledMap.get(bw.playerId) ?? 0) + bw.balls);
          participantIds.add(bw.playerId);
        }
        if (inn.impactPlayerUsedId) participantIds.add(inn.impactPlayerUsedId);
      }
    }
  }

  const medicalBonus = team.facilities.medicalCenter * 0.08;
  const fixture = state && matchResult ? state.fixtures.find((f) => f.id === matchResult.matchId) : undefined;
  const isAway = fixture ? fixture.homeTeamId !== team.id : false;

  for (const pid of participantIds) {
    const p = players[pid];
    if (!p) continue;
    const ballsFaced = ballsFacedMap.get(pid) ?? 0;
    const ballsBowled = ballsBowledMap.get(pid) ?? 0;
    const isKeeper = pid === team.wicketkeeperId || p.role === 'WICKETKEEPER';
    const bowlCost = isSpinStyle(p.bowlingStyle) ? FATIGUE_CONFIG.spinBallCost : FATIGUE_CONFIG.paceBallCost;
    const rawWorkload =
      FATIGUE_CONFIG.matchBase +
      ballsBowled * bowlCost +
      ballsFaced * FATIGUE_CONFIG.facedBallCost +
      (isKeeper ? FATIGUE_CONFIG.keeperBonus : 0) +
      (isAway ? FATIGUE_CONFIG.awayBonus : 0);
    const staminaScale = Math.max(0.72, Math.min(1.25, 1.15 - (p.physical.stamina - 50) * 0.006));
    const fatigueGain = Math.round(rawWorkload * staminaScale);

    p.fatigue = Math.min(100, Number((p.fatigue + fatigueGain).toFixed(1)));
    p.morale = Math.max(20, Math.min(99, p.morale + (won ? rng.int(2, 5) : -rng.int(1, 4))));

    // Match XP accumulation (monthly tick converts XP into OVR gains)
    const isPlayoff = matchResult ? matchResult.stage !== 'LEAGUE' : false;
    p.xp =
      (p.xp ?? 0) +
      DEVELOPMENT_CONFIG.matchBaseXp +
      ballsFaced * DEVELOPMENT_CONFIG.matchXpPerBallFaced +
      ballsBowled * DEVELOPMENT_CONFIG.matchXpPerBallBowled +
      (isPlayoff ? DEVELOPMENT_CONFIG.matchPlayoffBonusXp : 0);

    // Rolling form: form = 0.7*form + 0.3*perf
    if (matchResult) {
      const batEntry = [...matchResult.innings1.batters, ...matchResult.innings2.batters].find((b) => b.playerId === pid);
      const bowlEntry = [...matchResult.innings1.bowlers, ...matchResult.innings2.bowlers].find((bw) => bw.playerId === pid);

      let matchRating = 6.0;
      if (batEntry && (batEntry.balls > 0 || batEntry.isOut)) {
        const sr = batEntry.balls > 0 ? (batEntry.runs / batEntry.balls) * 100 : 100;
        matchRating += (batEntry.runs - 18) * 0.06 + (sr - 125) * 0.015;
      }
      if (bowlEntry && bowlEntry.balls > 0) {
        const econ = bowlEntry.runs / (bowlEntry.balls / 6);
        matchRating += bowlEntry.wickets * 1.1 + (8.2 - econ) * 0.35;
      }
      if (won) matchRating += 0.3;
      matchRating = Math.max(1, Math.min(10, matchRating));
      const perf = Math.max(10, Math.min(95, 50 + (matchRating - 6) * 14));
      p.form = Math.max(10, Math.min(95, Number((0.7 * p.form + 0.3 * perf).toFixed(1))));

      const goodInnings = batEntry && (batEntry.runs >= 35 || (batEntry.runs >= 25 && batEntry.balls <= 16));
      const goodSpell =
        bowlEntry &&
        (bowlEntry.wickets >= 2 || (bowlEntry.balls >= 18 && bowlEntry.runs / (bowlEntry.balls / 6) <= 7.0));

      if (goodInnings || goodSpell) {
        p.morale = Math.min(99, p.morale + rng.int(3, 5));
      }
    } else {
      p.form = Math.max(10, Math.min(95, Number((p.form + (won ? 1.5 : -1)).toFixed(1))));
    }

    if (!p.injury && rng.chance(matchInjuryProbability(p))) {
      const inj = rng.pick(INJURY_TYPES);
      const days = Math.max(2, Math.round(rng.int(inj.minDays, inj.maxDays) * (1 - medicalBonus * 0.3)));
      p.injury = {
        type: p.riskDays&&p.recurrence?p.recurrence.type:inj.type,
        severity: inj.severity,
        daysRemaining: days,
        totalDays: days,
      };
      gameEvents.emit('PLAYER_INJURED', { playerId: pid, teamId: team.id, injuryType: inj.type, days });
      if (state && team.id === state.userTeamId) {
        state.inbox.unshift({
          id: `msg_match_inj_${state.clock.day}_${pid}`,
          day: state.clock.day,
          seasonNumber: state.clock.seasonNumber,
          category: 'MEDICAL',
          title: `Match Injury: ${p.name}`,
          body: `${p.name} picked up a ${inj.type} (${inj.severity}) during the match and is out for ${days} days.`,
          isRead: false,
        });
      }
    }
  }

  // Benched players drift 1 point per match toward 50 form
  for (const pid of team.squadIds) {
    if (participantIds.has(pid)) continue;
    const p = players[pid];
    if (!p || p.isRetired) continue;
    if (p.form !== 50) {
      const delta = Math.sign(50 - p.form) * Math.min(1, Math.abs(50 - p.form));
      p.form = Number((p.form + delta).toFixed(1));
    }
  }
}

export function processOffSeasonProgression(state: GameState, rng: SeededRNG): string[] {
  const retiredNames: string[] = [];
  for (const p of Object.values(state.players)) {
    if (p.isRetired) continue;

    p.fatigue = 0;
    p.seasonOvrGained = 0;
    if (state.careerMode === 'LEGACY') continue;
    p.age += 1;

    // Off-season decline (age >= 33)
    if (p.age >= 33) {
      const d = Math.round((p.age - 32) * rng.float(0.8, 1.6) * (p.physical.injuryProneness / 100 + 0.55));
      const declineKeys =
        isBowlerOption(p) && !isSpinStyle(p.bowlingStyle)
          ? ['bowling.speed', 'bowling.accuracy', 'batting.power', 'batting.running', 'physical.stamina', 'fielding.ground']
          : ['batting.power', 'batting.timing', 'batting.running', 'physical.stamina', 'fielding.ground'];
      for (let i = 0; i < d; i++) {
        const k = rng.pick(declineKeys);
        if (getPlayerAttr(p, k) > 25) {
          addModifier(p, k, -1);
        }
      }
    }

    // Retirement check: max(0, (age-32)*0.15), doubled if uncontracted, forced at 40
    const baseRetireChance = Math.max(0, (p.age - DEVELOPMENT_CONFIG.retirementStartAge) * DEVELOPMENT_CONFIG.retirementSlope);
    // Free agents retire sooner; established stars keep playing longer.
    const starFactor = getPlayerOverall(p) >= 80 ? 0.6 : getPlayerOverall(p) >= 72 ? 0.8 : 1;
    const retireChance = (p.contract.teamId === null ? baseRetireChance * 1.6 : baseRetireChance) * starFactor;
    if (p.age >= DEVELOPMENT_CONFIG.forcedRetirementAge || rng.chance(retireChance)) {
      if(p.age<DEVELOPMENT_CONFIG.forcedRetirementAge&&reconsider(state,p))continue
      p.isRetired = true;
      retiredNames.push(p.name);
      retireToStaff(state,p);
      if (isHallOfFameEligible(p)) {
        p.hallOfFame = true;
        if (!state.hallOfFameIds) state.hallOfFameIds = [];
        if (!state.hallOfFameIds.includes(p.id)) state.hallOfFameIds.push(p.id);
      }
      if (p.contract.teamId && state.teams[p.contract.teamId]) {
        const t = state.teams[p.contract.teamId];
        t.squadIds = t.squadIds.filter((id) => id !== p.id);
        t.playingXIIds = t.playingXIIds.filter((id) => id !== p.id);
        t.finances.playerWagesCr = Number(Math.max(0, t.finances.playerWagesCr - p.contract.salaryCr).toFixed(2));
        recomputePurse(t);
      }
      p.contract.teamId = null;
      p.contract.yearsRemaining = 0;
    }
  }

  return retiredNames;
}

export function resolvePlayerConversation(
  state: GameState,
  messageId: string,
  optionId: 'PROMISE_ROLE' | 'EXPLAIN_HONESTLY' | 'LIST_FOR_TRADE',
  rng: SeededRNG
): { ok: boolean; outcomeText: string } {
  const msg = state.inbox.find((m) => m.id === messageId);
  if (!msg || !msg.conversationPlayerId || msg.selectedConversationOptionId) {
    return { ok: false, outcomeText: 'Conversation already resolved.' };
  }
  const player = state.players[msg.conversationPlayerId];
  const team = state.teams[state.userTeamId];
  if (!player || !team) return { ok: false, outcomeText: 'Player not found.' };

  msg.selectedConversationOptionId = optionId;
  msg.actionRequired = false;
  msg.isRead = true;

  if (optionId === 'PROMISE_ROLE') {
    player.happiness = Math.min(99, player.happiness + 15);
    player.playingTimePromise = 'STARTER';
    player.unhappyDays = 0;
    const peers=team.squadIds.map(id=>state.players[id]).filter(q=>q&&q.id!==player.id&&q.role===player.role&&!q.injury)
    for(const q of peers)q.morale=Math.max(1,q.morale-3)
    if(peers.length)(state.bulletins??=[]).unshift({day:state.clock.day,season:state.clock.seasonNumber,title:player.name+' promised a starting role',body:peers.map(q=>q.name).join(', ')+' lost 3 morale over selection competition.'})
    player.rolePromise = {
      role: 'STARTER',
      deadlineDay: state.clock.day + 25,
      minMatches: 3,
      startMatches: player.careerStats.matches,
    };
    return { ok: true, outcomeText: `Promised ${player.name} a regular role (+15 happiness).` };
  }

  if (optionId === 'EXPLAIN_HONESTLY') {
    const captain = team.captainId ? state.players[team.captainId] : undefined;
    const captainLeadership = captain?.mental.leadership ?? 70;
    const successChance = 0.3 + captainLeadership / 200 + player.hidden.professionalism / 300;
    const accepted = rng.chance(successChance);
    player.happiness = Math.max(5, Math.min(99, player.happiness + (accepted ? 8 : -8)));
    if (accepted) player.unhappyDays = 0;
    return {
      ok: true,
      outcomeText: accepted
        ? `${player.name} appreciated your honesty (+8 happiness).`
        : `${player.name} was unconvinced (-8 happiness).`,
    };
  }

  // LIST_FOR_TRADE
  player.availableForTrade = true;
  player.unhappyDays = 0;
  return {
    ok: true,
    outcomeText: `${player.name} made available for trade (10% reduced asking price).`,
  };
}

function campMultipliers(team: Team, plan: PlayerTrainingPlan, player: Player) {
  const head = team.staff.find((x) => x.role === 'HEAD_COACH')?.rating ?? 70;
  const bat = team.staff.find((x) => x.role === 'BATTING_COACH')?.rating ?? 70;
  const bowl = team.staff.find((x) => x.role === 'BOWLING_COACH')?.rating ?? 70;
  const field = team.staff.find((x) => x.role === 'FIELDING_COACH')?.rating ?? 70;
  const fit = team.staff.find((x) => x.role === 'FITNESS_COACH')?.rating ?? 70;
  const coach = 1 + (getRelevantCoachRating(plan.focus, head, bat, bowl, field, fit) - 70) * 0.008;
  const facilityLevel = player.age <= 21 ? team.facilities.academy : team.facilities.trainingGround;
  const facility = 1 + 0.06 * (facilityLevel - 1);
  return { coach, facility, intensity: DEVELOPMENT_CONFIG.intensityMult[plan.intensity] };
}

/** Rough expected OVR gain from the camp for the planning screen (the real result adds randomness). */
export function estimateCampGain(team: Team, player: Player): number {
  const plan = team.trainingPlans[player.id] ?? { playerId: player.id, focus: 'NONE' as TrainingFocus, intensity: 'NORMAL' as const };
  if (plan.focus === 'REST') return 0;
  const room = Math.max(0, player.hidden.potential - getPlayerOverall(player));
  if (room === 0) return 0;
  const m = campMultipliers(team, plan, player);
  const xp = CAMP_CONFIG.baseXp * m.intensity * m.coach * m.facility;
  const ageRate = player.age <= 21 ? 1.0 : player.age <= 24 ? 0.78 : player.age <= 27 ? 0.5 : player.age <= 30 ? 0.25 : 0.08;
  const ovr = getPlayerOverall(player);
  let gain = (xp / DEVELOPMENT_CONFIG.xpDivisor) * ageRate * (player.hidden.developmentRate / 70) * Math.min(1, room / 10);
  gain*=developmentFactor(player)
  if (ovr >= 82) gain *= 0.35; else if (ovr >= 76) gain *= 0.65;
  return Math.round(Math.min(gain, room) * 10) / 10;
}

/**
 * Off-season camp: every player trains to his plan (focus + intensity) for a few weeks.
 * REST freshens people up, HEAVY camps grow faster but can injure or sour low-professionalism players.
 */
export function runOffSeasonCamp(state: GameState, rng: SeededRNG): void {
  for (const team of Object.values(state.teams)) {
    const medicalBonus = team.facilities.medicalCenter * 0.08;
    for (const pid of team.squadIds) {
      const p = state.players[pid];
      if (!p || p.isRetired) continue;
      const plan: PlayerTrainingPlan = team.trainingPlans[pid] ?? { playerId: pid, focus: 'NONE', intensity: 'NORMAL' };
      if (plan.focus === 'REST') {
        p.morale = Math.min(99, p.morale + 4);
        p.happiness = Math.min(99, p.happiness + 2);
        p.physical.fitness = Math.min(100, p.physical.fitness + 3);
        continue;
      }
      const m = campMultipliers(team, plan, p);
      p.xp = (p.xp ?? 0) + CAMP_CONFIG.baseXp * m.intensity * m.coach * m.facility;
      if (plan.focus === 'FITNESS') p.physical.fitness = Math.min(100, p.physical.fitness + 4);

      if (plan.intensity === 'HEAVY') {
        if (p.hidden.professionalism < 45) p.happiness = Math.max(5, p.happiness - 3);
        const risk = CAMP_CONFIG.heavyInjuryChance * (p.physical.injuryProneness / 50) * (1 - medicalBonus * 0.5);
        if (!p.injury && rng.chance(risk)) {
          const inj = rng.pick(INJURY_TYPES.filter((i) => i.severity === 'MINOR'));
          const days = rng.int(inj.minDays, inj.maxDays);
          p.injury = { type: inj.type, severity: inj.severity, daysRemaining: days, totalDays: days };
        }
      } else if (plan.intensity === 'LIGHT') {
        p.morale = Math.min(99, p.morale + 1);
      }
    }
  }
  // Convert the camp XP into rating gains with the same rules as the season (potential, age, mentors...).
  processMonthlyDevelopment(state, rng);
}
