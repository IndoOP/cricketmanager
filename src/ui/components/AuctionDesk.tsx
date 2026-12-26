import { useState } from 'react';
import { Gavel, ClipboardList, History } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import type { GameState, Player } from '../../engine/types';
import { manage } from './ManagerPanels';
import { deficit, needs } from '../../engine/club';
import { formatRole, recomputePurse } from '../../engine/playerUtils';
import { computePoolStats, fastForwardAuction, intrinsicValue } from '../../engine/auctionEngine';
import { SeededRNG } from '../../engine/rng';

type Report = NonNullable<GameState['marketHistory']>[number];
function Results({ s, r }: { s: GameState; r: Report }) {
  const signings = r.sales.slice().sort((a, b) => a[2] - a[3] - (b[2] - b[3]));
  return (
    <>
      <h3>Projected XI strength</h3>
      <div className="ops-grid">
        {r.power.map(([id, score], i) => (
          <div key={id}>
            #{i + 1} · {s.teams[id]?.shortName}
            <b>{score}</b>
          </div>
        ))}
      </div>
      <h3>Sale price vs pre-auction value</h3>
      <div className="ops-scroll">
        {signings.map(([pid, tid, price, value]) => (
          <div className="ops-line" key={pid}>
            <button onClick={() => useGameStore.getState().setSelectedPlayerId(pid)}>
              {s.players[pid]?.name} · {s.teams[tid]?.shortName}
            </button>
            <span>₹{price} Cr</span>
            <strong className={price > value ? 'premium' : ''}>
              {price < value * 0.8 ? 'Steal' : price > value * 1.2 ? 'Premium' : 'Fair'} · ₹{value}
            </strong>
          </div>
        ))}
      </div>
    </>
  );
}
export function MarketHistory({ s }: { s: GameState }) {
  const history = s.marketHistory ?? [],
    [year, pick] = useState(0);
  const r = history.find((x) => x.year === year) ?? history.at(-1);
  if (!r) return null;
  return (
    <details className="ops">
      <summary>
        <History />
        Auction history and rankings
      </summary>
      <select aria-label="Auction season" value={r.year} onChange={(e) => pick(+e.target.value)}>
        {history.map((x) => (
          <option key={x.year} value={x.year}>
            Season {x.year} · {x.type}
          </option>
        ))}
      </select>
      <Results s={s} r={r} />
    </details>
  );
}
function Limit({ s, p }: { s: GameState; p: Player }) {
  const team = s.teams[s.userTeamId],
    limit = team.bidLimits?.[p.id];
  const [fee, set] = useState(String(limit ?? p.basePriceCr));
  return (
    <div className="limit-row">
      <span>
        {p.name} <small>{limit ? 'Cap ₹' + limit + ' Cr' : formatRole(p.role)}</small>
      </span>
      <input
        type="number"
        min={p.basePriceCr}
        step=".1"
        aria-label={'Max bid for ' + p.name}
        value={fee}
        onChange={(e) => set(e.target.value)}
      />
      <button
        disabled={(s.auction.currentPlayerId === p.id && s.auction.highestBidderTeamId === team.id && +fee < s.auction.currentBidCr) || !Number.isFinite(+fee) || +fee < p.basePriceCr || +fee > team.finances.salaryCapCr}
        onClick={() =>
          manage((g, t) => {
            (t.bidLimits ??= {})[p.id] = Number((+fee).toFixed(2));
            if (!g.shortlistIds.includes(p.id)) g.shortlistIds.push(p.id);
          })
        }
      >
        Set cap
      </button>
      {limit != null && (
        <button
          aria-label="Clear cap"
          onClick={() =>
            manage((_, t) => {
              delete t.bidLimits?.[p.id];
            })
          }
        >
          ×
        </button>
      )}
    </div>
  );
}
export function AuctionDesk({ s }: { s: GameState }) {
  const t = s.teams[s.userTeamId],
    a = s.auction;
  const [query, search] = useState(''),
    [mock, show] = useState<Report>();
  const [chosen, choose] = useState('');
  const live = a.phase !== 'RETENTION';
  const p = s.players[a.currentPlayerId ?? ''];
  const squad = t.squadIds.map((id) => s.players[id]);
  const reader = Object.entries(needs(squad))
    .filter(([, v]) => v)
    .map(([k, v]) => v + ' ' + k)
    .join(' · ');
  const rules = s.rules ?? { seconds: 10, marquee: -1 };
  if (live && p) {
    const extra = deficit(squad) > deficit([...squad, p]);
    const estimate = intrinsicValue(p, a.poolStats ?? computePoolStats(Object.values(s.players)));
    const max = Math.min(
      t.finances.purseRemainingCr - Math.max(0, 17 - squad.length) * 0.3,
      estimate * (extra ? 1.25 : 1),
      t.bidLimits?.[p.id] ?? Infinity,
    );
    const leader = s.teams[a.highestBidderTeamId ?? ''];
    return (
      <section className="ops auction-call">
        <h2>
          <Gavel />
          Auctioneer{' '}
          <em>
            {a.phase === 'ACCELERATED'
              ? 'Accelerated'
              : a.marqueeIds?.includes(p.id)
                ? 'Marquee'
                : p.auctionSet.replaceAll('_', ' ')}
          </em>
        </h2>
        <div
          aria-live="polite"
          className="call-line"
          key={p.id + '-' + a.bidHistory.length + '-' + (a.timerSeconds <= 4)}
        >
          {leader
            ? leader.shortName +
              ' at ₹' +
              a.currentBidCr +
              ' Cr · ' +
              (a.timerSeconds <= 2 ? 'Final call' : a.timerSeconds <= 4 ? 'Going once' : 'Any advance?')
            : p.name + ' · Opening at ₹' + p.basePriceCr + ' Cr'}
        </div>
        <p>
          Assistant · {extra ? 'Fills a gap' : 'Depth option'} ·{' '}
          {max < p.basePriceCr || max < a.currentBidCr ? 'Pass' : 'Stop at ₹' + max.toFixed(2) + ' Cr'}
        </p>
        {t.bidLimits?.[p.id] != null && <p className="text-emerald-300">Target · Hard cap ₹{t.bidLimits[p.id].toFixed(2)} Cr</p>}
        <details>
          <summary>Bid limit and squad needs</summary>
          <p>{reader || 'All roles covered'}</p>
          <Limit key={p.id} s={s} p={p} />
          {leader && <p>Leading bidder · {leader.aiStrategy.replaceAll('_', ' ')}</p>}
        </details>
      </section>
    );
  }
  const pool = Object.values(s.players)
    .filter(
      (x) =>
        !x.isRetired &&
        (!x.contract.teamId || !a.retainedByTeam[x.contract.teamId]?.includes(x.id)) &&
        x.name.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((x, y) => x.name.localeCompare(y.name));
  const target = pool.find((x) => x.id === chosen) ?? pool[0];
  return (
    <section className="ops">
      <h2>
        <ClipboardList />
        Auction preview <em>{a.type}</em>
      </h2>
      <p>Confirm retentions to see the final player pool, staff advice and target planner.</p>
      <details>
        <summary>League rules and mock draft</summary>
        <div className="ops-split">
          {a.type === 'MEGA' && (
            <label>
              Cap per club · Cr
              <select
                value={t.finances.salaryCapCr}
                onChange={(e) => {
                  show(undefined);
                  manage((g) => {
                    for (const team of Object.values(g.teams)) {
                      team.finances.salaryCapCr = +e.target.value;
                      recomputePurse(team);
                    }
                  });
                }}
              >
                {[100, 120, 140, 160].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Opening timer
            <select
              value={rules.seconds}
              onChange={(e) => {
                show(undefined);
                manage((g) => {
                  g.rules = { ...rules, seconds: +e.target.value };
                });
              }}
            >
              {[8, 10, 16, 24].map((n) => (
                <option key={n} value={n}>
                  {n} counts
                </option>
              ))}
            </select>
          </label>
          <label>
            Marquee group
            <select
              value={s.rules?.marquee ?? -1}
              onChange={(e) => {
                show(undefined);
                manage((g) => {
                  g.rules = { ...rules, marquee: +e.target.value };
                });
              }}
            >
              <option value={-1}>Database</option>
              {[4, 8, 12, 16].map((n) => (
                <option key={n} value={n}>
                  Top {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          onClick={() => {
            const copy = structuredClone(s);
            fastForwardAuction(copy, new SeededRNG(copy.rngState));
            show(copy.marketHistory?.at(-1));
          }}
        >
          Run mock auction
        </button>
        {mock && (
          <>
            <p>Practice snapshot · repeat after changing your plan.</p>
            <Results s={s} r={mock} />
          </>
        )}
      </details>
      <details>
        <summary>Shortlist and maximum bids · {s.shortlistIds.length}</summary>
        <input placeholder="Search players" value={query} onChange={(e) => search(e.target.value)} />
        <select aria-label="Auction target" value={target?.id ?? ''} onChange={(e) => choose(e.target.value)}>
          {pool.map((x) => (
            <option value={x.id} key={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        {target && <Limit s={s} p={target} key={target.id} />}
        {s.shortlistIds
          .filter((id) => s.players[id] && id !== target?.id)
          .map((id) => (
            <Limit key={id} s={s} p={s.players[id]} />
          ))}
        <p>
          Caps block additional bids and matching rights. Shortlists persist, limits reset at the next auction.
        </p>
      </details>
    </section>
  );
}
