import { GameState, PressOption } from './types';
import { SeededRNG } from './rng';
import { getPlayerOverall } from './playerUtils';

export interface PressQuestionTemplate {
  id: string;
  context: 'LOSING_STREAK' | 'WINNING_STREAK' | 'INJURED_STAR' | 'BIG_SIGNING' | 'PLAYOFF_PUSH' | 'GENERAL';
  title: string;
  body: string;
  options: PressOption[];
}

export const PRESS_CONFERENCE_POOL: PressQuestionTemplate[] = [
  {
    id: 'lose_1',
    context: 'LOSING_STREAK',
    title: 'Press Conference: Arresting the Slide',
    body: 'After consecutive defeats, reporters question whether your batting order needs a shake-up.',
    options: [
      { id: 'back_xi', label: '“We back the dressing room—one win turns it around.”', moraleDelta: 4, confidenceDelta: -1, fanMoodDelta: 1 },
      { id: 'demand_more', label: '“Spots are up for grabs if execution does not improve.”', moraleDelta: -3, confidenceDelta: 4, fanMoodDelta: 2 },
      { id: 'tactical', label: '“We have identified clear matchup tweaks for the next game.”', moraleDelta: 1, confidenceDelta: 2, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'lose_2',
    context: 'LOSING_STREAK',
    title: 'Media Briefing: Dressing Room Belief',
    body: 'Pundits suggest pressure is mounting on the leadership group after recent losses.',
    options: [
      { id: 'absorb', label: '“Criticism comes to my door, not the players.”', moraleDelta: 5, confidenceDelta: -2, fanMoodDelta: 3 },
      { id: 'accountable', label: '“Everyone in the XI must take responsibility.”', moraleDelta: -2, confidenceDelta: 3, fanMoodDelta: 1 },
      { id: 'focus', label: '“We are filtering out noise and focusing on training.”', moraleDelta: 2, confidenceDelta: 1, fanMoodDelta: 0 },
    ],
  },
  {
    id: 'lose_3',
    context: 'LOSING_STREAK',
    title: 'Post-Match Scrutiny: Death Bowling',
    body: 'Your death overs have leaked runs during this rough patch. How do you fix it?',
    options: [
      { id: 'yorkers', label: '“Our bowlers are drilling yorkers and wide lines hard.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 2 },
      { id: 'trust_vets', label: '“Experienced bowlers know how to bounce back.”', moraleDelta: 3, confidenceDelta: 0, fanMoodDelta: -1 },
      { id: 'rotate', label: '“Fresh legs from the bench may get their chance.”', moraleDelta: -1, confidenceDelta: 3, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'win_1',
    context: 'WINNING_STREAK',
    title: 'Press Conference: Riding the Momentum',
    body: 'Your side is on a winning streak. Are you already looking ahead to the playoffs?',
    options: [
      { id: 'humble', label: '“Stay grounded—T20 turns fast if you relax.”', moraleDelta: 1, confidenceDelta: 3, fanMoodDelta: 2 },
      { id: 'bold', label: '“We feel unstoppable when we play our fearless brand.”', moraleDelta: 4, confidenceDelta: 1, fanMoodDelta: 4 },
      { id: 'rotate', label: '“Winning gives us room to manage workloads smartly.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 0 },
    ],
  },
  {
    id: 'win_2',
    context: 'WINNING_STREAK',
    title: 'Media Briefing: Title Contenders?',
    body: 'Fans are calling your squad the team to beat this season.',
    options: [
      { id: 'embrace', label: '“We love the energy from our supporters.”', moraleDelta: 3, confidenceDelta: 0, fanMoodDelta: 5 },
      { id: 'process', label: '“Trophies are won in May, not April.”', moraleDelta: 1, confidenceDelta: 4, fanMoodDelta: 1 },
      { id: 'depth', label: '“Credit goes to the whole 25-man squad.”', moraleDelta: 4, confidenceDelta: 2, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'win_3',
    context: 'WINNING_STREAK',
    title: 'Press Conference: Secret Behind the Run',
    body: 'Analysts praise your team cohesion during the recent surge.',
    options: [
      { id: 'clarity', label: '“Clear roles mean players play with freedom.”', moraleDelta: 3, confidenceDelta: 2, fanMoodDelta: 2 },
      { id: 'staff', label: '“Our coaching and analytics staff deserve huge credit.”', moraleDelta: 1, confidenceDelta: 4, fanMoodDelta: 1 },
      { id: 'hungry', label: '“We have not hit our ceiling yet.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 3 },
    ],
  },
  {
    id: 'inj_1',
    context: 'INJURED_STAR',
    title: 'Injury Update: Key Player Sidelined',
    body: 'With a marquee squad member on the injury list, how will you cover the gap?',
    options: [
      { id: 'next_man', label: '“Next man up—our bench has been waiting for this stage.”', moraleDelta: 4, confidenceDelta: 1, fanMoodDelta: 2 },
      { id: 'cautious', label: '“We will not rush anyone back before 100% fitness.”', moraleDelta: 3, confidenceDelta: 2, fanMoodDelta: -1 },
      { id: 'market', label: '“We are assessing injury-replacement options carefully.”', moraleDelta: -1, confidenceDelta: 3, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'inj_2',
    context: 'INJURED_STAR',
    title: 'Medical Room Questions',
    body: 'Reporters ask if the busy schedule is taking a toll on your core stars.',
    options: [
      { id: 'workload', label: '“Sports science and rotation guide every selection.”', moraleDelta: 2, confidenceDelta: 3, fanMoodDelta: 0 },
      { id: 'tough', label: '“IPL intensity is fierce, and our squad is built for it.”', moraleDelta: 1, confidenceDelta: 1, fanMoodDelta: 3 },
      { id: 'rest', label: '“We will give fatigued bowlers extra recovery days.”', moraleDelta: 4, confidenceDelta: 0, fanMoodDelta: 1 },
    ],
  },
  {
    id: 'inj_3',
    context: 'INJURED_STAR',
    title: 'Selection Dilemma After Injury',
    body: 'Losing a first-choice starter forces a tactical rethink. What is the plan?',
    options: [
      { id: 'youth', label: '“This opens the door for an exciting uncapped talent.”', moraleDelta: 3, confidenceDelta: 1, fanMoodDelta: 4 },
      { id: 'exp', label: '“We will lean on seasoned campaigners to steady the ship.”', moraleDelta: 1, confidenceDelta: 3, fanMoodDelta: 1 },
      { id: 'flex', label: '“Expect a flexible Impact Player strategy.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'sig_1',
    context: 'BIG_SIGNING',
    title: 'Marquee Signing Spotlight',
    body: 'Your big-money signing has drawn huge attention. Can they justify the price tag?',
    options: [
      { id: 'back_star', label: '“Match-winners command big purses—they will deliver.”', moraleDelta: 3, confidenceDelta: 2, fanMoodDelta: 4 },
      { id: 'team_first', label: '“Price tags stay at the auction table; everyone contributes.”', moraleDelta: 4, confidenceDelta: 2, fanMoodDelta: 1 },
      { id: 'patience', label: '“Give them time to settle into our tactical setup.”', moraleDelta: 2, confidenceDelta: 1, fanMoodDelta: -1 },
    ],
  },
  {
    id: 'sig_2',
    context: 'BIG_SIGNING',
    title: 'Media Briefing: Integrating Star Power',
    body: 'Fans want to see your headline acquisition take center stage immediately.',
    options: [
      { id: 'center', label: '“They are central to our powerplay and death plans.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 4 },
      { id: 'balance', label: '“Balance matters more than individual billing.”', moraleDelta: 3, confidenceDelta: 3, fanMoodDelta: 0 },
      { id: 'pressure', label: '“Big players thrive on big expectations.”', moraleDelta: -1, confidenceDelta: 3, fanMoodDelta: 3 },
    ],
  },
  {
    id: 'po_1',
    context: 'PLAYOFF_PUSH',
    title: 'Playoff Race Heating Up',
    body: 'Every Net Run Rate decimal could decide top-four qualification.',
    options: [
      { id: 'nrr', label: '“We will push hard for big wins to boost NRR.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 4 },
      { id: 'two_pts', label: '“Just get the two points first—never get greedy.”', moraleDelta: 2, confidenceDelta: 3, fanMoodDelta: 1 },
      { id: 'nerves', label: '“Our senior pros love this crunch-time pressure.”', moraleDelta: 4, confidenceDelta: 1, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'po_2',
    context: 'PLAYOFF_PUSH',
    title: 'Business End of the League',
    body: 'With playoffs within reach, how are you managing player nerves?',
    options: [
      { id: 'calm', label: '“Keep routines simple and trust the preparation.”', moraleDelta: 3, confidenceDelta: 2, fanMoodDelta: 1 },
      { id: 'attack', label: '“This is the time to throw the first punch.”', moraleDelta: 2, confidenceDelta: 1, fanMoodDelta: 4 },
      { id: 'strict', label: '“Zero room for sloppy fielding or extras now.”', moraleDelta: -2, confidenceDelta: 4, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'gen_1',
    context: 'GENERAL',
    title: 'Mid-Season Press Conference',
    body: 'Reporters ask how you assess your squad’s momentum heading into the next stretch.',
    options: [
      { id: 'confident', label: '“We back our aggressive brand of cricket against anyone.”', moraleDelta: 4, confidenceDelta: 2, fanMoodDelta: 4 },
      { id: 'calm', label: '“We are taking it one game at a time.”', moraleDelta: 2, confidenceDelta: 3, fanMoodDelta: 1 },
      { id: 'demanding', label: '“Our standards are high—we need sharper execution.”', moraleDelta: -2, confidenceDelta: 4, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'gen_2',
    context: 'GENERAL',
    title: 'Impact Player Strategy Question',
    body: 'Pundits debate whether teams use the Impact Player too defensively.',
    options: [
      { id: 'proactive', label: '“We use it to attack matchups at key moments.”', moraleDelta: 2, confidenceDelta: 3, fanMoodDelta: 2 },
      { id: 'safety', label: '“Having an extra batter or bowler is vital insurance.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 0 },
      { id: 'allround', label: '“Genuine all-rounders still give us the best edge.”', moraleDelta: 3, confidenceDelta: 1, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'gen_3',
    context: 'GENERAL',
    title: 'Pitch Conditions & Dew Factor',
    body: 'Dew has heavily influenced chases lately. Does it change your toss thinking?',
    options: [
      { id: 'chase', label: '“Chasing under lights with dew is a clear advantage.”', moraleDelta: 1, confidenceDelta: 2, fanMoodDelta: 2 },
      { id: 'adapt', label: '“Good sides win regardless of the coin toss.”', moraleDelta: 3, confidenceDelta: 3, fanMoodDelta: 2 },
      { id: 'spin', label: '“Our spinners train with wet balls to stay ahead.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 1 },
    ],
  },
  {
    id: 'gen_4',
    context: 'GENERAL',
    title: 'Powerplay Intent Discussion',
    body: 'Run rates in the first six overs have soared across the league.',
    options: [
      { id: 'blast', label: '“We encourage our openers to take the game on early.”', moraleDelta: 3, confidenceDelta: 1, fanMoodDelta: 4 },
      { id: 'smart', label: '“Read the surface for two overs, then accelerate.”', moraleDelta: 2, confidenceDelta: 3, fanMoodDelta: 1 },
      { id: 'wickets', label: '“Keeping wickets in hand sets up the death overs.”', moraleDelta: 1, confidenceDelta: 2, fanMoodDelta: 0 },
    ],
  },
  {
    id: 'gen_5',
    context: 'GENERAL',
    title: 'Home Crowd Atmosphere',
    body: 'Your home supporters have turned out in huge numbers this season.',
    options: [
      { id: 'fans', label: '“Their roar lifts us in tight chases—thank you!”', moraleDelta: 3, confidenceDelta: 1, fanMoodDelta: 5 },
      { id: 'fortress', label: '“We want to make our home ground a fortress.”', moraleDelta: 2, confidenceDelta: 3, fanMoodDelta: 3 },
      { id: 'away', label: '“Now we must bring that same intensity away from home.”', moraleDelta: 1, confidenceDelta: 3, fanMoodDelta: 1 },
    ],
  },
  {
    id: 'gen_6',
    context: 'GENERAL',
    title: 'Uncapped Talent Pipeline',
    body: 'Scouts across India are watching how franchises groom young domestic players.',
    options: [
      { id: 'groom', label: '“Our academy is central to our long-term vision.”', moraleDelta: 3, confidenceDelta: 3, fanMoodDelta: 2 },
      { id: 'earn', label: '“Youngsters earn spots by outperforming seniors in nets.”', moraleDelta: 0, confidenceDelta: 3, fanMoodDelta: 1 },
      { id: 'fearless', label: '“Youth brings fearless energy to T20 cricket.”', moraleDelta: 3, confidenceDelta: 1, fanMoodDelta: 3 },
    ],
  },
  {
    id: 'gen_7',
    context: 'GENERAL',
    title: 'Fielding Standards Under Lights',
    body: 'High-flying catches under stadium floodlights have decided tight games.',
    options: [
      { id: 'drill', label: '“We run extra floodlight catching drills every week.”', moraleDelta: 1, confidenceDelta: 3, fanMoodDelta: 2 },
      { id: 'save_runs', label: '“Saving 10 runs in the ring is worth a wicket.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 1 },
      { id: 'athletic', label: '“Our fitness coach has the boys moving sharper than ever.”', moraleDelta: 3, confidenceDelta: 2, fanMoodDelta: 2 },
    ],
  },
  {
    id: 'gen_8',
    context: 'GENERAL',
    title: 'Captaincy & Tactical Calls',
    body: 'Reporters ask how much autonomy the captain has on the field.',
    options: [
      { id: 'trust', label: '“Full backing—the skipper reads live conditions best.”', moraleDelta: 4, confidenceDelta: 1, fanMoodDelta: 2 },
      { id: 'collab', label: '“Captain, analyst, and dugout work as one unit.”', moraleDelta: 2, confidenceDelta: 4, fanMoodDelta: 1 },
      { id: 'instinct', label: '“Data informs us, but instinct wins crunch overs.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 3 },
    ],
  },
  {
    id: 'gen_9',
    context: 'GENERAL',
    title: 'Managing Squad Rotation',
    body: 'With 14 league fixtures in quick succession, how do you balance freshness vs continuity?',
    options: [
      { id: 'settled', label: '“A settled XI builds winning partnerships.”', moraleDelta: 2, confidenceDelta: 2, fanMoodDelta: 2 },
      { id: 'rotate', label: '“Smart rotation keeps our pace attack firing in May.”', moraleDelta: 3, confidenceDelta: 3, fanMoodDelta: 0 },
      { id: 'form', label: '“Hot form and fitness always dictate selection.”', moraleDelta: 1, confidenceDelta: 3, fanMoodDelta: 2 },
    ],
  },
];

export function pickContextualPressQuestion(state: GameState, rng: SeededRNG): PressQuestionTemplate {
  const userTeam = state.teams[state.userTeamId];
  const userPlayed = state.fixtures
    .filter((f) => f.played && (f.homeTeamId === state.userTeamId || f.awayTeamId === state.userTeamId))
    .slice(-3);

  const last3Wins = userPlayed.filter((f) => f.result?.winnerId === state.userTeamId).length;
  const hasInjuredStar = userTeam?.squadIds.some((id) => {
    const p = state.players[id];
    return p && p.injury !== null && getPlayerOverall(p) >= 75;
  });
  const hasBigSigning = userTeam?.squadIds.some((id) => (state.players[id]?.contract.salaryCr ?? 0) >= 12);

  let targetCtx: PressQuestionTemplate['context'] = 'GENERAL';
  if (userPlayed.length >= 2 && last3Wins === 0) targetCtx = 'LOSING_STREAK';
  else if (userPlayed.length >= 3 && last3Wins === 3) targetCtx = 'WINNING_STREAK';
  else if (hasInjuredStar && rng.chance(0.55)) targetCtx = 'INJURED_STAR';
  else if (state.clock.day >= 65) targetCtx = 'PLAYOFF_PUSH';
  else if (hasBigSigning && rng.chance(0.35)) targetCtx = 'BIG_SIGNING';

  const candidates = PRESS_CONFERENCE_POOL.filter((q) => q.context === targetCtx);
  return candidates.length > 0 ? rng.pick(candidates) : rng.pick(PRESS_CONFERENCE_POOL);
}
