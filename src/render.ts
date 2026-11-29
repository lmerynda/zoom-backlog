// The canvas: a lean PixiJS renderer for the backlog tree. The drawing loop follows zoom-in-architecture's
// spike (render.ts): a container opens as its child cards grow legible (a smooth step between two on-screen
// sizes), recursion goes only into open containers, cards under a few pixels are dots, and an edge ends at
// the deepest ancestor that is drawn. Everything else (pooled sprites, lenses, trace marks) is not carried over.
import { BitmapFont, BitmapText, Graphics, Container, type Application } from 'pixi.js'
import type { Camera } from './zoom/camera.ts'
import { EdgeRouter } from './zoom/edges.ts'
import { CARD_H, CARD_W, GUTTER, PLACE, openScale, type World } from './zoom/layout.ts'
import { aggregateEdges, type Tree } from './zoom/tree.ts'
import type { NodeData } from './model.ts'

export const FAMILY = 'Bahnschrift, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif'

/** The palette, as numbers for the canvas; the page's CSS carries the same values as custom properties. */
export const COLORS = {
  paper: 0xe9edf0, card: 0xffffff, line: 0xb9c4cd, ink: 0x1b2733, muted: 0x566676,
  week: 0x0e7c86, month: 0x4a55b8, later: 0x667383, done: 0x3f7f5b, product: 0x22313f, root: 0x22313f,
  warn: 0xb45309, accent: 0xe4572e, edge: 0x2b3a48,
} as const

const OPEN_A = 105, OPEN_B = 165
/** A card narrower than this on screen is a dot. */
const DOT = 30
const FONT_PX = 40

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

interface Label { t: BitmapText; sig: string; lines: number }

export class Renderer {
  tree!: Tree
  data!: NodeData[]
  world!: World
  router!: EdgeRouter
  selected = -1
  hover = -1
  /** The card that fills the view and the cards holding it, root first. */
  here: number[] = [0]

  private bodies = new Graphics()
  private lines = new Graphics()
  private marks = new Graphics()
  private texts = new Container()
  private labels = new Map<string, Label>()
  private shown: BitmapText[] = []
  private frameNo = 0
  private openMemo = new Float32Array(0)
  private openStamp = new Int32Array(0)
  private repMemo = new Int32Array(0)
  private repStamp = new Int32Array(0)
  private measureCtx = document.createElement('canvas').getContext('2d')!
  private widths = new Map<string, number>()

  private app: Application
  private cam: Camera

  constructor(app: Application, cam: Camera) {
    this.app = app; this.cam = cam
    for (const [name, weight] of [['BL-Regular', '500'], ['BL-Bold', '700']] as const) {
      BitmapFont.install({
        name,
        style: { fontFamily: FAMILY, fontSize: FONT_PX, fill: '#ffffff', fontWeight: weight },
        chars: [['a', 'z'], ['A', 'Z'], ['0', '9'], ' .,:;!?-_/\\()[]{}&+#@\'"…·×|<>=*%$~`^’“”–—'],
        resolution: 2,
        padding: 4,
      })
    }
    app.stage.addChild(this.bodies, this.lines, this.marks, this.texts)
  }

  setWorld(tree: Tree, data: NodeData[], world: World) {
    this.tree = tree; this.data = data; this.world = world
    this.router = new EdgeRouter(tree, world)
    const n = tree.size
    this.openMemo = new Float32Array(n); this.openStamp = new Int32Array(n).fill(-1)
    this.repMemo = new Int32Array(n); this.repStamp = new Int32Array(n).fill(-1)
    for (const l of this.labels.values()) l.t.destroy()
    this.labels.clear(); this.shown = []
    this.selected = -1; this.hover = -1; this.here = [0]
  }

  // ----- geometry -----

  screenRect(i: number): [number, number, number, number] {
    const r = this.world.rect, z = this.cam.z
    return [(r[i * 4] - this.cam.x) * z + this.cam.w / 2, (r[i * 4 + 1] - this.cam.y) * z + this.cam.h / 2, r[i * 4 + 2] * z, r[i * 4 + 3] * z]
  }

  private onScreen(i: number, margin = 0) {
    const [x, y, w, h] = this.screenRect(i)
    return x + w > -margin && y + h > -margin && x < this.cam.w + margin && y < this.cam.h + margin
  }

