import { shouldRecommendRest } from '../../engine/trainingEngine';
import { useState } from 'react';
import { useGameStore } from '../../state/gameStore';
import { demand, negotiate, needs, derby } from '../../engine/club';
import { autoPickPlayingXI } from '../../data/dbLoader';
import { getPlayerOverall, isBowlerOption } from '../../engine/playerUtils';
import type { GameState, Player } from '../../engine/types';

function change(fn: (s: GameState) => void) {
  useGameStore.setState((state) => {
    if (state.game) fn(state.game);
  });
}
const box = 'space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-200';
const input = 'max-w-full rounded border border-slate-600 bg-slate-950 p-2';
const button = 'rounded bg-teal-300 px-3 py-2 font-bold text-slate-950 hover:bg-teal-200';
function Offer({ p }: { p: Player }) {
  const ask = demand(p);
  const [fee, setFee] = useState(ask.salary),
    [term, setTerm] = useState(ask.years),
    [result, show] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-700 pt-2">
      <span className="grow">
        {p.name} · asks ₹{ask.salary} Cr × {ask.years}y
      </span>
      {!p.talk?.closed && (
        <>
          <input
            className={input + ' w-24'}
            type="number"
            aria-label="Salary in crore"
            min=".2"
            step=".05"
            value={fee}
            onChange={(e) => setFee(+e.target.value)}
          />
          <select
            className={input}
            aria-label="Contract years"
            value={term}
            onChange={(e) => setTerm(+e.target.value)}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}y
              </option>
            ))}
          </select>
          <button
            className={button}
            onClick={() => {
              let reply = '';
              change((s) => {
                reply = negotiate(s, s.players[p.id], fee, term);
              });
              show(reply);
            }}
          >
            Offer
          </button>
        </>
      )}
      <span className="text-amber-300">
        {result || p.talk?.status}{' '}
        {p.talk?.status === 'Counter' && '₹' + p.talk.target + ' Cr × ' + p.talk.years + 'y'}
      </span>
    </div>
  );
}
function analysis(p: Player) {
  const pace=p.splits?.pace,spin=p.splits?.spin
  if(pace&&spin&&pace[0]>=24&&spin[0]>=24){
    const rate=(line:number[])=>Math.round(line[1]*100/line[0])
    const a=rate(pace),b=rate(spin)
    return 'SR '+a+' vs pace · '+b+' vs spin · '+(Math.abs(a-b)<10?'Similar returns':a<b?'Use pace':'Use spin')
  }
  const pairs: [string, number][] = isBowlerOption(p)
    ? [
        ['accuracy', p.bowling.accuracy],
        ['variations', p.bowling.variations],
        ['death bowling', p.bowling.deathSkill],
      ]
    : [
        ['pace', p.batting.vsPace],
        ['spin', p.batting.vsSpin],
        ['power', p.batting.power],
      ];
  pairs.sort((a, b) => b[1] - a[1]);
  return 'Strongest · ' + pairs[0].join(' ') + ' / Target · ' + pairs[2].join(' ');
}
export function ClubPanel({
  view,
  opponent,
  mode,
}: {
  view: 'desk' | 'squad' | 'contracts' | 'match';
  opponent?: string;
  mode?: 'BAT_FIRST' | 'BOWL_FIRST';
}) {
  const s = useGameStore((x) => x.game)!;
  const [id, select] = useState('');
  const t = s.teams[s.userTeamId],
    a = t.squadIds.map((id) => s.players[id]).filter(Boolean),
    f = t.finances;
  if (view === 'contracts')
    return (
      <section className={box}>
        <b>
          Salary cap ₹{f.salaryCapCr} Cr · Wages {f.playerWagesCr.toFixed(2)} · Trade adjustment{' '}
          {f.purseAdjustmentCr ?? 0} · Available {f.purseRemainingCr.toFixed(2)}
        </b>
        {s.auction.type === 'MINI' && (
          <>
            <p>
              Expired contracts need a signed offer before retention. Three unsuccessful offers or a lowball can
              end talks.
            </p>
            {a
              .filter((p) => !p.contract.yearsRemaining || p.talk)
              .map((p) => (
                <Offer key={p.id} p={p} />
              ))}
          </>
        )}
      </section>
    );
  if (view === 'match') {
    const opp = s.teams[opponent ?? ''];
    if (!opp) return null;
    const xi = autoPickPlayingXI(opp, s.players).playingXIIds.map((id) => s.players[id]);
    return (
      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>
            {derby(t.id, opp.id) && 'Derby · '}
            {opp.name} scouting report
          </b>
          {mode && (
            <button
              className={button}
              onClick={() => {
                const store = useGameStore.getState();
                store.setXiMode(mode);
                store.setActiveTab('SQUAD');
              }}
            >
              Edit {mode === 'BAT_FIRST' ? 'bat' : 'bowl'} first XI
            </button>
          )}
        </div>
        {mode && (
          <details open>
            <summary className="cursor-pointer">
              Confirm XI after toss · {mode === 'BAT_FIRST' ? 'Batting' : 'Bowling'} first
            </summary>
            <div className="mt-2 flex flex-wrap gap-2">
              {((mode === 'BAT_FIRST' ? t.batFirstXIIds : t.bowlFirstXIIds) ?? t.playingXIIds).map((id, i) => (
                <select
                  className={input}
                  aria-label={'XI slot ' + (i + 1)}
                  key={i}
                  value={id}
                  onChange={(e) =>
                    change((g) => {
                      const team = g.teams[t.id],
                        next = e.target.value;
                      const xi =
                        mode === 'BAT_FIRST'
                          ? (team.batFirstXIIds ??= [...team.playingXIIds])
                          : (team.bowlFirstXIIds ??= [...team.playingXIIds]);
                      const bench =
                        mode === 'BAT_FIRST'
                          ? (team.batFirstImpactIds ??= [...team.impactPlayerIds])
                          : (team.bowlFirstImpactIds ??= [...team.impactPlayerIds]);
                      const index = bench.indexOf(next);
                      if (index >= 0) bench.splice(index, 1);
                      xi[i] = next;
                      if (team.wicketkeeperId === id)
                        team.wicketkeeperId = xi.find((x) => g.players[x].role === 'WICKETKEEPER') ?? null;
                    })
                  }
                >
                  <option value={id}>
                    {i + 1}. {s.players[id]?.name}
                  </option>
                  {a
                    .filter(
                      (q) =>
                        !q.absence &&
                        !q.injury &&
                        !((mode === 'BAT_FIRST' ? t.batFirstXIIds : t.bowlFirstXIIds) ?? t.playingXIIds).includes(
                          q.id,
                        ),
                    )
                    .map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name} · {q.role}
                      </option>
                    ))}
                </select>
              ))}
            </div>
          </details>
        )}
        <details>
          <summary className="cursor-pointer text-teal-300">Likely XI and matchups</summary>
          {xi.map((p) => (
            <p key={p.id}>
              {p.name} · {analysis(p)}
            </p>
          ))}
        </details>
      </section>
    );
  }
  if (view === 'squad')
    return (
      <section className={box}>
        <b>Availability and workload</b>
        {a
          .filter((p) => p.series || p.absence || p.injury || p.riskDays || shouldRecommendRest(p))
          .map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 text-amber-300">
              {p.name} · {p.absence ?? (p.series ? 'International duty D' + p.series.join('–') : '')}{' '}
              {shouldRecommendRest(p) && <span>Fitness coach recommends rest due to injury risk. Available for selection.</span>}
              {!!p.riskDays && ' Recurrence risk ' + p.riskDays + 'd'}
              {p.injury && (
                <>
                  {p.injury.type} · {p.injury.daysRemaining}d
                  {(['REST', 'PHYSIO'] as const).map((plan) => (
                    <button
                      key={plan}
                      className={input}
                      onClick={() =>
                        change((g) => {
                          g.players[p.id].rehab = plan;
                        })
                      }
                    >
                      {p.rehab === plan ? '✓ ' : ''}
                      {plan}
                    </button>
                  ))}
                  {p.injury.daysRemaining <= 4 && (
                    <button
                      className={input}
                      onClick={() =>
                        change((g) => {
                          const q = g.players[p.id];
                          q.recurrence = q.injury!;
                          q.injury = null;
                          q.riskDays = 14;
                          q.rehab = undefined;
                        })
                      }
                    >
                      Rush return · high risk
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        <details>
          <summary className="cursor-pointer text-teal-300">Dressing room and death-over reserves</summary>
          <p>Leadership · {t.leaders?.map((id) => s.players[id]?.name).join(', ') || 'Pending first game'}</p>
          {a.map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 py-2"
            >
              <span>
                {p.name} · morale {p.morale} · friend {s.players[p.friendId ?? '']?.name ?? '—'}
              </span>
              {isBowlerOption(p) && (
                <label>
                  {p.load?.reduce((v, b) => v + b.balls, 0) ?? 0} balls / 5d · Reserve{' '}
                  <select
                    className={input}
                    value={t.reserve?.[p.id] ?? 0}
                    onChange={(e) =>
                      change((g) => {
                        (g.teams[t.id].reserve ??= {})[p.id] = +e.target.value;
                      })
                    }
                  >
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>{' '}
                  overs
                </label>
              )}
            </div>
          ))}
        </details>
      </section>
    );
  const p = s.players[id] ?? a[0] ?? Object.values(s.players)[0];
  const gaps = Object.entries(needs(a))
    .filter(([, n]) => n)
    .map(([k, n]) => n + ' ' + k);
  return (
    <section className={box}>
      <div className="flex flex-wrap justify-between gap-2">
        <b>Club desk · Fan mood {t.board.fanMood}%</b>
        <span>
          ₹{f.purseRemainingCr.toFixed(2)} Cr available · {f.salaryCapCr} cap
        </span>
      </div>
      <progress className="w-full accent-teal-400" value={t.board.fanMood} max={100} />
      <p>{gaps.length ? 'Recruitment needs · ' + gaps.join(', ') : 'All squad roles covered'}</p>
      <details>
        <summary className="cursor-pointer font-bold text-teal-300">
          News · {s.bulletins?.[0]?.title ?? 'Season briefing'}
        </summary>
        <div className="max-h-64 overflow-auto">
          {s.bulletins?.map((x, i) => (
            <p key={i} className="border-b border-slate-700 py-2">
              S{x.season} D{x.day} · <b>{x.title}</b> · {x.body}
            </p>
          ))}
        </div>
      </details>
      <details>
        <summary className="cursor-pointer font-bold text-teal-300">Career records and analyst reports</summary>
        <select
          className={input + ' my-3'}
          aria-label="Player career"
          value={p.id}
          onChange={(e) => select(e.target.value)}
        >
          {Object.values(s.players)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((q) => (
              <option key={q.id} value={q.id}>
                {q.name} · {s.teams[q.contract.teamId ?? '']?.shortName ?? (q.isRetired ? 'Retired' : 'Free')}
              </option>
            ))}
        </select>
        <p>
          {getPlayerOverall(p)} OVR · {analysis(p)} · Domestic reputation {p.hype ?? '—'}{' '}
          {p.domestic &&
            ' · S' +
              p.domestic.season +
              ' · ' +
              p.domestic.games +
              ' games, ' +
              p.domestic.runs +
              ' runs, ' +
              p.domestic.wickets +
              ' wickets'}
        </p>
        {p.seasonHistory?.map((h) => (
          <p key={h.seasonNumber}>
            S{h.seasonNumber} · {s.teams[h.teamId ?? '']?.shortName ?? '—'} · {h.matches} matches · {h.runs} runs ·
            SR {h.strikeRate} · {h.wickets} wkts · Econ {h.economy}
          </p>
        ))}
        <p>
          Current · {p.seasonStats.matches} matches · {p.seasonStats.runs} runs · {p.seasonStats.wickets} wickets
        </p>
      </details>
      <details>
        <summary className="cursor-pointer font-bold text-teal-300">Season archive</summary>
        {!s.archive?.length && 'Standings will appear after the final.'}
        {s.archive?.map((y) => (
          <details key={y.season}>
            <summary className="cursor-pointer">
              S{y.season} · Champions {s.teams[y.champion]?.name}
            </summary>
            {y.table.map((r) => (
              <p key={r.teamId}>
                {s.teams[r.teamId]?.shortName} · {r.won}W {r.lost}L · {r.points} pts · NRR {r.nrr.toFixed(3)} ·{' '}
                {r.runsFor} for / {r.runsAgainst} against
              </p>
            ))}
          </details>
        ))}
      </details>
    </section>
  );
}
