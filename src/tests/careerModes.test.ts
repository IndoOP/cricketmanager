import { legacyNames } from '../data/careerModes';
import { expect, it } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { finalizeRetentionsAndStartAuction } from '../engine/auctionEngine';
import { processOffSeasonProgression } from '../engine/trainingEngine';
import { SeededRNG } from '../engine/rng';

const options = { userTeamId:'team_mi', seed:123 };
it('offers the complete legacy roster and freezes ages across the database', () => {
  const s = createNewGame({...options, careerMode:'LEGACY'});
  const rng = new SeededRNG(123);
  finalizeRetentionsAndStartAuction(s,rng,true);
  const lots = [s.auction.currentPlayerId, ...s.auction.playerQueue];
  const names = lots.filter(id => id?.startsWith('auc_legacy_')).map(id => s.players[id!].name);
  expect(names.sort()).toEqual(legacyNames);
  expect(new Set(names).size).toBeGreaterThanOrEqual(143);
  expect(names).toEqual(expect.arrayContaining(['Suresh Raina','Andre Russell','Brendon McCullum','MS Dhoni']));
  for (const name of names) expect(Object.values(s.players).filter(p => p.name === name)).toHaveLength(1);
  expect(s.players.auc_legacy_andre_russell.batting.power).toBe(99);
  expect(s.players.auc_legacy_brendon_mccullum.role).toBe('WICKETKEEPER');
  expect(s.players.auc_legacy_suresh_raina.fielding.ground).toBe(99);
  const ages = () => Object.values(s.players).map(p => p.age);
  const before = ages();
  expect(processOffSeasonProgression(s,rng)).toEqual([]);
  expect(ages()).toEqual(before);
});

it('opens 2027 with 249 contracted players and the auction closing totals', () => {
  const s = createNewGame({...options, careerMode:'TIMELINE'});
  expect(Object.keys(s.players).some(id => id.startsWith('auc_legacy_'))).toBe(false);
  expect(s.clock).toMatchObject({year:2027,phase:'LEAGUE'});
  const overseas = {csk:6,dc:7,gt:7,kkr:8,lsg:6,mi:7,pbks:8,rr:8,rcb:8,srh:8};
  for (const [club,count] of Object.entries(overseas)) {
    const t = s.teams['team_'+club];
    const squad = t.squadIds.map(id => s.players[id]);
    expect(squad.length,club).toBe(club === 'mi' ? 24 : 25);
    expect(squad.filter(p => p.isOverseas).length,club).toBe(count);
    expect(squad.every(p => p.contract.teamId === t.id && !s.domesticPoolIds.includes(p.id))).toBe(true);
    expect(new Set(t.playingXIIds).size,club).toBe(11);
    expect(t.playingXIIds.every(id => t.squadIds.includes(id))).toBe(true);
    expect(t.playingXIIds.filter(id => s.players[id].isOverseas).length).toBeLessThanOrEqual(4);
  }
  const bought = Object.values(s.players).filter(p => p.id.startsWith('auc_') && p.contract.teamId);
  expect(bought).toHaveLength(68);
  expect(bought.reduce((n,p) => n+p.contract.salaryCr,0)).toBeCloseTo(223.25);
  expect(s.teams.team_mi.finances.purseRemainingCr).toBe(0.15);
  expect(bought.find(p => p.name === 'Matheesha Pathirana')?.contract).toMatchObject({teamId:'team_mi',salaryCr:28});
});
