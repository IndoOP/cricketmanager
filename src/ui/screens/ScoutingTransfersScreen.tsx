import React, { useState } from 'react';
import { Search, Bookmark, ArrowLeftRight, UserPlus, Radar, ArrowUpCircle, Mail, X, CheckCircle2 } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getPlayerOverall } from '../../engine/playerUtils';
import { PlayerRow } from '../components/PlayerRow';
import { TagChips } from '../components/TagChips';

export const ScoutingTransfersScreen: React.FC = () => {
  const {
    game,
    assignScoutPool,
    upgradeScout,
    scoutPlayerNow,
    toggleShortlist,
    proposeTrade,
    respondToTradeOffer,
    signInjuryCover,
    setSelectedPlayerId,
  } = useGameStore();
  const [subTab, setSubTab] = useState<'SCOUTING' | 'SHORTLIST' | 'TRADES'>('SCOUTING');
  const [searchQuery, setSearchQuery] = useState('');

  const otherTeams = game ? Object.values(game.teams).filter((t) => t.id !== game.userTeamId) : [];
  const [targetTeamId, setTargetTeamId] = useState<string>(otherTeams[0]?.id ?? '');
  const [offeredId, setOfferedId] = useState<string>('');
  const [requestedId, setRequestedId] = useState<string>('');
  const [cashCr, setCashCr] = useState<number>(0);

  if (!game) return null;
  const userTeam = game.teams[game.userTeamId];
  const freePool = game.domesticPoolIds
    .map((id) => game.players[id])
    .filter((p) => p && !p.isRetired && p.contract.teamId === null)
    .filter((p) => (subTab === 'SHORTLIST' ? game.shortlistIds.includes(p.id) : true))
    .filter((p) => p.name.toLowerCase().includes(searchQuery.toLowerCase()))
    .slice(0, 60);

  const targetTeam = game.teams[targetTeamId] ?? otherTeams[0];
  const incomingOffers = game.tradeProposals.filter(
    (tr) => tr.toTeamId === game.userTeamId && tr.status === 'PENDING'
  );

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setSubTab('SCOUTING')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'SCOUTING' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
          }`}
        >
          <Search className="h-3.5 w-3.5" /> Scouting Network
        </button>
        <button
          onClick={() => setSubTab('SHORTLIST')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'SHORTLIST' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
          }`}
        >
          <Bookmark className="h-3.5 w-3.5" /> Shortlist ({game.shortlistIds.length})
        </button>
        <button
          onClick={() => setSubTab('TRADES')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'TRADES' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" /> Trade Window ({game.tradeWindowOpen ? 'Open' : 'Closed'})
        </button>
      </div>

      {subTab !== 'TRADES' ? (
        <div className="space-y-5">
          {/* Scouts */}
          <div className="grid gap-3 lg:grid-cols-3">
            {userTeam.scouts.map((sc) => (
              <div key={sc.id} className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-bold text-white text-sm">{sc.name}</div>
                    <div className="text-xs lg:text-[11px] text-slate-400">
                      Ability {sc.judgingAbility} • Potential {sc.judgingPotential}
                    </div>
                  </div>
                  <button
                    onClick={() => upgradeScout(sc.id)}
                    className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2 py-1 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
                    title="Upgrade Scout Network (₹1.5 Cr)"
                  >
                    <ArrowUpCircle className="h-3 w-3" /> +5 (₹1.5Cr)
                  </button>
                </div>
                <select
                  value={sc.assignedPool ?? 'RANJI'}
                  onChange={(e) => assignScoutPool(sc.id, e.target.value)}
                    className="mt-3 min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm lg:text-xs text-slate-200"
                >
                  <option value="RANJI">Ranji Trophy</option>
                  <option value="SMAT">Syed Mushtaq Ali Trophy</option>
                  <option value="U19">U19 Youth Circuit</option>
                  <option value="OVERSEAS_T20">Overseas T20 Leagues</option>
                </select>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Search domestic / overseas pool..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-h-11 lg:min-h-0 w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm lg:text-xs text-white"
            />
            <span className="text-xs text-slate-400">Showing {freePool.length} prospects</span>
          </div>

          <div className="space-y-2 lg:hidden">
            {freePool.map((player) => {
              const report = game.scoutReports[player.id];
              const shortlisted = game.shortlistIds.includes(player.id);
              const knowledge = report?.knowledgeLevel ?? 0;
              return <div key={player.id} className="rounded-xl border border-slate-800 bg-slate-900/80 p-2">
                <PlayerRow player={player} onClick={() => knowledge >= 80 && setSelectedPlayerId(player.id)} />
                <details className="mt-2 rounded-lg bg-slate-950/60 px-3">
                  <summary className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 cursor-pointer text-xs font-semibold text-sky-300">Scouting report · {knowledge}% known</summary>
                  <div className="grid grid-cols-2 gap-2 border-t border-slate-800 py-2 text-xs text-slate-300">
                    <span>Scout knowledge</span><span className="text-right font-bold text-sky-300">{knowledge}%</span>
                    <span>Estimated OVR</span><span className="text-right font-bold text-emerald-300">{report ? `${report.estimatedOverallMin}–${report.estimatedOverallMax}` : 'Unknown'}</span>
                    <span>Potential</span><span className="text-right font-bold text-amber-300">{report ? `${report.estimatedPotentialMin}–${report.estimatedPotentialMax}` : 'Unknown'}</span>
                    <span>Base price</span><span className="text-right">₹{player.basePriceCr.toFixed(2)} Cr</span>
                  </div>
                </details>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <button onClick={() => scoutPlayerNow(player.id)} disabled={knowledge >= 100} className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg bg-sky-500/20 text-xs font-bold text-sky-300 disabled:opacity-40"><Radar className="mr-1 inline h-4 w-4" />Scout</button>
                  <button onClick={() => toggleShortlist(player.id)} className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg text-xs font-bold ${shortlisted ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'}`}><Bookmark className="mr-1 inline h-4 w-4" />{shortlisted ? 'Saved' : 'Save'}</button>
                  <button onClick={() => signInjuryCover(player.id)} className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg bg-emerald-500/20 text-xs font-bold text-emerald-300"><UserPlus className="mr-1 inline h-4 w-4" />Sign</button>
                </div>
              </div>;
            })}
          </div>
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90 lg:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Player</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5 text-center">Age</th>
                  <th className="px-3 py-2.5">Knowledge</th>
                  <th className="px-3 py-2.5 text-center">Est. OVR</th>
                  <th className="px-3 py-2.5 text-center">Est. Potential</th>
                  <th className="px-3 py-2.5 text-right">Base</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {freePool.map((p) => {
                  const rep = game.scoutReports[p.id];
                  const isShort = game.shortlistIds.includes(p.id);
                  const knowledge = rep?.knowledgeLevel ?? 0;
                  return (
                    <tr key={p.id} className="hover:bg-slate-800/40">
                      <td className="px-3 py-2">
                        <button
                          onClick={() => knowledge >= 80 && setSelectedPlayerId(p.id)}
                          className="font-semibold text-white hover:text-emerald-400"
                        >
                          {p.name}
                        </button>
                        <div className="text-xs lg:text-[10px] text-slate-400">{p.nationality}</div>
                        <TagChips tags={p.tags} max={2} compact />
                      </td>
                      <td className="px-3 py-2 text-slate-300">{formatRole(p.role)}</td>
                      <td className="px-3 py-2 text-center">{p.age}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full ${knowledge >= 80 ? 'bg-emerald-500' : 'bg-amber-400'}`}
                              style={{ width: `${knowledge}%` }}
                            />
                          </div>
                          <span className="text-xs lg:text-[10px] text-slate-300">{knowledge}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center font-semibold text-sky-300">
                        {rep ? `${rep.estimatedOverallMin}–${rep.estimatedOverallMax}` : '?'}
                      </td>
                      <td className="px-3 py-2 text-center text-amber-300">
                        {rep ? `${rep.estimatedPotentialMin}–${rep.estimatedPotentialMax}` : '?'}
                      </td>
                      <td className="px-3 py-2 text-right">₹{p.basePriceCr.toFixed(2)} Cr</td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            onClick={() => scoutPlayerNow(p.id)}
                            disabled={knowledge >= 100}
                            className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-1 text-xs lg:text-[10px] font-bold text-sky-300 hover:bg-sky-500/30 disabled:opacity-40"
                            title="Run targeted scouting (+40% knowledge)"
                          >
                            <Radar className="h-3 w-3" /> Scout
                          </button>
                          <button
                            onClick={() => toggleShortlist(p.id)}
                            className={`rounded p-1 ${isShort ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'}`}
                            title="Shortlist"
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => signInjuryCover(p.id)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-1 text-xs lg:text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/30"
                          >
                            <UserPlus className="h-3 w-3" /> Sign
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          {/* Incoming offers to the user */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 mb-5">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              Incoming Trade Offers
            </h3>
            {incomingOffers.length === 0 ? (
              <p className="text-xs text-slate-500">No incoming trade offers.</p>
            ) : (
              <div className="space-y-2">
                {incomingOffers.map((tr) => {
                  const fromTeam = game.teams[tr.fromTeamId];
                  const offeredP = tr.offeredPlayerIds.map((id) => game.players[id]).filter(Boolean);
                  const requestedP = tr.requestedPlayerIds.map((id) => game.players[id]).filter(Boolean);
                  return (
                    <div key={tr.id} className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 mb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-white text-sm">
                            {fromTeam?.shortName} ⇄ You
                          </div>
                          <div className="text-xs lg:text-[10px] text-slate-400 mb-1">
                            {offeredP.map((p) => `You offer: ${p.name} (OVR ${getPlayerOverall(p)})`).join(' • ')}
                          </div>
                          <div className="text-xs lg:text-[10px] text-slate-400 mb-2">
                            {requestedP.map((p) => `They want: ${p.name} (OVR ${getPlayerOverall(p)})`).join(' • ')}
                          </div>
                          {tr.cashAdjustmentCr !== 0 && (
                            <div className="text-xs lg:text-[10px] text-slate-400 mb-2">
                              Cash:{' '}
                              {tr.cashAdjustmentCr > 0 ? '+' : ''}₹{tr.cashAdjustmentCr.toFixed(1)} Cr{' '}
                              {tr.cashAdjustmentCr > 0 ? 'from them' : 'from you'}
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => respondToTradeOffer(tr.id, true)}
                            className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded bg-emerald-500/20 px-3 py-1 text-xs lg:text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/30"
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Accept
                          </button>
                          <button
                            onClick={() => respondToTradeOffer(tr.id, false)}
                            className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded bg-rose-500/20 px-3 py-1 text-xs lg:text-[10px] font-bold text-rose-300 hover:bg-rose-500/30 border border-rose-500/30"
                          >
                            <X className="h-3 w-3 mr-1" /> Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">Propose Player / Cash Trade</h3>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Partner Franchise</label>
              <select
                value={targetTeam?.id ?? ''}
                onChange={(e) => {
                  setTargetTeamId(e.target.value);
                  setRequestedId('');
                }}
              className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white"
              >
                {otherTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (Purse: ₹{t.finances.purseRemainingCr.toFixed(1)} Cr)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Player You Offer</label>
              <select
                value={offeredId}
                onChange={(e) => setOfferedId(e.target.value)}
              className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white"
              >
                <option value="">-- Select Your Player --</option>
                {userTeam.squadIds.map((id) => {
                  const p = game.players[id];
                  return (
                    <option key={id} value={id}>
                      {p.name} ({formatRole(p.role)}, OVR {getPlayerOverall(p)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Player You Request</label>
              <select
                value={requestedId}
                onChange={(e) => setRequestedId(e.target.value)}
              className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white"
              >
                <option value="">-- Select Target Player --</option>
                {targetTeam?.squadIds.map((id) => {
                  const p = game.players[id];
                  return (
                    <option key={id} value={id}>
                      {p.name} ({formatRole(p.role)}, OVR {getPlayerOverall(p)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">Cash Adjustment (Cr, + means you pay)</label>
              <input
                type="number"
                step="0.5"
                value={cashCr}
                onChange={(e) => setCashCr(Number(e.target.value))}
                className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white"
              />
            </div>

            <button
              disabled={!offeredId || !requestedId || !game.tradeWindowOpen}
              onClick={() => {
                proposeTrade(targetTeam.id, [offeredId], [requestedId], cashCr);
                setOfferedId('');
                setRequestedId('');
                setCashCr(0);
              }}
              className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              Submit Trade Proposal
            </button>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Trade Log</h3>
            {game.tradeProposals.length === 0 ? (
              <p className="text-xs text-slate-500">No trade proposals submitted yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {game.tradeProposals.map((tr) => (
                  <div key={tr.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                    <div className="flex justify-between font-bold">
                      <span>
                        {game.teams[tr.fromTeamId]?.shortName} ⇄ {game.teams[tr.toTeamId]?.shortName}
                      </span>
                      <span className={tr.status === 'ACCEPTED' ? 'text-emerald-400' : 'text-rose-400'}>{tr.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

          {/* Incoming offers to the user */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
              Incoming Trade Offers
            </h3>
            {incomingOffers.length === 0 ? (
              <p className="text-xs text-slate-500">No incoming trade offers.</p>
            ) : (
              <div className="space-y-2">
                {incomingOffers.map((tr) => {
                  const fromTeam = game.teams[tr.fromTeamId];
                  const offeredP = tr.offeredPlayerIds.map((id) => game.players[id]).filter(Boolean);
                  const requestedP = tr.requestedPlayerIds.map((id) => game.players[id]).filter(Boolean);
                  return (
                    <div key={tr.id} className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 mb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-white text-sm">
                            {fromTeam?.shortName} ⇄ You
                          </div>
                          <div className="text-xs lg:text-[10px] text-slate-400 mb-1">
                            {offeredP.map((p) => `You offer: ${p.name} (OVR ${getPlayerOverall(p)})`).join(' • ')}
                          </div>
                          <div className="text-xs lg:text-[10px] text-slate-400 mb-2">
                            {requestedP.map((p) => `They want: ${p.name} (OVR ${getPlayerOverall(p)})`).join(' • ')}
                          </div>
                          {tr.cashAdjustmentCr !== 0 && (
                            <div className="text-xs lg:text-[10px] text-slate-400 mb-2">
                              Cash:{' '}
                              {tr.cashAdjustmentCr > 0 ? '+' : ''}₹{tr.cashAdjustmentCr.toFixed(1)} Cr{' '}
                              {tr.cashAdjustmentCr > 0 ? 'from them' : 'from you'}
                            </div>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => respondToTradeOffer(tr.id, true)}
                            className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded bg-emerald-500/20 px-3 py-1 text-xs lg:text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/30"
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Accept
                          </button>
                          <button
                            onClick={() => respondToTradeOffer(tr.id, false)}
                            className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded bg-rose-500/20 px-3 py-1 text-xs lg:text-[10px] font-bold text-rose-300 hover:bg-rose-500/30 border border-rose-500/30"
                          >
                            <X className="h-3 w-3 mr-1" /> Reject
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>)}
    </div>
  );
};
