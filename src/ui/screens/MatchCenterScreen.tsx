import {TacticalDesk} from '../components/TacticalDesk'
import {recommendations} from '../../engine/analyst'
import {identity} from '../../engine/individuality'
import {manage} from '../components/ManagerPanels'
import {ClubPanel} from '../components/ClubPanel'
import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  FastForward,
  SkipForward,
  Award,
  Radio,
  Zap,
  Shield,
  Flame,
  LayoutDashboard,
  Calendar,
  ArrowRight,
} from 'lucide-react';
import { useGameStore } from '../../state/gameStore';
import {
  getEligibleLiveBowlers,
  getAvailableNextBatters,
  selectNextLiveBatter,
  applyUserImpactSub,
  hasUsedImpact,
  initLiveMatch,
  LiveInningsState,
  prepareMatch,
  prepareTeamForMatch,
  callStrategicTimeout,
  BowlerPlan,
  stepLiveBall,
  venueMatchesPlayed,
} from '../../engine/matchEngine';
import { SeededRNG } from '../../engine/rng';
import { InningsScorecard, MatchApproach } from '../../engine/types';
import { formatOvers, getBattingRating, getBowlingRating, validateXI } from '../../engine/playerUtils';
import { MatchVisualsPanel } from '../components/MatchVisualsPanel';
import { FieldControl, LiveConditionsStrip, MatchReportCard, PitchReportCard, WinProbChart } from '../components/MatchInsights';
import { BottomSheet } from '../components/BottomSheet';

