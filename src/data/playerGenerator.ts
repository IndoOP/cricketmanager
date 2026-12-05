import {
  BatterArchetype,
  BattingHand,
  BowlingStyle,
  Player,
  PlayerRole,
  Scout,
  Staff,
  StaffRole,
} from '../engine/types';
import { SeededRNG } from '../engine/rng';
import { createEmptySeasonStats, getPlayerOverall } from '../engine/playerUtils';

const INDIAN_FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Shaurya', 'Atharva', 'Advik', 'Pranav', 'Rohan', 'Karthik', 'Siddharth', 'Rahul', 'Vikram', 'Nikhil',
  'Shubham', 'Manish', 'Deepak', 'Sandeep', 'Varun', 'Harsh', 'Yash', 'Tushar', 'Abhishek', 'Mayank',
  'Rishabh', 'Sanju', 'Shreyas', 'Suryakumar', 'Ruturaj', 'Tilak', 'Rinku', 'Jitesh', 'Dhruv', 'Nitish',
  'Arshdeep', 'Mukesh', 'Avesh', 'Prasidh', 'Khaleel', 'Kuldeep', 'Ravi', 'Axar', 'Washington', 'Krunal',
  'Hardik', 'Shivam', 'Venkatesh', 'Rajat', 'Sarfaraz', 'Prithvi', 'Devdutt', 'Sai', 'Abhinav', 'Naman',
];

const INDIAN_LAST_NAMES = [
  'Sharma', 'Verma', 'Patel', 'Singh', 'Kumar', 'Gupta', 'Reddy', 'Nair', 'Iyer', 'Menon',
  'Rao', 'Kulkarni', 'Joshi', 'Deshmukh', 'Chauhan', 'Yadav', 'Pandey', 'Mishra', 'Tiwari', 'Thakur',
  'Bumrah', 'Gill', 'Kishan', 'Samson', 'Pant', 'Jaiswal', 'Gaikwad', 'Chahar', 'Bishnoi', 'Hooda',
  'Rana', 'Tripathi', 'Agarwal', 'Sundar', 'Natarajan', 'Siraj', 'Shami', 'Jadeja', 'Ashwin', 'Patidar',
  'Dubey', 'Chakravarthy', 'Suyash', 'Porel', 'Jurel', 'Parag', 'Kamboj', 'Dayal', 'Sakariya', 'Mavi',
];

const OVERSEAS_POOLS: { country: string; first: string[]; last: string[] }[] = [
  {
    country: 'Australia',
    first: ['Mitchell', 'Pat', 'Travis', 'Glenn', 'Marcus', 'Josh', 'Cameron', 'Tim', 'Adam', 'Spencer', 'Nathan', 'Jake'],
    last: ['Starc', 'Cummins', 'Head', 'Maxwell', 'Stoinis', 'Hazlewood', 'Green', 'David', 'Zampa', 'Marsh', 'Inglis', 'Ellis'],
  },
  {
    country: 'England',
    first: ['Jos', 'Phil', 'Liam', 'Harry', 'Sam', 'Jofra', 'Mark', 'Adil', 'Will', 'Moeen', 'Ben', 'Reece'],
    last: ['Buttler', 'Salt', 'Livingstone', 'Brook', 'Curran', 'Archer', 'Wood', 'Rashid', 'Jacks', 'Ali', 'Duckett', 'Topley'],
  },
  {
    country: 'South Africa',
    first: ['Heinrich', 'Quinton', 'Kagiso', 'Anrich', 'David', 'Aiden', 'Tristan', 'Marco', 'Keshav', 'Gerald', 'Lungi', 'Dewald'],
    last: ['Klaasen', 'de Kock', 'Rabada', 'Nortje', 'Miller', 'Markram', 'Stubbs', 'Jansen', 'Maharaj', 'Coetzee', 'Ngidi', 'Brevis'],
  },
  {
    country: 'New Zealand',
    first: ['Kane', 'Trent', 'Devon', 'Rachin', 'Mitchell', 'Glenn', 'Lockie', 'Daryl', 'Matt', 'Tim', 'Finn', 'Will'],
    last: ['Williamson', 'Boult', 'Conway', 'Ravindra', 'Santner', 'Phillips', 'Ferguson', 'Mitchell', 'Henry', 'Southee', 'Allen', 'O’Rourke'],
  },
  {
    country: 'West Indies',
    first: ['Nicholas', 'Andre', 'Sunil', 'Shimron', 'Rovman', 'Alzarri', 'Shamar', 'Romario', 'Jason', 'Sherfane'],
    last: ['Pooran', 'Russell', 'Narine', 'Hetmyer', 'Powell', 'Joseph', 'Holder', 'Shepherd', 'Rutherford', 'Hosein'],
  },
  {
    country: 'Afghanistan',
    first: ['Rashid', 'Noor', 'Rahmanullah', 'Fazalhaq', 'Azmatullah', 'Naveen', 'Mohammad', 'Allah'],
    last: ['Khan', 'Ahmad', 'Gurbaz', 'Farooqi', 'Omarzai', 'ul-Haq', 'Nabi', 'Ghazanfar'],
  },
  {
    country: 'Sri Lanka',
    first: ['Wanindu', 'Matheesha', 'Maheesh', 'Pathum', 'Charith', 'Dushmantha', 'Nuwan'],
    last: ['Hasaranga', 'Pathirana', 'Theekshana', 'Nissanka', 'Asalanka', 'Chameera', 'Thushara'],
  },
];

