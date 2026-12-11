# UX/UI council on the game-like viewer, 2026-11-29

Three independent audits of the restyled viewer at `ab98b55` (zoom-in-architecture's night map, "a bit game like"):
Opus 5.5 (chair), Fable 5.2 and Codex (gpt-6.2-astra, xhigh). Each seat drove its own fake backlog stack (Harbor
Notes, Ledgerly, Trailhead) with real mouse, wheel, touch and keyboard input through Playwright, at 1440×900 and
1920×1080 at DPR 2, 200% zoom (720×450 CSS px), 390×844 and 320×568 with touch, and reduced motion, and compared it
with zoom-in-architecture's viewer. None saw the others' reports. Reports, scripts and about 170 screenshots are
working files outside the repo and are not committed.

Not checked by any seat: speech in a real screen reader, a physical phone, Firefox and Safari, a backlog of more than
a few dozen items.

## Verdict

All three: on a desktop with a mouse the look lands. It reads as zoom-in-architecture's night map, the tints and
glyphs say where work sits at a glance, the blocker arrows answer "what blocks this" in one click, a quote leads to
its transcript line, and the glow when the groomer lands a change is the moment that feels like a game. Every seat
said it would use it. What stops it feeling finished:
- **Phones cannot use it** (3/3). The dock stays 300 px wide, leaving a 90 px map at 390 px and 20 px at 320; the
  top bar runs off screen; pinch does nothing.
- **Keyboard and screen-reader users cannot browse the map** (3/3). The canvas takes no focus, no panel lists what
  is inside a card, Enter is dead on every button while a card is selected, and focus falls to `<body>` after most
  actions.
- **Small grey text fails AA** (3/3): foot lines and header dates from 1.9 to 3.8:1.
- **The map misstates the plan** (3/3): a This-month item is drawn inside a This-week epic. The owner decided: an
  item keeps its own horizon (below).
- **The zoom stops one level short** (2/3): an item at full zoom is its title made bigger; the evidence lives only
  in the panel.

## Decision (the owner, 2026-11-29)
An item keeps its own horizon. An epic is drawn in every horizon where it has open items, named with how many of
its items sit there; each item moves on its own.

## Ranked backlog

Seats: C chair, F Fable, A Astra (Codex). P0 blocks a task or fails WCAG 2.1 AA; P1 costs real time or looks
broken; P2 polish. Effort S under a day, M a few days, L a week or more.

### A. Narrow screens and zoom (P0, WCAG 1.4.10)
1. **Phones: the dock eats the map, the bar runs off screen** (C F A, M). Below 700 px: map full width, Details and
   Changes in a bottom sheet collapsed by default, a second bar row for the place, creation actions in a menu, the
   reader full screen with a sticky Close, no minimap.
2. **200% zoom: panels and minimap crowd the map** (C F A, S). Same breakpoint for short screens; keep the last two
   crumbs whole.
3. **Pinch does nothing** (F A, M). Track two pointers, scale about their midpoint.
4. **The canvas stays soft after a device-pixel-ratio change** (A, S).

### B. Keyboard and assistive technology (P0)
5. **No way to browse what is inside a card** (C F A, M). An "Inside" list in Details for every container, from the
   same ranked children as the canvas; a focusable canvas with arrow keys between siblings, Enter in, Escape out.
6. **Enter is dead on buttons while a card is selected** (F A, S): `main.ts` cancels it on `window`.
7. **Focus falls to `<body>` after a pick, a search, Undo or a rename; the reader opens without focus** (C F A, S).
8. **Search exposes no active option** (C F A, S): `aria-selected=""` (the DOM helper writes `true` as an empty
   attribute), no combobox wiring, stays open when focus leaves.
9. **Twenty buttons named "Undo"; Back and Forward never disabled** (C F A, S).

### C. Contrast and colour meaning (P0 to P1)
10. **Foot and header text below AA** (C F A, S): foot #8a99b0 at 2.98 to 3.79:1, 1.9 to 2.7:1 on a selected or
    hovered card; header dates 2.66 to 3.48:1; reader line numbers 3.40:1; form borders 1.33:1. Draw small text on
    cards in a light mix of the card's colour, keep a selected card's fill, lighten borders and line numbers.
11. **Dimming drops unrelated, still clickable titles to 2.6:1** (C A, S). Dim surfaces and edges, not text, below AA.
12. **Amber means three things on one card** (F A, S): "blocked by 1 / 2 quotes" is all amber; a blocked epic has no
    lock; links wholly inside a selected container turn amber though nothing leaves it.

### D. The plan, true and readable
13. **A month item drawn inside a week epic** (C F A, M). Per the decision above.
14. **The richest product shows no goal** (C F A, S): a two-line name leaves no room. Reserve the goal's lines.
15. **Progress bars: no number, invisible track, a different count from the foot** (C F A, S). "1 of 13 done" on the
    foot line, a visible track, one tally for both.
16. **Two titles superimposed while a card opens; at 1920 the cold portfolio rests that way** (F A, S).
17. **The zoom stops one level short** (C F, M). Past about 400 px an item opens: summary and quotes as cards inside
    it, a quote opening the reader.
18. **At product level the horizons are small and half the card is empty** (C F, M).

### E. Live changes and history
19. **A live change discards a rename in progress** (F A, S).
20. **A summary-only change lights nothing; the log clips the diff to its common prefix** (F A, M). Light the cards
    the change's operations touch, and flash its log row.
21. **Reduced motion breaks search-and-Back** (A, S): an instant flight records no history step.
22. **The Portfolio crumb leaves the camera deep inside** (A, S).
23. **Undo offered on a source-only change that cannot undo it** (A, S).
24. **A moved item snaps without showing where it went** (C, S).
25. **The address never changes while navigating** (F, S).

### F. First visit (P2)
26. **Nothing explains the map** (C F, S): a one-line welcome, `?` Help with the keys and the colour key, a hint at
    the zoom ceiling.

## Keep (all three)
The night palette and one meaning per accent; glyphs per kind; amber-out and cyan-in blocker arrows with the lock;
quote to reader at the cited line; the live glow with the camera holding still; the change log's who, why, diff and
one-click Undo; the opaque bar and working breadcrumbs; reduced motion making flights instant.

## Build order
1. Contrast and colour meaning (C10 to C12), card faces (D14 to D16).
2. Keyboard and focus (B5 to B9), live safety and history (E19 to E25).
3. Narrow screens (A1 to A4).
4. Horizons per item (D13).
5. The item's open face and the product layout (D17, D18); first visit (F26).

## Status, 2026-11-29 (after the build)
Built the same day in three parallel streams (canvas, interaction, page), merged and checked together: 110 unit
tests (contrast of every card text against every fill it can sit on, the model's horizons per item, keyboard
neighbours, camera history, log diffs) and the browser suite driving real keyboard, mouse, touch, reduced motion and
device-pixel-ratio changes.
- Done: A1 to A4, B5 to B9, C10 to C12, D13 to D17, E19 to E25, F26.
- Partly: D18. Horizon columns open at product fit, but a column of four or more cards stays closed at 1440 until a
  short zoom in, and on a phone the product's four columns need one pinch before they open.
- Not checked: a real screen reader, a physical phone over Tailscale, Firefox and Safari.

# Round two, 2026-11-29: the fixed build (bc16652)

The same three seats, independent again, on fresh fake stacks at the same sizes. Reports and screenshots are working
files outside the repo.

## Verdict
All three: it holds up and still feels like zoom-in-architecture's night map. Fable finds it more game-like than the
reference, and none finds it busier on desktop, except the product view at 1440. Phones went from unusable to usable.
Round one's items: the chair counts 22 fixed and the rest partly, Fable 21 fixed, Codex 16 fixed and 10 partly; no
item is unfixed. What is left is where the three streams met: the last zoom level is rarely reached at its default
size, small maps land on closed cards, and a few focus and keyboard paths still slip.

## Ranked backlog, round two
Seats: C chair, F Fable, A Astra (Codex).
- **R1. The item's open face is rarely reached** (C F A, P0-P1, S). A double-click at 1440 shows "2 more quotes in the
  details panel" and no quote card; phones and 200% stop below the 400 px threshold. Fit a leaf larger, open the face
  from a share of the map's width, never give up a quote row for the "more" line.
- **R2. Escape cannot leave a product at 1920; the place names a horizon while the whole product is in view**
  (C F, P0, S). Full-height columns pass "here"'s half-the-view test.
- **R3. A live refresh can move focus onto another product's Undo; a quote's return focus picks the wrong line**
  (A, P0, S).
- **R4. With the phone reader open, `/` types into a hidden search and moves the map** (A, P0, S).
- **R5. Tiny card text rests faded below AA** (A, P0, S): text fades between 5 and 8 px and can settle there.
- **R6. Search on a phone sends focus to hidden Details; Details keeps the previous card's scroll** (A F, P0-P1, S).
- **R7. A container half open has no name; a selected item can rest as a blank card** (C A, P1, S).
- **R8. On small maps going into a product lands on a closed card, and the arrows then select cards nobody can see**
  (F, P1, M).
- **R9. Help is clipped at 320 px** (F, P1, S).
- **R10. An epic's copy hides its lock, and its Details edit the epic's home without saying so** (A F, P1, M).
- **R11. An arrow from an epic to its own copy reads as the epic blocking itself** (C F, P2, S).
- **R12. The product view at 1440: 9 px titles, Later closed beside open columns, Done an empty slab**
  (C F, P1, M).
- **R13. A move snaps the camera instead of showing where the item went** (A F, P1, M).
- **R14. A shared link with both a place and a selection drops the place** (A, P1, S).
- **R15. Keyboard search can highlight a result scrolled out of view** (A, P1, S).
- **R16. Phone leftovers**: zoom buttons over the cards, the portfolio's landscape grid, no refit on turning the
  phone, a 28 px horizon select (C F, P2, S).
- **R17. Small things**: the welcome covers a deep link's band; no hint at the zoom ceiling; "Selected: Done, Done";
  the focused Details title looks like an input; the Rename link's indent on a phone (C F A, P2, S).

## Status, round two (after the build)
Built in three parallel streams again and merged: 127 unit tests and the browser suite (desktop, 200%, both phones,
reduced motion) pass on the combined build, and the live app shows it on the owner's backlog.
- Done: R1 to R11, R13 to R17. Going into an item lands with its quote cards on every screen size (520 px wide at
  least, the zoom ceiling agreeing); Escape leaves a product at 1920; focus keys on product and change; dialogs hold
  the keys; phone search focuses the sheet; containers land open; an epic's copy carries its lock and says what it
  is; the epic-to-copy link is a dashed "continues" line; moves fly or hold; links keep place and selection; Help
  fits 320 px; + and − give way to pinch on phones.
- Partly: R12. Columns open together and share one height, Done shows its finished items, titles read at 11 to 14
  px at 1440; a column of five cards draws titles near 9 px, and there is no "+N more" (cards stay on the map).
- An empty horizon stays a closed "Not planned yet" card beside open columns: kept on purpose, it says there is
  nothing there.

# Round three, 2026-11-30: four seats, scored out of 10

The owner set the bar at 9 out of 10 from every seat. Four seats: Opus 5.5 and Fable 5.2 (driving their own stacks),
GPT-6.2 Astra (Codex, driving its own stack) and Gemini 4 Neon (Antigravity, screenshots and source only).

## Scores
Opus 7, Fable 7, Neon 7, Astra 7.5. What all four named:
- the 12-team product landed larger than the stage under a huge header;
- tiny or clipped text;
- phone and 200% views cut off;
- no visible focus on the map;
- a squeezed Details panel;
- undo stranding the camera.

## Status, round three (after the build)
Fixed in three streams (canvas, camera, page) and an integration pass:
- Landings fit the area nothing floats over: the dock, minimap, map buttons and phone sheet.
- Each product uses one card size, its band is about 0.1 of its height, and text has floors (9 / 10 / 10.5 px) and
  shrinks to them before it is cut.
- Links are at most 2 px and end in a chip at the map edge.
- An open item's face is laid out at the size that fits the most of it.
- A click on a quote opens a modal reader.
- Your own undo and redo fly to the change.
- A focus ring shows on the map, Details has room, search shows counts, and tallies say what they count.

# Round four, 2026-12-02

## Scores
Opus 7.5, Fable 7.5, Neon 8, Astra 8. Look and feel now scores 8.5 to 9; small screens (6.5 to 7) hold the scores
down. What the seats named:
- link chips sitting on card words and drifting from their lines;
- the portfolio tally cut beside "1 new source";
- names cut with "…" at large sizes;
- an epic landing wider than a phone;
- the 12-team portfolio wordless at 320 and 200%;
- the program roadmap using 40% of the stage at 1440;
- search at 200% selecting a row out of view;
- the product hard to reach as a place on narrow maps.

Fix list and reports: the council folder's round4.

## Status, round four (after the build)
Fixed in three streams and merged:
- Chips keep off drawn words, name the card a link really ends at, and fly there on a click.
- Tallies are never cut, and names shrink and wrap before they are cut.
- Each product uses one goal size.
- The portfolio grid is chosen from the map's shape: two across on phones, three at 200%.
- The 12-team roadmap fills its product.
- An epic never lands wider than the map.
- On narrow maps the product is a place of its own.
- The open item refits when the phone sheet opens.
- Search stays on short screens, and Help fits at 1440.
- A redo is logged as "Redo of change N".

# Round five, 2026-12-02

## Scores
Opus 8, Fable 8, Neon 8.5, Astra 8.5. Look and feel is now 8.5 to 9, and the desktop roadmap is "a view I would
show off". Open findings:
- Words must be drawn whole or not at all wherever a landing crops a card: names are cut at the map's edge, and
  cards under the dock keep their foot but lose their name.
- An orphan heading on open faces.
- A selection ring drawn on a card that is not drawn.
- A place that flickers while wheeling in.
- A move from the overview that dives into the item.
- Chips inside unrelated cards.
- The 12-team portfolio's first visit at 200%.
- The phone item using only 40% of the map.
- Rename losing a draft on a second tap.
- Search's keyboard row looking like hover.

## Status, round five (after the build)
Fixed in three streams and a canvas follow-up, then merged:
- Words are drawn whole or not at all, and a cut card names itself in the part that shows.
- The selection ring appears only on a drawn card.
- Chips stay out of other cards.
- The place holds while you wheel or drag.
- A move keeps the overview.
- On a phone, the open item uses the map's height.
- Ctrl+Z and Ctrl+Shift+Z undo and redo.
- Rename becomes Save and Cancel.
- Search finds quotes and material.
- A live change lands with a soft, visible halo.

# Round six, 2026-12-02

## Scores
Opus 8, Fable 8.5, Neon 8.5, Astra 8.5. Look and feel is 9 from every seat. What holds the scores below 9:
- A cut card's foot is drawn over its name.
- The place jumps to a column while the whole product is on screen.
- The camera jumps when the phone or 200% crumbs row appears mid-gesture.
- The first-visit line still decides the 200% program fit. This has failed for three rounds, and now a first tap
  selects the wrong product. The next build removes the premise: the line never changes the fit, and the crumbs row
  is always reserved.

## Status, round six (after the build)
Fixed in three streams and merged:
- The premise was removed. The first-visit line no longer changes the fit, and the phone and 200% crumbs row is
  always reserved, so navigation never resizes the map.
- A tap resolves at touch-down.
- Gestures keep their anchor.
- The place follows the anchor.
- A cut card is one stack.
- Chips sit only in gutters.
- Each column uses one name size.
- The change log folds undo chains and shows word diffs.

# Round seven, 2026-12-02

## Scores
Opus 8.5, Fable 8.5, Neon 8.5, Astra 8.7. Look and feel is 9 to 9.5, and no text overlaps in more than 40 views.
Left:
- Hierarchy: neighbours, or a closed card that is the place, are drawn larger than the place.
- Zoom has no ceiling in gutters.
- At the zoom limit, the place stays on the parent instead of the item.
- A product link reloads onto This week.
- The second link chip on phones is a bare dot.
- Word diffs run their words together.

## Status, round seven (after the build)
Fixed in three streams and merged:
- The place outshines its neighbours, and closed names are capped at 40 px.
- Open faces scale as one unit and take a third line before cutting a name.
- Chips turn the corner with a leader instead of shrinking to a dot.
- A zoom ceiling applies everywhere.
- At the zoom limit, the item is the place.
- Product links reload to the product.
- Arrow keys move spatially.
- One wheel step applies at every size.
- Word diffs read "open → done".
- Drop and Mark done show an Undo notice.

# Round eight, 2026-12-02

## Scores
Opus 8, Fable 8.7, Neon 8.3, Astra 8.8. Every seat calls desktop a 9. The fault holding every score: on phones and at
200% the product you open is one giant closed card, while a same-size neighbour draws open, so none of the product's
plan shows. The premise is that a product is laid out once as a landscape roadmap. The next build lays a product's
columns out to the stage's shape, as the portfolio already is: two across on a phone, landing fitted by width, top
first.

## Status, round eight (after the build)
Fixed in three streams and merged:
- On a phone or at 200% a product is laid out to the map's shape (two columns across, one on a 320 phone) and every
  way into it lands it open, fitted by width, top first. The portfolio keeps its compact grid; the product unfolds
  where it stands. Desktop layouts are byte-identical.
- The place is never less open than a neighbour, and same-size products open alike. Epic links land on the epic.
- No card is laid out round Fit. Names are sized by their card and the zoom, never by the map's edge. A band or
  product cut by an edge keeps a 13 px label. One card layout per portfolio grid. Counts say "done".
- An item that is the place draws only its own links; pills never cover words.
- A spreading pinch never zooms out. Undo and Drop rest on the landing's place. Arrows stay inside the product. A
  phone crumb only moves the map. Ceilings ease onto the card.
Found when joining the streams and fixed: wheel-out's ease back to fit was measured in a product's unfolded layout,
so wheeling into Harbor at 200% threw the view back to the portfolio.
Chosen: at 200% the 12-team portfolio does not fit four whole rows, because names would drop under 12 px.
Not done: a one-epic quarter's band capped at 30% of its column (it would change the desktop roadmap).

# Round nine, 2026-12-02

## Scores
Opus 8, Fable 8.8, Neon 8.7, Astra 8.8. Every seat: desktop is a 9, and the phone and 200% product landing is fixed
("the right premise, and it works"). What holds them: on a narrow map the switch between the portfolio grid and a
product read by width, and the landings inside a product, are decided case by case. A pan unfolds products, a pinch
rests half-way with the wrong product's week on screen, a column or epic lands smaller than its product or cut by the
edge. The next build: one rule for narrow maps (every landing inside a product read by width, fitted by width, never
below the landing one level up; a zoom gesture at rest eases to the nearest landing; a pan only moves), and Fit moved
off the map into the page's chrome on narrow maps.

## Status, round nine (after the build)
Fixed in three streams and merged:
- On a phone or at 200% a zoom gesture at rest eases to the nearest landing (the portfolio's fit, the product read by
  width, or the column, epic or item under it); the layout switches only there or on a go-to; a drag never changes
  the zoom, the place or the layout. Columns and epics land by width, top first, never smaller than the landing above
  them; an epic's items go two across. Edits and their undo rest framed clear of the dock or sheet; an arrow-key
  selection survives reload. Desktop views are pixel-identical.
- Fit leaves narrow maps: the phone sheet's grip row, the toolbar at 200%. Undo becomes "Undone · Redo". Chips keep
  clear of the notice.
- Band names lead their tallies, goals and columns (1.15x); counts always "N of M done"; goals stay in their bands;
  chips read at 12 px or more and a same-epic continuation stays dashed with no stub.
Found when joining the streams: the camera stream's epic layout left phone chips as stubs over card words and epic
item names at 10.7 px; the canvas stream settled both against the merged layout.
Not done: a week's dates beside This week on 390 and 200% product landings (the band has no room for them).

# Round ten, 2026-12-02

## Scores
Opus 8.5, Fable 8.9, Neon 8.8, Astra 8.9. Every seat: desktop is a 9 and the narrow-map landings read by width look
designed; a drag never changes the place. What holds them: a landing is reached by many routes and each still
computes its own frame and its own next landing. The rest rule picks the landing nearest in zoom, so a small
deliberate step springs back (200% + and − dead in the portfolio, a lone wheel notch or a 1.3x pinch does nothing),
and a pinch or wheel frames a column differently from its link (header above the map). The next build: one frame
function every route ends on, a directional rest (past ~8% goes on to the next landing, + / − step exactly one), the
address and Undo restoring exactly the place they recorded; cards sized to their content and named at one size per
depth; chips that always say something.

## Status, round ten (after the build)
Fixed in three streams and merged:
- Every route to a landing (link, reload, search, crumb, double tap, pinch, wheel, + and −, arrows, Undo) ends on
  that landing's link frame. Zoom at rest is directional on narrow maps; + and −, a lone notch step one landing. The
  desktop wheel enters a product at about 40% of the stage's short side. `in=` is the place and `at=` the selection.
- Closed epics end in their bar and count; continuations read "0 of 3 done · 1 here"; a phone's epic landing reads
  its items at 16–18 px with their feet; columns in a product read by width share one name size; a cut card keeps a
  label; the 12-team program at 1440 is a 3 x 4 grid; feet and dates read at 12 px on wide stages.
- Chips show a verb and about 14 characters or "+1 link"; Redo has its notice; the phone notice sits in an open sheet.
Not done: 1920 Atlas Payments' rows end above the card's foot; 390 epic items read at 16 px, not 18.

# Round eleven, 2026-12-03

## Scores
Opus 8.6, Fable 9.0, Neon 9.2, Astra 8.8. Fable and Neon reach 9: one frame per landing holds by every navigation
route and the phone looks designed. Opus and Astra stay under it for one reason: the flows that move a card or
replay a change (Mark done, Drop, Undo, Redo, a groomer change, a reduced-motion jump) still compute their own camera
and can rest on no landing, with stage past a place's edge or a blank card. The next build: every rest after a data
change lands on a landing (the recorded one, else the card's new column), the Undo chain keeps the root change's
place, a resting frame always repaints and updates Details, crumb and address; closed epics sized to what they show,
a 12 px text floor on phones, one name size per product on desktop; chips 12 px inside narrow maps.

## Status, round eleven (after the build)
Fixed in three streams and merged, plus one fix found when joining them:
- Every rest after a change (Mark done, Drop, move, Undo, Redo, a groomer change) is a landing's link frame; a place
  larger than the map never shows stage past its edge. The Undo chain keeps where its first change was made, also
  after a reload. An instant (reduced-motion) zoom paints and names its landing at once; a lone notch steps at once;
  + enters what you point at; on a desktop a column becomes the place at 0.4 of the stage's short side.
- Closed epics fold to name, bar and count at product and column landings and open at their own; open faces on
  phones read at 12 px or more; one name size per desktop product; cut cards keep a pinned label.
- Chips 12 px inside narrow maps; item chips say "blocks:" or "waits on:"; "+1 link" opens Details on the link; a
  phone shows the groomer's change for 6 s.
- Found when joining: a neighbour's name could flare above the place's for a frame while the place changed mid-wheel
  (the cap was computed, not read from what the place drew); it is now read from the drawn frame.

# Round twelve, 2026-12-03

## Scores
Opus 8.8, Fable 9.1, Neon 8.7, Astra 8.9. No seat found a camera P1: every rest is a link frame and Undo returns to
where the change was made. What holds three seats under 9 is what the map says and where: cut cards and headers
showing blank strips, link chips docked far from their source (or inside an open face, or on a selection ring), a
"+1 link" that jumps before saying what the link is, and notices that lose their point. The next build: anything
with 22 px visible is named; a chip sits at the nearest free spot to its source's exit or becomes a stub with no
line; every change you make has a notice with Undo that keeps its destination.

## Status, round twelve (after the build)
Fixed in three streams and merged:
- Every card or header band with 40 x 22 px on the map names itself (a pinned 13 px label where its own words do
  not); feet keep pace with names on items and epics; a continuation's foot drops "epic" before its home; folded
  epics are sized from their measured title.
- On narrow maps a chip docks beside the card its line leaves, clear of faces, bands and the selected ring, or that
  card says "+1 link" with no line; a stub's first tap shows the relation lit in Details, the second goes there.
- Every change you make (Mark done, Drop, Reopen, Move, Rename) has a notice with Undo; Ctrl+Z works from the Horizon
  select; the groomer's notice keeps its destination on phones and shows wherever the log is out of sight. The phone
  sheet keeps the selected card in sight; reduced motion is instant on desktop; a groomer's change keeps the view.
Not done: the 11-column program product laid four across; the 200% column head; the 320 open This week face's
empty room.

# Round thirteen, 2026-12-03

## Scores
Opus 9.0, Fable 9.0, Neon 9.2, Astra 8.9. Three seats reach 9; every round-twelve finding holds. Astra stays under it
for two P1s: Show on a groomer's Drop goes nowhere (and a groomer's goal edit has no notice), and a folded link's
first tap selects its source without naming both ends where you look. Fable, pushing free gestures, found the map
can be flicked or dragged off the stage entirely (P1) and that a wheel over a band can name a place you never
pointed at. Every seat asks for the 11-column program product laid four across. The next build: whatever the map
shows and wherever you leave it, you can tell where you are and how to get back; a link's two ends are named
together and every drawn line ends in a chip; a notice's Show always goes somewhere.

## Status, round thirteen (after the build)
Fixed in three streams and merged:
- Pan and fling keep the map on the stage with a rubber band; the wheel over a band stops at its column's landing;
  the place is re-picked after a drag or zoom-out. Desktop + and − are one landing per press.
- A groomer's Drop or goal edit gets a notice whose Show goes to its Changes entry or plan; someone else's move of
  the selected card is told and the selection follows. Rename notices give both names room; focus returns after
  Move, Undo and Redo.
- A link's two ends read as one sentence in Details; the second tap follows the focused relation; every drawn line
  ends in a chip or card; chips clear the painted ring; desktop chips dock beside their card.
- Narrow product landings draw 14-16 px names over 12 px feet; pinned labels keep eight characters or are not
  drawn; closed-epic summaries are whole or absent; the glow paces itself on slow renderers.
Not done, measured: the 11-column program product laid four across does not raise its names at 1440 (one size per
product, held by its longest name) and shrinks the portfolio's names, so it was not kept.

# Round fourteen, 2026-12-04

## Scores
Opus 9.0, Fable 9.1, Neon 9.4, Astra 8.9. Every round-thirteen finding holds; free gestures no longer lose the map.
Astra stays under 9 for two P1s: a groomer notice seen from another product opens that product's history, and a
free drag at 1920 can settle on coloured surfaces with no readable word. Opus's P1: when a groomer moves the selected
card away on a narrow map the view stays over the hole. Fable's P1 comes from data the samples lack: a 70+ character
name shrinks itself, or the whole product, below the type floors. The next build: wherever a change or a gesture
leaves you, you see something you can read, and it is the place you were told.

## Status, round fourteen (after the build)
Fixed in four streams and merged:
- A drag that settles with no name on the stage eases the shortest way to one; a change made elsewhere that takes
  the selected card out of the place re-rests the place's own frame; after a drag the place is the product shown;
  the wheel over a product's body stops at its landing; 200% columns land with two cards whole; desktop + selects
  an item and says "Nothing further in here" at its ceiling.
- A groomer notice seen from another product names that product and Show goes there first; focus lands on the shown
  card; a batch names the selected card; rename notices cut where the names differ; form errors clear as you type;
  phone dialogs have 44 px targets.
- A long name is cut over its foot and never shrinks its siblings or the product's shared size; desktop roadmap row
  cards grow into spare height (1920 program names 12 to 13.8 px); cut product cards keep bar and foot.
- A card reached by a link's chip draws its chips as a fresh load does; chips keep 8 px off the painted ring and
  align with their card; a lit relation reads as one sentence.
Not done: the 1440 program product's names stay at 11 px; 390 program portfolio feet stay at 10 px to keep goals;
the 390 epic landing's stub sits 4 px from the ring.

# Round fifteen, 2026-12-04

## Scores
Opus 9.1, Fable 8.9, Neon 9.6, Astra 8.9. Every round-fourteen finding holds, both of Astra's earlier blockers
included. Fable drops under 9 for a regression from round fourteen's wheel fix: a wheel-in over an ancestor's strip
or body at 1440 and 1920 now zooms out. Astra stays under it because Show on a card inside an epic does not draw the
card, and a quote search does not bring the matched quote into view and focus. The next build: a request to go
somewhere never goes backwards and always ends with the thing asked for in sight and in focus.

## Status, round fifteen (after the build)
Fixed in three streams and merged (full browser suite 1412 checks, 0 failures on the merged tree):
- A wheel notch in never zooms out: over an ancestor's strip, body or margin it holds and says "Point at a card to go
  further in"; at an item's ceiling it stays on that item. Show, a stub tap and a re-rest land on the nearest frame
  that draws the selected card (its epic's landing when it sits inside one); a groomer's drop re-rests; a drag rests
  with cards filling the map and names the product whose cards show on a near-tie.
- Show, a log Undo and a quote search focus what they bring whole in the visible panel; a quote hit opens Details on
  the matched quote, focused, so Enter opens the cited line. A rename keeps the head and the words that differ, with
  both full titles in its accessible name. The phone grip says kind and place; the notice has no lone "·"; New
  product reads "e.g. Harbor Notes" with themed inline errors; the "undone" pill is 12 px.
- A cut column draws all its cut cards in one style; phone product landings set goals and dates at 12 px; a card's
  "+1 link" stub tries 8 px off its border first.
Not done: after a drag the place may still go deeper than before (round fourteen's rule that a drag names the
product shown needs it); on a 320 phone the queue's map card still draws its first quote, not the one searched.

# Round sixteen, 2026-12-04

## Scores
Opus 9.1, Fable 9.2, Neon 9.7, Astra 8.9. Every round-fifteen finding holds; Fable fuzzed 1296 wheel notches and
none went out or sideways. Three seats are at or over 9. Astra stays at 8.9 for two P1s in the desktop minimap: a
jump into another product keeps the old product's card selected, and a click in empty minimap space leaves a blank
stage. Opus names one P1 shared with Astra: over the black margin at a landing the wheel says "Nothing further in
here". The next build: every way of moving ends somewhere true, with something readable, a selection that belongs
to the place, and a hint that tells the truth.

## Status, round sixteen (after the build)
Fixed in three streams and merged (full browser suite 1451 checks, 0 failures on the merged tree):
- A minimap click or drag that lands in another product clears the old selection and sets Details, Changes and the
  address from where it lands; a click on the minimap's black moves nothing; a minimap drag rests like a map drag,
  and Back returns to where it began. A held wheel notch over a margin says "Point at a card to go further in"
  without zooming first ("Nothing further in here" only at an item), and a notch in a card's padding goes into it.
  A drag names a product or column, an epic or item only when it covers half the stage, never deeper than before;
  a phone drag rests with cards over half the map, measured by the cards' exact area.
- Rename notices and change-log rows cut on whole words, keep the new name whole when it fits and say 'renamed
  to'; every route that focuses a Details row keeps the card's heading pinned whole; a phone crumb folds the parent
  to "…" before cutting the place's name.
- A cut card too narrow for a label shows its type icon or a faint tint, never an empty outline; a cut band's label
  grows to its title size up to 22 px; only painted frames keep chips away; relation lines keep 24 px off overlays;
  the phone first-visit line docks under the crumb.
Not done: the pinch wording at an item's ceiling is fixed by construction but has no check that fails on the old
build; the 390 portfolio rest after a drag sits against the right edge (whole, at its 52% maximum cover).

# Round seventeen, 2026-12-05

## Scores
Opus 9.1, Fable 8.9, Neon 9.8, Astra 8.8. The round-sixteen minimap click, margin wheel, cut-card and pinned-heading
fixes hold. Fable and Astra drop under 9 for the same kind of defect: after a move the place, selection, address and
hint disagree (a stage drag keeps a card selected outside the place, a minimap drag leaves the address behind, a
notch at a product landing pages sideways, the 200% wheel dives from a gap). Opus names a clipped 320 rename notice.
The next build: every move ends in one settle step that sets place, selection, address and notice together.

## Status, round seventeen (after the build)
Fixed in four streams and merged (each stream's full browser suite passed on its merged tree; the last, DRAG, on
the final tree with all four):
- Every move (map drag, flick, minimap click and drag, wheel, pinch, keys) ends in one settle step: the place is
  read off the stage where the view rests, a selection outside it is dropped, and the address is written from the
  same view. A link's `at` outside its `in` is ignored. A fast flick names what it shows; a whole column beats a cut
  one; a deep minimap drag lands as a click; desktop drags rest with cards over 30% of the stage.
- A wheel notch or pinch decides what it goes into once, before it moves, at every size: it never pages sideways,
  gaps and bands at 200% hold, the notice comes from the same decision, and keys and Escape clear it.
- A rename always reads `renamed "…" to "…"`, never clipped (three lines at 320); the log puts the whole new name
  on its own line; a searched second quote sits under a two-line heading; phone and 200% map notices sit in a line
  under the crumbs; the grip cuts on a word.
- Text cut for room ends on a whole word; a citation keeps "· line N" with its source; a link leaving the map stops
  24 px short of the map buttons and ends at a named chip.
Not done: link chip labels still cut inside words; an arrow key that moves the selection into another column still
aims at the old column; two suite checks flake under load (R7 K7, R16 back to portrait), on the old build too.

# Round eighteen, 2026-12-06

## Scores
Opus 9.2, Fable 8.9, Neon 9.7; Astra not run (its usage limit). Every round-seventeen finding holds, including 280
fuzzed mixed moves where place and address agree. Fable stays under 9 for one P1: after wheel, drag, pinch or a deep
link, Back flips between two places forever (the step up made by Back records a visit). Opus names two phone P1s: a
sideways swipe rests between columns, and a cut card can show its icon with no name. Smaller: a click outside the
place writes an address the app will not reopen; a pinch into an item says "Point at a card"; deep drags can rest
on bare ground; minimap drags depend on speed.
The next build: history and the address describe where the user has been and is (Back walks up, every written
address reopens the same), the phone swipes like a carousel, and no cut card or relation line is left unnamed.

## Status, round eighteen (after the build)
Fixed in four streams and one follow-up, merged (each stream's full browser suite passed on its merged tree; the
final tree passed every check):
- Back steps up without recording a visit, so it never flips between two places. A click or arrow into another
  column or product names the place it lands in, and every written address reopens the same view; a selection on
  the portfolio is written `?in=all&at=…`, so it reopens the portfolio with that card selected.
- A phone swipe rests like a carousel on one whole column. A pinch decides its target as the wheel does and says
  the same thing; a held notch repeats its notice. A minimap drag follows the pointer one to one at any speed;
  desktop drags rest on cards, not bare ground.
- A cut card names itself in whole words before it falls back to an icon; a relation line ends only at a card that
  shows its name; a single link's chip names its card, cut on a whole word; an epic whose items would be drawn too
  small stays folded.
- The desktop notice sits at the map's foot on two lines, a phone's on three; a rename cuts the old name first; the
  grip uses two lines under 360 px.
Not done: the foot notice can cover a peeking neighbour's name at 1440 product landings; a second, sharper
bitmap font was tried and reverted; R7 K7 and R16 back to portrait still flake under load.

# Round nineteen, 2026-12-07

## Scores
Opus 9.0, Fable 8.8, Neon 9.7; Astra not run (its usage limit). Every round-eighteen finding holds and every seat
calls the desktop a 9; small screens pull two seats down. Fable's P1: on a 390 phone any column shorter than the
screen loses its place on a 30-40 px touch (59 of 150 small drags change the column). Opus's P1s: a notice paints a
white band at the map's foot at 200% and 390, and the phone portfolio drifts sideways and never returns. Neon and
Opus both find a click or arrow from inside an epic or item to a card outside it keeps the old place. Smaller:
double-clicking the current place records a dead visit; Back still mixes walking up with history; a reopened
address shows a different zoom than the live view; chips touch card borders at 200%.
The next build: a small touch on a phone keeps you where you are, the notice never moves the map, and every place
has one place, one picture and one address.

## Status, round nineteen (after the build)
Fixed in three streams and merged (the last, MOVE, ran the full browser suite on the final tree with all three:
1582 checks, all passed):
- A small touch on a phone keeps you where you are: a swipe starts from the page the finger came down on, moves
  sideways past 25% or a flick, and leaves a column vertically only once its foot is past mid-map (small drags from
  every landing that changed the column: 59 of 150 before, 0 now). The phone portfolio springs back to its landing;
  a swipe that rests on one item names it. A desktop drag that rests on bare ground eases until a card is whole.
- A click or arrow out of the place moves the place to the card holding the selection, and the view settles on
  that place's frame, so live and reopened views match. Back only climbs; Escape's step out and Fit no longer leave
  a way back down except Forward; a double-click on the place records nothing; `?in=all&at=` reveals its product.
- The white strip under a notice was Chromium's software compositor dropping the map under a fully opaque layer;
  the notice is now 98% opaque and the strip is gone. Chips keep 6 px off card edges; a lone folded epic lists its
  items; an empty column says "Nothing here yet".
Not done: the phone fuzz covers one of the program's twelve products; nothing was tried on a real phone; R7 K7
still flakes under load.

# Round twenty, 2026-12-07

## Scores
Opus 8.8, Fable 8.7, Neon 9.7; Astra not run (its usage limit). Every round-nineteen finding holds (0 of 150 short
column drags change the column, 216 of 216 fuzzed moves reopen the same, no white strip) and every seat calls the
desktop a 9. Both Opus and Fable fall back on the phone one level up: with a product or the portfolio as the place, a
5 px touch slides the view, a 23 px touch changes the product, a sideways nudge leaves it off-centre, and upward
swipes throw the view back up so a long product's foot is out of reach. Neon and Fable: a breadcrumb or minimap move
still lets Back go down again.
Third round running that a phone fix at one level exposed the same defect one level up. The next build replaces the
level-by-level patches with one phone touch model for every kind of place (no rest behind where the drag began,
free clamped scrolling in a tall place, a carousel only for columns), fuzzed as a whole and in drag sequences.

## Status, round twenty (after the build)
Fixed in three streams and merged; the full browser suite on the merged tree passed in one run, 1612 checks:
- One phone touch model: a table per place kind (portfolio, product, column, epic, item) drives every phone drag.
  No rest is further back than where the drag began; a one-page place springs back sideways; a tall place scrolls
  clamped to its top and foot and gives way only once its foot is past mid-map; columns, epics and items keep the
  carousel, and a flick needs 48 px. Small drags of 5, 23 and 40 px from all 145 program landings and every sample
  landing, at 390 and 320: none moved. Desktop item drags rest on a landing with a card whole.
- Every Back press is a step up: an ancestor crumb steps up in place, a minimap move drops the visits at or below
  it, a jump across is never undone sideways, and Forward keeps the floor (18 fuzz runs, every Back strictly
  shallower). At a place's own zoom an arrow rests where its address reopens.
- On a phone or at 200% a notice moves the view down rather than cover the place's name; stubs keep 6 px off cards
  at every desktop size; a folded epic's lone link sits beside its name; an empty Later says one line; a phone
  column keeps one text size from rest to rest.
Changed rules: the map's Back no longer returns sideways after a chip link or a double-click across (the browser's
Back still does). Not done: nothing tried on a real phone; under heavy machine load Chromium pages crash mid-suite.

# Round twenty-one, 2026-12-08

## Scores
Opus 8.9, Fable 9.0, Neon 9.7; Astra not run (its usage limit). The phone holds for the first time in three rounds:
Opus's 588 small drags from every sample landing and Fable's 437 upward swipes and 130 random swipes moved nothing
the wrong way; Back only climbs under every route both tried. Opus stays under 9 on one desktop route: a drag from an
epic resting at item zoom lands in the column without changing zoom, every card cut, and the address reopens
differently (12 of 72 random desktop drags rested with no whole card, all after an earlier drag left the view at item
zoom). Fable and Neon: the notice's room is not made at 200% after a wheel, during a flying hold-back, or after a
tap dismisses it. Neon: a 200% drag off an open item lands on its column in the wrong build. Smaller: a scrolled
phone column's empty band, cut cards drawn smaller, a groomer notice outliving its undo, "pinch out" copy.

## Status, round twenty-one (after the build)
Fixed in three streams and one follow-up, merged; the full browser suite on the merged tree passed, 1633 checks:
- A desktop or 200% drag that leaves its place, or its zoom, rests on that place's landing as its address reopens
  it, with a card whole clear of the minimap, and never on an empty column. A seeded fuzz of 104 rests from six
  starts at 1440, 1920 and 200% went from 14 with no whole card to none. A drag within its own place at its own
  zoom stays a scroll, now held over the place: never past its foot, never cutting a place that fits across.
- Phone: a quick flick from a tall product's foot goes on, a sideways swipe never glides down, a live change under
  a finger leaves the touch where it was.
- A docked notice gets its room on every path (wheel at the ceiling, flight, finger, minimap) and gives it back; no
  word is drawn under it. The ceiling notice lasts 4 s, goes at the next touch and says "pinch in"; a groomer notice
  goes when its change is undone; after Undo the restored card rests clear of the notice.
- A scrolled phone column keeps its name at band size in a line stuck to the map's top; foot-cut cards keep their
  whole card's size and icon; a long name steps down to nine tenths before leaving a line blank.
Not done: nothing tried on a real phone; the room made for the Undo notice is not given back when it goes.

# Round twenty-two, 2026-12-09

## Scores
Opus 9.1, Fable 8.9, Neon 9.8; Astra not run (its usage limit). Opus clears 9 for the first time: 72 of 72 random
desktop drags and 108 mixed inputs rest with a card whole. Fable rechecks every round-twenty-one fix as fixed but
finds one new defect: a live change arriving while the map rests scrolled inside a column or epic swaps the place,
crumb, address and Details to another card while the camera stays (9 of 40 scrolled rests, every size). Neon finds
the same root from the other side: a rest reached by a phone swipe or a 200% drag leaves the aim on the old place,
so a notice there makes no room. Smaller: link pills pushed onto a card's border under a notice, the minimap over a
neighbour's name, a half-empty 1440 portfolio, an empty item face, a phone column past its band with no name, a
chip crowding an epic's name, no hint of the phone carousel's neighbours, a few copy and size nits.

## Status, round twenty-two (after the build)
Fixed in three streams, merged; the full browser suite on the merged tree passed 1667 checks with one timing check
(a 320 rename notice) that passed when its block was rerun:
- Where the view rests is the place, however it got there: a drag, swipe or held scroll rests as an aim, so a live
  change under a scrolled view keeps its place, crumb and address (0 of 20 rests swapped, was 4 of 10), and a notice
  at a swiped or dragged rest makes its room. An Undo notice gives its room back as it goes; your own notice lasts
  8 s on a phone and at 200%, and a groomer's notice waits behind it.
- A notice keeps room for an item's top link chip; the minimap fades over names; a phone column past its band keeps
  one stuck name line; an epic's chip keeps off its name; phone links run in the gutter; a foot-cut product keeps
  its siblings' size; one summary size per landing; no dot left hanging at a line break.
- Three or fewer products lie in one row with a line of what their columns hold; an item no quote cites says so on
  its face; a phone column shows its neighbours as dots in the grip; a desktop landing dims the column its edge cuts.
Not done: a go-to's eased view still names cards by index across a live change; This month's goal can't take a
second line at 390; the 1440 portfolio row fills a fifth of the stage's height.

# Round twenty-three, 2026-12-10

## Scores
Opus 8.9, Fable 8.9, Astra 8.8, Neon 9.5. Astra ran again for the first time since round seventeen. Every seat
rechecks round twenty-two's fixes as fixed (0 of 64 scrolled rests swap place under a live change; notices queue,
make and give back room) but each finds a new defect on a path the fixes did not cover. Astra: a search flight that
a live change lands on mid-flight opens another card, and an open search keeps a dropped item. Opus: a phone item
under a groomer notice gets no room and its foot chip jumps into the card; an Undo notice goes stale after an undo
made elsewhere and its 409 toast stacks on it. Fable: an 8 px drag on a desktop epic or item landing leaves the
place and zooms out two to three times (15-18 of 35 nudges at 1280-1680). Neon: the frame loop can throw while a
live change re-lays the map. Smaller: grip dots crowd a quarter's name at 390, blank in portfolio cards, the reader
covering the open card, neighbour columns not dimmed, a few chips and insets.