  /** How far container i's children have opened (0..1), from the on-screen size of a child card. */
  open(i: number): number {
    if (i === 0) return 1
    if (this.openStamp[i] === this.frameNo) return this.openMemo[i]
    const v = this.tree.children[i].length ? smooth(OPEN_A, OPEN_B, CARD_W * openScale(this.world, i) * this.cam.z) : 0
    this.openMemo[i] = v
    this.openStamp[i] = this.frameNo
    return v
  }

  /**
   * The node whose card an edge from i ends at: the deepest ancestor whose parent is well open, or,
   * along the selection, any drawn ancestor. An end off screen collapses to its largest off-screen
   * ancestor, so edges leave the screen toward something nameable.
   */
  rep(i: number): number {
    if (this.repStamp[i] === this.frameNo) return this.repMemo[i]
    const chain: number[] = []
    for (let a = i; a > 0; a = this.tree.parent[a]) chain.push(a)
    const focus = this.selected > 0 ? this.selected : this.hover
    let cur = 0
    for (let k = chain.length - 1; k >= 0; k--) {
      const node = chain[k], parent = this.tree.parent[node]
      const o = this.open(parent)
      const onFocus = (focus > 0 && (parent === 0 || node === focus || this.tree.isAncestor(parent, focus))) || this.here.includes(parent)
      if (o <= 0 || (o < 0.5 && !onFocus)) break
      cur = node
      if (!this.onScreen(node)) break
    }
    this.repMemo[i] = cur
    this.repStamp[i] = this.frameNo
    return cur
  }

  /** Deepest drawn node under a screen point: a card on screen with its name is one you can click. */
  pick(sx: number, sy: number): number {
    let cur = 0
    for (;;) {
      if (this.open(cur) <= 0) return cur
      let next = -1
      for (const c of this.tree.children[cur]) {
        const [x, y, w, h] = this.screenRect(c)
        if (sx >= x && sy >= y && sx <= x + w && sy <= y + h) { next = c; break }
      }
      if (next < 0) return cur
      cur = next
    }
  }

  /** The deepest card that fills the view, and those holding it. */
  private findHere(): number[] {
    const out = [0]
    let cur = 0
    for (;;) {
      if (this.open(cur) <= 0.3) break
      const next = this.tree.children[cur].find(c => {
        const [x, y, w, h] = this.screenRect(c)
        const cx = this.cam.w / 2, cy = this.cam.h / 2
        return cx >= x && cy >= y && cx <= x + w && cy <= y + h && (w >= this.cam.w * 0.5 || h >= this.cam.h * 0.5)
      })
      if (next == null) break
      out.push(next); cur = next
    }
    return out
  }

  // ----- text -----

  private width(text: string, bold: boolean): number {
    const key = `${bold ? 'b' : 'r'}|${text}`
    let w = this.widths.get(key)
    if (w == null) {
      this.measureCtx.font = `${bold ? 700 : 500} ${FONT_PX}px ${FAMILY}`
      w = this.measureCtx.measureText(text).width
      this.widths.set(key, w)
    }
    return w
  }

  /** Greedy wrap to `maxLines`, the last line ending in an ellipsis when the text runs over. `wrap` and `size` in local units. */
  private wrap(text: string, size: number, bold: boolean, wrap: number, maxLines: number): string[] {
    const limit = (wrap * FONT_PX) / size
    const words = text.split(/\s+/).filter(Boolean)
    const lines: string[] = []
    let cur = ''
    for (let k = 0; k < words.length; k++) {
      const w = words[k]
      const next = cur ? `${cur} ${w}` : w
      if (this.width(next, bold) <= limit || !cur) { cur = next; continue }
      lines.push(cur); cur = w
      if (lines.length === maxLines) { cur = ''; words.length = k; break }
    }
    if (cur) lines.push(cur)
    const over = lines.length > maxLines || words.join(' ').length < text.replace(/\s+/g, ' ').trim().length
    const out = lines.slice(0, maxLines)
    if (over && out.length) {
      let last = out[out.length - 1]
      while (last.length > 1 && this.width(`${last}…`, bold) > limit) last = last.slice(0, -1).trimEnd()
      out[out.length - 1] = `${last}…`
    }
    // A single word longer than the line is cut, not left to run over the card.
    return out.map(l => { while (l.length > 1 && this.width(l, bold) > limit) l = l.slice(0, -2) + '…'; return l })
  }

