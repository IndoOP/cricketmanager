# 🏏 IPL Manager: Cricket Management Sim

A Football Manager-style game where you take charge of one of the 10 IPL franchises and run it end to end: auctions, squad building, scouting, coaching, tactics, ball-by-ball matches, finances, and a multi-season career.

This README is the implementation plan in **8 steps**, ordered so each step produces something playable or testable.

---

## Tech Stack (suggested)

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript | One language for engine + UI, strong typing for a huge data model |
| UI | React + Tailwind | Fast to build dense, table-heavy manager screens |
| State | Zustand or Redux Toolkit | Predictable game state, easy save/load |
| Storage | IndexedDB (Dexie) | Large save files in the browser, no backend needed |
| Engine | Pure TS module, no UI imports | Runs in a Web Worker so season sims never freeze the UI |
| Testing | Vitest | Simulation math must be unit-tested and seedable |
| Optional | Electron / Tauri | Ship as a desktop app later |

**Golden rule:** keep the simulation engine completely separate from the UI. Everything takes a seeded RNG so any match or season can be replayed and debugged.

---

## Step 1: Scope, Architecture & Data Model

**Goal:** Lock down what the game *is* before writing features.

- **Design pillars:** (1) decisions matter, (2) depth over graphics, (3) every system feeds another (form → selection → results → morale → finances).
- **Project structure:**
  ```
  /src
    /engine      match sim, auction AI, training, progression (no UI)
    /data        teams, players, venues, fixtures templates
    /state       game store, save/load, event bus
    /ui          screens and components
    /tests
  ```
- **Core entities:** `Player`, `Team`, `Staff`, `Venue`, `Match`, `Season`, `Contract`, `Auction`, `Scout`, `Board`, `Finance`, `Message`.
- **Game clock:** a day-by-day calendar with scheduled events (auction day, match day, transfer window, training days). Everything hangs off this clock.
- **Event bus:** systems publish events (`MATCH_PLAYED`, `PLAYER_INJURED`, `BID_WON`) and others subscribe. This keeps modules decoupled.

**Deliverable:** repo skeleton, TypeScript interfaces for all entities, seeded RNG utility, game clock.

---

## Step 2: Database: 10 Teams, Players & Attributes

**Goal:** A rich, editable world to play in.

- **10 franchises:** Mumbai Indians, Chennai Super Kings, Royal Challengers Bengaluru, Kolkata Knight Riders, Delhi Capitals, Punjab Kings, Rajasthan Royals, Sunrisers Hyderabad, Gujarat Titans, Lucknow Super Giants. Each has a home venue, budget, fan base, brand value, and board expectations.
- **Players (~250 in the pool + domestic/youth pool of ~1,000+):**
  - **Batting:** technique vs pace, technique vs spin, power hitting, timing, running between wickets, temperament
  - **Bowling:** pace/speed, swing, seam, spin, accuracy, variations, death-over skill
  - **Fielding:** catching, ground fielding, throwing, wicketkeeping
  - **Mental:** composure, big-match temperament, leadership, consistency
  - **Physical:** fitness, stamina, injury proneness
  - **Hidden:** potential, development rate, professionalism
  - **Meta:** role (opener, finisher, all-rounder...), batting hand, bowling style, age, nationality (overseas flag), form, morale
- **Venues:** pitch type (flat, green, turning, slow), dimensions, dew factor, par scores.
- **Legal note:** real team names, logos, and player likenesses are trademarked or licensed. Build the data as a **swappable JSON database** with an in-game editor so you can ship with placeholder or fictional names and let the community import real-name packs.

**Deliverable:** JSON data files, a database loader, an in-game "player profile" and "team overview" screen.

---

## Step 3: Match Simulation Engine (The Heart of the Game)

**Goal:** Believable, tactical, ball-by-ball cricket.

