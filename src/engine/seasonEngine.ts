import { applyTimeline, addLegends } from '../data/careerModes';
import {currentYear,dressingRoom,endReview,manager,objectives,renew} from './director'
import {bulletin} from './career'
import {recordPractice} from './pathways'
import {academy,evolve,gateIncome,settle,weekly} from './career'
import {logMatch} from './individuality'
import {calendar,domestic,aftermath,derby} from './club'
import {
  DifficultyLevel,
  Fixture,
  GameState,
  MatchResult,
  Player,
  StandingsRow,
  Team,
} from './types';
import { SeededRNG } from './rng';
import { accrueLiveBall, accrueLiveDismissal } from './battingStats';
import { accrueLiveBowlingBall, refreshBowlingFromStats } from './bowlingStats';
import { createInitialDatabase, autoPickPlayingXI } from '../data/dbLoader';
import { DIFFICULTY_MODIFIERS, validateXI, isSpinStyle, getPlayerOverall, getTeamStrength, recomputePurse } from './playerUtils';
import { syncPlayerRatingsFromCareerStats } from './statsRatingEngine';
import { getPhaseForDay, isTrainingDay, SEASON_SCHEDULE } from './clock';
import { simulateMatch, venueMatchesPlayed } from './matchEngine';
import { phaseOf } from './ballModel';
import { applyPostMatchCondition, ensureGroomingState, processDailyTeamCondition, processMonthlyDevelopment, processOffSeasonProgression, runOffSeasonCamp } from './trainingEngine';
import { evaluatePlayerTags } from './tags';
import { generateYouthIntake, processDailyScouting, syncFreeAgentPool } from './scoutingEngine';
import { fastForwardAuction, prepareRetentionPhase } from './auctionEngine';
import { createEmptySeasonStats } from './playerUtils';
import { processPlayerMoves } from './playerMoveEngine';
import { ALL_RATING_KEYS, getPlayerAttr } from './ratingLayers';
import { generateAiTradeOffers, autoRespondAiOffers, assignAiTrainingPlans, expireStaleTradeOffers } from './tradeEngine';
import { gameEvents } from './eventBus';
import { computeSeasonAwards, evaluateAchievements } from './legacyEngine';
import { pickContextualPressQuestion } from './pressPool';

export function createInitialStandings(teams: Record<string, Team>): StandingsRow[] {
  return Object.keys(teams).map((teamId) => ({
    teamId,
    played: 0,
    won: 0,
    lost: 0,
    noResult: 0,
    points: 0,
    runsFor: 0,
    oversFor: 0,
    runsAgainst: 0,
    oversAgainst: 0,
    nrr: 0,
    recentForm: [],
  }));
}

export function sortStandings(rows: StandingsRow[]): StandingsRow[] {
  return [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.nrr !== a.nrr) return b.nrr - a.nrr;
    return b.won - a.won;
  });
}

export function generateLeagueFixtures(teams: Record<string, Team>, rng: SeededRNG): Fixture[] {
  const ids = rng.shuffle(Object.keys(teams)); // 10 teams
  const pairings: { home: string; away: string }[] = [];
  const homeCount: Record<string, number> = {};
  for (const id of ids) homeCount[id] = 0;

  // 1. Single round-robin (45 matches: 9 per team)
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const tA = ids[i];
      const tB = ids[j];
      const aHome = homeCount[tA] <= homeCount[tB] ? (homeCount[tA] < 5 ? true : false) : false;
      if (aHome) {
        pairings.push({ home: tA, away: tB });
        homeCount[tA]++;
      } else {
        pairings.push({ home: tB, away: tA });
        homeCount[tB]++;
      }
    }
  }

  // 2. Add 25 more matches (5 per team: 2 groups of 5 + 5 cross-group) = 70 total (14 per team)
  // Assign home/away to balance every team as close to 7 home / 7 away as possible
  const extraPairs: [string, string][] = [];
  for (let i = 0; i < 5; i++) {
    for (let j = i + 1; j < 5; j++) extraPairs.push([ids[i], ids[j]]);
  }
  for (let i = 5; i < 10; i++) {
    for (let j = i + 1; j < 10; j++) extraPairs.push([ids[i], ids[j]]);
  }
  for (let i = 0; i < 5; i++) {
    extraPairs.push([ids[i], ids[i + 5]]);
  }

  for (const [tA, tB] of rng.shuffle(extraPairs)) {
    if (homeCount[tA] < homeCount[tB]) {
      pairings.push({ home: tA, away: tB });
      homeCount[tA]++;
    } else if (homeCount[tB] < homeCount[tA]) {
      pairings.push({ home: tB, away: tA });
      homeCount[tB]++;
    } else if (rng.chance(0.5)) {
      pairings.push({ home: tA, away: tB });
      homeCount[tA]++;
    } else {
      pairings.push({ home: tB, away: tA });
      homeCount[tB]++;
    }
  }

  const shuffled = rng.shuffle(pairings);
  const startDay = SEASON_SCHEDULE.LEAGUE_START;
  const totalDays = SEASON_SCHEDULE.LEAGUE_END - startDay; // 53 days for 70 matches

  return shuffled.map((pair, idx) => {
    const dayOffset = Math.floor((idx / shuffled.length) * totalDays);
    return {
      id: `fix_${idx + 1}`,
      matchNumber: idx + 1,
      day: startDay + dayOffset,
      stage: 'LEAGUE',
      homeTeamId: pair.home,
      awayTeamId: pair.away,
      venueId: teams[pair.home].homeVenueId,
      played: false,
    };
  });
}

export function createNewGame(options: {
  userTeamId: string;
  difficulty?: DifficultyLevel;
  seed?: number;
  startAtLeague?: boolean;
  careerMode?: GameState['careerMode'];
}): GameState {
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000_000);
  const rng = new SeededRNG(seed);
  const { teams, players, venues, domesticPoolIds } = createInitialDatabase(rng, options.userTeamId);

  const careerMode = options.careerMode ?? 'CLASSIC';
  const timeline = careerMode === 'TIMELINE';
  const startDay = timeline ? SEASON_SCHEDULE.LEAGUE_START : options.startAtLeague ? SEASON_SCHEDULE.PRE_SEASON_END : 1;
  const fixtures = generateLeagueFixtures(teams, rng);
  const standings = createInitialStandings(teams);

  const state: GameState = {
    version: 8,
    careerMode,
    saveId: `save_${Date.now()}`,
    saveName: `${teams[options.userTeamId].shortName} ${timeline ? 'Real Timeline 2027' : careerMode === 'LEGACY' ? 'Legacy' : 'Career'}`,
    seed,
    rngState: rng.getState(),
    difficulty: options.difficulty ?? 'NORMAL',
    userTeamId: options.userTeamId,
    clock: {
      day: startDay,
      seasonNumber: 1,
      year: careerMode === 'CLASSIC' ? 2026 : 2027,
      phase: getPhaseForDay(startDay),
    },
    teams,
    players,
    venues,
    domesticPoolIds,
    fixtures,
    standings,
    auction: {
      isActive: false,
      type: 'MINI',
      phase: 'COMPLETED',
      rtmRemainingByTeam: {},
      retainedByTeam: {},
      playerQueue: [],
      unsoldPool: [],
      currentPlayerId: null,
      currentBidCr: 0,
      highestBidderTeamId: null,
      bidHistory: [],
      passedTeamIds: [],
      timerSeconds: 10,
      soldLog: [],
      awaitingRtmTeamId: null,
    },
    scoutReports: {},
    shortlistIds: [],
    tradeProposals: [],
    inbox: [
      {
        id: 'msg_welcome',
        day: startDay,
        seasonNumber: 1,
        category: 'BOARD',
        title: `Welcome to ${teams[options.userTeamId].name}`,
        body: `The Board has appointed you as Head of Cricket Operations for ${teams[options.userTeamId].name}. Season objective: ${teams[
          options.userTeamId
        ].board.target.replace('_', ' ')}.`,
        isRead: false,
      },
    ],
    history: [],
    records: {
      highestTeamScore: null,
      highestIndividualScore: null,
      bestBowling: null,
      mostSeasonRuns: null,
      mostSeasonWickets: null,
    },
    achievements: [],
    tradeWindowOpen: !timeline,
    aiTradeOffersSeason: 0,
  };

  if (careerMode === 'LEGACY') addLegends(state, rng);
  if (timeline) {
    applyTimeline(state, rng);
  } else if (!options.startAtLeague) {
    prepareRetentionPhase(state, 'MEGA');
  }

  if (!timeline && options.startAtLeague) {
    prepareRetentionPhase(state, 'MINI');
    fastForwardAuction(state, rng);
  }

  manager(state)
  objectives(state)
  const welcome=state.inbox.find(x=>x.id==='msg_welcome')
  if(welcome)welcome.body='Your board at '+state.teams[state.userTeamId].name+' expects you to '+state.teams[state.userTeamId].board.target.replaceAll('_',' ').toLowerCase()+'. Targets are reviewed after each auction.'
  state.rngState = rng.getState();
  return state;
}