function clamp(val: number, min = 20, max = 98): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function pickBowlingStyle(rng: SeededRNG, role: PlayerRole): BowlingStyle {
  if (role === 'PACE_BOWLER' || role === 'ALL_ROUNDER_PACE') {
    return rng.weightedPick(['RAF', 'RAFM', 'LAF', 'LAFM', 'RAM'], [30, 30, 15, 15, 10]);
  }
  if (role === 'SPIN_BOWLER' || role === 'ALL_ROUNDER_SPIN') {
    return rng.weightedPick(['OB', 'LB', 'SLA', 'LWS'], [28, 32, 30, 10]);
  }
  if (role === 'WICKETKEEPER') return 'NONE';
  return rng.chance(0.18) ? rng.pick(['RAM', 'OB', 'SLA']) : 'NONE';
}

function pickArchetype(rng: SeededRNG, role: PlayerRole): BatterArchetype {
  if (role === 'FINISHER') return 'FINISHER';
  if (role === 'OPENER') return rng.weightedPick(['AGGRESSIVE', 'ANCHOR', 'BALANCED'], [50, 25, 25]);
  if (role === 'TOP_ORDER') return rng.weightedPick(['ANCHOR', 'BALANCED', 'AGGRESSIVE'], [40, 35, 25]);
  return rng.weightedPick(['BALANCED', 'AGGRESSIVE', 'FINISHER', 'ANCHOR'], [40, 30, 20, 10]);
}

function pickAuctionSet(role: PlayerRole, isMarquee: boolean, isUncapped: boolean): Player['auctionSet'] {
  if (isMarquee) return 'MARQUEE';
  if (isUncapped) return 'UNCAPPED';
  if (role === 'WICKETKEEPER') return 'WICKETKEEPERS';
  if (role === 'ALL_ROUNDER_PACE' || role === 'ALL_ROUNDER_SPIN') return 'ALL_ROUNDERS';
  if (role === 'PACE_BOWLER') return 'FAST_BOWLERS';
  if (role === 'SPIN_BOWLER') return 'SPINNERS';
  return 'BATTERS';
}

