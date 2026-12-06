// Adapted from zoom-in-architecture's spike/src/edges.ts (MIT): routes between any two shown nodes, climbing out of containers through their gutters. Changed: every card is one fixed cell.
import { headerShare, toLocal, toWorldX, toWorldY, type SiblingRoute, type World } from './layout.ts'
import type { Tree } from './tree.ts'
import { ChannelGrid, simplify, type Side } from './route.ts'

const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]

/** A container's cards' box on one axis, local and world, and its ring's world units per local unit before and after it. */
type Ring = { l0: number; l1: number; w0: number; w1: number; before: number; after: number }

/**
 * Routes between any two shown nodes in world coordinates. The route is the sibling route at
 * their lowest common container, extended at each end by exit routes that climb out of every
 * container in between through its gutters, so no edge ever crosses a card.
 */
export class EdgeRouter {
  private grids = new Map<number, ChannelGrid>()
  private siblings = new Map<number, Map<string, SiblingRoute>>()
  private exits = new Map<string, { pts: number[]; from: Side } | null>()
  private composed = new Map<number, number[] | null>()
  /** Each container's ring (ring), from world positions: forgotten with the routes while they animate. */
  private rings = new Map<number, { x: Ring; y: Ring }>()

  private tree: Tree
  private world: World

  constructor(tree: Tree, world: World) { this.tree = tree; this.world = world }

  /** Forgets every route, for a level laid out again in place (its local routes changed too). */
  reset() {
    this.grids.clear()
    this.siblings.clear()
    this.invalidate()
  }

  /** Forgets routes that depend on world positions, while those positions are animating. */
  invalidate() {
    this.exits.clear()
    this.composed.clear()
    this.rings.clear()
  }

  private grid(container: number) {
    let g = this.grids.get(container)
    if (!g) {
      const L = this.world.local.get(container)!
      const cards = L.children.map((c, k) => ({ x: L.pos[k * 2], y: L.pos[k * 2 + 1], w: L.size[k * 2], h: L.size[k * 2 + 1], header: this.tree.children[c].length > 0 }))
      g = new ChannelGrid(cards, L.gap / 2)
      this.grids.set(container, g)
    }
    return g
  }

  private localRect(child: number) {
    const p = this.tree.parent[child]
    const L = this.world.local.get(p)!
    const k = L.children.indexOf(child)
    return { x: L.pos[k * 2], y: L.pos[k * 2 + 1], w: L.size[k * 2], h: L.size[k * 2 + 1], header: this.tree.children[child].length > 0 }
  }

  private toWorld(container: number, pts: number[]) {
    const out = new Array<number>(pts.length)
    for (let k = 0; k < pts.length; k += 2) { out[k] = this.axis(container, pts[k], true); out[k + 1] = this.axis(container, pts[k + 1], false) }
    return out
  }

  /**
   * Where a container's ring lines (half a gap outside its cards' box) run in world units, per axis: the box's local
   * and world edges, and how far out the ring runs on each side: half the room between the cards and the container's
   * edge (its band, above them), or the layout's margin where that is further. So a line round an epic's items runs
   * midway in the gutter, never hugging their edges (390's epic landing: 5 px over the items' tops, 3 px off Retry).
   */
  private ring(container: number) {
    let r = this.rings.get(container)
    if (r) return r
    const L = this.world.local.get(container)!, rect = this.world.rect, m = this.grid(container).m
    const bound = (x: boolean) => {
      let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity
      L.children.forEach((c, k) => {
        const lp = L.pos[k * 2 + (x ? 0 : 1)], ls = L.size[k * 2 + (x ? 0 : 1)], wp = rect[c * 4 + (x ? 0 : 1)], ws = rect[c * 4 + (x ? 2 : 3)]
        l0 = Math.min(l0, lp); l1 = Math.max(l1, lp + ls); w0 = Math.min(w0, wp); w1 = Math.max(w1, wp + ws)
      })
      const o = container * 4, lo = rect[o + (x ? 0 : 1)] + (x ? 0 : headerShare(this.tree, container) * rect[o + 3]), hi = rect[o + (x ? 0 : 1)] + rect[o + (x ? 2 : 3)]
      const world = (v: number) => (x ? toWorldX : toWorldY)(this.world, container, v)
      // Out from each side of the box, world units per local unit: the layout's ring, or midway to the edge where further.
      const before = Math.max(w0 - world(l0 - m), (w0 - lo) / 2) / m, after = Math.max(world(l1 + m) - w1, (hi - w1) / 2) / m
      return { l0, l1, w0, w1, before, after }
    }
    r = { x: bound(true), y: bound(false) }
    this.rings.set(container, r)
    return r
  }