export function applyMatchResultToState(state: GameState, fixture: Fixture, result: MatchResult, rng: SeededRNG): void {
  fixture.played = true;
  fixture.result = result;

  // 1. Update Player Season & Career Stats
  const matchedPlayerIds = new Set<string>();
  const updateSide = (inn: MatchResult['innings1']) => {
    for (const b of inn.batters) {
      const p = state.players[b.playerId];
      if (p) matchedPlayerIds.add(p.id);
      if (b.isOut && b.fielderId && state.players[b.fielderId]) {
        const fp = state.players[b.fielderId];
        matchedPlayerIds.add(fp.id);
        if (b.dismissalType === 'CAUGHT') {
          fp.seasonStats.catches++;
          fp.careerStats.catches++;
          fp.seasonStats.mvpPoints += 4;
        } else if (b.dismissalType === 'STUMPED') {
          fp.seasonStats.stumpings++;
          fp.careerStats.stumpings++;
          fp.seasonStats.mvpPoints += 6;
        } else if (b.dismissalType === 'RUN_OUT') {
          fp.seasonStats.runOuts++;
          fp.careerStats.runOuts++;
          fp.seasonStats.mvpPoints += 6;
        }
      }
      if (b.balls === 0 && !b.isOut) continue;
      if (!p) continue;

      p.seasonStats.innings++;
      p.seasonStats.runs += b.runs;
      p.seasonStats.balls += b.balls;
      p.seasonStats.fours += b.fours;
      p.seasonStats.sixes += b.sixes;
      if (!b.isOut) p.seasonStats.notOuts++;
      if (b.runs >= 100) p.seasonStats.hundreds++;
      else if (b.runs >= 50) p.seasonStats.fifties++;
      if (b.runs > p.seasonStats.highScore) p.seasonStats.highScore = b.runs;
      p.seasonStats.mvpPoints += b.runs * 0.5 + b.fours * 0.5 + b.sixes * 1.5;

      p.careerStats.innings++;
      p.careerStats.runs += b.runs;
      p.careerStats.balls += b.balls;
      p.careerStats.fours += b.fours;
      p.careerStats.sixes += b.sixes;
      if (!b.isOut) p.careerStats.notOuts++;
      if (b.runs >= 100) p.careerStats.hundreds++;
      else if (b.runs >= 50) p.careerStats.fifties++;
      if (b.runs > p.careerStats.highScore) p.careerStats.highScore = b.runs;

      if (!state.records.highestIndividualScore || b.runs > state.records.highestIndividualScore.runs) {
        state.records.highestIndividualScore = { runs: b.runs, playerId: p.id, season: state.clock.seasonNumber };
      }
    }

    for (const bw of inn.bowlers) {
      const p = state.players[bw.playerId];
      if (!p) continue;
      matchedPlayerIds.add(p.id);
      if (bw.balls > 0) {
        p.seasonStats.bowlingInnings = (p.seasonStats.bowlingInnings ?? 0) + 1;
        p.careerStats.bowlingInnings = (p.careerStats.bowlingInnings ?? 0) + 1;
      }
      p.seasonStats.ballsBowled += bw.balls;
      p.seasonStats.oversBowled = Number((p.seasonStats.ballsBowled / 6).toFixed(1));
      p.seasonStats.runsConceded += bw.runs;
      p.seasonStats.wickets += bw.wickets;
      p.seasonStats.maidens += bw.maidens;
      if (bw.wickets >= 5) {
        p.seasonStats.fiveWickets = (p.seasonStats.fiveWickets ?? 0) + 1;
        p.careerStats.fiveWickets = (p.careerStats.fiveWickets ?? 0) + 1;
      } else if (bw.wickets >= 4) {
        p.seasonStats.fourWickets = (p.seasonStats.fourWickets ?? 0) + 1;
        p.careerStats.fourWickets = (p.careerStats.fourWickets ?? 0) + 1;
      }
      p.seasonStats.mvpPoints += bw.wickets * 14 + bw.maidens * 4;

      if (
        bw.wickets > p.seasonStats.bestBowlingWickets ||
        (bw.wickets === p.seasonStats.bestBowlingWickets && bw.runs < p.seasonStats.bestBowlingRuns)
      ) {
        p.seasonStats.bestBowlingWickets = bw.wickets;
        p.seasonStats.bestBowlingRuns = bw.runs;
      }

      p.careerStats.wickets += bw.wickets;
      p.careerStats.ballsBowled += bw.balls;
      p.careerStats.oversBowled = Number((p.careerStats.ballsBowled / 6).toFixed(1));
      p.careerStats.runsConceded += bw.runs;
      p.careerStats.maidens += bw.maidens;
      if (
        bw.wickets > p.careerStats.bestBowlingWickets ||
        (bw.wickets === p.careerStats.bestBowlingWickets && bw.runs < p.careerStats.bestBowlingRuns)
      ) {
        p.careerStats.bestBowlingWickets = bw.wickets;
        p.careerStats.bestBowlingRuns = bw.runs;
      }

      if (
        !state.records.bestBowling ||
        bw.wickets > state.records.bestBowling.wickets ||
        (bw.wickets === state.records.bestBowling.wickets && bw.runs < state.records.bestBowling.runs)
      ) {
        state.records.bestBowling = {
          wickets: bw.wickets,
          runs: bw.runs,
          playerId: p.id,
          season: state.clock.seasonNumber,
        };
      }
    }

    if (!state.records.highestTeamScore || inn.totalRuns > state.records.highestTeamScore.runs) {
      state.records.highestTeamScore = {
        runs: inn.totalRuns,
        wickets: inn.wickets,
        teamId: inn.battingTeamId,
        season: state.clock.seasonNumber,
      };
    }
  };

  updateSide(result.innings1);
  updateSide(result.innings2);

  // Live stat accrual: record every ball for both batter (vs pace/spin) and bowler (by phase).
  // T20 phase boundaries: PP = overs 0-5, Middle = 6-14, Death = 15+ (scaled when rain shortened the innings).
  const scheduled = [result.innings1.scheduledOvers ?? 20, result.innings2.scheduledOvers ?? 20];
  for (const ball of result.balls) {
    if (ball.innings > 2) continue;
    const striker = state.players[ball.batterId];
    const bowler = state.players[ball.bowlerId];
    const phase = phaseOf(ball.over, scheduled[ball.innings - 1]).key;

    // Batting accrual (wides do not count as balls faced).
    if (ball.extraType !== 'WIDE' && striker?.battingProfile && bowler) {
      const kind = isSpinStyle(bowler.bowlingStyle) ? 'spin' : 'pace';
      if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
        accrueLiveBall(striker, kind, 0, false, false);
      } else {
        accrueLiveBall(striker, kind, ball.runsBatter, ball.outcome === 'FOUR', ball.outcome === 'SIX');
        if (ball.isWicket && ball.dismissalType !== 'RUN_OUT') accrueLiveDismissal(striker, kind);
      }
    }

    // Bowling accrual (all balls including wides/no-balls; byes & leg-byes not charged to bowler).
    if (bowler?.bowlingProfile) {
      const isWicket = ball.isWicket && ball.dismissalType !== 'RUN_OUT';
      const isDot = ball.runsBatter === 0 && ball.runsExtras === 0 && !ball.isWicket &&
        ball.extraType !== 'WIDE' && ball.extraType !== 'NO_BALL' && ball.extraType !== 'BYE' && ball.extraType !== 'LEG_BYE';
      const runsConceded =
        ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE'
          ? 0
          : ball.runsBatter + ball.runsExtras;
      accrueLiveBowlingBall(bowler, phase, runsConceded, isWicket, isDot,
        ball.outcome === 'FOUR', ball.outcome === 'SIX',
        ball.extraType === 'WIDE', ball.extraType === 'NO_BALL');
    }

    // Grooming counters for uncapped/prospect players.
    if (striker?.grooming) {
      const g = striker.grooming;
      g.ballsFaced++;
      g.matchesPlayed = g.matchesPlayed; // no-op, set below per match
      const kind = isSpinStyle(bowler.bowlingStyle) ? 'spin' : 'pace';
      if (kind === 'spin') g.spinBallsFaced++; else g.paceBallsFaced++;
    }
    if (bowler?.grooming) {
      const g = bowler.grooming;
      g.ballsBowled++;
      if (phase === 'powerplay') g.ppBallsBowled++;
      else if (phase === 'deathOvers') { g.deathBallsBowled++; g.clutchBalls++; }
      else g.midBallsBowled++;
    }
  }

  for (const pid of matchedPlayerIds) {
    const p = state.players[pid];
    if (!p) continue;
    p.seasonStats.matches++;
    p.careerStats.matches++;
    syncPlayerRatingsFromCareerStats(p);
    if (p.bowlingProfile) refreshBowlingFromStats(p);
    if (p.grooming) p.grooming.matchesPlayed++;
  }

  // Post-match grooming growth for uncapped / prospect players.
  applyGroomingGrowth(state, result, matchedPlayerIds);
  if(!state.sacked&&[result.homeTeamId,result.awayTeamId].includes(state.userTeamId))currentYear(state)
  recordPractice(state,result)
  logMatch(state,result)
  aftermath(state,result,matchedPlayerIds)

  if (state.players[result.manOfTheMatchId]) {
    state.players[result.manOfTheMatchId].careerStats.momAwards++;
  }

  // 2. Update Standings (only for LEAGUE stage)
  if (fixture.stage === 'LEAGUE') {
    const updateRow = (teamId: string, batInn: MatchResult['innings1'], bowlInn: MatchResult['innings1']) => {
      const row = state.standings.find((r) => r.teamId === teamId);
      if (!row) return;
      row.played++;
      const won = result.winnerId === teamId;
      if (result.winnerId === null) {
        row.noResult++;
        row.points += 1;
        row.recentForm = [...row.recentForm.slice(-4), 'NR'];
      } else if (won) {
        row.won++;
        row.points += 2;
        row.recentForm = [...row.recentForm.slice(-4), 'W'];
      } else {
        row.lost++;
        row.recentForm = [...row.recentForm.slice(-4), 'L'];
      }
      row.runsFor += batInn.totalRuns;
      row.oversFor += batInn.wickets === 10 ? batInn.scheduledOvers ?? 20 : batInn.balls / 6;
      row.runsAgainst += bowlInn.totalRuns;
      row.oversAgainst += bowlInn.wickets === 10 ? bowlInn.scheduledOvers ?? 20 : bowlInn.balls / 6;

      const rateFor = row.oversFor > 0 ? row.runsFor / row.oversFor : 0;
      const rateAgainst = row.oversAgainst > 0 ? row.runsAgainst / row.oversAgainst : 0;
      row.nrr = Number((rateFor - rateAgainst).toFixed(3));
    };

    const inn1BatId = result.innings1.battingTeamId;
    const inn2BatId = result.innings2.battingTeamId;
    updateRow(inn1BatId, result.innings1, result.innings2);
    updateRow(inn2BatId, result.innings2, result.innings1);
  }

  // 3. Post-match condition, finances (home gate receipts), board confidence
  const homeTeam = state.teams[fixture.homeTeamId];
  const awayTeam = state.teams[fixture.awayTeamId];
  if (homeTeam) {
    applyPostMatchCondition(homeTeam, state.players, result.winnerId === homeTeam.id, rng, result, state);
    for (const pid of homeTeam.squadIds) {
      if (state.players[pid]) evaluatePlayerTags(state.players[pid], state.clock.seasonNumber);
    }
    const gate=gateIncome(homeTeam,derby(homeTeam.id,awayTeam.id));
    homeTeam.finances.ticketRevenueCr = Number((homeTeam.finances.ticketRevenueCr + gate).toFixed(2));
    homeTeam.finances.clubBalanceCr = Number((homeTeam.finances.clubBalanceCr + gate).toFixed(2));
  }
  if (awayTeam) {
    applyPostMatchCondition(awayTeam, state.players, result.winnerId === awayTeam.id, rng, result, state);
    for (const pid of awayTeam.squadIds) {
      if (state.players[pid]) evaluatePlayerTags(state.players[pid], state.clock.seasonNumber);
    }
  }

  const userWon = result.winnerId === state.userTeamId;
  const userPlayed = fixture.homeTeamId === state.userTeamId || fixture.awayTeamId === state.userTeamId;
  if (userPlayed) {
    const userTeam = state.teams[state.userTeamId];
    const oppId = fixture.homeTeamId === state.userTeamId ? fixture.awayTeamId : fixture.homeTeamId;
    const oppTeam = state.teams[oppId];
    const ownStrength = getTeamStrength(userTeam, state.players).overall;
    const oppStrength = oppTeam ? getTeamStrength(oppTeam, state.players).overall : ownStrength;
    const expected = 1 / (1 + Math.pow(10, (oppStrength - ownStrength) / 15));
    const matchOutcome = result.winnerId === null ? 0.5 : userWon ? 1 : 0;
    const lossMult = matchOutcome < expected ? DIFFICULTY_MODIFIERS[state.difficulty ?? 'NORMAL'].boardLossMult : 1;
    const delta = Number((8 * (matchOutcome - expected) * lossMult).toFixed(1));

    userTeam.board.confidence = Math.max(5, Math.min(99, Number((userTeam.board.confidence + delta + (userTeam.board.fanMood-50)/80).toFixed(1))));
    userTeam.board.fanMood = Math.max(15, Math.min(99, userTeam.board.fanMood + (userWon ? 4 : -3)));
    gameEvents.emit('BOARD_CONFIDENCE_CHANGED', {
      teamId: userTeam.id,
      confidence: userTeam.board.confidence,
      delta,
    });

    if (fixture.stage === 'LEAGUE') {
      if (userTeam.board.ultimatum) {
        const ult = userTeam.board.ultimatum;
        ult.matchesLeft -= 1;
        if (userWon) ult.winsSoFar += 1;
        if (ult.winsSoFar >= ult.winsNeeded) {
          userTeam.board.ultimatum = null;
          userTeam.board.confidence = Math.max(40, userTeam.board.confidence + 8);
          state.inbox.unshift({
            id: `msg_ult_pass_${state.clock.day}`,
            day: state.clock.day,
            seasonNumber: state.clock.seasonNumber,
            category: 'BOARD',
            title: 'Board Ultimatum Survived',
            body: `Strong results saved your job — the board has lifted the ultimatum.`,
            isRead: false,
          });
        } else if (ult.matchesLeft <= 0) {
          userTeam.board.ultimatum = null;
          triggerSackingAndJobOffers(state, rng, 'You failed to hit the 3-win board ultimatum.');
        }
      } else if (!state.sacked && currentYear(state).games>=5 && userTeam.board.confidence < 30) {
        userTeam.board.warningsIssued += 1;
        userTeam.board.ultimatum = { matchesLeft: 5, winsNeeded: 3, winsSoFar: 0 };
        state.inbox.unshift({
          id: `msg_ult_warn_${state.clock.day}`,
          day: state.clock.day,
          seasonNumber: state.clock.seasonNumber,
          category: 'BOARD',
          title: 'Board Ultimatum: 3 Wins in 5 Matches',
          body: `Board confidence has fallen to ${Math.round(userTeam.board.confidence)}%. Win at least 3 of your next 5 league matches or face dismissal.`,
          isRead: false,
        });
      }
    }
  }

  dressingRoom(state,result,matchedPlayerIds)
  // 4. Advance Playoff bracket if applicable
  handlePlayoffProgression(state, fixture, result);
  evaluateAchievements(state, { matchResult: result });

  // Trim balls[] to keep save size compact (< 3 MB): drop for AI matches, keep last 3 user matches
  if (!userPlayed) {
    result.balls = [];
  } else {
    const userPlayedFixtures = state.fixtures.filter(
      (f) => f.played && f.result && (f.homeTeamId === state.userTeamId || f.awayTeamId === state.userTeamId)
    );
    if (userPlayedFixtures.length > 3) {
      for (const oldFix of userPlayedFixtures.slice(0, userPlayedFixtures.length - 3)) {
        if (oldFix.result) oldFix.result.balls = [];
      }
    }
  }

  gameEvents.emit('MATCH_PLAYED', {
    matchId: fixture.id,
    winnerId: result.winnerId,
    seasonNumber: state.clock.seasonNumber,
  });
}

