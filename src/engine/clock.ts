import { GameClock, SeasonPhase } from './types';

// Season Calendar Layout (Days 1..120 active season, 121..365 off-season summary/fast-forward)
// Day 1-5:   RETENTION_WINDOW
// Day 6-10:  AUCTION (Auction happens on Day 6; Days 7-10 post-auction wrap)
// Day 11-24: PRE_SEASON (Training camps, scouting, trade window open)
// Day 25-78: LEAGUE (70 league matches across ~54 days)
// Day 79-85: PLAYOFFS (Q1, Eliminator, Q2, Final)
// Day 86-90: SEASON_END (Awards, progression, retirements, board review)

export const SEASON_SCHEDULE = {
  RETENTION_START: 1,
  RETENTION_END: 5,
  AUCTION_DAY: 6,
  PRE_SEASON_START: 7,
  PRE_SEASON_END: 24,
  LEAGUE_START: 25,
  LEAGUE_END: 78,
  PLAYOFFS_START: 79,
  Q1_DAY: 79,
  ELIMINATOR_DAY: 80,
  Q2_DAY: 82,
  FINAL_DAY: 84,
  SEASON_END_DAY: 86,
} as const;

export function getPhaseForDay(day: number): SeasonPhase {
  if (day <= SEASON_SCHEDULE.RETENTION_END) return 'RETENTION_WINDOW';
  if (day === SEASON_SCHEDULE.AUCTION_DAY) return 'AUCTION';
  if (day <= SEASON_SCHEDULE.PRE_SEASON_END) return 'PRE_SEASON';
  if (day <= SEASON_SCHEDULE.LEAGUE_END) return 'LEAGUE';
  if (day <= SEASON_SCHEDULE.FINAL_DAY) return 'PLAYOFFS';
  return 'SEASON_END';
}

export function formatGameDate(clock: GameClock): string {
  // Map Day 1 to March 1 of clock.year
  const start = new Date(Date.UTC(clock.year, 2, 1)); // March 1
  start.setUTCDate(start.getUTCDate() + (clock.day - 1));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[start.getUTCMonth()]} ${start.getUTCDate()}, ${start.getUTCFullYear()}`;
}

export function isTrainingDay(day: number): boolean {
  return day >= SEASON_SCHEDULE.PRE_SEASON_START && day <= SEASON_SCHEDULE.FINAL_DAY;
}