  /**
   * Draws a text at local offset (lx, ly) of a card, sized in the card's local units (a card is 240 x 150).
   * Returns the lines it used. A label that would be under 5 px high is not drawn.
   */
  private text(i: number, role: string, str: string, o: { size: number; color: number; lx: number; ly: number; wrap: number; maxLines?: number; bold?: boolean; right?: boolean; alpha: number; k: number; x: number; y: number }): number {
    if (!str) return 0
    const key = `${i}|${role}`
    const bold = !!o.bold, maxLines = o.maxLines ?? 1
    const sig = `${str}|${o.size}|${Math.round(o.wrap)}|${maxLines}|${bold}`
    let l = this.labels.get(key)
    if (!l || l.sig !== sig) {
      const lines = this.wrap(str, o.size, bold, o.wrap, maxLines)
      if (!l) {
        const t = new BitmapText({ text: '', style: { fontFamily: bold ? 'BL-Bold' : 'BL-Regular', fontSize: FONT_PX, fill: 0xffffff, lineHeight: FONT_PX * 1.2, align: o.right ? 'right' : 'left' } })
        t.visible = false
        this.texts.addChild(t)
        l = { t, sig, lines: lines.length }
        this.labels.set(key, l)
      }
      l.t.text = lines.join('\n')
      l.sig = sig; l.lines = lines.length
    }
    const px = o.size * o.k
    if (px < 5) return l.lines
    const a = o.alpha * smooth(5, 8, px)
    if (a <= 0.01) return l.lines
    const t = l.t
    t.tint = o.color
    t.alpha = a
    t.scale.set(px / FONT_PX)
    t.anchor.set(o.right ? 1 : 0, 0)
    t.position.set(o.x + o.lx * o.k, o.y + o.ly * o.k)
    t.visible = true
    this.shown.push(t)
    return l.lines
  }

  // ----- drawing -----

  private tone(d: NodeData): number { return COLORS[d.tone] }

  /** Renders one frame. `now` is only for the caller's clock; nothing animates by itself. */
  draw() {
    this.frameNo++
    for (const t of this.shown) t.visible = false
    this.shown = []
    this.bodies.clear(); this.lines.clear(); this.marks.clear()
    this.here = this.findHere()
    this.drawChildren(0, 1)
    this.drawEdges()
    this.drawMarks()
  }

  private drawChildren(parent: number, alpha: number) {
    for (const c of this.tree.children[parent]) if (this.onScreen(c, 4)) this.drawCard(c, alpha)
  }

  private drawCard(i: number, alpha: number) {
    const [x, y, w, h] = this.screenRect(i)
    const d = this.data[i], tone = this.tone(d)
    const g = this.bodies
    if (w < 2) return
    if (w < DOT) {
      g.roundRect(x, y, Math.max(w, 2), Math.max(h, 2), Math.min(4, w / 4)).fill({ color: tone, alpha: 0.85 * alpha })
      return
    }
    const k = Math.min(w / CARD_W, h / CARD_H), r = 9 * k
    const kids = this.tree.children[i].length > 0
    const open = kids ? this.open(i) : 0
    const container = d.kind === 'product' || d.kind === 'horizon' || d.kind === 'done' || kids
    const isProduct = d.kind === 'product'
    // Body: containers are lightly tinted so a level reads as a tray, leaves are plain cards.
    g.roundRect(x, y, w, h, r).fill({ color: COLORS.card, alpha })
    if (container) g.roundRect(x, y, w, h, r).fill({ color: tone, alpha: (isProduct ? 0.07 : 0.09) * alpha })
    if (!container && d.kind === 'epic') g.roundRect(x, y, w, h, r).fill({ color: tone, alpha: 0.1 * alpha })
    g.roundRect(x, y, w, h, r).stroke({ width: Math.max(1, (container ? 1.6 : 1.2) * k), color: container ? tone : COLORS.line, alpha: (container ? 0.75 : 1) * alpha })
    if (!container) {
      // The stripe on the left edge carries the horizon, as the tray's colour does.
      g.roundRect(x, y, Math.max(3, 7 * k), h, r).fill({ color: tone, alpha })
      if (d.kind === 'epic') g.roundRect(x + 3 * k, y + 3 * k, w - 6 * k, h - 6 * k, r - 2 * k).stroke({ width: Math.max(1, 1 * k), color: tone, alpha: 0.5 * alpha })
    }
    const o = { k, x, y, alpha }
    // The face is drawn at the container's scale, so even a faint copy over open children reads as large ghost
    // text; it is gone by the time the children are 40% open.
    if (open < 0.4) this.face(i, d, { ...o, alpha: alpha * (1 - smooth(0, 0.4, open)) })
    if (open > 0.02) {
      this.header(i, d, tone, { ...o, alpha: alpha * Math.max(open, 0.001) }, w, h)
      this.drawChildren(i, alpha * open)
    }
  }

