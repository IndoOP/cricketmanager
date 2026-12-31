import {ManagementReport} from '../components/CareerDesk'
import {Compare} from '../components/ManagerPanels'
import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3, Search } from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import { Player, PlayerRole, PlayerSeasonStats } from '../../engine/types';
import { createEmptySeasonStats, formatRole, getBattingRating, getBowlingRating, getPlayerOverall } from '../../engine/playerUtils';
import { getKnownRatings } from '../../engine/scoutingEngine';
import { PlayerRow } from '../components/PlayerRow';
import { ChipBar } from '../components/ChipBar';

type ScopeFilter = 'MY_TEAM' | 'LEAGUE_TEAMS' | 'SPECIFIC_TEAM' | 'UNSOLD' | 'ALL';
type StatCategory = 'BATTING' | 'BOWLING' | 'FIELDING';
type StatHorizon = 'CAREER' | 'CURRENT' | number;
type NatFilter = 'ALL' | 'INDIAN' | 'OVERSEAS';

function getPlayerStatsForHorizon(p: Player, horizon: StatHorizon): PlayerSeasonStats {
  if (horizon === 'CAREER') return p.careerStats;
  if (horizon === 'CURRENT') return p.seasonStats;
  const entry = p.seasonHistory?.find((sh) => sh.seasonNumber === horizon);
  if (!entry) return createEmptySeasonStats();
  if (entry.stats) return entry.stats;
  const base = createEmptySeasonStats();
  base.matches = entry.matches;
  base.runs = entry.runs;
  base.balls = entry.balls;
  base.wickets = entry.wickets;
  base.mvpPoints = entry.mvpPoints;
  return base;
}

type SortKey =
  | 'name'
  | 'ovr'
  | 'matches'
  | 'innings'
  | 'runs'
  | 'highScore'
  | 'batAvg'
  | 'strikeRate'
  | 'fifties'
  | 'hundreds'
  | 'fours'
  | 'sixes'
  | 'oversBowled'
  | 'wickets'
  | 'runsConceded'
  | 'economy'
  | 'bowlAvg'
  | 'bowlSR'
  | 'hauls'
  | 'catches'
  | 'stumpings'
  | 'runOuts';

function getBattingAvg(st: PlayerSeasonStats): number {
  const outs = st.innings - st.notOuts;
  if (st.innings === 0) return 0;
  return outs > 0 ? st.runs / outs : st.runs;
}

function getBattingSR(st: PlayerSeasonStats): number {
  return st.balls > 0 ? (st.runs / st.balls) * 100 : 0;
}

function getBowlingEcon(st: PlayerSeasonStats): number {
  return st.ballsBowled > 0 ? st.runsConceded / (st.ballsBowled / 6) : 99;
}

function getBowlingAvg(st: PlayerSeasonStats): number {
  return st.wickets > 0 ? st.runsConceded / st.wickets : 999;
}

function getBowlingSR(st: PlayerSeasonStats): number {
  return st.wickets > 0 ? st.ballsBowled / st.wickets : 999;
}

