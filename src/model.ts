// Turns the products' states into the tree the viewer zooms through (docs/design.md, zoom levels):
// portfolio -> product -> its horizons (and a Done box) -> epics and loose items -> an epic's items -> an
// item's summary and quotes (drawn by the renderer from NodeData). An item keeps its own horizon: an epic is
// drawn in every horizon where it has open items, each copy holding only the items that sit there.
import type { Evidence, Horizon, HorizonPlan, Item, Product, ProductId, ProductState } from './core/types.ts'
import { Tree, type TreeNode } from './zoom/tree.ts'
import { bySlot } from './core/portfolio.ts'
import { markOf } from './symbols.ts'
import { besideHeight, CARD_H, CARD_W, contentAspect, emWidth, epicCard, PRODUCT_PAD, READ_FOOT_PX, readBand, readCard, ROW_H, rowCardHeight, STACK_MAX, stackColumns, stackScale, stackedSize, stackSize, wrapColumns, type ReadShape } from './zoom/layout.ts'
import { dayText, endedText, horizonName, horizonOrder, isQuarter, planEnded, quarterMonths, quarterOf } from './core/horizon.ts'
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
  /** A horizon's window, an item's status line, or what a product holds (insideText). */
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
  /**
   * The last day (ISO) of the plan this card shows, once that day is before today: a week or month column's plan, and a
   * product's week plan (its face's goal). Drawn as a warning ("Plan ended 6 Dec"), never as a current plan. Null elsewhere.
   */
  ended: string | null
  /** A product's own symbol and accent (symbols.ts markOf), from the order products were created. Null elsewhere. */
  mark: { symbol: number; accent: number } | null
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
 * A product lays its horizons out as columns across it, then Done, in time order: each a stack of row cards drawn at
 * one size across the whole product (layout.ts stackSize), with a band of COLUMN_BAND units on top. A column is as
 * tall as its own cards need, an empty one a card's room, so little work leaves no tall empty tray. A column with
 * more than five cards widens into lanes instead of shrinking them (two lanes up to ten cards, three up to fifteen),
 * filled row by row in rank order: a two-year roadmap's Later keeps readable cards. Many columns wrap into rows that
 * read like text, as many per row as draws them largest in the product (layout.ts wrapColumns).
 */
export const COLUMN_BAND = 80
/** How many lanes a column of this many cards takes. */
export const columnLanes = (cards: number) => (cards <= 5 ? 1 : cards <= 10 ? 2 : 3)
/** A column's size for its cards: their rows in its lanes, or a card's room when it is empty. */
export const columnSize = (cards: number): [number, number] => { const lanes = columnLanes(cards); return stackSize(lanes, Math.max(1, Math.ceil(cards / lanes)), COLUMN_BAND) }
/** A column's size for cards `heights` units tall (row cards, and epics read by width: layout.ts epicCard). */
const tallColumn = (heights: number[]): [number, number] => stackedSize(columnLanes(heights.length), heights, COLUMN_BAND)
/** A product's band as a share of its card: a tenth over one row of columns, less over more, so the columns get the room. */
export const productHeader = (rows: number) => (rows > 1 ? 0.08 : 0.1)

/** Taller row cards a desktop product tries, tallest first (productColumns): up to a base card's CARD_H. */
const ROW_TALL = [CARD_H, 140, 130, 120]

/**
 * A product's columns, each open horizon's cards (`cards`: their heights in units, a row card's ROW_H) and then Done's
 * (`done`, the same): their sizes and grid cells. A map that reads products by width (`read`, layout.ts readShape: a
 * phone, 200%) stacks them in rows top-down (stackColumns), each as tall as its cards (an epic read by width is taller:
 * epicCard; a card at a product's landing as tall as its face: rowCardHeight); a desktop wraps them into the product's
 * landscape card (wrapColumns), where Done with four cards or more takes two lanes if that draws the product's columns
 * larger (a roadmap wrapped into rows, whose second row Done would otherwise make tall), and its row cards are `rowH`
 * tall: the tallest of ROW_TALL that draws its columns no smaller, else ROW_H.
 */
