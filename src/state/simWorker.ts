import { advanceSingleDay } from '../engine/seasonEngine';
import { fastForwardAuction } from '../engine/auctionEngine';
import { evaluateGamePlan, PlanEvalResult } from '../engine/gamePlan';
import { SeededRNG } from '../engine/rng';
import { GameState, Player, Team, Venue } from '../engine/types';

export type SimWorkerRequest =
  | { type: 'SIM_TO_NEXT_EVENT'; state: GameState }
  | { type: 'FAST_FORWARD_AUCTION'; state: GameState }
  | {
      type: 'EVALUATE_GAME_PLAN';
      userTeam: Team;
      oppTeam: Team;
      players: Record<string, Player>;
      venue: Venue;
      seed: number;
      nMatches?: number;
    };

export type SimWorkerResponse =
  | { type: 'PROGRESS'; pct: number; label: string }
  | { type: 'DONE'; state: GameState; pendingUserMatchFixtureId?: string | null }
  | { type: 'GAME_PLAN_RESULT'; result: PlanEvalResult };

self.onmessage = (e: MessageEvent<SimWorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'FAST_FORWARD_AUCTION') {
    const draft = msg.state;
    const rng = new SeededRNG(draft.rngState);
    (self as unknown as Worker).postMessage({ type: 'PROGRESS', pct: 25, label: 'Simulating Auction...' });
    fastForwardAuction(draft, rng);
    draft.rngState = rng.getState();
    (self as unknown as Worker).postMessage({ type: 'DONE', state: draft });
    return;
  }

  if (msg.type === 'EVALUATE_GAME_PLAN') {
    (self as unknown as Worker).postMessage({ type: 'PROGRESS', pct: 35, label: `Simulating ${msg.nMatches ?? 200} matches...` });
    const result = evaluateGamePlan({
      userTeam: msg.userTeam,
      oppTeam: msg.oppTeam,
      players: msg.players,
      venue: msg.venue,
      seed: msg.seed,
      nMatches: msg.nMatches,
    });
    (self as unknown as Worker).postMessage({ type: 'GAME_PLAN_RESULT', result });
    return;
  }

  if (msg.type === 'SIM_TO_NEXT_EVENT') {
    const draft = msg.state;
    let pending: string | null = null;
    const maxSteps = 45;
    for (let i = 0; i < maxSteps; i++) {
      if (i % 5 === 0) {
        (self as unknown as Worker).postMessage({
          type: 'PROGRESS',
          pct: Math.min(95, Math.round((i / maxSteps) * 100)),
          label: `Simulating Day ${draft.clock.day}...`,
        });
      }
      const res = advanceSingleDay(draft, false, true);
      if (draft.offSeason||draft.sacked) break;
      if (res.pendingUserMatchFixtureId) {
        pending = res.pendingUserMatchFixtureId;
        break;
      }
      if (draft.auction.isActive || draft.clock.day === 1) break;
    }
    (self as unknown as Worker).postMessage({
      type: 'DONE',
      state: draft,
      pendingUserMatchFixtureId: pending,
    });
  }
};
