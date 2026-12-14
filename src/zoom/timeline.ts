// A product's roadmap as a timeline (docs/design.md, zoom levels, Product): time runs left to right in one row, and
// wraps into a second only on a desktop whose one row would be too narrow to read (timelineCells). Week and month, the rolling plans, are the Now group; then the calendar quarters on an axis, every quarter from
// the next one (or the first scheduled) to the last scheduled, an empty one between them kept as a narrow labelled gap;
// then the shelf under the axis: Later, wanted but not scheduled, and Done, the history.
import { addQuarters, horizonOrder, isQuarter, quarterOf } from '../core/horizon.ts'
import type { Horizon, Quarter } from '../core/types.ts'
import { boldLines, CARD_NAME_PX, emWidth, CARD_NAME_UNITS, COLUMN_GAP, COLUMN_NAME_PX, COLUMN_NAME_UNITS, PRODUCT_FILL, STACK_GAP, STACK_IN } from './layout.ts'

/** Where a column sits on the timeline: the Now group, a quarter of the axis (an empty one a gap), or the shelf. */
export type SlotKind = 'now' | 'quarter' | 'gap' | 'later' | 'done'
export interface Slot { horizon: Horizon | 'done'; kind: SlotKind }

/**
 * A product's columns in timeline order for the horizons its open work is in (`used`), on `today` (an ISO date): week
 * and month; each quarter from the first scheduled one, or the quarter after today's where that is earlier, to the last
 * scheduled one, those holding no open work as gaps; Later; and Done where anything is finished. A quarter that has
 * ended with open work in it stays where its date puts it, before today's quarter.
 */
export function timelineSlots(used: Horizon[], hasDone: boolean, today: string): Slot[] {
  const quarters = [...new Set(used.filter(isQuarter))].sort(horizonOrder) as Quarter[]
  const axis: Slot[] = []
  if (quarters.length) {
    const next = addQuarters(quarterOf(today), 1), last = quarters.at(-1)!
    const first = horizonOrder(quarters[0], next) < 0 ? quarters[0] : next
    for (let q = first; horizonOrder(q, last) <= 0; q = addQuarters(q, 1)) axis.push({ horizon: q, kind: quarters.includes(q) ? 'quarter' : 'gap' })
  }
  return [{ horizon: 'week', kind: 'now' }, { horizon: 'month', kind: 'now' }, ...axis, { horizon: 'later', kind: 'later' }, ...(hasDone ? [{ horizon: 'done' as const, kind: 'done' as const }] : [])]
}

/** The years the axis spans, each with the index range of its quarter columns in `slots` (inclusive). */
export function axisYears(slots: Slot[]): { year: number; from: number; to: number }[] {
  const out: { year: number; from: number; to: number }[] = []
  slots.forEach((s, k) => {
    if (s.kind !== 'quarter' && s.kind !== 'gap') return
    const year = Number(String(s.horizon).slice(0, 4)), last = out.at(-1)
    if (last && last.year === year) last.to = k
    else out.push({ year, from: k, to: k })
  })
  return out
}

/** The width (units) of a row card in a Now column, and in a quarter's or the shelf's: the Now group has the most room. */
export const NOW_CARD_W = 240, AXIS_CARD_W = 190
/** A gap quarter's width (units): a narrow labelled column, never a card's room, wide enough for "Q2 2027" whole in Plex SemiBold; its body under its band (units). */
export const GAP_W = 190, GAP_ROOM = 70
/** A folded Done's body under its band (units): two lines of what was finished at 12 px over its count, where a 1440 product lands at half a unit a px (Harbor's held only its count). */
export const DONE_ROOM = 130
/** How many lanes a shelf column (Later, Done) lays its cards in, side by side: a shelf reads across, not down. */
export const SHELF_LANES = 4

/** The width of the row cards in a column of kind `kind`. */
export const cardWidth = (kind: SlotKind) => (kind === 'now' ? NOW_CARD_W : AXIS_CARD_W)

/**
 * The grid cells of a product's timeline columns (`slots`): the Now group and the axis in one row in time order, the
 * shelf (Later, Done) in the row under it. With `block` (a desktop: layout.ts blockPlace) the Now group stacks in
 * column 0, This week over This month, and the axis and shelf start in column 1 beside it. With `axisRows` 2 (a desktop
 * whose axis in one row would draw its cards too narrow to read: model.ts) the axis wraps in time order, its first half
 * in row 0 and the rest in row 1, the shelf under both.
 */
export function timelineCells(slots: Slot[], block: boolean, axisRows: 1 | 2): [number, number][] {
  const axis = slots.filter(s => s.kind === 'quarter' || s.kind === 'gap').length, first = axisRows === 2 ? Math.ceil(axis / 2) : axis
  let x0 = block ? 1 : 0, x1 = block ? 1 : 0, now = 0, seen = 0
  return slots.map((s): [number, number] => {
    if (block && s.kind === 'now') return [0, now++]
    if (s.kind === 'later' || s.kind === 'done') return [x1++, axisRows]
    if (s.kind === 'now') return [x0++, 0]
    if (seen++ === first) x0 = block ? 1 : 0
    return [x0++, seen > first ? 1 : 0]
  })
}

