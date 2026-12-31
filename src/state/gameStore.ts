import {acceptJob} from '../engine/director'
import {bulletin} from '../engine/career'
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { SimWorkerResponse } from './simWorker';
import {
  DevelopmentPath,
  DifficultyLevel,
  GameState,
  MatchResult,
  Player,
  PlayerTrainingPlan,
  Team,
  TeamTactics,
} from '../engine/types';
import { getPlayerOverall, validateXI } from '../engine/playerUtils';
import {
  advanceSingleDay,
  applyMatchResultToState,
  createNewGame,
  upgradeFacility,
  upgradeStaffMemberInState,
} from '../engine/seasonEngine';
import { SeededRNG } from '../engine/rng';
import { LiveMatchState, prepareTeamForMatch, simulateMatch, venueMatchesPlayed } from '../engine/matchEngine';
import { recomputePurse } from '../engine/playerUtils';
import { ALL_RATING_KEYS, ensureRatingLayers, getPlayerAttr, recomputeRatings } from '../engine/ratingLayers';
import { autoPickPlayingXI } from '../data/dbLoader';
import {
  fastForwardAuction,
  finalizeRetentionsAndStartAuction,
  getRetentionProblems,
  MAX_OVERSEAS,
  MAX_SQUAD_SIZE,
  placeAuctionBid,
  respondUserRtmInvoke,
  respondUserRtmMatch,
  skipAndSimulateCurrentLot,
  skipUntilPlayer,
  stepAiAuctionTick,
  submitUserRtmRaise,
  toggleUserRetention,
  userPassCurrentLot,
} from '../engine/auctionEngine';
import { queueScoutTarget, signInjuryReplacement } from '../engine/scoutingEngine';
import {
  evaluateTradeFairness,
  executeTrade,
  respondToTradeOffer as engineRespondToTradeOffer,
} from '../engine/tradeEngine';
import { resolveMoveRequest as engineResolveMove, approachPlayer as engineApproachPlayer } from '../engine/playerMoveEngine';
import { needsSimulatedCareer, simulateCareerForPlayer } from '../engine/simulatedCareer';
import { advanceOffSeason as engineAdvanceOffSeason } from '../engine/seasonEngine';
import { autoAssignBenchTraining, resolvePlayerConversation } from '../engine/trainingEngine';
import { persistSaveSlot } from './saveDb';
import { migrateGameState } from './migrations';

export type NavTab =
  | 'DASHBOARD'
  | 'INBOX'
  | 'SQUAD'
  | 'TACTICS'
  | 'TRAINING'
  | 'MATCH_CENTER'
  | 'AUCTION'
  | 'SCOUTING'
  | 'FIXTURES'
  | 'STATS'
  | 'FINANCES'
  | 'CLUB'
  | 'OFFSEASON';

interface GameStore {
  game: GameState | null;
  activeTab: NavTab;
  selectedPlayerId: string | null;
  activeMatchFixtureId: string | null;
  lastMatchResult: MatchResult | null;
  liveMatch: LiveMatchState | null;
  isLivePlaying: boolean;
  liveSpeedMs: number;
  xiMode: 'BAT_FIRST' | 'BOWL_FIRST';
  theme: 'dark' | 'light';
  toast: string | null;

  setActiveTab: (tab: NavTab) => void;
  setSelectedPlayerId: (id: string | null) => void;
  setActiveMatchFixtureId: (id: string | null) => void;
  setLiveMatch: (live: LiveMatchState | null) => void;
  setIsLivePlaying: (playing: boolean) => void;
  setLiveSpeedMs: (ms: number) => void;
  setXiMode: (mode: 'BAT_FIRST' | 'BOWL_FIRST') => void;
  copyActiveXIToOther: () => void;
  setToast: (msg: string | null) => void;
  toggleTheme: () => void;

  startNewGame: (teamId: string, difficulty: DifficultyLevel, startAtLeague: boolean, careerMode?: GameState['careerMode']) => void;
  loadGameState: (state: GameState) => void;
  saveCurrentGame: () => Promise<void>;

  advanceDay: () => void;
  advanceOffSeason: () => void;
  simToNextEvent: () => void;
  quickSimFixture: (fixtureId: string, decision?:"BAT"|"BOWL", batMode?:boolean) => void;
  commitMatchResult: (fixtureId: string, result: MatchResult) => void;

  autoPickUserXI: () => void;
  togglePlayerInXI: (playerId: string) => void;
  movePlayerInXI: (playerId: string, direction: 'UP' | 'DOWN') => void;
  reorderXI: (fromIdx: number, toIdx: number) => void;
  toggleImpactSub: (playerId: string) => void;
  setCaptain: (playerId: string) => void;
  setViceCaptain: (playerId: string) => void;
  setWicketkeeper: (playerId: string) => void;
  setPlayingTimePromise: (playerId: string, promise: Player['playingTimePromise']) => void;
  updateUserTactics: (patch: Partial<TeamTactics>) => void;
  updateTrainingPlan: (playerId: string, patch: Partial<PlayerTrainingPlan>) => void;
  autoTrainBench: () => void;
  upgradeStaffMember: (staffId: string) => void;
  upgradeScout: (scoutId: string) => void;
  scoutPlayerNow: (playerId: string) => void;

  toggleRetention: (playerId: string) => void;
  confirmRetentions: () => void;
  placeUserBid: () => void;
  passUserLot: () => void;
  tickAiAuction: () => void;
  resolveAuctionLot: () => void;
  skipToAuctionPlayer: (targetPlayerId: string) => void;
  simEntireAuction: () => void;
  respondRtmInvoke: (invoke: boolean) => void;
  submitRtmRaise: (finalPriceCr: number) => void;
  respondRtmMatch: (match: boolean) => void;