export function productColumns(cards: number[][], doneCards: number[], read: ReadShape | null): { sizes: [number, number][]; cells: [number, number][]; rowH: number } {
  const done = doneCards.length
  if (read) {
    const sizes = [...cards.map(tallColumn), ...(done ? [tallColumn(doneCards)] : [])]
    return { sizes, cells: stackColumns(sizes, read.width, read.across), rowH: ROW_H }
  }
  const counts = cards.map(c => c.length)
  const aspect = (rows: number) => contentAspect(productHeader(rows), undefined, undefined, PRODUCT_PAD)
  // A stacked column's row cards `rowH` tall; a column of more than STACK_MAX packs base cards and keeps ROW_H.
  const column = (n: number, lanes: number, rowH: number) => stackedSize(lanes, Array<number>(n).fill(n <= STACK_MAX ? rowH : ROW_H), COLUMN_BAND)
  const plan = (doneLanes: number, rowH: number) => {
    const sizes = [...counts.map(n => column(n, columnLanes(n), rowH)), ...(done ? [column(done, doneLanes, rowH)] : [])]
    return { sizes, rowH, ...wrapColumns(sizes, aspect) }
  }
  const one = plan(columnLanes(done), ROW_H)
  const two = done >= 4 && columnLanes(done) === 1 ? plan(2, ROW_H) : null
  const best = two && two.scale > one.scale * 1.0001 ? two : one
  // Row cards as tall as the product's landscape card leaves room for at the same scale: a wide roadmap's rows end with
  // room under them (1920 Atlas Payments: ~110 px), and its names drew at 11 px in two lines over 10 px feet at 1440.
  const lanes = best === two ? 2 : columnLanes(done)
  const { sizes, cells, rowH } = ROW_TALL.map(h => plan(lanes, h)).find(p => p.scale >= best.scale * (1 - 1e-9)) ?? best
  return { sizes, cells, rowH }
}

/**
 * CSS px per unit of the cards of a product of open horizons holding `counts` cards and Done `done`, at its landing read
 * by `read` (layout.ts stackScale): its columns' widths are their lanes', whatever their cards' heights.
 */
