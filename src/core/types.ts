// The shared contract between the server, the groomer CLI and the viewer. See docs/design.md.

export type ProductId = string
export type SourceId = string
export type ItemId = string
/** A blockedBy entry: an item id of the same product, or `<productId>/<itemId>` for another product's item. */
export type ItemRef = string

/** A calendar quarter of a roadmap, such as '2027-Q3'. */
export type Quarter = `${number}-Q${1 | 2 | 3 | 4}`
export type Horizon = 'week' | 'month' | Quarter | 'later'
export type Status = 'open' | 'done' | 'dropped'
export type SourceKind = 'transcript' | 'notes' | 'document'
export type Actor = 'groomer' | 'user'

/**
 * `slot`: where the product sits on the portfolio, a place in reading order (core/portfolio.ts). Kept in products.json,
 * not in the product's log: it is the portfolio's arrangement, set when the product is created (the slot after the last
 * taken) and changed only by a move (POST /api/products/:id/slot).
 */
export interface Product { id: ProductId; name: string; vision: string; slot: number }

export interface Source {
  id: SourceId; productId: ProductId
  kind: SourceKind
  title: string; occurredOn: string
  addedAt: string; lines: string[]
}

export type SourceMeta = Omit<Source, 'lines'> & { lineCount: number; groomed: boolean }

export interface Evidence { sourceId: SourceId; from: number; to: number; quote: string }

export interface Item {
  id: ItemId; productId: ProductId
  parentId: ItemId | null
  kind: 'epic' | 'item'
  title: string; summary: string
  horizon: Horizon; status: Status; rank: number
  /** What it waits on: an item of this product by its id, or another product's as `<productId>/<itemId>` (core/deps.ts). */
  blockedBy: ItemRef[]
  evidence: Evidence[]
}

export interface HorizonPlan {
  horizon: 'week' | 'month'
  goal: string
  from: string; to: string
  evidence: Evidence[]
}

export type ItemFields = Omit<Item, 'id' | 'productId'>
/** What a product.update may change: its words. Its slot is the portfolio's, moved through its own call. */
export type ProductFields = Omit<Product, 'id' | 'slot'>

export type Op =
  | { op: 'product.update'; before: Partial<ProductFields>; after: Partial<ProductFields> }
  | { op: 'source.add'; source: Source }
  | { op: 'item.create'; item: Item }
  | { op: 'item.update'; id: ItemId; before: Partial<ItemFields>; after: Partial<ItemFields> }
  | { op: 'plan.set'; before: HorizonPlan | null; after: HorizonPlan | null }   // never both null; null after = the plan this undoes was the first
  | { op: 'source.groomed'; sourceIds: SourceId[] }

export interface Change {
  seq: number; at: string
  actor: Actor
  runId: string | null
  reason: string
  ops: Op[]
  undoes: number | null
  undoneBy: number | null   // set when read, from the later change that undoes this one; never stored
}

// What a client sends; the server assigns seq, at and undoes.
export interface ChangeRequest { actor: Actor; runId: string | null; reason: string; ops: Op[] }

export interface ProductState {
  product: Product
  items: Item[]
  plans: { week: HorizonPlan | null; month: HorizonPlan | null }
  sources: SourceMeta[]
  changes: Change[]          // newest last
}

export interface ProductSummary {
  product: Product
  weekGoal: string | null
  monthGoal: string | null
  openItems: number
  ungroomedSources: number
  lastChangeAt: string | null
}

// HTTP API (server/main.ts, port 5190; the viewer's Vite dev server on 5191 proxies /api to it):
//   GET  /api/products                              -> ProductSummary[]
//   POST /api/products            {name, vision}    -> Product
//   GET  /api/products/:id                          -> ProductState
//   GET  /api/products/:id/sources/:sourceId        -> Source
//   POST /api/products/:id/sources                  -> Change   (JSON {kind,title,occurredOn,text}, or a multipart
//                                                                 upload of .txt .md .vtt .srt; captions are stripped
//                                                                 of timestamps and cue numbers into plain lines)
//   POST /api/products/:id/changes  ChangeRequest   -> Change   (409 when a `before` no longer matches: re-read;
//                                                                 422 with a reason when anything else is invalid)
//   POST /api/products/:id/changes/:seq/undo        -> Change   (409 if already undone)
//   POST /api/products/:id/slot   {slot}            -> Product[] (every product, in reading order: the product moved to
//                                                                 the slot, and one that held it, if any, moved to the
//                                                                 product's old slot; 422 for a slot that is not a whole
//                                                                 number from 0 to 255)
//   GET  /api/events                                -> text/event-stream; `data: {"productId":..,"seq":..}` per change,
//                                                      and `data: {"products":true}` when a product is created or moved
