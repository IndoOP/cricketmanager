// Core Domain Types for IPL Manager: Cricket Management Sim
// Pure TypeScript — zero UI or framework imports.
import type { LiveMatchState } from './matchEngine';

export type BattingHand = 'RHB' | 'LHB';

export type BowlingStyle =
  | 'RAF'   // Right-arm fast
  | 'RAFM'  // Right-arm fast-medium
  | 'RAM'   // Right-arm medium
  | 'LAF'   // Left-arm fast
  | 'LAFM'  // Left-arm fast-medium
  | 'OB'    // Right-arm off-break
  | 'LB'    // Right-arm leg-break / wrist spin
  | 'SLA'   // Slow left-arm orthodox
  | 'LWS'   // Left-arm wrist spin (chinaman)
  | 'NONE';

export type PlayerRole =
  | 'OPENER'
  | 'TOP_ORDER'
  | 'MIDDLE_ORDER'
  | 'FINISHER'
  | 'WICKETKEEPER'
  | 'ALL_ROUNDER_PACE'
  | 'ALL_ROUNDER_SPIN'
  | 'PACE_BOWLER'
  | 'SPIN_BOWLER';

export type BatterArchetype = 'ANCHOR' | 'AGGRESSIVE' | 'BALANCED' | 'FINISHER';

export type TagId =
  | 'BIG_MATCH'
  | 'SPIN_SMASHER'
  | 'PACE_BASHER'
  | 'PP_PRO_BAT'
  | 'PP_PRO_BOWL'
  | 'DEATH_PRO_BAT'
  | 'DEATH_PRO_BOWL'
  | 'ANCHOR'
  | 'FINISHER'
  | 'CHASER'
  | 'CLUTCH'
  | 'STRUGGLES_VS_SPIN'
  | 'STRUGGLES_VS_PACE'
  | 'CHOKER'
  | 'INJURY_PRONE';

export interface PlayerTag {
  id: TagId;
  level: 1 | 2 | 3;
  earnedSeason: number;
}

export interface BattingAttributes {
  vsPace: number;        // 1-99
  vsSpin: number;        // 1-99
  power: number;         // 1-99 (boundary / six hitting)
  timing: number;        // 1-99 (strike rotation & placement)
  running: number;       // 1-99 (running between wickets)
  temperament: number;   // 1-99 (innings building & patience)
}

/** Raw career batting split against one bowler type (pace or spin). */
export interface BattingSplit {
  matches: number;
  innings: number;
  runs: number;
  ballsFaced: number;
  dismissals: number;
  fours: number;
  sixes: number;
  dotBalls: number;
}

/** In-game accrual against one bowler type (added on top of the imported career split). */
export interface LiveBattingSplit {
  runs: number;
  balls: number;
  dismissals: number;
  fours: number;
  sixes: number;
  dots: number;
}

/** The five batting ratings that are derived from stats (running has no stat source). */
export interface StatDerivedBatting {
  vsPace: number;
  vsSpin: number;
  power: number;
  timing: number;
  temperament: number;
}

/**
 * Stat-driven batting profile. Imported career splits + live in-game accrual are the single
 * source of truth for batting; ratings and the match engine are both derived from it.
 */
export interface BattingStatProfile {
  pace: BattingSplit;
  spin: BattingSplit;
  live: { pace: LiveBattingSplit; spin: LiveBattingSplit };
  /** Ratings as last derived from stats; (current rating - base) = training/ageing offset. */
  base: StatDerivedBatting;
}

/** Per-ball rates relative to the league baseline for that bowler type (1.0 = league average). */
export interface MatchupRel {
  wicketRel: number; // >1 = gets out more often than average
  fourRel: number;
  sixRel: number;
  rotRel: number;    // singles/twos/threes share (non-dot, non-boundary)
  ballsSample: number; // effective sample size (balls) behind these numbers
}

export interface StatMatchup {
  pace: MatchupRel;
  spin: MatchupRel;
}

/** Bowling phase. */
export type BowlPhase = 'powerplay' | 'middleOvers' | 'deathOvers';

/** Raw career bowling split for one match phase. */
export interface BowlingSplit {
  matches: number;
  innings: number;
  overs: number;
  balls: number;
  maidens: number;
  runsConceded: number;
  wickets: number;
  dotBalls: number;
  foursConceded: number;
  sixesConceded: number;
  wides: number;
  noBalls: number;
}

/** In-game accrual for one match phase (added on top of the imported career split). */
export interface LiveBowlingSplit {
  balls: number;
  runsConceded: number;
  wickets: number;
  dots: number;
  foursConceded: number;
  sixesConceded: number;
  wides: number;
  noBalls: number;
}

/** Stat-derived bowling ratings. */
export interface StatDerivedBowling {
  speed: number;
  swing: number;
  seam: number;
  spin: number;
  accuracy: number;
  variations: number;
  deathSkill: number;
}

/** Stat-driven bowling profile: career splits by phase + live accrual. */
export interface BowlingStatProfile {
  powerplay: BowlingSplit;
  middleOvers: BowlingSplit;
  deathOvers: BowlingSplit;
  live: { powerplay: LiveBowlingSplit; middleOvers: LiveBowlingSplit; deathOvers: LiveBowlingSplit };
  base: StatDerivedBowling;
}

