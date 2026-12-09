// Decoupled typed Event Bus for engine modules

export type GameEventMap = {
  MATCH_PLAYED: { matchId: string; winnerId: string | null; seasonNumber: number };
  PLAYER_INJURED: { playerId: string; teamId: string | null; injuryType: string; days: number };
  PLAYER_RECOVERED: { playerId: string; teamId: string | null };
  BID_WON: { playerId: string; teamId: string; priceCr: number; viaRtm: boolean };
  TRAINING_COMPLETED: { day: number; improvedPlayerIds: string[] };
  TRADE_COMPLETED: { fromTeamId: string; toTeamId: string };
  TRADE_OFFER_SENT: { fromTeamId: string; toTeamId: string };
  CONTRACT_SIGNED: { playerId: string; teamId: string; salaryCr: number; years: number };
  PHASE_CHANGED: { oldPhase: string; newPhase: string; seasonNumber: number };
  BOARD_CONFIDENCE_CHANGED: { teamId: string; confidence: number; delta: number };
};

export type GameEventName = keyof GameEventMap;
type Listener<K extends GameEventName> = (payload: GameEventMap[K]) => void;

export class EventBus {
  private listeners = new Map<GameEventName, Set<Listener<any>>>();

  on<K extends GameEventName>(event: K, listener: Listener<K>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
    return () => {
      this.listeners.get(event)?.delete(listener);
    };
  }

  emit<K extends GameEventName>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      fn(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export const gameEvents = new EventBus();
