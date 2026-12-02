// Search: tiered fuzzy matching (the spike's `match`) over every card's name, then item summaries.
import { match } from '../zoom/logic.ts'
import type { Backlog } from '../model.ts'
import { clear, h } from './dom.ts'

export interface Hit { id: string; score: number }

const KIND_WORD: Record<string, string> = { product: 'Product', horizon: 'Horizon', done: 'Done', epic: 'Epic', item: 'Item' }

/** Every card that matches, best first. */
export function search(bl: Backlog, query: string): Hit[] {
  const q = query.trim()
  if (!q) return []
  const out: Hit[] = []
  const qw = q.toLowerCase().split(/\s+/)
  bl.data.forEach((d, i) => {
    // An epic drawn in several horizons is listed once, by its home card.
    if (!i || (d as { copyOf?: string | null }).copyOf) return
    let s = Math.max(match(q, d.title), d.goal ? match(q, d.goal) - 30 : -1)
    // Words read against where a card sits and its name together ("Atlas Payments Q3 2027"): every word is found,
    // and the card whose own name holds more of them ranks first (the quarter before the items inside it).
    if (qw.length > 1) {
      const title = d.title.toLowerCase(), hay = `${wherePath(bl, d.id).toLowerCase()} ${title}`
      if (qw.every(w => hay.includes(w))) s = Math.max(s, 50 + (10 * qw.filter(w => title.includes(w)).length) / qw.length)
    }
    if (s < 0 && d.itemId && q.length >= 3) {
      const it = bl.states.get(d.productId!)?.items.find(x => x.id === d.itemId)
      if (it?.summary.toLowerCase().includes(q.toLowerCase())) s = 5
    }
    if (s >= 0) out.push({ id: d.id, score: s })
  })
  return out.sort((a, b) => b.score - a.score)
}

/** How many results the list holds; the count line says how many more matched. */
export const SHOWN = 30

/** The count line under the results: how many matched, and how many of them the list holds. */
export function countWords(total: number, shown = SHOWN): string {
  if (total <= shown) return total === 1 ? '1 match' : `${total} matches`
  return `${shown} of ${total} matches shown. Type more to narrow.`
}

/** Where a card sits, its holders from the product down ("Harbor Notes › This week"), so same-named cards tell apart. */
export function wherePath(bl: Backlog, id: string): string {
  const t = bl.tree, out: string[] = []
  const i = t.byId.get(id)
  if (i == null) return ''
  for (let a = t.parent[i]; a > 0; a = t.parent[a]) out.unshift(bl.data[a].title)
  return out.join(' › ')
}

/**
 * The overlay, a combobox: type to filter, arrows to move the active option, Enter to go, Escape or Tab to
 * close with focus back where it was; a press outside closes it too.
 */
export class SearchBox {
  private el = h('div', { id: 'search', role: 'dialog', 'aria-label': 'Search', hidden: true })
  private list = h('ul', { class: 'results', role: 'listbox', id: 'search-results', 'aria-label': 'Results' })
  private input = h('input', { type: 'text', placeholder: 'Search products, horizons, epics, items', 'aria-label': 'Search', role: 'combobox', 'aria-controls': 'search-results', 'aria-expanded': false, 'aria-autocomplete': 'list' })
  private count = h('p', { class: 'r-count', role: 'status', hidden: true })
  /** Every match, and the part of them the list shows. */
  private found: Hit[] = []
  private hits: Hit[] = []
  private at = 0
  /** What had focus before the search opened; cancelling gives it back. */
  private opener: HTMLElement | null = null

  private bl: () => Backlog
  private onPick: (id: string) => void