- **Ball outcome model:** for each delivery, compute probabilities from
  `batter skill vs bowler skill + pitch + conditions + match situation + form + fatigue + randomness`
  → outcomes: dot, 1, 2, 3, 4, 6, wide, no-ball, wicket (with dismissal type: bowled, caught, LBW, run-out, stumped).
- **Match situation layer:** powerplay, middle overs, death overs, required run rate, wickets in hand, pressure. A batter under pressure with low composure should get out more often.
- **Format rules:** T20 (20 overs, 6-over powerplay, fielding restrictions, 4-over bowler cap, Impact Player substitution, DRS, strategic timeouts, super over).
- **Conditions:** toss decision, dew in the second innings, pitch wear, weather and rain with DLS.
- **AI captain:** auto-picks bowlers, field settings, and batting-order changes if the user delegates.
- **Match modes for the user:**
  - *Quick sim* (instant result and scorecard)
  - *Key moments* (pause at wickets, over breaks, and timeouts for decisions)
  - *Full ball-by-ball* with live commentary text
- **Outputs:** scorecard, wagon wheel data, partnerships, bowling figures, match report, player ratings, man of the match.

**Validation:** simulate 10,000 matches with seeded RNG and compare the averages (first-innings score ~170-180, strike rates, economy rates) with real IPL stats. Tune until the distributions match.

**Deliverable:** a headless engine you can run from the console plus a basic scorecard screen.

---

## Step 4: Squad Management, Tactics & Coaching

**Goal:** Give the manager meaningful levers *between* matches.

- **Squad rules:** 25-player max, 8 overseas max, playing XI of 11 (max 4 overseas) plus Impact Player.
- **Team selection:** batting order, bowling plans, designated captain and vice-captain, wicketkeeper; auto-pick assistant for lazy managers.
- **Tactics:**
  - Batting approach per phase (aggressive, balanced, anchor)
  - Powerplay strategy, bowler allocation by phase, field presets
  - Matchup instructions (e.g., "use spinner against left-handers")
  - Opposition analysis: strengths, weaknesses, likely XI
- **Coaching and training:**
  - Weekly training plans per player: focus skill (e.g., yorkers, spin play), intensity, rest
  - Coaching staff (head coach, batting, bowling, fielding, fitness, analyst) whose ratings boost development
  - Progression engine: age curve + training + match experience + potential → attribute changes each month
- **Condition systems:** fitness, fatigue, form, morale, injuries (type, severity, recovery time), travel and workload.
- **Player relationships:** playing-time promises, happiness, dressing-room cohesion, captain influence.

**Deliverable:** squad screen, tactics board, training scheduler, injury/medical room.

---

## Step 5: The Auction System

**Goal:** The signature IPL experience: mega auction, mini auction, retentions, and strategy.

- **Pre-auction:**
  - Retention window (limited retentions with escalating price slabs)
  - Right-to-Match (RTM) cards
  - Purse limits, shortlist and target list, set-wise player ordering
- **Live auction:**
  - Sets (marquee, batters, all-rounders, bowlers, uncapped...)
  - Auctioneer loop: opening price → incremental bids → sold/unsold → accelerated rounds
  - Real-time bidding UI with a timer and a "Bid / Pass" button
- **AI franchises (the hard part):** each has a **strategy profile** (e.g., "buy stars", "balanced squad", "value hunter") and decides bids via:
  `player value (skill, age, role need, overseas slot) vs remaining purse vs squad gaps vs price momentum`
  with some irrationality and bidding-war emotion so prices feel organic.
- **Constraints enforced:** purse, minimum squad size, overseas cap, role balance warnings.
- **Post-auction:** squad report card, AI grade, and board feedback.

**Deliverable:** a full auction that runs start to finish with 9 AI teams plus the user.

---

## Step 6: Scouting, Transfers & Talent Pipeline

**Goal:** Reward managers who find talent early.

