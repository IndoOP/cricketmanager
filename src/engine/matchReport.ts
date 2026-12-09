// Post-match analysis: player ratings, Man of the Match, and the narrative match report.

import {
  BallEvent,
  DlsSummary,
  InningsScorecard,
  MatchConditions,
  MatchReport,
  Player,
  RainInterruption,
  Team,
} from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const last = (n: string): string => n.split(' ').slice(-1)[0];

/** Impact points for one player in the match, split by discipline. */
function impactTable(innings: InningsScorecard[], winnerId: string | null): Map<string, { bat: number; bowl: number; field: number }> {
  const t = new Map<string, { bat: number; bowl: number; field: number }>();
  const get = (id: string): { bat: number; bowl: number; field: number } => {
    let v = t.get(id);
    if (!v) {
      v = { bat: 0, bowl: 0, field: 0 };
      t.set(id, v);
    }
    return v;
  };

  for (const inn of innings) {
    const winBat = inn.battingTeamId === winnerId;
    const winBowl = inn.bowlingTeamId === winnerId;

    for (const b of inn.batters) {
      if (b.balls > 0 || b.isOut) {
        // Value above a par run-a-ball-and-a-bit, plus volume and big hits.
        get(b.playerId).bat += b.runs * 0.55 + (b.runs - b.balls * 1.15) * 0.5 + b.sixes * 1.0;
      }
      // Credit the fielding side.
      if (b.isOut && b.fielderId) {
        const f = get(b.fielderId);
        if (b.dismissalType === 'CAUGHT') f.field += 7;
        else if (b.dismissalType === 'STUMPED') f.field += 6;
        else if (b.dismissalType === 'RUN_OUT') f.field += 8;
      }
    }
    for (const bw of inn.bowlers) {
      const overs = bw.balls / 6;
      const saved = (9.0 - bw.economy) * overs;
      get(bw.playerId).bowl += bw.wickets * 14 + saved * 1.1;
    }
    // Winning-side bonus.
    for (const b of inn.batters) if (winBat && (b.balls > 0 || b.isOut)) get(b.playerId).bat += 2;
    for (const bw of inn.bowlers) if (winBowl) get(bw.playerId).bowl += 2;
  }
  return t;
}

export function computeAwardsAndRatings(
  innings1: InningsScorecard,
  innings2: InningsScorecard,
  winnerId: string | null,
  playerTeam?: Record<string, string>
): { playerRatings: Record<string, number>; manOfTheMatchId: string } {
  const table = impactTable([innings1, innings2], winnerId);

  const playerRatings: Record<string, number> = {};
  const total = new Map<string, number>();
  for (const [pid, v] of table.entries()) {
    const rating = 5 + v.bat / 20 + v.bowl / 18 + v.field / 15 + (playerTeam && winnerId && playerTeam[pid] === winnerId ? 0.3 : 0);
    playerRatings[pid] = clamp(Number(rating.toFixed(1)), 1.0, 10.0);
    // Man of the match is overwhelmingly a winner: a 1.25x multiplier for the winning side.
    const mult = playerTeam && winnerId && playerTeam[pid] === winnerId ? 1.25 : 1;
    total.set(pid, (v.bat + v.bowl + v.field) * mult);
  }

  let best = -Infinity;
  let mom = innings1.batters[0]?.playerId ?? '';
  for (const [pid, v] of total.entries()) {
    if (v > best) {
      best = v;
      mom = pid;
    }
  }
  return { playerRatings, manOfTheMatchId: mom };
}

export interface ReportArgs {
  sc1: InningsScorecard;
  sc2: InningsScorecard;
  winnerId: string | null;
  marginText: string;
  teams: Record<string, Team>;
  players: Record<string, Player>;
  balls: BallEvent[];
  conditions: MatchConditions;
  interruptions: RainInterruption[];
  dls?: DlsSummary;
  superOverText: string[];
  tossNote: string;
  tossWinnerName: string;
  manOfTheMatchId: string;
  abandoned: boolean;
}

