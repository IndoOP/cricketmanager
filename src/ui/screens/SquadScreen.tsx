import React, { useState } from 'react';
import { Wand2, Plane, Shield, Star, ArrowUp, ArrowDown, GripVertical, Zap, X, Lock } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getBattingRating, getBowlingRating, getPlayerOverall } from '../../engine/playerUtils';
import { Player } from '../../engine/types';

function badgeColor(val: number): string {
  if (val >= 85) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
  if (val >= 72) return 'bg-sky-500/20 text-sky-300 border-sky-500/30';
  if (val >= 58) return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
  return 'bg-slate-800 text-slate-400 border-slate-700';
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
  const [sortBy, setSortBy] = useState<'OVR' | 'BAT' | 'BOWL' | 'SALARY' | 'AGE'>('OVR');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');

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

  const squad = team.squadIds
    .map((id) => game.players[id])
    .filter(Boolean)
    .filter((p) => roleFilter === 'ALL' || p.role === roleFilter)
    .sort((a, b) => {
      if (sortBy === 'BAT') return getBattingRating(b) - getBattingRating(a);
      if (sortBy === 'BOWL') return getBowlingRating(b) - getBowlingRating(a);
      if (sortBy === 'SALARY') return b.contract.salaryCr - a.contract.salaryCr;
      if (sortBy === 'AGE') return a.age - b.age;
      return getPlayerOverall(b) - getPlayerOverall(a);
    });

  const xiOverseas = xiPlayers.filter((p) => p.isOverseas).length;
  const squadOverseas = team.squadIds.filter((id) => game.players[id]?.isOverseas).length;

  return (
    <div className="space-y-5 animate-slide-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div>
          <h2 className="text-lg font-black text-white">Squad & Batting Order</h2>
          <p className="text-xs text-slate-400">
            Squad: <span className="text-white font-semibold">{team.squadIds.length}/25</span> ({squadOverseas}/8 OS) •
            Playing XI: <span className="text-emerald-400 font-semibold">{xiPlayers.length}/11</span> ({xiOverseas}/4 OS) •
            Impact Subs: <span className="text-indigo-400 font-semibold">{impactPlayers.length}/4</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-700 bg-slate-950 p-1 text-xs">
            <button
              onClick={() => setXiMode('BAT_FIRST')}
              className={`rounded-lg px-3 py-1.5 font-bold transition ${
                xiMode === 'BAT_FIRST' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Bat First XI
            </button>
            <button
              onClick={() => setXiMode('BOWL_FIRST')}
              className={`rounded-lg px-3 py-1.5 font-bold transition ${
                xiMode === 'BOWL_FIRST' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Bowl First XI
            </button>
          </div>

          <button
            onClick={copyActiveXIToOther}
            disabled={isLocked}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            Copy to {xiMode === 'BAT_FIRST' ? 'Bowl First' : 'Bat First'}
          </button>

          <button
            onClick={autoPickUserXI}
            disabled={isLocked}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5" /> Auto-Pick Optimal XI
          </button>
        </div>
      </div>

      {isLocked && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-300">
          <Lock className="h-4 w-4 shrink-0" />
          Match in Progress — Playing XI, batting order, and Impact Substitutes are locked until the match finishes.
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Left: Interactive Playing XI Batting Order & Impact Subs */}
        <div className="space-y-4 xl:col-span-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Playing XI Batting Order (Drag or ▲▼)
              </h3>
              <span className="text-[11px] text-slate-400">{xiPlayers.length}/11 Selected</span>
            </div>

            <div className="space-y-1.5">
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
                    className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs transition cursor-grab active:cursor-grabbing ${
                      dragIdx === idx
                        ? 'border-emerald-500 bg-emerald-500/15'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 text-[10px] font-black text-slate-300">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <button
                          onClick={() => setSelectedPlayerId(p.id)}
                          className="truncate font-bold text-white hover:text-emerald-400 flex items-center gap-1"
                        >
                          {p.name}
                          {p.isOverseas && (
                            <span title={p.nationality}>
                              <Plane className="h-3 w-3 text-indigo-400" />
                            </span>
                          )}
                        </button>
                        <div className="text-[10px] text-slate-400">
                          {formatRole(p.role)} • BAT {getBattingRating(p)} • BOWL {getBowlingRating(p)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isCap && <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-black text-slate-950">C</span>}
                      {isVC && <span className="rounded bg-amber-500/30 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">VC</span>}
                      {isWK && <span className="rounded bg-sky-500 px-1.5 py-0.5 text-[9px] font-black text-slate-950">WK</span>}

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
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-400">
                <Zap className="h-3.5 w-3.5" /> Impact Player Bench ({impactPlayers.length}/4)
              </h3>
            </div>
            {impactPlayers.length === 0 ? (
              <p className="text-xs text-slate-500">Click “IMP” on any bench player in the squad table to nominate them.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {impactPlayers.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-xs">
                    <span className="truncate font-semibold text-white">{p.name}</span>
                    <button onClick={() => toggleImpactSub(p.id)} className="text-indigo-300 hover:text-rose-400">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Full 25-Man Squad Pool */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Full Squad Pool</h3>
            <div className="flex flex-wrap gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">All Roles</option>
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

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="OVR">Sort: Overall</option>
                <option value="BAT">Sort: Batting</option>
                <option value="BOWL">Sort: Bowling</option>
                <option value="SALARY">Sort: Salary</option>
                <option value="AGE">Sort: Age</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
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

      {/* Side-by-Side Player Comparison */}
      <div className="rounded-2xl border border-slate-800 bg-[#0D1424]/95 p-4">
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
