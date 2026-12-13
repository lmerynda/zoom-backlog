// The weekly brief: what the portfolio's opening screen says first, so a morning visit answers "where does my attention
// belong?" (Astra 6.3 review, proposal A). Derived only from what the backlogs hold: blocked commitments and the
// first open item each waits on, plans whose window has ended, the groomer's changes since the last visit, and
// material not yet groomed. Pure: the date and the last visit come in.
import type { Item, Product, ProductId, ProductState } from './core/types.ts'
import { dayText, horizonName, planEnded } from './core/horizon.ts'
import { horizonNodeId, itemId } from './model.ts'
import { Deps, depKey, openBlockerCount, type Dep } from './core/deps.ts'

/** One open item, with its product. */
export interface Ref { productId: ProductId; product: string; id: string; title: string; horizon: Item['horizon'] }

/**
 * A dependency chain: the first open item that can be worked on now (`upstream`: open, waiting on nothing open), and
 * the commitments (open This week and This month items) that wait on it, directly or through other open items.
 */
export interface Chain { upstream: Ref; waiting: Ref[] }

/** What a row of the brief is about. */
export type RowKind = 'chain' | 'blocked' | 'ended' | 'changes' | 'material'

/** A line of the brief and the card it goes to on the map (a node id). */
export interface Row { kind: RowKind; text: string; target: string }

export interface Brief {
  /** The one sentence said first: the top chain, else the calm state. */
  headline: string
  /** The headline's action: the upstream item to go to ("Follow the dependency"); null when calm. */
  follow: { target: string; title: string; across: boolean } | null
  /** The other things that need attention, most pressing first, at most `MAX_ROWS`. */
  rows: Row[]
  /** Nothing is blocked and no plan has ended: an ordinary day. */
  calm: boolean
  /** A few words for a narrow place (a phone's sheet grip, whole at 320): "3 to look at", or "All clear". */
  short: string
}

