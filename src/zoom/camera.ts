// Copied from zoom-in-architecture (spike, MIT): the camera, wheel zoom anchored under the cursor, inertia and van Wijk-Nuij flights. Changed: flyTo returns where it lands.
/**
 * Camera in float64: (x, y) is the world point at the screen centre, z is screen px per world
 * unit. All drawing happens in screen space from these, so deep zoom never hits float32 limits.
 */
export class Camera {
  x = 0
  y = 0
  z = 1
  w = 1
  h = 1
  /** How fast the view is changing, for motion effects: zoom in log units/s, pan in screen px/s. */
  zoomRate = 0
  panSpeed = 0
  /** Screen point the current zoom is anchored on, for effects that radiate from it. */
  focusX = 0
  focusY = 0

  private targetLogZ = 0
  private anchor: { sx: number; sy: number; wx: number; wy: number } | null = null
  private vx = 0
  private vy = 0
  private fly: Flight | null = null
  /**
   * The longest a flight takes. Long enough to see where you went, short enough not to wait on;
   * 0 (reduced motion) cuts straight to the destination.
   */
  maxFlightMs = 700
  /**
   * Called when the camera is moved other than inside `steer`: the reader's wheel, drag, keys,
   * minimap, or a flight they asked for that the page does not keep aimed. The page steers the
   * camera to what the reader asked to see inside `steer`; any other move makes the camera theirs.
   */
  onHand: (() => void) | null = null
  /**
   * The map's cards (world rects: the portfolio's products), which a drag, a fling or a zoom never throws off the stage:
   * past the edge that keeps KEEP of them in view a drag meets resistance and a fling dies, and once let go the view
   * eases back to the edge (past). Empty: no bounds.
   */
  bounds: readonly (readonly [number, number, number, number])[] = []
  /** The part of the stage nothing is laid over (screen rect: the dock, the minimap aside), that the bounds keep cards in; null the whole stage. */
  clear: readonly [number, number, number, number] | null = null
  /**
   * The view was moved by the reader (a drag, a fling, the wheel) since the page last put it somewhere: only then do the
   * bounds take it back. A landing, a link or a refit is never pulled (a turned phone's column was moved 57 px up).
   */
  private loose = false
  /** A finger or the mouse is down on the map: the view is not eased back to its bounds under it. */
  held = false
  private steering = 0
  /** Runs `fn` as the page steering the camera, not the reader moving it: no `onHand`. */
  steer<T>(fn: () => T): T {
    this.steering++
    try { return fn() } finally { this.steering-- }
  }
  private hand() { if (!this.steering) this.onHand?.() }

  /** A new window size keeps what was in view in view: the zoom scales with the window. */
  resize(w: number, h: number) {
    if (this.w > 0 && this.h > 0 && !this.fly) {
      const k = Math.min(w / this.w, h / this.h)
      this.z *= k
      this.targetLogZ += Math.log(k)
    }
    this.w = w; this.h = h; this.focusX = w / 2; this.focusY = h / 2
  }

  /**
   * The stage moved by (dx, dy) on the page and is now w x h, in the middle of a gesture (a row appearing above the
   * map): the world stays pinned to the page, at the same zoom, so what is under a finger or the pointer stays under
   * it and a wheel's anchor stays on the same world point. Unlike resize, nothing is fitted or scaled.
   */
  pin(dx: number, dy: number, w: number, h: number) {
    this.x += (dx + (w - this.w) / 2) / this.z
    this.y += (dy + (h - this.h) / 2) / this.z
    if (this.anchor) { this.anchor.sx -= dx; this.anchor.sy -= dy }
    this.focusX -= dx; this.focusY -= dy
    this.w = w; this.h = h
  }