/** Per-ball rates for a bowler relative to league baseline for a phase (1.0 = league average). */
export interface BowlingMatchupRel {
  wicketRel: number; // >1 = takes wickets more often than average
  economyRel: number; // >1 = concedes more runs per over than average
  dotRel: number;    // >1 = more dot balls than average
  boundaryRel: number; // >1 = more boundaries conceded than average
  ballsSample: number;
}

/** Stat-driven bowling matchup by phase. */
export interface StatBowlingMatchup {
  powerplay: BowlingMatchupRel;
  middleOvers: BowlingMatchupRel;
  deathOvers: BowlingMatchupRel;
}

export type DevelopmentPath =
  | 'NONE'
  | 'POWER_HITTER'
  | 'ANCHOR'
  | 'DEATH_SPECIALIST'
  | 'SPIN_HITTER'
  | 'PP_ENFORCER'
  | 'ALL_ROUND_CORE';

/** Grooming state for players (prospect stages for uncapped, career arc for all). */
export interface GroomingState {
  stage: 'PROSPECT' | 'DEVELOPING' | 'BREAKOUT' | 'STAR' | 'RELEASED';
  careerArc?: 'RISING' | 'PEAK' | 'VETERAN';
  developmentPath?: DevelopmentPath;
  mentorId?: string | null;
  isOnDomesticLoan?: boolean;
  seasonsTracked: number;
  ballsFaced: number;          // total balls faced as batter (pace + spin)
  ballsBowled: number;         // total balls bowled
  matchesPlayed: number;
  paceBallsFaced: number;
  spinBallsFaced: number;
  ppBallsBowled: number;       // powerplay balls bowled
  midBallsBowled: number;      // middle overs balls bowled
  deathBallsBowled: number;    // death overs balls bowled
  clutchBalls: number;         // balls in high-pressure situations (death + close chase)
  potentialRealized: number;   // 0-100, how much of hidden.potential has been reached
  lastGrowthDay: number;       // day of last growth tick
  growthHistory: number[];     // per-season OVR deltas
  trainingFocusHistory: TrainingFocus[]; // recent training focuses
  ceilingReached: boolean;     // true when current OVR >= potential ceiling
  promotedToStarDay?: number;  // day the player was promoted to STAR stage
}

export interface BowlingAttributes {
  speed: number;         // 1-99 (raw pace / air speed)
  swing: number;         // 1-99 (new ball movement)
  seam: number;          // 1-99 (off-the-pitch movement)
  spin: number;          // 1-99 (turn & drift)
  accuracy: number;      // 1-99 (line & length, extras control)
  variations: number;    // 1-99 (slower balls, googly, cutters)
  deathSkill: number;    // 1-99 (yorkers, wide yorkers, death composure)
}

export interface FieldingAttributes {
  catching: number;      // 1-99
  ground: number;        // 1-99
  throwing: number;      // 1-99
  wicketkeeping: number; // 1-99
}

export interface MentalAttributes {
  composure: number;     // 1-99 (handling pressure / RRR)
  bigMatch: number;      // 1-99 (playoffs / crunch moments)
  leadership: number;    // 1-99 (captaincy bonus)
  consistency: number;   // 1-99 (variance reduction)
}

export interface PhysicalAttributes {
  fitness: number;       // 0-100 current match fitness
  stamina: number;       // 1-99 (fatigue resistance)
  injuryProneness: number; // 1-99 (higher = more prone)
}

export interface HiddenAttributes {
  potential: number;       // 1-99 ceiling
  developmentRate: number; // 1-99 speed of growth
  professionalism: number; // 1-99 training & morale stability
}

export interface InjuryState {
  type: string;
  severity: 'MINOR' | 'MODERATE' | 'SEVERE';
  daysRemaining: number;
  totalDays: number;
}

export interface Contract {
  teamId: string | null;
  salaryCr: number;        // Annual salary in Crores (INR)
  yearsRemaining: number;
  isRetained?: boolean;
  releaseClauseCr?: number;
}

export interface PlayerSeasonStats {
  matches: number;
  innings: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  highScore: number;
  notOuts: number;
  fifties: number;
  hundreds: number;
  oversBowled: number;     // in balls / 6
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
  maidens: number;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  fourWickets?: number;
  fiveWickets?: number;
  bowlingInnings?: number;
  catches: number;
  stumpings: number;
  runOuts: number;
  mvpPoints: number;
}

export interface PlayerCareerStats extends PlayerSeasonStats {
  seasons: number;
  titles: number;
  momAwards: number;
}

export interface PlayerSeasonHistoryEntry {
  seasonNumber: number;
  teamId: string | null;
  ovrAtEnd?: number;
  matches: number;
  runs: number;
  balls: number;
  wickets: number;
  economy: number;
  strikeRate: number;
  mvpPoints: number;
  stats?: PlayerSeasonStats;
  partial?: boolean;
}

