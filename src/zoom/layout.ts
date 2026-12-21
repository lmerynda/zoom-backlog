// Adapted from zoom-in-architecture's spike/src/layout.ts (MIT). Kept: the fixed-size card, the gutter,
// the per-container local layout, and placeWorld's top-down placement where each container's cards fill
// its content box. Dropped: spans (every card is one cell), lanePlace, centreOut and the coupling
// layout. Added: a header band per node (a horizon's goal sits in it) and fixed grid cells for a
// container whose children have a given place (a product's three horizons side by side).
import { TYPE } from '../fonts.ts'
import { NAME_READ_PX } from './logic.ts'
import type { Side } from './route.ts'
import type { Tree } from './tree.ts'

export const CARD_W = 240
export const CARD_H = 150
export const PAD = 0.045
/** Space between cards in a local layout; edges run along its centre line. */
export const GUTTER = 56
/** Space between a product's columns, and between the cards stacked in a column: a column reads as one list. */
export const COLUMN_GAP = 24
export const STACK_GAP = 22
/** A stacked column's inset around its cards, in its own units: its cards are drawn at the column's own scale. */
export const STACK_IN = 14

export interface LayoutJob {
  id: number
  children: number[]
  /** Whether each child is a container, whose header routes must not cross. */
  headed: boolean[]
  /** Sibling edges, one per unordered pair, with how many links they carry. */
  edges: { s: number; t: number; count: number }[]
  /** Fixed grid cell per child (column, row), or none to let ELK pack the level. */
  cells?: [number, number][]
  /** Each child's size in local units, in `children` order: the base card unless it has a cell and a size of its own. */
  sizes: [number, number][]
  /** The portfolio's products in their slots' cells (slotPlace): an empty slot keeps its room, so nothing shifts into it. */
  slots?: true
  /** Width over height the level aims for: its parent's content box. */
  aspect: number
  /** Space between cards and around them, in local units; edges run along its centre line. */
  gap: number
  /** A product's timeline (placeCells): its Now group stacked as a block, or in one row; null for any other container. */
  timeline: TimelineShape | null
}

export interface SiblingRoute {
  s: number
  t: number
  /** Polyline from s's port to t's port, local coordinates. */
  pts: number[]
  from: Side
  to: Side
}

/** One container's local layout. */
export interface LocalLayout {
  id: number
  w: number
  h: number
  /** Children in the order they were laid out; pos follows this order. */
  children: number[]
  /** x, y per child, in `children` order. */
  pos: number[]
  /** w, h per child, in `children` order. */
  size: number[]
  /** The job's gap: routes run half of it outside each card. */
  gap: number
  routes: SiblingRoute[]
}

export interface World {
  /** World rect per node: x, y, w, h. */
  rect: Float64Array
  /** How each container's local layout sits in its card, PLACE numbers per node (see toWorldX). */
  content: Float64Array
  local: Map<number, LocalLayout>
}

/** A product's inset around its columns, as a share of its width: less than PAD, so its columns take its width. */
export const PRODUCT_PAD = 0.015

/** Content area of a container card in its own world rect, below the header band, `share` of its width in from its sides. */
export function contentBox(x: number, y: number, w: number, h: number, header: number, share = PAD) {
  const pad = share * w
  const top = header * h
  return { x: x + pad, y: y + top + pad * 0.5, w: w - 2 * pad, h: h - top - pad * 1.5 }
}

/** Width over height of a container's content area, for ELK to aim at. */
export const contentAspect = (header: number, w = CARD_W, h = CARD_H, share = PAD) => { const b = contentBox(0, 0, w, h, header, share); return b.w / b.h }

/**
 * Numbers per node in World.content: the world point of the children's top-left corner, the
 * opening scale, the children's local bounding box (x0, y0, x1, y1), their scale on each axis, and
 * the scale of the margin outside them (where routes leave a container).
 */
export const PLACE = 10
const WX = 0, WY = 1, OPEN = 2, LX0 = 3, LY0 = 4, LX1 = 5, LY1 = 6, SX = 7, SY = 8, PAD_S = 9

/** The scale a container's children open at: a base card's, on its shorter-stretched axis. */
export const openScale = (w: World, i: number) => w.content[i * PLACE + OPEN]

/** A local x or y of container i's layout in world units: inside the cards' box by its scale, outside it by the margin's. */
function axis(c: Float64Array, i: number, v: number, x: boolean) {
  const o = i * PLACE, w0 = c[o + (x ? WX : WY)], l0 = c[o + (x ? LX0 : LY0)], l1 = c[o + (x ? LX1 : LY1)], s = c[o + (x ? SX : SY)], p = c[o + PAD_S]
  return v < l0 ? w0 + (v - l0) * p : v > l1 ? w0 + (l1 - l0) * s + (v - l1) * p : w0 + (v - l0) * s
}
export const toWorldX = (w: World, i: number, lx: number) => axis(w.content, i, lx, true)
export const toWorldY = (w: World, i: number, ly: number) => axis(w.content, i, ly, false)

/** The inverse of toWorldX (x) or toWorldY: a world coordinate on container i's local axis. */
export function toLocal(w: World, i: number, v: number, x: boolean) {
  const c = w.content, o = i * PLACE, w0 = c[o + (x ? WX : WY)], l0 = c[o + (x ? LX0 : LY0)], l1 = c[o + (x ? LX1 : LY1)], s = c[o + (x ? SX : SY)], p = c[o + PAD_S]
  const w1 = w0 + (l1 - l0) * s
  return v < w0 ? l0 + (v - w0) / p : v > w1 ? l1 + (v - w1) / p : l0 + (v - w0) / s
}

