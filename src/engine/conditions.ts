// Match conditions: the pitch, weather, dew and rain for one match, and how they evolve ball by ball.
// Pure TypeScript — no UI imports. Every random draw goes through the seeded RNG.
//
// Design notes
// ------------
// * A venue has a *typical* strip (`baseline`). Each match gets its own strip (`pitch`) = baseline + jitter,
//   because real groundsmen never produce the same surface twice.
// * The live multipliers (paceMove, spinMove, batEase) are CENTRED on the venue's own average
//   (`ref`), so a venue's long-run character (its parScore, paceAssist, spinAssist...) is preserved.
//   What changes ball to ball is the deviation: new-ball swing fading, turn growing with wear,
//   dew arriving in the chase, and this match's strip being greener/slower than usual.
// * The manager only ever sees a noisy `PitchReport`, never the hidden truth.

import {
  DewProfile,
  MatchConditions,
  PitchProfile,
  PitchReport,
  RainEvent,
  Venue,
  VenueClimate,
  WeatherConditions,
} from './types';
import { SeededRNG } from './rng';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/** Nominal length of a full T20 innings used for the wear timeline. */
const NOMINAL_OVERS = 20;

/** Tuning hook: global strength of dew effects (1 = default). */
export const DEW_SCALE = { v: 0.5 };

export function defaultClimate(venue: Venue): VenueClimate {
  if (venue.climate) return venue.climate;
  const dew = venue.dewFactor ?? 0.35;
  return { humidity: 0.3 + dew * 0.5, heat: 0.6, cloud: 0.3, rainRisk: 0.35 };
}

/** The venue's typical strip, derived from its data-file attributes. */
export function derivePitchProfile(venue: Venue): PitchProfile {
  const base: Record<Venue['pitchType'], Omit<PitchProfile, 'baseWear'>> = {
    FLAT: { hardness: 0.72, grass: 0.15, dryness: 0.45, pace: 0.78, evenness: 0.85, wearRate: 0.8 },
    GREEN: { hardness: 0.7, grass: 0.7, dryness: 0.3, pace: 0.62, evenness: 0.7, wearRate: 0.9 },
    TURNING: { hardness: 0.45, grass: 0.1, dryness: 0.85, pace: 0.38, evenness: 0.55, wearRate: 1.3 },
    SLOW: { hardness: 0.4, grass: 0.25, dryness: 0.65, pace: 0.28, evenness: 0.5, wearRate: 1.15 },
    BALANCED: { hardness: 0.6, grass: 0.38, dryness: 0.5, pace: 0.58, evenness: 0.72, wearRate: 1.0 },
  };
  const b = base[venue.pitchType] ?? base.BALANCED;
  const pa = venue.paceAssist ?? 1;
  const sa = venue.spinAssist ?? 1;
  const bf = venue.battingFriendly ?? 1;
  return {
    hardness: clamp01(b.hardness + (pa - 1) * 0.8),
    grass: clamp01(b.grass + (pa - 1) * 1.2),
    dryness: clamp01(b.dryness + (sa - 1) * 1.4),
    pace: clamp01(b.pace + (bf - 1.04) * 1.2),
    evenness: b.evenness,
    wearRate: b.wearRate,
    baseWear: 0.06,
  };
}

// ---------------------------------------------------------------------------
// Time evolution
// ---------------------------------------------------------------------------

interface RawState {
  swing: number;
  seam: number;
  bounce: number;
  turn: number;
  pace: number;
  wear: number;
  dew: number;
}

