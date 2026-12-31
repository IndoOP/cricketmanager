import React, { useMemo, useState } from 'react';
import { ArrowRight, CalendarCheck, ClipboardList, Dumbbell, Sparkles, Trophy } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getPlayerOverall } from '../../engine/playerUtils';
import { buildOffSeasonReview } from '../../engine/offSeasonReview';
import { estimateCampGain } from '../../engine/trainingEngine';
import type { TrainingFocus, TrainingIntensity } from '../../engine/types';

const FOCUSES: TrainingFocus[] = [
  'NONE', 'BATTING_PACE', 'BATTING_SPIN', 'POWER_HITTING', 'POWERPLAY_BATTING', 'DEATH_BATTING','STRIKE_ROTATION','CHANGE_OF_PACE', 'SPIN_HITTING',
  'BOWLING_ACCURACY', 'BOWLING_PACE_SEAM', 'BOWLING_SPIN_VARIATIONS', 'BOWLING_ALL_ROUND', 'DEATH_BOWLING',
  'FIELDING', 'FITNESS', 'REST',
];
const INTENSITIES: TrainingIntensity[] = ['LIGHT', 'NORMAL', 'HEAVY'];
const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const attrName = (k: string) => pretty(k.split('.')[1] ?? k);

const gradeColour: Record<string, string> = {
  A: 'bg-emerald-500/20 text-emerald-300', B: 'bg-sky-500/20 text-sky-300',
  C: 'bg-amber-500/20 text-amber-300', D: 'bg-rose-500/20 text-rose-300', '—': 'bg-slate-700/40 text-slate-400',
};
const outlookColour: Record<string, string> = {
  RISING: 'text-emerald-300', PEAK: 'text-sky-300', DECLINING: 'text-amber-300',
};

const STEPS = [
  { id: 'REVIEW', label: 'Season review', icon: ClipboardList },
  { id: 'FOCUS', label: 'Camp focus', icon: Dumbbell },
  { id: 'REPORT', label: 'Camp results', icon: Sparkles },
] as const;