/** Up to this many cards, a column stacks them in lanes (timeline.ts slotLanes); more are packed by ELK as base cards. */
export const STACK_MAX = 15
/** A stacked column's cards are row cards: as wide as a base card and this tall, so more of them fit at the column's width. */
export const ROW_H = 110

/**
 * A stacked column's size in its own units: its band, then `rows` rows of `lanes` row cards drawn at the column's own
 * scale, STACK_GAP apart and STACK_IN from its edges. So every stacked column of a product draws its cards at one
 * size, and a column is as tall as its own cards need.
 */
export const stackSize = (lanes: number, rows: number, band: number): [number, number] =>
  [2 * STACK_IN + lanes * CARD_W + (lanes - 1) * STACK_GAP, band + 2 * STACK_IN + rows * ROW_H + (rows - 1) * STACK_GAP]

/**
 * A stacked column's size in its own units for cards `heights` units tall (a row card's ROW_H, an epic read by width
 * taller: epicCard), filled row by row in `lanes` lanes, each row as tall as its tallest card (gridPlace); an empty
 * column a row card's room. stackSize where every card is a row card.
 */
export function stackedSize(lanes: number, heights: number[], band: number, cardW: number): [number, number] {
  const rows: number[] = []
  heights.forEach((h, k) => { const r = Math.floor(k / lanes); rows[r] = Math.max(rows[r] ?? 0, h) })
  if (!rows.length) rows.push(ROW_H)
  return [2 * STACK_IN + lanes * cardW + (lanes - 1) * STACK_GAP, band + 2 * STACK_IN + rows.reduce((s, h) => s + h, 0) + (rows.length - 1) * STACK_GAP]
}

/** An epic's band, in units: its header share (0.16) of a base card, as on a row card. */
export const EPIC_BAND = 24
/**
 * The band of an epic read by width, in units: its name over its count on two lines (render.ts header), so at its landing
 * the name stands over its items' names (18 px) and "0 of 3 done · 1 elsewhere" is whole under it at 320.
 */
export const LANED_BAND = 40
/**
 * The read width (CSS px) an epic read by width takes for each lane of its items: two lanes on a 390 phone and at 200%,
 * where an item at the epic's landing is wide enough for its name at a column landing's size on two lines; one on a 320
 * phone, where two drew its items' names at 11 px with no room for their feet.
 */
export const EPIC_ITEM_PX = 170

/** The local width of `lanes` lanes of an epic's items, STACK_GAP between and round them. */
const lanesW = (lanes: number) => lanes * CARD_W + (lanes + 1) * STACK_GAP

/** What an item's closed face says: its name, and the line under it ("blocked by 1 · 2 quotes"). */
export interface Face { title: string; foot: string }
/**
 * A card inside the place names itself this large (CSS px) where its card holds that over its foot, past its 23 units
 * (render.ts nameFit): a phone's epic landing reads its items as its column landing does (19.7 px there, 13.6 at the epic's before).
 */
export const PLACE_NAME_PX = 18
/** The least an epic's own items are named at at its landing read by width, CSS px (render.ts nameFit: a tenth under PLACE_NAME_PX). */
const EPIC_NAME_PX = 16.2
/** The most lines such a name takes beside another item. */
const LANE_LINES = 4

/**
 * How an epic read by width lays its `items` out: in as many lanes as the read width has EPIC_ITEM_PX for (no more than
 * its items or two) and as name every one of them at EPIC_NAME_PX in LANE_LINES lines, each word whole; else in one. And
 * how tall each is: a base card, or what the longest name needs over its foot (render.ts nameFit); and the most a name
 * there is drawn at, `name` CSS px. So no name there is
 * drawn under 16 px for want of room (390 drew "Recent notes on the empty search screen" at 15.9, 360 every name at 13).
 * Base cards, not row cards: an item landed by width keeps a card's shape, so an open face with no quotes has room for its
 * summary at 15 px (a 320 row card held 13.4).
 */
function epicItems(items: Face[], width: number): { lanes: number; h: number; name: number } {
  for (let lanes = Math.max(1, Math.min(Math.max(items.length, 2), Math.floor(width / EPIC_ITEM_PX))); ; lanes--) {
    // CSS px a unit of an item draws at at the epic's landing, across PRODUCT_FILL of the read width (main.ts landing).
    // A map not measured yet has no such scale: its items are base cards.
    const k = width > 0 ? (width * PRODUCT_FILL * (1 - 2 * PAD)) / lanesW(lanes) : 1
    // The least of the sizes its name is drawn at that is EPIC_NAME_PX or more, in its room beside its icon, a little under
    // what the face measures; its foot as rowCardHeight has it.
    const size = Math.min(...[1, 0.85, 0.72].map(f => 23 * f).filter(s => s * k >= EPIC_NAME_PX), Math.max(23, EPIC_NAME_PX / k)), room = (CARD_W - 32 - size * 1.45) * 0.97
    const fs = Math.ceil(Math.max(15.5, READ_FOOT_PX / k) * 4) / 4
    const lines = items.map(i => boldLines(i.title, size, room))
    if (lanes > 1 && !(Math.max(1, ...lines) <= LANE_LINES && items.every(i => wordsFit(i.title, size, room)))) continue
    const foot = (i: Face) => (i.foot ? 4 + fs * 1.2 * (emWidth(i.foot) * fs > CARD_W - 32 ? 2 : 1) : 2)
    return { lanes, name: Math.min(TYPE.name, Math.max(PLACE_NAME_PX, 23 * k)), h: Math.max(CARD_H, ...items.map((i, n) => 14 + lines[n] * size * 1.2 + foot(i) + 8 + ROW_SLACK)) }
  }
}

