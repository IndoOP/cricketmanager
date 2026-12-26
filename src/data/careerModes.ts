import { classics } from './legacyRoster';
import type { GameState, Player } from '../engine/types';
import { SeededRNG } from '../engine/rng';
import { generatePlayer } from './playerGenerator';
import { autoPickPlayingXI } from './dbLoader';
import { anchorRatingsToCurrent, deriveCareerStatsFromAttributes } from '../engine/statsRatingEngine';
import { evaluatePlayerTags } from '../engine/tags';
import { recomputePurse } from '../engine/playerUtils';

// 16 Dec 2026 closing balances in Cr, https://www.iplt20.com/auction/2027
const purses = { csk:19.35, dc:2.7, gt:5.25, kkr:10.25, lsg:16.8, mi:0.15, pbks:11.95, rr:1.35, rcb:9.65, srh:10.6 };
// Winning bids in Cr, https://www.ndtvprofit.com/sports/ipl-auction-2027-full-players-list-with-sold-price-team-and-complete-details-12475732
const sales: [string, keyof typeof purses, number][] = [
  ['Matheesha Pathirana', 'mi', 28],
  ['Sonny Baker', 'dc', 24],
  ['Siddharth Joon', 'lsg', 19.75],
  ['Bailapudi Yeswanth', 'srh', 15.25],
  ['Nahid Rana', 'rr', 15],
  ['Ben Stokes', 'kkr', 14],
  ['Dan Lawrence', 'kkr', 9],
  ['James Coles', 'rr', 7.2],
  ['Uday Saharan', 'lsg', 6.4],
  ['Nehal Wadhera', 'kkr', 6],
  ['Trent Boult', 'pbks', 5.2],
  ['Samant Jakhar', 'csk', 5.2],
  ['Paul Walter', 'dc', 5.2],
  ['Mahli Beardman', 'dc', 4.4],
  ['Deepak Chahar', 'lsg', 4],
  ['Shai Hope', 'srh', 3.8],
  ['Akash Deep', 'pbks', 3.2],
  ['Tushar Deshpande', 'csk', 3.2],
  ['Avesh Khan', 'csk', 3.2],
  ['Anrich Nortje', 'gt', 3.2],
  ['Ravi Singh', 'srh', 3.2],
  ['Abishek Porel', 'srh', 3],
  ['Vikalp Tiwari', 'rr', 2.6],
  ['Tom Curran', 'rcb', 2],
  ['Shimron Hetmyer', 'srh', 2],
  ['Spencer Johnson', 'lsg', 2],
  ['Rachin Ravindra', 'srh', 2],
  ['Nathan Smith', 'csk', 2],
  ['Shahrukh Khan', 'rcb', 1.6],
  ['Richard Gleeson', 'pbks', 1.5],
  ['Dushmantha Chameera', 'lsg', 1],
  ['Nikhil Chaudhary', 'pbks', 1],
  ['Sukhdeep Singh Bajwa', 'dc', 1],
  ['Jaydev Unadkat', 'dc', 1],
  ['Tejasvi Dahiya', 'pbks', 0.8],
  ['Shamar Joseph', 'kkr', 0.75],
  ['Rahul Tripathi', 'kkr', 0.75],
  ['Kartik Chadha', 'pbks', 0.65],
  ['Nitish Rana', 'csk', 0.5],
  ['JJ Basson', 'rr', 0.3],
  ['Krish Bhagat', 'mi', 0.3],
  ['Ashwin Hebbar', 'dc', 0.3],
  ['Kodimela Himateja', 'rr', 0.3],
  ['Divyansh Joshi', 'mi', 0.3],
  ['Daksh Kamra', 'csk', 0.3],
  ['Aman Khan', 'pbks', 0.3],
  ['Md Kounain Quraishi', 'gt', 0.3],
  ['Manvanth Kumar', 'rcb', 0.3],
  ['Pratyush Kumar', 'rcb', 0.3],
  ['Rahul Kumar', 'mi', 0.3],
  ['Raj Limbani', 'lsg', 0.3],
  ['Pukhraj Mann', 'rr', 0.3],
  ['Sahil Parakh', 'dc', 0.3],
  ['Sairaj Patil', 'kkr', 0.3],
  ['SDNV Prasad', 'mi', 0.3],
  ['Rohan Rana', 'lsg', 0.3],
  ['Yash Rathod', 'gt', 0.3],
  ['Badal Rawat', 'rcb', 0.3],
  ['Vivek Shelar', 'dc', 0.3],
  ['Abhilash Shetty', 'srh', 0.3],
  ['Emanjot Singh Chahal', 'lsg', 0.3],
  ['Aryaman Singh', 'dc', 0.3],
  ['Navpreet Singh', 'mi', 0.3],
  ['Yudhvir Singh', 'kkr', 0.3],
  ['Jhathavedh Subramanyan', 'mi', 0.3],
  ['Onkar Tarmale', 'kkr', 0.3],
  ['Prashant Veer', 'csk', 0.3],
  ['Kartik Yadav', 'mi', 0.3],
];

