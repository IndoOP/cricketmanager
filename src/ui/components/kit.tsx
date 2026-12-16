import React from 'react';
import { SkeletonLoader } from './SkeletonLoader';

export { EmptyState } from './EmptyState';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`min-w-0 rounded-2xl border border-slate-800/80 bg-[#0D1424]/95 p-3 sm:p-4 shadow-lg backdrop-blur-sm ${className}`}
  >
    {children}
  </div>
);

export const ScorebugTag: React.FC<{
  children: React.ReactNode;
  tone?: 'crimson' | 'club' | 'amber' | 'sky' | 'slate';
  className?: string;
}> = ({ children, tone = 'crimson', className = '' }) => {
  const tones = {
    crimson: 'bg-rose-600 text-white',
    club: 'bg-[var(--club-primary)] text-white',
    amber: 'bg-amber-500 text-slate-950',
    sky: 'bg-sky-500 text-slate-950',
    slate: 'bg-slate-800 text-slate-200',
  };
  return (
    <span
      className={`scorebug-tag inline-flex items-center px-3 py-0.5 font-display text-xs font-extrabold uppercase tracking-wider ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
};

export const SeamDivider: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`seam-divider w-full ${className}`} aria-hidden="true" />
);

export const HeroPanel: React.FC<{
  eyebrow?: string;
  title: string;
  subtitle?: string;
  clubColor?: string;
  rightSlot?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}> = ({ eyebrow, title, subtitle, clubColor, rightSlot, children, className = '' }) => (
  <div
    className={`hero-panel relative min-w-0 overflow-hidden rounded-2xl p-3.5 sm:p-5 ${className}`}
    style={
      clubColor
        ? {
            backgroundImage: `radial-gradient(ellipse 70% 80% at 100% 0%, ${clubColor}22, transparent 60%), linear-gradient(135deg, #0D1424 0%, #070B14 100%)`,
          }
        : undefined
    }
  >
    <div
      className="absolute inset-x-0 top-0 h-1"
      style={{ background: `linear-gradient(90deg, ${clubColor ?? '#E11D48'}, #E11D48, transparent)` }}
    />
    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-1.5">
            <ScorebugTag tone="crimson">{eyebrow}</ScorebugTag>
          </div>
        )}
        <h1 className="font-display text-2xl font-extrabold uppercase tracking-wide text-white sm:text-3xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-xs text-slate-400 sm:text-sm">{subtitle}</p>}
      </div>
      {rightSlot && <div className="flex shrink-0 flex-wrap items-center gap-2">{rightSlot}</div>}
    </div>
    {children && <div className="mt-4">{children}</div>}
  </div>
);

export const StatTile: React.FC<{
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: 'crimson' | 'sky' | 'amber' | 'emerald' | 'default';
}> = ({ label, value, sub, icon, accent = 'default' }) => {
  const valColor =
    accent === 'crimson'
      ? 'text-rose-400'
      : accent === 'sky'
      ? 'text-sky-400'
      : accent === 'amber'
      ? 'text-amber-400'
      : accent === 'emerald'
      ? 'text-emerald-400'
      : 'text-white';
  return (
    <div className="min-w-0 rounded-2xl border border-slate-800/80 bg-[#0D1424]/95 p-3 sm:p-4 shadow-md">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-400">
        <span className="truncate">{label}</span>
        {icon}
      </div>
      <div className={`mt-1 font-display text-2xl sm:text-3xl font-extrabold tabular-nums ${valColor}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400 tabular-nums">{sub}</div>}
    </div>
  );
};

export const Chip: React.FC<{
  children: React.ReactNode;
  tone?: 'crimson' | 'sky' | 'amber' | 'emerald' | 'slate';
}> = ({ children, tone = 'slate' }) => {
  const styles = {
    crimson: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
    sky: 'border-sky-500/35 bg-sky-500/15 text-sky-300',
    amber: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
    emerald: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
    slate: 'border-slate-700 bg-slate-800/80 text-slate-300',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[tone]}`}>
      {children}
    </span>
  );
};

export const ClubCrest: React.FC<{
  shortName: string;
  color: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ shortName, color, size = 'md' }) => {
  const dims =
    size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-14 w-14 text-lg' : 'h-11 w-11 text-sm';
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-xl border border-white/15 font-display font-extrabold tracking-wider text-white shadow-md ${dims}`}
      style={{ background: `linear-gradient(135deg, ${color}, #070B14)` }}
    >
      {shortName}
    </div>
  );
};

export const PlayerAvatar: React.FC<{
  name: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, color = '#E11D48', size = 'md' }) => {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join('');
  const dims =
    size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-14 w-14 text-lg' : 'h-10 w-10 text-xs';
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full border border-white/15 font-display font-extrabold text-white shadow ${dims}`}
      style={{ background: `linear-gradient(135deg, ${color}, #0D1424)` }}
    >
      {initials || '?'}
    </div>
  );
};

export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  tone?: 'crimson' | 'sky' | 'amber' | 'emerald';
  className?: string;
}> = ({ value, max = 100, tone = 'crimson', className = '' }) => {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  const bar =
    tone === 'crimson'
      ? 'bg-rose-500'
      : tone === 'sky'
      ? 'bg-sky-500'
      : tone === 'amber'
      ? 'bg-amber-500'
      : 'bg-emerald-500';
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-slate-800 ${className}`}>
      <div className={`h-full rounded-full transition-all duration-300 ${bar}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

export const SkeletonCard: React.FC = () => (
  <div className="rounded-2xl border border-slate-800/80 bg-[#0D1424]/90 p-4">
    <SkeletonLoader rows={4} />
  </div>
);