  assignScoutPool: (scoutId: string, pool: string) => void;
  toggleShortlist: (playerId: string) => void;
  proposeTrade: (
    toTeamId: string,
    offeredIds: string[],
    requestedIds: string[],
    cashCr: number
  ) => { accepted: boolean; reason: string };
  respondToTradeOffer: (proposalId: string, accept: boolean) => { ok: boolean; reason: string };
  resolveMoveRequest: (requestId: string, action: 'GRANT' | 'DENY' | 'CONVINCE') => { ok: boolean; message: string };
  approachPlayer: (playerId: string, purpose: 'TRADE' | 'RELEASE') => { ok: boolean; message: string };
  signInjuryCover: (playerId: string) => { ok: boolean; error?: string };

  answerPressConference: (msgId: string, optionId: string) => void;
  answerPlayerConversation: (msgId: string, optionId: 'PROMISE_ROLE' | 'EXPLAIN_HONESTLY' | 'LIST_FOR_TRADE') => void;
  markInboxRead: (msgId: string) => void;
  upgradeTeamFacility: (facility: keyof Team['facilities']) => void;
  switchUserClub: (newTeamId: string) => void;
  applyCustomPlayerToGame: (player: Player) => void;
  /** Add a brand-new custom player to the live game database (and optionally the user's squad). */
  addCustomPlayerToGame: (player: Player, options?: { addToUserSquad?: boolean }) => void;
  setPlayerDevelopmentPath: (playerId: string, path: DevelopmentPath) => void;
  setPlayerMentor: (playerId: string, mentorId: string | null) => void;
  toggleDomesticLoan: (playerId: string) => void;
  simProgress: { active: boolean; pct: number; label: string } | null;
}

function mutateGame(
  _get: () => GameStore,
  set: (fn: (state: GameStore) => void) => void,
  fn: (draft: GameState) => void
) {
  set((state) => {
    if (state.game) fn(state.game);
  });
}