function triggerSackingAndJobOffers(state: GameState, rng: SeededRNG, reason: string): void {
  if(state.sacked)return
  manager(state).dismissals++
  delete manager(state).renewal
  bulletin(state,state.teams[state.userTeamId].name+' dismiss their manager',reason)
  state.sacked = true;
  const candidates = rng
    .shuffle(Object.values(state.teams).filter((t) => t.id !== state.userTeamId))
    .slice(0, rng.int(1, 3));
  state.jobOffers = candidates.map((t) => ({ teamId: t.id, target: t.board.target }));
  state.inbox.unshift({
    id: `msg_sacked_${state.clock.seasonNumber}_${state.clock.day}`,
    day: state.clock.day,
    seasonNumber: state.clock.seasonNumber,
    category: 'BOARD',
    title: 'Relieved of Duties — New Club Offers',
    body: `${reason} Rival franchises have approached you with offers to take over.`,
    isRead: false,
    actionRequired: true,
    jobOfferTeamIds: candidates.map((t) => t.id),
  });
}

function handlePlayoffProgression(state: GameState, fixture: Fixture, result: MatchResult): void {
  if (fixture.stage === 'QUALIFIER_1') {
    const loserId = result.winnerId === fixture.homeTeamId ? fixture.awayTeamId : fixture.homeTeamId;
    const q2 = state.fixtures.find((f) => f.stage === 'QUALIFIER_2');
    if (q2 && result.winnerId) {
      q2.homeTeamId = loserId;
    }
    const finalFix = state.fixtures.find((f) => f.stage === 'FINAL');
    if (finalFix && result.winnerId) {
      finalFix.homeTeamId = result.winnerId;
    }
  } else if (fixture.stage === 'ELIMINATOR') {
    const q2 = state.fixtures.find((f) => f.stage === 'QUALIFIER_2');
    if (q2 && result.winnerId) {
      q2.awayTeamId = result.winnerId;
    }
  } else if (fixture.stage === 'QUALIFIER_2') {
    const finalFix = state.fixtures.find((f) => f.stage === 'FINAL');
    if (finalFix && result.winnerId) {
      finalFix.awayTeamId = result.winnerId;
    }
  } else if (fixture.stage === 'FINAL' && result.winnerId) {
    const champ = state.teams[result.winnerId];
    const runnerUpId = result.winnerId === fixture.homeTeamId ? fixture.awayTeamId : fixture.homeTeamId;
    if (champ) {
      champ.titles++;
      champ.finances.prizeMoneyCr += 20;
      champ.finances.clubBalanceCr += 20;
    }
    if (state.teams[runnerUpId]) {
      state.teams[runnerUpId].finances.prizeMoneyCr += 12.5;
      state.teams[runnerUpId].finances.clubBalanceCr += 12.5;
    }
  }
}

