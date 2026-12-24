import { SeededRNG } from './rng';
import type { GameState, Player, Team, MatchResult } from './types';
import { getPlayerOverall as rating, isBowlerOption, recomputePurse } from './playerUtils';
const clamp = (v: number) => Math.min(100, Math.max(1, Math.round(v)));
const money = (v: number) => Number(v.toFixed(2));
export function demand(p: Player) {
  return {
    salary: money(
      Math.max(
        0.3,
        4 *
          (p.development?.favourite===p.contract.teamId?1-Math.max(0,(p.development?.loyalty??50)-50)/500:1)*
          Math.pow(1.095, rating(p) - 70) *
          (1 + (p.form - 50) / 200) *
          Math.max(0.55, 1 - Math.max(0, p.age - 30) * 0.055),
      ),
    ),
    years: p.age >= 34 ? 1 : p.age >= 29 ? 2 : 3,
  };
}
export function negotiate(s: GameState, p: Player, salary: number, years: number) {
  const t = s.teams[p.contract.teamId ?? ''];
  if (
    !t ||
    s.auction.type !== 'MINI' ||
    s.auction.phase !== 'RETENTION' ||
    p.contract.yearsRemaining > 0 ||
    p.talk?.closed
  )
    return 'Unavailable';
  if (!Number.isFinite(salary) || salary < 0.2 || ![1, 2, 3].includes(years)) return 'Invalid terms';
  salary = money(salary);
  const delta = salary - p.contract.salaryCr;
  if (delta > t.finances.purseRemainingCr + 0.001) return 'Over cap';
  const ask = demand(p),
    round = (p.talk?.round ?? 0) + 1;
  const target = money(ask.salary * (1 + 0.09 * Math.abs(ask.years - years)));
  const status =
    salary >= target
      ? 'Signed'
      : round >= 3 || salary < target * 0.45
        ? 'Walked'
        : salary < target * 0.75
          ? 'Refused'
          : 'Counter';
  p.talk = { round, status, closed: status === 'Walked' || status === 'Signed', target, years };
  const kept = (s.auction.retainedByTeam[t.id] ??= []);
  if (status === 'Signed') {
    p.contract.salaryCr = salary;
    p.contract.yearsRemaining = years;
    t.finances.playerWagesCr = money(t.finances.playerWagesCr + delta);
    recomputePurse(t);
    if (!kept.includes(p.id)) kept.push(p.id);
  } else if (status === 'Walked') s.auction.retainedByTeam[t.id] = kept.filter((id) => id !== p.id);
  return status;
}
export function needs(players: Player[]) {
  const count = (fn: (p: Player) => boolean) => players.filter(fn).length;
  const pace = (p: Player) => p.role.includes('PACE');
  return {
    openers: Math.max(
      0,
      2 -
        count(
          (p) =>
            p.role === 'OPENER' ||
            p.role === 'TOP_ORDER' ||
            (p.role === 'WICKETKEEPER' && p.batting.timing >= 72 && p.batting.vsPace >= 70),
        ),
    ),
    keeper: Math.max(0, 2 - count((p) => p.role === 'WICKETKEEPER')),
    finisher: Math.max(0, 1 - count((p) => p.role === 'FINISHER' || p.archetype === 'FINISHER')),
    death: Math.max(0, 1 - count((p) => isBowlerOption(p) && p.bowling.deathSkill >= 68)),
    spin: Math.max(0, 2 - count((p) => p.role.includes('SPIN'))),
    pace: Math.max(0, 3 - count(pace)),
  };
}
export const deficit = (a: Player[]) => Object.values(needs(a)).reduce((x, y) => x + y, 0);
export function balance(s: GameState, t: Team) {
  if (t.isUserControlled) return;
  const a = t.squadIds.map((id) => s.players[id]);
  if (!deficit(a)) return;
  const pool = Object.values(s.players)
    .filter((p) => !p.isRetired && !p.contract.teamId)
    .sort((x, y) => rating(y) - rating(x) + 0.8 * (x.age - y.age));
  for (let missing = deficit(a); missing; missing = deficit(a)) {
    const overseas = a.filter((q) => q.isOverseas).length;
    const space = (p: Player) =>
      a.length < 25 && p.basePriceCr <= t.finances.purseRemainingCr && (!p.isOverseas || overseas < 8);
    const replace = (p: Player, q: Player) =>
      (!p.isOverseas || overseas < 8 || q.isOverseas) &&
      q.contract.salaryCr + t.finances.purseRemainingCr >= p.basePriceCr &&
      deficit([...a.filter((x) => x !== q), p]) < missing;
    const add = pool.find(
      (p) => !p.contract.teamId && deficit([...a, p]) < missing && (space(p) || a.some((q) => replace(p, q))),
    );
    if (!add) break;
    if (!space(add)) {
      const drop = a.filter((q) => replace(add, q)).sort((x, y) => rating(x) - rating(y))[0];
      a.splice(a.indexOf(drop), 1);
      t.squadIds = t.squadIds.filter((id) => id !== drop.id);
      t.finances.playerWagesCr -= drop.contract.salaryCr;
      drop.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };
    }
    a.push(add);
    t.squadIds.push(add.id);
    add.contract = { teamId: t.id, salaryCr: add.basePriceCr, yearsRemaining: 1 };
    t.finances.playerWagesCr = money(t.finances.playerWagesCr + add.basePriceCr);
    recomputePurse(t);
  }
}
export function calendar(s: GameState) {
  const day = s.clock.day;
  for (const t of Object.values(s.teams)) {
    if (day === 25) balance(s, t);
    const a = t.squadIds.map((id) => s.players[id]).filter(Boolean);
    if (day === 1) t.run = 0;
    for (const p of a) {
      const code = Array.from(p.nationality).reduce((v, c) => v + c.charCodeAt(0), s.clock.seasonNumber);
      p.series = p.isOverseas ? (code % 4 === 0 ? [25, 31] : code % 4 === 1 ? [73, 84] : undefined) : undefined;
      p.absence = p.series && day >= p.series[0] && day <= p.series[1] ? 'International series' : undefined;
      p.load = p.load?.filter((x) => day - x.day < 5);
    }
    for (const p of a) {
      if (p.injury || p.absence || !p.load?.length) continue;
      const rest = a.filter((x) => x !== p && !x.absence && !x.injury);
      if (
        p.load.reduce((v, x) => v + x.balls, 0) >= 42 &&
        rest.filter(isBowlerOption).length >= 5 &&
        rest.filter((x) => !x.isOverseas).length >= 8 &&
        rest.length >= 12
      )
        p.absence = 'Bowling rest';
    }
  }
}
export function derby(a: string, b: string) {
  return ['team_csk team_mi', 'team_kkr team_rcb', 'team_csk team_rcb'].includes([a, b].sort().join(' '));
}
function story(s: GameState, title: string, body: string) {
  const feed = (s.bulletins ??= []);
  feed.unshift({ day: s.clock.day, season: s.clock.seasonNumber, title, body });
  feed.length = Math.min(100, feed.length);
}
export function aftermath(s: GameState, m: MatchResult, played: Set<string>) {
  if (!m.winnerId) return;
  const ratingAverage = (team: Team) =>
    team.squadIds.reduce((v, id) => v + rating(s.players[id]), 0) / team.squadIds.length;
  const rival = derby(m.homeTeamId, m.awayTeamId);
  for (const inn of [m.innings1, m.innings2]) {
    for (const b of inn.bowlers)
      if (b.balls) (s.players[b.playerId].load ??= []).push({ day: s.clock.day, balls: b.balls });
    const t = s.teams[inn.battingTeamId],
      win = t.id === m.winnerId;
    t.run = (win ? 1 : -1) * (1 + Math.max(0, (win ? 1 : -1) * (t.run ?? 0)));
    const a = t.squadIds.map((id) => s.players[id]).filter(Boolean);
    const leaders = [
      t.captainId,
      t.viceCaptainId,
      ...a
        .slice()
        .sort((a, b) => b.mental.leadership - a.mental.leadership)
        .slice(0, 1)
        .map((x) => x.id),
    ];
    t.leaders = [...new Set(leaders.filter((id): id is string => !!id))];
    const stars = a
      .slice()
      .sort((a, b) => rating(b) - rating(a))
      .slice(0, 3);
    const snub = stars.find((x) => !played.has(x.id) && !x.injury && !x.absence);
    for (const p of a) {
      const friend =
        a.find((q) => q.id === p.friendId) ??
        a.find((q) => q !== p && q.nationality === p.nationality && Math.abs(q.age - p.age) <= 3);
      p.friendId = friend?.id;
      const change =
        (win ? 1 : -1) * (Number(rival) * 2 + Number(Math.abs(t.run) >= 3)) +
        (p === snub ? -5 : friend === snub && snub ? -2 : 0) +
        Number(!win && t.leaders.some((id) => played.has(id) && s.players[id]?.mental.leadership >= 80));
      p.morale = clamp(p.morale + change);
    }
    if (snub && t.isUserControlled)
      story(s, snub.name + ' left out', 'Selection cost 5 morale. Close friends lost 2.');
    if (Math.abs(t.run) >= 3 || rival)
      story(
        s,
        t.shortName + (rival ? ' derby' : ' streak'),
        Math.abs(t.run) + (win ? ' consecutive wins' : ' consecutive defeats') + ' · ' + m.marginText,
      );
    const opp = s.teams[inn.bowlingTeamId];
    if (win && ratingAverage(opp) > ratingAverage(t) + 3)
      story(s, t.shortName + ' upset ' + opp.shortName, m.marginText);
    for (const b of inn.batters) {
      const p = s.players[b.playerId];
      if (b.runs >= 100 || (b.runs >= 50 && p.seasonStats.runs % 500 < b.runs))
        story(
          s,
          p.name + ' hits ' + b.runs,
          t.shortName + ' against ' + opp.shortName + ' · ' + p.seasonStats.runs + ' this season',
        );
    }
    if (inn.totalRuns > (s.recordScore ?? 0)) {
      s.recordScore = inn.totalRuns;
      story(s, t.shortName + ' set a scoring record', inn.totalRuns + ' against ' + opp.shortName);
    }
  }
}
export function domestic(s: GameState) {
  const a = Object.values(s.players).filter((p) => p.isUncapped && !p.isRetired && !p.injury);
  for (const p of a) {
    if (p.contract.teamId && p.seasonStats.matches > 0) continue;
    if (p.domestic?.season !== s.clock.seasonNumber)
      p.domestic = { season: s.clock.seasonNumber, games: 0, runs: 0, wickets: 0 };
    const rng = new SeededRNG(
      Array.from(p.id).reduce(
        (v, c) => Math.imul(v, 31) + c.charCodeAt(0),
        s.clock.seasonNumber * 100 + s.clock.day,
      ),
    );
    const bowler = isBowlerOption(p);
    const runs = Math.floor(
      rng.float(0, 1) ** 1.6 * (p.batting.timing + p.batting.power) * (p.role.includes('BOWLER') ? 0.16 : 0.53),
    );
    const wickets = bowler ? Math.floor((rng.float(0, 1) ** 1.5 * p.bowling.accuracy) / 16) : 0;
    p.domestic.games++;
    p.domestic.runs += runs;
    p.domestic.wickets += wickets;
    const score = clamp(24 + runs + (bowler ? wickets * 19 : 0));
    p.hype = clamp((p.hype ?? 50) * 0.7 + score * 0.3);
    p.form = clamp(p.form + (score - 55) / 6);
  }
  const best = a
    .filter((p) => p.domestic?.season === s.clock.seasonNumber && !p.seasonStats.matches)
    .sort((x, y) => y.hype! - x.hype!)[0];
  if (best)
    story(
      s,
      'Domestic T20 · round ' + Math.floor(s.clock.day / 7),
      best.name +
        ' · ' +
        best.domestic!.runs +
        ' runs, ' +
        best.domestic!.wickets +
        ' wickets · reputation ' +
        best.hype +
        ' and form ' +
        best.form +
        '.',
    );
}