  /** What a closed card says: its name, then what it holds, in sizes that read once the card is ~105 px wide. */
  private face(i: number, d: NodeData, o: { k: number; x: number; y: number; alpha: number }) {
    const pad = 16, W = CARD_W - 2 * pad - (d.kind === 'item' || d.kind === 'epic' ? 6 : 0)
    const lx = pad + (d.kind === 'item' || d.kind === 'epic' ? 6 : 0)
    const base = { ...o, lx, wrap: W }
    switch (d.kind) {
      case 'item':
      case 'epic': {
        const n = this.text(i, 'title', d.title, { ...base, size: 24, color: COLORS.ink, ly: 14, maxLines: 3, bold: true })
        void n
        this.foot(i, d, base)
        break
      }
      case 'product': {
        const n = this.text(i, 'title', d.title, { ...base, size: 30, color: COLORS.product, ly: 12, maxLines: 2, bold: true })
        this.text(i, 'goal', d.goal, { ...base, size: 17, color: COLORS.ink, ly: 12 + n * 36 + 8, maxLines: 3 })
        this.foot(i, d, base)
        break
      }
      case 'horizon': {
        this.text(i, 'title', d.title, { ...base, size: 27, color: this.tone(d), ly: 10, bold: true })
        if (d.sub) this.text(i, 'sub', d.sub, { ...base, size: 14, color: COLORS.muted, ly: 44 })
        this.text(i, 'goal', d.goal, { ...base, size: 17, color: COLORS.ink, ly: d.sub ? 64 : 48, maxLines: d.sub ? 3 : 4 })
        this.foot(i, d, base)
        break
      }
      case 'done': {
        this.text(i, 'title', d.title, { ...base, size: 27, color: this.tone(d), ly: 10, bold: true })
        this.foot(i, d, base)
        break
      }
    }
  }

  private foot(i: number, d: NodeData, base: { k: number; x: number; y: number; alpha: number; lx: number; wrap: number }) {
    const color = d.blockers ? COLORS.warn : COLORS.muted
    if (d.foot) this.text(i, 'foot', d.foot, { ...base, size: 14, color, ly: CARD_H - 26, bold: !!d.blockers })
    if (d.alert) this.text(i, 'alert', d.alert, { ...base, size: 14, color: COLORS.warn, ly: CARD_H - 26, right: true, lx: CARD_W - 16, bold: true })
  }

  /** The header band of an open container: its name, and the goal and window for a horizon. */
  private header(i: number, d: NodeData, tone: number, o: { k: number; x: number; y: number; alpha: number }, w: number, h: number) {
    const hh = this.tree.nodes[i].header * CARD_H
    const g = this.bodies
    const band = d.kind === 'product'
    const r = 9 * o.k
    // The band: a strip with the card's rounded top corners, filled once so a tint does not double up.
    const bh = hh * o.k
    g.moveTo(o.x, o.y + bh).lineTo(o.x, o.y + r).arcTo(o.x, o.y, o.x + r, o.y, r).lineTo(o.x + w - r, o.y).arcTo(o.x + w, o.y, o.x + w, o.y + r, r).lineTo(o.x + w, o.y + bh).closePath()
      .fill({ color: tone, alpha: (band ? 1 : 0.16) * o.alpha })
    void h
    const base = { ...o, wrap: CARD_W - 16, lx: 9 }
    const ink = band ? 0xffffff : COLORS.ink
    switch (d.kind) {
      case 'product':
        this.text(i, 'htitle', d.title, { ...base, size: 13, color: ink, ly: 8, bold: true, wrap: 130 })
        this.text(i, 'hfoot', [d.foot, d.alert].filter(Boolean).join(' / '), { ...base, size: 8.5, color: 0xdbe6ee, ly: 12, right: true, lx: CARD_W - 9, wrap: 96 })
        break
      case 'horizon':
        this.text(i, 'htitle', d.title, { ...base, size: 11.5, color: tone, ly: 5, bold: true, wrap: 110 })
        this.text(i, 'hsub', d.sub, { ...base, size: 8.5, color: COLORS.muted, ly: 7.5, right: true, lx: CARD_W - 9, wrap: 100 })
        this.text(i, 'hgoal', d.goal, { ...base, size: 9, color: COLORS.ink, ly: 21, maxLines: 2 })
        break
      default:
        this.text(i, 'htitle', d.title, { ...base, size: 10.5, color: d.kind === 'done' ? tone : COLORS.ink, ly: 5.5, bold: true, wrap: 150 })
        this.text(i, 'hfoot', d.foot, { ...base, size: 8, color: COLORS.muted, ly: 7.5, right: true, lx: CARD_W - 9, wrap: 70 })
    }
  }

