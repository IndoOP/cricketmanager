// Auction fairness/realism audit: npx vite-node scripts/auctionAudit.ts [seasons]
import { createNewGame } from '../src/engine/seasonEngine';
import { prepareRetentionPhase, fastForwardAuction, AUCTION_TUNING } from '../src/engine/auctionEngine';
Object.assign(AUCTION_TUNING, JSON.parse(process.argv[3] ?? '{}'));
import { getPlayerOverall, isBowlerOption } from '../src/engine/playerUtils';
import { SeededRNG } from '../src/engine/rng';

const N = Number(process.argv[2] ?? 12);
const teamIds = Object.keys(createNewGame({ userTeamId: 'team_mi', seed: 1, startAtLeague: true }).teams);
const rankSum: Record<string, number> = {}, spendSum: Record<string, number> = {}, leftSum: Record<string, number> = {};
const starSum: Record<string, number> = {}, strSum: Record<string, number> = {}, sizeSum: Record<string, number> = {};
for (const t of teamIds) rankSum[t] = spendSum[t] = leftSum[t] = starSum[t] = strSum[t] = sizeSum[t] = 0;
let sold = 0, unsold = 0, allPrices: number[] = [], spreadSD: number[] = [], bad = { noWk: 0, fewBowl: 0, over: 0, tooSmall: 0 };
const topPrices: number[] = [];
for (let s = 0; s < N; s++) {
  const state = createNewGame({ userTeamId: teamIds[s % 10], seed: 1000 + s, startAtLeague: true });
  prepareRetentionPhase(state, 'MEGA');
  fastForwardAuction(state, new SeededRNG(77 + s));
  const strengths: [string, number][] = [];
  for (const t of teamIds) {
    const team = state.teams[t];
    const sq = team.squadIds.map((id) => state.players[id]);
    const top11 = [...sq].sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a)).slice(0, 11);
    const str = top11.reduce((x, p) => x + getPlayerOverall(p), 0) / 11;
    strengths.push([t, str]);
    strSum[t] += str; sizeSum[t] += sq.length; leftSum[t] += team.finances.purseRemainingCr;
    starSum[t] += sq.filter((p) => getPlayerOverall(p) >= 80).length;
    if (!sq.some((p) => p.role === 'WICKETKEEPER')) bad.noWk++;
    if (sq.filter(isBowlerOption).length < 6) bad.fewBowl++;
    if (sq.filter((p) => p.isOverseas).length > 8) bad.over++;
    if (sq.length < 18) bad.tooSmall++;
  }
  strengths.sort((a, b) => b[1] - a[1]).forEach(([t], i) => (rankSum[t] += i + 1));
  const vals = strengths.map((x) => x[1]); const m = vals.reduce((a, b) => a + b, 0) / 10;
  spreadSD.push(Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / 10));
  for (const e of state.auction.soldLog) { sold++; allPrices.push(e.priceCr); spendSum[e.teamId] = (spendSum[e.teamId] ?? 0) + e.priceCr; }
  unsold += state.auction.unsoldPool.length;
  topPrices.push(...[...state.auction.soldLog].map((e) => e.priceCr).sort((a, b) => b - a).slice(0, 5));
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
console.log(`\n${N} mega auctions (auto-complete). sold/auction ${(sold / N).toFixed(0)}, unsold-left/auction ${(unsold / N).toFixed(0)}, mean price ${avg(allPrices).toFixed(2)}Cr, top-5 avg ${avg(topPrices).toFixed(1)}Cr, max ${Math.max(...allPrices).toFixed(1)}Cr`);
console.log(`strength spread across teams (sd of top-11 OVR) ${avg(spreadSD).toFixed(2)}; invalid squads: noWk ${bad.noWk}, <6 bowlers ${bad.fewBowl}, >8 overseas ${bad.over}, <18 players ${bad.tooSmall}`);
console.log('team            avgRank  top11  stars80+  spend(Cr)  purseLeft  squad');
for (const t of teamIds) console.log(`${t.padEnd(14)}  ${(rankSum[t] / N).toFixed(1).padStart(6)}  ${(strSum[t] / N).toFixed(1)}  ${(starSum[t] / N).toFixed(1).padStart(7)}  ${(spendSum[t] / N).toFixed(0).padStart(8)}  ${(leftSum[t] / N).toFixed(1).padStart(8)}  ${(sizeSum[t] / N).toFixed(1)}`);
