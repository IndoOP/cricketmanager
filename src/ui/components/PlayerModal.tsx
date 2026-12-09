import React from 'react';
import { X, Shield, Plane, Activity, Award } from 'lucide-react';
import { Player } from '../../engine/types';
import { formatRole, getBattingRating, getBowlingRating, getFieldingRating, getPlayerOverall } from '../../engine/playerUtils';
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
  const ovr = getPlayerOverall(player);
  const bat = getBattingRating(player);
  const bowl = getBowlingRating(player);
  const fld = getFieldingRating(player);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-800 bg-slate-950/60 p-5">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-bold tracking-tight text-white">{player.name}</h2>
              {player.isOverseas && (
                <span className="inline-flex items-center gap-1 rounded bg-indigo-500/20 px-2 py-0.5 text-xs font-medium text-indigo-300">
                  <Plane className="h-3 w-3" /> {player.nationality}
                </span>
              )}
              {player.isUncapped && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-300">Uncapped</span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-400">
              {formatRole(player.role)} • Age {player.age} • {player.battingHand} •{' '}
              {player.bowlingStyle === 'NONE' ? 'Does not bowl' : player.bowlingStyle} • {teamName ?? 'Free Agent'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-center">
              <div className="text-[10px] uppercase tracking-wider text-emerald-300">OVR</div>
              <div className="text-xl font-black text-emerald-400">{ovr}</div>
            </div>
            <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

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
            <div className={`text-lg font-bold ${attrColor(fld)}`}>{fld}</div>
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

        {/* Attributes Grid */}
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

        {player.grooming && (
          <div className="mx-5 mt-5 rounded-lg border border-slate-800 bg-slate-950/40 p-3.5">
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              Player Grooming
            </h3>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Stage</div>
                <div className={`font-bold ${player.grooming.stage === 'STAR' ? 'text-emerald-400' : player.grooming.stage === 'PROSPECT' ? 'text-amber-400' : 'text-sky-400'}`}>
                  {player.grooming.stage}
                </div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Potential Realized</div>
                <div className="font-bold text-white">{player.grooming.potentialRealized}%</div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Seasons Tracked</div>
                <div className="font-bold text-white">{player.grooming.seasonsTracked}</div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Matches Played</div>
                <div className="font-bold text-white">{player.grooming.matchesPlayed}</div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Balls Faced / Bowled</div>
                <div className="font-bold text-white">{player.grooming.ballsFaced} / {player.grooming.ballsBowled}</div>
              </div>
              <div className="rounded border border-slate-800 p-2.5">
                <div className="mb-1 text-xs font-semibold uppercase text-slate-400">Clutch Balls</div>
                <div className="font-bold text-white">{player.grooming.clutchBalls}</div>
              </div>
              {player.grooming.growthHistory.length > 0 && (
                <div className="col-span-3 rounded border border-slate-800 p-2.5">
                  <div className="mb-1 text-xs font-semibold uppercase text-slate-400">OVR Growth (recent seasons)</div>
                  <div className="flex gap-1 text-xs">
                    {player.grooming.growthHistory.map((ovr, i) => (
                      <div key={i} className={`w-4 h-4 rounded flex items-center justify-center text-[10px] ${ovr >= 80 ? 'bg-emerald-500/20 text-emerald-400' : ovr >= 70 ? 'bg-sky-500/20 text-sky-400' : 'bg-slate-800 text-slate-400'}`}>{ovr}</div>
                    ))}
                  </div>
                </div>
              )}
              {player.grooming.ceilingReached && (
                <div className="col-span-3 rounded bg-emerald-500/10 border border-emerald-500/30 p-2.5">
                  <div className="text-xs text-emerald-400 font-semibold">Ceiling reached — potential fully realized.</div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
