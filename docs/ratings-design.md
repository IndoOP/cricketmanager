# Cricket Manager — Ratings System Design Audit & Extension Plan

## 1. Current Pipeline

### Base Ratings Derivation
- **Players with real stats** (`battingProfile`/`bowlingProfile` exist): `syncPlayerRatingsFromCareerStats` → `refreshBattingFromStats` / `refreshBowlingFromStats` → `deriveBattingFromProfile` / `deriveBowlingFromProfile` → writes to `baseRatings` (1–99). Bayesian shrinkage vs hard-coded league baselines (`LEAGUE` + `PRIORS` in `battingStats.ts:35–54`, `bowlingStats.ts:38–61`). K values: batting wicket=150, boundary=120, rot=80; bowling wicket=120, economy=120, dot=90, boundary=90.
- **Players without real stats** (generated youth/regens): legacy fallback in `statsRatingEngine.ts:147–250` uses career aggregates (avg, SR, econ) with simple sample-weight `min(1, innings/22)` or `overs/45`.

### Modifier Storage
- `ratingLayers.ts`: `baseRatings` (Record<string,number>) + `mods` (Record<string,number>). `ensureRatingLayers` migrates legacy `trainingDeltas` → `mods` on load. `addModifier` clamps to `[-25, +20]` (hard caps). `recomputeRatings` = `base + mods` clamped 1–99.

### Final Attributes & OVR
- Visible attrs = `base[key] + mods[key]` (ratingLayers.ts:92–96). OVR in `playerUtils.ts:55–76`: role-weighted blend of batting/bowling/fielding/mental. Pure batters: bat 78% + mental 12% + fld 10%. Pure bowlers: bowl 78% + mental 12% + fld 5% + bat 5%. All-rounders: bat 45% + bowl 42% + fld 6% + mental 7%. WK: bat 65% + fld 25% + mental 10%.

### Execution Cadence
| Trigger | Function | Frequency |
|---------|----------|-----------|
| After match | `applyMatchResultToState` → `syncPlayerRatingsFromCareerStats` | Per match |
| Monthly tick | `processMonthlyDevelopment` (XP → +1 attr via `addModifier`) | Day % 30 === 0 |
| Off-season | `processOffSeasonProgression` (age decline via `addModifier -1`) | Season rollover |
| Season end (full recompute) | `syncPlayerRatingsFromCareerStats` for all | `finalizeSeasonAndStartNext` |

---

## 2. Current Grooming Logic

### Declared Stages (types.ts:166–184)
`PROSPECT` → `DEVELOPING` → `BREAKOUT` → `STAR` (or `RELEASED`). `GroomingState` tracks: `seasonsTracked`, `ballsFaced/Bowled`, `matchesPlayed`, phase-specific balls, `clutchBalls`, `potentialRealized`, `growthHistory`, `trainingFocusHistory`, `ceilingReached`, `promotedToStarDay`.

### Implemented Transitions
- **`applyGroomingGrowth`** (seasonEngine.ts:1011–1021): runs post-match; only updates `potentialRealized = OVR/potential`, pushes OVR to `growthHistory`.
- **`offSeasonGrooming`** (seasonEngine.ts:1028–1060): runs once per off-season; promotes by OVR thresholds:
  - PROSPECT → DEVELOPING: OVR ≥ 65 AND seasonsTracked ≥ 1
  - DEVELOPING → BREAKOUT: OVR ≥ 75 AND seasonsTracked ≥ 2
  - BREAKOUT → STAR: OVR ≥ 84
  - Sets `ceilingReached = OVR ≥ potential`

### Missing / Placeholder
- No playing-time gate (bench players stagnate but still promoted by age).
- No exposure quality (opponent rating, pressure moments).
- No mentorship, coaching quality, or personality modifiers.
- No bust/release logic.
- No scouting knowledge range for `potential`.
- `growthHistory` stored but never used for projections.
- `trainingFocusHistory` stored but not fed into growth calc.

---

## 3. Gaps vs Target Spec

