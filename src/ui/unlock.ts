// The disappearing lock (Astra 6.3, "three small moments of delight"): when a blocker is marked done, by you or the
// groomer, its dependency line traces forward to each item that waited on it; the lock on an item with no other open
// prerequisite opens and lifts away, while one still waiting on other open work keeps its lock, which gives a small
// shake. A quiet line says what became actionable ("Automate pick lists is ready now"). Reduced motion: no tracing and
// no lock, only the line (the map already shows the new state). A DOM layer over the canvas, placed each frame from the
// renderer's boxes, as ui/livemark.ts is.
import { nameFrom, type Dep, type Deps, type Unlock } from '../core/deps.ts'
import { itemId } from '../model.ts'
import { h } from './dom.ts'

type Box = [number, number, number, number]

/** What the moment needs from the app. */
export interface UnlockHost {
  stage: HTMLElement
  /** Card `node` where it is drawn now (itself or the card holding it), in stage px; null when off the map. */
  rect(node: string): Box | null
  /** Where card `node`'s own icon (its lock) was drawn on the last frame, in stage px; null where none was. */
  icon(node: string): Box | null
  /** Goes to card `node` (the line's Show). */
  go(node: string): void
}

/** How long the line stays, and how long the trace and the lock take, in ms. */
export const NOTE_MS = 7000
const TRACE_MS = 700, LOCK_MS = 1100

const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/**
 * What finishing blockers made actionable, in one or two sentences, in the release vocabulary every surface shares
 * (Astra 6.3 review 5, flaw 4: "would become ready" before, "ready now" after): "Automate pick lists is ready now.", and
 * for what still waits, "Harden cycle counts still waits on Label printing."; for a blocker recorded complete with open
 * prerequisites, what it went past ("Pilot token exchange is recorded complete with open prerequisites: Document
 * passkeys is still open."). Null when nothing waited on them.
 */
export function unlockWords(us: Unlock[]): string | null {
  return said(us, true)
}

/**
 * The same, for the notice of your own completion, which names the item and how it was recorded already: what is ready
 * now, what still waits, and the prerequisites it went past ("Document passkeys and … are still open.").
 */
export function releaseWords(us: Unlock[]): string | null {
  return said(us, false)
}

function said(us: Unlock[], named: boolean): string | null {
  const opened = us.flatMap(u => u.opened), still = us.flatMap(u => u.still)
  const seen = new Set<string>()
  const once = <T extends { it: { id: string } }>(d: T) => (seen.has(d.it.id) ? false : (seen.add(d.it.id), true))
  const open = opened.filter(once), wait = still.filter(s => !open.some(o => o.it.id === s.dep.it.id)).filter(s => once(s.dep))
  const home = us[0]?.blocker.st.product.id ?? null
  // The blocker's own product first: its items are named bare, other teams' with their product.
  const away = (d: Dep) => (d.st.product.id === home ? 0 : 1)
  open.sort((x, y) => away(x) - away(y))
  const out: string[] = []
  if (open.length) out.push(`${names(open.map(d => nameFrom(home, d)))} ${open.length === 1 ? 'is' : 'are'} ready now.`)
  if (wait.length) out.push(`${names(wait.map(s => nameFrom(home, s.dep)))} still ${wait.length === 1 ? 'waits' : 'wait'} on ${names([...new Set(wait.flatMap(s => s.waitsOn.map(w => nameFrom(home, w))))])}.`)
  // A blocker recorded complete with open prerequisites (core/finish.ts): what it went past is still open, said with the release.
  if (out.length) for (const u of us) if (u.overrode.length) {
    const gone = `${names(u.overrode.map(d => nameFrom(home, d)))} ${u.overrode.length === 1 ? 'is' : 'are'} still open.`
    out.push(named ? `${nameFrom(home, u.blocker)} is recorded complete with open prerequisites: ${gone}` : gone)
  }
  return out.length ? out.join(' ') : null
}

/**
 * Whether what a line said of `us` still holds in `deps`: each blocker is still done, each item it said can start is
 * open and waits on nothing open, and each it said still waits waits on open work yet.
 */
export function stillTrue(us: Unlock[], deps: Deps): boolean {
  const now = (d: Dep) => deps.find(d.st.product.id, d.it.id)
  return us.every(u => now(u.blocker)?.it.status === 'done'
    && u.overrode.every(d => now(d)?.it.status === 'open')
    && u.opened.every(d => { const n = now(d); return !!n && n.it.status === 'open' && !deps.openBlockers(n).length })
    && u.still.every(s => { const n = now(s.dep); return !!n && deps.openBlockers(n).length > 0 }))
}

const SVG = 'http://www.w3.org/2000/svg'
const LOCK_PATH = 'M5 11h14v10H5z'

/** Plays the moment for `us` over the stage; a new moment replaces one still playing. */
export class UnlockMoment {
  private root: HTMLElement | null = null
  /** What the line on screen says, to check against each new reading of the portfolio (revise). */
  private said: Unlock[] = []
  private raf = 0
  private timer = 0
  private host: UnlockHost
  constructor(host: UnlockHost) { this.host = host }

  /** The line on screen now, for tests. */
  get words(): string | null { return this.root?.querySelector('.unlock-note-words')?.textContent ?? null }

