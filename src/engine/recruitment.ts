import type {Team,Player} from './types'
import {getPlayerOverall,isBowlerOption,getBattingRating} from './playerUtils'
import {context} from './intelligence'

export function philosophy(t:Team){
 if(t.aiStrategy==='BALANCED_SQUAD')return t.id==='team_csk'?'Experience':t.id==='team_kkr'?'Retention':'Tactical'
 if(t.id==='team_srh'&&t.aiStrategy==='BOWLING_HEAVY')return 'High risk'
 return t.aiStrategy
}
export function preference(t:Team,p:Player){
 const style=philosophy(t)
 return style==='Experience'&&p.age>=29?5:style==='Retention'&&p.previousTeamId===t.id?9:
   style==='High risk'&&p.archetype==='AGGRESSIVE'?5:style==='YOUTH_FOCUS'&&p.age<=23?4:
   style==='BUY_STARS'&&p.careerStats.matches>=70?3:0
}
export function projection(p:Player){
 return Math.min(99,getPlayerOverall(p)+Math.max(0,28-p.age)*.85+(p.form-50)*.06)
}
export const targets={Openers:2,Stability:2,Middle:3,Finishers:2,Powerplay:2,SpinOrSeam:2,Death:2,Keepers:2,Fielders:5,AllRounders:2,Left:2,Right:2,Domestic:11,Depth:18}
export type Need=keyof typeof targets
export function coverage(p:Player,estimated?:number):Need[]{
 const c=context(p), bat=estimated??getBattingRating(p), bowl=isBowlerOption(p)
 const list:Need[]=[]
 if(bat>=63&&!p.role.endsWith('BOWLER')){
   list.push(p.battingHand==='LHB'?'Left':'Right')
   if(c.positions[0]>=78)list.push('Openers')
   if(c.positions[2]>=75&&(estimated??c.bat.selection)>=67)list.push('Stability')
   if(c.positions[3]>=75)list.push('Middle')
   if(c.positions[5]>=75&&(estimated??c.bat.boundary)>=70)list.push('Finishers')
 }
 if(bowl){
   if((estimated??c.phases[0])>=69)list.push('Powerplay')
   if((estimated??c.phases[1])>=69)list.push('SpinOrSeam')
   if((estimated??c.phases[2])>=72)list.push('Death')
 }
 if(p.role==='WICKETKEEPER')list.push('Keepers')
 if(p.role.startsWith('ALL'))list.push('AllRounders')
 if((estimated??c.field.reflexes)>=72)list.push('Fielders')
 if(!p.isOverseas)list.push('Domestic')
 list.push('Depth')
 return list
}
export function balance(squad:Player[]){
 const gaps={...targets}
 for(const p of squad)for(const key of coverage(p))gaps[key]--
 return gaps
}