  /** A wheel zoom is easing toward its target, anchored on a screen point. */
  get zooming() { return this.anchor != null }

  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.z + this.w / 2, (wy - this.y) * this.z + this.h / 2]
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [this.x + (sx - this.w / 2) / this.z, this.y + (sy - this.h / 2) / this.z]
  }

  get flying() { return this.fly != null }
  /** The flight under way, as an identity only (each flight is a new object); null at rest. */
  get flight(): object | null { return this.fly }

  /** The zoom a wheel zoom is easing toward (the zoom itself when at rest). */
  get targetZ() { return Math.exp(this.targetLogZ) }

  /** Nothing in motion or about to move: no flight, no zoom easing toward a wheel's target, no glide. */
  get settled() { return !this.fly && Math.abs(this.targetLogZ - Math.log(this.z)) < 1e-4 && Math.abs(this.vx) + Math.abs(this.vy) <= 0.02 && (this.held || !this.loose || !this.past().some(o => Math.abs(o) > 0.5)) }

  /**
   * How far the view is past its bounds on each axis, in screen px, signed as the view's centre is past them (0 inside):
   * on each axis the clear part of the stage (`clear`) keeps at least KEEP_PX, or KEEP_SHARE of it, of the cards in its
   * rows or columns (all of them where they are smaller), so a card is always in view (two flicks on a phone's portfolio
   * left none; at 1920 the strip kept lay under the dock).
   */
  past(x = this.x, y = this.y): [number, number] {
    const b = this.bounds, z = this.z
    if (!b.length) return [0, 0]
    const [sx, sy, sw, sh] = this.clear ?? [0, 0, this.w, this.h]
    // The world interval the clear part shows on an axis, for a view centred at c: [c + lo, c + hi].
    const span = (a: number, size: number, full: number): [number, number] => [(a - full / 2) / z, (a + size - full / 2) / z]
    const axis = (c: number, [s0, s1]: [number, number], k: 0 | 1, other: number, [o0, o1]: [number, number]) => {
      // The cards beside the view on the other axis (its rows when moving across), else all of them: a ragged last row is
      // kept in view by its own end, not by the longest row's.
      const near = b.filter(r => r[1 - k] < other + o1 && r[1 - k] + r[3 - k] > other + o0), set = near.length ? near : b
      const lo = Math.min(...set.map(r => r[k])), hi = Math.max(...set.map(r => r[k] + r[k + 2]))
      const need = Math.min((hi - lo) * z, Math.max(KEEP_PX, (s1 - s0) * z * KEEP_SHARE)) / z
      const min = lo + need - s1, max = hi - need - s0
      return c < min ? (c - min) * z : c > max ? (c - max) * z : 0
    }
    const ax = span(sx, sw, this.w), ay = span(sy, sh, this.h)
    return [axis(x, ax, 0, y, ay), axis(y, ay, 1, x, ax)]
  }

  /** Duration of the flight in progress, in ms (0 when not flying). */
  get flightMs() { return this.fly?.dur ?? 0 }

  set(x: number, y: number, z: number) {
    this.hand()
    this.place(x, y, z)
  }

  private place(x: number, y: number, z: number) {
    this.x = x; this.y = y; this.z = z
    this.targetLogZ = Math.log(z)
    this.anchor = null; this.fly = null; this.vx = this.vy = 0; this.loose = false
  }

  /**
   * Wheel zoom: keeps the world point under the cursor fixed while the zoom eases in. Zooming in
   * stops at `maxZ` (what is under the cursor has nothing further to show); a lower ceiling than
   * the current target never pulls the camera back.
   */
  zoomAt(sx: number, sy: number, factor: number, maxZ = Infinity, minZ = 0) {
    // No zoom (a sideways scroll) is no move: it neither stops a flight nor takes the camera.
    if (factor === 1) return
    this.loose = true
    this.hand()
    // A zoom during a flight (a second notch while the first one's step flies) goes on from where the flight is, not
    // from the zoom it set out from.
    if (this.fly) this.targetLogZ = Math.log(this.z)
    this.fly = null
    this.vx = this.vy = 0
    if (!this.anchor || this.anchor.sx !== sx || this.anchor.sy !== sy) {
      const [wx, wy] = this.toWorld(sx, sy)
      this.anchor = { sx, sy, wx, wy }
    }
    this.focusX = sx; this.focusY = sy
    const next = this.targetLogZ + Math.log(factor)
    // Past a limit the wheel stops, and never pulls back what a flight already reached.
    this.targetLogZ = factor > 1 ? Math.min(next, Math.max(Math.log(maxZ), this.targetLogZ)) : Math.max(next, Math.min(Math.log(minZ), this.targetLogZ))
    // With no time to move (reduced motion), the zoom is set at once, the point under the cursor kept: no easing in.
    if (this.maxFlightMs <= 0) {
      const a = this.anchor
      this.z = Math.exp(this.targetLogZ)
      this.x = a.wx - (a.sx - this.w / 2) / this.z
      this.y = a.wy - (a.sy - this.h / 2) / this.z
      this.anchor = null
    }
  }

  /**
   * The world was laid out again under the camera: a card that stood at (ax, ay) now stands at
   * (bx, by), k times its old size. The view, a wheel zoom easing in and a flight under way all
   * move with it, so nothing in motion is stopped or sent to the old place.
   */
  remap(ax: number, ay: number, bx: number, by: number, k: number) {
    const mx = (x: number) => bx + (x - ax) * k, my = (y: number) => by + (y - ay) * k
    this.x = mx(this.x); this.y = my(this.y); this.z /= k
    this.targetLogZ -= Math.log(k)
    if (this.anchor) { this.anchor.wx = mx(this.anchor.wx); this.anchor.wy = my(this.anchor.wy) }
    const f = this.fly
    if (f) {
      const at = f.at, m = (p: View): View => [mx(p[0]), my(p[1]), p[2] * k]
      // The bend is in world units across, scaled as the world was; along the zoom it is a ratio, unchanged.
      const [ax, bx, ay, by, aw, bw] = f.bend
      this.fly = { ...f, at: s => m(at(s)), end: m(f.end), to: m(f.to), bend: [ax * k, bx * k, ay * k, by * k, aw, bw] }
    }
  }

  /**
   * Sends a flight under way to a new end, centre (x, y) at zoom z, on its own clock: from where
   * it is now, the path bends toward the new end over the time left, so a target that moves (a
   * resize, a layout moving into place) is met when the flight was due to land, with no jump,
   * restart or stall. False when not flying.
   */
  aim(x: number, y: number, z: number) {
    const f = this.fly
    if (!f) return false
    const to: View = [x, y, this.w / z]
    // The change of end, added in proportion to the progress made from here on: nothing now, all of it at the end.
    const d = [to[0] - f.to[0], to[1] - f.to[1], Math.log(to[2] / f.to[2])], left = 1 - f.e
    for (let k = 0; k < 3; k++) {
      if (left < 1e-6) { f.bend[k * 2 + 1] += d[k]; continue }
      f.bend[k * 2] += d[k] / left
      f.bend[k * 2 + 1] -= (d[k] * f.e) / left
    }
    f.to = to
    return true
  }

  /** Where a flight under way ends: its centre in world units and its zoom, or null. */
  get destination(): [number, number, number] | null {
    if (!this.fly) return null
    const [cx, cy, vw] = this.fly.to
    return [cx, cy, this.w / vw]
  }

  /** Pans by screen pixels. A zoom in progress keeps going, still anchored on the same screen point. */
  panBy(dx: number, dy: number) {
    this.hand()
    this.fly = null
    // Past the bounds, a drag further out moves the view less the further past it is: a rubber band, eased back on release.
    this.loose = true
    const [ox, oy] = this.past(), give = (d: number, o: number) => (d * o < 0 ? d / (1 + Math.abs(o) / RUBBER_PX) ** 2 : d)
    dx = give(dx, ox); dy = give(dy, oy)
    this.x -= dx / this.z
    this.y -= dy / this.z
    if (this.anchor) { this.anchor.wx -= dx / this.z; this.anchor.wy -= dy / this.z }
  }

  release(vx: number, vy: number) { if (vx || vy) { this.hand(); this.loose = true } this.vx = vx; this.vy = vy }

  /**
   * Fits a world rect along the van Wijk–Nuij optimal path: far jumps pull back, glide and dive
   * in; near ones are a plain zoom. Duration follows the path length. Returns where it lands (centre
   * and zoom), the same whether it flies or, with no time to fly (reduced motion), is placed there at once.
   */
  flyTo(x: number, y: number, w: number, h: number, now: number, fill = 0.85, dur?: number): [number, number, number] {
    const z1 = Math.min((this.w * fill) / w, (this.h * fill) / h)
    this.hand()
    this.anchor = null
    this.vx = this.vy = 0
    const f = flight(this.x, this.y, this.w / this.z, x + w / 2, y + h / 2, this.w / z1)
    this.loose = false
    const ms = Math.min(this.maxFlightMs, dur ?? Math.max(350, 300 + f.S * 120))
    const end = f.at(f.S)
    const lands: [number, number, number] = [end[0], end[1], this.w / end[2]]
    if (ms <= 0) { this.place(...lands); return lands }
    this.fly = { ...f, t0: now, dur: ms, end, to: end, e: 0, bend: [0, 0, 0, 0, 0, 0] }
    return lands
  }

  /** Ends a flight or a glide where it is now. */
  stop() {
    if (this.fly) { this.hand(); this.fly = null; this.targetLogZ = Math.log(this.z) }
    this.vx = this.vy = 0
  }

  /** Advances easing; returns true while the camera is still moving. */
  step(now: number, dt: number): boolean {
    const x0 = this.x, y0 = this.y, lz0 = Math.log(this.z)
    const moving = this.advance(now, dt)
    const s = Math.max(dt, 1) / 1000
    this.zoomRate = (Math.log(this.z) - lz0) / s
    this.panSpeed = Math.hypot(this.x - x0, this.y - y0) * this.z / s
    return moving
  }

  private advance(now: number, dt: number): boolean {
    if (this.fly) {
      const f = this.fly
      const u = Math.min(1, (now - f.t0) / f.dur)
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
      f.e = e
      // The path as planned, bent toward where the flight was sent since (aim), all of the way by its end.
      const [px, py, pw] = f.at(e * f.S), [ax, bx, ay, by, aw, bw] = f.bend
      this.x = px + ax * e + bx; this.y = py + ay * e + by; this.z = this.w / (pw * Math.exp(aw * e + bw))
      this.focusX = this.w / 2; this.focusY = this.h / 2
      if (u >= 1) { this.fly = null; this.targetLogZ = Math.log(this.z) }
      return true
    }
    let moving = false
    const logZ = Math.log(this.z)
    const d = this.targetLogZ - logZ
    if (Math.abs(d) > 1e-4) {
      this.z = Math.exp(logZ + d * (1 - Math.exp(-dt / 70)))
      moving = true
    } else if (d !== 0) {
      this.z = Math.exp(this.targetLogZ)
    }
    if (this.anchor) {
      const a = this.anchor
      this.x = a.wx - (a.sx - this.w / 2) / this.z
      this.y = a.wy - (a.sy - this.h / 2) / this.z
      if (!moving) this.anchor = null
    }
    if (Math.abs(this.vx) + Math.abs(this.vy) > 0.02) {
      this.x -= (this.vx * dt) / this.z
      this.y -= (this.vy * dt) / this.z
      // A fling past the bounds dies fast there, as a rubber band stops it; the ease back below then takes the view in.
      const [ox, oy] = this.past(), decay = Math.exp(-dt / 180), stop = Math.exp(-dt / 25)
      this.vx *= this.vx * ox < 0 ? stop : decay; this.vy *= this.vy * oy < 0 ? stop : decay
      moving = true
    } else {
      this.vx = this.vy = 0
    }
    // Let go past the bounds (a drag, a fling, a pinch or a zoom about a far point ended there): the view eases back to them.
    if (this.loose && !this.held && !this.anchor) {
      const [ox, oy] = this.past(), k = 1 - Math.exp(-dt / 90)
      if (Math.abs(ox) > 0.5 || Math.abs(oy) > 0.5) {
        this.x -= (Math.abs(ox) > 0.5 ? ox : 0) * k / this.z
        this.y -= (Math.abs(oy) > 0.5 ? oy : 0) * k / this.z
        moving = true
      }
    }
    return moving
  }
}

