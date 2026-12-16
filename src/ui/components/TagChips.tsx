import React from 'react';
import { PlayerTag } from '../../engine/types';
import { TAG_REGISTRY } from '../../engine/tags';

export const TagChips: React.FC<{
  tags?: PlayerTag[];
  max?: number;
  compact?: boolean;
}> = ({ tags, max = 3, compact = false }) => {
  if (!tags || tags.length === 0) return null;
  const shown = tags.slice(0, max);
  const extra = tags.length - shown.length;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((t) => {
        const def = TAG_REGISTRY[t.id];
        if (!def) return null;
        const stars = '★'.repeat(t.level);
        const cls = def.isNegative
          ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
          : t.level === 3
          ? 'border-amber-400/45 bg-amber-500/15 text-amber-300'
          : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300';
        return (
          <span
            key={t.id}
            title={`${def.name} (${stars}): ${def.description}`}
            className={`inline-flex items-center gap-0.5 rounded-full border font-semibold ${
              compact ? 'px-1.5 py-0 text-[10px]' : 'px-2 py-0.5 text-[11px]'
            } ${cls}`}
          >
            <span>{compact ? def.shortLabel : def.name}</span>
            <span className="text-[9px] opacity-85">{stars}</span>
          </span>
        );
      })}
      {extra > 0 && (
        <span className="rounded-full border border-slate-700 bg-slate-800 px-1.5 py-0 text-[10px] font-semibold text-slate-400">
          +{extra}
        </span>
      )}
    </div>
  );
};