export type Duel = [balls:number,runs:number,outs:number]
export type Performance = [balls:number,runs:number,wickets:number,dots:number,boundaries:number,xRuns:number,xWickets:number]
export type BowlingAssignment='Powerplay'|'Middle'|'Death'
export interface Player {
  room?:{club:string;opportunity:number;role:number;trust:number;benched:number;misused:number;lastTalk?:number;concern?:string}
  rotation?:{balls:number;turned:number}
  pathway?: {
    curve?: 'Early'|'Steady'|'Late'|'Plateau'
    domesticTeam?:string
    battingGames?:number
    bowlingGoal?:BowlingAssignment
    bowlingWeeks?:number
    bowlingGames?:number
    trained?:Partial<Record<BowlingAssignment,boolean>>
  }
  duels?: Record<string,Duel>
  pairs?: Record<string,number>
  splits?: Record<string,Performance>
  lengths?: number[]
  zones?: number[]
  development?: {goal?: PlayerRole; weeks?:number; change?:number; loyalty?:number; favourite?:string; years?:number; talks?:number; stayed?:boolean; call?:number; origin?:string; event?:string; preferred?:PlayerRole}

  series?: number[]
  absence?: string
  load?: {day:number,balls:number}[]
  rehab?: 'REST'|'PHYSIO'
  recurrence?: InjuryState
  riskDays?: number
  friendId?:string
  hype?:number
  domestic?:{season:number,games:number,runs:number,wickets:number}
  talk?:{round:number,status:string,closed:boolean,target:number,years:number}
  id: string;
  name: string;
  age: number;
  nationality: string;
  isOverseas: boolean;
  isUncapped: boolean;
  role: PlayerRole;
  battingHand: BattingHand;
  bowlingStyle: BowlingStyle;
  archetype: BatterArchetype;

  batting: BattingAttributes;
  bowling: BowlingAttributes;
  fielding: FieldingAttributes;
  mental: MentalAttributes;
  physical: PhysicalAttributes;
  hidden: HiddenAttributes;

  form: number;           // 1-100 (50 = neutral)
  morale: number;         // 1-100
  fatigue: number;        // 0-100 (0 = fresh)
  happiness: number;      // 1-100
  playingTimePromise: 'STARTER' | 'ROTATION' | 'BACKUP' | 'NONE';
  injury: InjuryState | null;

  contract: Contract;
  basePriceCr: number;    // Auction base price (0.20, 0.50, 1.00, 1.50, 2.00)
  auctionSet: 'MARQUEE' | 'BATTERS' | 'ALL_ROUNDERS' | 'WICKETKEEPERS' | 'FAST_BOWLERS' | 'SPINNERS' | 'UNCAPPED';

  seasonStats: PlayerSeasonStats;
  careerStats: PlayerCareerStats;
  /** Present for players with real pace/spin batting splits; absent for generated youth/regens. */
  battingProfile?: BattingStatProfile;
  statMatchup?: StatMatchup;
  /** Present for bowlers with real bowling splits; absent for non-bowlers/generated youth. */
  bowlingProfile?: BowlingStatProfile;
  statBowlingMatchup?: StatBowlingMatchup;
  /** Grooming state for uncapped/prospect players (tracked across seasons). */
  grooming?: GroomingState;
  /** Role & situation tags earned from performance/training. */
  tags?: PlayerTag[];
  /** Progress (0-100) toward earning/upgrading or shedding tags. */
  tagProgress?: Partial<Record<TagId, number>>;
  /** Stats-derived or generator-derived base ratings (never includes training/ageing mods). */
  baseRatings?: Record<string, number>;
  /** Signed modifiers from training, growth, and ageing. */
  mods?: Record<string, number>;
  /** @deprecated Legacy field migrated to `mods` on load. */
  trainingDeltas?: Record<string, number>;
  xp?: number;
  xpCarry?: number;
  seasonOvrGained?: number;
  unhappyDays?: number;
  lastConversationDay?: number;
  availableForTrade?: boolean;
  /** Times the manager refused this player's request to leave. */
  moveDenials?: number;
  lastMoveRequestDay?: number;
  lastApproachDay?: number;
  rolePromise?: {
    role: 'STARTER' | 'ROTATION';
    deadlineDay: number;
    minMatches: number;
    startMatches: number;
  } | null;
  seasonHistory?: PlayerSeasonHistoryEntry[];
  hallOfFame?: boolean;
  isRetired?: boolean;
  regensFrom?: string;
  previousTeamId?: string | null;
}

export type PitchType = 'FLAT' | 'GREEN' | 'TURNING' | 'SLOW' | 'BALANCED';

export interface Venue {
  id: string;
  name: string;
  city: string;
  capacity: number;
  pitchType: PitchType;
  paceAssist: number;     // 0.8 - 1.25
  spinAssist: number;     // 0.8 - 1.25
  battingFriendly: number;// 0.85 - 1.25
  boundarySizeMeters: number; // 58 - 75
  dewFactor: number;      // 0 - 1 probability of heavy dew in 2nd innings
  parScore: number;       // ~160 - 205
  /** Typical match-night weather for this ground. Optional: sensible defaults are derived when absent. */
  climate?: VenueClimate;
}

export interface VenueClimate {
  humidity: number;  // 0-1 typical humidity on match night
  heat: number;      // 0-1 (0 = mild ~24C, 1 = scorching ~40C)
  cloud: number;     // 0-1 typical cloud cover
  rainRisk: number;  // 0-1 relative chance of rain interruptions
}