/**
 * The card of an epic holding `items` in a product read by `read` (a phone, 200%): a lane wide, its items in lanes
 * (epicItems, `item` units tall each), STACK_GAP between and round them as in a stacked column, at the card's inner width; its band LANED_BAND units. A lone item keeps the size it has beside a second, so an epic of
 * one item is never taller than one of two. So an epic landed by width is never wider than the map, its items read as a
 * column's cards do, and at a product's landing it is a band and an item's height per row of its items.
 */
export function epicCard(items: Face[], read: ReadShape, elsewhere: string[][]): { size: [number, number]; header: number; lanes: number; rest: number; item: number } {
  const { lanes, h: item, name } = epicItems(items, read.width), rows = Math.max(1, Math.ceil(items.length / lanes))
  const w = lanesW(lanes), h = rows * item + (rows + 1) * STACK_GAP
  const pad = PAD * CARD_W
  // Under its items, the list of its items in other horizons (elsewhereHeight) at its landing, across PRODUCT_FILL of the
  // read width (main.ts landing), as large as its own items are named, with ELSEWHERE.pad over and under it: the card holds what its body draws, so the next
  // horizon stacked under it (skylinePlace) is never drawn over that list (390 Payments: Later over "Build currency
  // conversion", Astra 6.3 review 6).
  const px = read.width * PRODUCT_FILL, list = elsewhere.length ? elsewhereHeight(elsewhere, name, px) : 0
  // Less what is already under its last row: its grid's gap there and the card's inset below its body (contentBox).
  const rest = list ? Math.max(0, ((list + 2 * ELSEWHERE.pad + 2) * CARD_W) / px - pad - (STACK_GAP * (CARD_W - 2 * pad)) / w) : 0
  // contentBox: the band, half an inset, the items' box at the card's inner width, the list's room, an inset and a half below.
  const tall = LANED_BAND + 1.5 * pad + ((CARD_W - 2 * pad) * h) / w + rest
  return { size: [CARD_W, tall], header: LANED_BAND / tall, lanes, rest, item }
}

/**
 * The rest of an open epic listed in its body (render.ts drawElsewhere), CSS px: its horizon's heading, an item's name
 * and its line under it, the air between items, the least column width, and the inset round the list.
 */
export const ELSEWHERE = { head: 15, name: 15, meta: 13, gap: 10, col: 220, pad: 18 }

/** How many columns of ELSEWHERE.col px or more the list takes in an epic's body `width` px across, and their width. */
export function elsewhereCols(width: number): { cols: number; colW: number } {
  const E = ELSEWHERE, area = width - 2 * E.pad, cols = Math.max(1, Math.floor((area + E.pad) / (E.col + E.pad)))
  return { cols, colW: (area - (cols - 1) * E.pad) / cols }
}

/**
 * The height (CSS px) the list of an open epic's items in other horizons takes in its body `width` px across, `groups`
 * the names of those items by horizon (render.ts drawElsewhere): each horizon's heading over its items in rows
 * elsewhereCols across, each item named at `namePx` beside its icon on up to three lines, its line under its name.
 */
export function elsewhereHeight(groups: string[][], namePx: number, width: number): number {
  const E = ELSEWHERE, { cols, colW } = elsewhereCols(width), lead = namePx * 1.45
  const name = Math.max(E.name * 1.2, ...groups.flat().map(t => Math.min(3, boldLines(t, namePx, colW - lead)) * namePx * 1.2 + 8))
  const row = name + E.meta * 1.2 + E.gap
  return groups.reduce((s, g) => s + E.head * 1.2 + 10 + Math.ceil(g.length / cols) * row, 0)
}

/** Bold glyph widths in ems of the map's own face (IBM Plex Sans SemiBold, fonts.ts FACES.bold), measured in Chromium; any other glyph EM_OTHER. */
const EM: Record<string, number> = {
  a: 0.56, b: 0.6, c: 0.51, d: 0.6, e: 0.56, f: 0.35, g: 0.55, h: 0.59, i: 0.28, j: 0.28, k: 0.56, l: 0.29, m: 0.89, n: 0.59, o: 0.56, p: 0.6, q: 0.6, r: 0.39, s: 0.5, t: 0.37, u: 0.59, v: 0.52, w: 0.82, x: 0.54, y: 0.52, z: 0.5,
  A: 0.67, B: 0.66, C: 0.64, D: 0.69, E: 0.6, F: 0.58, G: 0.71, H: 0.72, I: 0.42, J: 0.55, K: 0.68, L: 0.52, M: 0.82, N: 0.72, O: 0.71, P: 0.64, Q: 0.71, R: 0.66, S: 0.61, T: 0.58, U: 0.69, V: 0.64, W: 0.95, X: 0.66, Y: 0.63, Z: 0.6,
  '0': 0.6, '1': 0.6, '2': 0.6, '3': 0.6, '4': 0.6, '5': 0.6, '6': 0.6, '7': 0.6, '8': 0.6, '9': 0.6, ' ': 0.24, '.': 0.3, ',': 0.3, ':': 0.32, '-': 0.4, '/': 0.44, '(': 0.34, ')': 0.34, '&': 0.71, "'": 0.26, '’': 0.29,
}
const EM_OTHER = 0.87
/** The map is set in another face (embed.ts): its own widths, by `width` in ems. */
export function measureGlyphs(width: (glyph: string) => number) { for (const ch of Object.keys(EM)) EM[ch] = width(ch) }
/** A text's width in ems, set in the map's bold face; an accented letter (Ü, ë) as wide as its base letter. */
export const emWidth = (text: string) => [...text].reduce((s, ch) => s + (EM[ch] ?? EM[ch.normalize('NFD')[0]] ?? EM_OTHER), 0)

/** The name size (CSS px) an epic's landing read by width draws the items beside the epic at (render.ts columnName). */
export const BESIDE_NAME_PX = 16

