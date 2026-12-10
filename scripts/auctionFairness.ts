// Is the auction fair? npx vite-node scripts/auctionFairness.ts [auctions]
import { createNewGame } from '../src/engine/seasonEngine';
import { prepareRetentionPhase, fastForwardAuction, finalizeRetentionsAndStartAuction } from '../src/engine/auctionEngine';
import { getPlayerOverall } from '../src/engine/playerUtils';
import { SeededRNG } from '../src/engine/rng';
const N = Number(process.argv[2] ?? 30);
const ids = Object.keys(createNewGame({ userTeamId: 'team_mi', seed: 1, startAtLeague: true }).teams);
const top11 = (s: any, t: string) => { const sq = s.teams[t].squadIds.map((i: string) => s.players[i]); return sq.map(getPlayerOverall).sort((a: number, b: number) => b - a).slice(0, 11).reduce((x: number, y: number) => x + y, 0) / 11; };
const gain: Record<string, number[]> = {}, purseIn: Record<string, number[]> = {}, userGain: number[] = [], aiGain: number[] = [];
for (const t of ids) { gain[t] = []; purseIn[t] = []; }
for (let k = 0; k < N; k++) {
  const user = ids[k % 10];
  const s = createNewGame({ userTeamId: user, seed: 2000 + k, startAtLeague: true });
  prepareRetentionPhase(s, 'MEGA');
  // Measure strength right after retentions (before bidding) by running the retention step on a clone
  const pre = structuredClone(s); finalizeRetentionsAndStartAuction(pre, new SeededRNG(9 + k));
  const before: Record<string, number> = {}; for (const t of ids) before[t] = top11(pre, t) || 0;
  for (const t of ids) purseIn[t].push(pre.teams[t].finances.purseRemainingCr);
  fastForwardAuction(s, new SeededRNG(9 + k));
  for (const t of ids) { const g = top11(s, t) - (pre.teams[t].squadIds.length >= 11 ? before[t] : 0); gain[t].push(g); (t === user ? userGain : aiGain).push(g); }
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
console.log('team   purse-after-retention  avg-gain(top11 OVR)');
for (const t of ids) console.log(`${t.padEnd(10)} ${mean(purseIn[t]).toFixed(0).padStart(6)}  ${mean(gain[t]).toFixed(2)}`);
console.log(`human-controlled (auto-completed) team gain ${mean(userGain).toFixed(2)} vs AI teams ${mean(aiGain).toFixed(2)}`);
// correlation between money in and strength gained (should be positive: money matters) and with team order (should be ~0)
const xs = ids.map((t) => mean(purseIn[t])), ys = ids.map((t) => mean(gain[t])), idx = ids.map((_, i) => i);
const corr = (a: number[], b: number[]) => { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; a.forEach((x, i) => { n += (x - ma) * (b[i] - mb); da += (x - ma) ** 2; db += (b[i] - mb) ** 2; }); return n / Math.sqrt(da * db); };
console.log(`corr(purse, gain) = ${corr(xs, ys).toFixed(2)}   corr(table order, gain) = ${corr(idx, ys).toFixed(2)}`);

// ---- Order invariance: does bidding favour whoever happens to be listed first or last? ----
const rev = (s0: any) => { const c = structuredClone(s0); const t: any = {}; for (const k of Object.keys(c.teams).reverse()) t[k] = c.teams[k]; c.teams = t; return c; };
const diff: Record<string, number[]> = {}; for (const t of ids) diff[t] = [];
for (let k = 0; k < N; k++) {
  const base = createNewGame({ userTeamId: ids[k % 10], seed: 3000 + k, startAtLeague: true });
  prepareRetentionPhase(base, 'MEGA');
  const a = structuredClone(base), b = rev(base);
  fastForwardAuction(a, new SeededRNG(50 + k)); fastForwardAuction(b, new SeededRNG(50 + k));
  for (const t of ids) diff[t].push(top11(a, t) - top11(b, t));
}
console.log('\norder-swap test (final top-11 OVR, listed-first minus listed-last; should be ~0 +/- noise):');
console.log(ids.map((t) => `${t.replace('team_', '')} ${mean(diff[t]).toFixed(2)}`).join('  '));
console.log('mean over all teams', mean(ids.map((t) => mean(diff[t]))).toFixed(3), ' max |diff|', Math.max(...ids.map((t) => Math.abs(mean(diff[t])))).toFixed(2));
