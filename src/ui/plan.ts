// Plan, a phone's reading of the place (Astra 6.3, proposal H and rank 9): the card the map shows as the place or the
// selection, as a vertically scrolling page with the thumb in mind. The portfolio is its weekly brief and its products;
// a product, its This week (goal, window, items by epic with their quotes and blocks) and what else its epics hold in
// This month; a column, the same for that horizon; an epic, its items in time order; an item, its summary, its links and
// its evidence. It reads the same place and selection Details does (main.ts refreshPanels), so it never disagrees with
// the map: a tap here goes to the card on the map (selected, its landing flown to behind the page), and Map shows it.
// A swipe across a column's page goes to the column beside it; a strip of the place's neighbours sits under the page.
import type { Horizon, Item, ProductState } from '../core/types.ts'
import { endedText, horizonName, horizonOrder, planEnded, sharedEnds, today } from '../core/horizon.ts'
import { nameFrom, type Dep } from '../core/deps.ts'
import { epicCopyId, horizonNodeId, horizonTone, itemId, productNodeId, windowText, type NodeData } from '../model.ts'
import { saidOf } from '../trail.ts'
import { symbolEl } from '../symbols.ts'
import { briefSection, productsLabel } from './brief.ts'
import { saidTrail } from './trail.ts'
import { summaryEl } from './details.ts'
import { h, nodes, type Ctx } from './dom.ts'
import { anchorOf, scrollToAnchor, type Anchor } from './anchor.ts'

/** What Plan needs of the app beyond the panels' Ctx: to go to a card without the sheet's focus moves (main.ts planGo). */
export interface PlanCtx extends Ctx {
  /** Selects card `nodeId` and flies the map to its landing, as a step Back returns from. */
  planGo(nodeId: string): void
  /** Shows the map (Map in the bottom bar), with the sheet on Details where `details`. */
  showMap(details?: boolean): void
}

/** A column's open (or, for Done, finished) items, in rank order. */
function columnItems(st: ProductState, hz: Horizon | 'done'): Item[] {
  return st.items.filter(i => i.kind === 'item' && (hz === 'done' ? i.status === 'done' : i.status === 'open' && i.horizon === hz)).sort((a, b) => a.rank - b.rank)
}

/** The items of a column grouped by their epic, loose items last; epics in rank order. */
function byEpic(st: ProductState, items: Item[]): { epic: Item | null; items: Item[] }[] {
  const groups = new Map<string | null, Item[]>()
  for (const it of items) {
    const p = it.parentId && st.items.find(e => e.id === it.parentId && e.kind === 'epic') ? it.parentId : null
    groups.set(p, [...(groups.get(p) ?? []), it])
  }
  const epics = [...groups.keys()].filter((k): k is string => k != null).map(k => st.items.find(e => e.id === k)!).sort((a, b) => a.rank - b.rank)
  return [...epics.map(e => ({ epic: e, items: groups.get(e.id)! })), ...(groups.has(null) ? [{ epic: null, items: groups.get(null)! }] : [])]
}

/** Where an item stands, read across every product (core/deps.ts standing): the answer the map and search give too. */
const standing = (ctx: Ctx, st: ProductState, it: Item) => ctx.backlog.deps.standing(st.product.id, it.id)

/** One item as a row: its diamond, its name, then what it waits on or blocks, and its quotes; the whole row opens it. */
function itemRow(ctx: PlanCtx, st: ProductState, it: Item) {
  const s = standing(ctx, st, it), waits = s.waitsOn.length, blocks = s.holds.length
  const tone = it.status === 'done' ? 'done' : horizonTone(it.horizon)
  return h('li', null, h('button', { class: `plan-row${waits ? ' blocked' : ''}`, type: 'button', 'data-node': itemId(it.id), onclick: () => ctx.planGo(itemId(it.id)) },
    h('span', { class: `plan-mark tone-${tone}`, 'aria-hidden': 'true' }, waits ? '🔒︎' : '◇'),
    h('span', { class: 'plan-name' }, it.title),
    h('span', { class: 'plan-meta' },
      waits ? h('span', { class: 'plan-warn' }, `Waits on ${waits}`) : null,
      !waits && blocks ? h('span', { class: 'plan-out' }, `Blocks ${blocks}`) : null,
      it.evidence.length ? h('span', { class: 'plan-quotes', title: `${it.evidence.length} quote${it.evidence.length === 1 ? '' : 's'}` }, h('span', { 'aria-hidden': 'true' }, '❝ '), String(it.evidence.length), h('span', { class: 'sr' }, it.evidence.length === 1 ? ' quote' : ' quotes')) : null),
    h('span', { class: 'plan-go', 'aria-hidden': 'true' }, '›')))
}