export type StaffRole = 'HEAD_COACH' | 'BATTING_COACH' | 'BOWLING_COACH' | 'FIELDING_COACH' | 'FITNESS_COACH' | 'ANALYST';

export interface Staff {
  id: string;
  name: string;
  role: StaffRole;
  rating: number;         // 1-99
  salaryCr: number;
  specialty: string;
  lastUpgradedSeason?: number;
}

export interface Scout {
  id: string;
  name: string;
  region: 'INDIA_NORTH' | 'INDIA_SOUTH' | 'INDIA_WEST' | 'INDIA_EAST' | 'OVERSEAS';
  judgingAbility: number; // 1-99
  judgingPotential: number; // 1-99
  salaryCr: number;
  assignedPool: string | null; // e.g. 'RANJI', 'SMAT', 'U19', 'OVERSEAS_T20'
  targetPlayerIds?: string[]; // up to 2 active targeted scouting assignments
}

export interface ScoutReport {
  playerId: string;
  knowledgeLevel: number; // 0-100 (100 = exact attributes known)
  estimatedOverallMin: number;
  estimatedOverallMax: number;
  estimatedPotentialMin: number;
  estimatedPotentialMax: number;
  lastUpdatedDay: number;
  notes: string;
}

export type MatchApproach = 'ROTATE' | 'ALL_OUT' | 'AGGRESSIVE' | 'BALANCED' | 'ANCHOR';
export type FieldPreset = 'ATTACKING' | 'BALANCED' | 'DEFENSIVE' | 'DEATH_CONTAIN';

export type BatterPlanRole = 'ANCHOR' | 'ATTACKER' | 'FINISHER' | 'SPIN_HITTER' | 'PP_ENFORCER';

export interface BatterPlanEntry {
  role: BatterPlanRole;
  approach: MatchApproach;
  entryWindow: string;
  note?: string;
}

export interface TeamTactics {
  powerplayApproach: MatchApproach;
  middleApproach: MatchApproach;
  deathApproach: MatchApproach;
  powerplayField: FieldPreset;
  middleField: FieldPreset;
  deathField: FieldPreset;
  preferSpinVsLeftHanders: boolean;
  saveBestDeathBowler: boolean;
  autoPickXI: boolean;
  bowlingPlan: {
    powerplayBowlerIds: string[];
    middleBowlerIds: string[];
    deathBowlerIds: string[];
  };
  overPlan?: (string | null)[];
  battingPlan?: Record<string, BatterPlanEntry>;
}

export type TrainingFocus =
  | 'NONE'
  | 'BATTING_PACE'
  | 'BATTING_SPIN'
  | 'POWER_HITTING'
  | 'POWERPLAY_BATTING'
  | 'DEATH_BATTING'
  | 'STRIKE_ROTATION'
  | 'CHANGE_OF_PACE'
  | 'SPIN_HITTING'
  | 'BOWLING_ACCURACY'
  | 'BOWLING_PACE_SEAM'
  | 'BOWLING_SPIN_VARIATIONS'
  | 'BOWLING_ALL_ROUND'
  | 'DEATH_BOWLING'
  | 'FIELDING'
  | 'FITNESS'
  | 'REST';
export type TrainingIntensity = 'LIGHT' | 'NORMAL' | 'HEAVY';

export interface PlayerTrainingPlan {
  playerId: string;
  focus: TrainingFocus;
  intensity: TrainingIntensity;
}

export type AIStrategyProfile = 'BUY_STARS' | 'BALANCED_SQUAD' | 'VALUE_HUNTER' | 'YOUTH_FOCUS' | 'BOWLING_HEAVY';

export interface Facilities {
  trainingGround: number; // 1-5
  academy: number;        // 1-5
  medicalCenter: number;  // 1-5
  stadium: number;        // 1-5
}

export interface TeamFinances {
  purseRemainingCr: number;     // Auction / Salary Cap purse (max 120 Cr)
  salaryCapCr: number;          // 120 Cr
  purseAdjustmentCr?: number;   // Trade cash adjustments applied on top of cap - wages
  clubBalanceCr: number;        // Operating cash reserve
  sponsorRevenueCr: number;
  ticketRevenueCr: number;
  centralRightsCr: number;
  merchandiseCr: number;
  prizeMoneyCr: number;
  playerWagesCr: number;
  staffWagesCr: number;
  facilityUpkeepCr: number;
}

export interface BoardExpectation {
  target: 'WIN_TITLE' | 'MAKE_PLAYOFFS' | 'MID_TABLE' | 'DEVELOP_YOUTH';
  confidence: number;     // 0-100
  fanMood: number;        // 0-100
  brandValueCr: number;
  warningsIssued: number;
  ultimatum?: { matchesLeft: number; winsNeeded: number; winsSoFar: number } | null;
  missedTargetsStreak?: number;
}

export interface Team {
  bidLimits?:Record<string,number>
  policy?: {
    pitch?: 'Neutral'|'Green'|'Dry'|'Flat'
    focus?: 'Balanced'|'Youth'|'Execution'|'Recovery'
    capacity?: number
    attendance?: number
    sponsor?: 'Guaranteed'|'Performance'
    shop?:number
    meeting?:number
    targetWins?:number
    academy?:number
    medical?:boolean
    reviews?: 'Conserve'|'Balanced'|'Assertive'
  }