export function generatePlayoffFixturesIfNeeded(state: GameState): void {
  const hasPlayoffs = state.fixtures.some((f) => f.stage === 'QUALIFIER_1');
  if (hasPlayoffs) return;

  const sorted = sortStandings(state.standings);
  const t1 = sorted[0].teamId;
  const t2 = sorted[1].teamId;
  const t3 = sorted[2].teamId;
  const t4 = sorted[3].teamId;

  const playoffs: Fixture[] = [
    {
      id: `fix_q1_s${state.clock.seasonNumber}`,
      matchNumber: 71,
      day: SEASON_SCHEDULE.Q1_DAY,
      stage: 'QUALIFIER_1',
      homeTeamId: t1,
      awayTeamId: t2,
      venueId: state.teams[t1].homeVenueId,
      played: false,
    },
    {
      id: `fix_elim_s${state.clock.seasonNumber}`,
      matchNumber: 72,
      day: SEASON_SCHEDULE.ELIMINATOR_DAY,
      stage: 'ELIMINATOR',
      homeTeamId: t3,
      awayTeamId: t4,
      venueId: state.teams[t3].homeVenueId,
      played: false,
    },
    {
      id: `fix_q2_s${state.clock.seasonNumber}`,
      matchNumber: 73,
      day: SEASON_SCHEDULE.Q2_DAY,
      stage: 'QUALIFIER_2',
      homeTeamId: t2, // updated after Q1
      awayTeamId: t3, // updated after Elim
      venueId: 'ven_eden',
      played: false,
    },
    {
      id: `fix_final_s${state.clock.seasonNumber}`,
      matchNumber: 74,
      day: SEASON_SCHEDULE.FINAL_DAY,
      stage: 'FINAL',
      homeTeamId: t1, // updated after Q1
      awayTeamId: t2, // updated after Q2
      venueId: 'ven_narendramodi',
      played: false,
    },
  ];
  state.fixtures.push(...playoffs);

  state.inbox.unshift({
    id: `msg_playoffs_${state.clock.seasonNumber}`,
    day: state.clock.day,
    seasonNumber: state.clock.seasonNumber,
    category: 'MATCH',
    title: 'Playoffs Bracket Confirmed!',
    body: `Top 4 qualified: ${state.teams[t1].shortName}, ${state.teams[t2].shortName}, ${state.teams[t3].shortName}, ${state.teams[t4].shortName}.`,
    isRead: false,
  });
}