export const OffSeasonScreen: React.FC = () => {
  const { game, advanceOffSeason, updateTrainingPlan } = useGameStore();
  const [sort, setSort] = useState<'mvp' | 'ovr' | 'age'>('mvp');

  const off = game?.offSeason;
  const review = useMemo(() => (game && off ? buildOffSeasonReview(game) : []), [game, off]);

  if (!game || !off) {
    return <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">The off-season starts after the final. Keep playing the season.</div>;
  }

  const team = game.teams[game.userTeamId];
  const champ = game.teams[off.championTeamId];
  const orange = off.orangeCapPlayerId ? game.players[off.orangeCapPlayerId] : undefined;
  const purple = off.purpleCapPlayerId ? game.players[off.purpleCapPlayerId] : undefined;
  const finish = game.history[game.history.length - 1]?.userFinishPosition;
  const stepIndex = STEPS.findIndex((s) => s.id === off.stage);

  const rows = [...review].sort((a, b) =>
    sort === 'ovr' ? b.ovr - a.ovr : sort === 'age' ? b.age - a.age : b.mvp - a.mvp);

  const applyRecommended = () => {
    for (const r of review) {
      const young = r.age <= 24;
      updateTrainingPlan(r.playerId, {
        focus: r.injured ? 'REST' : r.recommendedFocus,
        intensity: young && !r.injured ? 'HEAVY' : r.age >= 33 ? 'LIGHT' : 'NORMAL',
      });
    }
  };

  const nextLabel =
    off.stage === 'REVIEW' ? 'Continue to camp planning'
      : off.stage === 'FOCUS' ? 'Run the off-season camp'
        : 'Finish off-season → Retention';

  return (
    <div className="space-y-5">
      {/* Stepper */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-3">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const done = i < stepIndex;
          const active = i === stepIndex;
          return (
            <React.Fragment key={s.id}>
              <div className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold ${active ? 'bg-emerald-500 text-slate-950' : done ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                <Icon className="h-3.5 w-3.5" /> {i + 1}. {s.label}
              </div>
              {i < STEPS.length - 1 && <ArrowRight className="h-3 w-3 text-slate-600" />}
            </React.Fragment>
          );
        })}
        <button onClick={advanceOffSeason} className="min-h-11 lg:min-h-0 ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400">
          <CalendarCheck className="h-3.5 w-3.5" /> {nextLabel}
        </button>
      </div>

      {/* Season summary */}
      {off.stage === 'REVIEW' && (
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            { k: 'Champions', v: champ?.name ?? '—', icon: Trophy },
            { k: `${team.shortName} finished`, v: finish ? `#${finish}` : '—', icon: Trophy },
            { k: 'Orange Cap', v: orange ? `${orange.name} (${orange.seasonStats.runs})` : '—', icon: Trophy },
            { k: 'Purple Cap', v: purple ? `${purple.name} (${purple.seasonStats.wickets})` : '—', icon: Trophy },
          ].map((c) => (
            <div key={c.k} className="rounded-xl border border-slate-800 bg-slate-900 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{c.k}</div>
              <div className="mt-1 truncate text-sm font-bold text-white">{c.v}</div>
            </div>
          ))}
        </div>
      )}

      {/* REVIEW / FOCUS table */}
      {off.stage !== 'REPORT' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                {off.stage === 'REVIEW' ? 'How did each player do?' : 'Set each player\'s camp focus'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {off.stage === 'REVIEW'
                  ? 'Grades compare each player with the rest of your squad (MVP points per match, minimum 3 games). Older players decline and may retire at the rollover.'
                  : 'The camp grows players using their focus and intensity, your coaches and facilities. Heavy camps grow faster but can injure or upset players; Rest freshens them. Expected gain is an estimate.'}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Sort</span>
              {(['mvp', 'ovr', 'age'] as const).map((k) => (
                <button key={k} onClick={() => setSort(k)} className={`rounded px-2 py-1 font-semibold ${sort === k ? 'bg-slate-700 text-white' : 'bg-slate-800 text-slate-400'}`}>{k.toUpperCase()}</button>
              ))}
              {off.stage === 'FOCUS' && (
                <button onClick={applyRecommended} className="rounded bg-sky-500/20 px-2 py-1 font-bold text-sky-300 hover:bg-sky-500/30">Apply recommended</button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2 pr-2">Player</th>
                  <th className="px-2">Age</th>
                  <th className="px-2">OVR / Pot</th>
                  {off.stage === 'REVIEW' ? (
                    <>
                      <th className="px-2">Season</th>
                      <th className="px-2">Grade</th>
                      <th className="px-2">Outlook</th>
                      <th className="px-2">Retire risk</th>
                      <th className="px-2">Contract</th>
                      <th className="px-2">Happy</th>
                    </>
                  ) : (
                    <>
                      <th className="px-2">Focus</th>
                      <th className="px-2">Intensity</th>
                      <th className="px-2">Suggested</th>
                      <th className="px-2">Exp. gain</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const plan = team.trainingPlans[r.playerId];
                  const p = game.players[r.playerId];
                  const gain = p ? estimateCampGain(team, p) : 0;
                  return (
                    <tr key={r.playerId} className="border-t border-slate-800/70">
                      <td className="py-2 pr-2">
                        <div className="font-semibold text-slate-100">{r.name} {r.injured && <span className="ml-1 rounded bg-rose-500/20 px-1 text-[9px] text-rose-300">INJ</span>}</div>
                        <div className="text-[10px] text-slate-500">{formatRole(r.role)}</div>
                      </td>
                      <td className="px-2">{r.age}</td>
                      <td className="px-2 font-bold">{r.ovr} <span className="font-normal text-slate-500">/ {r.potential}</span></td>
                      {off.stage === 'REVIEW' ? (
                        <>
                          <td className="px-2 text-slate-300">
                            {r.matches === 0 ? 'Did not play' : `${r.matches}m · ${r.runs}r @${r.strikeRate}${r.wickets || r.economy ? ` · ${r.wickets}w @${r.economy}` : ''}`}
                          </td>
                          <td className="px-2"><span className={`rounded px-2 py-0.5 font-bold ${gradeColour[r.grade]}`}>{r.grade}</span></td>
                          <td className={`px-2 font-semibold ${outlookColour[r.outlook]}`}>{pretty(r.outlook)}</td>
                          <td className="px-2">{r.retireRisk > 0 ? `${Math.round(r.retireRisk * 100)}%` : '—'}</td>
                          <td className="px-2">{r.contractYears <= 0 ? <span className="text-amber-300">Expired</span> : `${r.contractYears}y`}</td>
                          <td className="px-2">{r.happiness}</td>
                        </>
                      ) : (
                        <>
                          <td className="px-2">
                            <select
                              value={plan?.focus ?? 'NONE'}
                              onChange={(e) => updateTrainingPlan(r.playerId, { focus: e.target.value as TrainingFocus })}
                              className="min-h-11 lg:min-h-0 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                            >
                              {FOCUSES.map((f) => <option key={f} value={f}>{pretty(f)}</option>)}
                            </select>
                          </td>
                          <td className="px-2">
                            <select
                              value={plan?.intensity ?? 'NORMAL'}
                              onChange={(e) => updateTrainingPlan(r.playerId, { intensity: e.target.value as TrainingIntensity })}
                              className="min-h-11 lg:min-h-0 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
                            >
                              {INTENSITIES.map((i) => <option key={i} value={i}>{pretty(i)}</option>)}
                            </select>
                          </td>
                          <td className="px-2 text-sky-300">{pretty(r.recommendedFocus)}</td>
                          <td className="px-2 font-semibold text-emerald-300">{gain > 0 ? `+${gain.toFixed(1)}` : '—'}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORT */}
      {off.stage === 'REPORT' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="mb-1 text-sm font-bold uppercase tracking-wider text-slate-300">Camp results</h3>
            <p className="mb-3 text-[11px] text-slate-500">
              Ratings include both the camp and the effect of ageing. {off.retiredNames?.length ?? 0} players retired across the league.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2 pr-2">Player</th>
                    <th className="px-2">Plan</th>
                    <th className="px-2">OVR</th>
                    <th className="px-2">Biggest changes</th>
                    <th className="px-2">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {(off.report ?? []).map((r) => {
                    const d = r.ovrAfter - r.ovrBefore;
                    return (
                      <tr key={r.playerId} className="border-t border-slate-800/70">
                        <td className="py-2 pr-2 font-semibold text-slate-100">{r.name} <span className="font-normal text-slate-500">{r.ageBefore} → {r.retired ? 'retired' : r.ageBefore + 1}</span></td>
                        <td className="px-2 text-slate-400">{pretty(r.focus)} · {pretty(r.intensity)}</td>
                        <td className="px-2 font-bold">
                          {r.retired ? '—' : <>{r.ovrBefore} → {r.ovrAfter} <span className={d > 0 ? 'text-emerald-400' : d < 0 ? 'text-rose-400' : 'text-slate-500'}>({d > 0 ? '+' : ''}{d})</span></>}
                        </td>
                        <td className="px-2 text-slate-300">
                          {r.changes.length === 0 ? '—' : r.changes.map((c) => `${attrName(c.key)} ${c.delta > 0 ? '+' : ''}${c.delta}`).join(', ')}
                        </td>
                        <td className="px-2 text-slate-400">
                          {r.note}{r.newTags.length > 0 && <span className="ml-1 text-amber-300">New tag: {r.newTags.map(pretty).join(', ')}.</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Next: the retention window opens. Players with expired contracts are on your retention list — keep them, or release them to the auction.
          </p>
        </div>
      )}
    </div>
  );
};