  /** A local x (or y) of a container's layout in world units: inside its cards' box as the layout places it, outside by its ring (ring). */
  private axis(container: number, v: number, x: boolean) {
    const a = this.ring(container)[x ? 'x' : 'y']
    if (v < a.l0) return a.w0 - (a.l0 - v) * a.before
    if (v > a.l1) return a.w1 + (v - a.l1) * a.after
    return (x ? toWorldX : toWorldY)(this.world, container, v)
  }

  /** The inverse of axis: a world x (or y) on a container's local axis. */
  private local(container: number, v: number, x: boolean) {
    const a = this.ring(container)[x ? 'x' : 'y']
    if (v < a.w0) return a.l0 - (a.w0 - v) / (a.before || 1)
    if (v > a.w1) return a.l1 + (v - a.w1) / (a.after || 1)
    return toLocal(this.world, container, v, x)
  }

  /** World point at the centre of a node's side. */
  port(node: number, side: Side): [number, number] {
    const r = this.world.rect, x = r[node * 4], y = r[node * 4 + 1], w = r[node * 4 + 2], h = r[node * 4 + 3]
    return [x + w / 2 + DX[side] * w / 2, y + h / 2 + DY[side] * h / 2]
  }

  private sibling(cs: number, ct: number): SiblingRoute | null {
    const p = this.tree.parent[cs]
    let m = this.siblings.get(p)
    if (!m) {
      m = new Map()
      for (const r of this.world.local.get(p)?.routes ?? []) m.set(`${r.s}>${r.t}`, r)
      this.siblings.set(p, m)
    }
    const r = m.get(`${cs}>${ct}`)
    if (r) return r
    const back = m.get(`${ct}>${cs}`)
    if (!back) return null
    const pts: number[] = []
    for (let k = back.pts.length - 2; k >= 0; k -= 2) pts.push(back.pts[k], back.pts[k + 1])
    return { s: cs, t: ct, pts, from: back.to, to: back.from }
  }

  /**
   * World route from `child` out of its container to the container's port on `side`, and the
   * side of `child` it leaves from.
   */
  private exit(child: number, side: Side) {
    const key = `${child}:${side}`
    if (this.exits.has(key)) return this.exits.get(key)!
    const p = this.tree.parent[child]
    const port = this.port(p, side)
    // The port projected onto the container's local axes, to meet the ring line square on.
    const along = side === 0 || side === 2 ? this.local(p, port[0], true) : this.local(p, port[1], false)
    const r = this.grid(p).exit(this.localRect(child), side, along)
    const out = r ? { pts: [...this.toWorld(p, r.pts), port[0], port[1]], from: r.from } : null
    this.exits.set(key, out)
    return out
  }

  /** Polyline from node `a` up to the port of `top` (an ancestor's child) on `side`. */
  private climb(a: number, top: number, side: Side): number[] | null {
    const chain: number[] = []
    for (let x = a; x !== top; x = this.tree.parent[x]) chain.push(x)
    // Top down: each level's exit tells the level below which side to leave from.
    const segs: number[][] = []
    let s = side
    for (let k = chain.length - 1; k >= 0; k--) {
      const e = this.exit(chain[k], s)
      if (!e) return null
      segs.push(e.pts)
      s = e.from
    }
    const out: number[] = []
    for (let k = segs.length - 1; k >= 0; k--) out.push(...segs[k])
    return out
  }

