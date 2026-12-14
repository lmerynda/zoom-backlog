// The weekly brief: what the portfolio's opening screen says first, so a morning visit answers "where does my attention
// belong?" (Astra 6.3 review, proposal A; review 2, flaw 10). Derived only from what the backlogs hold. It leads with the
// best move today (the open item whose finishing lets the most commitments start at once), then the week's risk as a
// whole (every blocked commitment, never a remainder after the moves above), the next moves, plans whose window has
// ended, the groomer's changes since the last visit, and material not yet groomed. Every count is read from the one
// dependency graph (core/deps.ts), so it agrees with the products' "N blocked", Plan and the cards. Pure: the date and
// the last visit come in.
import type { Item, Product, ProductId, ProductState } from './core/types.ts'
import { dayText, horizonName, planEnded } from './core/horizon.ts'
import { horizonNodeId, itemId } from './model.ts'
import { depKey, type Dep, type Deps } from './core/deps.ts'

/** One open item, with its product. */
export interface Ref { productId: ProductId; product: string; id: string; title: string; horizon: Item['horizon'] }

/** A commitment: an open This week or This month item. */
const isCommitment = (it: Item) => it.status === 'open' && it.kind === 'item' && (it.horizon === 'week' || it.horizon === 'month')

/**
 * A move: an open item that waits on nothing open (`upstream`, workable today) and the blocked commitments that trace
 * back to it: those it alone holds (`opens`, which can start the moment it is done) and every one waiting on it,
 * directly or through other open work (`waiting`, `opens` among them).
 */
export interface Move { upstream: Ref; opens: Ref[]; waiting: Ref[] }

/** What a row of the brief is about. */
export type RowKind = 'risk' | 'move' | 'ended' | 'changes' | 'material'

/**
 * A line of the brief and where it goes: a card on the map (a node id), or for the risk, an aggregate, its population
 * (null: the blocked commitments it counts, listed; never an arbitrary first one of them, Astra 6.3 review 3, flaw 11).
 */
export type Row = { kind: 'risk'; text: string; target: null } | { kind: Exclude<RowKind, 'risk'>; text: string; target: string }

/** The week's risk, whole: every blocked commitment, by horizon, and how many moves they trace back to. */
export interface Risk { week: Ref[]; month: Ref[]; moves: number }

export interface Brief {
  /** The one sentence said first: the best move, else the calm state. */
  headline: string
  /** The headline's action: the move's item, to follow its route; null when nothing is blocked. */
  follow: { target: string; title: string; across: boolean } | null
  risk: Risk
  /** The other things that need attention, the risk first, at most `MAX_ROWS`. */
  rows: Row[]
  /** Nothing is blocked and no plan has ended: an ordinary day. */
  calm: boolean
  /**
   * A few words for a narrow place (a phone's sheet grip, whole at 320), the brief's own first figure in its own words:
   * "11 blocked this week" (what the products' "N blocked" add up to), else "4 blocked this month", "12 plans ended", or
   * "All clear".
   */
  short: string
}

