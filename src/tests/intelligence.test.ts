import {it,expect} from 'vitest'
import {createNewGame} from '../engine/seasonEngine'
import {distribution,matchup,profile} from '../engine/intelligence'
import {migrateGameState} from '../state/migrations'
import {SeededRNG} from '../engine/rng'
import {generateConditions,liveConditions} from '../engine/conditions'
import {computeBowlNorm,computeProbs,batterIntent,type BallEnv} from '../engine/ballModel'
import {getKnownRatings} from '../engine/scoutingEngine'
import {balance,philosophy} from '../engine/recruitment'
import {remainingQuota,type LiveInningsState} from '../engine/matchEngine'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {TacticalDesk} from '../ui/components/TacticalDesk'
import {initLiveMatch,selectNextLiveBatter,getAvailableNextBatters} from '../engine/matchEngine'

const state=createNewGame({userTeamId:'team_mi',seed:42,startAtLeague:true})
it('normalizes large weights and discounts small samples',()=>{
 const [a,w]=players
 expect(distribution([1,2,3]).reduce((x,y)=>x+y)).toBeCloseTo(1)
 expect(matchup({...a,duels:{[w.id]:[6,36,0]}},w).history).toBe(0)
 expect(matchup({...a,duels:{[w.id]:[60,130,0]}},w).history).toBeGreaterThan(0)
})
it('orders change risk at the same score',()=>{
 const env={striker:players[0],over:7,totalOvers:20,wickets:2,ballsSinceLastWicket:20,strikerDotStreak:0,strikerBalls:15} as BallEnv
 const risks=(['ANCHOR','ROTATE','BALANCED','AGGRESSIVE','ALL_OUT'] as const).map(approach=>batterIntent({...env,approach}).risk)
 expect(new Set(risks).size).toBe(5)
 expect(risks).toEqual([...risks].sort((a,b)=>a-b))
})
it('keeps potential uncertain and tracks roster coverage',()=>{
 const t=state.teams[state.userTeamId]
 const k=getKnownRatings(state,t.squadIds[0])
 expect(k.potMin).toBeLessThan(k.potMax)
 expect(balance(t.squadIds.map(id=>state.players[id])).Depth).toBe(18-t.squadIds.length)
 expect(new Set(Object.values(state.teams).map(philosophy)).size).toBeGreaterThanOrEqual(7)
})
const players=Object.values(state.players)
it('holds the draw fixed while changing entry position and bowling instructions',()=>{
 const venue=Object.values(state.venues)[0]
 const cond=liveConditions(generateConditions(venue,new SeededRNG(42)),1,0)
 const env:BallEnv={striker:players.find(p=>p.role==='OPENER')!,nonStriker:players[1],
   bowler:players.find(p=>p.role==='PACE_BOWLER')!,keeper:players[3],fielders:players.slice(3,14),venue,cond,
   captainLeadership:60,batReviewsLeft:2,fieldReviewsLeft:2,over:0,totalOvers:20,legalBalls:0,
   wickets:0,totalRuns:0,ballsSinceLastWicket:12,strikerBalls:0,strikerRuns:0,strikerDotStreak:0,
   bowlerBalls:0,freeHit:false,approach:'BALANCED',field:'BALANCED',expectedRpo:9,isSuperOver:false,
   bowlNorm:computeBowlNorm(state.players)}
 const draw=(position:number,aggression:'Attack'|'Contain'='Attack')=>computeProbs({...env,position,orders:{aggression}},new SeededRNG(3))
 const start=draw(1)
 expect(start.weights.every(n=>n>=0&&n<=1)).toBe(true)
 expect(start.weights.reduce((a,b)=>a+b)).toBeCloseTo(1,10)
 expect(draw(9).wicketChance).toBeGreaterThan(start.wicketChance)
 expect(draw(1,'Contain').wicketChance).toBeLessThan(start.wicketChance)
})
it('only two bowlers get a fourth over in a 17-over match',()=>{
 const inn={scheduledOvers:17,bowlerStats:{a:{balls:24},b:{balls:18},c:{balls:18}}} as unknown as LiveInningsState
 expect(remainingQuota(inn,'c')).toBe(6)
 inn.bowlerStats.b.balls=24
 expect(remainingQuota(inn,'c')).toBe(0)
})
it('renders both tactical views and honours a queued promotion',()=>{
 const game=structuredClone(state)
 const live=initLiveMatch({matchId:'desk',seasonNumber:1,stage:'LEAGUE',homeTeam:game.teams.team_mi,
   awayTeam:game.teams.team_csk,players:game.players,venue:Object.values(game.venues)[0],rng:new SeededRNG(103)})
 const inn=live.innings1
 const render=()=>renderToStaticMarkup(createElement(TacticalDesk,{game,live,save:()=>{},skip:()=>{}}))
 game.userTeamId=inn.bowlingTeamId
 expect(render()).toContain('Variations'.toUpperCase())
 game.userTeamId=inn.battingTeamId
 expect(render()).toContain('Next in')
 inn.nextIn=getAvailableNextBatters(live)[3]
 const promoted=inn.nextIn
 live.dismissedBatterId=inn.strikerId
 inn.batterStats[inn.strikerId].isOut=true
 inn.wickets=1
 selectNextLiveBatter(live)
 expect(inn.strikerId).toBe(promoted)
 expect(inn.entrySlots?.[promoted]).toBe(3)
})
it('derives bounded roles for legacy and current players',()=>{
 state.version=6
 expect(migrateGameState(state).version).toBe(8)
 for(const p of players){
   const a=profile(p)
   expect([...a.positions,...a.phases,...Object.values(a.roles)].every(x=>x>=0&&x<=100)).toBe(true)
 }
 const d=profile({...players[0],name:'MS Dhoni',role:'WICKETKEEPER'})
 expect(d.positions[5]).toBeGreaterThan(d.positions[0]+30)
})
