// Collect E[runs remaining | overs left, wickets lost] from first innings. Output: /tmp/dls_data.json
import { writeFileSync } from 'fs';
import { SeededRNG } from '../src/engine/rng';
import { createInitialDatabase } from '../src/data/dbLoader';
import { simulateMatch } from '../src/engine/matchEngine';
const N = Number(process.argv[2] ?? 6000);
const db = createInitialDatabase(new SeededRNG(321), 'team_mi');
const rng = new SeededRNG(2024);
const ids = Object.keys(db.teams), vs = Object.keys(db.venues);
const sum: number[][] = Array.from({ length: 21 }, () => Array(10).fill(0));
const cnt: number[][] = Array.from({ length: 21 }, () => Array(10).fill(0));
let used = 0;
for (let i = 0; i < N; i++) {
  const res = simulateMatch({ matchId: 'd' + i, seasonNumber: 1, stage: 'QUALIFIER_1', homeTeam: db.teams[ids[i % 10]], awayTeam: db.teams[ids[(i + 3) % 10]], venue: db.venues[vs[i % vs.length]], players: db.players, rng });
  if (res.rainAffected) continue;
  used++;
  const total = res.innings1.totalRuns;
  let runs = 0, wk = 0, legal = 0;
  const snap: [number, number, number][] = [[20, 0, 0]];
  for (const b of res.balls) {
    if (b.innings !== 1) continue;
    runs += b.runsBatter + b.runsExtras;
    if (b.isWicket) wk++;
    if (b.extraType !== 'WIDE' && b.extraType !== 'NO_BALL') {
      legal++;
      if (legal % 6 === 0 && legal < 120) snap.push([20 - legal / 6, wk, runs]);
    }
  }
  for (const [u, w, r] of snap) { if (w < 10) { sum[u][w] += total - r; cnt[u][w]++; } }
}
writeFileSync('/tmp/dls_data.json', JSON.stringify({ sum, cnt, used }));
console.log('matches used', used);
