// Search: tiered fuzzy matching (the spike's `match`) over every card's name, then the evidence: the quotes a card
// cites, item summaries and the titles of the material a product holds.
import { match } from '../zoom/logic.ts'
import { productNodeId, type Backlog } from '../model.ts'
import type { Evidence } from '../core/types.ts'
import { clear, h } from './dom.ts'
import { focusFound, focusInPanel, markFound } from './details.ts'

/** Where a hit was found when it is not a card's own name: the text, the hit at [at, at + len), and what it is. */
export interface Found { kind: 'quote' | 'summary' | 'goal' | 'source'; text: string; at: number; len: number; sourceId?: string; from?: number }
export interface Hit { id: string; score: number; found?: Found }

const KIND_WORD: Record<string, string> = { product: 'Product', horizon: 'Horizon', done: 'Done', epic: 'Epic', item: 'Item' }

/** A quote's words beat a name that only matches letter by letter (fuzzy scores stay under 20). */
const QUOTE_SCORE = 20

/**
 * Where a query of three or more letters sits in a text: the whole query, or else, when every word of it is there,
 * its longest word. Null when the text does not hold it.
 */
export function locate(text: string, query: string): { at: number; len: number } | null {
  const q = query.trim().toLowerCase(), t = text.toLowerCase()
  if (q.length < 3) return null
  const i = t.indexOf(q)
  if (i >= 0) return { at: i, len: q.length }
  const ws = q.split(/\s+/)
  if (ws.length < 2 || !ws.every(w => t.includes(w))) return null
  const w = ws.reduce((a, b) => (b.length > a.length ? b : a))
  return { at: t.indexOf(w), len: w.length }
}

/**
 * The words around a hit as [before, hit, after]: up to about `room` characters before it, cut at a word with an
 * ellipsis, so the hit is near the start of a one-line snippet; the end is left to the line's own ellipsis.
 */
export function snippet(text: string, at: number, len: number, room = 24): [string, string, string] {
  let from = 0
  if (at > room) {
    const sp = text.indexOf(' ', at - room)
    from = sp >= 0 && sp < at ? sp + 1 : at - room
  }
  return [(from > 0 ? '…' : '') + text.slice(from, at), text.slice(at, at + len), text.slice(at + len)]
}