export function generatePlayer(
  rng: SeededRNG,
  id: string,
  options: {
    tier: 'MARQUEE' | 'STARTER' | 'SQUAD' | 'DOMESTIC' | 'YOUTH';
    isOverseas?: boolean;
    role?: PlayerRole;
    usedNames?: Set<string>;
    // Real-data overrides (optional)
    name?: string;
    age?: number;
    nationality?: string;
    battingHand?: BattingHand;
    bowlingStyle?: BowlingStyle;
    isUncapped?: boolean;
  }
): Player {
  const isOverseas = options.isOverseas ?? (options.tier === 'YOUTH' ? false : rng.chance(0.32));
  const role: PlayerRole =
    options.role ??
    rng.weightedPick(
      [
        'OPENER',
        'TOP_ORDER',
        'MIDDLE_ORDER',
        'FINISHER',
        'WICKETKEEPER',
        'ALL_ROUNDER_PACE',
        'ALL_ROUNDER_SPIN',
        'PACE_BOWLER',
        'SPIN_BOWLER',
      ],
      [14, 12, 12, 10, 10, 10, 8, 14, 10]
    );

  let nationality = options.nationality ?? 'India';
  let name = options.name ?? '';
  for (let attempt = 0; !options.name && attempt < 25; attempt++) {
    if (isOverseas) {
      const pool = rng.pick(OVERSEAS_POOLS);
      nationality = pool.country;
      name = `${rng.pick(pool.first)} ${rng.pick(pool.last)}`;
    } else {
      nationality = 'India';
      name = `${rng.pick(INDIAN_FIRST_NAMES)} ${rng.pick(INDIAN_LAST_NAMES)}`;
    }
    if (!options.usedNames || !options.usedNames.has(name)) {
      options.usedNames?.add(name);
      break;
    }
    if (attempt === 24) {
      name = `${name} ${rng.int(1, 99)}`;
    }
  }

  const tierBase =
    options.tier === 'MARQUEE'
      ? 84
      : options.tier === 'STARTER'
      ? 75
      : options.tier === 'SQUAD'
      ? 67
      : options.tier === 'DOMESTIC'
      ? 60
      : 54;

  const age =
    options.age ??
    (options.tier === 'YOUTH'
      ? rng.int(17, 20)
      : options.tier === 'DOMESTIC'
      ? rng.int(19, 27)
      : options.tier === 'MARQUEE'
      ? rng.int(23, 33)
      : rng.int(20, 35));

  const isUncapped =
    options.isUncapped ??
    (options.tier === 'YOUTH' ||
      options.tier === 'DOMESTIC' ||
      (!isOverseas && options.tier === 'SQUAD' && rng.chance(0.65)));

  const bowlingStyle = options.bowlingStyle ?? pickBowlingStyle(rng, role);
  const archetype = pickArchetype(rng, role);
  const battingHand: BattingHand = options.battingHand ?? (rng.chance(0.32) ? 'LHB' : 'RHB');

  const isBatPrimary =
    role === 'OPENER' ||
    role === 'TOP_ORDER' ||
    role === 'MIDDLE_ORDER' ||
    role === 'FINISHER' ||
    role === 'WICKETKEEPER';
  const isAllRounder = role === 'ALL_ROUNDER_PACE' || role === 'ALL_ROUNDER_SPIN';
  const isBowlPrimary = role === 'PACE_BOWLER' || role === 'SPIN_BOWLER';

  const batMean = isBatPrimary ? tierBase + 3 : isAllRounder ? tierBase - 2 : tierBase - 28;
  const bowlMean = isBowlPrimary ? tierBase + 3 : isAllRounder ? tierBase - 2 : 30;
  const spinStyle = ['OB', 'LB', 'SLA', 'LWS'].includes(bowlingStyle);

  const batting = {
    vsPace: clamp(rng.normal(batMean + (role === 'OPENER' ? 3 : 0), 6)),
    vsSpin: clamp(rng.normal(batMean + (role === 'MIDDLE_ORDER' ? 4 : 0), 6)),
    power: clamp(rng.normal(batMean + (archetype === 'FINISHER' || archetype === 'AGGRESSIVE' ? 7 : -3), 7)),
    timing: clamp(rng.normal(batMean + (archetype === 'ANCHOR' ? 5 : 0), 6)),
    running: clamp(rng.normal(isBowlPrimary ? 55 : 74, 9)),
    temperament: clamp(rng.normal(batMean + (archetype === 'ANCHOR' ? 8 : -2), 7)),
  };

  const bowling = {
    speed: clamp(
      bowlingStyle === 'NONE'
        ? 25
        : spinStyle
        ? rng.normal(52, 8)
        : rng.normal(bowlMean + (bowlingStyle === 'RAF' || bowlingStyle === 'LAF' ? 6 : -4), 6)
    ),
    swing: clamp(bowlingStyle === 'NONE' || spinStyle ? 25 : rng.normal(bowlMean - 2, 8)),
    seam: clamp(bowlingStyle === 'NONE' || spinStyle ? 25 : rng.normal(bowlMean, 7)),
    spin: clamp(bowlingStyle === 'NONE' || !spinStyle ? 25 : rng.normal(bowlMean + 4, 6)),
    accuracy: clamp(bowlingStyle === 'NONE' ? 25 : rng.normal(bowlMean + 1, 6)),
    variations: clamp(bowlingStyle === 'NONE' ? 25 : rng.normal(bowlMean - 1, 7)),
    deathSkill: clamp(bowlingStyle === 'NONE' ? 25 : rng.normal(bowlMean - 2, 8)),
  };

  const fielding = {
    catching: clamp(rng.normal(tierBase - 4, 8)),
    ground: clamp(rng.normal(tierBase - 5, 9)),
    throwing: clamp(rng.normal(tierBase - 6, 9)),
    wicketkeeping: role === 'WICKETKEEPER' ? clamp(rng.normal(tierBase + 2, 6)) : clamp(rng.normal(25, 6), 15, 45),
  };

  const mental = {
    composure: clamp(rng.normal(tierBase - 2, 8)),
    bigMatch: clamp(rng.normal(tierBase - 3, 9)),
    leadership: clamp(rng.normal(age > 27 ? 72 : 52, 14)),
    consistency: clamp(rng.normal(tierBase - 3, 7)),
  };

  const physical = {
    fitness: rng.int(85, 100),
    stamina: clamp(rng.normal(82 - Math.max(0, age - 30) * 2, 8)),
    injuryProneness: clamp(rng.normal(isBowlPrimary ? 46 : 30, 14), 10, 85),
  };

  const potentialFloor = Math.max(tierBase + 4, age <= 22 ? 78 : tierBase + 2);
  const hidden = {
    potential: clamp(rng.int(potentialFloor, Math.min(97, potentialFloor + 15)), 55, 97),
    developmentRate: clamp(rng.normal(age <= 22 ? 74 : 52, 12), 25, 95),
    professionalism: clamp(rng.normal(72, 12), 30, 96),
  };

  const basePriceCr =
    options.tier === 'MARQUEE'
      ? 2.0
      : options.tier === 'STARTER'
      ? rng.pick([1.0, 1.5, 2.0])
      : isUncapped
      ? rng.pick([0.2, 0.3])
      : 0.5;

  const player: Player = {
    id,
    name,
    age,
    nationality,
    isOverseas,
    isUncapped,
    role,
    battingHand,
    bowlingStyle,
    archetype,
    batting,
    bowling,
    fielding,
    mental,
    physical,
    hidden,
    form: rng.int(44, 62),
    morale: rng.int(65, 85),
    fatigue: 0,
    happiness: rng.int(68, 88),
    playingTimePromise: 'NONE',
    injury: null,
    contract: {
      teamId: null,
      salaryCr: basePriceCr,
      yearsRemaining: 0,
    },
    basePriceCr,
    auctionSet: pickAuctionSet(role, options.tier === 'MARQUEE', isUncapped),
    seasonStats: createEmptySeasonStats(),
    careerStats: {
      ...createEmptySeasonStats(),
      seasons: Math.max(0, age - 20),
      titles: 0,
      momAwards: 0,
    },
  };

  // Sanity-adjust base price for very high OVR
  if (getPlayerOverall(player) >= 85 && player.basePriceCr < 1.5) {
    player.basePriceCr = 2.0;
  }

  return player;
}

