// A groom pass as it arrives, read honestly from the live event stream: while changes carrying a run id come in and that
// run has not yet marked its sources groomed, a small indicator over the map says the groomer is working ("Groomer is
// updating Identity, 3 changes so far"); the run ends at its source.groomed, or after QUIET_MS with no change of it. Then
// a review chip stays until you review the pass on the map or dismiss it. A first plan's pass is told as a story instead
// (ui/firstrun.ts Origins), once whole: `ended` hands each finished run to the app, which takes it or leaves it to the chip.
// The chip is a live voice (ui/stage.ts): it gives way to that story, takes over from a live notice, and is hidden while
// history shows, coming back after.
import type { Change, ProductId } from '../core/types.ts'
import { h } from './dom.ts'
import { passOf } from './passes.ts'
import { quiet, speak, voice } from './stage.ts'

/** How long a run may go without a change before it is taken as ended, in ms. */
export const QUIET_MS = 8000

/** A run the page has watched arrive: its product, run id and changes, and whether it has ended. */
export interface Run { productId: ProductId; runId: string; seqs: number[]; ended: boolean; last: number }

/**
 * Folds fresh changes into the runs watched: a groomer change with a run id joins its run (a new run starts for an id not
 * seen), a change that marks sources groomed ends it. Returns the runs that changed.
 */
export function watchRuns(runs: Map<string, Run>, productId: ProductId, fresh: Change[], now: number): Run[] {
  const touched = new Set<Run>()
  for (const c of fresh) {
    const runId = passOf(c)
    if (!runId) continue
    const key = `${productId}\u0000${runId}`
    let r = runs.get(key)
    if (!r || r.ended) { r = { productId, runId, seqs: [], ended: false, last: now }; runs.set(key, r) }
    if (!r.seqs.includes(c.seq)) r.seqs.push(c.seq)
    r.last = now
    if (c.ops.some(op => op.op === 'source.groomed')) r.ended = true
    touched.add(r)
  }
  return [...touched]
}

const changes = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`

export class PassWatch {
  private runs = new Map<string, Run>()
  private el: HTMLElement
  /** The runs that ended and wait for review, newest last. */
  private done: Run[] = []
  private timer = 0

  private nameOf: (pid: ProductId) => string
  private review: (pid: ProductId, seqs: number[]) => void
  private ended: (r: Run) => boolean

  /** `ended(r)`: run r has finished; true when the app tells it itself (a first plan's story), so no chip offers it. */
  constructor(stage: HTMLElement, nameOf: (pid: ProductId) => string, review: (pid: ProductId, seqs: number[]) => void, ended: (r: Run) => boolean) {
    this.nameOf = nameOf; this.review = review; this.ended = ended
    this.el = h('div', { id: 'pass-chip', class: 'float', role: 'status', hidden: true })
    stage.append(this.el)
    voice('chip', () => this.hide())
  }

  /** Whether change `seq` belongs to a pass still arriving for the product, from its first change: a first plan waits for its end. */
  arriving(productId: ProductId, seq: number): boolean {
    return [...this.runs.values()].some(r => r.productId === productId && !r.ended && r.seqs.includes(seq))
  }

  /** Whether change `seq` belongs to a pass of two changes or more still arriving: the chip, not a notice, says it. */
  tells(productId: ProductId, seq: number): boolean {
    return this.told().some(r => r.productId === productId && r.seqs.includes(seq))
  }

  /** Shows the chip again as it stands (history gone, a story put away). */
  resume() { this.show() }

  private hide() { this.el.hidden = true; this.el.replaceChildren() }

  /** A product's fresh changes, as the live stream brought them. */
  see(productId: ProductId, fresh: Change[]) {
    const now = performance.now()
    for (const r of watchRuns(this.runs, productId, fresh, now)) if (r.ended) this.finish(r)
    this.show()
  }

  private finish(r: Run) {
    this.runs.delete(`${r.productId}\u0000${r.runId}`)
    if (!this.done.includes(r) && r.seqs.length > 1 && !this.ended(r)) this.done.push(r)
  }

  /** The runs still arriving. */
  private going() { return [...this.runs.values()].filter(r => !r.ended) }

  /**
   * The passes the chip speaks for: two changes or more. A pass's first change is its own live notice, with Show (one
   * voice at a time, ui/stage.ts); a second makes it a pass, and the chip takes over from that notice.
   */
  private told() { return this.going().filter(r => r.seqs.length > 1) }

  private show() {
    clearTimeout(this.timer)
    const now = performance.now(), going = this.going()
    // A run with no change for QUIET_MS has ended as far as anyone can tell.
    for (const r of going) if (now - r.last >= QUIET_MS) { r.ended = true; this.finish(r) }
    const still = this.told()
    // Over history no live voice speaks, and under a louder one (a first plan's story) the chip waits: it shows again after.
    if ((still.length || this.done.length) && !speak('chip')) {
      this.hide()
      if (still.length) this.timer = window.setTimeout(() => this.show(), Math.max(200, QUIET_MS - (now - Math.max(...still.map(x => x.last)))))
      return
    }
    if (still.length) {
      const r = still.at(-1)!
      this.el.className = 'float working'
      this.el.replaceChildren(h('span', { class: 'pulse', 'aria-hidden': 'true' }), h('span', { class: 'what' }, 'Groomer is updating ', h('b', null, this.nameOf(r.productId)), `, ${changes(r.seqs.length)} so far`))
      this.el.hidden = false
      this.timer = window.setTimeout(() => this.show(), Math.max(200, QUIET_MS - (now - Math.max(...still.map(x => x.last)))))
      return
    }
    const r = this.done.at(-1)
    if (!r) { this.hide(); quiet('chip'); return }
    const others = this.done.length - 1
    this.el.className = 'float ready'
    this.el.replaceChildren(
      h('span', { class: 'what' }, h('b', null, this.nameOf(r.productId)), ` updated, ${changes(r.seqs.length)}${others ? `, and ${others} more ${others === 1 ? 'pass' : 'passes'}` : ''}`),
      h('button', { type: 'button', 'data-act': 'review-pass', onclick: () => { this.drop(r); this.review(r.productId, [...r.seqs].sort((a, b) => a - b)) } }, 'Review on map'),
      h('button', { type: 'button', class: 'x', 'data-act': 'dismiss-pass', 'aria-label': 'Dismiss', title: 'Dismiss', onclick: () => this.drop(r) }, '×'))
    this.el.hidden = false
  }

  private drop(r: Run) {
    this.done = this.done.filter(x => x !== r)
    this.show()
  }
}
