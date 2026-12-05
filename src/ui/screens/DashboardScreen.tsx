import React from 'react';
import { Calendar, TrendingUp, AlertTriangle, Trophy, Flame, Users } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { sortStandings } from '../../engine/seasonEngine';
import { getTeamStrength } from '../../engine/playerUtils';

export const DashboardScreen: React.FC = () => {
  const { game, setActiveTab, setActiveMatchFixtureId, setSelectedPlayerId } = useGameStore();
  if (!game) return null;

  const team = game.teams[game.userTeamId];
  const sorted = sortStandings(game.standings);
  const userPos = sorted.findIndex((r) => r.teamId === team.id) + 1;
  const userRow = sorted.find((r) => r.teamId === team.id);
  const strength = getTeamStrength(team, game.players);

  const nextMatch = game.fixtures.find(
    (f) => !f.played && (f.homeTeamId === team.id || f.awayTeamId === team.id)
  );
  const opponent = nextMatch
    ? game.teams[nextMatch.homeTeamId === team.id ? nextMatch.awayTeamId : nextMatch.homeTeamId]
    : null;
  const nextVenue = nextMatch ? game.venues[nextMatch.venueId] : null;

  const injuredPlayers = team.squadIds
    .map((id) => game.players[id])
    .filter((p) => p && p.injury);

  const allPlayers = Object.values(game.players).filter((p) => !p.isRetired);
  const orangeLeader = [...allPlayers].sort((a, b) => b.seasonStats.runs - a.seasonStats.runs)[0];
  const purpleLeader = [...allPlayers].sort((a, b) => b.seasonStats.wickets - a.seasonStats.wickets)[0];
  const unreadCount = game.inbox.filter((m) => !m.isRead).length;

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>League Position</span>
            <Trophy className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white">#{userPos}</span>
            <span className="text-xs text-slate-400">
              {userRow?.points ?? 0} pts • NRR {(userRow?.nrr ?? 0) >= 0 ? '+' : ''}
              {(userRow?.nrr ?? 0).toFixed(3)}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Squad Strength</span>
            <Users className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-400">{strength.overall}</span>
            <span className="text-xs text-slate-400">
              BAT {strength.batting} • BOWL {strength.bowling}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Board Confidence</span>
            <TrendingUp className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white">{team.board.confidence}%</span>
            <span className="text-xs text-slate-400">Fan Mood {team.board.fanMood}%</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Purse / Balance</span>
            <Flame className="h-4 w-4 text-orange-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white">₹{team.finances.purseRemainingCr.toFixed(1)} Cr</span>
            <span className="text-xs text-slate-400">Club ₹{team.finances.clubBalanceCr.toFixed(1)} Cr</span>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Next Fixture */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400">
              <Calendar className="h-4 w-4 text-emerald-400" /> Next Match
            </h2>
            {nextMatch && (
              <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                Match #{nextMatch.matchNumber} • Day {nextMatch.day} ({nextMatch.stage.replace('_', ' ')})
              </span>
            )}
          </div>

          {nextMatch && opponent ? (
            <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-4">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-black text-white"
                  style={{ backgroundColor: team.primaryColor }}
                >
                  {team.shortName}
                </div>
                <div className="text-sm font-bold text-slate-400">VS</div>
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-black text-white"
                  style={{ backgroundColor: opponent.primaryColor }}
                >
                  {opponent.shortName}
                </div>
                <div>
                  <div className="font-bold text-white">
                    {team.name} vs {opponent.name}
                  </div>
                  <div className="text-xs text-slate-400">
                    {nextVenue?.name}, {nextVenue?.city} • Pitch: {nextVenue?.pitchType} (Par {nextVenue?.parScore})
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  setActiveMatchFixtureId(nextMatch.id);
                  setActiveTab('MATCH_CENTER');
                }}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Open Match Center
              </button>
            </div>
          ) : (
            <div className="rounded-lg bg-slate-950/60 p-4 text-sm text-slate-400">
              No upcoming matches scheduled in this phase.
            </div>
          )}

          {/* Standings Top 6 Snapshot */}
          <h3 className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Standings Snapshot</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2">#</th>
                  <th className="py-2">Team</th>
                  <th className="py-2 text-right">P</th>
                  <th className="py-2 text-right">W</th>
                  <th className="py-2 text-right">L</th>
                  <th className="py-2 text-right">NRR</th>
                  <th className="py-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {sorted.slice(0, 6).map((row, idx) => {
                  const t = game.teams[row.teamId];
                  const isUser = row.teamId === team.id;
                  return (
                    <tr key={row.teamId} className={isUser ? 'bg-emerald-500/10 font-semibold text-emerald-300' : ''}>
                      <td className="py-1.5">{idx + 1}</td>
                      <td className="py-1.5">{t.name}</td>
                      <td className="py-1.5 text-right">{row.played}</td>
                      <td className="py-1.5 text-right">{row.won}</td>
                      <td className="py-1.5 text-right">{row.lost}</td>
                      <td className="py-1.5 text-right">{row.nrr >= 0 ? `+${row.nrr.toFixed(3)}` : row.nrr.toFixed(3)}</td>
                      <td className="py-1.5 text-right font-bold">{row.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Column: Alerts, Caps, Inbox */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Tournament Leaders</h3>
              <button onClick={() => setActiveTab('FIXTURES')} className="text-xs text-emerald-400 hover:underline">
                View all
              </button>
            </div>
            <div className="space-y-2.5 text-sm">
              {orangeLeader && (
                <button
                  onClick={() => setSelectedPlayerId(orangeLeader.id)}
                  className="flex w-full items-center justify-between rounded-lg bg-slate-950/60 p-2.5 text-left hover:bg-slate-800"
                >
                  <div>
                    <div className="text-[10px] font-bold uppercase text-orange-400">Orange Cap</div>
                    <div className="font-semibold text-white">{orangeLeader.name}</div>
                  </div>
                  <div className="text-right font-bold text-orange-300">{orangeLeader.seasonStats.runs} runs</div>
                </button>
              )}
              {purpleLeader && (
                <button
                  onClick={() => setSelectedPlayerId(purpleLeader.id)}
                  className="flex w-full items-center justify-between rounded-lg bg-slate-950/60 p-2.5 text-left hover:bg-slate-800"
                >
                  <div>
                    <div className="text-[10px] font-bold uppercase text-purple-400">Purple Cap</div>
                    <div className="font-semibold text-white">{purpleLeader.name}</div>
                  </div>
                  <div className="text-right font-bold text-purple-300">{purpleLeader.seasonStats.wickets} wkts</div>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-400" /> Medical & Inbox ({unreadCount} unread)
              </h3>
              <button onClick={() => setActiveTab('INBOX')} className="text-xs text-emerald-400 hover:underline">
                Inbox
              </button>
            </div>
            {injuredPlayers.length === 0 ? (
              <p className="text-xs text-slate-400">All squad players are fit and available for selection.</p>
            ) : (
              <div className="space-y-1.5">
                {injuredPlayers.map((p) => (
                  <div key={p.id} className="flex justify-between rounded bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300">
                    <span>{p.name}</span>
                    <span>{p.injury?.type} ({p.injury?.daysRemaining}d)</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