- **Scouting network:** hire scouts (by region, skill, and experience). Assign them to tournaments (Ranji, SMAT, U19, overseas leagues). Scouts return **fuzzy reports**: attribute *ranges* that narrow as scouting time increases; scout quality changes accuracy.
- **Player knowledge:** unseen players show "?" or wide ranges, creating real risk in auctions.
- **Talent generation:** every season generates new youngsters (U19, state teams) with hidden potential; regens replace retiring players, so the game lasts decades.
- **Trades:** player swaps and cash trades between franchises in the trade window; AI evaluates "fair value".
- **Contracts:** length, salary, release clauses; renegotiation, release, and extension.
- **Replacement players:** injury cover signings mid-season.
- **Other leagues (optional later):** loan or sign overseas players from simulated leagues.

**Deliverable:** scouting hub, shortlist, transfer/trade screen, contract negotiation.

---

## Step 7: Season Loop, Finances, Board & World Simulation

**Goal:** Make the whole thing feel like a living league.

- **Season structure:**
  - Fixture generator (14 league matches per team, home/away balance, travel)
  - Points table with NRR tiebreaks
  - Playoffs: Qualifier 1, Eliminator, Qualifier 2, Final
  - Calendar: auction → pre-season camp → league → playoffs → off-season → retirements and progression
- **Finances:** revenue (sponsors, ticket sales, central rights, merchandise, prize money) vs expenses (salaries, staff, facilities, travel). Salary cap compliance enforced.
- **Facilities:** upgrade training grounds, academy, medical center, and stadium (long-term investment).
- **Board and fans:** objectives (make playoffs, win the title, develop youth), confidence meter, and the sack risk. Fan mood and brand value change with results.
- **Inbox and news:** transfer rumors, injury updates, press conferences (answers influence morale), media narratives, awards (Orange Cap, Purple Cap, MVP).
- **Career mode:** job offers from other franchises, achievements, history, hall of fame, records tracking.
- **AI teams** run the same systems (training, auction, selection) so the world evolves without you.

**Deliverable:** a complete multi-season loop you can play from Day 1 through to the next auction.

---

## Step 8: UI/UX, Persistence, Balancing & Release

**Goal:** Polish it into something people want to play for 100 hours.

- **UI:** dashboard, inbox, squad, tactics, training, scouting, finances, fixtures, league table, stats, and a match-day view. Dense but readable tables with sortable columns, filters, tooltips, and attribute colour-coding. Dark/light themes, keyboard shortcuts.
- **Save/load:** versioned save files (with migrations), autosave each day, multiple slots, export/import.
- **Performance:** run season-sim and AI processing in Web Workers; lazy-load history; paginate large tables.
- **Balancing:** run automated "AI vs AI" 50-season simulations to check for runaway dominance, broken economies, unrealistic stat inflation, or inflation in auction prices.
- **Testing:** unit tests (sim math, auction rules), integration tests (full season), and snapshot tests on seeded matches.
- **Quality of life:** difficulty levels, tutorial, assistant manager auto-delegation (so players can skip parts they don't enjoy), and a database editor/mod support.
- **Release roadmap:**
  1. **MVP:** one team, league matches, quick sim, simple auction
  2. **Alpha:** tactics, training, scouting, finances
  3. **Beta:** full auction with AI strategies, board, news, key-moments mode
  4. **1.0:** polish, tutorial, balancing, save migrations
  5. **Post-launch:** other T20 leagues, international teams, women's league, multiplayer or online leagues

---

## Suggested Build Order Summary

| Step | Focus | Playable milestone |
|---|---|---|
| 1 | Architecture and data model | Skeleton compiles |
| 2 | Teams and players database | Browse squads |
| 3 | Match engine | Simulate a match |
| 4 | Squad, tactics, training | Manage your XI |
| 5 | Auction | Build a team from scratch |
| 6 | Scouting and transfers | Find hidden gems |
| 7 | Season loop and finances | Play a full season |
| 8 | UI, saves, balance | Ship it |

> **Tip:** Build **Step 3 first in isolation** (right after Step 1-2). If the match sim isn't fun and believable, nothing else will save the game.
