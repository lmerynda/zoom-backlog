# Zoom Backlog: design

## Goal
One place per product where meeting transcripts and notes pile up, and a Claude Code groomer on this PC keeps
distilling them into a crisp backlog with a clear plan for the next week and the next month. The backlog is read by
zooming, as in zoom-in-architecture: portfolio, then product, then horizon, then epic, then item, then the transcript lines
the item came from.

## Decisions (the user, 2026-11-28)
- The groomer is Claude Code on this PC (a skill, run on the subscription), not the Claude API from the app.
- The groomer edits the backlog directly. Every change is logged with its source, and any change can be undone in one click.
- Material comes in by paste or upload in the app.
- It runs on this PC behind Tailscale Serve, for one user. No accounts.
- An item keeps its own horizon (2026-11-29, after the UX council). An epic is drawn in every horizon where it has
  open items, named with how many of its items sit there, and each item moves on its own.
- A roadmap is planned in calendar quarters (2026-11-29, after the 12-team stress test): a horizon may be a quarter
  (`2027-Q3`, read "Q3 2027") between This month and Later, so a two-year program keeps its shape instead of
  flattening into Later. Quarters are absolute, not rolling: an item planned for Q3 2027 stays there as time passes,
  and a quarter that has ended with open work in it says "Past" until the groomer moves that work. A quarter has no
  plan of its own; its epics say what it is for. Later is what is wanted but not scheduled.

## Data shape
State is a fold over an append-only log of changes, one log per product. The log is the only thing written; items,
goals and the change history are all read from it. A change without a log entry cannot exist, and undo is a new entry.

```ts
type Quarter = `${number}-Q${1 | 2 | 3 | 4}`      // a roadmap quarter, '2027-Q3'
type Horizon = 'week' | 'month' | Quarter | 'later' // where open work sits, in that time order
type Status  = 'open' | 'done' | 'dropped'          // done/dropped leave the horizons but stay readable

interface Product { id: ProductId; name: string; vision: string }   // vision: one or two sentences

interface Source {                                   // immutable once added
  id: SourceId; productId: ProductId
  kind: 'transcript' | 'notes' | 'document'
  title: string; occurredOn: string                 // ISO date of the meeting or document
  addedAt: string; lines: string[]                  // normalized plain text, cited by 1-based line numbers
}

interface Evidence { sourceId: SourceId; from: number; to: number; quote: string }  // quote must match lines from..to

interface Item {
  id: ItemId; productId: ProductId
  parentId: ItemId | null                           // an epic's children point at it; epics have parentId null
  kind: 'epic' | 'item'
  title: string; summary: string                    // summary: what done looks like, two or three sentences
  horizon: Horizon; status: Status; rank: number    // rank orders siblings within a horizon
  blockedBy: ItemRef[]                              // what it waits on: an id in this product, or another
                                                    // product's item as "<productId>/<itemId>" (core/deps.ts)
  evidence: Evidence[]
}

interface HorizonPlan {                             // "clear vision for 1 week and 1 month ahead"
  horizon: 'week' | 'month'
  goal: string                                      // the crisp statement shown on the horizon card
  from: string; to: string                          // the window the goal covers (ISO dates)
  evidence: Evidence[]
}

type Op =                                            // discriminated union; each carries what undo needs
  | { op: 'product.update'; before: Partial<Product>; after: Partial<Product> }
  | { op: 'source.add'; source: Source }
  | { op: 'item.create'; item: Item }
  | { op: 'item.update'; id: ItemId; before: Partial<Item>; after: Partial<Item> }
  | { op: 'plan.set'; before: HorizonPlan | null; after: HorizonPlan }
  | { op: 'source.groomed'; sourceIds: SourceId[] }    // the groomer has read these

interface Change {                                   // one line of the product's log
  seq: number; at: string
  actor: 'groomer' | 'user'
  runId: string | null                               // groups one groom pass's changes
  reason: string                                     // why, in one sentence, shown in the change log
  ops: Op[]                                          // applied together or not at all
  undoes: number | null                              // seq of the change this one reverses
}
```

Undo of change N appends a change whose ops are N's inverses (before/after swapped; `item.create` inverts to an update
to status `dropped`, since items are never deleted). Undoing the same change twice is refused, so undo is idempotent.
A source is never removed by undo: material stays; only what was distilled from it moves.

## Rejected shape: tables plus a change table
SQLite tables for items and plans, with a separate `changes` table holding before/after snapshots for undo. Two
records of the same fact (the row and its last change) must be kept in step by every writer, and a direct edit that
skips the change table breaks undo silently. The log-only shape makes that state unrepresentable. At the expected size
(hundreds of changes per product), folding the log on start is instant; a snapshot can come later if it is ever slow.

