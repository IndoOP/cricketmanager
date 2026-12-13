import { GameState, MatchResult, Player, SeasonHistoryEntry } from './types';

export interface AchievementRule {
  id: string;
  title: string;
  predicate: (state: GameState, event?: { matchResult?: MatchResult }) => boolean;
}

export const ACHIEVEMENT_RULES: AchievementRule[] = [
  {
    id: 'FIRST_TITLE',
    title: 'First IPL Title',
    predicate: (state) => (state.teams[state.userTeamId]?.titles ?? 0) >= 1,
  },
  {
    id: 'TEAM_200_PLUS',
    title: '200+ Total',
    predicate: (state, event) => {
      const r = event?.matchResult;
      if (!r) return false;
      return [r.innings1, r.innings2].some(
        (inn) => inn.battingTeamId === state.userTeamId && inn.totalRuns >= 200
      );
    },
  },
  {
    id: 'UNCAPPED_5_FOR',
    title: '5-For by Uncapped Player',
    predicate: (state, event) => {
      const r = event?.matchResult;
      if (!r) return false;
      return [r.innings1, r.innings2].some((inn) =>
        inn.bowlers.some((bw) => bw.wickets >= 5 && Boolean(state.players[bw.playerId]?.isUncapped))
      );
    },
  },
  {
    id: 'THREE_PEAT',
    title: 'Three Titles in a Row',
    predicate: (state) => {
      if (state.history.length < 3) return false;
      const last3 = state.history.slice(-3);
      return last3.every((h) => h.championTeamId === state.userTeamId);
    },
  },
];

export function evaluateAchievements(state: GameState, event?: { matchResult?: MatchResult }): string[] {
  const unlockedNow: string[] = [];
  for (const rule of ACHIEVEMENT_RULES) {
    if (state.achievements.includes(rule.id)) continue;
    if (rule.predicate(state, event)) {
      state.achievements.push(rule.id);
      unlockedNow.push(rule.title);
    }
  }
  return unlockedNow;
}

export function computeSeasonAwards(players: Player[]): Pick<
  SeasonHistoryEntry,
  'emergingPlayerId' | 'bestEconomyPlayerId' | 'bestEconomy' | 'bestStrikeRatePlayerId' | 'bestStrikeRate'
> {
  const emerging = [...players]
    .filter((p) => (p.age <= 23 || p.isUncapped) && p.seasonStats.matches >= 4)
    .sort((a, b) => b.seasonStats.mvpPoints - a.seasonStats.mvpPoints)[0];

  const econCandidates = [...players]
    .filter((p) => p.seasonStats.ballsBowled >= 120) // min 20 overs
    .map((p) => ({ p, econ: p.seasonStats.runsConceded / (p.seasonStats.ballsBowled / 6) }))
    .sort((a, b) => a.econ - b.econ);

  const srCandidates = [...players]
    .filter((p) => p.seasonStats.balls >= 100) // min 100 balls
    .map((p) => ({ p, sr: (p.seasonStats.runs / p.seasonStats.balls) * 100 }))
    .sort((a, b) => b.sr - a.sr);

  return {
    emergingPlayerId: emerging?.id,
    bestEconomyPlayerId: econCandidates[0]?.p.id,
    bestEconomy: econCandidates[0] ? Number(econCandidates[0].econ.toFixed(2)) : undefined,
    bestStrikeRatePlayerId: srCandidates[0]?.p.id,
    bestStrikeRate: srCandidates[0] ? Number(srCandidates[0].sr.toFixed(1)) : undefined,
  };
}

export function isHallOfFameEligible(p: Player): boolean {
  const cs = p.careerStats;
  const score = cs.runs / 3000 + cs.wickets / 100 + cs.titles * 0.3 + cs.momAwards / 15;
  return score >= 2;
}
