import React from 'react';
import { CloudRain, Droplets, Thermometer, Wind, Target, Eye, Sparkles, ShieldHalf } from 'lucide-react';
import { FieldPreset, MatchResult, PitchReport, Team } from '../../engine/types';
import { LiveMatchState } from '../../engine/matchEngine';
import { liveConditions } from '../../engine/conditions';

const ADVICE_TEXT: Record<PitchReport['tossAdvice'], string> = {
  BAT_FIRST: 'Curator leans: bat first',
  BOWL_FIRST: 'Curator leans: bowl first',
  NO_EDGE: 'No clear toss edge',
};

const Bar: React.FC<{ label: string; value: number; color: string }> = ({ label, value, color }) => (
  <div>
    <div className="flex justify-between text-[10px] font-bold uppercase tracking-wide text-slate-400">
      <span>{label}</span>
      <span className="text-slate-200">{value}</span>
    </div>
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(3, Math.min(100, value))}%` }} />
    </div>
  </div>
);

const DEW_STYLE = {
  NONE: 'bg-slate-800 text-slate-300',
  LIGHT: 'bg-sky-500/20 text-sky-300',
  HEAVY: 'bg-cyan-500/25 text-cyan-200',
} as const;

/** The curator's pitch & weather report (noisy, as in real life). */
export const PitchReportCard: React.FC<{ report: PitchReport; venueName?: string; compact?: boolean }> = ({ report, venueName, compact }) => (
  <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
          <Eye className="h-3.5 w-3.5" /> Pitch &amp; Conditions Report{venueName ? ` — ${venueName}` : ''}
        </h3>
        <p className="mt-1.5 max-w-xl text-sm text-slate-200">{report.headline}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-amber-300">
          <Target className="mr-1 inline h-3 w-3" />
          Expected par {report.expectedPar}
        </span>
        <span className={`rounded-lg px-2.5 py-1 ${DEW_STYLE[report.dewExpectation]}`}>
          <Droplets className="mr-1 inline h-3 w-3" />
          Dew: {report.dewExpectation.toLowerCase()}
        </span>
        <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-slate-300">
          <Thermometer className="mr-1 inline h-3 w-3" />
          {report.weatherText}
        </span>
        {report.rainChance >= 10 && (
          <span className="rounded-lg bg-indigo-500/20 px-2.5 py-1 text-indigo-300">
            <CloudRain className="mr-1 inline h-3 w-3" />
            Rain {report.rainChance}%
          </span>
        )}
      </div>
    </div>

    <div className="mt-4 grid gap-3 sm:grid-cols-5">
      <Bar label="Pace assist" value={report.pace} color="bg-rose-400" />
      <Bar label="Early swing" value={report.swing} color="bg-sky-400" />
      <Bar label="Spin / turn" value={report.spin} color="bg-violet-400" />
      <Bar label="Bounce" value={report.bounce} color="bg-amber-400" />
      <Bar label="Batting" value={report.batting} color="bg-emerald-400" />
    </div>

    {!compact && (
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <ul className="max-w-2xl list-disc space-y-0.5 pl-4 text-xs text-slate-400">
          {report.notes.length === 0 ? <li>A fairly standard surface and conditions.</li> : report.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
        <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-bold text-emerald-300">
          <Sparkles className="mr-1 inline h-3 w-3" />
          {ADVICE_TEXT[report.tossAdvice]}
        </span>
      </div>
    )}
  </div>
);

/** What is happening to the pitch and ball right now. */
export const LiveConditionsStrip: React.FC<{ live: LiveMatchState }> = ({ live }) => {
  const inn = live.currentInnings === 1 ? live.innings1 : live.innings2;
  if (!inn) return null;
  const c = liveConditions(live.conditions, inn.inningsNum, inn.over);
  const pct = (v: number): string => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
  const chip = (icon: React.ReactNode, label: string, value: string, tone = 'text-white'): React.ReactNode => (
    <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5">
      <span className="text-slate-500">{icon}</span>
      <div>
        <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</div>
        <div className={`text-xs font-black ${tone}`}>{value}</div>
      </div>
    </div>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {chip(<Wind className="h-3.5 w-3.5" />, 'Ball movement', c.swing > 0.28 ? 'Swinging' : c.swing > 0.12 ? 'Some seam/swing' : 'Settled', c.swing > 0.28 ? 'text-sky-300' : 'text-white')}
      {chip(<ShieldHalf className="h-3.5 w-3.5" />, 'Pitch wear', pct(c.wear), c.wear > 0.4 ? 'text-amber-300' : 'text-white')}
      {chip(<Target className="h-3.5 w-3.5" />, 'Turn', c.turn > 0.8 ? 'Sharp' : c.turn > 0.45 ? 'Some' : 'Little', c.turn > 0.8 ? 'text-violet-300' : 'text-white')}
      {chip(<Droplets className="h-3.5 w-3.5" />, 'Dew', c.dew > 0.55 ? 'Heavy' : c.dew > 0.15 ? 'Building' : 'None', c.dew > 0.15 ? 'text-cyan-300' : 'text-white')}
      {chip(<Thermometer className="h-3.5 w-3.5" />, 'Heat', `${live.conditions.weather.temperatureC}°C`, c.heatStress > 0.5 ? 'text-rose-300' : 'text-white')}
    </div>
  );
};

/** Win-probability chart: the team batting first's chance after every ball. */
export const WinProbChart: React.FC<{
  balls: { wp?: number; innings: number }[];
  firstTeam: Team;
  secondTeam: Team;
  height?: number;
}> = ({ balls, firstTeam, secondTeam, height = 90 }) => {
  const pts = balls.filter((b) => b.innings <= 2 && b.wp !== undefined).map((b) => b.wp as number);
  if (pts.length < 2) return null;
  const w = 400;
  const h = height;
  const path = pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (pts.length - 1)) * w).toFixed(1)},${(h - (v / 100) * h).toFixed(1)}`).join(' ');
  const split = balls.filter((b) => b.innings === 1 && b.wp !== undefined).length;
  const last = pts[pts.length - 1];
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
        <span style={{ color: firstTeam.primaryColor }}>{firstTeam.shortName} {last}%</span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Win probability (model estimate)</span>
        <span style={{ color: secondTeam.primaryColor }}>{100 - last}% {secondTeam.shortName}</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded-lg bg-slate-950/70" preserveAspectRatio="none" style={{ height }}>
        <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="#334155" strokeDasharray="4 4" />
        {split > 0 && split < pts.length && (
          <line x1={(split / (pts.length - 1)) * w} y1="0" x2={(split / (pts.length - 1)) * w} y2={h} stroke="#475569" strokeDasharray="2 3" />
        )}
        <path d={path} fill="none" stroke="#34d399" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
};

