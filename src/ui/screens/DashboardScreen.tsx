import React from 'react';
import {
  Calendar,
  TrendingUp,
  AlertTriangle,
  Trophy,
  Flame,
  Users,
  BarChart3,
  Dumbbell,
  Tv,
  Sparkles,
  ArrowRight,
  Activity,
} from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { sortStandings } from '../../engine/seasonEngine';
import { getPlayerOverall, getTeamStrength } from '../../engine/playerUtils';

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

  const recentMatches = game.fixtures
    .filter((f) => f.played && f.result && (f.homeTeamId === team.id || f.awayTeamId === team.id))
    .slice(-3)
    .reverse();

  const squadPlayers = team.squadIds.map((id) => game.players[id]).filter(Boolean);
  const injuredPlayers = squadPlayers.filter((p) => p.injury);
  const avgFatigue =
    squadPlayers.length > 0
      ? Math.round(squadPlayers.reduce((s, p) => s + p.fatigue, 0) / squadPlayers.length)
      : 0;
  const inFormStars = [...squadPlayers].sort((a, b) => b.form - a.form).slice(0, 3);

  const allPlayers = Object.values(game.players).filter((p) => !p.isRetired);
  const orangeLeader = [...allPlayers].sort((a, b) => b.seasonStats.runs - a.seasonStats.runs)[0];
  const purpleLeader = [...allPlayers].sort((a, b) => b.seasonStats.wickets - a.seasonStats.wickets)[0];
  const unreadCount = game.inbox.filter((m) => !m.isRead).length;

  return (
    <div className="space-y-6">
      {/* Hero Franchise Command Banner */}
      <div
        className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 p-5 shadow-lg"
        style={{ boxShadow: `inset 0 1px 0 0 ${team.primaryColor}40` }}
      >
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-black text-white shadow-md"
              style={{ backgroundColor: team.primaryColor }}
            >
              {team.shortName}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black tracking-tight text-white">{team.name}</h1>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                  Season {game.clock.seasonNumber} • {game.clock.phase.replace('_', ' ')}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                {squadPlayers.length} Squad Players • Cohesion {team.dressingRoomCohesion}% •{' '}
                {unreadCount > 0 ? `${unreadCount} unread inbox message(s)` : 'Inbox all caught up'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setActiveTab('SQUAD')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <Users className="h-3.5 w-3.5 text-emerald-400" /> Squad & XI
            </button>
            <button
              onClick={() => setActiveTab('TRAINING')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <Dumbbell className="h-3.5 w-3.5 text-sky-400" /> Training
            </button>
            <button
              onClick={() => setActiveTab('STATS')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <BarChart3 className="h-3.5 w-3.5 text-amber-400" /> Stats Hub
            </button>
          </div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>League Standing</span>
            <Trophy className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white">#{userPos}</span>
            <span className="text-xs text-slate-400">
              {userRow?.points ?? 0} pts ({userRow?.won ?? 0}W-{userRow?.lost ?? 0}L)
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            NRR {(userRow?.nrr ?? 0) >= 0 ? '+' : ''}
            {(userRow?.nrr ?? 0).toFixed(3)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>XI Strength</span>
            <Users className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-400">{strength.overall}</span>
            <span className="text-xs text-slate-400">
              BAT {strength.batting} • BOWL {strength.bowling}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Avg Squad Fatigue: {avgFatigue}%</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Board & Fans</span>
            <TrendingUp className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white">{team.board.confidence}%</span>
            <span className="text-xs text-slate-400">Confidence</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Fan Mood: {team.board.fanMood}%</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Purse & Finances</span>
            <Flame className="h-4 w-4 text-orange-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white">₹{team.finances.purseRemainingCr.toFixed(1)} Cr</span>
            <span className="text-xs text-slate-400">Purse Left</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Club Balance: ₹{team.finances.clubBalanceCr.toFixed(1)} Cr</div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Cols: Next Match + Recent Form + Mini Table */}
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Calendar className="h-4 w-4 text-emerald-400" /> Next Fixture
              </h2>
              {nextMatch && (
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
                  Match #{nextMatch.matchNumber} • Day {nextMatch.day} • {nextMatch.stage.replace('_', ' ')}
                </span>
              )}
            </div>

            {nextMatch && opponent ? (
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-black text-white"
                    style={{ backgroundColor: team.primaryColor }}
                  >
                    {team.shortName}
                  </div>
                  <div className="text-xs font-black text-slate-500">VS</div>
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-black text-white"
                    style={{ backgroundColor: opponent.primaryColor }}
                  >
                    {opponent.shortName}
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-white">
                      {team.name} vs {opponent.name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {nextVenue?.name}, {nextVenue?.city}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        Pitch: {nextVenue?.pitchType}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        Par {nextVenue?.parScore}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setActiveMatchFixtureId(nextMatch.id);
                    setActiveTab('MATCH_CENTER');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  <Tv className="h-4 w-4" /> Match Center
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
                No upcoming fixtures scheduled right now. Advance the calendar or check Fixtures & Table.
              </div>
            )}

            {/* Recent Results */}
            {recentMatches.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Recent Results</div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {recentMatches.map((f) => {
                    const res = f.result!;
                    const won = res.winnerId === team.id;
                    const opp = game.teams[f.homeTeamId === team.id ? f.awayTeamId : f.homeTeamId];
                    return (
                      <button
                        key={f.id}
                        onClick={() => {
                          setActiveMatchFixtureId(f.id);
                          setActiveTab('MATCH_CENTER');
                        }}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-left transition hover:border-slate-700"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">vs {opp?.shortName}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                              won ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {won ? 'WON' : 'LOST'}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-[11px] text-slate-400">{res.marginText}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Mini Standings Top 4 */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Playoff Race (Top 4)</h2>
              <button
                onClick={() => setActiveTab('FIXTURES')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
              >
                Full Table <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {sorted.slice(0, 4).map((row, idx) => {
                const t = game.teams[row.teamId];
                const isUser = row.teamId === team.id;
                return (
                  <div
                    key={row.teamId}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                      isUser ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-500">#{idx + 1}</span>
                      <span className="font-extrabold text-white">{t?.shortName}</span>
                      <span className="text-[11px] text-slate-400">
                        {row.won}W-{row.lost}L
                      </span>
                    </div>
                    <div className="font-black text-emerald-400">{row.points} pts</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Leaders, In-Form Stars, Medical */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" /> Season Cap Leaders
            </h3>
            <div className="space-y-2.5 text-xs">
              {orangeLeader && (
                <button
                  onClick={() => setSelectedPlayerId(orangeLeader.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-orange-500/25 bg-orange-500/10 p-2.5 text-left hover:bg-orange-500/15"
                >
                  <div>
                    <div className="text-[10px] font-bold uppercase text-orange-300">Orange Cap</div>
                    <div className="font-bold text-white">{orangeLeader.name}</div>
                  </div>
                  <div className="text-right font-black text-orange-300">{orangeLeader.seasonStats.runs} runs</div>
                </button>
              )}
              {purpleLeader && (
                <button
                  onClick={() => setSelectedPlayerId(purpleLeader.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-purple-500/25 bg-purple-500/10 p-2.5 text-left hover:bg-purple-500/15"
                >
                  <div>
                    <div className="text-[10px] font-bold uppercase text-purple-300">Purple Cap</div>
                    <div className="font-bold text-white">{purpleLeader.name}</div>
                  </div>
                  <div className="text-right font-black text-purple-300">{purpleLeader.seasonStats.wickets} wkts</div>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Activity className="h-3.5 w-3.5 text-emerald-400" /> In-Form Squad Stars
            </h3>
            <div className="space-y-1.5">
              {inFormStars.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlayerId(p.id)}
                  className="flex w-full items-center justify-between rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-xs hover:bg-slate-800/70"
                >
                  <span className="font-semibold text-white">{p.name}</span>
                  <span className="text-[11px] font-bold text-emerald-400">
                    Form {p.form} • OVR {getPlayerOverall(p)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" /> Medical Room ({injuredPlayers.length})
            </h3>
            {injuredPlayers.length === 0 ? (
              <p className="text-xs text-slate-400">All squad players are fit and available for selection.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {injuredPlayers.map((p) => (
                  <li key={p.id} className="flex items-center justify-between text-slate-300">
                    <button onClick={() => setSelectedPlayerId(p.id)} className="font-semibold hover:text-emerald-400">
                      {p.name}
                    </button>
                    <span className="text-amber-300">{p.injury?.daysRemaining}d</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
