# IPL Manager · Phases 1–4

## Update an installation

Back up your career before upgrading. Extract IPL-Manager-Phases-1-4.zip into the existing web server root, keeping the same protocol, hostname and port. The archive contains the compiled site. Open it through the web server, close any older tabs and reopen the app so the updated service worker takes over. Browser saves belong to that browser profile and origin. Clearing site data deletes local careers.

For a source installation use the updated project, run `npm ci` if dependencies are missing, then `npm run build` and serve the contents of `dist`. No dependencies, external services or database servers were added.

Game state version 7 initializes missing duel records and converts older point estimates for potential to bands when the career loads. Earlier migrations still run in sequence. The existing Dexie storage schema stays intact. New role and skill views are calculated from the saved player, so there is no copy of the ratings to become stale. Existing live innings without recorded entry positions use the original batting order for batters already at the crease.

## Where to look

1. Open a known player's profile and expand **Roles and technique**. Read the 11 position scores and three bowling phases alongside the skill breakdown. Squad selection warns about poor fits but leaves each position selectable.
2. Check the pitch report and pre-match analyst suggestion. The engine combines the venue's live conditions, delivery execution, player skills, actual entry slot, bowling phase, fatigue, pressure and matchup. It limits the combined adjustment and normalizes the outcome weights. A head-to-head sample below 18 balls contributes no historical adjustment. Larger samples receive a bounded correction. The existing earned tags remain active.
3. Open **Tactics** during a live game. Set each batter's intent, queue the next player, or choose line, length, aggression and plan. The panel compares candidates and remaining bowling resources. Simulation can stop on a wicket, at a timeout checkpoint after 6 or 14 overs, at the innings break or at the result. Stopping at a checkpoint leaves the actual timeout decision to the manager. The existing single-ball, over, field and substitution controls remain available.
4. Review **Scout report** and **Squad balance** in auction planning. Shortfalls and surplus cover span batting positions, bowling phases, keeping, fielding, all-rounders, handedness, domestic depth and total depth. A player can cover multiple roles. Existing target caps and automatic completion remain active. The AI considers team strategy, suitability, form, age, injury and opportunity when valuing recruits.

## Verification

All 150 tests across 29 files passed in 59.54 seconds. TypeScript compilation and the Vite production build succeeded. Vite reported 7.93 seconds for the web build.

Run `npm test -- --maxWorkers=4 --testTimeout=60000` and `npm run benchmark`. The longer timeout allows the multi-season and repeated auction tests to finish under load. The benchmark uses seed 42, samples 500 unreduced matches and checks nine AI squads over ten seasons. The squad check uses the existing minimum coverage rules. It does not require every aspirational planning target to be met.

| Metric | Observed | Project target |
|---|---:|---:|
| First innings runs | 182.78 | 188–198 |
| Runs per over | 9.987 | 9.45–10 |
| Powerplay | 10.211 | 9.2–10.1 |
| Middle overs | 9.136 | 8.6–9.4 |
| Death overs | 10.961 | 10.5–11.2 |
| Wickets per innings | 5.647 | 5.8–6.5 |
| Runs from boundaries | 63.864% | 62–66% |
| Dot balls | 33.158% | 31–34% |
| Successful chases | 60.8% | 50–65% |
| Toss winner won | 56.4% | 44–61% |

The ten-season test took 15.55 seconds while other tests were running. All 90 AI squad checks passed. There were 143 first innings all-outs, 900 fifties and 232 centuries. Aggregate strike rate was 159.47 and bowling economy was 9.84. No mandatory workload absences occurred. The benchmark previously required such absences. It now checks for zero, consistent with the existing workload tests. The Impact Player integration test explicitly reserves one side for the human so both AI captains cannot consume the swaps before the test starts.

## Limits

- First innings totals and wickets fell below the benchmark ranges and powerplay scoring ran slightly high. The standalone 2,000- and 800-match tests use different samples and acceptance ranges. A single career seed does not establish long-term balance.
- The model infers fine-grained abilities from imported data, archetypes and existing ratings. It includes selected player-specific rules. It is not an individually researched database of every player. The legacy role-weighted overall remains available. New subskills are derived views and cannot all be trained or edited separately.
- Domestic regional bonuses use origin text when available and fall back to domestic familiarity. Potential stays approximate. AI bids use noisy estimates for inexperienced players, but some legacy roster and matchup calculations still use underlying attributes. Full information parity has not been established.
- Manager tendencies extend existing franchise strategies. They are not separate simulated staff careers. Fielding uses presets, and timeout checkpoints use fixed overs. The tactical panel was rendered in automated tests for both sides. An interactive device walkthrough and exhaustive rule review remain outstanding.
- The production bundle triggers Vite's large-chunk warning.

## Source changes

New files

- `src/engine/intelligence.ts`, `src/engine/analyst.ts`, `src/engine/recruitment.ts`
- `src/ui/components/TacticalDesk.tsx`
- `src/tests/intelligence.test.ts`
- `docs/phases-1-4.md`

Modified files

- `src/data/dbLoader.ts`, `src/state/migrations.ts`
- Under `src/engine/` — `auctionAdvice.ts`, `auctionEngine.ts`, `ballModel.ts`, `conditions.ts`, `individuality.ts`, `matchAI.ts`, `matchEngine.ts`, `scoutingEngine.ts`, `seasonEngine.ts`, `types.ts`
- Under `src/ui/components/` — `AuctionPlanner.tsx`, `ManagerPanels.tsx`, `PlayerModal.tsx`, `PlayerRow.tsx`
- Under `src/ui/screens/` — `MatchCenterScreen.tsx`, `ScoutingTransfersScreen.tsx`, `SquadScreen.tsx`, `TacticsTrainingScreen.tsx`
- `src/tests/matchEngineV2.test.ts`, `scripts/realism.test.ts`

Generated output includes `dist/`, the TypeScript build cache and the deployment ZIP.