interface Flight {
  t0: number
  dur: number
  /** Path length in the zoom-pan metric. */
  S: number
  /** Centre x, y and view width in world units at path position s in [0, S]. */
  at: (s: number) => View
  /** Where the planned path ends, and where the flight lands: that end, or where `aim` sent it since. */
  end: View
  to: View
  /** The eased progress reached, 0 to 1. */
  e: number
  /**
   * How far the flight is bent off its planned path, as a + b·e for x, y and the log of the view
   * width ([ax, bx, ay, by, aw, bw]): 0 until aimed elsewhere, then reaching `to` − `end` at e = 1.
   */
  bend: [number, number, number, number, number, number]
}

/** A view as its centre x, y and its width, in world units. */
type View = [number, number, number]

/** A card a swipe on a phone can rest on, as a carousel's page: its card, its landing's centre x and zoom, and its world top and foot. */
export interface Page { i: number; x: number; z: number; top: number; foot: number }

/**
 * A swipe past this share of the clear width, or let go faster than SWIPE_FAST px/ms across, goes on to the next page; a
 * scroll past SCROLL_SHARE of the clear height beyond where its page rests (a page taller than the map: its foot past
 * mid-map) goes on to the next row.
 */
export const SWIPE_SHARE = 0.25, SWIPE_FAST = 0.3, SCROLL_SHARE = 0.5