function rawState(
  p: PitchProfile,
  w: WeatherConditions,
  dew: DewProfile,
  inningsNum: number,
  over: number
): RawState {
  const inSecond = inningsNum >= 2;
  const matchOver = (inSecond ? NOMINAL_OVERS : 0) + over;
  const wear = clamp01(p.baseWear + p.wearRate * 0.0075 * matchOver);
  const swingBase = 0.28 * p.grass + 0.32 * w.humidity + 0.4 * w.cloudCover;
  const swing = swingBase * Math.exp(-over / 4.5) * (inSecond ? 0.92 : 1);
  const dewLevel = inSecond && dew.intensity > 0 ? dew.intensity * smooth((over - dew.onsetOver + 2) / 5) : 0;
  const seam = p.grass * (1 - 0.55 * wear) * (0.55 + 0.45 * Math.exp(-over / 8));
  const bounce = p.hardness * (1 - 0.45 * wear);
  const grip = 1 - 0.6 * dewLevel;
  const turn = p.dryness * (0.4 + 1.2 * wear) * grip * (1 + 0.02 * Math.min(over, 14));
  const pace = p.pace * (1 - 0.3 * wear);
  return { swing, seam, bounce, turn, pace, wear, dew: dewLevel };
}

/** Average of the raw model over a standard two-innings timeline, without dew. */
function referenceState(p: PitchProfile, w: WeatherConditions): MatchConditions['ref'] {
  let swing = 0, seam = 0, bounce = 0, turn = 0, pace = 0, n = 0;
  const noDew: DewProfile = { intensity: 0, onsetOver: 99 };
  for (const inn of [1, 2]) {
    for (let o = 0; o < NOMINAL_OVERS; o++) {
      const r = rawState(p, w, noDew, inn, o);
      swing += r.swing; seam += r.seam; bounce += r.bounce; turn += r.turn; pace += r.pace; n++;
    }
  }
  return { swing: swing / n, seam: seam / n, bounce: bounce / n, turn: turn / n, pace: pace / n };
}

export interface LiveConditions {
  swing: number;    // 0-~0.6 new-ball movement right now
  seam: number;
  bounce: number;
  turn: number;     // effective turn (already reduced by wet-ball grip)
  wear: number;     // 0-1
  dew: number;      // 0-1
  heatStress: number; // 0-1
  /** Multiplier on pace-bowler dismissal chance relative to this venue's average. */
  paceMove: number;
  /** Multiplier on spin-bowler dismissal chance relative to this venue's average. */
  spinMove: number;
  /** Multiplier on boundary hitting (true bounce, quick outfield, wet-ball skid). */
  batEase: number;
  /** Multiplier on a bowler's chance of executing a yorker / hitting the length (wet ball hurts). */
  execMult: number;
  /** Multiplier on wides and full tosses. */
  looseMult: number;
  /** Multiplier on dropped catches (wet ball, slippery grass). */
  dropMult: number;
  /** Probability multiplier on LBW/bowled (low, uneven bounce keeps the ball under the bat). */
  keepingLow: number;
}

