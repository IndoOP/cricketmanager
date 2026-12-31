import {context} from '../engine/intelligence'
import {getBattingRating} from '../engine/playerUtils'
import {preference} from '../engine/recruitment'
import teamsRaw from './teams.json';
import venuesRaw from './venues.json';
import squads2027Raw from './ipl2027_squads.json';
import auctionPool2027Raw from './ipl2027_auction_pool.json';
import fullDb2027Raw from '../../ipl2027_full_database.json';
import { generatePlayer, generateTeamScouts, generateTeamStaff } from './playerGenerator';
import { SeededRNG } from '../engine/rng';
import {
  BattingHand,
  BowlingStyle,
  GameClock,
  Player,
  PlayerRole,
  Team,
  Venue,
} from '../engine/types';
import { createEmptySeasonStats, getPlayerOverall, isBowlerOption } from '../engine/playerUtils';
import { anchorRatingsToCurrent, deriveCareerStatsFromAttributes, syncPlayerRatingsFromCareerStats } from '../engine/statsRatingEngine';
import { computeStatMatchup } from '../engine/battingStats';
import { computeStatBowlingMatchup } from '../engine/bowlingStats';
import { evaluatePlayerTags } from '../engine/tags';

export interface DatabasePack {
  version: number;
  name: string;
  teams: typeof teamsRaw;
  venues: Venue[];
  players?: Player[];
}

export function loadDefaultVenues(): Record<string, Venue> {
  const map: Record<string, Venue> = {};
  for (const v of venuesRaw as Venue[]) {
    map[v.id] = { ...v };
  }
  return map;
}

function mapAuctionSet(rawSet: string, basePriceCr: number, isUncapped: boolean): Player['auctionSet'] {
  if (isUncapped || rawSet.startsWith('U')) return 'UNCAPPED';
  if (basePriceCr >= 2.0 && (rawSet.endsWith('1') || rawSet === 'BA1' || rawSet === 'AL1' || rawSet === 'FA1')) {
    return 'MARQUEE';
  }
  if (rawSet.startsWith('BA')) return 'BATTERS';
  if (rawSet.startsWith('AL')) return 'ALL_ROUNDERS';
  if (rawSet.startsWith('WK')) return 'WICKETKEEPERS';
  if (rawSet.startsWith('FA')) return 'FAST_BOWLERS';
  if (rawSet.startsWith('SP')) return 'SPINNERS';
  return 'BATTERS';
}

function inferTierFromSalary(salaryCr: number): 'MARQUEE' | 'STARTER' | 'SQUAD' {
  if (salaryCr >= 10) return 'MARQUEE';
  if (salaryCr >= 3) return 'STARTER';
  return 'SQUAD';
}

function inferTierFromAuction(basePriceCr: number, isUncapped: boolean): 'MARQUEE' | 'STARTER' | 'SQUAD' | 'DOMESTIC' {
  if (isUncapped) return basePriceCr >= 0.4 ? 'SQUAD' : 'DOMESTIC';
  if (basePriceCr >= 1.5) return 'MARQUEE';
  if (basePriceCr >= 0.75) return 'STARTER';
  return 'SQUAD';
}

export type FixedRatingEntry = {
  key: string;
  name: string;
  ratingMode: string;
  age?: number;
  nationality?: string;
  role?: PlayerRole;
  isOverseas?: boolean;
  isUncapped?: boolean;
  battingHand?: BattingHand;
  bowlingStyle?: BowlingStyle;
  archetype?: Player['archetype'];
  basePriceCr?: number;
  batting?: Player['batting'];
  bowling?: Player['bowling'];
  mental?: Player['mental'];
  fielding?: Partial<Player['fielding']>;
  physical?: Partial<Player['physical']>;
  hidden?: Partial<Player['hidden']>;
  fatigue?: number;
  careerStats?: Player['careerStats'];
  battingProfile?: Player['battingProfile'];
  bowlingProfile?: Player['bowlingProfile'];
  tags?: Player['tags'];
};

export const CUSTOM_DB_FORMAT_VERSION = 2;

