import React, { useState } from 'react';
import { Trophy, Calendar, BarChart3, FileText } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { sortStandings } from '../../engine/seasonEngine';
import { Card, ScorebugTag } from '../components/kit';

export const FixturesStandingsScreen: React.FC = () => {
  const { game, setActiveMatchFixtureId, setActiveTab, setSelectedPlayerId } = useGameStore();
  const [tab, setTab] = useState<'STANDINGS' | 'FIXTURES' | 'STATS'>('STANDINGS');
  const [onlyMyTeam, setOnlyMyTeam] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<'CURRENT' | number>('CURRENT');

  if (!game) return null;
  const pastEntry = selectedSeason !== 'CURRENT'
    ? (game.history ?? []).find((h) => h.seasonNumber === selectedSeason) ?? null
    : null;
  const sorted = pastEntry?.standings ? sortStandings(pastEntry.standings) : sortStandings(game.standings);
  const playoffs = game.fixtures.filter((f) => f.stage !== 'LEAGUE');
  const displayedFixtures = game.fixtures.filter(
    (f) => !onlyMyTeam || f.homeTeamId === game.userTeamId || f.awayTeamId === game.userTeamId
  );

  const allPlayers = Object.values(game.players).filter((p) => !p.isRetired);
  const topRuns = [...allPlayers].sort((a, b) => b.seasonStats.runs - a.seasonStats.runs).slice(0, 10);
  const topWkts = [...allPlayers].sort((a, b) => b.seasonStats.wickets - a.seasonStats.wickets).slice(0, 10);

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setTab('STANDINGS')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'STANDINGS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
          }`}
        >
          <Trophy className="h-3.5 w-3.5" /> Points Table & Playoffs
        </button>
        <button
          onClick={() => setTab('FIXTURES')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'FIXTURES' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" /> All Matches & Scorecards ({game.fixtures.filter((f) => f.played).length}/{game.fixtures.length})
        </button>
        <button
          onClick={() => setTab('STATS')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'STATS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300'
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" /> Orange & Purple Cap
        </button>

        {(game.history?.length ?? 0) > 0 && (
          <select
            aria-label="Browse season"
            value={String(selectedSeason)}
            onChange={(e) => setSelectedSeason(e.target.value === 'CURRENT' ? 'CURRENT' : Number(e.target.value))}
            className="ml-auto rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-slate-200"
          >
            <option value="CURRENT">Current Season (S{game.clock.seasonNumber})</option>
            {[...(game.history ?? [])]
              .sort((a, b) => b.seasonNumber - a.seasonNumber)
              .map((h) => (
                <option key={h.seasonNumber} value={String(h.seasonNumber)}>
                  Season {h.seasonNumber} Archive
                </option>
              ))}
          </select>
        )}
      </div>

      {pastEntry && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold text-amber-300">
              Season {pastEntry.seasonNumber} Archive • Champion: {game.teams[pastEntry.championTeamId]?.name ?? pastEntry.championTeamId} • Runner-Up: {game.teams[pastEntry.runnerUpTeamId]?.name ?? pastEntry.runnerUpTeamId}
            </div>
            <div className="text-slate-300">Your finish: #{pastEntry.userFinishPosition}</div>
          </div>
          {pastEntry.playoffResults && pastEntry.playoffResults.length > 0 && (
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {pastEntry.playoffResults.map((po, i) => (
                <div key={i} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-xs">
                  <span className="font-bold text-emerald-300">{po.stage}: </span>
                  <span className="text-slate-300">{po.summary}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'STANDINGS' && (
        <div className="space-y-5">
          <div className="space-y-2 lg:hidden">
            {sorted.map((row, idx) => {
              const t = game.teams[row.teamId];
              const isUser = row.teamId === game.userTeamId;
              return <details key={row.teamId} className={`rounded-xl border p-3 ${isUser ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/90'}`}>
                <summary className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 flex cursor-pointer list-none items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2"><b className="text-sm text-slate-400">#{idx + 1}</b><span className="truncate text-sm font-bold text-white">{t.name}</span></span>
                  <span className="shrink-0 rounded-lg bg-slate-950 px-2.5 py-1 text-sm font-black text-emerald-300">{row.points} pts</span>
                </summary>
                <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-800 pt-2 text-xs text-slate-300"><span>Played <b>{row.played}</b></span><span>Won <b className="text-emerald-300">{row.won}</b></span><span>Lost <b className="text-rose-300">{row.lost}</b></span><span className="col-span-3">NRR <b className={row.nrr >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{row.nrr >= 0 ? '+' : ''}{row.nrr.toFixed(3)}</b></span><span className="col-span-3 flex items-center gap-1">Form {row.recentForm.map((form, i) => <b key={i} className={`rounded px-2 py-1 ${form === 'W' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>{form}</b>)}</span></div>
              </details>;
            })}
          </div>
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90 lg:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Franchise</th>
                  <th className="px-3 py-2.5 text-right">P</th>
                  <th className="px-3 py-2.5 text-right">W</th>
                  <th className="px-3 py-2.5 text-right">L</th>
                  <th className="px-3 py-2.5 text-right">NRR</th>
                  <th className="px-3 py-2.5 text-right">Pts</th>
                  <th className="px-3 py-2.5 text-right">Form</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sorted.map((row, idx) => {
                  const t = game.teams[row.teamId];
                  const isUser = row.teamId === game.userTeamId;
                  return (
                    <tr
                      key={row.teamId}
                      className={`${isUser ? 'bg-emerald-500/10 font-bold text-emerald-300' : ''} ${
                        idx === 3 ? 'border-b-2 border-amber-500/40' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5">{idx + 1}</td>
                      <td className="px-3 py-2.5">{t.name}</td>
                      <td className="px-3 py-2.5 text-right">{row.played}</td>
                      <td className="px-3 py-2.5 text-right">{row.won}</td>
                      <td className="px-3 py-2.5 text-right">{row.lost}</td>
                      <td className="px-3 py-2.5 text-right">{row.nrr >= 0 ? `+${row.nrr.toFixed(3)}` : row.nrr.toFixed(3)}</td>
                      <td className="px-3 py-2.5 text-right font-black">{row.points}</td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          {row.recentForm.map((f, i) => (
                            <span
                              key={i}
                              className={`rounded px-1.5 py-0.5 text-xs lg:text-[10px] font-bold ${
                                f === 'W' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Standings & NRR Race Chart */}
          <Card className="hidden p-4 lg:block">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ScorebugTag>RACE</ScorebugTag>
                <h3 className="font-display text-base font-bold uppercase tracking-wider text-white">
                  Standings &amp; NRR Race
                </h3>
              </div>
              <span className="text-xs text-slate-400">Top 4 qualify for Playoffs</span>
            </div>
            <div className="space-y-2">
              {(() => {
                const maxPts = Math.max(4, ...sorted.map((r) => r.points));
                return sorted.map((row, idx) => {
                  const t = game.teams[row.teamId];
                  const pct = Math.max(4, Math.round((row.points / maxPts) * 100));
                  const isTop4 = idx < 4;
                  const nrrStr = `${row.nrr >= 0 ? '+' : ''}${row.nrr.toFixed(3)}`;
                  return (
                    <div
                      key={row.teamId}
                      className={`grid grid-cols-[26px_54px_1fr_52px_68px] items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${
                        idx === 3 ? 'border-b border-dashed border-amber-500/50 pb-2.5' : ''
                      } ${row.teamId === game.userTeamId ? 'bg-rose-500/10 font-bold' : 'bg-slate-950/40'}`}
                    >
                      <span className={`tabular-nums font-bold ${isTop4 ? 'text-amber-400' : 'text-slate-500'}`}>
                        #{idx + 1}
                      </span>
                      <span className="font-bold text-white">{t?.shortName}</span>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: t?.primaryColor ?? '#e11d48',
                          }}
                        />
                      </div>
                      <span className="text-right font-bold tabular-nums text-white">{row.points} pts</span>
                      <span
                        className={`text-right font-semibold tabular-nums ${
                          row.nrr >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {nrrStr}
                      </span>
                    </div>
                  );
                });
              })()}
            </div>
          </Card>

          {/* Playoffs & Final Bracket (always visible — projected during League, live during Playoffs) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-amber-400">
              {playoffs.length > 0 ? 'Playoffs & Final Bracket' : 'Projected Playoffs & Final Bracket (Top 4 Qualify)'}
            </h3>
            {playoffs.length > 0 ? (
              <div className="grid gap-3 lg:grid-cols-4">
                {playoffs.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      setActiveMatchFixtureId(f.id);
                      setActiveTab('MATCH_CENTER');
                    }}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-left text-xs hover:border-emerald-500"
                  >
                    <div className="font-bold text-amber-300">{f.stage.replace('_', ' ')}</div>
                    <div className="mt-1 font-semibold text-white">
                      {game.teams[f.homeTeamId]?.shortName} vs {game.teams[f.awayTeamId]?.shortName}
                    </div>
                    <div className="mt-1 text-slate-400">
                      {f.played ? f.result?.marginText : `Day ${f.day}`}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="grid gap-3 lg:grid-cols-4 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <div className="font-bold text-amber-300">QUALIFIER 1 (Day 79)</div>
                  <div className="mt-1 text-white">
                    #1 {game.teams[sorted[0].teamId]?.shortName} vs #2 {game.teams[sorted[1].teamId]?.shortName}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <div className="font-bold text-amber-300">ELIMINATOR (Day 80)</div>
                  <div className="mt-1 text-white">
                    #3 {game.teams[sorted[2].teamId]?.shortName} vs #4 {game.teams[sorted[3].teamId]?.shortName}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <div className="font-bold text-amber-300">QUALIFIER 2 (Day 82)</div>
                  <div className="mt-1 text-slate-400">Loser Q1 vs Winner Eliminator</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <div className="font-bold text-emerald-400">IPL FINAL (Day 84)</div>
                  <div className="mt-1 text-slate-400">Winner Q1 vs Winner Q2</div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'FIXTURES' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setOnlyMyTeam(false)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                !onlyMyTeam ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300 border border-slate-700'
              }`}
            >
              All Matches ({game.fixtures.length})
            </button>
            <button
              onClick={() => setOnlyMyTeam(true)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                onlyMyTeam ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300 border border-slate-700'
              }`}
            >
              {game.teams[game.userTeamId].shortName} Matches Only
            </button>
          </div>
          <div className="grid gap-2.5 lg:grid-cols-2">
            {displayedFixtures.map((f) => {
              const res = f.result;
              return (
                <button
                  key={f.id}
                  onClick={() => {
                    setActiveMatchFixtureId(f.id);
                    setActiveTab('MATCH_CENTER');
                  }}
                  className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 text-left sm:flex-row sm:items-center sm:justify-between text-xs hover:border-emerald-500/50"
                >
                  <div>
                    <div className="text-xs text-slate-400">
                      Match #{f.matchNumber} ({f.stage.replace('_', ' ')}) • Day {f.day} • {game.venues[f.venueId]?.city}
                    </div>
                    <div className="mt-0.5 font-bold text-white">
                      {game.teams[f.homeTeamId]?.shortName} (H) vs {game.teams[f.awayTeamId]?.shortName} (A)
                    </div>
                    {res && (
                      <div className="mt-1 text-xs text-slate-300">
                        {game.teams[res.innings1.battingTeamId]?.shortName} {res.innings1.totalRuns}/{res.innings1.wickets} ({res.innings1.oversText}) •{' '}
                        {game.teams[res.innings2.battingTeamId]?.shortName} {res.innings2.totalRuns}/{res.innings2.wickets} ({res.innings2.oversText})
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    {f.played && res ? (
                      <div className="flex items-center justify-between gap-2 text-left sm:block sm:text-right">
                        <div className="font-semibold text-emerald-400">{res.marginText}</div>
                          <span className="inline-flex min-h-11 items-center gap-1 rounded bg-sky-500/20 px-2 py-0.5 text-xs font-bold text-sky-300">
                          <FileText className="h-3 w-3" /> Scorecard
                        </span>
                      </div>
                    ) : (
                      <span className="rounded bg-slate-800 px-2 py-1 text-slate-300">Upcoming</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'STATS' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-orange-400">Orange Cap Race (Runs)</h3>
            <div className="space-y-1.5 text-xs">
              {topRuns.map((p, i) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlayerId(p.id)}
                  className="flex w-full items-center justify-between rounded bg-slate-950/50 px-3 py-2 text-left hover:bg-slate-800"
                >
                  <span>
                    {i + 1}. <span className="font-semibold text-white">{p.name}</span>{' '}
                    <span className="text-slate-400">({game.teams[p.contract.teamId ?? '']?.shortName ?? 'FA'})</span>
                  </span>
                  <span className="font-bold text-orange-300">
                    {p.seasonStats.runs} ({p.seasonStats.innings} inn)
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-purple-400">Purple Cap Race (Wickets)</h3>
            <div className="space-y-1.5 text-xs">
              {topWkts.map((p, i) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlayerId(p.id)}
                  className="flex w-full items-center justify-between rounded bg-slate-950/50 px-3 py-2 text-left hover:bg-slate-800"
                >
                  <span>
                    {i + 1}. <span className="font-semibold text-white">{p.name}</span>{' '}
                    <span className="text-slate-400">({game.teams[p.contract.teamId ?? '']?.shortName ?? 'FA'})</span>
                  </span>
                  <span className="font-bold text-purple-300">
                    {p.seasonStats.wickets} wkts
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