/**
 * The height in units of an item beside an epic read by width (a row card in its column), in the layout an epic's landing
 * is read in (model.ts buildBacklog, epics 'open'): as tall as its open face there needs (render.ts facePlan: its name,
 * its status, its summary and the line counting its quotes, at a name of BESIDE_NAME_PX on a card PRODUCT_FILL of the
 * map wide), so it ends a pad under its last line, never a row card of 110 units with half of it empty (170 px at 390).
 * Glyphs are taken at 0.55 em (IBM Plex Sans's mean); never taller than a row card.
 */
export function besideHeight(title: string, summary: string, quotes: number, blockers: number, read: ReadShape): number {
  const s = (PRODUCT_FILL * read.width) / CARD_W, kk = BESIDE_NAME_PX / 24, wrap = (CARD_W * s) / kk - 2 * 22
  const lines = (text: string, size: number, room: number, most: number) => Math.max(1, Math.min(most, Math.ceil((text.length * 0.55 * size) / room)))
  // Its small words at 12 px (render.ts faceSizes).
  const small = (u: number) => Math.max(u, 12 / kk)
  const face = 18 + lines(title, 24, wrap - 24 * 1.45, 3) * 24 * 1.2 + 8 + (blockers ? small(14.5) * 1.2 + 8 : 0) + lines(summary || 'No summary yet.', small(16), wrap, 6) * small(16) * 1.2 + 16 + (quotes ? small(13.5) * 1.2 + 6 + 16 : 0) + 22
  return Math.min(ROW_H, (face * kk) / s)
}

/** Whether epic i is read by width (epicCard): its items in lanes, not packed by ELK. */
export const laned = (tree: Tree, i: number) => (tree.nodes[i]?.lanes ?? 0) > 0

/**
 * Cards of one `size` in grid cells (column, row), `gap` apart and round them, each at its cell's own place: an empty cell
 * keeps its room (the portfolio's free slots), unlike gridPlace, which closes a row up.
 */
export function slotPlace(cells: [number, number][], [w, h]: [number, number], gap: number) {
  const cols = Math.max(0, ...cells.map(c => c[0])) + 1, rows = Math.max(0, ...cells.map(c => c[1])) + 1
  return { pos: cells.flatMap(([c, r]) => [gap + c * (w + gap), gap + r * (h + gap)]), w: gap + cols * (w + gap), h: gap + rows * (h + gap) }
}

/**
 * Where fixed cells put their cards: row by row, each row as tall as its tallest card, and along a row each card right
 * after the one before it (cells in a row run in column order), `gap` between and around them. So a row reads like a
 * line of text: a wide card (Done in two lanes) pushes the rest of its row along, not every row's column.
 */
export function gridPlace(cells: [number, number][], sizes: [number, number][], gap: number) {
  const rows: number[] = [], xs: number[] = [], ends: number[] = []
  cells.forEach(([, r], k) => { rows[r] = Math.max(rows[r] ?? 0, sizes[k][1]) })
  const order = cells.map((_, k) => k).sort((a, b) => cells[a][1] - cells[b][1] || cells[a][0] - cells[b][0])
  for (const k of order) {
    const r = cells[k][1]
    xs[k] = ends[r] ?? gap
    ends[r] = xs[k] + sizes[k][0] + gap
  }
  const at = (n: number) => { let v = gap; for (let q = 0; q < n; q++) v += (rows[q] ?? 0) + gap; return v }
  return { pos: cells.flatMap(([, r], k) => [xs[k], at(r)]), w: Math.max(gap, ...ends.filter(e => e != null)), h: at(rows.length) }
}

/**
 * Cells placed along their rows as gridPlace places them, but each card stacked right under the cards of the rows above
 * that it lies below, `gap` under the lowest of them, not under its row's tallest card. So a short column leaves no gap
 * under it: on a map read by width Later hangs under This week, not under the tallest column of the axis (390 Passkeys
 * first drew 147 px of nothing between This week and Later).
 */
export function skylinePlace(cells: [number, number][], sizes: [number, number][], gap: number) {
  const g = gridPlace(cells, sizes, gap), pos = g.pos.slice(), bottoms: number[] = []
  const order = cells.map((_, k) => k).sort((a, b) => cells[a][1] - cells[b][1] || cells[a][0] - cells[b][0])
  for (const k of order) {
    const x0 = pos[k * 2], x1 = x0 + sizes[k][0]
    pos[k * 2 + 1] = order.filter(q => cells[q][1] < cells[k][1] && pos[q * 2] < x1 && pos[q * 2] + sizes[q][0] > x0).reduce((y, q) => Math.max(y, bottoms[q] + gap), gap)
    bottoms[k] = pos[k * 2 + 1] + sizes[k][1]
  }
  return { pos, w: g.w, h: Math.max(gap, ...bottoms.filter(b => b != null).map(b => b + gap)) }
}

/**
 * Where a product's timeline puts its columns (timeline.ts timelineCells) with its Now group as a block: the cells in
 * column 0 stacked down the left (This week over This month), the rest placed as gridPlace places them (the axis in a
 * row, the shelf in the row under it) to the block's right. So the axis starts at the product's top beside the block,
 * however tall This week is, and the shelf hangs under the axis, not under the block. The axis sits `strip` units down,
 * under the strip its years and quarter ticks are drawn in (render.ts drawTimeline). An axis wrapped into two rows
 * (timeline.ts timelineCells) has a strip over each: every row but the last (the shelf) is axis.
 */
