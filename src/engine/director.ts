import type {GameState,ManagerYear,Team,Player,MatchResult} from './types'
import {getPlayerOverall} from './playerUtils'
import {context} from './intelligence'
import {identity} from './individuality'
import {bulletin} from './career'

const limit=(x:number)=>Math.max(1,Math.min(99,Math.round(x)))
export function manager(s:GameState){
  return s.manager??={expires:s.clock.seasonNumber+1,since:s.clock.seasonNumber,appointments:1,years:[],dismissals:0}
}
export function currentYear(s:GameState):ManagerYear{
  const m=manager(s),club=s.userTeamId,season=s.clock.seasonNumber
  const last=m.years.at(-1)
  if(last?.club===club&&last.season===season)return last
  const row={club,season,won:0,lost:0,games:0,tactics:{},target:s.teams[club].board.target}
  m.years.push(row)
  return row
}
export function objectives(s:GameState){
  const teams=Object.values(s.teams)
  const strength=(t:Team)=>{
    const best=t.squadIds.map(id=>s.players[id]).filter(Boolean).map(getPlayerOverall).sort((a,b)=>b-a).slice(0,14)
    return best.reduce((v,x)=>v+x,0)/Math.max(1,best.length)+
      Math.min(3,t.finances.clubBalanceCr/50)+t.facilities.trainingGround*.4
  }
  const order=teams.map(team=>({team,score:strength(team)})).sort((a,b)=>b.score-a.score)
  order.forEach(({team},i)=>{
    team.board.target=i<2?'WIN_TITLE':i<5?'MAKE_PLAYOFFS':i<8?'MID_TABLE':'DEVELOP_YOUTH'
  })
}
export function renew(s:GameState){
  const m=manager(s)
  if(s.sacked||!m.renewal)return false
  m.expires=m.renewal
  delete m.renewal
  s.jobOffers=[]
  bulletin(s,'Manager signs extension',s.teams[s.userTeamId].name+' through season '+m.expires+'.')
  return true
}
export function acceptJob(s:GameState,id:string){
  const next=s.teams[id]
  if(!next||id===s.userTeamId||!s.jobOffers?.some(o=>o.teamId===id)||s.offSeason||
    (s.liveMatch&&!s.liveMatch.finishedResult)||(s.auction.isActive&&s.auction.phase!=='RETENTION'))return false
  const old=s.teams[s.userTeamId],m=manager(s)
  old.isUserControlled=false
  delete old.bidLimits
  old.board.ultimatum=null
  old.board.confidence=Math.max(old.board.confidence,48)
  next.isUserControlled=true
  next.board.ultimatum=null
  next.board.missedTargetsStreak=0
  next.board.confidence=Math.max(55,next.board.confidence)
  s.userTeamId=id
  s.saveName=next.shortName+' Career'
  s.sacked=false
  s.jobOffers=[]
  delete m.renewal
  m.appointments++
  m.since=s.clock.seasonNumber
  m.expires=m.since+1
  s.liveMatch=null
  for(const msg of s.inbox){
    if(msg.jobOfferTeamIds)delete msg.jobOfferTeamIds
    if(msg.pressOptions&&!msg.selectedPressOptionId)delete msg.pressOptions
    if(msg.conversationPlayerId)delete msg.conversationOptions
    msg.actionRequired=false
  }
  bulletin(s,next.name+' appoint a new manager','The move from '+old.name+' is confirmed. Target: '+next.board.target.replaceAll('_',' ').toLowerCase()+'.')
  return true
}
export function endReview(s:GameState,position:number,champion:string){
  const m=manager(s),r=currentYear(s),t=s.teams[s.userTeamId]
  r.position=position
  r.title=champion===t.id&&r.games>0&&!s.sacked
  if(s.sacked||m.expires>s.clock.seasonNumber)return
  if(t.board.confidence>=40||r.title){
    m.renewal=s.clock.seasonNumber+(t.board.confidence>=70?3:2)
    bulletin(s,'Extension offered',t.name+' offer a deal through S'+m.renewal+'. Review it at the manager desk.')
  }else{
    m.expires=s.clock.seasonNumber+1
    bulletin(s,'One-year review period',t.name+' will review your contract again after next season.')
  }
}
export function leadership(p:Player){
  const m=context(p).mind
  return limit(.45*m.leadership+.25*m.tactical+.2*p.mental.composure+.1*p.morale)
}
export function talk(s:GameState,p:Player){
  const r=p.room, stamp=s.clock.seasonNumber*1000+s.clock.day
  if(!r||r.club!==s.userTeamId||p.contract.teamId!==r.club||stamp-(r.lastTalk??-1000)<14)return false
  r.lastTalk=stamp
  r.trust=limit(r.trust+6)
  p.morale=limit(p.morale+2)
  return true
}
export function dressingRoom(s:GameState,result:MatchResult,played:Set<string>){
  if(result.abandoned)return
  const slots=new Map<string,number>()
  for(const innings of [1,2]){
    let n=0
    for(const e of result.balls)if(e.innings===innings)
      for(const id of [e.batterId,e.nonStrikerId])if(!slots.has(id))slots.set(id,++n)
  }
  for(const id of [result.homeTeamId,result.awayTeamId]){
    const t=s.teams[id],captain=s.players[t.captainId??'']
    const won=result.winnerId===id
    const group=t.squadIds.map(pid=>s.players[pid]).filter(p=>p&&!p.absence&&!p.injury)
    for(const p of group){
      if(p.room?.club!==id)p.room={club:id,opportunity:65,role:70,trust:60,benched:0,misused:0}
      const r=p.room,playing=played.has(p.id),slot=slots.get(p.id)
      const illPlaced=slot&&context(p).positions[slot-1]<60
      const personality=identity(p).personality
      const impatient=personality==='Ambitious'||p.playingTimePromise==='STARTER'||context(p).mind.ambition>=84
      const friend=p.friendId&&played.has(p.friendId)
      const mentoring=s.players[p.grooming?.mentorId??'']?.contract.teamId===id
      r.benched=playing?0:r.benched+1
      if(slot)r.misused=illPlaced?r.misused+1:Math.max(0,r.misused-1)
      r.opportunity=limit(r.opportunity+(playing?4:impatient?-6:-3))
      if(slot)r.role=limit(r.role+(illPlaced?-7:3))
      const concern=r.misused>=3?'Repeatedly batting outside his preferred role':r.benched>=(impatient?4:7)?'Wants more time in the XI':undefined
      if(concern&&concern!==r.concern&&id===s.userTeamId&&!s.manager?.quiet)
        bulletin(s,p.name+' requests a meeting',concern+'. Open the player profile to discuss selection.')
      r.concern=concern
      r.trust=limit(r.trust+(concern?-2:playing&&won?1:0)+(mentoring&&r.trust<70?1:0))
      const support=Number(!!friend)+Number(mentoring)+Number(!!captain&&leadership(captain)>=78)
      const mood=(r.opportunity+r.role+r.trust)/3+support*2+(won?4:-3)
      p.happiness=limit(p.happiness+Math.max(-2,Math.min(2,(mood-p.happiness)*.12)))
      p.morale=limit(p.morale+(concern&&personality!=='Loyal'?-1:mentoring&&p.morale<55?1:0))
    }
    if(group.length){
      const chemistry=group.reduce((v,p)=>v+p.happiness+(p.friendId&&played.has(p.friendId)?4:0),0)/group.length
      t.dressingRoomCohesion=limit(t.dressingRoomCohesion*.85+chemistry*.15)
    }
    if(id!==s.userTeamId||s.sacked)continue
    const row=currentYear(s)
    row.games++
    row.won+=Number(won)
    row.lost+=Number(!won&&!!result.winnerId)
    bulletin(s,result.report?.headline??t.shortName+' match report',
      result.marginText+' · '+s.teams[result.innings1.battingTeamId].shortName+' '+result.innings1.totalRuns+'/'+result.innings1.wickets+
      ' vs '+s.teams[result.innings2.battingTeamId].shortName+' '+result.innings2.totalRuns+'/'+result.innings2.wickets+
      '. Fan confidence '+Math.round(t.board.fanMood)+'%.')
  }
}