  /** World polyline from node s to node t, or null if no route exists. */
  route(s: number, t: number): number[] | null {
    const key = s * this.tree.size + t
    if (this.composed.has(key)) return this.composed.get(key)!
    const L = this.tree.lca(s, t)
    const cs = this.tree.childUnder(L, s), ct = this.tree.childUnder(L, t)
    let out: number[] | null = null
    const sib = cs !== ct && cs >= 0 && ct >= 0 ? this.sibling(cs, ct) : null
    if (sib) {
      const mid = this.toWorld(L, sib.pts)
      const head = s === cs ? [] : this.climb(s, cs, sib.from)
      const tail = t === ct ? [] : this.climb(t, ct, sib.to)
      if (head && tail) {
        const back: number[] = []
        for (let k = tail.length - 2; k >= 0; k -= 2) back.push(tail[k], tail[k + 1])
        out = simplify([...head, ...mid, ...back])
      }
    }
    this.composed.set(key, out)
    return out
  }
}

/** The dashes of a screen polyline (x, y pairs) as segments [x0, y0, x1, y1]: `on` px drawn, `off` px gap, carried over corners. */
export function dashSegments(sp: number[], on: number, off: number): number[][] {
  const out: number[][] = []
  let draw = true, left = on
  for (let k = 0; k + 3 < sp.length; k += 2) {
    let x = sp[k], y = sp[k + 1]
    const x1 = sp[k + 2], y1 = sp[k + 3]
    let len = Math.hypot(x1 - x, y1 - y)
    const ux = (x1 - x) / (len || 1), uy = (y1 - y) / (len || 1)
    while (len > 1e-9) {
      const step = Math.min(left, len)
      const nx = x + ux * step, ny = y + uy * step
      if (draw) out.push([x, y, nx, ny])
      x = nx; y = ny; len -= step; left -= step
      if (left <= 1e-9) { draw = !draw; left = draw ? on : off }
    }
  }
  return out
}

/**
 * The parts of a screen polyline (x, y pairs) inside the rectangle [x0, x1] x [y0, y1], each a polyline of its own, in
 * order along the line. A part that reaches the rectangle's edge ends exactly on it.
 */
export function clipPolyline(sp: number[], x0: number, y0: number, x1: number, y1: number): number[][] {
  const out: number[][] = []
  let cur: number[] | null = null
  for (let k = 0; k + 3 < sp.length; k += 2) {
    const ax = sp[k], ay = sp[k + 1], dx = sp[k + 2] - ax, dy = sp[k + 3] - ay
    // Liang-Barsky: the share [t0, t1] of this segment inside the rectangle.
    let t0 = 0, t1 = 1, inside = true
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) { inside = false; break } continue }
      const r = q / p
      if (p < 0) { if (r > t1) { inside = false; break } if (r > t0) t0 = r } else { if (r < t0) { inside = false; break } if (r < t1) t1 = r }
    }
    if (!inside) { cur = null; continue }
    // A vertex inside is kept as given, not recomputed (ax + (bx - ax) need not be bx): callers tell an end on the map by it.
    const sx = t0 === 0 ? ax : ax + dx * t0, sy = t0 === 0 ? ay : ay + dy * t0
    const ex = t1 === 1 ? sp[k + 2] : ax + dx * t1, ey = t1 === 1 ? sp[k + 3] : ay + dy * t1
    if (!cur || t0 > 0) { cur = [sx, sy]; out.push(cur) }
    cur.push(ex, ey)
    if (t1 < 1) cur = null
  }
  return out
}

/**
 * A screen polyline up to where it first meets the rectangle `r` (x, y, w, h): the line stopped at a card's edge. Empty
 * where it starts inside; the whole line where it never meets it.
 */
export function untilRect(sp: number[], [x, y, w, h]: [number, number, number, number]): number[] {
  const first = clipPolyline(sp, x, y, x + w, y + h)[0]
  if (!first) return sp
  const [ex, ey] = first
  for (let k = 0; k + 3 < sp.length; k += 2) {
    const ax = sp[k], ay = sp[k + 1], bx = sp[k + 2], by = sp[k + 3]
    // The segment the entry point lies on (within a rounding's distance of it, between its ends).
    const cross = (ex - ax) * (by - ay) - (ey - ay) * (bx - ax), len = Math.hypot(bx - ax, by - ay) || 1
    const along = ((ex - ax) * (bx - ax) + (ey - ay) * (by - ay)) / (len * len)
    if (Math.abs(cross) / len < 1e-6 + 1e-9 * len && along >= -1e-9 && along <= 1 + 1e-9) return k === 0 && along <= 1e-9 ? [] : [...sp.slice(0, k + 2), ex, ey]
  }
  return sp
}