## Status, round twenty-three (after the build)
Fixed in two streams, merged; the full browser suite on the merged tree passed 1699 checks. A chosen card is named by
id, so a live change mid-flight, at rest or mid-ease ends on it; an open search follows the backlog; every change's
Undo notice makes its room (also over a phone item) and turns to "Undone … Redo" when undone elsewhere; an 8 px drag
keeps the place; a live change can no longer stop the frame loop. Portfolio cards show a strip of mini cards per
column; neighbours of a column or epic place recede; a long phone grip name keeps its row; the reader eases the open
item out from under it; Fit is off on the portfolio.

# Round twenty-four, 2026-12-11 (the last round)

## Scores
Neon 9.7, Opus 9.0, Fable 9.0, Astra 8.8. Three of four seats at 9 or above; the owner capped the loop here. Every
seat rechecks round twenty-three's fixes as fixed. Still open, ranked by the seats:
- A desktop drag of 30 px or more on an epic or item landing leaves the place and zooms out at 1280-1680, while 1920
  keeps even 160 px (Opus, Fable P1): one rule at every width is wanted.
- A live change between the two clicks of a double-click opens another card (Astra P1).
- Opening Details on the 390 program portfolio shrinks the cards until no team name shows (Astra P1).
- After the transcript closes the item keeps its shifted frame; a notice can disagree with the log after an undo and
  redo arrive in one refresh; 390 program goals under two-line names are cut; neighbours recede too little; empty
  desktop item faces at epic landings; a tall empty phone item with no quotes; the 1440 portfolio has no strip.