/** Every card that matches, best first; then the material whose title matches, as rows of their own. */
export function search(bl: Backlog, query: string): Hit[] {
  const q = query.trim()
  if (!q) return []
  const out: Hit[] = []
  const qw = q.toLowerCase().split(/\s+/)
  /** The quotes a card stands on: an item's evidence, a week's or month's plan's. */
  const quotesOf = (d: Backlog['data'][number]): Evidence[] => {
    const st = d.productId ? bl.states.get(d.productId) : undefined
    if (!st) return []
    if (d.itemId) return st.items.find(x => x.id === d.itemId)?.evidence ?? []
    if (d.kind === 'horizon' && (d.horizon === 'week' || d.horizon === 'month')) return st.plans[d.horizon]?.evidence ?? []
    return []
  }
  bl.data.forEach((d, i) => {
    // An epic drawn in several horizons is listed once, by its home card.
    if (!i || (d as { copyOf?: string | null }).copyOf) return
    const byTitle = match(q, d.title), byGoal = d.goal ? match(q, d.goal) - 30 : -1
    let s = Math.max(byTitle, byGoal)
    // A horizon found by its goal, not its name, shows the goal line ("This month" for "sync" said nothing of why).
    let found: Found | undefined = byGoal > byTitle && byGoal >= 0 ? { kind: 'goal', text: d.goal!, ...(locate(d.goal!, q) ?? { at: 0, len: 0 }) } : undefined
    // Words read against where a card sits and its name together ("Atlas Payments Q3 2027"): every word is found,
    // and the card whose own name holds more of them ranks first (the quarter before the items inside it).
    if (qw.length > 1) {
      const title = d.title.toLowerCase(), hay = `${wherePath(bl, d.id).toLowerCase()} ${title}`
      if (qw.every(w => hay.includes(w))) { const by = 50 + (10 * qw.filter(w => title.includes(w)).length) / qw.length; if (by > s) { s = by; found = undefined } }
    }
    if (s < QUOTE_SCORE) {
      for (const ev of quotesOf(d)) {
        const m = locate(ev.quote, q)
        if (m) { s = QUOTE_SCORE; found = { kind: 'quote', text: ev.quote, ...m, sourceId: ev.sourceId, from: ev.from }; break }
      }
    }
    if (s < 0 && d.itemId) {
      const it = bl.states.get(d.productId!)?.items.find(x => x.id === d.itemId)
      const m = it && locate(it.summary, q)
      if (it && m) { s = 5; found = { kind: 'summary', text: it.summary, ...m } }
    }
    if (s >= 0) out.push(found ? { id: d.id, score: s, found } : { id: d.id, score: s })
  })
  // Material by its title ("Planning call"): a row for the source, which goes to its product's Material list.
  if (q.length >= 3) for (const [pid, st] of bl.states) {
    const card = productNodeId(pid)
    if (!bl.tree.byId.has(card)) continue
    for (const src of st.sources) {
      const m = match(q, src.title)
      if (m < 40) continue
      const at = locate(src.title, q) ?? { at: 0, len: 0 }
      out.push({ id: card, score: m - 40, found: { kind: 'source', text: src.title, ...at, sourceId: src.id } })
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

/** What a hit names: its card, and where on it the words were found (a quote's source and line, a source). */
export const hitKey = (x: Hit) => [x.id, x.found?.kind ?? '', x.found?.sourceId ?? '', x.found?.from ?? ''].join('\n')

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
      if (e.key === 'ArrowDown') { this.at = Math.max(0, Math.min(this.hits.length - 1, this.at + 1)); this.render(); e.preventDefault() }
      else if (e.key === 'ArrowUp') { this.at = Math.max(0, this.at - 1); this.render(); e.preventDefault() }
      else if (e.key === 'Enter') { const hit = this.hits[this.at]; if (hit) void this.pick(hit); e.preventDefault() }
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

  /**
   * The backlog changed under an open search (a groomer's change, another tab's): the query is run again, the active
   * option kept by what it names where it still matches, and the list, the count and the active option change together;
   * the last match gone, "Nothing matches." (1440: a dropped item stayed listed, Down emptied the list under "1 match").
   */
  refresh() {
    if (!this.isOpen || !this.input.value.trim()) return
    const was = this.hits[this.at]
    this.found = search(this.bl(), this.input.value)
    this.hits = this.found.slice(0, SHOWN)
    const k = was ? this.hits.findIndex(x => hitKey(x) === hitKey(was)) : -1
    this.at = k >= 0 ? k : Math.max(0, Math.min(this.at, this.hits.length - 1))
    this.render()
  }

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

  /**
   * Goes to the hit's card; a quote or a source found there is lit in Details. Material found by its title opens in
   * the reader at once, from its own button in Details' Material list, so Close gives focus back to that button.
   */
  private async pick(hit: Hit) {
    this.opener = null
    this.close(false)
    const f = hit.found
    if (f?.sourceId) markFound(hit.id, f.sourceId, f.kind === 'quote' ? f.from ?? null : null)
    if (f?.kind !== 'source' && f?.kind !== 'quote') { this.onPick(hit.id); return }
    // On a phone, Details is in the sheet: it opens first, so the quote or the material's button is in sight there (and
    // when the reader closes). (The page's layout module is loaded here, not at the top: it reads the page as it loads,
    // and search's own tests have none.)
    const { openSheet, PHONE } = await import('./layout.ts')
    if (matchMedia(PHONE).matches) openSheet('details')
    this.onPick(hit.id)
    // A quote found goes to the quote: its button whole in sight in Details and focused, so Enter opens the cited line
    // (at 320 it was 12 Tabs away at y 1041; at 200% focus sat on the heading at y -285).
    if (f.kind === 'quote') { focusFound(document.querySelector<HTMLElement>('#details')!); return }
    const button = document.querySelector<HTMLElement>(`#details .sources button[data-source="${CSS.escape(f.sourceId!)}"]`)
    // Its row whole in sight (kind, date, pill), as fly's focus on the heading scrolled Details back to its top.
    focusInPanel(button, button?.closest('li') ?? undefined)
    button?.click()
  }

  private render() {
    clear(this.list)
    const bl = this.bl()
    if (this.input.value.trim() && !this.hits.length) this.list.append(h('li', { class: 'muted empty', role: 'presentation' }, 'Nothing matches.'))
    this.hits.forEach((hit, k) => {
      const d = bl.data[bl.tree.byId.get(hit.id)!]
      const f = hit.found
      // A source is listed by its own title, in the product that holds it.
      const name = f?.kind === 'source' ? f.text : d.title
      const where = f?.kind === 'source' ? `Material, ${d.title}` : [KIND_WORD[d.kind], wherePath(bl, hit.id)].filter(Boolean).join(', ')
      // A hit in a quote or a summary shows the words around it under the row's name, the hit marked.
      const snip = f && f.kind !== 'source' ? snippet(f.text, f.at, f.len) : null
      const open = f?.kind === 'quote' ? '“' : '', shut = f?.kind === 'quote' ? '”' : ''
      const said = snip ? `, ${f!.kind}: ${open}${f!.text}${shut}` : ''
      // A long name or path ends in an ellipsis; the row's tooltip and its accessible name hold both whole.
      this.list.append(h('li', { role: 'option', id: `search-opt-${k}`, class: [k === this.at ? 'on' : '', snip ? 'snip' : ''].filter(Boolean).join(' '), 'aria-selected': k === this.at, 'aria-label': `${name}, ${where}${said}`, title: `${name}: ${where}${said}`, onclick: () => void this.pick(hit) },
        h('span', { class: `dot tone-${d.tone}` }), h('span', { class: 'r-title' }, name), h('span', { class: 'r-where' }, where),
        snip && h('span', { class: `r-snip in-${f!.kind}` }, open + snip[0], h('mark', null, snip[1]), snip[2] + shut)))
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
    const rows = [...l.querySelectorAll('li')]
    if (!rows.length) return
    const over = Math.max(0, this.el.getBoundingClientRect().bottom + 12 - (visualViewport?.height ?? innerHeight))
    const s = getComputedStyle(l), pad = parseFloat(s.paddingTop) + parseFloat(s.paddingBottom)
    // Rows differ in height (a snippet adds a line): count the whole ones that fit, from the top.
    const room = l.clientHeight - pad - over
    let sum = 0
    for (const r of rows) { if (sum + r.offsetHeight > room + 0.5) break; sum += r.offsetHeight }
    if (over > 0 || sum + pad < l.clientHeight - 0.5) l.style.maxHeight = `${Math.max(rows[0].offsetHeight, sum) + pad}px`
  }
}