/** A chip's name is shortened to no fewer than this many characters, in whole words: less says nothing ("Retry…"). */
export const CHIP_NAME_LEAST = 10

/**
 * A link chip's words in at most `room` px, as `measure` gives a text's width: its prefix ("blocks: "), the card's name
 * shortened to its first whole words and an ellipsis where it must be ("blocks: Merge edits…", never "Merge edits fr…"),
 * and the count of further cards (" +2") always whole. Null where those words keep fewer than CHIP_NAME_LEAST characters:
 * such a chip says nothing.
 */
export function chipLabel(prefix: string, title: string, more: number, room: number, measure: (s: string) => number): string | null {
  const tail = more > 0 ? ` +${more}` : ''
  if (measure(`${prefix}${title}${tail}`) <= room) return `${prefix}${title}${tail}`
  const words = title.trim().split(/\s+/)
  for (let n = words.length - 1; n >= 1; n--) {
    const cut = words.slice(0, n).join(' ').replace(/[\s,;:·–—-]+$/, '')
    if ([...cut].length >= CHIP_NAME_LEAST && measure(`${prefix}${cut}…${tail}`) <= room) return `${prefix}${cut}…${tail}`
  }
  return null
}

/**
 * Whether `lines`, a wrap of `text` whose last line may end in "…", say only whole words of it from its start, at least
 * `least` characters of them: "Cap the / image…" does, "Cap the im…" and "Sea…" do not. A line ending in a hyphen is a
 * word broken after its hyphen, and joins the next with no space.
 */
export function wholeWords(text: string, lines: string[], least = 1): boolean {
  if (!lines.length || lines.slice(0, -1).some(l => l.includes('…'))) return false
  const said = lines.map(l => l.trim()).reduce((s, l) => (!s ? l : s.endsWith('-') ? s + l : `${s} ${l}`), '').replace(/…$/, '').trimEnd()
  const full = text.trim().replace(/\s+/g, ' ')
  if ([...said].length < least || !full.startsWith(said)) return false
  const next = full.charAt(said.length)
  return next === '' || next === ' ' || said.endsWith('-')
}

/** What a link's stub says where no chip can name its card: how many links leave there ("+1 link", "+2 links"). */
export const stubLabel = (links: number) => `+${links} ${links === 1 ? 'link' : 'links'}`

/**
 * Where a link's chip, w x h and first placed at (x0, y0) inside a W x H map `m` px in from its edges, is drawn: there,
 * or slid along the edge it sits on (up and down a side, across the top or bottom), at most `reach` px, to the nearest
 * spot `pad` px clear of every rect in the first of `layers` it can be clear of (the first layer holds everything to
 * keep off, the next less); null when no spot within reach is clear of the last layer. So a chip stays beside the line
 * it names. A tight map tries again with m 2 and pad 1 before it gives a link only a stub. `along` sets the axis it slides
 * on where it is not the edge it was placed at (a chip turned onto the edge beside its line's, from the corner).
 */
export function chipSpot(x0: number, y0: number, w: number, h: number, W: number, H: number, layers: [number, number, number, number][][], reach = Infinity, m = 6, pad = 4, along?: 'x' | 'y'): [number, number] | null {
  const side = along ? along === 'y' : x0 <= m + 0.5 || x0 + w >= W - m - 0.5, step = 4
  const hit = (x: number, y: number, rs: [number, number, number, number][]) => rs.some(([rx, ry, rw, rh]) => x < rx + rw + pad && rx < x + w + pad && y < ry + rh + pad && ry < y + h + pad)
  const span = Math.min(reach, side ? H : W)
  for (const rs of layers) {
    for (let d = 0; d <= span; d += step) {
      for (const s of d ? [d, -d] : [0]) {
        const x = side ? x0 : x0 + s, y = side ? y0 + s : y0
        if (x < m - 1e-9 || y < m - 1e-9 || x + w > W - m + 1e-9 || y + h > H - m + 1e-9) continue
        if (!hit(x, y, rs)) return [x, y]
      }
    }
  }
  return null
}

