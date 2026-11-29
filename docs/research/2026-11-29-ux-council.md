# UX/UI council on the game-like viewer, 2026-11-29

Three independent audits of the restyled viewer at `ab98b55` (zoom-in-architecture's night map, "a bit game like"):
Opus 5.5 (chair), Fable 5.2 and Codex (gpt-6.2-astra, xhigh). Each seat drove its own fake backlog stack (Harbor
Notes, Ledgerly, Trailhead) with real mouse, wheel, touch and keyboard input through Playwright, at 1440×900 and
1920×1080 at DPR 2, 200% zoom (720×450 CSS px), 390×844 and 320×568 with touch, and reduced motion, and compared it
with zoom-in-architecture's viewer. None saw the others' reports. Reports, scripts and about 170 screenshots are
working files in `<council folder>/` and are not committed.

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
