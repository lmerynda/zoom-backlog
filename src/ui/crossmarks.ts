// A link to another product's item, at ordinary zoom (Astra 6.3, rank 8): never an arrow across the portfolio, but a
// named destination on the card where it is drawn readable ("waits on Atlas Payments: Document ledger"), one click to
// travel there. The whole route is drawn only on request (Follow blockers, across products: ui/follow.ts). A DOM layer
// over the canvas, placed each frame from the renderer's boxes; it hides while a route or a trail is laid out.
import { Deps, type Dep } from '../core/deps.ts'
import type { ProductState } from '../core/types.ts'
import { itemId } from '../model.ts'
import { h } from './dom.ts'

type Box = [number, number, number, number]

/** One card's marker: which way the link runs, the item at its far end, and how many more such links the card has. */
export interface CrossMark { node: string; way: 'waits on' | 'blocks'; dest: Dep; more: number }

/** Every open item's link across products, the first per card: what it waits on before what it blocks. */
export function crossMarks(states: Iterable<ProductState>): CrossMark[] {
  const all = [...states], deps = new Deps(all), out: CrossMark[] = []
  for (const st of all) for (const it of st.items) {
    const d = deps.find(st.product.id, it.id)!
    const away = (x: Dep) => x.st.product.id !== st.product.id
    const waits = deps.openBlockers(d).filter(away), blocks = deps.openDependents(d).filter(away)
    if (!waits.length && !blocks.length) continue
    out.push(waits.length ? { node: itemId(it.id), way: 'waits on', dest: waits[0], more: waits.length + blocks.length - 1 } : { node: itemId(it.id), way: 'blocks', dest: blocks[0], more: blocks.length - 1 })
  }
  return out
}

/** The words a marker says in `room` px at 12 px: its product and item, else its product alone. */
export function markWords(m: CrossMark, measure: (s: string) => number, room: number): { dest: string; title: string } {
  const full = `${m.dest.st.product.name}: ${m.dest.it.title}`, more = m.more ? ` +${m.more}` : ''
  const title = `${m.way} ${full}${more}`
  return { dest: measure(`${m.way} ${full}${more}`) + 34 <= room ? `${full}${more}` : `${m.dest.st.product.name}${more}`, title }
}

/** The narrowest card a marker is put on, in px: below it the card's own words need the room. */
export const MARK_CARD_PX = 170

export interface CrossHost {
  stage: HTMLElement
  states(): Iterable<ProductState>
  /** Card `node` as itself on the map now (not the card holding it), in stage px; null where it is not drawn so. */
  rect(node: string): Box | null
  go(node: string): void
}

/** The layer: rebuilt when the backlog changes (`reset`), placed on every frame the view moved. */
export class CrossLayer {
  private root = h('div', { class: 'cross-marks' })
  private marks: CrossMark[] = []
  private last = ''
  private ctx = document.createElement('canvas').getContext('2d')!
  private host: CrossHost
  constructor(host: CrossHost) {
    this.host = host
    host.stage.append(this.root)
    this.ctx.font = '600 12px Bahnschrift, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif'
    this.reset()
    const frame = () => { this.place(); requestAnimationFrame(frame) }
    requestAnimationFrame(frame)
  }

  reset() { this.marks = crossMarks(this.host.states()); this.last = '' }

  /** The markers on screen now, for tests: each card's node and its words. */
  shown(): { node: string; text: string }[] { return [...this.root.children].map(e => ({ node: (e as HTMLElement).dataset.node!, text: (e as HTMLElement).innerText })) }

  private place() {
    const W = this.host.stage.clientWidth, H = this.host.stage.clientHeight
    const at = this.marks.map(m => {
      const r = this.host.rect(m.node)
      // On the card's foot, at its right, where its own words leave room: only on a card wide enough and on the map.
      return r && r[2] >= MARK_CARD_PX && r[0] >= 0 && r[0] + r[2] <= W && r[1] + r[3] - 4 > 0 && r[1] + r[3] < H - 8 ? r : null
    })
    const key = at.map(r => (r ? r.map(Math.round).join(',') : '')).join('|')
    if (key === this.last) return
    this.last = key
    const measure = (s: string) => this.ctx.measureText(s).width
    this.root.replaceChildren(...this.marks.flatMap((m, k) => {
      const r = at[k]
      if (!r) return []
      const room = r[2] - 16, words = markWords(m, measure, room)
      return [h('button', { type: 'button', class: 'cross-mark', 'data-node': m.node, 'data-dest': itemId(m.dest.it.id), title: `${words.title}: go there`,
        style: `left:${r[0] + r[2] - 8}px;top:${r[1] + r[3]}px;--w:${room}px`, onclick: () => this.host.go(itemId(m.dest.it.id)) },
        h('span', { class: 'cm-way' }, m.way), h('span', { class: 'cm-dest' }, words.dest), h('span', { 'aria-hidden': 'true' }, '↗'))]
    }))
  }
}