/**
 * A link's line where it leaves the map, cut to end at its chip: `sp` (x, y pairs) runs from inside the map to the map's
 * edge, or the other way when `exitAtStart`. Walking from the inside end, the line stops at the first point nearest the
 * chip's `box` (where it first touches the chip, when it runs through it), and `to` is the chip's nearest point to that
 * stop, for a short joint between the two. Null when the line passes no nearer the chip than `reach` px: it then runs on
 * to the edge and a leader along the edge joins the chip. So a line never runs on past the chip that names it.
 */
export function trimToChip(sp: number[], exitAtStart: boolean, box: [number, number, number, number], reach: number): { pts: number[]; to: [number, number] } | null {
  const pts: [number, number][] = []
  for (let k = 0; k + 1 < sp.length; k += 2) pts.push([sp[k], sp[k + 1]])
  if (exitAtStart) pts.reverse()
  if (!pts.length) return null
  const [bx, by, bw, bh] = box
  const near = ([x, y]: [number, number]): [number, number] => [Math.min(bx + bw, Math.max(bx, x)), Math.min(by + bh, Math.max(by, y))]
  const dist = (p: [number, number]) => { const q = near(p); return Math.hypot(p[0] - q[0], p[1] - q[1]) }
  // Points along the line about a px apart, each with the segment it ends.
  const walk: { p: [number, number]; seg: number }[] = [{ p: pts[0], seg: 0 }]
  for (let s = 1; s < pts.length; s++) {
    const [ax, ay] = pts[s - 1], [cx, cy] = pts[s], n = Math.max(1, Math.ceil(Math.hypot(cx - ax, cy - ay)))
    for (let j = 1; j <= n; j++) walk.push({ p: [ax + ((cx - ax) * j) / n, ay + ((cy - ay) * j) / n], seg: s })
  }
  const least = Math.min(...walk.map(w => dist(w.p)))
  if (least > reach) return null
  const stop = walk.find(w => dist(w.p) <= least + 1e-6)!
  const kept: [number, number][] = [...pts.slice(0, stop.seg), stop.p]
  if (kept.length < 2) kept.push(stop.p)
  if (exitAtStart) kept.reverse()
  return { pts: kept.flat(), to: near(stop.p) }
}

/**
 * A link's part that leaves the map (`sp`, x, y pairs, from inside the map to its edge, or the other way when
 * `exitAtStart`) cut where its last run, the one that leaves the map, comes within `gap` px of any of `rects` (what lies
 * over the map: the map buttons, the minimap); the part unchanged where that run keeps clear, or where its inside end is
 * already that near. Its new end is where the link leaves what is drawn, and its chip names it there: so no line runs on
 * beside + − Fit, or under them, to the map's edge (1920 Sync epic dragged down 340 px; 1440: 3 px beside them).
 */
export function clearOfRects(sp: number[], exitAtStart: boolean, rects: [number, number, number, number][], gap: number): number[] {
  const pts: [number, number][] = []
  for (let k = 0; k + 1 < sp.length; k += 2) pts.push([sp[k], sp[k + 1]])
  if (exitAtStart) pts.reverse()
  const n = pts.length
  if (n < 2 || !rects.length) return sp
  const grown = rects.map(([x, y, w, h]): [number, number, number, number] => [x - gap, y - gap, w + 2 * gap, h + 2 * gap])
  const inside = ([x, y]: [number, number]) => grown.some(([rx, ry, rw, rh]) => x > rx && x < rx + rw && y > ry && y < ry + rh)
  const [ax, ay] = pts[n - 2], [bx, by] = pts[n - 1]
  if (inside([ax, ay])) return sp
  const len = Math.ceil(Math.hypot(bx - ax, by - ay))
  for (let j = 1; j <= len; j++) {
    const p: [number, number] = [ax + ((bx - ax) * j) / len, ay + ((by - ay) * j) / len]
    if (!inside(p)) continue
    // The last point outside, a px before the first inside.
    const q: [number, number] = [ax + ((bx - ax) * (j - 1)) / len, ay + ((by - ay) * (j - 1)) / len]
    const kept = [...pts.slice(0, n - 1), q]
    if (exitAtStart) kept.reverse()
    return kept.flat()
  }
  return sp
}

/**
 * Whether the parts on a W x H map of a link with both ends off it (`parts`, x, y pairs each) say nothing: shorter than
 * `least` px in all, or each running only along the map's edge, within `edge` px of it (a short stub at the left edge
 * above the minimap). Such a link names neither end and reads as a stray mark, so it is not drawn.
 */