export function playerToFixedEntry(p: Player): FixedRatingEntry {
  const key = p.contract.teamId ? `${p.contract.teamId}:${p.name}` : p.id;
  return {
    key,
    name: p.name,
    ratingMode: 'fixed',
    age: p.age,
    nationality: p.nationality,
    role: p.role,
    isOverseas: p.isOverseas,
    isUncapped: p.isUncapped,
    battingHand: p.battingHand,
    bowlingStyle: p.bowlingStyle,
    archetype: p.archetype,
    basePriceCr: p.basePriceCr,
    batting: { ...p.batting },
    bowling: { ...p.bowling },
    mental: { ...p.mental },
    fielding: { ...p.fielding },
    physical: { ...p.physical },
    hidden: { ...p.hidden },
    fatigue: p.fatigue,
    careerStats: { ...p.careerStats },
    // `live` counters belong to one running game; a database entry must start clean.
    battingProfile: p.battingProfile ? withCleanLive(structuredClone(p.battingProfile)) : undefined,
    bowlingProfile: p.bowlingProfile ? withCleanLive(structuredClone(p.bowlingProfile)) : undefined,
    tags: p.tags ? structuredClone(p.tags) : undefined,
  };
}

function withCleanLive<T extends { live: any }>(profile: T): T {
  const zero = (o: any): any =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? zero(v) : 0]));
  profile.live = zero(profile.live);
  return profile;
}

