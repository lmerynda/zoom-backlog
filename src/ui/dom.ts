import type { Change, ChangeRequest, Evidence, ProductId } from '../core/types.ts'
import type { Backlog } from '../model.ts'
import type { Aggregate } from '../brief.ts'

type Kid = Node | string | null | false | undefined

/** Builds an element: `class`, `on…` handlers and attributes from props, then children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Record<string, unknown> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    // ARIA states are words: true and false are written out ("true", "false"), never dropped or left empty.
    if (k.startsWith('aria-') && typeof v === 'boolean') { el.setAttribute(k, String(v)); continue }
    if (v == null || v === false) continue
    if (k === 'class') el.className = String(v)
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener)
    else if (v === true) el.setAttribute(k, '')
    else el.setAttribute(k, String(v))
  }
  for (const kid of kids) if (kid != null && kid !== false) el.append(kid)
  return el
}

/** Drops the empty slots of a conditional child list. */
export const nodes = (list: Kid[]): (Node | string)[] => list.filter((x): x is Node | string => !!x)

export const clear = (el: Element) => { el.replaceChildren() }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "28 Nov, 14:05" from an ISO timestamp. */
export function when(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** What the panels need from the app; the app implements it. */
export interface Ctx {
  backlog: Backlog
  /** Select a card by node id (and fly to it when `fly`). */
  select(nodeId: string | null, fly?: boolean): void
  /** After the user moved a card (a move, Mark done, Reopen): selects it and shows it where it went, keeping the zoom where it can. */
  followMove(nodeId: string): void
  fly(nodeId: string): void
  /**
   * Follows a reference to card `nodeId` (a link, a route's destination) as an investigation step: the route and reader
   * up are put away, and one Back returns to them as they were (zoom/places.ts Inquiry).
   */
  step(nodeId: string): void
  /** A desktop's inspector reads a population of the brief at the portfolio (an aggregate row's), or the products again (null; ui/population.ts). */
  population(kind: Aggregate | null): void
  /** Before a card leaves the map (Drop): what to do once it has, the view easing to the landing of the card that held it. */
  leave(nodeId: string): () => void
  /** Opens the reader at a quote's lines; `from`, the quote it was opened from: the cited line opens where that quote was. */
  openReader(productId: ProductId, ev: Evidence, from?: HTMLElement): void
  openSource(productId: ProductId, sourceId: string): void
  /** Sends a user change; resolves to the change once applied, or null when it was not (a 409 or 422 shows a one-line notice). */
  send(productId: ProductId, req: ChangeRequest): Promise<Change | null>
  undo(productId: ProductId, seq: number): Promise<void>
  /** Undoes a change with no notice, no move of the map and no focus taken: for a view that keeps attention in place. */
  undoInPlace(productId: ProductId, seq: number): Promise<void>
  /** Replays on the map a product's changes `seqs` (a groom pass) from the log folded to just before them (ui/replay.ts). */
  replay(productId: ProductId, seqs: number[]): void
  addMaterial(productId: ProductId): void
  /** Opens Move product for a product: its place on the portfolio, with Undo. */
  moveProduct(productId: ProductId): void
  notice(text: string): void
  /** Brings item card `nodeId`'s decision trail forward: Details' "Why this exists", scrolled to and marked (W). */
  why(nodeId: string): void
  /** Pins a second product beneath product `productId` under the same calendar, over the map (ui/compare.ts). */
  compare(productId: ProductId): void
  /** Shows the sample meeting and its precomputed plan and goes into it (on), or takes it off the map (sample.ts). */
  sample(on: boolean): void
  /** Whether product `productId`'s Done is unfolded on the map (a history layer, folded by default). */
  historyOpen(productId: ProductId): boolean
  /** Unfolds (or folds) product `productId`'s Done in place: unfolded, the view goes to it. */
  setHistory(productId: ProductId, open: boolean): void
  /** Follow blockers (src/ui/follow.ts): the route through item card `nodeId` on the map, across products with `across`. */
  follow(nodeId: string, across?: boolean): void
  /** What opens up? (src/ui/opens.ts): what finishing item card `nodeId` releases and what stays blocked; again, puts it away. */
  opens(nodeId: string): void
  /** What source `sourceId` became (ui/story.ts): each cited line beside the goals and items made from it, over the map. */
  tellStory(productId: ProductId, sourceId: string): void
  /** Lights cards on the map (a meeting's footprint, a line's references): node or item ids; null clears. See src/ui/footprint.ts. */
  light(lit: Lit | null): void
}

/** Cards lit on the map and why: a meeting's footprint or a line's references; `pinned` keeps them lit until Escape or Clear. */
/**
 * What the map lights and why. `finished`: the lit cards that are finished work, and `shelf` the Done column holding them,
 * lit in their place where Done is folded and they are not drawn.
 */
export interface Lit { key: string; ids: string[]; label: string; pinned: boolean; finished: string[]; shelf: string }
