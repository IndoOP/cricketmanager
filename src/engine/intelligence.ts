import history from '../data/battingPositions.json'
import {progress,inRole,phases as assignments} from './pathways'
import type { Player } from './types'

const score = (n:number) => Math.max(0,Math.min(100,Math.round(n)))
const mean = (...n:number[]) => score(n.reduce((a,b)=>a+b,0)/n.length)
export function skills(p:Player) {
  const {batting:b,bowling:w,mental:m,fielding:f}=p
  const technique=mean(b.timing,b.temperament,b.vsPace)
  const adaptability=mean(Math.min(b.vsSpin,b.vsPace),m.consistency,m.composure)
  const reflexes=mean(f.catching,f.ground)
  const spin=['OB','LB','SLA','LWS'].includes(p.bowlingStyle)
  const movement=spin?w.spin:mean(w.swing,w.seam,w.speed)
  return {
    bat:{...b,technique,selection:mean(b.temperament,m.consistency,b.timing),rotation:mean(b.running,b.timing),
      swing:mean(technique,b.vsPace),shortBall:mean(b.vsPace,b.power),yorker:mean(b.timing,m.composure,b.power),
      newBall:mean(technique,b.vsPace,b.temperament),boundary:mean(b.power,b.power,b.timing),
      composure:m.composure,adaptability,consistency:m.consistency},
    bowl:{...w,economy:mean(w.accuracy,w.accuracy,w.variations),strike:mean(movement,w.variations,w.accuracy),
      yorker:mean(w.deathSkill,w.deathSkill,w.accuracy),slower:mean(w.variations,w.accuracy),
      disguise:mean(w.variations,w.variations,m.composure),composure:m.composure,
      consistency:m.consistency,adaptability:mean(w.variations,m.consistency,w.accuracy)},
    field:{...f,reflexes,arm:mean(f.throwing,p.physical.stamina),stumping:mean(f.wicketkeeping,f.wicketkeeping,reflexes)},
    mind:{leadership:m.leadership,professionalism:p.hidden.professionalism,ambition:mean(m.bigMatch,p.hidden.professionalism),
      loyalty:score(p.development?.loyalty??50),determination:mean(m.bigMatch,m.consistency),temperament:b.temperament,
      tactical:mean(m.leadership,m.composure,m.consistency),adaptability},spin
  }
}
// Cricsheet (ODC-By). Each row holds innings count, shared opening fit, then Nos. 3–11.
const records: Record<string, number[]> = history
// Auction scans visit the same squad repeatedly. Read the opening column directly.
export function coversOpening(p:Player) {
  const row=records[p.name]
  if(p.role==='OPENER')return true
  if(row?.[0]>=10)return row[1]>=80
  return p.role==='TOP_ORDER'||(p.role==='WICKETKEEPER'&&p.archetype!=='FINISHER'&&
    p.batting.timing>=72&&p.batting.vsPace>=70)
}
export function context(p:Player) {
  const s=skills(p), {bat:b,bowl:w,spin}=s
  const finish=/dhoni/i.test(p.name)||p.role==='FINISHER'||p.archetype==='FINISHER'
  const record=Object.hasOwn(records,p.name) ? records[p.name] : undefined
  const sample=record?.[0]??0
  const confidence=Math.min(.92,sample/(sample+6))
  const specialist=p.role.endsWith('BOWLER')
  const allRound=p.role.startsWith('ALL')
  const slot=p.role==='OPENER'?1:p.role==='TOP_ORDER'?3:specialist?10:finish?6:
    allRound?(b.selection<55?8:b.selection>=75?5:7):
    p.role==='WICKETKEEPER'&&coversOpening(p)?3:4
  const lower=specialist||finish||(allRound&&(!record||sample<12))||!!record&&Math.max(...record.slice(6))>=75
  const positions=Array.from({length:11},(_,i)=>{
    const distance=Math.max(0,Math.abs(Math.max(2,i+1)-slot)-(slot===3?0:1))
    const fit=i<2?b.newBall:i<5?mean(b.rotation,b.vsSpin):i<8?mean(b.boundary,b.composure):100-b.timing/3
    const estimate=score(64+fit*.4-distance*(16-b.adaptability*.05))
    // A rare appearance carries less weight than a regular assignment.
    const evidence=record?.[Math.max(1,i)]??50
    const historical=evidence===50?Math.min(estimate,48):evidence
    let base=score(estimate+(historical-estimate)*confidence)
    if(i>=7&&lower)base=Math.max(base,specialist&&i>=8?94:allRound?85:78)
    if(i>=6&&specialist)base=Math.max(base,i===6?60:78)
    if(p.development?.preferred&&inRole(p.role,i+1))base=Math.max(base,score(64+fit*.4))
    const d=p.development
    if(d?.goal&&inRole(d.goal,i+1))return score(base+Math.max(0,64+fit*.4-base)*progress(d.weeks,p.pathway?.battingGames))
    if(d?.preferred&&inRole(d.preferred,i+1))return Math.max(base,score(54+fit*.4))
    return base
  })
  const mystery=spin&&(/narine|chakaravarthy|chakravarthy/i.test(p.name)||w.variations>=88)
  const phases=p.bowlingStyle==='NONE'?[0,0,0]:[
    spin?score(mean(w.accuracy,w.economy,w.spin)+(mystery?9:-4)):mean(w.swing,w.seam,w.accuracy),
    score(mean(spin?w.spin:w.seam,w.strike,w.economy)+(spin?5:0)),mean(w.yorker,w.deathSkill,w.slower)]
  const path=p.pathway
  if(path&&p.bowlingStyle!=='NONE')assignments.forEach((name,i)=>{
    const familiarity=path.trained?.[name]?1:path.bowlingGoal===name?progress(path.bowlingWeeks,path.bowlingGames):0
    phases[i]=score(phases[i]+familiarity*9)
  })
  const traits=[...(p.tags??[]).map(t=>String(t.id))]
  if(mystery) traits.push('Mystery spin')
  if(b.power>b.rotation+10) traits.push('Boundary dependent')
  if(b.vsPace+9<b.vsSpin) traits.push('Short-ball vulnerability')
  if(b.rotation>b.power+7) traits.push('Gap finder')
  if(w.variations>w.accuracy+6&&p.bowlingStyle!=='NONE') traits.push('Variation specialist')
  if(b.selection>b.boundary+5) traits.push('Slow starter')
  else if(p.archetype==='AGGRESSIVE') traits.push('Explosive starter')
  if(/suryakumar/i.test(p.name)) traits.push('360 hitter')
  return {...s,positionSample:sample,positions,phases,mystery,finish,traits}
}
export function profile(p:Player){
  const c=context(p)
  const {positions,phases,spin,mystery,finish,bat:b,bowl:w}=c
  const roles:Record<string,number>={
    'Aggressive opener':mean(positions[0],b.boundary,b.newBall),'Technical opener':mean(positions[0],b.technique,b.newBall),
    'Top-order anchor':mean(positions[2],b.selection,b.rotation),'Top-order aggressor':mean(positions[2],b.boundary,b.vsPace),
    'Middle-order stabilizer':mean(positions[3],b.rotation,b.selection),'Spin specialist':mean(positions[3],b.vsSpin,b.vsSpin),
    'Middle-order aggressor':mean(positions[4],b.boundary,b.vsSpin),Finisher:score(mean(positions[5],b.yorker,b.boundary)+(finish?10:0)),
    'Lower-order hitter':mean(positions[6],b.power,b.power),Tailender:mean(positions[9],100-b.timing),
    'New-ball swing specialist':spin?0:mean(phases[0],w.swing),'Powerplay wicket-taker':mean(phases[0],w.strike),
    'Middle-over enforcer':mean(phases[1],w.strike),'Defensive spinner':spin?mean(phases[1],w.economy):0,
    'Attacking spinner':spin?mean(phases[1],w.spin):0,'Mystery spinner':mystery?score(w.disguise+8):0,
    'Death specialist':mean(phases[2],w.yorker),'Economy specialist':w.economy,'Part-time bowler':Math.min(60,w.accuracy)}
  if(p.bowlingStyle==='NONE') for(const k of Object.keys(roles).slice(10)) roles[k]=0

  const ranked=Object.entries(roles).sort((a,b)=>b[1]-a[1])
  const primary=ranked.find(([k])=>k!=='Tailender'&&roles[k]>0)??ranked[0]
  return {...c,roles,ranked,primary,secondary:ranked.filter(r=>r!==primary&&r[1]>=65).slice(0,3)}
}
export function matchup(a:Player,w:Player){
  const b=a.batting, left=a.battingHand==='LHB'
  const spin=['OB','LB','LWS','SLA'].includes(w.bowlingStyle)
  const wrist=['LB','LWS'].includes(w.bowlingStyle)
  const away=['LB','SLA','LAF','LAFM'].includes(w.bowlingStyle)!==left
  const attack=spin?(w.bowling.spin*0.6+w.bowling.variations*.4):
    (w.bowling.speed*.4+w.bowling.swing*.3+w.bowling.seam*.3)
  const handling=spin?b.vsSpin*.7+(wrist?b.temperament:b.timing)*.3:
    b.vsPace*.7+(w.bowling.speed>82?b.power:b.temperament)*.3
  const [balls,runs,outs]=a.duels?.[w.id]??[0,0,0]
  const history=balls<18?0:Math.min(6,Math.max(-6,12*(runs-1.5*balls-5*(outs-.05*balls))/(balls+40)))
  return {balls,runs,outs,edge:handling-attack+(away?-2:2)+history,history}
}
export function distribution(weights:number[]){
 const total=weights.reduce((a,b)=>a+b,0)
 return weights.map(v=>v/total)
}
