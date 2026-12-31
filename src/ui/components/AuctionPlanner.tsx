import {scoutSummary} from '../../engine/scoutingEngine'
import { useEffect, useMemo, useState } from 'react';
import { auctionAdvice } from '../../engine/auctionAdvice';
import { formatRole } from '../../engine/playerUtils';
import type { GameState } from '../../engine/types';
import { useGameStore } from '../../state/gameStore';
import { persistSaveSlot } from '../../state/saveDb';
import { manage } from './ManagerPanels';

const money = (v:number) => '₹'+v.toFixed(2)+' Cr';
const labels = {openers:'Opener',keeper:'Keeper',finisher:'Finisher',death:'Death bowling',spin:'Spin',pace:'Pace'};
const panel = 'rounded-2xl border border-slate-700 bg-slate-900 p-4';
const field = 'rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white';

export function AuctionPlanner({s}:{s:GameState}) {
  const team = s.teams[s.userTeamId];
  useEffect(() => {
    const timer = setTimeout(() => { persistSaveSlot(s).catch(() => {}); }, 450);
    return () => clearTimeout(timer);
  }, [s]);
  const {simEntireAuction,setSelectedPlayerId} = useGameStore();
  const [tab,select] = useState('Squad gaps');
  const [query,search] = useState('');
  const [role,filter] = useState('');
  const [drafts,setDrafts] = useState<Record<string,string>>({});
  const [limit,show] = useState(30);
  const {needsBySkill,analyst,rows,picks,watch,roles,gaps} = useMemo(() => auctionAdvice(s),[s]);
  const caps = team.bidLimits ?? {};
  const targets = rows.filter(r => caps[r.p.id] != null);
  const total = targets.reduce((sum,r) => sum + caps[r.p.id],0);
  const purse = team.finances.purseRemainingCr;
  const free = purse - total - Math.max(0,18-team.squadIds.length-targets.length)*.3;
  const tooMany = targets.length+team.squadIds.length > 25 ||
    targets.filter(r => r.p.isOverseas).length + team.squadIds.filter(id => s.players[id].isOverseas).length > 8;
  const tabs = {'Squad gaps':picks,'Scout picks':watch,'My targets':new Set(targets.map(r=>r.p.id)),
    'Shortlist':new Set(s.shortlistIds),'All players':new Set(rows.map(r=>r.p.id))};
  const list = rows.filter(({p}) => tabs[tab as keyof typeof tabs].has(p.id) &&
    (!role || p.role === role) && p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const invalid = targets.some(({p}) => drafts[p.id] != null && Number(drafts[p.id]) !== caps[p.id]);
  function changeTab(value:string) {
    select(value); search(''); filter(''); show(30);
  }
  function setCap(id:string, value?:number) {
    manage((g,t) => {
      if (value == null) delete t.bidLimits?.[id];
      else {
        (t.bidLimits ??= {})[id] = value;
        if (!g.shortlistIds.includes(id)) g.shortlistIds.push(id);
      }
    });
  }
  return <div className="space-y-4 pb-24 text-sm text-slate-300">
    <section className={panel}>
      <p className="text-xs font-bold uppercase tracking-widest text-emerald-300">{team.shortName} · {s.auction.type} auction · Clock paused</p>
      <h2 className="mt-1 text-2xl font-black text-white">Auction plan</h2>
      <div className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries({'Purse':money(purse),'Squad':team.squadIds.length+' / 25','Targets':targets.length,'Total caps':money(total)}).map(([k,v]) =>
          <div key={k} className="rounded-xl bg-slate-950 p-3 text-xs">{k}<b className="block text-base text-white">{v}</b></div>)}
      </div>
      <p>Auto-complete bids up to each cap, saves room for later targets and fills the remaining squad. If targets compete for funds, auction order decides.</p>
      {(free < -.001 || tooMany) && <p className="mt-2 text-amber-300">Your plan exceeds the purse or available slots after allowing for a minimum squad. Some targets may be missed.</p>}
      {invalid && <p role="alert" className="mt-2 text-rose-300">Fix the highlighted caps in My targets. Use at most two decimal places, from base price to salary cap.</p>}
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <button disabled={invalid} className="rounded-xl bg-slate-700 p-3 font-bold text-white disabled:opacity-40" onClick={() => manage(g => {g.auction.planning=false;})}>Play lot by lot</button>
        <button disabled={invalid} className="rounded-xl bg-emerald-400 p-3 font-bold text-slate-950 disabled:opacity-40" onClick={simEntireAuction}>Auto-complete auction</button>
      </div>
    </section>
    <section className={panel}>
      <h3 className="font-bold text-white">{analyst?.name ?? 'Team analyst'} · Market outlook</h3>
      <p className="mt-1 text-xs">Estimated winning prices can be wrong. Caps apply to manual bids and matching rights too.</p>
      <details className="my-2 text-xs"><summary className="cursor-pointer text-emerald-300">Squad balance / shortfalls and extra cover</summary>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{Object.entries(needsBySkill).map(([k,n])=><span key={k} className={n>0?'text-amber-300':'text-slate-400'}>{k==='SpinOrSeam'?'Middle overs':k} / {n>0?'need '+n:n<0?-n+' spare':'covered'}</span>)}</div></details>
      <div className="my-3 flex flex-wrap gap-2">{roles.length ? roles.map(k=><span key={k} className="rounded-md bg-amber-400/10 px-2 py-1 text-xs text-amber-300">{labels[k]} × {gaps[k]}</span>) : 'All key roles covered.'}</div>
      <div className="flex flex-wrap gap-1">{Object.keys(tabs).map(t =>
        <button key={t} aria-pressed={tab===t} className={'rounded-lg px-3 py-2 text-xs font-bold '+(tab===t?'bg-emerald-300 text-slate-950':'bg-slate-800')} onClick={()=>changeTab(t)}>{t}</button>)}</div>
      <div className="my-3 flex flex-wrap gap-2">
        <input className={field+' min-w-0 flex-1'} aria-label="Search auction players" placeholder="Search all players" value={query} onChange={e=>{select('All players');search(e.target.value);show(30);}}/>
        <select className={field} aria-label="Role" value={role} onChange={e=>{filter(e.target.value);show(30);}}>
          <option value="">All roles</option>
          {[...new Set(rows.map(r=>r.p.role))].map(r=><option key={r} value={r}>{formatRole(r)}</option>)}
        </select>
      </div>
      {!list.length && <button className="py-4 text-emerald-300" onClick={()=>changeTab('All players')}>No matches here · Browse all players</button>}
      {list.slice(0,limit).map(({p,addresses,low,high,fits,available,scout})=>{
        const cap = caps[p.id];
        const bad = drafts[p.id]!=null && Number(drafts[p.id])!==cap;
        return <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 py-3">
          <div>
            <button className="font-bold text-white hover:underline" onClick={()=>setSelectedPlayerId(p.id)}>{p.name}</button>
            <p className="text-xs text-slate-400">{formatRole(p.role)} · {p.age} · {p.nationality} · Base {money(p.basePriceCr)}</p>
            <details className="max-w-md text-xs text-sky-300"><summary className="cursor-pointer">Scout report</summary>{scoutSummary(s,p)}</details>
            <p className="mt-1 text-xs text-emerald-300">{addresses.join(' / ')} {fits.map(k=>labels[k]).join(' · ')} {watch.has(p.id) && '★ '+scout.name+' · One to watch'}</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-xs"><span className="block text-slate-400">Estimate</span>₹{low.toFixed(1)}–{high.toFixed(1)} Cr</div>
            {cap == null ? <button disabled={!available} className="rounded-lg bg-emerald-400/10 px-3 py-2 font-bold text-emerald-300 disabled:text-slate-500"
              onClick={()=>setCap(p.id,Math.max(p.basePriceCr,Math.min(team.finances.salaryCapCr,purse,+high.toFixed(2))))}>{available?'+ Target':'No room'}</button> :
              <>
                <label className="text-xs">Cap (Cr)
                  <input className={field+' block w-24'+(bad?' ring-2 ring-rose-400':'')} type="number" step=".01" min={p.basePriceCr} max={team.finances.salaryCapCr}
                    aria-label={'Cap for '+p.name} aria-invalid={bad} value={drafts[p.id] ?? cap}
                    onChange={e=>{
                      const v=e.target.value;
                      setDrafts({...drafts,[p.id]:v});
                      if (e.target.validity.valid && +v>=p.basePriceCr) setCap(p.id,+v);
                    }}/>
                </label>
                <button aria-label={'Remove '+p.name} className="p-2 text-rose-300" onClick={()=>{setCap(p.id);const next={...drafts};delete next[p.id];setDrafts(next);}}>✕</button>
              </>}
          </div>
        </div>
      })}
      {limit<list.length && <button className="p-3 text-emerald-300" onClick={()=>show(limit+30)}>Show more · {list.length-limit} left</button>}
    </section>
  </div>;
}

export function PlanResults({s}:{s:GameState}) {
  const t=s.teams[s.userTeamId];
  const targets=Object.entries(t.bidLimits ?? {}).filter(([id])=>s.players[id]);
  if (!targets.length) return null;
  return <section className={panel}><h3 className="font-bold text-white">Target results</h3>
    {targets.map(([id,cap])=>{
      const p=s.players[id];
      const sale=s.auction.soldLog.find(l=>l.playerId===id);
      const buyer=s.teams[sale?.teamId ?? p.contract.teamId ?? ''];
      return <div key={id} className="flex flex-wrap justify-between gap-2 border-b border-slate-700 py-2 text-xs text-slate-300">
        <span>{p.name} · Cap {money(cap)}</span>
        <b className={buyer===t?'text-emerald-300':''}>{buyer ? (buyer===t?'Signed':buyer.shortName)+' · '+money(sale?.priceCr ?? p.contract.salaryCr) : 'Unsold'}</b>
      </div>;
    })}
  </section>;
}
