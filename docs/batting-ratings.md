# Batting position update

## Installation

For a source installation, extract the changed-files ZIP into the root of the project containing package.json, preserving the directory tree. Merge any local edits before replacing files. Run npm run build and deploy dist. For a web installation, deploy the complete web ZIP to the same site and path. Reopen the game online to refresh the offline cache. No database reset or save migration is needed. Saved XIs remain as selected. Use Auto Pick to recalculate the XI and order, or move players manually.

## Files

- src/data/battingPositions.json supplies historical batting-position evidence. Rows contain total appearances, the combined opening score, then scores for slots 3 through 11. These are inputs to the calculation.
- src/engine/intelligence.ts calculates final comfort scores with role, attributes, retraining and tail-end adjustments.
- src/data/dbLoader.ts selects and orders automatic XIs with comfort, ability and form.
- src/engine/club.ts counts opening coverage in squad and auction planning.
- src/ui/components/PlayerModal.tsx shows the basis of the scores under Roles and technique.
- src/engine/battingStats.ts limits serialized matchup multipliers to six decimal places to keep season saves smaller.
- public/cricsheet.txt credits the data.
- src/tests/positions.test.ts covers both examples, automatic selection and the whole roster.
- scripts/comparisons.test.ts uses a fictional control batter so a real opener's history cannot leak into the comparison finisher.

## Reading the CSV

Batting-Ratings.csv is a snapshot of 728 player entries in a new Legacy game with seed 123, including the current roster, generated players and legends. It is for review. The game does not import it. The separate batting ability column is the game's existing batting rating. Columns 1 through 11 measure suitability on a 0–100 scale. Player development, custom ratings and form can affect scores or selection in individual saves.

## Evidence and limitations

The dataset uses 1,243 IPL, 3,697 men's T20I and 670 Big Bash fixtures provided by [Cricsheet](https://cricsheet.org/) under [ODC-By](https://opendatacommons.org/licenses/by/1-0/). See public/cricsheet.txt for the source archives. Super overs are excluded. Batting order is inferred from first appearance as striker or non-striker. Nos. 1 and 2 share a score. Players who did not bat are excluded. Name matching uses roster names, initials and aliases. Some identities may be ambiguous.

The 383 matched entries use at least four appearances. The other 345 use role and attribute estimates, including generated youth. This is a game estimate rather than an official ranking. The model gives IPL innings a weight of 1 and the other competitions 0.55. The most recent three calendar years of each player's observed career get double weight. Relative frequency contributes most of the historical score, with a small sample-adjusted scoring-rate adjustment. History receives increasing weight up to 92% as appearances accumulate. The model allows lower-order players to bat comfortably at the tail without increasing their ability to score runs. Existing raw batting, bowling and fielding attributes are preserved.
