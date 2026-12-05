import React, { useEffect, useRef, useState } from 'react';
import { Gavel, FastForward, Hand, SkipForward, Check, Sparkles, List, X } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getBattingRating, getBowlingRating, getPlayerOverall } from '../../engine/playerUtils';
import { getBidIncrement, RETENTION_SLABS_CR, UNCAPPED_RETENTION_CR } from '../../engine/auctionEngine';

export const AuctionScreen: React.FC = () => {
  const {
    game,
    toggleRetention,
    confirmRetentions,
    placeUserBid,
    passUserLot,
    tickAiAuction,
    resolveAuctionLot,
    skipToAuctionPlayer,
    simEntireAuction,
    setSelectedPlayerId,
  } = useGameStore();

  const auction = game?.auction;
  const prevSoldCountRef = useRef<number>(auction?.soldLog.length ?? 0);
  const [soldBanner, setSoldBanner] = useState<{ playerName: string; teamShort: string; teamColor: string; priceCr: number } | null>(null);
  const [showAllLots, setShowAllLots] = useState(false);
  const [lotSearch, setLotSearch] = useState('');
  const [lotSetFilter, setLotSetFilter] = useState('ALL');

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
  }, [auction?.soldLog.length, auction, game]);

  useEffect(() => {
    if (!auction?.isActive || auction.phase === 'RETENTION' || auction.phase === 'COMPLETED') return;
    const t = setInterval(() => {
      tickAiAuction();
    }, 900);
    return () => clearInterval(t);
  }, [auction?.isActive, auction?.phase, tickAiAuction]);

  if (!game || !auction) return null;

  const userTeam = game.teams[game.userTeamId];

  if (auction.phase === 'COMPLETED' || !auction.isActive) {
    return (
      <div className="space-y-4 animate-slide-up">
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

    return (
      <div className="space-y-4 animate-slide-up">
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
          <button
            onClick={confirmRetentions}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
          >
            <Check className="h-4 w-4" /> Confirm Retentions & Enter Auction ({retainedIds.length}/{maxRetain})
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
                  <div className="text-base font-black text-emerald-400">{getPlayerOverall(p)}</div>
                  <div className={`text-[10px] font-bold uppercase ${kept ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {kept ? 'RETAINED' : 'RELEASED'}
                  </div>
                </div>
              </button>
            );
          })}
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
    <div className="space-y-5 animate-slide-up">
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
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-slate-400">
                  <tr>
                    <th className="px-2 py-2">#</th>
                    <th className="px-2 py-2">Player</th>
                    <th className="px-2 py-2">Set</th>
                    <th className="px-2 py-2">Role</th>
                    <th className="px-2 py-2 text-center">OVR</th>
                    <th className="px-2 py-2 text-right">Base</th>
                    <th className="px-2 py-2 text-right">Action / Status</th>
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
                          <td className="px-2 py-2 text-slate-500">{idx + 1}</td>
                          <td className="px-2 py-2">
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
                          <td className="px-2 py-2 text-[10px] font-semibold text-amber-300">{p.auctionSet}</td>
                          <td className="px-2 py-2 text-slate-300">{formatRole(p.role)}</td>
                          <td className="px-2 py-2 text-center font-bold text-emerald-400">{getPlayerOverall(p)}</td>
                          <td className="px-2 py-2 text-right text-slate-300">₹{p.basePriceCr.toFixed(2)} Cr</td>
                          <td className="px-2 py-2 text-right">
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
              </table>
            </div>
          </div>
        </div>
      )}

      {currentPlayer && (
        <div className="grid gap-5 lg:grid-cols-3">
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
                  <span className="text-sky-300 font-semibold">BAT {getBattingRating(currentPlayer)}</span>
                  <span className="text-amber-300 font-semibold">BOWL {getBowlingRating(currentPlayer)}</span>
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-center">
                <div className="text-[10px] font-bold uppercase text-emerald-300">OVR</div>
                <div className="text-2xl font-black text-emerald-400">{getPlayerOverall(currentPlayer)}</div>
              </div>
            </div>

            {/* Countdown Timer Bar */}
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${Math.min(100, (auction.timerSeconds / 10) * 100)}%` }}
              />
            </div>

            <div className="my-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
              <div>
                <div className="text-xs text-slate-400">Current Bid</div>
                <div key={auction.currentBidCr} className="animate-boundary-pop text-3xl font-black text-amber-400">
                  ₹{auction.currentBidCr.toFixed(2)} Cr
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400">Highest Bidder</div>
                <div className="mt-0.5 flex items-center justify-end gap-2">
                  {highestTeam && (
                    <span
                      className="rounded px-2 py-0.5 text-xs font-black text-white"
                      style={{ backgroundColor: highestTeam.primaryColor }}
                    >
                      {highestTeam.shortName}
                    </span>
                  )}
                  <span className="text-lg font-bold text-white">
                    {highestTeam ? highestTeam.name : 'No bids yet'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={placeUserBid}
                disabled={auction.highestBidderTeamId === userTeam.id}
                className="animate-pulse-ring inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:animate-none"
              >
                <Hand className="h-4 w-4" /> Bid ₹{nextBid.toFixed(2)} Cr
              </button>
              <button
                onClick={passUserLot}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-300 hover:bg-slate-700"
              >
                Pass
              </button>
              <button
                onClick={resolveAuctionLot}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                <SkipForward className="h-4 w-4" /> Skip Player
              </button>
            </div>
          </div>

          {/* 10-Team Purse Tracker */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Franchise Purses</h3>
            <div className="space-y-1.5 text-xs">
              {Object.values(game.teams).map((t) => {
                const ov = t.squadIds.filter((id) => game.players[id]?.isOverseas).length;
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 ${
                      t.id === userTeam.id ? 'bg-emerald-500/15 font-bold text-emerald-300' : 'bg-slate-950/40 text-slate-300'
                    }`}
                  >
                    <span>{t.shortName}</span>
                    <span>
                      {t.squadIds.length}/25 ({ov} OS) • ₹{t.finances.purseRemainingCr.toFixed(1)} Cr
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
