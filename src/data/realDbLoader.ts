import teamsRaw from './teams.json';
import squadsRaw from './ipl2027_squads.json';
import auctionRaw from './ipl2027_auction_pool.json';
import { generatePlayer, generateTeamScouts, generateTeamStaff } from './playerGenerator';
import { SeededRNG } from '../engine/rng';
import { BowlingStyle, Player, PlayerRole, Team, Venue } from '../engine/types';
import { autoPickPlayingXI, loadDefaultVenues } from './dbLoader';
import { recomputePurse } from '../engine/playerUtils';

type Tier = 'MARQUEE' | 'STARTER' | 'SQUAD' | 'DOMESTIC' | 'YOUTH';

/**
 * Builds the game database from REAL IPL 2027 data:
 *  - 10 squads exactly as retained/traded (names, roles, nationality, salary)
 *  - the official 282-player mini-auction list as the auction pool
 * Ratings (batting/bowling/etc.) are still generated, scaled by price/tier,
 * because real attribute ratings do not exist in the source data.
 */
export function createRealDatabase(
  rng: SeededRNG,
  userTeamId: string
): {
  teams: Record<string, Team>;
  players: Record<string, Player>;
  venues: Record<string, Venue>;
  auctionPoolIds: string[];
  domesticPoolIds: string[]; // kept for compatibility: same as auctionPoolIds
} {
  const venues = loadDefaultVenues();
  const teams: Record<string, Team> = {};
  const players: Record<string, Player> = {};
  const usedNames = new Set<string>();

  // ---- 1. Teams ----
  for (const raw of teamsRaw) {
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
        bowlingPlan: { powerplayBowlerIds: [], middleBowlerIds: [], deathBowlerIds: [] },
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
        purseRemainingCr: 120,
        salaryCapCr: 120,
        clubBalanceCr: 85,
        sponsorRevenueCr: 45,
        ticketRevenueCr: 0,
        centralRightsCr: 110,
        merchandiseCr: 18,
        prizeMoneyCr: 0,
        playerWagesCr: 0,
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
    team.finances.staffWagesCr = Number(team.staff.reduce((s, st) => s + st.salaryCr, 0).toFixed(2));
    teams[team.id] = team;
  }

  // ---- 2. Real squads ----
  let pCounter = 1;
  const squads = (squadsRaw as any).teams as Record<
    string,
    {
      purseRemainingCr: number;
      players: { name: string; role: string; nationality: string; isOverseas: boolean; salaryCr: number | null }[];
    }
  >;

  for (const [tid, sq] of Object.entries(squads)) {
    const team = teams[tid];
    if (!team) continue;
    let wages = 0;
    for (const rp of sq.players) {
      const price = rp.salaryCr ?? 2; // Kyle Jamieson's price is not published -> fallback
      const tier: Tier = price >= 8 ? 'MARQUEE' : price >= 2.5 ? 'STARTER' : 'SQUAD';
      const pid = `p_${pCounter++}`;
      const player = generatePlayer(rng, pid, {
        tier,
        role: rp.role as PlayerRole,
        isOverseas: rp.isOverseas,
        name: rp.name,
        nationality: rp.nationality,
        isUncapped: price <= 0.5 && !rp.isOverseas,
      });
      usedNames.add(rp.name);
      player.contract = { teamId: tid, salaryCr: price, yearsRemaining: rng.int(1, 3) };
      wages += price;
      players[pid] = player;
      team.squadIds.push(pid);
    }
    team.finances.playerWagesCr = Number(wages.toFixed(2));
    team.finances.purseAdjustmentCr = Number((sq.purseRemainingCr - (team.finances.salaryCapCr - team.finances.playerWagesCr)).toFixed(2));
    recomputePurse(team);

    const sel = autoPickPlayingXI(team, players);
    team.playingXIIds = sel.playingXIIds;
    team.impactPlayerIds = sel.impactPlayerIds;
    team.captainId = sel.captainId;
    team.viceCaptainId = sel.viceCaptainId;
    team.wicketkeeperId = sel.wicketkeeperId;
  }

  // ---- 3. Real auction pool (282 players) ----
  const auctionPoolIds: string[] = [];
  for (const ap of (auctionRaw as any).players as any[]) {
    const pid = `p_${pCounter++}`;
    const capped = ap.status === 'CAPPED';
    const tier: Tier = capped
      ? ap.reservePriceLakh >= 150 ? 'STARTER' : 'SQUAD'
      : ap.age <= 20 ? 'YOUTH' : 'DOMESTIC';
    const player = generatePlayer(rng, pid, {
      tier,
      role: ap.role as PlayerRole,
      isOverseas: ap.isOverseas,
      name: ap.name,
      age: ap.age,
      nationality: ap.nationality,
      battingHand: ap.battingHand,
      bowlingStyle: ap.bowlingStyle as BowlingStyle,
      isUncapped: ap.isUncapped,
    });
    player.basePriceCr = ap.basePriceCr;
    player.contract = { teamId: null, salaryCr: ap.basePriceCr, yearsRemaining: 0 };
    players[pid] = player;
    auctionPoolIds.push(pid);
  }

  return { teams, players, venues, auctionPoolIds, domesticPoolIds: auctionPoolIds };
}