/** An epic's progress over all its kept items: "0/4". */
function progress(st: ProductState, epic: Item) {
  const kids = st.items.filter(c => c.parentId === epic.id && c.status !== 'dropped')
  return `${kids.filter(c => c.status === 'done').length}/${kids.length}`
}

/** A column's items as groups under their epics' names (each a way to the epic's card in this column). */
function groups(ctx: PlanCtx, st: ProductState, hz: Horizon | 'done', items: Item[]) {
  if (!items.length) return h('p', { class: 'plan-empty' }, hz === 'done' ? 'Nothing finished yet.' : 'Nothing planned here.')
  return h('div', { class: 'plan-groups' }, ...byEpic(st, items).map(g => {
    const node = g.epic ? (hz !== 'done' && g.epic.horizon !== hz ? epicCopyId(g.epic.id, hz) : itemId(g.epic.id)) : null
    return h('section', { class: 'plan-group' },
      g.epic
        ? h('button', { class: 'plan-epic', type: 'button', 'data-node': node, onclick: () => ctx.planGo(ctx.backlog.tree.byId.has(node!) ? node! : itemId(g.epic!.id)) },
          h('span', { class: 'plan-epic-name' }, g.epic.title), h('span', { class: 'plan-epic-done', title: 'Done of all its items' }, progress(st, g.epic)), h('span', { class: 'plan-go', 'aria-hidden': 'true' }, '›'))
        : h('div', { class: 'plan-epic loose' }, h('span', { class: 'plan-epic-name' }, 'Not in an epic')),
      h('ul', { class: 'plan-rows' }, ...g.items.map(it => itemRow(ctx, st, it))))
  }))
}

/** "3 items · 1 blocked": what a column holds and how much of it waits. */
function tally(ctx: Ctx, st: ProductState, items: Item[]) {
  const blocked = items.filter(i => standing(ctx, st, i).waitsOn.length > 0).length
  return h('span', null, `${items.length} item${items.length === 1 ? '' : 's'}`, ' · ', h('span', { class: blocked ? 'plan-warn' : '' }, `${blocked} blocked`))
}

/** The columns of a product in the map's time order: its timeline, then the shelf. */
function columnsOf(ctx: PlanCtx, pid: string): NodeData[] {
  const t = ctx.backlog.tree, p = t.byId.get(productNodeId(pid))
  return p == null ? [] : t.children[p].map(c => ctx.backlog.data[c]).filter(d => d.kind === 'horizon' || d.kind === 'done')
}

/** The column after `hz` in time order with open work, for "View month →". */
function nextColumn(ctx: PlanCtx, pid: string, id: string): NodeData | null {
  const cols = columnsOf(ctx, pid), k = cols.findIndex(c => c.id === id)
  return k >= 0 ? cols[k + 1] ?? null : null
}

/** A column's page head: its name, its window and goal (a plan that has ended says so first), what it holds, and the next column. */
function columnHead(ctx: PlanCtx, st: ProductState, d: NodeData, hz: Horizon | 'done', items: Item[], product: boolean) {
  const plan = hz === 'week' || hz === 'month' ? st.plans[hz] : undefined
  const ended = plan && planEnded(plan, today())
  const next = nextColumn(ctx, st.product.id, d.id)
  return h('header', { class: `plan-col-head tone-${d.tone}` },
    h('div', { class: 'plan-kicker' }, h('span', null, product ? `${horizonName(hz as Horizon)}` : hz === 'done' ? 'Done' : horizonName(hz as Horizon)),
      plan ? h('span', { class: ended ? 'plan-stale' : 'plan-window' }, ended ? endedText(plan.to) : windowText(plan.from, plan.to)) : null),
    plan ? h('p', { class: 'plan-goal' }, plan.goal) : d.goal && hz !== 'done' ? h('p', { class: 'plan-goal quiet' }, d.goal) : null,
    h('div', { class: 'plan-tally' }, tally(ctx, st, items),
      next ? h('button', { class: 'plan-next', type: 'button', 'data-act': 'plan-next', 'data-node': next.id, onclick: () => ctx.planGo(next.id) }, `View ${next.kind === 'done' ? 'Done' : next.title.replace(/^This /, '').toLowerCase().replace(/^q/, 'Q').replace(/^later$/, 'Later')} →`) : null))
}