  constructor(bl: () => Backlog, onPick: (id: string) => void) {
    this.bl = bl; this.onPick = onPick
    // Close is for touch, where there is no Escape key; a press outside closes too.
    const close = h('button', { class: 'quiet small', type: 'button', 'data-act': 'close-search', 'aria-label': 'Close search', onclick: () => this.close() }, 'Close')
    this.el.append(h('div', { class: 'search-head' }, this.input, close), this.list, this.count)
    document.body.append(this.el)
    // The panel ends inside the viewport (a soft keyboard shrinks it): the list gives up whole rows to fit.
    const refit = () => { if (this.isOpen) { this.fit(); this.showActive() } }
    addEventListener('resize', refit)
    visualViewport?.addEventListener('resize', refit)
    this.input.addEventListener('input', () => { this.found = search(this.bl(), this.input.value); this.hits = this.found.slice(0, SHOWN); this.at = 0; this.render() })
    this.input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { this.at = Math.min(this.hits.length - 1, this.at + 1); this.render(); e.preventDefault() }
      else if (e.key === 'ArrowUp') { this.at = Math.max(0, this.at - 1); this.render(); e.preventDefault() }
      else if (e.key === 'Enter') { const hit = this.hits[this.at]; if (hit) this.pick(hit.id); e.preventDefault() }
      else if (e.key === 'Tab') { e.preventDefault(); this.close() }
    })
    // A press on the map that closes the search only closes it: it does not also select a card or open a quote.
    document.addEventListener('pointerdown', e => {
      if (!this.isOpen || this.el.contains(e.target as Node)) return
      this.close(false)
      if ((e.target as HTMLElement).id === 'canvas') e.stopPropagation()
    }, true)
  }

  get isOpen() { return !this.el.hidden }

  open() {
    if (!this.isOpen) { const a = document.activeElement as HTMLElement | null; this.opener = a && a !== document.body ? a : null }
    this.el.hidden = false
    this.input.value = ''
    this.hits = this.found = []
    this.render()
    this.input.focus()
  }

  /** Closes the search; with `restore`, focus goes back to what opened it. */
  close(restore = true) {
    this.el.hidden = true
    this.input.setAttribute('aria-expanded', 'false')
    this.input.removeAttribute('aria-activedescendant')
    const o = this.opener
    this.opener = null
    if (restore && o?.isConnected) o.focus({ preventScroll: true })
  }

  private pick(id: string) { this.opener = null; this.close(false); this.onPick(id) }

  private render() {
    clear(this.list)
    const bl = this.bl()
    if (this.input.value.trim() && !this.hits.length) this.list.append(h('li', { class: 'muted empty', role: 'presentation' }, 'Nothing matches.'))
    this.hits.forEach((hit, k) => {
      const d = bl.data[bl.tree.byId.get(hit.id)!]
      const where = [KIND_WORD[d.kind], wherePath(bl, hit.id)].filter(Boolean).join(', ')
      // A long name or path ends in an ellipsis; the row's tooltip and its accessible name hold both whole.
      this.list.append(h('li', { role: 'option', id: `search-opt-${k}`, class: k === this.at ? 'on' : '', 'aria-selected': k === this.at, 'aria-label': `${d.title}, ${where}`, title: `${d.title}: ${where}`, onclick: () => this.pick(hit.id) },
        h('span', { class: `dot tone-${d.tone}` }), h('span', { class: 'r-title' }, d.title), h('span', { class: 'r-where' }, where)))
    })
    this.count.textContent = countWords(this.found.length)
    this.count.hidden = !this.found.length
    this.input.setAttribute('aria-expanded', String(this.hits.length > 0))
    this.fit()
    if (this.hits.length) {
      this.input.setAttribute('aria-activedescendant', `search-opt-${this.at}`)
      this.showActive()
    }
    else this.input.removeAttribute('aria-activedescendant')
  }

  /** The active option is always in sight: the list scrolls the least it can to show it. */
  private showActive() { this.list.querySelector<HTMLElement>('li.on')?.scrollIntoView({ block: 'nearest' }) }

  /**
   * On a short screen (200% zoom, a phone with its keyboard up) the input and the count stay on screen and the
   * list holds as many whole rows as fit between them, 12 px above the viewport's foot; only the list scrolls.
   */
  private fit() {
    const l = this.list
    l.style.maxHeight = ''
    const row = l.querySelector('li')?.offsetHeight
    if (!row) return
    const over = this.el.getBoundingClientRect().bottom + 12 - (visualViewport?.height ?? innerHeight)
    if (over <= 0) return
    const s = getComputedStyle(l), pad = parseFloat(s.paddingTop) + parseFloat(s.paddingBottom)
    l.style.maxHeight = `${Math.max(1, Math.floor((l.clientHeight - pad - over) / row)) * row + pad}px`
  }
}
