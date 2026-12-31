import {CareerDesk} from './components/CareerDesk'
import {InstallApp} from './components/InstallApp';
import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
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
  Command,
  Eye,
  Sparkles,
  Download,
  MoreHorizontal,
  CalendarCheck,
} from 'lucide-react';
import { NavTab, useGameStore } from '../state/gameStore';
import { formatGameDate } from '../engine/clock';
import { StartScreen } from './screens/StartScreen';
import { PlayerModal } from './components/PlayerModal';
import { PlayerDatabaseEditorModal } from './components/PlayerDatabaseEditorModal';
import { ClubCrest, SkeletonCard } from './components/kit';
import { BottomSheet } from './components/BottomSheet';

const DashboardScreen = lazy(() => import('./screens/DashboardScreen').then((m) => ({ default: m.DashboardScreen })));
const InboxScreen = lazy(() => import('./screens/InboxScreen').then((m) => ({ default: m.InboxScreen })));
const SquadScreen = lazy(() => import('./screens/SquadScreen').then((m) => ({ default: m.SquadScreen })));
const TacticsTrainingScreen = lazy(() =>
  import('./screens/TacticsTrainingScreen').then((m) => ({ default: m.TacticsTrainingScreen }))
);
const MatchCenterScreen = lazy(() =>
  import('./screens/MatchCenterScreen').then((m) => ({ default: m.MatchCenterScreen }))
);
const AuctionScreen = lazy(() => import('./screens/AuctionScreen').then((m) => ({ default: m.AuctionScreen })));
const ScoutingTransfersScreen = lazy(() =>
  import('./screens/ScoutingTransfersScreen').then((m) => ({ default: m.ScoutingTransfersScreen }))
);
const FixturesStandingsScreen = lazy(() =>
  import('./screens/FixturesStandingsScreen').then((m) => ({ default: m.FixturesStandingsScreen }))
);
const StatsAnalysisScreen = lazy(() =>
  import('./screens/StatsAnalysisScreen').then((m) => ({ default: m.StatsAnalysisScreen }))
);
const OffSeasonScreen = lazy(() => import('./screens/OffSeasonScreen').then((m) => ({ default: m.OffSeasonScreen })));
const FinancesClubScreen = lazy(() =>
  import('./screens/FinancesClubScreen').then((m) => ({ default: m.FinancesClubScreen }))
);

interface NavGroup {
  group: string;
  items: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Club',
    items: [
      { id: 'DASHBOARD', label: "Manager's Desk", icon: LayoutDashboard },
      { id: 'OFFSEASON', label: 'Off-Season', icon: CalendarCheck },
      { id: 'INBOX', label: 'Inbox', icon: Mail },
      { id: 'CLUB', label: 'Club & Records', icon: Trophy },
      { id: 'FINANCES', label: 'Finances', icon: Wallet },
    ],
  },
  {
    group: 'Matchday',
    items: [
      { id: 'MATCH_CENTER', label: 'Match Center', icon: Tv },
      { id: 'SQUAD', label: 'Squad & XI', icon: Users },
      { id: 'TACTICS', label: 'Tactics', icon: Sliders },
      { id: 'TRAINING', label: 'Training & Medical', icon: Dumbbell },
    ],
  },
  {
    group: 'Market',
    items: [
      { id: 'AUCTION', label: 'Auction Room', icon: Gavel },
      { id: 'SCOUTING', label: 'Scouting & Trades', icon: Search },
    ],
  },
  {
    group: 'Season',
    items: [{ id: 'FIXTURES', label: 'Fixtures & Table', icon: Calendar }],
  },
  {
    group: 'Analysis',
    items: [{ id: 'STATS', label: 'Stats & Analytics', icon: BarChart3 }],
  },
];

