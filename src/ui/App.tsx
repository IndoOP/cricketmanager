import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Mail,
  Users,
  Sliders,
  Dumbbell,
  Tv,
  Gavel,
  Search,
  Calendar,
  Wallet,
  Trophy,
  Save,
  Sun,
  Moon,
  FastForward,
  Play,
  CalendarClock,
  KeyRound,
  BarChart3,
} from 'lucide-react';
import { NavTab, useGameStore } from '../state/gameStore';
import { formatGameDate } from '../engine/clock';
import { StartScreen } from './screens/StartScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { InboxScreen } from './screens/InboxScreen';
import { SquadScreen } from './screens/SquadScreen';
import { TacticsTrainingScreen } from './screens/TacticsTrainingScreen';
import { MatchCenterScreen } from './screens/MatchCenterScreen';
import { AuctionScreen } from './screens/AuctionScreen';
import { ScoutingTransfersScreen } from './screens/ScoutingTransfersScreen';
import { FixturesStandingsScreen } from './screens/FixturesStandingsScreen';
import { StatsAnalysisScreen } from './screens/StatsAnalysisScreen';
import { FinancesClubScreen } from './screens/FinancesClubScreen';
import { PlayerModal } from './components/PlayerModal';
import { PlayerDatabaseEditorModal } from './components/PlayerDatabaseEditorModal';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'DASHBOARD', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'INBOX', label: 'Inbox', icon: Mail },
  { id: 'SQUAD', label: 'Squad & XI', icon: Users },
  { id: 'TACTICS', label: 'Tactics', icon: Sliders },
  { id: 'TRAINING', label: 'Training & Medical', icon: Dumbbell },
  { id: 'MATCH_CENTER', label: 'Match Center', icon: Tv },
  { id: 'AUCTION', label: 'Auction Room', icon: Gavel },
  { id: 'SCOUTING', label: 'Scouting & Trades', icon: Search },
  { id: 'FIXTURES', label: 'Fixtures & Table', icon: Calendar },
  { id: 'STATS', label: 'Stats & Analytics', icon: BarChart3 },
  { id: 'FINANCES', label: 'Finances', icon: Wallet },
  { id: 'CLUB', label: 'Club & Records', icon: Trophy },
];

