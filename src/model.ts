// Turns the products' states into the tree the viewer zooms through (docs/design.md, zoom levels):
// portfolio -> product -> its horizons (and a Done box) -> epics and loose items -> an epic's items -> an
// item's summary and quotes (drawn by the renderer from NodeData). An item keeps its own horizon: an epic is
// drawn in every horizon where it has open items, each copy holding only the items that sit there.
import type { Evidence, Horizon, HorizonPlan, Item, Product, ProductId, ProductState } from './core/types.ts'
import { Tree, type TreeNode } from './zoom/tree.ts'
import { bySlot } from './core/portfolio.ts'
import { Deps } from './core/deps.ts'
import { summaryParts, summaryText } from './core/recorded.ts'
import { markOf } from './symbols.ts'
import { isSample } from './sample.ts'
import { besideHeight, CARD_H, CARD_W, COLUMN_GAP, type TimelineShape, emWidth, epicCard, placeCells, PRODUCT_PAD, READ_BAND_PX, READ_FOOT_PX, readCard, ROW_H, rowCardHeight, STACK_IN, STACK_MAX, stackedSize, type ReadShape } from './zoom/layout.ts'
import { dayText, endedText, horizonName, horizonOrder, isQuarter, planEnded, quarterMonths, quarterOf, sharedEnds } from './core/horizon.ts'
import { AT_UNITS, AXIS_CARD_PX, AXIS_CARD_W, cardWidth, deskCardHeight, deskType, DONE_ROOM, GAP_ROOM, GAP_W, leadSpan, slotLanes, slotWidth, timelineCells, timelineSlots } from './zoom/timeline.ts'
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
  /** For an epic drawn in a horizon other than its own: the id of its home card (`i:<product>:<epicId>`). Null elsewhere. */
  copyOf: string | null
  /** For an open epic whose open items sit in more than one horizon: where they are, every card of the epic. Null elsewhere. */
  spread: Spread[] | null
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
  /**
   * A product's vision and its week and month plans, as its open band on a desktop states them over its timeline (Astra
   * 6.3 review 2, proposal B: the goals on the map, whole). Null elsewhere.
   */
  lead: { vision: string; plans: LeadPlan[] } | null
}

/** One rolling plan as a product's band states it: which, its window or "Plan ended 6 Dec", and its goal. */
export interface LeadPlan { horizon: 'week' | 'month'; when: string; ended: boolean; goal: string }

/** Whether a product face's alert is its own ended plan ("Ended 6 Dec"), drawn in the stale ink, not new material's lilac. */
export const isEndedAlert = (d: NodeData) => d.ended != null && d.alert.startsWith('Ended ')

/** One horizon an epic's open items sit in: how many, and the epic's card there (its home `i:<product>:<id>` or a copy). */
export interface Spread { horizon: Horizon; open: number; node: string }

export interface Backlog {
  tree: Tree
  data: NodeData[]
  states: Map<ProductId, ProductState>
  products: Product[]
  /** Who waits on whom across every product, read once per build: the only reading of blockedBy any view makes (core/deps.ts standing). */
  deps: Deps
}

/** A horizon's colour family: every quarter shares one. */
export const horizonTone = (h: Horizon): Tone => (isQuarter(h) ? 'quarter' : h)

/** An item's card: two products may hold the same item id, so its card says whose it is. */
export const itemId = (it: Pick<Item, 'productId' | 'id'>) => `i:${it.productId}:${it.id}`
export const productNodeId = (id: ProductId) => `p:${id}`
export const horizonNodeId = (pid: ProductId, h: Horizon | 'done') => (h === 'done' ? `d:${pid}` : `h:${pid}:${h}`)
/** The item a card's id names, an epic's copy its epic; null for a card of another kind, and for an id that does not say the product. */
export function itemOf(node: string): Pick<Item, 'productId' | 'id'> | null {
  const [, productId, id] = /^i:([^:@]+):([^:@]+)(?:@|$)/.exec(node) ?? []
  return id ? { productId, id } : null
}
/** The card of the item drawn in `d`, its epic's own card for a copy; null for a goal, a product and a column. */
export const itemCard = (d: NodeData) => (d.productId && d.itemId ? itemId({ productId: d.productId, id: d.itemId }) : null)
/** An epic's copy in a horizon other than its own; its home card keeps `i:<product>:<epicId>`. */
export const epicCopyId = (it: Pick<Item, 'productId' | 'id'>, h: Horizon) => `${itemId(it)}@${h}`

