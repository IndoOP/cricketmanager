import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import { createNewGame } from '../engine/seasonEngine';
import { SeededRNG } from '../engine/rng';
import { auctionAdvice } from '../engine/auctionAdvice';
import { AuctionPlanner } from '../ui/components/AuctionPlanner';
import { finalizeRetentionsAndStartAuction, fastForwardAuction, stepAiAuctionTick,
  placeAuctionBid, resolveCurrentAuctionLot, prepareRetentionPhase } from '../engine/auctionEngine';

function setup() {
  const s = createNewGame({userTeamId:'team_mi',seed:721});
  const rng = new SeededRNG(s.rngState);
  finalizeRetentionsAndStartAuction(s,rng);
  const a=s.auction, t=s.teams[s.userTeamId], p=s.players[a.currentPlayerId!];
  return {s,rng,t,a,p};
}

it('pauses the first lot and produces stable staff advice without consuming match RNG',()=>{
  const {s,rng,t,a}=setup();
  a.planning=true;
  const before=JSON.stringify(s);
  expect(stepAiAuctionTick(s,rng)).toBe('WAITING');
  expect(placeAuctionBid(s,t.id)).toBe(false);
  const report=auctionAdvice(s);
  expect(report.rows).toHaveLength(a.playerQueue.length+1);
  expect(report.watch.size).toBeGreaterThan(0);
  expect(report.picks.size).toBeGreaterThan(0);
  expect(report.rows.map(r=>r.high)).toEqual(auctionAdvice(s).rows.map(r=>r.high));
  expect(renderToStaticMarkup(<AuctionPlanner s={s}/>)).toContain('Play lot by lot');
  expect(JSON.stringify(s)).toEqual(before);
});

it('pursues a target despite a low valuation and stops at the next illegal increment',()=>{
  const {s,t,a,p,rng}=setup();
  t.bidLimits={[p.id]:p.basePriceCr};
  a.lotValues=Object.fromEntries(Object.keys(s.teams).map(id=>[id,0]));
  expect(stepAiAuctionTick(s,rng,true)).toBe('BID');
  expect(a.highestBidderTeamId).toBe(t.id);
  expect(placeAuctionBid(s,'team_csk')).toBe(true);
  a.lotValues[t.id]=50;
  expect(placeAuctionBid(s,t.id)).toBe(false);
  expect(stepAiAuctionTick(s,rng,true)).toBe('WAITING');
});

it('will not match an RTM raise above the cap',()=>{
  const {s,t,a,p}=setup();
  p.previousTeamId=t.id;
  t.bidLimits={[p.id]:p.basePriceCr};
  a.lotValues={team_mi:50,team_csk:50};
  expect(placeAuctionBid(s,'team_csk')).toBe(true);
  resolveCurrentAuctionLot(s,false);
  expect(p.contract.teamId).toBe('team_csk');
});

it('reserves a place and funds for a last-lot target, then clears limits next season',()=>{
  const {s,t,a,rng}=setup();
  const id=a.playerQueue.find(id=>!s.players[id].isOverseas && !s.players[id].previousTeamId)!;
  a.playerQueue=a.playerQueue.filter(pid=>pid!==id);
  a.playerQueue.push(id);
  t.bidLimits={[id]:35};
  a.planning=true;
  fastForwardAuction(s,rng);
  expect(a.phase).toBe('COMPLETED');
  expect(a.soldLog.find(l=>l.playerId===id)?.teamId).toBe(t.id);
  expect(s.players[id].contract.salaryCr).toBeLessThanOrEqual(35);
  expect(t.squadIds.length).toBeGreaterThanOrEqual(18);
  expect(t.finances.purseRemainingCr).toBeGreaterThanOrEqual(0);
  prepareRetentionPhase(s,'MINI');
  expect(t.bidLimits).toBeUndefined();
});
