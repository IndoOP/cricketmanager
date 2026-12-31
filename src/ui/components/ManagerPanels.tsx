import {leadership,talk} from '../../engine/director'
import {scoutSummary} from '../../engine/scoutingEngine'
import {hireAlumnus,phases,progress} from '../../engine/pathways'
import { useState } from 'react';
import { Activity, ArrowUpRight, ChartNoAxesCombined, Landmark, Users } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import type { GameState, Team, Player, PlayerRole } from '../../engine/types';
import { formatRole, isBowlerOption } from '../../engine/playerUtils';
import { getKnownRatings } from '../../engine/scoutingEngine';
import { identity, lengthLabels } from '../../engine/individuality';
import { capacity, hire, invest, prices, replacement } from '../../engine/career';
import { needs, deficit } from '../../engine/club';

export function manage(fn: (s: GameState, t: Team) => void) {
  useGameStore.setState((state) => {
    const s = state.game;
    if (s) fn(s, s.teams[s.userTeamId]);
  });
}
export function Office({ s }: { s: GameState }) {
  const t = s.teams[s.userTeamId],
    p = t.policy ?? {},
    year = s.clock.seasonNumber;
  const [tab, pick] = useState('Ground');
  const [coach, select] = useState(t.staff[0]?.id);
  const st = t.staff.find((x) => x.id === coach) ?? t.staff[0];
  const candidate = st && replacement(st, year);
  const funds = t.finances.clubBalanceCr;
  const buy = (key: keyof typeof prices, label: string, done: boolean) => (
    <button disabled={done || funds < prices[key]} onClick={() => manage((g) => invest(g, key))}>
      {label} · {done ? 'Funded' : '₹' + prices[key] + ' Cr'}
    </button>
  );
  return (
    <section className="ops">
      <h2>
        <Landmark />
        Franchise office <em>₹{funds.toFixed(2)} Cr</em>
      </h2>
      <div className="ops-tabs">
        {['Ground', 'Staff', 'Academy', 'Board'].map((x) => (
          <button key={x} aria-pressed={x === tab} onClick={() => pick(x)}>
            {x}
          </button>
        ))}
      </div>
      {tab === 'Ground' && (
        <>
          <div className="ops-grid">
            <div>
              Capacity<b>{capacity(t).toLocaleString()}</b>
            </div>
            <div>
              Last home crowd<b>{p.attendance?.toLocaleString() ?? '—'}</b>
            </div>
            <div>
              Fan mood<b>{t.board.fanMood}%</b>
            </div>
          </div>
          <label>
            Home pitch preparation
            <select
              value={p.pitch ?? 'Neutral'}
              onChange={(e) =>
                manage((_, team) => {
                  (team.policy ??= {}).pitch = e.target.value as typeof p.pitch;
                })
              }
            >
              {['Neutral', 'Green', 'Dry', 'Flat'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <p>Grass assists the seamers. A dry surface wears faster, while a flat strip offers more even bounce.</p>
          {buy('capacity', 'Add 5,000 seats', (p.capacity ?? 0) >= 20000)}
          <p>
            Extra seating costs ₹0.5 Cr per expansion each season. Gate receipts are credited after each home
            match.
          </p>
        </>
      )}
      {tab === 'Staff' && (
        <>
          <label>
            Coaching philosophy
            <select
              value={p.focus ?? 'Balanced'}
              onChange={(e) =>
                manage((_, team) => {
                  (team.policy ??= {}).focus = e.target.value as typeof p.focus;
                })
              }
            >
              {['Balanced', 'Youth', 'Execution', 'Recovery'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <p>
            {
              {
                Balanced: 'Standard training and recovery.',
                Youth: '25% more development for players aged 23 and under.',
                Execution: 'Improves delivery accuracy on match day.',
                Recovery: 'Reduces fatigue daily at the cost of 8% development.',
              }[p.focus ?? 'Balanced']
            }
          </p>
          {st && (
            <>
              <label>
                Replace specialist
                <select value={st.id} onChange={(e) => select(e.target.value)}>
                  {t.staff.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.role.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ops-grid">
                <div>
                  Current · {st.rating}
                  <b>{st.name}</b>₹{st.salaryCr} Cr / year
                </div>
                <div>
                  Candidate · {candidate.rating}
                  <b>{candidate.name}</b>₹{candidate.salaryCr} Cr / year
                </div>
              </div>
              <button
                disabled={funds < 2 || st.rating >= 96 || st.lastUpgradedSeason === year}
                onClick={() => manage((g) => hire(g, st.id))}
              >
                Hire replacement · ₹2 Cr
              </button>
            </>
          )}
          <h3>Retired players available for staff roles</h3>
          <p>Appointments cost ₹2 Cr and replace the coach in that role or the lowest-rated scout on the same salary.</p>
          {s.alumni?.filter(x=>!x.hiredBy&&year-x.season<=3).map(x=>
            <button key={x.id} disabled={funds<2} onClick={()=>manage(g=>hireAlumnus(g,x.id))}>
            Hire {s.players[x.id]?.name} · {x.job.replaceAll('_',' ')} · {x.rating}</button>)}
          {buy('medical', 'Sports medicine specialist', !!p.medical)}
          <p>Faster rehab · ₹1 Cr annual salary.</p>
        </>
      )}
      {tab === 'Academy' && (
        <>
          <p>
            Level {t.facilities.academy} academy · fund this season’s intake to raise graduate potential by three
            points.
          </p>
          {buy('academy', 'Fund youth intake', p.academy === year)}
          {Object.values(s.players)
            .filter((x) => x.development?.origin?.includes(t.shortName + ' academy'))
            .slice(-6)
            .map((x) => (
              <button key={x.id} onClick={() => useGameStore.getState().setSelectedPlayerId(x.id)}>
                {x.name} · {formatRole(x.role)} ↗
              </button>
            ))}
        </>
      )}
      {tab === 'Board' && (
        <>
          <p>
            Confidence {t.board.confidence.toFixed(0)}% · {t.board.target.replaceAll('_', ' ')} ·{' '}
            {s.standings.find((x) => x.teamId === t.id)?.won ?? 0} league wins
          </p>
          {p.meeting === year ? (
            <p>Board commitment · {p.targetWins} league wins. Confidence +8 if met, −10 otherwise.</p>
          ) : (
            <button
              onClick={() =>
                manage((g, team) => {
                  const policy = (team.policy ??= {});
                  policy.meeting = g.clock.seasonNumber;
                  policy.targetWins = 8;
                })
              }
              disabled={s.clock.day >= 65}
            >
              Promise eight league wins · +8 / −10 confidence
            </button>
          )}
          <h3>Sponsor negotiations</h3>
          {p.sponsor ? (
            <p>Signed · {p.sponsor}</p>
          ) : (
            <div className="ops-actions">
              {(['Guaranteed', 'Performance'] as const).map((x) => (
                <button
                  key={x}
                  disabled={s.clock.day >= 45}
                  onClick={() =>
                    manage((_, team) => {
                      (team.policy ??= {}).sponsor = x;
                    })
                  }
                >
                  {x === 'Guaranteed' ? 'Guaranteed +₹4 Cr' : 'Eight wins +₹10 Cr, else −₹2 Cr'}
                </button>
              ))}
            </div>
          )}
          <p>Sign by day 44. Additional income settles at season end.</p>
          {buy('shop', 'Launch replica kits', p.shop === year)}
          <p>Projected merchandise revenue ₹{(t.board.fanMood * 0.1).toFixed(1)} Cr at current fan mood.</p>
        </>
      )}
    </section>
  );
}

function polar(i: number, n: number, r: number) {
  const a = (i * Math.PI * 2) / n;
  return [100 + r * Math.sin(a), 100 - r * Math.cos(a)];
}
export function Compare({ s }: { s: GameState }) {
  const [a, setA] = useState(''),
    [b, setB] = useState('');
  const list = Object.values(s.players)
    .filter((x) => !x.isRetired)
    .sort((p, q) => p.name.localeCompare(q.name));
  const t = s.teams[s.userTeamId];
  const pair = [s.players[a || t.squadIds[0]] ?? list[0], s.players[b || t.squadIds[1]] ?? list[1]];
  const axes = ['Bat', 'Bowl', 'Potential', 'Form', 'OVR'];
  const vectors = pair.map((p) => {
    const k = getKnownRatings(s, p.id);
    return [(k.batMin + k.batMax) / 2, (k.bowlMin + k.bowlMax) / 2, (k.potMin + k.potMax) / 2, p.form, k.ovrMid];
  });
  const pts = (v: number[]) => v.map((x, i) => polar(i, 5, x * 0.69).join(',')).join(' ');
  return (
    <details className="ops">
      <summary>
        <ChartNoAxesCombined />
        Compare players
      </summary>
      <div className="ops-split">
        {pair.map((p, i) => (
          <label key={i} style={{ color: i ? '#ff819a' : '#64e7dc' }}>
            Player {i + 1}
            <select value={p.id} onChange={(e) => (i ? setB : setA)(e.target.value)}>
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <svg viewBox="0 0 200 200" className="ops-chart" aria-label="Rating comparison">
        {[25, 50, 75, 100].map((v) => (
          <polygon key={v} points={pts(Array(5).fill(v))} stroke="#374961" fill="none" />
        ))}
        {vectors.map((v, i) => (
          <polygon
            key={i}
            points={pts(v)}
            stroke={i ? '#ff819a' : '#64e7dc'}
            strokeWidth="2"
            fill={i ? '#ff819a30' : '#64e7dc30'}
          />
        ))}
        {axes.map((x, i) => {
          const [cx, cy] = polar(i, 5, 82);
          return (
            <text key={x} x={cx} y={cy} textAnchor="middle" fontSize="9" fill="#dee8ff">
              {x}
            </text>
          );
        })}
      </svg>
      <p>Scouting estimates use the midpoint of each known range.</p>
      {axes.map((x, i) => (
        <div className="ops-line" key={x}>
          <strong>{vectors[0][i].toFixed(0)}</strong>
          {x}
          <span>{vectors[1][i].toFixed(0)}</span>
        </div>
      ))}
    </details>
  );
}
export function Recruitment({ s }: { s: GameState }) {
  const t = s.teams[s.userTeamId],
    a = t.squadIds.map((id) => s.players[id]);
  const pool = Object.values(s.players).filter(
    (x) =>
      !x.contract.teamId &&
      !x.isRetired &&
      x.basePriceCr <= t.finances.purseRemainingCr &&
      (!x.isOverseas || a.filter((q) => q.isOverseas).length < 8),
  );
  const scores = pool
    .map((p) => {
      const k = getKnownRatings(s, p.id);
      return {
        p,
        k,
        score: k.ovrMid * 0.7 + k.potMin * 0.3 - p.basePriceCr * 2 + 12 * (deficit(a) - deficit([...a, p])),
      };
    })
    .sort((x, y) => y.score - x.score);
  return (
    <details className="ops">
      <summary>
        <Users />
        Depth and recruitment
      </summary>
      <div className="ops-grid">
        {Object.entries(needs(a)).map(([k, v]) => (
          <div key={k}>
            {k}
            <b>{v ? 'Need ' + v : 'Covered'}</b>
          </div>
        ))}
      </div>
      <details>
        <summary>Role depth chart</summary>
        {Array.from(new Set(a.map((x) => x.role))).map((role) => (
          <div className="ops-data" key={role}>
            <b>{formatRole(role)}</b>
            <p>
              {a
                .filter((x) => x.role === role)
                .sort((x, y) => getKnownRatings(s, y.id).ovrMid - getKnownRatings(s, x.id).ovrMid)
                .map(
                  (x) =>
                    x.name + ' ' + getKnownRatings(s, x.id).displayOvr + (x.injury || x.absence ? ' (out)' : ''),
                )
                .join(' · ')}
            </p>
          </div>
        ))}
      </details>
      <h3>Recommended free agents</h3>
      {scores.slice(0, 5).map(({ p, k }) => (
        <button key={p.id} onClick={() => useGameStore.getState().setSelectedPlayerId(p.id)}>
          {p.name} · {formatRole(p.role)} · {k.displayOvr} · ₹{p.basePriceCr} Cr <ArrowUpRight size={14} />
        </button>
      ))}
      <h3>Season production per crore</h3>
      {a
        .slice()
        .sort((x, y) => eff(y) - eff(x))
        .map((p) => (
          <div key={p.id} className="ops-line">
            {p.name}
            <span>₹{p.contract.salaryCr} Cr</span>
            <strong>{p.seasonStats.matches ? eff(p).toFixed(1) + ' MVP/Cr' : 'Yet to play'}</strong>
          </div>
        ))}
    </details>
  );
}
function eff(p: Player) {
  return p.seasonStats.mvpPoints / Math.max(0.1, p.contract.salaryCr);
}
export function Dossier({ s, p }: { s: GameState; p: Player }) {
  const d = p.development,
    k = getKnownRatings(s, p.id),
    own = p.contract.teamId === s.userTeamId;
  const style = identity(p),
    reveal = own || k.knowledge >= 80;
  const roles: PlayerRole[] = ['OPENER', 'TOP_ORDER', 'MIDDLE_ORDER', 'FINISHER'];
  const zones = p.zones ?? [],
    counts = p.lengths ?? [];
  const stats = p.splits ?? {};
  const opponents = Object.entries(p.duels ?? {}).sort((a, b) => b[1][0] - a[1][0]);
  return (
    <details className="ops">
      <summary>
        <Activity />
        Player DNA and analytics
      </summary>
      <p>
        {style.approach} · {style.shot.replace('_', ' ').toLowerCase()} · {isBowlerOption(p) ? style.bowl + ' · ' : ''}
        {formatRole(d?.preferred ?? p.role)}
      </p>
      <div className="ops-grid">
        <div>
          Potential
          <b>
            {k.potMin}–{k.potMax}
          </b>
        </div>
        <div>
          Confidence<b>{Math.round((p.form + p.morale) / 2)}</b>
        </div>
        <div>
          Pressure<b>{p.mental.bigMatch}</b>
        </div>
      </div>
      {reveal ? (
        <p>
          {style.personality} · Professionalism {p.hidden.professionalism} · Development{' '}
          {p.hidden.developmentRate >= 75 ? 'Rapid' : p.hidden.developmentRate >= 50 ? 'Steady' : 'Gradual'} ·
          Potential change {d?.change ?? 0} · Loyalty {d?.loyalty ?? '—'} · Favourite{' '}
          {s.teams[d?.favourite ?? '']?.shortName ?? '—'}
        </p>
      ) : (
        <p>Reach 80% scouting knowledge to reveal personality, professionalism and development rate.</p>
      )}
      {p.pathway?.domesticTeam&&<p>Domestic team · {p.pathway.domesticTeam} {reveal&&' / '+p.pathway.curve+' development'}</p>}
      {own&&isBowlerOption(p)&&<label>Bowling retraining · {Math.round(100*progress(p.pathway?.bowlingWeeks,p.pathway?.bowlingGames))}%
        <select value={p.pathway?.bowlingGoal??''} onChange={e=>manage(g=>{
          const path=g.players[p.id].pathway??={}
          path.bowlingGoal=phases.find(x=>x===e.target.value)
          path.bowlingGames=path.bowlingWeeks=0
        })}><option value="">No active assignment</option>{phases.map(x=><option key={x} disabled={p.pathway?.trained?.[x]}>{x}</option>)}</select>
        {p.pathway?.bowlingGoal&&<span>Practice {(p.pathway.bowlingWeeks??0).toFixed(1)}/6 · Bowl six legal balls in this phase in three matches ({Math.min(3,p.pathway.bowlingGames??0)}/3).</span>}
      </label>}
      {d?.origin && <p>{d.origin}</p>}
      {d?.event && <strong>{d.event}</strong>}
      {d?.call && <p>First international call-up · S{d.call}</p>}
      {own && roles.includes(p.role) && (
        <label>
          Retrain batting role · {(d?.weeks??0).toFixed(1)}/6 practice units · {Math.min(3,p.pathway?.battingGames??0)}/3 appearances in role
          <select
            value={d?.goal ?? ''}
            onChange={(e) =>
              manage((g) => {
                const plan = (g.players[p.id].development ??= {});
                plan.goal = (e.target.value || undefined) as PlayerRole | undefined;
                plan.weeks = 0;
                (g.players[p.id].pathway??={}).battingGames=0;
              })
            }
          >
            <option value="">Keep current role</option>
            {roles
              .filter((x) => x !== p.role)
              .map((x) => (
                <option key={x} value={x}>
                  {formatRole(x)}
                </option>
              ))}
          </select>
        </label>
      )}
      {own && p.age >= 33 && !d?.stayed && (
        <button
          disabled={d?.talks === s.clock.seasonNumber}
          onClick={() =>
            manage((g) => {
              (g.players[p.id].development ??= {}).talks = g.clock.seasonNumber;
            })
          }
        >
          {d?.talks === s.clock.seasonNumber
            ? 'Stay request made'
            : 'Ask to postpone retirement · needs 50 morale'}
        </button>
      )}
      {!own&&<p>{scoutSummary(s,p)}</p>}
      {own&&<>
        <h3>Dressing room · captaincy {leadership(p)}/100</h3>
        <p>Morale {p.morale} · happiness {p.happiness} · team cohesion {s.teams[s.userTeamId].dressingRoomCohesion}</p>
        {p.room?.club===s.userTeamId&&<>
          <p>Playing time {p.room.opportunity} · role satisfaction {p.room.role} · trust {p.room.trust}</p>
          {p.room.concern&&<strong>{p.room.concern}</strong>}
          <button disabled={s.clock.seasonNumber*1000+s.clock.day-(p.room.lastTalk??-1000)<14} onClick={()=>manage(g=>talk(g,g.players[p.id]))}>Discuss selection · once per fortnight</button>
        </>}
        {!!p.seasonHistory?.length&&<p>Overall trend · {p.seasonHistory.map(y=>'S'+y.seasonNumber+' '+y.ovrAtEnd).join(' / ')}</p>}
      </>}
      <h3>Career tracking</h3>
      {!!p.rotation?.balls&&<p>Strike rotation · {(100*p.rotation.turned/p.rotation.balls).toFixed(1)}% singles or threes on {p.rotation.balls} legal non-boundary balls.</p>}
      <div className="ops-grid">{['bat','bowl'].map(side=><div key={side}>
        <b>{side==='bat'?'Strike rate':'Economy'}</b>
        {['Powerplay','Middle','Death'].map(phase=>{
          const [n,r]=stats[side+' '+phase]??[0,0]
          const rate=n?r*(side==='bat'?100:6)/n:0
          return <div key={phase}><p>{phase} · {n?rate.toFixed(1):'—'} ({n} balls)</p>
          <div className="h-1.5 rounded bg-slate-700"><div className="h-full rounded bg-emerald-400" style={{width:Math.min(100,rate/(side==='bat'?2.5:.16))+'%'}}/></div></div>
        })}
      </div>)}</div>
      <h3>Matchup heatmap · runs per 100 balls</h3>
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
        {opponents.slice(0,12).map(([id,[balls,runs,outs]])=><div key={id} className={'rounded p-2 text-xs '+(balls<18?'bg-slate-800':runs/balls>1.5?'bg-emerald-900':'bg-rose-950')}>
          {s.players[id]?.name} · {balls?Math.round(100*runs/balls):'—'}<br/>{balls} balls · {outs} outs
        </div>)}
      </div><p>Grey cells have fewer than 18 balls. Green indicates a strike rate above 150.</p>
      <details><summary>Bowling matchups</summary>
        {Object.values(s.players).filter(q=>q.duels?.[p.id]).sort((a,b)=>b.duels![p.id][0]-a.duels![p.id][0]).map(q=>{
          const [balls,runs,outs]=q.duels![p.id]
          return <p key={q.id}>{q.name} · {runs} runs off {balls} · {outs} wickets {balls<18?'· small sample':''}</p>
        })}
      </details>
      {!stats.bat && !stats.bowl && <p>Ball data will appear after a match.</p>}
      {Object.entries(stats).map(([key, [balls, runs, wk, dots, bounds, xr, xw]]) => (
        <div key={key} className="ops-data">
          <b>
            {key.includes(':')
              ? (key.startsWith('bowled') ? 'Bowl · ' : 'Bat · ') + s.venues[key.split(':')[1]]?.name
              : key === 'pace' || key === 'spin'
                ? 'Vs ' + key
                : key}
          </b>
          <p>
            {runs} runs · {balls} balls · {wk} {key.startsWith('bowl') ? 'wickets' : 'outs'} ·{' '}
            {Math.round((100 * dots) / Math.max(1, balls))}% dots ·{' '}
            {Math.round((100 * bounds) / Math.max(1, balls))}% boundaries
          </p>
          <strong>
            {key.startsWith('bowl')?'Economy '+(6*runs/Math.max(1,balls)).toFixed(2)+' · '+(wk?(balls/wk).toFixed(1):'—')+' balls/wicket · '+(xr-runs).toFixed(1)+' runs prevented':'SR '+(100*runs/Math.max(1,balls)).toFixed(1)+' · '+(runs-xr).toFixed(1)+' runs above expected'}<br/>Expected {xr.toFixed(1)} runs · {xw.toFixed(2)} wickets {balls<30?'· small sample':''}
          </strong>
        </div>
      ))}
      <p>
        Expected figures use delivery probabilities before fielding and reviews. Run-outs are excluded from
        dismissal counts.
      </p>
      {zones.length > 0 && (
        <>
          <h3>Wagon wheel · runs by direction</h3>
          <svg className="ops-chart" viewBox="0 0 200 200">
            <circle cx="100" cy="100" r="95" fill="#123b39" stroke="#61c6aa" />
            <circle cx="100" cy="100" r="42" fill="none" stroke="#588b83" />
            <rect x="95" y="84" width="10" height="32" fill="#d1b78b" />
            {zones.map((v, i) => {
              const [x, y] = polar(i, 12, (70 * v) / Math.max(1, ...zones)),
                [tx, ty] = polar(i, 12, 83);
              return (
                <g key={i}>
                  <line x1="100" y1="100" x2={x} y2={y} stroke="#76ffcc" strokeWidth="4" />
                  <text x={tx} y={ty + 3} fill="white" textAnchor="middle" fontSize="10">
                    {v}
                  </text>
                </g>
              );
            })}
          </svg>
        </>
      )}
      {counts.length > 0 && (
        <>
          <h3>Pitch map · estimated length</h3>
          <div className="ops-pitch">
            {counts.map((v, i) => (
              <div
                key={i}
                style={{ background: 'rgba(255,66,99,' + (0.1 + (0.7 * v) / Math.max(...counts, 1)) + ')' }}
              >
                {lengthLabels[i]} · {v}
              </div>
            ))}
          </div>
        </>
      )}
      {opponents.length > 0 && (
        <>
          <h3>Head-to-head · runs / balls / outs</h3>
          {opponents.map(([id, v]) => (
            <div className="ops-line" key={id}>
              {s.players[id]?.name}
              <strong>
                {v[1]} / {v[0]} / {v[2]}
              </strong>
            </div>
          ))}
        </>
      )}
      {p.pairs && (
        <>
          <h3>Shared deliveries</h3>
          {Object.entries(p.pairs)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([id, n]) => (
              <div key={id} className="ops-line">
                {s.players[id]?.name}
                <strong>{n}</strong>
              </div>
            ))}
        </>
      )}
    </details>
  );
}
