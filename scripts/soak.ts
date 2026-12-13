import { createNewGame, advanceSingleDay } from '../src/engine/seasonEngine';
import { fastForwardAuction } from '../src/engine/auctionEngine';
import { SeededRNG } from '../src/engine/rng';
import { getPlayerOverall } from '../src/engine/playerUtils';
import { GameState } from '../src/engine/types';

function measureSnapshot(state: GameState) {
  const contracted = Object.values(state.players).filter((p) => !p.isRetired && p.contract.teamId !== null);
  const ovrs = contracted.map(getPlayerOverall);
  const avgOvr = ovrs.reduce((s, v) => s + v, 0) / Math.max(1, ovrs.length);
  const ovr85Plus = ovrs.filter((v) => v >= 85).length;

  let attrTotal = 0;
  let attr95Plus = 0;
  for (const p of contracted) {
    const vals = [
      p.batting.vsPace,
      p.batting.vsSpin,
      p.batting.power,
      p.batting.timing,
      p.batting.running,
      p.batting.temperament,
      p.bowling.speed,
      p.bowling.swing,
      p.bowling.seam,
      p.bowling.spin,
      p.bowling.accuracy,
      p.bowling.variations,
      p.bowling.deathSkill,
      p.fielding.catching,
      p.fielding.ground,
      p.fielding.throwing,
      p.fielding.wicketkeeping,
      p.mental.composure,
      p.mental.bigMatch,
      p.mental.leadership,
      p.mental.consistency,
      p.physical.stamina,
    ];
    attrTotal += vals.length;
    attr95Plus += vals.filter((v) => v >= 95).length;
  }

  const avgAge = contracted.reduce((s, p) => s + p.age, 0) / Math.max(1, contracted.length);
  const cashes = Object.values(state.teams).map((t) => t.finances.clubBalanceCr);
  const minCash = Math.min(...cashes);
  const maxCash = Math.max(...cashes);

  return {
    avgOvr,
    ovr85Plus,
    pct95Plus: (attr95Plus / Math.max(1, attrTotal)) * 100,
    avgAge,
    minCash,
    maxCash,
  };
}

const SEEDS = [42, 101, 202, 303, 404];
const SEASONS = 10;

let allPassed = true;

for (const seed of SEEDS) {
  const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed });
  const rng = new SeededRNG(state.rngState);
  fastForwardAuction(state, rng);
  state.rngState = rng.getState();

  const startSnap = measureSnapshot(state);
  const miniLotsSold: number[] = [];
  const champions = new Set<string>();

  for (let s = 1; s <= SEASONS; s++) {
    const curSeason = state.clock.seasonNumber;
    let safety = 0;
    while (state.clock.seasonNumber === curSeason && safety < 420) {
      safety++;
      if (state.auction.isActive) {
        const arng = new SeededRNG(state.rngState);
        fastForwardAuction(state, arng);
        state.rngState = arng.getState();
        if (state.auction.type === 'MINI') {
          miniLotsSold.push(state.auction.soldLog.length);
        }
      }
      advanceSingleDay(state, true);
    }
    const lastHist = state.history[state.history.length - 1];
    if (lastHist) champions.add(lastHist.championTeamId);
  }

  const endSnap = measureSnapshot(state);
  const avgMiniSold = miniLotsSold.length > 0 ? miniLotsSold.reduce((a, b) => a + b, 0) / miniLotsSold.length : 0;
  const ovrDrift = endSnap.avgOvr - startSnap.avgOvr;

  const pass =
    Math.abs(ovrDrift) <= 3 &&
    endSnap.ovr85Plus >= 3 &&
    endSnap.ovr85Plus <= 20 &&
    endSnap.pct95Plus < 1.0 &&
    endSnap.avgAge >= 25 &&
    endSnap.avgAge <= 28.5 &&
    endSnap.minCash >= 30 &&
    endSnap.maxCash <= 200 &&
    avgMiniSold >= 40 &&
    champions.size >= 3;

  if (!pass) allPassed = false;

  console.log(
    `[Seed ${seed}] ${pass ? 'PASS' : 'FAIL'} | OVR ${startSnap.avgOvr.toFixed(1)}->${endSnap.avgOvr.toFixed(1)} (drift ${ovrDrift >= 0 ? '+' : ''}${ovrDrift.toFixed(2)}) | 85+: ${endSnap.ovr85Plus} | 95+: ${endSnap.pct95Plus.toFixed(2)}% | Age: ${endSnap.avgAge.toFixed(1)} | Cash: ${endSnap.minCash.toFixed(1)}..${endSnap.maxCash.toFixed(1)} Cr | MiniSold: ${avgMiniSold.toFixed(1)} | Champs: ${champions.size}`
  );
}

if (!allPassed) {
  process.exitCode = 1;
}
