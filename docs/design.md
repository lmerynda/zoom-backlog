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

## Data shape
State is a fold over an append-only log of changes, one log per product. The log is the only thing written; items,
goals and the change history are all read from it. A change without a log entry cannot exist, and undo is a new entry.

```ts
type Horizon = 'week' | 'month' | 'later'          // where open work sits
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
  blockedBy: ItemId[]                               // drawn as edges between cards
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
ids exist, evidence quotes match their source lines (as zoom-in-architecture's `check` does for `file:line`), horizons
and statuses are known values, and `before` matches current state (so a groomer working from stale state is refused
and re-reads instead of overwriting the user's edit).

## Storage
`<data folder>` (outside the repo: transcripts are private and never go to GitHub):
`products.json`, and per product `<id>/log.jsonl` (one Change per line, appended with fsync).

## The groomer
A Claude Code skill (`.claude/skills/groom-backlog/SKILL.md`) plus a CLI (`scripts/backlog.mjs`) that talks to the server:
`state <product>`, `sources <product> --ungroomed`, `apply <product> <change.json>`. A pass reads new material and the
current backlog, then writes one change per decision (create, reword, merge, move between horizons, set the week and
month goals), each with evidence and a reason, and finally marks the sources groomed. Triggering it on a schedule is
standing automation and waits for the user's go.

## Zoom levels
1. Portfolio: one card per product, showing its week goal and how much material is not yet groomed.
2. Product: the week, month and later horizons side by side, each with its goal on top; the product's sources in a strip.
3. Horizon: its epics and loose items in rank order.
4. Epic: its items; `blockedBy` drawn as edges, as at every depth.
5. Item: summary, status and its evidence quotes.
6. Source: the transcript with the cited lines highlighted, reached from any evidence quote.

The change log is a side panel at every level, filtered to what is in view, with an Undo button per change.