export function strayLink(parts: number[][], W: number, H: number, edge = 16, least = 48): boolean {
  let len = 0, inner = false
  for (const sp of parts) {
    for (let k = 0; k + 3 < sp.length; k += 2) len += Math.hypot(sp[k + 2] - sp[k], sp[k + 3] - sp[k + 1])
    for (let k = 0; k + 1 < sp.length; k += 2) if (sp[k] > edge && sp[k] < W - edge && sp[k + 1] > edge && sp[k + 1] < H - edge) inner = true
    // A segment crossing the inside between two points in the edge strip (one side to the other) is inside too.
    for (let k = 0; k + 3 < sp.length; k += 2) { const mx = (sp[k] + sp[k + 2]) / 2, my = (sp[k + 1] + sp[k + 3]) / 2; if (mx > edge && mx < W - edge && my > edge && my < H - edge) inner = true }
  }
  return len < least || !inner
}

/**
 * A link's screen polyline (x, y pairs, axis-aligned) with each inner run along a W x H map's side that lies within `m` px
 * of it moved in to `m` px, where the moved run and the two it joins cross none of `blocks` (each grown by `clear`) and
 * keep their direction, and the moved run passes under none of `over` (what lies over the map: the map buttons sit in that
 * margin) that it did not pass under before. Its first and last runs (which leave cards) stay. So no line hugs the map's
 * edge beside a panel (1440's epic landing: the queue's amber line ran 9 px from the Details panel for 360 px).
 */
export function offSides(pts: number[], W: number, H: number, m: number, blocks: [number, number, number, number][], over: [number, number, number, number][] = [], clear = 6): number[] {
  const out = pts.slice(), n = out.length / 2
  const grown = blocks.map(([x, y, w, h]): [number, number, number, number] => [x - clear, y - clear, w + 2 * clear, h + 2 * clear])
  for (let j = 1; j + 2 < n; j++) {
    const ax = out[j * 2], ay = out[j * 2 + 1], bx = out[j * 2 + 2], by = out[j * 2 + 3]
    const v = ax === bx, h = ay === by
    if (v === h) continue
    // The axis the run lies across, its position on it, and the map's size on it.
    const c = v ? 0 : 1, at = v ? ax : ay, size = v ? W : H, lo = Math.min(v ? ay : ax, v ? by : bx), hi = Math.max(v ? ay : ax, v ? by : bx)
    if (hi < 0 || lo > (v ? H : W)) continue
    const to = at >= 0 && at < m ? m : at <= size && at > size - m ? size - m : null
    if (to == null) continue
    const before = out[(j - 1) * 2 + c], after = out[(j + 2) * 2 + c]
    if (Math.sign(to - before) !== Math.sign(at - before) || Math.sign(to - after) !== Math.sign(at - after)) continue
    // The moved run, and what the runs it joins gain or lose at its ends.
    const run = v ? [to, ay, to, by] : [ax, to, bx, to], ends = v ? [[at, ay, to, ay], [at, by, to, by]] : [[ax, at, ax, to], [bx, at, bx, to]]
    if ([run, ...ends].some(p => pathCrosses(p, grown))) continue
    if (over.some(o => pathCrosses(run, [o]) && !pathCrosses([ax, ay, bx, by], [o]))) continue
    out[j * 2 + c] = to; out[j * 2 + 2 + c] = to
  }
  return out
}

/**
 * Whether a link leaving a W x H map at (x, y) leaves by its left or right side rather than its top or foot: the edge
 * nearest the point (a narrow map cuts its lines 6 px in, so an exit is not on the edge itself).
 */
export const onSide = (x: number, y: number, W: number, H: number) => Math.min(x, W - x) <= Math.min(y, H - y)

/**
 * The leader joining a link's exit from a W x H map, (x, y) on its edge, to its chip `box`, as a polyline along the map's
 * edge `e` px in: along the exit's edge to the chip, or, for a chip turned onto the edge beside it (`turned`), along the
 * exit's edge to the corner they share, round it and along the chip's edge to the chip. So a chip in the bottom gutter
 * still reads as its line's, never as another's.
 */
