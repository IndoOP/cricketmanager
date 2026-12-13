import { advanceSingleDay } from '../engine/seasonEngine';
import { fastForwardAuction } from '../engine/auctionEngine';
import { SeededRNG } from '../engine/rng';
import { GameState } from '../engine/types';

export type SimWorkerRequest =
  | { type: 'SIM_TO_NEXT_EVENT'; state: GameState }
  | { type: 'FAST_FORWARD_AUCTION'; state: GameState };

export type SimWorkerResponse =
  | { type: 'PROGRESS'; pct: number; label: string }
  | { type: 'DONE'; state: GameState; pendingUserMatchFixtureId?: string | null };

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
      const res = advanceSingleDay(draft, false);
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
