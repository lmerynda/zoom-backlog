// Turns the products' states into the tree the viewer zooms through (docs/design.md, zoom levels):
// portfolio -> product -> its horizons (and a Done box) -> epics and loose items -> an epic's items -> an
// item's summary and quotes (drawn by the renderer from NodeData). An item keeps its own horizon: an epic is
// drawn in every horizon where it has open items, each copy holding only the items that sit there.
import type { Evidence, Horizon, Item, Product, ProductId, ProductState } from './core/types.ts'
import { Tree, type TreeNode } from './zoom/tree.ts'
import { horizonName, horizonOrder, isQuarter, quarterMonths, quarterOf } from './core/horizon.ts'
import type { Tone } from './palette.ts'

export type NodeKind = 'root' | 'product' | 'horizon' | 'done' | 'epic' | 'item'

/** An evidence quote as an item's open face draws it: the quote and the title of the source it comes from. */
export interface Quote { evidence: Evidence; source: string }

/** What a card says; index-aligned with the Tree's nodes. */
export interface NodeData {
  id: string
  kind: NodeKind
  title: string
  productId: ProductId | null
  /** Colour family: the horizon an item sits in, or 'done'. */
  tone: Tone
  horizon: Horizon | null
  itemId: string | null
  /** A product's or horizon's goal, shown on its card. */
  goal: string
  /** A horizon's window, or an item's status line. */
  sub: string
  /** The neutral line at the foot of the card; a blocked card's "blocked by N" is drawn apart from it, from `blockers`. */
  foot: string
  /** A second, warning-coloured foot note (sources the groomer has not read). */
  alert: string
  /** Open items this item waits on. */
  blockers: number
  /** Finished and all work, for a product (its items) and an epic (its children); dropped work counts in neither. Null elsewhere. */
  progress: [done: number, total: number] | null
  /** For an epic drawn in a horizon other than its own: the id of its home card (`i:<epicId>`). Null elsewhere. */
  copyOf: string | null
  /** An item's or epic's summary, drawn when the item opens past the last zoom level. */
  summary: string
  /** An item's or epic's evidence, drawn as quote cards inside its open face. */
  quotes: Quote[]
}

export interface Backlog {
  tree: Tree
  data: NodeData[]
  states: Map<ProductId, ProductState>
  products: Product[]
}

/** A horizon's colour family: every quarter shares one. */
export const horizonTone = (h: Horizon): Tone => (isQuarter(h) ? 'quarter' : h)
/** The columns a product draws: week, month, each quarter holding open work in time order, Later. */
export const horizonsOf = (open: Item[]): Horizon[] =>
  [...new Set<Horizon>(['week', 'month', 'later', ...open.map(i => i.horizon)])].sort(horizonOrder)

export const itemId = (id: string) => `i:${id}`
export const productNodeId = (id: ProductId) => `p:${id}`
export const horizonNodeId = (pid: ProductId, h: Horizon | 'done') => (h === 'done' ? `d:${pid}` : `h:${pid}:${h}`)
/** An epic's copy in a horizon other than its own; its home card keeps `i:<epicId>`. */
export const epicCopyId = (id: string, h: Horizon) => `i:${id}@${h}`

/**
 * A product lays its horizons out as full-height columns across it, and Done as a slimmer last one, in the local
 * units of a 240 x 150 card: sized so the columns fill the product's content box and its horizons' work
 * reads at the product's fit. A column's header band stays as tall as a closed horizon card's. Every column of a
 * product is as tall as its fullest column needs (COLUMN_H for its rows of cards, up to five), so a product with
 * little work does not show tall empty trays. A column with more than five cards widens into lanes instead of
 * shrinking them (two lanes up to ten cards, three up to fifteen), filled row by row in rank order: a two-year
 * roadmap's Later keeps readable cards.
 */
const COLUMN_W = 240, DONE_W = 200
const COLUMN_BAND = 45, DONE_BAND = 45
/** A product's column height for the most cards any of its columns holds. */
/** How many lanes a column of this many cards takes. */
export const columnLanes = (cards: number) => (cards <= 5 ? 1 : cards <= 10 ? 2 : 3)
/** A product's column height for the most rows of cards any of its columns holds. */
export const columnHeight = (cards: number) => Math.min(430, Math.max(170, 45 + 131 * Math.min(cards, 5)))

