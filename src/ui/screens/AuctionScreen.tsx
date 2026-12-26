import { AuctionPlanner, PlanResults } from '../components/AuctionPlanner';
import {AuctionDesk,MarketHistory} from '../components/AuctionDesk'
import {canTeamBid} from '../../engine/auctionEngine'
import {ClubPanel} from '../components/ClubPanel'
import React, { useEffect, useRef, useState } from 'react';
import { Gavel, FastForward, Hand, SkipForward, Check, Sparkles, List, X } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getBattingRating, getBowlingRating } from '../../engine/playerUtils';
import { getKnownRatings } from '../../engine/scoutingEngine';
import { getBidIncrement, RETENTION_SLABS_CR, UNCAPPED_RETENTION_CR } from '../../engine/auctionEngine';
import { PlayerRow } from '../components/PlayerRow';
import { TagChips } from '../components/TagChips';
import { getRetentionProblems } from '../../engine/auctionEngine';

export const AuctionScreen: React.FC = () => {
  const {
    game, simProgress,
    toggleRetention,
    confirmRetentions,
    placeUserBid,
    passUserLot,
    tickAiAuction,
    resolveAuctionLot,
    skipToAuctionPlayer,
    simEntireAuction,
    respondRtmInvoke,
    submitRtmRaise,
    respondRtmMatch,
    setSelectedPlayerId,
  } = useGameStore();

  const auction = game?.auction;
  const [voice,setVoice]=useState(false)
  const call=useRef<HTMLAudioElement|null>(null)
  const lastSales=useRef(auction?.soldLog.length??0)
  useEffect(()=>()=>{call.current?.pause()},[])
  useEffect(()=>{
    const sales=auction?.soldLog.length??0
    const sold=sales>lastSales.current
    lastSales.current=sales
    if(!voice||!auction||auction.awaitingRtmTeamId)return
    const count=auction.timerSeconds
    const cue=sold?'sold':!auction.highestBidderTeamId?null:count===2?'final':count===4?'once':count===6?'advance':null
    if(!cue)return
    const clip=call.current??=new Audio()
    clip.src='/'+cue+'.wav'
    clip.volume=.7
    void clip.play().catch(err=>{if(err.name!=='AbortError')setVoice(false)})
  },[voice,auction?.timerSeconds,auction?.soldLog.length,auction?.currentPlayerId,auction?.awaitingRtmTeamId,auction?.highestBidderTeamId])
  const voiceToggle=<button className="voice-switch" aria-pressed={voice} onClick={()=>{call.current?.pause();setVoice(!voice)}}>Auctioneer voice · {voice?'On':'Off'}</button>
  const prevSoldCountRef = useRef<number>(auction?.soldLog.length ?? 0);
  const [soldBanner, setSoldBanner] = useState<{ playerName: string; teamShort: string; teamColor: string; priceCr: number } | null>(null);
  const [showAllLots, setShowAllLots] = useState(false);
  const [lotSearch, setLotSearch] = useState('');
  const [lotSetFilter, setLotSetFilter] = useState('ALL');
  const [rtmRaiseInput, setRtmRaiseInput] = useState<string>('');

  useEffect(() => {
    if (!auction) return;
    if (auction.soldLog.length > prevSoldCountRef.current) {
      const latest = auction.soldLog[auction.soldLog.length - 1];
      if (latest && game) {
        const p = game.players[latest.playerId];
        const t = game.teams[latest.teamId];
        if (p && t) {
          setSoldBanner({
            playerName: p.name,
            teamShort: t.shortName,
            teamColor: t.primaryColor,
            priceCr: latest.priceCr,
          });
          const timer = setTimeout(() => setSoldBanner(null), 2200);
          prevSoldCountRef.current = auction.soldLog.length;
          return () => clearTimeout(timer);
        }
      }
    }
    prevSoldCountRef.current = auction.soldLog.length;
  }, [auction?.soldLog.length, auction?.type]);

  useEffect(() => {
    if (simProgress?.active || auction?.planning || !auction?.isActive || auction.phase === 'RETENTION' || auction.phase === 'COMPLETED') return;
    const t = setInterval(() => {
      tickAiAuction();
    }, voice?1200:900);
    return () => clearInterval(t);
  }, [simProgress?.active, auction?.planning, auction?.isActive, auction?.phase, tickAiAuction,voice]);

  if (!game || !auction) return null;

  const userTeam = game.teams[game.userTeamId];

  if (simProgress?.active) return <div role="status" className="p-6 text-emerald-300">{simProgress.label}</div>;
  if (auction.planning && auction.isActive) return <AuctionPlanner s={game}/>;

  if (auction.phase === 'COMPLETED' || !auction.isActive) {
    return (
      <div className="space-y-4 animate-slide-up">
        <PlanResults s={game}/>
        <MarketHistory s={game}/>
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-lg font-black text-white">Auction Completed</h2>
          <p className="mt-1 text-sm text-slate-400">
            The Season {game.clock.seasonNumber} Auction has concluded. You have {userTeam.squadIds.length} players and ₹
            {userTeam.finances.purseRemainingCr.toFixed(2)} Cr remaining.
          </p>
        </div>
        {auction.soldLog.length > 0 && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Top Auction Signings</h3>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {[...auction.soldLog]
                .sort((a, b) => b.priceCr - a.priceCr)
                .slice(0, 12)
                .map((log, i) => (
                  <div key={i} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs">
                    <span className="font-semibold text-white">{game.players[log.playerId]?.name}</span>
                    <span className="font-bold text-emerald-400">
                      {game.teams[log.teamId]?.shortName} • ₹{log.priceCr.toFixed(2)} Cr
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // RETENTION PHASE
  if (auction.phase === 'RETENTION') {
    const retainedIds = auction.retainedByTeam[userTeam.id] ?? [];
    const squad = userTeam.squadIds.map((id) => game.players[id]).filter(Boolean);
    const maxRetain = auction.type === 'MEGA' ? 5 : 25;

    // Calculate purse taken and purse freed
    let cappedIdx = 0;
    const retentionCostMap: Record<string, number> = {};
    for (const pid of retainedIds) {
      const pl = game.players[pid];
      if (!pl) continue;
      if (auction.type === 'MEGA') {
        retentionCostMap[pid] = pl.isUncapped
          ? UNCAPPED_RETENTION_CR
          : RETENTION_SLABS_CR[Math.min(cappedIdx++, RETENTION_SLABS_CR.length - 1)];
      } else {
        retentionCostMap[pid] = pl.contract.salaryCr;
      }
    }

    const releasedPurseCr = squad
      .filter((p) => !retainedIds.includes(p.id))
      .reduce((s, p) => s + p.contract.salaryCr, 0);
    const retainedPurseCr = Object.values(retentionCostMap).reduce((s, v) => s + v, 0);
    const projectedPurseCr =
      auction.type === 'MEGA'
        ? userTeam.finances.salaryCapCr - retainedPurseCr
        : userTeam.finances.purseRemainingCr + releasedPurseCr;
    const retentionProblems = getRetentionProblems(game, game.userTeamId);

    return (
      <div className="space-y-4 pb-[190px] animate-slide-up lg:pb-0">
      {voiceToggle}
        <AuctionDesk s={game}/>
        <ClubPanel view="contracts"/>
        <section className="space-y-3 lg:hidden">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="text-lg font-black text-white">Choose Retentions</h2>
            <p className="mt-1 text-xs text-slate-400">Select up to {maxRetain} players to retain for the {auction.type.toLowerCase()} auction.</p>
          </div>
          {squad.map((player) => {
            const kept = retainedIds.includes(player.id);
            const cost = kept ? (retentionCostMap[player.id] ?? player.contract.salaryCr) : player.contract.salaryCr;
            return <div key={player.id} className="relative rounded-xl">
              <PlayerRow player={player} onClick={() => toggleRetention(player.id)} />
              <span className={`pointer-events-none absolute right-16 top-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${kept ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{kept ? 'Retained' : 'Released'}</span>
              <span className="pointer-events-none absolute bottom-1 left-[60px] text-[10px] text-slate-500">{kept ? `Cost ₹${cost.toFixed(1)} Cr` : `Frees ₹${player.contract.salaryCr.toFixed(1)} Cr`}</span>
            </div>;
          })}
        </section>
        <div className="hidden lg:block">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <div>
            <h2 className="text-lg font-black text-white">
              Pre-Auction Retention Window ({auction.type} Auction)
            </h2>
            <p className="text-xs text-slate-400">
              {auction.type === 'MEGA'
                ? `Select up to 5 players to retain. Capped slabs: ₹${RETENTION_SLABS_CR.join(' / ')} Cr • Uncapped: ₹${UNCAPPED_RETENTION_CR} Cr.`
                : 'Your real IPL 2027 retained squad is pre-selected. Uncheck any player to release them and free up purse before the Mini-Auction.'}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-3 text-xs">
              <span className="rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1 text-slate-300">
                Retained Cost: <strong className="text-white">₹{retainedPurseCr.toFixed(2)} Cr</strong>
              </span>
              <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-300">
                Purse Freed: <strong>+₹{releasedPurseCr.toFixed(2)} Cr</strong>
              </span>
              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
                Projected Auction Purse: <strong>₹{projectedPurseCr.toFixed(2)} Cr</strong>
              </span>
            </div>
          </div>
          {retentionProblems.length > 0 && (
            <div className="mb-2 max-w-md rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <div className="mb-0.5 font-bold">Release players to continue:</div>
              {retentionProblems.map((p) => <div key={p.code}>• {p.message}</div>)}
            </div>
          )}
          <button
            onClick={confirmRetentions}
            disabled={retentionProblems.length > 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Check className="h-4 w-4" /> Confirm Retentions & Plan Auction ({retainedIds.length}/{maxRetain})
          </button>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {squad.map((p) => {
            const kept = retainedIds.includes(p.id);
            const takingUp = kept ? (retentionCostMap[p.id] ?? p.contract.salaryCr) : 0;
            const freesUp = p.contract.salaryCr;
            return (
              <button
                key={p.id}
                onClick={() => toggleRetention(p.id)}
                className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition ${
                  kept
                    ? 'border-emerald-500 bg-emerald-500/15 shadow-md shadow-emerald-500/10'
                    : 'border-amber-500/40 bg-slate-900/70 hover:border-amber-400'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate font-bold text-white">{p.name}</div>
                  <div className="text-xs text-slate-400">
                    {formatRole(p.role)} • Age {p.age} {p.isOverseas ? '• OS' : ''} {p.isUncapped ? '• Uncapped' : ''}
                  </div>
                  <TagChips tags={p.tags} max={2} compact />
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    {kept ? (
                      <span className="rounded bg-slate-950/70 px-1.5 py-0.5 font-semibold text-sky-300">
                        Taking up: ₹{takingUp.toFixed(2)} Cr
                      </span>
                    ) : (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-300">
                        Frees up: +₹{freesUp.toFixed(2)} Cr
                      </span>
                    )}
                    {kept && (
                      <span className="text-[10px] text-slate-400">
                        (Release frees +₹{freesUp.toFixed(2)} Cr)
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-base font-black text-emerald-400">{getKnownRatings(game, p.id).displayOvr}</div>
                  <div className={`text-[10px] font-bold uppercase ${kept ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {kept ? 'RETAINED' : 'RELEASED'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        </div>
        <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 border-t border-slate-700 bg-[#0D1424]/95 px-3 py-2 backdrop-blur lg:hidden">
          <div className="mb-2 grid grid-cols-3 gap-2 text-center text-[10px]">
            <div className="rounded-lg bg-slate-950 px-1 py-1 text-slate-400">Retained <b className="block text-white">₹{retainedPurseCr.toFixed(1)}Cr</b></div>
            <div className="rounded-lg bg-slate-950 px-1 py-1 text-slate-400">Freed <b className="block text-amber-300">₹{releasedPurseCr.toFixed(1)}Cr</b></div>
            <div className="rounded-lg bg-slate-950 px-1 py-1 text-slate-400">Projected <b className="block text-emerald-300">₹{projectedPurseCr.toFixed(1)}Cr</b></div>
          </div>
          {retentionProblems.length > 0 && <div className="mb-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">{retentionProblems.map((p) => p.message).join(' ')}</div>}
          <button onClick={confirmRetentions} disabled={retentionProblems.length > 0} className="tap active:scale-[0.98] w-full rounded-xl bg-emerald-500 text-sm font-black text-slate-950 focus-visible:ring-2 focus-visible:ring-emerald-200 disabled:opacity-40"><Check className="mr-1 inline h-4 w-4" />Confirm & plan auction ({retainedIds.length}/{maxRetain})</button>
        </div>
      </div>
    );
  }

  // LIVE AUCTION PHASE
  const currentPlayer = auction.currentPlayerId ? game.players[auction.currentPlayerId] : null;
  const highestTeam = auction.highestBidderTeamId ? game.teams[auction.highestBidderTeamId] : null;
  const nextBid =
    auction.highestBidderTeamId === null
      ? currentPlayer?.basePriceCr ?? 0.2
      : Number((auction.currentBidCr + getBidIncrement(auction.currentBidCr)).toFixed(2));

  return (
    <div className="space-y-5 pb-28 animate-slide-up lg:pb-0">
      {voiceToggle}
      {currentPlayer&&<AuctionDesk s={game}/>}
      {/* Animated SOLD Gavel Overlay */}
      {soldBanner && (
        <div className="animate-gavel-slam flex items-center justify-between rounded-2xl border-2 border-amber-400 bg-gradient-to-r from-amber-500/20 via-slate-900 to-emerald-500/20 p-4 shadow-2xl">
          <div className="flex items-center gap-3">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-black text-white shadow-lg"
              style={{ backgroundColor: soldBanner.teamColor }}
            >
              {soldBanner.teamShort}
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-amber-300">
                <Gavel className="h-4 w-4" /> SOLD!
              </div>
              <div className="text-lg font-black text-white">
                {soldBanner.playerName} → {soldBanner.teamShort} for ₹{soldBanner.priceCr.toFixed(2)} Cr
              </div>
            </div>
          </div>
          <Sparkles className="h-6 w-6 text-amber-400" />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-black text-white">
            <Gavel className="h-5 w-5 text-amber-400" /> Live IPL Auction ({auction.phase})
          </h2>
          <p className="text-xs text-slate-400">
            Remaining Lots: {auction.playerQueue.length} • Your Purse: ₹{userTeam.finances.purseRemainingCr.toFixed(2)} Cr •
            Squad: {userTeam.squadIds.length}/25
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowAllLots(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
          >
            <List className="h-3.5 w-3.5" /> View All Lots ({auction.playerQueue.length + (auction.currentPlayerId ? 1 : 0)})
          </button>
          <button
            onClick={simEntireAuction}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            <FastForward className="h-3.5 w-3.5 text-amber-400" /> Auto-Complete Auction
          </button>
        </div>
      </div>

      {/* View All Lots Modal */}
      {showAllLots && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowAllLots(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/80 px-5 py-4">
              <div>
                <h3 className="text-base font-black text-white">All Auction Lots</h3>
                <p className="text-xs text-slate-400">
                  Browse upcoming lots and click “Skip to Here” to simulate all prior players with AI bidding.
                </p>
              </div>
              <button
                onClick={() => setShowAllLots(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 bg-slate-900 px-5 py-3">
              <input
                type="text"
                placeholder="Search player name..."
                value={lotSearch}
                onChange={(e) => setLotSearch(e.target.value)}
                className="w-full max-w-xs rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <select
                value={lotSetFilter}
                onChange={(e) => setLotSetFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">All Sets</option>
                <option value="MARQUEE">Marquee</option>
                <option value="BATTERS">Batters</option>
                <option value="ALL_ROUNDERS">All-Rounders</option>
                <option value="WICKETKEEPERS">Wicketkeepers</option>
                <option value="FAST_BOWLERS">Fast Bowlers</option>
                <option value="SPINNERS">Spinners</option>
                <option value="UNCAPPED">Uncapped</option>
              </select>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <div className="space-y-2 lg:hidden">
                {[
                  ...(auction.currentPlayerId ? [{ id: auction.currentPlayerId, status: 'CURRENT' as const }] : []),
                  ...auction.playerQueue.map((id) => ({ id, status: 'UPCOMING' as const })),
                  ...auction.soldLog.map((sold) => ({ id: sold.playerId, status: 'SOLD' as const, teamId: sold.teamId, priceCr: sold.priceCr })),
                ].filter((item) => { const player = game.players[item.id]; if (!player) return false; if (lotSetFilter !== 'ALL' && player.auctionSet !== lotSetFilter) return false; if (lotSearch && !player.name.toLowerCase().includes(lotSearch.toLowerCase())) return false; return true; })
                  .map((item, index) => { const player = game.players[item.id]; if (!player) return null; return <div key={`${item.status}_${item.id}_${index}`} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="flex items-start justify-between gap-2"><button onClick={() => setSelectedPlayerId(player.id)} className="min-w-0 truncate text-left text-sm font-bold text-white">{index + 1}. {player.name}</button><span className="text-xs font-black text-emerald-300">OVR {getKnownRatings(game, player.id).displayOvr}</span></div>
                    <div className="mt-1 text-xs text-slate-400">{player.hype!=null&&("Domestic "+player.hype+" · ")}{player.auctionSet} · {formatRole(player.role)} · {player.isOverseas ? 'OS' : 'IND'} · Base ₹{player.basePriceCr.toFixed(2)}Cr</div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">{item.status === 'CURRENT' ? <span className="rounded bg-amber-500 px-2 py-1 font-black text-slate-950">ON BLOCK</span> : item.status === 'UPCOMING' ? <button onClick={() => { skipToAuctionPlayer(player.id); setShowAllLots(false); }} className="tap rounded-lg bg-emerald-500/20 px-3 font-bold text-emerald-300">Skip to here</button> : <span className="font-bold text-sky-300">Sold · {game.teams[item.teamId]?.shortName} · ₹{item.priceCr.toFixed(2)}Cr</span>}</div>
                  </div>; })}
              </div>
              <div className="hidden mobile-table-card overflow-x-auto lg:block"><table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-slate-400">
                  <tr>
                    <th className="px-2 py-2" data-label="#">#</th>
                    <th className="px-2 py-2" data-label="Player">Player</th>
                    <th className="px-2 py-2" data-label="Set">Set</th>
                    <th className="px-2 py-2" data-label="Role">Role</th>
                    <th className="px-2 py-2 text-center" data-label="OVR">OVR</th>
                    <th className="px-2 py-2 text-right" data-label="Base">Base</th>
                    <th className="px-2 py-2 text-right" data-label="Action / Status">Action / Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {[
                    ...(auction.currentPlayerId ? [{ id: auction.currentPlayerId, status: 'CURRENT' as const }] : []),
                    ...auction.playerQueue.map((id) => ({ id, status: 'UPCOMING' as const })),
                    ...auction.soldLog.map((s) => ({
                      id: s.playerId,
                      status: 'SOLD' as const,
                      teamId: s.teamId,
                      priceCr: s.priceCr,
                    })),
                  ]
                    .filter((item) => {
                      const p = game.players[item.id];
                      if (!p) return false;
                      if (lotSetFilter !== 'ALL' && p.auctionSet !== lotSetFilter) return false;
                      if (lotSearch && !p.name.toLowerCase().includes(lotSearch.toLowerCase())) return false;
                      return true;
                    })
                      .map((item, idx) => {
                        const p = game.players[item.id];
                        if (!p) return null;
                        return (
                          <tr key={`${item.status}_${item.id}_${idx}`} className={item.status === 'CURRENT' ? 'bg-amber-500/10' : 'hover:bg-slate-800/40'}>
                            <td className="px-2 py-2 text-slate-500" data-label="#">{idx + 1}</td>
                            <td className="px-2 py-2" data-label="Player">
                              <button
                                onClick={() => setSelectedPlayerId(p.id)}
                                className="font-bold text-white hover:text-emerald-400"
                              >
                                {p.name}
                              </button>
                              <span className="ml-1.5 text-[10px] text-slate-400">
                                {p.isOverseas ? `OS (${p.nationality})` : 'IND'} • {p.age}y
                              </span>
                            </td>
                            <td className="px-2 py-2 text-[10px] font-semibold text-amber-300" data-label="Set">{p.auctionSet}</td>
                            <td className="px-2 py-2 text-slate-300" data-label="Role">{formatRole(p.role)}</td>
                            <td className="px-2 py-2 text-center font-bold text-emerald-400" data-label="OVR">{getKnownRatings(game, p.id).displayOvr}</td>
                            <td className="px-2 py-2 text-right text-slate-300" data-label="Base">₹{p.basePriceCr.toFixed(2)} Cr</td>
                            <td className="px-2 py-2 text-right" data-label="Action / Status">
                            {item.status === 'CURRENT' && (
                              <span className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-black text-slate-950">
                                ON BLOCK
                              </span>
                            )}
                            {item.status === 'UPCOMING' && (
                              <button
                                onClick={() => {
                                  skipToAuctionPlayer(p.id);
                                  setShowAllLots(false);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/30"
                              >
                                <SkipForward className="h-3 w-3" /> Skip to Here
                              </button>
                            )}
                            {item.status === 'SOLD' && 'teamId' in item && (
                              <span className="text-[11px] font-bold text-sky-300">
                                Sold → {game.teams[item.teamId]?.shortName} (₹{item.priceCr.toFixed(2)} Cr)
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table></div>
            </div>
          </div>
        </div>
      )}

      {currentPlayer && <div className="space-y-3 lg:hidden">
        <section className="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-slate-900 to-slate-950 p-4 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="rounded-md bg-amber-500/20 px-2 py-1 text-[11px] font-bold uppercase text-amber-300">{currentPlayer.auctionSet}</span>
              <button onClick={() => setSelectedPlayerId(currentPlayer.id)} className="mt-2 block truncate text-left text-xl font-black text-white">{currentPlayer.name}</button>
              <p className="text-xs text-slate-400">{formatRole(currentPlayer.role)} · Age {currentPlayer.age} · {currentPlayer.nationality}</p>
            </div>
            <div className="shrink-0 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-center"><div className="text-[10px] font-bold text-emerald-300">OVR</div><div className="text-2xl font-black text-emerald-300">{getKnownRatings(game, currentPlayer.id).displayOvr}</div></div>
          </div>
          {currentPlayer.hype!=null&&<p>Domestic reputation {currentPlayer.hype}/100</p>}
          {(() => { const known = getKnownRatings(game, currentPlayer.id); return <div className="mt-3 flex gap-2 text-xs font-bold"><span className="rounded-lg bg-sky-500/10 px-3 py-2 text-sky-300">BAT {known.exact ? getBattingRating(currentPlayer) : `${known.batMin}-${known.batMax}`}</span><span className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-300">BOWL {known.exact ? getBowlingRating(currentPlayer) : `${known.bowlMin}-${known.bowlMax}`}</span><span className="ml-auto rounded-lg bg-slate-800 px-3 py-2 text-slate-200">Base ₹{currentPlayer.basePriceCr.toFixed(2)}Cr</span></div>; })()}
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-amber-400 transition-all duration-300" style={{ width: `${Math.min(100, (auction.timerSeconds / (game.rules?.seconds??10)) * 100)}%` }} /></div>
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
            <div className="text-xs text-slate-400">Current bid</div><div className="font-display text-3xl font-black tabular-nums text-amber-400">₹{auction.currentBidCr.toFixed(2)} Cr</div>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">Leading team: {highestTeam ? <><span className="rounded px-2 py-0.5 font-black text-white" style={{ backgroundColor: highestTeam.primaryColor }}>{highestTeam.shortName}</span><span className="truncate">{highestTeam.name}</span></> : <span className="text-slate-300">No bids yet</span>}</div>
          </div>
        </section>
        <details className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
          <summary className="tap flex cursor-pointer items-center font-bold text-slate-200">Bid history ({auction.bidHistory.length})</summary>
          <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">{auction.bidHistory.slice().reverse().map((bid, index) => { const team = game.teams[bid.teamId]; return <div key={`${bid.teamId}-${bid.amountCr}-${index}`} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-xs"><span className="font-semibold text-white">{team?.shortName ?? bid.teamId}</span><span className="font-bold tabular-nums text-amber-300">₹{bid.amountCr.toFixed(2)} Cr</span></div>; })}{!auction.bidHistory.length && <p className="py-2 text-xs text-slate-500">No bids yet.</p>}</div>
        </details>
        <details className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
          <summary className="tap flex cursor-pointer items-center font-bold text-slate-200">Team purses</summary>
          <div className="mt-2 grid gap-1.5">{Object.values(game.teams).map((team) => <div key={team.id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-xs"><span className="flex items-center gap-2 font-bold text-white"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: team.primaryColor }} />{team.shortName}</span><span className="tabular-nums text-slate-300">₹{team.finances.purseRemainingCr.toFixed(1)} Cr</span></div>)}</div>
        </details>
        <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 grid h-16 grid-cols-[1.25fr_0.6fr_0.7fr] gap-2 border-t border-slate-700 bg-[#0D1424]/95 px-3 py-2 backdrop-blur lg:hidden">
          <button onClick={placeUserBid} disabled={auction.highestBidderTeamId === userTeam.id || !currentPlayer || !canTeamBid(userTeam,currentPlayer,nextBid,game.players)} className="tap active:scale-[0.98] flex items-center justify-center gap-2 rounded-xl bg-rose-600 text-base font-black tabular-nums text-white disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-rose-200"><Hand className="h-5 w-5" />Bid ₹{nextBid.toFixed(2)}</button>
          <button onClick={passUserLot} className="tap active:scale-[0.98] rounded-xl border border-slate-700 bg-slate-800 text-sm font-bold text-slate-200 focus-visible:ring-2 focus-visible:ring-slate-300">Pass</button>
          <button onClick={resolveAuctionLot} aria-label="Skip this player and let the AI teams decide" className="tap active:scale-[0.98] flex items-center justify-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 text-sm font-bold text-amber-300 focus-visible:ring-2 focus-visible:ring-amber-200"><SkipForward className="h-4 w-4 shrink-0" />Skip</button>
        </div>
      </div>}

      {currentPlayer && (
        <div className="hidden gap-5 lg:grid lg:grid-cols-3">
          {/* Active Lot Card */}
          <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-slate-900 to-slate-950 p-5 shadow-xl lg:col-span-2">
            <div className="flex items-start justify-between">
              <div>
                <span className="rounded-md bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                  {currentPlayer.auctionSet}
                </span>
                <button
                  onClick={() => setSelectedPlayerId(currentPlayer.id)}
                  className="mt-2 block text-2xl font-black text-white hover:text-emerald-400"
                >
                  {currentPlayer.name}
                </button>
                <p className="text-xs text-slate-400">
                  {formatRole(currentPlayer.role)} • Age {currentPlayer.age} • {currentPlayer.nationality} • Base: ₹
                  {currentPlayer.basePriceCr.toFixed(2)} Cr
                </p>
                <div className="mt-2 flex gap-3 text-xs">
                  {(() => {
                    const known = getKnownRatings(game, currentPlayer.id);
                    return (
                      <>
                        <span className="text-sky-300 font-semibold">
                          BAT {known.exact ? getBattingRating(currentPlayer) : `${known.batMin}-${known.batMax}`}
                        </span>
                        <span className="text-amber-300 font-semibold">
                          BOWL {known.exact ? getBowlingRating(currentPlayer) : `${known.bowlMin}-${known.bowlMax}`}
                        </span>
                      </>
                    );
                  })()}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-center">
                <div className="text-[10px] font-bold uppercase text-emerald-300">OVR</div>
                <div className="text-2xl font-black text-emerald-400">{getKnownRatings(game, currentPlayer.id).displayOvr}</div>
              </div>
            </div>

            {/* Countdown Timer Bar */}
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${Math.min(100, (auction.timerSeconds / (game.rules?.seconds??10)) * 100)}%` }}
              />
            </div>

            <div className="my-4 grid min-h-[84px] grid-cols-2 items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
              <div className="min-w-0">
                <div className="text-xs text-slate-400">Current Bid</div>
                <div className="font-display text-3xl font-black tabular-nums text-amber-400">
                  ₹{auction.currentBidCr.toFixed(2)} Cr
                </div>
              </div>
              <div className="min-w-0 text-right">
                <div className="text-xs text-slate-400">Highest Bidder</div>
                <div className="mt-0.5 flex items-center justify-end gap-2">
                  {highestTeam && (
                    <span
                      className="scorebug-tag shrink-0 px-2.5 py-0.5 text-xs font-black text-white"
                      style={{ backgroundColor: highestTeam.primaryColor }}
                    >
                      {highestTeam.shortName}
                    </span>
                  )}
                  <span className="truncate text-base font-bold text-white sm:text-lg">
                    {highestTeam ? highestTeam.name : 'No bids yet'}
                  </span>
                </div>
              </div>
            </div>

            {/* Compact Bid Ticker */}
            <div className="mb-4 min-h-[34px] rounded-xl border border-slate-800/80 bg-slate-950/50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bid Ticker</span>
                {auction.bidHistory.length === 0 ? (
                  <span className="text-slate-500">Opening floor — waiting for first paddle</span>
                ) : (
                  auction.bidHistory
                    .slice(-4)
                    .reverse()
                    .map((b, idx) => {
                      const t = game.teams[b.teamId];
                      return (
                        <span
                          key={`${b.teamId}-${b.amountCr}-${idx}`}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold tabular-nums ${
                            idx === 0
                              ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                              : 'bg-slate-900 text-slate-300'
                          }`}
                        >
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ backgroundColor: t?.primaryColor ?? '#64748b' }}
                          />
                          {t?.shortName ?? b.teamId} ₹{b.amountCr.toFixed(2)} Cr
                        </span>
                      );
                    })
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                onClick={placeUserBid}
                disabled={auction.highestBidderTeamId === userTeam.id || !currentPlayer || !canTeamBid(userTeam,currentPlayer,nextBid,game.players)}
                className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-bold tabular-nums text-white shadow-lg shadow-rose-950/40 transition hover:bg-rose-500 disabled:opacity-40"
              >
                <Hand className="h-4 w-4 shrink-0" /> Bid ₹{nextBid.toFixed(2)} Cr
              </button>
              <button
                onClick={passUserLot}
                className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                Pass
              </button>
              <button
                onClick={resolveAuctionLot}
                className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/25"
              >
                <SkipForward className="h-4 w-4 shrink-0" /> Skip Player
              </button>
            </div>
          </div>

          {/* 10-Team Purse Tracker */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Franchise Purses</h3>
            <div className="space-y-2 text-xs">
              {Object.values(game.teams).map((t) => {
                const ov = t.squadIds.filter((id) => game.players[id]?.isOverseas).length;
                const pursePct = Math.max(0, Math.min(100, (t.finances.purseRemainingCr / t.finances.salaryCapCr) * 100));
                return (
                  <div
                    key={t.id}
                    className={`rounded-lg px-2.5 py-2 ${
                      t.id === userTeam.id
                        ? 'border border-rose-500/40 bg-rose-500/10 font-bold text-white'
                        : 'bg-slate-950/50 text-slate-300'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-bold">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: t.primaryColor }}
                        />
                        {t.shortName}
                      </span>
                      <span className="tabular-nums text-[11px]">
                        {t.squadIds.length}/25 ({ov} OS) • ₹{t.finances.purseRemainingCr.toFixed(1)} Cr
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${pursePct}%`, backgroundColor: t.primaryColor }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Right-to-Match (RTM) Modal */}
      {auction.awaitingRtmTeamId && currentPlayer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#0D1424] p-5 shadow-2xl">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
              Right to Match (RTM)
            </div>
            <h3 className="mt-1 font-display text-2xl font-extrabold uppercase text-white">
              {currentPlayer.name}
            </h3>
            <p className="mt-1 text-xs text-slate-300">
              Previous club:{' '}
              <span className="font-bold text-white">
                {game.teams[auction.awaitingRtmTeamId]?.name}
              </span>{' '}
              ({auction.rtmRemainingByTeam[auction.awaitingRtmTeamId] ?? 0} RTM left) • Winning bidder:{' '}
              <span className="font-bold text-white">
                {highestTeam?.shortName}
              </span>{' '}
              at <span className="font-bold text-amber-300 tabular-nums">₹{auction.currentBidCr.toFixed(2)} Cr</span>
            </p>

            {auction.rtmStage === 'AWAITING_INVOKE' && (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-slate-400">
                  Do you want to invoke your RTM card? If you invoke, {highestTeam?.shortName} may name one final raise before you decide whether to match.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => respondRtmInvoke(true)}
                    className="h-10 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500"
                  >
                    Invoke RTM
                  </button>
                  <button
                    onClick={() => respondRtmInvoke(false)}
                    className="h-10 rounded-xl border border-slate-700 bg-slate-800 px-4 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

            {auction.rtmStage === 'AWAITING_RAISE' && (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-slate-400">
                  {game.teams[auction.awaitingRtmTeamId]?.shortName} invoked RTM! You may name ONE final raise (or keep ₹{auction.currentBidCr.toFixed(2)} Cr).
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 0.5, 1, 2].map((inc) => {
                    const val = Number((auction.currentBidCr + inc).toFixed(2));
                    return (
                      <button
                        key={inc}
                        onClick={() => setRtmRaiseInput(val.toFixed(2))}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-200 hover:border-amber-400"
                      >
                        {inc === 0 ? 'Keep' : `+₹${inc} Cr`} (₹{val.toFixed(2)})
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.25"
                    min={auction.currentBidCr}
                    value={rtmRaiseInput || auction.currentBidCr.toFixed(2)}
                    onChange={(e) => setRtmRaiseInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold tabular-nums text-white"
                  />
                  <button
                    onClick={() => {
                      const val = Number(rtmRaiseInput || auction.currentBidCr);
                      submitRtmRaise(Number.isFinite(val) ? val : auction.currentBidCr);
                      setRtmRaiseInput('');
                    }}
                    className="shrink-0 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    Confirm Price
                  </button>
                </div>
              </div>
            )}

            {auction.rtmStage === 'AWAITING_MATCH' && (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-slate-400">
                  {highestTeam?.shortName} raised the final price to{' '}
                  <span className="font-bold text-amber-300 tabular-nums">₹{auction.currentBidCr.toFixed(2)} Cr</span>. Match to sign {currentPlayer.name}?
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => respondRtmMatch(true)}
                    className="h-10 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Match ₹{auction.currentBidCr.toFixed(2)} Cr
                  </button>
                  <button
                    onClick={() => respondRtmMatch(false)}
                    className="h-10 rounded-xl border border-slate-700 bg-slate-800 px-4 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
