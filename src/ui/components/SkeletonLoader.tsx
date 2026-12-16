import React from 'react';

export const SkeletonLoader: React.FC<{ rows?: number; className?: string }> = ({ rows = 3, className = '' }) => (
  <div className={`space-y-3 ${className}`} role="status" aria-label="Loading">
    {Array.from({ length: Math.max(1, rows) }, (_, index) => (
      <div key={index} aria-hidden="true" className="animate-pulse flex min-h-14 items-center gap-3 rounded-xl border border-slate-800/80 bg-[#0D1424]/90 p-3">
        <div className="h-9 w-9 shrink-0 rounded-full bg-slate-800" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-2/5 rounded bg-slate-800" />
          <div className="h-3 w-3/5 rounded bg-slate-800/70" />
        </div>
        <div className="h-8 w-8 rounded-lg bg-slate-800" />
      </div>
    ))}
  </div>
);

export default SkeletonLoader;
