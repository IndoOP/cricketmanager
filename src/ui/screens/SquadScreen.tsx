import {context} from '../../engine/intelligence'
import {ClubPanel} from '../components/ClubPanel'
import React, { useState, useMemo } from 'react';
import { Wand2, Plane, Shield, Star, ArrowUp, ArrowDown, GripVertical, Zap, X, Lock, Users, Filter, ChevronDown } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getBattingRating, getBowlingRating, getPlayerOverall } from '../../engine/playerUtils';
import { Player } from '../../engine/types';
import { PlayerRow } from '../components/PlayerRow';
import { ChipBar } from '../components/ChipBar';
import { BottomSheet } from '../components/BottomSheet';
import { TagChips } from '../components/TagChips';

function badgeColor(val: number): string {
  if (val >= 85) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
  if (val >= 72) return 'bg-sky-500/20 text-sky-300 border-sky-500/30';
  if (val >= 58) return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
  return 'bg-slate-800 text-slate-400 border-slate-700';
}

const ROLE_OPTIONS = [
  { value: 'ALL', label: 'All Roles' },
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

const SORT_OPTIONS = [
  { value: 'OVR', label: 'Overall' },
  { value: 'BAT', label: 'Batting' },
  { value: 'BOWL', label: 'Bowling' },
  { value: 'SALARY', label: 'Salary' },
  { value: 'AGE', label: 'Age' },
  { value: 'ROLE', label: 'Role' },
  { value: 'FORM', label: 'Form' },
];

const MOBILE_FILTER_OPTIONS = [
  { label: 'All', value: 'ALL' },
  { label: 'Batters', value: 'BATTERS' },
  { label: 'Bowlers', value: 'BOWLERS' },
  { label: 'All-rounders', value: 'ALL_ROUNDERS' },
  { label: 'Keepers', value: 'KEEPERS' },
  { label: 'Overseas', value: 'OVERSEAS' },
  { label: 'Injured', value: 'INJURED' },
];

const MOBILE_SORT_OPTIONS = [
  { label: 'OVR', value: 'OVR' },
  { label: 'Age', value: 'AGE' },
  { label: 'Role', value: 'ROLE' },
  { label: 'Form', value: 'FORM' },
  { label: 'Salary', value: 'SALARY' },
];

interface SelectButtonProps {
  label: string;
  value: string;
  onClick: () => void;
  icon: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

function SelectButton({ label, value, onClick, icon, className = '', children }: SelectButtonProps) {
  return (
    <div className="relative">
      <button
        onClick={onClick}
        className={`flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-left text-sm font-semibold text-slate-200 hover:border-slate-600 ${className}`}
      >
        <span className="flex-1 truncate">{label}</span>
        {icon}
        <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
      </button>
      {children}
    </div>
  );
}

export const SquadScreen: React.FC = () => {
  const {
    game,
    liveMatch,
    xiMode,
    setXiMode,
    copyActiveXIToOther,
    autoPickUserXI,
    togglePlayerInXI,
    movePlayerInXI,
    reorderXI,
    toggleImpactSub,
    setCaptain,
    setViceCaptain,
    setWicketkeeper,
    setPlayingTimePromise,
    setSelectedPlayerId,
  } = useGameStore();

  const isLocked = Boolean(liveMatch && !liveMatch.finishedResult);

  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'OVR' | 'BAT' | 'BOWL' | 'SALARY' | 'AGE' | 'ROLE' | 'FORM'>('OVR');
  const [mobileFilter, setMobileFilter] = useState('ALL');
  const [mobileSort, setMobileSort] = useState('OVR');
  const [mobileTab, setMobileTab] = useState<'XI' | 'SQUAD' | 'COMPARE'>('XI');
  const [mobilePlayerId, setMobilePlayerId] = useState<string | null>(null);
  const [visiblePlayers, setVisiblePlayers] = useState(40);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');
  const [showRoleFilter, setShowRoleFilter] = useState(false);
  const [showSortFilter, setShowSortFilter] = useState(false);

  if (!game) return null;
  const team = game.teams[game.userTeamId];

  const activeXIIds =
    xiMode === 'BAT_FIRST'
      ? (team.batFirstXIIds ?? team.playingXIIds)
      : (team.bowlFirstXIIds ?? team.playingXIIds);
  const activeImpactIds =
    xiMode === 'BAT_FIRST'
      ? (team.batFirstImpactIds ?? team.impactPlayerIds)
      : (team.bowlFirstImpactIds ?? team.impactPlayerIds);

  const xiPlayers = activeXIIds.map((id) => game.players[id]).filter(Boolean);
  const impactPlayers = activeImpactIds.map((id) => game.players[id]).filter(Boolean);

  const isBatter = (p: Player) => ['OPENER', 'TOP_ORDER', 'MIDDLE_ORDER', 'FINISHER'].includes(p.role);
  const isBowler = (p: Player) => ['PACE_BOWLER', 'SPIN_BOWLER'].includes(p.role);

  const squad = useMemo(() => {
    let filtered = team.squadIds
      .map((id) => game.players[id])
      .filter(Boolean)
      .filter((p) => roleFilter === 'ALL' || p.role === roleFilter)
      .sort((a, b) => {
        if (sortBy === 'BAT') return getBattingRating(b) - getBattingRating(a);
        if (sortBy === 'BOWL') return getBowlingRating(b) - getBowlingRating(a);
        if (sortBy === 'SALARY') return b.contract.salaryCr - a.contract.salaryCr;
        if (sortBy === 'AGE') return a.age - b.age;
        if (sortBy === 'ROLE') return formatRole(a.role).localeCompare(formatRole(b.role));
        if (sortBy === 'FORM') return b.form - a.form;
        return getPlayerOverall(b) - getPlayerOverall(a);
      });
    return filtered;
  }, [team.squadIds, roleFilter, sortBy, game.players]);

  const mobileSquad = useMemo(() => {
    return [...squad]
      .filter((p) => {
        if (mobileFilter === 'BATTERS') return isBatter(p);
        if (mobileFilter === 'BOWLERS') return isBowler(p);
        if (mobileFilter === 'ALL_ROUNDERS') return p.role.startsWith('ALL_ROUNDER');
        if (mobileFilter === 'KEEPERS') return p.role === 'WICKETKEEPER';
        if (mobileFilter === 'OVERSEAS') return p.isOverseas;
        if (mobileFilter === 'INJURED') return Boolean(p.injury);
        return true;
      })
      .sort((a, b) => {
        if (mobileSort === 'AGE') return a.age - b.age;
        if (mobileSort === 'ROLE') return formatRole(a.role).localeCompare(formatRole(b.role));
        if (mobileSort === 'FORM') return b.form - a.form;
        if (mobileSort === 'SALARY') return b.contract.salaryCr - a.contract.salaryCr;
        return getPlayerOverall(b) - getPlayerOverall(a);
      });
  }, [squad, mobileFilter, mobileSort]);

  const mobilePlayer = mobilePlayerId ? game.players[mobilePlayerId] : null;

  const xiOverseas = xiPlayers.filter((p) => p.isOverseas).length;
  const squadOverseas = team.squadIds.filter((id) => game.players[id]?.isOverseas).length;

  const currentRoleLabel = ROLE_OPTIONS.find(o => o.value === roleFilter)?.label ?? 'All Roles';
  const currentSortLabel = SORT_OPTIONS.find(o => o.value === sortBy)?.label ?? 'Overall';
  const currentMobileFilterLabel = MOBILE_FILTER_OPTIONS.find(o => o.value === mobileFilter)?.label ?? 'All';
  const currentMobileSortLabel = MOBILE_SORT_OPTIONS.find(o => o.value === mobileSort)?.label ?? 'OVR';

  return (
    <div className="squad-room min-w-0 space-y-3 sm:space-y-4 animate-slide-up">
      <ClubPanel view="squad"/>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/90 p-3 sm:p-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base sm:text-lg font-black text-white">Squad & Batting Order</h2>
          <p className="text-[11px] sm:text-xs text-slate-400">
            Squad <b className="text-white">{team.squadIds.length}/25</b> ({squadOverseas}/8 OS) · XI{' '}
            <b className="text-emerald-400">{xiPlayers.length}/11</b> ({xiOverseas}/4 OS) · Imp{' '}
            <b className="text-indigo-400">{impactPlayers.length}/4</b>
          </p>
        </div>

        <div className="flex w-full sm:w-auto flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="flex flex-1 sm:flex-initial rounded-xl border border-slate-700 bg-slate-950 p-0.5 text-[11px] sm:text-xs">
            <button
              data-squad-tab="" onClick={() => setXiMode('BAT_FIRST')}
              className={`flex-1 sm:flex-initial rounded-lg px-2.5 py-1.5 font-bold transition ${
                xiMode === 'BAT_FIRST' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Bat 1st
            </button>
            <button
              data-squad-tab="" onClick={() => setXiMode('BOWL_FIRST')}
              className={`flex-1 sm:flex-initial rounded-lg px-2.5 py-1.5 font-bold transition ${
                xiMode === 'BOWL_FIRST' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Bowl 1st
            </button>
          </div>

          <button
            onClick={copyActiveXIToOther}
            disabled={isLocked}
            className="hidden sm:inline-flex rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            Copy to {xiMode === 'BAT_FIRST' ? 'Bowl First' : 'Bat First'}
          </button>

          <button
            data-squad-tab="" onClick={autoPickUserXI}
            disabled={isLocked}
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 sm:px-4 sm:py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5" /> Auto-Pick
          </button>
        </div>
      </div>

      {/* Mobile Compact Section Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs lg:hidden">
        <button
          data-squad-tab="" onClick={() => setMobileTab('XI')}
          className={`rounded-lg py-1.5 font-bold transition ${
            mobileTab === 'XI' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
          }`}
        >
          XI ({xiPlayers.length}/11)
        </button>
        <button
          data-squad-tab="" onClick={() => setMobileTab('SQUAD')}
          className={`rounded-lg py-1.5 font-bold transition ${
            mobileTab === 'SQUAD' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
          }`}
        >
          Squad ({team.squadIds.length})
        </button>
        <button
          data-squad-tab="" onClick={() => setMobileTab('COMPARE')}
          className={`rounded-lg py-1.5 font-bold transition ${
            mobileTab === 'COMPARE' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
          }`}
        >
          Compare
        </button>
      </div>

      {isLocked && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-300">
          <Lock className="h-4 w-4 shrink-0" />
          Match in Progress — Playing XI, batting order, and Impact Substitutes are locked until the match finishes.
        </div>
      )}

      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        {/* Left: Interactive Playing XI Batting Order & Impact Subs */}
        <div className={`min-w-0 space-y-3 lg:col-span-5 ${mobileTab === 'XI' ? 'block' : 'hidden lg:block'}`}>
          <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-3 sm:p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="truncate text-xs font-bold uppercase tracking-wider text-emerald-400">
                Playing XI Order
              </h3>
              <span className="shrink-0 text-[11px] text-slate-400">{xiPlayers.length}/11 Selected</span>
            </div>

            <div className="space-y-1">
              {xiPlayers.map((p, idx) => {
                const isCap = team.captainId === p.id;
                const isVC = team.viceCaptainId === p.id;
                const isWK = team.wicketkeeperId === p.id;
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => setDragIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx !== null && dragIdx !== idx) {
                        reorderXI(dragIdx, idx);
                      }
                      setDragIdx(null);
                    }}
                    className={`flex min-w-0 items-center justify-between gap-1.5 rounded-xl border px-2 py-1.5 text-xs transition cursor-grab active:cursor-grabbing ${
                      dragIdx === idx
                        ? 'border-emerald-500 bg-emerald-500/15'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <GripVertical className="hidden sm:block h-3.5 w-3.5 shrink-0 text-slate-600" />
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 text-[10px] font-black text-slate-300">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <button
                          onClick={() => setSelectedPlayerId(p.id)}
                          className="flex w-full min-w-0 items-center gap-1 text-left font-bold text-white hover:text-emerald-400"
                        >
                          <span className="truncate">{p.name}</span>
                          {p.isOverseas && (
                            <span title={p.nationality} className="shrink-0">
                              <Plane className="h-3 w-3 text-indigo-400" />
                            </span>
                          )}
                        </button>
                        <div className="truncate text-[10px] text-slate-400">
                          {!game.manager?.quiet&&context(p).positions[idx]<61 && <span className="text-amber-400">Outside preferred role / </span>}{formatRole(p.role)} • B:{getBattingRating(p)} • W:{getBowlingRating(p)}
                        </div>
                      </div>
                    </div>

                    <div className="xi-controls flex shrink-0 items-center gap-0.5 sm:gap-1">
                      {isCap && <span className="rounded bg-amber-500 px-1 py-0.5 text-[9px] font-black text-slate-950">C</span>}
                      {isVC && <span className="rounded bg-amber-500/30 px-1 py-0.5 text-[9px] font-bold text-amber-300">VC</span>}
                      {isWK && <span className="rounded bg-sky-500 px-1 py-0.5 text-[9px] font-black text-slate-950">WK</span>}

                      <button
                        onClick={() => movePlayerInXI(p.id, 'UP')}
                        disabled={idx === 0}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                        title="Move up batting order"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => movePlayerInXI(p.id, 'DOWN')}
                        disabled={idx === xiPlayers.length - 1}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-25"
                        title="Move down batting order"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => togglePlayerInXI(p.id)}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-400"
                        title="Remove from XI"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Impact Player Substitutes */}
          <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-3 sm:p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-400">
                <Zap className="h-3.5 w-3.5" /> Impact Bench ({impactPlayers.length}/4)
              </h3>
            </div>
            {impactPlayers.length === 0 ? (
              <p className="text-xs text-slate-500">Tap a bench player in Squad Pool to nominate as Impact Sub.</p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {impactPlayers.map((p) => (
                  <div key={p.id} className="flex min-w-0 items-center justify-between gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-xs">
                    <span className="truncate font-semibold text-white">{p.name}</span>
                    <button onClick={() => toggleImpactSub(p.id)} className="shrink-0 text-indigo-300 hover:text-rose-400">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Full 25-Man Squad Pool */}
        <div className={`min-w-0 rounded-2xl border border-slate-800 bg-slate-900/90 p-3 sm:p-4 lg:col-span-7 ${mobileTab === 'SQUAD' ? 'block' : 'hidden lg:block'}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Full Squad Pool</h3>
            <div className="flex flex-wrap gap-2">
              <SelectButton
                label={currentRoleLabel}
                value={roleFilter}
                onClick={() => setShowRoleFilter(!showRoleFilter)}
                icon={<Filter className="h-4 w-4" />}
              >
                {showRoleFilter && (
                  <div className="absolute z-10 mt-1 w-48 rounded-xl border border-slate-700 bg-slate-950 py-1 shadow-lg">
                    {ROLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => { setRoleFilter(opt.value); setShowRoleFilter(false); }}
                        className={`w-full px-3 py-2 text-left text-xs ${roleFilter === opt.value ? 'bg-rose-500/20 text-rose-300' : 'text-slate-300 hover:bg-slate-800'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </SelectButton>

              <SelectButton
                label={currentSortLabel}
                value={sortBy}
                onClick={() => setShowSortFilter(!showSortFilter)}
                icon={<Filter className="h-4 w-4" />}
              >
                {showSortFilter && (
                  <div className="absolute z-10 mt-1 w-40 rounded-xl border border-slate-700 bg-slate-950 py-1 shadow-lg">
                    {SORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => { setSortBy(opt.value as any); setShowSortFilter(false); }}
                        className={`w-full px-3 py-2 text-left text-xs ${sortBy === opt.value ? 'bg-rose-500/20 text-rose-300' : 'text-slate-300 hover:bg-slate-800'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </SelectButton>
            </div>
          </div>

          {/* Mobile: Card-based list with filter/sort chips */}
          <div className="lg:hidden space-y-3">
            <ChipBar label="Sort" value={mobileSort} onChange={setMobileSort} options={MOBILE_SORT_OPTIONS} />
            <ChipBar label="Filter" value={mobileFilter} onChange={(v) => { setMobileFilter(v); setVisiblePlayers(40); }} options={MOBILE_FILTER_OPTIONS} />
            <div className="space-y-2">
              {mobileSquad.slice(0, visiblePlayers).map((p) => (
                <PlayerRow key={p.id} player={p} onClick={() => setMobilePlayerId(p.id)} />
              ))}
              {mobileSquad.length > visiblePlayers && (
                <button
                  onClick={() => setVisiblePlayers((count) => count + 40)}
                  className="tap active:scale-[0.98] w-full rounded-xl border border-slate-700 bg-slate-800 text-sm font-bold text-slate-200 focus-visible:ring-2 focus-visible:ring-rose-300"
                >
                  Show more ({mobileSquad.length - visiblePlayers} remaining)
                </button>
              )}
              {mobileSquad.length === 0 && (
                <p className="py-6 text-center text-sm text-slate-400">No players match this filter.</p>
              )}
            </div>
          </div>

          {/* Desktop: Table */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-2">Select</th>
                  <th className="py-2 pr-2">Player</th>
                  <th className="py-2 text-center">OVR</th>
                  <th className="py-2 text-center">BAT / BOWL</th>
                  <th className="py-2 text-center">Form / Fit</th>
                  <th className="py-2 text-center">Promise</th>
                  <th className="py-2 text-right">Roles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {squad.map((p) => {
                  const inXI = activeXIIds.includes(p.id);
                  const inImp = activeImpactIds.includes(p.id);
                  const ovr = getPlayerOverall(p);
                  return (
                    <tr key={p.id} className={`hover:bg-slate-800/40 ${inXI ? 'bg-emerald-500/5' : ''}`}>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-1">
                          <button
                            disabled={Boolean(p.injury)}
                            onClick={() => togglePlayerInXI(p.id)}
                            className={`rounded px-2 py-0.5 text-[10px] font-bold transition ${
                              inXI
                                ? 'bg-emerald-500 text-slate-950'
                                : 'border border-slate-700 bg-slate-800 text-slate-300 hover:border-emerald-500'
                            }`}
                          >
                            {inXI ? 'XI' : '+XI'}
                          </button>
                          {!inXI && (
                            <button
                              disabled={Boolean(p.injury)}
                              onClick={() => toggleImpactSub(p.id)}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                inImp
                                  ? 'bg-indigo-500 text-white'
                                  : 'border border-slate-700 bg-slate-900 text-slate-400 hover:border-indigo-400'
                              }`}
                            >
                              IMP
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <button
                          onClick={() => setSelectedPlayerId(p.id)}
                          className="flex items-center gap-1 font-semibold text-white hover:text-emerald-400"
                        >
                          {p.name}
                          {p.isOverseas && (
                            <span title={p.nationality}>
                              <Plane className="h-3 w-3 text-indigo-400" />
                            </span>
                          )}
                        </button>
                        <div className="text-[10px] text-slate-400">
                          {formatRole(p.role)} • ₹{p.contract.salaryCr.toFixed(1)}Cr
                          {p.injury && <span className="ml-1 text-rose-400">• INJ {p.injury.daysRemaining}d</span>}
                        </div>
                        <TagChips tags={p.tags} max={2} compact />
                      </td>
                      <td className="py-2 text-center">
                        <span className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-black ${badgeColor(ovr)}`}>
                          {ovr}
                        </span>
                      </td>
                      <td className="py-2 text-center text-slate-300">
                        {getBattingRating(p)} / {getBowlingRating(p)}
                      </td>
                      <td className="py-2 text-center">
                        <span className="text-sky-300">{p.form}</span> /{' '}
                        <span className={p.fatigue > 65 ? 'text-rose-400' : 'text-emerald-400'}>{100 - p.fatigue}%</span>
                      </td>
                      <td className="py-2 text-center">
                        <select
                          value={p.playingTimePromise}
                          onChange={(e) => setPlayingTimePromise(p.id, e.target.value as Player['playingTimePromise'])}
                          className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300"
                        >
                          <option value="NONE">None</option>
                          <option value="STARTER">Starter</option>
                          <option value="ROTATION">Rotation</option>
                          <option value="BACKUP">Backup</option>
                        </select>
                      </td>
                      <td className="py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <button
                            onClick={() => setCaptain(p.id)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              team.captainId === p.id ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                            }`}
                            title="Captain"
                          >
                            <Star className="inline h-2.5 w-2.5" /> C
                          </button>
                          <button
                            onClick={() => setViceCaptain(p.id)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              team.viceCaptainId === p.id ? 'bg-amber-500/30 text-amber-300' : 'bg-slate-800 text-slate-400'
                            }`}
                            title="Vice-Captain"
                          >
                            VC
                          </button>
                          <button
                            onClick={() => setWicketkeeper(p.id)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              team.wicketkeeperId === p.id ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                            }`}
                            title="Wicketkeeper"
                          >
                            <Shield className="inline h-2.5 w-2.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <BottomSheet open={Boolean(mobilePlayer)} onClose={() => setMobilePlayerId(null)} title={mobilePlayer?.name ?? 'Player details'}>
        {mobilePlayer && <div className="space-y-4 text-sm text-slate-200">
          <p className="text-slate-400">{formatRole(mobilePlayer.role)} · Age {mobilePlayer.age}{mobilePlayer.isOverseas ? ' · Overseas' : ''} · OVR {getPlayerOverall(mobilePlayer)}</p>
          <p className={mobilePlayer.injury ? 'text-rose-400' : mobilePlayer.fatigue > 65 ? 'text-amber-300' : 'text-emerald-300'}>
            {mobilePlayer.injury ? `Injured · ${mobilePlayer.injury.daysRemaining} days` : `Form ${mobilePlayer.form} · Fitness ${100 - mobilePlayer.fatigue}%`}
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <span className="rounded-lg bg-slate-800 p-3">Batting {getBattingRating(mobilePlayer)}</span>
            <span className="rounded-lg bg-slate-800 p-3">Bowling {getBowlingRating(mobilePlayer)}</span>
            <span className="rounded-lg bg-slate-800 p-3">Salary ₹{mobilePlayer.contract.salaryCr.toFixed(1)}Cr</span>
            <span className="rounded-lg bg-slate-800 p-3">{mobilePlayer.battingHand}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button disabled={isLocked || Boolean(mobilePlayer.injury)} onClick={() => togglePlayerInXI(mobilePlayer.id)} className="tap active:scale-[0.98] rounded-xl bg-emerald-500 font-bold text-slate-950 disabled:opacity-40">{activeXIIds.includes(mobilePlayer.id) ? 'Remove from XI' : 'Add to XI'}</button>
            <button disabled={isLocked || Boolean(mobilePlayer.injury) || activeXIIds.includes(mobilePlayer.id)} onClick={() => toggleImpactSub(mobilePlayer.id)} className="tap active:scale-[0.98] rounded-xl bg-indigo-500 font-bold text-white disabled:opacity-40">{activeImpactIds.includes(mobilePlayer.id) ? 'Remove Impact' : 'Impact player'}</button>
            <button disabled={isLocked} onClick={() => setCaptain(mobilePlayer.id)} className="tap rounded-xl bg-slate-800 font-bold disabled:opacity-40">{team.captainId === mobilePlayer.id ? 'Captain ✓' : 'Set captain'}</button>
            <button disabled={isLocked} onClick={() => setViceCaptain(mobilePlayer.id)} className="tap rounded-xl bg-slate-800 font-bold disabled:opacity-40">{team.viceCaptainId === mobilePlayer.id ? 'Vice-captain ✓' : 'Set vice-captain'}</button>
            <button disabled={isLocked} onClick={() => setWicketkeeper(mobilePlayer.id)} className="tap col-span-2 rounded-xl bg-slate-800 font-bold disabled:opacity-40">{team.wicketkeeperId === mobilePlayer.id ? 'Wicketkeeper ✓' : 'Set wicketkeeper'}</button>
            <button
              onClick={() => {
                setSelectedPlayerId(mobilePlayer.id);
                setMobilePlayerId(null);
              }}
              className="tap col-span-2 rounded-xl border border-sky-500/40 bg-sky-500/15 font-bold text-sky-300"
            >
              View Full Profile, Stats & Grooming
            </button>
          </div>
        </div>}
      </BottomSheet>

      {/* Side-by-Side Player Comparison */}
      <div className={`min-w-0 rounded-2xl border border-slate-800 bg-[#0D1424]/95 p-3 sm:p-4 ${mobileTab === 'COMPARE' ? 'block' : 'hidden lg:block'}`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-extrabold uppercase tracking-wider text-white">
            Side-by-Side Player Comparison
          </h3>
          <div className="flex flex-wrap gap-2">
            <select
              value={compareA}
              onChange={(e) => setCompareA(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">Select Player A...</option>
              {team.squadIds.map((id) => (
                <option key={id} value={id}>
                  {game.players[id]?.name}
                </option>
              ))}
            </select>
            <select
              value={compareB}
              onChange={(e) => setCompareB(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">Select Player B...</option>
              {team.squadIds.map((id) => (
                <option key={id} value={id}>
                  {game.players[id]?.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {compareA && compareB && game.players[compareA] && game.players[compareB] ? (
          (() => {
            const pA = game.players[compareA];
            const pB = game.players[compareB];
            const rows: [string, number, number][] = [
              ['Overall', getPlayerOverall(pA), getPlayerOverall(pB)],
              ['Batting', getBattingRating(pA), getBattingRating(pB)],
              ['Bowling', getBowlingRating(pA), getBowlingRating(pB)],
              ['Form', pA.form, pB.form],
              ['Career Runs', pA.careerStats.runs, pB.careerStats.runs],
              ['Career Wickets', pA.careerStats.wickets, pB.careerStats.wickets],
            ];
            return (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map(([label, va, vb]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs tabular-nums"
                  >
                    <span className={`font-bold ${va > vb ? 'text-emerald-400' : 'text-slate-300'}`}>{va}</span>
                    <span className="text-slate-400">{label}</span>
                    <span className={`font-bold ${vb > va ? 'text-emerald-400' : 'text-slate-300'}`}>{vb}</span>
                  </div>
                ))}
              </div>
            );
          })()
        ) : (
          <p className="text-xs text-slate-400">Pick any two players from your squad above to compare ratings and career stats side-by-side.</p>
        )}
      </div>
    </div>
  );
};