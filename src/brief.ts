// The weekly brief: what the portfolio's opening screen says first, so a morning visit answers "where does my attention
// belong?" (Astra 6.3 review, proposal A; review 2, flaw 10). Derived only from what the backlogs hold. It leads with the
// move that frees the most near-term work (the open item whose finishing lets the most commitments start at once), said
// for what it is: a ranking by release, not by value or urgency, with the plans it releases into that have ended
// (review 4, flaw 4). Then the week's risk as a whole (every blocked commitment, never a remainder after the moves above),
// the next moves, plans whose window has ended, the groomer's changes since the last visit, and material not yet
// groomed. Each population is stated (near-term commitments, later roadmap items), and each aggregate row opens its
// population, never a representative of it (review 4, flaw 8). Every count is read from the one dependency graph
// (core/deps.ts) and the forecast (core/opens.ts), so it agrees with the products' "N blocked", Plan, the cards and What
// opens up?. Pure: the date and the last visit come in.
import type { Change, Item, Product, ProductId, ProductState } from './core/types.ts'
import { dayText, horizonName, planEnded } from './core/horizon.ts'
import { horizonNodeId, itemId } from './model.ts'
import { depKey, type Dep, type Deps } from './core/deps.ts'
import { opensOf } from './core/opens.ts'

/** One open item, with its product. */
export interface Ref { productId: ProductId; product: string; id: string; title: string; horizon: Item['horizon'] }

/** A commitment: an open This week or This month item. */
const isCommitment = (it: Item) => it.status === 'open' && it.kind === 'item' && (it.horizon === 'week' || it.horizon === 'month')

/**
 * A move: an open item that waits on nothing open (`upstream`, workable today) and the blocked commitments that trace
 * back to it: those it alone holds (`opens`, which can start the moment it is done) and every one waiting on it,
 * directly or through other open work (`waiting`, `opens` among them).
 */
export interface Move {
  upstream: Ref; opens: Ref[]; waiting: Ref[]
  /** The later roadmap items (open, beyond This month) downstream of it, as What opens up? counts them. */
  later: number
}

/** A row of the brief that counts many things: it opens its population (ui/population.ts), never one of them. */
export type Aggregate = 'risk' | 'ended' | 'changes' | 'material'

/** What a row of the brief is about. */
export type RowKind = Aggregate | 'move'

/**
 * A line of the brief and where it goes: a move goes to its card (a node id); an aggregate (null) opens its population,
 * every thing it counts, listed (Astra 6.3 review 3, flaw 11; review 4, flaw 8).
 */
export type Row = { kind: Aggregate; text: string; target: null } | { kind: 'move'; text: string; target: string }

/** A plan whose window has ended, as the ended row counts it. */
export interface EndedPlan { productId: ProductId; product: string; horizon: 'week' | 'month'; to: string; goal: string }
/** A product the groomer changed since the last visit, and those changes, oldest first: what its group in Recent changes lists. */
export interface Fresh { productId: ProductId; product: string; changes: Change[] }
/** A source not yet groomed. */
export interface Unread { productId: ProductId; product: string; sourceId: string; title: string; kind: string; occurredOn: string }

/** What each aggregate counts, so its population and its sentence are read from one list. */
export interface Populations { ended: EndedPlan[]; changes: Fresh[]; material: Unread[] }

/** The week's risk, whole: every blocked commitment, by horizon, and how many moves they trace back to. */
export interface Risk { week: Ref[]; month: Ref[]; moves: number }