/**
 * The least CSS px an axis card (AXIS_CARD_W units) is drawn across at a desktop product's landing before its axis wraps
 * into two rows: 1440 Atlas Payments' nine quarters in one row drew 79 px cards, a word a line, and no column goals.
 */
export const AXIS_CARD_PX = 140

/** A column's width (units) for `cards` cards: its lanes of its kind's row cards and its insets; a gap's GAP_W. */
export function slotWidth(kind: SlotKind, cards: number, block: boolean): number {
  return kind === 'gap' ? GAP_W : 2 * STACK_IN + slotLanes(kind, cards, block) * (cardWidth(kind) + STACK_GAP) - STACK_GAP
}

/**
 * How many lanes a column of `cards` cards takes: up to five one lane, up to ten two, more three. On a desktop (`block`)
 * a shelf column (Later, Done) lays up to SHELF_LANES side by side, so the shelf reads across under the axis; on a map
 * read by width it is a column like the others, so a swipe pages to it as to any column.
 */
export const slotLanes = (kind: SlotKind, cards: number, block: boolean) => (block && (kind === 'later' || kind === 'done') ? Math.max(1, Math.min(SHELF_LANES, cards)) : cards <= 5 ? 1 : cards <= 10 ? 2 : 3)

/**
 * How many of a timeline's first row of columns (their widths `widths`, in time order) a map `width` CSS px across
 * reads at its product's landing, up to `most`: as many as span PRODUCT_FILL of the width with their names at
 * COLUMN_NAME_PX and their cards' names at CARD_NAME_PX or more; one at least. With the CSS px per unit they draw at.
 */
export function leadSpan(widths: number[], width: number, most: number): { n: number; scale: number } {
  const at = (n: number) => (width * PRODUCT_FILL) / (widths.slice(0, n).reduce((s, w) => s + w + COLUMN_GAP, 0) + COLUMN_GAP)
  for (let n = Math.min(most, widths.length); n > 1; n--) if (at(n) * COLUMN_NAME_UNITS >= COLUMN_NAME_PX && at(n) * CARD_NAME_UNITS >= CARD_NAME_PX) return { n, scale: at(n) }
  return { n: 1, scale: at(1) }
}

/**
 * How a desktop draws a product's cards at its landing (deskCardHeight): `scale` CSS px a unit, and the least a name and a
 * foot are drawn at there, CSS px (render.ts nameFit, footSize: 11 and 10, 12 on a map DESK_WIDE_W or wider). Where 23
 * units is under `namePx` the name is drawn at `namePx`, so it takes more units and more lines.
 */
export interface DeskType { scale: number; namePx: number; footPx: number }
/** Names at their 23 units, feet at 15.5: a layout drawn at no known scale (the portfolio's). */
export const AT_UNITS: DeskType = { scale: Infinity, namePx: 0, footPx: 0 }
/** A map this wide (CSS px) or wider draws names and feet at 12 px at least (render.ts WIDE_FOOT_W). */
export const DESK_WIDE_W = 1200
/** The desktop's type on a map `stageW` px wide at `scale` px a unit. */
export const deskType = (stageW: number, scale: number): DeskType => ({ scale, namePx: stageW >= DESK_WIDE_W ? 12 : 11, footPx: stageW >= DESK_WIDE_W ? 12 : 10 })

/**
 * A desktop row card's height (units) at `cardW` units wide, drawn as `type` says: its name at 23 units, or the units its
 * least size takes there, on the lines it takes (five at most: a narrow shelf card's "Keyboard / shortcuts / in the /
 * desktop / build"), over its foot (`foot`, one line or two where it does not
 * fit one) at 15.5 units or its least size, and an epic's bar between. A narrow card is taller, never cut.
 */
export function deskCardHeight(title: string, foot: string, bar: boolean, cardW: number, type: DeskType): number {
  const n = Math.max(23, type.namePx / type.scale), fs = Math.max(15.5, type.footPx / type.scale)
  const lines = Math.min(5, boldLines(title, n, (cardW - 32 - n * 1.45) * 0.96)), footLines = foot ? (emWidth(foot) * fs > cardW - 32 ? 2 : 1) : 0
  return Math.max(84, 14 + 8 + lines * n * 1.2 + (footLines ? 6 + fs * 1.25 * footLines : 2) + (bar ? 10 : 0) + 6)
}

/** A mark over a timeline's axis at screen x `x`: a year where its first quarter on the axis starts, else a quarter tick. */
export interface AxisMark { kind: 'year' | 'quarter'; x: number; label: string }

/**
 * The marks over a timeline's axis for its quarter columns (`cols`, each its quarter and its left edge on screen):
 * a tick at every quarter, and at the first quarter of each year on the axis (the axis's first, and every Q1) the year.
 */
export function axisMarks(cols: { horizon: Quarter; x: number }[]): AxisMark[] {
  const sorted = [...cols].sort((a, b) => a.x - b.x)
  return sorted.map((c, k) => {
    const year = c.horizon.slice(0, 4)
    return k === 0 || sorted[k - 1].horizon.slice(0, 4) !== year ? { kind: 'year' as const, x: c.x, label: year } : { kind: 'quarter' as const, x: c.x, label: c.horizon.slice(5) }
  })
}
