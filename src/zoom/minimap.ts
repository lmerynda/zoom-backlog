// Adapted from zoom-in-architecture's spike/src/minimap.ts (MIT): the top levels and the viewport; click to jump, drag to steer. Changed: the Tree type, the levels drawn are product and horizon, and a click goes to the place it is on.
import { COLORS, see } from '../palette.ts'
import type { Camera } from './camera.ts'
import type { World } from './layout.ts'
import type { Tree } from './tree.ts'

/**
 * The card a click on the minimap at world point (wx, wy) names: the column it is on (a product's This week, a quarter),
 * else the product, else -1 (the black between products names nothing). These are the levels the minimap draws.
 */
export function minimapPlace(tree: Pick<Tree, 'children' | 'nodes'>, rect: ArrayLike<number>, wx: number, wy: number): number {
  const on = (i: number) => wx >= rect[i * 4] && wy >= rect[i * 4 + 1] && wx <= rect[i * 4] + rect[i * 4 + 2] && wy <= rect[i * 4 + 1] + rect[i * 4 + 3]
  const product = tree.children[0].find(on)
  if (product == null) return -1
  return tree.children[product].find(c => !!tree.nodes[c].cell && on(c)) ?? product
}

/**
 * The place a drag on the minimap let go at world point (wx, wy) lands on, as a click there does: minimapPlace; over the
 * black between products (or off the map), the place of the nearest product at its point nearest the release (1440,
 * from the queue at z 46 a drag let go over the black rested on Ledgerly in 20 steps and on Harbor's Done in 3).
 */
export function minimapDrop(tree: Pick<Tree, 'children' | 'nodes'>, rect: ArrayLike<number>, wx: number, wy: number): number {
  const at = minimapPlace(tree, rect, wx, wy)
  if (at >= 0) return at
  const near = (i: number): [number, number] => [Math.min(Math.max(wx, rect[i * 4]), rect[i * 4] + rect[i * 4 + 2]), Math.min(Math.max(wy, rect[i * 4 + 1]), rect[i * 4 + 1] + rect[i * 4 + 3])]
  const gap = (i: number) => { const [x, y] = near(i); return Math.hypot(x - wx, y - wy) }
  const p = tree.children[0].reduce((b, i) => (b < 0 || gap(i) < gap(b) ? i : b), -1)
  return p < 0 ? -1 : minimapPlace(tree, rect, ...near(p))
}

/** A press that moves this far or less (CSS px) is a click, which names a place; further is a drag, which steers the view. */
const CLICK_PX = 4

/** Strategy-game minimap: the top two levels and the viewport; click to go to a place, drag to steer. */
export class Minimap {
  /** A click: the world point under it. */
  onPick: (wx: number, wy: number) => void = () => {}
  /** A drag begins, before the view moves. */
  onGrab: () => void = () => {}
  /** Dragging on the minimap moves the camera continuously, like an RTS. */
  onDrag: (wx: number, wy: number) => void = () => {}
  /** A drag is let go. */
  onDrop: () => void = () => {}
  /** A product's accent (0xRRGGBB), set by the page: the minimap marks each product with it, as the map marks its symbol. */
  accent: (i: number) => number | null = () => null
  private scale = 1
  private ox = 0
  private oy = 0

  private canvas: HTMLCanvasElement
  tree: Tree
  world: World

  constructor(canvas: HTMLCanvasElement, tree: Tree, world: World) {
    this.canvas = canvas; this.tree = tree; this.world = world
    const toWorld = (e: PointerEvent): [number, number] => [(e.offsetX - this.ox) / this.scale, (e.offsetY - this.oy) / this.scale]
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      const x0 = e.offsetX, y0 = e.offsetY
      let dragging = false
      const move = (m: PointerEvent) => {
        if (!dragging && Math.hypot(m.offsetX - x0, m.offsetY - y0) <= CLICK_PX) return
        if (!dragging) { dragging = true; this.onGrab() }
        this.onDrag(...toWorld(m))
      }
      const end = (u: PointerEvent) => {
        canvas.removeEventListener('pointermove', move)
        canvas.removeEventListener('pointerup', end)
        canvas.removeEventListener('pointercancel', end)
        if (dragging) this.onDrop()
        else if (u.type === 'pointerup') this.onPick(...toWorld(u))
      }
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('pointerup', end)
      canvas.addEventListener('pointercancel', end)
    })
  }

  draw(cam: Camera) {
    const c = this.canvas, dpr = devicePixelRatio
    const W = c.clientWidth, H = c.clientHeight
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr }
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, H)
    const r = this.world.rect
    this.scale = Math.min((W - 12) / r[2], (H - 12) / r[3])
    this.ox = (W - r[2] * this.scale) / 2
    this.oy = (H - r[3] * this.scale) / 2
    // The map's places, not its boxes (Astra 6.3 review 3, barrier 3): each product a soft patch of ground with a dot in its
    // accent where its symbol stands; no column or card drawn inside it. A minimap with no room (hidden on a phone) draws
    // nothing (a negative corner radius threw and stopped every frame).
    if (this.scale <= 0) return
    for (let i = 1; i < this.tree.size; i++) {
      if (this.tree.depth[i] !== 1) continue
      const x = this.ox + r[i * 4] * this.scale, y = this.oy + r[i * 4 + 1] * this.scale
      const w = r[i * 4 + 2] * this.scale, h = r[i * 4 + 3] * this.scale
      g.fillStyle = see(COLORS.grid, 0.14)
      if (w <= 0 || h <= 0) continue
      g.beginPath(); g.roundRect(x, y, w, h, Math.min(3, w / 4, h / 4)); g.fill()
      const a = this.accent(i), dot = Math.max(1.5, Math.min(3, w / 10, h / 6))
      g.fillStyle = a == null ? see(COLORS.title, 0.7) : `#${a.toString(16).padStart(6, '0')}`
      g.beginPath(); g.arc(x + Math.min(5, w / 4), y + Math.min(5, h / 3), dot, 0, Math.PI * 2); g.fill()
    }
    const [wx0, wy0] = cam.toWorld(0, 0), [wx1, wy1] = cam.toWorld(cam.w, cam.h)
    const vx = this.ox + wx0 * this.scale, vy = this.oy + wy0 * this.scale
    const vw = (wx1 - wx0) * this.scale, vh = (wy1 - wy0) * this.scale
    // With the whole map in view there is nothing to locate: no frame (it would only be two lines at its sides).
    if (wx0 <= 0 && wy0 <= 0 && wx1 >= r[2] && wy1 >= r[3]) return
    // The view's box is clipped to the minimap: zoomed far out it is the minimap's own edge, not a line off it.
    g.save()
    g.beginPath(); g.rect(1, 1, W - 2, H - 2); g.clip()
    g.strokeStyle = see(COLORS.title, 1)
    g.lineWidth = 1.5
    if (vw < 6) {
      // Deep zoom: the viewport is a dot, so mark it with a crosshair.
      const cx = vx + vw / 2, cy = vy + vh / 2
      g.beginPath(); g.moveTo(cx - 8, cy); g.lineTo(cx + 8, cy); g.moveTo(cx, cy - 8); g.lineTo(cx, cy + 8); g.stroke()
    } else {
      g.strokeRect(vx, vy, vw, vh)
    }
    g.restore()
  }
}
