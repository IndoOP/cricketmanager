import React, { useEffect, useState } from 'react';
import { Trophy, Play, FolderOpen, Trash2, Upload, KeyRound, Info, X, Lock, Sparkles } from 'lucide-react';
import teamsRaw from '../../data/teams.json';
import { DifficultyLevel, GameState } from '../../engine/types';
import { useGameStore } from '../../state/gameStore';
import { deleteSaveSlot, listSaveSlots, SaveSlot } from '../../state/saveDb';
import { PlayerDatabaseEditorModal } from '../components/PlayerDatabaseEditorModal';

const DIFFICULTY: { id: DifficultyLevel; label: string; desc: string; color: string }[] = [
  { id: 'EASY', label: 'Easy', desc: 'Forgiving AI, bigger purse', color: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' },
  { id: 'NORMAL', label: 'Normal', desc: 'Balanced simulation', color: 'bg-sky-500/10 border-sky-500/30 text-sky-400' },
  { id: 'HARD', label: 'Hard', desc: 'Tight purse, ruthless AI', color: 'bg-rose-500/10 border-rose-500/30 text-rose-400' },
];

export const StartScreen: React.FC = () => {
  const { startNewGame, loadGameState } = useGameStore();
  const [selectedTeamId, setSelectedTeamId] = useState<string>(teamsRaw[0].id);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('NORMAL');
  const [startAtLeague, setStartAtLeague] = useState<boolean>(false);
  const [saves, setSaves] = useState<SaveSlot[]>([]);
  const [codeInput, setCodeInput] = useState('');
  const [showDbEditor, setShowDbEditor] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);

  useEffect(() => {
    listSaveSlots().then(setSaves).catch(() => {});
  }, []);

  const handleDeleteSave = async (id: string) => {
    await deleteSaveSlot(id);
    setSaves(await listSaveSlots());
  };

  const handleImportSave = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as GameState;
        if (parsed && parsed.teams && parsed.players) {
          loadGameState(parsed);
        }
      } catch {
        alert('Invalid save JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const chosen = teamsRaw.find((t) => t.id === selectedTeamId) ?? teamsRaw[0];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100">
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-emerald-500/5 blur-[120px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-sky-500/5 blur-[120px] pointer-events-none" />
      <div className="mx-auto max-w-6xl px-6 py-12 relative z-10">
        {/* Hero */}
        <div className="mb-10 rounded-3xl border border-emerald-500/20 bg-gradient-to-b from-slate-900/80 via-slate-850/60 to-slate-950/90 p-8 sm:p-10 shadow-2xl shadow-emerald-500/10">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-6">
            <div className="flex-1 space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
                <Trophy className="h-3.5 w-3.5" /> IPL Cricket Manager Sim
              </div>
              <div className="flex items-baseline gap-2">
                <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl">
                  IPL Manager <span className="text-emerald-400">2026</span>
                </h1>
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  <Lock className="h-3 w-3" /> BETA v1.2
                </span>
              </div>
              <p className="text-sm text-slate-400 max-w-xl leading-relaxed">
                Take charge of an IPL franchise. Mega &amp; Mini Auctions, Scouting, Tactics, Ball-by-Ball Matches, Finances &amp; Multi-Season Career.
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
                <span><Sparkles className="h-3.5 w-3.5 inline text-emerald-400 mr-1" /> Stat-driven player ratings</span>
                <span>Phase-wise bowling splits</span>
                <span>Custom database editor</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-end gap-2 md:gap-4">
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 w-full sm:w-auto">
                <KeyRound className="h-4 w-4 text-slate-500" />
                <input
                  type="password"
                  placeholder="Access code..."
                  value={codeInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCodeInput(val);
                    if (val.trim().toLowerCase() === 'strangeboots') {
                      setShowDbEditor(true);
                      setCodeInput('');
                    }
                  }}
                  className="flex-1 bg-transparent text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
                />
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 w-full sm:w-auto">
                <Upload className="h-4 w-4 text-sky-400" />
                Import Save JSON
                <input type="file" accept=".json" className="hidden" onChange={handleImportSave} />
              </label>
              <button
                onClick={() => setShowChangelog(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 w-full sm:w-auto"
              >
                <Info className="h-4 w-4 text-sky-400" />
                Changelog
              </button>
            </div>
          </div>
        </div>

        {showDbEditor && <PlayerDatabaseEditorModal onClose={() => setShowDbEditor(false)} />}

        {showChangelog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={() => setShowChangelog(false)}>
            <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 p-5">
                <h2 className="text-xl font-bold text-white">Changelog — IPL Manager 2027</h2>
                <button onClick={() => setShowChangelog(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="border-l border-emerald-500 pl-4">
                  <h3 className="text-sm font-bold text-emerald-400 uppercase tracking-wider">v1.2.0 — Bowling Stats & Grooming</h3>
                  <ul className="list-disc list-inside text-sm text-slate-300 space-y-2 mt-2">
                    <li>Stat-driven bowling engine: real phase-wise bowling splits (powerplay / middle / death) drive ratings and match engine.</li>
                    <li>Bowling stat profile panel in player detail modal (by phase: economy, wickets, dots, boundaries).</li>
                    <li>Grooming mechanism for uncapped/prospect players: stage tracking (PROSPECT → DEVELOPING → BREAKOUT → STAR), post-match growth, off-season training, potential ceiling.</li>
                    <li>Dexie save schema v3 with grooming field migration.</li>
                  </ul>
                </div>
                <div className="border-l border-sky-500 pl-4">
                  <h3 className="text-sm font-bold text-sky-400 uppercase tracking-wider">v1.1.0 — Batting Stats Overhaul</h3>
                  <ul className="list-disc list-inside text-sm text-slate-300 space-y-2 mt-2">
                    <li>Real pace/spin batting splits for all 465 IPL 2027 players drive ratings and match engine.</li>
                    <li>Bayesian shrinkage vs role priors for small-sample reliability.</li>
                    <li>Live in-game stat accrual updates profiles after every match.</li>
                  </ul>
                </div>
                <div className="border-l border-amber-500 pl-4">
                  <h3 className="text-sm font-bold text-amber-400 uppercase tracking-wider">v1.0.0 — Initial Release</h3>
                  <ul className="list-disc list-inside text-sm text-slate-300 space-y-2 mt-2">
                    <li>IPL franchise management: Mega & Mini auctions, retention, scouting.</li>
                    <li>Ball-by-ball match simulation with tactics and live mode.</li>
                    <li>Multi-season career with finances, facilities, and board expectations.</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-[1fr_400px]">
          {/* Left: Franchise Picker */}
          <div className="lg:col-span-1">
            <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-400">Select Your Franchise</h2>
            <div className="space-y-2">
              {teamsRaw.map((t) => {
                const active = t.id === selectedTeamId;
                return (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTeamId(t.id)}
                    className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition ${
                      active
                        ? 'border-emerald-500 bg-slate-900 ring-2 ring-emerald-500/30'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-xs font-black text-white shadow"
                        style={{ backgroundColor: t.primaryColor }}
                      >
                        {t.shortName}
                      </div>
                      <div>
                        <div className="font-bold text-white">{t.name}</div>
                        <div className="text-xs text-slate-400">
                          Titles: {t.titles} • Target: {t.expectedTarget.replace('_', ' ')}
                        </div>
                      </div>
                    </div>
                    <div className="text-right text-xs text-slate-400">
                      Brand<br />
                      <span className="font-semibold text-slate-200">₹{t.brandValueCr} Cr</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Settings & Saved Careers */}
          <div className="space-y-6">
            {/* Career Setup */}
            <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-slate-900/80 to-slate-950 p-6 shadow-lg shadow-emerald-500/10">
              <h2 className="mb-5 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-emerald-400">
                <Play className="h-4 w-4" /> Career Setup
              </h2>

              <div className="mb-6 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="text-[10px] text-slate-400 uppercase tracking-wider">Selected Club</div>
                <div className="mt-0.5 text-lg font-bold text-white">{chosen.name}</div>
                <div className="mt-1 text-xs text-emerald-400">Board Objective: {chosen.expectedTarget.replace('_', ' ')}</div>
              </div>

              <div className="mb-5">
                <label className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Difficulty</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['EASY', 'NORMAL', 'HARD'] as DifficultyLevel[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => setDifficulty(d)}
                      className={`rounded-lg border py-1.5 text-xs font-bold transition ${
                        difficulty === d
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-5">
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">Starting Point</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setStartAtLeague(false)}
                    className={`rounded-lg border px-2 py-2 text-xs font-semibold ${
                      !startAtLeague
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    Retention & Auction
                  </button>
                  <button
                    onClick={() => setStartAtLeague(true)}
                    className={`rounded-lg border px-2 py-2 text-xs font-semibold ${
                      startAtLeague
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    Skip to League
                  </button>
                </div>
              </div>

              <button
                onClick={() => startNewGame(selectedTeamId, difficulty, startAtLeague)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400 hover:shadow-emerald-500/40"
              >
                <Play className="h-4 w-4 fill-current" /> Start Career
              </button>
            </div>

            {/* Saved Careers */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-sky-400">
                <FolderOpen className="h-4 w-4" /> Saved Careers
              </h2>
              {saves.length === 0 ? (
                <div className="rounded-xl border border-slate-800/50 bg-slate-950/50 p-6 text-center">
                  <p className="text-xs text-slate-500">No saved careers yet.</p>
                  <p className="text-[10px] text-slate-600">Saves are stored locally in IndexedDB.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {saves.map((s) => (
                    <div key={s.saveId} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                      <button onClick={() => loadGameState(s.state)} className="flex-1 text-left hover:text-emerald-400">
                        <div className="text-sm font-bold text-white">{s.saveName}</div>
                        <div className="text-xs text-slate-400">Season {s.seasonNumber} • Day {s.day}</div>
                      </button>
                      <button onClick={() => handleDeleteSave(s.saveId)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400" title="Delete save">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