export function advanceSingleDay(
  state: GameState,
  autoSimUserMatch = false,
  /** Interactive play: stop at the end of the season so the manager can work through the off-season. */
  pauseForOffSeason = false,
): {
  pendingUserMatchFixtureId: string | null;
} {
  // The calendar is frozen while the off-season is being worked through.
  if (state.offSeason || (pauseForOffSeason&&state.sacked)) return { pendingUserMatchFixtureId: null };
  const rng = new SeededRNG(state.rngState);

  // If today has an unplayed user match and not autoSimUserMatch, pause and notify UI
  const userMatchToday = state.fixtures.find(
    (f) =>
      !f.played &&
      f.day === state.clock.day &&
      (f.homeTeamId === state.userTeamId || f.awayTeamId === state.userTeamId)
  );
  if (userMatchToday && !autoSimUserMatch) {
    return { pendingUserMatchFixtureId: userMatchToday.id };
  }

  // Sim all unplayed matches scheduled for today
  const todaysMatches = state.fixtures.filter((f) => !f.played && f.day === state.clock.day);
  for (const fix of todaysMatches) {
    const home = state.teams[fix.homeTeamId];
    const away = state.teams[fix.awayTeamId];
    const venue = state.venues[fix.venueId] ?? Object.values(state.venues)[0];
    if (!home || !away || !venue) continue;

    // Ensure AI teams have a healthy, valid XI.
    // The user's XI is NEVER auto-picked here — only via the "Auto Pick Optimal XI" button in Squad screen.
    for (const t of [home, away]) {
      // A fully automatic sim (autoSimUserMatch) also repairs an invalid user XI (e.g. a fresh injury) rather than crashing.
      const needsAutoPick =
        t.id !== state.userTeamId || (autoSimUserMatch && [t.playingXIIds,t.batFirstXIIds,t.bowlFirstXIIds].some(ids=>validateXI(t,state.players,ids??t.playingXIIds).length>0));
      if (needsAutoPick) {
        const sel = autoPickPlayingXI(t, state.players);
        t.playingXIIds = sel.playingXIIds;
        t.impactPlayerIds = sel.impactPlayerIds;
        t.batFirstXIIds = [...sel.playingXIIds];
        t.batFirstImpactIds = [...sel.impactPlayerIds];
        t.bowlFirstXIIds = [...sel.playingXIIds];
        t.bowlFirstImpactIds = [...sel.impactPlayerIds];
        t.captainId = sel.captainId;
        t.viceCaptainId = sel.viceCaptainId;
        t.wicketkeeperId = sel.wicketkeeperId;
      }
    }

    const res = simulateMatch({
      matchId: fix.id,
      seasonNumber: state.clock.seasonNumber,
      stage: fix.stage,
      homeTeam: home,
      awayTeam: away,
      venue,
      players: state.players,
      rng,
      venueMatchesPlayed: venueMatchesPlayed(state.fixtures, fix.venueId),
    });
    applyMatchResultToState(state, fix, res, rng);
  }

  // Daily recovery & training condition (runs every day including off-season)
  processDailyTeamCondition(state, rng);
  if (state.clock.day % 30 === 0) {
    processMonthlyDevelopment(state, rng);
  }
  processDailyScouting(state, rng);

  // Periodic press conference every 14 days during league (20+ contextual question pool)
  if (state.clock.phase === 'LEAGUE' && state.clock.day % 14 === 0) {
    const q = pickContextualPressQuestion(state, rng);
    state.inbox.unshift({
      id: `msg_press_${state.clock.seasonNumber}_${state.clock.day}`,
      day: state.clock.day,
      seasonNumber: state.clock.seasonNumber,
      category: 'MEDIA',
      title: q.title,
      body: q.body + (state.inbox.find(x=>x.conversationPlayerId&&x.seasonNumber===state.clock.seasonNumber) ? ' Reporters also want to know how you are handling recent player concerns.' : ''),
      isRead: false,
      actionRequired: false,
      pressOptions: q.options,
    });
  }

  // Advance day
  state.clock.day += 1;
  calendar(state)
  if(state.clock.day%7===0 && state.clock.day<=77){domestic(state);weekly(state)}
  const oldPhase = state.clock.phase;
  const newPhase = getPhaseForDay(state.clock.day);
  state.clock.phase = newPhase;

  if (oldPhase !== newPhase) {
    gameEvents.emit('PHASE_CHANGED', { oldPhase, newPhase, seasonNumber: state.clock.seasonNumber });
    if (newPhase === 'PLAYOFFS') {
      generatePlayoffFixturesIfNeeded(state);
    }
    if (newPhase === 'LEAGUE') {
      if(!state.sacked){renew(state);state.jobOffers=[]}
      state.tradeWindowOpen = false;
    }
  }

  // If leaving retention/auction day and auction wasn't completed, fast-forward it
  if (state.clock.day > SEASON_SCHEDULE.AUCTION_DAY && state.auction.isActive) {
    fastForwardAuction(state, rng);
  }

  // End of season rollover
  if (state.clock.day >= SEASON_SCHEDULE.SEASON_END_DAY) {
    if (pauseForOffSeason) beginOffSeason(state, rng);
    else finalizeSeasonAndStartNext(state, rng);
  }

  // AI trade window activity: auto-respond to offers addressed to AI teams each day,
  // and generate fresh fair offers once per season at the start of pre-season.
  expireStaleTradeOffers(state);
  if (state.tradeWindowOpen) {
    autoRespondAiOffers(state, rng);
    generateAiTradeOffers(state, rng); // self rate-limited: a new round every few days
  }
  processPlayerMoves(state, rng); // player trade/release requests & franchise approaches (self rate-limited)

  state.rngState = rng.getState();
  return { pendingUserMatchFixtureId: null };
}

interface SeasonCloseContext {
  champId: string;
  orangeCapId?: string;
  purpleCapId?: string;
}

