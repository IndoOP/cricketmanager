import {it,expect} from 'vitest'
import {createNewGame} from '../engine/seasonEngine'
import {needs} from '../engine/club'
import {context} from '../engine/intelligence'
import {autoPickPlayingXI} from '../data/dbLoader'

const s=createNewGame({userTeamId:'team_mi',seed:123,careerMode:'LEGACY'})
const players=Object.values(s.players)
const named=(name:string)=>players.find(p=>p.name===name)!

it('uses both opening slots independently of keeping and bowling duties',()=>{
 const keeper=named('Sanju Samson'), all=named('Shane Watson')
 expect(needs([keeper,all]).openers).toBe(0)
 expect(keeper.role).toBe('WICKETKEEPER')
 expect(all.role).toBe('ALL_ROUNDER_PACE')
 for(const p of [keeper,all,named('Jos Buttler'),named('Adam Gilchrist')]){
   expect(context(p).positions[0]).toBeGreaterThanOrEqual(90)
 }
 const squad=[keeper,all,named('Ravindra Jadeja'),named('Rinku Singh'),named('Hardik Pandya'),
   named('Jasprit Bumrah'),named('Yuzvendra Chahal'),named('Mohammed Shami'),named('Arshdeep Singh'),
   named('Kuldeep Yadav'),named('Ravichandran Ashwin')]
 const xi=autoPickPlayingXI({...s.teams.team_mi,squadIds:squad.map(p=>p.id)},s.players)
 expect(xi.playingXIIds.slice(0,2).sort()).toEqual([keeper.id,all.id].sort())
 expect(xi.wicketkeeperId).toBe(keeper.id)
})

it('rates every slot and keeps the lower order comfortable at the tail',()=>{
 for(const p of players){
   const a=context(p).positions
   expect(a.length).toBe(11)
   expect(a[0]).toBe(a[1])
   expect(a.every(x=>Number.isInteger(x)&&x>=0&&x<=100)).toBe(true)
   if(p.role.endsWith('BOWLER'))expect(Math.min(a[9],a[10])).toBeGreaterThanOrEqual(90)
 }
 for(const name of ['Hardik Pandya','Jitesh Sharma','Rashid Khan','Ravindra Jadeja','Jasprit Bumrah']){
   expect(Math.min(...context(named(name)).positions.slice(9))).toBeGreaterThanOrEqual(78)
 }
})
