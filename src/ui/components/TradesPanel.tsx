import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Banknote, CheckCircle2, Layers, X } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { formatRole, getPlayerOverall } from '../../engine/playerUtils';
import { evaluateTradeFairness, suggestCashPriceCr } from '../../engine/tradeEngine';
import type { GameState, Player, TradeProposal } from '../../engine/types';

type Mode = 'PACKAGE' | 'BUY' | 'SELL';

const MODE_INFO: Record<Mode, { label: string; hint: string }> = {
  PACKAGE: { label: 'Swap / Multi-player', hint: 'Trade up to 5 players each way. Cash can top up either side.' },
  BUY: { label: 'Buy for cash', hint: 'Pay cash only — no players going back.' },
  SELL: { label: 'Sell for cash', hint: 'Send players out, receive cash only.' },
};

const money = (n: number) => `₹${Math.abs(n).toFixed(1)} Cr`;

function PlayerChecklist({
  title, ids, players, selected, onToggle, disabled,
}: {
  title: string; ids: string[]; players: Record<string, Player>; selected: string[];
  onToggle: (id: string) => void; disabled?: boolean;
}) {
  const sorted = [...ids].sort((a, b) => getPlayerOverall(players[b]) - getPlayerOverall(players[a]));
  return (
    <div className={disabled ? 'opacity-40 pointer-events-none' : ''}>
      <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
        <span>{title}</span>
        <span>{selected.length} selected</span>
      </div>
      <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950">
        {sorted.map((id) => {
          const p = players[id];
          if (!p) return null;
          const on = selected.includes(id);
          return (
            <label
              key={id}
              className={`flex min-h-11 lg:min-h-0 cursor-pointer items-center gap-2 border-b border-slate-800/60 px-2.5 py-1.5 text-xs ${on ? 'bg-emerald-500/10' : 'hover:bg-slate-900'}`}
            >
              <input type="checkbox" checked={on} onChange={() => onToggle(id)} className="accent-emerald-500" />
              <span className="flex-1 truncate text-slate-100">
                {p.name}
                {p.availableForTrade && <span className="ml-1 rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">LISTED</span>}
                {p.isOverseas && <span className="ml-1 text-[9px] text-sky-300">OS</span>}
              </span>
              <span className="text-slate-500">{formatRole(p.role)}</span>
              <span className="w-8 text-right font-bold text-slate-200">{getPlayerOverall(p)}</span>
              <span className="w-12 text-right text-slate-500">₹{p.contract.salaryCr.toFixed(1)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

const names = (game: GameState, ids: string[]) =>
  ids.map((id) => game.players[id]).filter(Boolean).map((p) => `${p.name} (${getPlayerOverall(p)})`).join(', ');

function dealLines(game: GameState, tr: TradeProposal, perspectiveTeamId: string): { give: string; get: string; cash: string } {
  const iAmFrom = tr.fromTeamId === perspectiveTeamId;
  const give = names(game, iAmFrom ? tr.offeredPlayerIds : tr.requestedPlayerIds);
  const get = names(game, iAmFrom ? tr.requestedPlayerIds : tr.offeredPlayerIds);
  const iPay = iAmFrom ? tr.cashAdjustmentCr : -tr.cashAdjustmentCr; // positive = I pay
  const cash = iPay === 0 ? '' : iPay > 0 ? `You pay ${money(iPay)}` : `You receive ${money(iPay)}`;
  return { give: give || '—', get: get || '—', cash };
}

export const TradesPanel: React.FC = () => {
  const { game, proposeTrade, respondToTradeOffer } = useGameStore();
  const [mode, setMode] = useState<Mode>('PACKAGE');
  const [partnerId, setPartnerId] = useState<string>('');
  const [mine, setMine] = useState<string[]>([]);
  const [theirs, setTheirs] = useState<string[]>([]);
  const [amount, setAmount] = useState<number>(0);
  const [direction, setDirection] = useState<'PAY' | 'RECEIVE'>('PAY');

  const otherTeams = game ? Object.values(game.teams).filter((t) => t.id !== game.userTeamId) : [];
  const partner = game?.teams[partnerId] ?? otherTeams[0];

  const signedCash = useMemo(() => {
    if (mode === 'BUY') return Math.abs(amount);
    if (mode === 'SELL') return -Math.abs(amount);
    return direction === 'PAY' ? Math.abs(amount) : -Math.abs(amount);
  }, [mode, amount, direction]);

  const evaluation = useMemo(() => {
    if (!game || !partner) return null;
    const offered = mode === 'BUY' ? [] : mine;
    const requested = mode === 'SELL' ? [] : theirs;
    if (offered.length === 0 && requested.length === 0) return null;
    try {
      return evaluateTradeFairness(game, game.userTeamId, partner.id, offered, requested, signedCash);
    } catch {
      return null;
    }
  }, [game, partner, mode, mine, theirs, signedCash]);

  if (!game || !partner) return null;
  const user = game.teams[game.userTeamId];
  const incoming = game.tradeProposals.filter((t) => t.toTeamId === game.userTeamId && t.status === 'PENDING');
  const log = game.tradeProposals.filter((t) => t.status !== 'PENDING').slice(0, 25);

  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : list.length >= 5 ? list : [...list, id]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setMine([]);
    setTheirs([]);
    setAmount(0);
    setDirection(m === 'SELL' ? 'RECEIVE' : 'PAY');
  };

  const suggest = () => {
    if (mode === 'BUY') setAmount(suggestCashPriceCr(game, theirs));
    else if (mode === 'SELL') {
      const v = suggestCashPriceCr(game, mine);
      setAmount(Math.round(v * 0.95 * 10) / 10);
    }
  };

  const canSubmit =
    game.tradeWindowOpen &&
    (mode === 'BUY' ? theirs.length > 0 && amount > 0 : mode === 'SELL' ? mine.length > 0 && amount > 0 : mine.length > 0 && theirs.length > 0);

  const submit = () => {
    const res = proposeTrade(partner.id, mode === 'BUY' ? [] : mine, mode === 'SELL' ? [] : theirs, signedCash);
    if (res.accepted) { setMine([]); setTheirs([]); setAmount(0); }
  };

  return (
    <div className="space-y-5">
      {/* Incoming offers */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
          Incoming Offers {incoming.length > 0 && <span className="ml-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] text-slate-950">{incoming.length}</span>}
        </h3>
        {incoming.length === 0 ? (
          <p className="text-xs text-slate-500">
            No offers right now. Rival franchises make new approaches every few days while the trade window is open —
            list a player as available (or fill a hole they need) to attract more.
          </p>
        ) : (
          <div className="space-y-2">
            {incoming.map((tr) => {
              const { give, get, cash } = dealLines(game, tr, game.userTeamId);
              return (
                <div key={tr.id} className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1 text-xs">
                      <div className="text-sm font-bold text-white">
                        {game.teams[tr.fromTeamId]?.name}
                        {tr.kind && <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-300">{tr.kind.replace('_', ' ')}</span>}
                      </div>
                      {tr.note && <div className="text-slate-400">{tr.note}</div>}
                      <div className="text-slate-300"><span className="text-rose-300">You give:</span> {give}</div>
                      <div className="text-slate-300"><span className="text-emerald-300">You get:</span> {get}</div>
                      {cash && <div className="font-semibold text-amber-300">{cash}</div>}
                      {tr.expiresDay !== undefined && <div className="text-[10px] text-slate-500">Expires day {tr.expiresDay}</div>}
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => respondToTradeOffer(tr.id, true)} className="min-h-11 lg:min-h-0 inline-flex items-center rounded border border-emerald-500/30 bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30">
                        <CheckCircle2 className="mr-1 h-3 w-3" /> Accept
                      </button>
                      <button onClick={() => respondToTradeOffer(tr.id, false)} className="min-h-11 lg:min-h-0 inline-flex items-center rounded border border-rose-500/30 bg-rose-500/20 px-3 py-1 text-xs font-bold text-rose-300 hover:bg-rose-500/30">
                        <X className="mr-1 h-3 w-3" /> Reject
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Composer */}
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">Propose a Deal</h3>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(MODE_INFO) as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => switchMode(m)}
                className={`min-h-11 lg:min-h-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${mode === m ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
              >
                {m === 'PACKAGE' ? <Layers className="h-3 w-3" /> : <Banknote className="h-3 w-3" />} {MODE_INFO[m].label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">{MODE_INFO[mode].hint}</p>
          {(game.offSeason || (game.auction.isActive && game.auction.phase === 'RETENTION')) && (
            <p className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200">
              Pre-auction trading: purse, overseas and squad-size limits are not checked now. Release players afterwards —
              they are enforced when you confirm retentions.
            </p>
          )}

          <div>
            <label className="mb-1 block text-xs text-slate-400">Partner Franchise</label>
            <select
              value={partner.id}
              onChange={(e) => { setPartnerId(e.target.value); setTheirs([]); }}
              className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white"
            >
              {otherTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (Purse ₹{t.finances.purseRemainingCr.toFixed(1)} Cr, {t.squadIds.length} players)
                </option>
              ))}
            </select>
          </div>

          <PlayerChecklist title={`Your players (${user.shortName})`} ids={user.squadIds} players={game.players} selected={mine} onToggle={(id) => toggle(mine, setMine, id)} disabled={mode === 'BUY'} />
          <PlayerChecklist title={`Their players (${partner.shortName})`} ids={partner.squadIds} players={game.players} selected={theirs} onToggle={(id) => toggle(theirs, setTheirs, id)} disabled={mode === 'SELL'} />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Cash (₹ Cr)</label>
              <input
                type="number" min={0} step={0.5} value={amount}
                onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))}
                className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Direction</label>
              <select
                value={mode === 'BUY' ? 'PAY' : mode === 'SELL' ? 'RECEIVE' : direction}
                disabled={mode !== 'PACKAGE'}
                onChange={(e) => setDirection(e.target.value as 'PAY' | 'RECEIVE')}
                className="min-h-11 lg:min-h-0 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm lg:text-xs text-white disabled:opacity-60"
              >
                <option value="PAY">I pay</option>
                <option value="RECEIVE">I receive</option>
              </select>
            </div>
          </div>
          {mode !== 'PACKAGE' && (
            <button onClick={suggest} className="text-xs font-semibold text-sky-300 hover:underline">
              Suggest a fair price
            </button>
          )}

          {evaluation && (
            <div className={`rounded-lg border px-3 py-2 text-xs ${evaluation.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-200'}`}>
              {evaluation.ok ? 'They would accept this deal.' : evaluation.reason}
            </div>
          )}

          <button
            disabled={!canSubmit}
            onClick={submit}
            className="min-h-11 lg:min-h-0 w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <ArrowLeftRight className="mr-1 inline h-3.5 w-3.5" />
            {game.tradeWindowOpen ? 'Submit Proposal' : 'Trade window closed'}
          </button>
        </div>

        {/* Log */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">Trade Log</h3>
          {log.length === 0 ? (
            <p className="text-xs text-slate-500">No completed or resolved trades yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {log.map((tr) => {
                const { give, get, cash } = dealLines(game, tr, tr.fromTeamId);
                return (
                  <div key={tr.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                    <div className="flex justify-between font-bold">
                      <span>{game.teams[tr.fromTeamId]?.shortName} ⇄ {game.teams[tr.toTeamId]?.shortName}{tr.kind ? ` · ${tr.kind.replace('_', ' ')}` : ''}</span>
                      <span className={tr.status === 'ACCEPTED' ? 'text-emerald-400' : tr.status === 'EXPIRED' ? 'text-slate-500' : 'text-rose-400'}>{tr.status}</span>
                    </div>
                    <div className="mt-1 text-slate-400">{game.teams[tr.fromTeamId]?.shortName} give: {give}</div>
                    <div className="text-slate-400">{game.teams[tr.fromTeamId]?.shortName} get: {get}</div>
                    {cash && <div className="text-slate-500">{cash.replace('You pay', `${game.teams[tr.fromTeamId]?.shortName} pay`).replace('You receive', `${game.teams[tr.fromTeamId]?.shortName} receive`)}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