/** "Also in This month": items of the epics shown here that sit in the next column, so an epic's rest is one glance away. */
function alsoNext(ctx: PlanCtx, st: ProductState, d: NodeData, items: Item[]) {
  const next = nextColumn(ctx, st.product.id, d.id)
  if (!next?.horizon) return null
  const epics = new Set(items.map(i => i.parentId).filter(Boolean))
  const more = columnItems(st, next.horizon).filter(i => i.parentId && epics.has(i.parentId))
  if (!more.length) return null
  return h('section', { class: 'plan-also' }, h('h3', { class: 'plan-label' }, `Also in ${next.title}`), h('ul', { class: 'plan-rows' }, ...more.map(it => itemRow(ctx, st, it))))
}

/** A strip of the place's neighbours: the portfolio's products, a product's columns, the place lit; each a tap there. */
function overview(ctx: PlanCtx, d: NodeData | null) {
  const bl = ctx.backlog
  if (!d || d.kind === 'root') {
    return h('nav', { class: 'plan-overview grid', 'aria-label': 'Products on the map' }, ...bl.products.map(p => {
      const n = bl.data[bl.tree.byId.get(productNodeId(p.id)) ?? 0]
      return h('button', { type: 'button', class: 'plan-tile', 'data-node': productNodeId(p.id), 'aria-label': p.name, title: p.name, onclick: () => ctx.planGo(productNodeId(p.id)) },
        n?.mark ? symbolEl(n.mark.symbol, n.mark.accent) : null)
    }))
  }
  if (!d.productId) return null
  const cols = columnsOf(ctx, d.productId), st = bl.states.get(d.productId)
  if (!st || cols.length < 2) return null
  // The column the page is about: the place itself, or the one holding the item or epic.
  const at = d.kind === 'horizon' || d.kind === 'done' ? d.id : d.horizon ? horizonNodeId(d.productId, d.sub === 'done' ? 'done' : d.horizon) : d.kind === 'product' ? horizonNodeId(d.productId, 'week') : ''
  return h('nav', { class: 'plan-overview strip', 'aria-label': `${st.product.name}'s timeline` }, ...cols.map(c => {
    const n = c.horizon ? columnItems(st, c.horizon).length : columnItems(st, 'done').length
    return h('button', { type: 'button', class: `plan-seg tone-${c.tone}${c.id === at ? ' here' : ''}`, 'data-node': c.id, 'aria-current': c.id === at ? 'true' : null, style: `--n: ${Math.max(1, Math.min(8, n))}`, onclick: () => ctx.planGo(c.id) },
      h('span', { class: 'plan-seg-name' }, c.title.replace(/^This (\w)/, (_, w: string) => w.toUpperCase())), h('span', { class: 'plan-seg-n' }, String(n)))
  }))
}

function portfolioPage(ctx: PlanCtx) {
  const bl = ctx.backlog, date = today()
  // Plans that ran out on one day across products are said once, by the brief over the list (rank 20).
  const shared = sharedEnds(bl.products.map(p => bl.states.get(p.id)?.plans.week), date)
  return [
    h('header', { class: 'plan-head' }, h('h2', { class: 'plan-title', tabindex: -1 }, 'Portfolio')),
    briefSection(asPlan(ctx), null),
    h('h3', { class: 'plan-label' }, productsLabel(bl.products)),
    h('ul', { class: 'plan-rows products' }, ...bl.products.map(p => {
      const st = bl.states.get(p.id), n = bl.data[bl.tree.byId.get(productNodeId(p.id)) ?? 0]
      const week = st?.plans.week
      const blocked = st ? st.items.filter(i => i.horizon === 'week' && standing(ctx, st, i).waitsOn.length > 0).length : 0
      return h('li', null, h('button', { class: 'plan-row product', type: 'button', 'data-node': productNodeId(p.id), onclick: () => ctx.planGo(productNodeId(p.id)) },
        n?.mark ? symbolEl(n.mark.symbol, n.mark.accent) : h('span'),
        h('span', { class: 'plan-name' }, p.name, week ? h('span', { class: 'plan-sub' }, week.goal) : null),
        h('span', { class: 'plan-meta' }, blocked ? h('span', { class: 'plan-warn' }, `${blocked} blocked`) : null, week && planEnded(week, date) && !shared.has(week.to) ? h('span', { class: 'plan-stale' },endedText(week.to).replace('Plan ended', 'Ended')) : null),
        h('span', { class: 'plan-go', 'aria-hidden': 'true' }, '›')))
    })),
  ]
}

