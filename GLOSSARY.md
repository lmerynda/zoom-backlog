# Glossary

- **Product**: one thing with its own backlog (a game, an app, a tool).
- **Slot**: a product's place on the portfolio, a whole number in reading order (0 first). It keeps its slot until it is
  moved; a new product takes the next free one. Its **mark** is its symbol and accent, fixed by the order products were created.
- **Source**: material added to a product: a meeting transcript, notes or a document. Immutable; cited by line.
- **Evidence**: a quote from a source, by line range, that a backlog item or plan rests on.
- **Item**: a unit of backlog work. An **epic** is an item that groups other items.
- **Horizon**: where open work sits: **week** (the next 7 days), **month** (the next 30 days), a **quarter** of the
  roadmap (a calendar quarter such as `2027-Q3`, read "Q3 2027"), or **later** (wanted, not scheduled).
- **Decision trail**: why a card exists, as one line of time: the quotes it rests on where and when they were said, with
  their speakers, and what the change log did with it, then where it is now; where the periods differ, how the
  **timing changed** heads it. Read backwards, a cited line's **references**: every item and goal it supports.
- **Item page**: an item read as one composed page over the map and the inspector (W): its place, name, standing, what
  done looks like, its decision trail, and what it needs and releases.
- **Commitment**: where an item is planned (a horizon). The trail compares what each quote said with what each change
  set and where the item is now, each in its own voice: **said** (a quote naming its quarter outright), **interpreted**
  (a horizon read out of a quote's relative words, "this sprint" as This week) and **recorded** (set by a change).
- **Footprint**: every item and goal citing one source, lit on the map from the product's Material.
- **Timeline**: a product's columns as the map draws them, time left to right: the **Now group** (This week and This
  month), the **quarter axis** (every quarter from the next to the last scheduled; an empty one between is a **gap**,
  drawn narrow and labelled "Nothing planned"), and the **shelf** under it (Later and Done).
- **History layer**: a product's Done, folded by default to its count ("3 items and 1 epic finished") and unfolded in
  place when gone into, or when a finished card is asked for.
- **First run**: what a product with nothing planned in it opens on: "Start with a conversation", then its material's
  state while it waits for a groom pass, then, once the whole first pass has landed, its **story**: a page over the map
  reading each cited sentence beside what it became, told again from Material's What it became at any time.
