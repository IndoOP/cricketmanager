# Mobile UI Verification Checklist (360px & 390px)

Target viewports: **360x800** (compact Android) and **390x844** (iPhone 14).
Pass criterion: `document.documentElement.scrollWidth <= window.innerWidth` on every screen, no clipped text, primary actions use `.tap` (44px min), tables either stack as cards or sit in `.overflow-x-auto` with visible edge-fade cue.

## Screens to Check
- [ ] **Dashboard** (`DASHBOARD`): Next fixture card, Board confidence 2x2 grid, Injuries & issues, Standings snapshot, Inbox preview.
- [ ] **Squad & XI** (`SQUAD`): Mode toggle, role/sort filters, stacked mobile player cards, bottom sheet player actions.
- [ ] **Tactics / Training** (`TACTICS`, `TRAINING`): Phase tactics, bowling grid / plan, training focuses, medical room.
- [ ] **Match Center** (`MATCH_CENTER`): Scorebug, live ball-by-ball, batting & bowling stacked scorecards (`sm:hidden`), tactics tab.
- [ ] **Auction** (`AUCTION`): Live lot card, bid buttons (`.tap`), purse/overseas counters, mobile lot list.
- [ ] **Scouting & Trades** (`SCOUTING`): Target cards, scout actions, trade builder.
- [ ] **Fixtures & Standings** (`FIXTURES`): Season selector, standings cards/table, fixture cards.
- [ ] **Stats & Analytics** (`STATS`): Season selector, batting/bowling/MVP leaderboards, mobile cards.
- [ ] **Finances & Club** (`FINANCES`, `CLUB`): Financial summary, facility upgrade rows, club records.
- [ ] **Player Modal**: Header wraps cleanly, radar + bars, attributes, grooming report, season-by-season table/cards.
- [ ] **Player Database Editor**: Header actions wrap cleanly, search/filter bar, paginated list, edit drawer, add-player sheet.

## Automated Check
Run against a local preview server (`npx vite preview --port 4173`):
```bash
node scripts/mobile-overflow-check.mjs
```