export const MAX_ROWS = 5
/** How many chains after the headline's get a line of their own. */
export const CHAIN_ROWS = 2

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** A count in words up to ten, then figures: "two commitments", "14 changes". */
export const count = (n: number, one: string, many = `${one}s`) => `${n <= 10 ? WORDS[n] : n} ${n === 1 ? one : many}`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Names in a sentence: "A", "A and B", "A, B and 2 more". */
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, 2).join(', ')} and ${xs.length - 2} more`)

const ref = (st: ProductState, it: Item): Ref => ({ productId: st.product.id, product: st.product.name, id: it.id, title: it.title, horizon: it.horizon })

/**
 * The chains of a portfolio: each open commitment waiting on open work is followed up its blockers to the open items
 * that wait on nothing open; commitments are grouped by that item. Most waiting first, then most of them This week, then
 * by the upstream's title. A cycle of blockers has no such item and is left out.
 */
export function chains(states: Iterable<ProductState>): Chain[] {
  const all = [...states]
  // Blockers in another product are followed too (core/deps.ts): a commitment waiting on another team is in its chain.
  const deps = new Deps(all)
  const groups = new Map<string, Chain>()
  for (const st of all) for (const it of st.items) {
    const d = deps.find(st.product.id, it.id)!
    if (it.status !== 'open' || (it.horizon !== 'week' && it.horizon !== 'month') || !deps.openBlockers(d).length) continue
    // The roots above it: walked once each, a cycle stopped by `seen`.
    const seen = new Set([depKey(d)]), roots = new Map<string, Dep>()
    const walk = (x: Dep) => {
      const up = deps.openBlockers(x)
      if (!up.length) { roots.set(depKey(x), x); return }
      for (const u of up) if (!seen.has(depKey(u))) { seen.add(depKey(u)); walk(u) }
    }
    for (const u of deps.openBlockers(d)) if (!seen.has(depKey(u))) { seen.add(depKey(u)); walk(u) }
    for (const [k, r] of roots) {
      const g = groups.get(k) ?? { upstream: ref(r.st, r.it), waiting: [] }
      g.waiting.push(ref(st, it))
      groups.set(k, g)
    }
  }
  const week = (c: Chain) => c.waiting.filter(w => w.horizon === 'week').length
  return [...groups.values()].sort((a, b) => b.waiting.length - a.waiting.length || week(b) - week(a) || a.upstream.title.localeCompare(b.upstream.title, undefined, { numeric: true }))
}

/** A chain in one sentence: 'Warehouse Ops has two commitments waiting on "Design slotting".' */
export function chainText(c: Chain): string {
  const products = [...new Set(c.waiting.map(w => w.product))]
  const n = count(c.waiting.length, 'commitment')
  const where = c.upstream.product === products[0] && products.length === 1 ? '' : ` in ${c.upstream.product}`
  return products.length === 1
    ? `${products[0]} has ${n} waiting on "${c.upstream.title}"${where}.`
    : `${cap(n)} in ${names(products)} wait on "${c.upstream.title}"${where}.`
}

/**
 * The brief for a portfolio on `date` (ISO day), with the groomer's changes counted after `since` (an ISO time: the
 * last visit; null on a first visit, when none are counted).
 */
export function brief(products: readonly Product[], states: ReadonlyMap<ProductId, ProductState>, date: string, since: string | null): Brief {
  const sts = products.map(p => states.get(p.id)).filter((s): s is ProductState => !!s)
  const cs = chains(sts)
  const rows: Row[] = []
  // The next CHAIN_ROWS chains, one line each, then one line for the This week items blocked that no line above names:
  // ended plans and the rest keep their room however many chains there are.
  const shown = cs.slice(0, 1 + CHAIN_ROWS)
  for (const c of shown.slice(1)) rows.push({ kind: 'chain', text: chainText(c), target: itemId(c.upstream.id) })
  const named = new Set(shown.flatMap(c => c.waiting.map(w => w.id)))
  const deps = new Deps(sts)
  const blocked = sts.map(st => ({ st, its: st.items.filter(i => i.status === 'open' && i.horizon === 'week' && !named.has(i.id) && openBlockerCount(deps, st, i) > 0) })).filter(x => x.its.length)
  const nBlocked = blocked.reduce((n, x) => n + x.its.length, 0)
  if (nBlocked) rows.push({ kind: 'blocked', text: blocked.length === 1 ? `${blocked[0].st.product.name}: ${count(nBlocked, 'item')} blocked this week.` : `${cap(count(nBlocked, 'item'))} blocked this week in ${names(blocked.map(x => x.st.product.name))}.`, target: itemId(blocked[0].its[0].id) })
  // Ended plans, grouped by horizon: one line however many products.
  for (const hz of ['week', 'month'] as const) {
    const ended = sts.filter(st => st.plans[hz] && planEnded(st.plans[hz]!, date))
    if (!ended.length) continue
    const oldest = [...ended].sort((a, b) => a.plans[hz]!.to.localeCompare(b.plans[hz]!.to))[0]
    const days = [...new Set(ended.map(st => st.plans[hz]!.to))]
    const when = days.length === 1 ? `ended ${dayText(days[0])}` : `ended, the oldest ${dayText(oldest.plans[hz]!.to)}`
    const whose = ended.length === 1 ? `${ended[0].product.name}'s ${horizonName(hz)} plan` : `${horizonName(hz)} plans in ${count(ended.length, 'product')}`
    rows.push({ kind: 'ended', text: `${whose} ${when}: set the next.`, target: horizonNodeId(oldest.product.id, hz) })
  }
  const calm = !cs.length && !rows.length
  if (since) {
    const fresh = sts.map(st => ({ st, n: st.changes.filter(c => c.actor === 'groomer' && c.at > since).length })).filter(x => x.n).sort((a, b) => b.n - a.n)
    const total = fresh.reduce((n, x) => n + x.n, 0)
    if (total) rows.push({ kind: 'changes', text: `The groomer made ${count(total, 'change')} since your last visit${fresh.length === 1 ? ` in ${fresh[0].st.product.name}` : `, in ${count(fresh.length, 'product')}`}.`, target: `p:${fresh[0].st.product.id}` })
  }
  const material = sts.map(st => ({ st, n: st.sources.filter(s => !s.groomed).length })).filter(x => x.n).sort((a, b) => b.n - a.n)
  const sources = material.reduce((n, x) => n + x.n, 0)
  if (sources) rows.push({ kind: 'material', text: `${cap(count(sources, 'source'))} not yet groomed${material.length === 1 ? ` in ${material[0].st.product.name}` : `, in ${count(material.length, 'product')}`}.`, target: `p:${material[0].st.product.id}` })
  const top = cs[0]
  // Each chain is one thing; blocked items no chain holds (a cycle) one more; each ended plan line one.
  const inChains = new Set(cs.flatMap(c => c.waiting.map(w => w.id)))
  const need = cs.length + (blocked.some(x => x.its.some(i => !inChains.has(i.id))) ? 1 : 0) + rows.filter(r => r.kind === 'ended').length
  return {
    headline: top ? chainText(top) : !sts.length ? 'No products yet.' : 'Nothing needs your attention today: nothing is blocked and every plan is current.',
    follow: top ? { target: itemId(top.upstream.id), title: top.upstream.title, across: top.waiting.some(w => w.productId !== top.upstream.productId) } : null,
    rows: rows.slice(0, MAX_ROWS),
    calm,
    short: calm ? 'All clear' : `${need} to look at`,
  }
}

/** How long a visit lasts after its last page load, in ms: a load within it is the same visit. */
export const VISIT_MS = 30 * 60 * 1000

/** What localStorage keeps of visits: when the visit before this one ended, and when this one was last seen. */
export interface Visits { before: string | null; last: string }

/**
 * A page load at `now` (ISO) given what was kept: a load within VISIT_MS of the last is the same visit (its `before`
 * kept); a later one starts a new visit, whose `before` is the last one's end. `since` is that `before`: the time
 * the brief counts the groomer's changes from.
 */
export function visit(kept: Visits | null, now: string): { since: string | null; keep: Visits } {
  if (!kept) return { since: null, keep: { before: null, last: now } }
  const same = Date.parse(now) - Date.parse(kept.last) < VISIT_MS
  const before = same ? kept.before : kept.last
  return { since: before, keep: { before, last: now } }
}

/** Parses what localStorage holds; anything else is no visit. */
export function parseVisits(raw: string | null): Visits | null {
  try {
    const v = raw ? JSON.parse(raw) : null
    return v && typeof v.last === 'string' && !Number.isNaN(Date.parse(v.last)) && (v.before === null || typeof v.before === 'string') ? { before: v.before, last: v.last } : null
  } catch { return null }
}