/**
 * A drag a finger made over a phone's pages: the page it began on (`from`) and the view's centre x then (`fromX`,
 * world); the view's centre y at which `from` rests from where the view is now (`restY`, world: its landing's, or where
 * a page taller than the map was scrolled to); how fast it was let go across (`vx`, screen px/ms, positive as the finger
 * moved right); and whether it went more across than down (`sideways`).
 */
export interface Swipe { from: Page; fromX: number; restY: number; vx: number; sideways: boolean }

/**
 * The page a drag on a phone rests on, as a carousel does (390, a 30% swipe rested with This week cut 105 px off the
 * left and This month cut on the right). Every choice starts from the page the drag began on, never from where the
 * view's centre is: a page shorter than half the map has the next row under the centre (390, a 40 px nudge on Q3 2027,
 * 308 px tall, rested on Q3 2028 under it; 59 of 150 small drags from a column's landing changed the column).
 * Sideways, past SWIPE_SHARE of the clear width `w` (screen px) from where it began, or let go faster than SWIPE_FAST
 * across, it goes to the next page that way in that page's row; short of that, or with none that way, back to it.
 * Down or up, it stays on its page until scrolled past where that page rests by SCROLL_SHARE of the clear height `h`;
 * then it goes to the row that way nearest the view's centre (x, y world, zoom z), on the page in it nearest the one it
 * left. A map one page wide (320: the columns one under another; a phone's portfolio) springs back across.
 */