export function blockPlace(cells: [number, number][], sizes: [number, number][], gap: number, strip: number) {
  const block = cells.map((c, k) => k).filter(k => cells[k][0] === 0).sort((a, b) => cells[a][1] - cells[b][1])
  const rest = cells.map((c, k) => k).filter(k => cells[k][0] !== 0)
  const pos: number[] = Array(cells.length * 2).fill(0)
  let y = gap, bw = 0
  for (const k of block) { pos[k * 2] = gap; pos[k * 2 + 1] = y; y += sizes[k][1] + gap; bw = Math.max(bw, sizes[k][0]) }
  const g = rest.length ? gridPlace(rest.map(k => cells[k]), rest.map(k => sizes[k]), gap) : { pos: [], w: gap, h: gap }
  const dx = block.length ? bw + gap : 0
  const axisRows = Math.max(1, ...rest.map(k => cells[k][1])), strips = (row: number) => strip * Math.min(row + 1, axisRows)
  rest.forEach((k, n) => { pos[k * 2] = g.pos[n * 2] + dx; pos[k * 2 + 1] = g.pos[n * 2 + 1] + strips(cells[k][1]) })
  return { pos, w: Math.max(block.length ? gap + bw + gap : gap, g.w + dx), h: Math.max(y, g.h + (rest.length ? strip * axisRows : 0)) }
}

/** How a product lays its timeline out: its Now group stacked as a block left of the axis (a desktop), or all in one row. */
export type TimelineShape = 'block' | 'row'
/** The strip over a timeline's axis (units of its columns) its year markers and quarter ticks are drawn in. */
export const AXIS_STRIP = 48

/**
 * Where fixed cells put their cards: a product's timeline as a block (blockPlace) or in its row with the strip over it,
 * each column stacked in its own lane (skylinePlace); anything else by gridPlace.
 */
export function placeCells(cells: [number, number][], sizes: [number, number][], gap: number, timeline: TimelineShape | null) {
  if (timeline === 'block') return blockPlace(cells, sizes, gap, AXIS_STRIP)
  if (!timeline) return gridPlace(cells, sizes, gap)
  const g = skylinePlace(cells, sizes, gap)
  if (!cells.length) return g
  return { pos: g.pos.map((v, k) => (k % 2 ? v + AXIS_STRIP : v)), w: g.w, h: g.h + AXIS_STRIP }
}

/** A column's name (render.ts COLUMN_TITLE) and a row card's name (render.ts NAME_UNITS.item), in a column's own units. */
export const COLUMN_NAME_UNITS = 26, CARD_NAME_UNITS = 23
/** The least a product read by width draws its columns' names (This week, This month) and its cards' names, in CSS px. */
export const COLUMN_NAME_PX = 14, CARD_NAME_PX = 12
/** The share of the clear width a product read by width spans (main.ts landing). */
export const PRODUCT_FILL = 0.94
/** From this clear width (CSS px) a landscape map reads a product whole, its Now group stacked left of its axis (blockPlace). */
export const WIDE_MAP_PX = 1000

/**
 * How a map narrower than a desktop's reads a product: fitted by width to `width` CSS px of clear map, its columns in
 * rows top-down, at most `across` side by side (two on a portrait map). The rest are read by panning down.
 */
export interface ReadShape { width: number; across: number }

/**
 * The read shape of a map `stageW` x `stageH` whose widest clear part is `clearW` px across: none on a landscape map
 * WIDE_MAP_PX or wider (a desktop keeps its products' landscape rows); else read by that width, two columns across at
 * most on a portrait map or one under 640 px (a phone, its sheet open or not; a tablet held upright), as many as stay
 * readable on a wider landscape one (200% zoom).
 */
export function readShape(stageW: number, stageH: number, clearW: number): ReadShape | null {
  const landscape = stageW > stageH
  return landscape && clearW >= WIDE_MAP_PX ? null : { width: clearW, across: landscape && stageW >= 640 ? Infinity : 2 }
}

/** The least a product read by width draws its cards' feet at its landing, CSS px (render.ts footPxAt). */
export const READ_FOOT_PX = 12
/** The name size (CSS px) a card in a product read by width is sized to hold at its landing, up to its 23 units: no larger, so one across on a 320 phone, at 0.95 px a unit, keeps its cards short. */
export const READ_NAME_PX = 16

/** Vowels, for where a word breaks (hyphenParts): between two letters that are not. */
const VOWEL = /[aeiouyàáâäãåæèéêëìíîïòóôöõøœùúûüý]/i

/**
 * The fewest letters a word must have to be broken over two lines (hyphenParts). A shorter word is never broken: its name
 * steps down a size until it fits whole (render.ts nameFit), as "everyw-here" and "dash-boards" read as broken names
 * (Astra 6.3 review 3, flaw 12); only a long compound ("Reconciliation", "Internationalization") breaks.
 */
export const BREAK_LETTERS = 12

/**
 * A word of letters wider than its line (`fits` says whether a piece fits it) in pieces that do, each but the last
 * ending in a hyphen, every piece three letters or more, broken between two consonants where the line's second half has
 * such a pair ("Recon-", "ciliat-", "ion"), else where the line ends. The word whole where it is shorter than
 * BREAK_LETTERS, not all letters, or no piece of three letters and a hyphen fits: the line then cuts it.
 */
export function hyphenParts(word: string, fits: (s: string) => boolean): string[] {
  const ch = [...word]
  if (!/^\p{L}+$/u.test(word) || ch.length < BREAK_LETTERS || !fits(`${ch.slice(0, 3).join('')}-`)) return [word]
  const out: string[] = []
  let rest = ch
  while (!fits(rest.join('')) && rest.length >= 6) {
    let n = 3
    while (n + 1 <= rest.length - 3 && fits(`${rest.slice(0, n + 1).join('')}-`)) n++
    // Between two consonants where one lies in the line's second half ("dash-boards", "proces-sor", not "dashboa-rds").
    for (let m = n; m >= Math.max(3, Math.ceil(n / 2)); m--) if (!VOWEL.test(rest[m - 1]) && !VOWEL.test(rest[m])) { n = m; break }
    out.push(`${rest.slice(0, n).join('')}-`)
    rest = rest.slice(n)
  }
  return [...out, rest.join('')]
}

