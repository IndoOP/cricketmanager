import React, { useState } from 'react';
import { Sliders, Dumbbell, HeartPulse, ArrowUpCircle, Eye, Sparkles } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { FieldPreset, MatchApproach, TrainingFocus, TrainingIntensity } from '../../engine/types';
import { formatRole, getPlayerOverall, getTeamStrength, isBowlerOption } from '../../engine/playerUtils';

export const TacticsTrainingScreen: React.FC<{ initialSubTab?: 'TACTICS' | 'TRAINING' }> = ({
  initialSubTab = 'TACTICS',
}) => {
  const { game, updateUserTactics, updateTrainingPlan, autoTrainBench, upgradeStaffMember, setSelectedPlayerId } = useGameStore();
  const [subTab, setSubTab] = useState<'TACTICS' | 'TRAINING'>(initialSubTab);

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
    <div className="space-y-5 animate-slide-up">
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setSubTab('TACTICS')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
            subTab === 'TACTICS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Sliders className="h-3.5 w-3.5" /> Tactics & Opposition
        </button>
        <button
          onClick={() => setSubTab('TRAINING')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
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
                      className={`rounded-lg border py-1.5 text-xs font-bold transition ${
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
            <div className="rounded-lg bg-slate-950/60 p-3 text-[11px] leading-relaxed text-slate-400">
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
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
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
              <label className="flex items-center justify-between text-xs text-slate-200">
                <span>Matchup: Spin vs Left-Handers</span>
                <input
                  type="checkbox"
                  checked={tactics.preferSpinVsLeftHanders}
                  onChange={(e) => updateUserTactics({ preferSpinVsLeftHanders: e.target.checked })}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-xs text-slate-200">
                <span>Save Best Death Bowler (17–20)</span>
                <input
                  type="checkbox"
                  checked={tactics.saveBestDeathBowler}
                  onChange={(e) => updateUserTactics({ saveBestDeathBowler: e.target.checked })}
                  className="h-4 w-4 accent-emerald-500"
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
                    <div className="text-[10px] text-slate-400">OVR</div>
                    <div className="text-base font-black text-white">{oppStrength.overall}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/60 p-2">
                    <div className="text-[10px] text-slate-400">BAT</div>
                    <div className="text-base font-black text-sky-400">{oppStrength.batting}</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/60 p-2">
                    <div className="text-[10px] text-slate-400">BOWL</div>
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

          {/* Bowling Phase Allocation */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 lg:col-span-3">
            {(() => {
              const bowlers = (team.bowlFirstXIIds ?? team.playingXIIds)
                .map((id) => game.players[id])
                .filter((p): p is NonNullable<typeof p> => Boolean(p && isBowlerOption(p)));
              const bp = tactics.bowlingPlan;
              const pp = bp.powerplayBowlerIds;
              const mid = bp.middleBowlerIds;
              const death = bp.deathBowlerIds;

              const togglePhase = (phaseKey: 'powerplayBowlerIds' | 'middleBowlerIds' | 'deathBowlerIds', pid: string) => {
                const cur = bp[phaseKey];
                const next = cur.includes(pid) ? cur.filter((id) => id !== pid) : [...cur, pid];
                updateUserTactics({ bowlingPlan: { ...bp, [phaseKey]: next } });
              };

              const estOvers: Record<string, number> = {};
              for (const b of bowlers) estOvers[b.id] = 0;
              const addSplit = (ids: string[], phaseOvers: number) => {
                const valid = ids.filter((id) => estOvers[id] !== undefined);
                if (valid.length === 0) return;
                const each = phaseOvers / valid.length;
                for (const id of valid) estOvers[id] += each;
              };
              addSplit(pp, 6);
              addSplit(mid, 9);
              addSplit(death, 5);
              const totalPlanned = (pp.length > 0 ? 6 : 0) + (mid.length > 0 ? 9 : 0) + (death.length > 0 ? 5 : 0);
              const overCapViolations = bowlers.filter((b) => estOvers[b.id] > 4.01);

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400">
                      Bowling Phase Allocation (PP 6 • Mid 9 • Death 5)
                    </h3>
                    <div className="flex items-center gap-2 text-xs">
                      <span className={`font-bold ${totalPlanned === 20 ? 'text-emerald-400' : 'text-amber-400'}`}>
                        Planned: {totalPlanned}/20 ov
                      </span>
                      {overCapViolations.length > 0 && (
                        <span className="font-bold text-rose-400">
                          4-over cap exceeded: {overCapViolations.map((b) => b.name).join(', ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                          <th className="py-1.5 pr-3">Bowler</th>
                          <th className="px-2 py-1.5 text-center">Powerplay (1-6)</th>
                          <th className="px-2 py-1.5 text-center">Middle (7-15)</th>
                          <th className="px-2 py-1.5 text-center">Death (16-20)</th>
                          <th className="px-2 py-1.5 text-right">Est. Overs</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {bowlers.map((b) => (
                          <tr key={b.id}>
                            <td className="py-1.5 pr-3 font-semibold text-white">
                              {b.name} <span className="text-[10px] text-slate-400">({b.bowlingStyle})</span>
                            </td>
                            {(
                              [
                                ['powerplayBowlerIds', pp],
                                ['middleBowlerIds', mid],
                                ['deathBowlerIds', death],
                              ] as const
                            ).map(([k, arr]) => (
                              <td key={k} className="px-2 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={arr.includes(b.id)}
                                  onChange={() => togglePhase(k, b.id)}
                                  className="h-4 w-4 accent-sky-500"
                                />
                              </td>
                            ))}
                            <td
                              className={`px-2 py-1.5 text-right font-bold tabular-nums ${
                                estOvers[b.id] > 4.01 ? 'text-rose-400' : 'text-slate-200'
                              }`}
                            >
                              {estOvers[b.id].toFixed(1)} ov
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Coaching Staff with Upgrade */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {team.staff.map((st) => (
              <div key={st.id} className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
                <div>
                  <div className="text-[10px] font-bold uppercase text-sky-400">{st.role.replace('_', ' ')}</div>
                  <div className="mt-0.5 text-sm font-bold text-white">{st.name}</div>
                  <div className="text-[11px] text-slate-400">{st.specialty}</div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-black text-emerald-400">{st.rating}</div>
                  <button
                    onClick={() => upgradeStaffMember(st.id)}
                    disabled={st.rating >= 96}
                    className="mt-1 inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2 py-1 text-[10px] font-bold text-sky-300 hover:bg-sky-500/30 disabled:opacity-40"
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
                className="rounded-lg border border-purple-500/40 bg-purple-500/15 px-3 py-1 text-xs font-bold text-purple-200 hover:bg-purple-500/25"
              >
                Auto-Train Bench (Overall)
              </button>
              <button
                onClick={() => applyBulkTraining('REST', 'LIGHT')}
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                Full Recovery (Rest)
              </button>
              <button
                onClick={() => applyBulkTraining('FITNESS', 'NORMAL')}
                className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
              >
                Conditioning Camp
              </button>
              <button
                onClick={() => applyBulkTraining('POWER_HITTING', 'HEAVY')}
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                Intensive Power Hitting
              </button>
            </div>
          </div>

          {/* Player Training Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Player</th>
                  <th className="px-3 py-2.5">OVR / Pot</th>
                  <th className="px-3 py-2.5">Condition (Fit / Fatigue)</th>
                  <th className="px-3 py-2.5">Medical</th>
                  <th className="px-3 py-2.5">Training Focus</th>
                  <th className="px-3 py-2.5">Intensity</th>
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
                      <td className="px-3 py-2">
                        <button onClick={() => setSelectedPlayerId(id)} className="font-semibold text-white hover:text-emerald-400">
                          {p.name}
                        </button>
                        <div className="text-[10px] text-slate-400">{formatRole(p.role)} • Age {p.age}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-bold text-emerald-400">{ovr}</span>
                        <span className="text-slate-500"> / {p.hidden.potential}</span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full ${p.fatigue > 65 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                              style={{ width: `${Math.max(10, 100 - p.fatigue)}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-slate-300">{100 - p.fatigue}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {p.injury ? (
                          <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-[10px] text-rose-300">
                            <HeartPulse className="h-3 w-3" /> {p.injury.type} ({p.injury.daysRemaining}d)
                          </span>
                        ) : (
                          <span className="text-emerald-400">Fit</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={plan.focus}
                          onChange={(e) => updateTrainingPlan(id, { focus: e.target.value as TrainingFocus })}
                          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                        >
                          {focuses.map((f) => (
                            <option key={f} value={f}>
                              {f.replace('_', ' ')}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={plan.intensity}
                          onChange={(e) => updateTrainingPlan(id, { intensity: e.target.value as TrainingIntensity })}
                          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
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
    </div>
  );
};
