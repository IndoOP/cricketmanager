import Dexie, { Table } from 'dexie';
import { GameState } from '../engine/types';

export interface SaveSlot {
  saveId: string;
  saveName: string;
  teamShortName: string;
  seasonNumber: number;
  day: number;
  updatedAt: number;
  version: number;
  state: GameState;
}

class IPLManagerDB extends Dexie {
  saves!: Table<SaveSlot, string>;

  constructor() {
    super('IPLManagerDB');
    this.version(1).stores({
      saves: 'saveId, updatedAt, saveName',
    });
    this.version(2).stores({
      saves: 'saveId, updatedAt, saveName',
    });
    this.version(3).stores({
      saves: 'saveId, updatedAt, saveName',
    });
  }
}

export const db = new IPLManagerDB();

export async function persistSaveSlot(state: GameState): Promise<void> {
  const team = state.teams[state.userTeamId];
  await db.saves.put({
    saveId: state.saveId,
    saveName: state.saveName,
    teamShortName: team?.shortName ?? 'IPL',
    seasonNumber: state.clock.seasonNumber,
    day: state.clock.day,
    updatedAt: Date.now(),
    version: state.version,
    state: structuredClone(state),
  });
}

export async function listSaveSlots(): Promise<SaveSlot[]> {
  return db.saves.orderBy('updatedAt').reverse().toArray();
}

export async function loadSaveSlot(saveId: string): Promise<GameState | null> {
  const slot = await db.saves.get(saveId);
  return slot?.state ?? null;
}

export async function deleteSaveSlot(saveId: string): Promise<void> {
  await db.saves.delete(saveId);
}
