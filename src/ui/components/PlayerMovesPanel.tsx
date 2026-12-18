import React, { useMemo, useState } from 'react';
import { Handshake, LogOut, MessageCircle, Search, UserMinus, X } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getPlayerOverall } from '../../engine/playerUtils';
import { previewApproach } from '../../engine/playerMoveEngine';
import type { PlayerMoveRequest } from '../../engine/types';

const statusColour: Record<PlayerMoveRequest['status'], string> = {
  PENDING: 'text-amber-300', GRANTED: 'text-emerald-400', DENIED: 'text-rose-400', EXPIRED: 'text-slate-500',
};

export const PlayerMovesPanel: React.FC = () => {
  const { game, resolveMoveRequest, approachPlayer } = useGameStore();
  const [clubId, setClubId] = useState('');
  const [open, setOpen] = useState(false);

  const others = game ? Object.values(game.teams).filter((t) => t.id !== game.userTeamId) : [];
  const club = game?.teams[clubId] ?? others[0];
  const requests = game?.moveRequests ?? [];
  const pending = requests.filter((r) => r.status === 'PENDING' && r.fromTeamId === game?.userTeamId);
  const history = requests.filter((r) => r.status !== 'PENDING').slice(0, 15);

  const players = useMemo(() => {
    if (!game || !club) return [];
    return club.squadIds
      .map((id) => game.players[id])
      .filter(Boolean)
      .sort((a, b) => getPlayerOverall(b) - getPlayerOverall(a))
      .map((p) => ({ p, hint: previewApproach(game, p.id) }));
  }, [game, club]);

  if (!game || !club) return null;
  const windowOpen = game.tradeWindowOpen && (!game.auction.isActive || game.auction.phase === 'RETENTION');

  const headline = (r: PlayerMoveRequest) => {
    const p = game.players[r.playerId];
    const dest = r.destinationTeamId ? game.teams[r.destinationTeamId] : null;
    if (r.origin === 'SUITOR') {
      return `${dest?.name ?? 'A club'} approached ${p?.name} about ${r.kind === 'RELEASE' ? 'asking for release into the auction' : 'a move'}`;
    }
    return r.kind === 'RELEASE' ? `${p?.name} asks to be released into the auction` : `${p?.name} wants to join ${dest?.name ?? 'another club'}`;
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
          Player Requests &amp; Approaches {pending.length > 0 && <span className="ml-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] text-slate-950">{pending.length}</span>}
        </h3>
        {pending.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nobody is asking to leave right now. Players ask to move when they are unhappy, underpaid or benched, and rival clubs may approach
            your players while the trade window is open.
          </p>
        ) : (
          <div className="space-y-2">
            {pending.map((r) => {
              const p = game.players[r.playerId];
              if (!p) return null;
              return (
                <div key={r.id} className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1 text-xs">
                      <div className="text-sm font-bold text-white">{headline(r)}</div>
                      <div className="text-slate-400">
                        {p.name} · {formatRole(p.role)} · OVR {getPlayerOverall(p)} · age {p.age} · happiness {Math.round(p.happiness)}
                        {p.contract.yearsRemaining <= 0 ? ' · contract expired' : ` · ${p.contract.yearsRemaining}y left`}
                      </div>
                      <div className="text-slate-300">{r.origin === 'PLAYER' ? 'He' : 'He is tempted by'} {r.reasons.join(', ')}.</div>
                      <div className="text-[10px] text-slate-500">Expires day {r.expiresDay}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => resolveMoveRequest(r.id, 'GRANT')} disabled={!windowOpen} className="min-h-11 lg:min-h-0 inline-flex items-center rounded border border-emerald-500/30 bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40">
                        {r.kind === 'RELEASE' ? <><LogOut className="mr-1 h-3 w-3" /> Release</> : <><Handshake className="mr-1 h-3 w-3" /> List for trade</>}
                      </button>
                      <button onClick={() => resolveMoveRequest(r.id, 'CONVINCE')} disabled={r.persuadeTried} className="min-h-11 lg:min-h-0 inline-flex items-center rounded border border-sky-500/30 bg-sky-500/20 px-3 py-1 text-xs font-bold text-sky-300 hover:bg-sky-500/30 disabled:opacity-40">
                        <MessageCircle className="mr-1 h-3 w-3" /> Convince to stay
                      </button>
                      <button onClick={() => resolveMoveRequest(r.id, 'DENY')} className="min-h-11 lg:min-h-0 inline-flex items-center rounded border border-rose-500/30 bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-300 hover:bg-rose-500/30">
                        <X className="mr-1 h-3 w-3" /> Refuse
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between text-left">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400"><Search className="mr-1 inline h-3 w-3" /> Approach a player at another club</h3>
          <span className="text-xs text-slate-500">{open ? 'Hide' : 'Show'}</span>
        </button>
        {open && (
          <div className="mt-3 space-y-3">
            <p className="text-[11px] text-slate-500">
              Sound out a player: if he is tempted by your club (title chances, game time, money, leadership…) he asks his club to let him go.
              &quot;Ask to join&quot; gets him listed so you can bid; &quot;Ask for release&quot; pushes him into the auction. Clubs usually refuse for their top players.
            </p>
            {!windowOpen && <p className="text-xs text-amber-300">Approaches are only possible while the trade window is open.</p>}
            <select value={club.id} onChange={(e) => setClubId(e.target.value)} className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white">
              {others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950">
              {players.map(({ p, hint }) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 border-b border-slate-800/60 px-2.5 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-100">
                      {p.name} <span className="font-normal text-slate-500">{formatRole(p.role)} · {p.age}y · OVR {getPlayerOverall(p)}</span>
                      {p.availableForTrade && <span className="ml-1 rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">LISTED</span>}
                    </div>
                    {hint && (
                      <div className="text-[10px] text-slate-500">
                        Tempted by you: {hint.diff >= 8 ? 'very' : hint.diff >= 3 ? 'somewhat' : 'unlikely'}{hint.reasons.length ? ` — ${hint.reasons.join(', ')}` : ''}
                      </div>
                    )}
                  </div>
                  <button disabled={!windowOpen} onClick={() => approachPlayer(p.id, 'TRADE')} className="min-h-11 lg:min-h-0 rounded bg-emerald-500/20 px-2 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40">
                    <Handshake className="mr-1 inline h-3 w-3" /> Ask to join
                  </button>
                  <button disabled={!windowOpen} onClick={() => approachPlayer(p.id, 'RELEASE')} className="min-h-11 lg:min-h-0 rounded bg-violet-500/20 px-2 py-1 text-[11px] font-bold text-violet-300 hover:bg-violet-500/30 disabled:opacity-40">
                    <UserMinus className="mr-1 inline h-3 w-3" /> Ask for release
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {history.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Recent Moves &amp; Approaches</h3>
          <div className="space-y-2 text-xs">
            {history.map((r) => (
              <div key={r.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                <div className="flex justify-between font-bold">
                  <span className="truncate">{headline(r)}</span>
                  <span className={statusColour[r.status]}>{r.status}</span>
                </div>
                {r.resolution && <div className="mt-1 text-slate-400">{r.resolution}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
