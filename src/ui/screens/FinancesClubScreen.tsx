import {commercialForecast} from '../../engine/career'
import {MarketHistory} from '../components/AuctionDesk'
import {Office} from '../components/ManagerPanels'
import React from 'react';
import { Wallet, Building2, Award, Download } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { exportDatabasePack } from '../../data/dbLoader';

export const FinancesClubScreen: React.FC<{ initialSubTab?: 'FINANCES' | 'CLUB' }> = ({ initialSubTab = 'FINANCES' }) => {
  const { game, upgradeTeamFacility, switchUserClub } = useGameStore();
  if (!game) return null;

  const team = game.teams[game.userTeamId];
  const fin = team.finances;

  const {sponsor,shop,expenses}=commercialForecast(game,team)
  const totalRev = sponsor+shop+ fin.centralRightsCr + fin.sponsorRevenueCr + fin.merchandiseCr + fin.ticketRevenueCr + fin.prizeMoneyCr;
  const totalExp = expenses+ fin.playerWagesCr + fin.staffWagesCr + fin.facilityUpkeepCr;

  const handleDownloadPack = () => {
    const json = exportDatabasePack(game.teams, game.venues, game.players);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ipl-manager-db-s${game.clock.seasonNumber}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <Office s={game}/>
      <MarketHistory s={game}/>
      {initialSubTab === 'FINANCES' ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400">
                <Wallet className="h-4 w-4 text-emerald-400" /> Financial Summary
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between"><span>Club Cash Balance</span><span className="font-bold text-emerald-400">₹{fin.clubBalanceCr.toFixed(2)} Cr</span></div>
                <div className="flex justify-between"><span>Auction Salary Cap Remaining</span><span className="font-bold text-white">₹{fin.purseRemainingCr.toFixed(2)} / {fin.salaryCapCr} Cr</span></div>
                <div className="border-t border-slate-800 my-2" />
                <div className="flex justify-between text-slate-300"><span>Central Rights</span><span>+₹{fin.centralRightsCr.toFixed(2)} Cr</span></div>
                <div className="flex justify-between text-slate-300"><span>Sponsors & Merch</span><span>+₹{(fin.sponsorRevenueCr + fin.merchandiseCr+sponsor+shop).toFixed(2)} Cr</span></div>
                <div className="flex justify-between text-slate-300"><span>Ticket Sales (Season)</span><span>+₹{fin.ticketRevenueCr.toFixed(2)} Cr</span></div>
                <div className="flex justify-between text-rose-300"><span>Player & Staff Wages</span><span>-₹{(fin.playerWagesCr + fin.staffWagesCr).toFixed(2)} Cr</span></div>
                <div className="flex justify-between text-rose-300"><span>Facilities & operations</span><span>-₹{(fin.facilityUpkeepCr+expenses).toFixed(2)} Cr</span></div>
                <div className="border-t border-slate-800 my-2" />
                <div className="flex justify-between font-bold text-sm">
                  <span>Projected Net</span>
                  <span className={totalRev - totalExp >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {(totalRev - totalExp >= 0 ? '+' : '') + (totalRev - totalExp).toFixed(2)} Cr
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400">
                <Building2 className="h-4 w-4 text-sky-400" /> Franchise Facilities
              </h3>
              <div className="space-y-3">
                {(
                  [
                    ['trainingGround', 'Training Ground'],
                    ['academy', 'Youth Academy'],
                    ['medicalCenter', 'Medical Center'],
                    ['stadium', 'Home Stadium'],
                  ] as const
                ).map(([key, label]) => {
                  const lvl = team.facilities[key];
                  const cost = lvl * 8;
                  return (
                    <div key={key} className="flex items-center justify-between rounded-lg bg-slate-950/60 p-3 text-xs">
                      <div>
                        <div className="font-bold text-white">{label}</div>
                        <div className="text-slate-400">Level {lvl} / 5</div>
                      </div>
                      <button
                        disabled={lvl >= 5 || fin.clubBalanceCr < cost}
                        onClick={() => upgradeTeamFacility(key)}
                        className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                      >
                        {lvl >= 5 ? 'MAX' : `Upgrade (₹${cost} Cr)`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400">
                <Award className="h-4 w-4 text-amber-400" /> League Records & History
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span>Highest Team Score</span>
                  <span className="font-bold text-white">
                    {game.records.highestTeamScore
                      ? `${game.records.highestTeamScore.runs}/${game.records.highestTeamScore.wickets} (${game.teams[game.records.highestTeamScore.teamId]?.shortName})`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Highest Individual Score</span>
                  <span className="font-bold text-white">
                    {game.records.highestIndividualScore
                      ? `${game.records.highestIndividualScore.runs} (${game.players[game.records.highestIndividualScore.playerId]?.name})`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Best Bowling</span>
                  <span className="font-bold text-white">
                    {game.records.bestBowling
                      ? `${game.records.bestBowling.wickets}/${game.records.bestBowling.runs} (${game.players[game.records.bestBowling.playerId]?.name})`
                      : '—'}
                  </span>
                </div>
              </div>

              {game.history.length > 0 && (
                <div className="mt-4 border-t border-slate-800 pt-3">
                  <div className="mb-2 text-xs font-bold text-slate-400">Past Seasons</div>
                  <div className="space-y-2 text-xs">
                    {game.history.map((h) => (
                      <div key={h.seasonNumber} className="rounded bg-slate-950/60 px-2.5 py-2">
                        <div className="flex justify-between">
                          <span>Season {h.seasonNumber}</span>
                          <span className="font-bold text-amber-300">
                            {game.teams[h.championTeamId]?.shortName} Champions (You: #{h.userFinishPosition})
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs lg:text-[11px] text-slate-400">
                          {h.emergingPlayerId && (
                            <span>Emerging: <b className="text-slate-200">{game.players[h.emergingPlayerId]?.name}</b></span>
                          )}
                          {h.bestEconomyPlayerId && (
                            <span>Best Econ: <b className="text-slate-200">{game.players[h.bestEconomyPlayerId]?.name}</b> ({h.bestEconomy})</span>
                          )}
                          {h.bestStrikeRatePlayerId && (
                            <span>Best SR: <b className="text-slate-200">{game.players[h.bestStrikeRatePlayerId]?.name}</b> ({h.bestStrikeRate})</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Achievements & Hall of Fame */}
              <div className="mt-4 border-t border-slate-800 pt-3 space-y-3">
                <div>
                  <div className="mb-1.5 text-xs font-bold text-slate-400">Achievements ({game.achievements.length})</div>
                  {game.achievements.length === 0 ? (
                    <div className="text-xs text-slate-500">No achievements unlocked yet.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {game.achievements.map((id) => (
                        <span key={id} className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs lg:text-[11px] font-bold text-amber-300">
                          {id.replace(/_/g, ' ')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <div className="mb-1.5 text-xs font-bold text-slate-400">
                    Hall of Fame ({game.hallOfFameIds?.length ?? 0})
                  </div>
                  {!game.hallOfFameIds || game.hallOfFameIds.length === 0 ? (
                    <div className="text-xs text-slate-500">No retirees inducted yet.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {game.hallOfFameIds.map((pid) => (
                        <span key={pid} className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-xs lg:text-[11px] font-bold text-sky-300">
                          {game.players[pid]?.name ?? pid}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
              <div>
                <h3 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-400">Database & Modding</h3>
                <p className="mb-3 text-xs text-slate-400">
                  Export the full JSON database pack (teams, venues, and all players) to customize names or share community packs.
                </p>
                <button
                  onClick={handleDownloadPack}
                  className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" /> Export Database JSON Pack
                </button>
              </div>

              <div className="border-t border-slate-800 pt-4">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">Career Job Offers</h3>
                <div className="flex flex-wrap gap-1.5">
                  {Object.values(game.teams)
                    .filter((t) => t.id !== game.userTeamId)
                    .map((t) => (
                      <button
                        key={t.id}
                        onClick={() => switchUserClub(t.id)}
                        className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:border-emerald-500"
                      >
                        Join {t.shortName}
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
