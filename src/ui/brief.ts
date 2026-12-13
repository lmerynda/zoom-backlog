// The weekly brief in Details at the portfolio with nothing selected (src/brief.ts says what it holds): its headline,
// "Follow the dependency →" to the first item the top chain waits on, the other things that need attention as rows
// that go to their cards, and the products as a disclosure (Inside), so the map's directory stays one step away.
import { brief, parseVisits, visit } from '../brief.ts'
import { today } from '../core/horizon.ts'
import { h, type Ctx } from './dom.ts'
import { isSample } from '../sample.ts'

const KEY = 'zb.visit'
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

/** Each row's kind as the brief names it, in Details and in a desktop's brief band (ui/briefband.ts). */
export const KIND_WORD = { risk: 'Blocked', move: 'Also frees work', ended: 'Plan ended', changes: 'Changed', material: 'New material' } as const

/** The brief's section, the products' list (`insideList`, a field) folded under it. */
export function briefSection(ctx: Ctx, insideList: HTMLElement | null, date = today()): HTMLElement {
  const bl = ctx.backlog
  // The sample (sample.ts) is no product of yours: the brief never names it.
  const b = brief(bl.products.filter(p => !isSample(p.id)), bl.states, bl.deps, date, visitSince())
  const go = (target: string) => goToRow(ctx, target)
  const rows = b.rows.length ? h('ol', { class: 'plain brief-rows' }, ...b.rows.map(r =>
    h('li', null, h('button', { class: `row-link brief-row k-${r.kind}`, type: 'button', 'data-node': r.target, 'data-kind': r.kind, onclick: () => go(r.target) },
      h('span', { class: 'i-meta' }, KIND_WORD[r.kind]), h('span', { class: 'i-title' }, r.text))))) : null
  const inside = insideList ? h('details', { class: 'brief-inside' }, h('summary', null, `Products · ${bl.products.length}`), insideList) : null
  return h('section', { class: `brief${b.calm ? ' calm' : ''}`, 'aria-label': 'Weekly brief', 'data-short': b.short },
    b.follow && h('div', { class: 'label brief-kicker' }, 'Best move today'),
    h('p', { class: 'brief-head' }, b.headline),
    // The chain on the map (ui/follow.ts): its cards lit, the rest faded, what to unblock first named; across teams too.
    b.follow && h('button', { type: 'button', class: 'brief-follow', 'data-act': 'follow-dependency', 'data-node': b.follow.target, title: `Follow the route to "${b.follow.title}"`, onclick: () => ctx.follow(b.follow!.target, b.follow!.across) }, 'Follow the dependency →'),
    rows && h('div', { class: 'label' }, b.calm ? 'For when you have a minute' : 'Also needs attention'),
    rows,
    inside)
}

/** Goes to a row's card; one the map does not draw as its own (folded inside its epic) is reached through its product. */
export function goToRow(ctx: Ctx, target: string) {
  ctx.fly(ctx.backlog.tree.byId.has(target) ? target : `p:${target.startsWith('i:') ? productOfItem(ctx, target.slice(2)) : ''}`)
}

/** The product an item is in, by its id; '' for none. */
function productOfItem(ctx: Ctx, id: string): string {
  for (const st of ctx.backlog.states.values()) if (st.items.some(i => i.id === id)) return st.product.id
  return ''
}
