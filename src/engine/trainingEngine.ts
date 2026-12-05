import { GameState, MatchResult, Player, PlayerTrainingPlan, Team } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall } from './playerUtils';
import { gameEvents } from './eventBus';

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

    const medicalBonus = team.facilities.medicalCenter * 0.08;
    const trainingGroundBonus = team.facilities.trainingGround * 0.12;

    for (const pid of team.squadIds) {
      const player = state.players[pid];
      if (!player) continue;

      // 1. Injury recovery
      if (player.injury) {
        const extraHeal = rng.chance(medicalBonus + ((fitnessCoach?.rating ?? 60) - 60) * 0.004) ? 1 : 0;
        player.injury.daysRemaining = Math.max(0, player.injury.daysRemaining - 1 - extraHeal);
        player.fatigue = Math.max(0, player.fatigue - 10);
        if (player.injury.daysRemaining === 0) {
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

      if (plan.focus === 'REST') {
        const restRecovery = 12 + medicalBonus * 6 + Math.max(0, (fitnessCoach?.rating ?? 65) - 60) * 0.08;
        player.fatigue = Math.max(0, Number((player.fatigue - restRecovery).toFixed(1)));
        player.physical.fitness = Math.min(100, player.physical.fitness + 3);
      } else {
        const baseRecovery = 5.5 + ((fitnessCoach?.rating ?? 65) - 60) * 0.08 + medicalBonus * 4;
        const intensityLoad = plan.intensity === 'HEAVY' ? 4.5 : plan.intensity === 'LIGHT' ? -1.5 : 0;
        player.fatigue = Math.max(0, Math.min(100, Number((player.fatigue - baseRecovery + intensityLoad).toFixed(1))));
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

      // 4. Attribute progression check (every ~7 days or small daily roll)
      const currentOvr = getPlayerOverall(player);
      const roomToGrow = Math.max(0, player.hidden.potential - currentOvr);
      const ageFactor = player.age <= 22 ? 1.45 : player.age <= 26 ? 1.1 : player.age <= 30 ? 0.6 : 0.2;
      const intensityMult = plan.intensity === 'HEAVY' ? 1.35 : plan.intensity === 'NORMAL' ? 1.0 : 0.6;
      const coachBoost =
        1 +
        ((headCoach?.rating ?? 65) - 65) * 0.008 +
        trainingGroundBonus;

      const growChance =
        0.045 *
        (roomToGrow > 0 ? 1 + roomToGrow * 0.04 : 0.15) *
        ageFactor *
        intensityMult *
        coachBoost *
        (player.hidden.developmentRate / 65);

      if (plan.focus !== 'REST' && plan.focus !== 'NONE' && rng.chance(growChance)) {
        applyFocusGrowth(player, plan.focus, batCoach?.rating ?? 70, bowlCoach?.rating ?? 70, fieldCoach?.rating ?? 70, rng);
        improvedIds.push(pid);
      }

      // 5. Playing time happiness & morale drift
      const isStarter = team.playingXIIds.includes(pid);
      if (player.playingTimePromise === 'STARTER' && !isStarter && state.clock.phase === 'LEAGUE') {
        player.happiness = Math.max(20, player.happiness - 1);
      } else if (isStarter) {
        player.happiness = Math.min(98, player.happiness + 0.5);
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

function applyFocusGrowth(
  player: Player,
  focus: PlayerTrainingPlan['focus'],
  batCoach: number,
  bowlCoach: number,
  fieldCoach: number,
  rng: SeededRNG
): void {
  const inc = (val: number, max = 98) => Math.min(max, val + 1);
  switch (focus) {
    case 'BATTING_PACE':
      if (rng.chance(0.5 + (batCoach - 65) * 0.005)) player.batting.vsPace = inc(player.batting.vsPace);
      player.batting.timing = inc(player.batting.timing);
      break;
    case 'BATTING_SPIN':
      player.batting.vsSpin = inc(player.batting.vsSpin);
      player.batting.temperament = inc(player.batting.temperament);
      break;
    case 'POWER_HITTING':
      player.batting.power = inc(player.batting.power);
      break;
    case 'BOWLING_ACCURACY':
      if (player.bowlingStyle !== 'NONE') {
        player.bowling.accuracy = inc(player.bowling.accuracy);
        if (rng.chance(0.5 + (bowlCoach - 65) * 0.005)) player.bowling.variations = inc(player.bowling.variations);
      }
      break;
    case 'DEATH_BOWLING':
      if (player.bowlingStyle !== 'NONE') {
        player.bowling.deathSkill = inc(player.bowling.deathSkill);
      }
      break;
    case 'FIELDING':
      if (rng.chance(0.5 + (fieldCoach - 65) * 0.005)) player.fielding.catching = inc(player.fielding.catching);
      player.fielding.ground = inc(player.fielding.ground);
      break;
    case 'FITNESS':
      player.physical.stamina = inc(player.physical.stamina);
      player.physical.fitness = Math.min(100, player.physical.fitness + 2);
      break;
  }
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

  for (const pid of participantIds) {
    const p = players[pid];
    if (!p) continue;
    const ballsFaced = ballsFacedMap.get(pid) ?? 0;
    const ballsBowled = ballsBowledMap.get(pid) ?? 0;
    const rawWorkload = 6 + ballsBowled * 0.45 + ballsFaced * 0.16;
    const staminaScale = Math.max(0.72, Math.min(1.25, 1.15 - (p.physical.stamina - 50) * 0.006));
    const fatigueGain = Math.round(rawWorkload * staminaScale);

    p.fatigue = Math.min(100, Number((p.fatigue + fatigueGain).toFixed(1)));
    p.morale = Math.max(20, Math.min(99, p.morale + (won ? rng.int(2, 5) : -rng.int(1, 4))));
    p.form = Math.max(20, Math.min(99, p.form + (won ? rng.int(1, 3) : -rng.int(0, 2))));

    // Match injury risk (scales with high fatigue)
    const matchInjuryProb =
      0.0025 *
      (1 + Math.max(0, p.fatigue - 50) * 0.04) *
      (p.physical.injuryProneness / 45) *
      (1 - medicalBonus * 0.4);
    if (!p.injury && rng.chance(matchInjuryProb)) {
      const inj = rng.pick(INJURY_TYPES);
      const days = Math.max(2, Math.round(rng.int(inj.minDays, inj.maxDays) * (1 - medicalBonus * 0.3)));
      p.injury = {
        type: inj.type,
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
}

export function processOffSeasonProgression(state: GameState, rng: SeededRNG): string[] {
  const retiredNames: string[] = [];
  for (const p of Object.values(state.players)) {
    if (p.isRetired) continue;
    p.age += 1;
    p.fatigue = 0;

    // Age curve decline for 33+
    if (p.age >= 33) {
      const drop = p.age >= 36 ? 3 : 1;
      p.physical.stamina = Math.max(35, p.physical.stamina - drop * 2);
      p.bowling.speed = Math.max(25, p.bowling.speed - drop);
      p.batting.power = Math.max(30, p.batting.power - (p.age >= 35 ? 2 : 0));
    }

    // Retirement check
    if (p.age >= 39 || (p.age >= 36 && rng.chance(0.35))) {
      p.isRetired = true;
      retiredNames.push(p.name);
      if (p.contract.teamId && state.teams[p.contract.teamId]) {
        const t = state.teams[p.contract.teamId];
        t.squadIds = t.squadIds.filter((id) => id !== p.id);
        t.playingXIIds = t.playingXIIds.filter((id) => id !== p.id);
        t.finances.playerWagesCr = Number(Math.max(0, t.finances.playerWagesCr - p.contract.salaryCr).toFixed(2));
        t.finances.purseRemainingCr = Number((t.finances.salaryCapCr - t.finances.playerWagesCr).toFixed(2));
      }
      p.contract.teamId = null;
      p.contract.yearsRemaining = 0;
    }
  }
  return retiredNames;
}