export interface Brief {
  /** The one sentence said first: the move that frees the most, else the calm state. */
  headline: string
  /**
   * What the headline's ranking rests on, and what it cannot know, each item in an ended plan by name: "Ranked by the
   * near-term work it frees, not by value or urgency. Timing needs confirmation: Design slotting itself, … sit in plans
   * that ended 6 Dec." Null without a move.
   */
  basis: string | null
  /**
   * The same in one short line, for a 200% window's band, whose height is the map's (review 5: three lines of names took
   * the recommended team's status off its face): "… Timing needs confirmation for three of these: plans that ended 6 Dec."
   * Its first investigation, What opens up?, names each of them.
   */
  basisShort: string | null
  /** The headline's action: the move's item, to follow its route; null when nothing is blocked. */
  follow: { target: string; title: string; across: boolean } | null
  risk: Risk
  /** What the ended, changes and material rows count, each in full. */
  populations: Populations
  /** The last visit the groomer's changes are counted from (an ISO time), null on a first visit: Recent changes says it. */
  since: string | null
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

/** A count in words up to ten, figures after: "four", "12". */
const word = (n: number) => (n <= 10 ? WORDS[n] : String(n))

const ref = (d: Dep): Ref => ({ productId: d.st.product.id, product: d.st.product.name, id: d.it.id, title: d.it.title, horizon: d.it.horizon })

/**
 * The moves of a portfolio: each blocked commitment is followed up its open blockers to the open items that wait on
 * nothing open, and grouped by them. Most commitments that can start at once first, then most of those This week, then
 * most waiting in all, then by title. A cycle of blockers has no such item: its commitments are in the risk, in no move.
 */
export function moves(states: Iterable<ProductState>, deps: Deps): Move[] {
  const groups = new Map<string, Move>(), rootDeps = new Map<string, Dep>()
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
      rootDeps.set(k, r)
      const g = groups.get(k) ?? { upstream: ref(r), opens: [], waiting: [], later: 0 }
      g.waiting.push(ref(d))
      // It waits on this item alone: finishing it lets the commitment start.
      if (up.length === 1 && depKey(up[0]) === k) g.opens.push(ref(d))
      groups.set(k, g)
    }
  }
  for (const [k, g] of groups) g.later = opensOf(deps, rootDeps.get(k)!).after.filter(x => !x.commitment).length
  const week = (xs: Ref[]) => xs.filter(w => w.horizon === 'week').length
  return [...groups.values()].sort((a, b) => b.opens.length - a.opens.length || week(b.opens) - week(a.opens)
    || b.waiting.length - a.waiting.length || week(b.waiting) - week(a.waiting) || a.upstream.title.localeCompare(b.upstream.title, undefined, { numeric: true }))
}

/** Where commitments are, in a sentence: "in Atlas Mobile", "in Atlas Mobile and Atlas Search", "in three products". */
const whereOf = (xs: Ref[]) => { const ps = [...new Set(xs.map(x => x.product))]; return ps.length <= 2 ? `in ${names(ps)}` : `in ${count(ps.length, 'product')}` }

/**
 * A move with its populations stated (Astra 6.3 review 4, flaw 4): how many of the near-term commitments waiting on it
 * would become ready, said as the forecast it is (review 5, flaw 4), and, in the headline, the later roadmap items it
 * also holds. The headline: 'Finish "Design slotting" in Atlas Warehouse Ops. Three of four near-term commitments would
 * become ready, in three products. Four later roadmap items are also affected.' A row: '"Harden tokens" in Atlas Design
 * System: one of five near-term commitments would become ready.'
 */
export function moveText(m: Move, lead: boolean): string {
  const what = `"${m.upstream.title}" in ${m.upstream.product}`
  const n = m.opens.length, all = m.waiting.length
  if (!n) return `${lead ? `Start ${what}.` : `${what}:`} ${lead ? cap(count(all, 'near-term commitment')) : count(all, 'near-term commitment')} ${all === 1 ? 'waits' : 'wait'} on it, though each waits on other open work too.`
  const near = n < all ? `${word(n)} of ${word(all)} near-term commitments would become ready`
    : all === 1 ? 'its one near-term commitment would become ready' : all === 2 ? 'both near-term commitments waiting on it would become ready'
    : `all ${word(all)} near-term commitments waiting on it would become ready`
  if (!lead) return `${what}: ${near}.`
  const later = m.later ? ` ${cap(count(m.later, 'later roadmap item'))} ${m.later === 1 ? 'is' : 'are'} also affected.` : ''
  return `Finish ${what}. ${cap(near)}, ${whereOf(m.opens)}.${later}`
}

/** The kicker the headline's move wears: what it is ranked by, never a claim to be the best thing to do. */
export const MOVE_KICKER = 'Frees the most near-term work'

/** Where a commitment's plan ended before `date`: the day its window closed; null for a current plan, or none. */
export function endedOn(r: Pick<Ref, 'productId' | 'horizon'>, states: ReadonlyMap<ProductId, ProductState>, date: string): string | null {
  const pl = r.horizon === 'week' || r.horizon === 'month' ? states.get(r.productId)?.plans[r.horizon] : null
  return pl && planEnded(pl, date) ? pl.to : null
}

/**
 * What the ranking rests on and the plans it cannot vouch for, each by name (Astra 6.3 review 5, flaw 5 and barrier 3:
 * "which two?"): the move's own item, then its commitments, whose plan for their horizon ended before `date`. "Ranked by
 * the near-term work it frees, not by value or urgency. Timing needs confirmation: Design slotting itself, Automate pick
 * lists and Harden cycle counts for APAC sit in plans that ended 6 Dec."
 */
