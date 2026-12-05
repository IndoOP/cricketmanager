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
import { createInitialDatabase, autoPickPlayingXI } from '../data/dbLoader';
import { validateXI } from './playerUtils';
import { getPhaseForDay, isTrainingDay, SEASON_SCHEDULE } from './clock';
import { simulateMatch } from './matchEngine';
import { applyPostMatchCondition, processDailyTeamCondition, processOffSeasonProgression } from './trainingEngine';
import { generateYouthIntake, processDailyScouting } from './scoutingEngine';
import { fastForwardAuction, prepareRetentionPhase } from './auctionEngine';
import { createEmptySeasonStats } from './playerUtils';
import { gameEvents } from './eventBus';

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
}): GameState {
  const seed = options.seed ?? Math.floor(Math.random() * 1_000_000_000);
  const rng = new SeededRNG(seed);
  const { teams, players, venues, domesticPoolIds } = createInitialDatabase(rng, options.userTeamId);

  const startDay = options.startAtLeague ? SEASON_SCHEDULE.PRE_SEASON_END : 1;
  const fixtures = generateLeagueFixtures(teams, rng);
  const standings = createInitialStandings(teams);

  const state: GameState = {
    version: 1,
    saveId: `save_${Date.now()}`,
    saveName: `${teams[options.userTeamId].shortName} Career`,
    seed,
    rngState: rng.getState(),
    difficulty: options.difficulty ?? 'NORMAL',
    userTeamId: options.userTeamId,
    clock: {
      day: startDay,
      seasonNumber: 1,
      year: 2026,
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
    tradeWindowOpen: true,
  };

  if (!options.startAtLeague) {
    prepareRetentionPhase(state, 'MEGA');
  }

  state.rngState = rng.getState();
  return state;
}

export function applyMatchResultToState(state: GameState, fixture: Fixture, result: MatchResult, rng: SeededRNG): void {
  fixture.played = true;
  fixture.result = result;

  // 1. Update Player Season & Career Stats
  const updateSide = (inn: MatchResult['innings1']) => {
    for (const b of inn.batters) {
      if (b.balls === 0 && !b.isOut) continue;
      const p = state.players[b.playerId];
      if (!p) continue;
      p.seasonStats.matches++;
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

      p.careerStats.runs += b.runs;
      p.careerStats.balls += b.balls;
      p.careerStats.fours += b.fours;
      p.careerStats.sixes += b.sixes;
      if (b.runs > p.careerStats.highScore) p.careerStats.highScore = b.runs;

      if (!state.records.highestIndividualScore || b.runs > state.records.highestIndividualScore.runs) {
        state.records.highestIndividualScore = { runs: b.runs, playerId: p.id, season: state.clock.seasonNumber };
      }
    }

    for (const bw of inn.bowlers) {
      const p = state.players[bw.playerId];
      if (!p) continue;
      p.seasonStats.ballsBowled += bw.balls;
      p.seasonStats.oversBowled = Number((p.seasonStats.ballsBowled / 6).toFixed(1));
      p.seasonStats.runsConceded += bw.runs;
      p.seasonStats.wickets += bw.wickets;
      p.seasonStats.maidens += bw.maidens;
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
      p.careerStats.runsConceded += bw.runs;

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
      row.oversFor += batInn.wickets === 10 ? 20 : batInn.balls / 6;
      row.runsAgainst += bowlInn.totalRuns;
      row.oversAgainst += bowlInn.wickets === 10 ? 20 : bowlInn.balls / 6;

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
    const gate = Number((1.8 + homeTeam.facilities.stadium * 0.65 * (homeTeam.board.fanMood / 75)).toFixed(2));
    homeTeam.finances.ticketRevenueCr = Number((homeTeam.finances.ticketRevenueCr + gate).toFixed(2));
    homeTeam.finances.clubBalanceCr = Number((homeTeam.finances.clubBalanceCr + gate).toFixed(2));
  }
  if (awayTeam) {
    applyPostMatchCondition(awayTeam, state.players, result.winnerId === awayTeam.id, rng, result, state);
  }

  const userWon = result.winnerId === state.userTeamId;
  const userPlayed = fixture.homeTeamId === state.userTeamId || fixture.awayTeamId === state.userTeamId;
  if (userPlayed) {
    const userTeam = state.teams[state.userTeamId];
    const delta = userWon ? 3 : -3;
    userTeam.board.confidence = Math.max(10, Math.min(99, userTeam.board.confidence + delta));
    userTeam.board.fanMood = Math.max(15, Math.min(99, userTeam.board.fanMood + (userWon ? 4 : -3)));
    gameEvents.emit('BOARD_CONFIDENCE_CHANGED', {
      teamId: userTeam.id,
      confidence: userTeam.board.confidence,
      delta,
    });
  }

  // 4. Advance Playoff bracket if applicable
  handlePlayoffProgression(state, fixture, result);

  gameEvents.emit('MATCH_PLAYED', {
    matchId: fixture.id,
    winnerId: result.winnerId,
    seasonNumber: state.clock.seasonNumber,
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

export function advanceSingleDay(state: GameState, autoSimUserMatch = false): {
  pendingUserMatchFixtureId: string | null;
} {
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

    // Ensure AI teams (and user team only when auto-picking or if their XI is invalid) have a healthy, valid XI
    for (const t of [home, away]) {
      const needsAutoPick =
        t.id !== state.userTeamId ||
        t.tactics.autoPickXI ||
        (autoSimUserMatch && validateXI(t, state.players, t.playingXIIds).length > 0);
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
    });
    applyMatchResultToState(state, fix, res, rng);
  }

  // Daily recovery & training condition (runs every day including off-season)
  processDailyTeamCondition(state, rng);
  processDailyScouting(state, rng);

  // Periodic press conference every 14 days during league
  if (state.clock.phase === 'LEAGUE' && state.clock.day % 14 === 0) {
    state.inbox.unshift({
      id: `msg_press_${state.clock.seasonNumber}_${state.clock.day}`,
      day: state.clock.day,
      seasonNumber: state.clock.seasonNumber,
      category: 'MEDIA',
      title: 'Mid-Season Press Conference',
      body: 'Reporters ask how you assess your squad’s momentum heading into the next stretch of fixtures.',
      isRead: false,
      actionRequired: true,
      pressOptions: [
        {
          id: 'confident',
          label: '“We back our aggressive brand of cricket against anyone.”',
          moraleDelta: 4,
          confidenceDelta: 2,
          fanMoodDelta: 4,
        },
        {
          id: 'calm',
          label: '“We’re taking it one game at a time and trusting the process.”',
          moraleDelta: 2,
          confidenceDelta: 3,
          fanMoodDelta: 1,
        },
        {
          id: 'demanding',
          label: '“Our standards are high—we need sharper execution.”',
          moraleDelta: -2,
          confidenceDelta: 4,
          fanMoodDelta: 2,
        },
      ],
    });
  }

  // Advance day
  state.clock.day += 1;
  const oldPhase = state.clock.phase;
  const newPhase = getPhaseForDay(state.clock.day);
  state.clock.phase = newPhase;

  if (oldPhase !== newPhase) {
    gameEvents.emit('PHASE_CHANGED', { oldPhase, newPhase, seasonNumber: state.clock.seasonNumber });
    if (newPhase === 'PLAYOFFS') {
      generatePlayoffFixturesIfNeeded(state);
    }
    if (newPhase === 'LEAGUE') {
      state.tradeWindowOpen = false;
    }
  }

  // If leaving retention/auction day and auction wasn't completed, fast-forward it
  if (state.clock.day > SEASON_SCHEDULE.AUCTION_DAY && state.auction.isActive) {
    fastForwardAuction(state, rng);
  }

  // End of season rollover
  if (state.clock.day >= SEASON_SCHEDULE.SEASON_END_DAY) {
    finalizeSeasonAndStartNext(state, rng);
  }

  state.rngState = rng.getState();
  return { pendingUserMatchFixtureId: null };
}

export function finalizeSeasonAndStartNext(state: GameState, rng: SeededRNG): void {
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
  });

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

  // Board evaluation & finances
  const userTeam = state.teams[state.userTeamId];
  const targetMet =
    (userTeam.board.target === 'WIN_TITLE' && champId === userTeam.id) ||
    (userTeam.board.target === 'MAKE_PLAYOFFS' && userPos <= 4) ||
    (userTeam.board.target === 'MID_TABLE' && userPos <= 6) ||
    userTeam.board.target === 'DEVELOP_YOUTH';

  userTeam.board.confidence = Math.max(
    15,
    Math.min(99, userTeam.board.confidence + (targetMet ? 12 : -15))
  );

  // Annual financial settlement
  for (const t of Object.values(state.teams)) {
    const net =
      t.finances.centralRightsCr +
      t.finances.sponsorRevenueCr +
      t.finances.merchandiseCr +
      t.finances.ticketRevenueCr +
      t.finances.prizeMoneyCr -
      t.finances.playerWagesCr -
      t.finances.staffWagesCr -
      t.finances.facilityUpkeepCr;
    t.finances.clubBalanceCr = Number((t.finances.clubBalanceCr + net * 0.25).toFixed(2));
    t.finances.ticketRevenueCr = 0;
    t.finances.prizeMoneyCr = 0;
  }

  // Off-season aging, retirements, youth intake, reset season stats
  const retired = processOffSeasonProgression(state, rng);
  generateYouthIntake(state, rng, 25);

  for (const p of Object.values(state.players)) {
    if (p.contract.teamId && p.contract.yearsRemaining > 0) {
      p.contract.yearsRemaining -= 1;
      if (p.contract.yearsRemaining === 0 && !p.isRetired) {
        const t = state.teams[p.contract.teamId];
        if (t) {
          t.squadIds = t.squadIds.filter((id) => id !== p.id);
          t.finances.playerWagesCr = Number(Math.max(0, t.finances.playerWagesCr - p.contract.salaryCr).toFixed(2));
          t.finances.purseRemainingCr = Number((t.finances.salaryCapCr - t.finances.playerWagesCr).toFixed(2));
        }
        p.contract.teamId = null;
      }
    }
    p.seasonStats = createEmptySeasonStats();
  }

  // Start Next Season
  state.clock.seasonNumber += 1;
  state.clock.year += 1;
  state.clock.day = 1;
  state.clock.phase = 'RETENTION_WINDOW';
  state.tradeWindowOpen = true;

  state.fixtures = generateLeagueFixtures(state.teams, rng);
  state.standings = createInitialStandings(state.teams);

  const isMega = state.clock.seasonNumber % 3 === 1;
  prepareRetentionPhase(state, isMega ? 'MEGA' : 'MINI');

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
  team.finances.facilityUpkeepCr = Number((team.finances.facilityUpkeepCr + 1.5).toFixed(2));
  return { ok: true };
}
