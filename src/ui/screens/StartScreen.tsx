import React, { useEffect, useState } from 'react';
import { Trophy, Play, FolderOpen, Trash2, Upload, KeyRound } from 'lucide-react';
import teamsRaw from '../../data/teams.json';
import { DifficultyLevel, GameState } from '../../engine/types';
import { useGameStore } from '../../state/gameStore';
import { deleteSaveSlot, listSaveSlots, SaveSlot } from '../../state/saveDb';
import { PlayerDatabaseEditorModal } from '../components/PlayerDatabaseEditorModal';

export const StartScreen: React.FC = () => {
  const { startNewGame, loadGameState } = useGameStore();
  const [selectedTeamId, setSelectedTeamId] = useState<string>(teamsRaw[0].id);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('NORMAL');
  const [startAtLeague, setStartAtLeague] = useState<boolean>(false);
  const [saves, setSaves] = useState<SaveSlot[]>([]);
  const [codeInput, setCodeInput] = useState('');
  const [showDbEditor, setShowDbEditor] = useState(false);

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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-6 py-10">
        {/* Hero */}
        <div className="mb-8 flex flex-col justify-between gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              <Trophy className="h-3.5 w-3.5" /> IPL Cricket Management Sim
            </div>
            <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
              IPL Manager <span className="text-emerald-400">2026</span>
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Take charge of an IPL franchise: Mega & Mini Auctions, Scouting, Tactics, Ball-by-Ball Matches, Finances & Multi-Season Career.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5">
              <KeyRound className="h-3.5 w-3.5 text-slate-500" />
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
                className="w-28 bg-transparent text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
              />
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800">
              <Upload className="h-4 w-4 text-sky-400" />
              Import Save JSON
              <input type="file" accept=".json" className="hidden" onChange={handleImportSave} />
            </label>
          </div>
        </div>

        {showDbEditor && <PlayerDatabaseEditorModal onClose={() => setShowDbEditor(false)} />}

        <div className="grid gap-8 lg:grid-cols-3">
          {/* Left 2 cols: Franchise Picker */}
          <div className="lg:col-span-2">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-400">Select Your Franchise</h2>
            <div className="grid gap-3 sm:grid-cols-2">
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

          {/* Right Col: Settings & Saved Games */}
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-slate-400">Career Setup</h2>

              <div className="mb-4 rounded-lg bg-slate-950/70 p-3">
                <div className="text-xs text-slate-400">Selected Club</div>
                <div className="mt-0.5 text-lg font-bold text-white">{chosen.name}</div>
                <div className="mt-1 text-xs text-emerald-400">Board Objective: {chosen.expectedTarget.replace('_', ' ')}</div>
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">Difficulty</label>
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
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
              >
                <Play className="h-4 w-4 fill-current" /> Start Career
              </button>
            </div>

            {/* Saved Careers */}
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-slate-400">
                <FolderOpen className="h-4 w-4 text-sky-400" /> Saved Careers
              </h2>
              {saves.length === 0 ? (
                <p className="text-xs text-slate-500">No saved careers yet. Saves are stored locally in IndexedDB.</p>
              ) : (
                <div className="space-y-2">
                  {saves.map((s) => (
                    <div key={s.saveId} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                      <button
                        onClick={() => loadGameState(s.state)}
                        className="flex-1 text-left hover:text-emerald-400"
                      >
                        <div className="text-sm font-bold text-white">{s.saveName}</div>
                        <div className="text-xs text-slate-400">
                          Season {s.seasonNumber} • Day {s.day}
                        </div>
                      </button>
                      <button
                        onClick={() => handleDeleteSave(s.saveId)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                        title="Delete save"
                      >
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
