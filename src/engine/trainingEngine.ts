import { GameState, MatchResult, Player, PlayerTrainingPlan, Team, TrainingFocus } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall, isBowlerOption, isSpinStyle } from './playerUtils';
import { gameEvents } from './eventBus';

function addTrainingDelta(
  player: Player,
  group: 'batting' | 'bowling' | 'fielding' | 'mental' | 'physical',
  field: string,
  amount = 1,
  max = 98
): void {
  const container = player[group] as unknown as Record<string, number>;
  if (!(field in container)) return;
  const before = container[field];
  const after = Math.min(max, before + amount);
  const gained = after - before;
  if (gained <= 0) return;
  container[field] = after;
  if (!player.trainingDeltas) player.trainingDeltas = {};
  const key = `${group}.${field}`;
  player.trainingDeltas[key] = Math.min(15, (player.trainingDeltas[key] ?? 0) + gained);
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
        0.085 *
        (roomToGrow > 0 ? 1 + roomToGrow * 0.04 : 0.2) *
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
  switch (focus) {
    case 'BATTING_PACE':
      if (rng.chance(0.55 + (batCoach - 65) * 0.005)) addTrainingDelta(player, 'batting', 'vsPace', 1);
      addTrainingDelta(player, 'batting', 'timing', 1);
      break;
    case 'BATTING_SPIN':
      addTrainingDelta(player, 'batting', 'vsSpin', 1);
      addTrainingDelta(player, 'batting', 'temperament', 1);
      break;
    case 'POWER_HITTING':
      addTrainingDelta(player, 'batting', 'power', 1);
      break;
    case 'BOWLING_ACCURACY':
      if (player.bowlingStyle !== 'NONE') {
        addTrainingDelta(player, 'bowling', 'accuracy', 1);
        if (rng.chance(0.5 + (bowlCoach - 65) * 0.005)) addTrainingDelta(player, 'bowling', 'variations', 1);
      }
      break;
    case 'BOWLING_PACE_SEAM':
      if (player.bowlingStyle !== 'NONE' && !isSpinStyle(player.bowlingStyle)) {
        addTrainingDelta(player, 'bowling', 'swing', 1);
        addTrainingDelta(player, 'bowling', 'seam', 1);
        if (rng.chance(0.45 + (bowlCoach - 65) * 0.005)) addTrainingDelta(player, 'bowling', 'speed', 1);
      }
      break;
    case 'BOWLING_SPIN_VARIATIONS':
      if (player.bowlingStyle !== 'NONE' && isSpinStyle(player.bowlingStyle)) {
        addTrainingDelta(player, 'bowling', 'spin', 1);
        addTrainingDelta(player, 'bowling', 'variations', 1);
      }
      break;
    case 'BOWLING_ALL_ROUND':
      if (player.bowlingStyle !== 'NONE') {
        addTrainingDelta(player, 'bowling', 'accuracy', 1);
        addTrainingDelta(player, 'bowling', 'variations', 1);
        if (isSpinStyle(player.bowlingStyle)) addTrainingDelta(player, 'bowling', 'spin', 1);
        else addTrainingDelta(player, 'bowling', 'seam', 1);
      }
      break;
    case 'DEATH_BOWLING':
      if (player.bowlingStyle !== 'NONE') {
        addTrainingDelta(player, 'bowling', 'deathSkill', 1);
        if (rng.chance(0.45 + (bowlCoach - 65) * 0.005)) addTrainingDelta(player, 'bowling', 'accuracy', 1);
      }
      break;
    case 'FIELDING':
      if (rng.chance(0.55 + (fieldCoach - 65) * 0.005)) addTrainingDelta(player, 'fielding', 'catching', 1);
      addTrainingDelta(player, 'fielding', 'ground', 1);
      break;
    case 'FITNESS':
      addTrainingDelta(player, 'physical', 'stamina', 1);
      player.physical.fitness = Math.min(100, player.physical.fitness + 2);
      break;
  }
}

