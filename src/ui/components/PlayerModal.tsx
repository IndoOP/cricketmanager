import { profile } from '../../engine/intelligence';
import {Dossier} from './ManagerPanels'
import React from 'react';
import { createPortal } from 'react-dom';
import { X, Shield, Plane, Activity, Award } from 'lucide-react';
import { DevelopmentPath, Player } from '../../engine/types';
import { getGroomingReport } from '../../engine/trainingEngine';
import { formatRole, getBattingRating, getBowlingRating, getFieldingRating, getPlayerOverall } from '../../engine/playerUtils';
import { getKnownRatings } from '../../engine/scoutingEngine';
import { useGameStore } from '../../state/gameStore';
import { PlayerAvatar, ProgressBar, ScorebugTag } from './kit';
import { TagChips } from './TagChips';
interface PlayerModalProps {
  player: Player;
  teamName?: string;
  onClose: () => void;
}

function attrColor(val: number): string {
  if (val >= 85) return 'text-emerald-400 font-bold';
  if (val >= 72) return 'text-sky-400 font-semibold';
  if (val >= 58) return 'text-amber-300';
  return 'text-slate-400';
}

export const PlayerModal: React.FC<PlayerModalProps> = ({ player, teamName, onClose }) => {
  const game = useGameStore((s) => s.game);
  const setPlayerDevelopmentPath = useGameStore((s) => s.setPlayerDevelopmentPath);
  const setPlayerMentor = useGameStore((s) => s.setPlayerMentor);
  const toggleDomesticLoan = useGameStore((s) => s.toggleDomesticLoan);
  const groomingReport = game ? getGroomingReport(game, player) : null;
  const isUserPlayer = Boolean(game && player.contract.teamId === game.userTeamId);
  const seniorMentors = game && isUserPlayer
    ? game.teams[game.userTeamId].squadIds
        .map((id) => game.players[id])
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.id !== player.id && (p.age >= 27 || getPlayerOverall(p) >= 80)))
    : [];
  const known = game ? getKnownRatings(game, player.id) : null;
  const intel = profile(player);
  const ovr = known ? known.ovrMid : getPlayerOverall(player);
  const displayOvr = known ? known.displayOvr : String(ovr);
  const bat = known && !known.exact ? known.batMin : getBattingRating(player);
  const bowl = known && !known.exact ? known.bowlMin : getBowlingRating(player);
  const fld = getFieldingRating(player);

  const modal = (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-2 sm:p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="mobile-modal-full max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 bg-[#070B14]/90 p-3.5 sm:p-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <PlayerAvatar name={player.name} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="truncate font-display text-xl sm:text-2xl font-extrabold uppercase tracking-wide text-white">
                  {player.name}
                </h2>
                {player.isOverseas && <ScorebugTag tone="sky">{player.nationality}</ScorebugTag>}
                {player.isUncapped && <ScorebugTag tone="amber">Uncapped</ScorebugTag>}
              </div>
              <p className="mt-1 text-xs text-slate-400 break-words">
                {formatRole(player.role)} • Age {player.age} • {player.battingHand} •{' '}
                {player.bowlingStyle === 'NONE' ? 'Does not bowl' : player.bowlingStyle} • {teamName ?? 'Free Agent'}
              </p>
              {player.tags && player.tags.length > 0 && (
                <div className="mt-2">
                  {(!known||known.exact)&&<TagChips tags={player.tags} max={6} />}
                </div>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-center">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                OVR{known && !known.exact ? ` (${known.knowledge}%)` : ''}
              </div>
              <div className="font-display text-xl sm:text-2xl font-extrabold text-white tabular-nums">{displayOvr}</div>
            </div>
            <button onClick={onClose} className="tap inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {game&&<Dossier s={game} p={game.players[player.id]??player}/>}
        {/* Attribute Radar & Condition Trends */}
        {known && !known.exact ? null : <div className="grid gap-4 border-b border-slate-800 bg-[#0D1424]/70 p-4 sm:grid-cols-2">
          <div className="flex items-center justify-center">
            {(() => {
              const axes = [
                { label: 'PACE', val: player.batting.vsPace },
                { label: 'SPIN', val: player.batting.vsSpin },
                { label: 'PWR', val: player.batting.power },
                { label: 'TIME', val: player.batting.timing },
                { label: 'BOWL', val: bowl },
                { label: 'COMP', val: player.mental.composure },
              ];
              const pts = axes
                .map((a, i) => {
                  const angle = (-Math.PI / 2) + (i * 2 * Math.PI) / 6;
                  const r = (Math.max(15, Math.min(99, a.val)) / 100) * 62;
                  return `${80 + Math.cos(angle) * r},${80 + Math.sin(angle) * r}`;
                })
                .join(' ');
              return (
                <svg viewBox="0 0 160 160" className="h-40 w-40">
                  {[25, 50, 75, 100].map((ring) => (
                    <circle key={ring} cx="80" cy="80" r={(ring / 100) * 62} fill="none" stroke="#1E293B" strokeWidth="1" />
                  ))}
                  {axes.map((a, i) => {
                    const angle = (-Math.PI / 2) + (i * 2 * Math.PI) / 6;
                    const x2 = 80 + Math.cos(angle) * 62;
                    const y2 = 80 + Math.sin(angle) * 62;
                    const lx = 80 + Math.cos(angle) * 72;
                    const ly = 80 + Math.sin(angle) * 72;
                    return (
                      <g key={a.label}>
                        <line x1="80" y1="80" x2={x2} y2={y2} stroke="#334155" strokeWidth="1" />
                        <text x={lx} y={ly + 3} textAnchor="middle" fill="#94A3B8" fontSize="12" fontWeight="bold">
                          {a.label}
                        </text>
                      </g>
                    );
                  })}
                  <polygon points={pts} fill="rgba(225, 29, 72, 0.28)" stroke="#E11D48" strokeWidth="2" />
                </svg>
              );
            })()}
          </div>
          <div className="flex flex-col justify-center space-y-2.5 text-xs">
            <div>
              <div className="mb-1 flex justify-between text-slate-300">
                <span>Form</span>
                <span className="font-bold text-rose-400 tabular-nums">{player.form}/100</span>
              </div>
              <ProgressBar value={player.form} tone="crimson" />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-slate-300">
                <span>Match Fitness</span>
                <span className="font-bold text-emerald-400 tabular-nums">{player.physical.fitness}/100</span>
              </div>
              <ProgressBar value={player.physical.fitness} tone="emerald" />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-slate-300">
                <span>Fatigue Load</span>
                <span className="font-bold text-amber-400 tabular-nums">{player.fatigue}/100</span>
              </div>
              <ProgressBar value={player.fatigue} tone="amber" />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-slate-300">
                <span>Morale & Happiness</span>
                <span className="font-bold text-sky-400 tabular-nums">{player.morale} / {player.happiness}</span>
              </div>
              <ProgressBar value={player.morale} tone="sky" />
            </div>
          </div>
        </div>

        }
        {/* Summary Pills */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-800 p-4 sm:grid-cols-5">
          <div className="rounded-lg bg-slate-800/60 p-2.5 text-center">
            <div className="text-xs text-slate-400">Batting</div>
            <div className={`text-lg font-bold ${attrColor(bat)}`}>{bat}</div>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-2.5 text-center">
            <div className="text-xs text-slate-400">Bowling</div>
            <div className={`text-lg font-bold ${attrColor(bowl)}`}>{bowl}</div>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-2.5 text-center">
            <div className="text-xs text-slate-400">Fielding</div>
            <div className={`text-lg font-bold ${known&&!known.exact?'text-slate-400':attrColor(fld)}`}>{known&&!known.exact?'?':fld}</div>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-2.5 text-center">
            <div className="text-xs text-slate-400">Form / Morale</div>
            <div className="text-sm font-semibold text-white">
              {player.form} / {player.morale}
            </div>
          </div>
          <div className="rounded-lg bg-slate-800/60 p-2.5 text-center">
            <div className="text-xs text-slate-400">Salary</div>
            <div className="text-sm font-semibold text-emerald-300">
              ₹{player.contract.salaryCr.toFixed(2)} Cr ({player.contract.yearsRemaining}y)
            </div>
          </div>
        </div>

        {/* Stat profile: the real numbers the batting ratings and the match engine are built from */}
        {player.battingProfile && (
          <div className="mx-5 mt-5 rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              Batting stat profile (drives ratings &amp; match engine)
            </h3>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              {(['pace', 'spin'] as const).map((k) => {
                const c = player.battingProfile![k];
                const l = player.battingProfile!.live[k];
                const balls = c.ballsFaced + l.balls;
                const runs = c.runs + l.runs;
                const outs = c.dismissals + l.dismissals;
                const dots = c.dotBalls + l.dots;
                const sixes = c.sixes + l.sixes;
                const fours = c.fours + l.fours;
                return (
                  <div key={k} className="rounded border border-slate-800 p-2.5">
                    <div className="mb-1 text-xs font-semibold uppercase text-slate-400">vs {k}</div>
                    <div className="flex justify-between"><span>Avg / SR</span><span>{outs ? (runs / outs).toFixed(1) : '–'} / {balls ? ((runs / balls) * 100).toFixed(1) : '–'}</span></div>
                    <div className="flex justify-between"><span>Dot % / Balls per 4-6</span><span>{balls ? ((dots / balls) * 100).toFixed(0) : '–'}% / {fours + sixes ? (balls / (fours + sixes)).toFixed(1) : '–'}</span></div>
                    <div className="flex justify-between"><span>Balls faced</span><span>{balls}{l.balls > 0 ? ` (+${l.balls} in-game)` : ''}</span></div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {player.bowlingProfile && (
          <div className="mx-5 mt-5 rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              Bowling stat profile (drives ratings &amp; match engine)
            </h3>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              {(['powerplay', 'middleOvers', 'deathOvers'] as const).map((k) => {
                const c = player.bowlingProfile![k];
                const l = player.bowlingProfile!.live[k];
                const balls = c.balls + l.balls;
                const runs = c.runsConceded + l.runsConceded;
                const wickets = c.wickets + l.wickets;
                const dots = c.dotBalls + l.dots;
                const boundaries = c.foursConceded + c.sixesConceded + l.foursConceded + l.sixesConceded;
                const econ = balls > 0 ? ((runs / balls) * 6).toFixed(2) : '–';
                const sr = wickets > 0 ? (balls / wickets).toFixed(1) : '–';
                return (
                  <div key={k} className="rounded border border-slate-800 p-2.5">
                    <div className="mb-1 text-xs font-semibold uppercase text-slate-400">{k.replace('Overs', ' overs')}</div>
                    <div className="flex justify-between"><span>Econ / SR</span><span>{econ} / {sr}</span></div>
                    <div className="flex justify-between"><span>Wickets / Dots</span><span>{wickets} / {balls ? ((dots / balls) * 100).toFixed(0) : '–'}%</span></div>
                    <div className="flex justify-between"><span>Boundaries / Balls</span><span>{boundaries} / {balls}{l.balls > 0 ? ` (+${l.balls})` : ''}</span></div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(!known || known.exact) && <>
        <details className="p-4 text-xs text-slate-300">
          <summary className="cursor-pointer font-bold text-rose-400">{intel.primary[0]} / Roles and technique</summary>
          <p className="my-2">{intel.secondary.map(([role])=>role).join(' / ')}</p><p>{intel.traits.join(' / ')}</p>
          <p className="my-2 text-slate-400">Batting comfort by position · {intel.positionSample
            ? `${intel.positionSample} T20 innings from Cricsheet plus player attributes`
            : 'Estimated from role and attributes'}. Both opening slots share a rating. Comfort measures familiarity, separate from batting ability.</p>
          {Object.entries({Positions:Object.fromEntries(intel.positions.map((v,i)=>[i+1,v])),Bowling:{Powerplay:intel.phases[0],Middle:intel.phases[1],Death:intel.phases[2]},Roles:intel.roles,Batting:intel.bat,Delivery:intel.bowl,Fielding:intel.field,Mental:intel.mind}).map(([title,group])=>
            <div key={title}><h4 className="my-2 font-bold">{title}</h4><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Object.entries(group).map(([k,v])=><div key={k} className="capitalize">{k.replace(/([a-z])([A-Z])/g,'$1 $2')} {v}<ProgressBar value={Number(v)} tone="crimson"/></div>)}
            </div></div>)}
        </details>
        <div className="grid gap-4 p-5 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Award className="h-3.5 w-3.5 text-emerald-400" /> Batting
            </h3>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span>vs Pace</span><span className={attrColor(player.batting.vsPace)}>{player.batting.vsPace}</span></div>
              <div className="flex justify-between"><span>vs Spin</span><span className={attrColor(player.batting.vsSpin)}>{player.batting.vsSpin}</span></div>
              <div className="flex justify-between"><span>Power Hitting</span><span className={attrColor(player.batting.power)}>{player.batting.power}</span></div>
              <div className="flex justify-between"><span>Timing</span><span className={attrColor(player.batting.timing)}>{player.batting.timing}</span></div>
              <div className="flex justify-between"><span>Running</span><span className={attrColor(player.batting.running)}>{player.batting.running}</span></div>
              <div className="flex justify-between"><span>Temperament</span><span className={attrColor(player.batting.temperament)}>{player.batting.temperament}</span></div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Activity className="h-3.5 w-3.5 text-sky-400" /> Bowling
            </h3>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span>Pace / Speed</span><span className={attrColor(player.bowling.speed)}>{player.bowling.speed}</span></div>
              <div className="flex justify-between"><span>Swing</span><span className={attrColor(player.bowling.swing)}>{player.bowling.swing}</span></div>
              <div className="flex justify-between"><span>Seam</span><span className={attrColor(player.bowling.seam)}>{player.bowling.seam}</span></div>
              <div className="flex justify-between"><span>Spin</span><span className={attrColor(player.bowling.spin)}>{player.bowling.spin}</span></div>
              <div className="flex justify-between"><span>Accuracy</span><span className={attrColor(player.bowling.accuracy)}>{player.bowling.accuracy}</span></div>
              <div className="flex justify-between"><span>Variations</span><span className={attrColor(player.bowling.variations)}>{player.bowling.variations}</span></div>
              <div className="flex justify-between"><span>Death Overs</span><span className={attrColor(player.bowling.deathSkill)}>{player.bowling.deathSkill}</span></div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Shield className="h-3.5 w-3.5 text-amber-400" /> Mental & Physical
            </h3>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span>Composure</span><span className={attrColor(player.mental.composure)}>{player.mental.composure}</span></div>
              <div className="flex justify-between"><span>Big Match</span><span className={attrColor(player.mental.bigMatch)}>{player.mental.bigMatch}</span></div>
              <div className="flex justify-between"><span>Leadership</span><span className={attrColor(player.mental.leadership)}>{player.mental.leadership}</span></div>
              <div className="flex justify-between"><span>Consistency</span><span className={attrColor(player.mental.consistency)}>{player.mental.consistency}</span></div>
              <div className="flex justify-between"><span>Catching</span><span className={attrColor(player.fielding.catching)}>{player.fielding.catching}</span></div>
              <div className="flex justify-between"><span>Fitness</span><span className={attrColor(player.physical.fitness)}>{player.physical.fitness}%</span></div>
              <div className="flex justify-between"><span>Fatigue</span><span className="text-slate-300">{player.fatigue}%</span></div>
            </div>
          </div>
        </div>

        </>}
        {/* Season & Career Stats */}
        <div className="border-t border-slate-800 p-5">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Season & Career Statistics</h3>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div className="rounded bg-slate-800/50 p-2.5">
              <div className="text-xs text-slate-400">Season Runs (HS)</div>
              <div className="font-bold text-white">
                {player.seasonStats.runs} ({player.seasonStats.highScore})
              </div>
            </div>
            <div className="rounded bg-slate-800/50 p-2.5">
              <div className="text-xs text-slate-400">Season SR</div>
              <div className="font-bold text-white">
                {player.seasonStats.balls > 0 ? ((player.seasonStats.runs / player.seasonStats.balls) * 100).toFixed(1) : '0.0'}
              </div>
            </div>
            <div className="rounded bg-slate-800/50 p-2.5">
              <div className="text-xs text-slate-400">Season Wickets (Best)</div>
              <div className="font-bold text-white">
                {player.seasonStats.wickets} ({player.seasonStats.bestBowlingWickets}/{player.seasonStats.bestBowlingRuns})
              </div>
            </div>
            <div className="rounded bg-slate-800/50 p-2.5">
              <div className="text-xs text-slate-400">Career Runs / Wkts</div>
              <div className="font-bold text-white">
                {player.careerStats.runs} / {player.careerStats.wickets}
              </div>
            </div>
          </div>
        </div>

        {groomingReport && (
          <div className="mx-3.5 sm:mx-5 mt-4 rounded-lg border border-slate-800 bg-slate-950/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Grooming & Development Report
              </h3>
              {groomingReport.isUncertain && (
                <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Scout estimate (low knowledge)
                </span>
              )}
            </div>
            <div className="grid gap-2.5 text-xs sm:grid-cols-3">
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-[11px] font-semibold uppercase text-slate-400">Stage / Arc</div>
                <div className="font-bold text-sky-400">{groomingReport.stageLabel} ({groomingReport.careerArc})</div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-[11px] font-semibold uppercase text-slate-400">Potential Realized</div>
                <div className="font-bold text-white">{groomingReport.potentialRealizedPct}%{groomingReport.isUncertain ? ' ±8%' : ''}</div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-[11px] font-semibold uppercase text-slate-400">Recommended Focus</div>
                <div className="font-bold text-emerald-300">{groomingReport.recommendedFocus.replace(/_/g, ' ')}</div>
              </div>
              <div className="sm:col-span-3 rounded border border-slate-800 bg-slate-900/50 p-2.5">
                <div className="mb-0.5 text-[11px] font-semibold uppercase text-slate-400">What Holds Player Back</div>
                <div className="text-slate-200">{groomingReport.bottleneck}</div>
              </div>
            </div>

            {isUserPlayer && (
              <div className="grid gap-2.5 border-t border-slate-800 pt-3 text-xs sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-slate-400">Development Path</label>
                  <select
                    value={groomingReport.path}
                    onChange={(e) => setPlayerDevelopmentPath(player.id, e.target.value as DevelopmentPath)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                  >
                    <option value="NONE">Balanced / Default</option>
                    <option value="POWER_HITTER">Power Hitter</option>
                    <option value="ANCHOR">Anchor</option>
                    <option value="SPIN_HITTER">Spin Hitter</option>
                    <option value="PP_ENFORCER">Powerplay Enforcer</option>
                    <option value="DEATH_SPECIALIST">Death Specialist</option>
                    <option value="ALL_ROUND_CORE">All-Round Core</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Mentor</label>
                  <select
                    value={player.grooming?.mentorId ?? ''}
                    onChange={(e) => setPlayerMentor(player.id, e.target.value || null)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
                  >
                    <option value="">No Mentor</option>
                    <option value="COACH">Specialist Coach (+15%)</option>
                    {seniorMentors.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} (OVR {getPlayerOverall(m)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => toggleDomesticLoan(player.id)}
                    className={`w-full rounded-lg border px-3 py-1.5 font-bold transition ${
                      groomingReport.isOnDomesticLoan
                        ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {groomingReport.isOnDomesticLoan ? 'On Domestic Loan (Recall)' : 'Send on Domestic Loan'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Season-by-Season Table + Trend Charts */}
        {player.seasonHistory && player.seasonHistory.length > 0 && (
          <div className="border-t border-slate-800 p-4 sm:p-5 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Season-by-Season History & Trends
            </h3>

            {/* Simple Trend Charts */}
            {player.seasonHistory.length >= 2 && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(
                  [
                    { label: 'Runs', color: '#38BDF8', vals: player.seasonHistory.map((s) => s.runs) },
                    { label: 'Strike Rate', color: '#34D399', vals: player.seasonHistory.map((s) => s.strikeRate) },
                    { label: 'Wickets', color: '#FBBF24', vals: player.seasonHistory.map((s) => s.wickets) },
                    { label: 'Economy', color: '#FB7185', vals: player.seasonHistory.map((s) => s.economy) },
                  ] as const
                ).map((chart) => {
                  const maxV = Math.max(1, ...chart.vals);
                  const minV = Math.min(0, ...chart.vals);
                  const span = Math.max(1, maxV - minV);
                  const pts = chart.vals
                    .map((v, idx) => {
                      const x = (idx / Math.max(1, chart.vals.length - 1)) * 92 + 4;
                      const y = 26 - ((v - minV) / span) * 20;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  const latest = chart.vals[chart.vals.length - 1];
                  return (
                    <div key={chart.label} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">{chart.label}</span>
                        <span className="font-bold text-white tabular-nums">{latest}</span>
                      </div>
                      <svg viewBox="0 0 100 30" className="mt-1 h-7 w-full">
                        <polyline fill="none" stroke={chart.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
                      </svg>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mobile-table-card overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                    <th className="py-1.5 pr-2">Season</th>
                    <th className="px-2 py-1.5">Team</th>
                    <th className="px-2 py-1.5 text-right">Mat</th>
                    <th className="px-2 py-1.5 text-right">Runs</th>
                    <th className="px-2 py-1.5 text-right">HS</th>
                    <th className="px-2 py-1.5 text-right">4s/6s</th>
                    <th className="px-2 py-1.5 text-right">SR</th>
                    <th className="px-2 py-1.5 text-right">Wkts</th>
                    <th className="px-2 py-1.5 text-right">BB</th>
                    <th className="px-2 py-1.5 text-right">Econ</th>
                    <th className="px-2 py-1.5 text-right">Fld</th>
                    <th className="px-2 py-1.5 text-right">MVP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {player.seasonHistory.map((sh) => {
                    const st = sh.stats;
                    const teamCode = sh.teamId && game?.teams[sh.teamId] ? game.teams[sh.teamId].shortName : 'FA';
                    const fldTotal = st ? st.catches + st.stumpings + st.runOuts : null;
                    return (
                      <tr key={sh.seasonNumber}>
                        <td className="py-1.5 pr-2 font-bold text-white" data-label="Season">
                          S{sh.seasonNumber}
                          {sh.partial && <span className="ml-1 text-[10px] text-amber-400">(partial)</span>}
                        </td>
                        <td className="px-2 py-1.5 text-slate-300" data-label="Team">{teamCode}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="Mat">{sh.matches}</td>
                        <td className="px-2 py-1.5 text-right text-sky-300 font-semibold" data-label="Runs">{sh.runs}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="HS">{st ? st.highScore : '—'}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="4s/6s">{st ? `${st.fours}/${st.sixes}` : '—'}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="SR">{sh.strikeRate.toFixed(1)}</td>
                        <td className="px-2 py-1.5 text-right text-amber-300 font-semibold" data-label="Wkts">{sh.wickets}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="BB">
                          {st && st.bestBowlingWickets > 0 ? `${st.bestBowlingWickets}/${st.bestBowlingRuns}` : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="Econ">{sh.economy > 0 ? sh.economy.toFixed(2) : '—'}</td>
                        <td className="px-2 py-1.5 text-right text-slate-300" data-label="Fld">{fldTotal ?? '—'}</td>
                        <td className="px-2 py-1.5 text-right text-emerald-400 font-bold" data-label="MVP">{sh.mvpPoints}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-slate-700 bg-slate-950/60 font-bold">
                    <td className="py-1.5 pr-2 text-white" data-label="Season">Career</td>
                    <td className="px-2 py-1.5 text-slate-400" data-label="Team">{player.careerStats.seasons}s</td>
                    <td className="px-2 py-1.5 text-right text-white" data-label="Mat">{player.careerStats.matches}</td>
                    <td className="px-2 py-1.5 text-right text-sky-300" data-label="Runs">{player.careerStats.runs}</td>
                    <td className="px-2 py-1.5 text-right text-white" data-label="HS">{player.careerStats.highScore}</td>
                    <td className="px-2 py-1.5 text-right text-slate-200" data-label="4s/6s">{player.careerStats.fours}/{player.careerStats.sixes}</td>
                    <td className="px-2 py-1.5 text-right text-slate-200" data-label="SR">
                      {player.careerStats.balls > 0 ? ((player.careerStats.runs / player.careerStats.balls) * 100).toFixed(1) : '0.0'}
                    </td>
                    <td className="px-2 py-1.5 text-right text-amber-300" data-label="Wkts">{player.careerStats.wickets}</td>
                    <td className="px-2 py-1.5 text-right text-slate-200" data-label="BB">
                      {player.careerStats.bestBowlingWickets > 0 ? `${player.careerStats.bestBowlingWickets}/${player.careerStats.bestBowlingRuns}` : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right text-slate-200" data-label="Econ">
                      {player.careerStats.ballsBowled > 0 ? (player.careerStats.runsConceded / (player.careerStats.ballsBowled / 6)).toFixed(2) : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right text-slate-200" data-label="Fld">
                      {player.careerStats.catches + player.careerStats.stumpings + player.careerStats.runOuts}
                    </td>
                    <td className="px-2 py-1.5 text-right text-emerald-400" data-label="MVP">{player.careerStats.mvpPoints}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