export function generateTeamStaff(rng: SeededRNG, teamId: string): Staff[] {
  const roles: { role: StaffRole; specialty: string }[] = [
    { role: 'HEAD_COACH', specialty: 'Man Management & Strategy' },
    { role: 'BATTING_COACH', specialty: 'Powerplay & Spin Play' },
    { role: 'BOWLING_COACH', specialty: 'Death Overs & Variations' },
    { role: 'FIELDING_COACH', specialty: 'Catching & Ground Agility' },
    { role: 'FITNESS_COACH', specialty: 'Workload & Recovery' },
    { role: 'ANALYST', specialty: 'Matchups & Opposition Data' },
  ];

  return roles.map((r, idx) => ({
    id: `staff_${teamId}_${idx}`,
    name: `${rng.pick(INDIAN_FIRST_NAMES)} ${rng.pick(INDIAN_LAST_NAMES)}`,
    role: r.role,
    rating: rng.int(64, 88),
    salaryCr: Number((rng.float(0.4, 1.5)).toFixed(2)),
    specialty: r.specialty,
  }));
}

export function generateTeamScouts(rng: SeededRNG, teamId: string): Scout[] {
  const regions: Scout['region'][] = ['INDIA_NORTH', 'INDIA_SOUTH', 'OVERSEAS'];
  const pools = ['RANJI', 'SMAT', 'OVERSEAS_T20'];
  return regions.map((region, idx) => ({
    id: `scout_${teamId}_${idx}`,
    name: `${rng.pick(INDIAN_FIRST_NAMES)} ${rng.pick(INDIAN_LAST_NAMES)}`,
    region,
    judgingAbility: rng.int(62, 86),
    judgingPotential: rng.int(62, 88),
    salaryCr: Number((rng.float(0.25, 0.8)).toFixed(2)),
    assignedPool: pools[idx],
  }));
}