/**
 * How many lines `text` takes set bold at `size` units in lines `room` units wide (emWidth), each word whole on a line,
 * save a word longer than the line: that one breaks after its hyphens, then where the line ends (hyphenParts), as
 * render.ts wrap breaks it.
 */
export function boldLines(text: string, size: number, room: number): number {
  let lines = 1, at = 0
  const fits = (s: string) => emWidth(s) * size <= room
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const bits = (w.includes('-') && !fits(w) ? w.split(/(?<=-)(?=.)/) : [w]).flatMap(b => (fits(b) ? [b] : hyphenParts(b, fits)))
    bits.forEach((b, n) => {
      const ww = emWidth(b) * size, sp = at && !n ? emWidth(' ') * size : 0
      if (at > 0 && at + sp + ww > room) { lines++; at = ww } else at += sp + ww
    })
  }
  return lines
}

/** Whether each word of `text`, set bold at `size` units, is whole on a line `room` units wide, broken at most as boldLines breaks it. */
function wordsFit(text: string, size: number, room: number): boolean {
  const fits = (s: string) => emWidth(s) * size <= room
  return text.split(/\s+/).every(w => fits(w) || w.split(/(?<=-)(?=.)/).every(b => fits(b) || hyphenParts(b, fits).every(fits)))
}

/**
 * The height in units of a closed item or epic in a product read by width ('folded': its landing and its columns'), drawn
 * `scale` CSS px per unit at the product's landing: what its closed face (render.ts face) needs to name it at its 23
 * units on the lines that takes (four at most: a longer name shrinks) over its foot of `footLines` lines (none, one, or
 * two for an epic's tally that says where else it is: render.ts footRows) at READ_FOOT_PX, an epic's bar between. So no
 * name there shrinks to fit a row card of 110 units (390 Harbor drew every name at 11 px, its feet at 10, for "Stop the
 * white flash of the dark theme at launch"). Never shorter than before (an epic's foldedHeight, else a row card's ROW_H):
 * a card grows where its face needs it, and a 320 phone's column landings keep the frames their links are drawn for.
 */
export function rowCardHeight(title: string, footLines: 0 | 1 | 2, bar: boolean, scale: number, cardW: number): number {
  const n = Math.min(CARD_NAME_UNITS, READ_NAME_PX / Math.max(scale, 1e-6)), pads = 14 + 8, lines = Math.min(4, boldLines(title, n, (cardW - 32 - n * 1.45) * 0.96))
  // The foot's size as the face rounds it, up to a quarter unit, and ROW_SLACK for the face's own measure.
  const fs = Math.ceil(Math.max(15.5, READ_FOOT_PX / Math.max(scale, 1e-6)) * 4) / 4
  return Math.max(bar ? foldedHeight(title) : ROW_H, pads + lines * n * 1.2 + (footLines ? 4 + fs * 1.2 * footLines : 2) + (bar ? 8 : 0) + ROW_SLACK)
}

/**
 * The height in units of an epic folded in a product read by width before its face asks more (rowCardHeight): a name of
 * one line at a product's landing (18 units beside its icon on a row card's 190 units, in the face's glyph widths:
 * emWidth) takes FOLDED_ONE units, a longer one a row card's ROW_H.
 */
export function foldedHeight(title: string): number {
  return emWidth(title) * 18 <= 190 ? FOLDED_ONE : ROW_H
}
export const FOLDED_ONE = 80
/** Units a row card read by width keeps over what its face is measured to need (rowCardHeight). */
const ROW_SLACK = 4

/** A product read by width draws its band this many CSS px tall at least: its name (half of it) at 22 px, over its tally and new material stacked. */
export const READ_BAND_PX = 44

/**
 * The card of a product read by width: the base card's width, and as tall as its columns in `cells` need at that width
 * with a band `band` units tall; the band as a share of that height.
 */
export function readCard(sizes: [number, number][], cells: [number, number][], band: number, timeline: TimelineShape): { size: [number, number]; header: number } {
  const g = placeCells(cells, sizes, COLUMN_GAP, timeline), pad = PRODUCT_PAD * CARD_W
  // placeWorld's contentBox: the band, then half an inset, the columns at the width's scale, an inset and a half below.
  const h = band + 1.5 * pad + ((CARD_W - 2 * pad) / (g.w - COLUMN_GAP)) * (g.h - COLUMN_GAP)
  return { size: [CARD_W, h], header: band / h }
}

/** Whether container i stacks its cards: a product's column (a card with a cell and a size) with up to STACK_MAX cards. */
export function stacked(tree: Tree, i: number): boolean {
  const n = tree.nodes[i]
  return !!n?.cell && !!n.size && tree.children[i].length > 0 && tree.children[i].length <= STACK_MAX
}

/** A card's size in its container's local units: its own when it has one (a column, a product read by width), a row card in a stack, else the base card. */
export function cardSize(tree: Tree, i: number): [number, number] {
  const n = tree.nodes[i]
  if (n.size) return n.size
  return i > 0 && stacked(tree, tree.parent[i]) ? [CARD_W, ROW_H] : [CARD_W, CARD_H]
}

/** A card's header band as a share of its height: a row card keeps the band as tall, in units, as a base card's. */
export function headerShare(tree: Tree, i: number): number {
  return (tree.nodes[i].header * CARD_H) / (i > 0 && !tree.nodes[i].size ? cardSize(tree, i)[1] : CARD_H)
}

