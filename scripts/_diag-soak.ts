import { createNewGame, advanceSingleDay } from '../src/engine/seasonEngine';
import { fastForwardAuction } from '../src/engine/auctionEngine';
import { SeededRNG } from '../src/engine/rng';
import { getPlayerOverall } from '../src/engine/playerUtils';

function snap(label:string, state:any){
  const c=Object.values<any>(state.players).filter(p=>!p.isRetired && p.contract.teamId!==null);
  const ovrs=c.map(getPlayerOverall).sort((a,b)=>b-a);
  console.log(label, `season=${state.clock.seasonNumber} day=${state.clock.day} phase=${state.clock.phase} auction=${state.auction.phase}/${state.auction.type} contracted=${c.length} avg=${(ovrs.reduce((s,v)=>s+v,0)/ovrs.length).toFixed(2)} max=${ovrs[0]} top10=${ovrs.slice(0,10).join(',')} 85+=${ovrs.filter(v=>v>=85).length} 80+=${ovrs.filter(v=>v>=80).length} avgAge=${(c.reduce((s,p)=>s+p.age,0)/c.length).toFixed(2)} cash=${Math.min(...Object.values<any>(state.teams).map(t=>t.finances.clubBalanceCr))}..${Math.max(...Object.values<any>(state.teams).map(t=>t.finances.clubBalanceCr))}`);
}

const state = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: false, seed: 42 });
const rng = new SeededRNG(state.rngState);
fastForwardAuction(state, rng);
state.rngState = rng.getState();
snap('after mega', state);
for (let s = 1; s <= 3; s++) {
  const curSeason = state.clock.seasonNumber;
  console.log(`--- loop s=${s} cur=${curSeason}`);
  let safety = 0;
  while (state.clock.seasonNumber === curSeason && safety < 420) {
    safety++;
    if (state.auction.isActive) {
      const arng = new SeededRNG(state.rngState);
      fastForwardAuction(state, arng);
      state.rngState = arng.getState();
      snap(`  ff auction s${s}`, state);
    }
    advanceSingleDay(state, true);
  }
  console.log(`loop s=${s} safety=${safety}`);
  snap(`end s=${s}`, state);
}
snap('final', state);
console.log('history', state.history.map(h=>`${h.seasonNumber}:${h.championTeamId}`));
