// Progressive teaching (Astra 6.3 proposal J): the map's gestures are taught when each becomes useful, each lesson once,
// in the first-visit line's place (#welcome, a .float: never part of a fit): over the map's foot on a desktop, under the
// portfolio's last row (Astra 6.3 review 3, flaw 6), and docked over its top on a phone or a short map. The first-visit line
// teaches zooming and stays until the map is zoomed (a wheel, a pinch, a double-click or double tap, + or -, Enter) or
// put away with its own close button: a click on a panel or an unrelated key no longer takes it away (it went on the
// first touch of anything). Then: the first card selected that can be gone into says how to go in; the first time the
// view is deep (an epic or an item) says how to step out; the first open item with quotes says a quote opens its meeting.
// What has been taught is kept in localStorage (zb.taught), so a lesson never comes back.

export type Lesson = 'welcome' | 'go-in' | 'step-out' | 'read-quote'
export const LESSONS: readonly Lesson[] = ['welcome', 'go-in', 'step-out', 'read-quote']
const KEY = 'zb.taught'
/** How long a lesson other than the first-visit line stays, in ms, if its gesture is not made first. */
export const LESSON_MS = 9000

/** The lessons kept as taught, from what localStorage holds (a JSON list); anything else is none. */
export function parseTaught(raw: string | null): Set<Lesson> {
  try {
    const v = JSON.parse(raw ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is Lesson => LESSONS.includes(x)) : [])
  } catch { return new Set() }
}

/** What each lesson says, on a touch screen or with a mouse and keys; `name` is the card it is about. */
export function lessonText(l: Lesson, touch: boolean, narrow: boolean, name = ''): string {
  const card = name ? `“${name.length > 36 ? `${name.slice(0, 35).trimEnd()}…` : name}”` : 'a card'
  switch (l) {
    case 'welcome':
      return narrow ? (touch ? 'Pinch to zoom, drag to move, double-tap a card to go in.' : 'Scroll to zoom, drag to move, double-click a card to go in.')
        : touch ? 'Pinch to zoom in, drag to move, double-tap a card to go into it. The ? button explains the colours.'
        : 'Scroll or pinch to zoom in, drag to move, double-click a card to go into it. ? lists the keys and colours.'
    case 'go-in': return touch ? `Double-tap ${card} to go into it.` : `Double-click ${card}, or press Enter, to go into it.`
    case 'step-out': return touch ? 'Pinch out to step back out; Fit shows the whole product.' : 'Esc steps back out a level; Fit shows the whole product.'
    case 'read-quote': return touch ? 'Tap a quote to read it where it was said.' : 'Click a quote to read it where it was said.'
  }
}

/**
 * The lessons in the map's top line. `selected`, `placed` and `opened` are called by the app as those moments happen; a
 * lesson shows only once, only when nothing else is in that line or over the map (a dialog, the reader, a new product's
 * first-run panel), and goes when its gesture is made or after LESSON_MS.
 */
export class Teacher {
  private taught: Set<Lesson>
  private showing: Lesson | null = null
  private timer = 0
  private depth = 0
  private readonly el: HTMLElement
  private readonly words: HTMLElement
  readonly touch = matchMedia('(pointer: coarse)').matches

  constructor(el: HTMLElement, deepLink: boolean) {
    this.el = el
    let raw: string | null = null
    try { raw = localStorage.getItem(KEY) } catch { /* a private window: taught for this visit only */ }
    this.taught = parseTaught(raw)
    this.words = document.createElement('span')
    const close = document.createElement('button')
    close.type = 'button'; close.className = 'teach-close'; close.dataset.act = 'close-lesson'; close.setAttribute('aria-label', 'Close this tip'); close.textContent = '×'
    close.addEventListener('click', () => this.end(true))
    el.replaceChildren(this.words, close)
    this.watch()
    // A deep link (?at= or ?in=) opens on a place whose top band the line would cover: the first-visit line waits.
    if (!deepLink) this.show('welcome')
  }

  private narrow() { return matchMedia('(max-width: 699px)').matches }

  /** Whether lesson `l` can be shown now: not yet taught, the line free, and nothing over the map. */
  private free(l: Lesson): boolean {
    if (this.taught.has(l) || (this.showing && this.showing !== l)) return false
    return !document.querySelector('dialog[open]') && !!document.getElementById('reader')?.hidden && !document.body.classList.contains('firstrun-on')
  }

  private show(l: Lesson, name = '') {
    if (!this.free(l)) return
    this.words.textContent = lessonText(l, this.touch, this.narrow(), name)
    this.el.dataset.lesson = l
    this.el.classList.toggle('hint', l !== 'welcome')
    this.el.hidden = false
    // A map too short for the first-visit line never shows it (style.css): it waits for a visit that does. A lesson
    // shows on any map, docked over its top.
    if (!this.el.getClientRects().length) { this.el.hidden = true; return }
    this.showing = l
    if (l !== 'welcome') { this.keep(l); clearTimeout(this.timer); this.timer = window.setTimeout(() => { if (this.showing === l) this.end(false) }, LESSON_MS) }
  }

  private keep(l: Lesson) {
    this.taught.add(l)
    try { localStorage.setItem(KEY, JSON.stringify([...this.taught])) } catch { /* this visit only */ }
  }

  /** Puts the line away; the first-visit line is taught once it is closed or the map is zoomed (`done`). */
  private end(done: boolean) {
    const l = this.showing
    if (!l) return
    if (l === 'welcome' && done) this.keep('welcome')
    if (l === 'welcome' && !done) return
    this.showing = null
    this.el.hidden = true
    clearTimeout(this.timer)
  }

  /** Lesson `l`'s gesture was made: its line goes (and the first-visit line is taught). */
  did(l: Lesson) { if (this.showing === l) this.end(true) }

  /** A card was selected: one that can be gone into (not the place already) teaches how. */
  selected(name: string, canGoIn: boolean) { if (canGoIn) this.show('go-in', name) }

  /** The view's place is `depth` levels in (1 a product, 2 a column, 3 an epic, 4 an item). */
  placed(depth: number) {
    if (depth > this.depth) { this.did('go-in'); this.did('welcome') }
    if (depth < this.depth) this.did('step-out')
    this.depth = depth
    if (depth >= 3) this.show('step-out')
  }

  /** An item opened with its quotes on its face. */
  opened() { this.show('read-quote') }

  /** The reader opened from a quote. */
  read() { this.did('read-quote') }

  /** The zooming gestures the first-visit line teaches, wherever they are made on the map. */
  private watch() {
    const stage = document.getElementById('stage')!
    const zoomed = () => this.did('welcome')
    stage.addEventListener('wheel', zoomed, { passive: true, capture: true })
    stage.addEventListener('dblclick', zoomed, { capture: true })
    const down = new Map<number, number>()
    let lastTap = 0
    stage.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return
      down.set(e.pointerId, e.timeStamp)
      if (down.size >= 2) zoomed()
      else { if (e.timeStamp - lastTap < 350) zoomed(); lastTap = e.timeStamp }
    }, { capture: true, passive: true })
    const up = (e: PointerEvent) => down.delete(e.pointerId)
    stage.addEventListener('pointerup', up, { capture: true, passive: true })
    stage.addEventListener('pointercancel', up, { capture: true, passive: true })
    addEventListener('keydown', e => {
      if (e.target !== document.getElementById('canvas')) return
      if (['+', '=', '-', '_', 'Enter'].includes(e.key)) zoomed()
      if (e.key === 'Escape') this.did('step-out')
    }, { capture: true })
    document.getElementById('zoom-fit')?.addEventListener('click', () => this.did('step-out'))
  }
}
