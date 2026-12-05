// Core Domain Types for IPL Manager: Cricket Management Sim
// Pure TypeScript — zero UI or framework imports.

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

export interface BattingAttributes {
  vsPace: number;        // 1-99
  vsSpin: number;        // 1-99
  power: number;         // 1-99 (boundary / six hitting)
  timing: number;        // 1-99 (strike rotation & placement)
  running: number;       // 1-99 (running between wickets)
  temperament: number;   // 1-99 (innings building & patience)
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

export interface Player {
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
  isRetired?: boolean;
  regensFrom?: string;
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
}

export type StaffRole = 'HEAD_COACH' | 'BATTING_COACH' | 'BOWLING_COACH' | 'FIELDING_COACH' | 'FITNESS_COACH' | 'ANALYST';

export interface Staff {
  id: string;
  name: string;
  role: StaffRole;
  rating: number;         // 1-99
  salaryCr: number;
  specialty: string;
}

export interface Scout {
  id: string;
  name: string;
  region: 'INDIA_NORTH' | 'INDIA_SOUTH' | 'INDIA_WEST' | 'INDIA_EAST' | 'OVERSEAS';
  judgingAbility: number; // 1-99
  judgingPotential: number; // 1-99
  salaryCr: number;
  assignedPool: string | null; // e.g. 'RANJI', 'SMAT', 'U19', 'OVERSEAS_T20'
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

export type MatchApproach = 'AGGRESSIVE' | 'BALANCED' | 'ANCHOR';
export type FieldPreset = 'ATTACKING' | 'BALANCED' | 'DEFENSIVE' | 'DEATH_CONTAIN';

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
}

export type TrainingFocus = 'NONE' | 'BATTING_PACE' | 'BATTING_SPIN' | 'POWER_HITTING' | 'BOWLING_ACCURACY' | 'DEATH_BOWLING' | 'FIELDING' | 'FITNESS' | 'REST';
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
}

export interface Team {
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
}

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
  teamTargets?: Record<string, string[]>;
}

// Trade & Message Types

export interface TradeProposal {
  id: string;
  fromTeamId: string;
  toTeamId: string;
  offeredPlayerIds: string[];
  requestedPlayerIds: string[];
  cashAdjustmentCr: number; // positive = fromTeam pays toTeam
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  dayCreated: number;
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

export interface GameState {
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
}
