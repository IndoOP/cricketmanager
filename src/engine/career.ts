import type { GameState, Team, Player, Staff } from './types';
import { signature, identity } from './individuality';
import { addModifier } from './ratingLayers';
import { getPlayerOverall, isBowlerOption } from './playerUtils';

export function bulletin(s: GameState, title: string, body: string) {
  const feed = (s.bulletins ??= []);
  feed.unshift({ title, body, day: s.clock.day, season: s.clock.seasonNumber });
  feed.length = Math.min(feed.length, 100);
}
export function weekly(s: GameState) {
  for (const t of Object.values(s.teams)) {
    for (const id of t.squadIds) {
      const p = s.players[id],
        d = p.development;
      if (!d?.goal || p.injury || p.absence) continue;
      d.weeks = (d.weeks ?? 0) + 1;
      const coach = t.staff.find((x) => x.role === 'BATTING_COACH')?.rating ?? 60;
      if (d.weeks >= (coach >= 80 ? 5 : 6)) {
        d.preferred ??= p.role;
        p.role = d.goal;
        delete d.goal;
        delete d.weeks;
        if (t.isUserControlled)
          bulletin(
            s,
            p.name + ' completes retraining',
            p.role.replaceAll('_', ' ') + ' is now available as his primary role.',
          );
      }
    }
  }
}
export function evolve(s: GameState, p: Player, t: Team) {
  const d = (p.development ??= {});
  const stats = p.seasonStats;
  const coach = t.staff.find((x) => x.role === 'HEAD_COACH')?.rating ?? 60;
  const mentor = s.players[p.grooming?.mentorId ?? ''];
  const signal =
    (coach - 65) / 15 +
    Math.min(1.5, stats.matches / 8) +
    (p.form - 55) / 18 +
    (mentor?.age >= 30 && mentor.contract.teamId === t.id ? 0.7 : 0);
  const surge = p.age >= 26 && p.age <= 30 && (signature(p) + s.clock.seasonNumber) % 12 === 0;
  const decline = s.careerMode !== 'LEGACY' && p.age >= 28 && (signature(p) + s.clock.seasonNumber) % 24 === 3;
  const breakout = p.age <= 25 && (stats.runs >= 300 || stats.wickets >= 14);
  const delta = decline
    ? -4
    : surge
      ? 5
      : breakout
        ? 4
        : p.age <= 26
          ? Math.max(-2, Math.min(3, Math.round(signal - 0.7)))
          : 0;
  const before = p.hidden.potential;
  p.hidden.potential = Math.min(99, Math.max(getPlayerOverall(p), before + delta));
  d.change = p.hidden.potential - before;
  d.years = d.favourite === t.id ? (d.years ?? 0) + 1 : 1;
  d.loyalty = Math.min(
    100,
    (d.favourite === t.id ? (d.loyalty ?? 45) : 45) +
      (identity(p).personality === 'Loyal' ? 12 : 6) +
      (p.morale >= 60 ? 4 : -3),
  );
  d.favourite = t.id;
  d.event = decline ? 'Form decline' : surge ? 'Late bloomer' : breakout ? 'Breakthrough season' : undefined;
  if (d.event) {
    const key = isBowlerOption(p) ? 'bowling.accuracy' : 'batting.timing';
    addModifier(p, key, decline ? -3 : 2);
    if (t.isUserControlled)
      bulletin(
        s,
        p.name + ' · ' + d.event,
        stats.runs + ' runs and ' + stats.wickets + ' wickets. Potential change ' + d.change + '.',
      );
  }
  if (p.isUncapped && (stats.runs >= 360 || stats.wickets >= 16)) {
    d.call = s.clock.seasonNumber;
    p.isUncapped = false;
    bulletin(
      s,
      p.name + ' called up by ' + p.nationality,
      t.name +
        ' · ' +
        stats.runs +
        ' runs and ' +
        stats.wickets +
        ' wickets earned a first international selection.',
    );
  }
}
export function reconsider(s: GameState, p: Player) {
  const d = p.development;
  if (!d || d.stayed || d.talks !== s.clock.seasonNumber || p.morale < 50 || !p.contract.teamId) return false;
  d.stayed = true;
  bulletin(s, p.name + ' agrees to stay', 'A successful meeting has postponed retirement for one season.');
  return true;
}
export function academy(s: GameState, players: Player[]) {
  const cities = ['Indore', 'Kochi', 'Lucknow', 'Jaipur', 'Pune', 'Bengaluru', 'Ranchi', 'Nagpur'];
  const clubs = Object.values(s.teams);
  players
    .filter((p) => !p.isOverseas)
    .forEach((p, i) => {
      const t = clubs[i % clubs.length];
      const d = (p.development ??= {});
      d.origin =
        cities[signature(p) % cities.length] +
        ' district XI · ' +
        t.shortName +
        ' academy · ' +
        (isBowlerOption(p) ? 'bowling camp' : 'school cricket');
      d.favourite = t.id;
      d.loyalty = 60;
      p.hidden.potential = Math.min(
        99,
        p.hidden.potential +
          Math.floor(t.facilities.academy / 2) +
          (t.policy?.academy === s.clock.seasonNumber ? 3 : 0),
      );
      if (t.isUserControlled) bulletin(s, p.name + ' graduates', d.origin + '. Available in the domestic pool.');
    });
}
export function capacity(t: Team) {
  return 22000 + t.facilities.stadium * 5000 + (t.policy?.capacity ?? 0);
}
export function gateIncome(t: Team, derby: boolean) {
  const seats = capacity(t);
  const demand = Math.min(
    1,
    0.46 + t.board.fanMood * 0.005 + Math.max(-0.08, Math.min(0.08, (t.run ?? 0) * 0.02)) + (derby ? 0.15 : 0),
  );
  const policy = (t.policy ??= {});
  policy.attendance = Math.round(seats * demand);
  return +((policy.attendance * (derby ? 1450 : 1200)) / 1e7).toFixed(2);
}
export const prices = { capacity: 8, academy: 3, medical: 5, shop: 4 };
export function invest(s: GameState, key: keyof typeof prices) {
  const t = s.teams[s.userTeamId],
    p = (t.policy ??= {}),
    cash = t.finances;
  if (
    cash.clubBalanceCr < prices[key] ||
    (key === 'capacity'
      ? (p.capacity ?? 0) >= 20000
      : key === 'medical'
        ? p.medical
        : p[key] === s.clock.seasonNumber)
  )
    return false;
  cash.clubBalanceCr = +(cash.clubBalanceCr - prices[key]).toFixed(2);
  if (key === 'capacity') p.capacity = (p.capacity ?? 0) + 5000;
  else if (key === 'medical') p.medical = true;
  else p[key] = s.clock.seasonNumber;
  return true;
}
export function replacement(staff: Staff, season: number) {
  const rating = Math.min(96, staff.rating + 5);
  const salaryCr = +(0.4 + Math.max(0, rating - 55) * 0.06).toFixed(2);
  return {
    name: ['A. Mehra', 'D. Patel', 'R. Das', 'J. Singh', 'K. Rao', 'S. Kumar', 'V. Shah', 'N. Roy'][
      (season + staff.rating) % 8
    ],
    salaryCr,
    rating,
  };
}
export function hire(s: GameState, id: string) {
  const t = s.teams[s.userTeamId],
    st = t.staff.find((x) => x.id === id);
  if (!st || st.rating >= 96 || st.lastUpgradedSeason === s.clock.seasonNumber || t.finances.clubBalanceCr < 2)
    return false;
  Object.assign(st, replacement(st, s.clock.seasonNumber), {
    lastUpgradedSeason: s.clock.seasonNumber,
    specialty: st.role.replaceAll('_', ' '),
  });
  t.finances.clubBalanceCr -= 2;
  t.finances.staffWagesCr = +t.staff.reduce((sum, x) => sum + x.salaryCr, 0).toFixed(2);
  return true;
}
export function commercialForecast(s: GameState, t: Team) {
  const p = t.policy ?? {},
    wins = s.standings.find((x) => x.teamId === t.id)?.won ?? 0;
  return {
    sponsor: p.sponsor === 'Guaranteed' ? 4 : p.sponsor === 'Performance' ? (wins >= 8 ? 10 : -2) : 0,
    shop: p.shop === s.clock.seasonNumber ? +(t.board.fanMood * 0.1).toFixed(2) : 0,
    expenses: (p.medical ? 1 : 0) + (p.capacity ?? 0) / 10000,
  };
}
export function settle(s: GameState, t: Team) {
  const p = t.policy;
  if (!p) return;
  const wins = s.standings.find((x) => x.teamId === t.id)?.won ?? 0;
  if (p.meeting === s.clock.seasonNumber && p.targetWins) {
    const delta = wins >= p.targetWins ? 8 : -10;
    t.board.confidence = Math.max(0, Math.min(100, t.board.confidence + delta));
    bulletin(
      s,
      'Board review · ' + wins + ' wins',
      'Target ' + p.targetWins + ' · confidence ' + (delta > 0 ? '+' : '') + delta,
    );
  }
  const { sponsor, shop, expenses } = commercialForecast(s, t);
  if (t.isUserControlled && (sponsor || shop || expenses))
    bulletin(
      s,
      'Commercial report',
      'Sponsor adjustment ₹' +
        sponsor +
        ' Cr · merchandise ₹' +
        shop +
        ' Cr · operating costs ₹' +
        expenses +
        ' Cr',
    );
  delete p.sponsor;
  delete p.targetWins;
  return sponsor + shop - expenses;
}
