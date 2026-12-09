// Calibration harness: npx vite-node scripts/calibrate.ts [N]
import { SeededRNG } from '../src/engine/rng';
import { createInitialDatabase } from '../src/data/dbLoader';
import { simulateMatch } from '../src/engine/matchEngine';
import { isSpinStyle } from '../src/engine/playerUtils';
import { STAT_MODEL } from '../src/engine/ballModel';
import { DEW_SCALE } from '../src/engine/conditions';
{ const o = JSON.parse(process.argv[3] ?? '{}'); if (o.dewScale !== undefined) DEW_SCALE.v = o.dewScale; Object.assign(STAT_MODEL, o); }

const N = Number(process.argv[2] ?? 1500);
const db = createInitialDatabase(new SeededRNG(123), 'team_mi');
const rng = new SeededRNG(777);
const teamIds = Object.keys(db.teams);
const venueIds = Object.keys(db.venues);

let n = 0, rain = 0, aband = 0, so = 0, chaseWins = 0, bowlFirst = 0, decided = 0, ties = 0;
const inn1: number[] = [], inn2: number[] = [];
let w1 = 0, w2 = 0;
const ph = { pp: [0, 0, 0, 0, 0], mid: [0, 0, 0, 0, 0], death: [0, 0, 0, 0, 0] }; // runs, legal balls, boundaries, dots, wkts
let extras = 0, wides = 0, nbs = 0, byes = 0, innCount = 0, drops = 0, reviews = 0, overturn = 0, overthrows = 0;
const dis: Record<string, number> = {};
const venue: Record<string, { s: number; c: number; w: number; first: number; second: number }> = {};
let hundreds = 0, fifties = 0, lt120 = 0, ge200 = 0, fours = 0, sixes = 0, legal = 0;
let spinWk = 0, paceWk = 0, spinBalls = 0, paceBalls = 0, spinRuns = 0, paceRuns = 0;
const byInn: Record<number, { r: number; b: number; w: number }> = { 1: { r: 0, b: 0, w: 0 }, 2: { r: 0, b: 0, w: 0 } };
let dewChase = 0, dewN = 0, nodewChase = 0, nodewN = 0;
const wpFinal: number[] = [];
const t0 = Date.now();