export const useGameStore = create<GameStore>()(
  immer((set, get) => ({
    game: null,
    activeTab: 'DASHBOARD',
    selectedPlayerId: null,
    activeMatchFixtureId: null,
    lastMatchResult: null,
    liveMatch: null,
    isLivePlaying: false,
    liveSpeedMs: 550,
    xiMode: 'BAT_FIRST',
    theme: 'dark',
    toast: null,
    simProgress: null,

  setActiveTab: (tab) => set({ activeTab: tab }),
  setSelectedPlayerId: (id) => set({ selectedPlayerId: id }),
  setActiveMatchFixtureId: (id) => set({ activeMatchFixtureId: id }),
  setLiveMatch: (live) => {
    const prev = get().liveMatch;
    const g = get().game;
    const updatedGame = g ? { ...g, liveMatch: live } : null;
    set({ liveMatch: live, game: updatedGame });
    if (updatedGame && live) {
      const prevInn = prev ? (prev.currentInnings === 1 ? prev.innings1 : prev.innings2) : null;
      const curInn = live.currentInnings === 1 ? live.innings1 : live.innings2;
      const overChanged = prevInn && curInn && (prevInn.over !== curInn.over || prev?.currentInnings !== live.currentInnings);
      const justStarted = !prev;
      if (justStarted || overChanged || live.finishedResult) {
        persistSaveSlot(updatedGame).catch(() => {});
      }
    }
  },
  setIsLivePlaying: (playing) => set({ isLivePlaying: playing }),
  setLiveSpeedMs: (ms) => set({ liveSpeedMs: ms }),
  setXiMode: (mode) => set({ xiMode: mode }),
  copyActiveXIToOther: () => {
    const mode = get().xiMode;
    mutateGame(get, set, (draft) => {
      const team = draft.teams[draft.userTeamId];
      if (mode === 'BAT_FIRST') {
        team.bowlFirstXIIds = [...(team.batFirstXIIds ?? team.playingXIIds)];
        team.bowlFirstImpactIds = [...(team.batFirstImpactIds ?? team.impactPlayerIds)];
      } else {
        team.batFirstXIIds = [...(team.bowlFirstXIIds ?? team.playingXIIds)];
        team.batFirstImpactIds = [...(team.bowlFirstImpactIds ?? team.impactPlayerIds)];
      }
    });
    set({ toast: mode === 'BAT_FIRST' ? 'Copied Bat First XI to Bowl First XI.' : 'Copied Bowl First XI to Bat First XI.' });
  },
  setToast: (msg) => set({ toast: msg }),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'dark' ? 'light' : 'dark';
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      return { theme: next };
    }),

  startNewGame: (teamId, difficulty, startAtLeague, careerMode) => {
    const state = createNewGame({ userTeamId: teamId, difficulty, startAtLeague, careerMode });
    set({
      game: state,
      activeTab: startAtLeague || careerMode === 'TIMELINE' ? 'DASHBOARD' : 'AUCTION',
      selectedPlayerId: null,
      activeMatchFixtureId: null,
      lastMatchResult: null,
      liveMatch: null,
      isLivePlaying: false,
    });
    persistSaveSlot(state).catch(() => {});
  },

  loadGameState: (state) => {
    const migrated = migrateGameState(structuredClone(state));
    const restoredLive = migrated.liveMatch ?? null;
    const hasActiveLive = Boolean(restoredLive && !restoredLive.finishedResult);
    set({
      game: migrated,
      activeTab: hasActiveLive ? 'MATCH_CENTER' : state.offSeason ? 'OFFSEASON' : 'DASHBOARD',
      selectedPlayerId: null,
      activeMatchFixtureId: hasActiveLive ? restoredLive!.matchId : null,
      lastMatchResult: null,
      liveMatch: restoredLive,
      isLivePlaying: false,
    });
  },

  saveCurrentGame: async () => {
    const g = get().game;
    if (!g) return;
    await persistSaveSlot(g);
    set({ toast: 'Game saved to IndexedDB.' });
  },

  advanceDay: () => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ activeTab: 'MATCH_CENTER', toast: 'Finish your live match before advancing the calendar.' });
      return;
    }
    const current = get().game;
    if (!current) return;
    if (current.offSeason) {
      set({ activeTab: 'OFFSEASON', toast: 'The off-season is in progress — finish it before the next season starts.' });
      return;
    }
    const draft = structuredClone(current);
    const { pendingUserMatchFixtureId } = advanceSingleDay(draft, false, true);
    if (draft.offSeason) {
      set({ game: draft, activeTab: 'OFFSEASON', toast: 'Season complete! Time to review your players and plan the off-season camp.' });
      persistSaveSlot(draft).catch(() => {});
      return;
    }
    if (pendingUserMatchFixtureId) {
      set({
        game: draft,
        activeMatchFixtureId: pendingUserMatchFixtureId,
        activeTab: 'MATCH_CENTER',
        toast: 'Match Day! Choose Quick Sim, Key Moments, or Live Ball-by-Ball.',
      });
      return;
    }
    if (draft.clock.day === 6 && draft.auction.isActive) {
      set({ game: draft, activeTab: 'AUCTION', toast: 'Auction Day has arrived!' });
      return;
    }
    set({ game: draft });
    if (draft.clock.day % 5 === 0) {
      persistSaveSlot(draft).catch(() => {});
    }
  },

  advanceOffSeason: () => {
    const current = get().game;
    if (!current?.offSeason) return;
    const draft = structuredClone(current);
    const rng = new SeededRNG(draft.rngState);
    const finished = engineAdvanceOffSeason(draft, rng);
    draft.rngState = rng.getState();
    if (finished) {
      set({ game: draft, activeTab: 'AUCTION', toast: `Season ${draft.clock.seasonNumber} begins — retention window is open.` });
    } else {
      set({ game: draft });
    }
    persistSaveSlot(draft).catch(() => {});
  },

  simToNextEvent: () => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ activeTab: 'MATCH_CENTER', toast: 'Finish your live match first.' });
      return;
    }
    const current = get().game;
    if (!current) return;
    if (current.offSeason) {
      set({ activeTab: 'OFFSEASON', toast: 'The off-season is in progress — finish it before the next season starts.' });
      return;
    }

    if (typeof Worker !== 'undefined') {
      set({ simProgress: { active: true, pct: 5, label: 'Simulating...' } });
      try {
        const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (ev: MessageEvent<SimWorkerResponse>) => {
          const msg = ev.data;
          if (msg.type === 'PROGRESS') {
            set({ simProgress: { active: true, pct: msg.pct, label: msg.label } });
          } else if (msg.type === 'DONE') {
            worker.terminate();
            const draft = msg.state;
            if (draft.offSeason) {
              set({ game: draft, activeTab: 'OFFSEASON', toast: 'Season complete! Time to review your players and plan the off-season camp.', simProgress: null });
            } else if (draft.clock.day === 6 && draft.auction.isActive) {
              set({ game: draft, activeTab: 'AUCTION', toast: 'Auction Day!', simProgress: null });
            } else if (msg.pendingUserMatchFixtureId) {
              set({
                game: draft,
                activeMatchFixtureId: msg.pendingUserMatchFixtureId,
                activeTab: 'MATCH_CENTER',
                toast: 'Match Day!',
                simProgress: null,
              });
            } else {
              set({ game: draft, simProgress: null });
            }
            persistSaveSlot(draft).catch(() => {});
          }
        };
        worker.onerror = () => {
          worker.terminate();
          set({ simProgress: null });
        };
        worker.postMessage({ type: 'SIM_TO_NEXT_EVENT', state: structuredClone(current) });
        return;
      } catch {
        set({ simProgress: null });
      }
    }

    const draft = structuredClone(current);
    let pendingId: string | null = null;
    for (let i = 0; i < 30; i++) {
      if (draft.clock.day === 6 && draft.auction.isActive) {
        set({ game: draft, activeTab: 'AUCTION', toast: 'Auction Day!' });
        return;
      }
      const res = advanceSingleDay(draft, false, true);
      if (draft.offSeason||draft.sacked) break;
      if (res.pendingUserMatchFixtureId) {
        pendingId = res.pendingUserMatchFixtureId;
        break;
      }
    }
    if (draft.offSeason) {
      set({ game: draft, activeTab: 'OFFSEASON', toast: 'Season complete! Time to review your players and plan the off-season camp.' });
    } else if (pendingId) {
      set({
        game: draft,
        activeMatchFixtureId: pendingId,
        activeTab: 'MATCH_CENTER',
        toast: 'Match Day!',
      });
    } else {
      set({ game: draft });
    }
    persistSaveSlot(draft).catch(() => {});
  },

  quickSimFixture: (fixtureId, decision, batMode) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const fix = draft.fixtures.find((f) => f.id === fixtureId);
    if (!fix || fix.played) return;
    if (fix.homeTeamId === draft.userTeamId || fix.awayTeamId === draft.userTeamId) {
      const ut = draft.teams[draft.userTeamId];
      const batErrs = validateXI(ut, draft.players, ut.batFirstXIIds ?? ut.playingXIIds, ut.batFirstImpactIds ?? ut.impactPlayerIds);
      const bowlErrs = validateXI(ut, draft.players, ut.bowlFirstXIIds ?? ut.playingXIIds, ut.bowlFirstImpactIds ?? ut.impactPlayerIds);
      const allErrs = Array.from(new Set([...(batMode===false?[]:batErrs), ...(batMode===true?[]:bowlErrs)]));
      if (allErrs.length > 0) {
        set({ toast: `Invalid XI: ${allErrs[0]}` });
        return;
      }
    }
    const rng = new SeededRNG(draft.rngState);
    const home = draft.teams[fix.homeTeamId];
    const away = draft.teams[fix.awayTeamId];
    prepareTeamForMatch(home, draft.players);
    prepareTeamForMatch(away, draft.players);
    const venue = draft.venues[fix.venueId] ?? Object.values(draft.venues)[0];
    const res = simulateMatch({
      tossDecision: decision,
      matchId: fix.id,
      seasonNumber: draft.clock.seasonNumber,
      stage: fix.stage,
      homeTeam: home,
      awayTeam: away,
      venue,
      players: draft.players,
      rng,
      venueMatchesPlayed: venueMatchesPlayed(draft.fixtures, fix.venueId),
    });
    applyMatchResultToState(draft, fix, res, rng);
    draft.rngState = rng.getState();
    draft.liveMatch = null;
    advanceSingleDay(draft, true, true);
    set({ game: draft, lastMatchResult: res, activeMatchFixtureId: fixtureId, liveMatch: null, ...(draft.offSeason ? { activeTab: 'OFFSEASON' as const } : {}) });
    persistSaveSlot(draft).catch(() => {});
  },

  commitMatchResult: (fixtureId, result) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const fix = draft.fixtures.find((f) => f.id === fixtureId);
    if (!fix || fix.played) return;
    const rng = new SeededRNG(draft.rngState);
    applyMatchResultToState(draft, fix, result, rng);
    draft.rngState = rng.getState();
    draft.liveMatch = null;
    advanceSingleDay(draft, true, true);
    set({ game: draft, lastMatchResult: result, activeMatchFixtureId: fixtureId, liveMatch: null, ...(draft.offSeason ? { activeTab: 'OFFSEASON' as const } : {}) });
    persistSaveSlot(draft).catch(() => {});
  },

  autoPickUserXI: () => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Playing XI is locked while a match is in progress.' });
      return;
    }
    const mode = get().xiMode;
    mutateGame(get, set, (draft) => {
      const team = draft.teams[draft.userTeamId];
      const sel = autoPickPlayingXI(team, draft.players);
      if (mode === 'BAT_FIRST') {
        team.batFirstXIIds = [...sel.playingXIIds];
        team.batFirstImpactIds = [...sel.impactPlayerIds];
        team.playingXIIds = [...sel.playingXIIds];
        team.impactPlayerIds = [...sel.impactPlayerIds];
      } else {
        team.bowlFirstXIIds = [...sel.playingXIIds];
        team.bowlFirstImpactIds = [...sel.impactPlayerIds];
      }
      team.captainId = sel.captainId;
      team.viceCaptainId = sel.viceCaptainId;
      team.wicketkeeperId = sel.wicketkeeperId;
    });
    set({ toast: `Assistant Manager picked optimal ${mode === 'BAT_FIRST' ? 'Bat First' : 'Bowl First'} XI.` });
  },

  togglePlayerInXI: (playerId) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Playing XI is locked while a match is in progress.' });
      return;
    }
    const mode = get().xiMode;
    mutateGame(get, set, (draft) => {
      const team = draft.teams[draft.userTeamId];
      const xi = mode === 'BAT_FIRST' ? (team.batFirstXIIds ??= [...team.playingXIIds]) : (team.bowlFirstXIIds ??= [...team.playingXIIds]);
      const imp = mode === 'BAT_FIRST' ? (team.batFirstImpactIds ??= [...team.impactPlayerIds]) : (team.bowlFirstImpactIds ??= [...team.impactPlayerIds]);

      if (xi.includes(playerId)) {
        const filtered = xi.filter((id) => id !== playerId);
        if (mode === 'BAT_FIRST') {
          team.batFirstXIIds = filtered;
          team.playingXIIds = filtered;
        } else {
          team.bowlFirstXIIds = filtered;
        }
      } else {
        if (xi.length >= 11) return;
        const p = draft.players[playerId];
        if (p?.isOverseas) {
          const ovCount = xi.filter((id) => draft.players[id]?.isOverseas).length;
          if (ovCount >= 4) return;
        }
        xi.push(playerId);
        const filteredImp = imp.filter((id) => id !== playerId);
        if (mode === 'BAT_FIRST') {
          team.batFirstImpactIds = filteredImp;
          team.playingXIIds = [...xi];
          team.impactPlayerIds = filteredImp;
        } else {
          team.bowlFirstImpactIds = filteredImp;
        }
      }
      team.tactics.autoPickXI = false;
    });
  },

  movePlayerInXI: (playerId, direction) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Playing XI is locked while a match is in progress.' });
      return;
    }
    const mode = get().xiMode;
    mutateGame(get, set, (draft) => {
      const team = draft.teams[draft.userTeamId];
      const xi = mode === 'BAT_FIRST' ? (team.batFirstXIIds ??= [...team.playingXIIds]) : (team.bowlFirstXIIds ??= [...team.playingXIIds]);
      const idx = xi.indexOf(playerId);
      if (idx === -1) return;
      const target = direction === 'UP' ? idx - 1 : idx + 1;
      if (target < 0 || target >= xi.length) return;
      [xi[idx], xi[target]] = [xi[target], xi[idx]];
      if (mode === 'BAT_FIRST') team.playingXIIds = [...xi];
      team.tactics.autoPickXI = false;
    });
  },

  reorderXI: (fromIdx, toIdx) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Playing XI is locked while a match is in progress.' });
      return;
    }
    const mode = get().xiMode;
    mutateGame(get, set, (draft) => {
      const team = draft.teams[draft.userTeamId];
      const xi = mode === 'BAT_FIRST' ? (team.batFirstXIIds ??= [...team.playingXIIds]) : (team.bowlFirstXIIds ??= [...team.playingXIIds]);
      if (fromIdx < 0 || fromIdx >= xi.length || toIdx < 0 || toIdx >= xi.length) return;
      const [item] = xi.splice(fromIdx, 1);
      xi.splice(toIdx, 0, item);
      if (mode === 'BAT_FIRST') team.playingXIIds = [...xi];
      team.tactics.autoPickXI = false;
    });
  },

  toggleImpactSub: (playerId) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Impact Subs are locked while a match is in progress.' });
      return;
    }
    const mode = get().xiMode;
    mutateGame(get, set, (draft) => {
      const team = draft.teams[draft.userTeamId];
      const xi = mode === 'BAT_FIRST' ? (team.batFirstXIIds ?? team.playingXIIds) : (team.bowlFirstXIIds ?? team.playingXIIds);
      const imp = mode === 'BAT_FIRST' ? (team.batFirstImpactIds ??= [...team.impactPlayerIds]) : (team.bowlFirstImpactIds ??= [...team.impactPlayerIds]);
      if (xi.includes(playerId)) return;
      if (imp.includes(playerId)) {
        const filtered = imp.filter((id) => id !== playerId);
        if (mode === 'BAT_FIRST') {
          team.batFirstImpactIds = filtered;
          team.impactPlayerIds = filtered;
        } else {
          team.bowlFirstImpactIds = filtered;
        }
      } else if (imp.length < 4) {
        imp.push(playerId);
        if (mode === 'BAT_FIRST') team.impactPlayerIds = [...imp];
      }
    });
  },

  setCaptain: (playerId) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Cannot change Captain while a match is in progress.' });
      return;
    }
    mutateGame(get, set, (draft) => {
      const team=draft.teams[draft.userTeamId]
      if(!team.squadIds.includes(playerId)||team.captainId===playerId)return
      team.captainId=playerId
      bulletin(draft,team.name+' appoint captain',draft.players[playerId].name+' will lead the side.')
    });
  },

  setViceCaptain: (playerId) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Cannot change Vice-Captain while a match is in progress.' });
      return;
    }
    mutateGame(get, set, (draft) => {
      draft.teams[draft.userTeamId].viceCaptainId = playerId;
    });
  },

  setWicketkeeper: (playerId) => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ toast: 'Cannot change Wicketkeeper while a match is in progress.' });
      return;
    }
    mutateGame(get, set, (draft) => {
      draft.teams[draft.userTeamId].wicketkeeperId = playerId;
    });
  },

  setPlayingTimePromise: (playerId, promise) => {
    mutateGame(get, set, (draft) => {
      if (draft.players[playerId]) {
        draft.players[playerId].playingTimePromise = promise;
      }
    });
  },

  updateUserTactics: (patch) => {
    mutateGame(get, set, (draft) => {
      const t = draft.teams[draft.userTeamId];
      t.tactics = { ...t.tactics, ...patch };
    });
  },

  updateTrainingPlan: (playerId, patch) => {
    mutateGame(get, set, (draft) => {
      const t = draft.teams[draft.userTeamId];
      const existing = t.trainingPlans[playerId] ?? { playerId, focus: 'NONE', intensity: 'NORMAL' };
      t.trainingPlans[playerId] = { ...existing, ...patch };
    });
  },

  autoTrainBench: () => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const t = draft.teams[draft.userTeamId];
    const count = autoAssignBenchTraining(t, draft.players);
    set({
      game: draft,
      toast: `Coaches assigned overall training plans to ${count} bench player(s).`,
    });
    persistSaveSlot(draft).catch(() => {});
  },

  upgradeStaffMember: (staffId) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const res = upgradeStaffMemberInState(draft, draft.userTeamId, staffId);
    if (!res.ok) {
      set({ toast: res.error ?? 'Cannot upgrade staff.' });
      return;
    }
    const staff = draft.teams[draft.userTeamId]?.staff.find((s) => s.id === staffId);
    set({ game: draft, toast: `${staff?.name ?? 'Staff'} upgraded to Rating ${res.newRating}!` });
  },

  upgradeScout: (scoutId) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const team = draft.teams[draft.userTeamId];
    const scout = team.scouts.find((s) => s.id === scoutId);
    if (!scout) return;
    const cost = 1.5;
    if (team.finances.clubBalanceCr < cost) {
      set({ toast: `Insufficient club balance (needs ₹${cost} Cr).` });
      return;
    }
    team.finances.clubBalanceCr = Number((team.finances.clubBalanceCr - cost).toFixed(2));
    scout.judgingAbility = Math.min(96, scout.judgingAbility + 5);
    scout.judgingPotential = Math.min(96, scout.judgingPotential + 5);
    set({ game: draft, toast: `${scout.name} scouting network upgraded!` });
  },

  scoutPlayerNow: (playerId) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const res = queueScoutTarget(draft, playerId);
    set({ game: draft, toast: res.message });
  },

  toggleRetention: (playerId) => {
    mutateGame(get, set, (draft) => {
      toggleUserRetention(draft, playerId);
    });
  },

  confirmRetentions: () => {
    const cur = get().game;
    if (cur) {
      const problems = getRetentionProblems(cur, cur.userTeamId);
      if (problems.length > 0) {
        set({ toast: `Fix your squad first: ${problems.map((p) => p.message).join(' ')}` });
        return;
      }
    }
    mutateGame(get, set, (draft) => {
      const rng = new SeededRNG(draft.rngState);
      finalizeRetentionsAndStartAuction(draft, rng);
      draft.auction.planning = true;
      draft.rngState = rng.getState();
    });
  },

  placeUserBid: () => {
    mutateGame(get, set, (draft) => {
      placeAuctionBid(draft, draft.userTeamId);
    });
  },

  passUserLot: () => {
    mutateGame(get, set, (draft) => {
      userPassCurrentLot(draft);
    });
  },

  tickAiAuction: () => {
    mutateGame(get, set, (draft) => {
      const rng = new SeededRNG(draft.rngState);
      stepAiAuctionTick(draft, rng);
      draft.rngState = rng.getState();
    });
  },

  resolveAuctionLot: () => {
    mutateGame(get, set, (draft) => {
      const rng = new SeededRNG(draft.rngState);
      skipAndSimulateCurrentLot(draft, rng);
      draft.rngState = rng.getState();
    });
    const g = get().game;
    if (g && (!g.auction.isActive || g.auction.soldLog.length % 10 === 0)) {
      persistSaveSlot(g).catch(() => {});
    }
  },

  skipToAuctionPlayer: (targetPlayerId) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const rng = new SeededRNG(draft.rngState);
    const summary = skipUntilPlayer(draft, targetPlayerId, rng);
    draft.rngState = rng.getState();
    const targetName = draft.players[targetPlayerId]?.name ?? 'target player';
    set({
      game: draft,
      toast: `Simulated ${summary.skippedCount} lots (${summary.soldCount} sold, ${summary.unsoldCount} unsold). Up now: ${targetName}!`,
    });
    persistSaveSlot(draft).catch(() => {});
  },

  simEntireAuction: () => {
    const current = get().game;
    if (!current) return;
    if (typeof Worker !== 'undefined') {
      set({ simProgress: { active: true, pct: 15, label: 'Simulating Auction...' } });
      try {
        const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (ev: MessageEvent<SimWorkerResponse>) => {
          const msg = ev.data;
          if (msg.type === 'PROGRESS') {
            set({ simProgress: { active: true, pct: msg.pct, label: msg.label } });
          } else if (msg.type === 'DONE') {
            worker.terminate();
            set({ game: msg.state, toast: 'Auction completed!', simProgress: null });
            persistSaveSlot(msg.state).catch(() => {});
          }
        };
        worker.onerror = () => {
          worker.terminate();
          set({ simProgress: null });
        };
        worker.postMessage({ type: 'FAST_FORWARD_AUCTION', state: structuredClone(current) });
        return;
      } catch {
        set({ simProgress: null });
      }
    }
    mutateGame(get, set, (draft) => {
      const rng = new SeededRNG(draft.rngState);
      fastForwardAuction(draft, rng);
      draft.rngState = rng.getState();
    });
    set({ toast: 'Auction completed!' });
    const g = get().game;
    if (g) persistSaveSlot(g).catch(() => {});
  },

  respondRtmInvoke: (invoke) => {
    mutateGame(get, set, (draft) => {
      respondUserRtmInvoke(draft, invoke);
    });
  },

  submitRtmRaise: (finalPriceCr) => {
    mutateGame(get, set, (draft) => {
      submitUserRtmRaise(draft, finalPriceCr);
    });
  },

  respondRtmMatch: (match) => {
    mutateGame(get, set, (draft) => {
      respondUserRtmMatch(draft, match);
    });
  },

  assignScoutPool: (scoutId, pool) => {
    mutateGame(get, set, (draft) => {
      const scout = draft.teams[draft.userTeamId].scouts.find((s) => s.id === scoutId);
      if (scout) scout.assignedPool = pool;
    });
  },

  toggleShortlist: (playerId) => {
    mutateGame(get, set, (draft) => {
      if (draft.shortlistIds.includes(playerId)) {
        draft.shortlistIds = draft.shortlistIds.filter((id) => id !== playerId);
      } else {
        draft.shortlistIds.push(playerId);
      }
    });
  },

  proposeTrade: (toTeamId, offeredIds, requestedIds, cashCr) => {
    const current = get().game;
    if (!current) return { accepted: false, reason: 'No active game' };
    const draft = structuredClone(current);
    const fairness = evaluateTradeFairness(draft, draft.userTeamId, toTeamId, offeredIds, requestedIds, cashCr);
    if (!fairness.ok) {
      set({ toast: fairness.reason });
      return { accepted: false, reason: fairness.reason };
    }
    const res = executeTrade(draft, draft.userTeamId, toTeamId, offeredIds, requestedIds, cashCr);
    set({ game: draft, toast: res.reason });
    return { accepted: res.ok, reason: res.reason };
  },

  resolveMoveRequest: (requestId, action) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'No active game' };
    const draft = structuredClone(current);
    const rng = new SeededRNG(draft.rngState);
    const res = engineResolveMove(draft, requestId, action, rng);
    draft.rngState = rng.getState();
    set({ game: draft, toast: res.message });
    return res;
  },

  approachPlayer: (playerId, purpose) => {
    const current = get().game;
    if (!current) return { ok: false, message: 'No active game' };
    const draft = structuredClone(current);
    const rng = new SeededRNG(draft.rngState);
    const res = engineApproachPlayer(draft, playerId, purpose, rng);
    draft.rngState = rng.getState();
    set({ game: draft, toast: res.message });
    return res;
  },

  respondToTradeOffer: (proposalId, accept) => {
    const current = get().game;
    if (!current) return { ok: false, reason: 'No active game' };
    const draft = structuredClone(current);
    const res = engineRespondToTradeOffer(draft, proposalId, accept);
    set({ game: draft, toast: res.reason });
    if (res.ok && accept && res.proposal) {
      const p = res.proposal;
      const toTeam = draft.teams[p.toTeamId];
      const fromTeam = draft.teams[p.fromTeamId];
      const involvedUser = p.toTeamId === draft.userTeamId || p.fromTeamId === draft.userTeamId;
      if (involvedUser) {
        draft.inbox.unshift({
          id: `msg_trade_res_${p.id}`,
          day: draft.clock.day,
          seasonNumber: draft.clock.seasonNumber,
          category: 'TRANSFER',
          title: accept ? 'Trade Accepted' : 'Trade Rejected',
          body: `${accept ? 'Your trade with' : 'Trade rejected by'} ${accept ? (p.toTeamId === draft.userTeamId ? fromTeam?.shortName : toTeam?.shortName) : (p.toTeamId === draft.userTeamId ? fromTeam?.shortName : toTeam?.shortName)}.`,
          isRead: false,
        });
      }
    }
    return { ok: res.ok, reason: res.reason };
  },

  signInjuryCover: (playerId) => {
    const current = get().game;
    if (!current) return { ok: false, error: 'No active game' };
    const draft = structuredClone(current);
    const res = signInjuryReplacement(draft, draft.userTeamId, playerId);
    set({ game: draft, toast: res.ok ? 'Injury replacement signed!' : res.error ?? 'Failed' });
    return res;
  },

  answerPressConference: (msgId, optionId) => {
    mutateGame(get, set, (draft) => {
      const msg = draft.inbox.find((m) => m.id === msgId);
      const opt = msg?.pressOptions?.find((o) => o.id === optionId);
      if (!msg || !opt || msg.selectedPressOptionId) return;
      draft.managerReputation=Math.min(100,Math.max(0,(draft.managerReputation??50)+Math.max(-2,Math.min(2,(opt.confidenceDelta+opt.fanMoodDelta)/3))))
      bulletin(draft,'Press conference · '+draft.teams[draft.userTeamId].shortName,opt.label)
      msg.selectedPressOptionId = optionId;
      msg.actionRequired = false;
      msg.isRead = true;
      const team = draft.teams[draft.userTeamId];
      team.board.confidence = Math.max(10, Math.min(99, team.board.confidence + opt.confidenceDelta));
      const concern=draft.inbox.find(x=>x.conversationPlayerId&&x.seasonNumber===draft.clock.seasonNumber)
      const subject=draft.players[concern?.conversationPlayerId??'']
      if(subject?.contract.teamId===team.id)subject.morale=Math.max(1,Math.min(100,subject.morale+opt.moraleDelta))

      team.board.fanMood = Math.max(10, Math.min(99, team.board.fanMood + opt.fanMoodDelta));
      for (const pid of team.squadIds) {
        if (draft.players[pid]) {
          draft.players[pid].morale = Math.max(20, Math.min(99, draft.players[pid].morale + opt.moraleDelta));
        }
      }
    });
  },

  answerPlayerConversation: (msgId, optionId) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const rng = new SeededRNG(draft.rngState);
    const res = resolvePlayerConversation(draft, msgId, optionId, rng);
    draft.rngState = rng.getState();
    set({ game: draft, toast: res.outcomeText });
  },

  markInboxRead: (msgId) => {
    mutateGame(get, set, (draft) => {
      const m = draft.inbox.find((x) => x.id === msgId);
      if (m) m.isRead = true;
    });
  },

  upgradeTeamFacility: (facility) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const res = upgradeFacility(draft, draft.userTeamId, facility);
    set({ game: draft, toast: res.ok ? `${facility} upgraded!` : res.error ?? 'Upgrade failed' });
  },

  switchUserClub: (newTeamId) => {
    if(get().liveMatch&&!get().liveMatch?.finishedResult)return
    mutateGame(get, set, (draft) => {
      acceptJob(draft,newTeamId)
    });
    if(get().game?.userTeamId!==newTeamId){set({toast:'Offer unavailable. Finish any active match, auction or off-season first.'});return}
    set({activeTab:'DASHBOARD',activeMatchFixtureId:null,liveMatch:null,selectedPlayerId:null,toast:'Accepted new franchise offer!'})
    persistSaveSlot(get().game!).catch(()=>{});
  },

  applyCustomPlayerToGame: (player) => {
    mutateGame(get, set, (draft) => {
      const existing = draft.players[player.id];
      if (existing) {
        ensureRatingLayers(existing);
        const baseRatings = { ...(existing.baseRatings ?? {}) };
        const updated: Player = {
          ...existing,
          name: player.name,
          age: player.age,
          nationality: player.nationality,
          role: player.role,
          isOverseas: player.isOverseas,
          isUncapped: player.isUncapped,
          battingHand: player.battingHand,
          bowlingStyle: player.bowlingStyle,
          archetype: player.archetype,
          basePriceCr: player.basePriceCr,
          batting: { ...player.batting },
          bowling: { ...player.bowling },
          mental: { ...player.mental },
          fielding: { ...player.fielding },
          physical: { ...player.physical },
          hidden: { ...player.hidden },
          // Keep the game's own live counters; the editor's copy may be older.
          battingProfile: player.battingProfile
            ? { ...structuredClone(player.battingProfile), live: existing.battingProfile?.live ?? player.battingProfile.live }
            : existing.battingProfile,
          bowlingProfile: player.bowlingProfile
            ? { ...structuredClone(player.bowlingProfile), live: existing.bowlingProfile?.live ?? player.bowlingProfile.live }
            : existing.bowlingProfile,
          tags: player.tags ? structuredClone(player.tags) : existing.tags,
        };
        // Store edits as mods relative to baseRatings so post-match stat refreshes never overwrite them
        const mods: Record<string, number> = { ...(existing.mods ?? {}) };
        for (const key of ALL_RATING_KEYS) {
          const baseVal = baseRatings[key] ?? getPlayerAttr(updated, key);
          baseRatings[key] = baseVal;
          const targetVal = getPlayerAttr(updated, key);
          const diff = Math.round(targetVal - baseVal);
          if (diff !== 0) mods[key] = diff;
          else delete mods[key];
        }
        updated.baseRatings = baseRatings;
        updated.mods = mods;
        recomputeRatings(updated);
        if (needsSimulatedCareer(updated)) {
          // A player with no history (e.g. created before stats were simulated): build one from his ratings.
          const rng = new SeededRNG(draft.rngState);
          simulateCareerForPlayer(updated, rng);
          draft.rngState = rng.getState();
        }
        draft.players[player.id] = updated;
      }
    });
  },

  addCustomPlayerToGame: (player, options = {}) => {
    mutateGame(get, set, (draft) => {
      if (draft.players[player.id]) {
        set({ toast: `A player with id ${player.id} already exists.` });
        return;
      }
      const nextPlayer = structuredClone(player);
      if (needsSimulatedCareer(nextPlayer)) {
        const rng = new SeededRNG(draft.rngState);
        simulateCareerForPlayer(nextPlayer, rng);
        draft.rngState = rng.getState();
      }
      ensureRatingLayers(nextPlayer);
      draft.players[nextPlayer.id] = nextPlayer;

      if (options.addToUserSquad) {
        const team = draft.teams[draft.userTeamId];
        if (!team) {
          set({ toast: `${nextPlayer.name} added to the player database.` });
          return;
        }
        const overseasCount = team.squadIds.filter((id) => draft.players[id]?.isOverseas).length;
        if (team.squadIds.length >= MAX_SQUAD_SIZE) {
          nextPlayer.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };
          if (!draft.domesticPoolIds.includes(nextPlayer.id)) draft.domesticPoolIds.push(nextPlayer.id);
          set({ toast: `${nextPlayer.name} added as free agent (squad full at ${MAX_SQUAD_SIZE}).` });
          return;
        }
        if (nextPlayer.isOverseas && overseasCount >= MAX_OVERSEAS) {
          nextPlayer.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };
          if (!draft.domesticPoolIds.includes(nextPlayer.id)) draft.domesticPoolIds.push(nextPlayer.id);
          set({ toast: `${nextPlayer.name} added as free agent (overseas cap ${MAX_OVERSEAS} reached).` });
          return;
        }
        if (team.finances.purseRemainingCr < nextPlayer.basePriceCr) {
          nextPlayer.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };
          if (!draft.domesticPoolIds.includes(nextPlayer.id)) draft.domesticPoolIds.push(nextPlayer.id);
          set({ toast: `${nextPlayer.name} added as free agent (insufficient purse).` });
          return;
        }

        nextPlayer.contract = {
          teamId: team.id,
          salaryCr: nextPlayer.basePriceCr,
          yearsRemaining: 1,
        };
        team.squadIds.push(nextPlayer.id);
        team.finances.playerWagesCr = Number(
          team.squadIds.reduce((s, id) => s + (draft.players[id]?.contract.salaryCr ?? 0), 0).toFixed(2)
        );
        recomputePurse(team);
        set({
          toast: `${nextPlayer.name} signed to ${team.shortName} (₹${nextPlayer.basePriceCr.toFixed(2)} Cr, 1 yr).`,
        });
      } else {
        nextPlayer.contract = { teamId: null, salaryCr: 0, yearsRemaining: 0 };
        if (!draft.domesticPoolIds.includes(nextPlayer.id)) draft.domesticPoolIds.push(nextPlayer.id);
        set({ toast: `${nextPlayer.name} added to the player database (free agent).` });
      }
    });
  },

  setPlayerDevelopmentPath: (playerId, path) => {
    mutateGame(get, set, (draft) => {
      const p = draft.players[playerId];
      if (!p) return;
      if (!p.grooming) {
        p.grooming = {
          stage: p.isUncapped ? 'DEVELOPING' : 'BREAKOUT',
          seasonsTracked: 0,
          ballsFaced: 0,
          ballsBowled: 0,
          matchesPlayed: 0,
          paceBallsFaced: 0,
          spinBallsFaced: 0,
          ppBallsBowled: 0,
          midBallsBowled: 0,
          deathBallsBowled: 0,
          clutchBalls: 0,
          potentialRealized: 0,
          lastGrowthDay: draft.clock.day,
          growthHistory: [],
          trainingFocusHistory: [],
          ceilingReached: false,
        };
      }
      p.grooming.developmentPath = path;
    });
  },

  setPlayerMentor: (playerId, mentorId) => {
    mutateGame(get, set, (draft) => {
      const p = draft.players[playerId];
      if (!p || !p.grooming) return;
      p.grooming.mentorId = mentorId;
    });
  },

  toggleDomesticLoan: (playerId) => {
    mutateGame(get, set, (draft) => {
      const p = draft.players[playerId];
      if (!p || !p.grooming) return;
      p.grooming.isOnDomesticLoan = !p.grooming.isOnDomesticLoan;
      const team = p.contract.teamId ? draft.teams[p.contract.teamId] : null;
      if (p.grooming.isOnDomesticLoan && team) {
        team.playingXIIds = team.playingXIIds.filter((id) => id !== playerId);
        team.batFirstXIIds = team.batFirstXIIds?.filter((id) => id !== playerId);
        team.bowlFirstXIIds = team.bowlFirstXIIds?.filter((id) => id !== playerId);
      }
    });
  },
})));