export const MAX_ROWS = 6
/** How many moves after the headline's get a line of their own. */
export const MOVE_ROWS = 2

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** A count in words up to ten, then figures: "two commitments", "14 changes". */
export const count = (n: number, one: string, many = `${one}s`) => `${n <= 10 ? WORDS[n] : n} ${n === 1 ? one : many}`
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Names in a sentence: "A", "A and B", "A, B and 2 more". */
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, 2).join(', ')} and ${xs.length - 2} more`)

const ref = (d: Dep): Ref => ({ productId: d.st.product.id, product: d.st.product.name, id: d.it.id, title: d.it.title, horizon: d.it.horizon })

/**
 * The moves of a portfolio: each blocked commitment is followed up its open blockers to the open items that wait on
 * nothing open, and grouped by them. Most commitments that can start at once first, then most of those This week, then
 * most waiting in all, then by title. A cycle of blockers has no such item: its commitments are in the risk, in no move.
 */
export function moves(states: Iterable<ProductState>, deps: Deps): Move[] {
  const groups = new Map<string, Move>()
  for (const st of states) for (const it of st.items) {
    if (!isCommitment(it)) continue
    const d = deps.find(st.product.id, it.id)!
    const up = deps.openBlockers(d)
    if (!up.length) continue
    // The roots above it: walked once each, a cycle stopped by `seen`.
    const seen = new Set([depKey(d)]), roots = new Map<string, Dep>()
    const walk = (x: Dep) => {
      const ups = deps.openBlockers(x)
      if (!ups.length) { roots.set(depKey(x), x); return }
      for (const u of ups) if (!seen.has(depKey(u))) { seen.add(depKey(u)); walk(u) }
    }
    for (const u of up) if (!seen.has(depKey(u))) { seen.add(depKey(u)); walk(u) }
    for (const [k, r] of roots) {
      const g = groups.get(k) ?? { upstream: ref(r), opens: [], waiting: [] }
      g.waiting.push(ref(d))
      // It waits on this item alone: finishing it lets the commitment start.
      if (up.length === 1 && depKey(up[0]) === k) g.opens.push(ref(d))
      groups.set(k, g)
    }
  }
  const week = (xs: Ref[]) => xs.filter(w => w.horizon === 'week').length
  return [...groups.values()].sort((a, b) => b.opens.length - a.opens.length || week(b.opens) - week(a.opens)
    || b.waiting.length - a.waiting.length || week(b.waiting) - week(a.waiting) || a.upstream.title.localeCompare(b.upstream.title, undefined, { numeric: true }))
}

/** Where commitments are, in a sentence: "in Atlas Mobile", "in Atlas Mobile and Atlas Search", "in three products". */
const whereOf = (xs: Ref[]) => { const ps = [...new Set(xs.map(x => x.product))]; return ps.length <= 2 ? `in ${names(ps)}` : `in ${count(ps.length, 'product')}` }

/**
 * A move in one sentence, as the headline says it ('Finish "Design slotting" in Atlas Warehouse Ops: three commitments in
 * three products can start at once; four wait on it in all.') or as a row ('"Harden tokens" in Atlas Design System: one
 * commitment can start at once; five wait on it in all.').
 */
export function moveText(m: Move, lead: boolean): string {
  const what = `"${m.upstream.title}" in ${m.upstream.product}`
  const all = `${count(m.waiting.length, 'commitment')} ${m.waiting.length === 1 ? 'waits' : 'wait'} on it`
  if (!m.opens.length) return `${lead ? `Start ${what}` : what}: ${all}, though each waits on other open work too.`
  // The headline names where they are; a row, shorter, only how many.
  const opens = `${count(m.opens.length, 'commitment')}${lead ? ` ${whereOf(m.opens)}` : ''} can start at once`
  const n = m.waiting.length, tail = n > m.opens.length ? `; ${n <= 10 ? WORDS[n] : n} wait on it in all.` : '.'
  return `${lead ? `Finish ${what}` : what}: ${opens}${tail}`
}

/** One blocked commitment of the risk and the open items it waits on, in any product. */
export interface Blocked { ref: Ref; waitsOn: Ref[] }

/** The blocked commitments of one product, This week first, as the risk row opens them. */
export interface BlockedGroup { productId: ProductId; product: string; week: number; month: number; items: Blocked[] }

/**
 * The risk's population, by product, where most is blocked This week first (then This month, then by name): every
 * commitment its figures count, each with what it waits on. The sum of the groups' items is the risk's week and month counts, so the list and the sentence never disagree.
 */
export function blockedGroups(r: Risk, deps: Deps): BlockedGroup[] {
  const groups = new Map<ProductId, BlockedGroup>()
  for (const x of [...r.week, ...r.month]) {
    const g = groups.get(x.productId) ?? { productId: x.productId, product: x.product, week: 0, month: 0, items: [] }
    groups.set(x.productId, g)
    if (x.horizon === 'week') g.week++; else g.month++
    g.items.push({ ref: x, waitsOn: deps.standing(x.productId, x.id).waitsOn.map(ref) })
  }
  return [...groups.values()].sort((a, b) => b.week - a.week || b.month - a.month || a.product.localeCompare(b.product, undefined, { numeric: true }))
}

/** The week's risk in one or two sentences, whole: every blocked commitment, then the moves they trace back to. */
export function riskText(r: Risk): string {
  const week = r.week.length, month = r.month.length
  const products = [...new Set([...r.week, ...r.month].map(x => x.product))].length
  const are = (n: number) => (n === 1 ? 'is' : 'are')
  const blocked = week
    ? `${cap(count(week, 'This week item'))} ${are(week)} blocked, in ${count(new Set(r.week.map(x => x.product)).size, 'product')}${month ? `, and ${count(month, 'This month item')}` : ''}.`
    : `No This week item is blocked; ${count(month, 'This month item')} ${are(month)}, in ${count(products, 'product')}.`
  return r.moves ? `${blocked} ${week + month === 1 ? 'It traces' : 'They trace'} back to ${count(r.moves, 'item')} that can start now.` : blocked
}

/**
 * The brief for a portfolio on `date` (ISO day), with the groomer's changes counted after `since` (an ISO time: the
 * last visit; null on a first visit, when none are counted). `deps`: the graph of every product (Backlog.deps).
 */
export function brief(products: readonly Product[], states: ReadonlyMap<ProductId, ProductState>, deps: Deps, date: string, since: string | null): Brief {
  const sts = products.map(p => states.get(p.id)).filter((s): s is ProductState => !!s)
  const ms = moves(sts, deps)
  const blocked = sts.flatMap(st => st.items.filter(it => isCommitment(it) && deps.standing(st.product.id, it.id).waitsOn.length > 0).map(it => ref({ st, it })))
  const risk: Risk = { week: blocked.filter(x => x.horizon === 'week'), month: blocked.filter(x => x.horizon === 'month'), moves: ms.length }
  const rows: Row[] = []
  // With no move to lead (every blocked commitment in a cycle), the risk is the headline itself.
  if (blocked.length && ms.length) rows.push({ kind: 'risk', text: riskText(risk), target: null })
  for (const m of ms.slice(1, 1 + MOVE_ROWS)) rows.push({ kind: 'move', text: moveText(m, false), target: itemId(m.upstream.id) })
  // Ended plans, grouped by horizon: one line however many products.
  let endedPlans = 0
  for (const hz of ['week', 'month'] as const) {
    const ended = sts.filter(st => st.plans[hz] && planEnded(st.plans[hz]!, date))
    if (!ended.length) continue
    endedPlans += ended.length
    const oldest = [...ended].sort((a, b) => a.plans[hz]!.to.localeCompare(b.plans[hz]!.to))[0]
    const days = [...new Set(ended.map(st => st.plans[hz]!.to))]
    const when = days.length === 1 ? `ended ${dayText(days[0])}` : `ended, the oldest ${dayText(oldest.plans[hz]!.to)}`
    const whose = ended.length === 1 ? `${ended[0].product.name}'s ${horizonName(hz)} plan` : `${horizonName(hz)} plans in ${count(ended.length, 'product')}`
    rows.push({ kind: 'ended', text: `${whose} ${when}: set the next.`, target: horizonNodeId(oldest.product.id, hz) })
  }
  const calm = !blocked.length && !endedPlans
  if (since) {
    const fresh = sts.map(st => ({ st, n: st.changes.filter(c => c.actor === 'groomer' && c.at > since).length })).filter(x => x.n).sort((a, b) => b.n - a.n)
    const total = fresh.reduce((n, x) => n + x.n, 0)
    if (total) rows.push({ kind: 'changes', text: `The groomer made ${count(total, 'change')} since your last visit${fresh.length === 1 ? ` in ${fresh[0].st.product.name}` : `, in ${count(fresh.length, 'product')}`}.`, target: `p:${fresh[0].st.product.id}` })
  }
  const material = sts.map(st => ({ st, n: st.sources.filter(s => !s.groomed).length })).filter(x => x.n).sort((a, b) => b.n - a.n)
  const sources = material.reduce((n, x) => n + x.n, 0)
  if (sources) rows.push({ kind: 'material', text: `${cap(count(sources, 'source'))} not yet groomed${material.length === 1 ? ` in ${material[0].st.product.name}` : `, in ${count(material.length, 'product')}`}.`, target: `p:${material[0].st.product.id}` })
  const top = ms[0]
  const short = risk.week.length ? `${risk.week.length} blocked this week` : risk.month.length ? `${risk.month.length} blocked this month` : endedPlans ? `${endedPlans} ${endedPlans === 1 ? 'plan' : 'plans'} ended` : 'All clear'
  return {
    headline: top ? moveText(top, true) : !sts.length ? 'No products yet.' : blocked.length ? riskText(risk) : calm ? 'Nothing needs your attention today: nothing is blocked and every plan is current.' : 'Nothing is blocked today.',
    follow: top ? { target: itemId(top.upstream.id), title: top.upstream.title, across: top.waiting.some(w => w.productId !== top.upstream.productId) } : null,
    risk,
    rows: rows.slice(0, MAX_ROWS),
    calm,
    short,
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
