# IPL realism check

Run `npm run benchmark`. The test starts a normal Mumbai save with seed 42 and simulates ten seasons through the regular season engine, including playoffs and auctions. It measures the first 500 decided matches without shortened overs or revised targets. Standings and player archives still include all fixtures. A FLAG indicates an observation outside the printed band. A short XI, missing season rollover or insufficient sample fails the test. Compare the same seed before and after each change.

## Reference

Download and extract [Cricsheet IPL JSON](https://cricsheet.org/downloads/ipl_json.zip), then run `node scripts/ipl.mjs path/to/extracted-folder`. The figures below cover 208 matches with a winner, a 20-over chase allocation and no special result method. Attribution goes to [Cricsheet](https://cricsheet.org/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). These are calculations from deliveries.

| Metric | 2024 (70) | 2025 (68) | 2026 (70) | Test band |
|---|---:|---:|---:|---:|
| First innings |190.06|192.35|196.36|188–198|
| Runs per over |9.56|9.70|9.89|9.45–10|
| Boundary runs % |62.54|63.67|65.16|62–66|
| Dots % |32.87|32.16|32.65|31–34|
| Powerplay economy |9.28|9.56|10.00|9.2–10.1|
| Middle economy |8.73|8.99|9.22|8.6–9.4|
| Death economy |11.05|10.87|10.61|10.5–11.2|
| Wickets per innings |6.20|6.02|6.00|5.8–6.5|
| Toss winner wins % |44.29|60.29|52.86|44–61|
| Chasing wins % |51.43|51.47|64.29|50–65|

Bands are rounded seasonal extremes with a small allowance for variation. They are design tolerances. Rates use aggregate legal deliveries. Boundary share counts fours and sixes off the bat divided by team runs. Dots include scoreless wickets. Phase economy excludes byes and leg byes for overs 1–6, 7–15 and 16–20. Super-over deliveries are excluded. The match winner includes tie-breaks.

Age 25–30 and OVR 65–77 are internal guardrails for contracted active squads, sampled after the first match of each season. OVR is game-specific. AI composition is checked at the same time. The original run is in baseline.txt.

## Manager guide

- Open Auction during mini retention to negotiate expiring contracts. An offer covers one to three years. A different term increases the price. Unsigned players return to auction. Mega retention uses the existing salary slabs.
- Squad lists international windows and rehabilitation choices. International duty is a synthetic national calendar. Bowling rest starts at 42 balls in five days where cover is available. Death reserves influence the captain's over selection. Legal bowling limits take priority.
- Match Centre shows the pitch and toss, the likely opposing XI and a slot editor for the applicable team sheet. Check impact substitutes in Squad.
- Dashboard → Club desk contains fan mood, news, searchable-by-name via the player selector career records and archived tables. Existing saves accumulate new records going forward.
- Domestic T20 rounds simulate individual contributions each week for available uncapped players outside the active IPL XI. Reputation influences AI bids. There is no separate domestic league table.
