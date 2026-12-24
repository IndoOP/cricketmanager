import { DifficultyLevel, Player, PlayerRole, Team } from './types';

export const DIFFICULTY_MODIFIERS: Record<
  DifficultyLevel,
  { aiBidMult: number; tradePremium: number; boardLossMult: number; scoutErrorMult: number }
> = {
  EASY: { aiBidMult: 0.92, tradePremium: 1.0, boardLossMult: 0.6, scoutErrorMult: 0.6 },
  NORMAL: { aiBidMult: 1.0, tradePremium: 1.05, boardLossMult: 1.0, scoutErrorMult: 1.0 },
  HARD: { aiBidMult: 1.07, tradePremium: 1.15, boardLossMult: 1.4, scoutErrorMult: 1.4 },
};

export function getBattingRating(p: Player): number {
  const b = p.batting;
  return Math.round(
    b.vsPace * 0.24 +
    b.vsSpin * 0.22 +
    b.power * 0.20 +
    b.timing * 0.20 +
    b.temperament * 0.10 +
    b.running * 0.04
  );
}

export function getBowlingRating(p: Player): number {
  if (p.bowlingStyle === 'NONE') return 15;
  const bw = p.bowling;
  const isSpin = ['OB', 'LB', 'SLA', 'LWS'].includes(p.bowlingStyle);
  if (isSpin) {
    return Math.round(
      bw.spin * 0.30 +
      bw.accuracy * 0.28 +
      bw.variations * 0.24 +
      bw.deathSkill * 0.12 +
      bw.speed * 0.06
    );
  }
  return Math.round(
    bw.speed * 0.20 +
    bw.swing * 0.16 +
    bw.seam * 0.16 +
    bw.accuracy * 0.24 +
    bw.variations * 0.10 +
    bw.deathSkill * 0.14
  );
}

export function getFieldingRating(p: Player): number {
  const f = p.fielding;
  if (p.role === 'WICKETKEEPER') {
    return Math.round(f.wicketkeeping * 0.55 + f.catching * 0.30 + f.ground * 0.15);
  }
  return Math.round(f.catching * 0.40 + f.ground * 0.35 + f.throwing * 0.25);
}

export function getPlayerOverall(p: Player): number {
  const bat = getBattingRating(p);
  const bowl = getBowlingRating(p);
  const fld = getFieldingRating(p);
  const mental = (p.mental.composure + p.mental.consistency + p.mental.bigMatch) / 3;

  switch (p.role) {
    case 'OPENER':
    case 'TOP_ORDER':
    case 'MIDDLE_ORDER':
    case 'FINISHER':
      return Math.round(bat * 0.78 + mental * 0.12 + fld * 0.10);
    case 'WICKETKEEPER':
      return Math.round(bat * 0.65 + fld * 0.25 + mental * 0.10);
    case 'ALL_ROUNDER_PACE':
    case 'ALL_ROUNDER_SPIN':
      return Math.round(bat * 0.45 + bowl * 0.42 + fld * 0.06 + mental * 0.07);
    case 'PACE_BOWLER':
    case 'SPIN_BOWLER':
      return Math.round(bowl * 0.78 + mental * 0.12 + fld * 0.05 + bat * 0.05);
  }
}

export function isBowlerOption(p: Player): boolean {
  return (
    p.bowlingStyle !== 'NONE' ||
    p.role === 'PACE_BOWLER' ||
    p.role === 'SPIN_BOWLER' ||
    p.role === 'ALL_ROUNDER_PACE' ||
    p.role === 'ALL_ROUNDER_SPIN'
  );
}

