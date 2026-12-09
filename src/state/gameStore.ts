import { create } from 'zustand';
import {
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
} from '../engine/seasonEngine';
import { SeededRNG } from '../engine/rng';
import { LiveMatchState, simulateMatch, venueMatchesPlayed } from '../engine/matchEngine';
import { autoPickPlayingXI } from '../data/dbLoader';
import {
  fastForwardAuction,
  finalizeRetentionsAndStartAuction,
  placeAuctionBid,
  skipAndSimulateCurrentLot,
  skipUntilPlayer,
  stepAiAuctionTick,
  toggleUserRetention,
  userPassCurrentLot,
} from '../engine/auctionEngine';
import { evaluateAndSubmitTrade, signInjuryReplacement } from '../engine/scoutingEngine';
import { respondToTradeOffer as engineRespondToTradeOffer } from '../engine/tradeEngine';
import { autoAssignBenchTraining } from '../engine/trainingEngine';
import { persistSaveSlot } from './saveDb';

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
  | 'CLUB';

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

  startNewGame: (teamId: string, difficulty: DifficultyLevel, startAtLeague: boolean) => void;
  loadGameState: (state: GameState) => void;
  saveCurrentGame: () => Promise<void>;

  advanceDay: () => void;
  simToNextEvent: () => void;
  quickSimFixture: (fixtureId: string) => void;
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

  assignScoutPool: (scoutId: string, pool: string) => void;
  toggleShortlist: (playerId: string) => void;
  proposeTrade: (
    toTeamId: string,
    offeredIds: string[],
    requestedIds: string[],
    cashCr: number
  ) => { accepted: boolean; reason: string };
  respondToTradeOffer: (proposalId: string, accept: boolean) => { ok: boolean; reason: string };
  signInjuryCover: (playerId: string) => { ok: boolean; error?: string };

  answerPressConference: (msgId: string, optionId: string) => void;
  markInboxRead: (msgId: string) => void;
  upgradeTeamFacility: (facility: keyof Team['facilities']) => void;
  switchUserClub: (newTeamId: string) => void;
  applyCustomPlayerToGame: (player: Player) => void;
  /** Add a brand-new custom player to the live game database (and optionally the user's squad). */
  addCustomPlayerToGame: (player: Player, options?: { addToUserSquad?: boolean }) => void;
}

function mutateGame(
  get: () => GameStore,
  set: (partial: Partial<GameStore>) => void,
  fn: (draft: GameState) => void
) {
  const current = get().game;
  if (!current) return;
  const draft = structuredClone(current);
  fn(draft);
  set({ game: draft });
}