export function applyTimeline(s: GameState, rng: SeededRNG) {
  const lookup = new Map(Object.values(s.players).map(p => [p.name, p]));
  for (const name of ['Liam Livingstone', 'Mitchell Marsh', 'Marco Jansen']) {
    const p = lookup.get(name)!;
    const t = s.teams[p.contract.teamId!];
    t.squadIds = t.squadIds.filter(id => id !== p.id);
    delete s.players[p.id];
  }
  function assign(p: Player, club: string, price: number) {
    const team = s.teams['team_' + club];
    if (p.contract.teamId) {
      const old = s.teams[p.contract.teamId];
      old.squadIds = old.squadIds.filter(id => id !== p.id);
    }
    p.contract = { teamId: team.id, salaryCr: price, yearsRemaining: 1 };
    s.players[p.id] = p;
    team.squadIds.push(p.id);
  }
  for (const [name, club] of [['Gurnoor Brar','pbks'], ['Suryansh Shedge','gt']]) {
    const p = lookup.get(name)!;
    assign(p, club, p.contract.salaryCr);
  }
  assign(generatePlayer(rng, 'srh_smaran', { name:'Smaran Ravichandran', age:23, role:'MIDDLE_ORDER',
    battingHand:'LHB', nationality:'India', isOverseas:false, isUncapped:true, tier:'SQUAD' }), 'srh', 0.3);
  lookup.set('Nahid Rana', generatePlayer(rng, 'auc_nahid', { name:'Nahid Rana', age:24, role:'PACE_BOWLER',
    bowlingStyle:'RAF', nationality:'Bangladesh', isOverseas:true, isUncapped:false, tier:'MARQUEE' }));
  for (const [name, club, price] of sales) assign(lookup.get(name)!, club, price);
  s.domesticPoolIds = s.domesticPoolIds.filter(id => !s.players[id].contract.teamId);
  for (const [club, purse] of Object.entries(purses)) {
    const team = s.teams['team_' + club];
    const f = team.finances;
    f.playerWagesCr = +team.squadIds.reduce((sum,id) => sum + s.players[id].contract.salaryCr, 0).toFixed(2);
    f.purseAdjustmentCr = +(purse + f.playerWagesCr - f.salaryCapCr).toFixed(2);
    recomputePurse(team);
    const xi = autoPickPlayingXI(team, s.players);
    Object.assign(team, xi, {
      batFirstXIIds:[...xi.playingXIIds], bowlFirstXIIds:[...xi.playingXIIds],
      batFirstImpactIds:[...xi.impactPlayerIds], bowlFirstImpactIds:[...xi.impactPlayerIds],
    });
  }
}

// Peak estimates. Batting order is pace, spin, power, timing, running, temperament.
const legends = [
  ['dhoni','MS Dhoni',30,'India','WICKETKEEPER','RHB','NONE',[91,94,95,93,96,99]],
  ['abd','AB de Villiers',31,'South Africa','MIDDLE_ORDER','RHB','NONE',[99,96,97,99,96,95]],
  ['gayle','Chris Gayle',32,'West Indies','OPENER','LHB','OB',[97,95,99,96,65,88]],
  ['bravo','Dwayne Bravo',29,'West Indies','ALL_ROUNDER_PACE','RHB','RAFM',[81,78,86,79,90,85]],
  ['pollard','Kieron Pollard',28,'West Indies','ALL_ROUNDER_PACE','RHB','RAM',[96,86,99,90,85,94]],
] as const;

export const legacyNames = [...legends.map(row => row[1]), ...classics.map(row => row[0])].sort();

function register(s: GameState, rng: SeededRNG, p: Player, price: number) {
  p.basePriceCr = price;
  p.contract = { teamId:null, salaryCr:price, yearsRemaining:0 };
  p.careerStats = deriveCareerStatsFromAttributes(p,rng);
  anchorRatingsToCurrent(p);
  evaluatePlayerTags(p,1);
  s.players[p.id] = p;
  s.domesticPoolIds.push(p.id);
}