for (let i = 0; i < N; i++) {
  const t1 = db.teams[teamIds[i % 10]];
  const t2 = db.teams[teamIds[(i + 3) % 10]];
  const v = db.venues[venueIds[i % venueIds.length]];
  const res = simulateMatch({ matchId: `c${i}`, seasonNumber: 1, stage: 'LEAGUE', homeTeam: t1, awayTeam: t2, venue: v, players: db.players, rng, venueMatchesPlayed: i % 6 });
  if (res.abandoned) { aband++; continue; }
  if (res.rainAffected) { rain++; continue; }
  n++;
  if (res.superOverPlayed) so++;
  if (res.tossDecision === 'BOWL') bowlFirst++;
  const chaseWon = res.winnerId === res.innings2.battingTeamId;
  if (res.winnerId) { decided++; if (chaseWon) chaseWins++; }
  const dew = (res.conditions?.dewIntensity ?? 0) > 0.3;
  if (dew) { dewN++; if (chaseWon) dewChase++; } else { nodewN++; if (chaseWon) nodewChase++; }
  inn1.push(res.innings1.totalRuns); inn2.push(res.innings2.totalRuns);
  w1 += res.innings1.wickets; w2 += res.innings2.wickets;
  const vs = (venue[v.id] ??= { s: 0, c: 0, w: 0, first: 0, second: 0 });
  vs.s += res.innings1.totalRuns; vs.c++; vs.w += res.innings1.wickets; vs.first += res.innings1.totalRuns; vs.second += res.innings2.totalRuns;
  for (const inn of [res.innings1, res.innings2]) {
    innCount++;
    extras += inn.extras.total; wides += inn.extras.wides; nbs += inn.extras.noBalls; byes += inn.extras.byes + inn.extras.legByes;
    if (inn.totalRuns < 120) lt120++;
    if (inn.totalRuns >= 200) ge200++;
    for (const b of inn.batters) { if (b.runs >= 100) hundreds++; else if (b.runs >= 50) fifties++; }
  }
  for (const b of res.balls) {
    if (b.innings > 2) continue;
    const bucket = b.over < 6 ? ph.pp : b.over < 15 ? ph.mid : ph.death;
    const lg = b.extraType !== 'WIDE' && b.extraType !== 'NO_BALL';
    const r = b.runsBatter + b.runsExtras;
    bucket[0] += r;
    if (lg) bucket[1]++;
    if (b.outcome === 'FOUR' || b.outcome === 'SIX') bucket[2]++;
    if (lg && r === 0 && !b.isWicket) bucket[3]++;
    if (b.isWicket) bucket[4]++;
    byInn[b.innings].r += r; if (lg) byInn[b.innings].b++; if (b.isWicket) byInn[b.innings].w++;
    if (lg) legal++;
    if (b.outcome === 'FOUR') fours++;
    if (b.outcome === 'SIX') sixes++;
    if (b.dropped) drops++;
    if (b.drsReviewed) { reviews++; if (b.drsOverturned) overturn++; }
    if (b.overthrows) overthrows++;
    if (b.isWicket && b.dismissalType) {
      const k = b.dismissalType === 'CAUGHT' ? (b.caughtKind === 'BEHIND' ? 'CAUGHT_BEHIND' : b.caughtKind === 'BOWLER' ? 'CAUGHT_BOWLED' : 'CAUGHT_FIELD') : b.dismissalType;
      dis[k] = (dis[k] ?? 0) + 1;
    }
    const bw = db.players[b.bowlerId];
    if (bw) {
      const sp = isSpinStyle(bw.bowlingStyle);
      if (lg) { if (sp) spinBalls++; else paceBalls++; }
      if (sp) spinRuns += b.runsBatter + b.runsExtras; else paceRuns += b.runsBatter + b.runsExtras;
      if (b.isWicket && b.dismissalType !== 'RUN_OUT') { if (sp) spinWk++; else paceWk++; }
    }
  }
  wpFinal.push(0);
}
const sd = (a: number[]): number => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
const avg = (a: number[]): number => a.reduce((s, x) => s + x, 0) / a.length;
const rpo = (b: number[]): string => ((b[0] / b[1]) * 6).toFixed(2);
const totalDis = Object.values(dis).reduce((s, x) => s + x, 0);
console.log(`\n=== ${n} normal + ${rain} rain-affected + ${aband} abandoned (${((Date.now() - t0) / 1000).toFixed(1)}s) ===`);
console.log(`Inn1 ${avg(inn1).toFixed(1)}/${(w1 / n).toFixed(2)} sd ${sd(inn1).toFixed(1)} | Inn2 ${avg(inn2).toFixed(1)}/${(w2 / n).toFixed(2)}`);
console.log(`RPO  PP ${rpo(ph.pp)}  Mid ${rpo(ph.mid)}  Death ${rpo(ph.death)}   | per-inn: inn1 ${((byInn[1].r / byInn[1].b) * 6).toFixed(2)} inn2 ${((byInn[2].r / byInn[2].b) * 6).toFixed(2)}`);
console.log(`Wkts/ball PP ${(ph.pp[4] / ph.pp[1] * 6).toFixed(3)}/ov  Mid ${(ph.mid[4] / ph.mid[1] * 6).toFixed(3)}  Death ${(ph.death[4] / ph.death[1] * 6).toFixed(3)}  (wickets per over)`);
console.log(`Boundary%  PP ${(ph.pp[2] / ph.pp[1] * 100).toFixed(1)}  Mid ${(ph.mid[2] / ph.mid[1] * 100).toFixed(1)}  Death ${(ph.death[2] / ph.death[1] * 100).toFixed(1)}   Dot% PP ${(ph.pp[3] / ph.pp[1] * 100).toFixed(1)} Mid ${(ph.mid[3] / ph.mid[1] * 100).toFixed(1)} Death ${(ph.death[3] / ph.death[1] * 100).toFixed(1)}`);
console.log(`Per innings: 4s ${(fours / innCount).toFixed(1)}  6s ${(sixes / innCount).toFixed(1)}  extras ${(extras / innCount).toFixed(1)} (wd ${(wides / innCount).toFixed(1)} nb ${(nbs / innCount).toFixed(2)} b/lb ${(byes / innCount).toFixed(1)})  drops/match ${(drops / n).toFixed(2)}  DRS/match ${(reviews / n).toFixed(2)} (overturned ${(overturn / Math.max(1, reviews) * 100).toFixed(0)}%) overthrows/match ${(overthrows / n).toFixed(2)}`);
console.log(`Dismissals: ` + Object.entries(dis).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / totalDis * 100).toFixed(1)}%`).join(', '));
console.log(`Spin share of overs ${(spinBalls / (spinBalls + paceBalls) * 100).toFixed(0)}%  spin econ ${(spinRuns / spinBalls * 6).toFixed(2)} pace econ ${(paceRuns / paceBalls * 6).toFixed(2)}  | wkts/inn: spin ${(spinWk / innCount).toFixed(2)} pace ${(paceWk / innCount).toFixed(2)}`);
console.log(`50s ${(fifties / n).toFixed(2)}/match  100s ${(hundreds / n).toFixed(3)}/match  <120 ${(lt120 / innCount * 100).toFixed(1)}%  200+ ${(ge200 / innCount * 100).toFixed(1)}%  SO ${(so / n * 100).toFixed(1)}%`);
console.log(`Bowl-first ${(bowlFirst / n * 100).toFixed(0)}%  Chase wins ${(chaseWins / decided * 100).toFixed(1)}%  (dew ${(dewChase / Math.max(1, dewN) * 100).toFixed(0)}% n=${dewN}, no dew ${(nodewChase / Math.max(1, nodewN) * 100).toFixed(0)}% n=${nodewN})  rain ${(rain / (n + rain + aband) * 100).toFixed(1)}%  abandoned ${(aband / (n + rain + aband) * 100).toFixed(1)}%`);
console.log('Venue (inn1 avg / inn2 avg / wkts): ' + Object.entries(venue).map(([k, v]) => `${k.replace('ven_', '')} ${(v.first / v.c).toFixed(0)}/${(v.second / v.c).toFixed(0)}/${(v.w / v.c).toFixed(1)}`).join(' | '));
