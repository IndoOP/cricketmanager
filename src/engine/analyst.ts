import type {Player,Team} from './types'
import {context,matchup} from './intelligence'
import {isBowlerOption,getBattingRating} from './playerUtils'
export function recommendations(team:Team, pool:Player[], opponent:Player, batting:boolean, over:number, slot:number, wet=false,turn=50){
 const coach=team.staff.find(s=>s.role===(batting?'BATTING_COACH':'BOWLING_COACH'))
 const quality=((team.staff.find(s=>s.role==='ANALYST')?.rating??40)+(coach?.rating??45))/200
 const phase=over<6?0:over<15?1:2
 return pool.filter(p=>p&&(batting||isBowlerOption(p))).map(p=>{
   const c=context(p)
   const duel=batting?matchup(p,opponent):matchup(opponent,p)
   const fit=batting?(c.positions[slot-1]??55):c.phases[phase]
   const edge=(batting?1:-1)*duel.edge
   const conditions=!batting&&c.spin?(turn-50)*.2-(wet?12:0):0
   const reserve=!batting&&phase!==2&&c.phases[2]>80&&c.phases[2]>fit
   const score=fit*.55+(batting?getBattingRating(p)*.45:fit*.45)+quality*(edge*.75+conditions-(reserve?12:0))
   return {p,score,fit,reserve,duel}
 }).sort((a,b)=>b.score-a.score)
}