/** A column's band, in its own units: its name, its window and its goal (render.ts header). */
export const COLUMN_BAND = 80
/**
 * A desktop product's band over its timeline, in the timeline's units: its name and tally, its vision, then its week and
 * month plans whole (render.ts leadBand, LEAD), over the Now group and the axis.
 */
const DESK_BAND_UNITS = 250
/** A product card's band on the portfolio, as a share of its 240 x 150 card: the portfolio draws only its name and tally there. */
export const PORTFOLIO_HEADER = 0.1

/**
 * The band (units of a product's card CARD_W wide) that draws `units` of its timeline's units tall: a timeline of columns in
 * `cells` sized `sizes` spans the card's inner width (readCard).
 */
function bandFor(sizes: [number, number][], cells: [number, number][], shape: TimelineShape, units: number): number {
  const w = placeCells(cells, sizes, COLUMN_GAP, shape).w - COLUMN_GAP
  return (units * CARD_W * (1 - 2 * PRODUCT_PAD)) / Math.max(1, w)
}

/** The card of an epic: a size of its own and its band's share, and, laid open and read by width, its items' lanes and their height (epicCard). */
type EpicShape = { size: [number, number]; header: number } & Partial<ReturnType<typeof epicCard>>

/** A desktop's clear map, CSS px, that a product's landing fits it whole in at 0.9 (main.ts landing), and the stage's width. */
export interface DeskArea { w: number; h: number; stageW: number }

