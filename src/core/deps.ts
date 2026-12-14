// Dependencies between items, within a product and across products (Astra 6.3, proposal D and rank 8). An item's
// `blockedBy` names what it waits on: an item of its own product by its id ("it-ware-1-1"), or another product's item as
// "<productId>/<itemId>" ("atlas-payments/it-paym-1-1"). Pure: the server's boundary (validate.ts), the brief, the map's
// Follow blockers and the disappearing lock all read the same graph.
import type { Change, Item, ItemId, ItemRef, ProductId, ProductState } from './types.ts'
import { horizonOrder } from './horizon.ts'

/** The item a ref names. */
export interface Target { productId: ProductId; id: ItemId }

/** The item `ref` names, read from product `home`. */
export function targetOf(home: ProductId, ref: ItemRef): Target {
  const k = ref.indexOf('/')
  return k < 0 ? { productId: home, id: ref } : { productId: ref.slice(0, k), id: ref.slice(k + 1) }
}

/** How product `home` names target `t`: its bare id when it is home's own, else qualified. */
export const refTo = (home: ProductId, t: Target): ItemRef => (t.productId === home ? t.id : `${t.productId}/${t.id}`)

/** Whether `ref` names another product's item. */
export const isForeign = (ref: ItemRef) => ref.includes('/')

/** One item with the product it is in. */
export interface Dep { st: ProductState; it: Item }

const keyOf = (pid: ProductId, id: ItemId) => `${pid}/${id}`
export const depKey = (d: Dep) => keyOf(d.st.product.id, d.it.id)

/** Every product's items as one graph of who waits on whom, resolved both ways. */
export class Deps {
  private byKey = new Map<string, Dep>()
  private waiters = new Map<string, Dep[]>()

  constructor(states: Iterable<ProductState>) {
    const all = [...states]
    for (const st of all) for (const it of st.items) this.byKey.set(keyOf(st.product.id, it.id), { st, it })
    for (const d of this.byKey.values()) for (const b of this.blockers(d)) {
      const k = depKey(b)
      this.waiters.set(k, [...(this.waiters.get(k) ?? []), d])
    }
  }

  get(t: Target): Dep | undefined { return this.byKey.get(keyOf(t.productId, t.id)) }
  find(productId: ProductId, id: ItemId): Dep | undefined { return this.byKey.get(keyOf(productId, id)) }

  /** What `d` names in its blockedBy, whatever their status; a ref to nothing is skipped (the boundary refuses those). */
  blockers(d: Dep): Dep[] {
    return d.it.blockedBy.map(r => this.get(targetOf(d.st.product.id, r))).filter((x): x is Dep => !!x)
  }
  /** The open items an open `d` waits on: what keeps it locked. None for a finished or dropped item. */
  openBlockers(d: Dep): Dep[] {
    return d.it.status === 'open' ? this.blockers(d).filter(b => b.it.status === 'open') : []
  }
  /** The open items `d` names, whatever its own status: for a done item, the prerequisites it was finished past. */
  openNamed(d: Dep): Dep[] { return this.blockers(d).filter(b => b.it.status === 'open') }
  /** The items that name `d` in their blockedBy, whatever their status. */
  dependents(d: Dep): Dep[] { return this.waiters.get(depKey(d)) ?? [] }
  /** The open items `d` keeps locked while it is open. */
  openDependents(d: Dep): Dep[] { return d.it.status === 'open' ? this.dependents(d).filter(w => w.it.status === 'open') : [] }

  /**
   * The one answer every view gives about an item's dependencies (Astra 6.3 review 2, rank 1): Plan, the map's cards,
   * Details, search, the brief, routes, Compare and the change log all read it, so none counts only its own product's
   * work. An item no product holds stands alone.
   */
  standing(productId: ProductId, id: ItemId): Standing {
    const d = this.find(productId, id)
    return d ? { named: this.blockers(d), waitsOn: this.openBlockers(d), holds: this.openDependents(d) } : { named: [], waitsOn: [], holds: [] }
  }
}