const FIELD_INFO: Record<FieldPreset, { label: string; hint: string }> = {
  ATTACKING: { label: 'Attacking', hint: 'Slips & catchers: more wickets, more gaps. Singles are easy.' },
  BALANCED: { label: 'Balanced', hint: 'Standard setting.' },
  DEFENSIVE: { label: 'Defensive', hint: 'Fielders back: fewer boundaries and wickets. Weaker in the powerplay (restrictions).' },
  DEATH_CONTAIN: { label: 'Death contain', hint: 'Boundary riders: far fewer fours, but easy singles and twos.' },
};

/** The captain's field-setting control (shown when the user is bowling). */
export const FieldControl: React.FC<{
  current: FieldPreset;
  override: string | null;
  onChange: (p: FieldPreset | null) => void;
}> = ({ current, override, onChange }) => (
  <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-1">
    <span className="px-1.5 text-[10px] font-bold uppercase text-slate-400">Field:</span>
    {(Object.keys(FIELD_INFO) as FieldPreset[]).map((p) => (
      <button
        key={p}
        title={FIELD_INFO[p].hint}
        onClick={() => onChange(override === p ? null : p)}
        className={`rounded px-2 py-1 text-[10px] font-bold transition ${
          override === p ? 'bg-sky-500 text-slate-950' : !override && current === p ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'
        }`}
      >
        {FIELD_INFO[p].label}
      </button>
    ))}
    {override && (
      <button onClick={() => onChange(null)} className="rounded px-2 py-1 text-[10px] font-bold text-amber-300 hover:bg-slate-800">
        Auto
      </button>
    )}
  </div>
);

/** Post-match report: headline, turning point, notes, conditions. */
export const MatchReportCard: React.FC<{ result: MatchResult; first: Team; second: Team }> = ({ result, first, second }) => {
  const r = result.report;
  if (!r) return null;
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
      <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">Match Report</h3>
      <p className="mt-1.5 text-sm font-semibold text-white">{r.headline}</p>
      {r.turningPoint && (
        <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          <span className="font-black uppercase tracking-wide">Turning point · </span>
          {r.turningPoint.text} — {r.turningPoint.swing}% swing.
        </div>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-slate-300">
        {r.notes.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
      {result.balls.some((b) => b.wp !== undefined) && (
        <div className="mt-4">
          <WinProbChart balls={result.balls} firstTeam={first} secondTeam={second} />
        </div>
      )}
      {result.conditions && (
        <p className="mt-3 text-[11px] text-slate-500">
          Conditions: {result.conditions.weather.temperatureC}°C, {Math.round(result.conditions.weather.humidity * 100)}% humidity ·
          {result.conditions.dewIntensity > 0.3 ? ` dew peaked ${Math.round(result.conditions.dewIntensity * 100)}% ·` : ' no significant dew ·'} pitch wear
          finished at {Math.round(result.conditions.endWear * 100)}%.
        </p>
      )}
    </div>
  );
};