function productPage(ctx: PlanCtx, st: ProductState, d: NodeData) {
  const week = ctx.backlog.data[ctx.backlog.tree.byId.get(horizonNodeId(st.product.id, 'week')) ?? -1]
  const items = columnItems(st, 'week')
  return [
    h('header', { class: 'plan-head' }, h('h2', { class: 'plan-title', tabindex: -1 }, st.product.name), h('p', { class: 'plan-vision' }, st.product.vision)),
    week ? columnHead(ctx, st, week, 'week', items, true) : null,
    groups(ctx, st, 'week', items),
    week ? alsoNext(ctx, st, week, items) : null,
    d.kind === 'product' && !week ? h('p', { class: 'plan-empty' }, 'No This week yet.') : null,
  ]
}

function columnPage(ctx: PlanCtx, st: ProductState, d: NodeData) {
  const hz = d.kind === 'done' ? 'done' : d.horizon!
  const items = columnItems(st, hz)
  return [
    h('header', { class: 'plan-head' }, h('p', { class: 'plan-crumb' }, st.product.name), h('h2', { class: 'plan-title', tabindex: -1 }, d.title)),
    columnHead(ctx, st, d, hz, items, false),
    groups(ctx, st, hz, items),
    hz !== 'done' ? alsoNext(ctx, st, d, items) : null,
  ]
}

function epicPage(ctx: PlanCtx, st: ProductState, epic: Item) {
  const kids = st.items.filter(c => c.parentId === epic.id && c.status !== 'dropped')
  const hzs = [...new Set(kids.filter(k => k.status === 'open').map(k => k.horizon))].sort(horizonOrder)
  const done = kids.filter(k => k.status === 'done')
  return [
    h('header', { class: 'plan-head' }, h('p', { class: 'plan-crumb' }, `${st.product.name} · Epic · ${progress(st, epic)} done`), h('h2', { class: 'plan-title', tabindex: -1 }, epic.title), h('p', { class: 'plan-summary' }, epic.summary)),
    ...hzs.map(hz => h('section', { class: `plan-group tone-${horizonTone(hz)}` },
      h('h3', { class: 'plan-label' }, horizonName(hz)),
      h('ul', { class: 'plan-rows' }, ...kids.filter(k => k.status === 'open' && k.horizon === hz).sort((a, b) => a.rank - b.rank).map(it => itemRow(ctx, st, it))))),
    done.length ? h('section', { class: 'plan-group tone-done' }, h('h3', { class: 'plan-label' }, 'Done'), h('ul', { class: 'plan-rows' }, ...done.map(it => itemRow(ctx, st, it)))) : null,
    epic.evidence.length ? h('section', { class: 'plan-evidence' }, h('h3', { class: 'plan-label' }, `Evidence · ${epic.evidence.length}`), saidTrail(ctx, st, saidOf(st.sources, epic.evidence))) : null,
  ]
}