export const MatchCenterScreen: React.FC = () => {
  const {
    game,
    activeMatchFixtureId,
    lastMatchResult,
    liveMatch: live,
    isLivePlaying: isPlaying,
    liveSpeedMs: speedMs,
    setLiveMatch: setLive,
    setIsLivePlaying: setIsPlaying,
    setLiveSpeedMs: setSpeedMs,
    setActiveTab,
    setActiveMatchFixtureId,
    quickSimFixture,
    commitMatchResult,
    setSelectedPlayerId,
  } = useGameStore();

  const [scorecardTab, setScorecardTab] = useState<1 | 2>(1);
  const [batterCountdown, setBatterCountdown] = useState(5);
  const [pendingImpactSubId, setPendingImpactSubId] = useState<string | null>(null);
  const [impactNote, setImpactNote] = useState<string | null>(null);
  const [breakPausedFor, setBreakPausedFor] = useState<string | null>(null);
  const [tossChoice, setTossChoice] = useState<'BAT' | 'BOWL' | null>(null);
  const [keyMomentsOnly, setKeyMomentsOnly] = useState(false);
  const [timeoutAdvice, setTimeoutAdvice] = useState<string | null>(null);
  const [keyMomentReason, setKeyMomentReason] = useState<string | null>(null);
  const [mobileLineupOpen, setMobileLineupOpen] = useState(false);
  const [mobileTacticsOpen, setMobileTacticsOpen] = useState(false);
  const [mobileTacticsTab, setMobileTacticsTab] = useState('Approach');
  const [mobileInsightsTab, setMobileInsightsTab] = useState('Scorecard');

  const fixture =
    (live && !live.finishedResult ? game?.fixtures.find((f) => f.id === live.matchId) : undefined) ??
    game?.fixtures.find((f) => f.id === activeMatchFixtureId) ??
    game?.fixtures.find((f) => !f.played && (f.homeTeamId === game.userTeamId || f.awayTeamId === game.userTeamId)) ??
    game?.fixtures.find((f) => f.played);

  useEffect(() => {
    setScorecardTab(live?.currentInnings ?? 1);
    setMobileInsightsTab('Scorecard');
  }, [fixture?.id, live?.currentInnings]);

  useEffect(() => {
    if (!isPlaying || !live || !game || !fixture) return;
    if (live.finishedResult) {
      setIsPlaying(false);
      if (!fixture.played) {
        commitMatchResult(fixture.id, live.finishedResult);
      }
      return;
    }
    if (live.awaitingBowlerSelection) {
      setIsPlaying(false);
      return;
    }
    if (live.awaitingBatterSelection) {
      return;
    }
    const timer = setTimeout(() => {
      const venue = game.venues[fixture.venueId];
      const prevInn = live.currentInnings === 1 ? live.innings1 : live.innings2!;
      const prevRrr =
        prevInn.targetRuns && prevInn.scheduledOvers * 6 - prevInn.legalBalls > 0
          ? ((prevInn.targetRuns - prevInn.totalRuns) / (prevInn.scheduledOvers * 6 - prevInn.legalBalls)) * 6
          : 0;
      let next: typeof live;
      try {
        next = stepLiveBall(structuredClone(live), game.teams, game.players, venue, game.userTeamId);
      } catch (e) {
        setIsPlaying(false);
        useGameStore.setState({ toast: `Match engine error: ${(e as Error).message}` });
        return;
      }
      setLive(next);
      if (next.finishedResult && !fixture.played) {
        setIsPlaying(false);
        commitMatchResult(fixture.id, next.finishedResult);
        return;
      }
      if (keyMomentsOnly) {
        const nextInn = next.currentInnings === 1 ? next.innings1 : next.innings2!;
        const last = next.balls[next.balls.length - 1];
        const nextRrr =
          nextInn.targetRuns && nextInn.scheduledOvers * 6 - nextInn.legalBalls > 0
            ? ((nextInn.targetRuns - nextInn.totalRuns) / (nextInn.scheduledOvers * 6 - nextInn.legalBalls)) * 6
            : 0;
        let reason: string | null = null;
        if (last?.isWicket) reason = 'Wicket fell!';
        else if (nextInn.legalBalls === 36) reason = 'End of Powerplay (Over 6)';
        else if (nextInn.legalBalls === 90) reason = 'Death Overs Ahead (Over 15)';
        else if (nextInn.over >= nextInn.scheduledOvers - 2 && prevInn.over < nextInn.scheduledOvers - 2) reason = 'Last 2 Overs!';
        else if (prevRrr > 0 && nextRrr - prevRrr >= 2) reason = 'Required rate spiked +2.0!';
        if (reason) {
          setIsPlaying(false);
          setKeyMomentReason(reason);
        }
      }
    }, speedMs);
    return () => clearTimeout(timer);
  }, [isPlaying, live, speedMs, game, fixture, commitMatchResult, keyMomentsOnly]);

  useEffect(() => {
    if (!live?.awaitingBatterSelection) return;
    setBatterCountdown(5);
    const interval = setInterval(() => {
      setBatterCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          const next = structuredClone(live);
          selectNextLiveBatter(next);
          setLive(next);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [live?.awaitingBatterSelection, live?.innings1.nextIn, live?.innings2?.nextIn, setLive]);

  // Pre-match: draw the conditions and toss exactly as the engine will (same random state), so the report is real.
  const prematch = useMemo(() => {
    if (!game || !fixture || fixture.played || live) return null;
    try {
      const home = structuredClone(game.teams[fixture.homeTeamId]);
      const away = structuredClone(game.teams[fixture.awayTeamId]);
      prepareTeamForMatch(home, game.players);
      prepareTeamForMatch(away, game.players);
      const venue = game.venues[fixture.venueId];
      const base = {
        stage: fixture.stage,
        homeTeam: home,
        awayTeam: away,
        venue,
        venueMatchesPlayed: venueMatchesPlayed(game.fixtures, fixture.venueId),
      };
      const setup = prepareMatch({ ...base, rng: new SeededRNG(game.rngState) });
      const userInMatch = home.id === game.userTeamId || away.id === game.userTeamId;
      const userWon = userInMatch && setup.tossWinnerId === game.userTeamId;
      let ai: { decision: 'BAT' | 'BOWL'; note: string } | null = null;
      if (!userWon) {
        const pv = initLiveMatch({
          matchId: fixture.id,
          seasonNumber: game.clock.seasonNumber,
          ...base,
          players: game.players,
          rng: new SeededRNG(game.rngState),
          setup,
        });
        ai = { decision: pv.tossDecision, note: pv.tossNote };
      }
      return { setup, userWon, ai };
    } catch {
      return null; // e.g. an invalid XI: the validation banner already explains it
    }
  }, [fixture?.id, fixture?.played, live === null, game?.rngState]);

  useEffect(() => {
    setTossChoice(null);
  }, [fixture?.id]);

  // Innings break: pause auto-play once so the manager can use the Impact Player before the chase starts.
  useEffect(() => {
    if (!isPlaying || !live || !game || live.finishedResult) return;
    if (live.currentInnings !== 2 || !live.innings2 || live.innings2.legalBalls > 0) return;
    if (breakPausedFor === live.matchId) return;
    const userInMatch = live.homeTeamId === game.userTeamId || live.awayTeamId === game.userTeamId;
    const ut = game.teams[game.userTeamId];
    const hasBench = ((live.innings1.battingTeamId === game.userTeamId ? ut.batFirstImpactIds : ut.bowlFirstImpactIds) ?? ut.impactPlayerIds).length > 0;
    if (userInMatch && hasBench && !live.userImpactSub && !hasUsedImpact(live, game.userTeamId)) {
      setIsPlaying(false);
      setBreakPausedFor(live.matchId);
    }
  }, [isPlaying, live, game, breakPausedFor, setIsPlaying]);

  if (!game || !fixture) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400">
        No match selected. Pick a fixture from Fixtures & Table or click Continue.
      </div>
    );
  }

  const home = game.teams[fixture.homeTeamId];
  const away = game.teams[fixture.awayTeamId];
  const venue = game.venues[fixture.venueId];
  const displayedResult = fixture.result ?? live?.finishedResult ?? (fixture.id === lastMatchResult?.matchId ? lastMatchResult : null);

  const startLive = (autoPlay: boolean) => {
    const rng = new SeededRNG(game.rngState);
    const homePrep = structuredClone(home);
    const awayPrep = structuredClone(away);
    prepareTeamForMatch(homePrep, game.players);
    prepareTeamForMatch(awayPrep, game.players);
    const session = initLiveMatch({
      matchId: fixture.id,
      seasonNumber: game.clock.seasonNumber,
      stage: fixture.stage,
      homeTeam: homePrep,
      awayTeam: awayPrep,
      venue,
      players: game.players,
      rng,
      venueMatchesPlayed: venueMatchesPlayed(game.fixtures, fixture.venueId),
      setup: prematch?.setup,
      tossDecision: prematch?.userWon ? tossChoice ?? undefined : undefined,
    });
    setLive(session);
    setIsPlaying(autoPlay);
  };


  /** Runs one ball; an engine error stops autoplay and is shown instead of silently freezing the match. */
  const safeStep = (cur: typeof live): typeof live => {
    try {
      return stepLiveBall(cur!, game.teams, game.players, game.venues[fixture.venueId] ?? venue, game.userTeamId);
    } catch (e) {
      setIsPlaying(false);
      useGameStore.setState({ toast: `Match engine error: ${(e as Error).message}` });
      return null;
    }
  };

  const handleStepBall = () => {
    if (!live || live.finishedResult || live.awaitingBowlerSelection || live.awaitingBatterSelection) return;
    const next = safeStep(structuredClone(live));
    if (!next) return;
    setLive(next);
    if (next.finishedResult && !fixture.played) {
      commitMatchResult(fixture.id, next.finishedResult);
    }
  };

  const handleStepOver = () => {
    if (!live || live.finishedResult || live.awaitingBowlerSelection || live.awaitingBatterSelection) return;
    let cur = structuredClone(live);
    const startOver = (cur.currentInnings === 1 ? cur.innings1 : cur.innings2!).over;
    let safety = 0;
    while (!cur.finishedResult && !cur.awaitingBowlerSelection && !cur.awaitingBatterSelection && safety < 12) {
      safety++;
      const stepped = safeStep(cur);
      if (!stepped) break;
      cur = stepped;
      const curInn = cur.currentInnings === 1 ? cur.innings1 : cur.innings2!;
      if (curInn.over !== startOver || curInn.completed) break;
    }
    setLive(cur);
    if (cur.finishedResult && !fixture.played) {
      commitMatchResult(fixture.id, cur.finishedResult);
    }
  };

  const handleSimToEnd = (mode='Match') => {
    if (!live) return;
    setIsPlaying(false);
    let cur = structuredClone(live);
    let safety = 0;
    while (!cur.finishedResult && safety < 400) {
      safety++;
      if (cur.awaitingBowlerSelection) {
        const eligible = getEligibleLiveBowlers(cur);
        const inn = cur.currentInnings === 1 ? cur.innings1 : cur.innings2!;
        const team=game.teams[inn.bowlingTeamId]
        const planned=team.tactics.overPlan?.[inn.over]
        if (planned&&eligible.includes(planned)) inn.currentBowlerId=planned
        else if(eligible.length) inn.currentBowlerId=recommendations(team,eligible.map(id=>game.players[id]),
          game.players[inn.strikerId],false,inn.over,0,inn.dewActive,cur.conditions.report.spin)[0]?.p.id??eligible[0]
        cur.awaitingBowlerSelection = false;
      }
      if (cur.awaitingBatterSelection) {
        selectNextLiveBatter(cur);
      }
      const stepped = safeStep(cur);
      if (!stepped) break;
      cur = stepped;
      const now=cur.currentInnings===1?cur.innings1:cur.innings2!
      if(mode!=='Match'&&(cur.currentInnings!==live.currentInnings||now.completed||
        (mode==='Wicket'&&cur.balls.at(-1)?.isWicket)||
        (mode==='Timeout'&&now.legalBalls!==activeInn?.legalBalls&&now.ballInOver===0&&[6,14].includes(now.over)))) break
    }
    setLive(cur);
    if (cur.finishedResult && !fixture.played) {
      commitMatchResult(fixture.id, cur.finishedResult);
    }
  };

  const handleChooseBowler = (bowlerId: string) => {
    if (!live) return;
    const next = structuredClone(live);
    const inn = next.currentInnings === 1 ? next.innings1 : next.innings2!;
    inn.currentBowlerId = bowlerId;
    next.awaitingBowlerSelection = false;
    setLive(next);
  };

  const handleChooseBatter = (batterId?: string) => {
    if (!live) return;
    const next = structuredClone(live);
    selectNextLiveBatter(next, batterId);
    setLive(next);
  };

  const handleSetApproach = (approach: MatchApproach) => {
    if (!live) return;
    setLive({ ...live, liveBattingApproach: approach });
  };

  // Tracked per team: the opposition using its impact player must never hide ours.
  const userUsedImpactInMatch = Boolean(live && (live.userImpactSub || hasUsedImpact(live, game.userTeamId)));

  const handleConfirmImpactSub = (replacedId: string) => {
    if (!live || !pendingImpactSubId || userUsedImpactInMatch) return;
    const next = structuredClone(live);
    const ok = applyUserImpactSub(next, game.userTeamId, pendingImpactSubId, replacedId, game.players);
    if (!ok) {
      setImpactNote("That swap isn't possible right now (e.g. a batter at the crease or the bowler mid-over). Pick someone else.");
      return;
    }
    setImpactNote(null);
    setLive(next);
    setPendingImpactSubId(null);
  };

  // Active innings for live broadcast scorebug
  const activeInn: LiveInningsState | null = live
    ? live.currentInnings === 1
      ? live.innings1
      : live.innings2
    : null;
  const lastBall = live?.balls[live.balls.length - 1];
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('vibrate' in navigator) || !lastBall) return;
    if (lastBall.isWicket || lastBall.outcome === 'FOUR' || lastBall.outcome === 'SIX') navigator.vibrate(15);
  }, [lastBall]);
  const isUserBatting = activeInn?.battingTeamId === game.userTeamId;
  const isUserBowling = activeInn?.bowlingTeamId === game.userTeamId;
  const userTeam = game.teams[game.userTeamId];
  const isUserMatch = fixture.homeTeamId === game.userTeamId || fixture.awayTeamId === game.userTeamId;
  const batMode=prematch?.userWon?tossChoice==='BAT':prematch?.ai?.decision==='BOWL'
  const decided=prematch&&(!prematch.userWon||!!tossChoice)
  const xiValidationErrors = isUserMatch
    ? Array.from(
        new Set([
          ...(!decided||batMode?validateXI(userTeam, game.players, userTeam.batFirstXIIds ?? userTeam.playingXIIds, userTeam.batFirstImpactIds ?? userTeam.impactPlayerIds):[]),
          ...(!decided||!batMode?validateXI(userTeam, game.players, userTeam.bowlFirstXIIds ?? userTeam.playingXIIds, userTeam.bowlFirstImpactIds ?? userTeam.impactPlayerIds):[]),
        ])
      )
    : [];
  const isXIInvalid = xiValidationErrors.length > 0;
  const userBatFirst = live ? live.innings1.battingTeamId === game.userTeamId : true;
  const activeUserXIIds = userBatFirst
    ? (userTeam.batFirstXIIds ?? userTeam.playingXIIds)
    : (userTeam.bowlFirstXIIds ?? userTeam.playingXIIds);
  const activeUserImpactIds = userBatFirst
    ? (userTeam.batFirstImpactIds ?? userTeam.impactPlayerIds)
    : (userTeam.bowlFirstImpactIds ?? userTeam.impactPlayerIds);
  const overseasInXI = activeUserXIIds.filter((id) => game.players[id]?.isOverseas).length;
  const benchSubs = activeUserImpactIds
    .map((id) => game.players[id])
    .filter((p) => p && !p.injury && !p.absence && (overseasInXI < 4 || !p.isOverseas));

  const nextUserFixture = game.fixtures.find(
    (f) => !f.played && f.id !== fixture.id && (f.homeTeamId === game.userTeamId || f.awayTeamId === game.userTeamId)
  );

  const renderScorecard = (inn: InningsScorecard | LiveInningsState, isLiveInn = false) => {
    const batTeam = game.teams[inn.battingTeamId];
    const oversText = isLiveInn ? formatOvers((inn as LiveInningsState).legalBalls) : (inn as InningsScorecard).oversText;
    const battersList = isLiveInn
      ? (inn as LiveInningsState).batOrderIds.map((id) => (inn as LiveInningsState).batterStats[id]).filter(Boolean)
      : (inn as InningsScorecard).batters;
    const bowlersList = isLiveInn
      ? Object.entries((inn as LiveInningsState).bowlerStats)
          .filter(([, b]) => b.balls > 0 || b.wides > 0 || b.noBalls > 0)
          .map(([pid, b]) => ({
            playerId: pid,
            oversText: formatOvers(b.balls),
            maidens: b.maidens,
            runs: b.runs,
            wickets: b.wickets,
            economy: b.balls > 0 ? Number(((b.runs / b.balls) * 6).toFixed(2)) : 0,
          }))
      : (inn as InningsScorecard).bowlers;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/70 px-4 py-3 border border-slate-800">
          <div className="flex items-center gap-2.5">
            <span
              className="rounded px-2 py-0.5 text-xs font-black text-white"
              style={{ backgroundColor: batTeam?.primaryColor }}
            >
              {batTeam?.shortName}
            </span>
            <span className="text-base font-black text-white">
              {inn.totalRuns}/{inn.wickets} <span className="text-sm font-normal text-slate-400">({oversText} ov)</span>
            </span>
          </div>
          <div className="text-xs text-slate-400">
            Extras: {inn.extras.total} (wd {inn.extras.wides}, nb {inn.extras.noBalls})
            {inn.dewActive && ' • Dew Active'}
          </div>
        </div>

        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          {/* Batting */}
          <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/30">
            <h3 className="px-3 py-2 text-sm font-bold text-emerald-300 sm:hidden">Batting</h3>
            <div className="divide-y divide-slate-800/60 sm:hidden">
              {battersList
                .filter((b) => b.balls > 0 || b.isOut || (isLiveInn && (b.playerId === (inn as LiveInningsState).strikerId || b.playerId === (inn as LiveInningsState).nonStrikerId)))
                .map((b) => {
                  const p = game.players[b.playerId];
                  const isStriker = isLiveInn && b.playerId === (inn as LiveInningsState).strikerId;
                  return (
                    <div key={b.playerId} className={`px-3 py-2 ${isStriker ? 'bg-emerald-500/10' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <button onClick={() => setSelectedPlayerId(b.playerId)} className="min-w-0 break-words text-left text-sm font-bold text-white hover:text-emerald-400">
                          {p?.name ?? b.playerId} {isStriker ? '*' : ''}
                        </button>
                        <div className="shrink-0 text-xs font-bold text-white tabular-nums">
                          {b.runs} <span className="font-normal text-slate-400">({b.balls})</span>
                        </div>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-slate-400">
                        <span className="min-w-0 break-words">{b.dismissalText}</span>
                        <span className="shrink-0 tabular-nums">4s:{b.fours} · 6s:{b.sixes} · SR {b.strikeRate.toFixed(1)}</span>
                      </div>
                    </div>
                  );
                })}
            </div>
            {/* Desktop/tablet batting table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Batter</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-2 py-2 text-right">R</th>
                    <th className="px-2 py-2 text-right">B</th>
                    <th className="px-2 py-2 text-right">4s</th>
                    <th className="px-2 py-2 text-right">6s</th>
                    <th className="px-3 py-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {battersList
                    .filter((b) => b.balls > 0 || b.isOut || (isLiveInn && (b.playerId === (inn as LiveInningsState).strikerId || b.playerId === (inn as LiveInningsState).nonStrikerId)))
                    .map((b) => {
                      const p = game.players[b.playerId];
                      const isStriker = isLiveInn && b.playerId === (inn as LiveInningsState).strikerId;
                      return (
                        <tr key={b.playerId} className={isStriker ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'}>
                          <td className="px-3 py-1.5">
                            <button onClick={() => setSelectedPlayerId(b.playerId)} className="font-semibold text-white hover:text-emerald-400">
                              {p?.name ?? b.playerId} {isStriker ? '*' : ''}
                            </button>
                          </td>
                          <td className="px-3 py-1.5 text-slate-400">{b.dismissalText}</td>
                          <td className="px-2 py-1.5 text-right font-bold text-white">{b.runs}</td>
                          <td className="px-2 py-1.5 text-right text-slate-300">{b.balls}</td>
                          <td className="px-2 py-1.5 text-right text-slate-300">{b.fours}</td>
                          <td className="px-2 py-1.5 text-right text-slate-300">{b.sixes}</td>
                          <td className="px-3 py-1.5 text-right text-slate-300">{b.strikeRate.toFixed(1)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bowling */}
          <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/30">
            <h3 className="px-3 py-2 text-sm font-bold text-sky-300 sm:hidden">Bowling</h3>
            {!bowlersList.length && <p className="px-3 py-2 text-xs text-slate-400">Waiting for the first delivery.</p>}
            <div className="divide-y divide-slate-800/60 sm:hidden">
              {bowlersList.map((bw) => {
                const p = game.players[bw.playerId];
                return (
                  <div key={bw.playerId} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <button onClick={() => setSelectedPlayerId(bw.playerId)} className="max-w-full break-words text-left text-sm font-bold text-white hover:text-emerald-400">
                        {p?.name ?? bw.playerId}
                      </button>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {bw.oversText} ov · {bw.maidens}M · Econ {bw.economy.toFixed(2)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-xs font-bold tabular-nums">
                      <span className="text-emerald-400">{bw.wickets}W</span>
                      <span className="text-slate-400"> / {bw.runs}R</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Desktop/tablet bowling table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Bowler</th>
                    <th className="px-3 py-2 text-right">O</th>
                    <th className="px-3 py-2 text-right">M</th>
                    <th className="px-3 py-2 text-right">R</th>
                    <th className="px-3 py-2 text-right">W</th>
                    <th className="px-3 py-2 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {bowlersList.map((bw) => {
                    const p = game.players[bw.playerId];
                    return (
                      <tr key={bw.playerId} className="hover:bg-slate-800/40">
                        <td className="px-3 py-1.5">
                          <button onClick={() => setSelectedPlayerId(bw.playerId)} className="font-semibold text-white hover:text-emerald-400">
                            {p?.name ?? bw.playerId}
                          </button>
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-300">{bw.oversText}</td>
                        <td className="px-3 py-1.5 text-right text-slate-300">{bw.maidens}</td>
                        <td className="px-3 py-1.5 text-right text-slate-300">{bw.runs}</td>
                        <td className="px-3 py-1.5 text-right font-bold text-emerald-400">{bw.wickets}</td>
                        <td className="px-3 py-1.5 text-right text-slate-300">{bw.economy.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const match = displayedResult ?? live;
  const selected = scorecardTab === 2 && match?.innings2 ? 2 : 1;
  const scorecard = match && (
    <section aria-label="Scorecard" className="min-w-0 space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-2 sm:p-4">
      <h2 className="px-1 text-base font-bold text-white">Scorecard</h2>
      <div className="flex gap-2">
        {([match.innings1, match.innings2] as const).map((innings, index) => {
          if (!innings) return null;
          const number = index === 0 ? 1 : 2;
          return (
            <button key={number} aria-pressed={selected === number} onClick={() => setScorecardTab(number)}
              className={`min-h-11 min-w-0 flex-1 rounded-lg px-1 py-2 text-xs font-bold ${selected === number ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-200'}`}>
              {number === 1 ? '1st' : '2nd'} Innings
              <span className="block tabular-nums">{game.teams[innings.battingTeamId]?.shortName} {innings.totalRuns}/{innings.wickets}</span>
            </button>
          );
        })}
      </div>
      {renderScorecard(selected === 2 ? match.innings2! : match.innings1, !displayedResult)}
    </section>
  );

  return (
    <div className={`min-w-0 space-y-5 animate-slide-up lg:pb-0 ${live && !displayedResult ? 'pb-[calc(165px+env(safe-area-inset-bottom))]' : ''}`}>
      {!live&&!fixture.played&&isUserMatch&&fixture&&prematch&&<ClubPanel view="match" opponent={fixture.homeTeamId===game.userTeamId?fixture.awayTeamId:fixture.homeTeamId} mode={decided?(batMode?'BAT_FIRST':'BOWL_FIRST'):undefined}/>}
      {live&&activeInn&&!live.finishedResult&&isUserMatch&&<TacticalDesk game={game} live={live} save={setLive} skip={handleSimToEnd}/>}
      {live && activeInn && !live.finishedResult && (() => {
        const battingTeam = game.teams[activeInn.battingTeamId];
        const bowlingTeam = game.teams[activeInn.bowlingTeamId];
        const chaseTarget = activeInn.targetRuns;
        const previousInn = live.currentInnings === 2 ? live.innings1 : null;
        const striker = game.players[activeInn.strikerId];
        const nonStriker = game.players[activeInn.nonStrikerId];
        const currentBowler = game.players[activeInn.currentBowlerId];
        const batterChoices = getAvailableNextBatters(live);
        const bowlerChoices = getEligibleLiveBowlers(live);
        return <div className="space-y-3 lg:hidden">
          <section className="sticky top-0 z-30 -mx-2 border-b border-slate-700 bg-[#070B14]/95 px-2 py-3 pt-safe shadow-xl backdrop-blur">
            <div className="flex items-center justify-between gap-2 text-center">
              <span className="rounded px-2 py-1 text-xs font-black text-white" style={{ backgroundColor: battingTeam.primaryColor }}>{battingTeam.shortName}</span>
              <div className="min-w-0 flex-1">
                <div className="font-display text-3xl font-black leading-none tabular-nums text-white">{activeInn.totalRuns}/{activeInn.wickets}</div>
                <div className="mt-1 text-xs tabular-nums text-slate-300">{formatOvers(activeInn.legalBalls)} / {activeInn.scheduledOvers} ov · CRR {activeInn.legalBalls ? ((activeInn.totalRuns / activeInn.legalBalls) * 6).toFixed(2) : '0.00'}</div>
              </div>
              <span className="rounded px-2 py-1 text-xs font-black text-white" style={{ backgroundColor: bowlingTeam.primaryColor }}>{bowlingTeam.shortName}</span>
            </div>
            {chaseTarget && <div className="mt-2 text-center text-xs font-semibold tabular-nums text-amber-300">Target {chaseTarget} · Need {Math.max(0, chaseTarget - activeInn.totalRuns)} off {Math.max(0, activeInn.scheduledOvers * 6 - activeInn.legalBalls)} · RRR {(((chaseTarget - activeInn.totalRuns) / Math.max(1, activeInn.scheduledOvers * 6 - activeInn.legalBalls)) * 6).toFixed(2)}{previousInn && <span className="text-slate-400"> · {game.teams[previousInn.battingTeamId]?.shortName} {previousInn.totalRuns}/{previousInn.wickets}</span>}</div>}
          </section>

          <button onClick={() => setMobileLineupOpen((open) => !open)} className="tap active:scale-[0.98] flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-900 px-3 text-left focus-visible:ring-2 focus-visible:ring-rose-300">
            <span className="min-w-0 truncate text-xs font-semibold text-slate-200">{striker?.name ?? '—'}* {activeInn.batterStats[activeInn.strikerId] ? ` ${activeInn.batterStats[activeInn.strikerId].runs} (${activeInn.batterStats[activeInn.strikerId].balls})` : ''} · {nonStriker?.name ?? '—'} · {currentBowler?.name ?? '—'}</span>
            <span className={`ml-2 transition-transform ${mobileLineupOpen ? 'rotate-180' : ''}`}>⌄</span>
          </button>
          {mobileLineupOpen && <div className="grid gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs text-slate-300 sm:grid-cols-3">
            {[activeInn.strikerId, activeInn.nonStrikerId].map((pid) => { const player = game.players[pid]; const stats = activeInn.batterStats[pid]; return player && stats ? <div key={pid} className="rounded-lg bg-slate-950 p-2"><b className="text-white">{player.name}{pid === activeInn.strikerId ? ' *' : ''}</b><div>Runs {stats.runs} · Balls {stats.balls}</div><div>4s {stats.fours} · 6s {stats.sixes} · SR {stats.strikeRate.toFixed(1)}</div></div> : null; })}
            {currentBowler && activeInn.bowlerStats[currentBowler.id] && <div className="rounded-lg bg-slate-950 p-2"><b className="text-white">{currentBowler.name}</b><div>{activeInn.bowlerStats[currentBowler.id].wickets}-{activeInn.bowlerStats[currentBowler.id].runs} · {formatOvers(activeInn.bowlerStats[currentBowler.id].balls)} ov</div><div>Econ {activeInn.bowlerStats[currentBowler.id].balls ? ((activeInn.bowlerStats[currentBowler.id].runs / activeInn.bowlerStats[currentBowler.id].balls) * 6).toFixed(2) : '0.00'}</div></div>}
          </div>}

          <div className="flex items-center gap-2 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="shrink-0 text-[11px] font-bold uppercase text-slate-400">This over</span>
            {activeInn.currentOverBalls.length ? activeInn.currentOverBalls.map((ball, index) => <span key={`${index}-${ball}`} className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black ${ball === 'W' ? 'bg-rose-600 text-white' : ball === '6' ? 'bg-amber-400 text-slate-950' : ball === '4' ? 'bg-sky-400 text-slate-950' : /wd|nb|wide|no.?ball/i.test(ball) ? 'bg-violet-500 text-white' : 'bg-slate-700 text-white'}`}>{ball}</span>) : <span className="text-xs text-slate-500">New over</span>}
          </div>

          {/* Plan vs Actual + Condition Suggestion */}
          {(() => {
            const curOver = Math.min(19, Math.floor(activeInn.legalBalls / 6));
            const plannedBowlerId = bowlingTeam.tactics.overPlan?.[curOver];
            const plannedBowler = plannedBowlerId ? game.players[plannedBowlerId] : null;
            const plannedBat = battingTeam.tactics.battingPlan?.[activeInn.strikerId];
            const condAlert = activeInn.dewActive
              ? 'Dew is heavy — switch from spin to pace/cutters.'
              : live.conditions.pitch.dryness > 0.68
              ? 'Pitch gripping — spin has extra bite.'
              : null;
            if (!plannedBowler && !plannedBat && !condAlert) return null;
            return (
              <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 px-3 py-2 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  {plannedBowler && (
                    <span className="text-slate-300">
                      Ov {curOver + 1} Plan: <b className={plannedBowler.id === currentBowler?.id ? 'text-emerald-300' : 'text-amber-300'}>{plannedBowler.name}</b>
                      {currentBowler ? ` (Actual: ${currentBowler.name})` : ''}
                    </span>
                  )}
                  {plannedBat && (
                    <span className="text-slate-300">
                      Batter Plan: <b className="text-sky-300">{plannedBat.approach}</b>
                    </span>
                  )}
                </div>
                {condAlert && <div className="text-[11px] font-semibold text-amber-300">⚡ {condAlert}</div>}
              </div>
            );
          })()}

          <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400"><Radio className="h-3.5 w-3.5 text-rose-400" /> Commentary · newest first</h3>
            <div className="h-56 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {[...live.balls].reverse().slice(0, 40).map((ball, index) => <div key={`${live.balls.length}-${index}`} className={`rounded-lg border px-3 py-2 ${ball.isWicket ? 'border-rose-500/30 bg-rose-500/15 font-semibold text-rose-200' : ball.outcome === 'SIX' ? 'border-amber-500/30 bg-amber-500/15 font-semibold text-amber-200' : ball.outcome === 'FOUR' ? 'border-sky-500/30 bg-sky-500/15 font-semibold text-sky-200' : 'border-transparent bg-slate-950/50 text-slate-300'}`}>{ball.commentary}</div>)}
              {!live.balls.length && <div className="py-10 text-center text-slate-500">Commentary will appear after the first ball.</div>}
            </div>
          </section>

          <section id="match-insights" className="min-w-0 scroll-mt-56">
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
              {['Scorecard', 'Wagon Wheel', 'Win %', 'Partnerships'].map((tab) => <button key={tab} onClick={() => setMobileInsightsTab(tab)} className={`tap active:scale-[0.98] shrink-0 rounded-lg px-3 text-xs font-bold ${mobileInsightsTab === tab ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}>{tab}</button>)}
            </div>
            <div className="mt-3 min-h-40">
              {mobileInsightsTab === 'Scorecard' && scorecard}
              {mobileInsightsTab === 'Wagon Wheel' && <MatchVisualsPanel balls={live.balls} currentInnings={live.currentInnings} partnershipRuns={activeInn.currentPartnership.runs} partnershipBalls={activeInn.currentPartnership.balls} />}
              {mobileInsightsTab === 'Win %' && <WinProbChart balls={live.balls} firstTeam={game.teams[live.innings1.battingTeamId]} secondTeam={game.teams[live.innings1.bowlingTeamId]} />}
              {mobileInsightsTab === 'Partnerships' && <div className="rounded-xl bg-slate-950/70 p-4 text-center"><div className="text-xs uppercase text-slate-400">Current partnership</div><div className="mt-2 font-display text-3xl font-black tabular-nums text-emerald-300">{activeInn.currentPartnership.runs} <span className="text-base text-slate-400">({activeInn.currentPartnership.balls} balls)</span></div><div className="mt-1 text-sm text-white">{striker?.name ?? 'Batter'} &amp; {nonStriker?.name ?? 'Batter'}</div></div>}
            </div>
          </section>

          <div className="match-controls fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-40 border-t border-slate-700 bg-[#0D1424]/[.98] px-2 pt-2 pb-safe shadow-2xl backdrop-blur lg:hidden">
            <div className="mb-1 flex min-h-6 items-center justify-between gap-2 px-1 text-[11px]">
              <span className="truncate text-slate-300">{live.awaitingBowlerSelection ? `Choose bowler for over ${activeInn.over + 1}` : live.awaitingBatterSelection ? 'Choose next batter' : isPlaying ? 'Auto-playing' : 'Paused'}</span>
              <button className="min-h-10 shrink-0 px-2 font-bold text-emerald-300" onClick={() => {
                setMobileInsightsTab('Scorecard');
                requestAnimationFrame(() => document.getElementById('match-insights')?.scrollIntoView());
              }}>Scorecard</button>
              {(live.awaitingBowlerSelection || live.awaitingBatterSelection) && <button onClick={() => live.awaitingBowlerSelection ? bowlerChoices[0] && handleChooseBowler(bowlerChoices[0]) : handleChooseBatter()} className="tap active:scale-[0.98] shrink-0 rounded-lg bg-amber-500 px-3 text-xs font-black text-slate-950">Auto-pick</button>}
            </div>
            <div className="grid h-16 grid-cols-5 gap-1">
              <button onClick={() => setIsPlaying(!isPlaying)} disabled={live.awaitingBowlerSelection || live.awaitingBatterSelection} className="tap active:scale-[0.98] flex flex-col items-center justify-center rounded-xl bg-rose-600 text-white disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-rose-300"><span className="flex items-center gap-1 text-sm font-black">{isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}{isPlaying ? 'Pause' : 'Play'}</span></button>
              <button onClick={handleStepBall} disabled={live.awaitingBowlerSelection || live.awaitingBatterSelection} className="tap active:scale-[0.98] rounded-xl bg-slate-800 text-xs font-bold text-white disabled:opacity-40">+1 Ball</button>
              <button onClick={handleStepOver} disabled={live.awaitingBowlerSelection || live.awaitingBatterSelection} className="tap active:scale-[0.98] rounded-xl bg-slate-800 text-xs font-bold text-white disabled:opacity-40">+1 Over</button>
              <button onClick={() => { const speeds = [650, 240, 80]; setSpeedMs(speeds[(speeds.indexOf(speedMs) + 1) % speeds.length]); }} className="tap active:scale-[0.98] rounded-xl bg-slate-800 text-xs font-bold text-sky-300">{speedMs === 650 ? '1x' : speedMs === 240 ? '3x' : '8x'}</button>
              <button onClick={() => setMobileTacticsOpen(true)} className="tap active:scale-[0.98] rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-xs font-bold text-emerald-300">Tactics</button>
            </div>
          </div>

          <BottomSheet open={mobileTacticsOpen} onClose={() => setMobileTacticsOpen(false)} title="Live tactics">
            <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{['Approach', 'Field', 'Bowler Plan', 'Timeout', 'Impact Player'].map((tab) => <button key={tab} onClick={() => setMobileTacticsTab(tab)} className={`tap active:scale-[0.98] shrink-0 rounded-lg px-3 text-xs font-bold ${mobileTacticsTab === tab ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}>{tab}</button>)}</div>
            <div className="mt-4 space-y-3">
              {mobileTacticsTab === 'Approach' && isUserBatting && <div className="grid grid-cols-3 gap-2">{([['ANCHOR', 'Anchor', Shield], ['BALANCED', 'Normal', Zap], ['AGGRESSIVE', 'Attack', Flame]] as const).map(([approach, label, Icon]) => <button key={approach} onClick={() => setLive({ ...live, batterIntents: { ...(live.batterIntents ?? {}), [activeInn.strikerId]: approach } })} className="tap active:scale-[0.98] flex flex-col items-center justify-center gap-1 rounded-xl bg-slate-800 text-xs font-bold text-white"><Icon className="h-5 w-5 text-emerald-300" />{label}</button>)}</div>}
              {mobileTacticsTab === 'Field' && isUserBowling && <FieldControl current={activeInn.fieldPreset} override={live.liveFieldPreset} onChange={(preset) => setLive({ ...live, liveFieldPreset: preset })} />}
              {mobileTacticsTab === 'Bowler Plan' && isUserBowling && <select value={activeInn.bowlerPlan ?? 'NORMAL'} onChange={(event) => { const plan = event.target.value as BowlerPlan; const next = structuredClone(live); const innings = next.currentInnings === 1 ? next.innings1 : next.innings2!; innings.bowlerPlan = plan; setLive(next); }} className="tap w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-sky-300"><option value="NORMAL">Standard</option><option value="SWING">Swing</option><option value="VARIATIONS">Variations</option><option value="YORKERS">Yorkers</option><option value="SHORT">Short Ball</option><option value="INTO_PADS">Into Pads</option><option value="WIDE_LINE">Wide Line</option></select>}
              {mobileTacticsTab === 'Timeout' && <div className="space-y-3"><button disabled={!(isUserBatting || isUserBowling) || (activeInn.timeoutsLeft ?? 2) <= 0} onClick={() => { setIsPlaying(false); const next = structuredClone(live); const result = callStrategicTimeout(next, game.userTeamId, game.teams, game.players); if (result.ok) { setLive(next); setTimeoutAdvice(result.advice); } }} className="tap active:scale-[0.98] w-full rounded-xl bg-amber-500 px-4 text-sm font-black text-slate-950 disabled:opacity-40">Call Timeout · {activeInn.timeoutsLeft ?? 2} left</button>{timeoutAdvice && <p className="text-xs text-amber-200">{timeoutAdvice}</p>}</div>}
              {mobileTacticsTab === 'Impact Player' && <div className="space-y-2">{!userUsedImpactInMatch && benchSubs.map((sub) => <button key={sub.id} onClick={() => { setIsPlaying(false); setPendingImpactSubId(sub.id); setMobileTacticsOpen(false); }} className="tap active:scale-[0.98] w-full rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 text-left text-sm font-semibold text-indigo-200">{sub.name} · {sub.role}</button>)}{pendingImpactSubId && <p className="text-xs text-indigo-200">Choose a player to replace in the selection panel.</p>}</div>}
              {!isUserBatting && mobileTacticsTab === 'Approach' && <p className="text-sm text-slate-400">Your team is bowling right now.</p>}
              {!isUserBowling && (mobileTacticsTab === 'Field' || mobileTacticsTab === 'Bowler Plan') && <p className="text-sm text-slate-400">Your team is batting right now.</p>}
            </div>
          </BottomSheet>

          <BottomSheet open={Boolean(live.awaitingBowlerSelection)} onClose={() => {}} title={`Choose bowler · Over ${activeInn.over + 1}`}>
            <div className="grid gap-2">{bowlerChoices.map((pid, index) => { const player = game.players[pid]; const stats = activeInn.bowlerStats[pid]; if (!player || !stats) return null; return <button key={pid} onClick={() => handleChooseBowler(pid)} className="tap active:scale-[0.98] min-h-14 rounded-xl border border-amber-500/30 bg-slate-900 px-3 text-left focus-visible:ring-2 focus-visible:ring-amber-300"><span className="flex items-center justify-between gap-2 text-sm font-bold text-white">{player.name}{index === 0 && <span className="rounded-full bg-emerald-500/20 px-2 py-1 text-[11px] text-emerald-300">Recommended</span>}</span><span className="text-xs text-slate-400">BOWL {getBowlingRating(player)} · {formatOvers(stats.balls)} ov · {stats.wickets}-{stats.runs}</span></button>; })}</div>
          </BottomSheet>
          <BottomSheet open={Boolean(live.awaitingBatterSelection)} onClose={() => {}} title="Wicket · Choose next batter">
            <p className="mb-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-center text-sm font-bold text-emerald-200">Auto-selecting default in {batterCountdown}s</p>
            <div className="grid gap-2">{batterChoices.map((pid, index) => { const player = game.players[pid]; if (!player) return null; return <button key={pid} onClick={() => handleChooseBatter(pid)} className="tap active:scale-[0.98] min-h-14 rounded-xl border border-emerald-500/30 bg-slate-900 px-3 text-left focus-visible:ring-2 focus-visible:ring-emerald-300"><span className="flex items-center justify-between gap-2 text-sm font-bold text-white">{player.name}{index === 0 && <span className="rounded-full bg-emerald-500/20 px-2 py-1 text-[11px] text-emerald-300">Recommended</span>}</span><span className="text-xs text-slate-400">{player.role} · BAT {getBattingRating(player)}</span></button>; })}</div>
          </BottomSheet>
          <BottomSheet open={Boolean(pendingImpactSubId && activeInn)} onClose={() => { setPendingImpactSubId(null); setImpactNote(null); }} title={`Replace a player · ${game.players[pendingImpactSubId ?? '']?.name ?? 'Impact Player'}`}>
            {impactNote && <p className="mb-2 text-xs font-semibold text-amber-300">{impactNote}</p>}
            <div className="grid gap-2">{(isUserBatting ? activeInn.batOrderIds.filter((pid) => pid !== activeInn.strikerId && pid !== activeInn.nonStrikerId && !activeInn.batterStats[pid]?.isOut) : activeInn.bowlXIIds.filter((pid) => !(pid === activeInn.currentBowlerId && activeInn.ballInOver > 0))).map((pid) => { const player = game.players[pid]; if (!player) return null; return <button key={pid} onClick={() => handleConfirmImpactSub(pid)} className="tap active:scale-[0.98] min-h-14 rounded-xl border border-indigo-500/30 bg-slate-900 px-3 text-left focus-visible:ring-2 focus-visible:ring-indigo-300"><span className="block text-sm font-bold text-white">{player.name}</span><span className="text-xs text-slate-400">{player.role} · BAT {getBattingRating(player)} · BOWL {getBowlingRating(player)}</span></button>; })}</div>
          </BottomSheet>
        </div>;
      })()}

      {isUserMatch&&!fixture.played&&!live&&<details className="ops"><summary>Captain’s review plan</summary>
       <p>Two reviews per innings for each side. Successful reviews are retained. Leadership and match situation influence the captain’s call.</p>
       <div className="ops-tabs">{(['Conserve','Balanced','Assertive'] as const).map(r=><button key={r} aria-pressed={(userTeam.policy?.reviews??'Balanced')===r} onClick={()=>manage((_,t)=>{(t.policy??={}).reviews=r})}>{r}</button>)}</div></details>}
      {live&&activeInn&&game.players[activeInn.strikerId]&&game.players[activeInn.currentBowlerId]&&!live.finishedResult&&<section className="ops"><h2>Match pulse <em>Reviews · Bat {activeInn.drsReviewsLeft} / Field {activeInn.fieldReviewsLeft}</em></h2>
      <p>{game.players[activeInn.strikerId]?.name} · {identity(game.players[activeInn.strikerId]).approach} vs {identity(game.players[activeInn.currentBowlerId]).bowl}</p>
      <p>Last delivery · confidence {live.balls.at(-1)?.confidence??50}/100 · {live.balls.at(-1)?.missed?'Missed target':'On plan'} {live.balls.at(-1)?.reviewBy&&(' · '+live.balls.at(-1)?.reviewBy+' review '+(live.balls.at(-1)?.drsOverturned?'successful':'lost'))}</p></section>}
      {/* Pre-Match / Header Banner */}
      <div className={`match-card rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 p-5 shadow-xl ${live && !displayedResult ? 'hidden lg:block' : ''}`}>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <span>Match #{fixture.matchNumber}</span>
              <span>•</span>
              <span>{fixture.stage.replace('_', ' ')}</span>
              <span>•</span>
              <span>{venue?.name}</span>
            </div>
            <div className="match-pair mt-3 lg:hidden">
                {[home,away].map((club,i)=><React.Fragment key={club.id}>
                  {i===1&&<i>VS</i>}
                  <div><span className="club-shield" style={{'--club':club.primaryColor,'--trim':club.secondaryColor} as React.CSSProperties}>{club.shortName}</span>
                  <strong>{club.name}</strong></div>
                </React.Fragment>)}
              </div>
              <div className="mt-2 hidden items-center gap-3 lg:flex">
              <span className="rounded-lg px-2.5 py-1 text-xs font-black text-white" style={{ backgroundColor: home.primaryColor }}>
                {home.shortName}
              </span>
              <span className="text-lg font-black text-white">{home.name}</span>
              <span className="text-xs font-bold text-slate-500">VS</span>
              <span className="rounded-lg px-2.5 py-1 text-xs font-black text-white" style={{ backgroundColor: away.primaryColor }}>
                {away.shortName}
              </span>
              <span className="text-lg font-black text-white">{away.name}</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Pitch: {venue?.pitchType} • Par: {venue?.parScore} • Dew Chance: {Math.round((venue?.dewFactor ?? 0.5) * 100)}%
            </p>
          </div>

          {!fixture.played && !live && (
            <div className="match-actions flex flex-wrap gap-2">
              <button
                onClick={() => quickSimFixture(fixture.id,prematch?.userWon?tossChoice??undefined:undefined,decided?batMode:undefined)}
                disabled={isXIInvalid}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 border border-slate-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40"
              >
                <FastForward className="h-3.5 w-3.5 text-sky-400" /> Quick Sim
              </button>
              <button
                onClick={() => startLive(false)}
                disabled={isXIInvalid || Boolean(prematch?.userWon && !tossChoice)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
              >
                <SkipForward className="h-3.5 w-3.5" /> Interactive Ball-by-Ball
              </button>
              <button
                onClick={() => startLive(true)}
                disabled={isXIInvalid || Boolean(prematch?.userWon && !tossChoice)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 fill-current" /> Watch Live Broadcast
              </button>
            </div>
          )}
        </div>

        {!fixture.played && !live && isXIInvalid && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-rose-300">
              <span>Cannot start match — Invalid Playing XI:</span>
              <button
                onClick={() => setActiveTab('SQUAD')}
                className="rounded-lg bg-rose-500 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-400"
              >
                Fix in Squad & XI
              </button>
            </div>
            <ul className="mt-1.5 list-disc pl-4 space-y-0.5">
              {xiValidationErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {displayedResult && (
          <div className="mt-4 space-y-3 animate-boundary-pop">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
              <div className="text-sm font-black text-emerald-300">
                {displayedResult.marginText}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-amber-300">
                <Award className="h-4 w-4" /> Player of the Match:{' '}
                <span className="font-bold text-white">{game.players[displayedResult.manOfTheMatchId]?.name ?? '—'}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setLive(null);
                  setActiveTab('DASHBOARD');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                <LayoutDashboard className="h-3.5 w-3.5 text-emerald-400" /> Back to Dashboard
              </button>
              <button
                onClick={() => {
                  setLive(null);
                  setActiveTab('FIXTURES');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                <Calendar className="h-3.5 w-3.5 text-sky-400" /> Fixtures, Table & Player Stats
              </button>
              {nextUserFixture && (
                <button
                  onClick={() => {
                    setLive(null);
                    setActiveMatchFixtureId(nextUserFixture.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Next Match (Day {nextUserFixture.day}) <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* PRE-MATCH: pitch report + toss */}
      {prematch && !live && !fixture.played && (
        <div className="space-y-4">
          {isUserMatch&&[home.id===userTeam.id?away:home].map(opp=>{
            const opener=game.players[opp.playingXIIds[0]]
            if(!opener)return null
            const pick=recommendations(userTeam,activeUserXIIds.map(id=>game.players[id]),opener,false,0,0,false,prematch.setup.conditions.report.spin)[0]
            return pick&&!game.manager?.quiet?<p key={opp.id} className="rounded bg-slate-900 p-3 text-xs text-emerald-300">Analyst / Against likely opener {opener.name}, try {pick.p.name} ({pick.p.bowlingStyle}). {pick.duel.balls} previous balls {pick.duel.balls<18?' - limited evidence':''}</p>:null
          })}
          <PitchReportCard report={prematch.setup.conditions.report} venueName={venue?.name} />
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">The Toss</h3>
            <p className="mt-1.5 text-sm text-slate-200">
              <span className="font-black text-white">{game.teams[prematch.setup.tossWinnerId].name}</span> won the toss.
              {prematch.ai && (
                <>
                  {' '}
                  <span className="text-slate-300">{prematch.ai.note}</span>
                </>
              )}
            </p>
            {prematch.userWon && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400">Your call, skipper:</span>
                {(['BAT', 'BOWL'] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setTossChoice(d)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                      tossChoice === d ? 'bg-emerald-500 text-slate-950' : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {d === 'BAT' ? 'Bat first' : 'Bowl first'}
                  </button>
                ))}
                {!tossChoice && <span className="text-[11px] text-slate-500">Choose to unlock the ball-by-ball modes (Quick Sim lets your captain decide).</span>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Rain & DLS banner */}
      {live && !live.finishedResult && live.interruptions.length > 0 && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200">
          <div className="font-black uppercase tracking-wide text-indigo-300">Rain interruption</div>
          {live.interruptions.map((i, idx) => (
            <div key={idx}>{i.note}</div>
          ))}
          {live.dls && (
            <div className="mt-1 font-bold text-white">
              DLS: original target {live.dls.originalTarget} → revised {live.dls.revisedTarget} from {live.dls.team2Overs} overs.
            </div>
          )}
        </div>
      )}

      {/* Post-match report */}
      {displayedResult && scorecard}

      {displayedResult && displayedResult.report && (
        <MatchReportCard result={displayedResult} first={game.teams[displayedResult.innings1.battingTeamId]} second={game.teams[displayedResult.innings2.battingTeamId]} />
      )}

      {/* LIVE TV BROADCAST SCOREBUG + MANAGER CONTROLS */}
      {live && activeInn && !live.finishedResult && (
        <div className="hidden space-y-4 lg:block">
          {/* TV Broadcast Scorebug */}
          <div className="overflow-hidden rounded-2xl border border-slate-700/80 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 shadow-2xl">
            {/* Top Score Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-slate-950/90 px-5 py-3.5">
              <div className="flex items-center gap-4">
                <div
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-sm font-black text-white shadow"
                  style={{ backgroundColor: game.teams[activeInn.battingTeamId]?.primaryColor }}
                >
                  {game.teams[activeInn.battingTeamId]?.shortName}
                </div>
                <div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-3xl font-black tracking-tight text-white">
                      {activeInn.totalRuns}/{activeInn.wickets}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">
                      ({formatOvers(activeInn.legalBalls)} / {activeInn.scheduledOvers} ov)
                    </span>
                  </div>
                  <div className="text-xs text-slate-400">
                    CRR: <span className="font-bold text-white">
                      {activeInn.legalBalls > 0 ? ((activeInn.totalRuns / activeInn.legalBalls) * 6).toFixed(2) : '0.00'}
                    </span>
                    {activeInn.targetRuns && (
                      <>
                        {' '}• Need{' '}
                        <span className="font-bold text-amber-300">
                          {Math.max(0, activeInn.targetRuns - activeInn.totalRuns)}
                        </span>{' '}
                        off{' '}
                        <span className="font-bold text-white">{activeInn.scheduledOvers * 6 - activeInn.legalBalls}</span> balls
                        {' '}(RRR{' '}
                        {(
                          ((activeInn.targetRuns - activeInn.totalRuns) /
                            Math.max(1, activeInn.scheduledOvers * 6 - activeInn.legalBalls)) *
                          6
                        ).toFixed(2)}
                        )
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Event Flash Pill (fixed min-height so scorebug never jumps on mobile) */}
              <div className="flex min-h-[34px] items-center">
                {lastBall && (lastBall.outcome === 'SIX' || lastBall.outcome === 'FOUR' || lastBall.isWicket) && (
                  <div
                    key={live.balls.length}
                    className={`animate-boundary-pop scorebug-tag px-4 py-1.5 font-display text-sm font-extrabold uppercase tracking-wider shadow-lg ${
                      lastBall.isWicket
                        ? 'bg-rose-600 text-white'
                        : lastBall.outcome === 'SIX'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-sky-500 text-slate-950'
                    }`}
                  >
                    {lastBall.isWicket ? 'WICKET!' : lastBall.outcome === 'SIX' ? 'MAXIMUM SIX!' : 'CRACKING FOUR!'}
                  </div>
                )}
              </div>

              {/* This Over Pills */}
              <div className="flex items-center gap-1.5">
                <span className="mr-1 text-[10px] font-bold uppercase text-slate-400">This Over</span>
                {activeInn.currentOverBalls.length === 0 ? (
                  <span className="text-xs text-slate-500">New Over</span>
                ) : (
                  activeInn.currentOverBalls.map((b, i) => (
                    <span
                      key={i}
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                        b === 'W'
                          ? 'bg-rose-600 text-white'
                          : b === '6'
                          ? 'bg-amber-500 text-slate-950'
                          : b === '4'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {b}
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Batters & Bowler Strip */}
            <div className="grid gap-4 p-4 sm:grid-cols-3">
              {[activeInn.strikerId, activeInn.nonStrikerId].map((pid, idx) => {
                const b = activeInn.batterStats[pid];
                const p = game.players[pid];
                if (!b || !p) return null;
                return (
                  <div
                    key={pid}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
                      idx === 0 ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/60'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-white">
                        {p.name} {idx === 0 && <span className="text-emerald-400">*</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        4s: {b.fours} • 6s: {b.sixes} • SR: {b.strikeRate.toFixed(1)}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-black text-white">{b.runs}</span>
                      <span className="ml-1 text-xs text-slate-400">({b.balls})</span>
                    </div>
                  </div>
                );
              })}

              {/* Current Bowler */}
              {(() => {
                const bw = activeInn.bowlerStats[activeInn.currentBowlerId];
                const p = game.players[activeInn.currentBowlerId];
                if (!bw || !p) return null;
                return (
                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-sky-400">Bowling</div>
                      <div className="text-xs font-bold text-white">{p.name}</div>
                      <div className="text-[11px] text-slate-400">
                        Econ: {bw.balls > 0 ? ((bw.runs / bw.balls) * 6).toFixed(2) : '0.00'}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-lg font-black text-amber-300">
                        {bw.wickets}-{bw.runs}
                      </span>
                      <div className="text-[11px] text-slate-400">({formatOvers(bw.balls)} ov)</div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Matchup & Timeout Info Strip */}
            {(timeoutAdvice || keyMomentReason || game.players[activeInn.strikerId]) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-950/50 px-5 py-2 text-xs">
                {(() => {
                  const st = game.players[activeInn.strikerId];
                  const bw = game.players[activeInn.currentBowlerId];
                  if (!st || !bw) return null;
                  const phKey = activeInn.over < 6 ? 'powerplay' : activeInn.over >= 15 ? 'deathOvers' : 'middleOvers';
                  const bwPhase = bw.bowlingProfile?.[phKey];
                  const bwEcon = bwPhase && bwPhase.balls > 0 ? ((bwPhase.runsConceded / bwPhase.balls) * 6).toFixed(1) : '-';
                  return (
                    <span className="text-slate-300">
                      <span className="font-bold text-white">Matchup:</span> {st.name} (Pace {st.batting.vsPace} / Spin {st.batting.vsSpin}) vs {bw.name} ({phKey === 'powerplay' ? 'PP' : phKey === 'deathOvers' ? 'Death' : 'Mid'} Econ {bwEcon})
                    </span>
                  );
                })()}
                {keyMomentReason && (
                  <span className="rounded bg-sky-500/20 px-2 py-0.5 font-bold text-sky-300">
                    Key Moment: {keyMomentReason}
                  </span>
                )}
                {timeoutAdvice && (
                  <span className="rounded bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                    {timeoutAdvice}
                  </span>
                )}
              </div>
            )}

            {/* Manager Live Control Deck */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/70 px-5 py-3">
              {/* Playback (stable mobile grid) */}
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                <button
                  onClick={() => setIsPlaying(!isPlaying)}
                  disabled={live.awaitingBowlerSelection || live.awaitingBatterSelection}
                  className="inline-flex min-w-[108px] items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40 sm:py-1.5"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                  {isPlaying ? 'Pause' : 'Auto Play'}
                </button>
                <button
                  onClick={handleStepBall}
                  disabled={live.awaitingBowlerSelection || live.awaitingBatterSelection}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40 sm:py-1.5"
                >
                  +1 Ball
                </button>
                <button
                  onClick={handleStepOver}
                  disabled={live.awaitingBowlerSelection || live.awaitingBatterSelection}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40 sm:py-1.5"
                >
                  +1 Over
                </button>
                <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
                  {[
                    ['1x', 650],
                    ['3x', 240],
                    ['8x', 80],
                  ].map(([lbl, ms]) => (
                    <button
                      key={lbl}
                      onClick={() => setSpeedMs(Number(ms))}
                      className={`rounded px-2 py-0.5 font-bold ${
                        speedMs === Number(ms) ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <button
                  onClick={()=>handleSimToEnd()}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                >
                  Sim to End
                </button>
                <button
                  onClick={() => {
                    setKeyMomentsOnly((v) => !v);
                    setKeyMomentReason(null);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                    keyMomentsOnly
                      ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                      : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                  }`}
                >
                  Key Moments {keyMomentsOnly ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Tactical Live Overrides */}
              <div className="flex flex-wrap items-center gap-2">
                {isUserBatting && (
                  <>
                    <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-1">
                      <span className="px-1.5 text-[10px] font-bold uppercase text-slate-400">Striker:</span>
                      {(
                        [
                          ['ANCHOR', 'Anchor', Shield],
                          ['BALANCED', 'Normal', Zap],
                          ['AGGRESSIVE', 'Attack', Flame],
                        ] as const
                      ).map(([app, lbl, Icon]) => {
                        const active = (live.batterIntents?.[activeInn.strikerId] ?? live.liveBattingApproach) === app;
                        return (
                          <button
                            key={app}
                            onClick={() =>
                              setLive({
                                ...live,
                                batterIntents: { ...(live.batterIntents ?? {}), [activeInn.strikerId]: app },
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold transition ${
                              active ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3 w-3" /> {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {isUserBowling && (
                  <>
                    <FieldControl
                      current={activeInn.fieldPreset}
                      override={live.liveFieldPreset}
                      onChange={(p) => setLive({ ...live, liveFieldPreset: p })}
                    />
                    <select
                      value={activeInn.bowlerPlan ?? 'NORMAL'}
                      onChange={(e) => {
                        const plan = e.target.value as BowlerPlan;
                        const next = structuredClone(live);
                        const innRef = next.currentInnings === 1 ? next.innings1 : next.innings2!;
                        innRef.bowlerPlan = plan;
                        setLive(next);
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-sky-300"
                    >
                      <option value="NORMAL">Plan: Standard</option>
                      <option value="SWING">Plan: Swing</option>
                      <option value="VARIATIONS">Plan: Variations</option>
                      <option value="YORKERS">Plan: Yorkers</option>
                      <option value="SHORT">Plan: Short Ball</option>
                      <option value="INTO_PADS">Plan: Into Pads</option>
                      <option value="WIDE_LINE">Plan: Wide Line</option>
                    </select>
                  </>
                )}

                {(isUserBatting || isUserBowling) && (
                  <button
                    disabled={(activeInn.timeoutsLeft ?? 2) <= 0}
                    onClick={() => {
                      setIsPlaying(false);
                      const next = structuredClone(live);
                      const res = callStrategicTimeout(next, game.userTeamId, game.teams, game.players);
                      if (res.ok) {
                        setLive(next);
                        setTimeoutAdvice(res.advice);
                      }
                    }}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
                  >
                    Timeout ({activeInn.timeoutsLeft ?? 2})
                  </button>
                )}

                {(isUserBatting || isUserBowling) && !userUsedImpactInMatch && benchSubs.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        setIsPlaying(false);
                        setPendingImpactSubId(e.target.value);
                      }
                    }}
                    className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-bold text-indigo-300"
                  >
                    <option value="">⚡ Bring Impact Player...</option>
                    {benchSubs.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name} ({sub.role})
                      </option>
                    ))}
                  </select>
                )}
                {live.userImpactSub && (
                  <span className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-300">
                    ⚡ {game.players[live.userImpactSub.subId]?.name} ↔ {game.players[live.userImpactSub.replacedId]?.name}
                  </span>
                )}
              </div>
            </div>

            {live.currentInnings === 2 && live.innings2 && live.innings2.legalBalls === 0 && !live.finishedResult && (isUserBatting || isUserBowling) && !userUsedImpactInMatch && benchSubs.length > 0 && !pendingImpactSubId && (
              <div className="border-t border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-xs text-indigo-200">
                <span className="font-black uppercase tracking-wide text-indigo-300">Innings break · </span>
                You still have your Impact Player: choose <span className="font-bold">⚡ Bring Impact Player</span> above before the chase begins.
              </div>
            )}

            {/* Impact Player Replacement Selection */}
            {pendingImpactSubId && activeInn && (isUserBatting || isUserBowling) && !userUsedImpactInMatch && (
              <div className="border-t border-indigo-500/40 bg-indigo-500/10 p-4 animate-slide-up">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">
                    ⚡ Bring in {game.players[pendingImpactSubId]?.name} — Choose Player to Replace
                  </span>
                  <button
                    onClick={() => {
                      setPendingImpactSubId(null);
                      setImpactNote(null);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
                {impactNote && <div className="mb-2 text-[11px] font-semibold text-amber-300">{impactNote}</div>}
                <div className="flex flex-wrap gap-2">
                  {(isUserBatting
                    ? activeInn.batOrderIds.filter(
                        (pid) =>
                          pid !== activeInn.strikerId &&
                          pid !== activeInn.nonStrikerId &&
                          !activeInn.batterStats[pid]?.isOut
                      )
                    : activeInn.bowlXIIds.filter(
                        (pid) => !(pid === activeInn.currentBowlerId && activeInn.ballInOver > 0)
                      )
                  ).map((pid) => {
                    const p = game.players[pid];
                    if (!p) return null;
                    return (
                      <button
                        key={pid}
                        onClick={() => handleConfirmImpactSub(pid)}
                        className="rounded-xl border border-indigo-500/40 bg-slate-900 px-3.5 py-2 text-left text-xs hover:border-indigo-400 hover:bg-slate-800"
                      >
                        <div className="font-bold text-white">{p.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {p.role} • BAT {getBattingRating(p)} • BOWL {getBowlingRating(p)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Batter Selection Prompt on wicket */}
            {live.awaitingBatterSelection && (
              <div className="border-t border-emerald-500/40 bg-emerald-500/10 p-4 animate-slide-up">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Wicket! Choose Next Batter
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                    Auto-selecting default in {batterCountdown}s
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {getAvailableNextBatters(live).map((pid, idx) => {
                    const p = game.players[pid];
                    if (!p) return null;
                    return (
                      <button
                        key={pid}
                        onClick={() => handleChooseBatter(pid)}
                        className="rounded-xl border border-emerald-500/40 bg-slate-900 px-3.5 py-2 text-left text-xs hover:border-emerald-400 hover:bg-slate-800"
                      >
                        <div className="flex items-center gap-1.5 font-bold text-white">
                          <span>{p.name}</span>
                          {idx === 0 && (
                            <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              Default
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {p.role} • BAT {getBattingRating(p)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bowler Selection Prompt between overs */}
            {live.awaitingBowlerSelection && (
              <div className="border-t border-amber-500/40 bg-amber-500/10 p-4 animate-slide-up">
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                  End of Over {activeInn.over} — Choose Bowler for Over {activeInn.over + 1}
                </div>
                <div className="flex flex-wrap gap-2">
                  {getEligibleLiveBowlers(live).map((pid) => {
                    const p = game.players[pid];
                    const st = activeInn.bowlerStats[pid];
                    return (
                      <button
                        key={pid}
                        onClick={() => handleChooseBowler(pid)}
                        className="rounded-xl border border-amber-500/40 bg-slate-900 px-3.5 py-2 text-left text-xs hover:border-emerald-400 hover:bg-slate-800"
                      >
                        <div className="font-bold text-white">{p.name}</div>
                        <div className="text-[11px] text-slate-400">
                          OVR {getBowlingRating(p)} • {formatOvers(st.balls)} ov • {st.wickets}-{st.runs}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live conditions + win probability */}
      {live && !live.finishedResult && activeInn && (
        <div className="hidden gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 lg:grid lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Conditions Right Now</h3>
            <LiveConditionsStrip live={live} />
            <div className="text-[11px] text-slate-500">
              Field: <span className="font-bold text-slate-300">{activeInn.fieldPreset.replace('_', ' ')}</span>
              {isUserBowling && ' (set it from the controls above)'}
            </div>
          </div>
          <WinProbChart
            balls={live.balls}
            firstTeam={game.teams[live.innings1.battingTeamId]}
            secondTeam={game.teams[live.innings1.bowlingTeamId]}
          />
        </div>
      )}

      {/* Broadcast Visuals: Partnership, Wagon Wheel, Pitch Map, Field Diagram & Over Timeline */}
      {live && activeInn && !live.finishedResult && (
        <div className="hidden space-y-4 lg:block">
          <MatchVisualsPanel
            balls={live.balls}
            currentInnings={live.currentInnings}
            partnershipRuns={activeInn.currentPartnership.runs}
            partnershipBalls={activeInn.currentPartnership.balls}
          />
          {activeInn.overSummaries.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-[#0D1424]/95 p-4">
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Over-by-Over Timeline
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {activeInn.overSummaries.map((ov) => (
                  <div
                    key={ov.over}
                    className="shrink-0 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-center text-xs tabular-nums"
                  >
                    <div className="text-[11px] font-bold text-slate-500">Ov {ov.over}</div>
                    <div className="font-display text-sm font-extrabold text-white">
                      {ov.runs}
                      {ov.wickets > 0 && <span className="ml-0.5 text-rose-400">/{ov.wickets}W</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Commentary + Wagon Wheel + Manhattan */}
      {(live?.balls.length || displayedResult?.balls.length) ? (
        <div className="hidden gap-5 lg:grid lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 lg:col-span-2">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Radio className="h-3.5 w-3.5 text-rose-400" /> Live Ball-by-Ball Feed
            </h3>
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {[...(live ? live.balls : displayedResult!.balls)].reverse().slice(0, 40).map((b, idx) => (
                <div
                  key={idx}
                  className={`rounded-lg px-3 py-2 ${
                    b.isWicket
                      ? 'bg-rose-500/15 text-rose-200 font-semibold border border-rose-500/20'
                      : b.outcome === 'SIX'
                      ? 'bg-amber-500/15 text-amber-200 font-semibold border border-amber-500/20'
                      : b.outcome === 'FOUR'
                      ? 'bg-sky-500/15 text-sky-200 border border-sky-500/20'
                      : 'bg-slate-950/50 text-slate-300'
                  }`}
                >
                  {b.commentary}
                  {(b.note || b.field) && (
                    <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
                      {b.note && (
                        <span className="rounded bg-slate-950/60 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-300">{b.note}</span>
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 flex flex-col items-center justify-center">
            <h3 className="mb-0.5 text-xs font-bold uppercase tracking-wider text-slate-400">Wagon Wheel</h3>
            <div className="mb-1 text-[9px] uppercase tracking-wide text-slate-500">Bowler's end ↑ · off side right for right-handers</div>
            <svg viewBox="0 0 200 200" className="h-44 w-44">
              <circle cx="100" cy="100" r="90" fill="#064e3b" stroke="#10b981" strokeWidth="2" />
              <circle cx="100" cy="100" r="45" fill="none" stroke="#34d399" strokeDasharray="3 3" strokeOpacity="0.4" />
              <rect x="96" y="88" width="8" height="24" fill="#d97706" rx="1" />
              {(live ? live.balls : displayedResult!.balls)
                .filter((b) => b.wagonWheel)
                .slice(-80)
                .map((b, idx) => {
                  const rad = (b.wagonWheel!.angleDeg * Math.PI) / 180;
                  const dist = (b.wagonWheel!.distancePct / 100) * 88;
                  const x2 = 100 + Math.cos(rad) * dist;
                  const y2 = 100 + Math.sin(rad) * dist;
                  const color = b.outcome === 'SIX' ? '#f59e0b' : b.outcome === 'FOUR' ? '#38bdf8' : '#a7f3d0';
                  return (
                    <line
                      key={idx}
                      x1="100"
                      y1="100"
                      x2={x2}
                      y2={y2}
                      stroke={color}
                      strokeWidth={b.wagonWheel!.isBoundary ? 2 : 1}
                      strokeOpacity={0.8}
                    />
                  );
                })}
            </svg>
            <div className="mt-2 flex gap-3 text-[10px] text-slate-400">
              <span className="text-amber-400">● 6s</span>
              <span className="text-sky-400">● 4s</span>
              <span className="text-emerald-200">● 1-3s</span>
            </div>
          </div>
        </div>
      ) : null}

      {live && !displayedResult && <div className="hidden lg:block">{scorecard}</div>}
    </div>
  );
};
