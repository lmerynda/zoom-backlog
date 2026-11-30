# Stress test: a two-year program, 12 teams, 2026-11-29

`scripts/seed-program.mjs` seeds "Atlas", an imaginary two-year replatforming run by 12 teams, through the server's
HTTP API (the groomer's path): one product per team, 41 transcripts and notes, 144 groom changes, 671 open roadmap
items and epics (eight quarterly epics per team from Q1 2027 to Q4 2028, 4 to 7 items each), week and month goals,
finished and dropped work, blockers inside each team, and ungroomed steering notes on half the teams. Every item and
goal quotes the transcript line it rests on. Seeding takes about 0.6 s; the data is 456 KB.

## Measured (headless Chromium on the GPU, 1440×900 unless noted)
- Cold load to a settled portfolio: 1.1 s; a 390×844 phone: 0.8 s.
- Frames while wheeling into a team and diving into it: median and 95th percentile 16.7 ms (60 fps), worst 16.8 ms.
- Search "payout" over 671 items: 10 results, about 0.2 s from typing.
- A groomer change to lit cards on screen: 0.34 to 0.38 s.
- No console or page errors.

## Found and fixed
- **Escape pressed faster than the flights stalled part way** (stopped at a team's Later column). Each press decided
  "one level up" from wherever the camera was mid-flight. A press during a step up now steps on from that step's
  target. Browser check: Escape every 120 ms from an item reaches the portfolio.
- **Three of twelve team cards read "Atlas…"**: a name that does not fit one line at the smallest title size was cut,
  and teams sharing a prefix lost everything that told them apart. Such a name now takes two lines and the goal one.
- **A team's Later column, which holds the two-year roadmap, was blank boxes at the product's fit**: more than five
  cards were packed two-wide at base-card size, too small to open. A column of six to fifteen cards now widens into
  two or three lanes of row cards, filled row by row in rank order (Q2 2027, Q3 2027 / Q4 2027, Q1 2028 / …).
- **Column names were too small to draw at the product's fit** (about 6 px, under the legibility floor, so Done's
  band showed nothing): the column bands' type is sized to their 45-unit band, and Done's band is as tall as the rest.

## Decided by the owner: roadmap quarters
- **Two years flattened into "Later"** (horizons were this week, this month and later; seven quarters shared one
  bucket and the quarter lived only in epic titles). The owner chose quarters: a horizon may now be a calendar quarter
  (`2027-Q3`), drawn as a column between This month and Later, and the seed puts each quarterly epic in its quarter.
  A product with more than six columns wraps them into rows read like text, so Payments (week, month, seven quarters,
  Later, Done) reads as a two-row roadmap at the product's fit; at 1920 x 1080 every column name and epic draws.

## Not fixed: limits of the model, for the owner to decide
- **Teams cannot depend on each other.** A blocker must be in the same product, so "Payments waits on Identity's token
  exchange" can only be written in a summary. Either products grouped into a program with links across them, or
  teams as a level inside one product.
- **Done only grows.** A two-year program finishes hundreds of items; past fifteen, Done packs them as base cards in
  its slim column, unreadable at the product's fit. Done could show the latest few and count the rest.
- **The portfolio has no program level.** Twelve teams are twelve peer cards; nothing groups them as one program.
