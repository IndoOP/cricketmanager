import React, { useMemo, useState } from 'react';
import { X, Download, Upload, RotateCcw, Save, Search, Database, Plus, Mail, UserPlus } from 'lucide-react';
import { Player, PlayerRole } from '../../engine/types';
import { SeededRNG } from '../../engine/rng';
import { useGameStore } from '../../state/gameStore';
import {
  clearCustomRatingsMap,
  createInitialDatabase,
  FixedRatingEntry,
  loadCustomRatingsMap,
  saveCustomRatingsMap,
} from '../../data/dbLoader';
import { formatRole, getPlayerOverall, isBowlerRole } from '../../engine/playerUtils';
import { syncPlayerRatingsFromCareerStats } from '../../engine/statsRatingEngine';
import { recomputeRatings, setBaseRating } from '../../engine/ratingLayers';

interface PlayerDatabaseEditorModalProps {
  activePlayers?: Record<string, Player>;
  onApplyToActiveGame?: (updatedPlayer: Player) => void;
  onClose: () => void;
}

const ROLES: { value: PlayerRole; label: string }[] = [
  { value: 'OPENER', label: 'Opener' },
  { value: 'TOP_ORDER', label: 'Top Order' },
  { value: 'MIDDLE_ORDER', label: 'Middle Order' },
  { value: 'FINISHER', label: 'Finisher' },
  { value: 'WICKETKEEPER', label: 'Wicketkeeper' },
  { value: 'ALL_ROUNDER_PACE', label: 'Pace All-Rounder' },
  { value: 'ALL_ROUNDER_SPIN', label: 'Spin All-Rounder' },
  { value: 'PACE_BOWLER', label: 'Pace Bowler' },
  { value: 'SPIN_BOWLER', label: 'Spin Bowler' },
];