function itemPage(ctx: PlanCtx, st: ProductState, it: Item) {
  // Everything it names and everything it holds, in any product: another team's work is named with its product.
  // A done item that names open work was marked done anyway (core/finish.ts): those stay locked here, and the label says so.
  const s = standing(ctx, st, it), open = new Set(it.status === 'done' ? s.named.filter(n => n.it.status === 'open') : s.waitsOn)
  const epic = it.parentId ? st.items.find(e => e.id === it.parentId) : null
  const link = (o: Dep, warn: boolean) => h('li', null, h('button', { class: `plan-row${warn ? ' blocked' : ''}`, type: 'button', 'data-node': itemId(o.it.id), onclick: () => ctx.planGo(itemId(o.it.id)) },
    h('span', { class: 'plan-mark', 'aria-hidden': 'true' }, warn ? '🔒︎' : '◇'), h('span', { class: 'plan-name' }, nameFrom(st.product.id, o), o.it.status !== 'open' ? h('span', { class: 'plan-sub' }, o.it.status === 'done' ? 'Done' : 'Dropped') : null), h('span', { class: 'plan-go', 'aria-hidden': 'true' }, '›')))
  const where = it.status === 'open' ? horizonName(it.horizon) : it.status === 'done' ? 'Done' : 'Dropped'
  return [
    h('header', { class: 'plan-head' },
      h('p', { class: 'plan-crumb' }, h('span', { class: `chip tone-${it.status === 'done' ? 'done' : horizonTone(it.horizon)}` }, where),
        epic ? h('button', { class: 'link', type: 'button', 'data-node': itemId(epic.id), onclick: () => ctx.planGo(itemId(epic.id)) }, epic.title) : null),
      h('h2', { class: 'plan-title', tabindex: -1 }, it.title),
      summaryEl(ctx, st, it, 'plan-summary')),
    s.named.length ? h('section', null, h('h3', { class: `plan-label${open.size ? ' warn' : ''}` }, it.status === 'done' && open.size ? `Recorded complete · ${open.size} still open` : `Waits on · ${open.size} open`), h('ul', { class: 'plan-rows' }, ...s.named.map(w => link(w, open.has(w))))) : null,
    s.holds.length ? h('section', null, h('h3', { class: 'plan-label' }, `Blocks · ${s.holds.length}`), h('ul', { class: 'plan-rows' }, ...s.holds.map(b => link(b, false)))) : null,
    h('section', { class: 'plan-evidence' }, h('h3', { class: 'plan-label' }, `Evidence · ${it.evidence.length}`), saidTrail(ctx, st, saidOf(st.sources, it.evidence))),
    h('div', { class: 'plan-actions' },
      h('button', { type: 'button', 'data-act': 'plan-on-map', onclick: () => ctx.showMap(false) }, 'Show on map'),
      h('button', { type: 'button', class: 'quiet', 'data-act': 'plan-details', onclick: () => ctx.showMap(true) }, 'Edit in Details')),
  ]
}

/** The card Plan last drew, so a live re-render keeps its scroll and a new card starts at the top. */
let drawn: string | null = null

/**
 * Where Plan was read, waiting to be put back when Plan next draws the card it was read on (history's Back and Forward,
 * ui/inquiry.ts; Astra 6.3 review 5, barrier 2: the phone's Plan reopened the blocked list at its top). Back lands the
 * view after the panels draw, and the flight draws the places it passes on its way: the reading waits for its own card,
 * a few seconds at most, and a touch, wheel or key of the person's own on Plan ends the wait.
 */
let waiting: { of: string; at: Anchor; until: number } | null = null
const WAIT_MS = 3000

/** Where Plan's page is being read: the card it shows ('' the portfolio) and the object at its top; null where it does not scroll. */
export function planReading(root: HTMLElement): { of: string; at: Anchor } | null {
  const page = root.hidden ? null : root.querySelector<HTMLElement>('.plan-page'), at = page ? anchorOf(page) : null
  return page && at ? { of: page.dataset.node ?? '', at } : null
}

/** Puts Plan back where it was read on card `of`: now where it shows that card, and again when it next draws it. */
export function planReadAt(root: HTMLElement, of: string, at: Anchor) {
  waiting = { of, at, until: performance.now() + WAIT_MS }
  const page = root.querySelector<HTMLElement>('.plan-page')
  if (page && drawn === of) scrollToAnchor(page, at)
}

/**
 * Draws Plan for card `d` (the selection, else the place; null the portfolio) into `root`, when it is shown. Hidden, it
 * holds nothing, so its rows never double the Details panel's for a search or a screen reader.
 */
