import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  Upload,
  RotateCcw,
  Save,
  Search,
  Database,
  UserPlus,
  Undo2,
  Redo2,
  Copy,
  Sparkles,
  Sliders,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  ArrowUpDown,
} from 'lucide-react';
import {
  BatterArchetype,
  BattingHand,
  BowlingStyle,
  Player,
  PlayerRole,
} from '../../engine/types';
import { SeededRNG } from '../../engine/rng';
import { useGameStore } from '../../state/gameStore';
import {
  clearCustomRatingsMap,
  createInitialDatabase,
  CUSTOM_DB_FORMAT_VERSION,
  loadCustomRatingsMap,
  playerToFixedEntry,
  saveCustomRatingsMap,
  validateAndParseCustomDb,
} from '../../data/dbLoader';
import { generatePlayer } from '../../data/playerGenerator';
import { createEmptySeasonStats, formatRole, getBattingRating, getBowlingRating, getPlayerOverall, isBowlerRole } from '../../engine/playerUtils';
import { ensureRatingLayers } from '../../engine/ratingLayers';
import { simulateCareerForPlayer } from '../../engine/simulatedCareer';
import { ALL_TAG_IDS, TAG_REGISTRY } from '../../engine/tags';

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

const BOWLING_STYLES: BowlingStyle[] = [
  'RAF',
  'RAFM',
  'RAM',
  'LAF',
  'LAFM',
  'OB',
  'LB',
  'SLA',
  'LWS',
  'NONE',
];

const ARCHETYPES: BatterArchetype[] = ['ANCHOR', 'AGGRESSIVE', 'BALANCED', 'FINISHER'];

type SortKey = 'OVR' | 'NAME' | 'AGE' | 'ROLE' | 'TEAM';
type RatingGroup = 'batting' | 'bowling' | 'mental' | 'fielding' | 'physical' | 'hidden';

const PAGE_SIZE = 50;

