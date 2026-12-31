import type {GameState} from '../../engine/types'
import {manager,renew} from '../../engine/director'
import {balance} from '../../engine/recruitment'
import {getPlayerOverall} from '../../engine/playerUtils'
import {manage} from './ManagerPanels'
import {useGameStore} from '../../state/gameStore'

const targets={WIN_TITLE:'Win the title',MAKE_PLAYOFFS:'Reach playoffs',MID_TABLE:'Finish in the top six',DEVELOP_YOUTH:'Give an under-24 player six matches'}
export function CareerDesk({s}:{s:GameState}){
 const join=useGameStore(x=>x.switchUserClub)
 const m=s.manager,t=s.teams[s.userTeamId]
 if(!m)return null
 const {confidence,fanMood,target,ultimatum}=t.board
 const open=!!(s.sacked||s.jobOffers?.length||m.renewal)
 return <details className="ops" open={open||undefined}>
  <summary>Manager career · {s.sacked?'Dismissed':ultimatum?'Under review':confidence<35?'At risk':confidence>=70?'Secure':'Stable'} · {targets[target]}</summary>
  <div className="ops-grid">
   <div>Board<b>{Math.round(confidence)}%</b></div>
   <div>Fans<b>{Math.round(fanMood)}%</b></div>
   <div>Reputation<b>{Math.round(s.managerReputation??50)}</b></div>
   <div>Contract<b>{s.sacked?'Ended':'Through S'+m.expires}</b></div>
   <div>Appointments<b>{m.appointments}</b></div>
   <div>Dismissals<b>{m.dismissals}</b></div>
  </div>
  {ultimatum&&<p>Win {ultimatum.winsNeeded-ultimatum.winsSoFar} of the next {ultimatum.matchesLeft} matches to keep your job.</p>}
  {!s.sacked&&<p>Secondary targets · Play an uncapped player in eight games, stay inside the purse and finish with ₹20 Cr in the club account.</p>}
  {s.offSeason&&open&&<p>Complete the current off-season before changing clubs.</p>}
  {m.renewal&&<button onClick={()=>manage(g=>renew(g))}>Stay through S{m.renewal} · decline other offers</button>}
  {s.jobOffers?.map(o=><button key={o.teamId} disabled={!!s.offSeason||!!s.liveMatch||(s.auction.isActive&&s.auction.phase!=='RETENTION')} onClick={()=>join(o.teamId)}>
    Join {s.teams[o.teamId].shortName} · {targets[s.teams[o.teamId].board.target]}</button>)}
  {!s.sacked&&open&&<p>Starting the league keeps you here and closes rival offers.</p>}
  {m.years.slice().reverse().map((y,i)=><div className="ops-data" key={i}>
    <b>S{y.season} · {s.teams[y.club].shortName} {y.title?'· Champions':''}</b>
    <span>{y.games} games · {y.won} wins · {y.lost} losses {y.position?'· #'+y.position:''}</span>
    <p>{targets[y.target]}</p>
  </div>)}
  <p>{s.achievements.length} achievements · {s.achievements.join(' / ').replaceAll('_',' ')}</p>
  <button aria-pressed={!!m.quiet} onClick={()=>manage(g=>{manager(g).quiet=!manager(g).quiet})}>{m.quiet?'Show coaching tips':'Mute coaching tips'}</button>
 </details>
}

export function ManagementReport({s}:{s:GameState}){
 const t=s.teams[s.userTeamId], team=t.squadIds.map(id=>s.players[id]).filter(Boolean)
 const signed=new Map(s.marketHistory?.find(m=>m.year===s.clock.seasonNumber)?.sales.filter(row=>row[1]===t.id).map(row=>[row[0],row[2]]))
 const gaps=Object.entries(balance(team)).filter(([,n])=>n>0)
 const year=s.manager?.years.slice().reverse().find(y=>y.season===s.clock.seasonNumber&&y.club===t.id)
 const value=team.map(p=>{
   const stats=p.seasonStats, cost=signed.get(p.id)??p.contract.salaryCr
   const contribution=stats.runs+20*stats.wickets
   const previous=p.seasonHistory?.at(-1)?.ovrAtEnd
   return {p,cost,contribution,growth:previous===undefined?null:getPlayerOverall(p)-previous}
 }).sort((x,y)=>y.contribution/Math.max(.01,y.cost)-x.contribution/Math.max(.01,x.cost))
 return <details className="ops">
   <summary>Management analytics · squad return and tactical results</summary>
   <h3>Squad shortfalls</h3>
   <p>{gaps.map(([role,n])=>(role==='SpinOrSeam'?'Middle overs':role)+' × '+n).join(' / ')||'All targets covered'}</p>
   <h3>Tactics this season</h3>
   <p>Actual minus expected batting runs, or expected minus actual runs conceded. Positive values favour your side. Situations vary, so these comparisons cannot establish cause.</p>
   {!year&&<p>Play a match to track your decisions.</p>}
   {Object.entries(year?.tactics??{}).map(([key,[balls,runs,outs,,,xr]])=><div className="ops-data" key={key}>
    <b>{key.replaceAll('_',' ')}</b><span>{balls} balls · {runs} runs · {outs} wickets</span>
    <strong>{((runs-xr)*(key.startsWith('Bat')?1:-1)).toFixed(1)} runs vs expectation {balls<30?'· small sample':''}</strong>
   </div>)}
   <h3>Value for money</h3>
   <p>One point per run and 20 per wicket. Cost uses this year’s auction price or annual salary. Season totals include earlier clubs. Growth compares overall with last season’s close.</p>
   {value.map(({p,cost,contribution,growth})=><div key={p.id} className="ops-data">
    <b>{p.name} · {p.seasonStats.matches} matches</b>
    <p>{signed.has(p.id)?'Auction':'Contract'} ₹{cost.toFixed(2)} Cr · {cost?(contribution/cost).toFixed(1):'—'} pts/Cr · {contribution?(cost*100/contribution).toFixed(2):'—'} lakh/pt</p>
    <strong>Growth {growth===null?'—':growth>0?'+'+growth:growth}</strong>
   </div>)}
 </details>
}
