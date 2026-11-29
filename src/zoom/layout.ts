// Adapted from zoom-in-architecture's spike/src/layout.ts (MIT). Kept: the fixed-size card, the gutter,
// the per-container local layout, and placeWorld's top-down placement where each container's cards fill
// its content box. Dropped: spans (every card is one cell), lanePlace, centreOut and the coupling
// layout. Added: a header band per node (a horizon's goal sits in it) and fixed grid cells for a
// container whose children have a given place (a product's three horizons side by side).
import type { Side } from './route.ts'
import type { Tree } from './tree.ts'

export const CARD_W = 240
export const CARD_H = 150
export const PAD = 0.045
/** Space between cards in a local layout; edges run along its centre line. */
export const GUTTER = 56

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
  routes: SiblingRoute[]
}

export interface World {
  /** World rect per node: x, y, w, h. */
  rect: Float64Array
  /** How each container's local layout sits in its card, PLACE numbers per node (see toWorldX). */
  content: Float64Array
  local: Map<number, LocalLayout>
}

/** Content area of a container card in its own world rect, below the header band. */
export function contentBox(x: number, y: number, w: number, h: number, header: number) {
  const pad = PAD * w
  const top = header * h
  return { x: x + pad, y: y + top + pad * 0.5, w: w - 2 * pad, h: h - top - pad * 1.5 }
}

/** Width over height of a container's content area, for ELK to aim at. */
export const contentAspect = (header: number, w = CARD_W, h = CARD_H) => { const b = contentBox(0, 0, w, h, header); return b.w / b.h }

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

/** Up to this many cards, a column stacks them in lanes as wide as a card (model.ts columnLanes); more are packed by ELK. */
export const STACK_MAX = 15
/** A stacked column's cards are row cards: as wide as a base card and this tall, so more of them fit at the column's width. */
export const ROW_H = 110

/** Whether container i stacks its cards one wide: a product's column (the one card with a size of its own) with up to STACK_MAX cards. */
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

export function layoutJobs(tree: Tree): LayoutJob[] {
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
    // A tall column with a few cards stacks them in rank order, one wide, as row cards, so each gets the column's width.
    const stack = stacked(tree, i)
    // Its lanes are as many as the column is card-widths wide, filled row by row in rank order.
    const lanes = Math.max(1, Math.round(own[0] / CARD_W))
    const cells = c.every(k => tree.nodes[k].cell) ? c.map(k => tree.nodes[k].cell!) : stack ? c.map((_, r): [number, number] => [r % lanes, Math.floor(r / lanes)]) : undefined
    const sizes = c.map(k => cardSize(tree, k))
    jobs.push({ id: i, children: c, headed: c.map(k => tree.children[k].length > 0), edges: [...pairs.values()], cells, sizes, aspect: contentAspect(headerShare(tree, i), own[0], own[1]) })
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
    if (i === 0) content.set([x0, y0, 1, x0, y0, x1, y1, 1, 1, 1], 0)
    else {
      const b = contentBox(rect[i * 4], rect[i * 4 + 1], rect[i * 4 + 2], rect[i * 4 + 3], headerShare(tree, i))
      // The margin is half a gutter of the layout as it fits, or of a 2 x 2 grid's when it is smaller.
      // A tall box (a product's horizon column) measures against a 1 x 3 grid instead, so its cards fill its width; a
      // wide, low one (an epic drawn as a stacked column's row card) against a 2 x 1 grid, so its items are not shrunk.
      const [gc, gr] = b.w >= b.h * 2.5 ? [2, 1] : b.w >= b.h ? [2, 2] : [1, 3]
      const grid = Math.min(b.w / (gc * CARD_W + (gc + 1) * GUTTER), b.h / (gr * CARD_H + (gr + 1) * GUTTER))
      const s = Math.min(b.w / L.w, b.h / L.h, grid)
      const m = 0.5 * GUTTER * s, cw = x1 - x0, ch = y1 - y0
      const aw = b.w - 2 * m, ah = b.h - 2 * m, u = Math.min(aw / cw, ah / ch)
      // Leaves, and a lone child, keep to a 2 x 2 grid's card: a part with one or two items does not blow them up.
      const keep = L.children.length === 1 || L.children.some(c => !tree.children[c].length)
      const top = keep ? grid : Infinity
      // A stack's row cards take the column's width, unstretched, from the top of the column down.
      const stack = stacked(tree, i)
      const sx = stack ? u : Math.min(aw / cw, u * 1.4, top), sy = stack ? u : Math.min(ah / ch, u * 1.4, top)
      content.set([b.x + (b.w - cw * sx) / 2, stack ? b.y + m : b.y + (b.h - ch * sy) / 2, Math.min(sx, sy), x0, y0, x1, y1, sx, sy, m / GUTTER], i * PLACE)
    }
    const sx = content[i * PLACE + SX], sy = content[i * PLACE + SY]
    L.children.forEach((c, k) => {
      rect.set([toWorldX(world, i, L.pos[k * 2]), toWorldY(world, i, L.pos[k * 2 + 1]), L.size[k * 2] * sx, L.size[k * 2 + 1] * sy], c * 4)
    })
  }
  return world
}