export function leaderPath([x, y]: [number, number], [bx, by, bw, bh]: [number, number, number, number], W: number, H: number, turned: boolean, e = 3): number[] {
  const near = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
  if (onSide(x, y, W, H)) {
    const l = x < W / 2, ex = l ? e : W - e
    if (!turned) { const ny = near(y, by, by + bh); return [x, y, ex, y, ex, ny, l ? bx : bx + bw, ny] }
    const top = by + bh / 2 < H / 2, cy = top ? e : H - e, nx = near(ex, bx, bx + bw)
    return [x, y, ex, y, ex, cy, nx, cy, nx, top ? by : by + bh]
  }
  const t = y < H / 2, ey = t ? e : H - e
  if (!turned) { const nx = near(x, bx, bx + bw); return [x, y, x, ey, nx, ey, nx, t ? by : by + bh] }
  const left = bx + bw / 2 < W / 2, cx = left ? e : W - e, ny = near(ey, by, by + bh)
  return [x, y, x, ey, cx, ey, cx, ny, left ? bx : bx + bw, ny]
}

/**
 * Whether a polyline of axis-aligned or slanted segments (x, y pairs) crosses any of `rects` (x, y, w, h): a leader run
 * along the map's edge past Fit's corner, or under it.
 */
export function pathCrosses(pts: number[], rects: [number, number, number, number][]): boolean {
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const [x0, y0, x1, y1] = [pts[k], pts[k + 1], pts[k + 2], pts[k + 3]]
    for (const [rx, ry, rw, rh] of rects) {
      // Liang-Barsky: the part of the segment inside the rect, if any.
      let t0 = 0, t1 = 1
      const dx = x1 - x0, dy = y1 - y0
      const clip = (p: number, q: number) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r } return true }
      if (clip(-dx, x0 - rx) && clip(dx, rx + rw - x0) && clip(-dy, y0 - ry) && clip(dy, ry + rh - y0) && t0 <= t1) return true
    }
  }
  return false
}

/** How far, in CSS px, a docked chip may sit from its source card at most: further, it reads as another card's. */
export const DOCK_GAP = 20

/** How far past a rounded corner's tangent, in CSS px, a docked chip's tick meets a flat edge where the edge has room. */
export const TICK_INSET = 6

/**
 * Where a link's w x h chip docks beside its source `card` (x, y, w, h) on a W x H map, and the tick joining the two: the
 * spot `m` px or more inside the map, clear of every rect in `blocks` (each already grown by what it keeps clear: the
 * cards, the source among them, by a few px, the selected card by its ring), within `gap` px of the card (DOCK_GAP on a
 * narrow map) and beside one of its sides, nearest `from`, where the link's line leaves the card. Along that side it lines
 * up with the card: its edge on the card's (left or top first), else anywhere within the card's span, and a chip wider
 * than the card spans it, centred first (1440: "blocks: Merge edits…" hung 62 px past the queue's left edge, toward the
 * epic's border). Only where no such spot is free does it hang past the card, sharing 24 px of the side or all of the
 * chip. Each side is tried at every 4 px from the card and where the chip just clears a block or the map's margin (200%:
 * 8 px off the ring fits 2 px nearer the card than the next 4 px step). The tick runs straight from that side to the chip
 * nearest `from`, meeting both on their flat edges a few px past the card's corner radius and the pill's (`radii`, [card,
 * pill]) where they have room, else just past them; never on a curve (390: a tick 6 px in met the pill's round cap and the
 * card's rounded corner beside its border). Null when no spot is that near: the card then says "+1 link" itself.
 */