export default function App() {
  const {
    game,
    liveMatch,
    activeTab,
    setActiveTab,
    selectedPlayerId,
    setSelectedPlayerId,
    advanceDay,
    simToNextEvent,
    saveCurrentGame,
    theme,
    toggleTheme,
    toast,
    setToast,
    applyCustomPlayerToGame,
  } = useGameStore();

  // Apply the user's team primary color as the app accent (CSS variables).
  useEffect(() => {
    if (!game) return;
    const team = game.teams[game.userTeamId];
    if (!team) return;
    const root = document.documentElement;
    root.style.setProperty('--ui-accent', team.primaryColor);
    root.style.setProperty('--ui-accent-soft', `${team.primaryColor}22`);
    root.style.setProperty('--ui-accent-border', `${team.primaryColor}55`);
    // Contrast text color for accent backgrounds.
    const c = team.primaryColor.slice(1);
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    root.style.setProperty('--ui-accent-text', lum > 0.5 ? '#0b1020' : '#ffffff');
    root.style.setProperty('--ui-accent-hover', team.secondaryColor);
  }, [game]);

  const [isSimmingDays, setIsSimmingDays] = useState<'DAY' | 'MATCH' | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [showDbEditor, setShowDbEditor] = useState(false);

  const handleAnimatedAdvanceDay = () => {
    setIsSimmingDays('DAY');
    setTimeout(() => {
      advanceDay();
      setIsSimmingDays(null);
    }, 240);
  };

  const handleAnimatedSimToMatch = () => {
    setIsSimmingDays('MATCH');
    setTimeout(() => {
      simToNextEvent();
      setIsSimmingDays(null);
    }, 380);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'SELECT') {
        if (game && !game.auction.isActive) {
          e.preventDefault();
          advanceDay();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [game, advanceDay]);

  if (!game) {
    return <StartScreen />;
  }

  const userTeam = game.teams[game.userTeamId];
  const unreadCount = game.inbox.filter((m) => !m.isRead).length;
  const selectedPlayer = selectedPlayerId ? game.players[selectedPlayerId] : null;

  return (
    <div className={`flex min-h-screen ${theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'}`}>
      {/* Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-800 bg-slate-900/95 lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-4">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl text-xs font-black text-white shadow shadow-accent"
            style={{ backgroundColor: userTeam.primaryColor }}
          >
            {userTeam.shortName}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-white">{userTeam.name}</div>
            <div className="text-[11px] text-emerald-400">Season {game.clock.seasonNumber}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-accent-soft border border-accent text-accent shadow-accent'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.id === 'INBOX' && unreadCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-slate-950 text-emerald-400' : 'bg-emerald-500 text-slate-950'
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
                {item.id === 'MATCH_CENTER' && liveMatch && !liveMatch.finishedResult && (
                  <span className="animate-pulse rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-black text-white">
                    LIVE
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-3 text-[11px] text-slate-500">
          Shortcut: Press <kbd className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">Space</kbd> to advance day
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-5 py-3 backdrop-blur">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white">
              {formatGameDate(game.clock)} • Day {game.clock.day}
            </span>
            <span className="rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1 text-[11px] font-bold uppercase text-accent">
              {game.clock.phase.replace('_', ' ')}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1">
              <KeyRound className="h-3 w-3 text-slate-500" />
              <input
                type="password"
                placeholder="Code..."
                value={codeInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setCodeInput(val);
                  if (val.trim().toLowerCase() === 'strangeboots') {
                    setShowDbEditor(true);
                    setCodeInput('');
                  }
                }}
                className="w-16 bg-transparent text-[11px] text-slate-200 placeholder:text-slate-600 focus:outline-none"
              />
            </div>
            <button
              onClick={saveCurrentGame}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <Save className="h-3.5 w-3.5 text-sky-400" /> Save
            </button>
            <button
              onClick={() => {
                const blob = new Blob([JSON.stringify(game, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `ipl_save_${game.saveName.replace(/\s+/g, '_').toLowerCase()}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              title="Export save to JSON file"
            >
              Export
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={handleAnimatedSimToMatch}
              disabled={Boolean(isSimmingDays)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent hover:bg-accent disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5 text-amber-400" /> Sim to Match
            </button>
            <button
              onClick={handleAnimatedAdvanceDay}
              disabled={Boolean(isSimmingDays)}
              className="btn-accent inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold shadow hover-lift disabled:opacity-50 disabled:shadow-none"
            >
              <Play className="h-3.5 w-3.5 fill-current" /> Continue
            </button>
          </div>
        </header>

        {/* Mobile Nav */}
        <div className="flex gap-1 overflow-x-auto border-b border-slate-800 bg-slate-900 px-3 py-2 lg:hidden">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                activeTab === item.id ? 'bg-emerald-500 text-slate-950' : 'text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <main className="flex-1 p-5 animate-fade-in" key={activeTab}>
          {activeTab === 'DASHBOARD' && <DashboardScreen />}
          {activeTab === 'INBOX' && <InboxScreen />}
          {activeTab === 'SQUAD' && <SquadScreen />}
          {activeTab === 'TACTICS' && <TacticsTrainingScreen initialSubTab="TACTICS" />}
          {activeTab === 'TRAINING' && <TacticsTrainingScreen initialSubTab="TRAINING" />}
          {activeTab === 'MATCH_CENTER' && <MatchCenterScreen />}
          {activeTab === 'AUCTION' && <AuctionScreen />}
          {activeTab === 'SCOUTING' && <ScoutingTransfersScreen />}
          {activeTab === 'FIXTURES' && <FixturesStandingsScreen />}
          {activeTab === 'STATS' && <StatsAnalysisScreen />}
          {activeTab === 'FINANCES' && <FinancesClubScreen initialSubTab="FINANCES" />}
          {activeTab === 'CLUB' && <FinancesClubScreen initialSubTab="CLUB" />}
        </main>
      </div>

      {/* Animated Day / Calendar Ticker Overlay */}
      {isSimmingDays && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm">
          <div className="animate-boundary-pop flex flex-col items-center gap-3 rounded-2xl border border-accent/40 bg-slate-900 px-8 py-6 shadow-2xl shadow-accent">
            <CalendarClock className="h-8 w-8 animate-spin text-accent" />
            <div className="text-sm font-black tracking-wide text-white">
              {isSimmingDays === 'MATCH' ? 'Simulating to Next Match Day...' : 'Advancing Calendar Day...'}
            </div>
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full w-full animate-pulse bg-accent animate-shimmer" />
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-accent/40 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-accent shadow-2xl shadow-accent">
          {toast}
        </div>
      )}

      {/* Player Profile Modal */}
      {selectedPlayer && (
        <PlayerModal
          player={selectedPlayer}
          teamName={selectedPlayer.contract.teamId ? game.teams[selectedPlayer.contract.teamId]?.name : undefined}
          onClose={() => setSelectedPlayerId(null)}
        />
      )}

      {/* Player Database Editor Modal (strangeboots) */}
      {showDbEditor && (
        <PlayerDatabaseEditorModal
          activePlayers={game.players}
          onApplyToActiveGame={applyCustomPlayerToGame}
          onClose={() => setShowDbEditor(false)}
        />
      )}
    </div>
  );
}