  /**
   * Plays it. `from`: where each blocker was drawn before the change (its card goes on to Done, often off the map), so
   * the line starts from where you last saw it. `said`: whether the line says it here; a completion of yours says it in
   * its own notice beside its Undo instead (ui/undonote.ts noteRelease), and the map only traces and opens the locks.
   */
  play(us: Unlock[], from: Map<string, Box | null> = new Map(), said = true) {
    const words = unlockWords(us)
    if (!words) return
    this.stop()
    this.said = us
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const first = us.flatMap(u => u.opened)[0] ?? us[0].still[0]?.dep
    const note = !said ? '' : h('div', { class: 'unlock-note', role: 'status' },
      h('span', { class: 'unlock-icon', 'aria-hidden': 'true' }, openLock()),
      h('span', { class: 'unlock-note-words' }, words),
      first ? h('button', { type: 'button', class: 'quiet small', 'data-act': 'unlock-show', onclick: () => { this.host.go(itemId(first.it.id)); this.stop() } }, 'Show') : null,
      h('button', { type: 'button', class: 'quiet small icon-only', 'aria-label': 'Dismiss', onclick: () => this.stop() }, '×'))
    const layer = h('div', { class: 'unlock-layer', 'aria-hidden': 'true' })
    const root = h('div', { class: `unlock${still ? ' still' : ''}` }, layer, note)
    this.host.stage.append(root)
    this.root = root
    this.timer = window.setTimeout(() => this.stop(), said ? NOTE_MS : TRACE_MS + LOCK_MS + 400)
    if (still) return
    // Each waiting card, with the blocker it traces from and whether its lock opens.
    const legs = us.flatMap(u => [...u.opened.map(d => ({ from: u.blocker, to: d, opens: true })), ...u.still.map(s => ({ from: u.blocker, to: s.dep, opens: false }))])
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('class', 'unlock-lines')
    layer.append(svg)
    const paths = legs.map(() => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('pathLength', '1'); svg.append(p); return p })
    const locks = legs.map(l => { const el = h('span', { class: `unlock-lock ${l.opens ? 'opens' : 'stays'}` }, l.opens ? openLock() : closedLock()); layer.append(el); return el })
    const t0 = performance.now()
    const frame = () => {
      if (this.root !== root) return
      const t = performance.now() - t0
      legs.forEach((l, k) => this.placeLeg(from.get(itemId(l.from.it.id)) ?? null, l.to, paths[k], locks[k], t, k))
      if (t < TRACE_MS + LOCK_MS + 300) this.raf = requestAnimationFrame(frame)
      else layer.remove()
    }
    frame()
  }

  /** One leg: the line from the blocker's card to the waiting card, drawn forward; then the lock on the waiting card. */
  private placeLeg(a: Box | null, to: Dep, path: SVGPathElement, lock: HTMLElement, t: number, k: number) {
    const W = this.host.stage.clientWidth, H = this.host.stage.clientHeight
    const on = (r: Box | null) => r && r[0] + r[2] > 0 && r[1] + r[3] > 0 && r[0] < W && r[1] < H ? r : null
    // A line only between two cards on the map: one to a card off it (another product's) would point at nothing.
    const b = on(this.host.rect(itemId(to.it.id)))
    a = on(a)
    // The waiting card often slides into the place the finished one left: a line from inside itself says nothing.
    if (a && b) {
      const ix = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))
      if (ix * iy > 0.3 * b[2] * b[3]) a = null
    }
    const lag = k * 90
    if (a && b) {
      const p: [number, number] = [a[0] + a[2] / 2, a[1] + a[3] / 2], q: [number, number] = [b[0] + Math.min(24, b[2] / 2), b[1] + Math.min(20, b[3] / 2)]
      const mx = (p[0] + q[0]) / 2
      path.setAttribute('d', `M${p[0]},${p[1]} C${mx},${p[1]} ${mx},${q[1]} ${q[0]},${q[1]}`)
      const drawn = Math.min(1, Math.max(0, (t - lag) / TRACE_MS))
      path.style.strokeDashoffset = String(1 - drawn * (2 - drawn))
      path.style.opacity = String(t > TRACE_MS + lag + 500 ? Math.max(0, 1 - (t - TRACE_MS - lag - 500) / 500) : 1)
    } else path.style.opacity = '0'
    const ic = b ? (this.host.icon(itemId(to.it.id)) ?? [b[0] + 10, b[1] + 10, 16, 16] as Box) : null
    if (!ic) { lock.style.opacity = '0'; return }
    const s = Math.max(16, Math.min(28, ic[2] * 1.25))
    lock.style.cssText = `left:${ic[0] + ic[2] / 2}px;top:${ic[1] + ic[3] / 2}px;--s:${s}px`
    // The lock shows as the line arrives, then opens and lifts (or shakes and stays shut).
    const u = (t - TRACE_MS - lag) / LOCK_MS
    lock.style.setProperty('--u', String(Math.max(0, Math.min(1, u))))
    lock.classList.toggle('on', u > -0.25)
  }

  /**
   * The portfolio changed under the line (an Undo of the Mark done, a reopen by the groomer, a new blocker): the line goes
   * as soon as what it says is no longer true, so it never says locked work can start (Astra 6.3 review 2, flaw 9).
   */
  revise(deps: Deps) {
    if (this.root && !stillTrue(this.said, deps)) this.stop()
  }

  stop() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.timer)
    this.root?.remove()
    this.root = null
  }
}

/** A lock whose shackle is drawn apart, so CSS can lift and turn it open. */
function lockSvg(open: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  const body = document.createElementNS(SVG, 'path')
  body.setAttribute('d', LOCK_PATH)
  body.setAttribute('class', 'lock-body')
  const shackle = document.createElementNS(SVG, 'path')
  shackle.setAttribute('d', 'M8 11V8a4 4 0 0 1 8 0v3')
  shackle.setAttribute('class', `lock-shackle${open ? ' open' : ''}`)
  svg.append(shackle, body)
  return svg
}
const openLock = () => lockSvg(true)
const closedLock = () => lockSvg(false)