export function swipePage(pages: readonly Page[], s: Swipe, x: number, y: number, z: number, w: number, h: number): Page {
  const eps = 1 / z, from = s.from
  const rows: Page[][] = []
  for (const p of [...pages].sort((a, b) => a.top - b.top)) {
    const r = rows.find(r => Math.abs(r[0].top - p.top) <= eps)
    if (r) r.push(p)
    else rows.push([p])
  }
  for (const r of rows) r.sort((a, b) => a.x - b.x)
  const k = rows.findIndex(r => r.some(p => p.i === from.i)), row = k < 0 ? [from] : rows[k]
  if (s.sideways) {
    const moved = (x - s.fromX) * z
    const dir = Math.abs(s.vx) > SWIPE_FAST ? -Math.sign(s.vx) : Math.abs(moved) > SWIPE_SHARE * w ? Math.sign(moved) : 0
    if (!dir) return from
    // On from the page it began on, and from wherever the view has got to past that (a swipe over a whole page and more).
    if (dir > 0) return row.find(p => p.x > from.x + eps && p.x >= x - eps) ?? row.at(-1)!
    return [...row].reverse().find(p => p.x < from.x - eps && p.x <= x + eps) ?? row[0]
  }
  const over = (y - s.restY) * z
  const ahead = k < 0 || Math.abs(over) <= SCROLL_SHARE * h ? [] : over > 0 ? rows.slice(k + 1) : rows.slice(0, k).reverse()
  if (!ahead.length) return from
  const off = (r: Page[]) => Math.max(0, r[0].top - y, y - Math.max(...r.map(p => p.foot)))
  const to = ahead.reduce((b, r) => (off(r) < off(b) - eps ? r : b))
  return to.reduce((b, p) => (Math.abs(p.x - from.x) < Math.abs(b.x - from.x) ? p : b))
}