const FLAT_NAV = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const {
    game,
    liveMatch,
    activeTab,
    setActiveTab,
    selectedPlayerId,
    setSelectedPlayerId,
    setActiveMatchFixtureId,
    advanceDay,
    simToNextEvent,
    saveCurrentGame,
    theme,
    toggleTheme,
    toast,
    setToast,
    applyCustomPlayerToGame,
    simProgress,
  } = useGameStore();

  const [isSimmingDays, setIsSimmingDays] = useState<'DAY' | 'MATCH' | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [showDbEditor, setShowDbEditor] = useState(false);
  const [showCmdPalette, setShowCmdPalette] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [cbSafe, setCbSafe] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<'more' | 'overflow' | null>(null);

  // Sync theme / accessibility classes on <html>
  useEffect(() => { window.scrollTo(0, 0); }, [activeTab]);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('day-match', theme === 'light');
    root.classList.toggle('reduced-motion', reducedMotion);
    root.classList.toggle('cb-safe', cbSafe);
  }, [theme, reducedMotion, cbSafe]);

  // Apply the user's team primary color as the app accent (CSS variables).
  useEffect(() => {
    if (!game) return;
    const team = game.teams[game.userTeamId];
    if (!team) return;
    const root = document.documentElement;
    root.style.setProperty('--club-primary', team.primaryColor);
    root.style.setProperty('--club-secondary', team.secondaryColor);
    root.style.setProperty('--ui-accent', team.primaryColor);
    root.style.setProperty('--ui-accent-soft', `${team.primaryColor}24`);
    root.style.setProperty('--ui-accent-border', `${team.primaryColor}55`);
    const c = team.primaryColor.slice(1);
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    root.style.setProperty('--ui-accent-text', lum > 0.55 ? '#070B14' : '#ffffff');
    root.style.setProperty('--ui-accent-hover', team.secondaryColor);
  }, [game]);

  const handleAnimatedAdvanceDay = () => {
    setIsSimmingDays('DAY');
    setTimeout(() => {
      advanceDay();
      setIsSimmingDays(null);
    }, reducedMotion ? 20 : 220);
  };

  const handleAnimatedSimToMatch = () => {
    setIsSimmingDays('MATCH');
    setTimeout(() => {
      simToNextEvent();
      setIsSimmingDays(null);
    }, reducedMotion ? 20 : 340);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  // Keyboard shortcuts: Ctrl+K for command palette, Space for Continue
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCmdPalette((v) => !v);
        setCmdQuery('');
        return;
      }
      if (e.key === 'Escape' && showCmdPalette) {
        setShowCmdPalette(false);
        return;
      }
      if (
        e.code === 'Space' &&
        !showCmdPalette &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        if (game && !game.auction.isActive) {
          e.preventDefault();
          advanceDay();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [game, advanceDay, showCmdPalette]);

  const cmdResults = useMemo(() => {
    if (!game || !showCmdPalette) return { tabs: FLAT_NAV, players: [] };
    const q = cmdQuery.trim().toLowerCase();
    const tabs = q ? FLAT_NAV.filter((t) => t.label.toLowerCase().includes(q)) : FLAT_NAV;
    const players = q
      ? Object.values(game.players)
          .filter((p) => !p.isRetired && p.name.toLowerCase().includes(q))
          .slice(0, 8)
      : [];
    return { tabs, players };
  }, [game, showCmdPalette, cmdQuery]);

  if (!game) {
    return <StartScreen />;
  }

  if(game.sacked&&!game.offSeason&&!liveMatch&&(!game.auction.isActive||game.auction.phase==='RETENTION'))return <main className="mx-auto max-w-3xl space-y-4 p-5 text-slate-200">
    <h1 className="text-2xl font-bold">Your board has ended your contract</h1>
    <p>{game.inbox.find(x=>x.id.startsWith('msg_sacked_'))?.body}</p>
    <CareerDesk s={game}/>
    <button onClick={()=>saveCurrentGame()}>Save career</button>
  </main>
  const userTeam = game.teams[game.userTeamId];
  const unreadCount = game.inbox.filter((m) => !m.isRead).length;
  const injuredCount = userTeam.squadIds.filter((id) => game.players[id]?.injury).length;
  const selectedPlayer = selectedPlayerId ? game.players[selectedPlayerId] : null;
  const screenTitle = FLAT_NAV.find((item) => item.id === activeTab)?.label ?? 'Manager’s Desk';

  const todaysUserMatch = game.fixtures.find(
    (f) => !f.played && f.day === game.clock.day && (f.homeTeamId === userTeam.id || f.awayTeamId === userTeam.id)
  );
  const continueLabel = game.auction.isActive
    ? 'Auction Room'
    : todaysUserMatch
    ? 'Play Match'
    : 'Continue';

  const handleSmartContinue = () => {
    if (game.auction.isActive) {
      setActiveTab('AUCTION');
      return;
    }
    if (todaysUserMatch) {
      setActiveMatchFixtureId(todaysUserMatch.id);
      setActiveTab('MATCH_CENTER');
      return;
    }
    handleAnimatedAdvanceDay();
  };

  return (
    <div
      className={`floodlight-glow flex min-h-dvh ${
        theme === 'dark' ? 'bg-[#070B14] text-slate-100' : 'bg-[#FAF6EE] text-slate-900'
      }`}
    >
      {/* Sidebar (5 Grouped Sections) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#0D1424]/95 lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-4 py-4">
          <ClubCrest shortName={userTeam.shortName} color={userTeam.primaryColor} size="md" />
          <div className="min-w-0">
            <div className="truncate font-display text-base font-extrabold uppercase tracking-wide text-white">
              {userTeam.name}
            </div>
            <div className="text-xs font-semibold text-rose-400">IPL Manager • S{game.clock.seasonNumber}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-3">
          {NAV_GROUPS.map((group) => (
            <div key={group.group}>
              <div className="mb-1.5 px-3 text-[11px] font-extrabold uppercase tracking-widest text-slate-500">
                {group.group}
              </div>
              <div className="space-y-0.5">
                {group.items.filter((item) => item.id !== 'OFFSEASON' || !!game.offSeason).map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveTab(item.id)}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        active
                          ? 'border border-rose-500/40 bg-rose-600/15 text-white shadow-sm'
                          : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`h-4 w-4 ${active ? 'text-rose-400' : 'text-slate-400'}`} />
                        {item.label}
                      </span>
                      {item.id === 'INBOX' && unreadCount > 0 && (
                        <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                          {unreadCount}
                        </span>
                      )}
                      {item.id === 'TRAINING' && injuredCount > 0 && (
                        <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-slate-950 tabular-nums">
                          {injuredCount}
                        </span>
                      )}
                      {item.id === 'MATCH_CENTER' && liveMatch && !liveMatch.finishedResult && (
                        <span className="animate-pulse rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-black text-white">
                          LIVE
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800/80 p-3 space-y-2 text-xs text-slate-400">
          <InstallApp/>
          <button
            onClick={() => {
              setShowCmdPalette(true);
              setCmdQuery('');
            }}
            className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700"
          >
            <span className="flex items-center gap-1.5">
              <Command className="h-3.5 w-3.5 text-rose-400" /> Quick Jump
            </span>
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400">Ctrl+K</kbd>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Broadcast Bar */}
        <header className="game-bar sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0D1424]/95 px-4 py-2.5 pt-safe backdrop-blur lg:hidden">
          <ClubCrest shortName={userTeam.shortName} color={userTeam.primaryColor} size="sm" />
          <div className="min-w-0 flex-1 truncate font-display text-lg font-extrabold text-white"><small>{userTeam.shortName} · S{game.clock.seasonNumber} · DAY {game.clock.day}</small>{screenTitle}</div>
          <div className="flex shrink-0 items-center gap-2">
            <button onClick={handleSmartContinue} disabled={Boolean(isSimmingDays || simProgress?.active)} className="tap active:scale-[0.98] rounded-lg bg-rose-600 px-3 text-xs font-bold text-white focus-visible:ring-2 focus-visible:ring-rose-300">{continueLabel}</button>
            <button aria-label="More actions" onClick={() => setMobileSheet('overflow')} className="tap active:scale-[0.98] inline-flex items-center justify-center rounded-lg border border-slate-700 text-slate-200 focus-visible:ring-2 focus-visible:ring-rose-300"><MoreHorizontal className="h-5 w-5" /></button>
          </div>
        </header>
        <header className="sticky top-0 z-30 hidden flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0D1424]/95 px-4 py-2.5 backdrop-blur lg:flex">
          <div className="flex flex-wrap items-center gap-2">
            <span className="scorebug-tag bg-slate-800 px-3 py-1 font-display text-xs font-bold uppercase tracking-wider text-white tabular-nums">
              {formatGameDate(game.clock)} • Day {game.clock.day}
            </span>
            <span className="scorebug-tag bg-rose-600/20 px-3 py-1 font-display text-xs font-extrabold uppercase tracking-wider text-rose-300">
              {game.clock.phase.replace('_', ' ')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="hidden items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 sm:flex">
              <KeyRound className="h-3.5 w-3.5 text-slate-500" />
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
                className="w-16 bg-transparent text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
              />
            </div>

            <button
              onClick={saveCurrentGame}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              title="Save game"
            >
              <Save className="h-3.5 w-3.5 text-sky-400" /> <span className="hidden sm:inline">Save</span>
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
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              title="Export save to JSON file"
            >
              <Download className="h-3.5 w-3.5 text-slate-300" /> <span className="hidden sm:inline">Export</span>
            </button>

            <button
              onClick={toggleTheme}
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700"
              title={theme === 'dark' ? 'Switch to Day Match (Cream)' : 'Switch to Broadcast Night'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => setCbSafe((v) => !v)}
              className={`hidden rounded-lg border p-1.5 sm:inline-flex ${
                cbSafe
                  ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-white'
              }`}
              title="Toggle colour-blind-safe palette"
            >
              <Eye className="h-4 w-4" />
            </button>
            <button
              onClick={() => setReducedMotion((v) => !v)}
              className={`hidden rounded-lg border p-1.5 sm:inline-flex ${
                reducedMotion
                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-300'
                  : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-white'
              }`}
              title="Toggle reduced motion"
            >
              <Sparkles className="h-4 w-4" />
            </button>

            <button
              onClick={handleAnimatedSimToMatch}
              disabled={Boolean(isSimmingDays || simProgress?.active)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Sim to Match</span>
            </button>
            <button
              onClick={handleSmartContinue}
              disabled={Boolean(isSimmingDays || simProgress?.active)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 font-display text-sm font-extrabold uppercase tracking-wider text-white shadow-md hover:bg-rose-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" /> {continueLabel}
            </button>
          </div>
        </header>

        {/* Mobile Section Scroller */}
        {/* Content */}
        <main className="min-w-0 flex-1 p-2.5 pb-[calc(64px+env(safe-area-inset-bottom))] sm:px-4 sm:pt-4 lg:p-5 lg:pb-6 animate-fade-in" key={activeTab}>
          <Suspense fallback={<SkeletonCard />}>
            {activeTab === 'DASHBOARD' && <DashboardScreen />}
            {activeTab === 'OFFSEASON' && <OffSeasonScreen />}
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
          </Suspense>
        </main>
      </div>

      {/* Mobile Bottom Bar */}
      <nav aria-label="Game" className="game-dock fixed inset-x-0 bottom-0 z-40 grid h-[calc(56px+env(safe-area-inset-bottom))] grid-cols-5 border-t border-slate-800 bg-[#0D1424]/95 pb-safe backdrop-blur lg:hidden">
        {(
          [
            ['DASHBOARD', 'Home', LayoutDashboard],
            ['SQUAD', 'Squad', Users],
            ['MATCH_CENTER', 'Match', Tv],
            game.auction.isActive ? ['AUCTION', 'Auction', Gavel] : ['INBOX', 'Inbox', Mail],
            ['DASHBOARD', 'More', MoreHorizontal],
          ] as [NavTab, string, React.ComponentType<{ className?: string }>][]
        ).map(([id, label, Icon]) => {
          const active = label !== 'More' && activeTab === id;
          return (
            <button
              key={label}
              aria-current={active ? "page" : undefined}
              onClick={() => label === 'More' ? setMobileSheet('more') : setActiveTab(id)}
              className={`tap active:scale-[0.98] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold focus-visible:ring-2 focus-visible:ring-rose-300 ${
                (label === 'More' ? mobileSheet === 'more' : active) ? 'text-rose-400' : 'text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
              {id==='INBOX'&&unreadCount>0&&<span className="dock-count">{unreadCount>99?'99+':unreadCount}</span>}
            </button>
          );
        })}
      </nav>

      <BottomSheet open={mobileSheet === 'more'} onClose={() => setMobileSheet(null)} title="More screens">
        <div className="grid grid-cols-2 gap-2">
          {((game?.offSeason ? ['OFFSEASON', 'TACTICS', 'TRAINING', 'SCOUTING', 'STATS', 'FIXTURES', 'FINANCES', 'CLUB', game.auction.isActive?'INBOX':'AUCTION'] : ['TACTICS', 'TRAINING', 'SCOUTING', 'STATS', 'FIXTURES', 'FINANCES', 'CLUB', game.auction.isActive?'INBOX':'AUCTION']) as NavTab[]).map((id) => {
            const item = FLAT_NAV.find((entry) => entry.id === id)!;
            const Icon = item.icon;
            return <button key={id} onClick={() => { setActiveTab(id); setMobileSheet(null); }} className="tap active:scale-[0.98] flex items-center gap-2 rounded-xl bg-slate-800/70 px-3 py-2 text-left text-xs font-semibold text-slate-100 focus-visible:ring-2 focus-visible:ring-rose-300"><Icon className="h-4 w-4 shrink-0 text-rose-400" /><span className="truncate">{item.label}</span></button>;
          })}
        </div>
      </BottomSheet>
      <BottomSheet open={mobileSheet === 'overflow'} onClose={() => setMobileSheet(null)} title="Actions">
        <InstallApp/>
        <div className="grid gap-2">
          <button onClick={() => { handleAnimatedSimToMatch(); setMobileSheet(null); }} disabled={Boolean(isSimmingDays || simProgress?.active)} className="tap flex items-center gap-2 rounded-xl bg-slate-800 px-3 text-left text-sm font-semibold text-amber-300 disabled:opacity-50"><FastForward className="h-4 w-4" /> Sim to Match</button>
          <button onClick={() => { saveCurrentGame(); setMobileSheet(null); }} className="tap rounded-xl bg-slate-800 px-3 text-left text-sm text-white">Save</button>
          <button onClick={() => { const blob = new Blob([JSON.stringify(game, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `ipl_save_${game.saveName.replace(/\s+/g, '_').toLowerCase()}.json`; a.click(); URL.revokeObjectURL(url); setMobileSheet(null); }} className="tap rounded-xl bg-slate-800 px-3 text-left text-sm text-white">Export</button>
          <button onClick={() => { toggleTheme(); setMobileSheet(null); }} className="tap rounded-xl bg-slate-800 px-3 text-left text-sm text-white">Theme: {theme === 'dark' ? 'Broadcast Night' : 'Day Match'}</button>
          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2">
            <KeyRound className="h-4 w-4 shrink-0 text-slate-500" />
            <input
              type="password"
              placeholder="Secret code..."
              value={codeInput}
              onChange={(e) => {
                const val = e.target.value;
                setCodeInput(val);
                if (val.trim().toLowerCase() === 'strangeboots') {
                  setShowDbEditor(true);
                  setCodeInput('');
                  setMobileSheet(null);
                }
              }}
              className="w-full min-w-0 bg-transparent text-sm text-slate-200 placeholder:text-slate-500 focus:outline-none"
            />
          </div>
        </div>
      </BottomSheet>

      {/* Ctrl+K Command Palette */}
      {showCmdPalette && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/75 p-4 pt-20 backdrop-blur-sm"
          onClick={() => setShowCmdPalette(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700 bg-[#0D1424] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
              <Command className="h-4 w-4 text-rose-400" />
              <input
                autoFocus
                type="text"
                placeholder="Jump to screen or search any player..."
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {cmdResults.tabs.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => {
                      setActiveTab(t.id);
                      setShowCmdPalette(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    <Icon className="h-4 w-4 text-rose-400" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
              {cmdResults.players.length > 0 && (
                <div className="pt-2">
                  <div className="px-3 pb-1 text-[11px] font-bold uppercase text-slate-500">Players</div>
                  {cmdResults.players.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        setSelectedPlayerId(p.id);
                        setShowCmdPalette(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
                    >
                      <span className="font-bold">{p.name}</span>
                      <span className="text-slate-400">{p.contract.teamId ? game.teams[p.contract.teamId]?.shortName : 'Free Agent'}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Animated Day / Calendar Ticker Overlay */}
      {isSimmingDays && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-500/40 bg-[#0D1424] px-8 py-6 shadow-2xl">
            <CalendarClock className="h-8 w-8 animate-spin text-rose-400" />
            <div className="font-display text-lg font-extrabold uppercase tracking-wider text-white">
              {isSimmingDays === 'MATCH' ? 'Simulating to Next Match Day...' : 'Advancing Calendar Day...'}
            </div>
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full w-full animate-pulse bg-rose-500" />
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed left-4 right-4 top-[calc(env(safe-area-inset-top)+12px)] z-50 rounded-xl border border-rose-500/40 bg-[#0D1424] px-4 py-3 text-xs font-semibold text-rose-200 shadow-2xl lg:bottom-5 lg:left-auto lg:right-4 lg:top-auto">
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