| Target Feature | Exists? | File(s) | Change Needed |
|----------------|---------|---------|---------------|
| StatBase from career + live splits by pace/spin & phase | ✅ Partial | battingStats.ts, bowlingStats.ts | Add boundary%, dot%, phase splits, chase context; venue/bowler-quality adjustment |
| League-baseline normalisation (per-season recompute) | ❌ | battingStats.ts, bowlingStats.ts | Replace hard-coded `LEAGUE` with dynamic seasonal baselines from sim's own league |
| Sample-size shrinkage: w = n/(n+k), k=300 bat / 240 bowl | ❌ | battingStats.ts (K_*=150/120/80), bowlingStats.ts (K_*=120/90) | Change K constants to 300/240; unify shrinkage formula |
| Recency weighting: current 1.0, -1 0.7, -2 0.5, older 0.3 | ❌ | statsRatingEngine.ts | Weight career seasons in `syncPlayerRatingsFromCareerStats` |
| Context adjustment: bowling quality faced, venue scoring factor | ❌ | battingStats.ts, bowlingStats.ts | Multiply runs/wickets by opponent bowling OVR & venue `battingFriendly` |
| Training as multiplicative on development gain (not flat add) | ❌ | trainingEngine.ts | Replace XP → +1 attr with `gain = baseGrowthRoom × ageCurve × potFactor × trainingMultiplier × noise` |
| Age curve per attribute (technique late peak, physical early peak) | ❌ | trainingEngine.ts | Add `ageCurve(attr, age)` returning 1.4→1.0→0.6→0.25→≤0 |
| Prospect track: separate growth model until graduation | ❌ | seasonEngine.ts, trainingEngine.ts | New `processProspectGrowth` monthly + offseason; lerp(potentialProj, statRating, w) with k=500 |
| Prospect graduation: smooth handoff (±3 cap) | ❌ | seasonEngine.ts | At stage change, blend old/new rating |
| Scouting knowledge: potential as narrowing range | ❌ | scoutingEngine.ts | `ScoutReport.estimatedPotentialMin/Max` narrow with matches watched |
| Mentorship bonus (+15% from senior same-role player) | ❌ | trainingEngine.ts | Detect mentor in squad, apply in `trainingMultiplier` |
| Playing-time factor in training (+25% for balls faced/bowled) | ❌ | trainingEngine.ts | Use `seasonStats.balls/bowled` in `playingTimeFactor` |
| Per-season caps: attr +5, OVR +4 from training | ❌ | trainingEngine.ts | Track `seasonTrainingGain` per attr, enforce caps |
| Ageing: attribute-specific, personalised (injuryProneness, fitness) | ❌ | trainingEngine.ts | Replace flat decline keys with per-attr curves |
| Config constants exported (no magic numbers) | ❌ | trainingEngine.ts, battingStats.ts | Move all K, caps, weights to exported `RATING_CONFIG`, `TRAINING_CONFIG` |

---

## 4. Risks

### Direct Rating Readers (will see changed values)
| File / Area | What Reads | Impact |
|-------------|------------|--------|
| `playerUtils.getPlayerOverall` | `p.batting`, `p.bowling`, `p.fielding`, `p.mental` | OVR changes propagate to UI, auction, trades, scouting, squad AI |
| `auctionEngine.ts` | `getPlayerOverall` for valuation, bidding | Auction prices shift |
| `tradeEngine.ts` | `getPlayerOverall` for fairness | Trade logic affected |
| `scoutingEngine.ts` | `getPlayerOverall` for trueOvr | Scout accuracy changes |
| UI: `SquadScreen`, `PlayerModal`, `PlayerRow`, `DashboardScreen`, `TacticsTrainingScreen`, `ScoutingTransfersScreen`, `StatsAnalysisScreen`, `PlayerDatabaseEditorModal` | `getPlayerOverall`, individual attrs | Visual display |
| `pressPool.ts` | `getPlayerOverall` for story triggers | Press questions |
| `legacyEngine.ts` | `getPlayerOverall` for awards | Season awards |
| `data/playerGenerator.ts` | `getPlayerOverall` for basePrice | New regen pricing |

### Save Compatibility (migrations.ts)
- `migrateGameState` (v1→v3) builds `baseRatings` from current attrs minus `mods` (or `trainingDeltas`). **Risk**: if we change shrinkage/K constants, old saves will recompute differently on next `syncPlayerRatingsFromCareerStats`. Must version `baseRatings` schema or add migration to recompute with new constants on load.
- New fields in `GroomingState` (`growthProfile`, `mentorId`, `potentialRangeMin/Max`) need safe defaults in migration.

### Tests Affected
- `tests/phase5Polish.test.ts`: checks 10-season OVR drift, ≥3 players ≥85, age-band deltas. Will need threshold updates after rebalance.
- `tests/statsDriven.test.ts`: verifies stat-driven ratings move OVR.
- `tests/phase4Features.test.ts`: scout accuracy vs true OVR.
- `tests/auctionEngine.test.ts`: auction pricing uses OVR.

---

## 5. Proposed Implementation Order (5 Chunks ≤4 Files Each)