/**
 * Where a product's k-th column sits: one row for up to six columns, else rows of even length read like text, so a
 * roadmap of many quarters keeps the product's shape instead of a thin strip.
 */
export const columnCell = (n: number) => { const per = n <= 6 ? n : Math.ceil(n / Math.ceil(n / 6)); return (k: number): [number, number] => [k % per, Math.floor(k / per)] }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "1 Dec - 7 Dec" from two ISO dates. */
export function windowText(from: string, to: string): string {
  const f = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `${f(from)} to ${f(to)}`
}

/** Done against all of a set of items; dropped items are neither. */
function tally(items: Item[]): [number, number] {
  const kept = items.filter(i => i.status !== 'dropped')
  return [kept.filter(i => i.status === 'done').length, kept.length]
}

/** What a progress bar's tally says in words: the same count the bar draws. */
export const tallyText = ([done, total]: [number, number], none: string) => (total ? `${done} of ${total} done` : none)

/** "Planning call, 24 Nov · line 23", or "· lines 3 to 5". */
export const citeText = (q: Quote) => `${q.source} · ${q.evidence.from === q.evidence.to ? `line ${q.evidence.from}` : `lines ${q.evidence.from} to ${q.evidence.to}`}`

const byRank = (a: Item, b: Item) => a.rank - b.rank || a.id.localeCompare(b.id)