export function liveConditions(c: MatchConditions, inningsNum: number, over: number): LiveConditions {
  const r = rawState(c.pitch, c.weather, c.dew, inningsNum, over);
  const paceMove = clamp(
    Math.exp(0.9 * (r.swing - c.ref.swing) + 0.7 * (r.seam - c.ref.seam) + 0.35 * (r.bounce - c.ref.bounce)),
    0.8,
    1.42
  );
  const spinMove = clamp(Math.exp(0.85 * (r.turn - c.ref.turn)), 0.65, 1.5);
  const batEase = clamp(
    Math.exp(0.5 * (r.pace - c.ref.pace) + 0.3 * (r.bounce - c.ref.bounce) + 0.12 * (c.pitch.evenness - c.baseline.evenness)) *
      (1 + 0.15 * r.dew * DEW_SCALE.v),
    0.84,
    1.22
  );
  const heatStress = clamp01(((c.weather.temperatureC - 31) / 10) * (0.6 + 0.6 * c.weather.humidity));
  return {
    swing: r.swing,
    seam: r.seam,
    bounce: r.bounce,
    turn: r.turn,
    wear: r.wear,
    dew: r.dew,
    heatStress,
    paceMove,
    spinMove,
    batEase,
    execMult: 1 - 0.22 * r.dew * DEW_SCALE.v,
    looseMult: 1 + 0.45 * r.dew * DEW_SCALE.v + 0.1 * r.swing,
    dropMult: 1 + 0.5 * r.dew * DEW_SCALE.v + 0.1 * c.weather.humidity,
    keepingLow: 1 + 0.5 * (1 - c.pitch.evenness) * (0.5 + r.wear),
  };
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

export interface GenerateConditionsOptions {
  preparation?:'Neutral'|'Flat'|'Dry'|'Green'
  /** How many matches have already been played at this venue this season (strip wear carries over). */
  venueMatchesPlayed?: number;
  /** League games may be washed out; playoffs always get a result. */
  allowAbandon?: boolean;
}

export function generateConditions(venue: Venue, rng: SeededRNG, opts: GenerateConditionsOptions = {}): MatchConditions {
  const { venueMatchesPlayed = 0, allowAbandon = true } = opts;
  const climate = defaultClimate(venue);
  const baseline = derivePitchProfile(venue);
  const j = (sd: number): number => rng.normal(0, sd);

  const pitch: PitchProfile = {
    hardness: clamp01(baseline.hardness + j(0.09)),
    grass: clamp01(baseline.grass + j(0.1)),
    dryness: clamp01(baseline.dryness + j(0.09)),
    pace: clamp01(baseline.pace + j(0.09)),
    evenness: clamp01(baseline.evenness + j(0.07)),
    wearRate: clamp(baseline.wearRate * (1 + j(0.1)), 0.6, 1.6),
    baseWear: clamp01(0.04 + 0.03 * Math.min(venueMatchesPlayed, 7) + j(0.02)),
  };

  if(opts.preparation==='Green')pitch.grass=clamp01(pitch.grass+.23)
  if(opts.preparation==='Dry'){pitch.dryness=clamp01(pitch.dryness+.23);pitch.wearRate=Math.min(1.6,pitch.wearRate+.18)}
  if(opts.preparation==='Flat'){pitch.evenness=clamp01(pitch.evenness+.18);pitch.pace=clamp01(pitch.pace+.11)}
  const weather: WeatherConditions = {
    temperatureC: Math.round(24 + climate.heat * 16 + j(1.8)),
    humidity: clamp01(climate.humidity + j(0.08)),
    cloudCover: clamp01(climate.cloud + j(0.18)),
  };

  const dewChance = clamp01((venue.dewFactor ?? 0.35) * (0.65 + 0.7 * weather.humidity));
  const dew: DewProfile = rng.chance(dewChance)
    ? { intensity: clamp(0.4 + rng.next() * 0.6, 0.4, 1), onsetOver: rng.int(1, 8) }
    : { intensity: 0, onsetOver: 99 };

  const rain = planRain(climate, weather, allowAbandon, rng);

  // The two ref passes use the venue's typical weather (climate), not today's, so cloudy days really do swing.
  const typicalWeather: WeatherConditions = {
    temperatureC: 24 + climate.heat * 16,
    humidity: climate.humidity,
    cloudCover: climate.cloud,
  };
  const ref = referenceState(baseline, typicalWeather);

  const report = buildReport(venue, baseline, pitch, weather, dew, dewChance, rain, rng);

  return { pitch, baseline, weather, dew, rain, report, ref, venueMatchesPlayed };
}

function planRain(climate: VenueClimate, weather: WeatherConditions, allowAbandon: boolean, rng: SeededRNG): RainEvent | null {
  const p = climate.rainRisk * 0.14 * (0.55 + weather.cloudCover);
  if (!rng.chance(p)) return null;

  const kinds: RainEvent['kind'][] = ['PRE_MATCH', 'FIRST_INNINGS', 'INNINGS_BREAK', 'SECOND_INNINGS', 'WASHOUT'];
  const kind = rng.weightedPick(kinds, [26, 14, 18, 30, allowAbandon ? 12 : 0]);
  if (kind === 'WASHOUT') return { kind, atOver: 0, oversLost: 20 };

  const rawLost = rng.weightedPick([2, 3, 4, 5, 6, 8, 10, 12, 15], [18, 18, 16, 12, 10, 9, 7, 6, 4]);
  if (kind === 'PRE_MATCH' || kind === 'INNINGS_BREAK') {
    return { kind, atOver: 0, oversLost: Math.min(rawLost, 15) };
  }
  const atOver = kind === 'FIRST_INNINGS' ? rng.int(3, 15) : rng.int(2, 14);
  // Always leave at least two more overs and never cut an innings below 5.
  const maxLost = Math.max(1, NOMINAL_OVERS - Math.max(5, atOver + 2));
  return { kind, atOver, oversLost: Math.min(rawLost, maxLost) };
}

// ---------------------------------------------------------------------------
// The curator's report (noisy, human-readable)
// ---------------------------------------------------------------------------

function pct(v: number): number {
  return Math.round(clamp01(v) * 100);
}

function band(v: number, words: [string, string, string, string]): string {
  return v < 0.3 ? words[0] : v < 0.5 ? words[1] : v < 0.7 ? words[2] : words[3];
}

function buildReport(
  venue: Venue,
  baseline: PitchProfile,
  pitch: PitchProfile,
  weather: WeatherConditions,
  dew: DewProfile,
  dewChance: number,
  rain: RainEvent | null,
  rng: SeededRNG
): PitchReport {
  // The curator sees the real strip but also leans on history, and is never exactly right.
  const seen = (truth: number, hist: number): number => clamp01(0.55 * truth + 0.45 * hist + rng.normal(0, 0.05));

  const grass = seen(pitch.grass, baseline.grass);
  const hardness = seen(pitch.hardness, baseline.hardness);
  const dry = seen(pitch.dryness, baseline.dryness);
  const paceTrue = seen(pitch.pace, baseline.pace);
  const even = seen(pitch.evenness, baseline.evenness);

  const swingBase = 0.28 * pitch.grass + 0.32 * weather.humidity + 0.4 * weather.cloudCover;
  const paceRating = pct(0.5 * hardness + 0.5 * grass);
  const swingRating = pct(swingBase * 1.45 + rng.normal(0, 0.04));
  const spinRating = pct(dry * (0.75 + 0.35 * pitch.wearRate * 0.5));
  const bounceRating = pct(hardness);
  const battingRating = pct(0.5 + (paceTrue - 0.55) * 0.9 + (even - 0.7) * 0.5 + (venue.battingFriendly - 1.04) * 0.9);

  const dewSeen = clamp01(dewChance * 0.7 + (dew.intensity > 0 ? 0.25 * dew.intensity : 0) + rng.normal(0, 0.05));
  const dewExpectation: PitchReport['dewExpectation'] = dewSeen < 0.28 ? 'NONE' : dewSeen < 0.55 ? 'LIGHT' : 'HEAVY';

  const rainChance = pct(
    defaultClimate(venue).rainRisk * 0.22 * (0.6 + weather.cloudCover) + (rain ? 0.28 : 0) + rng.normal(0, 0.03)
  );

  const expectedPar = Math.round((venue.parScore + 28 * (pitch.pace - baseline.pace) - 14 * (pitch.wearRate - baseline.wearRate)) / 5) * 5;

  // Toss advice from the *reported* numbers, as a manager would read it.
  const chaseEdge =
    (dewExpectation === 'HEAVY' ? 0.55 : dewExpectation === 'LIGHT' ? 0.25 : 0) +
    0.45 * (swingRating / 100 - 0.35) -
    0.7 * (spinRating / 100 - 0.45) * 0.8 -
    0.25 * (dry - 0.5);
  const tossAdvice: PitchReport['tossAdvice'] = chaseEdge > 0.2 ? 'BOWL_FIRST' : chaseEdge < -0.15 ? 'BAT_FIRST' : 'NO_EDGE';

  const surface = band(hardness, ['Soft, tired', 'Slightly tacky', 'Firm', 'Rock-hard']);
  const cover = grass > 0.55 ? 'with a healthy covering of grass' : grass > 0.3 ? 'with a light grass covering' : 'shaved down to bare, dry earth';
  const behaviour =
    battingRating >= 68 ? 'Expect runs on a true surface.' : battingRating <= 38 ? 'A low-scoring contest is likely.' : 'Should offer something for everyone.';
  const type = grass>.61?'Green seamer':dry>.68?'Dry turner':even<.52?'Two-paced':hardness>.76?'High bounce':paceTrue<.43?'Slow':even>.78?'Flat':'Balanced'
  const headline = `${type} - ${surface} surface ${cover}. ${behaviour}`;

  const temp = `${weather.temperatureC}°C`;
  const sky = weather.cloudCover > 0.6 ? 'overcast' : weather.cloudCover > 0.3 ? 'partly cloudy' : 'clear skies';
  const humid = weather.humidity > 0.62 ? 'humid' : weather.humidity < 0.35 ? 'dry air' : 'moderate humidity';
  const weatherText = `${temp}, ${sky}, ${humid}`;

  const notes: string[] = [];
  if (swingRating >= 55) notes.push('Overcast and moist: the new ball should move for the first few overs.');
  if (spinRating >= 62) notes.push('Dry, abrasive strip — turn will increase as the match goes on.');
  if (paceRating >= 65 && bounceRating >= 60) notes.push('Hard, bouncy pitch: quicks will enjoy the carry through to the keeper.');
  if (battingRating <= 40 && paceTrue < 0.45) notes.push('Slow and low — hitting through the line will be difficult.');
  if (dewExpectation === 'HEAVY') notes.push('Heavy dew expected in the second innings: spinners will struggle to grip a wet ball.');
  else if (dewExpectation === 'LIGHT') notes.push('Some dew possible later in the evening.');
  if (weather.temperatureC >= 37) notes.push('Scorching heat will sap bowlers and fielders over a long evening.');
  if (rainChance >= 25) notes.push(`Weather watch: ${rainChance}% chance of interruptions.`);

  return {
    headline,
    pace: paceRating,
    swing: swingRating,
    spin: spinRating,
    batting: battingRating,
    bounce: bounceRating,
    dewExpectation,
    weatherText,
    rainChance,
    expectedPar,
    tossAdvice,
    notes,
  };
}

// ---------------------------------------------------------------------------
// Toss decision
// ---------------------------------------------------------------------------

export interface TossFactors {
  /** Team strength helpers, 0-100: how good the captain thinks his attack / lineup is. */
  bowlingStrength: number;
  battingStrength: number;
  captainLeadership: number;
}

/**
 * AI captain's toss decision. Reads the *reported* conditions (never the hidden truth), adds team strengths
 * and a little judgement noise that shrinks with leadership. Real IPL captains choose to field roughly 60-65% of the time.
 */
export function decideTossAI(
  cond: MatchConditions,
  venue: Venue,
  f: TossFactors,
  rng: SeededRNG
): { decision: 'BAT' | 'BOWL'; note: string } {
  const r = cond.report;
  const dewScore = r.dewExpectation === 'HEAVY' ? 1 : r.dewExpectation === 'LIGHT' ? 0.5 : 0;
  // Positive chaseScore = field first. High-scoring grounds favour chasing; a strong attack favours bowling first.
  let chaseScore =
    -0.2 + // base lean; dew, early movement and a hard-hitting ground push towards fielding
    0.9 * dewScore +
    0.9 * (r.swing / 100 - 0.4) -
    1.0 * (r.spin / 100 - 0.45) +
    0.25 * ((venue.parScore - 180) / 20) +
    0.4 * ((f.bowlingStrength - f.battingStrength) / 100);
  chaseScore += rng.normal(0, 0.45 - 0.003 * (f.captainLeadership - 50));
  const decision: 'BAT' | 'BOWL' = chaseScore > 0 ? 'BOWL' : 'BAT';

  const why: string[] = [];
  if (dewScore >= 1) why.push('dew expected');
  if (r.swing >= 55) why.push('early movement');
  if (r.spin >= 62) why.push('a turning surface that will deteriorate');
  if (r.batting >= 68) why.push('a good batting pitch');
  const note =
    decision === 'BOWL'
      ? `Chose to field${why.length ? ` — ${why.join(', ')}` : ''}.`
      : `Chose to bat${why.length ? ` — ${why.join(', ')}` : ''}.`;
  return { decision, note };
}
