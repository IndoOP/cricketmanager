import {it,expect} from 'vitest'
import {createInitialDatabase,autoPickPlayingXI} from '../src/data/dbLoader'
import {computeBowlNorm,computeProbs,type BallEnv} from '../src/engine/ballModel'
import {generateConditions,liveConditions} from '../src/engine/conditions'
import {SeededRNG} from '../src/engine/rng'
import {simulateMatch} from '../src/engine/matchEngine'
import {getPlayerOverall,isBowlerOption,validateXI} from '../src/engine/playerUtils'
import {coverage,balance} from '../src/engine/recruitment'
import {deficit} from '../src/engine/club'
import type {Player,Team} from '../src/engine/types'

const db=createInitialDatabase(new SeededRNG(78),'team_mi')
const players=Object.values(db.players), venues=Object.values(db.venues)
const venue=venues[0]
const game=generateConditions(venue,new SeededRNG(17))
const pace=players.find(p=>p.role==='PACE_BOWLER')!
const spin=players.find(p=>p.role==='SPIN_BOWLER'&&p.bowling.variations<80)!
const opener=players.find(p=>p.role==='OPENER')!
const base:BallEnv={striker:opener,nonStriker:players[1],bowler:pace,keeper:players[3],
 fielders:players.slice(3,14),venue,cond:liveConditions(game,1,1),position:1,over:1,totalOvers:20,legalBalls:6,
 wickets:0,totalRuns:10,ballsSinceLastWicket:12,strikerBalls:4,strikerRuns:6,strikerDotStreak:0,
 bowlerBalls:0,freeHit:false,approach:'BALANCED',field:'BALANCED',expectedRpo:9,isSuperOver:false,
 bowlNorm:computeBowlNorm(db.players),captainLeadership:65,batReviewsLeft:2,fieldReviewsLeft:2}
function paired(label:string,left:Partial<BallEnv>,right:Partial<BallEnv>,metric:'runs'|'wickets',direction:number){
 const n=3000
 const sample=(env:Partial<BallEnv>,i:number)=>{
   const p=computeProbs({...base,...env},new SeededRNG(i))
   if(!p.weights.every(v=>v>=0&&v<=1)||Math.abs(p.weights.reduce((a,b)=>a+b)-1)>1e-9)throw Error('Invalid distribution')
   return metric==='wickets'?100*p.wicketChance:6*p.weights.reduce((v,w,k)=>v+w*[0,1,2,3,4,6,1,1,1,1,0][k],0)
 }
 let x=0,y=0,ss=0
 for(let i=0;i<n;i++){
   const a=sample(left,i+1001),b=sample(right,i+1001)
   x+=a;y+=b;ss+=(a-b)**2
 }
 const diff=(x-y)/n,se=Math.sqrt(Math.max(0,ss/n-diff**2)/(n-1))
 console.log(label,metric,(x/n).toFixed(3),(y/n).toFixed(3),'difference',diff.toFixed(3),'+/-',(1.96*se).toFixed(3))
 expect(direction*diff).toBeGreaterThan(1.96*se)
}
it('pairs 3000 identical delivery seeds per comparison',()=>{
 const specialist={...opener,name:'Comparison batter'}
 const finisher:Player={...specialist,role:'FINISHER'}
 paired('Opening: opener / finisher',{striker:specialist},{striker:finisher},'wickets',-1)
 paired('Spin: powerplay / middle',{bowler:spin},{bowler:spin,over:10,cond:liveConditions(game,1,10)},'runs',1)
 const surface=(dryness:number,pace:number)=>liveConditions({...game,pitch:{...game.pitch,dryness,pace}},1,10)
 paired('Spin: flat / turning',{bowler:spin,over:10,cond:surface(.25,.85)},{bowler:spin,over:10,cond:surface(.95,.4)},'wickets',-1)
 const death=(deathSkill:number):Partial<BallEnv>=>({bowler:{...pace,bowling:{...pace.bowling,deathSkill}},bowlerPlan:'YORKERS',over:18,cond:liveConditions(game,1,18)})
 paired('Death: specialist / conventional',death(94),death(55),'runs',-1)
 const facing=(vsSpin:number)=>({bowler:spin,striker:{...opener,batting:{...opener.batting,vsSpin}}})
 paired('Spin handling: strong / weak',facing(88),facing(48),'runs',1)
})