export const PlayerDatabaseEditorModal: React.FC<PlayerDatabaseEditorModalProps> = ({
  activePlayers,
  onApplyToActiveGame,
  onClose,
}) => {
  const { addCustomPlayerToGame } = useGameStore();
  const [playersMap, setPlayersMap] = useState<Record<string, Player>>(() => {
    if (activePlayers) return structuredClone(activePlayers);
    return createInitialDatabase(new SeededRNG(2027), 'team_mi').players;
  });

  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string>(() => Object.keys(playersMap)[0] ?? '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const customCount = Object.keys(loadCustomRatingsMap()).length;

  const filteredList = useMemo(() => {
    return Object.values(playersMap)
      .filter((p) => !p.isRetired)
      .filter((p) => {
        if (teamFilter === 'FREE') return p.contract.teamId === null;
        if (teamFilter !== 'ALL') return p.contract.teamId === teamFilter;
        return true;
      })
      .filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a))
      .slice(0, 120);
  }, [playersMap, search, teamFilter]);

  const selected = playersMap[selectedId];

  const updateField = (updater: (p: Player) => void) => {
    if (!selected) return;
    const copy = structuredClone(selected);
    updater(copy);
    setPlayersMap((prev) => ({ ...prev, [copy.id]: copy }));
  };

  const handleSavePlayerToLocal = () => {
    if (!selected) return;
    const customMap = loadCustomRatingsMap();
    const key = selected.contract.teamId ? `${selected.contract.teamId}:${selected.name}` : selected.id;
    const entry: FixedRatingEntry = {
      key,
      name: selected.name,
      ratingMode: 'fixed',
      role: selected.role,
      isOverseas: selected.isOverseas,
      basePriceCr: selected.basePriceCr,
      batting: { ...selected.batting },
      bowling: { ...selected.bowling },
      mental: { ...selected.mental },
      fielding: { catching: selected.fielding.catching },
      physical: { fitness: selected.physical.fitness },
      fatigue: selected.fatigue,
      careerStats: { ...selected.careerStats },
    };
    customMap[key] = entry;
    customMap[selected.name] = entry;
    saveCustomRatingsMap(customMap);
    onApplyToActiveGame?.(structuredClone(selected));
    setStatusMsg(`Saved ${selected.name} to local memory!`);
  };

  const handleExportBatsmen = () => {
    const customMap = loadCustomRatingsMap();
    const entries = Object.values(playersMap)
      .filter((p) => !p.isRetired)
      .filter((p) => !isBowlerRole(p.role))
      .map((p) => {
        const key = p.contract.teamId ? `${p.contract.teamId}:${p.name}` : p.id;
        return (
          customMap[key] ?? {
            key,
            name: p.name,
            ratingMode: 'fixed',
            role: p.role,
            isOverseas: p.isOverseas,
            basePriceCr: p.basePriceCr,
            batting: p.batting,
            bowling: p.bowling,
            mental: p.mental,
            fielding: { catching: p.fielding.catching },
            physical: { fitness: p.physical.fitness },
            fatigue: 0,
            careerStats: p.careerStats,
          }
        );
      });

    const blob = new Blob(
      [JSON.stringify({ meta: { exportedAt: new Date().toISOString() }, players: entries }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ipl2027_batsmen_custom.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Exported ${entries.length} batsmen to ipl2027_batsmen_custom.json.`);
  };

  const handleExportBowlers = () => {
    const customMap = loadCustomRatingsMap();
    const entries = Object.values(playersMap)
      .filter((p) => !p.isRetired)
      .filter((p) => isBowlerRole(p.role))
      .map((p) => {
        const key = p.contract.teamId ? `${p.contract.teamId}:${p.name}` : p.id;
        return (
          customMap[key] ?? {
            key,
            name: p.name,
            ratingMode: 'fixed',
            role: p.role,
            isOverseas: p.isOverseas,
            basePriceCr: p.basePriceCr,
            batting: p.batting,
            bowling: p.bowling,
            mental: p.mental,
            fielding: { catching: p.fielding.catching },
            physical: { fitness: p.physical.fitness },
            fatigue: 0,
            careerStats: p.careerStats,
          }
        );
      });

    const blob = new Blob(
      [JSON.stringify({ meta: { exportedAt: new Date().toISOString() }, players: entries }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ipl2027_bowlers_custom.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Exported ${entries.length} bowlers to ipl2027_bowlers_custom.json.`);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const arr = Array.isArray(parsed.players) ? (parsed.players as FixedRatingEntry[]) : [];
        const customMap = loadCustomRatingsMap();
        const nextPlayers = { ...playersMap };

        for (const entry of arr) {
          if (entry.ratingMode !== 'fixed') continue;
          customMap[entry.key] = entry;
          customMap[entry.name] = entry;
          const match = Object.values(nextPlayers).find(
            (p) => p.id === entry.key || `${p.contract.teamId}:${p.name}` === entry.key || p.name === entry.name
          );
          if (match) {
            const copy = structuredClone(match);
            if (entry.batting) copy.batting = { ...entry.batting };
            if (entry.bowling) copy.bowling = { ...entry.bowling };
            if (entry.mental) copy.mental = { ...entry.mental };
            if (entry.fielding) copy.fielding.catching = entry.fielding.catching;
            if (entry.physical) copy.physical.fitness = entry.physical.fitness;
            nextPlayers[copy.id] = copy;
            onApplyToActiveGame?.(copy);
          }
        }
        saveCustomRatingsMap(customMap);
        setPlayersMap(nextPlayers);
        setStatusMsg(`Imported ${arr.length} player entries to local memory.`);
      } catch {
        setStatusMsg('Invalid JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleReset = () => {
    clearCustomRatingsMap();
    const fresh = createInitialDatabase(new SeededRNG(2027), 'team_mi').players;
    setPlayersMap(fresh);
    setStatusMsg('Cleared all custom edits from local memory.');
  };

  const numInput = (label: string, val: number, onChange: (n: number) => void, min = 20, max = 99) => (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-300">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={val}
        onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value) || min)))}
        className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-right font-bold text-white"
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-emerald-500/40 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-black text-white">Player Database Editor (Unlocked: strangeboots)</h2>
              <p className="text-[11px] text-slate-400">
                Edits persist in localStorage ({customCount} custom entries) & apply to new games.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportBatsmen}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
            >
              <Download className="h-3.5 w-3.5" /> Export Batsmen JSON
            </button>
            <button
              onClick={handleExportBowlers}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
            >
              <Download className="h-3.5 w-3.5" /> Export Bowlers JSON
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700">
              <Upload className="h-3.5 w-3.5 text-emerald-400" /> Import JSON
              <input type="file" accept=".json" className="hidden" onChange={handleImportJson} />
            </label>
            <button
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/30"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
            <button
              onClick={() => setShowAddForm(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 px-3 py-1.5 text-xs font-bold text-indigo-300 hover:bg-indigo-500/30">
              <UserPlus className="h-3.5 w-3.5" /> Add Custom Player
            </button>
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="border-b border-emerald-500/30 bg-emerald-500/15 px-5 py-2 text-xs font-semibold text-emerald-300">
            {statusMsg}
          </div>
        )}

        <div className="grid flex-1 overflow-hidden md:grid-cols-12">
          {/* Left Player List */}
          <div className="flex flex-col border-r border-slate-800 bg-slate-950/40 md:col-span-4 overflow-hidden">
            <div className="space-y-2 border-b border-slate-800 p-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search player..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white"
                />
              </div>
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">All Players</option>
                <option value="FREE">Auction / Free Agents</option>
                <option value="team_csk">CSK</option>
                <option value="team_mi">MI</option>
                <option value="team_rcb">RCB</option>
                <option value="team_kkr">KKR</option>
                <option value="team_dc">DC</option>
                <option value="team_pbks">PBKS</option>
                <option value="team_rr">RR</option>
                <option value="team_srh">SRH</option>
                <option value="team_gt">GT</option>
                <option value="team_lsg">LSG</option>
              </select>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
              {filteredList.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition ${
                    p.id === selectedId ? 'bg-emerald-500/15 text-emerald-300' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-bold text-white">{p.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {formatRole(p.role)} • {p.nationality}
                    </div>
                  </div>
                  <span className="font-black text-emerald-400">{getPlayerOverall(p)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Right Editor Form */}
          <div className="overflow-y-auto p-5 md:col-span-8">
            {selected ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-lg font-black text-white">{selected.name}</h3>
                    <p className="text-xs text-slate-400">
                      OVR: <strong className="text-emerald-400">{getPlayerOverall(selected)}</strong> • Age {selected.age} •{' '}
                      {selected.nationality}
                    </p>
                  </div>
                  <button
                    onClick={handleSavePlayerToLocal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Save className="h-3.5 w-3.5" /> Save to Local Memory
                  </button>
                </div>

                {/* Meta */}
                <div className="grid gap-3 sm:grid-cols-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">Role</label>
                    <select
                      value={selected.role}
                      onChange={(e) => updateField((p) => (p.role = e.target.value as PlayerRole))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                    >
                      <option value="OPENER">Opener</option>
                      <option value="TOP_ORDER">Top Order</option>
                      <option value="MIDDLE_ORDER">Middle Order</option>
                      <option value="FINISHER">Finisher</option>
                      <option value="WICKETKEEPER">Wicketkeeper</option>
                      <option value="ALL_ROUNDER_PACE">Pace All-Rounder</option>
                      <option value="ALL_ROUNDER_SPIN">Spin All-Rounder</option>
                      <option value="PACE_BOWLER">Pace Bowler</option>
                      <option value="SPIN_BOWLER">Spin Bowler</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Base Price (Cr)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={selected.basePriceCr}
                      onChange={(e) => updateField((p) => (p.basePriceCr = Math.max(0.2, Number(e.target.value) || 0.2)))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={selected.isOverseas}
                        onChange={(e) => updateField((p) => (p.isOverseas = e.target.checked))}
                        className="h-4 w-4 accent-emerald-500"
                      />
                      Overseas Player
                    </label>
                  </div>
                </div>

                {/* Career Stats Editor (Drives Match Engine Performance) */}
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 text-xs">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-bold uppercase tracking-wider text-emerald-300">
                      Career Stats (Drives Match Ratings & Performance)
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Bat Avg:{' '}
                      {(
                        selected.careerStats.runs /
                        Math.max(1, selected.careerStats.innings - selected.careerStats.notOuts)
                      ).toFixed(1)}{' '}
                      • SR:{' '}
                      {(selected.careerStats.balls > 0
                        ? (selected.careerStats.runs / selected.careerStats.balls) * 100
                        : 0
                      ).toFixed(1)}{' '}
                      • Econ:{' '}
                      {selected.careerStats.ballsBowled > 0
                        ? (selected.careerStats.runsConceded / (selected.careerStats.ballsBowled / 6)).toFixed(2)
                        : '-'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {(
                      [
                        ['matches', 'Matches'],
                        ['innings', 'Bat Inns'],
                        ['notOuts', 'Not Outs'],
                        ['runs', 'Runs'],
                        ['balls', 'Balls Faced'],
                        ['fours', 'Fours'],
                        ['sixes', 'Sixes'],
                        ['fifties', '50s'],
                        ['hundreds', '100s'],
                        ['highScore', 'High Score'],
                        ['bowlingInnings', 'Bowl Inns'],
                        ['ballsBowled', 'Balls Bowled'],
                        ['runsConceded', 'Runs Conc.'],
                        ['wickets', 'Wickets'],
                        ['catches', 'Catches'],
                      ] as [keyof Player['careerStats'], string][]
                    ).map(([field, label]) => (
                      <div key={field}>
                        <label className="mb-0.5 block text-[10px] text-slate-400">{label}</label>
                        <input
                          type="number"
                          min={0}
                          value={Number(selected.careerStats[field] ?? 0)}
                          onChange={(e) => {
                            const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                            updateField((p) => {
                              (p.careerStats as unknown as Record<string, number>)[field] = val;
                              if (field === 'ballsBowled') {
                                p.careerStats.oversBowled = Number((val / 6).toFixed(1));
                              }
                              syncPlayerRatingsFromCareerStats(p);
                            });
                          }}
                          className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Attributes */}
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                    <div className="text-[11px] font-bold uppercase text-emerald-400">Batting</div>
                    {numInput('vs Pace', selected.batting.vsPace, (n) => updateField((p) => { setBaseRating(p, 'batting.vsPace', n - (p.mods?.['batting.vsPace'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('vs Spin', selected.batting.vsSpin, (n) => updateField((p) => { setBaseRating(p, 'batting.vsSpin', n - (p.mods?.['batting.vsSpin'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Power', selected.batting.power, (n) => updateField((p) => { setBaseRating(p, 'batting.power', n - (p.mods?.['batting.power'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Timing', selected.batting.timing, (n) => updateField((p) => { setBaseRating(p, 'batting.timing', n - (p.mods?.['batting.timing'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Running', selected.batting.running, (n) => updateField((p) => { setBaseRating(p, 'batting.running', n - (p.mods?.['batting.running'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Temperament', selected.batting.temperament, (n) => updateField((p) => { setBaseRating(p, 'batting.temperament', n - (p.mods?.['batting.temperament'] ?? 0)); recomputeRatings(p); }))}
                  </div>

                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                    <div className="text-[11px] font-bold uppercase text-sky-400">Bowling</div>
                    {numInput('Speed', selected.bowling.speed, (n) => updateField((p) => { setBaseRating(p, 'bowling.speed', n - (p.mods?.['bowling.speed'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Swing', selected.bowling.swing, (n) => updateField((p) => { setBaseRating(p, 'bowling.swing', n - (p.mods?.['bowling.swing'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Seam', selected.bowling.seam, (n) => updateField((p) => { setBaseRating(p, 'bowling.seam', n - (p.mods?.['bowling.seam'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Spin', selected.bowling.spin, (n) => updateField((p) => { setBaseRating(p, 'bowling.spin', n - (p.mods?.['bowling.spin'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Accuracy', selected.bowling.accuracy, (n) => updateField((p) => { setBaseRating(p, 'bowling.accuracy', n - (p.mods?.['bowling.accuracy'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Variations', selected.bowling.variations, (n) => updateField((p) => { setBaseRating(p, 'bowling.variations', n - (p.mods?.['bowling.variations'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Death Skill', selected.bowling.deathSkill, (n) => updateField((p) => { setBaseRating(p, 'bowling.deathSkill', n - (p.mods?.['bowling.deathSkill'] ?? 0)); recomputeRatings(p); }))}
                  </div>

                  <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5">
                    <div className="text-[11px] font-bold uppercase text-amber-400">Mental & Physical</div>
                    {numInput('Composure', selected.mental.composure, (n) => updateField((p) => { setBaseRating(p, 'mental.composure', n - (p.mods?.['mental.composure'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Big Match', selected.mental.bigMatch, (n) => updateField((p) => { setBaseRating(p, 'mental.bigMatch', n - (p.mods?.['mental.bigMatch'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Leadership', selected.mental.leadership, (n) => updateField((p) => { setBaseRating(p, 'mental.leadership', n - (p.mods?.['mental.leadership'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Consistency', selected.mental.consistency, (n) => updateField((p) => { setBaseRating(p, 'mental.consistency', n - (p.mods?.['mental.consistency'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Catching', selected.fielding.catching, (n) => updateField((p) => { setBaseRating(p, 'fielding.catching', n - (p.mods?.['fielding.catching'] ?? 0)); recomputeRatings(p); }))}
                    {numInput('Fitness', selected.physical.fitness, (n) => updateField((p) => (p.physical.fitness = n)), 20, 100)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">Select a player on the left to edit their stats.</p>
            )}
          </div>
        </div>

        {/* Add Custom Player Form */}
        <div className="flex-1 overflow-y-auto p-5 md:col-span-8 hidden md:flex">
          <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
            <UserPlus className="h-5 w-5 text-indigo-400" />
            Add Custom Player
          </h3>
          <p className="mb-5 text-xs text-slate-400">
            Create a brand-new player in the database. Choose to add them directly to your squad
            (as a free-agent signing) or keep them available for the auction pool.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
            }}
            className="grid gap-3 sm:grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-xs"
          >
            <div className="col-span-2">
              <label className="mb-1 block text-slate-400">Player Name</label>
              <input
                type="text"
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-slate-400">Nationality / Team</label>
              <input
                type="text"
                placeholder="e.g. India, Australia, England"
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">Role</label>
              <select className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white">
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-slate-200">
                <input type="checkbox" className="h-4 w-4 accent-indigo-500" /> Overseas Player
              </label>
            </div>
            <div className="col-span-2">
              <button
                type="button"
                className="w-full rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-indigo-400"
                onClick={() => {
                  setStatusMsg('Add Custom Player form — wire up submit handler to create player.');
                }}
              >
                Create Custom Player
              </button>
            </div>
          </form>
        </div>

        {/* Mobile: toggle visible add form */}
        {showAddForm && (
          <div className="md:hidden flex-1 overflow-y-auto p-5 md:col-span-8">
            <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
              <UserPlus className="h-5 w-5 text-indigo-400" />
              Add Custom Player
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
              }}
              className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4 text-xs"
            >
              <div className="col-span-2">
                <label className="mb-1 block text-slate-400">Player Name</label>
                <input type="text" className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-slate-400">Nationality / Team</label>
                <input type="text" placeholder="e.g. India" className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white" />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Role</label>
                <select className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white">
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-slate-200">
                  <input type="checkbox" className="h-4 w-4 accent-indigo-500" /> Overseas Player
                </label>
              </div>
              <div className="col-span-2">
                <button
                  type="button"
                  className="w-full rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-indigo-400"
                  onClick={() => setShowAddForm(false)}
                >
                  Close
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