  run?:number
  leaders?:string[]
  reserve?:Record<string,number>
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  homeVenueId: string;
  aiStrategy: AIStrategyProfile;
  isUserControlled: boolean;

  squadIds: string[];          // up to 25
  playingXIIds: string[];      // 11 (active/default)
  impactPlayerIds: string[];   // up to 4 nominated subs (1 used in match)
  batFirstXIIds?: string[];    // 11 when batting 1st
  batFirstImpactIds?: string[];// up to 4 when batting 1st
  bowlFirstXIIds?: string[];   // 11 when bowling 1st
  bowlFirstImpactIds?: string[];// up to 4 when bowling 1st
  captainId: string | null;
  viceCaptainId: string | null;
  wicketkeeperId: string | null;

  tactics: TeamTactics;
  trainingPlans: Record<string, PlayerTrainingPlan>;
  staff: Staff[];
  scouts: Scout[];
  facilities: Facilities;
  finances: TeamFinances;
  board: BoardExpectation;

  titles: number;
  dressingRoomCohesion: number; // 1-100
}

// Match Simulation Types

export type DismissalType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | 'HIT_WICKET';

export type BallOutcomeType =
  | 'DOT'
  | 'ONE'
  | 'TWO'
  | 'THREE'
  | 'FOUR'
  | 'SIX'
  | 'WIDE'
  | 'NO_BALL'
  | 'BYE'
  | 'LEG_BYE'
  | 'WICKET';

export interface WagonWheelPoint {
  angleDeg: number;   // 0-360
  distancePct: number; // 0-100
  runs: number;
  isBoundary: boolean;
}

export interface BallEvent {
  battingOrder?:MatchApproach
  bowlingOrder?:string
  pressure?:boolean
  expectedBat?:number
  expectedCharge?:number
  xRuns?:number
  xWickets?:number
  missed?:boolean
  length?:number
  reviewBy?:'BAT'|'FIELD'
  confidence?:number

  innings: 1 | 2 | 3 | 4; // 3 & 4 for Super Over
  over: number;           // 0-indexed (0..19)
  ballInOver: number;     // 1..6 (legal deliveries)
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
  outcome: BallOutcomeType;
  runsBatter: number;
  runsExtras: number;
  extraType?: 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
  isWicket: boolean;
  dismissalType?: DismissalType;
  fielderId?: string;
  drsReviewed?: boolean;
  drsOverturned?: boolean;
  commentary: string;
  wagonWheel?: WagonWheelPoint;
  /** What the bowler tried to bowl. */
  delivery?: DeliveryType;
  /** Shot played (when the ball was played). */
  shot?: ShotType;
  /** Release speed in km/h. */
  speedKph?: number;
  /** How a catch dismissal was taken (or how a dropped chance would have been). */
  caughtKind?: CaughtKind;
  /** A catchable chance was put down. */
  dropped?: boolean;
  /** Extra runs from overthrows (already included in runsBatter). */
  overthrows?: number;
  /** Field setting on this ball. */
  field?: FieldPreset;
  /** Model estimate (0-100) that the team batting FIRST wins, after this ball. */
  wp?: number;
  /** Milestone / flavour tag shown in the feed (e.g. "FIFTY", "DEW", "HAT-TRICK"). */
  note?: string;
  /** Super over round (1-based) for innings 3 & 4. */
  soRound?: number;
}

export type DeliveryType =
  | 'YORKER'
  | 'WIDE_YORKER'
  | 'FULL'
  | 'GOOD_LENGTH'
  | 'SHORT'
  | 'SLOWER'
  | 'FLIGHTED'
  | 'STOCK_SPIN'
  | 'QUICKER'
  | 'VARIATION';

export type ShotType =
  | 'DEFENCE'
  | 'LEAVE'
  | 'DRIVE'
  | 'LOFTED_DRIVE'
  | 'CUT'
  | 'UPPERCUT'
  | 'PULL'
  | 'HOOK'
  | 'SWEEP'
  | 'REVERSE_SWEEP'
  | 'FLICK'
  | 'GLANCE'
  | 'SLOG'
  | 'SCOOP'
  | 'EDGE';

export type CaughtKind = 'BEHIND' | 'SLIP' | 'RING' | 'DEEP' | 'BOWLER';

export interface BatterInnings {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissalText: string;
  dismissalType?: DismissalType;
  bowlerId?: string;
  fielderId?: string;
  strikeRate: number;
}