## One writer
The server is the only process that writes the logs. The app and the groomer both go through its HTTP API, so edits
from the page and from a groom pass cannot interleave inside a file. The API validates every change at the boundary:
ids exist (a blockedBy naming another product's item names one that exists there, and no cycle of blockers runs
through any products), evidence quotes match their source lines (as zoom-in-architecture's `check` does for `file:line`), horizons
and statuses are known values, and `before` matches current state (so a groomer working from stale state is refused
and re-reads instead of overwriting the user's edit). Each product's changes are written one after another; a change that
sets a blockedBy also waits for every earlier one in any product (`server/store.ts` linksWrite), so two links written at
once to two products can never close a cycle that each, checked alone, could not see.

## Storage
The folder `BACKLOG_DATA` names, outside the repo (transcripts are private and never go to GitHub; the server does
not start without it):
`products.json` (each product's id, name, vision and slot: a whole number from 0 to 255, its place in the portfolio in
reading order, unique; the server refuses to start on a file without them and names the product), and per product
`<id>/log.jsonl` (one Change per line, appended with fsync). A new product takes the slot after the highest; a move
(`POST /api/products/:id/slot`) rewrites `products.json` and says `{"products":true}` on the event stream.
A product needs both a name and a vision (Astra 6.3 review 2, rank 18, decided): the vision is what its face shows
until it has a plan for the week, and what a groom pass weighs new material against, so a product without one would
show a blank and groom blind. New product marks both "required", says why above them, and checks them before Create
in plain words ("Give the product a name.", "Say in a sentence what the product is for."); the server refuses in the
same words.

## The groomer
A Claude Code skill (`.claude/skills/groom-backlog/SKILL.md`) plus a CLI (`scripts/backlog.mjs`) that talks to the server:
`state <product>`, `sources <product> --ungroomed`, `apply <product> <change.json>`, and `find <words>` (items in every
product with the ref another product's blockedBy names them by). A pass reads new material and the
current backlog, then writes one change per decision (create, reword, merge, move between horizons, set the week and
month goals), each with evidence and a reason, and finally marks the sources groomed. Triggering it on a schedule is
standing automation and waits for the user's go.

## Zoom levels
A plan whose last day (`to`) is before today (the browser's date) has ended and says so wherever it is shown: its
column's band reads "Plan ended 6 Dec: Start passkeys first.", its product's face says "Ended 6 Dec" at the right of its
foot (where new material is otherwise counted), each in the names' bright ink (`staleColor`: saffron is kept for what
blocks, and the words say why), and Details shows a "Plan ended 6 Dec" chip before its window. Week plans that ended
on one day in two or more products are said once, by the brief ("This week plans in 12 products ended 6 Dec"): those
faces, and phone Plan's product rows, keep the old goal in the stale ink and drop their own "Ended 6 Dec"
(`sharedEnds`; Astra 6.3 review 2, rank 20). On its last
day it is still current. It stays until the groomer sets the next plan (Astra 6.3 review, flaw 10).

1. Portfolio: one card per product, with its own symbol in its accent (`symbols.ts`: the nth product created takes
   symbol n mod 16 and accent n mod 7, so neither changes on a move or a rename), its week goal, its This week items
   waiting on open work ("2 blocked", saffron), and, quietly in lilac, how much material is not yet groomed
   ("1 new source") or that its week plan has ended. Its face is the portfolio's own representation, not a small copy of
   the product (Astra 6.3 review 3, proposal A, flaw 5): no lifetime progress bar and no outline (its band and frame come
   in as it opens), and under its name and goal at most two **status lines** (render.ts productStatus), its phrases by
   priority: what is blocked (saffron), what the best move frees ("Design slotting frees 3") or lets start here, by name where the line holds it
   ("Pilot webhooks would become ready", else "1 would become ready": a forecast, never a start that has happened; mint, after a hollow ring: a release that waits on one thing; a named
   phrase takes a line of its own rather than shrink to a count beside "2 blocked"), new material or an ended plan, then how much is
   done (dim). Each phrase takes its longest form that fits the line it lands on, else the next line, else is left out, so
   no two phrases ever share a place (13 products at 1440 drew "2 blocked" across "1 new source" on 129 x 81 px cards).
   The best move (brief.ts moves, the headline's) is drawn into the geography (`zoom/atlas.ts`, rank 5): a dashed mint
   route along the grid's gutters from its product to each product it frees work in, under the faces and never across
   one, while the portfolio is the view. Each product keeps its **slot** (`products.json`): slot s sits in
   column s mod c, row s / c, where c, the number of columns, comes from the map's width alone (as many as keep a card
   readable, up to four; on a wide desktop up to six while each card stays 180 px across, so six at 1440, five at 1280,
   three at 200%, two on a phone: Astra 6.3 review 4, flaw 10, where four columns of 13 products drew 129 px cards in the
   middle 560 px of 1440). Product names on the map drop a first word every product shares ("Atlas Identity" reads
   "Identity" when all are "Atlas ...": zoom/atlas.ts sharedPrefix); the brief, Details and search keep the full name.
   The column count never comes from how many products there are, so a
   new product takes the next free slot and nothing else moves. A slot freed by a move stays a hole. Move product (in
   a product's Details) swaps two products or moves one to a free slot, with Undo; the groomer's CLI has `move`.
   On a desktop the brief is the head of the map, not a panel: the **brief band** (`ui/briefband.ts`) runs across the
   top of the portfolio, its headline and Follow the dependency on its left, its rows on its right, and the portfolio's
   fit leaves its room, so no product lies under it; it steps aside when the view goes into a product. Details then lists
   the products. At 200% the band is one statement, the headline and Follow the dependency, so the opening map's
   consequence marks come with the recommendation they belong to (Astra 6.3 review 4, flaw 9); its rows stay in
   Details. On a phone and at 200%, with nothing selected, Details holds the **weekly brief** (`src/brief.ts`, `ui/brief.ts`) in place of a directory,
   derived only from the backlogs, every count read from the one dependency graph (Astra 6.3 review 2, flaw 10). A
   commitment (a **near-term commitment**) is an open This week or This month item. Its headline, under "Frees the most
   near-term work" (never "Best move today": the ranking knows release, not value or urgency; Astra 6.3 review 4, flaw
   4), is the **move** that lets the most commitments start at once: an open item waiting on nothing open, the
   commitments it alone holds, and every commitment waiting on it through any number of links, with each population
   stated as What opens up? states it ("Finish "Design slotting" in Atlas Warehouse Ops. Three of four near-term
   commitments would become ready, in three products. Four later roadmap items are also affected."). Under it, quietly,
   its **basis**: what it is ranked by and, by name, the move's own item and each of its commitments whose plan's window
   ended (Astra 6.3 review 5, flaw 5: "which two?"): "Ranked by the near-term work it frees, not by value or urgency.
   Timing needs confirmation: Design slotting itself, Automate pick lists and Harden cycle counts for APAC sit in plans
   that ended 6 Dec." The forecast it leads to marks the same items "Timing needs confirmation · plan ended 6 Dec". A 200% window's
   band, whose height is the map's, says it in one line ("Timing needs confirmation for three of these: plans that ended 6
   Dec.") and leaves the names to that forecast. Moves rank by how many can start at once, then how many of those are This week, then how many wait in
   all. "Follow the dependency →" goes to that item on the map. Below it come at most six rows: the week's **risk**,
   whole and never a remainder after the moves ("11
   This week items are blocked, in six products, and 17 This month items. They trace back to 18 items that wait on nothing
   open."; the 11 is what the products' "N blocked" add up to), an aggregate that opens its population, never one of
   its items (review 3, flaw 11; `src/ui/population.ts`): every commitment it counts by team, where most is blocked This
   week first, each with its horizon and what it waits on and one click from its card (on a desktop the band's row opens
   it in the inspector beside the map, never over it, with Back to the products; in Details it opens in place under the
   row); then up to two more moves, each going to its card ('"Harden tokens" in Atlas Design System: one of five
   near-term commitments would become ready.'), one line per horizon of ended plans ("The This week plans in 12 products
   ended 6 Dec, and each needs a new one."), the groomer's changes since the
   last visit, and material not yet groomed. Every one of those last three is an aggregate too and opens its population
   the same way, never a representative of it (review 4, flaw 8): every ended plan by horizon with its goal, each
   going to its horizon; the groomer's changes from the visit it names ("since your last visit (14 Dec, 08:41)"), a
   group per product with its count and time range, each group opening to every change it counts, newest first, each
   going to the card it changed (review 5, flaw 7);
   every source not yet groomed, each opening in the reader. A visit ends 30 minutes after its last page load (localStorage `zb.visit`). On an
   ordinary day, with nothing blocked and every plan current, it says "Nothing needs your attention today". The
   products' list (Inside) is folded under it as "Products · 12" (with the sample shown, "Products · 12, and the
   sample": it is never counted as one of yours). On a phone the sheet's grip says the brief's first
   figure in its own words: "Portfolio · 11 blocked this week", else "4 blocked this month", "12 plans ended" or "All
   clear".
2. Product: its roadmap as a timeline, time running left to right and never wrapping (`src/zoom/timeline.ts`; Astra 6.3
   report, flaw 3). This week and This month are the Now group: the rolling plans, their cards 240 units wide, the
   widest on the map, and their goals in their bands. Then the quarter axis: every quarter from the next one (or the
   first scheduled, where that is earlier) to the last that holds open work, in time order, its cards 190 units wide;
   a quarter with nothing in it between two that have work stays on the axis as a narrow labelled gap (its band
   "Q1 2027", its body "Nothing planned"), so the distance in time reads as distance on the map, and a year starts
   with a marker over its first quarter: over the axis a strip (`AXIS_STRIP`) holds a rule with a tick at every quarter
   and the year at each year's first, and a rule in the gutter after This month is the Now group's boundary (read by
   width, "Now" stands over This week in the same strip; `drawTimeline`). Later, wanted but not scheduled, and Done, the history, are a shelf under the
   axis, apart from it: Done's band counts what it holds by kind ("3 items and 1 epic finished", while the product
   says "3 of 51 items done": it counts items, not epics). Done is a history layer (Astra 6.3 proposal B), folded by
   default: one card's width, its band's line its count, its body the names of what was finished, newest first, as many as it holds and "and N more", no cards. Going into it
   (a double-click, Enter) or Unfold the history in its Details lays its finished cards out on the shelf in place and the
   view goes to it; Fold the history folds it again. It stays unfolded for the visit. Anything that asks for a finished
   card unfolds its product's Done first: a search pick (search reads every Done unfolded), a link, Back, a notice's Show,
   a quote's Open on map, and your own Mark done, so the card is seen arriving; a groomer's does not. On a desktop the product's band states the product over its timeline (`leadBand`, Astra 6.3 review 2 proposal B):
   its name and tally, its vision, then its week and month plans side by side, each its horizon, its window or "Plan
   ended 6 Dec" and its goal whole on up to two lines; the Now columns then do not say their goals again. Once a wheel
   step takes its name's line past the map's top, the band folds to a compact line at the top of the part that shows
   (`compactLead`, Astra 6.3 review 4 acceptance test 4): its name, tally and vision at fixed screen sizes, then its
   week and month plans where the part that shows holds them whole, painted only to them, its rule under them; the Now
   columns say their own goals only where the band does not, so no step shows a vacant band. A band's
   progress rule is never over 4 px thick at any zoom, and the axis's years and "Now" sit between the product's band and
   the axis rule, smaller where that strip is short, never across the rule. The Now group stacks as a block at the
   timeline's left, This week over This month, with a boundary before the axis, and the axis runs in one row to its
   right with the shelf hung under it, or, where one row would draw its cards under 140 px across (1440 Atlas Payments'
   nine quarters drew 79 px cards), in two rows in time order, each under its own strip of years and ticks; the product's card is shaped to that timeline once it is gone into (the
   `inside` build: the portfolio keeps its 240 x 150 cards). On a map read by width (a phone, 200%) every column is in
   one row in time order, the shelf in the row under it, so a swipe pages through time. Every column stacks its cards
   22 units apart at one size across the whole product, so a fourth or fifth card never shrinks a column; more than
   five widen it into lanes (two up to ten, three up to fifteen), more than fifteen are packed as base cards, and the
   desktop shelf lays up to four side by side so it reads across. A card is as tall as its name (up to four lines,
   five on a desktop), its bar and its foot need, never cut: on a desktop at the size the product's landing draws them
   (its names' 11 or 12 px floor where 23 units is smaller there), and a word wider than its line breaks where the
   line ends with a hyphen ("Reconci-" over "liation"), never cut with "…"; only a word of twelve letters or more
   (`BREAK_LETTERS`): a shorter one is never broken, its name stepping down a size to hold it whole (Astra 6.3 review 3,
   flaw 12: "everyw-here"). Each column is as tall as its own cards (an empty one a card's room). A
   column's band is 80 of its units: its name at 26, its goal at 22. A column landed on a short map that is no phone
   (200%) draws its band at most 120 px deep, its cards right under it: a column of one epic drew a 202 px band round a
   24 px name, then 117 px of nothing over the epic (Astra 6.3 review 5, flaw 8). Every column opens by its cards' width on screen,
   80..105 px of row card. Chosen over a strict single row on the desktop too (at 1440 with the dock the product never
   opened: about 0.39 px a unit, names near 8 px) and over a Now row stacked over the quarters (the month goal hidden
   at 9 px names); the block opens at about 0.45 px a unit, names near 10 px, at least the old wrapped rows' size,
   with the axis in one line. The portfolio's products stay closed faces until one fills half the view. A neighbour
   product the map's side cuts to a sliver (under 35% of its width and 280 px on the map) stays a closed face at
   rest, its name pinned in the part that shows, a sign at that edge, never its band and columns cut to fragments
   (Astra 6.3 review 5, rank 13: Payments' landing drew 142 px of Identity, a 136 px band round its name alone). The
   folded band (`compactLead`) says the week and month plans side by side under the vision where the band's part on
   the map holds them, so a wheel step in from the landing never leaves a broad empty band (flaw 8). The product's
   sources are in the details panel.
3. Horizon: its epics and loose items in rank order.
4. Epic: its items, filling its body (only a lone item keeps to a base card's size). Gone into, an epic whose open items
   also sit in other horizons shows the whole epic (Astra 6.3 review 3, rank 9): beside or under its cards, in its body's
   spare room, the rest of it grouped by horizon in time order under that horizon's icon and name ("This month · 1"), each
   item its name and what holds it up or its quotes, a click going to it on its own card (render.ts drawElsewhere). An
   epic read by width keeps that list's room under its items in its own card (layout.ts epicCard, elsewhereHeight), so
   the horizon stacked under it never lands on the list (Astra 6.3 review 6: 390 Later over "Build currency
   conversion"); any other epic's list runs below its card down to the next card or band. Where
   the body has no room for it at 15 px (a phone, 200%), its band names it under its count, a line a horizon ("This month
   · Document passkeys", a click to that horizon's card of it; `elsewhereInBand`), so no commitment of the epic is only a
   number at its landing (Astra 6.3 review 5, flaw 9). A closed epic whose name has stopped
   growing at the type scale lists its items under its summary, and a closed item says its summary: a card changes what
   it shows before its words grow; `blockedBy` drawn as edges, as at
   every depth: at most 2 px wide on screen, 3 for the selection's, and where a link leaves the map it ends at the
   edge in a chip naming the card at its far end ("blocks: Retry sends with backoff", "waits on: …"); a chip slides along
   that edge out from under the map buttons, the minimap, an open item's words and other chips (`chipSpot`). A card's "+1 link" stub is set clear of its name's whole box (on the foot row too) before it
   may sit beside a short last line of the name. An item keeps its own horizon (the owner,
   2026-11-29): an epic is drawn in its own horizon always (card `i:<product>:<epicId>`) and again in every other horizon
   where it has open items (card `i:<product>:<epicId>@<horizon>`, titled "Sync you can trust · 1 of 3": one of its three
   items sits here). Each card holds only the items in its horizon. One epic, one identity (Astra 6.3 review 4, flaw 5
   and proposal B): every card of it says first what of it is in its own column, then where its other open items are
   (`spreadFoot`): its home leads with the whole epic's tally ("0 of 4 done · This month 1 · This week 3"), a continuation
   says only its share ("This week 3 · This month 1"), so a shortened foot keeps the column's own count, never another
   column's. The horizon this card is in is drawn bright, the others muted and underlined, each a click or tap to that
   horizon's card of the epic (`pickSpread`); it never says "3 elsewhere" or "epic in This week". Every card of it draws
   the same bar, a mark an item (one run a kind where marks would be under two bar-heights long): finished in the done
   mint, open ones in time order, those in this card's column filled, the rest hollow. At the product's and a column's
   zoom a trajectory joins the epic's cards drawn on the map in time order, in its home's colour, as a row of beads
   (`zoom/beads.ts`), never a line: a line with an arrow says one card waits on another. It runs out of one card's side
   along the gutter past its column and into the next (straight down where they stack in one column, outside the columns'
   edge past a column's band, never over its words or cards). Hovering or selecting any card of the epic brightens its
   whole trajectory. Epic tracks on one continuous time axis (Astra 6.3 review 3, rank 3)
   were prototyped from the program's real backlogs and not built: (A) a row per epic, its cards aligned in the time
   columns, one track through them; (B) one axis to scale, each epic one bar from its first horizon to its last. In those
   backlogs an epic lies in one horizon, two at most and then adjacent, so A is a staircase of one-cell rows (nine
   columns, eight rows, eight cells filled; on a phone the later epics fall off its right edge) and B gives This week and
   This month, the horizons acted on, 4 of 82 weeks' width, their names colliding. The grid with this trajectory says the
   same in a third of the room.
5. Item: past 400 px on screen (0.7 of a narrower map, so a phone and a 200% window get there below the zoom
   ceiling; fully open at 500 px or 0.8 of the map, `itemOpenAt`) an item opens: its name, what blocks it, its summary,
   and its evidence quotes as cards with a lilac rule, set in the serif (the quote, its source and line). Its text is
   drawn at the size that fits the most of it (`faceScale`), up to 1.45 times a card's base size and never wider than leaves a face 460
   units: everything with quotes at 13 px or more, else one row of quotes at that size (a phone's short face drops the
   summary and the quotes' heading before a whole quote, so at 390 a quote reads at 14.5 px and its citation at 13),
   else everything smaller, else the line counting the quotes. Where everything fits with room over, the room is
   spread under the name, the summary and each quote, and past that the face is centred, so a 1440 or 1920 face is
   not half empty (council round three). The
   open face is laid out in the part of the card on screen. Each quote card is as tall as its quote's lines, stacked,
   or two abreast where that fits more; quotes fill the face before a line counts the rest. A quote card is drawn only with its
   words: where they would be under their floor, a line says how many quotes are in the details panel, and a card
   whose open name would be under 9 px (a neighbour cut by the map's edge) keeps its closed face. A click or tap on a quote card opens the
   reader at its lines (`Renderer.pickQuote`); the pointer over one is a hand.
6. Source: the transcript with the cited lines highlighted, reached from any evidence quote.

## The decision trail (Astra 6.3, idea II)
Every commitment can be traced to the conversation that made it, and every cited sentence to what it shaped. It is read
from data the app already holds (`src/trail.ts`, pure): an item's evidence, the sources' dates and kinds, and the log.
- **Why this exists**, in Details right under the summary (before Mark done): how the item entered the plan, as one line
  of time (`src/ui/trail.ts decisionTrail`, `src/trail.ts momentsOf`; Astra 6.3 review 4, proposal E). Each passage
  said is a stop with its date, its meeting (a title ending in the meeting's own date drops it: "Roadmap offsite"), its
  line, the words in a serif in the quote's colour and who said them where a transcript line opens with a speaker ("Dev:
  …"; notes and documents name none); each change the log recorded is a row with its date, who made it, what it did
  (created, moved, marked, renamed) and the reason, labelled "Groomer's reasoning" (yours "Your note"); the last row says
  where the item is now. A meeting comes before a change on the same day; an undo is read as the strike on the step it
  undid, not a row of its own. Three voices are never blurred (review 2, proposal E and barrier 7): under a quote that
  names its quarter outright, **Said** for that quarter; under one whose horizon is read out of relative words,
  **Interpreted** as This week, from “this sprint”, in a dashed tag; the log's rows are **Recorded**. Where the trail
  names more than one period, one plain account heads it (`timingOf`): "The timing changed" when each later word stands
  and the log recorded the latest, read on as one sentence ("The timing changed from Q1 2027 at Roadmap offsite (20 Nov)
  to This week at Sprint planning (30 Nov). Recorded for This week. The groomer's explanation refers to Q1 2027."), where the recorded reason itself names an older
  period saying so; "The evidence and the log differ. Said for …, then for …" when the log recorded other than the latest words; "Now in …",
  "Now done" where the item has moved on since. Where they agree, nothing is said. What opens up? marks an
  interpretation under its item's quote the same way. A week or month column's Details shows its plan's quotes as a
  trail. **One date rule** (review 3, flaw 10; `src/core/horizon.ts` `today`, `localDay`): a meeting's date is a
  calendar date and is shown as written; a timed event (a change's `at`, an upload's default date) is a moment, dated
  and timed in the reader's own time zone everywhere, so a change is dated once, in its one row, the same day everywhere.
- **The item's page** (W on a selected or open item, W again or Escape to close; Read as a page in "Why this exists"
  on any screen; `src/ui/itempage.ts`, Astra 6.3 review 4, proposal E, flaw 11): the deepest level as the most
  comfortable place to read. One page over the map and the inspector together, in the first-plan story's design: where
  the item sits (product / epic / horizon), its name in the serif with its standing (Waiting on N in the blocker's
  saffron, else its horizon or Done), what done looks like at a reading measure of about 68 characters, then "How it
  entered the plan", the same trail Details shows at reading size. Beside it on a desktop, between the lede and the
  trail on a phone and at 200%: Needs, Releases and Epic as links (each goes to that card on the map), then What opens
  up?, Show on map and Follow blockers (after the trail where it reads in one column). Every human quotation is on
  screen once: the map card and Details lie under the page. A quote opens the reader over it (Escape closes the reader
  first, then the page); a live change draws it again in place, its scroll kept; another card, a pane, a route or
  history puts it away. It replaces Why's former scroll-and-mark in Details, and review 2's overlay that laid a third
  copy of the quotes over the card (rank 5, flaw 7) stays gone: the page covers the card it explains, it lies over no
  other.
- **Referenced by**, in the reader: each line a card cites carries a mark with how many; selecting the line (the mark,
  or a click on its words) shows every item and goal it supports, each with **Open on map**, and lights them on the
  map. Opened from a quote, the reader selects the cited line and opens it where the quote was on screen (inside the
  text's area, as near as the text scrolls), the conversation fading in round it (not with reduced motion). Open on map
  closes the reader and goes to the card, what the line shaped kept lit. Closing the reader otherwise puts the light out.
  The references are today's while the reader stays open (Astra 6.3 review 4, flaw 3): a live rename, move or undo,
  from the groomer or another client, renews each line's mark and the picked line's references in place, a renamed or
  moved one glowing once; the words as said, the line picked and the text's scroll never change.
- **The meeting footprint** (rank 18), in a product's Material: pointing at a source, or focus on its row, lights every
  item and goal citing it on the map; its Footprint button (with how many) keeps it lit, a pill over the map naming it
  ("Sprint planning, 30 Nov: 4 items and 2 goals cite it · Clear"). Escape, Clear or the button again puts it out. Lit
  cards and what holds them keep their strength and the rest dims, as round a selection; each lit card is ringed in
  the quote's colour where it is drawn, or the card holding it at this zoom (`render.ts setLit`). Finished work among
  them is accounted for (Astra 6.3 review 2, rank 14): the pill adds "· 4 in Done", and while Done is folded,
  and so draws none of them, the Done shelf is lit in their place. A transcript line's references count the same way.
- **A citation's address**: while the reader shows a citation the address carries it after the place,
  `?in=i:harbor:sync-queue#cite=harbor/s1/5-5`; opening that link restores the product and item and opens the reader at that
  line, selected. Copy link, under a selected line, copies it. Closing the reader takes it out of the address.

## Dependencies (Astra 6.3, proposal D, ranks 7 and 8)
An item's `blockedBy` names what it waits on: an item of its product by id, or another product's item as
`<productId>/<itemId>` (a **cross-product link**). One graph over every product (`src/core/deps.ts`) answers who waits on
whom both ways. It is built once per backlog (`Backlog.deps`), and every view asks it one question, `standing(product,
item)`: what the item names, the open items it waits on and the open items it holds, in any product (Astra 6.3 review 2,
rank 1: phone Plan counted only its own product and said "waits on 1" where the map said 2). A card's lock and
"blocked by N", the portfolio's "2 blocked", Plan's rows and pages, search's preview, Details, Compare, the brief, the
pass summary and Rewind all read it; `test/agree.test.ts` fails on any `.blockedBy` read outside `src/core`.
- **Follow blockers** (Details' button on an item in a chain, B on a selected item, the brief's "Follow the dependency →";
  `src/ui/follow.ts`): the route through the item is the first open items to unblock (the open items it waits on, through
  any number of links, that wait on nothing open; itself when it waits on nothing) and every open item waiting on them,
  in order upstream first. Everything else recedes under a veil (about a fifth of its strength) with the route's cards
  cut out of it; the camera fits the route's cards in the map's part the panel leaves clear (a card at most 320 px wide,
  so none opens into its face); a line in the blocker colour runs through large numbered stops on each card's left edge
  (a stop selects its item, the route staying; stops sharing a card too small for them are one, "1 · 4 · 5"), the first
  item's filled and its card ringed; where the route spans places too far apart for its items to read at once
  (This week and This month), the stops sit on the cards holding them. On a map narrower than 700 px beside Details (200%) the panel takes Details' place
  and the whole map is the route's; on a phone it is the sheet under the map. The panel says FIRST
  UNBLOCK THIS and the item, its latest quote (one click opens the reader at its line), how each stop stands ("Waiting
  on Design slotting", "Start here") and "2 downstream commitments affected". Within a product a link to another
  product's item is not followed but named under Other teams ("Pilot token exchange waits on Atlas Payments: Document
  ledger ↗", a click travels there), and **What opens up across teams →** opens What opens up? on the item: across
  products a route is never numbered stops on product cards ("1 · 4 · 5 · 6", Astra 6.3 review 2, rank 12), and the
  brief's "Follow the dependency →" for a chain that crosses teams opens it too. Escape, B again or Exit route restores
  the view it was opened over (place and selection).
  A live change reads the route again where it is: the camera stays, and Mark done of its first item moves FIRST UNBLOCK
  THIS on to the next. Reduced motion: nothing draws in.
- **A cross-product link on the map** (`src/ui/crossmarks.ts`): never an arrow across the portfolio. On a card drawn as
  itself 170 px wide or more, a named destination sits on its foot at the right: "waits on Atlas Payments: Document
  ledger ↗" (or "blocks …"; the product alone where the item's name does not fit, "+1" for more), a click going there.
  It hides while a route or a trail is laid out.
- **The disappearing lock** (`src/ui/unlock.ts`): when a blocker is marked done (by you, the groomer or any client), a
  line in the blocker colour traces forward from it to each open item that waited on it; the lock on one with no other
  open prerequisite opens and lifts away, one still waiting on other open work keeps its lock (a small shake), and a
  quiet line at the map's top says what became actionable ("Automate pick lists is ready now.", "… still waits on …")
  for seven seconds, with Show. Reduced motion: no trace and no lock, only the line. A completion you make here says its
  release in its own Undo notice instead, under what was done and beside Undo and Show, for at least seven seconds: one
  result surface, never a second notice that can lie over the first (Astra 6.3 review 5, rank 1, barrier 1: at 200% the
  line covered Details' Undo). The map then only traces and opens the locks.
- **What opens up?** (Astra 6.3 review 2, big idea I and proposal D, rank 4; `src/core/opens.ts`, `src/ui/opens.ts`):
  before acting, what finishing an item releases at once and what stays blocked, and why. Details gives an item that
  open work waits on one line under its summary ("If it is finished, three would become ready · 8 downstream"; once done "Done: three ready now"; one that waits
  itself "Still waiting on two prerequisites; then one would become ready"), What opens
  up? →); O on a selected item does the same. The map recedes under a veil and never moves; the items concerned stand
  out of it as one composition, each a card with its team's mark and name, its own name and horizon: what the item still
  waits on above it (all of it required), the item with the sentence that justified it (one click opens the reader at
  its line), then by tier what waits on it, joined by thin routes (none on a phone, where the cards stand in one
  column). Its **immediate release**, the open items that wait on nothing else open once it is finished, says "Ready if
  finished" with a hollow tick in the done colour; the rest of its downstream keeps a lock in the blocker colour and
  names what it still waits on. A tally states its populations in the brief's words ("3 of 4 near-term commitments ready at
  once · 4 later roadmap items also wait on it"), and the foot says it in one sentence by team, with Mark done where the item waits on
  nothing, and Mark done anyway… where it waits (the completion policy below). An item that waits says its open
  prerequisites as what normally comes first, never "cannot be finished" above a way to finish it anyway; while Mark done
  anyway… asks, its question replaces the verdict as one bounded reading column (at most 620 px) with its two choices
  and Exit, and Escape answers Keep waiting before it exits. Selecting a card lights its path back to the item, dims the rest, and the foot says why it is ready or must
  wait, down to the work that releases it ("… still waits on Automate pick lists, which would become ready the moment
  Design slotting is finished"), with the link as the log recorded it ("Linked by the groomer 13 Dec · …"), What opens up
  from here and Show on map, and Exit stays in the foot. Read again (a pick, Mark done, its Undo), the composition does
  not rise in again: only the reason and the landing move, so a picked card stays where it was scrolled to. Where the window cannot hold the item and its release together (a
  phone, 200%), the composition is one column read in the order of the investigation (Astra 6.3 review 4, flaw 9):
  under the heading the item with its sentence and what it still waits on, then that work, then the release; the foot
  is only Mark done and Exit, the reason for a selected card opens under the card, and the one-sentence verdict closes
  the page. Details shows it beside. Mark done there makes the forecast real in place: the ticks fill
  ("Ready now"), the locks stay, the map does not fly to Done and the disappearing lock does not play over it; Undo in
  the foot turns it back into a forecast. Any live change reads it again where it is. Escape, O again or Exit puts it
  away, back to the view, sheet and pane it was opened over: it is a route scene (`src/ui/stage.ts`), so entering it ends
  Follow blockers or history and folds a phone's sheet. A reader's Open on map or Show on map leaves the view to them.
  Reduced motion: nothing animates.
- **Release vocabulary** (Astra 6.3 review 5, flaw 4, rank 4, barrier 3): one set of words on every surface (the map,
  the brief, Details, What opens up?, the notices, the log). A forecast **would become ready**; a release that has
  happened is **ready now**; what still has open work before it **still waits on …**; an item whose plan's window has
  closed says **Timing needs confirmation**; an item finished past open prerequisites is **recorded complete with open
  prerequisites**. Nothing says "can start" or "could start" of work that only would.
- **Completion policy** (Astra 6.3 review 3, flaw 1, rank 2, barrier 2; `src/core/finish.ts`, `src/ui/finish.ts`): a
  prerequisite is binding. One function, `finishing`, says whether an item can be finished and what finishing it
  releases, and every place that finishes an item asks it: Details (its Edit pane at 200%; a phone's Plan sends you there)
  and What opens up?. An item that waits on nothing open has Mark done. One that waits on open work, in any product, has
  no Mark done anywhere: only **Mark done anyway…**, which first asks one question, the same component and words wherever it is asked
  (Astra 6.3 review 4, flaw 2): "Two prerequisites are still open. Document passkeys and Document ledger (Atlas
  Payments) normally come first. If the work is already complete, you can record it now.", then what recording does
  ("If you record it, Roll out job scheduler (Atlas Platform Core) would become ready. The change log keeps it as an
  exception, and Undo reverses it.") and acts on a second choice, Mark done anyway, beside Keep waiting. The change's
  reason records the override ("Recorded "Pilot token exchange" complete with open prerequisites: …"), so the change
  log and the item's trail show it. After it, every view agrees with the state: the unlock line names the release and
  what the item went past ("Platform Core: Roll out job scheduler is ready now. Document passkeys and Atlas Payments:
  Document ledger are still open.", in the notice that says 'Recorded "Pilot token exchange" complete with open
  prerequisites' beside its Undo), What opens up? says the same, and a
  phone's Plan heads its prerequisites "Recorded complete · 2 still open". The server accepts a groomer's record of finished
  work as it stands: a meeting may say work is done whatever the graph says, and the trail shows who recorded it.

The change log is a side panel at every level, filtered to what is in view, with an Undo button per change. An undone
change keeps its row, its title struck and ended by an "undone" pill held to its last word. Mark done and Drop say what
they did over the map's foot for five seconds with an Undo; once that change is undone (there, by Ctrl+Z or from the
log) the notice says "Undone: … · Redo" for the seconds left, and a redo closes it. The map's link chips keep clear of it.

A groom pass reads as one story (`src/ui/passes.ts`, `src/ui/changes.ts`): the log groups the groomer's changes that
share a product and a run id into one pass card at its newest change's place, while your own changes stay one row each
(a "pass" of one change stays a row). The card says what the pass did as a whole ("Atlas Identity has been updated", a
line per kind of fact: commitments moved into This week, items added, marked done, dependencies, renames, the week's
goal), what still waits on open work, one "+" line per change, how many source lines it cites and which material it
read and kept. Expand changes lists its changes, each with its own Undo and the exact effect of that Undo ('"Roles you
can read" goes back to Q3 2027', 'loses the 1 quote it gained', "its material stays", later changes to the card that
stay). Undo never removes material.

While a pass arrives (`src/ui/passlive.ts`) a chip over the map says "Groomer is updating <product>, N changes so far",
counted from the live stream: changes with a run id and no `source.groomed` yet. The pass ends at `source.groomed` or
after 8 quiet seconds, and the chip turns into "<product> updated, N changes" with Review on map, until dismissed. The
camera stays where it is. On the map (`src/ui/livemark.ts`) a rename marks the words it added on the card's name (and
on its copies in other horizons) for four seconds instead of lighting its edge, and a move between horizons sends a ghost of the
card from the old column to the new one, ending on "Q3 2027 → Q2 2027"; under reduced motion the ghost appears at its
end and holds.

Review on map (`src/ui/replay.ts`) replays a pass: the map folds the log to just before it, then plays its changes in
order at about a second each (ten changes in ten seconds; a long replay faster, down to 260 ms), the deck saying each
step's change (no callout lies over the map: it covered the cards beside the one it named). The step shown, stepped to or jumped to, is the map's selection: its card is drawn as selected with what holds it and what it waits on or releases, the rest receding, and a card drawn only as part of its epic has the epic landed on open, so a dependency the groomer made reads on the item itself (its lock, "blocked by 1", "Waits on Partner API"), never only on the epic, quarter or product round it (Astra 6.3 review 4, flaw 12; the replay host's `focus`). History is a scene of its
own (see One stage; Astra 6.3 review 2, rank 8 and flaw 8): the inspector, the change log, the toolbar's actions, the
bottom bar, Plan and the minimap are gone and inert, the map is framed in violet, and a bar over its top says "History",
what is replayed, "Change 3 of 4" and Return to live. The product replayed is the only one drawn open (a neighbour as large on screen keeps
its portfolio face). A product's name over its timeline shrinks to the room beside its tally, to three fifths at most, rather than
leave its band to a small pinned label (history at 1440 lands a narrow product). The deck over its foot says the step's change in one line (who,
what, when) and, unfolded (Why), what it did, the
groomer's reasoning, the words it cites (one click opens the reader at its line, back into history after) and its Undo
"in the live plan", the one live act left, outlined and saying where it acts; then the transport (first, step back,
play, step on, last; a phone keeps step back, play, step on) and a playhead to scrub. The explanation never lies over
the map it explains (Astra 6.3 review 3, rank 8, flaws 8 and 9): on a map at least 1000 × 600 px it unfolds at once as a
column docked at the stage's right, its full height (the bar a band across the map to it), transport at its foot, the summaries in it; elsewhere (a phone, 200%) it
starts folded to the deck's line, and Why opens it as a page of its own over the whole map under the bar, with Map to
fold it back. The product replayed is the place throughout, whatever its size at each step: on a wide map it is framed
whole (as going into it lands, in the live map's layout: the scene's parts never lay the map out again) in the room the bar
and the deck leave after every step and fold; on
a narrow one it is framed again once it stopped being the place, and a step's card off the map is brought in by the
least pan. So the history bar's heading, the crumbs and the address name the same product, never a neighbour (the
sample beside it once took the crumbs). Escape or Return to live goes back to the live map where history was opened. Reduced motion steps on a click (Play steps
every 1.8 s). The last step ends in the pass summary. Rewind the week, by the log heading, does the same for every
change to the product in the last 7 days and ends in a short sequence (Astra 6.3 review 2, rank 16): what the week
finished, what it committed to This week and This month, what became possible (commitments that waited on open work
when the week began, every product folded to that moment, and wait on nothing now) and what is still waiting, then
an ended plan or unread material. Work the week first recorded as already done (an item created done, its finishing
day unknown) is no work of the week: it is named apart, "Recorded this week as already done", under Finished. Layout keeps each container's result by its job (`src/zoom/layoutPool.ts`), so a step lays out
only what it changed.

Every level works from the keyboard: Details lists what is Inside the card in view, one button per card in the
map's order; the map itself takes focus, arrows move between sibling cards, Enter goes in, Escape out, and a live
line says where you are and what is selected. The first arrow in a place selects its first card in reading order (rows
by their tops, so a product starts at This week, not its short Done column), and Enter on the place itself does the same.

Going in and out (council round two): a double-click, double tap, Enter, a search pick, an Inside button or a link
lands where the card can be read, and never larger than the map's clear area: the map less what floats over it (the
minimap, the map buttons and a sheet laid over it; never the first-visit line, which floats over the map and is no
part of any fit, so a first visit is fitted as a return visit is and the line going at the first touch, wheel or key
moves nothing (council round six)), as a band across above and below them or a band down beside them,
whichever shows the card larger, and of those showing it about as large (within a tenth) the one that puts it nearest
the stage's middle; in its area the card sits as near the stage's middle as the area allows, and on a portrait map (a
phone) at the area's top, so what follows it fills the rest rather than the wordless bands holding it (council rounds
three and four; `clearAreas` and `diveView` in `src/zoom/logic.ts`, `landing` in `src/main.ts`, measured from the
page). An item fits 0.8 of that area and is 520 px wide where there is room, never more than it is whole in (a phone
with its sheet open), and never wider than the clear width less 12 px a side, so its open face and ring are whole on a phone or at 200% (it
opens at 0.8 of a narrow map); the wheel's ceiling for an item is the larger of 0.95 of the map and 520 px, so a phone
zooms on to give the open face's quotes their room, and reaching it says once "Nothing further in here". A container
lands whole where its cards are about nine tenths open there (a product where it is open, its columns drawn whole,
and its first column's cards are about nine tenths open; a column reads at 100 px of row card); else across its whole width, top first, where they are open that way; else (a
product on a phone, a program's roadmap on a small window) on its first column, which is then selected, so the
crumbs and Details name it; a card whose first card has none of its own (an epic on a small window) lands across the clear
width less 6 px a side where its inside is drawn about three quarters there, else on its first card,
never wider than the map. On a map that reads products by width (a phone, 200%: `readShape`) every landing inside a
product, a column and an epic, is across 0.94 of the clear width, top first, so never smaller than the
landing above it; the product itself lands on its leading window, This week and as many columns after it as read
there (two on a phone, more at 200%: `leadWidth` in `src/main.ts`, `leadSpan` in `src/zoom/timeline.ts`), the rest of
the timeline past the right edge, one swipe a column on; an epic there wraps its items to the map's width, two across on a phone and
at 200% where that names every one of them at 16 px or more in four lines, else one under another, each as tall as its
name needs (`epicItems`), so it is never wider than the map, and a card holding the place is drawn open round it. A zoom gesture
there (a pinch, the wheel, + and -) comes to rest on the nearest landing in zoom: the portfolio's fit, the product's,
or the column, epic or item under it, never half-way (`restRung`); a landing taller than the map keeps the gesture's
spot. The layout changes only then or on a go-to, never mid-gesture; a drag never changes the zoom, the place or the
layout (council round nine). A product named outright (a search pick, its crumb, an Inside row) is the place even where
its columns cannot be read: it lands whole, and on a phone the sheet opens on its Details, whose Inside list names its
horizons (council round four). The card a go-to lands on is the place the crumbs, Details and the live line name
while it flies and until the view is zoomed (a drag, its glide or a key's step at the same zoom keeps the place while
any of it is on the map; a zoom makes the deepest card filling the view the place, followed down the branch under
the zoom's anchor, the pointer a wheel turns at or a pinch's centre, and a card goes on to be the place only once it
spans half the clear width or its siblings are mostly off screen; `findPlace` in `src/zoom/logic.ts`, council round
six). A landing still flying when the stage changes (the
crumbs' row appearing, a sheet opening, the Fit button's font loading) is aimed again; a link's place, until moved.
During a gesture (a finger or the mouse down, a wheel turning, a pinch) nothing is refitted: the world stays pinned
to the page, so a tap selects the card that was under the finger at touch-down and a notch zooms by its usual step.
When only the map's height changes (a phone's sheet opening or folding), the place is fitted again to what is left.
Touch on a phone is one model, a row per kind of place (`TOUCH` and `touchRest` in `src/zoom/camera.ts`, council round
twenty): a drag rests on a page, the place it began at or a card beside it that lands at its zoom across the map (the
portfolio alone; the products one under another; a product's columns, its timeline in time order and then its shelf; a column's epics; an epic's items). Across, a
carousel goes on to the next page past a quarter of the width or on a flick (48 px or more, let go faster than 0.3 px/ms
between the finger's last two moments), else springs back; the portfolio and a product, one page wide, always spring
back to their landing x. Down and up every page scrolls freely between its top and its foot and rests where let go, never
further back than where the drag began; it goes on to the row that way only once the finger has taken it half the map
past where it rests (a page taller than the map: its foot, or top, past mid-map), resting at that page's top (or foot).
A desktop drag from an open item rests on an item's open face, or on the epic's landing where the epic is then the place.
A desktop drag within its place is held over it (never off a side it fits within), and the ease that brings cards into a
bare rest then brings only that place's own cards: a product's sparse timeline is never traded for a denser neighbour.
Escape steps over a level whose view is the one already shown; a product is always a step, whole. Fit shows the
whole product the view is in (its label says "Fit: the whole product in view"), then the whole portfolio ("Fit: everything in view").
The portfolio fits whole, or, where that leaves its smallest product card under 160 px and its width alone is at
least 1.15 times larger, across its width, top first, to be read by panning down. Arrows select only cards that are
drawn. A click on a link's chip at the map's edge goes to the card it names. A link's `in` is the place
fitted and its `at` the card selected (with `at` alone, a place too large to read lands on its first column,
selected). Turning a phone lays the portfolio out again toward the map's new shape (`layoutJobs` takes the map's
aspect) and refits the place. A move holds the view on the nearest card that stayed put; a move, Mark done, Reopen, undo
or redo the user makes then flies to the card it changed (the selection when it was one of them) unless it is whole
on screen already, a groomer's does not. A wheel notch zooms by about an eighth. A short or narrow map (under 520 px
tall or 600 px wide) keeps only Fit of the map buttons, as a touch phone does. While the reader or a dialog is open, no global
key acts behind it. On a phone, a search pick with the sheet folded focuses its grip; with the sheet on Changes it
brings Details forward first.

## Search (Astra 6.3, proposal F and flaw 5)
Search finds a decision even when it is half remembered: every line of every source, groomed or not (the viewer reads
each source's lines once, when Search first opens; sources never change), every quote the cards cite, cards by name
(and a multi-word query by where a card sits and its name together), week and month goals, product visions, item
summaries, material by its title and the change log's reasons (`src/ui/searchindex.ts`, pure). Text is compared with
case and accents folded. Lines, quotes, summaries and reasons are read from three letters.
Ranking never mixes tiers: the whole query as words of the text ("Exact phrase", "Exact title") first, then matches in
the product the view is in, then every word starting a word anywhere ("All words"), then the possible matches: the
query inside a word, or a name's letters in order scoring 6 or more ("Similar spelling"). Within a tier a name ranks
above a goal, a quote, a vision, a summary and a reason; open work above done above dropped. Each row says its reason.
A cited line is listed once, as its quote, going to the first card citing it (an item before a plan); a line nothing
cites goes to its product with the reader open at it, marked "Found", not "Cited". Until the user moves the active
option it is always the first result, so lines arriving after the first keystroke never leave Enter on a fuzzy name.
The box is a navigator: every exact match first under "Exact matches", whatever it is, then sections (Places, Goals,
Quotes, Items, Meetings, Changes, Other possible matches) in the order of their best result. Results about one decision
are one row (Astra 6.3 review 2, proposal F): a goal or item, the quote it rests on and the change that set it share a
card, so the best of them keeps its place and the rest sit under it as "Said “…”" and "Change …" lines with "One
decision · 1 quote · 1 change" (a product's own card joins nothing, since every change touches it). Filter tabs with counts (All, Items, Goals, Meetings, Changes), a scope (Everywhere or the
product the view is in), and a preview of the active result: a quote in its meeting with the lines around it and the
cards citing it with horizon and status; an item's horizon, status, summary and first quote; a plan's window, goal and
quote; a change's actor, time and the card it touched; with Read meeting and Open on map. On a desktop with the map in
sight (1000 x 600 or more) the arrow keys preview the result on the map, selected and whole below the search, writing
no history and no address; Enter's step leaves from where the search opened, and Escape (or a press outside) flies
back to that exact view and selection. Tab cycles inside the search. A window under 1000 x 600 (200%) gives the search
the whole window, results beside the preview; a phone the whole screen, results over one expanded preview, where a
first tap previews a result and a second goes.

## Look (the user, 2026-11-29; precision cartography, 2026-12-13)
The interface is zoom-in-architecture's night map, drawn as precision cartography (Astra 6.3, 2026-12-12): an expertly
drawn transport map seen in a dark observatory, calm on an ordinary day, colour spent only where attention is needed.
- A midnight stage (#090E18) with an almost imperceptible coordinate grid anchored to the map, hairlines with a small
  cross where the coarse lines meet, so a zoom or a pan reads as moving over ground.
- Surfaces told apart by depth, not by fills: a closed card is a raised blue-black surface (#182438) with a breath of
  its colour, an open one sinks to the darker tray (#111B2A) its cards stand on. No shadows. A card carries its colour in
  a fine tinted edge (a hairline, 3:1 against its tray) and in its small icon for what it is
  (bolt for this week, calendar for this month, hourglass for later, a check for done, layers for an epic, a quest
  marker for an item, a lock for a blocked one). An open container has a header band; its children arrive as a wave
  outward from where the zoom is aimed. A band's name is never drawn over 40 px (its other words in step), a name that
  does not fit shrinks to four fifths, then takes a second line where the band has room, before it is cut short; band
  words cut by the map's edge are not drawn, and once a card inside is the place, the bands around it lose their words.
- One meaning per colour (`src/palette.ts` COLORS, the same values as custom properties in `src/style.css`): turquoise
  #55DFCB this week, periwinkle #A6ACFF this month, cool blue-grey a roadmap quarter, slate later, restrained mint
  finished (ticks and the done part of a progress bar), steel a product. Saffron #FFBD59 is an obstacle and nothing
  else: blocked work, and the route from the selection to what blocks it (a paler saffron to what it holds up), each
  route cased in the night ground so it stays crisp over cards. Lilac #C9B5FF is the human voice: a quote, the lines it
  cites, and material the groomer has not read yet. White is focus and the selection. The brightest ink is kept for
  names and quotes. Selecting a card dims what is not tied to it.
- Type (`src/fonts.ts`, bundled from npm, no font fetched at run time): IBM Plex Sans for the interface and the map's
  names (semibold) and words, IBM Plex Mono for dates, change numbers and transcript line numbers, Source Serif 4 for
  what a person said: quotes on an open item and in Details, and the whole transcript in the reader, at a reading
  measure of about 70 characters, so the deepest zoom reads as a person speaking. The map waits for the faces before it
  lays out its first frame, so every measurement is of the face it draws. One screen type scale (`fonts.ts TYPE`, Astra
  6.3 review 3, rank 4): whatever the zoom, the product's name over its timeline and an open item's own name are at most 30 px, a column's or an open
  epic's heading and a year on the axis 24, a closed card's name 20, a goal 20, dates and notes 15; past them a card grows
  its room, not its words. An open container (the product's frame, a column, Done, an open epic) is a tray with a band and
  no outline. No box at portfolio, product or epic scale (Astra 6.3 review 3, barrier 3): a closed product, epic or item
  is its words on the ground, its surface and hairline drawn only under the pointer or selected, and a closed column or
  Done keeps its band without an outline. A folded epic with room lists its open items ("· " lines) set on its progress
  bar, so its words end on the bar, not in a gap above it. The minimap draws the same places: each product a soft patch
  with a dot in its accent, no column or card inside it.
- Every text and mark meets WCAG AA in every state it can be drawn in: `node scripts/contrast.ts` lists each pair
  (canvas and page) with its ratio, and `test/palette.test.ts` asserts them.
- Words on the map are drawn whole or not at all once the view rests: a card's name under 9 px, its secondary lines
  (counts, dates, goals, summaries, quotes) under 10 px and an open container's band words under 10.5 px are not
  drawn, never shown at 8 (council round three); a card's foot is 15.5 of its units, and a column band's dates, goal
  or tally 16, and where the band or foot has room each grows to its floor (a foot by up to 15%, a band line up to
  its name's size) rather than vanish, so a product's whole fit at 1440 keeps Done's "1 item finished", the dates,
  the goals and "blocked by 1". A fade
  is only seen in motion. A container hands its name from its face to its header band (and an item from its face to
  its open face) in one short cross-fade that snaps to one side at rest, so every card rests with exactly one name.
- A live change lights only the edge of the card it touched, where it is drawn (itself, or the card holding it): the edge
  brightens to the ink of names and thickens a little, then eases back over three seconds, never a glow round the card.
  An empty column a change created arrives quietly. A change made elsewhere (the groomer's, another tab's) then leaves a
  small bright dot on the card's corner until you select the card or go into it, in this tab. Its row in Changes lights
  with a bright edge at its left and a faint wash for three seconds. Epics, and a product once opened, carry a progress
  bar of their finished work; on the portfolio a product says it in words, in one form ("3 of 48 done").
- The page around the map is a HUD: an opaque top bar, panels floating beside the map, dialogs and the reader in
  the same dark. `src/render.ts` COLORS and the CSS custom properties in `src/style.css` carry one palette.
- On a desktop the dock is an **inspector** (`ui/inspector.ts`, Astra 6.3 review 2 proposal B): it stands beside the map
  only while Details reads a card deeper than a product (a column, an epic, an item). At the portfolio and at a product
  the map has the whole width; the panel button over the map's zoom controls, or I, opens it there on request and closes it, until the view
  goes deeper and back. The map keeps its picture's left edge as the inspector comes and goes, and the selection is
  brought into sight beside it.
- An epic's Details lists it as one body of work on every card of it, home or copy (`epicWork`, proposal C): its items
  grouped by where they are, in time order ("This week, here", "This month"), then Finished, each once.
- The dock gives Details the height its card needs, up to two thirds, and Changes the rest (240 px or more); a panel
  cut at its fold fades out at its foot, and the Changes heading stays put as the log scrolls.
- Page text meets WCAG AA on its background (4.5:1), and form field edges, the live dot and focus marks 3:1. The live
  dot is a hollow ring while offline and a filled mint dot while live, so the state reads by shape too.
- Phones (below 700 px wide; Astra 6.3, proposal H, ranks 9 and 17, flaw 6): the map takes the whole width. Under
  it a bottom bar, under the thumb: Back at its left end, then Map, Plan and Changes, and Add material as a filled +
  at its right (its name stays "Add material"); the top bar is one row of Search, ? and More (Forward, New product)
  and, below 900 px, a second row for the place. Above the bottom bar the dock is a sheet with three heights: folded to
  a grip that names what Details shows, half (`min(50dvh, 100dvh - 330px)`, so a 320 x 568 map keeps about 180 px),
  and full. It is dragged by its handle, its folded grip or its tab row (a tap stays a tap under 8 px; let go, it rests
  at the nearest height, a flick going on the way it was thrown); the handle is also a button (Enter, arrows). Open,
  Details and Changes are two tabs and the grip folds to a Map button beside them. The grip opens the sheet full over
  an open item and half elsewhere: full is laid over the map at the map's size as it was, so nothing under it is
  fitted again, the item keeps every quote it drew (no "1 quote is in Details" swap), and folding it shows the item
  exactly as it was; half resizes the map to the strip above it, the selection fitted there. On a phone Details puts
  an item's evidence ("Why this exists") before Rename, the sheet reading as the card's continuation; pressing Rename brings
  the field up under the card's name with its Save and Cancel beside it, in sight, and Cancel puts Rename back under the evidence. Changes in the
  bar is the sheet on its Changes tab (pressed again, it folds). The reader fills the screen, its text at 17 px with
  1.6 line height, and keeps "‹ Back to <the card it was opened from>" at its foot. No minimap; touch targets 44 px.
  `src/ui/layout.ts` moves the buttons, ids kept.
- Plan (`src/ui/plan.ts`, a phone's bottom bar): the place read as a page that scrolls down, laid over the map and the
  sheet, which stay as they were behind it. It is a phone's front door (`ui/front.ts`, Astra 6.3 review 2 proposal H): a
  first visit opens on Plan, a returning one on the pane last left, Plan or Map (localStorage `zb.pane`; one who has
  learned the map, `zb.taught`, counts as having left it on Map); a citation or a link to a place opens where it points.
  Plan has no crumbs row: its title names the place, and Back and Map in the bottom bar step out. It reads the card Details reads (the selection, else the place), so it and
  the map never disagree: a tap on a row selects that card on the map and flies there behind the page (a step Back
  returns from), Map then shows it, and Back on the map (or a move there) changes what Plan reads. The portfolio's page
  is its weekly brief and its products (each its symbol, week goal, blocked count, an ended plan). A product's page is
  its This week: the window (or "Plan ended 6 Dec"), the goal large, "3 items · 0 blocked" and "View month →", its
  items grouped under their epics (each epic's done of all, a way to its card in this column), each row its name, what
  it waits on (amber) or blocks, and its quotes counted ("❝ 2"); then "Also in This month": the same epics' items
  there. A column's page is the same for its horizon; an epic's, its items by horizon in time order, then Done and its
  evidence; an item's, its summary, Waits on and Blocks, its evidence as the trail's quote cards (a tap opens the
  reader), Show on map and Edit in Details. A swipe across a page (60 px, mostly sideways) goes to the column beside it
  in time order (the product's page counts as This week). Under the page a strip of the place's neighbours, each a tap:
  the portfolio's products by symbol, a product's columns in time order sized by what they hold, the page's lit.
- 200% zoom (a window 700 px wide or more and under 600 px tall, 720 x 450 CSS px; Astra 6.3, proposal I, rank 12,
  flaw 7): one pane at a time, switched from a bottom bar of Map, Details, Evidence, Edit and Changes. Map has the
  whole width: no inspector beside it repeating the card's name and summary. Details, Evidence, Edit and Changes each
  lie over the map at its full width (never resizing it, so going back shows the map as it was), their text in one
  column of at most 660 px at 15 px, scrolled down plainly: Details is the whole card as the desktop dock has it;
  Evidence its quotes, trail and material alone, to read; Edit its controls alone (Rename, Mark done, Drop, Horizon,
  Add material, Move product), each under the card's name. Evidence or Edit is off where the card has none. A pane takes focus on its
  heading; Escape in it (a field's own Escape, and a lit footprint, a laid-out trail or a followed route, first) returns to Map with
  focus on the map, whose keys work as ever. The Undo notice of a change made in a pane shows in that pane. The top
  bar is one row, the place beside the tools (Forward and New product in More), so the portfolio's last row and every
  card's foot fit.
- The map buttons (+, − and Fit) sit on the map's foot only on a map 800 px wide or more. On a narrower map every
  corner is a card's, so they move to the page's chrome (`src/ui/layout.ts` placeZoom): on a phone into the sheet's
  grip row, right of Details (with the sheet open, beside its Map button), at 200% or in a small window into the
  toolbar. There Fit says what it shows ("Fit product", "Fit all"; "Fit" in the open sheet's row), and nothing on the
  map is ever under it. On a portfolio read by width (a phone, 200%: the cards at the size their names read at, top
  first) Fit is two deliberately different acts (Astra 6.3 review 5, flaw 6, proposal I): **Overview**, every product
  whole as small named faces (the brief's band stands aside), and from there **Read teams**, back to reading size; a pinch or wheel out
  past the portfolio's fit rests on the Overview where it is nearer (`ui/overview.ts`). At 200%, while products lie
  below the map's foot, a marker at that edge names them ("Warehouse Ops (Design slotting) and 4 more below"): the
  brief's recommended team first, lit, its mark beside the others', and a tap moves the portfolio down, at the same
  zoom, until that team's row stands where the first row stood.
- Short or narrow screens (phones, 200% zoom, below 600 px tall): no minimap, and the breadcrumbs keep the last two
  names on one line, a long one ending in "…", and fold the rest into "…". The map's fits leave out a dock laid over
  the whole map (a phone's full or dragged sheet, a 200% pane: `dockOverMap`).
- First visit: one line over the stage says how to zoom, dive and find the keys: on a desktop at the map's foot between
  the minimap and the map buttons, under the portfolio's last row, so every product's name reads the moment the map opens
  (Astra 6.3 review 3, flaw 6); on a phone docked over the map's top. It stays until the map is zoomed (a
  wheel or a pinch over it, a double-click or double tap, + or -, Enter) or its own close is used, never going on an
  unrelated click or key (Astra 6.3 proposal J). The gestures after it are taught when each becomes useful, once each,
  in the same place (`src/ui/teach.ts`, localStorage `zb.taught`): the first card selected that can be gone into ("Double-click
  "Passkeys first", or press Enter, to go into it"), the first time the view is an epic or an item deep ("Esc steps back
  out a level; Fit shows the whole product"), the first open item with quotes ("Click a quote to read it where it was
  said"); touch screens say tap, double-tap and pinch. A lesson goes when its gesture is made, by its close, or after
  9 s; none shows over a dialog, the reader or a first-run panel. On a map under 600 px tall the first-visit line is not
  shown, and a lesson docks over the map's top as a phone's line does. `?` (the key or the bar's button) opens Help:
  the keys, and each colour and icon in words (`src/ui/help.ts`).

## First run (Astra 6.3 proposal J, rank 13)
A product with nothing planned in it (no item and no goal, ever) opens on one focused panel over its map, which recedes
under a veil (`src/ui/firstrun.ts`): "Start with a conversation", a paste and drop area for a meeting's notes or
transcript (a file dropped or chosen goes up as it is; a paste whose lines mostly open with a speaker is a transcript,
else notes; with no title its first words are one), its title and date, Add material, "Explore a sample meeting →",
and the three promises: your original words are preserved; the groomer uses them to create goals and commitments;
every planning edit can be reviewed and reversed. Once material is in, the panel shows its real state, read from the
product: "✓ Shuttle planning saved · 4 lines" per source, "○ Waiting for the next grooming pass" while any is unread,
and that the groomer is a Claude Code skill run with /groom-backlog, not this page; View original transcript opens
the reader, Add another the form again. The first plan is told as a story once the whole pass has landed (Astra 6.3
review 2, rank 7 and flaw 4): a pass still arriving (changes with its run id and no `source.groomed` yet) is counted by the
pass chip alone, and the story waits for its end; a plan made in one change is told at once. Told only on the map it
describes (the view in that product, no route or history up; else the chip offers the pass's review as for any pass),
the story is a page of its own over the whole map (`src/ui/story.ts`; Astra 6.3 review 3, proposal J, rank 7, flaw 7),
never quotations over the cards: they covered the goals, Later, Done and the product's header. "Your first plan is
ready", what the material made counted once per card ("2 goals, 1 open item and 1 recorded done"), then each source with
Read the transcript, and its cited lines in line order: the line's number, its speaker, the words (a button to the
reader at that line), and what it became, each a button to that card on the map: "This week's goal", "Commitment · This
week", "Epic · Q2 2027", "Recorded complete" (made done by the change that made it), "Finished", "Dropped". A wide map
reads each sentence left of what it became, a line drawn between them in reading order; under 760 px it is one column,
each outcome under its sentence. The first six rows arrive one after another, each line drawn to what it became; every
row past them is simply there, and any scroll ends the arrival, so a long story (Identity's offsite, 48 rows) reads at
once wherever someone jumps to (Astra 6.3 review 4, flaw 6; `STAGGERED`); with reduced motion nothing moves. Under the
lines: "All 4 lines became the plan." or "3 of 12 lines became the plan; the
rest stay in the material." Its foot holds Explore my roadmap (the page goes, the product is the place and the cards
the material made are lit where they stand, the footprint's pill naming them) and Review changes (the pass that read
the material, replayed). It is never timed away: Escape or Close puts it away, and every source in Material has What it
became, which tells the same page again at any time. It is the loudest live voice (see One stage): the pass chip and a
live notice give way to it, and a route, history or leaving the product ends it.

The sample (`src/sample.ts`) is a short bundled transcript and the plan a groom pass would make of it, written ahead of
time and folded in the browser as the server folds a log: it is never sent to the server, is named "Sample: Arrival
board", its Details say it is a sample made ahead of time and that nothing in it is saved, every change to it is
refused with that notice, the brief leaves it out, and Remove sample takes it off the map (localStorage `zb.sample`).
It stays apart from your own work (Astra 6.3 review 2, rank 13 and flaw 5): search lists its results only when opened
inside it, else ends with "2 more in the sample. Include the sample" (`withoutSample`), so your own Gate 4 sentence is
the first result; Recent changes at the portfolio leave its changes out (Changes inside it lists them); and its face
counts no blocked work, its lock showing inside it only.
Explore a sample meeting puts it in the next free place, goes into it and lays its sentences beside its cards, saying
it was made ahead of time, not by a live pass.

## One stage (Astra 6.3 review 2, rank 2, barriers 2, 4 and 9)
Which surface owns the screen is one state (`src/ui/stage.ts`), not independent layers. The map is the ground state, with
the inspector beside it (a desktop) or as a sheet or pane over it (a phone, 200%). A **route** (Follow blockers, or What opens up?) and
**history** (Review on map, Rewind the week) are scenes: one at a time, entering one ends the one before, and each takes
the whole map. Entering notes the view, the phone sheet's height and the pane, folds the sheet and brings the map
forward; leaving by its own hand (Exit route, Return to live, Escape) returns to all three; a scene ended by another, or
by a go-to elsewhere (a route's named destination), leaves the view to it. The reader opens over any of them and closes
back into it. Three live voices speak over the map, loudest first: a first plan's story, the pass chip, a groomer's
single change; a louder one puts the quieter away and a quieter one waits while it speaks. A pass's first change is
its own notice, with Show; from its second the chip speaks for the pass and its changes say nothing more. None speaks
over history. A scene replacing another (Follow blockers' What opens up across teams) takes the surface over as it
is: nothing the first was entered over comes forward between them, and its own Exit returns to where the first was
entered from (Astra 6.3 review 3, flaw 4: at 200% Details had come back over the new composition).

History holds investigations, not camera positions (Astra 6.3 review 3, rank 1, flaws 2 and 3, barriers 1 and 10).
Moving about the map (in, out, across, the minimap) is travel, and Back from travel climbs: to the last place of the
visit shallower than this one, never down again into one stepped out of, spent at the portfolio
(`src/zoom/places.ts` backTarget). A go-to that follows a
reference is an **investigation step**: a link's chip or Details row, a citation's Open on map, a route's destination,
a search pick (`step`, `src/ui/inquiry.ts`). It takes what was being investigated before it puts anything away (the
route or forecast up with the card picked in it or the stop chosen on it and the place it was opened over, the
reader's line, the pane in front, the height a phone's sheet was open to, the item's page open over the map, the
groups of Recent changes opened, and where the person was reading) and keeps it on the entry it leaves. Where the
person was reading is a **reading anchor** (`src/ui/anchor.ts`) on whichever surface was in front: the item's page,
a phone's Plan, or Details. It is the first object in sight at the surface's top (a row of the blocked population, a
change of Recent changes, a step of an item's history, a section) and how far below the top it stood, so returning
puts the twenty-eighth commitment, the change or the recorded action back where the person left it, not the list's
top (Astra 6.3 review 4, flaws 1 and 7; review 5, barriers 2 and 4). Plan waits for the card it was read on, since Back
lands the view after the panels draw: the reading is put back when Plan next draws that card, within three seconds,
unless the person touches Plan first. A link, Follow blockers or the forecast followed from the item's page is a step
too: Back opens the page again where it was read ("Back to Automate pick lists"). A card chosen on a route is noted on its entry the
moment it is chosen, so leaving by its own Exit, which puts the route away first, still finds it on Forward. From the step's destination one Back returns to that entry and puts all of
it back (from Automate pick lists, the Design slotting forecast with Sprint planning open at line 6; from Document
ledger, Pilot token exchange where it was). The reader keeps both lines it knows: the citation it was opened from and
the line inspected, saying "Opened from line 5 · Inspecting line 6" while they differ, before leaving and after Back
(review 5, flaw 10). Back is named for it meanwhile ("Back to Design slotting preview"; on a
phone the name under its chevron). A go-to from the portfolio with nothing up is travel: there is nothing to return
to but the place. A population of the brief open at the portfolio (the inspector, or Details' aggregate row) is an
investigation of its own: a row followed from it is a step, Back is named for it ("Back to Blocked commitments", "Back
to Ended plans", "Back to Recent changes") and reopens the list, and Forward returns to the card. Travel on from a step's destination climbs back to the investigation the step left, never past it
and never sideways. Back and Forward keep what is up on the entry they leave, so one Forward returns to the
destination as it was left (its footprint pinned) and Back again to the origin as last seen; one Forward returns to the
entry the last Back left, however many it passed over. The browser's own Back and Forward use the same entries and keep
what was up on the entry they leave too. Arriving at an entry by Back or Forward shows that entry's
investigation and no other: a route or reader left up belongs to the entry left. Opening a route (What opens up?,
Follow blockers) is an investigation of its own and gets an entry, as a step from what was up: inside it Back is named
for where it was opened ("Back to Pilot token exchange", Astra's contextual "Back to Identity") and returns there, and
Forward opens it again; its own Exit (or Escape) on that entry is the same Back, so no Back is left that would return
to where Exit already went. A route replacing another (across teams) is the same investigation and adds none. Back and
Forward stay in reach over the reader's scrim on a desktop and at 200% (Back with nowhere to return to closes the
reader); a phone's reader lies over its bars and offers Forward at its foot, named for where it returns ("Forward to
Automate pick lists"). More's menu drops over any scene. Back and Forward land on the card they name: a view is
saved in the layout its place is read in (an epic read by width is laid out open round its items), and a go-to shows
that layout before the view is applied (390: Forward to an open item had left it 930 px down an 844 px screen).
Checked as a model before it was built (TLA+, rules: the route owns the map, history is read only and quiet, the story
is whole and on its map, one voice); the model of the build Astra reviewed broke each rule along the path the review
found. Deep in the work (a column, an epic, an item) or with a scene up, Add material recedes to a quiet button, so the
work's own action (Mark done) is the brightest (rank 19).

## Motion (Astra 6.3 proposal K)
A go-to's landing is decided by the rules above; how the camera gets there is the motion vocabulary
(`src/zoom/motion.ts`). Going in or out (the destination's centre in sight, the zoom changing) is a zoom about the one
point both views put at the same spot on screen, 260-360 ms for a level (up to 620 ms from the portfolio to an item),
so the card gone into grows from where it is and its name stays an anchor. Across, at about the same zoom (another
horizon), the view moves straight, 300-420 ms, so time reads as left and right. Far away (another product, further
than twice the wider view), it rises to a view that holds both ends, holds there a moment, and descends, about a
second. Anything else keeps the van Wijk-Nuij glide. A selection is emphasised for 120 ms, its outer ring settling onto
the card. Undo reverses what moved: the view goes back to the card it changed, and a horizon change sends the card's
ghost back the way it came (`livemark.ts`). With reduced motion every go-to is immediate: the map fades in over 180 ms
and "Now in Atlas Identity / This week" names where it went for 1.8 s (`src/ui/jump.ts`); the selection is not
emphasised.

## Compare (Astra 6.3 proposal B)
Compare with another product, in a product's Details, pins a second product's roadmap beneath it under the same
calendar, over the map (`src/compare.ts`, `src/ui/compare.ts`): the Now group, every quarter from the first to the last
that either uses (a quarter neither uses between them is a gap, "Nothing planned"), and Later, the years over their
quarters; a row per product, its week and month goals and its cards in each column, an epic in every column its open
items are in, with how many there. Done is left out: history is each product's own. The second product is chosen in
the header. A card goes to it on the map; Exit compare or Escape puts the comparison away with the map exactly where it
was under it.
