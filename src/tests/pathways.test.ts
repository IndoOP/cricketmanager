import {expect,it} from 'vitest'
import {createNewGame} from '../engine/seasonEngine'
import {generateYouthIntake} from '../engine/scoutingEngine'
import {SeededRNG} from '../engine/rng'
import {context} from '../engine/intelligence'
import {recordPractice,trainingWeek,retireToStaff,hireAlumnus,developmentFactor} from '../engine/pathways'
import type {MatchResult} from '../engine/types'

const s=createNewGame({userTeamId:'team_mi',seed:42,startAtLeague:true})
const team=s.teams.team_mi
it('requires competitive overs and practice before death retraining completes',()=>{
 const p=team.squadIds.map(id=>s.players[id]).find(p=>p.bowlingStyle!=='NONE')!
 const before=context(p).phases[2]
 p.pathway={bowlingGoal:'Death'}
 p.injury=null
 delete team.trainingPlans[p.id]
 for(let i=0;i<12;i++)trainingWeek(p,team)
 expect(p.pathway.trained).toBeUndefined()
 expect(context(p).phases[2]).toBeGreaterThan(before)
 const match=(over:number)=>({innings1:{},innings2:{},balls:Array.from({length:6},()=>({innings:1,over,bowlerId:p.id}))}) as unknown as MatchResult
 recordPractice(s,match(9))
 expect(p.pathway.bowlingGames??0).toBe(0)
 for(let i=0;i<3;i++)recordPractice(s,match(17))
 trainingWeek(p,team)
 expect(p.pathway.trained?.Death).toBe(true)
 expect(p.pathway.bowlingGoal).toBeUndefined()
})
it('creates complete prospects with age-dependent curves',()=>{
 const intake=generateYouthIntake(s,new SeededRNG(43))
 expect(intake.every(p=>p.age<=22&&p.pathway?.domesticTeam&&p.pathway.curve)).toBe(true)
 const p=intake[0]
 p.pathway!.curve='Late'
 const young=developmentFactor(p)
 p.age=25
 expect(developmentFactor(p)).toBeGreaterThan(young)
})
it('lets qualifying retirees take a paid staff job only once',()=>{
 const p=s.players[team.squadIds[1]]
 p.isRetired=true
 p.careerStats.matches=50
 p.mental.leadership=90
 retireToStaff(s,p)
 const cash=team.finances.clubBalanceCr=20
 expect(hireAlumnus(s,p.id)).toBe(true)
 expect(hireAlumnus(s,p.id)).toBe(false)
 expect(team.finances.clubBalanceCr).toBe(cash-2)
 expect([...team.staff,...team.scouts].some(x=>x.name===p.name)).toBe(true)
})