/** Part 1: archive the season, awards, board verdict, finances. No player development yet. */
function closeSeason(state: GameState, rng: SeededRNG): SeasonCloseContext {
  const finalFix = state.fixtures.find((f) => f.stage === 'FINAL');
  const champId = finalFix?.result?.winnerId ?? sortStandings(state.standings)[0].teamId;
  const runnerUpId =
    finalFix && finalFix.result?.winnerId
      ? finalFix.result.winnerId === finalFix.homeTeamId
        ? finalFix.awayTeamId
        : finalFix.homeTeamId
      : sortStandings(state.standings)[1].teamId;

  const allPlayers = Object.values(state.players).filter((p) => !p.isRetired);
  const orangeCap = [...allPlayers].sort((a, b) => b.seasonStats.runs - a.seasonStats.runs)[0];
  const purpleCap = [...allPlayers].sort((a, b) => b.seasonStats.wickets - a.seasonStats.wickets)[0];
  const mvp = [...allPlayers].sort((a, b) => b.seasonStats.mvpPoints - a.seasonStats.mvpPoints)[0];

  const sorted = sortStandings(state.standings);
  const userPos = sorted.findIndex((r) => r.teamId === state.userTeamId) + 1;
  const awards = computeSeasonAwards(allPlayers);

  (state.archive??=[]).push({season:state.clock.seasonNumber,table:state.standings.map(row=>({...row})),champion:champId})
  // Increment careerStats.titles for championship squad & careerStats.seasons + seasonHistory
  const champTeam = state.teams[champId];
  if (champTeam) {
    for (const pid of champTeam.squadIds) {
      if (state.players[pid]) state.players[pid].careerStats.titles += 1;
    }
  }
  for (const p of Object.values(state.players)) {
    evaluatePlayerTags(p, state.clock.seasonNumber);
    // A free agent with no appearances has no franchise season to archive.
    if ((!p.isRetired && p.contract.teamId) || p.seasonStats.matches) {
      if(p.seasonStats.matches) p.careerStats.seasons += 1;
      if (!p.seasonHistory) p.seasonHistory = [];
      p.seasonHistory.push({
        seasonNumber: state.clock.seasonNumber,
        teamId: p.contract.teamId,
        ovrAtEnd: getPlayerOverall(p),
        matches: p.seasonStats.matches,
        runs: p.seasonStats.runs,
        balls: p.seasonStats.balls,
        wickets: p.seasonStats.wickets,
        economy:
          p.seasonStats.ballsBowled > 0
            ? Number((p.seasonStats.runsConceded / (p.seasonStats.ballsBowled / 6)).toFixed(2))
            : 0,
        strikeRate:
          p.seasonStats.balls > 0
            ? Number(((p.seasonStats.runs / p.seasonStats.balls) * 100).toFixed(1))
            : 0,
        mvpPoints: p.seasonStats.mvpPoints,
        stats:p.seasonStats.matches?structuredClone(p.seasonStats):undefined,
      });
    }
  }

  const playoffResults = state.fixtures
    .filter((f) => f.played && f.result && f.stage !== 'LEAGUE')
    .map((f) => ({
      stage: f.stage,
      homeTeamId: f.homeTeamId,
      awayTeamId: f.awayTeamId,
      winnerId: f.result!.winnerId ?? '',
      summary: f.result!.marginText ?? '',
    }));

  state.history.push({
    seasonNumber: state.clock.seasonNumber,
    championTeamId: champId,
    runnerUpTeamId: runnerUpId,
    orangeCapPlayerId: orangeCap?.id ?? '',
    orangeCapRuns: orangeCap?.seasonStats.runs ?? 0,
    purpleCapPlayerId: purpleCap?.id ?? '',
    purpleCapWickets: purpleCap?.seasonStats.wickets ?? 0,
    mvpPlayerId: mvp?.id ?? '',
    userFinishPosition: userPos,
    ...awards,
    standings: sorted.map((r) => ({ ...r })),
    playoffResults,
  });

  evaluateAchievements(state);

  // Update season records
  if (orangeCap && (!state.records.mostSeasonRuns || orangeCap.seasonStats.runs > state.records.mostSeasonRuns.runs)) {
    state.records.mostSeasonRuns = {
      runs: orangeCap.seasonStats.runs,
      playerId: orangeCap.id,
      season: state.clock.seasonNumber,
    };
  }
  if (
    purpleCap &&
    (!state.records.mostSeasonWickets || purpleCap.seasonStats.wickets > state.records.mostSeasonWickets.wickets)
  ) {
    state.records.mostSeasonWickets = {
      wickets: purpleCap.seasonStats.wickets,
      playerId: purpleCap.id,
      season: state.clock.seasonNumber,
    };
  }

  // Board evaluation, secondary objectives, reputation & job offers
  const userTeam = state.teams[state.userTeamId];
  const targetTier =
    userTeam.board.target === 'WIN_TITLE'
      ? 1
      : userTeam.board.target === 'MAKE_PLAYOFFS'
      ? 2
      : userTeam.board.target === 'MID_TABLE'
      ? 3
      : 4;
  const actualTier = champId === userTeam.id ? 1 : userPos <= 4 ? 2 : userPos <= 6 ? 3 : 4;
  const youthPlayed=userTeam.squadIds.some(id=>state.players[id]?.age<=23&&state.players[id].seasonStats.matches>=6)
  const tiersMissed = userTeam.board.target==='DEVELOP_YOUTH'?Number(!youthPlayed):Math.max(0, actualTier - targetTier);
  const lossMult = DIFFICULTY_MODIFIERS[state.difficulty ?? 'NORMAL'].boardLossMult;
  const primaryDelta = tiersMissed === 0 ? 15 : -12 * tiersMissed * lossMult;

  const uncappedObjMet = userTeam.squadIds.some(
    (id) => state.players[id]?.isUncapped && state.players[id].seasonStats.matches >= 8
  );
  const budgetObjMet = userTeam.finances.purseRemainingCr >= 0 && userTeam.finances.clubBalanceCr >= 20;
  const secondaryDelta = (uncappedObjMet ? 5 : -5) + (budgetObjMet ? 5 : -5);

  userTeam.board.confidence = Math.max(
    5,
    Math.min(99, Number((userTeam.board.confidence + primaryDelta + secondaryDelta).toFixed(1)))
  );
  userTeam.board.missedTargetsStreak = tiersMissed > 0 ? (userTeam.board.missedTargetsStreak ?? 0) + 1 : 0;

  const seasonScore = Math.max(10, Math.min(100, 100 - (userPos - 1) * 9 + (champId === userTeam.id ? 15 : 0)));
  state.managerReputation = Number((0.7 * (state.managerReputation ?? 50) + 0.3 * seasonScore).toFixed(1));

  if (userTeam.board.missedTargetsStreak >= 2 && userTeam.board.confidence < 25) {
    triggerSackingAndJobOffers(state, rng, 'Repeated missed board targets with low confidence led to dismissal.');
  } else if (!state.sacked&&state.managerReputation >= 72) {
    const offerTeams = rng
      .shuffle(Object.values(state.teams).filter((t) => t.id !== state.userTeamId))
      .slice(0, rng.int(1, 3));
    state.jobOffers = offerTeams.map((t) => ({ teamId: t.id, target: t.board.target }));
    if (offerTeams.length > 0) {
      state.inbox.unshift({
        id: `msg_offers_${state.clock.seasonNumber}`,
        day: state.clock.day,
        seasonNumber: state.clock.seasonNumber,
        category: 'BOARD',
        title: 'Franchise Job Offers',
        body: `Your strong reputation (${state.managerReputation}/100) attracted offers from: ${offerTeams.map((t) => t.name).join(', ')}.`,
        isRead: false,
        actionRequired: true,
        jobOfferTeamIds: offerTeams.map((t) => t.id),
      });
    }
  }

  endReview(state,userPos,champId)
  for(const t of Object.values(state.teams))for(const id of t.squadIds){
    const player=state.players[id]
    if(player&&!player.isRetired){
      evolve(state,player,t)
    }
  }
  // Annual financial settlement (full net, growing upkeep/staff wages, brand/position revenues, 150 Cr dividend cap)
  const maxBrand = Math.max(1, ...Object.values(state.teams).map((tm) => tm.board.brandValueCr));
  const posByTeam = new Map<string, number>();
  sorted.forEach((row, idx) => posByTeam.set(row.teamId, idx + 1));

  for (const t of Object.values(state.teams)) {
    const pos = posByTeam.get(t.id) ?? 6;
    const posMult = 1 + (5.5 - pos) * 0.04;
    t.finances.facilityUpkeepCr = computeFacilityUpkeep(t.facilities);
    for (const st of t.staff) {
      st.salaryCr = Number(Math.max(st.salaryCr, computeStaffSalary(st.rating)).toFixed(2));
    }
    t.finances.staffWagesCr = Number(t.staff.reduce((s, st) => s + st.salaryCr, 0).toFixed(2));

    const net =
      t.finances.centralRightsCr +
      t.finances.sponsorRevenueCr +
      t.finances.merchandiseCr +
      // Gate receipts have already been posted on match day.
      (settle(state,t)??0) +
      t.finances.prizeMoneyCr -
      t.finances.playerWagesCr -
      t.finances.staffWagesCr -
      t.finances.facilityUpkeepCr;
    t.finances.clubBalanceCr = Number(Math.max(0, t.finances.clubBalanceCr + net).toFixed(2));
    if (t.finances.clubBalanceCr > ECONOMY_CONFIG.ownerDividendCapCr) {
      t.finances.clubBalanceCr = ECONOMY_CONFIG.ownerDividendCapCr;
    }

    // Next season's central rights & sponsor revenue scale with league finish & brand value
    t.finances.sponsorRevenueCr = Number(
      (ECONOMY_CONFIG.baseSponsorCr * (.9+t.board.fanMood/500) * (0.7 + 0.6 * (t.board.brandValueCr / maxBrand))).toFixed(2)
    );
    t.finances.centralRightsCr = Number((ECONOMY_CONFIG.baseCentralRightsCr * posMult).toFixed(2));
    t.finances.ticketRevenueCr = 0;
    t.finances.prizeMoneyCr = 0;
  }

  return { champId, orangeCapId: orangeCap?.id, purpleCapId: purpleCap?.id };
}

/**
 * Part 2: finalize in-season XP, age everyone, retire the old, run each squad's off-season camp,
 * bring in the youth intake. Returns the names of the retired players.
 */