/** Where an item stands in the graph, read across every product. */
export interface Standing {
  /** What its blockedBy names, in any product and any status, in its order. */
  named: Dep[]
  /** The open items it waits on, in any product: what its lock counts. None for a finished or dropped item. */
  waitsOn: Dep[]
  /** The open items waiting on it, in any product: what finishing it moves. None unless it is open. */
  holds: Dep[]
}

/** Where a stop of a route stands: ready to start (waits on nothing open), waiting on open work, or finished. */
export type StopState = 'ready' | 'waiting' | 'done'

export interface Stop {
  dep: Dep
  /** The longest run of links from the route's first items to it: 0 for them. */
  depth: number
  state: StopState
  /** The open items it waits on, in the route or not. */
  waitsOn: Dep[]
}

/** A link of a route that leaves the product it is drawn in: a stop that waits on, or blocks, another product's item. */
export interface Beyond { stop: Dep; other: Dep; way: 'waits' | 'blocks' }

/**
 * The route Follow blockers draws from one item: the first open items to unblock (`first`: the open items it waits on,
 * through any number of links, that wait on nothing open themselves; the item itself when it waits on nothing) and
 * every open item waiting on them, in order upstream first. Within a product (`home` set) a link to another product's
 * item is not followed but kept in `beyond`; across products (`home` null) every link is followed.
 */
export interface Route {
  home: ProductId | null
  stops: Stop[]
  /** Blocker to dependent, as indices into `stops`. */
  links: [number, number][]
  first: Dep[]
  /** The open This week and This month items waiting on `first`, directly or through others: the commitments affected. */
  commitments: number
  /** The other open items waiting on `first`. */
  others: number
  beyond: Beyond[]
}

export function routeOf(deps: Deps, start: Dep, across: boolean): Route {
  const home = across ? null : start.st.product.id
  const inScope = (d: Dep) => !home || d.st.product.id === home
  const up = (d: Dep) => deps.openBlockers(d).filter(inScope)
  const down = (d: Dep) => deps.openDependents(d).filter(inScope)
  // The first items: walk up from the start; each item that waits on nothing open in scope is one.
  const first = new Map<string, Dep>(), seen = new Set<string>([depKey(start)])
  const climb = (d: Dep) => {
    const ups = up(d)
    if (!ups.length) { first.set(depKey(d), d); return }
    for (const u of ups) if (!seen.has(depKey(u))) { seen.add(depKey(u)); climb(u) }
  }
  climb(start)
  // Everything waiting on them, by the longest run of links from a first item (a cycle stops at a visit already made).
  const depth = new Map<string, number>(), at = new Map<string, Dep>()
  const queue: Dep[] = [...first.values()]
  for (const f of queue) { depth.set(depKey(f), 0); at.set(depKey(f), f) }
  for (let k = 0; k < queue.length && k < 10000; k++) {
    const d = queue[k], n = depth.get(depKey(d))!
    for (const w of down(d)) {
      const kw = depKey(w)
      if ((depth.get(kw) ?? -1) >= n + 1 || n + 1 > at.size + 1) continue
      depth.set(kw, n + 1); at.set(kw, w); queue.push(w)
    }
  }
  const order = (a: Dep, b: Dep) => (depth.get(depKey(a))! - depth.get(depKey(b))!)
    || (a.st.product.id === start.st.product.id ? 0 : 1) - (b.st.product.id === start.st.product.id ? 0 : 1)
    || horizonOrder(a.it.horizon, b.it.horizon) || a.it.rank - b.it.rank || a.it.title.localeCompare(b.it.title, undefined, { numeric: true })
  const list = [...at.values()].sort(order)
  const index = new Map(list.map((d, k) => [depKey(d), k]))
  const stops: Stop[] = list.map(dep => {
    const waitsOn = deps.openBlockers(dep)
    return { dep, depth: depth.get(depKey(dep))!, state: dep.it.status !== 'open' ? 'done' : waitsOn.length ? 'waiting' : 'ready', waitsOn }
  })
  const links: [number, number][] = []
  for (const [k, s] of stops.entries()) for (const b of up(s.dep)) { const j = index.get(depKey(b)); if (j != null) links.push([j, k]) }
  const beyond: Beyond[] = []
  if (home) for (const s of stops) {
    for (const o of deps.openBlockers(s.dep)) if (!inScope(o)) beyond.push({ stop: s.dep, other: o, way: 'waits' })
    for (const o of deps.openDependents(s.dep)) if (!inScope(o)) beyond.push({ stop: s.dep, other: o, way: 'blocks' })
  }
  const waiting = stops.filter(s => s.depth > 0).map(s => s.dep.it)
  const commitments = waiting.filter(it => it.horizon === 'week' || it.horizon === 'month').length
  return { home, stops, links, first: [...first.values()], commitments, others: waiting.length - commitments, beyond }
}

