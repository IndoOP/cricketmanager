import React from 'react';
import { Activity, CircleUserRound, Plane, Shield, Sparkles, Swords } from 'lucide-react';
import { Player } from '../../engine/types';
import { formatRole, getPlayerOverall } from '../../engine/playerUtils';
import { TagChips } from './TagChips';

interface PlayerRowProps { estimate?:string; player: Player; onClick: () => void }

function ovrTone(value: number) {
  if (value >= 85) return 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300';
  if (value >= 72) return 'border-sky-500/40 bg-sky-500/20 text-sky-300';
  if (value >= 58) return 'border-amber-500/40 bg-amber-500/20 text-amber-300';
  return 'border-slate-700 bg-slate-800 text-slate-300';
}

export const PlayerRow: React.FC<PlayerRowProps> = ({ player, onClick,estimate }) => {
  const Icon = player.role.includes('BOWLER') ? Activity : player.role.includes('ALL_ROUNDER') ? Sparkles : player.role === 'WICKETKEEPER' ? Shield : player.role.includes('ORDER') || player.role === 'OPENER' || player.role === 'FINISHER' ? Swords : CircleUserRound;
  const status = player.injury ? `Injured · ${player.injury.daysRemaining}d` : player.fatigue > 65 ? `Fatigue · ${100 - player.fatigue}% fitness` : `Form ${player.form} · ${100 - player.fatigue}% fitness`;
  return <button type="button" onClick={onClick} className="active:scale-[0.99] flex min-h-[52px] w-full min-w-0 items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-left transition focus-visible:ring-2 focus-visible:ring-rose-300">
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-300"><Icon className="h-4 w-4" /></span>
    <span className="min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-1"><span className="truncate text-xs sm:text-sm font-bold text-white">{player.name}</span>{player.isOverseas && <Plane aria-label="Overseas" className="h-3 w-3 shrink-0 text-indigo-300" />}</span>
      <span className="block truncate text-[11px] text-slate-400">{formatRole(player.role)} · {player.age}y{player.isOverseas ? ' · OS' : ''}</span>
      <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
        <span className={`truncate text-[11px] ${player.injury ? 'text-rose-400' : player.fatigue > 65 ? 'text-amber-300' : 'text-emerald-300'}`}>{status}</span>
        {!estimate&&<TagChips tags={player.tags} max={2} compact />}
      </span>
    </span>
    <span className={`flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg border px-1.5 text-xs sm:text-sm font-black tabular-nums ${estimate?'text-sky-300':ovrTone(getPlayerOverall(player))}`}>{estimate??getPlayerOverall(player)}</span>
  </button>;
};