export interface BowlerSpell {
  playerId: string;
  balls: number;
  oversText: string;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface Partnership {
  batter1Id: string;
  batter2Id: string;
  runs: number;
  balls: number;
  wicketNumber: number;
}

export interface InningsScorecard {
  battingTeamId: string;
  bowlingTeamId: string;
  totalRuns: number;
  wickets: number;
  balls: number;
  oversText: string;
  extras: {
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
    total: number;
  };
  batters: BatterInnings[];
  bowlers: BowlerSpell[];
  partnerships: Partnership[];
  fallOfWickets: { wicket: number; runs: number; overText: string; batterId: string }[];
  overSummaries: { over: number; runs: number; wickets: number; totalRuns: number }[];
  impactPlayerUsedId?: string;
  impactPlayerReplacedId?: string;
  dewActive: boolean;
  targetRuns?: number; // if 2nd innings (including DLS adjusted)
  /** Overs this innings was finally scheduled for (20 unless rain reduced it). */
  scheduledOvers?: number;
  /** Peak dew level seen during the innings (0-1). */
  dewPeak?: number;
}

export interface MatchResult {
  matchId: string;
  seasonNumber: number;
  stage: 'LEAGUE' | 'QUALIFIER_1' | 'ELIMINATOR' | 'QUALIFIER_2' | 'FINAL';
  homeTeamId: string;
  awayTeamId: string;
  venueId: string;
  tossWinnerId: string;
  tossDecision: 'BAT' | 'BOWL';
  rainAffected: boolean;
  reducedOvers?: number;
  superOverPlayed: boolean;
  innings1: InningsScorecard;
  innings2: InningsScorecard;
  winnerId: string | null; // null only if abandoned
  marginText: string;
  manOfTheMatchId: string;
  playerRatings: Record<string, number>; // 1.0 - 10.0
  balls: BallEvent[];
  /** Conditions the match was played in (absent on results from older saves). */
  conditions?: MatchConditionsSummary;
  /** Rain interruptions that altered the match. */
  interruptions?: RainInterruption[];
  /** Present when a revised (DLS-style) target or par score decided the result. */
  dls?: DlsSummary;
  /** Narrative report: headline, turning point and notes. */
  report?: MatchReport;
  /** True when no result was possible (league only). */
  abandoned?: boolean;
  /** How many super-over rounds were needed (0/undefined = none). */
  superOverRounds?: number;
  superOverText?: string[];
}

// ---------------------------------------------------------------------------
// Match conditions: pitch, weather, dew, rain
// ---------------------------------------------------------------------------

/** The strip prepared for one particular match. All values 0-1 except wearRate. */
export interface PitchProfile {
  hardness: number;  // bounce & carry
  grass: number;     // green cover: seam & early swing
  dryness: number;   // turn & crumble
  pace: number;      // how quickly the ball comes onto the bat / outfield speed
  evenness: number;  // consistency of bounce
  wearRate: number;  // 0.6 - 1.6 multiplier on how fast it deteriorates
  baseWear: number;  // wear already on the strip before the toss
}

export interface WeatherConditions {
  temperatureC: number;
  humidity: number;   // 0-1
  cloudCover: number; // 0-1
}

export interface DewProfile {
  intensity: number; // 0 = no dew, 1 = soaking
  onsetOver: number; // over of the 2nd innings by which dew starts to build
}

export type RainKind = 'PRE_MATCH' | 'FIRST_INNINGS' | 'INNINGS_BREAK' | 'SECOND_INNINGS' | 'WASHOUT';

export interface RainEvent {
  kind: RainKind;
  /** Over (0-indexed, within the affected innings) at which play stops. */
  atOver: number;
  /** Overs removed from that innings' allocation. */
  oversLost: number;
}

/** The curator's report: what the manager is told (noisy - not the hidden truth). */
export interface PitchReport {
  headline: string;
  pace: number;     // 0-100 assistance for fast bowlers
  swing: number;    // 0-100 early movement
  spin: number;     // 0-100 turn
  batting: number;  // 0-100 how good for batting
  bounce: number;   // 0-100
  dewExpectation: 'NONE' | 'LIGHT' | 'HEAVY';
  weatherText: string;
  rainChance: number; // 0-100
  expectedPar: number;
  tossAdvice: 'BAT_FIRST' | 'BOWL_FIRST' | 'NO_EDGE';
  notes: string[];
}

export interface MatchConditions {
  pitch: PitchProfile;        // true strip (hidden from the report)
  baseline: PitchProfile;     // the venue's typical strip
  weather: WeatherConditions;
  dew: DewProfile;
  rain: RainEvent | null;
  report: PitchReport;
  /** Reference values the live model is centred on (so the venue's tendencies are preserved). */
  ref: { swing: number; seam: number; bounce: number; turn: number; pace: number };
  venueMatchesPlayed: number;
}

/** Compact record of conditions stored on the finished result. */
export interface MatchConditionsSummary {
  pitchType: PitchType;
  report: PitchReport;
  weather: WeatherConditions;
  dewIntensity: number;
  dewOnsetOver: number;
  /** Final pitch wear at the end of the match (0-1). */
  endWear: number;
  /** Why the toss decision was taken, in words. */
  tossNote?: string;
}

export interface RainInterruption {
  innings: 1 | 2;
  kind: RainKind;
  atOver: number;
  oversBefore: number; // overs allocated before the break
  oversAfter: number;  // overs allocated after
  note: string;
}

export interface DlsSummary {
  method: string;
  /** Original target (team 1's score + 1) and the revised one. */
  originalTarget: number;
  revisedTarget: number;
  /** Overs available to team 2 after the revision. */
  team2Overs: number;
  /** Team 1 and team 2 resource percentages used. */
  team1Resources: number;
  team2Resources: number;
  /** Set when the chase was decided on par score at an abandonment. */
  parScore?: number;
}

export interface MatchReport {
  headline: string;
  turningPoint?: { innings: 1 | 2; over: number; ball: number; text: string; swing: number };
  notes: string[];
}

export interface Fixture {
  id: string;
  matchNumber: number;
  day: number;
  stage: 'LEAGUE' | 'QUALIFIER_1' | 'ELIMINATOR' | 'QUALIFIER_2' | 'FINAL';
  homeTeamId: string;
  awayTeamId: string;
  venueId: string;
  played: boolean;
  result?: MatchResult;
}

export interface StandingsRow {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  noResult: number;
  points: number;
  runsFor: number;
  oversFor: number;       // in decimal overs (balls / 6)
  runsAgainst: number;
  oversAgainst: number;
  nrr: number;
  recentForm: ('W' | 'L' | 'NR')[];
}

// Auction Types

export interface AuctionBid {
  teamId: string;
  amountCr: number;
  timestamp: number;
}

export interface AuctionState {
  planning?: boolean;
  marqueeIds?:string[]
  isActive: boolean;
  type: 'MEGA' | 'MINI';
  phase: 'RETENTION' | 'LIVE' | 'ACCELERATED' | 'COMPLETED';
  rtmRemainingByTeam: Record<string, number>;
  retainedByTeam: Record<string, string[]>;
  playerQueue: string[];        // remaining playerIds to auction
  unsoldPool: string[];
  currentPlayerId: string | null;
  currentBidCr: number;
  highestBidderTeamId: string | null;
  bidHistory: AuctionBid[];
  passedTeamIds: string[];
  timerSeconds: number;
  soldLog: { playerId: string; teamId: string; priceCr: number; viaRtm?: boolean }[];
  awaitingRtmTeamId: string | null;
  rtmStage?: 'AWAITING_INVOKE' | 'AWAITING_RAISE' | 'AWAITING_MATCH' | null;
  rtmOriginalPriceCr?: number;
  teamTargets?: Record<string, string[]>;
  // ---- market model (v2) ----
  /** Rating distribution of the pool at the start of the auction (prices are set by standing in the pool). */
  poolStats?: { mean: number; sd: number };
  /** Self-calibrating price level: money available / value on offer. >1 means money chases players. */
  marketFactor?: number;
  /** Average discretionary purse per open squad slot across all teams. */
  marketPursePerSlot?: number;
  /** Lots sold or passed since the market factor was last refreshed. */
  lotsSinceRefresh?: number;
  /** Each team's private valuation for the lot currently on the block (Cr). Stable for the whole lot. */
  lotValues?: Record<string, number>;
}

// Trade & Message Types

export interface TradeProposal {
  id: string;
  fromTeamId: string;
  toTeamId: string;
  offeredPlayerIds: string[];
  requestedPlayerIds: string[];
  cashAdjustmentCr: number; // positive = fromTeam pays toTeam, negative = fromTeam receives
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
  dayCreated: number;
  /** Shape of the deal: 1-for-1 swap, multi-player package, or a pure cash purchase/sale. */
  kind?: 'SWAP' | 'MULTI' | 'CASH_BUY' | 'CASH_SELL';
  /** Pending offers lapse after this in-season day. */
  expiresDay?: number;
  /** Human-readable pitch shown to the user for AI-initiated offers. */
  note?: string;
}

/** Why a player is attracted to a club (or wants to leave his current one). */
export type MoveReasonKey =
  | 'TITLE_CHANCES' | 'PLAYING_TIME' | 'MONEY' | 'HOME_CLUB' | 'COMPATRIOTS'
  | 'LEADERSHIP' | 'BRAND' | 'FACILITIES';

/**
 * A player-driven move. Either the player asks to leave (origin PLAYER) or a franchise approached
 * him and he is open to it (origin SUITOR).
 *  - TRADE: wants to join `destinationTeamId` via a trade.
 *  - RELEASE: wants to be released into the auction.
 */
export interface PlayerMoveRequest {
  id: string;
  playerId: string;
  kind: 'TRADE' | 'RELEASE';
  origin: 'PLAYER' | 'SUITOR';
  fromTeamId: string;
  destinationTeamId: string | null;
  reasons: string[];
  status: 'PENDING' | 'GRANTED' | 'DENIED' | 'EXPIRED';
  dayCreated: number;
  seasonNumber: number;
  expiresDay: number;
  persuadeTried?: boolean;
  resolution?: string;
}

/** Result of the off-season camp for one player (user squad). */
export interface OffSeasonPlayerReport {
  playerId: string;
  name: string;
  ageBefore: number;
  ovrBefore: number;
  ovrAfter: number;
  focus: TrainingFocus;
  intensity: TrainingIntensity;
  /** Biggest rating movements, camp growth and age decline combined. */
  changes: { key: string; delta: number }[];
  retired: boolean;
  newTags: string[];
  campInjury?: string;
  note: string;
}

/** The stepped off-season that follows the final: REVIEW -> FOCUS -> REPORT -> next season. */
export interface OffSeasonState {
  stage: 'REVIEW' | 'FOCUS' | 'REPORT';
  seasonNumber: number;
  championTeamId: string;
  orangeCapPlayerId?: string;
  purpleCapPlayerId?: string;
  userSquadBefore: string[];
  retiredNames?: string[];
  report?: OffSeasonPlayerReport[];
}

export interface PressOption {
  id: string;
  label: string;
  moraleDelta: number;
  confidenceDelta: number;
  fanMoodDelta: number;
}

export interface InboxMessage {
  id: string;
  day: number;
  seasonNumber: number;
  category: 'BOARD' | 'MATCH' | 'MEDICAL' | 'SCOUTING' | 'AUCTION' | 'TRANSFER' | 'MEDIA' | 'AWARD';
  title: string;
  body: string;
  isRead: boolean;
  actionRequired?: boolean;
  pressOptions?: PressOption[];
  selectedPressOptionId?: string;
  conversationPlayerId?: string;
  conversationOptions?: { id: 'PROMISE_ROLE' | 'EXPLAIN_HONESTLY' | 'LIST_FOR_TRADE'; label: string }[];
  selectedConversationOptionId?: string;
  jobOfferTeamIds?: string[];
}

// Calendar & Season

export type SeasonPhase =
  | 'OFF_SEASON'
  | 'RETENTION_WINDOW'
  | 'AUCTION'
  | 'PRE_SEASON'
  | 'LEAGUE'
  | 'PLAYOFFS'
  | 'SEASON_END';

export interface SeasonHistoryEntry {
  seasonNumber: number;
  championTeamId: string;
  runnerUpTeamId: string;
  orangeCapPlayerId: string;
  orangeCapRuns: number;
  purpleCapPlayerId: string;
  purpleCapWickets: number;
  mvpPlayerId: string;
  userFinishPosition: number;
  emergingPlayerId?: string;
  bestEconomyPlayerId?: string;
  bestEconomy?: number;
  bestStrikeRatePlayerId?: string;
  bestStrikeRate?: number;
  standings?: StandingsRow[];
  playoffResults?: {
    stage: string;
    homeTeamId: string;
    awayTeamId: string;
    winnerId: string;
    summary: string;
  }[];
}

export interface GameRecords {
  highestTeamScore: { runs: number; wickets: number; teamId: string; season: number } | null;
  highestIndividualScore: { runs: number; playerId: string; season: number } | null;
  bestBowling: { wickets: number; runs: number; playerId: string; season: number } | null;
  mostSeasonRuns: { runs: number; playerId: string; season: number } | null;
  mostSeasonWickets: { wickets: number; playerId: string; season: number } | null;
}

export interface GameClock {
  day: number;             // 1..365 within season
  seasonNumber: number;    // 1, 2, 3...
  year: number;            // 2026, 2027...
  phase: SeasonPhase;
}

export type DifficultyLevel = 'EASY' | 'NORMAL' | 'HARD';

export interface ManagerYear {
  season:number; club:string; games:number; won:number; lost:number; title?:boolean; position?:number
  target:BoardExpectation['target']; tactics:Record<string,Performance>
}
export interface GameState {
  manager?:{expires:number;since:number;appointments:number;renewal?:number;years:ManagerYear[];quiet?:boolean;dismissals:number}
  