function readScale(counts: number[], done: number, read: ReadShape): number {
  const sizes = [...counts, ...(done ? [done] : [])].map(columnSize)
  return stackScale(sizes, stackColumns(sizes, read.width, read.across), read.width)
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * What a product holds, in one line under its goal on its closed face: its columns' cards in time order ("3 this week ·
 * 3 this month · 4 later"), one quarter by its name ("1 in Q1 2027"), more counted together ("12 in 8 quarters"), empty
 * columns left out. The column feet count the same cards.
 */
export function insideText(columns: [Horizon, number][]): string {
  const of = (h: Horizon) => columns.find(([c, n]) => n > 0 && c === h)?.[1]
  const quarters = columns.filter(([c, n]) => n > 0 && isQuarter(c))
  const q = quarters.reduce((s, [, n]) => s + n, 0)
  const where = quarters.length === 1 ? horizonName(quarters[0][0]) : plural(quarters.length, 'quarter')
  return [of('week') && `${of('week')} this week`, of('month') && `${of('month')} this month`, q && `${q} in ${where}`, of('later') && `${of('later')} later`].filter(Boolean).join(' · ')
}

/**
 * What a quarter's band says it is for: its epics' names where it has two or more; else how much it holds ("1 epic, 4
 * items", "1 item"): one epic's name is on its card right under the band.
 */
export const quarterGoal = (epics: string[], items: number) =>
  epics.length > 1 ? epics.join(', ') : [epics.length ? plural(1, 'epic') : '', items || !epics.length ? plural(items, 'item') : ''].filter(Boolean).join(', ')

/** "30 Nov–6 Dec" from two ISO dates, or "1–7 Dec" within one month: short enough to sit beside a column's name. */
export function windowText(from: string, to: string): string {
  const day = (s: string) => new Date(`${s}T00:00:00`)
  const f = (s: string) => day(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const a = day(from), b = day(to)
  return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? `${a.getDate()}–${f(to)}` : `${f(from)}–${f(to)}`
}

/** Done against all of a set of items; dropped items are neither. */
function tally(items: Item[]): [number, number] {
  const kept = items.filter(i => i.status !== 'dropped')
  return [kept.filter(i => i.status === 'done').length, kept.length]
}

/** What a progress bar's tally says in words: the same count the bar draws. */
export const tallyText = ([done, total]: [number, number], none: string) => (total ? `${done} of ${total} done` : none)

/**
 * A card's foot (`foot`) and its shorter forms, longest first, for a line with less room: "3 of 51 items done" then "3 of
 * 51 done"; an epic's "0 of 5 done · 3 elsewhere" then "0 of 5 done"; an epic's copy "0 of 3 done · epic in This week"
 * then "0 of 3 done": where it lives is said one way at every size ("· in This week" at 1920 beside "epic in This week"
 * at 1440 read as two things). A count always says how many of how many ("N of M done"): only what follows it drops,
 * never its "of M". Never "X/Y": one form across a view.
 */
export function footNotes(progress: [number, number] | null, foot: string): string[] {
  const parts = foot.split(' · ')
  const forms = parts.map((_, k) => parts.slice(0, parts.length - k).join(' · '))
  return [...new Set(progress && foot ? [...forms, tallyText(progress, foot)] : forms)]
}

/**
 * An epic's copy's foot: the epic's progress, as its home card says it (a continuation never reads like progress: "1 of 3
 * here" beside "0 of 3 done"), and where the epic itself is. How many of its items sit here is the card's to show (its
 * items) and Details' ("1 of 3 here in This month"): at a column's landing "0 of 3 done · 1 here · epic in This week" read
 * as a third count.
 */
export const copyFoot = (progress: [number, number], home: Horizon) => `${tallyText(progress, 'No items yet')} · epic in ${horizonName(home)}`

/** What Done holds, by kind: "3 items and 1 epic finished". */
export const finishedText = (done: Item[]) => {
  const items = done.filter(i => i.kind === 'item').length, epics = done.length - items
  return `${[items ? plural(items, 'item') : '', epics ? plural(epics, 'epic') : ''].filter(Boolean).join(' and ')} finished`
}

/** "Planning call, 24 Nov · line 23", or "· lines 3 to 5". */
export const citeText = (q: Quote) => `${q.source} · ${q.evidence.from === q.evidence.to ? `line ${q.evidence.from}` : `lines ${q.evidence.from} to ${q.evidence.to}`}`

const byRank = (a: Item, b: Item) => a.rank - b.rank || a.id.localeCompare(b.id)

/**
 * `today` (an ISO date) marks a quarter that has ended as past. `read`: how the map reads a product (layout.ts
 * readShape), null on a desktop: there a product is a landscape card; else its card is as tall as its columns stacked
 * for that width need. `epics`, read by width: 'open', each epic as tall as its items wrapped to the map's width
 * (epicCard), the layout an epic's landing and the cards inside it are read in; 'folded', each a row card (its name,
 * bar and count), the layout a product's and a column's landings are read in (main.ts ensureFor). A desktop folds its
 * epics into row cards either way.
 */
export function buildBacklog(products: Product[], states: Map<ProductId, ProductState>, today: string, read: ReadShape | null, epics: 'open' | 'folded'): Backlog {
  const thisQuarter = quarterOf(today)
  const nodes: TreeNode[] = []
  const blank = { goal: '', sub: '', foot: '', alert: '', blockers: 0, itemId: null, horizon: null, progress: null, copyOf: null, summary: '', quotes: [], ended: null, mark: null }
  const data: NodeData[] = [{ ...blank, id: '', kind: 'root', title: 'Portfolio', productId: null, tone: 'root' }]
  const links: [string, string][] = []
  const add = (n: TreeNode, d: Omit<NodeData, 'id' | 'kind'>) => {
    nodes.push(n)
    data.push({ id: n.id, kind: n.kind as NodeKind, ...d })
  }

  // The products in reading order, by slot: the portfolio's cells and the order its Inside list, its arrows and a phone's
  // products read by width follow.
  for (const product of bySlot(products)) {
    const st = states.get(product.id)
    if (!st) continue
    const pid = product.id
    const open = st.items.filter(i => i.status === 'open')
    const ungroomed = st.sources.filter(s => !s.groomed).length
    const sourceTitle = new Map(st.sources.map(s => [s.id, s.title]))
    // A product's bar and its foot count one population: its items (not epics), dropped ones in neither.
    const productTally = tally(st.items.filter(i => i.kind === 'item'))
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
    // Read by width with its epics folded (a product's and its columns' landings), a card is as tall as its closed face
    // needs at the product's landing (layout.ts rowCardHeight), drawn at the scale its columns stack to the map's width at.
    const scale = read ? readScale(counts, done.length, read) : 0
    const rowCard = (h: number) => ({ size: [CARD_W, h] as [number, number], header: (0.16 * CARD_H) / h })
    // With them open (an epic's landing), an epic in a stacked column is as tall as its items wrapped to the map's width
    // (layout.ts epicCard).
    const shapeOf = (epic: string, h: Horizon, cards: number) => {
      const n = openKids(epic, h).length
      if (!read || cards > STACK_MAX) return null
      if (epics === 'open') return n ? epicCard(n, read) : null
      // Folded, an epic is its name, bar and count; an epic with no items here yet as well ("Share a note by link" at 390
      // was a row card with its summary cut to fill it). A count that says where else the epic is (a copy's home, a home's
      // items elsewhere) keeps two lines where one at READ_FOOT_PX does not hold it (a 320 phone's one across does).
      const e = openById.get(epic), progress = tally(kidsOf(epic)), away = e ? kidsOf(epic).filter(c => c.status === 'open' && c.horizon !== e.horizon).length : 0
      const foot = !e ? '' : e.horizon !== h ? copyFoot(progress, e.horizon) : away ? `${tallyText(progress, 'No items yet')} · ${away} elsewhere` : ''
      return rowCard(rowCardHeight(e?.title ?? '', foot && emWidth(foot) * READ_FOOT_PX > (CARD_W - 32) * scale ? 2 : 1, true, scale))
    }
    // Beside them, an item is as tall as its open face at an epic's landing needs (layout.ts besideHeight), its band as
    // tall in units as a row card's.
    const besideOf = (it: Item, cards: number) => {
      if (!read || cards > STACK_MAX) return null
      const blockers = it.blockedBy.filter(b => openById.has(b)).length
      return rowCard(epics === 'open' ? besideHeight(it.title, it.summary, it.evidence.length, blockers, read) : rowCardHeight(it.title, it.evidence.length + blockers > 0 ? 1 : 0, false, scale))
    }
    // Done's cards are closed faces too: an epic's with its bar.
    const doneOf = (it: Item) => (read && epics === 'folded' && done.length <= STACK_MAX ? rowCard(rowCardHeight(it.title, it.evidence.length > 0 || it.kind === 'epic' ? 1 : 0, it.kind === 'epic', scale)) : null)
    const heights = horizons.map((h, k) => [...work[k].own, ...work[k].visiting].map(e => (e.kind === 'epic' ? shapeOf(e.id, h, counts[k]) : besideOf(e, counts[k]))?.size[1] ?? ROW_H))
    const { sizes, cells, rowH } = productColumns(heights, done.map(it => doneOf(it)?.size[1] ?? ROW_H), read)
    // On a desktop a stacked column's row cards are rowH tall (productColumns).
    const row = (cards: number) => (rowH !== ROW_H && cards <= STACK_MAX ? rowCard(rowH) : null)
    const ended = (plan: HorizonPlan | null) => (plan && planEnded(plan, today) ? plan.to : null)
    const weekEnded = ended(st.plans.week)
    const header = productHeader(Math.max(...cells.map(c => c[1])) + 1)
    add({ id: productNodeId(pid), parent: null, kind: 'product', slot: product.slot, ...(read ? readCard(sizes, cells, readBand(read, header * CARD_H)) : { header }) }, {
      ...blank, title: product.name, productId: pid, tone: 'product',
      // An ended week plan's goal is drawn in the warning's colour, its foot saying "Plan ended 6 Dec" (`alert`): the face
      // never shows an expired plan as the current one.
      goal: st.plans.week?.goal ?? product.vision,
      ended: weekEnded,
      mark: markOf(products.indexOf(product)),
      // What is at risk now: its open This week items waiting on open work (the face's amber "2 blocked").
      blockers: open.filter(i => i.horizon === 'week' && i.blockedBy.some(b => openById.has(b))).length,
      sub: insideText(horizons.map((h, k) => [h, counts[k]])),
      // It counts items, not epics, and says so: Done beside it counts both.
      foot: productTally[1] ? `${productTally[0]} of ${productTally[1]} items done` : 'No items yet',
      // The mark on the right of its foot: a plan that has ended, else new material (routine, drawn quietly).
      alert: weekEnded ? `Ended ${dayText(weekEnded)}` : ungroomed ? `${ungroomed} new ${ungroomed === 1 ? 'source' : 'sources'}` : '',
      progress: productTally,
    })
    const column = (k: number) => ({ cell: cells[k], size: sizes[k], header: COLUMN_BAND / sizes[k][1] })
    horizons.forEach((h, col) => {
      const plan = h === 'week' || h === 'month' ? st.plans[h] : null
      const quarter = isQuarter(h)
      const { own, visiting } = work[col]
      add({ id: horizonNodeId(pid, h), parent: productNodeId(pid), kind: 'horizon', ...column(col) }, {
        ...blank, title: horizonName(h), productId: pid, tone: horizonTone(h), horizon: h,
        // A quarter has no plan of its own: its epics say what it is for. One epic's name is already on its card under the
        // band: the band says what the quarter holds instead ("1 epic, 4 items"), never the name twice.
        // Later is wanted work with no date: it says how much; empty, its foot alone says so ("Not planned yet." over "Nothing
        // here yet" said it twice).
        // An ended plan says so before its goal, as its product's face does: the band's goal is drawn wherever the band is, its window only where it fits.
        goal: plan ? (ended(plan) ? `${endedText(plan.to)}: ${plan.goal}` : plan.goal) : (quarter ? quarterGoal(own.concat(visiting).filter(e => e.kind === 'epic').map(e => e.title), open.filter(i => i.horizon === h && i.kind === 'item').length)
          : h === 'later' ? (counts[col] ? `${counts[col]} wanted, not scheduled` : '') : 'No goal set yet.'),
        ended: ended(plan),
        sub: plan ? windowText(plan.from, plan.to) : quarter ? `${h < thisQuarter ? 'Past, ' : h === thisQuarter ? 'Now, ' : ''}${quarterMonths(h)}` : '',
        // An empty column says so in words (Ledgerly's Later read "0 epics and items").
        foot: counts[col] ? plural(counts[col], 'epic or item', 'epics and items') : 'Nothing here yet',
      })
      for (const it of own) {
        addItem(it, itemId(it.id), horizonNodeId(pid, h), (it.kind === 'epic' ? shapeOf(it.id, h, counts[col]) : besideOf(it, counts[col])) ?? row(counts[col]))
        if (it.kind === 'epic') for (const k of openKids(it.id, h)) addItem(k, itemId(k.id), itemId(it.id), null)
      }
      for (const e of visiting) {
        const kids = openKids(e.id, h), id = epicCopyId(e.id, h)
        add({ id, parent: horizonNodeId(pid, h), kind: 'epic', header: 0.16, ...(shapeOf(e.id, h, counts[col]) ?? row(counts[col])) }, {
          // Named plainly, as the epic: never "· 1 of 3" in a name.
          ...itemData(e), title: e.title, tone: horizonTone(h), horizon: h,
          // It carries its home's bar: the same progress, whichever card of the epic it is.
          foot: copyFoot(tally(kidsOf(e.id)), e.horizon), progress: tally(kidsOf(e.id)), copyOf: itemId(e.id),
        })
        for (const k of kids) addItem(k, itemId(k.id), id, null)
      }
    })
    if (done.length) {
      add({ id: horizonNodeId(pid, 'done'), parent: productNodeId(pid), kind: 'done', ...column(horizons.length) }, {
        ...blank, title: 'Done', productId: pid, tone: 'done', foot: finishedText(done),
      })
      for (const it of done) add({ id: itemId(it.id), parent: horizonNodeId(pid, 'done'), kind: it.kind, header: 0.16, ...(doneOf(it) ?? row(done.length)) }, itemData(it))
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
    /** Adds an item or epic; `shape` is an epic's card read by width (epicCard), else null. */
    function addItem(it: Item, id: string, parent: string, shape: { size: [number, number]; header: number } | null) {
      add({ id, parent, kind: it.kind, header: 0.16, ...shape }, itemData(it))
      for (const b of it.blockedBy) if (openById.has(b) && it.status === 'open') links.push([itemId(b), itemId(it.id)])
    }
  }
  return { tree: new Tree(nodes, links), data, states, products }
}