function addClassics(s: GameState, rng: SeededRNG) {
  const cap = (value: number) => Math.min(99, Math.max(15,value));
  for (const [name,age,nationality,battingHand,role,bowlingStyle,bat,bowl,power] of classics) {
    const peak = Math.max(bat,bowl);
    const marquee = peak >= 90;
    const id = 'auc_legacy_' + name.toLowerCase().replace(/[^a-z]+/g,'_');
    const p = generatePlayer(rng,id,{ name,age,nationality,battingHand,role,bowlingStyle,
      tier:marquee ? 'MARQUEE' : 'STARTER', isOverseas:nationality !== 'India', isUncapped:false });
    const spin = ['SLA','LB','OB','LWS'].includes(bowlingStyle);
    const anchor = power < bat - 5;
    p.archetype = anchor ? 'ANCHOR' : power >= 90 ? 'AGGRESSIVE' : 'BALANCED';
    p.batting = { vsPace:bat, vsSpin:cap(bat + (nationality === 'India' ? 3 : -2)), power,
      timing:cap(bat + (anchor ? 5 : 1)), running:cap(bat - Math.max(0,age-30)),
      temperament:cap(bat + (anchor ? 6 : -2)) };
    if (bowl) {
      const fast = bowlingStyle === 'RAF' || bowlingStyle === 'LAF';
      p.bowling = { speed:spin ? 34 : fast ? cap(bowl+8) : bowlingStyle === 'RAM' ? 66 : bowl,
        swing:spin ? 20 : cap(bowl + (fast ? -4 : 3)), seam:spin ? 25 : bowl, spin:spin ? cap(bowl+3) : 20,
        accuracy:cap(bowl+2), variations:cap(bowl+(spin ? 3 : -2)), deathSkill:cap(bowl-(spin ? 9 : 1)) };
    }
    p.mental.composure = peak;
    p.mental.bigMatch = cap(peak+2);
    p.mental.consistency = peak-5;
    if (role === 'WICKETKEEPER') p.fielding.wicketkeeping = cap(peak+4);
    if (name === 'Suresh Raina') Object.assign(p.fielding,{catching:99,ground:99,throwing:97});
    if (name === 'Andre Russell') p.archetype = 'FINISHER';
    if (name === 'Lasith Malinga') p.bowling.deathSkill = 99;
    p.hidden.potential = cap(peak+4);
    p.auctionSet = marquee ? 'MARQUEE' : role === 'WICKETKEEPER' ? 'WICKETKEEPERS'
      : role === 'PACE_BOWLER' ? 'FAST_BOWLERS' : role === 'SPIN_BOWLER' ? 'SPINNERS'
      : role.startsWith('ALL_ROUNDER') ? 'ALL_ROUNDERS' : 'BATTERS';
    register(s,rng,p,marquee ? 2 : peak >= 84 ? 1 : 0.5);
  }
}

export function addLegends(s: GameState, rng: SeededRNG) {
  for (const [key,name,age,nationality,role,battingHand,bowlingStyle,bat] of legends) {
    const p = generatePlayer(rng, 'auc_legacy_' + key, { tier:'MARQUEE', name, age, nationality,
      role, battingHand, bowlingStyle, isOverseas:nationality !== 'India', isUncapped:false });
    const [vsPace,vsSpin,power,timing,running,temperament] = bat;
    p.batting = { vsPace,vsSpin,power,timing,running,temperament };
    p.mental = { composure:key === 'dhoni' ? 99 : 94, bigMatch:97, consistency:90, leadership:key === 'dhoni' ? 99 : 86 };
    p.fielding = { catching:95, ground:key === 'gayle' ? 72 : 92, throwing:93, wicketkeeping:key === 'dhoni' ? 99 : key === 'abd' ? 88 : 20 };
    if (key === 'bravo' || key === 'pollard') {
      const dj = key === 'bravo';
      p.bowling = { speed:dj ? 77 : 65, swing:70, seam:76, spin:20, accuracy:dj ? 93 : 81,
        variations:dj ? 99 : 86, deathSkill:dj ? 99 : 78 };
    }
    p.hidden.potential = 99;
    p.auctionSet = 'MARQUEE';
    register(s,rng,p,2);
  }
  addClassics(s,rng);
}
