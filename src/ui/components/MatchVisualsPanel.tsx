import React, { useMemo, useRef, useState } from 'react';
import { BallEvent } from '../../engine/types';
import { Card, EmptyState, ScorebugTag } from './kit';

interface FielderPos {
  id: number;
  label: string;
  x: number; // 0..200
  y: number; // 0..200
}

const DEFAULT_FIELDERS: FielderPos[] = [
  { id: 1, label: 'Slip', x: 118, y: 52 },
  { id: 2, label: 'Point', x: 152, y: 78 },
  { id: 3, label: 'Cover', x: 156, y: 116 },
  { id: 4, label: 'Mid-Off', x: 128, y: 148 },
  { id: 5, label: 'Mid-On', x: 74, y: 148 },
  { id: 6, label: 'Mid-Wkt', x: 46, y: 118 },
  { id: 7, label: 'Sq Leg', x: 42, y: 78 },
  { id: 8, label: 'Fine Leg', x: 64, y: 42 },
  { id: 9, label: 'Third Man', x: 136, y: 42 },
];

export const MatchVisualsPanel: React.FC<{
  balls: BallEvent[];
  currentInnings: 1 | 2;
  partnershipRuns: number;
  partnershipBalls: number;
}> = ({ balls, currentInnings, partnershipRuns, partnershipBalls }) => {
  const [subTab, setSubTab] = useState<'WAGON' | 'PITCH' | 'FIELD'>('WAGON');
  const [fielders, setFielders] = useState<FielderPos[]>(DEFAULT_FIELDERS);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const innBalls = useMemo(
    () => balls.filter((b) => b.innings === currentInnings).slice(-36),
    [balls, currentInnings]
  );

  // Deterministic shot angles & lengths from ball index + outcome
  const wagonShots = useMemo(() => {
    return innBalls
      .filter((b) => b.runsBatter > 0)
      .map((b, idx) => {
        const seed = (b.over * 7 + b.ballInOver * 13 + idx * 17 + b.runsBatter * 29) % 360;
        const rad = (seed * Math.PI) / 180;
        const dist = b.outcome === 'SIX' ? 86 : b.outcome === 'FOUR' ? 78 : b.runsBatter >= 2 ? 52 : 34;
        return {
          x2: 100 + Math.cos(rad) * dist,
          y2: 88 + Math.sin(rad) * dist,
          outcome: b.outcome,
        };
      });
  }, [innBalls]);

  // Deterministic pitch bounce coordinates
  const pitchDots = useMemo(() => {
    return innBalls.slice(-18).map((b, idx) => {
      const x = 68 + (((b.over * 11 + b.ballInOver * 19 + idx * 7) % 64));
      const y = 35 + (((b.over * 23 + b.ballInOver * 13 + idx * 17) % 110));
      return { x, y, outcome: b.outcome, isWicket: b.isWicket };
    });
  }, [innBalls]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingId === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = Math.max(18, Math.min(182, ((e.clientX - rect.left) / rect.width) * 200));
    const y = Math.max(18, Math.min(182, ((e.clientY - rect.top) / rect.height) * 200));
    setFielders((prev) => prev.map((f) => (f.id === draggingId ? { ...f, x, y } : f)));
  };

  const applyPreset = (preset: 'ATTACK' | 'BALANCED' | 'DEATH') => {
    if (preset === 'ATTACK') {
      setFielders(DEFAULT_FIELDERS.map((f, i) => (i < 4 ? { ...f, y: Math.max(36, f.y - 14) } : f)));
    } else if (preset === 'DEATH') {
      setFielders(
        DEFAULT_FIELDERS.map((f) => ({
          ...f,
          x: f.x < 100 ? Math.max(20, f.x - 16) : Math.min(180, f.x + 16),
          y: f.y > 100 ? Math.min(176, f.y + 18) : Math.max(24, f.y - 12),
        }))
      );
    } else {
      setFielders(DEFAULT_FIELDERS);
    }
  };

  return (
    <Card className="space-y-3">
      {/* Partnership Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <ScorebugTag tone="sky">Partnership</ScorebugTag>
          <span className="font-display text-base font-extrabold text-white tabular-nums">
            {partnershipRuns} runs ({partnershipBalls} balls)
          </span>
        </div>
        <div className="flex gap-1 rounded-lg bg-slate-900 p-0.5">
          {(
            [
              ['WAGON', 'Wagon Wheel'],
              ['PITCH', 'Pitch Map'],
              ['FIELD', 'Field Diagram'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                subTab === id ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'WAGON' && (
        <div className="flex flex-col items-center gap-2">
          {wagonShots.length === 0 && (
            <EmptyState title="No shots yet" description="Shot directions will appear after the first scoring delivery." />
          )}
          <svg viewBox="0 0 200 200" className="h-48 w-48">
            <circle cx="100" cy="100" r="92" fill="#0A1914" stroke="#334155" strokeWidth="2" />
            <circle cx="100" cy="100" r="52" fill="none" stroke="#475569" strokeDasharray="3 3" strokeWidth="1" />
            <rect x="94" y="78" width="12" height="44" rx="2" fill="#92754B" opacity="0.85" />
            {wagonShots.map((s, i) => (
              <line
                key={i}
                x1="100"
                y1="88"
                x2={s.x2}
                y2={s.y2}
                stroke={s.outcome === 'SIX' ? '#F43F5E' : s.outcome === 'FOUR' ? '#F59E0B' : '#38BDF8'}
                strokeWidth={s.outcome === 'SIX' || s.outcome === 'FOUR' ? 2.2 : 1.3}
                strokeOpacity="0.85"
              />
            ))}
          </svg>
          <div className="flex gap-4 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-500" /> 6s
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> 4s
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-400" /> 1s / 2s / 3s
            </span>
          </div>
        </div>
      )}

      {subTab === 'PITCH' && (
        <div className="flex flex-col items-center gap-2">
          {pitchDots.length === 0 && (
            <EmptyState title="No deliveries yet" description="The pitch map fills in as the innings progresses." />
          )}
          <svg viewBox="0 0 200 180" className="h-48 w-52">
            <rect x="45" y="12" width="110" height="156" rx="6" fill="#B89B6E" fillOpacity="0.22" stroke="#64748B" />
            <line x1="45" y1="36" x2="155" y2="36" stroke="#E2E8F0" strokeWidth="1.5" />
            <line x1="45" y1="144" x2="155" y2="144" stroke="#E2E8F0" strokeWidth="1.5" />
            {/* Stumps */}
            <line x1="94" y1="26" x2="106" y2="26" stroke="#F8FAFC" strokeWidth="2.5" />
            {pitchDots.map((d, i) => (
              <circle
                key={i}
                cx={d.x}
                cy={d.y}
                r={d.isWicket || d.outcome === 'FOUR' || d.outcome === 'SIX' ? 4.5 : 3}
                fill={
                  d.isWicket
                    ? '#F43F5E'
                    : d.outcome === 'SIX'
                    ? '#A855F7'
                    : d.outcome === 'FOUR'
                    ? '#F59E0B'
                    : '#38BDF8'
                }
                opacity="0.9"
              />
            ))}
          </svg>
          <div className="text-xs text-slate-400">Last {pitchDots.length} deliveries (bounce & line)</div>
        </div>
      )}

      {subTab === 'FIELD' && (
        <div className="flex flex-col items-center gap-2">
          <div className="flex gap-1.5">
            <button
              onClick={() => applyPreset('ATTACK')}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Attacking
            </button>
            <button
              onClick={() => applyPreset('BALANCED')}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Balanced
            </button>
            <button
              onClick={() => applyPreset('DEATH')}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Death Spread
            </button>
          </div>
          <svg
            ref={svgRef}
            viewBox="0 0 200 200"
            onPointerMove={handlePointerMove}
            onPointerUp={() => setDraggingId(null)}
            onPointerLeave={() => setDraggingId(null)}
            className="h-48 w-48 touch-none select-none"
          >
            <circle cx="100" cy="100" r="92" fill="#0A1914" stroke="#334155" strokeWidth="2" />
            <circle cx="100" cy="100" r="52" fill="none" stroke="#475569" strokeDasharray="3 3" strokeWidth="1" />
            <rect x="94" y="78" width="12" height="44" rx="2" fill="#92754B" opacity="0.85" />
            <circle cx="100" cy="68" r="4" fill="#FBBF24" />
            <circle cx="100" cy="128" r="4" fill="#94A3B8" />
            {fielders.map((f) => (
              <g
                key={f.id}
                onPointerDown={() => setDraggingId(f.id)}
                className="cursor-grab active:cursor-grabbing"
              >
                <circle cx={f.x} cy={f.y} r="6.5" fill="#E11D48" stroke="#FFFFFF" strokeWidth="1.5" />
                <text x={f.x} y={f.y + 13} textAnchor="middle" fill="#CBD5E1" fontSize="12" fontWeight="bold">
                  {f.label}
                </text>
              </g>
            ))}
          </svg>
          <div className="text-xs text-slate-400">Drag any fielder to customize field placement</div>
        </div>
      )}
    </Card>
  );
};