/** Whether Follow blockers has anything to show from `d`: it waits on open work, or open work waits on it. */
export const hasRoute = (deps: Deps, d: Dep) => deps.openBlockers(d).length > 0 || deps.openDependents(d).length > 0

/**
 * What finishing a blocker did to the items waiting on it: those that can start now, those that still wait on other open
 * work, and the blocker's own prerequisites still open (`overrode`: it was marked done anyway, core/finish.ts).
 */
export interface Unlock { blocker: Dep; opened: Dep[]; still: { dep: Dep; waitsOn: Dep[] }[]; overrode: Dep[] }

/**
 * The blockers finished between two readings of the portfolio, each with the open items that waited on it: those that
 * wait on nothing open any more (their lock opens) and those that still wait on other open work (theirs stays shut).
 */
export function unlocks(before: Deps, after: Deps, states: Iterable<ProductState>): Unlock[] {
  const out: Unlock[] = []
  for (const st of states) for (const it of st.items) {
    if (it.status !== 'done') continue
    const was = before.find(st.product.id, it.id)
    if (!was || was.it.status !== 'open') continue
    const now = after.find(st.product.id, it.id)!
    const waiting = after.dependents(now).filter(w => w.it.status === 'open')
    if (!waiting.length) continue
    const opened: Dep[] = [], still: Unlock['still'] = []
    for (const w of waiting) {
      const waitsOn = after.openBlockers(w)
      if (waitsOn.length) still.push({ dep: w, waitsOn })
      else opened.push(w)
    }
    out.push({ blocker: now, opened, still, overrode: after.openNamed(now) })
  }
  return out
}

/** A name for an item seen from product `home`: its title, and its product's name first where that is another product. */
export const nameFrom = (home: ProductId | null, d: Dep) => (home === d.st.product.id ? d.it.title : `${d.st.product.name}: ${d.it.title}`)

/** Where the log recorded a link: when, by whom and the reason given. */
export interface LinkRecord { at: string; actor: Change['actor']; reason: string }

/**
 * The change in `st`'s log, not undone, that made item `id` wait on `ref` (created it so, or added the link); null when
 * none did. What opens up? names it beside the link it explains.
 */
export function linkRecord(st: ProductState, id: ItemId, ref: ItemRef): LinkRecord | null {
  for (const c of [...st.changes].reverse()) {
    if (c.undoneBy != null || c.undoes != null) continue
    for (const op of c.ops) {
      const made = op.op === 'item.create' ? op.item.id === id && op.item.blockedBy.includes(ref)
        : op.op === 'item.update' && op.id === id && !!op.after.blockedBy?.includes(ref) && !op.before.blockedBy?.includes(ref)
      if (made) return { at: c.at, actor: c.actor, reason: c.reason }
    }
  }
  return null
}