export const useGameStore = create<GameStore>((set, get) => ({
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

  setActiveTab: (tab) => set({ activeTab: tab }),
  setSelectedPlayerId: (id) => set({ selectedPlayerId: id }),
  setActiveMatchFixtureId: (id) => set({ activeMatchFixtureId: id }),
  setLiveMatch: (live) => set({ liveMatch: live }),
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

  startNewGame: (teamId, difficulty, startAtLeague) => {
    const state = createNewGame({ userTeamId: teamId, difficulty, startAtLeague });
    set({
      game: state,
      activeTab: startAtLeague ? 'DASHBOARD' : 'AUCTION',
      selectedPlayerId: null,
      activeMatchFixtureId: null,
      lastMatchResult: null,
      liveMatch: null,
      isLivePlaying: false,
    });
    persistSaveSlot(state).catch(() => {});
  },

  loadGameState: (state) => {
    set({
      game: state,
      activeTab: 'DASHBOARD',
      selectedPlayerId: null,
      activeMatchFixtureId: null,
      lastMatchResult: null,
      liveMatch: null,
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
    const draft = structuredClone(current);
    const { pendingUserMatchFixtureId } = advanceSingleDay(draft, false);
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

  simToNextEvent: () => {
    const live = get().liveMatch;
    if (live && !live.finishedResult) {
      set({ activeTab: 'MATCH_CENTER', toast: 'Finish your live match first.' });
      return;
    }
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    let pendingId: string | null = null;
    for (let i = 0; i < 30; i++) {
      if (draft.clock.day === 6 && draft.auction.isActive) {
        set({ game: draft, activeTab: 'AUCTION', toast: 'Auction Day!' });
        return;
      }
      const res = advanceSingleDay(draft, false);
      if (res.pendingUserMatchFixtureId) {
        pendingId = res.pendingUserMatchFixtureId;
        break;
      }
    }
    if (pendingId) {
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

  quickSimFixture: (fixtureId) => {
    const current = get().game;
    if (!current) return;
    const draft = structuredClone(current);
    const fix = draft.fixtures.find((f) => f.id === fixtureId);
    if (!fix || fix.played) return;
    if (fix.homeTeamId === draft.userTeamId || fix.awayTeamId === draft.userTeamId) {
      const ut = draft.teams[draft.userTeamId];
      const batErrs = validateXI(ut, draft.players, ut.batFirstXIIds ?? ut.playingXIIds);
      const bowlErrs = validateXI(ut, draft.players, ut.bowlFirstXIIds ?? ut.playingXIIds);
      const allErrs = Array.from(new Set([...batErrs, ...bowlErrs]));
      if (allErrs.length > 0) {
        set({ toast: `Invalid XI: ${allErrs[0]}` });
        return;
      }
    }
    const rng = new SeededRNG(draft.rngState);
    const home = draft.teams[fix.homeTeamId];
    const away = draft.teams[fix.awayTeamId];
    const venue = draft.venues[fix.venueId] ?? Object.values(draft.venues)[0];
    const res = simulateMatch({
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
    advanceSingleDay(draft, true);
    draft.rngState = rng.getState();
    set({ game: draft, lastMatchResult: res, activeMatchFixtureId: fixtureId });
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
    advanceSingleDay(draft, true);
    draft.rngState = rng.getState();
    set({ game: draft, lastMatchResult: result, activeMatchFixtureId: fixtureId });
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
      draft.teams[draft.userTeamId].captainId = playerId;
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
    const team = draft.teams[draft.userTeamId];
    const staff = team.staff.find((s) => s.id === staffId);
    if (!staff) return;
    if (staff.rating >= 96) {
      set({ toast: `${staff.name} is already world-class (${staff.rating}).` });
      return;
    }
    const cost = 2.5;
    if (team.finances.clubBalanceCr < cost) {
      set({ toast: `Insufficient club balance (needs ₹${cost} Cr).` });
      return;
    }
    team.finances.clubBalanceCr = Number((team.finances.clubBalanceCr - cost).toFixed(2));
    staff.rating = Math.min(96, staff.rating + 5);
    staff.salaryCr = Number((staff.salaryCr + 0.25).toFixed(2));
    team.finances.staffWagesCr = Number(team.staff.reduce((s, st) => s + st.salaryCr, 0).toFixed(2));
    set({ game: draft, toast: `${staff.name} upgraded to Rating ${staff.rating}!` });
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
    mutateGame(get, set, (draft) => {
      const p = draft.players[playerId];
      if (!p) return;
      const existing = draft.scoutReports[playerId];
      const newKnowledge = Math.min(100, (existing?.knowledgeLevel ?? 0) + 40);
      const trueOvr = getPlayerOverall(p);
      const truePot = p.hidden.potential;
      const spreadOvr = Math.max(0, Math.round(((100 - newKnowledge) / 100) * 10));
      const spreadPot = Math.max(1, Math.round(((100 - newKnowledge) / 100) * 14));
      draft.scoutReports[playerId] = {
        playerId,
        knowledgeLevel: newKnowledge,
        estimatedOverallMin: Math.max(40, trueOvr - spreadOvr),
        estimatedOverallMax: Math.min(98, trueOvr + spreadOvr),
        estimatedPotentialMin: Math.max(45, truePot - spreadPot),
        estimatedPotentialMax: Math.min(99, truePot + spreadPot),
        lastUpdatedDay: draft.clock.day,
        notes:
          truePot >= 84
            ? 'High-ceiling prospect with strong IPL potential.'
            : trueOvr >= 74
            ? 'Ready-made squad contributor.'
            : 'Developing domestic depth option.',
      };
    });
    set({ toast: 'Targeted scouting report updated!' });
  },

  toggleRetention: (playerId) => {
    mutateGame(get, set, (draft) => {
      toggleUserRetention(draft, playerId);
    });
  },

  confirmRetentions: () => {
    mutateGame(get, set, (draft) => {
      const rng = new SeededRNG(draft.rngState);
      finalizeRetentionsAndStartAuction(draft, rng);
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
  },

  simEntireAuction: () => {
    mutateGame(get, set, (draft) => {
      const rng = new SeededRNG(draft.rngState);
      fastForwardAuction(draft, rng);
      draft.rngState = rng.getState();
    });
    set({ toast: 'Auction completed!' });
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
    const res = evaluateAndSubmitTrade(draft, draft.userTeamId, toTeamId, offeredIds, requestedIds, cashCr);
    set({ game: draft, toast: res.reason });
    return { accepted: res.accepted, reason: res.reason };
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
      if (!msg || !opt) return;
      msg.selectedPressOptionId = optionId;
      msg.actionRequired = false;
      msg.isRead = true;
      const team = draft.teams[draft.userTeamId];
      team.board.confidence = Math.max(10, Math.min(99, team.board.confidence + opt.confidenceDelta));
      team.board.fanMood = Math.max(10, Math.min(99, team.board.fanMood + opt.fanMoodDelta));
      for (const pid of team.squadIds) {
        if (draft.players[pid]) {
          draft.players[pid].morale = Math.max(20, Math.min(99, draft.players[pid].morale + opt.moraleDelta));
        }
      }
    });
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
    mutateGame(get, set, (draft) => {
      draft.teams[draft.userTeamId].isUserControlled = false;
      draft.userTeamId = newTeamId;
      draft.teams[newTeamId].isUserControlled = true;
      draft.saveName = `${draft.teams[newTeamId].shortName} Career`;
    });
    set({ toast: 'Accepted new franchise offer!' });
  },

  applyCustomPlayerToGame: (player) => {
    mutateGame(get, set, (draft) => {
      if (draft.players[player.id]) {
        draft.players[player.id] = {
          ...draft.players[player.id],
          role: player.role,
          isOverseas: player.isOverseas,
          basePriceCr: player.basePriceCr,
          batting: { ...player.batting },
          bowling: { ...player.bowling },
          mental: { ...player.mental },
          fielding: { ...draft.players[player.id].fielding, catching: player.fielding.catching },
          physical: { ...draft.players[player.id].physical, fitness: player.physical.fitness },
        };
      }
    });
  },

  addCustomPlayerToGame: (player, options = {}) => {
    mutateGame(get, set, (draft) => {
      if (draft.players[player.id]) {
        set({ toast: `A player with id ${player.id} already exists.` });
        return;
      }
      draft.players[player.id] = player;
      if (options.addToUserSquad) {
        const team = draft.teams[draft.userTeamId];
        if (team && team.squadIds.length < 25 && !team.squadIds.includes(player.id)) {
          team.squadIds.push(player.id);
          set({
            toast: `${player.name} added to your squad and database.`,
          });
        } else if (team) {
          set({
            toast: `${player.name} added to the database (squad full — sign them via Auction/Transfers).`,
          });
        } else {
          set({ toast: `${player.name} added to the player database.` });
        }
      } else {
        set({ toast: `${player.name} added to the player database (free agent).` });
      }
    });
  },
}));
