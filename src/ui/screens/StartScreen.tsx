import { legacyNames } from '../../data/careerModes';
import { InstallApp } from '../components/InstallApp';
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
  const [start, setStart] = useState<'AUCTION' | 'SKIP' | 'LEGACY' | 'TIMELINE'>('AUCTION');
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
    <div className="lobby">
      <div className="lobby-wrap">
        <header className="lobby-bar">
          <div><img src="/favicon.svg" alt="" width="28" height="28"/> IPL MANAGER</div>
          <InstallApp/>
        </header>
        <div className="lobby-hero">
          <div className="hero-copy">
            <span>FRANCHISE CRICKET</span>
            <h1>IPL <em>Manager</em></h1>
            <p>Build your squad. Lead every over.</p>
          </div>
          <img className="hero-ball" src="/favicon.svg" alt=""/>
        </div>
        {saves[0] && <button className="resume" onClick={()=>loadGameState(saves[0].state)}>
          <Play size={18} fill="currentColor"/> <b>Continue</b><span>{saves[0].saveName} · Day {saves[0].day}</span>
        </button>}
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

        <div className="lobby-layout">
          <section className="club-picker">
            <h2 className="lobby-title"><span>01</span>Choose your franchise</h2>
            <div className="club-grid">
              {teamsRaw.map(t => <button key={t.id} aria-label={t.name} aria-pressed={t.id===chosen.id}
                style={{'--club':t.primaryColor,'--trim':t.secondaryColor} as React.CSSProperties}
                onClick={()=>setSelectedTeamId(t.id)}>
                <span className="club-shield">{t.shortName}</span>
                <span className="club-info"><strong>{t.name}</strong><small><Trophy size={12}/> {t.titles} titles</small></span>
              </button>)}
            </div>
          </section>
          <div className="lobby-side">
            <section className="career-card">
              <h2 className="lobby-title"><span>02</span>Career setup</h2>
              <div className="chosen-club" style={{'--club':chosen.primaryColor} as React.CSSProperties}>
                <strong>{chosen.name}</strong>
                <small>{chosen.expectedTarget.replaceAll('_',' ').toLowerCase()} · {chosen.titles} titles · ₹{chosen.brandValueCr} Cr brand</small>
              </div>
              <div className="mb-5">
                <label className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Difficulty</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['EASY', 'NORMAL', 'HARD'] as DifficultyLevel[]).map((d) => (
                    <button
                      key={d} aria-pressed={difficulty===d}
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
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">Career mode</label>
                <div className="grid grid-cols-2 gap-2">
                  {([['AUCTION','Retention & Auction'], ['SKIP','Skip to League'],
                    ['LEGACY','Legacy'], ['TIMELINE','Real Timeline · 2027']] as const).map(([id,label]) => (
                    <button key={id} aria-pressed={start === id} onClick={() => setStart(id)}
                      className={'rounded-lg border px-2 py-2 text-xs font-semibold ' + (start === id
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                        : 'border-slate-700 bg-slate-800 text-slate-400 hover:border-slate-500')}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-400">{{
                  AUCTION:'Choose your retentions and build a squad at the mega auction.',
                  SKIP:'Simulate the mini auction and take over before the league begins.',
                  LEGACY:'Bid for prime Raina, Russell, McCullum and more alongside current players. Nobody ages or retires.',
                  TIMELINE:'Start on opening day with the 2027 post-auction squads and remaining purses. Players age normally.'
                }[start]}</p>
                {start === 'LEGACY' && (
                  <details className="mt-2 text-xs text-slate-300">
                    <summary className="cursor-pointer font-semibold text-emerald-300">View all {legacyNames.length} legends</summary>
                    <ul className="mt-2 grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-lg bg-slate-950/50 p-3">
                      {legacyNames.map(name => <li key={name}>{name}</li>)}
                    </ul>
                  </details>
                )}
              </div>

              <button
                onClick={() => startNewGame(selectedTeamId, difficulty, start === 'SKIP', start === 'LEGACY' || start === 'TIMELINE' ? start : 'CLASSIC')}
                className="start-career"
              >
                <Play size={17} fill="currentColor" /> Start Career
              </button>
            </section>
          </div>
        </div>
        <div className="lobby-footer">
            {/* Saved Careers */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-sky-400">
                <FolderOpen className="h-4 w-4" /> Saved Careers
              </h2>
              {saves.length === 0 ? (
                <div className="rounded-xl border border-slate-800/50 bg-slate-950/50 p-6 text-center">
                  <p className="text-xs text-slate-500">No saved careers yet.</p>
                  <p className="text-[10px] text-slate-600">Your careers are saved on this device.</p>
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
          <div className="lobby-tools"><div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 w-full sm:w-auto">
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
    </div>
  );
};