export function buildMatchReport(a: ReportArgs): MatchReport {
  const notes: string[] = [];
  const nm = (id: string): string => a.players[id]?.name ?? 'Unknown';

  if (a.abandoned) {
    return {
      headline: 'No result: rain washed out the match without a ball bowled.',
      notes: [a.tossNote ? `${a.tossWinnerName}: ${a.tossNote}` : 'The toss was never completed.', 'Both sides share a point.'],
    };
  }

  const winnerName = a.winnerId ? a.teams[a.winnerId]?.shortName : null;
  const loserId = a.winnerId ? (a.sc1.battingTeamId === a.winnerId ? a.sc2.battingTeamId : a.sc1.battingTeamId) : null;
  const loserName = loserId ? a.teams[loserId]?.shortName : null;
  const scheduled2 = a.sc2.scheduledOvers ?? 20;
  const ballsLeft = scheduled2 * 6 - a.sc2.balls;
  const chaseWon = a.winnerId === a.sc2.battingTeamId;

  let headline = a.marginText;
  if (winnerName && loserName && a.superOverText.length === 0) {
    if (chaseWon) {
      const wk = 10 - a.sc2.wickets;
      const style = ballsLeft >= 24 ? 'cruised home' : ballsLeft <= 6 ? 'edged home' : 'chased it down';
      headline = `${winnerName} ${style} against ${loserName} — ${a.marginText.replace(`${winnerName} `, '')}${ballsLeft > 0 ? ` with ${ballsLeft} balls to spare` : ''}.`;
      if (wk <= 2 && ballsLeft <= 6) headline = `${winnerName} sneak home in a nail-biter against ${loserName} — ${a.marginText.replace(`${winnerName} `, '')}.`;
    } else {
      const runs = (a.sc2.targetRuns ?? a.sc1.totalRuns + 1) - 1 - a.sc2.totalRuns;
      const style = runs >= 40 ? 'dominate' : runs <= 6 ? 'hold their nerve against' : 'defend successfully against';
      headline = `${winnerName} ${style} ${loserName} — ${a.marginText.replace(`${winnerName} `, '')}.`;
    }
  } else if (a.superOverText.length > 0 && winnerName) {
    headline = `${winnerName} win a thriller after a tied match — ${a.marginText.replace(`${winnerName} `, '')}.`;
  }

  // Turning point: the single ball that moved the win probability most.
  let turning: MatchReport['turningPoint'];
  let prev = 50;
  let bestAbs = 0;
  for (const b of a.balls) {
    if (b.innings > 2 || b.wp === undefined) continue;
    const d = b.wp - prev;
    prev = b.wp;
    if (Math.abs(d) > bestAbs && !(b.innings === 1 && b.over < 2)) {
      bestAbs = Math.abs(d);
      const batter = nm(b.batterId);
      const bowler = nm(b.bowlerId);
      let what: string;
      if (b.isWicket) {
        what = b.dismissalType === 'RUN_OUT' ? `The run-out of ${last(batter)}` : `${last(bowler)} removing ${last(batter)}`;
      } else if (b.outcome === 'SIX') what = `${last(batter)}'s six off ${last(bowler)}`;
      else if (b.outcome === 'FOUR') what = `${last(batter)}'s four off ${last(bowler)}`;
      else if (b.dropped) what = `The dropped catch off ${last(bowler)}`;
      else what = `The ${b.runsBatter + b.runsExtras} runs off ${last(bowler)}`;
      turning = {
        innings: b.innings as 1 | 2,
        over: b.over,
        ball: b.ballInOver,
        text: `${what} (${b.over}.${b.ballInOver})`,
        swing: Math.round(bestAbs),
      };
    }
  }
  if (turning && bestAbs >= 6) {
    notes.push(`Turning point: ${turning.text} — a ${turning.swing}% swing in win probability.`);
  } else {
    turning = undefined;
  }

  // Standout performers.
  const allBat = [...a.sc1.batters, ...a.sc2.batters].filter((b) => b.balls > 0);
  const topBat = allBat.reduce<(typeof allBat)[number] | null>((m, b) => (!m || b.runs > m.runs ? b : m), null);
  if (topBat && topBat.runs >= 30) {
    const milestone = topBat.runs >= 100 ? ' — a magnificent hundred' : topBat.runs >= 50 ? ' — a fine fifty' : '';
    notes.push(`${nm(topBat.playerId)} top-scored with ${topBat.runs} off ${topBat.balls} (${topBat.fours}x4, ${topBat.sixes}x6)${milestone}.`);
  }
  const allBowl = [...a.sc1.bowlers, ...a.sc2.bowlers];
  const topBowl = allBowl.reduce<(typeof allBowl)[number] | null>(
    (m, b) => (!m || b.wickets > m.wickets || (b.wickets === m.wickets && b.runs < m.runs) ? b : m),
    null
  );
  if (topBowl && topBowl.wickets >= 2) {
    notes.push(`${nm(topBowl.playerId)} took ${topBowl.wickets}/${topBowl.runs} in ${topBowl.oversText} overs.`);
  }

  // Conditions' influence.
  const dewPeak = a.sc2.dewPeak ?? 0;
  if (dewPeak >= 0.55) {
    notes.push(
      chaseWon
        ? 'Dew made the ball skid on in the chase and spinners struggled to grip.'
        : 'Heavy dew arrived but the chasing side could not capitalise.'
    );
  }
  const endWear = a.conditions.pitch.baseWear;
  if (a.conditions.report.spin >= 62 && endWear >= 0) {
    const spinWk = [...a.sc2.bowlers].filter((b) => a.players[b.playerId] && ['OB', 'LB', 'SLA', 'LWS'].includes(a.players[b.playerId].bowlingStyle)).reduce((s, b) => s + b.wickets, 0);
    if (spinWk >= 4) notes.push('The surface took more turn as the match wore on, and the spinners made the most of it.');
  }
  if (a.interruptions.length > 0) {
    for (const i of a.interruptions) notes.push(i.note);
  }
  if (a.dls) {
    notes.push(`Revised target: ${a.dls.revisedTarget} from ${a.dls.team2Overs} overs (original ${a.dls.originalTarget}).`);
  }
  for (const s of a.superOverText) notes.push(s);
  if (a.tossNote) notes.unshift(`${a.tossWinnerName} won the toss. ${a.tossNote}`);
  if (a.manOfTheMatchId) notes.push(`Player of the Match: ${nm(a.manOfTheMatchId)}.`);

  return { headline, turningPoint: turning, notes };
}