### Chunk 1 — Stat-Driven Base Ratings (Prompt B)
**Files**: `src/engine/statsRatingEngine.ts`, `src/engine/battingStats.ts`, `src/engine/bowlingStats.ts`, `src/engine/ratingLayers.ts` (+ additive `types.ts` for config)
- Dynamic league baselines per season (compute from all players' live stats).
- Recency weights (1.0 / 0.7 / 0.5 / 0.3) in `syncPlayerRatingsFromCareerStats`.
- Shrinkage K = 300 (bat) / 240 (bowl) unified in `shrink()`.
- Venue & opponent-quality adjustment in `deriveBattingFromProfile` / `deriveBowlingFromProfile`.
- Mid-season damped tick: recompute baseRatings every 7 matches, clamp ±1 per attr.
- Hard caps: baseRatings 1–99, seasonal stat-driven Δ ≤ ±6.
- **Test**: `src/tests/statRatings.test.ts` (shrinkage, recency, normalisation, clamp, determinism).

### Chunk 2 — Training Multiplier System (Prompt C)
**Files**: `src/engine/trainingEngine.ts`, `src/engine/ratingLayers.ts`, `src/engine/types.ts` (additive), `src/tests/trainingMultiplier.test.ts`
- Replace XP→+1 with multiplicative gain formula.
- `ageCurve(attr, age)` per attribute group.
- `potentialFactor = 1 - (current - base) / (ceiling - base)`.
- `trainingMultiplier = coach × focus × intensity × condition × playingTime`.
- Coach 0.85–1.25, focus 1.0/0.35 (+10% after 8 weeks), intensity 0.7/1.0/1.3, condition 0 if injured/fatigue>60/morale<35, playingTime up to +25%.
- Noise lognormal σ=0.2; 3% breakthrough, 5% plateau events.
- Per-season caps: attr +5, OVR +4; store `seasonTrainingGain` on player.
- Ageing: attribute-specific decline keys + injuryProneness/fitness offset (50% for physical).
- **Test**: multiplier composition, diminishing returns, age curve, injury/fatigue zeroing, caps, determinism.

### Chunk 3 — Prospect Development Track (Prompt D)
**Files**: `src/engine/trainingEngine.ts`, `src/engine/seasonEngine.ts` (grooming parts), `src/engine/ratingLayers.ts`, `src/engine/types.ts` (additive), `src/tests/grooming.test.ts`
- Prospect definition: age ≤23 OR uncapped OR career balls <600 AND stage ≠ STAR.
- Hidden `growthProfile`: EARLY_BLOOMER / STEADY / LATE_BLOOMER / VOLATILE (shifts ageCurve timing).
- Monthly growth: playing time (senior=1.0, bench=0.2), exposure quality (opponent OVR, clutchBalls), coaching+mentorship, training multiplier (reuse Chunk 2), personality.
- Stage thresholds (config): PROSPECT→DEVELOPING (≥6 matches or ≥150 balls + positive growth), DEVELOPING→BREAKOUT (stat OVR +5 over season or top-quartile 8-match stretch), BREAKOUT→STAR (sustained OVR≥starThreshold or potentialRealized≥85), →RELEASED (potentialRealized<40 after 3 seasons with playing time).
- Stats/potential blend: `lerp(projected, statDriven, w)` with `w = n/(n+500)`; graduation handoff ±3 cap.
- Higher variance (1.5×), setback/breakout events → eventBus/inbox.
- Youth intake consistent with model (no battingProfile → pure potential-driven).
- Migration defaults for new `GroomingState` fields.
- **Test**: 200 simulated prospects → ~12% STAR, ~30% regulars, ~35% fringe, ~23% bust; OVR gain +2..+5 (18–22 regular), ≤+1 (no games); final OVR ≤ potential+2.

### Chunk 4 — Balance & Soak Tuning (Prompt E)
**Files**: config objects in `trainingEngine.ts` / `statsRatingEngine.ts` (read-only use of `scripts/_diag-soak.ts`), test thresholds
- Run 5-season soak; print per-season: top-10 OVR, avg contracted OVR, count ≥80/≥85, OVR by age band, yearly Δ by age band.
- Targets: league avg OVR ±1.5 over 10 seasons; ≥3 players ≥85; peak 26–30; yearly Δ bands: 18–21 +2..+5, 22–26 +0..+2, 27–30 -1..+1, 31–33 -1..-3, 34+ -2..-4.
- Adjust config constants only. Before/after table.
- Fix `phase5Polish.test.ts` thresholds only if they contradict targets.

### Chunk 5 — Test Suite & Polish
**Files**: `src/tests/statRatings.test.ts`, `src/tests/trainingMultiplier.test.ts`, `src/tests/grooming.test.ts`, existing tests (no new features)
- Run `npx tsc --noEmit` and all vitest suites.
- Report failures; do not rewrite unrelated tests.

---

## 5-Line Summary
1. Current pipeline: stat-driven baseRatings (Bayesian shrinkage vs hard-coded league priors) + additive `mods` → recomputed final attrs → role-weighted OVR; runs post-match, monthly, off-season.
2. Grooming stages declared but transitions are OVR-threshold only; no playing-time, exposure, mentorship, or bust logic implemented.
3. Major gaps: fixed K too low (no 300/240 shrinkage), no recency/venue/opponent adjustment, training is flat XP not multiplicative growth-room model, no distinct prospect track, no scouting knowledge ranges.
4. Risks: 20+ files read OVR/attrs directly (auction, trade, scouting, UI, press, awards); migration rebuilds baseRatings from current attrs so constant changes shift old saves; phase5Polish thresholds will need updating.
5. Five chunks: (1) stat base ratings + tests, (2) training multiplier + tests, (3) prospect track + tests, (4) config-only balance soak, (5) full test pass — each ≤4 files.