function runOffSeasonProgression(state: GameState, rng: SeededRNG): string[] {
  processMonthlyDevelopment(state, rng);
  const retired = processOffSeasonProgression(state, rng);
  if(retired.length)bulletin(state,'Retirement roundup',retired.length+' retire, including '+retired.slice(0,5).join(', ')+'.')

  // AI squads assign their own training; the user's plans are whatever the manager chose.
  for (const t of Object.values(state.teams)) {
    if (t.isUserControlled) continue;
    assignAiTrainingPlans(t, state.players);
  }
  runOffSeasonCamp(state, rng);

  academy(state,generateYouthIntake(state, rng, Math.max(26, retired.length)));
  offSeasonGrooming(state);
  return retired;
}

/** Part 3: contracts tick, new season clock/fixtures, retention window, announcements. */
function startNextSeason(
  state: GameState,
  rng: SeededRNG,
  ctx: SeasonCloseContext,
  retired: string[],
  userSquadBefore: Set<string>,
): void {
  // Offers and requests from the off-season market lapse with the old season.
  for (const tr of state.tradeProposals) if (tr.status === 'PENDING') tr.status = 'EXPIRED';
  for (const r of state.moveRequests ?? []) if (r.status === 'PENDING') { r.status = 'EXPIRED'; r.resolution = 'The season moved on.'; }

  const champId = ctx.champId;
  const orangeCap = ctx.orangeCapId ? state.players[ctx.orangeCapId] : undefined;
  const purpleCap = ctx.purpleCapId ? state.players[ctx.purpleCapId] : undefined;

  for (const p of Object.values(state.players)) {
    if (p.contract.teamId && p.contract.yearsRemaining > 0) {
      // A contract that reaches 0 has EXPIRED, but the player stays on the squad until the retention
      // window decides: renew (MINI) / retain (MEGA) or release to the auction with RTM rights.
      // (Previously they were stripped here, before retention, and simply vanished.)
      p.contract.yearsRemaining -= 1;
    }
    p.talk=undefined;p.absence=undefined;p.load=[];p.riskDays=0;
    p.seasonStats = createEmptySeasonStats();
  }

  // Start Next Season
  state.clock.seasonNumber += 1;
  state.clock.year += 1;
  state.clock.day = 1;
  for(const team of Object.values(state.teams))team.run=0;
  state.clock.phase = 'RETENTION_WINDOW';
  state.tradeWindowOpen = true;

  state.fixtures = generateLeagueFixtures(state.teams, rng);
  state.standings = createInitialStandings(state.teams);

  const isMega = state.clock.seasonNumber % 3 === 1;
  prepareRetentionPhase(state, isMega ? 'MEGA' : 'MINI');
  syncFreeAgentPool(state);

  // Tell the manager who retired — retirees used to just disappear without a word.
  if (retired.length > 0) {
    const retiredPlayers = Object.values(state.players).filter((p) => p.isRetired && retired.includes(p.name));
    const mine = retiredPlayers.filter((p) => p.previousTeamId === state.userTeamId || userSquadBefore.has(p.id));
    const notable = retiredPlayers
      .filter((p) => !mine.includes(p) && (p.hallOfFame || p.careerStats.matches >= 60))
      .sort((a, b) => b.careerStats.matches - a.careerStats.matches)
      .slice(0, 6);
    const line = (p: Player) => `${p.name} (${p.age}, ${p.careerStats.matches} matches, ${p.careerStats.runs} runs, ${p.careerStats.wickets} wkts)`;
    state.inbox.unshift({
      id: `msg_retirements_${state.clock.seasonNumber}`,
      day: 1,
      seasonNumber: state.clock.seasonNumber,
      category: 'AWARD',
      title: `Retirements: ${retired.length} players hang up their boots`,
      body:
        (mine.length ? `From your squad: ${mine.map(line).join('; ')}. ` : 'None of your squad retired. ') +
        (notable.length ? `Also retiring: ${notable.map(line).join('; ')}.` : ''),
      isRead: false,
    });
  }

  state.inbox.unshift({
    id: `msg_season_summary_${state.clock.seasonNumber}`,
    day: 1,
    seasonNumber: state.clock.seasonNumber,
    category: 'AWARD',
    title: `Season ${state.clock.seasonNumber - 1} Wrap: ${state.teams[champId].shortName} Champions!`,
    body: `Champions: ${state.teams[champId].name}. Orange Cap: ${orangeCap?.name} (${orangeCap?.seasonStats.runs ?? 0} runs). Purple Cap: ${purpleCap?.name} (${purpleCap?.seasonStats.wickets ?? 0} wkts). ${retired.length} players retired. Welcome to Season ${state.clock.seasonNumber}!`,
    isRead: false,
  });
}

/** Headless / auto-sim: runs the whole rollover in one go using the user's current training plans. */
export function finalizeSeasonAndStartNext(state: GameState, rng: SeededRNG): void {
  const ctx = closeSeason(state, rng);
  const userSquadBefore = new Set(state.teams[state.userTeamId]?.squadIds ?? []);
  const retired = runOffSeasonProgression(state, rng);
  startNextSeason(state, rng, ctx, retired, userSquadBefore);
}

/* ------------------------- interactive off-season (REVIEW -> FOCUS -> REPORT) ------------------------- */

/** Closes the season but pauses the calendar so the manager can review, plan the camp and read the results. */
export function beginOffSeason(state: GameState, rng: SeededRNG): void {
  const ctx = closeSeason(state, rng);
  state.offSeason = {
    stage: 'REVIEW',
    seasonNumber: state.clock.seasonNumber,
    championTeamId: ctx.champId,
    orangeCapPlayerId: ctx.orangeCapId,
    purpleCapPlayerId: ctx.purpleCapId,
    userSquadBefore: [...(state.teams[state.userTeamId]?.squadIds ?? [])],
  };
  state.clock.phase = 'OFF_SEASON';
  // The trade window stays open for the whole off-season (and through retention until the auction starts).
  state.tradeWindowOpen = true;
  state.inbox.unshift({
    id: `msg_offseason_${state.clock.seasonNumber}`,
    day: state.clock.day,
    seasonNumber: state.clock.seasonNumber,
    category: 'BOARD',
    title: 'Off-season has begun',
    body: 'Review your players\' seasons, set each player\'s camp focus, then read the camp results before retention. The trade window is open: swap, buy and sell players now. Open "Off-Season" in the menu.',
    isRead: false,
    actionRequired: true,
  });
}

/** The calendar is frozen in the off-season, so the market gets a round of activity at each step. */
function offSeasonMarketRound(state: GameState, rng: SeededRNG): void {
  expireStaleTradeOffers(state);
  autoRespondAiOffers(state, rng);
  generateAiTradeOffers(state, rng, true);
  processPlayerMoves(state, rng, true);
}