  alumni?:{id:string;season:number;job:'SCOUT'|'BATTING_COACH'|'BOWLING_COACH';rating:number;hiredBy?:string}[]
  careerMode?: 'CLASSIC' | 'LEGACY' | 'TIMELINE';
  marketHistory?: {year:number; type:string; sales:[string,string,number,number][]; power:[string,number][]}[]

  rules?:{seconds:number;marquee:number}

  archive?: {season:number,table:StandingsRow[],champion:string}[]
  bulletins?:{day:number,season:number,title:string,body:string}[]
  recordScore?:number
  version: number;
  saveId: string;
  saveName: string;
  seed: number;
  rngState: number;
  difficulty: DifficultyLevel;
  userTeamId: string;
  clock: GameClock;

  teams: Record<string, Team>;
  players: Record<string, Player>;
  venues: Record<string, Venue>;
  domesticPoolIds: string[];   // Unattached / domestic / U19 players

  fixtures: Fixture[];
  standings: StandingsRow[];
  auction: AuctionState;
  scoutReports: Record<string, ScoutReport>;
  shortlistIds: string[];
  tradeProposals: TradeProposal[];
  inbox: InboxMessage[];

  history: SeasonHistoryEntry[];
  records: GameRecords;
  achievements: string[];
  tradeWindowOpen: boolean;
  /** Season number for which AI trade offers have already been generated (prevents re-spamming). */
  aiTradeOffersSeason: number;
  /** seasonNumber*1000 + day of the last AI offer round (cooldown between rounds). */
  aiTradeOffersLastDay?: number;
  /** Player-requested moves, club approaches and their outcomes. */
  moveRequests?: PlayerMoveRequest[];
  /** Present while the manager works through the off-season; the calendar is paused. */
  offSeason?: OffSeasonState;
  /** seasonNumber*1000 + day of the last player-move round. */
  moveRoundLastDay?: number;
  /** In-progress live match persisted across reloads. */
  liveMatch?: LiveMatchState | null;
  managerReputation?: number;
  jobOffers?: { teamId: string; target: BoardExpectation['target'] }[];
  sacked?: boolean;
  hallOfFameIds?: string[];
}