export function validateAndParseCustomDb(
  raw: unknown,
): { ok: true; entries: FixedRatingEntry[]; version: number } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid JSON root: expected an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'number' ? obj.version : 1;
  if (version > CUSTOM_DB_FORMAT_VERSION) {
    return {
      ok: false,
      error: `Unsupported database format version ${version} (max supported: ${CUSTOM_DB_FORMAT_VERSION}).`,
    };
  }
  if (!Array.isArray(obj.players)) {
    return { ok: false, error: 'Invalid database file: missing "players" array.' };
  }
  const entries: FixedRatingEntry[] = [];
  for (let i = 0; i < obj.players.length; i++) {
    const item = obj.players[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Invalid player entry at index ${i}: expected an object.` };
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.name !== 'string' || !rec.name.trim()) {
      return { ok: false, error: `Invalid player entry at index ${i}: missing non-empty "name".` };
    }
    if (rec.age !== undefined && (typeof rec.age !== 'number' || rec.age < 14 || rec.age > 55)) {
      return { ok: false, error: `Invalid age for "${rec.name}": expected 14–55.` };
    }
    if (rec.basePriceCr !== undefined && (typeof rec.basePriceCr !== 'number' || rec.basePriceCr < 0)) {
      return { ok: false, error: `Invalid basePriceCr for "${rec.name}": expected >= 0.` };
    }
    entries.push({
      ...(rec as unknown as FixedRatingEntry),
      key: typeof rec.key === 'string' && rec.key.trim() ? rec.key : rec.name,
      ratingMode: typeof rec.ratingMode === 'string' ? rec.ratingMode : 'fixed',
    });
  }
  return { ok: true, entries, version };
}

export const CUSTOM_RATINGS_STORAGE_KEY = 'ipl_custom_player_ratings_v1';

export function loadCustomRatingsMap(): Record<string, FixedRatingEntry> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_RATINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCustomRatingsMap(map: Record<string, FixedRatingEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_RATINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function clearCustomRatingsMap(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(CUSTOM_RATINGS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// Single source of truth: ipl2027_full_database.json (ratings + batting splits + bowling splits).
const FULL_DB_BY_KEY = new Map<string, FixedRatingEntry>();
const FULL_DB_BY_NAME = new Map<string, FixedRatingEntry>();
for (const r of (fullDb2027Raw as unknown as { players: FixedRatingEntry[] }).players) {
  if (r.ratingMode === 'fixed') {
    FULL_DB_BY_KEY.set(r.key, r);
    if (!FULL_DB_BY_NAME.has(r.name)) FULL_DB_BY_NAME.set(r.name, r);
  }
}

/** Merge a user's saved edit over the shipped entry (saved fields win, missing ones fall back). */
function mergeEntries(base: FixedRatingEntry | undefined, custom: FixedRatingEntry | undefined): FixedRatingEntry | undefined {
  if (!base) return custom;
  if (!custom) return base;
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(custom)) if (v !== undefined) merged[k] = v;
  return merged as unknown as FixedRatingEntry;
}

export function applyFixedEntry(template: Player, fixed: FixedRatingEntry): void {
  if (fixed.name) template.name = fixed.name;
  if (fixed.age !== undefined) template.age = fixed.age;
  if (fixed.nationality) template.nationality = fixed.nationality;
  if (fixed.role) template.role = fixed.role;
  if (fixed.isOverseas !== undefined) template.isOverseas = fixed.isOverseas;
  if (fixed.isUncapped !== undefined) template.isUncapped = fixed.isUncapped;
  if (fixed.battingHand) template.battingHand = fixed.battingHand;
  if (fixed.bowlingStyle) template.bowlingStyle = fixed.bowlingStyle;
  if (fixed.archetype) template.archetype = fixed.archetype;
  if (fixed.basePriceCr !== undefined) template.basePriceCr = fixed.basePriceCr;
  if (fixed.batting) template.batting = { ...fixed.batting };
  if (fixed.bowling) template.bowling = { ...fixed.bowling };
  if (fixed.mental) template.mental = { ...fixed.mental };
  if (fixed.fielding) template.fielding = { ...template.fielding, ...fixed.fielding };
  if (fixed.physical) template.physical = { ...template.physical, ...fixed.physical };
  if (fixed.hidden) template.hidden = { ...template.hidden, ...fixed.hidden };
  if (fixed.fatigue !== undefined) template.fatigue = fixed.fatigue;
  if (fixed.careerStats) template.careerStats = { ...template.careerStats, ...fixed.careerStats };
  if (fixed.battingProfile) template.battingProfile = structuredClone(fixed.battingProfile);
  if (fixed.bowlingProfile) template.bowlingProfile = structuredClone(fixed.bowlingProfile);
}

function buildRealPlayer(
  rng: SeededRNG,
  id: string,
  spec: {
    name: string;
    role: PlayerRole;
    nationality: string;
    isOverseas: boolean;
    age?: number;
    battingHand?: BattingHand;
    bowlingStyle?: BowlingStyle;
    isUncapped?: boolean;
    salaryCr: number;
    basePriceCr: number;
    auctionSet?: Player['auctionSet'];
    tier: 'MARQUEE' | 'STARTER' | 'SQUAD' | 'DOMESTIC';
    teamId: string | null;
  },
  customMap: Record<string, FixedRatingEntry> = {},
): Player {
  // Generate calibrated attributes for the role & tier, then overlay real metadata
  const template = generatePlayer(rng, id, {
    tier: spec.tier,
    isOverseas: spec.isOverseas,
    role: spec.role,
  });

  template.name = spec.name;
  template.nationality = spec.nationality;
  template.isOverseas = spec.isOverseas;
  if (spec.age !== undefined) template.age = spec.age;
  if (spec.battingHand !== undefined) template.battingHand = spec.battingHand;
  if (spec.bowlingStyle !== undefined) template.bowlingStyle = spec.bowlingStyle;
  if (spec.isUncapped !== undefined) template.isUncapped = spec.isUncapped;
  template.basePriceCr = spec.basePriceCr;
  if (spec.auctionSet) template.auctionSet = spec.auctionSet;
  template.contract = {
    teamId: spec.teamId,
    salaryCr: spec.salaryCr,
    yearsRemaining: spec.teamId ? rng.int(1, 3) : 0,
  };
  template.seasonStats = createEmptySeasonStats();

  const lookupKey = spec.teamId ? `${spec.teamId}:${spec.name}` : id;
  const fileEntry = FULL_DB_BY_KEY.get(lookupKey) ?? FULL_DB_BY_NAME.get(spec.name);
  const customEntry = customMap[lookupKey] ?? customMap[spec.name];
  const fixed = mergeEntries(fileEntry, customEntry);
  if (fixed) applyFixedEntry(template, fixed);

  if (fixed) {
    // Profiles always start a new game with empty live counters.
    if (template.battingProfile) withCleanLive(template.battingProfile);
    if (template.bowlingProfile) withCleanLive(template.bowlingProfile);
    template.statMatchup = computeStatMatchup(template);
    if (template.bowlingProfile) template.statBowlingMatchup = computeStatBowlingMatchup(template);
    // The file's ratings are authoritative. Anchor them so post-match stat refreshes keep them.
    anchorRatingsToCurrent(template);
  } else {
    // Not in the database (should be rare): attribute-based fallback.
    if (template.careerStats.matches === 0) {
      template.careerStats = deriveCareerStatsFromAttributes(template, rng);
    }
    syncPlayerRatingsFromCareerStats(template);
  }

  // Grooming state for uncapped / prospect players.
  if (template.isUncapped && !template.grooming) {
    template.grooming = {
      stage: template.careerStats.matches > 20 ? 'DEVELOPING' : 'PROSPECT',
      seasonsTracked: 0,
      ballsFaced: 0,
      ballsBowled: 0,
      matchesPlayed: 0,
      paceBallsFaced: 0,
      spinBallsFaced: 0,
      ppBallsBowled: 0,
      midBallsBowled: 0,
      deathBallsBowled: 0,
      clutchBalls: 0,
      potentialRealized: 0,
      lastGrowthDay: 0,
      growthHistory: [],
      trainingFocusHistory: [],
      ceilingReached: false,
    };
  }

  evaluatePlayerTags(template, 1);
  if (fixed?.tags) {
    template.tags = structuredClone(fixed.tags);
  }

  return template;
}

export function autoPickPlayingXI(team: Team, players: Record<string, Player>, pitchBias=0): {
  playingXIIds: string[];
  impactPlayerIds: string[];
  captainId: string | null;
  viceCaptainId: string | null;
  wicketkeeperId: string | null;
} {
  const effectiveScore = (p: Player) =>
    getPlayerOverall(p) + (team.isUserControlled?0:preference(team,p)*.45) + (p.role.includes("SPIN")?pitchBias:p.role.includes("PACE")?-pitchBias:0) + (p.form - 50) * 0.08 - Math.max(0, p.fatigue - 45) * 0.25;

  const available = team.squadIds
    .map((id) => players[id])
    .filter((p) => p && !p.injury && !p.absence)
    .sort((a, b) => effectiveScore(b) - effectiveScore(a));

  const picked: Player[] = [];
  let overseasCount = 0;

  const canPick = (p: Player) => {
    if (picked.some((x) => x.id === p.id)) return false;
    if (p.isOverseas && overseasCount >= 4) return false;
    return true;
  };

  const addPlayer = (p: Player | undefined) => {
    if (!p || !canPick(p)) return false;
    picked.push(p);
    if (p.isOverseas) overseasCount++;
    return true;
  };

  // 1. Ensure a wicketkeeper. If every recognised keeper is injured, the best healthy glove-man steps in
  //    (otherwise a team with one injured keeper could not field a legal XI at all).
  const wk =
    available.find((p) => p.role === 'WICKETKEEPER' && canPick(p)) ??
    [...available].filter(canPick).sort((a, b) => b.fielding.wicketkeeping - a.fielding.wicketkeeping)[0];
  addPlayer(wk);

  // 2. Ensure at least 5 bowling options before filling specialist batters
  const bowlers = available.filter(isBowlerOption);
  for (const b of bowlers) {
    if (picked.filter(isBowlerOption).length >= 5) break;
    addPlayer(b);
  }

  // Keepers and all-rounders can cover the top order without changing their fielding roles.
  const fits = new Map(available.map(p => [p, context(p).positions]));
  for (let slot = 0; slot < 3; slot++) {
    const eligible = (p: Player) => fits.get(p)![slot] >= 78 && getBattingRating(p) >= 60;
    const needed = slot < 2 ? slot + 1 : 3;
    const covered = picked.filter(p => eligible(p) || (slot === 2 && fits.get(p)![0] >= 78));
    if (covered.length < needed) addPlayer(available.find(p => canPick(p) && eligible(p)));
  }
  for (const p of available) {
    if (picked.length >= 11) break;
    addPlayer(p);
  }

  // Choose each slot from the remaining XI. Comfort alone cannot promote a weak tailender.
  for (let i = 0; i < picked.length; i++) {
    const value = (p: Player) => fits.get(p)![i] * .65 + getBattingRating(p) + (p.form - 50) * .06;
    let best = i;
    for (let j = i + 1; j < picked.length; j++) {
      if (value(picked[j]) > value(picked[best])) best = j;
    }
    [picked[i], picked[best]] = [picked[best], picked[i]];
  }

  const pickedIds = new Set(picked.map((p) => p.id));
  const impactSubs = available.filter((p) => !pickedIds.has(p.id)&&(!p.isOverseas||overseasCount<4)).slice(0, 4).map((p) => p.id);

  const captain = [...picked].sort((a, b) => b.mental.leadership - a.mental.leadership)[0] ?? picked[0];
  const vice = [...picked].filter((p) => p.id !== captain?.id).sort((a, b) => b.mental.leadership - a.mental.leadership)[0] ?? picked[1];
  const keeper =
    picked.find((p) => p.role === 'WICKETKEEPER') ??
    [...picked].sort((a, b) => b.fielding.wicketkeeping - a.fielding.wicketkeeping)[0] ??
    picked[0];

  return {
    playingXIIds: picked.map((p) => p.id),
    impactPlayerIds: impactSubs,
    captainId: captain?.id ?? null,
    viceCaptainId: vice?.id ?? null,
    wicketkeeperId: keeper?.id ?? null,
  };
}

/**
 * Prepares an AI-controlled team for a match by re-picking its Playing XI and Impact Subs
 * excluding any injured players. User-controlled teams keep their chosen XIs.
 */
export function prepareTeamForMatch(team: Team, players: Record<string, Player>, pitchBias=0): void {
  if (team.isUserControlled) return;
  const sel = autoPickPlayingXI(team, players,pitchBias);
  team.playingXIIds = sel.playingXIIds;
  team.impactPlayerIds = sel.impactPlayerIds;
  team.batFirstXIIds = sel.playingXIIds;
  team.bowlFirstXIIds = sel.playingXIIds;
  team.batFirstImpactIds = sel.impactPlayerIds;
  team.bowlFirstImpactIds = sel.impactPlayerIds;
  team.captainId = sel.captainId;
  team.viceCaptainId = sel.viceCaptainId;
  team.wicketkeeperId = sel.wicketkeeperId;
}

export function createInitialDatabase(rng: SeededRNG, userTeamId: string): {
  teams: Record<string, Team>;
  players: Record<string, Player>;
  venues: Record<string, Venue>;
  domesticPoolIds: string[];
  clock: GameClock;
} {
  const venues = loadDefaultVenues();
  const teams: Record<string, Team> = {};
  const players: Record<string, Player> = {};
  const usedNames = new Set<string>();
  const customMap = loadCustomRatingsMap(); // read once per database build

  const squadsMap = squads2027Raw.teams as Record<
    string,
    {
      purseRemainingCr: number;
      slotsToFill: number;
      overseasSlotsToFill: number;
      players: {
        name: string;
        role: PlayerRole;
        nationality: string;
        isOverseas: boolean;
        salaryCr: number | null;
      }[];
    }
  >;

  let pCounter = 1;

  // 1. Build 10 teams with real IPL 2027 post-retention squads
  for (const raw of teamsRaw) {
    const realTeamData = squadsMap[raw.id];
    const purseRemaining = realTeamData?.purseRemainingCr ?? 25;
    const salaryCap = 120;

    const team: Team = {
      id: raw.id,
      name: raw.name,
      shortName: raw.shortName,
      primaryColor: raw.primaryColor,
      secondaryColor: raw.secondaryColor,
      homeVenueId: raw.homeVenueId,
      aiStrategy: raw.aiStrategy as Team['aiStrategy'],
      isUserControlled: raw.id === userTeamId,
      squadIds: [],
      playingXIIds: [],
      impactPlayerIds: [],
      captainId: null,
      viceCaptainId: null,
      wicketkeeperId: null,
      tactics: {
        powerplayApproach: 'AGGRESSIVE',
        middleApproach: 'BALANCED',
        deathApproach: 'AGGRESSIVE',
        powerplayField: 'ATTACKING',
        middleField: 'BALANCED',
        deathField: 'DEATH_CONTAIN',
        preferSpinVsLeftHanders: true,
        saveBestDeathBowler: true,
        autoPickXI: true,
        bowlingPlan: {
          powerplayBowlerIds: [],
          middleBowlerIds: [],
          deathBowlerIds: [],
        },
      },
      trainingPlans: {},
      staff: generateTeamStaff(rng, raw.id),
      scouts: generateTeamScouts(rng, raw.id),
      facilities: {
        trainingGround: rng.int(2, 4),
        academy: rng.int(2, 4),
        medicalCenter: rng.int(2, 4),
        stadium: rng.int(3, 5),
      },
      finances: {
        purseRemainingCr: purseRemaining,
        salaryCapCr: salaryCap,
        clubBalanceCr: 85,
        sponsorRevenueCr: 45,
        ticketRevenueCr: 0,
        centralRightsCr: 110,
        merchandiseCr: 18,
        prizeMoneyCr: 0,
        playerWagesCr: Number((salaryCap - purseRemaining).toFixed(2)),
        staffWagesCr: 0,
        facilityUpkeepCr: 12,
      },
      board: {
        target: raw.expectedTarget as Team['board']['target'],
        confidence: 72,
        fanMood: 75,
        brandValueCr: raw.brandValueCr,
        warningsIssued: 0,
      },
      titles: raw.titles,
      dressingRoomCohesion: 76,
    };
    team.finances.staffWagesCr = Number(
      team.staff.reduce((s, st) => s + st.salaryCr, 0).toFixed(2)
    );

    if (realTeamData) {
      for (const rp of realTeamData.players) {
        const pid = `p_${pCounter++}`;
        const salary = rp.salaryCr ?? 2.0;
        const tier = inferTierFromSalary(salary);
        const player = buildRealPlayer(rng, pid, {
          name: rp.name,
          role: rp.role,
          nationality: rp.nationality,
          isOverseas: rp.isOverseas,
          isUncapped: salary <= 1.0 && !rp.isOverseas,
          salaryCr: salary,
          basePriceCr: salary >= 10 ? 2.0 : salary >= 3 ? 1.0 : 0.3,
          tier,
          teamId: team.id,
        }, customMap);
        usedNames.add(rp.name);
        players[pid] = player;
        team.squadIds.push(pid);
      }
    }

    const selection = autoPickPlayingXI(team, players);
    team.playingXIIds = selection.playingXIIds;
    team.impactPlayerIds = selection.impactPlayerIds;
    team.batFirstXIIds = [...selection.playingXIIds];
    team.batFirstImpactIds = [...selection.impactPlayerIds];
    team.bowlFirstXIIds = [...selection.playingXIIds];
    team.bowlFirstImpactIds = [...selection.impactPlayerIds];
    team.captainId = selection.captainId;
    team.viceCaptainId = selection.viceCaptainId;
    team.wicketkeeperId = selection.wicketkeeperId;

    teams[team.id] = team;
  }

  // 2. Load 282 real IPL 2027 Mini-Auction Pool players
  const domesticPoolIds: string[] = [];
  for (const ap of auctionPool2027Raw.players) {
    const tier = inferTierFromAuction(ap.basePriceCr, ap.isUncapped);
    const mappedSet = mapAuctionSet(ap.auctionSet, ap.basePriceCr, ap.isUncapped);
    const player = buildRealPlayer(rng, ap.id, {
      name: ap.name,
      role: ap.role as PlayerRole,
      nationality: ap.nationality,
      isOverseas: ap.isOverseas,
      age: ap.age,
      battingHand: ap.battingHand as BattingHand,
      bowlingStyle: ap.bowlingStyle as BowlingStyle,
      isUncapped: ap.isUncapped,
      salaryCr: ap.basePriceCr,
      basePriceCr: ap.basePriceCr,
      auctionSet: mappedSet,
      tier,
      teamId: null,
    }, customMap);
    usedNames.add(ap.name);
    players[ap.id] = player;
    domesticPoolIds.push(ap.id);
  }

  // 3. Extra domestic / U19 scouting prospects (~120 players) for multi-season scouting & regens
  for (let i = 0; i < 120; i++) {
    const pid = `p_youth_${pCounter++}`;
    const player = generatePlayer(rng, pid, {
      tier: i < 50 ? 'DOMESTIC' : 'YOUTH',
      usedNames,
    });
    const youthEntry = mergeEntries(FULL_DB_BY_KEY.get(pid), customMap[pid]);
    if (youthEntry) {
      // Generation above still ran (keeps the RNG stream stable); the file's values win.
      applyFixedEntry(player, youthEntry);
      if (player.battingProfile) withCleanLive(player.battingProfile);
      if (player.bowlingProfile) withCleanLive(player.bowlingProfile);
      if (player.battingProfile) player.statMatchup = computeStatMatchup(player);
      if (player.bowlingProfile) player.statBowlingMatchup = computeStatBowlingMatchup(player);
      anchorRatingsToCurrent(player);
      if (youthEntry.tags) player.tags = structuredClone(youthEntry.tags);
    }
    players[pid] = player;
    domesticPoolIds.push(pid);
  }

  return { teams, players, venues, domesticPoolIds, clock: { day: 1, seasonNumber: 1, year: 2027, phase: 'PRE_SEASON' } };
}

export function exportDatabasePack(teams: Record<string, Team>, venues: Record<string, Venue>, players: Record<string, Player>): string {
  const pack = {
    version: 1,
    name: 'IPL 2027 Real Database Pack',
    teams: Object.values(teams).map((t) => ({
      id: t.id,
      name: t.name,
      shortName: t.shortName,
      primaryColor: t.primaryColor,
      secondaryColor: t.secondaryColor,
      homeVenueId: t.homeVenueId,
      aiStrategy: t.aiStrategy,
      titles: t.titles,
      brandValueCr: t.board.brandValueCr,
      expectedTarget: t.board.target,
    })),
    venues: Object.values(venues),
    players: Object.values(players),
  };
  return JSON.stringify(pack, null, 2);
}