/** Moves the off-season one step forward. Returns true once the next season has started. */
export function advanceOffSeason(state: GameState, rng: SeededRNG): boolean {
  const off = state.offSeason;
  if (!off) return false;

  if (off.stage === 'REVIEW') {
    off.stage = 'FOCUS';
    offSeasonMarketRound(state, rng);
    return false;
  }

  if (off.stage === 'FOCUS') {
    const team = state.teams[state.userTeamId];
    const before = new Map<string, { ovr: number; age: number; attrs: Record<string, number>; tags: string[] }>();
    for (const pid of team.squadIds) {
      const p = state.players[pid];
      if (!p) continue;
      const attrs: Record<string, number> = {};
      for (const k of ALL_RATING_KEYS) attrs[k] = getPlayerAttr(p, k);
      before.set(pid, { ovr: getPlayerOverall(p), age: p.age, attrs, tags: (p.tags ?? []).map((t) => t.id) });
    }
    const plans = { ...team.trainingPlans };
    const retired = runOffSeasonProgression(state, rng);
    off.retiredNames = retired;
    off.report = [...before.entries()].map(([pid, b]) => {
      const p = state.players[pid];
      const plan = plans[pid] ?? { playerId: pid, focus: 'NONE' as const, intensity: 'NORMAL' as const };
      const isRetired = !!p.isRetired;
      const changes = ALL_RATING_KEYS
        .map((k) => ({ key: k, delta: getPlayerAttr(p, k) - b.attrs[k] }))
        .filter((c) => c.delta !== 0)
        .sort((a, c) => Math.abs(c.delta) - Math.abs(a.delta))
        .slice(0, 4);
      const ovrAfter = getPlayerOverall(p);
      const newTags = (p.tags ?? []).map((t) => t.id).filter((id) => !b.tags.includes(id));
      const note = isRetired
        ? `Retired at ${p.age}.`
        : p.injury
          ? `Picked up an injury in camp (${p.injury.type}, ${p.injury.daysRemaining} days).`
          : plan.focus === 'REST'
            ? 'Rested and fresh for the new season.'
            : ovrAfter > b.ovr ? 'Camp paid off.' : ovrAfter < b.ovr ? 'Age caught up with him.' : 'No real change.';
      return {
        playerId: pid, name: p.name, ageBefore: b.age, ovrBefore: b.ovr, ovrAfter: isRetired ? b.ovr : ovrAfter,
        focus: plan.focus, intensity: plan.intensity, changes, retired: isRetired, newTags,
        campInjury: !isRetired && p.injury ? p.injury.type : undefined, note,
      };
    });
    off.stage = 'REPORT';
    offSeasonMarketRound(state, rng);
    return false;
  }

  // REPORT -> next season
  const ctx: SeasonCloseContext = { champId: off.championTeamId, orangeCapId: off.orangeCapPlayerId, purpleCapId: off.purpleCapPlayerId };
  startNextSeason(state, rng, ctx, off.retiredNames ?? [], new Set(off.userSquadBefore));
  state.offSeason = undefined;
  return true;
}

/**
 * Post-match grooming growth: small attribute increases for uncapped/prospect players
 * based on match performance, capped by hidden.potential and developmentRate.
 */
export function applyGroomingGrowth(state: GameState, _result: MatchResult, matchedPlayerIds: Set<string>): void {
  for (const pid of matchedPlayerIds) {
    const p = state.players[pid];
    if (!p || p.isRetired) continue;
    const g = ensureGroomingState(p);
    const cap = p.hidden.potential;
    const ovr = getPlayerOverall(p);
    g.potentialRealized = Math.min(100, Math.round((ovr / Math.max(1, cap)) * 100));
    g.growthHistory.push(ovr);
    if (g.growthHistory.length > 10) g.growthHistory = g.growthHistory.slice(-10);
  }
}

/**
 * Off-season grooming step: updates grooming stage metadata and career arc for all players.
 */
export function offSeasonGrooming(state: GameState): void {
  const day = state.clock.day;
  for (const p of Object.values(state.players)) {
    if (p.isRetired || (!p.grooming&&!p.contract.teamId)) continue;
    const g = ensureGroomingState(p);
    g.careerArc = p.age <= 24 ? 'RISING' : p.age <= 31 ? 'PEAK' : 'VETERAN';
    g.isOnDomesticLoan = false; // players return from domestic loan before new season
    if (g.stage === 'RELEASED' || g.stage === 'STAR') continue;
    const cap = p.hidden.potential;
    g.seasonsTracked++;

    const plan = state.teams[p.contract.teamId ?? '']?.trainingPlans[p.id];
    const focus = plan?.focus ?? 'NONE';
    g.trainingFocusHistory.push(focus);
    if (g.trainingFocusHistory.length > 5) g.trainingFocusHistory = g.trainingFocusHistory.slice(-5);

    const ovr = getPlayerOverall(p);
    g.potentialRealized = Math.min(100, Math.round((ovr / Math.max(1, cap)) * 100));
    g.growthHistory.push(ovr);
    if (g.growthHistory.length > 10) g.growthHistory = g.growthHistory.slice(-10);

    // Stage promotion
    if (g.stage === 'PROSPECT' && ovr >= 65 && g.seasonsTracked >= 1) {
      g.stage = 'DEVELOPING';
      g.potentialRealized = Math.min(100, Math.round((ovr / cap) * 100));
    } else if (g.stage === 'DEVELOPING' && ovr >= 75 && g.seasonsTracked >= 2) {
      g.stage = 'BREAKOUT';
    } else if (g.stage === 'BREAKOUT' && ovr >= 84) {
      g.stage = 'STAR';
      g.promotedToStarDay = day;
      g.ceilingReached = ovr >= cap;
    }
    if (ovr >= cap) g.ceilingReached = true;
    g.lastGrowthDay = day;
  }
}

export const ECONOMY_CONFIG = {
  facilityUpkeepExponent: 1.6,
  facilityUpkeepScale: 0.8,
  ownerDividendCapCr: 150,
  baseSponsorCr: 45,
  baseCentralRightsCr: 90,
  staffUpgradeBaseCostCr: 2,
  staffUpgradePerRatingCr: 0.25,
} as const;

export function computeFacilityUpkeep(facilities: Team['facilities']): number {
  const levels = [
    facilities.trainingGround,
    facilities.medicalCenter,
    facilities.academy,
    facilities.stadium,
  ];
  const sum = levels.reduce((s, lv) => s + Math.pow(Math.max(1, lv), ECONOMY_CONFIG.facilityUpkeepExponent), 0);
  return Number((sum * ECONOMY_CONFIG.facilityUpkeepScale).toFixed(2));
}

export function computeStaffSalary(rating: number): number {
  return Number((0.4 + Math.max(0, rating - 55) * 0.06).toFixed(2));
}

export function upgradeStaffMemberInState(
  state: GameState,
  teamId: string,
  staffId: string
): { ok: boolean; error?: string; costCr?: number; newRating?: number } {
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'Team not found.' };
  const staff = team.staff.find((s) => s.id === staffId);
  if (!staff) return { ok: false, error: 'Staff member not found.' };
  if (staff.rating >= 96) {
    return { ok: false, error: `${staff.name} is already world-class (${staff.rating}).` };
  }
  if (staff.lastUpgradedSeason === state.clock.seasonNumber) {
    return { ok: false, error: `${staff.name} has already been upgraded this season.` };
  }
  const cost = Number(
    (ECONOMY_CONFIG.staffUpgradeBaseCostCr + Math.max(0, staff.rating - 60) * ECONOMY_CONFIG.staffUpgradePerRatingCr).toFixed(2)
  );
  if (team.finances.clubBalanceCr < cost) {
    return { ok: false, error: `Insufficient club balance (needs ₹${cost.toFixed(2)} Cr).` };
  }
  team.finances.clubBalanceCr = Number((team.finances.clubBalanceCr - cost).toFixed(2));
  staff.rating = Math.min(96, staff.rating + 5);
  staff.salaryCr = Number(Math.max(staff.salaryCr + 0.3, computeStaffSalary(staff.rating)).toFixed(2));
  staff.lastUpgradedSeason = state.clock.seasonNumber;
  team.finances.staffWagesCr = Number(team.staff.reduce((s, st) => s + st.salaryCr, 0).toFixed(2));
  return { ok: true, costCr: cost, newRating: staff.rating };
}

export function upgradeFacility(
  state: GameState,
  teamId: string,
  facility: keyof Team['facilities']
): { ok: boolean; error?: string } {
  const team = state.teams[teamId];
  if (!team) return { ok: false, error: 'Team not found' };
  const current = team.facilities[facility];
  if (current >= 5) return { ok: false, error: 'Facility is already at maximum level (5).' };
  const cost = current * 8;
  if (team.finances.clubBalanceCr < cost) {
    return { ok: false, error: `Insufficient club balance (requires ₹${cost} Cr).` };
  }
  team.finances.clubBalanceCr = Number((team.finances.clubBalanceCr - cost).toFixed(2));
  team.facilities[facility] = current + 1;
  team.finances.facilityUpkeepCr = computeFacilityUpkeep(team.facilities);
  return { ok: true };
}
