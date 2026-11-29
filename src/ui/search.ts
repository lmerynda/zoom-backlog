// Search: tiered fuzzy matching (the spike's `match`) over every card's name, then item summaries.
import { match } from '../zoom/logic.ts'
import type { Backlog } from '../model.ts'
import { clear, h } from './dom.ts'

export interface Hit { id: string; score: number }

const KIND_WORD: Record<string, string> = { product: 'Product', horizon: 'Horizon', done: 'Done', epic: 'Epic', item: 'Item' }

export function search(bl: Backlog, query: string, limit = 12): Hit[] {
  const q = query.trim()
  if (!q) return []
  const out: Hit[] = []
  bl.data.forEach((d, i) => {
    if (!i) return
    let s = Math.max(match(q, d.title), d.goal ? match(q, d.goal) - 30 : -1)
    if (s < 0 && d.itemId && q.length >= 3) {
      const it = bl.states.get(d.productId!)?.items.find(x => x.id === d.itemId)
      if (it?.summary.toLowerCase().includes(q.toLowerCase())) s = 5
    }
    if (s >= 0) out.push({ id: d.id, score: s })
  })
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** The overlay: type to filter, arrows to move, Enter to go, Escape to close. */
export class SearchBox {
  private el = h('div', { id: 'search', role: 'dialog', 'aria-label': 'Search', hidden: true })
  private input = h('input', { type: 'text', placeholder: 'Search products, horizons, epics, items', 'aria-label': 'Search' })
  private list = h('ul', { class: 'results', role: 'listbox' })
  private hits: Hit[] = []
  private at = 0

  private bl: () => Backlog
  private onPick: (id: string) => void

  constructor(bl: () => Backlog, onPick: (id: string) => void) {
    this.bl = bl; this.onPick = onPick
    this.el.append(this.input, this.list)
    document.body.append(this.el)
    this.input.addEventListener('input', () => { this.hits = search(this.bl(), this.input.value); this.at = 0; this.render() })
    this.input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { this.at = Math.min(this.hits.length - 1, this.at + 1); this.render(); e.preventDefault() }
      else if (e.key === 'ArrowUp') { this.at = Math.max(0, this.at - 1); this.render(); e.preventDefault() }
      else if (e.key === 'Enter') { const hit = this.hits[this.at]; if (hit) this.pick(hit.id); e.preventDefault() }
    })
  }

  get isOpen() { return !this.el.hidden }

  open() {
    this.el.hidden = false
    this.input.value = ''
    this.hits = []
    this.render()
    this.input.focus()
  }

  close() { this.el.hidden = true }

  private pick(id: string) { this.close(); this.onPick(id) }

  private render() {
    clear(this.list)
    const bl = this.bl()
    if (this.input.value.trim() && !this.hits.length) this.list.append(h('li', { class: 'muted empty' }, 'Nothing matches.'))
    this.hits.forEach((hit, k) => {
      const d = bl.data[bl.tree.byId.get(hit.id)!]
      const where = d.productId ? bl.products.find(p => p.id === d.productId)?.name : ''
      this.list.append(h('li', { role: 'option', class: k === this.at ? 'on' : '', 'aria-selected': k === this.at, onclick: () => this.pick(hit.id) },
        h('span', { class: `dot tone-${d.tone}` }), h('span', { class: 'r-title' }, d.title), h('span', { class: 'muted' }, [KIND_WORD[d.kind], d.kind !== 'product' ? where : ''].filter(Boolean).join(', '))))
    })
  }
}