function clampRating(v: number): number {
  return Math.max(1, Math.min(99, Math.round(v)));
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Cheap signature of everything the editor can change (used to detect unsaved edits). */
function editSignature(p: Player): string {
  return JSON.stringify([
    p.name, p.age, p.nationality, p.role, p.isOverseas, p.isUncapped, p.battingHand,
    p.bowlingStyle, p.archetype, p.basePriceCr, p.batting, p.bowling, p.mental,
    p.fielding, p.physical, p.hidden, p.tags,
  ]);
}

function defaultBowlingStyleForRole(role: PlayerRole): BowlingStyle {
  if (role === 'PACE_BOWLER' || role === 'ALL_ROUNDER_PACE') return 'RAF';
  if (role === 'SPIN_BOWLER' || role === 'ALL_ROUNDER_SPIN') return 'LB';
  return 'NONE';
}

function buildNewCustomPlayerForm(seed = Date.now()): {
  name: string;
  age: number;
  nationality: string;
  isOverseas: boolean;
  isUncapped: boolean;
  role: PlayerRole;
  battingHand: BattingHand;
  bowlingStyle: BowlingStyle;
  archetype: BatterArchetype;
  basePriceCr: number;
  addToUserSquad: boolean;
  saveToLocal: boolean;
  batting: Player['batting'];
  bowling: Player['bowling'];
  mental: Player['mental'];
  fielding: Player['fielding'];
  physical: Player['physical'];
  hidden: Player['hidden'];
} {
  const template = generatePlayer(new SeededRNG(seed), `custom_preview`, {
    tier: 'STARTER',
    isOverseas: false,
    role: 'MIDDLE_ORDER',
  });
  return {
    name: '',
    age: 22,
    nationality: 'India',
    isOverseas: false,
    isUncapped: true,
    role: 'MIDDLE_ORDER',
    battingHand: 'RHB',
    bowlingStyle: 'NONE',
    archetype: template.archetype,
    basePriceCr: 0.5,
    addToUserSquad: true,
    saveToLocal: true,
    batting: { ...template.batting },
    bowling: { ...template.bowling },
    mental: { ...template.mental },
    fielding: { ...template.fielding },
    physical: { ...template.physical },
    hidden: { ...template.hidden },
  };
}

export const PlayerDatabaseEditorModal: React.FC<PlayerDatabaseEditorModalProps> = ({
  activePlayers,
  onApplyToActiveGame,
  onClose,
}) => {
  const { game, addCustomPlayerToGame } = useGameStore();

  const initialSnapshot = useMemo(() => {
    if (activePlayers) return structuredClone(activePlayers);
    return createInitialDatabase(new SeededRNG(2027), 'team_mi').players;
  }, [activePlayers]);

  const [playersMap, setPlayersMap] = useState<Record<string, Player>>(() => structuredClone(initialSnapshot));
  const [undoStack, setUndoStack] = useState<Record<string, Player>[]>([]);
  const [redoStack, setRedoStack] = useState<Record<string, Player>[]>([]);

  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | PlayerRole>('ALL');
  const [editedOnly, setEditedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('OVR');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string>(() => Object.keys(initialSnapshot)[0] ?? '');
  const [mobileShowDrawer, setMobileShowDrawer] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  // Add-player drawer/sheet state
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [newPlayerForm, setNewPlayerForm] = useState(() => buildNewCustomPlayerForm());

  // Bulk edit drawer state
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [bulkGroup, setBulkGroup] = useState<RatingGroup | 'all'>('batting');
  const [bulkDelta, setBulkDelta] = useState<number>(5);

  // Copy ratings picker
  const [copySourceId, setCopySourceId] = useState<string>('');

  const [customCount, setCustomCount] = useState<number>(() => Object.keys(loadCustomRatingsMap()).length);

  // ---- Auto-save: every edit goes to local memory (and the running game) without a click ----
  const lastSavedSig = useRef<Record<string, string> | null>(null);
  if (lastSavedSig.current === null) {
    const init: Record<string, string> = {};
    for (const [id, pl] of Object.entries(initialSnapshot)) init[id] = editSignature(pl);
    lastSavedSig.current = init;
  }
  const latestPlayers = useRef(playersMap);
  latestPlayers.current = playersMap;
  const onApplyRef = useRef(onApplyToActiveGame);
  onApplyRef.current = onApplyToActiveGame;
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saved'>('idle');

  const flushAutoSave = React.useCallback((): number => {
    const saved = lastSavedSig.current!;
    let customMap: Record<string, ReturnType<typeof playerToFixedEntry>> | null = null;
    let n = 0;
    for (const pl of Object.values(latestPlayers.current)) {
      if (pl.isRetired) continue;
      const sig = editSignature(pl);
      if (saved[pl.id] === sig) continue;
      customMap ??= loadCustomRatingsMap();
      const entry = playerToFixedEntry(pl);
      customMap[entry.key] = entry;
      customMap[pl.name] = entry;
      onApplyRef.current?.(structuredClone(pl));
      saved[pl.id] = sig;
      n++;
    }
    if (customMap && n > 0) {
      saveCustomRatingsMap(customMap);
      setCustomCount(Object.keys(customMap).length);
    }
    return n;
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const n = flushAutoSave();
      if (n > 0) {
        setAutoSaveState('saved');
        setStatusMsg(`Auto-saved ${n} player${n === 1 ? '' : 's'} to local memory & applied to active game.`);
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [playersMap, flushAutoSave]);

  // Never lose the last edit when the modal closes.
  useEffect(() => () => { flushAutoSave(); }, [flushAutoSave]);

  // Dynamic team filter options built from data
  const teamOptions = useMemo(() => {
    const ids = new Set<string>();
    Object.values(playersMap).forEach((p) => {
      if (!p.isRetired && p.contract.teamId) ids.add(p.contract.teamId);
    });
    return Array.from(ids)
      .map((id) => ({
        id,
        label: game?.teams[id]?.shortName ?? id.replace(/^team_/, '').toUpperCase(),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [playersMap, game?.teams]);

  const isPlayerEdited = (p: Player): boolean => {
    const base = initialSnapshot[p.id];
    if (!base) return true; // newly added custom player
    return (
      p.name !== base.name ||
      p.age !== base.age ||
      p.nationality !== base.nationality ||
      p.role !== base.role ||
      p.isOverseas !== base.isOverseas ||
      p.battingHand !== base.battingHand ||
      p.bowlingStyle !== base.bowlingStyle ||
      p.archetype !== base.archetype ||
      p.basePriceCr !== base.basePriceCr ||
      JSON.stringify(p.batting) !== JSON.stringify(base.batting) ||
      JSON.stringify(p.bowling) !== JSON.stringify(base.bowling) ||
      JSON.stringify(p.mental) !== JSON.stringify(base.mental) ||
      JSON.stringify(p.fielding) !== JSON.stringify(base.fielding) ||
      JSON.stringify(p.physical) !== JSON.stringify(base.physical) ||
      JSON.stringify(p.hidden) !== JSON.stringify(base.hidden)
    );
  };

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = Object.values(playersMap)
      .filter((p) => !p.isRetired)
      .filter((p) => {
        if (teamFilter === 'FREE') return p.contract.teamId === null;
        if (teamFilter !== 'ALL') return p.contract.teamId === teamFilter;
        return true;
      })
      .filter((p) => roleFilter === 'ALL' || p.role === roleFilter)
      .filter((p) => !editedOnly || isPlayerEdited(p))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.nationality.toLowerCase().includes(q));

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'OVR') cmp = getPlayerOverall(a) - getPlayerOverall(b);
      else if (sortBy === 'NAME') cmp = a.name.localeCompare(b.name);
      else if (sortBy === 'AGE') cmp = a.age - b.age;
      else if (sortBy === 'ROLE') cmp = formatRole(a.role).localeCompare(formatRole(b.role));
      else if (sortBy === 'TEAM') {
        const ta = a.contract.teamId ?? 'ZZZ';
        const tb = b.contract.teamId ?? 'ZZZ';
        cmp = ta.localeCompare(tb);
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [playersMap, search, teamFilter, roleFilter, editedOnly, sortBy, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredList.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedList = filteredList.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selected = playersMap[selectedId];
  const baselineSelected = selected ? initialSnapshot[selected.id] : undefined;

  const commitMutation = (mutator: (draft: Record<string, Player>) => void) => {
    setUndoStack((prev) => [...prev.slice(-24), structuredClone(playersMap)]);
    setRedoStack([]);
    setPlayersMap((prev) => {
      const next = structuredClone(prev);
      mutator(next);
      return next;
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, structuredClone(playersMap)]);
    setUndoStack((u) => u.slice(0, -1));
    setPlayersMap(prev);
    setStatusMsg('Undid last edit.');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, structuredClone(playersMap)]);
    setRedoStack((r) => r.slice(0, -1));
    setPlayersMap(next);
    setStatusMsg('Redid edit.');
  };

  const updateSelected = (updater: (p: Player) => void) => {
    if (!selected) return;
    commitMutation((draft) => {
      const target = draft[selected.id];
      if (target) updater(target);
    });
  };

  const handleSavePlayerToLocal = () => {
    if (!selected) return;
    const customMap = loadCustomRatingsMap();
    const entry = playerToFixedEntry(selected);
    customMap[entry.key] = entry;
    customMap[selected.name] = entry;
    saveCustomRatingsMap(customMap);
    setCustomCount(Object.keys(customMap).length);
    onApplyToActiveGame?.(structuredClone(selected));
    lastSavedSig.current![selected.id] = editSignature(selected);
    setStatusMsg(`Saved ${selected.name} (all fields) to local memory & applied to active game.`);
  };

  const handleResetPlayer = () => {
    if (!selected || !baselineSelected) return;
    commitMutation((draft) => {
      draft[selected.id] = structuredClone(baselineSelected);
    });
    setStatusMsg(`Reset ${selected.name} to initial values.`);
  };

  const handleCopyRatingsFrom = () => {
    if (!selected || !copySourceId) return;
    const src = playersMap[copySourceId];
    if (!src) return;
    updateSelected((p) => {
      p.batting = { ...src.batting };
      p.bowling = { ...src.bowling };
      p.mental = { ...src.mental };
      p.fielding = { ...src.fielding };
      p.physical = { ...src.physical };
    });
    setStatusMsg(`Copied ratings from ${src.name} to ${selected.name}.`);
  };

  const handleRegenerateRatings = () => {
    if (!selected) return;
    const gen = generatePlayer(new SeededRNG(Date.now()), selected.id, {
      tier: selected.basePriceCr >= 1.5 ? 'MARQUEE' : selected.basePriceCr >= 0.75 ? 'STARTER' : 'SQUAD',
      isOverseas: selected.isOverseas,
      role: selected.role,
    });
    updateSelected((p) => {
      p.batting = { ...gen.batting };
      p.bowling = { ...gen.bowling };
      p.mental = { ...gen.mental };
      p.fielding = { ...gen.fielding };
      p.physical = { ...gen.physical };
      p.archetype = gen.archetype;
    });
    setStatusMsg(`Regenerated role-based ratings for ${selected.name}.`);
  };

  const handleBulkApply = () => {
    if (filteredList.length === 0 || bulkDelta === 0) return;
    const ids = new Set(filteredList.map((p) => p.id));
    const applyGroup = (obj: Record<string, number>) => {
      for (const k of Object.keys(obj)) {
        obj[k] = clampRating(obj[k] + bulkDelta);
      }
    };
    commitMutation((draft) => {
      for (const id of ids) {
        const p = draft[id];
        if (!p) continue;
        if (bulkGroup === 'all' || bulkGroup === 'batting') applyGroup(p.batting as unknown as Record<string, number>);
        if (bulkGroup === 'all' || bulkGroup === 'bowling') applyGroup(p.bowling as unknown as Record<string, number>);
        if (bulkGroup === 'all' || bulkGroup === 'mental') applyGroup(p.mental as unknown as Record<string, number>);
        if (bulkGroup === 'all' || bulkGroup === 'fielding') applyGroup(p.fielding as unknown as Record<string, number>);
        if (bulkGroup === 'all' || bulkGroup === 'physical') applyGroup(p.physical as unknown as Record<string, number>);
        if (bulkGroup === 'all' || bulkGroup === 'hidden') applyGroup(p.hidden as unknown as Record<string, number>);
      }
    });
    setStatusMsg(`Applied ${bulkDelta > 0 ? '+' : ''}${bulkDelta} to ${bulkGroup} for ${ids.size} filtered players.`);
    setShowBulkEdit(false);
  };

  const downloadJson = (filename: string, payload: unknown) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportFullDb = () => {
    const entries = Object.values(playersMap)
      .filter((p) => !p.isRetired)
      .map(playerToFixedEntry);
    downloadJson('ipl2027_full_database_custom.json', {
      version: CUSTOM_DB_FORMAT_VERSION,
      meta: { exportedAt: new Date().toISOString(), count: entries.length },
      players: entries,
    });
    setStatusMsg(`Exported full database (${entries.length} players, v${CUSTOM_DB_FORMAT_VERSION}).`);
  };

  const handleExportSplit = (kind: 'batsmen' | 'bowlers') => {
    const entries = Object.values(playersMap)
      .filter((p) => !p.isRetired)
      .filter((p) => (kind === 'bowlers' ? isBowlerRole(p.role) : !isBowlerRole(p.role)))
      .map(playerToFixedEntry);
    downloadJson(`ipl2027_${kind}_custom.json`, {
      version: CUSTOM_DB_FORMAT_VERSION,
      meta: { exportedAt: new Date().toISOString(), count: entries.length },
      players: entries,
    });
    setStatusMsg(`Exported ${entries.length} ${kind}.`);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result ?? '{}'));
        const validated = validateAndParseCustomDb(raw);
        if (!validated.ok) {
          setStatusMsg(`Import failed: ${validated.error}`);
          return;
        }
        const customMap = loadCustomRatingsMap();
        let applied = 0;
        commitMutation((draft) => {
          const byKey = new Map<string, Player>();
          const byName = new Map<string, Player>();
          for (const p of Object.values(draft)) {
            const k = p.contract.teamId ? `${p.contract.teamId}:${p.name}` : p.id;
            byKey.set(k, p);
            byName.set(p.name, p);
          }
          for (const entry of validated.entries) {
            customMap[entry.key] = entry;
            customMap[entry.name] = entry;
            const target = byKey.get(entry.key) ?? byName.get(entry.name);
            if (target) {
              if (entry.age !== undefined) target.age = entry.age;
              if (entry.nationality) target.nationality = entry.nationality;
              if (entry.role) target.role = entry.role;
              if (entry.isOverseas !== undefined) target.isOverseas = entry.isOverseas;
              if (entry.isUncapped !== undefined) target.isUncapped = entry.isUncapped;
              if (entry.battingHand) target.battingHand = entry.battingHand;
              if (entry.bowlingStyle) target.bowlingStyle = entry.bowlingStyle;
              if (entry.archetype) target.archetype = entry.archetype;
              if (entry.basePriceCr !== undefined) target.basePriceCr = entry.basePriceCr;
              if (entry.batting) target.batting = { ...entry.batting };
              if (entry.bowling) target.bowling = { ...entry.bowling };
              if (entry.mental) target.mental = { ...entry.mental };
              if (entry.fielding) target.fielding = { ...target.fielding, ...entry.fielding };
              if (entry.physical) target.physical = { ...target.physical, ...entry.physical };
              if (entry.hidden) target.hidden = { ...target.hidden, ...entry.hidden };
              if (entry.battingProfile) target.battingProfile = structuredClone(entry.battingProfile);
              if (entry.bowlingProfile) target.bowlingProfile = structuredClone(entry.bowlingProfile);
              onApplyToActiveGame?.(structuredClone(target));
              applied++;
            }
          }
        });
        saveCustomRatingsMap(customMap);
        setCustomCount(Object.keys(customMap).length);
        setStatusMsg(`Imported ${validated.entries.length} entries (v${validated.version}), updated ${applied} players.`);
      } catch {
        setStatusMsg('Import failed: invalid JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetAllConfirmed = () => {
    clearCustomRatingsMap();
    setCustomCount(0);
    setConfirmResetAll(false);
    const fresh = activePlayers
      ? structuredClone(activePlayers)
      : createInitialDatabase(new SeededRNG(2027), 'team_mi').players;
    const freshSigs: Record<string, string> = {};
    for (const [id, pl] of Object.entries(fresh)) freshSigs[id] = editSignature(pl);
    lastSavedSig.current = freshSigs; // so auto-save doesn't immediately re-save the reset values
    setPlayersMap(fresh);
    setUndoStack([]);
    setRedoStack([]);
    setStatusMsg('Cleared all saved custom overrides.');
  };

  const handleCreateCustomPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newPlayerForm.name.trim();
    if (!trimmedName) {
      setStatusMsg('Please enter a player name.');
      return;
    }
    const id = `custom_${trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`;
    const newPlayer: Player = {
      id,
      name: trimmedName,
      age: newPlayerForm.age,
      nationality: newPlayerForm.nationality.trim() || 'India',
      isOverseas: newPlayerForm.isOverseas,
      isUncapped: newPlayerForm.isUncapped,
      role: newPlayerForm.role,
      battingHand: newPlayerForm.battingHand,
      bowlingStyle: newPlayerForm.bowlingStyle,
      archetype: newPlayerForm.archetype,
      basePriceCr: Math.max(0.2, newPlayerForm.basePriceCr),
      auctionSet: newPlayerForm.basePriceCr >= 1.5 ? 'MARQUEE' : 'BATTERS',
      batting: { ...newPlayerForm.batting },
      bowling: { ...newPlayerForm.bowling },
      mental: { ...newPlayerForm.mental },
      fielding: { ...newPlayerForm.fielding },
      physical: { ...newPlayerForm.physical },
      hidden: { ...newPlayerForm.hidden },
      form: 70,
      fatigue: 0,
      morale: 75,
      happiness: 75,
      playingTimePromise: 'STARTER',
      contract: { teamId: null, salaryCr: 0, yearsRemaining: 0 },
      injury: null,
      seasonStats: createEmptySeasonStats(),
      careerStats: {
        ...createEmptySeasonStats(),
        seasons: 0,
        titles: 0,
        momAwards: 0,
      },
      seasonHistory: [],
      isRetired: false,
    };
    // Give the new player a career that matches his ratings, so they don't collapse after a match or two.
    simulateCareerForPlayer(newPlayer, new SeededRNG(hashSeed(`${id}:${Date.now()}`)));
    ensureRatingLayers(newPlayer);
    addCustomPlayerToGame(newPlayer, { addToUserSquad: newPlayerForm.addToUserSquad });

    if (newPlayerForm.saveToLocal) {
      const customMap = loadCustomRatingsMap();
      const entry = playerToFixedEntry(newPlayer);
      customMap[entry.key] = entry;
      customMap[newPlayer.name] = entry;
      saveCustomRatingsMap(customMap);
      setCustomCount(Object.keys(customMap).length);
    }

    lastSavedSig.current![newPlayer.id] = editSignature(newPlayer);
    setPlayersMap((prev) => ({ ...prev, [newPlayer.id]: newPlayer }));
    setSelectedId(newPlayer.id);
    setShowAddSheet(false);
    setNewPlayerForm(buildNewCustomPlayerForm());
    setStatusMsg(`Created ${newPlayer.name} (${newPlayerForm.addToUserSquad ? 'User Squad' : 'Auction / Free Agent'}).`);
  };

  const renderSliderGroup = (
    title: string,
    groupKey: RatingGroup,
    fields: { key: string; label: string }[],
  ) => {
    if (!selected) return null;
    const currentGroup = selected[groupKey] as unknown as Record<string, number>;
    const baseGroup = baselineSelected?.[groupKey] as unknown as Record<string, number> | undefined;
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">{title}</div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {fields.map(({ key, label }) => {
            const val = currentGroup[key] ?? 50;
            const baseVal = baseGroup?.[key];
            const diff = baseVal !== undefined ? val - baseVal : 0;
            return (
              <div key={key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">{label}</span>
                  <div className="flex items-center gap-1.5 tabular-nums">
                    {diff !== 0 && (
                      <span className={`text-[11px] font-bold ${diff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {diff > 0 ? `+${diff}` : diff}
                      </span>
                    )}
                    <span className="font-bold text-white">{val}</span>
                    {baseVal !== undefined && diff !== 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected((p) => {
                            (p[groupKey] as unknown as Record<string, number>)[key] = baseVal;
                          })
                        }
                        title={`Reset ${label} to ${baseVal}`}
                        className="text-slate-500 hover:text-amber-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={1}
                  max={99}
                  value={val}
                  onChange={(e) =>
                    updateSelected((p) => {
                      (p[groupKey] as unknown as Record<string, number>)[key] = Number(e.target.value);
                    })
                  }
                  className="h-2 w-full cursor-pointer accent-emerald-500"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const baselineOvr = baselineSelected ? getPlayerOverall(baselineSelected) : null;
  const currentOvr = selected ? getPlayerOverall(selected) : 0;
  const ovrDiff = baselineOvr !== null ? currentOvr - baselineOvr : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm">
      <div className="mobile-modal-full flex h-full max-h-[100dvh] sm:h-auto sm:max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden sm:rounded-2xl border border-emerald-500/40 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950 px-3 py-2.5 sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <Database className="h-5 w-5 shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <h2 className="truncate text-sm sm:text-base font-black text-white">Player Database Editor</h2>
              <p className="truncate text-[11px] text-slate-400">
                {customCount} saved overrides • auto-saving • v{CUSTOM_DB_FORMAT_VERSION}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              title="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              title="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setShowBulkEdit((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/30"
            >
              <Sliders className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Bulk Edit</span>
            </button>
            <button
              onClick={handleExportFullDb}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/30"
            >
              <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Export Full DB</span>
            </button>
            <button
              onClick={() => handleExportSplit('batsmen')}
              className="hidden md:inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-700"
            >
              Bat JSON
            </button>
            <button
              onClick={() => handleExportSplit('bowlers')}
              className="hidden md:inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-700"
            >
              Bowl JSON
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700">
              <Upload className="h-3.5 w-3.5 text-emerald-400" /> <span className="hidden sm:inline">Import</span>
              <input type="file" accept=".json" className="hidden" onChange={handleImportJson} />
            </label>
            <button
              onClick={() => setShowAddSheet(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/25 px-2.5 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/35"
            >
              <UserPlus className="h-3.5 w-3.5" /> Add
            </button>
            <button
              onClick={() => setConfirmResetAll(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 px-2.5 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/30"
            >
              <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Reset</span>
            </button>
            <button onClick={onClose} className="tap inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Reset confirmation banner */}
        {confirmResetAll && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs text-rose-200">
            <span className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-rose-400" />
              Clear all saved custom overrides in local memory?
            </span>
            <div className="flex items-center gap-2">
              <button onClick={() => setConfirmResetAll(false)} className="rounded-lg bg-slate-800 px-3 py-1 font-semibold text-slate-200">
                Cancel
              </button>
              <button onClick={handleResetAllConfirmed} className="rounded-lg bg-rose-600 px-3 py-1 font-bold text-white">
                Confirm Reset
              </button>
            </div>
          </div>
        )}

        {/* Bulk Edit bar */}
        {showBulkEdit && (
          <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs">
            <span className="font-bold text-amber-300">Bulk Edit ({filteredList.length} filtered):</span>
            <select
              value={bulkGroup}
              onChange={(e) => setBulkGroup(e.target.value as RatingGroup | 'all')}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            >
              <option value="batting">Batting</option>
              <option value="bowling">Bowling</option>
              <option value="mental">Mental</option>
              <option value="fielding">Fielding</option>
              <option value="physical">Physical</option>
              <option value="hidden">Hidden</option>
              <option value="all">All Groups</option>
            </select>
            <input
              type="number"
              min={-30}
              max={30}
              value={bulkDelta}
              onChange={(e) => setBulkDelta(Number(e.target.value) || 0)}
              className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-white"
            />
            <button onClick={handleBulkApply} className="rounded-lg bg-amber-500 px-3 py-1 font-bold text-slate-950">
              Apply Delta
            </button>
          </div>
        )}

        {statusMsg && (
          <div className="flex items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-500/15 px-4 py-1.5 text-xs font-semibold text-emerald-300">
            <span className="min-w-0 truncate">{statusMsg}</span>
            <button onClick={() => setStatusMsg(null)} className="text-emerald-200 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Main Body: List + Edit Drawer */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Left Player List / Table */}
          <div className={`flex min-h-0 flex-col border-r border-slate-800 bg-slate-950/40 lg:w-[400px] lg:shrink-0 ${mobileShowDrawer ? 'hidden lg:flex' : 'flex-1 lg:flex-initial'}`}>
            <div className="space-y-2 border-b border-slate-800 p-2.5 sm:p-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search player or country..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={teamFilter}
                  onChange={(e) => {
                    setTeamFilter(e.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="ALL">All Teams</option>
                  <option value="FREE">Auction / Free Agents</option>
                  {teamOptions.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <select
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value as 'ALL' | PlayerRole);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="ALL">All Roles</option>
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                  >
                    <option value="OVR">Sort: OVR</option>
                    <option value="NAME">Sort: Name</option>
                    <option value="AGE">Sort: Age</option>
                    <option value="ROLE">Sort: Role</option>
                    <option value="TEAM">Sort: Team</option>
                  </select>
                  <button
                    onClick={() => setSortAsc((v) => !v)}
                    className="rounded border border-slate-700 bg-slate-950 p-1 text-slate-300 hover:text-white"
                    title="Toggle sort direction"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </div>
                <label className="flex items-center gap-1.5 text-slate-300">
                  <input
                    type="checkbox"
                    checked={editedOnly}
                    onChange={(e) => {
                      setEditedOnly(e.target.checked);
                      setPage(1);
                    }}
                  />
                  Edited only
                </label>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-800/60">
              {pagedList.map((p) => {
                const edited = isPlayerEdited(p);
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setSelectedId(p.id);
                      setMobileShowDrawer(true);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                      p.id === selectedId ? 'bg-emerald-500/15 text-emerald-300' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-bold text-white">{p.name}</span>
                        {edited && (
                          <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            Edited
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {formatRole(p.role)} • {p.age}y • {p.nationality}
                      </div>
                    </div>
                    <span className="shrink-0 font-black text-emerald-400 tabular-nums">{getPlayerOverall(p)}</span>
                  </button>
                );
              })}
              {pagedList.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">No players match your filters.</div>
              )}
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-400">
              <span>
                {filteredList.length} players • Page {safePage}/{totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-slate-700 p-1 text-slate-200 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-slate-700 p-1 text-slate-200 disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Editor Panel (Drawer on mobile, Flex-1 on desktop) */}
          <div className={`min-h-0 flex-1 overflow-y-auto p-3.5 sm:p-5 ${mobileShowDrawer ? 'block' : 'hidden lg:block'}`}>
            {selected ? (
              <div className="space-y-4">
                {/* Mobile back button */}
                <button
                  onClick={() => setMobileShowDrawer(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 lg:hidden"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Back to Player List
                </button>

                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-lg font-black text-white">{selected.name}</h3>
                      {isPlayerEdited(selected) && (
                        <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                          Edited
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 tabular-nums">
                      OVR: <strong className="text-emerald-400">{currentOvr}</strong>
                      {ovrDiff !== 0 && (
                        <span className={`ml-1.5 font-bold ${ovrDiff > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          ({baselineOvr} → {currentOvr}, {ovrDiff > 0 ? `+${ovrDiff}` : ovrDiff})
                        </span>
                      )}
                      {' '}• BAT {getBattingRating(selected)} • BOWL {getBowlingRating(selected)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {baselineSelected && isPlayerEdited(selected) && (
                      <button
                        onClick={handleResetPlayer}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Reset Player
                      </button>
                    )}
                    <button
                      onClick={handleSavePlayerToLocal}
                      className="tap inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      <Save className="h-3.5 w-3.5" /> {autoSaveState === 'saved' ? 'Auto-saved ✓' : 'Auto-save on'}
                    </button>
                  </div>
                </div>

                {/* Quick Tools: Copy from player + Role regenerate */}
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/40 p-2.5 text-xs">
                  <select
                    value={copySourceId}
                    onChange={(e) => setCopySourceId(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                  >
                    <option value="">Copy ratings from another player...</option>
                    {Object.values(playersMap)
                      .filter((p) => p.id !== selected.id && !p.isRetired)
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .slice(0, 200)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({getPlayerOverall(p)})
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={handleCopyRatingsFrom}
                    disabled={!copySourceId}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                  <button
                    onClick={handleRegenerateRatings}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 px-2.5 py-1.5 font-semibold text-indigo-300 hover:bg-indigo-500/30"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Regenerate by Role
                  </button>
                </div>

                {/* Identity & Contract Meta */}
                <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 text-xs sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-slate-400">Name</label>
                    <input
                      type="text"
                      value={selected.name}
                      onChange={(e) => updateSelected((p) => (p.name = e.target.value))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Age</label>
                    <input
                      type="number"
                      min={15}
                      max={48}
                      value={selected.age}
                      onChange={(e) => updateSelected((p) => (p.age = Math.max(15, Math.min(48, Number(e.target.value) || 20))))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Nationality</label>
                    <input
                      type="text"
                      value={selected.nationality}
                      onChange={(e) => updateSelected((p) => (p.nationality = e.target.value))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Role</label>
                    <select
                      value={selected.role}
                      onChange={(e) => updateSelected((p) => (p.role = e.target.value as PlayerRole))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      {ROLES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Batting Hand</label>
                    <select
                      value={selected.battingHand}
                      onChange={(e) => updateSelected((p) => (p.battingHand = e.target.value as BattingHand))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      <option value="RHB">Right-Handed (RHB)</option>
                      <option value="LHB">Left-Handed (LHB)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Bowling Style</label>
                    <select
                      value={selected.bowlingStyle}
                      onChange={(e) => updateSelected((p) => (p.bowlingStyle = e.target.value as BowlingStyle))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      {BOWLING_STYLES.map((bs) => (
                        <option key={bs} value={bs}>
                          {bs}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Archetype</label>
                    <select
                      value={selected.archetype}
                      onChange={(e) => updateSelected((p) => (p.archetype = e.target.value as BatterArchetype))}
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    >
                      {ARCHETYPES.map((arch) => (
                        <option key={arch} value={arch}>
                          {arch}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">Base Price (Cr)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0.2}
                      value={selected.basePriceCr}
                      onChange={(e) =>
                        updateSelected((p) => (p.basePriceCr = Math.max(0.2, Number(e.target.value) || 0.2)))
                      }
                      className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                    />
                  </div>
                  <div className="flex items-center gap-4 pt-4">
                    <label className="flex items-center gap-1.5 text-slate-200">
                      <input
                        type="checkbox"
                        checked={selected.isOverseas}
                        onChange={(e) => updateSelected((p) => (p.isOverseas = e.target.checked))}
                      />
                      Overseas
                    </label>
                    <label className="flex items-center gap-1.5 text-slate-200">
                      <input
                        type="checkbox"
                        checked={selected.isUncapped}
                        onChange={(e) => updateSelected((p) => (p.isUncapped = e.target.checked))}
                      />
                      Uncapped
                    </label>
                  </div>
                </div>

                {/* Sliders */}
                {renderSliderGroup('Batting', 'batting', [
                  { key: 'vsPace', label: 'vs Pace' },
                  { key: 'vsSpin', label: 'vs Spin' },
                  { key: 'timing', label: 'Timing' },
                  { key: 'power', label: 'Power' },
                  { key: 'running', label: 'Running' },
                  { key: 'temperament', label: 'Temperament' },
                ])}

                {renderSliderGroup('Bowling', 'bowling', [
                  { key: 'speed', label: 'Speed' },
                  { key: 'swing', label: 'Swing' },
                  { key: 'seam', label: 'Seam' },
                  { key: 'spin', label: 'Spin' },
                  { key: 'accuracy', label: 'Accuracy' },
                  { key: 'variations', label: 'Variations' },
                  { key: 'deathSkill', label: 'Death Skill' },
                ])}

                {renderSliderGroup('Mental', 'mental', [
                  { key: 'composure', label: 'Composure' },
                  { key: 'bigMatch', label: 'Big Match' },
                  { key: 'leadership', label: 'Leadership' },
                  { key: 'consistency', label: 'Consistency' },
                ])}

                {renderSliderGroup('Fielding', 'fielding', [
                  { key: 'catching', label: 'Catching' },
                  { key: 'ground', label: 'Ground' },
                  { key: 'throwing', label: 'Throwing' },
                  { key: 'wicketkeeping', label: 'Wicketkeeping' },
                ])}

                {renderSliderGroup('Physical', 'physical', [
                  { key: 'fitness', label: 'Fitness' },
                  { key: 'stamina', label: 'Stamina' },
                  { key: 'injuryProneness', label: 'Injury Proneness' },
                ])}

                {renderSliderGroup('Hidden Potential & Personality', 'hidden', [
                  { key: 'potential', label: 'Potential' },
                  { key: 'developmentRate', label: 'Development Rate' },
                  { key: 'professionalism', label: 'Professionalism' },
                ])}

                {/* Tag Editor */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Role Tags (click to add / cycle ★ / remove)</div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_TAG_IDS.map((tagId) => {
                      const def = TAG_REGISTRY[tagId];
                      const existing = selected.tags?.find((t) => t.id === tagId);
                      const activeCls = existing
                        ? def.isNegative
                          ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                          : 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700';
                      return (
                        <button
                          key={tagId}
                          type="button"
                          title={def.description}
                          onClick={() =>
                            updateSelected((p) => {
                              const tags = p.tags ? [...p.tags.map((t) => ({ ...t }))] : [];
                              const idx = tags.findIndex((t) => t.id === tagId);
                              if (idx === -1) {
                                tags.push({ id: tagId, level: 1, earnedSeason: game?.clock.seasonNumber ?? 1 });
                              } else if (tags[idx].level < 3) {
                                tags[idx].level = (tags[idx].level + 1) as 1 | 2 | 3;
                              } else {
                                tags.splice(idx, 1);
                              }
                              p.tags = tags;
                            })
                          }
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${activeCls}`}
                        >
                          {def.name} {existing ? '★'.repeat(existing.level) : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                Select a player from the list to edit.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unified Add Custom Player Drawer/Sheet */}
      {showAddSheet && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateCustomPlayer}
            className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-indigo-500/40 bg-slate-900 text-slate-100 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-3">
              <h3 className="text-sm sm:text-base font-black text-white">Add Custom Player</h3>
              <button type="button" onClick={() => setShowAddSheet(false)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-slate-400">Full Name *</label>
                  <input
                    required
                    type="text"
                    placeholder="e.g. Arjun Verma"
                    value={newPlayerForm.name}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Age</label>
                  <input
                    type="number"
                    min={15}
                    max={45}
                    value={newPlayerForm.age}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, age: Number(e.target.value) || 20 }))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Nationality</label>
                  <input
                    type="text"
                    value={newPlayerForm.nationality}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, nationality: e.target.value }))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Role</label>
                  <select
                    value={newPlayerForm.role}
                    onChange={(e) => {
                      const role = e.target.value as PlayerRole;
                      const gen = generatePlayer(new SeededRNG(Date.now()), 'tmp', {
                        tier: newPlayerForm.basePriceCr >= 1.5 ? 'MARQUEE' : 'STARTER',
                        isOverseas: newPlayerForm.isOverseas,
                        role,
                      });
                      setNewPlayerForm((f) => ({
                        ...f,
                        role,
                        bowlingStyle: defaultBowlingStyleForRole(role),
                        archetype: gen.archetype,
                        batting: { ...gen.batting },
                        bowling: { ...gen.bowling },
                      }));
                    }}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    {ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Base Price (Cr)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0.2}
                    value={newPlayerForm.basePriceCr}
                    onChange={(e) =>
                      setNewPlayerForm((f) => ({ ...f, basePriceCr: Math.max(0.2, Number(e.target.value) || 0.2) }))
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Batting Hand</label>
                  <select
                    value={newPlayerForm.battingHand}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, battingHand: e.target.value as BattingHand }))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    <option value="RHB">Right (RHB)</option>
                    <option value="LHB">Left (LHB)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Bowling Style</label>
                  <select
                    value={newPlayerForm.bowlingStyle}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, bowlingStyle: e.target.value as BowlingStyle }))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    {BOWLING_STYLES.map((bs) => (
                      <option key={bs} value={bs}>
                        {bs}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Archetype</label>
                  <select
                    value={newPlayerForm.archetype}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, archetype: e.target.value as BatterArchetype }))}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"
                  >
                    {ARCHETYPES.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newPlayerForm.isOverseas}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, isOverseas: e.target.checked }))}
                  />
                  Overseas
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={newPlayerForm.isUncapped}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, isUncapped: e.target.checked }))}
                  />
                  Uncapped
                </label>
                <label className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <input
                    type="checkbox"
                    checked={newPlayerForm.addToUserSquad}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, addToUserSquad: e.target.checked }))}
                  />
                  Add directly to User Squad (otherwise Free Agent / Auction Pool)
                </label>
                <label className="flex items-center gap-1.5 text-sky-300 font-semibold">
                  <input
                    type="checkbox"
                    checked={newPlayerForm.saveToLocal}
                    onChange={(e) => setNewPlayerForm((f) => ({ ...f, saveToLocal: e.target.checked }))}
                  />
                  Save to Local Memory
                </label>
              </div>

              {/* Key Ratings */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                  <div className="font-bold text-slate-300">Batting</div>
                  {(['vsPace', 'vsSpin', 'timing', 'power', 'running', 'temperament'] as const).map((k) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="w-24 text-slate-400">{k}</span>
                      <input
                        type="range"
                        min={1}
                        max={99}
                        value={newPlayerForm.batting[k]}
                        onChange={(e) =>
                          setNewPlayerForm((f) => ({
                            ...f,
                            batting: { ...f.batting, [k]: Number(e.target.value) },
                          }))
                        }
                        className="flex-1 accent-emerald-500"
                      />
                      <span className="w-7 text-right font-bold tabular-nums">{newPlayerForm.batting[k]}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                  <div className="font-bold text-slate-300">Bowling</div>
                  {(['speed', 'swing', 'seam', 'spin', 'accuracy', 'variations', 'deathSkill'] as const).map((k) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="w-24 text-slate-400">{k}</span>
                      <input
                        type="range"
                        min={1}
                        max={99}
                        value={newPlayerForm.bowling[k]}
                        onChange={(e) =>
                          setNewPlayerForm((f) => ({
                            ...f,
                            bowling: { ...f.bowling, [k]: Number(e.target.value) },
                          }))
                        }
                        className="flex-1 accent-sky-500"
                      />
                      <span className="w-7 text-right font-bold tabular-nums">{newPlayerForm.bowling[k]}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                  <div className="font-bold text-slate-300">Mental & Fielding</div>
                  {(['composure', 'bigMatch'] as const).map((k) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="w-24 text-slate-400">{k}</span>
                      <input
                        type="range"
                        min={1}
                        max={99}
                        value={newPlayerForm.mental[k]}
                        onChange={(e) =>
                          setNewPlayerForm((f) => ({
                            ...f,
                            mental: { ...f.mental, [k]: Number(e.target.value) },
                          }))
                        }
                        className="flex-1 accent-amber-500"
                      />
                      <span className="w-7 text-right font-bold tabular-nums">{newPlayerForm.mental[k]}</span>
                    </div>
                  ))}
                  {(['catching', 'wicketkeeping'] as const).map((k) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="w-24 text-slate-400">{k}</span>
                      <input
                        type="range"
                        min={1}
                        max={99}
                        value={newPlayerForm.fielding[k]}
                        onChange={(e) =>
                          setNewPlayerForm((f) => ({
                            ...f,
                            fielding: { ...f.fielding, [k]: Number(e.target.value) },
                          }))
                        }
                        className="flex-1 accent-amber-500"
                      />
                      <span className="w-7 text-right font-bold tabular-nums">{newPlayerForm.fielding[k]}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                  <div className="font-bold text-slate-300">Hidden Potential</div>
                  {(['potential', 'developmentRate', 'professionalism'] as const).map((k) => (
                    <div key={k} className="flex items-center justify-between gap-2">
                      <span className="w-24 text-slate-400">{k}</span>
                      <input
                        type="range"
                        min={1}
                        max={99}
                        value={newPlayerForm.hidden[k]}
                        onChange={(e) =>
                          setNewPlayerForm((f) => ({
                            ...f,
                            hidden: { ...f.hidden, [k]: Number(e.target.value) },
                          }))
                        }
                        className="flex-1 accent-indigo-500"
                      />
                      <span className="w-7 text-right font-bold tabular-nums">{newPlayerForm.hidden[k]}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-950 px-4 py-3">
              <button
                type="button"
                onClick={() => setShowAddSheet(false)}
                className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="tap rounded-xl bg-indigo-500 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-400"
              >
                Create & Add Player
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