export function renderPlan(root: HTMLElement, ctx: PlanCtx, d: NodeData | null) {
  if (root.hidden) { if (root.firstChild) root.replaceChildren(); drawn = null; return }
  const page = root.querySelector<HTMLElement>('.plan-page') ?? h('div', { class: 'plan-page' })
  const key = d?.id ?? ''
  const keep = key === drawn ? page.scrollTop : 0
  const focusKey = (document.activeElement as HTMLElement | null)?.closest?.('#plan') ? (document.activeElement as HTMLElement).dataset.node ?? (document.activeElement as HTMLElement).dataset.act : null
  const bl = ctx.backlog, st = d?.productId ? bl.states.get(d.productId) : undefined
  let body: (Node | string | null | false | undefined)[] = []
  if (!d || d.kind === 'root' || !st) body = portfolioPage(ctx)
  else if (d.kind === 'product') body = productPage(ctx, st, d)
  else if (d.kind === 'horizon' || d.kind === 'done') body = columnPage(ctx, st, d)
  else {
    const it = st.items.find(i => i.id === d.itemId)
    body = !it ? portfolioPage(ctx) : it.kind === 'epic' ? epicPage(ctx, st, it) : itemPage(ctx, st, it)
  }
  page.replaceChildren(...nodes(body))
  page.dataset.node = key
  const ov = overview(ctx, d)
  root.replaceChildren(page, ...nodes([ov]))
  // The strip shows the place's own column, however far along the timeline it is.
  const here = root.querySelector<HTMLElement>('.plan-seg.here'), strip = here?.parentElement
  if (here && strip) strip.scrollLeft = Math.max(0, here.offsetLeft - strip.clientWidth / 2 + here.offsetWidth / 2)
  page.scrollTop = keep
  if (waiting && performance.now() > waiting.until) waiting = null
  if (waiting?.of === key) scrollToAnchor(page, waiting.at)
  const newPage = key !== drawn
  drawn = key
  if (focusKey && !newPage) root.querySelector<HTMLElement>(`[data-node="${CSS.escape(focusKey)}"], [data-act="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true })
  else if (newPage && root.contains(document.activeElement)) root.querySelector<HTMLElement>('.plan-title')?.focus({ preventScroll: true })
}

/**
 * Plan's swipe: a finger drawn across a column's page (60 px or more, mostly sideways) goes to the column beside it in
 * time order, the next page sliding in from the side it was drawn from (at once under reduced motion). Up and down
 * stay the page's own scroll.
 */
export function wirePlan(root: HTMLElement, ctx: PlanCtx) {
  let from: { id: number; x: number; y: number } | null = null
  // The person reading on: no Back's reading is put back over their own.
  for (const e of ['pointerdown', 'wheel', 'keydown'] as const) root.addEventListener(e, () => { waiting = null }, { passive: true })
  root.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && e.isPrimary) from = { id: e.pointerId, x: e.clientX, y: e.clientY } })
  root.addEventListener('pointercancel', () => { from = null })
  root.addEventListener('pointerup', e => {
    const f = from
    from = null
    if (!f || f.id !== e.pointerId) return
    const dx = e.clientX - f.x, dy = e.clientY - f.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(dy)) return
    const dir = dx < 0 ? 1 : -1, d = shownNode(ctx), to = besideColumn(ctx, d, dir)
    if (!to) return
    ctx.planGo(to)
    const page = root.querySelector<HTMLElement>('.plan-page')
    if (page && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      page.animate([{ transform: `translateX(${dir * 48}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
  })
}

/** The card Plan shows, by the id it was drawn for. */
function shownNode(ctx: PlanCtx): NodeData | null {
  const i = drawn ? ctx.backlog.tree.byId.get(drawn) : undefined
  return i != null ? ctx.backlog.data[i] : null
}

/**
 * Ctx for what Plan reuses from Details (the brief's rows): its way to a card is Plan's, which keeps focus in Plan.
 * Everything else is the app itself, what its methods write included: an object made on the app (Object.create) took
 * those writes as its own, so a reader opened from Plan wrote its line where the app's history never read it, and a
 * phone's Back from Maya's commitment found the forecast without line 6 (Astra 6.3 review 4, flaw 1).
 */
export const asPlan = <T extends Pick<PlanCtx, 'planGo'>>(ctx: T): T =>
  new Proxy(ctx, { get: (t, k, r) => (k === 'fly' ? (id: string) => t.planGo(id) : Reflect.get(t, k, r)) })

/** The column beside the one Plan shows, `dir` 1 the next in time and -1 the one before: a swipe's way. Null where there is none. */
export function besideColumn(ctx: PlanCtx, d: NodeData | null, dir: 1 | -1): string | null {
  if (!d?.productId) return null
  const cols = columnsOf(ctx, d.productId)
  const at = d.kind === 'product' ? horizonNodeId(d.productId, 'week') : d.kind === 'horizon' || d.kind === 'done' ? d.id : null
  if (!at) return null
  const k = cols.findIndex(c => c.id === at)
  // The product's page is its This week: a swipe back from This week returns to it.
  if (d.kind !== 'product' && k === 0 && dir === -1) return productNodeId(d.productId)
  return k >= 0 ? cols[k + dir]?.id ?? null : null
}