/** A product's name on its closed face is 30 of the card's 240 units: on a card this wide on screen (CSS px) it reads at 14 px. */
export const PORTFOLIO_NAME_PX = 112
/** How much larger by width than whole a portfolio's cards must draw for it to be read by width, top first. */
const BY_WIDTH = 1.1
/** Up to this many products, a landscape map lays the portfolio out in one row (portfolioGrid). */
export const ROW_MAX = 3
/** The share of a clear area the portfolio fills (main.ts portfolioView). */
const PORTFOLIO_FILL = 0.92
/** The most columns the portfolio takes on an ordinary map. */
export const PORTFOLIO_COLS = 4
/** The most it takes on a wide desktop, and the least a card is across there (portfolioGrid). */
const WIDE_COLS = 6, WIDE_CARD_PX = 180

/**
 * How the portfolio lays out its products: in `cols` columns, each product in the cell of its slot (core/portfolio.ts:
 * slot s in column s mod cols, row s div cols), `gap` units apart; `byWidth` when the grid is taller than the map at the
 * width it is read at, so the view fits its width, top first, and pans down for the rest.
 */
export interface PortfolioGrid { cols: number; gap: number; byWidth: boolean }

/**
 * The portfolio's grid for products whose slots run up to `extent` - 1, on a map whose clear areas (logic.ts clearAreas)
 * are `areas` (width, height in CSS px). Its columns follow the map's width alone, never how many products there are,
 * so a new product (the slot after the last) never moves one already there: as many columns, up to PORTFOLIO_COLS, as
 * draw a card PORTFOLIO_NAME_PX wide when the grid spans the map's width (four at 1440, three at 200%, two on a phone),
 * and no more than the slots fill (three products on a desktop are one row). Its gap: half a gutter on a narrow map
 * (under 640 px) and on a desktop of three rows or more (a board that takes the stage), a third of one between three or
 * fewer products in a row, else a gutter. It is read by width, top first, where its whole fit draws cards under
 * NAME_READ_PX and the width draws them a tenth larger (a dozen on a phone: 146 px across, 125 whole).
 */
export function portfolioGrid(extent: number, areas: [number, number][]): PortfolioGrid {
  const aw = Math.max(0, ...areas.map(a => a[0]))
  const narrow = aw < 640
  const span = (cols: number, gap: number) => cols * CARD_W + (cols + 1) * gap
  /** A card's width on screen when the grid spans an area's width alone, or fits it whole. */
  const wide = (cols: number, gap: number) => Math.max(0, ...areas.map(([w]) => w / span(cols, gap))) * PORTFOLIO_FILL * CARD_W
  const whole = (cols: number, gap: number) => {
    const rows = Math.ceil(extent / cols), gh = rows * CARD_H + (rows + 1) * gap
    return Math.max(0, ...areas.map(([w, h]) => Math.min(w / span(cols, gap), h / gh))) * PORTFOLIO_FILL * CARD_W
  }
  let most = 1
  for (let c = PORTFOLIO_COLS; c >= 1; c--) if (wide(c, GUTTER / 2) >= PORTFOLIO_NAME_PX) { most = c; break }
  // A wide desktop takes up to WIDE_COLS columns while each card stays WIDE_CARD_PX across (Astra 6.3 review 4, flaw 10:
  // four columns of thirteen products drew 129 px cards in the middle 560 px of 1440): six at 1440, five at 1280.
  for (let c = WIDE_COLS; c > most; c--) if (wide(c, GUTTER / 2) >= WIDE_CARD_PX) { most = c; break }
  const cols = Math.max(1, Math.min(most, extent))
  const rows = Math.ceil(extent / cols)
  const gap = narrow ? GUTTER / 2 : extent <= ROW_MAX && rows === 1 ? GUTTER / 3 : rows >= 3 ? GUTTER / 2 : GUTTER
  const fit = whole(cols, gap)
  return { cols, gap, byWidth: extent > 0 && fit < NAME_READ_PX && wide(cols, gap) >= fit * BY_WIDTH }
}

/**
 * One job per container. The portfolio lays its products out in `portfolio`'s grid (portfolioGrid): a portrait phone
 * stacks them two across instead of leaving most of its screen empty.
 */
export function layoutJobs(tree: Tree, portfolio: PortfolioGrid): LayoutJob[] {
  const edges = tree.siblingEdges()
  const jobs: LayoutJob[] = []
  for (let i = 0; i < tree.size; i++) {
    const c = tree.children[i]
    if (!c.length) continue
    const pairs = new Map<string, { s: number; t: number; count: number }>()
    for (const e of edges.get(i) ?? []) {
      const key = e.s < e.t ? `${e.s}>${e.t}` : `${e.t}>${e.s}`
      const p = pairs.get(key)
      if (p) p.count += e.count
      else pairs.set(key, { ...e })
    }
    const own = i === 0 ? [CARD_W, CARD_H] : cardSize(tree, i)
    // A column with a few cards stacks them in rank order as row cards, in as many lanes as it is cards wide, filled row by row.
    const stack = stacked(tree, i)
    const lanes = Math.max(1, Math.round((own[0] - 2 * STACK_IN + STACK_GAP) / (cardSize(tree, c[0])[0] + STACK_GAP)))
    const fixed = c.every(k => tree.nodes[k].cell)
    // An epic read by width fills its lanes the same way (epicCard).
    const grid = stack ? lanes : tree.nodes[i].lanes ?? 0
    // The portfolio: each product in its slot's cell, holes kept (slotPlace); products read by width (each its own
    // height, one column) stack in reading order.
    const slotted = i === 0 && c.every(k => !tree.nodes[k].size && tree.nodes[k].slot != null)
    const cells = slotted ? c.map((k): [number, number] => [tree.nodes[k].slot! % portfolio.cols, Math.floor(tree.nodes[k].slot! / portfolio.cols)])
      : i === 0 ? c.map((_, r): [number, number] => [r % portfolio.cols, Math.floor(r / portfolio.cols)])
      : fixed ? c.map(k => tree.nodes[k].cell!) : grid ? c.map((_, r): [number, number] => [r % grid, Math.floor(r / grid)]) : undefined
    const sizes = c.map(k => cardSize(tree, k))
    const aspect = contentAspect(headerShare(tree, i), own[0], own[1])
    jobs.push({ id: i, children: c, headed: c.map(k => tree.children[k].length > 0), edges: [...pairs.values()], cells, sizes, aspect, gap: i === 0 ? portfolio.gap : fixed ? COLUMN_GAP : grid ? STACK_GAP : GUTTER, timeline: tree.nodes[i].timeline ?? null, ...(slotted ? { slots: true as const } : {}) })
  }
  return jobs
}

