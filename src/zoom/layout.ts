// Adapted from zoom-in-architecture's spike/src/layout.ts (MIT). Kept: the fixed-size card, the gutter,
// the per-container local layout, and placeWorld's top-down placement where each container's cards fill
// its content box. Dropped: spans (every card is one cell), lanePlace, centreOut and the coupling
// layout. Added: a header band per node (a horizon's goal sits in it) and fixed grid cells for a
// container whose children have a given place (a product's three horizons side by side).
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
  /** Width over height the level aims for: its parent's content box. */
  aspect: number
  /** Space between cards and around them, in local units; edges run along its centre line. */
  gap: number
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

/** Up to this many cards, a column stacks them in lanes (model.ts columnLanes); more are packed by ELK as base cards. */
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
 * A product's columns in time order, wrapped into rows that read like text (left to right, then the next row): the
 * row length at which the columns are largest in the product's content box, whose width over height `aspect` gives
 * for that many rows. Fewer rows win a tie.
 */
export function wrapColumns(sizes: [number, number][], aspect: (rows: number) => number): { cells: [number, number][]; scale: number } {
  let best: [number, number][] = [], scale = -1
  for (let per = sizes.length; per >= 1; per--) {
    const cells = sizes.map((_, k): [number, number] => [k % per, Math.floor(k / per)])
    const g = gridPlace(cells, sizes, COLUMN_GAP)
    // As placeWorld fits a product: the cards' box with half a gap around it, in a box `aspect` wide and 1 tall.
    const s = Math.min(aspect(Math.ceil(sizes.length / per)) / (g.w - COLUMN_GAP), 1 / (g.h - COLUMN_GAP))
    if (s > scale * 1.0001) { best = cells; scale = s }
  }
  return { cells: best, scale }
}

/** Whether container i stacks its cards: a product's column (the one card with a size of its own) with up to STACK_MAX cards. */
export function stacked(tree: Tree, i: number): boolean {
  const own = tree.nodes[i]?.size
  return !!own && tree.children[i].length > 0 && tree.children[i].length <= STACK_MAX
}

/** A card's size in its container's local units: its own when it has a cell and a size, a row card in a stack, else the base card. */
export function cardSize(tree: Tree, i: number): [number, number] {
  const n = tree.nodes[i]
  if (n.cell && n.size) return n.size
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
/** The share of a clear area the portfolio fills (main.ts portfolioView). */
const PORTFOLIO_FILL = 0.92

/**
 * How the portfolio lays out its products: in `cols` columns, row by row, `gap` units apart; `byWidth` when the grid is
 * taller than the map at the width it is read at, so the view fits its width, top first, and pans down for the rest.
 */
export interface PortfolioGrid { cols: number; gap: number; byWidth: boolean }

/**
 * The portfolio's grid for `n` products on a map whose clear areas (logic.ts clearAreas) are `areas` (width, height in
 * CSS px). Whole, in the column count that draws its cards largest, where that draws them NAME_READ_PX wide; else (a
 * dozen products on a phone or at 200%) in the most columns whose cards are PORTFOLIO_NAME_PX wide when the grid fits
 * the map's width (two on a phone), its later rows below the view, unless the whole grid already draws its cards that
 * wide and the width would draw them less than a quarter larger. A narrow map (under 640 px) keeps half a gutter
 * between products, so its cards take the width; on a portrait one three or fewer products go one across.
 */
export function portfolioGrid(n: number, areas: [number, number][]): PortfolioGrid {
  const narrow = Math.max(0, ...areas.map(a => a[0])) < 640, gap = narrow ? GUTTER / 2 : GUTTER
  const size = (cols: number) => [cols * CARD_W + (cols + 1) * gap, Math.ceil(n / cols) * CARD_H + (Math.ceil(n / cols) + 1) * gap]
  /** A card's width on screen when the grid fits an area whole, or across its width alone. */
  const whole = (cols: number) => { const [gw, gh] = size(cols); return Math.max(0, ...areas.map(([aw, ah]) => Math.min(aw / gw, ah / gh))) * PORTFOLIO_FILL * CARD_W }
  const wide = (cols: number) => Math.max(0, ...areas.map(([aw]) => aw / size(cols)[0])) * PORTFOLIO_FILL * CARD_W
  // Three or fewer products on a portrait phone take its width, one across, read top first where that draws them a
  // good deal larger than whole: not three small cards in the middle of the screen.
  if (narrow && n <= 3 && areas.some(([aw, ah]) => ah > aw)) return { cols: 1, gap, byWidth: wide(1) >= whole(1) * 1.15 }
  let best = 1
  for (let c = 1; c <= Math.max(1, n); c++) if (whole(c) > whole(best) * 1.0001) best = c
  if (whole(best) >= NAME_READ_PX) return { cols: best, gap, byWidth: false }
  let cols = 1
  for (let c = Math.max(1, n); c >= 1; c--) if (wide(c) >= PORTFOLIO_NAME_PX) { cols = c; break }
  // Below NAME_READ_PX whole, a tenth larger by width is worth reading top first: a dozen products on a 390 phone fill its
  // width at 153 px with their goals (137 whole), and at 200% their names reach 12 px.
  if (whole(best) >= PORTFOLIO_NAME_PX && wide(cols) < BY_WIDTH * whole(best)) return { cols: best, gap, byWidth: false }
  return { cols, gap, byWidth: wide(cols) >= whole(cols) * BY_WIDTH }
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
    const lanes = Math.max(1, Math.round((own[0] - 2 * STACK_IN + STACK_GAP) / (CARD_W + STACK_GAP)))
    const fixed = c.every(k => tree.nodes[k].cell)
    const cells = i === 0 ? c.map((_, r): [number, number] => [r % portfolio.cols, Math.floor(r / portfolio.cols)])
      : fixed ? c.map(k => tree.nodes[k].cell!) : stack ? c.map((_, r): [number, number] => [r % lanes, Math.floor(r / lanes)]) : undefined
    const sizes = c.map(k => cardSize(tree, k))
    const aspect = contentAspect(headerShare(tree, i), own[0], own[1])
    jobs.push({ id: i, children: c, headed: c.map(k => tree.children[k].length > 0), edges: [...pairs.values()], cells, sizes, aspect, gap: i === 0 ? portfolio.gap : fixed ? COLUMN_GAP : stack ? STACK_GAP : GUTTER })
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