export function autoAssignBenchTraining(team: Team, players: Record<string, Player>): number {
  let count = 0;
  const xiSet = new Set([...team.playingXIIds, ...(team.batFirstXIIds ?? []), ...(team.bowlFirstXIIds ?? [])]);
  for (const pid of team.squadIds) {
    if (xiSet.has(pid)) continue;
    const p = players[pid];
    if (!p || p.injury) continue;

    let focus: TrainingFocus = 'FITNESS';
    if (p.fatigue > 60) {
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

    // Match confidence & grooming from actual match performance
    if (matchResult) {
      const batEntry = [...matchResult.innings1.batters, ...matchResult.innings2.batters].find((b) => b.playerId === pid);
      const bowlEntry = [...matchResult.innings1.bowlers, ...matchResult.innings2.bowlers].find((bw) => bw.playerId === pid);

      const goodInnings = batEntry && (batEntry.runs >= 35 || (batEntry.runs >= 25 && batEntry.balls <= 16));
      const goodSpell =
        bowlEntry &&
        (bowlEntry.wickets >= 2 || (bowlEntry.balls >= 18 && bowlEntry.runs / (bowlEntry.balls / 6) <= 7.0));

      if (goodInnings || goodSpell) {
        p.form = Math.min(99, p.form + rng.int(4, 7));
        p.morale = Math.min(99, p.morale + rng.int(3, 5));
      }

      // Experience & grooming for inexperienced / high-potential players who play matches
      if (rng.chance(0.28)) {
        addTrainingDelta(p, 'mental', rng.chance(0.5) ? 'composure' : 'consistency', 1);
      }
      const room = p.hidden.potential - getPlayerOverall(p);
      const isProspect = p.careerStats.matches < 45 || p.age <= 24;
      if (isProspect && room > 0 && rng.chance(0.32 + Math.min(0.25, room * 0.02))) {
        if (isBowlerOption(p) && (bowlEntry?.balls ?? 0) >= 12) {
          const stat = rng.pick(['accuracy', 'variations', 'deathSkill']);
          addTrainingDelta(p, 'bowling', stat, 1);
        } else if ((batEntry?.balls ?? 0) >= 6) {
          const stat = rng.pick(['vsPace', 'vsSpin', 'timing', 'power']);
          addTrainingDelta(p, 'batting', stat, 1);
        }
      }
    }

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

  // Off-season coaching: coaches identify and improve each player's weakest area
  const userImprovements: string[] = [];
  for (const team of Object.values(state.teams)) {
    const batCoach = team.staff.find((s) => s.role === 'BATTING_COACH')?.rating ?? 70;
    const bowlCoach = team.staff.find((s) => s.role === 'BOWLING_COACH')?.rating ?? 70;
    const facilityBoost = team.facilities.trainingGround * 0.12;

    for (const pid of team.squadIds) {
      const p = state.players[pid];
      if (!p || p.isRetired || p.age >= 35) continue;
      const room = Math.max(0, p.hidden.potential - getPlayerOverall(p));
      const gain = room >= 8 && batCoach + bowlCoach >= 150 ? 2 : 1;

      if (p.role === 'PACE_BOWLER' || p.role === 'SPIN_BOWLER' || p.role === 'ALL_ROUNDER_PACE' || p.role === 'ALL_ROUNDER_SPIN') {
        const bowlKeys = isSpinStyle(p.bowlingStyle)
          ? (['accuracy', 'spin', 'variations', 'deathSkill'] as const)
          : (['accuracy', 'seam', 'swing', 'deathSkill'] as const);
        let weakestBowl: (typeof bowlKeys)[number] = bowlKeys[0];
        for (const k of bowlKeys) {
          if (p.bowling[k] < p.bowling[weakestBowl]) weakestBowl = k;
        }
        if (rng.chance(0.65 + facilityBoost)) {
          addTrainingDelta(p, 'bowling', weakestBowl, gain);
          if (team.id === state.userTeamId && userImprovements.length < 8) {
            userImprovements.push(`${p.name} (+${gain} ${weakestBowl})`);
          }
        }
      }

      if (p.role !== 'PACE_BOWLER' && p.role !== 'SPIN_BOWLER') {
        const batKeys = ['vsPace', 'vsSpin', 'power', 'timing', 'temperament'] as const;
        let weakestBat: (typeof batKeys)[number] = batKeys[0];
        for (const k of batKeys) {
          if (p.batting[k] < p.batting[weakestBat]) weakestBat = k;
        }
        if (rng.chance(0.65 + facilityBoost)) {
          addTrainingDelta(p, 'batting', weakestBat, gain);
          if (team.id === state.userTeamId && userImprovements.length < 8) {
            userImprovements.push(`${p.name} (+${gain} ${weakestBat})`);
          }
        }
      }
    }
  }

  if (userImprovements.length > 0) {
    state.inbox.unshift({
      id: `msg_offseason_coach_${state.clock.seasonNumber}`,
      day: state.clock.day,
      seasonNumber: state.clock.seasonNumber,
      category: 'SCOUTING',
      title: 'Off-Season Coaching Report',
      body: `Coaches targeted weak areas over the off-season: ${userImprovements.join(', ')}.`,
      isRead: false,
    });
  }

  return retiredNames;
}
