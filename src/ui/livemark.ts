// A live change shown by what it changed, not by a glow round the whole card (Astra 6.3 flaw 8): a rename marks only
// the words it added, on the card's name where the map draws it; a move between horizons sends a ghost of the card
// from where it stood to where it went, so you see it travel from its old column to the new one. Under reduced motion
// nothing travels: the card is marked where it landed with where it came from ("from Q1 2027").
// A DOM layer over the canvas, placed each frame from the renderer's own boxes (screenRect, shownText), so it follows
// the camera. The changes it reads are the log's ops; see docs/design.md "Live changes".
import type { Change, Horizon, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { itemId } from '../model.ts'
import type { Renderer } from '../render.ts'
import type { Tree } from '../zoom/tree.ts'
import { wordDiff } from './changes.ts'
import { h } from './dom.ts'

/** A rename's added words, as [start, end) ranges of the new name. */
export function addedRanges(before: string, after: string): [number, number][] {
  const out: [number, number][] = []
  let at = 0
  for (const s of wordDiff(before, after, Infinity)) {
    if (s.k === 'del' || s.k === 'to') continue
    if (s.k === 'ins') {
      // A space at either end of an added run is not a word to mark.
      const lead = s.t.length - s.t.trimStart().length, trail = s.t.length - s.t.trimEnd().length
      if (s.t.trim()) out.push([at + lead, at + s.t.length - trail])
    }
    at += s.t.length
  }
  return out
}

/**
 * Where the added words fall in a name as the map drew it (`shown`: lines joined by "\n", wrapped at spaces, a cut line
 * ending in "…"): per line, [line, from, to) character ranges of that line. Characters are matched in order, spaces
 * aside; what a cut left off has no place.
 */
export function shownRanges(name: string, shown: string, ranges: [number, number][]): [number, number, number][] {
  const lit = new Uint8Array(name.length)
  for (const [a, b] of ranges) lit.fill(1, a, b)
  const out: [number, number, number][] = []
  let n = 0
  shown.split('\n').forEach((line, li) => {
    let run = -1
    for (let k = 0; k <= line.length; k++) {
      const ch = line[k]
      let on = false
      if (ch != null && ch !== '…') {
        while (n < name.length && /\s/.test(name[n]) && !/\s/.test(ch)) n++
        if (n < name.length && name[n] === ch) { on = !!lit[n]; n++ }
      }
      if (on && run < 0) run = k
      if (!on && run >= 0) { out.push([li, run, k]); run = -1 }
    }
  })
  return out
}

/** What a change does to a card that this layer shows: a rename's words, or a move from one horizon to another. */
export type Mark =
  | { k: 'words'; node: string; before: string; after: string }
  | { k: 'travel'; node: string; title: string; from: Horizon; to: Horizon }

/** The marks a change makes: one per renamed card (title only) and one per card moved between horizons. */
export function marksOf(changes: Change[], before: ProductState): Mark[] {
  const out: Mark[] = [], productId = before.product.id
  for (const c of changes) for (const op of c.ops) {
    if (op.op !== 'item.update') continue
    const was = before.items.find(i => i.id === op.id)
    if (op.after.title != null && op.before.title != null && op.after.title !== op.before.title) out.push({ k: 'words', node: itemId({ productId, id: op.id }), before: op.before.title, after: op.after.title })
    const from = op.before.horizon ?? was?.horizon
    if (op.after.horizon && from && op.after.horizon !== from) out.push({ k: 'travel', node: itemId({ productId, id: op.id }), title: op.after.title ?? was?.title ?? op.id, from, to: op.after.horizon })
  }
  return out
}

/** The cards whose only change is a rename: their words are marked, and the card does not glow whole. */
export function quietCards(productId: string, changes: Change[]): string[] {
  const loud = new Set<string>(), quiet = new Set<string>()
  for (const c of changes) for (const op of c.ops) {
    const id = op.op === 'item.update' ? op.id : op.op === 'item.create' ? op.item.id : null
    if (!id) continue
    if (op.op === 'item.update' && Object.keys(op.after).every(k => k === 'title')) quiet.add(itemId({ productId, id }))
    else loud.add(itemId({ productId, id }))
  }
  return [...quiet].filter(id => !loud.has(id))
}

const TRAVEL_MS = 900, HOLD_MS = 1600, WORDS_MS = 4200
const TONE: Record<string, string> = { week: 'var(--week)', month: 'var(--month)', later: 'var(--later)' }
const toneOf = (hz: Horizon) => TONE[hz] ?? 'var(--quarter)'
type Rect = [number, number, number, number]

/** The layer over the map that shows live changes by what they changed. */
export class LiveMarks {
  private layer: HTMLElement
  private live: { el: HTMLElement; until: number; place: (now: number) => boolean }[] = []
  private ctx = document.createElement('canvas').getContext('2d')!
  private raf = 0

  private renderer: () => Renderer
  private tree: () => Tree

  constructor(stage: HTMLElement, renderer: () => Renderer, tree: () => Tree) {
    this.renderer = renderer; this.tree = tree
    this.layer = h('div', { class: 'livemarks', 'aria-hidden': 'true' })
    stage.append(this.layer)
  }

  /** Whether marks are showing: the page keeps drawing frames while they do. */
  get busy() { return this.live.length > 0 }

  /** The card `node`'s drawn card on screen now (itself, or the card holding it at this zoom), or null. */
  rectOf(node: string): Rect | null {
    const r = this.renderer(), i = this.tree().byId.get(node)
    if (i == null || i <= 0) return null
    const at = r.rep(i)
    return at > 0 ? r.screenRect(at) : null
  }

  /**
   * Before a layout swap: reads where the cards `changes` move stand on screen now (`before`: the product as it was).
   * Returns what to call once the new layout is drawn: it shows the marks.
   */
  capture(changes: Change[], before: ProductState): () => void {
    const marks = marksOf(changes, before)
    const from = new Map(marks.filter(m => m.k === 'travel').map(m => [m.node, this.rectOf(m.node)]))
    return () => { for (const m of marks) m.k === 'words' ? this.words(m) : this.travel(m, from.get(m.node) ?? null) }
  }

  private add(el: HTMLElement, ms: number, place: (now: number) => boolean) {
    this.layer.append(el)
    this.live.push({ el, until: performance.now() + ms, place })
    if (!this.raf) this.raf = requestAnimationFrame(t => this.tick(t))
  }

  private tick(now: number) {
    this.raf = 0
    this.live = this.live.filter(m => {
      if (now < m.until && m.place(now)) return true
      m.el.remove()
      return false
    })
    if (this.live.length) this.raf = requestAnimationFrame(t => this.tick(t))
  }

  /**
   * Marks the words a rename added on the card's name, wherever the map draws it (an epic's own card and its copies in
   * other horizons, `i:<product>:<id>@<horizon>`), for a few seconds.
   */
  private words(m: Extract<Mark, { k: 'words' }>) {
    const ranges = addedRanges(m.before, m.after)
    if (!ranges.length) return
    const el = h('div', { class: 'wordmark', 'data-node': m.node })
    const t0 = performance.now()
    // The map's bitmap font is drawn from the page's own family (render.ts FAMILY, style.css --font).
    const font = `700 40px ${getComputedStyle(document.documentElement).getPropertyValue('--font')}`
    this.add(el, WORDS_MS, now => {
      const labels = this.renderer().shownText().filter(t => (t.id === m.node || t.id.startsWith(`${m.node}@`)) && (t.role === 'title' || t.role === 'otitle') && t.alpha > 0.5)
      this.ctx.font = font
      el.replaceChildren(...labels.flatMap(label => {
        const lines = label.text.split('\n'), k = label.px / 40, w = (s: string) => this.ctx.measureText(s).width * k
        // The label's box is as wide as its widest line: the measure is scaled to it, so a font that differs a little still lands.
        const scale = label.box[2] / Math.max(1, ...lines.map(w))
        return shownRanges(m.after, label.text, ranges).map(([li, a, b]) => h('span', {
          style: `left:${label.box[0] + w(lines[li].slice(0, a)) * scale}px;top:${label.box[1] + li * label.px * 1.2}px;width:${w(lines[li].slice(a, b)) * scale}px;height:${label.px * 1.2}px`,
        }))
      }))
      el.style.opacity = String(Math.min(1, (WORDS_MS - (now - t0)) / 900))
      return true
    })
  }

  /** Sends a ghost of a moved card from where it stood (`from`, null when it was not on screen) to where it went. */
  private travel(m: Extract<Mark, { k: 'travel' }>, from: Rect | null) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const ghost = h('div', { class: `ghost${still ? ' still' : ''}`, 'data-node': m.node, style: `--to:${toneOf(m.to)}` },
      h('b', null, m.title), h('span', { class: 'route' }, `${horizonName(m.from)} → ${horizonName(m.to)}`))
    const t0 = performance.now(), stage = this.layer.getBoundingClientRect()
    const clamp = (r: Rect): Rect => [Math.min(Math.max(r[0], -r[2] * 0.5), stage.width - r[2] * 0.5), Math.min(Math.max(r[1], -r[3] * 0.5), stage.height - r[3] * 0.5), r[2], r[3]]
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
    this.add(ghost, TRAVEL_MS + HOLD_MS, now => {
      const to = this.rectOf(m.node)
      if (!to) return false
      const t = still || !from ? 1 : Math.min(1, (now - t0) / TRAVEL_MS), e = ease(t), a = from ? clamp(from) : to
      const [x, y, w, hh] = [0, 1, 2, 3].map(j => a[j] + (to[j] - a[j]) * e)
      Object.assign(ghost.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(w, 24)}px`, height: `${Math.max(hh, 16)}px`, fontSize: `${Math.max(11, Math.min(15, hh * 0.18))}px` })
      const left = TRAVEL_MS + HOLD_MS - (now - t0)
      ghost.style.opacity = String(Math.min(1, left / 700))
      ghost.classList.toggle('landed', t >= 1)
      return true
    })
  }
}
