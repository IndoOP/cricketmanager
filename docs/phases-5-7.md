# IPL Manager · Phases 5–7

## Updating

Back up the current save using the existing export option if available. Deploy the contents of IPL-Manager-Phases-5-7.zip to the same web origin and base path as the existing site. Keep index.html at the site root alongside assets and sw.js. For a source install run npm ci and npm run build, then serve dist. Close old tabs and reopen the installed app online to refresh the service worker. Keep browser site data intact. Confirm the club, date and squad before saving. Use the backup with the older build for rollback.

Save format 8 uses the existing IndexedDB store. Older saves migrate on load. Manager history starts in the current season with one appointment and an initial contract through the following season. Player details are initialized as needed. New splits and manager records accumulate from play. Earlier matches lack the required delivery detail for complete reconstruction.

## Playing the update

- Phase 5 adds strike rotation and change of pace training, age-dependent growth curves, domestic youth backgrounds and retired staff candidates. Open Player DNA to set compatible batting or bowling goals. Six coaching units and three qualifying match appearances are required. Bowling appearances require six legal balls in the chosen phase. Injury and absence interrupt practice. Legacy mode keeps its retirement rules.
- Phase 6 connects opportunity, role fit, leadership, mentoring and results to morale, conversations and release requests. Check the dashboard for contracts, job offers and club history, the inbox for press opportunities and the news desk for career events. Squad strength and resources influence objectives. A poor run can trigger a board warning and a recovery window before dismissal.
- Player reports include phase and matchup splits, pressure, chasing, rotation and expected runs. Stats includes squad coverage, development, tactics and cost per contribution. One wicket counts as 20 runs for this comparison. Season totals can include an earlier club. Expected runs use delivery probabilities before fielding and reviews. Small samples can change quickly.
- Phase 7 adjusts the weight of observed performance, phase scoring and extreme wicket probabilities. It reduces save growth by reusing season-end ratings and skipping empty unsigned seasons. The one-season save passed the 3 MB check.

## Verification

TypeScript and the production PWA build passed. The ZIP contains all 51 dist files. Vite warns about the main chunk (2.16 MB minified, 371 KB gzip). No interactive browser smoke test was performed.

Run npx vitest run src/tests --maxWorkers=4 --testTimeout=60000 for the regression suite (156 passed across 30 files, 61.53 s). Run npm run benchmark and npm run benchmark:comparisons for the three additional passing tests. Timings are local with concurrent jobs.

### Career calibration

Seed 42 ran ten seasons in 24.1 s. All 90 AI squad checks passed. Active population moved from 585 to 592, under-23 count from 184 to 100. Season ten mean age was 28.86 and overall 67.67. There were 697 international absences and no workload absences. Youth depth and workload should be monitored across more seeds.

The first 500 full-length fixtures averaged 183.03 first innings runs, below the 188–198 band. The other nine tracked rates met their bands. Calibration flags are diagnostic. The benchmark can pass with a flag.

| Measure | Result |
|---|---|
| Runs per over | 9.717 |
| Powerplay / middle / death | 9.802 / 8.893 / 10.838 |
| Boundary run share / dots | 62.621% / 33.917% |
| Wickets per innings | 5.813 |
| Wickets histogram from zero through ten | 12, 35, 76, 130, 132, 119, 107, 71, 79, 48, 191 |
| Strike rate / economy | 154.80 / 9.57 |
| Fifties / hundreds | 962 / 146 |
| Chase wins / toss winner wins | 60.6% / 53.6% |

### Paired comparisons

Each delivery comparison used 3,000 paired seeds. Values are model expectations. Margins are approximate 95% intervals on differences across seeds, and do not measure real-world accuracy.

| Comparison | First | Second | Difference ± margin |
|---|---:|---:|---:|
| Opening wicket %, opener vs finisher | 4.064 | 4.566 | −0.502 ± 0.004 |
| Spin runs per six draws, powerplay vs middle | 10.842 | 10.387 | 0.454 ± 0.010 |
| Spin wicket %, flat vs turning | 3.350 | 4.791 | −1.441 ± 0.011 |
| Death runs per six draws, specialist vs conventional | 12.411 | 13.802 | −1.391 ± 0.103 |
| Runs per six draws, strong vs weak against spin | 10.921 | 10.488 | 0.433 ± 0.004 |

Across 1,000 equal-budget draft pairs, role-aware squads averaged 0.307 unmet needs vs 0.507 for overall-only squads (reduction 0.200 ± 0.029). Wins were 569 vs 586. This demonstrates a coverage benefit only. Drafts use common estimated prices. Live auctions run separately in the career benchmark. The 2,000 matches averaged 185.01 and 167.58 runs by innings and took 11.99 ms per match including drafting.

## File inventory

Added under src — engine/pathways.ts, engine/director.ts, ui/components/CareerDesk.tsx, tests/pathways.test.ts, tests/director.test.ts. Also added scripts/comparisons.test.ts and docs/phases-5-7.md.

Modified files grouped by directory

- Root — package.json
- scripts — realism.test.ts
- src/engine — types.ts, career.ts, scoutingEngine.ts, trainingEngine.ts, seasonEngine.ts, intelligence.ts, individuality.ts, playerMoveEngine.ts, auctionEngine.ts, tradeEngine.ts, ballModel.ts, matchEngine.ts
- src/state — gameStore.ts, migrations.ts, simWorker.ts
- src/ui — App.tsx
- src/ui/components — ManagerPanels.tsx, TacticalDesk.tsx
- src/ui/screens — DashboardScreen.tsx, StatsAnalysisScreen.tsx, TacticsTrainingScreen.tsx, OffSeasonScreen.tsx, MatchCenterScreen.tsx, SquadScreen.tsx, InboxScreen.tsx
- src/tests — management.test.ts, intelligence.test.ts

Generated outputs include dist, TypeScript build cache and IPL-Manager-Phases-5-7.zip.
