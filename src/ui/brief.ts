// The weekly brief in Details at the portfolio with nothing selected (src/brief.ts says what it holds): its kicker (what
// the move is ranked by), headline and basis, "Follow the dependency →" to the first item the top chain waits on, the
// other things that need attention as rows (a move goes to its card; an aggregate opens in place to everything it
// counts, ui/population.ts), and the products as a disclosure (Inside), so the map's directory stays one step away.
import { MOVE_KICKER, parseVisits, visit, type Aggregate } from '../brief.ts'
import { h, type Ctx } from './dom.ts'
import { isSample } from '../sample.ts'
import { briefNow, populationList } from './population.ts'

const KEY = 'zb.visit'
/** Which of Details' aggregate rows is open to its population, null for none. */
let rowOpen: Aggregate | null = null
/** Details' open aggregate row (a phone's sheet, 200%), as history keeps it: Back to a step from its population reopens it. */
export const rowOpenNow = () => rowOpen
export function setRowOpen(kind: Aggregate | null) { rowOpen = kind }
let since: string | null | undefined

/**
 * When the visit before this one ended (null on a first visit): read once per page load from localStorage, which then
 * keeps this load as the visit's latest moment. A storage that refuses (private mode) makes every visit a first one.
 */
export function visitSince(now = new Date().toISOString()): string | null {
  if (since !== undefined) return since
  let kept = null
  try { kept = parseVisits(localStorage.getItem(KEY)) } catch { /* no storage: a first visit */ }
  const v = visit(kept, now)
  try { localStorage.setItem(KEY, JSON.stringify(v.keep)) } catch { /* nothing kept */ }
  since = v.since
  return since
}

/**
 * How many products the portfolio lists: yours, with the sample named apart when it is shown (Astra 6.3 review 3, rank 12),
 * never counted as one of them: "Products · 12", "Products · 12, and the sample".
 */
export function productsLabel(products: readonly { id: string }[]): string {
  const mine = products.filter(p => !isSample(p.id)).length
  return `Products · ${mine}${mine < products.length ? ', and the sample' : ''}`
}

/** Each row's kind as the brief names it, in Details and in a desktop's brief band (ui/briefband.ts). */
export const KIND_WORD = { risk: 'Blocked', move: 'Also frees work', ended: 'Plan ended', changes: 'Changed', material: 'New material' } as const

/** The brief's section, the products' list (`insideList`, a field) folded under it. */
export function briefSection(ctx: Ctx, insideList: HTMLElement | null): HTMLElement {
  const bl = ctx.backlog
  // The sample (sample.ts) is no product of yours: the brief never names it.
  const b = briefNow(ctx, visitSince())
  const go = (target: string) => goToRow(ctx, target)
  const shows: (() => void)[] = []
  const rows = b.rows.length ? h('ol', { class: 'plain brief-rows' }, ...b.rows.map(r => {
    const words = [h('span', { class: 'i-meta' }, KIND_WORD[r.kind]), h('span', { class: 'i-title' }, r.text)]
    if (r.target != null) { const to = r.target; return h('li', null, h('button', { class: `row-link brief-row k-${r.kind}`, type: 'button', 'data-node': to, 'data-kind': r.kind, onclick: () => go(to) }, ...words)) }
    // An aggregate opens in place to everything it counts (ui/population.ts), one at a time, kept open across redraws.
    const kind = r.kind, li = h('li', null)
    const show = () => { btn.setAttribute('aria-expanded', String(rowOpen === kind)); li.replaceChildren(btn, ...(rowOpen === kind ? [populationList(ctx, b, kind, go)] : [])) }
    const btn = h('button', { class: `row-link brief-row k-${kind}`, type: 'button', 'data-kind': kind, 'data-act': 'population-open', onclick: () => { rowOpen = rowOpen === kind ? null : kind; for (const f of shows) f(); if (rowOpen === kind) toTop(btn) } }, ...words)
    shows.push(show)
    show()
    return li
  })) : null
  const inside = insideList ? h('details', { class: 'brief-inside' }, h('summary', null, productsLabel(bl.products)), insideList) : null
  return h('section', { class: `brief${b.calm ? ' calm' : ''}`, 'aria-label': 'Weekly brief', 'data-short': b.short },
    h('div', { class: 'brief-lead' },
      b.follow && h('div', { class: 'label brief-kicker' }, MOVE_KICKER),
      h('p', { class: 'brief-head' }, b.headline),
      b.basis && h('p', { class: 'brief-basis', 'data-act': 'brief-basis' }, b.basis),
      // The chain on the map (ui/follow.ts): its cards lit, the rest faded, what to unblock first named; across teams too.
      b.follow && h('button', { type: 'button', class: 'brief-follow', 'data-act': 'follow-dependency', 'data-node': b.follow.target, title: `Follow the route to "${b.follow.title}"`, onclick: () => ctx.follow(b.follow!.target, b.follow!.across) }, 'Follow the dependency →')),
    rows && h('div', { class: 'label' }, b.calm ? 'For when you have a minute' : 'Also needs attention'),
    rows,
    inside)
}

/** Scrolls Details (only its panel, never the page) so `el` stands at its top, with what opened under it in sight. */
function toTop(el: HTMLElement) {
  const panel = el.closest<HTMLElement>('.panel')
  if (panel) panel.scrollTo({ top: panel.scrollTop + el.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8, behavior: 'smooth' })
}

/** Goes to a row's card; one the map does not draw as its own (folded inside its epic) is reached through its product. */
export function goToRow(ctx: Ctx, target: string) {
  ctx.step(ctx.backlog.tree.byId.has(target) ? target : `p:${target.startsWith('i:') ? productOfItem(ctx, target.slice(2)) : ''}`)
}

/** The product an item is in, by its id; '' for none. */
function productOfItem(ctx: Ctx, id: string): string {
  for (const st of ctx.backlog.states.values()) if (st.items.some(i => i.id === id)) return st.product.id
  return ''
}