export function basisText(m: Move, states: ReadonlyMap<ProductId, ProductState>, date: string, short = false): string {
  const ranked = 'Ranked by the near-term work it frees, not by value or urgency.'
  const own = endedOn(m.upstream, states, date)
  const them = m.waiting.map(w => ({ w, to: endedOn(w, states, date) })).filter(x => x.to != null)
  const ends = [...(own ? [own] : []), ...them.map(x => x.to!)].sort()
  if (!ends.length) return ranked
  const who = [...(own ? [`${m.upstream.title} itself`] : []), ...them.map(x => x.w.title)]
  const when = new Set(ends).size === 1 ? `ended ${dayText(ends[0])}` : `ended, the oldest ${dayText(ends[0])}`
  if (short) return `${ranked} Timing needs confirmation for ${who.length === 1 ? 'one of these: a plan that' : `${word(who.length)} of these: plans that`} ${when}.`
  return `${ranked} Timing needs confirmation: ${every(who)} ${who.length === 1 ? 'sits in a plan that' : 'sit in plans that'} ${when}.`
}

/** Every name in a sentence, none counted away: "A", "A and B", "A, B and C". */
const every = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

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
  return r.moves ? `${blocked} ${week + month === 1 ? 'It traces' : 'They trace'} back to ${count(r.moves, 'item')} that ${r.moves === 1 ? 'waits' : 'wait'} on nothing open.` : blocked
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
  // Ended plans, grouped by horizon: one line however many products, opening every ended plan.
  const ended: EndedPlan[] = []
  for (const hz of ['week', 'month'] as const) {
    const these = sts.filter(st => st.plans[hz] && planEnded(st.plans[hz]!, date))
      .map(st => ({ productId: st.product.id, product: st.product.name, horizon: hz, to: st.plans[hz]!.to, goal: st.plans[hz]!.goal }))
      .sort((a, b) => a.to.localeCompare(b.to) || a.product.localeCompare(b.product, undefined, { numeric: true }))
    if (!these.length) continue
    ended.push(...these)
    const days = [...new Set(these.map(e => e.to))]
    const when = days.length === 1 ? `ended ${dayText(days[0])}` : `ended, the oldest ${dayText(these[0].to)}`
    const whose = these.length === 1 ? `${these[0].product}'s ${horizonName(hz)} plan` : `The ${horizonName(hz)} plans in ${count(these.length, 'product')}`
    rows.push({ kind: 'ended', text: `${whose} ${when}, and ${these.length === 1 ? 'it needs' : 'each needs'} a new one.`, target: null })
  }
  const calm = !blocked.length && !ended.length
  const changes: Fresh[] = []
  if (since) {
    for (const st of sts) {
      const mine = st.changes.filter(c => c.actor === 'groomer' && c.at > since)
      if (mine.length) changes.push({ productId: st.product.id, product: st.product.name, changes: mine })
    }
    changes.sort((a, b) => b.changes.length - a.changes.length || a.product.localeCompare(b.product, undefined, { numeric: true }))
    const total = changes.reduce((n, x) => n + x.changes.length, 0)
    if (total) rows.push({ kind: 'changes', text: `The groomer made ${count(total, 'change')} since your last visit${changes.length === 1 ? ` in ${changes[0].product}` : `, in ${count(changes.length, 'product')}`}.`, target: null })
  }
  const material: Unread[] = sts.flatMap(st => st.sources.filter(x => !x.groomed).map(x => ({ productId: st.product.id, product: st.product.name, sourceId: x.id, title: x.title, kind: x.kind, occurredOn: x.occurredOn })))
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || a.product.localeCompare(b.product, undefined, { numeric: true }))
  const unreadIn = new Set(material.map(x => x.productId)).size
  if (material.length) rows.push({ kind: 'material', text: `${cap(count(material.length, 'source'))} not yet groomed${unreadIn === 1 ? ` in ${material[0].product}` : `, in ${count(unreadIn, 'product')}`}.`, target: null })
  const top = ms[0]
  const short = risk.week.length ? `${risk.week.length} blocked this week` : risk.month.length ? `${risk.month.length} blocked this month` : ended.length ? `${ended.length} ${ended.length === 1 ? 'plan' : 'plans'} ended` : 'All clear'
  return {
    headline: top ? moveText(top, true) : !sts.length ? 'No products yet.' : blocked.length ? riskText(risk) : calm ? 'Nothing needs your attention today: nothing is blocked and every plan is current.' : 'Nothing is blocked today.',
    basis: top ? basisText(top, states, date) : null,
    basisShort: top ? basisText(top, states, date, true) : null,
    follow: top ? { target: itemId(top.upstream.id), title: top.upstream.title, across: top.waiting.some(w => w.productId !== top.upstream.productId) } : null,
    risk,
    populations: { ended, changes, material },
    since,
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
