import { describe, it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { approachPlayer, processPlayerMoves, releasePlayerToPool, resolveMoveRequest } from '../engine/playerMoveEngine';
import { recomputePurse } from '../engine/playerUtils';
import { SeededRNG } from '../engine/rng';
import type { GameState, PlayerMoveRequest } from '../engine/types';

function game(seed = 808): GameState {
  const s = createNewGame({ userTeamId: 'team_mi', difficulty: 'NORMAL', startAtLeague: true, seed } as any);
  s.tradeWindowOpen = true;
  s.auction.isActive = false;
  for (const t of Object.values(s.teams)) { t.finances.purseAdjustmentCr = (t.finances.purseAdjustmentCr ?? 0) + 40; recomputePurse(t); }
  return s;
}

function runRounds(s: GameState, days: number, seed: number) {
  const all: PlayerMoveRequest[] = [];
  for (let d = 1; d <= days; d++) {
    s.clock.day = d;
    all.push(...processPlayerMoves(s, new SeededRNG(seed * 1000 + d)));
  }
  return all;
}

const lost = (s: GameState) => {
  const onSquad = new Set(Object.values(s.teams).flatMap((t) => t.squadIds));
  const pool = new Set(s.domesticPoolIds);
  return Object.values(s.players).filter((p) => !p.isRetired && !onSquad.has(p.id) && !pool.has(p.id)).length;
};

describe('player-driven moves', () => {
  it('generates player requests and franchise approaches over a window, never losing anyone', () => {
    let toUser = 0, approaches = 0, playerOrigin = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = game(seed);
      // unhappy bench players ask to leave more often
      for (const id of s.teams.team_mi.squadIds.slice(-6)) s.players[id].happiness = 30;
      const made = runRounds(s, 40, seed);
      toUser += made.filter((r) => r.fromTeamId === 'team_mi').length;
      approaches += made.filter((r) => r.origin === 'SUITOR').length;
      playerOrigin += made.filter((r) => r.origin === 'PLAYER').length;
      expect(lost(s)).toBe(0);
      for (const t of Object.values(s.teams)) expect(t.squadIds.length).toBeLessThanOrEqual(25);
    }
    expect(toUser).toBeGreaterThan(0);
    expect(approaches).toBeGreaterThan(0);
    expect(playerOrigin).toBeGreaterThan(0);
  });

  it('releasing a player sends him to the auction pool with RTM info and frees salary', () => {
    const s = game();
    const mi = s.teams.team_mi;
    const id = mi.squadIds[5];
    const wagesBefore = mi.finances.playerWagesCr;
    const sal = s.players[id].contract.salaryCr;
    s.auction.retainedByTeam.team_mi = [...mi.squadIds];
    expect(releasePlayerToPool(s, id)).toBe(true);
    expect(mi.squadIds).not.toContain(id);
    expect(s.players[id].contract.teamId).toBeNull();
    expect(s.players[id].previousTeamId).toBe('team_mi');
    expect(s.domesticPoolIds).toContain(id);
    expect(s.auction.retainedByTeam.team_mi).not.toContain(id);
    expect(mi.finances.playerWagesCr).toBeCloseTo(wagesBefore - sal, 1);
  });

  const mkReq = (s: GameState, kind: 'TRADE' | 'RELEASE', origin: 'PLAYER' | 'SUITOR', dest: string | null): PlayerMoveRequest => {
    const pid = s.teams.team_mi.squadIds[12];
    const r: PlayerMoveRequest = {
      id: 'req_test', playerId: pid, kind, origin, fromTeamId: 'team_mi', destinationTeamId: dest,
      reasons: ['better title chances'], status: 'PENDING', dayCreated: 1, seasonNumber: 1, expiresDay: 11,
    };
    s.moveRequests = [r];
    return r;
  };

  it('granting a release request releases him; granting a trade request lists him and invites a cash bid', () => {
    const s = game();
    const r1 = mkReq(s, 'RELEASE', 'PLAYER', null);
    expect(resolveMoveRequest(s, r1.id, 'GRANT', new SeededRNG(1)).ok).toBe(true);
    expect(s.players[r1.playerId].contract.teamId).toBeNull();

    const s2 = game();
    const dest = Object.values(s2.teams).find((t) => t.id !== 'team_mi' && t.squadIds.length < 25)!;
    const r2 = mkReq(s2, 'TRADE', 'PLAYER', dest.id);
    const res = resolveMoveRequest(s2, r2.id, 'GRANT', new SeededRNG(1));
    expect(res.ok).toBe(true);
    expect(s2.players[r2.playerId].availableForTrade).toBe(true);
    expect(s2.players[r2.playerId].contract.teamId).toBe('team_mi'); // still ours until the user accepts a bid
  });

  it('refusing hurts happiness and repeat refusals unsettle the player', () => {
    const s = game();
    const r = mkReq(s, 'TRADE', 'PLAYER', 'team_csk');
    const p = s.players[r.playerId];
    const h = p.happiness;
    resolveMoveRequest(s, r.id, 'DENY', new SeededRNG(1));
    expect(p.happiness).toBeLessThan(h);
    expect(p.moveDenials).toBe(1);
    const r2 = { ...r, id: 'req2', status: 'PENDING' as const };
    s.moveRequests!.unshift(r2);
    const morale = p.morale;
    resolveMoveRequest(s, r2.id, 'DENY', new SeededRNG(2));
    expect(p.morale).toBeLessThan(morale);
  });

  it('user approaches: outcomes are consistent (release -> pool, trade -> listed) and some succeed', () => {
    let successes = 0, releases = 0, listed = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const s = game(seed);
      s.managerReputation = 80;
      releasePlayerToPool(s, s.teams.team_mi.squadIds.find((id) => !s.players[id].isOverseas)!); // make room
      const other = s.teams.team_csk;
      const target = other.squadIds[seed % other.squadIds.length];
      const purpose = seed % 2 ? 'TRADE' : 'RELEASE';
      const res = approachPlayer(s, target, purpose, new SeededRNG(seed));
      const p = s.players[target];
      if (res.ok) {
        successes++;
        if (purpose === 'RELEASE') { releases++; expect(p.contract.teamId).toBeNull(); expect(s.domesticPoolIds).toContain(target); }
        else { listed++; expect(p.availableForTrade).toBe(true); expect(p.contract.teamId).toBe('team_csk'); }
      } else {
        expect(p.contract.teamId === 'team_csk' || p.contract.teamId === null).toBe(true);
      }
      expect(s.moveRequests!.length).toBeLessThanOrEqual(1);
    }
    expect(successes).toBeGreaterThan(0);
    expect(releases + listed).toBe(successes);
  });

  it('cannot approach when the window is closed, or a player on your own club', () => {
    const s = game();
    s.tradeWindowOpen = false;
    expect(approachPlayer(s, s.teams.team_csk.squadIds[0], 'TRADE', new SeededRNG(1)).ok).toBe(false);
    s.tradeWindowOpen = true;
    expect(approachPlayer(s, s.teams.team_mi.squadIds[0], 'TRADE', new SeededRNG(1)).ok).toBe(false);
  });
});