type Box = readonly [number, number, number, number]

/**
 * Where a desktop drag rests with no card seen whole, the least pan (screen px, to add to every position) that brings one
 * so; null where one already is, or with none. A card (`cards`: closed epics and items, an open one by its band, x y w h
 * on screen) is seen whole in a clear area (`areas`, clear of the minimap and the map buttons) where it lies inside it,
 * or covers it on each axis it is larger than it. So a rest never names nothing but cut cards and a header under the
 * minimap (1440 Q3 2027 at z 20: two folded epics cut off the left edge over a bare gutter, 6% of the stage).
 */
export function wholeCardPan(cards: readonly Box[], areas: readonly Box[]): [number, number] | null {
  const axis = (a: number, size: number, from: number, span: number) =>
    size >= span ? (a > from ? from - a : a + size < from + span ? from + span - a - size : 0) : a < from ? from - a : a + size > from + span ? from + span - a - size : 0
  let best: [number, number] | null = null
  for (const [x, y, w, h] of cards) {
    for (const [ax, ay, aw, ah] of areas) {
      const pan: [number, number] = [axis(x, w, ax, aw), axis(y, h, ay, ah)]
      if (Math.hypot(...pan) < 0.5) return null
      if (!best || Math.hypot(...pan) < Math.hypot(...best)) best = pan
    }
  }
  return best
}

const RHO = 1.42
/** The least of the map's cards a pan leaves on the stage on each axis: 120 px, or a quarter of the stage where that is more. */
const KEEP_PX = 120, KEEP_SHARE = 0.25
/** How stiff the rubber band past the bounds is: a drag this far past them moves the view a quarter as far. */
const RUBBER_PX = 80

/**
 * van Wijk & Nuij, "Smooth and efficient zooming and panning" (2003): the path from view
 * (c0, w0) to (c1, w1) that is shortest when zooming out costs as much as panning.
 */
export function flight(x0: number, y0: number, w0: number, x1: number, y1: number, w1: number): Pick<Flight, 'S' | 'at'> {
  const dx = x1 - x0, dy = y1 - y0
  const u1 = Math.hypot(dx, dy)
  const r2 = RHO * RHO
  if (u1 < 1e-9 * Math.max(w0, w1)) {
    const k = w1 < w0 ? -1 : 1
    const S = Math.abs(Math.log(w1 / w0)) / RHO
    return { S, at: s => [x0 + dx * (S ? s / S : 1), y0 + dy * (S ? s / S : 1), w0 * Math.exp(k * RHO * s)] }
  }
  // A move at the same zoom within two views' widths is a straight pan: it never bows out and back in (320, the ease that
  // filled the map after a flick went z 1.25 to 1.14 and back, and the place was found afresh on the way: an item).
  if (Math.abs(Math.log(w1 / w0)) < 1e-6 && u1 <= 2 * w0) {
    const S = u1 / w0
    return { S, at: s => [x0 + (dx * s) / S, y0 + (dy * s) / S, w1] }
  }
  const b = (i: 0 | 1) => {
    const wi = i ? w1 : w0
    return (w1 * w1 - w0 * w0 + (i ? -1 : 1) * r2 * r2 * u1 * u1) / (2 * wi * r2 * u1)
  }
  const r = (i: 0 | 1) => { const bi = b(i); return Math.log(Math.sqrt(bi * bi + 1) - bi) }
  const r0 = r(0), r1 = r(1)
  const S = (r1 - r0) / RHO
  const c0 = Math.cosh(r0), s0 = Math.sinh(r0)
  return {
    S,
    at: s => {
      const u = (w0 / r2) * (c0 * Math.tanh(RHO * s + r0) - s0)
      return [x0 + (dx * u) / u1, y0 + (dy * u) / u1, (w0 * c0) / Math.cosh(RHO * s + r0)]
    },
  }
}
