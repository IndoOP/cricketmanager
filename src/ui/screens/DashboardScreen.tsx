import { shouldRecommendRest } from '../../engine/trainingEngine';
import {CareerDesk} from '../components/CareerDesk'
import {ClubPanel} from '../components/ClubPanel'
import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  CloudRain,
  Dumbbell,
  Flame,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { sortStandings } from '../../engine/seasonEngine';
import { getPlayerOverall, getTeamStrength, validateXI } from '../../engine/playerUtils';
import { Card, Chip, ClubCrest, HeroPanel, ProgressBar, ScorebugTag, SeamDivider, StatTile } from '../components/kit';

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
    .slice(-5)
    .reverse();

  const squadPlayers = team.squadIds.map((id) => game.players[id]).filter(Boolean);
  const injuredPlayers = squadPlayers.filter((p) => p.injury);
  const atRisk = squadPlayers.filter(shouldRecommendRest);
  const fitCount = squadPlayers.length - injuredPlayers.length;
  const avgFatigue =
    squadPlayers.length > 0
      ? Math.round(squadPlayers.reduce((s, p) => s + p.fatigue, 0) / squadPlayers.length)
      : 0;
  const inFormStars = [...squadPlayers].sort((a, b) => b.form - a.form).slice(0, 3);

  const xiErrors = validateXI(team, game.players, team.batFirstXIIds ?? team.playingXIIds);
  const unreadCount = game.inbox.filter((m) => !m.isRead).length;

  const allPlayers = Object.values(game.players).filter((p) => !p.isRetired);
  const orangeLeader = [...allPlayers].sort((a, b) => b.seasonStats.runs - a.seasonStats.runs)[0];
  const purpleLeader = [...allPlayers].sort((a, b) => b.seasonStats.wickets - a.seasonStats.wickets)[0];

  // Attention Queue
  const attentionQueue: { id: string; title: string; detail: string; tone: 'crimson' | 'amber' | 'sky'; actionLabel: string; onClick: () => void }[] = [];
  if (game.auction.isActive) {
    attentionQueue.push({
      id: 'att_auc',
      title: 'Auction Room Open',
      detail: `Phase: ${game.auction.phase}. Purse remaining: ₹${team.finances.purseRemainingCr.toFixed(1)} Cr.`,
      tone: 'crimson',
      actionLabel: 'Enter Auction',
      onClick: () => setActiveTab('AUCTION'),
    });
  }
  if (xiErrors.length > 0) {
    attentionQueue.push({
      id: 'att_xi',
      title: 'Playing XI Incomplete',
      detail: xiErrors[0],
      tone: 'amber',
      actionLabel: 'Fix XI',
      onClick: () => setActiveTab('SQUAD'),
    });
  }
  if (unreadCount > 0) {
    attentionQueue.push({
      id: 'att_inbox',
      title: `${unreadCount} Unread Message(s)`,
      detail: game.inbox.find((m) => !m.isRead)?.title ?? 'Check your franchise inbox.',
      tone: 'sky',
      actionLabel: 'Open Inbox',
      onClick: () => setActiveTab('INBOX'),
    });
  }
  if (atRisk.length > 0) {
    attentionQueue.push({
      id: 'att_fat',
      title: 'Fitness coach · Elevated injury risk',
      detail: atRisk.map(p => p.name).join(', ') + ' — consider rest. Selection is yours.',
      tone: 'amber',
      actionLabel: 'Training',
      onClick: () => setActiveTab('TRAINING'),
    });
  }

  return (
    <div className="space-y-4 lg:space-y-5">

      <div className="mobile-hub space-y-3 lg:hidden">
        <Card>
          <div className="mb-2 flex items-center justify-between gap-2"><ScorebugTag tone="crimson">Next fixture</ScorebugTag>{nextMatch && <span className="text-xs tabular-nums text-slate-400">Day {nextMatch.day} · Match #{nextMatch.matchNumber}</span>}</div>
          {nextMatch && opponent && nextVenue ? <>
            <div className="match-bill">
              <div className="match-pair">
                {[game.teams[nextMatch.homeTeamId], game.teams[nextMatch.awayTeamId]].map((club,i)=>
                  <React.Fragment key={club.id}>
                    {i===1&&<i>VS</i>}
                    <div><span className="club-shield" style={{'--club':club.primaryColor,'--trim':club.secondaryColor} as React.CSSProperties}>{club.shortName}</span>
                    <strong>{club.name}</strong></div>
                  </React.Fragment>)}
              </div>
              <small>{nextVenue.name} · {nextVenue.city}</small>
            </div>
            <button onClick={() => { setActiveMatchFixtureId(nextMatch.id); setActiveTab('MATCH_CENTER'); }} className="tap active:scale-[0.98] mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 font-display text-base font-extrabold uppercase tracking-wide text-white focus-visible:ring-2 focus-visible:ring-rose-200"><Tv className="h-5 w-5" />Match centre</button>
          </> : <><p className="text-sm text-slate-400">No upcoming fixture scheduled.</p><button onClick={() => setActiveTab('FIXTURES')} className="tap mt-2 w-full rounded-xl bg-rose-600 text-sm font-bold text-white">Continue</button></>}
        </Card>

        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-display text-base font-extrabold uppercase text-white"><TrendingUp className="h-4 w-4 text-sky-400" />Board confidence</h2>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-sky-500/20 bg-sky-500/10 p-3"><div className="text-xs text-slate-400">Confidence</div><div className="font-display text-2xl font-black text-sky-300">{team.board.confidence}%</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="text-xs text-slate-400">Fan mood</div><div className="font-display text-2xl font-black text-white">{team.board.fanMood}%</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="text-xs text-slate-400">XI strength</div><div className="font-display text-2xl font-black text-rose-300">{strength.overall}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3"><div className="text-xs text-slate-400">Purse</div><div className="truncate font-display text-lg font-black text-emerald-300">₹{team.finances.purseRemainingCr.toFixed(1)} Cr</div></div>
          </div>
        </Card>

        <Card>
          <h2 className="mb-3 flex items-center gap-2 font-display text-base font-extrabold uppercase text-white"><ShieldAlert className="h-4 w-4 text-amber-400" />Injuries & issues</h2>
          <div className="mb-3 flex justify-between text-xs text-slate-300"><span>Fit <b className="text-emerald-300">{fitCount}/{squadPlayers.length}</b></span><span>Injured <b className="text-amber-300">{injuredPlayers.length}</b></span></div>
          <ProgressBar value={fitCount} max={Math.max(1, squadPlayers.length)} tone="emerald" />
          {injuredPlayers.length > 0 && <div className="mt-3 space-y-1">{injuredPlayers.slice(0, 4).map((player) => <button key={player.id} onClick={() => setSelectedPlayerId(player.id)} className="tap flex w-full items-center justify-between rounded-lg bg-slate-950/60 px-3 text-left text-xs text-white"><span>{player.name}</span><span className="text-amber-300">{player.injury?.daysRemaining}d</span></button>)}</div>}
          {attentionQueue.length > 0 && <div className="mt-3 space-y-2">{attentionQueue.map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs"><div className="min-w-0"><div className="font-bold text-white">{item.title}</div><div className="text-slate-400">{item.detail}</div></div><button onClick={item.onClick} className="tap shrink-0 rounded-lg bg-rose-600 px-2 font-bold text-white">{item.actionLabel}</button></div>)}</div>}
          {injuredPlayers.length === 0 && attentionQueue.length === 0 && <p className="mt-3 text-xs text-slate-400">No current squad issues.</p>}
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-base font-extrabold uppercase text-white">Standings snapshot</h2><button onClick={() => setActiveTab('FIXTURES')} className="tap flex items-center gap-1 text-xs font-bold text-rose-300">Full table <ArrowRight className="h-3.5 w-3.5" /></button></div>
          <div className="space-y-1.5">{sorted.slice(0, 4).map((row, index) => { const club = game.teams[row.teamId]; return <div key={row.teamId} className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${row.teamId === team.id ? 'border-rose-500/40 bg-rose-500/10' : 'border-slate-800 bg-slate-950/60'}`}><span className="flex items-center gap-2"><b className="text-slate-400">#{index + 1}</b><b className="text-white">{club?.shortName}</b><span className="text-slate-400">{row.won}W-{row.lost}L</span></span><b className="tabular-nums text-rose-300">{row.points} pts</b></div>; })}</div>
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 font-display text-base font-extrabold uppercase text-white"><Bell className="h-4 w-4 text-rose-400" />Inbox preview</h2><button onClick={() => setActiveTab('INBOX')} className="tap text-xs font-bold text-rose-300">Open inbox</button></div>
          {game.inbox.length ? <div className="space-y-1.5">{game.inbox.slice(-3).reverse().map((message) => <button key={message.id} onClick={() => setActiveTab('INBOX')} className="tap flex w-full items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 text-left"><span className="truncate text-xs font-semibold text-white">{message.title}</span><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${message.isRead ? 'bg-slate-600' : 'bg-rose-400'}`} /></button>)}</div> : <p className="text-xs text-slate-400">Your inbox is clear.</p>}
        </Card>
      </div>
      <CareerDesk s={game}/>
      <ClubPanel view="desk"/>
      <div className="hidden space-y-5 lg:block">
      {/* Hero Manager's Desk Banner */}
      <HeroPanel
        eyebrow={`Manager's Desk • Season ${game.clock.seasonNumber}`}
        title={team.name}
        subtitle={`${squadPlayers.length} Squad Players • Cohesion ${team.dressingRoomCohesion}% • Purse ₹${team.finances.purseRemainingCr.toFixed(1)} Cr`}
        clubColor={team.primaryColor}
        rightSlot={
          <>
            <button
              onClick={() => setActiveTab('SQUAD')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
            >
              <Users className="h-3.5 w-3.5 text-rose-400" /> Squad & XI
            </button>
            <button
              onClick={() => setActiveTab('TRAINING')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
            >
              <Dumbbell className="h-3.5 w-3.5 text-sky-400" /> Training
            </button>
            <button
              onClick={() => setActiveTab('STATS')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
            >
              <BarChart3 className="h-3.5 w-3.5 text-amber-400" /> Stats Hub
            </button>
          </>
        }
      />

      {/* Top KPI Tiles */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="League Standing"
          value={`#${userPos}`}
          sub={`${userRow?.points ?? 0} pts • ${userRow?.won ?? 0}W-${userRow?.lost ?? 0}L • NRR ${(userRow?.nrr ?? 0) >= 0 ? '+' : ''}${(userRow?.nrr ?? 0).toFixed(3)}`}
          icon={<Trophy className="h-4 w-4 text-amber-400" />}
          accent="amber"
        />
        <StatTile
          label="XI Strength"
          value={strength.overall}
          sub={`BAT ${strength.batting} • BOWL ${strength.bowling} • Avg Fatigue ${avgFatigue}%`}
          icon={<Users className="h-4 w-4 text-rose-400" />}
          accent="crimson"
        />
        <StatTile
          label="Board & Fans"
          value={`${team.board.confidence}%`}
          sub={`Fan Mood ${team.board.fanMood}% • Cohesion ${team.dressingRoomCohesion}%`}
          icon={<TrendingUp className="h-4 w-4 text-sky-400" />}
          accent="sky"
        />
        <StatTile
          label="Purse Remaining"
          value={`₹${team.finances.purseRemainingCr.toFixed(1)} Cr`}
          sub={`Club Balance ₹${team.finances.clubBalanceCr.toFixed(1)} Cr`}
          icon={<Flame className="h-4 w-4 text-rose-400" />}
        />
      </div>

      <SeamDivider />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Cols: Next-Match Hero + Form Guide + Playoff Race */}
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <ScorebugTag tone="crimson">Next Broadcast Fixture</ScorebugTag>
              {nextMatch && (
                <span className="text-xs font-semibold text-slate-400 tabular-nums">
                  Match #{nextMatch.matchNumber} • Day {nextMatch.day} • {nextMatch.stage.replace('_', ' ')}
                </span>
              )}
            </div>

            {nextMatch && opponent && nextVenue ? (
              <div className="space-y-4">
                <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-[#070B14]/90 p-4 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3.5">
                    <ClubCrest shortName={team.shortName} color={team.primaryColor} size="lg" />
                    <span className="font-display text-lg font-extrabold text-slate-500">VS</span>
                    <ClubCrest shortName={opponent.shortName} color={opponent.primaryColor} size="lg" />
                    <div>
                      <div className="font-display text-xl font-extrabold uppercase tracking-wide text-white">
                        {team.name} vs {opponent.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        {nextVenue.name}, {nextVenue.city}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setActiveMatchFixtureId(nextMatch.id);
                      setActiveTab('MATCH_CENTER');
                    }}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 font-display text-sm font-extrabold uppercase tracking-wider text-white shadow-md hover:bg-rose-500"
                  >
                    <Tv className="h-4 w-4" /> Match Center
                  </button>
                </div>

                {/* Pitch Report & Weather Strip */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5 text-xs">
                    <div className="text-slate-400">Pitch Surface</div>
                    <div className="mt-0.5 font-display text-base font-extrabold text-white">{nextVenue.pitchType}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5 text-xs">
                    <div className="text-slate-400">Par Score</div>
                    <div className="mt-0.5 font-display text-base font-extrabold text-amber-400 tabular-nums">
                      {nextVenue.parScore} runs
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5 text-xs">
                    <div className="text-slate-400">Pace vs Spin</div>
                    <div className="mt-0.5 font-bold text-sky-300 tabular-nums">
                      {nextVenue.paceAssist.toFixed(2)}x / {nextVenue.spinAssist.toFixed(2)}x
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-2.5 text-xs">
                    <div className="flex items-center gap-1 text-slate-400">
                      <CloudRain className="h-3.5 w-3.5 text-sky-400" /> Dew Chance
                    </div>
                    <div className="mt-0.5 font-display text-base font-extrabold text-sky-300 tabular-nums">
                      {Math.round(nextVenue.dewFactor * 100)}%
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No upcoming fixtures scheduled right now. Advance the calendar or check Fixtures & Table.</p>
            )}

            {/* Form Guide */}
            <div className="mt-5 border-t border-slate-800/80 pt-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Recent Form Guide</span>
                <div className="flex items-center gap-1">
                  {recentMatches.length === 0 ? (
                    <span className="text-xs text-slate-500">No matches played</span>
                  ) : (
                    recentMatches.map((f) => {
                      const won = f.result?.winnerId === team.id;
                      return (
                        <span
                          key={f.id}
                          className={`flex h-6 w-6 items-center justify-center rounded-md font-display text-xs font-extrabold ${
                            won ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {won ? 'W' : 'L'}
                        </span>
                      );
                    })
                  )}
                </div>
              </div>
              {recentMatches.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-3">
                  {recentMatches.slice(0, 3).map((f) => {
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
                          <Chip tone={won ? 'emerald' : 'crimson'}>{won ? 'WON' : 'LOST'}</Chip>
                        </div>
                        <div className="mt-1 truncate text-xs text-slate-400">{res.marginText}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>

          {/* Mini Standings Top 4 */}
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-extrabold uppercase tracking-wider text-white">
                Playoff Race (Top 4)
              </h2>
              <button
                onClick={() => setActiveTab('FIXTURES')}
                className="inline-flex items-center gap-1 text-xs font-bold text-rose-400 hover:text-rose-300"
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
                      isUser ? 'border-rose-500/40 bg-rose-500/10' : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-extrabold text-slate-400">#{idx + 1}</span>
                      <span className="font-bold text-white">{t?.shortName}</span>
                      <span className="text-slate-400 tabular-nums">
                        {row.won}W-{row.lost}L
                      </span>
                    </div>
                    <div className="font-display text-sm font-extrabold text-rose-400 tabular-nums">{row.points} pts</div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        {/* Right Column: Attention Queue, Squad Availability, Cap Leaders */}
        <div className="space-y-4">
          {/* Attention Queue */}
          <Card>
            <h3 className="mb-3 flex items-center gap-1.5 font-display text-base font-extrabold uppercase tracking-wider text-white">
              <Bell className="h-4 w-4 text-rose-400" /> Attention Queue ({attentionQueue.length})
            </h3>
            {attentionQueue.length === 0 ? (
              <p className="text-xs text-slate-400">All clear — your squad and schedule are ready for matchday.</p>
            ) : (
              <div className="space-y-2">
                {attentionQueue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white">{item.title}</div>
                      <div className="truncate text-slate-400">{item.detail}</div>
                    </div>
                    <button
                      onClick={item.onClick}
                      className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-rose-500"
                    >
                      {item.actionLabel}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Squad Availability */}
          <Card>
            <h3 className="mb-2.5 flex items-center gap-1.5 font-display text-base font-extrabold uppercase tracking-wider text-white">
              <ShieldAlert className="h-4 w-4 text-amber-400" /> Squad Availability
            </h3>
            <div className="mb-2 flex items-center justify-between text-xs text-slate-300 tabular-nums">
              <span>
                Fit: <strong className="text-emerald-400">{fitCount}</strong> / {squadPlayers.length}
              </span>
              <span>
                Injured: <strong className="text-amber-400">{injuredPlayers.length}</strong>
              </span>
            </div>
            <ProgressBar value={fitCount} max={Math.max(1, squadPlayers.length)} tone="emerald" />
            {injuredPlayers.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-xs">
                {injuredPlayers.map((p) => (
                  <li key={p.id} className="flex items-center justify-between text-slate-300">
                    <button onClick={() => setSelectedPlayerId(p.id)} className="font-semibold hover:text-rose-400">
                      {p.name}
                    </button>
                    <span className="text-amber-300 tabular-nums">{p.injury?.daysRemaining}d</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Cap Leaders & In-Form */}
          <Card>
            <h3 className="mb-3 flex items-center gap-1.5 font-display text-base font-extrabold uppercase tracking-wider text-white">
              <Sparkles className="h-4 w-4 text-amber-400" /> Cap Leaders & Hot Form
            </h3>
            <div className="space-y-2 text-xs">
              {orangeLeader && (
                <button
                  onClick={() => setSelectedPlayerId(orangeLeader.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-orange-500/25 bg-orange-500/10 p-2.5 text-left hover:bg-orange-500/15"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase text-orange-300">Orange Cap</div>
                    <div className="font-bold text-white">{orangeLeader.name}</div>
                  </div>
                  <div className="font-display text-lg font-extrabold text-orange-300 tabular-nums">
                    {orangeLeader.seasonStats.runs}
                  </div>
                </button>
              )}
              {purpleLeader && (
                <button
                  onClick={() => setSelectedPlayerId(purpleLeader.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-purple-500/25 bg-purple-500/10 p-2.5 text-left hover:bg-purple-500/15"
                >
                  <div>
                    <div className="text-[11px] font-bold uppercase text-purple-300">Purple Cap</div>
                    <div className="font-bold text-white">{purpleLeader.name}</div>
                  </div>
                  <div className="font-display text-lg font-extrabold text-purple-300 tabular-nums">
                    {purpleLeader.seasonStats.wickets} wkts
                  </div>
                </button>
              )}
              <div className="pt-1">
                {inFormStars.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setSelectedPlayerId(p.id)}
                    className="mt-1 flex w-full items-center justify-between rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-xs hover:bg-slate-800/70"
                  >
                    <span className="font-semibold text-white">{p.name}</span>
                    <span className="font-bold text-rose-400 tabular-nums">
                      Form {p.form} • OVR {getPlayerOverall(p)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>
      </div>
    </div>
  );
};