// Equal pool and budget. Both selectors must field a legal XI and respect overseas slots.
function draft(pool:Player[],balanced:boolean){
 const roster:Player[]=[]
 let cash=120
 const prices=new Map(pool.map(p=>[p.id,Math.max(p.basePriceCr,Math.min(15,Math.exp((getPlayerOverall(p)-62)/8)))]))
 while(roster.length<18){
   const n=roster.length, gaps=balance(roster)
   const cap=roster.filter(p=>p.isOverseas).length>=8
   const keeper=!roster.some(p=>p.role==='WICKETKEEPER')
   const options=roster.filter(isBowlerOption).length
   const candidates=pool.filter(p=>!roster.includes(p)&&(!cap||!p.isOverseas)&&prices.get(p.id)!<=cash-(17-n)*.5&&
     (18-n>Number(keeper)+Math.max(0,5-options)||(keeper?p.role==='WICKETKEEPER':isBowlerOption(p))))
   if(!candidates.length)return []
   const score=(p:Player)=>getPlayerOverall(p)+(balanced?Math.min(12,coverage(p).filter(k=>gaps[k]>0&&k!=='Depth'&&k!=='Domestic').length*3):0)
   const pick=candidates.map(p=>({p,score:score(p)})).sort((a,b)=>b.score-a.score)[0].p
   roster.push(pick)
   cash-=prices.get(pick.id)!
 }
 return roster
}
it('compares equal-budget role-aware and overall-only shortlists over 2000 fixtures',()=>{
 const rng=new SeededRNG(917),teams=Object.values(db.teams)
 const runs=Number(process.env.IPL_MATCHES??2000)
 if(!Number.isInteger(runs)||runs<100||runs%2)throw Error('Set IPL_MATCHES to an even integer of at least 100')
 const original=new Map(players.map(p=>[p.id,p.contract.teamId]))
 const wins=[0,0],gaps=[0,0],hist=Array(11).fill(0)
 let n=0, drafts=0, tries=0,first=0,second=0,contrast=0,ss=0
 const elapsed=performance.now()
 while(n<runs&&tries++<runs){
   const opponent=teams[tries%teams.length],home=teams[(tries+3)%teams.length]
   const pool=rng.shuffle(players.filter(p=>p.contract.teamId!==opponent.id&&!p.injury&&!p.isRetired&&!p.absence)).slice(0,80)
   const lists=[draft(pool,true),draft(pool,false)]
   if(lists.some(a=>a.length!==18))continue
   const clubs=lists.map(a=>{
     const t:Team={...structuredClone(home),isUserControlled:false,squadIds:a.map(p=>p.id)}
     return Object.assign(t,autoPickPlayingXI(t,db.players))
   })
   if(clubs.some(t=>validateXI(t,db.players,t.playingXIIds).length))continue
   drafts++
   const delta=deficit(lists[1])-deficit(lists[0])
   contrast+=delta;ss+=delta*delta
   const seed=rng.int(1,100000000), venue=venues[drafts%venues.length]
   for(let j=0;j<2;j++){
     const t=clubs[j], away={...structuredClone(opponent),isUserControlled:false}
     for(const id of t.squadIds)db.players[id].contract.teamId=t.id
     const match=simulateMatch({matchId:'paired'+n,seasonNumber:1,stage:'QUALIFIER_1',homeTeam:t,awayTeam:away,players:db.players,venue,rng:new SeededRNG(seed)})
     for(const id of t.squadIds)db.players[id].contract.teamId=original.get(id)!
     wins[j]+=Number(match.winnerId===t.id)
     gaps[j]+=deficit(lists[j])
     first+=match.innings1.totalRuns;second+=match.innings2.totalRuns
     for(const inn of [match.innings1,match.innings2])hist[inn.wickets]++
     n++
   }

 }
 const mean=contrast/drafts,se=Math.sqrt(Math.max(0,ss/drafts-mean**2)/(drafts-1))
 console.log('Draft pairs',drafts,'role-aware / overall wins',wins,'average unmet needs',gaps.map(v=>v/drafts),'difference',mean,'+/-',1.96*se)
 console.log('First and second innings',first/n,second/n,'wickets 0 to 10',hist,'ms/match including draft',(performance.now()-elapsed)/n)
 expect(n).toBe(runs)
 expect(mean).toBeGreaterThan(1.96*se)
},300000)
