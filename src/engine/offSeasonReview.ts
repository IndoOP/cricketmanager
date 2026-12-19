import { GameState, Player, TrainingFocus } from './types';
import { getPlayerOverall } from './playerUtils';
import { DEVELOPMENT_CONFIG, estimateCampGain, getGroomingReport } from './trainingEngine';

export interface PlayerSeasonReview {
  playerId: string;
  name: string;
  role: Player['role'];
  age: number;
  ovr: number;
  potential: number;
  matches: number;
  runs: number;
  strikeRate: number;
  wickets: number;
  economy: number;
  mvp: number;
  /** Season grade relative to the rest of the squad (— = not enough games). */
  grade: 'A' | 'B' | 'C' | 'D' | '—';
  outlook: 'RISING' | 'PEAK' | 'DECLINING';
  /** Chance he retires at the coming rollover (0..1). */
  retireRisk: number;
  contractYears: number;
  happiness: number;
  injured: boolean;
  recommendedFocus: TrainingFocus;
  expectedCampGain: number;
}

export function retirementRisk(p: Player): number {
  const nextAge = p.age + 1;
  if (nextAge >= DEVELOPMENT_CONFIG.forcedRetirementAge) return 1;
  const base = Math.max(0, (nextAge - DEVELOPMENT_CONFIG.retirementStartAge) * DEVELOPMENT_CONFIG.retirementSlope);
  const ovr = getPlayerOverall(p);
  const star = ovr >= 80 ? 0.6 : ovr >= 72 ? 0.8 : 1;
  return Math.min(1, base * star);
}

/** One row per player of the user's squad, built from the season that just finished. */
export function buildOffSeasonReview(state: GameState): PlayerSeasonReview[] {
  const team = state.teams[state.userTeamId];
  if (!team) return [];
  const players = team.squadIds.map((id) => state.players[id]).filter((p): p is Player => !!p && !p.isRetired);

  const perMatch = (p: Player) => p.seasonStats.mvpPoints / Math.max(1, p.seasonStats.matches);
  const ranked = players.filter((p) => p.seasonStats.matches >= 3).sort((a, b) => perMatch(b) - perMatch(a));
  const gradeOf = new Map<string, PlayerSeasonReview['grade']>();
  ranked.forEach((p, i) => {
    const pct = i / Math.max(1, ranked.length);
    gradeOf.set(p.id, pct < 0.15 ? 'A' : pct < 0.45 ? 'B' : pct < 0.8 ? 'C' : 'D');
  });

  return players
    .map((p) => {
      const s = p.seasonStats;
      return {
        playerId: p.id,
        name: p.name,
        role: p.role,
        age: p.age,
        ovr: getPlayerOverall(p),
        potential: p.hidden.potential,
        matches: s.matches,
        runs: s.runs,
        strikeRate: s.balls > 0 ? Math.round((s.runs / s.balls) * 1000) / 10 : 0,
        wickets: s.wickets,
        economy: s.ballsBowled > 0 ? Math.round((s.runsConceded / (s.ballsBowled / 6)) * 100) / 100 : 0,
        mvp: Math.round(s.mvpPoints),
        grade: gradeOf.get(p.id) ?? '—',
        outlook: p.age <= 24 ? 'RISING' : p.age >= 33 ? 'DECLINING' : 'PEAK',
        retireRisk: retirementRisk(p),
        contractYears: p.contract.yearsRemaining,
        happiness: Math.round(p.happiness),
        injured: !!p.injury,
        recommendedFocus: getGroomingReport(state, p).recommendedFocus,
        expectedCampGain: estimateCampGain(team, p),
      } as PlayerSeasonReview;
    })
    .sort((a, b) => b.mvp - a.mvp);
}
