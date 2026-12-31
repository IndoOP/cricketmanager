import type {GameState,Player,Team,MatchResult,BowlingAssignment} from './types'
import {getPlayerOverall,isBowlerOption} from './playerUtils'
import {signature} from './individuality'
import {addModifier} from './ratingLayers'

export const phases:BowlingAssignment[]=['Powerplay','Middle','Death']
export function inRole(role:Player['role'],slot:number){
  return role==='OPENER'?slot<=2:role==='TOP_ORDER'?slot===3:
    role==='MIDDLE_ORDER'?slot===4||slot===5:role==='FINISHER'?slot>=6&&slot<=8:false
}

// Both a training block and three competitive appearances are needed.
export function progress(weeks=0,games=0){
  return Math.min(1,weeks/6)*.55+Math.min(1,games/3)*.45
}
export function recordPractice(s:GameState,m:MatchResult){
  const faced=new Map<string,number>(), spells=new Map<string,number>()
  for(const inn of [m.innings1,m.innings2]){
    for(const e of m.balls){
      if(e.innings!==(inn===m.innings1?1:2))continue
      for(const id of [e.batterId,e.nonStrikerId])if(!faced.has(id))faced.set(id,faced.size+1)
      const b=s.players[e.bowlerId]
      const phase=e.over<Math.ceil((inn.scheduledOvers??20)*.3)?0:e.over>=Math.floor((inn.scheduledOvers??20)*.75)?2:1
      if(b?.pathway?.bowlingGoal===phases[phase]&&e.extraType!=='WIDE'&&e.extraType!=='NO_BALL')
        spells.set(b.id,(spells.get(b.id)??0)+1)
    }
    for(const [id,slot] of faced){
      const p=s.players[id]
      if(p?.development?.goal&&inRole(p.development.goal,slot)){
        const d=p.pathway??={}
        d.battingGames=(d.battingGames??0)+1
      }
    }
    faced.clear()
  }
  for(const [id,balls] of spells)if(balls>=6){
    const d=s.players[id].pathway!
    d.bowlingGames=(d.bowlingGames??0)+1
  }
}
export function trainingWeek(p:Player,t:Team){
  const d=p.development, path=p.pathway
  if(p.injury||p.absence||t.trainingPlans[p.id]?.focus==='REST')return
  const rate=(role:'BATTING_COACH'|'BOWLING_COACH')=>{
    const coach=t.staff.find(x=>x.role===role)?.rating??60
    return Math.max(.6,Math.min(1.3,(coach+p.hidden.professionalism+p.mental.consistency)/195))
  }
  if(d?.goal){
    d.weeks=Math.min(6,(d.weeks??0)+rate('BATTING_COACH'))
    if(progress(d.weeks,path?.battingGames)>=1){
      d.preferred??=p.role
      p.role=d.goal
      if(p.role==='FINISHER')p.archetype='FINISHER'
      else if(p.archetype==='FINISHER')p.archetype='BALANCED'
      delete d.goal
      delete d.weeks
      if(path)delete path.battingGames
      return p.role.replaceAll('_',' ')
    }
  }
  if(path?.bowlingGoal&&isBowlerOption(p)){
    path.bowlingWeeks=Math.min(6,(path.bowlingWeeks??0)+rate('BOWLING_COACH'))
    if(progress(path.bowlingWeeks,path.bowlingGames)>=1){
      const phase=path.bowlingGoal
      ;(path.trained??={})[phase]=true
      if(getPlayerOverall(p)<p.hidden.potential)
        addModifier(p,phase==='Death'?'bowling.deathSkill':phase==='Powerplay'?'bowling.accuracy':'bowling.variations',1)
      delete path.bowlingGoal
      delete path.bowlingGames
      delete path.bowlingWeeks
      return phase+' bowling'
    }
  }
}

export function developmentFactor(p:Player){
  const curve=p.pathway?.curve
  const timing=curve==='Late'?(p.age<23?.65:1.42):curve==='Early'?(p.age<=22?1.34:.84):curve==='Plateau'?.5:1
  const resolve=(p.mental.consistency+p.mental.bigMatch)/2
  const adaptability=(p.mental.composure+Math.min(p.batting.vsSpin,p.batting.vsPace)+p.bowling.variations)/3
  const attitude=(p.hidden.professionalism+resolve+adaptability)/3
  return timing*Math.max(.72,Math.min(1.18,1+(attitude-65)/140))*(p.injury?.severity==='SEVERE'?.35:p.injury? .65:1)
}
export function graduate(p:Player){
  const path=p.pathway??={}
  const clubs=['Mumbai','Delhi','Karnataka','Bengal','Punjab','Kerala','Gujarat','Tamil Nadu']
  const n=signature(p)
  path.domesticTeam=p.isOverseas?p.nationality+' Regional XI '+(n%6+1):clubs[n%clubs.length]
  path.curve=p.hidden.developmentRate>82?'Early':p.hidden.developmentRate<48?'Plateau':n%4===0?'Late':'Steady'
  p.age=Math.min(22,p.age)
}
export function retireToStaff(s:GameState,p:Player){
  if(p.careerStats.matches<15||p.mental.leadership<55)return
  const rating=Math.min(94,Math.round((p.mental.leadership+p.hidden.professionalism+p.mental.consistency)/3))
  const job=signature(p)%3===0?'SCOUT':isBowlerOption(p)?'BOWLING_COACH':'BATTING_COACH'
  const pool=s.alumni??=[]
  pool.unshift({id:p.id,job,rating,season:s.clock.seasonNumber})
  s.alumni=pool.filter(x=>x.hiredBy||x.season>=s.clock.seasonNumber-2)
}
export function hireAlumnus(s:GameState,id:string){
  const entry=s.alumni?.find(a=>a.id===id),p=s.players[id],t=s.teams[s.userTeamId]
  if(!entry||entry.hiredBy||!p?.isRetired||t.finances.clubBalanceCr<2)return false
  const {rating,job}=entry
  if(job==='SCOUT'){
    const scout=[...t.scouts].sort((a,b)=>a.judgingAbility-b.judgingAbility)[0]
    if(!scout)return false
    Object.assign(scout,{name:p.name,judgingAbility:rating,judgingPotential:Math.round((rating+p.mental.composure)/2),region:p.isOverseas?'OVERSEAS':scout.region==='OVERSEAS'?'INDIA_WEST':scout.region})
  }else{
    const coach=t.staff.find(x=>x.role===job)
    if(!coach)return false
    Object.assign(coach,{name:p.name,rating,specialty:p.role,lastUpgradedSeason:s.clock.seasonNumber})
  }
  entry.hiredBy=t.id
  t.finances.clubBalanceCr-=2
  return true
}