/** `today` (an ISO date) marks a quarter that has ended as past. */
export function buildBacklog(products: Product[], states: Map<ProductId, ProductState>, today: string): Backlog {
  const thisQuarter = quarterOf(today)
  const nodes: TreeNode[] = []
  const blank = { goal: '', sub: '', foot: '', alert: '', blockers: 0, itemId: null, horizon: null, progress: null, copyOf: null, summary: '', quotes: [] }
  const data: NodeData[] = [{ ...blank, id: '', kind: 'root', title: 'Portfolio', productId: null, tone: 'root' }]
  const links: [string, string][] = []
  const add = (n: TreeNode, d: Omit<NodeData, 'id' | 'kind'>) => {
    nodes.push(n)
    data.push({ id: n.id, kind: n.kind as NodeKind, ...d })
  }

  for (const product of products) {
    const st = states.get(product.id)
    if (!st) continue
    const pid = product.id
    const open = st.items.filter(i => i.status === 'open')
    const ungroomed = st.sources.filter(s => !s.groomed).length
    const sourceTitle = new Map(st.sources.map(s => [s.id, s.title]))
    // A product's bar and its foot count one population: its items (not epics), dropped ones in neither.
    const productTally = tally(st.items.filter(i => i.kind === 'item'))
    add({ id: productNodeId(pid), parent: null, kind: 'product', header: 0.2 }, {
      ...blank, title: product.name, productId: pid, tone: 'product',
      goal: st.plans.week?.goal ?? product.vision,
      foot: tallyText(productTally, 'No items yet'),
      alert: ungroomed ? `${ungroomed} new ${ungroomed === 1 ? 'source' : 'sources'}` : '',
      progress: productTally,
    })
    const done = st.items.filter(i => i.status === 'done').sort(byRank)
    const openById = new Map(open.map(i => [i.id, i]))
    // An item sits in its epic while that epic is open: in the epic's card for the item's own horizon.
    const inEpic = (i: Item) => !!i.parentId && openById.get(i.parentId)?.kind === 'epic'
    const kidsOf = (epic: string) => st.items.filter(c => c.parentId === epic && c.status !== 'dropped')
    const openKids = (epic: string, h: Horizon) => open.filter(c => c.parentId === epic && c.horizon === h).sort(byRank)

    const horizons = horizonsOf(open)
    const work = horizons.map(h => ({
      own: open.filter(i => i.horizon === h && !inEpic(i)).sort(byRank),
      // Epics from other horizons with open items here, after the horizon's own work.
      visiting: open.filter(e => e.kind === 'epic' && e.horizon !== h && openKids(e.id, h).length > 0).sort(byRank),
    }))
    const counts = work.map(w => w.own.length + w.visiting.length)
    const cell = columnCell(horizons.length + (done.length ? 1 : 0))
    const colH = columnHeight(Math.max(done.length, ...counts.map(n => Math.ceil(n / columnLanes(n)))))
    horizons.forEach((h, col) => {
      const plan = h === 'week' || h === 'month' ? st.plans[h] : null
      const quarter = isQuarter(h)
      const { own, visiting } = work[col]
      add({ id: horizonNodeId(pid, h), parent: productNodeId(pid), kind: 'horizon', header: COLUMN_BAND / colH, cell: cell(col), size: [COLUMN_W * columnLanes(counts[col]), colH] }, {
        ...blank, title: horizonName(h), productId: pid, tone: horizonTone(h), horizon: h,
        // A quarter has no plan of its own: its epics say what it is for.
        goal: plan?.goal ?? (quarter ? own.concat(visiting).filter(e => e.kind === 'epic').map(e => e.title).join(', ') || plural(own.length, 'item') : h === 'later' ? 'Not planned yet.' : 'No goal set yet.'),
        sub: plan ? windowText(plan.from, plan.to) : quarter ? `${h < thisQuarter ? 'Past, ' : h === thisQuarter ? 'Now, ' : ''}${quarterMonths(h)}` : '',
        foot: plural(own.length + visiting.length, 'epic or item', 'epics and items'),
      })
      for (const it of own) {
        addItem(it, itemId(it.id), horizonNodeId(pid, h))
        if (it.kind === 'epic') for (const k of openKids(it.id, h)) addItem(k, itemId(k.id), itemId(it.id))
      }
      for (const e of visiting) {
        const kids = openKids(e.id, h), id = epicCopyId(e.id, h)
        add({ id, parent: horizonNodeId(pid, h), kind: 'epic', header: 0.16 }, {
          ...itemData(e), title: `${e.title} · ${kids.length} of ${kidsOf(e.id).length}`, tone: horizonTone(h), horizon: h,
          foot: `Epic in ${horizonName(e.horizon)}`, progress: null, copyOf: itemId(e.id),
        })
        for (const k of kids) addItem(k, itemId(k.id), id)
      }
    })
    if (done.length) {
      add({ id: horizonNodeId(pid, 'done'), parent: productNodeId(pid), kind: 'done', header: DONE_BAND / colH, cell: cell(horizons.length), size: [DONE_W, colH] }, {
        ...blank, title: 'Done', productId: pid, tone: 'done', foot: plural(done.length, 'finished item'),
      })
      for (const it of done) add({ id: itemId(it.id), parent: horizonNodeId(pid, 'done'), kind: it.kind, header: 0.16 }, itemData(it))
    }

    function itemData(it: Item): Omit<NodeData, 'id' | 'kind'> {
      const blockers = it.status === 'open' ? it.blockedBy.filter(b => openById.has(b)).length : 0
      const q = it.evidence.length
      let foot = q ? plural(q, 'quote') : ''
      let progress: [number, number] | null = null
      if (it.kind === 'epic') {
        // An epic's bar and foot count all its items; the foot says how many sit in other horizons.
        const kids = kidsOf(it.id)
        progress = tally(kids)
        const away = it.status === 'open' ? kids.filter(c => c.status === 'open' && c.horizon !== it.horizon).length : 0
        foot = [tallyText(progress, 'No items yet'), away ? `${away} elsewhere` : ''].filter(Boolean).join(' · ')
      }
      const quotes = it.evidence.map(evidence => ({ evidence, source: sourceTitle.get(evidence.sourceId) ?? evidence.sourceId }))
      return { ...blank, title: it.title, productId: pid, tone: it.status === 'done' ? 'done' : horizonTone(it.horizon), horizon: it.horizon, itemId: it.id, sub: it.status, foot, blockers, progress, summary: it.summary, quotes }
    }
    function addItem(it: Item, id: string, parent: string) {
      add({ id, parent, kind: it.kind, header: 0.16 }, itemData(it))
      for (const b of it.blockedBy) if (openById.has(b) && it.status === 'open') links.push([itemId(b), itemId(it.id)])
    }
  }
  return { tree: new Tree(nodes, links), data, states, products }
}
