import {getKnownRatings} from '../../engine/scoutingEngine'
import React, { useMemo, useState } from 'react';
import { Sliders, Dumbbell, HeartPulse, ArrowUpCircle, Eye, Sparkles, Wand2, Play } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { FieldPreset, MatchApproach, TrainingFocus, TrainingIntensity } from '../../engine/types';
import { formatRole, getPlayerOverall, getTeamStrength, isBowlerOption } from '../../engine/playerUtils';
import {
  autoOptimiseBowlingGrid,
  computeBattingPlan,
  migrateBowlingPlanToOverGrid,
  PlanEvalResult,
  validateAndScoreBowlingGrid,
} from '../../engine/gamePlan';
import type { SimWorkerResponse } from '../../state/simWorker';

export const TacticsTrainingScreen: React.FC<{ initialSubTab?: 'TACTICS' | 'TRAINING' }> = ({
  initialSubTab = 'TACTICS',
}) => {
  const { game, updateUserTactics, updateTrainingPlan, autoTrainBench, upgradeStaffMember, setSelectedPlayerId } = useGameStore();
  const [subTab, setSubTab] = useState<'TACTICS' | 'TRAINING'>(initialSubTab);
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalResult, setEvalResult] = useState<PlanEvalResult | null>(null);

  if (!game) return null;
  const team = game.teams[game.userTeamId];
  const tactics = team.tactics;

  const nextMatch = game.fixtures.find(
    (f) => !f.played && (f.homeTeamId === team.id || f.awayTeamId === team.id)
  );
  const opponent = nextMatch
    ? game.teams[nextMatch.homeTeamId === team.id ? nextMatch.awayTeamId : nextMatch.homeTeamId]
    : null;
  const oppStrength = opponent ? getTeamStrength(opponent, game.players) : null;

  const approaches: MatchApproach[] = ['AGGRESSIVE', 'BALANCED', 'ANCHOR'];
  const fields: FieldPreset[] = ['ATTACKING', 'BALANCED', 'DEFENSIVE', 'DEATH_CONTAIN'];
  const focuses: TrainingFocus[] = [
    'NONE',
    'BATTING_PACE',
    'BATTING_SPIN',
    'POWER_HITTING',
    'POWERPLAY_BATTING',
    'DEATH_BATTING','STRIKE_ROTATION','CHANGE_OF_PACE',
    'SPIN_HITTING',
    'BOWLING_ACCURACY',
    'BOWLING_PACE_SEAM',
    'BOWLING_SPIN_VARIATIONS',
    'BOWLING_ALL_ROUND',
    'DEATH_BOWLING',
    'FIELDING',
    'FITNESS',
    'REST',
  ];
  const intensities: TrainingIntensity[] = ['LIGHT', 'NORMAL', 'HEAVY'];

  const applyBulkTraining = (focus: TrainingFocus, intensity: TrainingIntensity) => {
    for (const id of team.squadIds) {
      updateTrainingPlan(id, { focus, intensity });
    }
  };

  return (
    <div className="space-y-5 pb-20 animate-slide-up lg:pb-0">
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setSubTab('TACTICS')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'TACTICS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Sliders className="h-3.5 w-3.5" /> Tactics & Opposition
        </button>
        <button
          onClick={() => setSubTab('TRAINING')}
          className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'TRAINING' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Dumbbell className="h-3.5 w-3.5" /> Coaching, Training & Medical
        </button>
      </div>

      {subTab === 'TACTICS' ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">Batting Phase Strategy</h3>
            {(
              [
                ['Powerplay (Overs 1–6)', 'powerplayApproach'],
                ['Middle Overs (7–15)', 'middleApproach'],
                ['Death Overs (16–20)', 'deathApproach'],
              ] as const
            ).map(([label, key]) => (
              <div key={key}>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">{label}</label>
                <div className="grid grid-cols-3 gap-2">
                  {approaches.map((a) => (
                    <button
                      key={a}
                      onClick={() => updateUserTactics({ [key]: a })}
                      className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border py-1.5 text-xs font-bold transition ${
                        tactics[key] === a
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-white'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400">Bowling & Field Instructions</h3>
            <div className="rounded-lg bg-slate-950/60 p-3 text-xs lg:text-[11px] leading-relaxed text-slate-400">
              <span className="font-bold text-slate-200">Attacking</span>: slips and catchers — more wickets, more boundaries, easy singles.{' '}
              <span className="font-bold text-slate-200">Defensive</span>: fielders back — fewer boundaries and wickets.{' '}
              <span className="font-bold text-slate-200">Death contain</span>: riders on the rope — far fewer fours, but singles and twos open up.
              Defensive settings are only half as effective in the powerplay (fielding restrictions). Your captain adjusts on the fly
              (e.g. attacking for a new batter); during a live match you can override the field yourself.
            </div>
            {(
              [
                ['Powerplay Field', 'powerplayField'],
                ['Middle Overs Field', 'middleField'],
                ['Death Overs Field', 'deathField'],
              ] as const
            ).map(([label, key]) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-300">{label}</span>
                <select
                  value={tactics[key]}
                  onChange={(e) => updateUserTactics({ [key]: e.target.value as FieldPreset })}
                  className="min-h-11 lg:min-h-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm lg:text-xs text-slate-200"
                >
                  {fields.map((f) => (
                    <option key={f} value={f}>
                      {f.replace('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            <div className="space-y-2.5 border-t border-slate-800 pt-3">
              <label className="flex min-h-11 lg:min-h-0 items-center justify-between text-xs text-slate-200">
                <span>Matchup: Spin vs Left-Handers</span>
                <input
                  type="checkbox"
                  checked={tactics.preferSpinVsLeftHanders}
                  onChange={(e) => updateUserTactics({ preferSpinVsLeftHanders: e.target.checked })}
                  className="h-5 w-5 accent-emerald-500"
                />
              </label>
              <label className="flex min-h-11 lg:min-h-0 items-center justify-between text-xs text-slate-200">
                <span>Save Best Death Bowler (17–20)</span>
                <input
                  type="checkbox"
                  checked={tactics.saveBestDeathBowler}
                  onChange={(e) => updateUserTactics({ saveBestDeathBowler: e.target.checked })}
                  className="h-5 w-5 accent-emerald-500"
                />
              </label>
            </div>
          </div>

          {/* Opposition Analyst Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-400">
              <Eye className="h-3.5 w-3.5" /> Opposition Scouting Report
            </h3>
            {opponent && oppStrength ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-3 rounded-xl bg-slate-950/70 p-3">
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-lg font-black text-white"
                    style={{ backgroundColor: opponent.primaryColor }}
                  >
                    {opponent.shortName}
                  </div>
                  <div>
                    <div className="font-bold text-white">{opponent.name}</div>
                    <div className="text-slate-400">Next Match • {game.venues[nextMatch!.venueId]?.city}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-950/60 p-2">
                    <div className="text-xs lg:text-[10px] text-slate-400">OVR</div>
                    <div className="text-base font-black text-white">{oppStrength.overall}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/60 p-2">
                    <div className="text-xs lg:text-[10px] text-slate-400">BAT</div>
                    <div className="text-base font-black text-sky-400">{oppStrength.batting}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/60 p-2">
                    <div className="text-xs lg:text-[10px] text-slate-400">BOWL</div>
                    <div className="text-base font-black text-amber-400">{oppStrength.bowling}</div>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3 text-slate-300">
                  Key Threat:{' '}
                  <span className="font-bold text-white">
                    {opponent.playingXIIds
                      .map((id) => game.players[id])
                      .filter(Boolean)
                      .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a))[0]?.name ?? 'N/A'}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No upcoming opponent scheduled.</p>
            )}
          </div>

          {/* Game Plan Decider: Batting Plan + 20-Over Bowling Grid + 200-Match Simulator */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 sm:p-5 lg:col-span-3 space-y-5">
            {(() => {
              const nextVenue = nextMatch ? game.venues[nextMatch.venueId] ?? null : Object.values(game.venues)[0] ?? null;
              const bowlers = (team.bowlFirstXIIds ?? team.playingXIIds)
                .map((id) => game.players[id])
                .filter((p): p is NonNullable<typeof p> => Boolean(p && isBowlerOption(p)));
              const overGrid = migrateBowlingPlanToOverGrid(team, game.players);
              const gridEval = validateAndScoreBowlingGrid(overGrid, team, game.players, nextVenue);
              const recommendedBatPlan = useMemo(
                () => computeBattingPlan(team, game.players, opponent, nextVenue),
                [team, game.players, opponent, nextVenue]
              );
              const activeBatPlan = tactics.battingPlan ?? recommendedBatPlan;
              const xiBatters = (team.batFirstXIIds ?? team.playingXIIds)
                .map((id) => game.players[id])
                .filter((p): p is NonNullable<typeof p> => Boolean(p));

              const handleAutoOptimiseGrid = () => {
                const opt = autoOptimiseBowlingGrid(team, game.players, opponent, nextVenue);
                updateUserTactics({ overPlan: opt });
              };

              const handleSetOver = (overIdx: number, bowlerId: string | null) => {
                const next = [...overGrid];
                next[overIdx] = bowlerId || null;
                updateUserTactics({ overPlan: next });
              };

              const handleAutoFillBatting = () => {
                updateUserTactics({ battingPlan: recommendedBatPlan });
              };

              const handleBatterApproach = (pid: string, approach: MatchApproach) => {
                const base = activeBatPlan[pid] ?? recommendedBatPlan[pid] ?? {
                  role: 'ATTACKER' as const,
                  approach: 'BALANCED' as const,
                  entryWindow: 'Overs 1–20',
                };
                updateUserTactics({
                  battingPlan: {
                    ...activeBatPlan,
                    [pid]: { ...base, approach },
                  },
                });
              };

              const handleSimulatePlan = () => {
                if (!opponent || !nextVenue || evalLoading) return;
                setEvalLoading(true);
                try {
                  const worker = new Worker(new URL('../../state/simWorker.ts', import.meta.url), { type: 'module' });
                  worker.onmessage = (e: MessageEvent<SimWorkerResponse>) => {
                    if (e.data.type === 'GAME_PLAN_RESULT') {
                      setEvalResult(e.data.result);
                      setEvalLoading(false);
                      worker.terminate();
                    }
                  };
                  worker.onerror = () => {
                    setEvalLoading(false);
                    worker.terminate();
                  };
                  worker.postMessage({
                    type: 'EVALUATE_GAME_PLAN',
                    userTeam: team,
                    oppTeam: opponent,
                    players: game.players,
                    venue: nextVenue,
                    seed: game.rngState || 2027,
                    nMatches: 200,
                  });
                } catch {
                  setEvalLoading(false);
                }
              };

              return (
                <>
                  {/* 20-Over Bowling Grid */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400">
                          Game Plan: 20-Over Bowling Grid
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          Assign overs 1–20 (max 4 per bowler, no consecutive overs). Quality Score:{' '}
                          <strong className={gridEval.score >= 80 ? 'text-emerald-400' : gridEval.score >= 60 ? 'text-amber-300' : 'text-rose-400'}>
                            {gridEval.score}/100
                          </strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAutoOptimiseGrid}
                        className="tap inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
                      >
                        <Wand2 className="h-3.5 w-3.5" /> Auto-Optimise
                      </button>
                    </div>

                    {gridEval.warnings.length > 0 && (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200 space-y-0.5">
                        {gridEval.warnings.map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-5">
                      {overGrid.map((assignedId, ov) => {
                        const phaseTone =
                          ov < 6
                            ? 'border-emerald-500/30 bg-emerald-500/5'
                            : ov >= 15
                            ? 'border-rose-500/30 bg-rose-500/5'
                            : 'border-slate-800 bg-slate-950/60';
                        return (
                          <div key={ov} className={`rounded-lg border p-2 text-xs ${phaseTone}`}>
                            <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-slate-400">
                              <span>OV {ov + 1}</span>
                              <span>{ov < 6 ? 'PP' : ov >= 15 ? 'DEATH' : 'MID'}</span>
                            </div>
                            <select
                              aria-label={`Over ${ov + 1} bowler`}
                              value={assignedId ?? ''}
                              onChange={(e) => handleSetOver(ov, e.target.value || null)}
                              className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <option value="">AI Pick</option>
                              {bowlers.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name.split(' ').slice(-1)[0]} ({gridEval.oversPerBowler[b.id] ?? 0}/4)
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Batting Plan */}
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                          Game Plan: Batting XI Blueprint
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          Optimal-condition roles, entry windows & per-batter match engine intent overrides.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAutoFillBatting}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        <Wand2 className="h-3.5 w-3.5" /> Auto-Fill Recommended
                      </button>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {xiBatters.slice(0, 8).map((p, idx) => {
                        const entry = activeBatPlan[p.id] ?? recommendedBatPlan[p.id];
                        return (
                          <div key={p.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-bold text-white">#{idx + 1} {p.name}</span>
                              <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                                {entry?.role.replace('_', ' ') ?? formatRole(p.role)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Window: <b className="text-slate-200">{entry?.entryWindow ?? 'Overs 1–20'}</b> • {entry?.note}
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {(['AGGRESSIVE', 'BALANCED', 'ANCHOR'] as MatchApproach[]).map((app) => (
                                <button
                                  key={app}
                                  type="button"
                                  onClick={() => handleBatterApproach(p.id, app)}
                                  className={`rounded py-1 text-[10px] font-bold transition ${
                                    entry?.approach === app
                                      ? 'bg-emerald-500 text-slate-950'
                                      : 'bg-slate-900 text-slate-400 hover:bg-slate-800'
                                  }`}
                                >
                                  {app}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Plan Evaluation Simulator */}
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                          Plan Evaluation (200-Match Monte Carlo)
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          Runs 200 seeded simulations in a background worker vs {opponent?.name ?? 'next opponent'}.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!opponent || evalLoading}
                        onClick={handleSimulatePlan}
                        className="tap inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        {evalLoading ? 'Simulating 200 Matches...' : 'Simulate Plan (200 Matches)'}
                      </button>
                    </div>

                    {evalResult && (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2 text-xs">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="rounded-lg bg-slate-950/60 p-2">
                            <div className="text-[10px] text-slate-400">Plan Win Prob</div>
                            <div className="text-lg font-black text-emerald-300 tabular-nums">{evalResult.withPlan.winPct}%</div>
                          </div>
                          <div className="rounded-lg bg-slate-950/60 p-2">
                            <div className="text-[10px] text-slate-400">Baseline Win Prob</div>
                            <div className="text-lg font-black text-slate-300 tabular-nums">{evalResult.baseline.winPct}%</div>
                          </div>
                          <div className="rounded-lg bg-slate-950/60 p-2">
                            <div className="text-[10px] text-slate-400">Expected Score</div>
                            <div className="text-lg font-black text-sky-300 tabular-nums">{evalResult.withPlan.avgScore}</div>
                          </div>
                          <div className="rounded-lg bg-slate-950/60 p-2">
                            <div className="text-[10px] text-slate-400">Plan Edge</div>
                            <div className={`text-lg font-black tabular-nums ${evalResult.deltaWinPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {evalResult.deltaWinPct >= 0 ? `+${evalResult.deltaWinPct}%` : `${evalResult.deltaWinPct}%`}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-0.5 text-slate-200">
                          {evalResult.insights.map((ins, i) => (
                            <div key={i}>• {ins}</div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Coaching Staff with Upgrade */}
          <div className="grid gap-3 lg:grid-cols-3">
            {team.staff.map((st) => (
              <div key={st.id} className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
                <div>
                  <div className="text-xs lg:text-[10px] font-bold uppercase text-sky-400">{st.role.replace('_', ' ')}</div>
                  <div className="mt-0.5 text-sm font-bold text-white">{st.name}</div>
                  <div className="text-xs lg:text-[11px] text-slate-400">{st.specialty}</div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-black text-emerald-400">{st.rating}</div>
                  <button
                    onClick={() => upgradeStaffMember(st.id)}
                    disabled={st.rating >= 96}
                    className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] mt-1 inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2 py-1 text-xs font-bold text-sky-300 hover:bg-sky-500/30 disabled:opacity-40"
                    title="Upgrade Coach +5 Rating (₹2.5 Cr)"
                  >
                    <ArrowUpCircle className="h-3 w-3" /> +5 (₹2.5Cr)
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Bulk Training Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" /> Quick Camp Presets:
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={autoTrainBench}
                className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border border-purple-500/40 px-3 py-1 text-xs font-bold text-purple-200 bg-purple-500/15 hover:bg-purple-500/25"
              >
                Auto-Train Bench (Overall)
              </button>
              <button
                onClick={() => applyBulkTraining('REST', 'LIGHT')}
                className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                Full Recovery (Rest)
              </button>
              <button
                onClick={() => applyBulkTraining('FITNESS', 'NORMAL')}
                className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
              >
                Conditioning Camp
              </button>
              <button
                onClick={() => applyBulkTraining('POWER_HITTING', 'HEAVY')}
                className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                Intensive Power Hitting
              </button>
            </div>
          </div>

          {/* Player Training Table */}
          <div className="space-y-2 lg:hidden">
            {team.squadIds.map((id) => {
              const player = game.players[id];
              if (!player) return null;
              const plan = team.trainingPlans[id] ?? { playerId: id, focus: 'NONE', intensity: 'NORMAL' };
              return <div key={id} className="rounded-xl border border-slate-800 bg-slate-900 p-3">
                <button onClick={() => setSelectedPlayerId(id)} className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 flex w-full items-center justify-between text-left"><span className="min-w-0"><b className="block truncate text-sm text-white">{player.name}</b><span className="text-xs text-slate-400">{formatRole(player.role)} · Age {player.age}</span></span><b className="ml-2 text-lg text-emerald-300">{getPlayerOverall(player)}</b></button>
                <div className="my-2 flex items-center justify-between text-xs"><span className="text-slate-300">{player.injury ? <span className="text-rose-300">{player.injury.type} · {player.injury.daysRemaining}d</span> : <span className="text-emerald-300">Fit</span>}</span><span className="text-slate-400">Fitness {100 - player.fatigue}% · Potential {getKnownRatings(game,player.id).potMin}-{getKnownRatings(game,player.id).potMax}</span></div>
                <div className="grid grid-cols-2 gap-2">
                  <select aria-label={`Training focus for ${player.name}`} value={plan.focus} onChange={(event) => updateTrainingPlan(id, { focus: event.target.value as TrainingFocus })} className="min-h-11 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs text-slate-200">{focuses.map((focus) => <option key={focus} value={focus}>{focus.replace('_', ' ')}</option>)}</select>
                  <select aria-label={`Training intensity for ${player.name}`} value={plan.intensity} onChange={(event) => updateTrainingPlan(id, { intensity: event.target.value as TrainingIntensity })} className="min-h-11 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs text-slate-200">{intensities.map((intensity) => <option key={intensity} value={intensity}>{intensity}</option>)}</select>
                </div>
              </div>;
            })}
          </div>
          <div className="hidden mobile-table-card overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90 lg:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5" data-label="Player">Player</th>
                  <th className="px-3 py-2.5" data-label="OVR / Pot">OVR / Pot</th>
                  <th className="px-3 py-2.5" data-label="Condition (Fit / Fatigue)">Condition (Fit / Fatigue)</th>
                  <th className="px-3 py-2.5" data-label="Medical">Medical</th>
                  <th className="px-3 py-2.5" data-label="Training Focus">Training Focus</th>
                  <th className="px-3 py-2.5" data-label="Intensity">Intensity</th>
                </tr>
              </thead>
                      <tbody className="divide-y divide-slate-800/70">
                {team.squadIds.map((id) => {
                  const p = game.players[id];
                  if (!p) return null;
                  const plan = team.trainingPlans[id] ?? { playerId: id, focus: 'NONE', intensity: 'NORMAL' };
                  const ovr = getPlayerOverall(p);
                  return (
                    <tr key={id} className="hover:bg-slate-800/40">
                      <td className="px-3 py-2" data-label="Player">
                        <button onClick={() => setSelectedPlayerId(id)} className="font-semibold text-white hover:text-emerald-400">
                          {p.name}
                        </button>
                        <div className="text-xs lg:text-[10px] text-slate-400">{formatRole(p.role)} • Age {p.age}</div>
                      </td>
                      <td className="px-3 py-2" data-label="OVR / Pot">
                        <span className="font-bold text-emerald-400">{ovr}</span>
                        <span className="text-slate-500"> / {getKnownRatings(game,p.id).potMin}-{getKnownRatings(game,p.id).potMax}</span>
                      </td>
                      <td className="px-3 py-2" data-label="Condition (Fit / Fatigue)">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full ${p.fatigue > 65 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                              style={{ width: `${Math.max(10, 100 - p.fatigue)}%` }}
                            />
                          </div>
                          <span className="text-xs lg:text-[11px] text-slate-300">{100 - p.fatigue}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2" data-label="Medical">
                        {p.injury ? (
                          <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-xs lg:text-[10px] text-rose-300">
                            <HeartPulse className="h-3 w-3" /> {p.injury.type} ({p.injury.daysRemaining}d)
                          </span>
                        ) : (
                          <span className="text-emerald-400">Fit</span>
                        )}
                      </td>
                      <td className="px-3 py-2" data-label="Training Focus">
                        <select
                          value={plan.focus}
                          onChange={(e) => updateTrainingPlan(id, { focus: e.target.value as TrainingFocus })}
                          className="min-h-11 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                        >
                          {focuses.map((f) => (
                            <option key={f} value={f}>
                              {f.replace('_', ' ')}
                            </option>
                          ))}
                        </select>
                      </td>
                       <td className="px-3 py-2" data-label="Intensity">
                         <select
                           value={plan.intensity}
                           onChange={(e) => updateTrainingPlan(id, { intensity: e.target.value as TrainingIntensity })}
                           className="min-h-11 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                         >
                           {intensities.map((int) => (
                             <option key={int} value={int}>
                               {int}
                             </option>
                           ))}
                         </select>
                       </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {subTab === 'TRAINING' && <button onClick={autoTrainBench} className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] fixed inset-x-3 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 rounded-xl bg-emerald-500 text-sm font-black text-slate-950 shadow-lg lg:hidden">Auto-train bench</button>}
    </div>
  );
};