/** Places every node in one world, top-down; positions depend only on the model, never on the camera. */
export function placeWorld(tree: Tree, local: Map<number, LocalLayout>): World {
  const n = tree.size
  const rect = new Float64Array(n * 4)
  const content = new Float64Array(n * PLACE)
  const world = { rect, content, local }
  const root = local.get(0)
  rect.set([0, 0, root?.w ?? CARD_W, root?.h ?? CARD_H], 0)
  for (const i of tree.dfs()) {
    const L = local.get(i)
    if (!L) continue
    // The cards' own box, in local units: a layout leaves at least a gutter around it.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    L.children.forEach((_, k) => {
      x0 = Math.min(x0, L.pos[k * 2]); y0 = Math.min(y0, L.pos[k * 2 + 1])
      x1 = Math.max(x1, L.pos[k * 2] + L.size[k * 2]); y1 = Math.max(y1, L.pos[k * 2 + 1] + L.size[k * 2 + 1])
    })
    const cw = x1 - x0, ch = y1 - y0
    if (i === 0) content.set([x0, y0, 1, x0, y0, x1, y1, 1, 1, 1], 0)
    else if (stacked(tree, i)) {
      // A stack's row cards are drawn at the column's own scale, from under its band down: the column was sized to hold them.
      const [lw, lh] = tree.nodes[i].size!, s = rect[i * 4 + 2] / lw
      content.set([rect[i * 4] + STACK_IN * s, rect[i * 4 + 1] + (headerShare(tree, i) * lh + STACK_IN) * s, s, x0, y0, x1, y1, s, s, s], i * PLACE)
    } else if (laned(tree, i)) {
      // An epic read by width: its lanes of items at the card's inner width, as epicCard sized them; a row with fewer
      // items than lanes (a lone item) keeps their size, centred; the room under them its list of items elsewhere's.
      const b = contentBox(rect[i * 4], rect[i * 4 + 1], rect[i * 4 + 2], rect[i * 4 + 3], headerShare(tree, i))
      b.h -= ((tree.nodes[i].rest ?? 0) * rect[i * 4 + 2]) / CARD_W
      const u = Math.min(b.w / lanesW(tree.nodes[i].lanes!), b.h / L.h)
      content.set([b.x + (b.w - L.w * u) / 2 + x0 * u, b.y + (b.h - L.h * u) / 2 + y0 * u, u, x0, y0, x1, y1, u, u, u], i * PLACE)
    } else if (L.children.every(c => tree.nodes[c].cell && tree.nodes[c].size)) {
      // A product's columns keep their shape: one scale, the largest that fits them with half a gap around, centred
      // across and hung from its band, so room left over sits under them, not between the band and its columns.
      const b = contentBox(rect[i * 4], rect[i * 4 + 1], rect[i * 4 + 2], rect[i * 4 + 3], headerShare(tree, i), PRODUCT_PAD)
      const u = Math.min(b.w / (cw + L.gap), b.h / (ch + L.gap))
      content.set([b.x + (b.w - cw * u) / 2, b.y + (L.gap * u) / 2, u, x0, y0, x1, y1, u, u, u], i * PLACE)
    } else {
      const b = contentBox(rect[i * 4], rect[i * 4 + 1], rect[i * 4 + 2], rect[i * 4 + 3], headerShare(tree, i))
      // The margin is half a gutter of the layout as it fits, or of a 2 x 2 grid's when it is smaller.
      // A tall box (a column packed by ELK) measures against a 1 x 3 grid instead, so its cards fill its width; a
      // wide, low one (an epic drawn as a stacked column's row card) against a 2 x 1 grid, so its items are not shrunk.
      const [gc, gr] = b.w >= b.h * 2.5 ? [2, 1] : b.w >= b.h ? [2, 2] : [1, 3]
      const grid = Math.min(b.w / (gc * CARD_W + (gc + 1) * GUTTER), b.h / (gr * CARD_H + (gr + 1) * GUTTER))
      const s = Math.min(b.w / L.w, b.h / L.h, grid)
      const m = 0.5 * GUTTER * s
      const aw = b.w - 2 * m, ah = b.h - 2 * m, u = Math.min(aw / cw, ah / ch)
      // A lone child keeps to a 2 x 2 grid's card, so one item does not blow up; two or more fill the box (an epic's
      // two items take its body, not a third of it).
      const top = L.children.length === 1 ? grid : Infinity
      const sx = Math.min(aw / cw, u * 1.4, top), sy = Math.min(ah / ch, u * 1.4, top)
      content.set([b.x + (b.w - cw * sx) / 2, b.y + (b.h - ch * sy) / 2, Math.min(sx, sy), x0, y0, x1, y1, sx, sy, m / GUTTER], i * PLACE)
    }
    const sx = content[i * PLACE + SX], sy = content[i * PLACE + SY]
    L.children.forEach((c, k) => {
      rect.set([toWorldX(world, i, L.pos[k * 2]), toWorldY(world, i, L.pos[k * 2 + 1]), L.size[k * 2] * sx, L.size[k * 2 + 1] * sy], c * 4)
    })
  }
  return world
}
