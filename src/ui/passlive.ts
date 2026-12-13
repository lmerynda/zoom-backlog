// A groom pass as it arrives, read honestly from the live event stream: while changes carrying a run id come in and that
// run has not yet marked its sources groomed, a small indicator over the map says the groomer is working ("Groomer is
// updating Identity, 3 changes so far"); the run ends at its source.groomed, or after QUIET_MS with no change of it. Then
// a review chip stays until you review the pass on the map or dismiss it.
import type { Change, ProductId } from '../core/types.ts'
import { h } from './dom.ts'
import { passOf } from './passes.ts'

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

  constructor(stage: HTMLElement, nameOf: (pid: ProductId) => string, review: (pid: ProductId, seqs: number[]) => void) {
    this.nameOf = nameOf; this.review = review
    this.el = h('div', { id: 'pass-chip', class: 'float', role: 'status', hidden: true })
    stage.append(this.el)
  }

  /** A product's fresh changes, as the live stream brought them. */
  see(productId: ProductId, fresh: Change[]) {
    const now = performance.now()
    for (const r of watchRuns(this.runs, productId, fresh, now)) if (r.ended) this.finish(r)
    this.show()
  }

  private finish(r: Run) {
    if (!this.done.includes(r)) this.done.push(r)
    this.runs.delete(`${r.productId}\u0000${r.runId}`)
  }

  /** The runs still arriving. */
  private arriving() { return [...this.runs.values()].filter(r => !r.ended) }

  private show() {
    clearTimeout(this.timer)
    const now = performance.now(), going = this.arriving()
    // A run with no change for QUIET_MS has ended as far as anyone can tell.
    for (const r of going) if (now - r.last >= QUIET_MS) { r.ended = true; this.finish(r) }
    const still = this.arriving()
    if (still.length) {
      const r = still.at(-1)!
      this.el.className = 'float working'
      this.el.replaceChildren(h('span', { class: 'pulse', 'aria-hidden': 'true' }), h('span', { class: 'what' }, 'Groomer is updating ', h('b', null, this.nameOf(r.productId)), `, ${changes(r.seqs.length)} so far`))
      this.el.hidden = false
      this.timer = window.setTimeout(() => this.show(), Math.max(200, QUIET_MS - (now - Math.max(...still.map(x => x.last)))))
      return
    }
    const r = this.done.at(-1)
    if (!r) { this.el.hidden = true; this.el.replaceChildren(); return }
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