  private drawEdges() {
    const edges = aggregateEdges(this.tree, i => this.rep(i))
    const g = this.lines
    const focus = this.selected
    for (const e of edges) {
      const pts = this.router.route(e.s, e.t)
      if (!pts || pts.length < 4) continue
      const lca = this.tree.lca(e.s, e.t)
      const gut = GUTTER * this.world.content[lca * PLACE + 7] * this.cam.z
      const lit = focus > 0 && (e.s === focus || e.t === focus || this.tree.isAncestor(focus, e.s) || this.tree.isAncestor(focus, e.t) || this.tree.isAncestor(e.s, focus) || this.tree.isAncestor(e.t, focus))
      const a = Math.min(1, this.open(lca) * 1.5 + (lca === 0 ? 1 : 0))
      if (a <= 0.02 || gut < 3) continue
      const width = Math.min(3, Math.max(1.2, gut * 0.04)) * (lit ? 1.5 : 1)
      const color = lit ? COLORS.accent : COLORS.edge
      const sp: number[] = []
      for (let k = 0; k < pts.length; k += 2) { const [sx, sy] = this.cam.toScreen(pts[k], pts[k + 1]); sp.push(sx, sy) }
      const n = sp.length
      const head = Math.min(16, Math.max(6, gut * 0.2))
      // The line stops at the arrowhead's base so the head is a clean triangle.
      const dx = sp[n - 2] - sp[n - 4], dy = sp[n - 1] - sp[n - 3], len = Math.hypot(dx, dy) || 1
      const ux = dx / len, uy = dy / len
      const bx = sp[n - 2] - ux * head, by = sp[n - 1] - uy * head
      g.moveTo(sp[0], sp[1])
      for (let k = 2; k < n - 2; k += 2) g.lineTo(sp[k], sp[k + 1])
      g.lineTo(bx, by)
      g.stroke({ width, color, alpha: (lit ? 1 : 0.85) * a, cap: 'round', join: 'round' })
      g.poly([sp[n - 2], sp[n - 1], bx - uy * head * 0.45, by + ux * head * 0.45, bx + uy * head * 0.45, by - ux * head * 0.45]).fill({ color, alpha: (lit ? 1 : 0.9) * a })
      if (e.both) {
        const ex = sp[2] - sp[0], ey = sp[3] - sp[1], el = Math.hypot(ex, ey) || 1
        const vx = ex / el, vy = ey / el, cx = sp[0] + vx * head, cy = sp[1] + vy * head
        g.poly([sp[0], sp[1], cx - vy * head * 0.45, cy + vx * head * 0.45, cx + vy * head * 0.45, cy - vx * head * 0.45]).fill({ color, alpha: 0.9 * a })
      }
    }
  }

  private drawMarks() {
    const g = this.marks
    for (const [i, color, width] of [[this.hover, COLORS.accent, 1.5], [this.selected, COLORS.accent, 3]] as const) {
      if (i <= 0 || (i === this.hover && i === this.selected)) continue
      const [x, y, w, h] = this.screenRect(i)
      g.roundRect(x - 2, y - 2, w + 4, h + 4, 11 * Math.min(w / CARD_W, h / CARD_H)).stroke({ width, color, alpha: 0.9 })
    }
  }
}