export function validateXI(
  team: Team,
  players: Record<string, Player>,
  xiIdsOverride?: string[],
  impactIdsOverride?: string[]
): string[] {
  const errors: string[] = [];
  const xiIds = xiIdsOverride ?? team.playingXIIds;
  const uniqueIds = Array.from(new Set(xiIds));

  if (uniqueIds.length !== 11) {
    errors.push(`Playing XI must have exactly 11 unique players (currently ${uniqueIds.length}).`);
  }

  const xiPlayers = uniqueIds.map((id) => players[id]).filter(Boolean);
  if (xiPlayers.length !== uniqueIds.length) {
    errors.push('Playing XI contains unknown player references.');
  }

  const overseasCount = xiPlayers.filter((p) => p.isOverseas).length;
  if (overseasCount > 4) {
    errors.push(`Maximum 4 overseas players allowed in XI (currently ${overseasCount}).`);
  }

  for(const p of xiPlayers)if(p.absence)errors.push(p.name+' · '+p.absence)
  const injured = xiPlayers.filter((p) => p.injury !== null);
  if (injured.length > 0) {
    errors.push(`Injured player(s) in XI: ${injured.map((p) => p.name).join(', ')}.`);
  }

  const hasKeeper =
    (team.wicketkeeperId && uniqueIds.includes(team.wicketkeeperId)) ||
    xiPlayers.some((p) => p.role === 'WICKETKEEPER' || p.fielding.wicketkeeping >= 55);
  if (!hasKeeper) {
    errors.push('Playing XI must include at least 1 wicketkeeper.');
  }

  const bowlingOptions = xiPlayers.filter(isBowlerOption).length;
  if (bowlingOptions < 5) {
    errors.push(`Playing XI must include at least 5 bowling options (currently ${bowlingOptions}).`);
  }

  const impactIds = Array.from(new Set(impactIdsOverride ?? team.impactPlayerIds ?? []));
  for(const id of impactIds)if(players[id]?.absence)errors.push(players[id].name+" · "+players[id].absence)
  const injuredSubs = impactIds.map((id) => players[id]).filter((p) => p && p.injury !== null);
  if (injuredSubs.length > 0) {
    errors.push(`Injured player(s) in Impact Subs: ${injuredSubs.map((p) => p.name).join(', ')}.`);
  }

  return errors;
}

export function recomputePurse(team: Team): void {
  const adj = team.finances.purseAdjustmentCr ?? 0;
  team.finances.purseRemainingCr = Number(
    (team.finances.salaryCapCr - team.finances.playerWagesCr + adj).toFixed(2)
  );
}

export function isBowlerRole(role: PlayerRole): boolean {
  return role === 'PACE_BOWLER' || role === 'SPIN_BOWLER' || role === 'ALL_ROUNDER_PACE' || role === 'ALL_ROUNDER_SPIN';
}

export function isSpinStyle(style: Player['bowlingStyle']): boolean {
  return style === 'OB' || style === 'LB' || style === 'SLA' || style === 'LWS';
}

export function formatRole(role: PlayerRole): string {
  const map: Record<PlayerRole, string> = {
    OPENER: 'Opener',
    TOP_ORDER: 'Top Order',
    MIDDLE_ORDER: 'Middle Order',
    FINISHER: 'Finisher',
    WICKETKEEPER: 'Wicketkeeper',
    ALL_ROUNDER_PACE: 'Pace All-Rounder',
    ALL_ROUNDER_SPIN: 'Spin All-Rounder',
    PACE_BOWLER: 'Pace Bowler',
    SPIN_BOWLER: 'Spin Bowler',
  };
  return map[role];
}

export function formatOvers(balls: number): string {
  const completed = Math.floor(balls / 6);
  const rem = balls % 6;
  return `${completed}.${rem}`;
}

export function getTeamStrength(team: Team, players: Record<string, Player>): {
  overall: number;
  batting: number;
  bowling: number;
  fielding: number;
} {
  const xi = team.playingXIIds.map((id) => players[id]).filter(Boolean);
  const pool = xi.length >= 11 ? xi : team.squadIds.map((id) => players[id]).filter(Boolean).slice(0, 11);
  if (pool.length === 0) return { overall: 50, batting: 50, bowling: 50, fielding: 50 };

  const sortedBat = [...pool].sort((a, b) => getBattingRating(b) - getBattingRating(a)).slice(0, 7);
  const sortedBowl = [...pool].sort((a, b) => getBowlingRating(b) - getBowlingRating(a)).slice(0, 5);

  const batting = Math.round(sortedBat.reduce((s, p) => s + getBattingRating(p), 0) / sortedBat.length);
  const bowling = Math.round(sortedBowl.reduce((s, p) => s + getBowlingRating(p), 0) / sortedBowl.length);
  const fielding = Math.round(pool.reduce((s, p) => s + getFieldingRating(p), 0) / pool.length);
  const overall = Math.round((batting + bowling) / 2);

  return { overall, batting, bowling, fielding };
}

export function createEmptySeasonStats() {
  return {
    matches: 0,
    innings: 0,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    highScore: 0,
    notOuts: 0,
    fifties: 0,
    hundreds: 0,
    oversBowled: 0,
    ballsBowled: 0,
    runsConceded: 0,
    wickets: 0,
    maidens: 0,
    bestBowlingWickets: 0,
    bestBowlingRuns: 0,
    catches: 0,
    stumpings: 0,
    runOuts: 0,
    mvpPoints: 0,
  };
}