- **Sample**: a bundled meeting and the plan a groom pass would make of it, written ahead of time, kept apart from your
  own work (search, Recent changes and the portfolio's risk leave it out unless you are in it), shown in this browser
  only and removable; never sent to the server, never groomed live.
- **Lesson**: a one-line tip over the map's top teaching a gesture the first time it is useful, shown once.
- **Compare**: a second product's roadmap pinned under a product's, under one calendar, over the map.
- **Travel**: the motion to somewhere far: up to a view that holds both ends, then down into the destination.
- **Blocker**: an open item another item waits on (its `blockedBy`), in the same product or, named
  `<product>/<item>`, in another: a **cross-product link**. The waiting item is **locked** while any blocker is open.
- **Plan**: the goal statement for the week or month horizon, with the window it covers.
- **Plan view** ("Plan" in a phone's bottom bar): the place the map shows, read as a page that scrolls down, in step
  with the map both ways. Not a plan in the sense above, though a product's Plan view leads with its This week plan.
  A phone's **front door**: a first visit opens on it.
- **Pane**: what a phone or a 200% window shows at a time, from its bottom bar: the map, a phone's Plan view, or at
  200% Details, Evidence, Edit or Changes laid over the map. A phone's **sheet** (Details and Changes under the map)
  is folded, half or full.
- **Change**: one logged, undoable edit to a product's backlog, made by the user or the groomer.
- **Groomer**: the Claude Code skill that reads new sources and keeps items and plans crisp.
- **Groom pass**: one run of the groomer over a product; its changes share a run id. The change log shows one as a
  **pass card**: a summary of the pass, a "+" line per change and its changes, each with its own Undo, on Expand.
- **Review chip**: the chip over the map that says a groom pass is arriving, then that it has landed, with Review on map.
- **Replay**: the map folded to before a set of changes, then stepped through them in order with each reason, a
  playhead and an Undo per step, as **history**: a scene of its own, read only, left by Return to live. Review on map
  replays a pass; **Rewind** replays the last 7 days of a product and ends in what it finished, committed to, made
  possible and left waiting; work first recorded as already done is named apart.
- **Scene**: what owns the map besides the map itself: a route (Follow blockers, What opens up?) or history, one at a time (`src/ui/stage.ts`).
- **Route**: what Follow blockers lays out on the map from an item: the first items to unblock and every open item
  waiting on them, upstream first, within the item's product. Across products the chain is What opens up?.
- **What opens up?**: the consequence of finishing one item, shown before anything changes: the map recedes and the
  items concerned stand out of it by name, each with its team's mark. Its **immediate release** is the open items that
  wait on nothing else open once it is finished ("Would become ready", then "Ready now" once it is done); the rest of
  its **downstream** still waits, each naming on what.
- **Brief**: what the portfolio says first with nothing selected: the move that frees the most near-term work, then the week's risk, the next
  moves, ended plans, the groomer's changes since the last visit and material not yet groomed. Its commitments are the
  open This week and This month items; one is **blocked** while it waits on open work in any product. On a desktop it is
  the **brief band** across the top of the portfolio's map.
- **Move**: an open item that waits on nothing open, read as the work to start: of the **near-term commitments** waiting
  on it through any number of links, those that **would become ready** when it is done (it is the only open thing they
  wait on), and apart from them the **later roadmap items** (open, beyond This month) it also holds. Moves are ranked by
  release, never by value or urgency; the headline's **basis** says so, and names the move itself and each of its
  commitments whose plans ended ("Timing needs confirmation: …").
- **Population**: everything an aggregate row of the brief counts (blocked commitments, ended plans, the groomer's
  changes, ungroomed sources), listed in place of choosing one of them.
- **Risk** (the week's): every blocked This week item, then every blocked This month item, counted whole; the products'
  "N blocked" add up to its This week count. Its row opens its population, those items listed by team.
- **Mark done anyway**: finishing an item that still waits on open work: an override of its prerequisites, named before
  it acts and recorded in the change's reason; the item is then **recorded complete with open prerequisites**. An item that waits on nothing open has Mark done.
- **Inspector**: a desktop's Details beside the map, shown by itself only for a card deeper than a product; the panel
  button over the map's zoom controls or I shows or hides it.
- **Place**: the card the map view is in (the portfolio, a product, a column, an epic or an item), named by the crumbs and
  by the address's `in`.
- **Investigation step**: a go-to that follows a reference rather than the map's nesting: a link's chip or row, a
  citation's Open on map, a route's destination, a search pick, a brief row or a blocked commitment; opening a route
  is one too, its destination the route itself. It keeps the **investigation** it left (the place and
  selection, the route or forecast up and the card chosen on it, the reader's line, the pane in front, the blocked
  commitments or Recent changes groups open, a phone sheet's height, the item's page and the **reading anchor**) on the history entry it leaves: one Back
  returns to all of it, Back named for it meanwhile ("Back to Design slotting preview"), and one Forward returns to where
  the step went (`src/zoom/places.ts`, `src/ui/inquiry.ts`). Moving about the map itself (going in, out, across) is
  **travel**, and Back climbs.
- **Reading anchor**: where a scrolled reading surface was being read, as an object rather than an offset: the first
  row, step or section in sight at its top and how far below the top it stood (`src/ui/anchor.ts`), on whichever surface
  was in front: the item's page, a phone's Plan or Details. Returning to an
  investigation puts it back there.
- **Settle**: the one step every move of the view ends in once nothing moves it: the place is read from where the view
  rests, a selection outside the place's column (or product) is let go, and the address is written from both.