export function dockSpot([cx, cy, cw, ch]: [number, number, number, number], from: [number, number], w: number, h: number, W: number, H: number, blocks: [number, number, number, number][], m: number, [cr, pr]: [number, number], gap: number): { at: [number, number]; tick: number[] } | null {
  const step = 4, share = Math.min(24, w, h), spots: { x: number; y: number; d: number }[] = []
  const toFrom = (x: number, y: number) => Math.hypot(Math.max(0, x - from[0], from[0] - (x + w)), Math.max(0, y - from[1], from[1] - (y + h)))
  // Where along a side of length `len` starting at `at` a chip `size` long goes, `f` the line's exit along it: in line with
  // the card (rank 0 its start, 1 its end, 2 centred on the exit, 3 anywhere between), else hanging past it (rank 9).
  const along = (at: number, len: number, size: number, f: number) => {
    const lo = Math.min(at, at + len - size), hi = Math.max(at, at + len - size), out: [number, number][] = []
    if (size <= len) out.push([at, 0], [at + len - size, 1], [Math.min(hi, Math.max(lo, f - size / 2)), 2])
    else out.push([at + len / 2 - size / 2, 0])
    for (let v = lo; v <= hi + 1e-9; v += step) out.push([v, 3])
    for (let v = at - size + share; v <= at + len - share + 1e-9; v += step) if (v < lo - 1e-9 || v > hi + 1e-9) out.push([v, 9])
    return out
  }
  // How far from the card each side is tried: every 4 px, where the chip just clears a block, and at the map's margin.
  const gaps = (edges: number[]) => [...new Set([...Array.from({ length: Math.floor(gap / step) }, (_, k) => (k + 1) * step), ...edges])].filter(g => g >= step - 1e-9 && g <= gap + 1e-9)
  const above = gaps([cy - h - m, ...blocks.map(b => cy - b[1])]), below = gaps([H - m - h - cy - ch, ...blocks.map(b => b[1] + b[3] - cy - ch)])
  const left = gaps([cx - w - m, ...blocks.map(b => cx - b[0])]), right = gaps([W - m - w - cx - cw, ...blocks.map(b => b[0] + b[2] - cx - cw)])
  const rank = (r: number) => (r === 9 ? 1000 : r * 1e-4)
  const xs = along(cx, cw, w, from[0]), ys = along(cy, ch, h, from[1])
  for (const g of above) for (const [x, r] of xs) spots.push({ x, y: cy - g - h, d: toFrom(x, cy - g - h) + g / 100 + rank(r) })
  for (const g of below) for (const [x, r] of xs) spots.push({ x, y: cy + ch + g, d: toFrom(x, cy + ch + g) + g / 100 + rank(r) })
  for (const g of left) for (const [y, r] of ys) spots.push({ x: cx - g - w, y, d: toFrom(cx - g - w, y) + g / 100 + rank(r) })
  for (const g of right) for (const [y, r] of ys) spots.push({ x: cx + cw + g, y, d: toFrom(cx + cw + g, y) + g / 100 + rank(r) })
  spots.sort((a, b) => a.d - b.d)
  for (const { x, y } of spots) {
    if (x < m - 1e-9 || y < m - 1e-9 || x + w > W - m + 1e-9 || y + h > H - m + 1e-9) continue
    const sx = Math.min(x + w, cx + cw) - Math.max(x, cx), sy = Math.min(y + h, cy + ch) - Math.max(y, cy)
    if (sx < share - 1e-9 && sy < share - 1e-9) continue
    if (blocks.some(([bx, by, bw, bh]) => x < bx + bw && bx < x + w && y < by + bh && by < y + h)) continue
    const near = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
    // Where the two flat edges face each other along the tick's axis: lo..hi, or no tick fits there.
    const over = sx >= share - 1e-9 && (y + h <= cy || y >= cy + ch)
    // A few px into the flat span where it has room (a tick on the corner's tangent reads as perched on the curve), else just past it.
    const span = (inset: number): [number, number] => over
      ? [Math.max(x + Math.max(pr, 6) + inset, cx + Math.max(cr, 6) + inset), Math.min(x + w - Math.max(pr, 6) - inset, cx + cw - Math.max(cr, 6) - inset)]
      : [Math.max(y + pr, cy + Math.max(cr, 4) + inset), Math.min(y + h - pr, cy + ch - Math.max(cr, 4) - inset)]
    const roomy = span(TICK_INSET), [lo, hi] = roomy[0] <= roomy[1] + 1e-9 ? roomy : span(0)
    if (lo > hi + 1e-9) continue
    let tick: number[]
    if (over) {
      const tx = near(from[0], lo, hi)
      tick = y + h <= cy ? [tx, cy, tx, y + h] : [tx, cy + ch, tx, y]
    } else {
      const ty = near(from[1], lo, Math.max(lo, hi))
      tick = x + w <= cx ? [cx, ty, x + w, ty] : [cx + cw, ty, x, ty]
    }
    return { at: [x, y], tick }
  }
  return null
}
