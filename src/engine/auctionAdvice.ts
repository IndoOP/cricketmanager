import type { GameState } from './types';
import { canTeamBid, computePoolStats, intrinsicValue } from './auctionEngine';
import { needs } from './club';
import { getPlayerOverall } from './playerUtils';
import { stableNormal } from './scoutingEngine';

export function auctionAdvice(s: GameState) {
  const a = s.auction;
  const team = s.teams[s.userTeamId];
  const analyst = team.staff.find(x => x.role === 'ANALYST') ?? team.staff.find(x => x.role === 'HEAD_COACH');
  const squad = team.squadIds.map(id => s.players[id]);
  const gaps = needs(squad);
  const roles = (Object.keys(gaps) as (keyof typeof gaps)[]).filter(k => gaps[k]);
  const pool = [a.currentPlayerId, ...a.playerQueue].flatMap(id => id ? [s.players[id]] : []);
  const stats = a.poolStats ?? computePoolStats(pool);
  const error = 0.09 + (100 - (analyst?.rating ?? 35)) / 220;
  const rows = pool.map(p => {
    const seed = [s.seed,s.clock.seasonNumber,team.id,p.id].join(':');
    const market = intrinsicValue(p,stats) * (a.marketFactor ?? 1) * (p.age <= 24 ? 1.25 : p.age >= 33 ? .75 : 1);
    const forecast = Math.max(p.basePriceCr, market * Math.exp(stableNormal(seed + analyst?.id)*error));
    const low = Math.max(p.basePriceCr,forecast*(1-error));
    const high = forecast*(1+error);
    const after = needs([...squad,p]);
    const fits = roles.filter(k => after[k] < gaps[k]);
    const available = canTeamBid(team,p,p.basePriceCr,s.players);
    const scout = team.scouts.filter(x => (x.region === 'OVERSEAS') === p.isOverseas)
      .sort((x,y) => y.judgingPotential-x.judgingPotential)[0] ?? team.scouts[0];
    const ability = getPlayerOverall(p);
    const quality = ability + stableNormal(seed+'fit') * error * 18;
    const upside = .6*p.hidden.potential + .4*ability + stableNormal(seed+scout?.id) *
      (105 - ((scout?.judgingPotential ?? 30)+(scout?.judgingAbility ?? 30))/2)/6;
    return {p,low,high,fits,available,quality,upside,scout};
  }).sort((x,y) => y.quality-x.quality);
  const picks = new Set<string>();
  for (const role of roles) {
    const matches = rows.filter(r => r.available && r.fits.includes(role));
    if (matches.length) {
      picks.add(matches[0].p.id);
      const value = matches.find(r => r.high < matches[0].high*.65);
      if (value) picks.add(value.p.id);
    }
  }
  const watch = new Set(rows.filter(r => r.available && r.scout && (r.p.age <= 24 || r.p.isUncapped))
    .sort((x,y) => y.upside-x.upside).slice(0,10).map(r => r.p.id));
  return {analyst,rows,picks,watch,gaps,roles};
}