export const StatsAnalysisScreen: React.FC = () => {
  const { game, setSelectedPlayerId } = useGameStore();
  const [scope, setScope] = useState<ScopeFilter>('MY_TEAM');
  const [specificTeamId, setSpecificTeamId] = useState<string>('');
  const [category, setCategory] = useState<StatCategory>('BATTING');
  const [horizon, setHorizon] = useState<StatHorizon>('CURRENT');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<PlayerRole | 'ALL'>('ALL');
  const [natFilter, setNatFilter] = useState<NatFilter>('ALL');
  const [minInns, setMinInns] = useState<number>(0);
  const [minOvers, setMinOvers] = useState<number>(0);
  const [sortKey, setSortKey] = useState<SortKey>('runs');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  if (!game) return null;

  const teamsList = Object.values(game.teams).sort((a, b) => a.shortName.localeCompare(b.shortName));
  const activeSpecificTeamId = specificTeamId || teamsList[0]?.id || game.userTeamId;

  const currentSeasonHasMatches = useMemo(
    () => Object.values(game.players).some((p) => p.seasonStats.matches > 0),
    [game.players]
  );
  const completedSeasons = useMemo(
    () => (game.history ?? []).map((h) => h.seasonNumber).sort((a, b) => a - b),
    [game.history]
  );
  const fallbackSeason =
    horizon === 'CURRENT' && !currentSeasonHasMatches && completedSeasons.length > 0
      ? completedSeasons[completedSeasons.length - 1]
      : null;
  const effectiveHorizon: StatHorizon = fallbackSeason ?? horizon;

  const handleCategoryChange = (next: StatCategory) => {
    setCategory(next);
    if (next === 'BATTING') setSortKey('runs');
    else if (next === 'BOWLING') setSortKey('wickets');
    else setSortKey('catches');
    setSortDir('desc');
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      // Lower is better for economy, bowlAvg, bowlSR
      const ascDefault = key === 'economy' || key === 'bowlAvg' || key === 'bowlSR' || key === 'name';
      setSortDir(ascDefault ? 'asc' : 'desc');
    }
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const allPlayers = Object.values(game.players).filter((p) => !p.isRetired);

    const filtered = allPlayers.filter((p) => {
      if (scope === 'MY_TEAM' && p.contract.teamId !== game.userTeamId) return false;
      if (scope === 'LEAGUE_TEAMS' && p.contract.teamId === null) return false;
      if (scope === 'SPECIFIC_TEAM' && p.contract.teamId !== activeSpecificTeamId) return false;
      if (scope === 'UNSOLD' && p.contract.teamId !== null) return false;

      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (natFilter === 'INDIAN' && p.isOverseas) return false;
      if (natFilter === 'OVERSEAS' && !p.isOverseas) return false;

      const st = getPlayerStatsForHorizon(p, effectiveHorizon);
      if (category === 'BATTING' && st.innings < minInns) return false;
      if (category === 'BOWLING' && st.ballsBowled / 6 < minOvers) return false;
      return true;
    });

    const getVal = (p: Player): number | string => {
      const st = getPlayerStatsForHorizon(p, effectiveHorizon);
      switch (sortKey) {
        case 'name':
          return p.name;
        case 'ovr':
          return getKnownRatings(game, p.id).ovrMid;
        case 'matches':
          return st.matches;
        case 'innings':
          return category === 'BOWLING' ? (st.bowlingInnings ?? 0) : st.innings;
        case 'runs':
          return st.runs;
        case 'highScore':
          return st.highScore;
        case 'batAvg':
          return getBattingAvg(st);
        case 'strikeRate':
          return getBattingSR(st);
        case 'fifties':
          return st.fifties;
        case 'hundreds':
          return st.hundreds;
        case 'fours':
          return st.fours;
        case 'sixes':
          return st.sixes;
        case 'oversBowled':
          return st.ballsBowled / 6;
        case 'wickets':
          return st.wickets;
        case 'runsConceded':
          return st.runsConceded;
        case 'economy':
          return getBowlingEcon(st);
        case 'bowlAvg':
          return getBowlingAvg(st);
        case 'bowlSR':
          return getBowlingSR(st);
        case 'hauls':
          return (st.fourWickets ?? 0) + (st.fiveWickets ?? 0) * 2;
        case 'catches':
          return st.catches;
        case 'stumpings':
          return st.stumpings;
        case 'runOuts':
          return st.runOuts;
      }
    };

    return filtered.sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (typeof va === 'string' && typeof vb === 'string') {
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      const na = Number(va);
      const nb = Number(vb);
      return sortDir === 'asc' ? na - nb : nb - na;
    });
  }, [
    game.players,
    game.userTeamId,
    scope,
    activeSpecificTeamId,
    search,
    roleFilter,
    natFilter,
    effectiveHorizon,
    category,
    minInns,
    minOvers,
    sortKey,
    sortDir,
  ]);

  const SortHeader: React.FC<{ label: string; k: SortKey; align?: 'left' | 'right' }> = ({
    label,
    k,
    align = 'right',
  }) => (
    <th
      onClick={() => handleSort(k)}
      className={`cursor-pointer select-none px-3 py-2.5 text-xs lg:text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-white ${
        align === 'left' ? 'text-left' : 'text-right'
      }`}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {sortKey === k &&
          (sortDir === 'desc' ? (
            <ArrowDown className="h-3 w-3 text-emerald-400" />
          ) : (
            <ArrowUp className="h-3 w-3 text-emerald-400" />
          ))}
      </span>
    </th>
  );

  return (
    <div className="space-y-4">
      <ManagementReport s={game}/>
      <Compare s={game}/>
      {/* Header & Scope Controls */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white">Stats & League Analytics</h2>
              <p className="text-xs text-slate-400">
                Compare batting, bowling, and fielding numbers across your squad, all franchises, and unsold players.
              </p>
            </div>
          </div>

          {/* Season / Career selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Select season"
              value={String(horizon)}
              onChange={(e) => {
                const v = e.target.value;
                setHorizon(v === 'CURRENT' || v === 'CAREER' ? v : Number(v));
              }}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-bold text-slate-200"
            >
              <option value="CURRENT">Current (S{game.clock.seasonNumber})</option>
              {completedSeasons.map((sn) => (
                <option key={sn} value={String(sn)}>
                  Season {sn}
                </option>
              ))}
              <option value="CAREER">Career Totals</option>
            </select>
            {fallbackSeason !== null && (
              <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                Showing Season {fallbackSeason} (no matches in S{game.clock.seasonNumber} yet)
              </span>
            )}
          </div>
        </div>

        {/* Scope selector */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(
            [
              ['MY_TEAM', 'My Team'],
              ['LEAGUE_TEAMS', 'All League Teams'],
              ['SPECIFIC_TEAM', 'By Team'],
              ['UNSOLD', 'Unsold / Free Agents'],
              ['ALL', 'All Players'],
            ] as [ScopeFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setScope(id)}
              className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                scope === id
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}

          {scope === 'SPECIFIC_TEAM' && (
            <select
              value={activeSpecificTeamId}
              onChange={(e) => setSpecificTeamId(e.target.value)}
              className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {teamsList.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shortName} — {t.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Category & Filters Row */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-6">
          <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 lg:col-span-2">
            {(['BATTING', 'BOWLING', 'FIELDING'] as StatCategory[]).map((cat) => (
              <button
                key={cat}
                onClick={() => handleCategoryChange(cat)}
                className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 active:scale-[0.98] flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                  category === cat ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              placeholder="Search player..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-11 lg:min-h-0 w-full rounded-xl border border-slate-800 bg-slate-950 py-2 lg:py-1.5 pl-8 pr-3 text-sm lg:text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as PlayerRole | 'ALL')}
            className="min-h-11 lg:min-h-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 lg:py-1.5 text-sm lg:text-xs text-white"
          >
            <option value="ALL">All Roles</option>
            <option value="OPENER">Opener</option>
            <option value="TOP_ORDER">Top Order</option>
            <option value="MIDDLE_ORDER">Middle Order</option>
            <option value="FINISHER">Finisher</option>
            <option value="WICKETKEEPER">Wicketkeeper</option>
            <option value="ALL_ROUNDER_PACE">Pace All-Rounder</option>
            <option value="ALL_ROUNDER_SPIN">Spin All-Rounder</option>
            <option value="PACE_BOWLER">Pace Bowler</option>
            <option value="SPIN_BOWLER">Spin Bowler</option>
          </select>

          <select
            value={natFilter}
            onChange={(e) => setNatFilter(e.target.value as NatFilter)}
            className="min-h-11 lg:min-h-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 lg:py-1.5 text-sm lg:text-xs text-white"
          >
            <option value="ALL">All Nationalities</option>
            <option value="INDIAN">Indian Only</option>
            <option value="OVERSEAS">Overseas Only</option>
          </select>

          {category === 'BATTING' ? (
            <select
              value={minInns}
              onChange={(e) => setMinInns(Number(e.target.value))}
              className="min-h-11 lg:min-h-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 lg:py-1.5 text-sm lg:text-xs text-white"
            >
              <option value={0}>Min Inns: Any</option>
              <option value={3}>Min 3 Inns</option>
              <option value={10}>Min 10 Inns</option>
              <option value={25}>Min 25 Inns</option>
              <option value={50}>Min 50 Inns</option>
            </select>
          ) : category === 'BOWLING' ? (
            <select
              value={minOvers}
              onChange={(e) => setMinOvers(Number(e.target.value))}
              className="min-h-11 lg:min-h-0 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 lg:py-1.5 text-sm lg:text-xs text-white"
            >
              <option value={0}>Min Overs: Any</option>
              <option value={5}>Min 5 Overs</option>
              <option value={20}>Min 20 Overs</option>
              <option value={50}>Min 50 Overs</option>
              <option value={100}>Min 100 Overs</option>
            </select>
          ) : (
            <div className="flex items-center justify-end px-2 text-xs font-semibold text-slate-400">
              {rows.length} players
            </div>
          )}
        </div>
      </div>

      {/* Data Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="hidden items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs text-slate-400 lg:flex">
          <span>Showing {rows.length} players (click any column header to sort, or click a player for full profile)</span>
        </div>
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/60">
              <tr>
                <th className="px-3 py-2.5 text-xs lg:text-[11px] font-bold text-slate-500">#</th>
                <SortHeader label="Player" k="name" align="left" />
                <th className="px-3 py-2.5 text-xs lg:text-[11px] font-bold uppercase tracking-wider text-slate-400">Team</th>
                <th className="px-3 py-2.5 text-xs lg:text-[11px] font-bold uppercase tracking-wider text-slate-400">Role</th>
                <SortHeader label="OVR" k="ovr" />
                <SortHeader label="Mat" k="matches" />
                {category === 'BATTING' && (
                  <>
                    <SortHeader label="Inns" k="innings" />
                    <SortHeader label="Runs" k="runs" />
                    <SortHeader label="HS" k="highScore" />
                    <SortHeader label="Avg" k="batAvg" />
                    <SortHeader label="SR" k="strikeRate" />
                    <SortHeader label="50s" k="fifties" />
                    <SortHeader label="100s" k="hundreds" />
                    <SortHeader label="4s" k="fours" />
                    <SortHeader label="6s" k="sixes" />
                  </>
                )}
                {category === 'BOWLING' && (
                  <>
                    <SortHeader label="Inns" k="innings" />
                    <SortHeader label="Ov" k="oversBowled" />
                    <SortHeader label="Wkts" k="wickets" />
                    <SortHeader label="Runs" k="runsConceded" />
                    <SortHeader label="Econ" k="economy" />
                    <SortHeader label="Avg" k="bowlAvg" />
                    <SortHeader label="SR" k="bowlSR" />
                    <SortHeader label="4W/5W" k="hauls" />
                    <th className="px-3 py-2.5 text-right text-xs lg:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Best
                    </th>
                  </>
                )}
                {category === 'FIELDING' && (
                  <>
                    <SortHeader label="Catches" k="catches" />
                    <SortHeader label="Stumpings" k="stumpings" />
                    <SortHeader label="Run Outs" k="runOuts" />
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {rows.slice(0, 150).map((p, idx) => {
                const st = getPlayerStatsForHorizon(p, effectiveHorizon);
                const team = p.contract.teamId ? game.teams[p.contract.teamId] : null;
                const batAvg = getBattingAvg(st);
                const batSR = getBattingSR(st);
                const econ = getBowlingEcon(st);
                const bowlAvg = getBowlingAvg(st);
                const bowlSR = getBowlingSR(st);

                return (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPlayerId(p.id)}
                    className="cursor-pointer transition hover:bg-slate-800/60"
                  >
                    <td className="px-3 py-2 text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2 font-bold text-white">
                      {p.name}
                      {p.isOverseas && (
                        <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-xs lg:text-[10px] font-semibold text-amber-300">
                          OS
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {team ? (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-xs lg:text-[10px] font-bold text-slate-200">
                          {team.shortName}
                        </span>
                      ) : (
                        <span className="text-xs lg:text-[11px] text-slate-500">Unsold</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-400">{formatRole(p.role)}</td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-400">
                      {getKnownRatings(game, p.id).displayOvr}
                      <span className="ml-1 text-xs lg:text-[10px] font-normal text-slate-500">
                        ({category === 'BOWLING' ? getBowlingRating(p) : getBattingRating(p)})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300">{st.matches}</td>

                    {category === 'BATTING' && (
                      <>
                        <td className="px-3 py-2 text-right text-slate-300">{st.innings}</td>
                        <td className="px-3 py-2 text-right font-bold text-white">{st.runs}</td>
                        <td className="px-3 py-2 text-right text-slate-300">{st.highScore}</td>
                        <td className="px-3 py-2 text-right text-slate-200">{batAvg.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right text-sky-300">{batSR.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right text-slate-300">{st.fifties}</td>
                        <td className="px-3 py-2 text-right text-amber-300">{st.hundreds}</td>
                        <td className="px-3 py-2 text-right text-slate-400">{st.fours}</td>
                        <td className="px-3 py-2 text-right text-slate-400">{st.sixes}</td>
                      </>
                    )}

                    {category === 'BOWLING' && (
                      <>
                        <td className="px-3 py-2 text-right text-slate-300">{st.bowlingInnings ?? 0}</td>
                        <td className="px-3 py-2 text-right text-slate-300">{st.oversBowled.toFixed(1)}</td>
                        <td className="px-3 py-2 text-right font-bold text-white">{st.wickets}</td>
                        <td className="px-3 py-2 text-right text-slate-300">{st.runsConceded}</td>
                        <td className="px-3 py-2 text-right text-emerald-300">
                          {st.ballsBowled > 0 ? econ.toFixed(2) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-200">
                          {st.wickets > 0 ? bowlAvg.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right text-sky-300">
                          {st.wickets > 0 ? bowlSR.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-2 text-right text-amber-300">
                          {st.fourWickets ?? 0}/{st.fiveWickets ?? 0}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-300">
                          {st.bestBowlingWickets > 0 ? `${st.bestBowlingWickets}/${st.bestBowlingRuns}` : '-'}
                        </td>
                      </>
                    )}

                    {category === 'FIELDING' && (
                      <>
                        <td className="px-3 py-2 text-right font-bold text-white">{st.catches}</td>
                        <td className="px-3 py-2 text-right text-sky-300">{st.stumpings}</td>
                        <td className="px-3 py-2 text-right text-amber-300">{st.runOuts}</td>
                      </>
                    )}
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={15} className="px-4 py-8 text-center text-xs text-slate-500">
                    No players match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="space-y-2 p-3 lg:hidden">
          <div className="text-xs text-slate-400">Showing {rows.length} players</div>
          <ChipBar label="Sort stats" value={sortKey} onChange={(key) => handleSort(key as SortKey)} options={[
            ...(category === 'BATTING' ? [{ label: 'Runs', value: 'runs' }, { label: 'Average', value: 'batAvg' }, { label: 'Strike rate', value: 'strikeRate' }] : category === 'BOWLING' ? [{ label: 'Wickets', value: 'wickets' }, { label: 'Economy', value: 'economy' }, { label: 'Average', value: 'bowlAvg' }] : [{ label: 'Catches', value: 'catches' }, { label: 'Stumpings', value: 'stumpings' }, { label: 'Run outs', value: 'runOuts' }]),
            { label: 'OVR', value: 'ovr' }, { label: 'Matches', value: 'matches' },
          ]} />
          {rows.slice(0, 150).map((player) => {
            const stats = getPlayerStatsForHorizon(player, effectiveHorizon);
            const team = player.contract.teamId ? game.teams[player.contract.teamId] : null;
            const battingAverage = getBattingAvg(stats);
            const battingStrikeRate = getBattingSR(stats);
            const bowlingEconomy = getBowlingEcon(stats);
            const bowlingAverage = getBowlingAvg(stats);
            const bowlingStrikeRate = getBowlingSR(stats);
            return <div key={player.id} className="rounded-xl border border-slate-800 bg-slate-950/50 p-2">
              <PlayerRow player={player} onClick={() => setSelectedPlayerId(player.id)} />
              <div className="mt-1 flex items-center justify-between px-2 text-xs text-slate-400"><span>{team?.shortName ?? 'Unsold'} · {formatRole(player.role)}</span><span>{stats.matches} matches</span></div>
              <details className="mt-1 rounded-lg bg-slate-900/70 px-3">
                <summary className="min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 cursor-pointer text-xs font-bold text-sky-300">View {category.toLowerCase()} stats</summary>
                {category === 'BATTING' && <div className="grid grid-cols-2 gap-2 border-t border-slate-800 py-2 text-xs text-slate-300"><span>Innings <b>{stats.innings}</b></span><span>Runs <b>{stats.runs}</b></span><span>High score <b>{stats.highScore}</b></span><span>Average <b>{battingAverage.toFixed(1)}</b></span><span>Strike rate <b>{battingStrikeRate.toFixed(1)}</b></span><span>50s / 100s <b>{stats.fifties} / {stats.hundreds}</b></span><span>Fours <b>{stats.fours}</b></span><span>Sixes <b>{stats.sixes}</b></span></div>}
                {category === 'BOWLING' && <div className="grid grid-cols-2 gap-2 border-t border-slate-800 py-2 text-xs text-slate-300"><span>Innings <b>{stats.bowlingInnings ?? 0}</b></span><span>Overs <b>{stats.oversBowled.toFixed(1)}</b></span><span>Wickets <b>{stats.wickets}</b></span><span>Runs <b>{stats.runsConceded}</b></span><span>Economy <b>{stats.ballsBowled ? bowlingEconomy.toFixed(2) : '-'}</b></span><span>Average <b>{stats.wickets ? bowlingAverage.toFixed(1) : '-'}</b></span><span>Strike rate <b>{stats.wickets ? bowlingStrikeRate.toFixed(1) : '-'}</b></span><span>Best <b>{stats.bestBowlingWickets ? `${stats.bestBowlingWickets}/${stats.bestBowlingRuns}` : '-'}</b></span></div>}
                {category === 'FIELDING' && <div className="grid grid-cols-3 gap-2 border-t border-slate-800 py-2 text-xs text-slate-300"><span>Catches <b>{stats.catches}</b></span><span>Stumpings <b>{stats.stumpings}</b></span><span>Run outs <b>{stats.runOuts}</b></span></div>}
              </details>
            </div>;
          })}
          {rows.length === 0 && <p className="py-8 text-center text-sm text-slate-400">No players match the current filters.</p>}
        </div>
      </div>
    </div>
  );
};
