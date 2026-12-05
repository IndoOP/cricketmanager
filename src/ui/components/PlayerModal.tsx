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
      </div>
    </div>
  );
};
