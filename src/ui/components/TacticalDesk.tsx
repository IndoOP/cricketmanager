import type {GameState,MatchApproach} from '../../engine/types'
import {getAvailableNextBatters,remainingQuota,getEligibleLiveBowlers,type LiveMatchState} from '../../engine/matchEngine'
import {recommendations} from '../../engine/analyst'
import {context,matchup} from '../../engine/intelligence'
import type {BowlerPlan} from '../../engine/ballModel'

export function TacticalDesk({game,live,save,skip}:{game:GameState;live:LiveMatchState;save:(m:LiveMatchState)=>void;skip:(mode:string)=>void}){
 const inn=live.currentInnings===1?live.innings1:live.innings2!
 const team=game.teams[game.userTeamId], bat=inn.battingTeamId===team.id
 const db=game.players,a=db[inn.strikerId],w=db[inn.currentBowlerId]
 if(!a||!w)return null
 const duel=matchup(a,w)
 const slot=inn.entrySlots?.[a.id]??inn.batOrderIds.indexOf(a.id)+1
 const poorFit=bat&&context(a).positions[slot-1]<60
 const ids=bat?getAvailableNextBatters(live):live.awaitingBowlerSelection?getEligibleLiveBowlers(live):inn.bowlXIIds.filter(id=>id!==w.id&&inn.bowlerStats[id]&&remainingQuota(inn,id)>0)
 const options=recommendations(team,ids.map(id=>db[id]),bat?w:a,bat,inn.over+Number(!bat&&!live.awaitingBowlerSelection),inn.wickets+(live.awaitingBatterSelection?2:3),inn.dewActive,live.conditions.report.spin)
 const top=options[0],reserve=options.find(o=>o.reserve)
 function update(change:Partial<typeof inn>){
   const next=structuredClone(live)
   Object.assign(next.currentInnings===1?next.innings1:next.innings2!,change)
   save(next)
 }
 function menu(label:string,value:string,choices:string[],change:(v:string)=>void){
   return <label className="flex flex-col gap-1" key={label}>{label}<select className="rounded bg-slate-800 p-2 text-white" value={value} onChange={e=>change(e.target.value)}>{choices.map(x=><option key={x} value={x}>{x==='ANCHOR'?'Defensive':x.replace('_',' ')}</option>)}</select></label>
 }
 return <details className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300">
 <summary className="cursor-pointer font-bold text-emerald-300">Tactics / {a.name} v {w.name} ({w.bowlingStyle}) / {duel.runs} runs off {duel.balls} - {duel.outs} outs {duel.balls<18?'(small sample)':''}</summary>
 <p className="mt-3 font-bold">{inn.totalRuns}/{inn.wickets} · {inn.over}.{inn.ballInOver} overs {inn.targetRuns!==undefined&&' · Need '+Math.max(0,inn.targetRuns-inn.totalRuns)+' from '+(inn.scheduledOvers*6-inn.legalBalls)}</p>
 <p className="my-2">{live.conditions.report.headline} {inn.dewActive?'Wet ball - watch spin control.':''}</p>
 {!game.manager?.quiet&&poorFit&&<p className="mb-2 text-amber-300">{a.name} is outside his preferred role at No. {slot}. Consider rotating strike while he settles.</p>}
 {!game.manager?.quiet&&top&&<p className="mb-3 text-amber-200">{bat?'Promote':'Next over'} {top.p.name} ({bat?top.p.battingHand:top.p.bowlingStyle}) / fit {top.fit}. {top.fit<60?'Outside preferred role.':''} {reserve?'Keep '+reserve.p.name+' for the death.':''} {options.length>1?'Least suited: '+options[options.length-1].p.name:''}</p>}
 <div className="my-3 grid gap-1 sm:grid-cols-2">
 {options.map(({p,duel:d,fit})=>{
   const edge=bat?d.edge:-d.edge
   const tone=edge>5?'text-emerald-300':edge< -5?'text-rose-300':'text-slate-300'
   return <div key={p.id} className="rounded bg-slate-950 p-2">
    <div className="flex justify-between gap-2"><b>{p.name} / {bat?p.battingHand:p.bowlingStyle}</b>
     <span className={tone}>{edge>5?'Favourable':edge< -5?'Risky':'Even'}</span>
    </div>
    <div className="mt-1 text-slate-400">Fit {fit} / {!bat&&remainingQuota(inn,p.id)+' balls left / '}
      {d.runs} runs off {d.balls}, {d.outs} outs {d.balls<18?'(small sample)':''}</div>
   </div>
 })}
 </div>
 <div className="flex flex-wrap gap-2">
 {bat?<>
 {[a,db[inn.nonStrikerId]].map(p=>menu(p.name,live.batterIntents?.[p.id]??'Auto',['Auto','ANCHOR','ROTATE','BALANCED','AGGRESSIVE','ALL_OUT'],v=>{
 const intents={...live.batterIntents}
 if(v==='Auto')delete intents[p.id];else intents[p.id]=v as MatchApproach
 save({...live,batterIntents:intents})
 }))}
 <label>Next in<select className="block rounded bg-slate-800 p-2" value={inn.nextIn??''} onChange={e=>update({nextIn:e.target.value})}><option value="">Team order</option>{options.map(({p})=><option key={p.id} value={p.id}>{p.name} / {p.battingHand}</option>)}</select></label>
 </>:<>
 {menu('Plan',inn.bowlerPlan??'NORMAL',['NORMAL','YORKERS','SHORT','WIDE_LINE','INTO_PADS','SWING','VARIATIONS'],v=>update({bowlerPlan:v as BowlerPlan}))}
 {menu('Line',inn.orders?.line??'Auto',['Auto','Wide','Stumps'],line=>update({orders:{...inn.orders,line:line as 'Auto'|'Wide'|'Stumps'}}))}
 {menu('Length',inn.orders?.length??'Auto',['Auto','Full','Good','Short'],length=>update({orders:{...inn.orders,length:length as 'Auto'|'Full'|'Good'|'Short'}}))}
 {menu('Aggression',inn.orders?.aggression??'Balanced',['Contain','Balanced','Attack'],aggression=>update({orders:{...inn.orders,aggression:aggression as 'Contain'|'Balanced'|'Attack'}}))}
 </>}
 </div>
 <div className="mt-3 flex flex-wrap gap-2">{['Wicket','Timeout','Innings','Match'].map(mode=><button key={mode} className="rounded bg-slate-700 px-3 py-2 hover:bg-rose-700" onClick={()=>skip(mode)}>Sim to {mode}</button>)}</div>
 </details>
}