/** CSS px a timeline unit draws at where a product of columns `sizes` in `cells` (a desktop's block) lands whole in `desk`. */
export function deskScale(sizes: [number, number][], cells: [number, number][], desk: DeskArea): number {
  const band = bandFor(sizes, cells, 'block', DESK_BAND_UNITS), [cw, ch] = readCard(sizes, cells, band, 'block').size
  const w = placeCells(cells, sizes, COLUMN_GAP, 'block').w - COLUMN_GAP
  return Math.min((0.9 * desk.w) / cw, (0.9 * desk.h) / ch) * ((CARD_W * (1 - 2 * PRODUCT_PAD)) / Math.max(1, w))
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
 * 51 done"; an epic's "0 of 4 done · This week 3 · This month 1" then "0 of 4 done · This week 3" then "0 of 4 done";
 * an epic's continuation "This month 1 · This week 3" then "This month 1". Only what follows the first part drops. A count
 * always says how many of how many ("N of M done"), and only a foot that leads with one gets its short form ("3 of 51
 * done"): a continuation never falls back to the whole epic's tally, which says nothing of the column it is in (Astra 6.3
 * review 4, flaw 5: "This week 3" was all the This month card of Passkeys first said). Never "X/Y".
 */
export function footNotes(progress: [number, number] | null, foot: string): string[] {
  const parts = foot.split(' · ')
  const forms = parts.map((_, k) => parts.slice(0, parts.length - k).join(' · '))
  return [...new Set(progress && /^\d+ of \d+ /.test(foot) ? [...forms, tallyText(progress, foot)] : forms)]
}

/**
 * An epic's foot on its card in horizon `here` (Astra 6.3 review 4, flaw 5 and proposal B, one identity across horizons):
 * the column's own count first, then where its other open items are, in time order. Its home card leads with the whole
 * epic's tally ("0 of 4 done · This week 3 · This month 1"): the epic's progress is said once, on its home. A continuation
 * in another column says what of the epic is there ("This month 1 · This week 3"). Shorter forms drop from the end
 * (footNotes), so the column's own count is the last to go.
 */
export const spreadFoot = (progress: [number, number], spread: Spread[], here: Horizon, home: boolean) => {
  const ordered = [...spread.filter(s => s.horizon === here), ...spread.filter(s => s.horizon !== here)]
  return [...(home ? [tallyText(progress, 'No items yet')] : []), ...ordered.map(s => `${horizonName(s.horizon)} ${s.open}`)].join(' · ')
}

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
 * epics into row cards either way. `desk`: on a desktop, the clear map a product's landing fits (main.ts layoutShape),
 * so its cards are as tall as their names need at the size that landing draws them (deskCardHeight); null for names at
 * their 23 units. `history`: the products whose Done is unfolded; every other product's Done is folded
 * (Astra 6.3 proposal B: a collapsible history layer), a column with no cards whose band says what it holds.
 */
export function buildBacklog(products: Product[], states: Map<ProductId, ProductState>, today: string, read: ReadShape | null, desk: DeskArea | null, epics: 'open' | 'folded', fitted: boolean, history: Pick<ReadonlySet<ProductId>, 'has'>): Backlog {
  const thisQuarter = quarterOf(today)
  const nodes: TreeNode[] = []
  const blank = { goal: '', sub: '', foot: '', alert: '', blockers: 0, itemId: null, horizon: null, progress: null, copyOf: null, spread: null, summary: '', quotes: [], ended: null, mark: null, lead: null }
  const data: NodeData[] = [{ ...blank, id: '', kind: 'root', title: 'Portfolio', productId: null, tone: 'root' }]
  const links: [string, string][] = []
  // Who waits on whom across every product: a card counts the open work it waits on wherever that is (core/deps.ts).
  const deps = new Deps(states.values())
  // Week plans that ran out on one day in two or more products: the portfolio's brief says so once, and their faces draw
  // the old goal receded with no "Ended 6 Dec" of their own (Astra 6.3 review 2, rank 20).
  const saidOnce = sharedEnds(products.map(p => states.get(p.id)?.plans.week), today)
  const add = (n: TreeNode, d: Omit<NodeData, 'id' | 'kind'>) => {
    nodes.push(n)
    data.push({ id: n.id, kind: n.kind as NodeKind, ...d })
  }

  // The products in reading order, by slot: the portfolio's cells and the order its Inside list, its arrows and a phone's
  // products read by width follow.
  for (const product of bySlot(products)) {
    const st = states.get(product.id)
    if (!st) continue
    const pid = product.id, here: ProductState = st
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

    const slots = timelineSlots(open.map(i => i.horizon), done.length > 0, today)
    // Folded, Done holds no cards: its band's line says what it holds, its body that going in unfolds it.
    const unfolded = history.has(pid), shelved = unfolded ? done : []
    const cols = slots.filter(s => s.kind !== 'done')
    const horizons = cols.map(s => s.horizon as Horizon)
    const work = horizons.map(h => ({
      own: open.filter(i => i.horizon === h && !inEpic(i)).sort(byRank),
      // Epics from other horizons with open items here, after the horizon's own work.
      visiting: open.filter(e => e.kind === 'epic' && e.horizon !== h && openKids(e.id, h).length > 0).sort(byRank),
    }))
    const counts = work.map(w => w.own.length + w.visiting.length)
    // The timeline's columns are as wide as their lanes of their kind's cards (timeline.ts slotWidth), whatever their
    // cards' heights. Read by width, a card is as tall as its closed face needs at the scale the product's landing draws
    // its leading columns at (timeline.ts leadSpan); on a desktop as tall as its name needs at its card's width.
    /** Where an open epic's open items are, by horizon in time order, its home among them; null where they are all at home. */
    const spreadOf = (e: Item): Spread[] | null => {
      if (e.status !== 'open') return null
      const open = kidsOf(e.id).filter(c => c.status === 'open'), hs = [...new Set([e.horizon, ...open.map(c => c.horizon)])].sort(horizonOrder)
      return hs.length < 2 ? null : hs.map(h => ({ horizon: h, open: open.filter(c => c.horizon === h).length, node: h === e.horizon ? itemId(e) : epicCopyId(e, h) }))
    }
    /** An epic's card's foot in any horizon: the same on its home and its copies (spreadFoot). */
    const epicFoot = (e: Item, _h: Horizon) => itemData(e).foot
    const widths = slots.map((s, k) => slotWidth(s.kind, s.kind === 'done' ? Math.max(1, shelved.length) : counts[k], !read))
    const scale = read ? leadSpan(widths.filter((_, k) => slots[k].kind !== 'later' && slots[k].kind !== 'done'), read.width, read.across).scale : 0
    const rowCard = (h: number, w: number) => ({ size: [w, h] as [number, number], header: (0.16 * CARD_H) / h })
    const widthAt = (h: Horizon | 'done') => cardWidth(slots.find(s => s.horizon === h)!.kind)
    // How the desktop's landing draws this product's cards: names at their units until its scale is known (below).
    let type = AT_UNITS
    const deskOf = (title: string, foot: string, bar: boolean, h: Horizon | 'done') => rowCard(deskCardHeight(title, foot, bar, widthAt(h), type), widthAt(h))
    const readOf = (title: string, footLines: 0 | 1 | 2, bar: boolean, h: Horizon | 'done') => rowCard(rowCardHeight(title, footLines, bar, scale, widthAt(h)), widthAt(h))
    // With them open (an epic's landing), an epic in a stacked column is as tall as its items wrapped to the map's width
    // (layout.ts epicCard).
    const shapeOf = (epic: string, h: Horizon, cards: number): EpicShape | null => {
      const kids = openKids(epic, h), n = kids.length, e = openById.get(epic)
      if (cards > STACK_MAX || !e) return null
      const foot = epicFoot(e, h)
      if (!read) return deskOf(e.title, foot, true, h)
      // Open, it holds the list of its items in other horizons its body draws under its own (render.ts drawElsewhere).
      if (epics === 'open') return n ? epicCard(kids.map(k => ({ title: k.title, foot: footWords(k) })), read, (spreadOf(e) ?? []).filter(s => s.horizon !== h).map(s => openKids(epic, s.horizon).map(k => k.title)).filter(g => g.length)) : null
      // Folded, an epic is its name, bar and count; an epic with no items here yet as well ("Share a note by link" at 390
      // was a row card with its summary cut to fill it). A count that says where else the epic is keeps two lines where one
      // at READ_FOOT_PX does not hold it.
      return readOf(e.title, foot && emWidth(foot) * READ_FOOT_PX > (widthAt(h) - 32) * scale ? 2 : 1, true, h)
    }
    /** What an item's foot says on its closed face (render.ts footLine). */
    const footWords = (it: Item) => { const d = itemData(it); return [d.blockers ? `blocked by ${d.blockers}` : '', d.foot].filter(Boolean).join(' · ') }
    /** The card of an item in an epic whose card is `epic`: as tall as an epic read by width lays its items (epicCard). */
    const insideOf = (epic: EpicShape | null) => (epic?.item ? rowCard(epic.item, CARD_W) : null)
    // Beside them, an item is as tall as its open face at an epic's landing needs (layout.ts besideHeight), its band as
    // tall in units as a row card's.
    const besideOf = (it: Item, cards: number, h: Horizon) => {
      if (cards > STACK_MAX) return null
      const standing = deps.standing(pid, it.id), blockers = standing.waitsOn.length
      if (!read) return deskOf(it.title, it.evidence.length + blockers > 0 ? 'quotes' : '', false, h)
      // Sized for the summary its face draws: a dependency sentence the graph no longer bears out is said with what is true now.
      return epics === 'open' ? rowCard(besideHeight(it.title, summaryText(summaryParts(st, it, standing)), it.evidence.length, blockers, read), widthAt(h)) : readOf(it.title, it.evidence.length + blockers > 0 ? 1 : 0, false, h)
    }
    // Done's cards are closed faces too: an epic's with its bar.
    const doneOf = (it: Item) => {
      if (done.length > STACK_MAX) return null
      const foot = it.evidence.length > 0 || it.kind === 'epic'
      return !read ? deskOf(it.title, foot ? 'quotes' : '', it.kind === 'epic', 'done') : epics === 'folded' ? readOf(it.title, foot ? 1 : 0, it.kind === 'epic', 'done') : null
    }
    const columnSizes = () => {
      const heights = horizons.map((h, k) => [...work[k].own, ...work[k].visiting].map(e => (e.kind === 'epic' ? shapeOf(e.id, h, counts[k]) : besideOf(e, counts[k], h))?.size[1] ?? ROW_H))
      const doneHeights = shelved.map(it => doneOf(it)?.size[1] ?? ROW_H)
      return slots.map((s, k): [number, number] => {
        if (s.kind === 'gap') return [GAP_W, COLUMN_BAND + 2 * STACK_IN + GAP_ROOM]
        if (s.kind === 'done' && !unfolded) return [slotWidth('done', 1, !read), COLUMN_BAND + 2 * STACK_IN + DONE_ROOM]
        const hs = s.kind === 'done' ? doneHeights : heights[k]
        return stackedSize(slotLanes(s.kind, hs.length, !read), hs, COLUMN_BAND, cardWidth(s.kind))
      })
    }
    // A desktop stacks its Now group as a block left of the axis; a map read by width keeps every column in the row, so a
    // swipe pages through them in time order.
    const block = !read, shape: TimelineShape = block ? 'block' : 'row'
    let cells = timelineCells(slots, block, 1)
    let sizes = columnSizes()
    // On a desktop the product gone into lands whole (main.ts landing): its cards are sized for the scale it draws them at,
    // which their heights change in turn, so that is worked out a few times over (1440 Atlas Payments drew its names at
    // 11 px, over their 23 units, in cards sized for 23: "Fix ledger docs" was cut to "Fix ledger…").
    const settle = () => { for (let k = 0; k < 3; k++) { type = deskType(desk!.stageW, deskScale(sizes, cells, desk!)); sizes = columnSizes() } }
    if (desk && fitted && block) {
      settle()
      // An axis whose one row would draw its cards under AXIS_CARD_PX wraps into two rows where that draws them larger.
      if (deskScale(sizes, cells, desk) * AXIS_CARD_W < AXIS_CARD_PX && slots.filter(s => s.kind === 'quarter' || s.kind === 'gap').length >= 2) {
        const one = { cells, sizes, type, scale: deskScale(sizes, cells, desk) }
        cells = timelineCells(slots, block, 2)
        sizes = columnSizes()
        settle()
        if (deskScale(sizes, cells, desk) <= one.scale) ({ cells, sizes, type } = one)
      }
    }
    // A product's band reads at READ_BAND_PX at its landing on a map read by width, at DESK_BAND_UNITS on a desktop.
    const band = bandFor(sizes, cells, shape, read ? READ_BAND_PX / Math.max(scale, 1e-6) : DESK_BAND_UNITS)
    const ended = (plan: HorizonPlan | null) => (plan && planEnded(plan, today) ? plan.to : null)
    const weekEnded = ended(st.plans.week)
    add({ id: productNodeId(pid), parent: null, kind: 'product', slot: product.slot, timeline: shape, ...(fitted ? readCard(sizes, cells, band, shape) : { header: PORTFOLIO_HEADER }) }, {
      ...blank, title: product.name, productId: pid, tone: 'product',
      // An ended week plan's goal is drawn in the warning's colour, its foot saying "Plan ended 6 Dec" (`alert`): the face
      // never shows an expired plan as the current one.
      goal: st.plans.week?.goal ?? product.vision,
      ended: weekEnded,
      mark: markOf(products.indexOf(product)),
      // What is at risk now: its open This week items waiting on open work (the face's amber "2 blocked"); the sample is a
      // rehearsal, no delivery risk of yours (review 2, rank 13): its lock shows inside it only.
      blockers: isSample(pid) ? 0 : open.filter(i => i.horizon === 'week' && deps.standing(pid, i.id).waitsOn.length > 0).length,
      sub: insideText(horizons.map((h, k) => [h, counts[k]])),
      // It counts items, not epics, and says so: Done beside it counts both.
      foot: productTally[1] ? `${productTally[0]} of ${productTally[1]} items done` : 'No items yet',
      // The mark on the right of its foot: a plan that has ended, else new material (routine, drawn quietly).
      alert: weekEnded && !saidOnce.has(weekEnded) ? `Ended ${dayText(weekEnded)}` : ungroomed ? `${ungroomed} new ${ungroomed === 1 ? 'source' : 'sources'}` : '',
      progress: productTally,
      lead: { vision: product.vision, plans: (['week', 'month'] as const).flatMap(hz => { const p = st.plans[hz]; return p ? [{ horizon: hz, when: ended(p) ? endedText(p.to) : windowText(p.from, p.to), ended: !!ended(p), goal: p.goal }] : [] }) },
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
        goal: cols[col].kind === 'gap' ? 'Nothing planned' : plan ? (ended(plan) ? `${endedText(plan.to)}: ${plan.goal}` : plan.goal) : (quarter ? quarterGoal(own.concat(visiting).filter(e => e.kind === 'epic').map(e => e.title), open.filter(i => i.horizon === h && i.kind === 'item').length)
          : h === 'later' ? (counts[col] ? `${counts[col]} wanted, not scheduled` : '') : 'No goal set yet.'),
        ended: ended(plan),
        sub: plan ? windowText(plan.from, plan.to) : quarter ? `${h < thisQuarter ? 'Past, ' : h === thisQuarter ? 'Now, ' : ''}${quarterMonths(h)}` : '',
        // An empty column says so in words (Ledgerly's Later read "0 epics and items").
        foot: counts[col] ? plural(counts[col], 'epic or item', 'epics and items') : cols[col].kind === 'gap' ? '' : 'Nothing here yet',
      })
      for (const it of own) {
        const epic = it.kind === 'epic' ? shapeOf(it.id, h, counts[col]) : null
        addItem(it, itemId(it), horizonNodeId(pid, h), it.kind === 'epic' ? epic : besideOf(it, counts[col], h))
        if (it.kind === 'epic') for (const k of openKids(it.id, h)) addItem(k, itemId(k), itemId(it), insideOf(epic))
      }
      for (const e of visiting) {
        const kids = openKids(e.id, h), id = epicCopyId(e, h), shape = shapeOf(e.id, h, counts[col])
        add({ id, parent: horizonNodeId(pid, h), kind: 'epic', header: 0.16, ...shape }, {
          // Named plainly, as the epic: never "· 1 of 3" in a name.
          ...itemData(e), title: e.title, tone: horizonTone(h), horizon: h,
          // It carries its home's bar: the same progress, whichever card of the epic it is. Its foot says what of the epic
          // is here first, and no tally: the epic's progress is its home's to say (spreadFoot).
          progress: tally(kidsOf(e.id)), copyOf: itemId(e), foot: spreadFoot(tally(kidsOf(e.id)), spreadOf(e)!, h, false),
        })
        for (const k of kids) addItem(k, itemId(k), id, insideOf(shape))
      }
    })
    if (done.length) {
      add({ id: horizonNodeId(pid, 'done'), parent: productNodeId(pid), kind: 'done', ...column(horizons.length) }, {
        ...blank, title: 'Done', productId: pid, tone: 'done', foot: finishedText(done), sub: `${done.length} finished`,
        // Folded, its body names what was finished, newest first, one a line (render.ts drawTimelines): never a blank card.
        summary: unfolded ? '' : [...done].reverse().map(it => it.title).join('\n'),
      })
      for (const it of shelved) add({ id: itemId(it), parent: horizonNodeId(pid, 'done'), kind: it.kind, header: 0.16, ...doneOf(it) }, itemData(it))
    }

    function itemData(it: Item): Omit<NodeData, 'id' | 'kind'> {
      const standing = deps.standing(pid, it.id), blockers = standing.waitsOn.length
      const q = it.evidence.length
      let foot = q ? plural(q, 'quote') : ''
      let progress: [number, number] | null = null, spread: Spread[] | null = null
      if (it.kind === 'epic') {
        // An epic's bar and foot count all its items; the foot says where its open items are (spreadFoot).
        progress = tally(kidsOf(it.id))
        spread = spreadOf(it)
        foot = spread ? spreadFoot(progress, spread, it.horizon, true) : tallyText(progress, 'No items yet')
      }
      const quotes = it.evidence.map(evidence => ({ evidence, source: sourceTitle.get(evidence.sourceId) ?? evidence.sourceId }))
      return { ...blank, title: it.title, productId: pid, tone: it.status === 'done' ? 'done' : horizonTone(it.horizon), horizon: it.horizon, itemId: it.id, sub: it.status, foot, blockers, progress, spread, summary: summaryText(summaryParts(here, it, standing)), quotes }
    }
    /** Adds an item or epic; `shape` is its card where it has a size of its own (epicCard, besideOf), else null. */
    function addItem(it: Item, id: string, parent: string, shape: { size: [number, number]; header: number } | null) {
      add({ id, parent, kind: it.kind, header: 0.16, ...shape }, itemData(it))
      // A link to another product's item is no arrow: Follow blockers names it (ui/follow.ts).
      for (const b of deps.standing(pid, it.id).waitsOn) if (b.st.product.id === pid) links.push([itemId(b.it), itemId(it)])
    }
  }
  return { tree: new Tree(nodes, links), data, states, products, deps }
}
