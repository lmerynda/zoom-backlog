// Search, a navigator: results grouped by kind (searchindex.ts ranks them), filter tabs, a scope, and a live preview of
// the active result (the quote in its meeting, an item's horizon and status) with Read meeting and Open on map. The
// arrow keys preview a result on the map without a step in history; Enter travels; Escape puts the view back.
import { api } from '../api.ts'
import { horizonName } from '../core/horizon.ts'
import type { Evidence, ProductId, SourceId } from '../core/types.ts'
import { windowText, type Backlog, type Quote } from '../model.ts'
import { focusFound, focusInPanel, markFound } from './details.ts'
import { headline } from './changes.ts'
import { clear, h, nodes, when } from './dom.ts'
import { citing, decisions, find, lineWords, sections, TABS, withoutSample, type Result, type Tab } from './searchindex.ts'
import { isSample, SAMPLE_LINES } from '../sample.ts'
import { meetingName } from '../trail.ts'

export { locate, wherePath } from './searchindex.ts'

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

/** How many results the list holds; the count line says how many more matched. */
export const SHOWN = 30

/** The count line under the results: how many matched, and how many of them the list holds. */
export function countWords(total: number, shown = SHOWN): string {
  if (total <= shown) return total === 1 ? '1 match' : `${total} matches`
  return `${shown} of ${total} matches shown. Type more to narrow.`
}

/** What the box needs from the app; main.ts implements it. */
export interface SearchHost {
  backlog(): Backlog
  /** The product the view is in, if any. */
  here(): ProductId | null
  phone(): boolean
  /** Goes to a card as a step Back returns from (from where the view was before any preview). */
  go(id: string): void
  /** Opens a source in the reader, at `ev`'s lines where given: lines `found` by search (nothing cites them) or cited by a card. */
  read(productId: ProductId, sourceId: SourceId, ev: Evidence | null, found: boolean): void
  /** Change `seq` of a product, its row in Changes in view. */
  change(productId: ProductId, seq: number): void
  /** Shows a card on the map, selected, as no step in history (the arrow keys' preview), whole below viewport y `top`. */
  peek(id: string, top: number): void
  /** Puts the view and the selection back where they were before the first peek. */
  unpeek(): void
}

/** Where the map is in sight beside the search, so the arrow keys preview on it; elsewhere the preview pane alone does. */
const MAP_PREVIEW = '(min-width: 1000px) and (min-height: 600px)'

// ----- source lines -----

/** Every source's lines, as loaded: sources never change once added, so each is read once. */
const loaded = new Map<string, string[]>()
const loading = new Set<string>()
const keyOf = (pid: ProductId, sid: SourceId) => `${pid}/${sid}`
const linesOf = (pid: ProductId, sid: SourceId) => loaded.get(keyOf(pid, sid))

/** Reads the lines of every source not read yet; `then` once some arrived. */
function loadLines(bl: Backlog, then: () => void) {
  const want: Promise<void>[] = []
  let got = false
  for (const [pid, st] of bl.states) for (const s of st.sources) {
    const k = keyOf(pid, s.id)
    if (loaded.has(k) || loading.has(k)) continue
    // The sample's meeting is bundled, never on the server: asking for it failed, and each failure re-ran the search,
    // which asked again, re-listing the results many times a second.
    if (isSample(pid)) { loaded.set(k, [...SAMPLE_LINES]); got = true; continue }
    loading.add(k)
    want.push(api.source(pid, s.id).then(src => { loaded.set(k, src.lines); got = true }, () => {}).finally(() => loading.delete(k)))
  }
  // Only what loaded runs the search again; a source that could not be read is not asked for in a loop.
  void Promise.all(want).then(() => { if (got) then() })
}

const STATUS_WORD = { open: 'Open', done: 'Done', dropped: 'Dropped' } as const

/** The first quote a card stands on: an item's evidence, a week's or month's plan's. */
function firstQuote(bl: Backlog, card: string): Quote | undefined {
  const n = bl.tree.byId.get(card)
  if (n == null) return undefined
  const d = bl.data[n]
  if (d.quotes[0]) return d.quotes[0]
  const st = d.productId ? bl.states.get(d.productId) : undefined
  const ev = d.kind === 'horizon' && (d.horizon === 'week' || d.horizon === 'month') ? st?.plans[d.horizon]?.evidence[0] : undefined
  return ev && { evidence: ev, source: st?.sources.find(x => x.id === ev.sourceId)?.title ?? 'Source' }
}

/**
 * The overlay, a dialog holding a combobox: type to find, the arrows move the active option (and preview it), Enter
 * goes, Escape or a press outside closes it with the view and focus back where they were. Tab moves through the
 * dialog's controls: the input, the scope, the tabs and the preview's buttons.
 */
export class SearchBox {
  private el = h('div', { id: 'search', role: 'dialog', 'aria-label': 'Search', hidden: true })
  private list = h('div', { class: 'results', role: 'listbox', id: 'search-results', 'aria-label': 'Results' })
  private input = h('input', { type: 'text', placeholder: 'Search what was said, items, goals, meetings, changes', 'aria-label': 'Search', role: 'combobox', 'aria-controls': 'search-results', 'aria-expanded': false, 'aria-autocomplete': 'list' })
  private scope = h('select', { class: 'scope', 'aria-label': 'Search in' })
  private tabs = h('div', { class: 's-tabs', role: 'tablist', 'aria-label': 'Show' })
  private pane = h('section', { class: 'preview', 'aria-label': 'Preview' })
  private count = h('p', { class: 'r-count', role: 'status', hidden: true })
  /** Every result for the query and scope; those the tab shows; the part of them listed. */
  private found: Result[] = []
  /** Whether the sample's results are listed though the search was opened outside it (Include the sample), and how many it holds now. */
  private withSample = false
  private inSample = 0
  private hits: Result[] = []
  private at = 0
  /**
   * The active option was chosen (an arrow, a tap): a refresh keeps it by what it names. Unchosen, the active option is
   * always the first: lines arriving after the first keystroke put an exact quote above a fuzzy name, and Enter went to
   * the fuzzy one it had kept (flaw 5).
   */
  private chosen = false
  private tab: Tab = 'all'
  /** The product the search was opened in: the scope's other choice. */
  private product: ProductId | null = null
  /** What had focus before the search opened; cancelling gives it back. */
  private opener: HTMLElement | null = null
  /** The map shows a preview: closing without going anywhere puts the view back. */
  private peeked = false
  private peekTimer = 0
  private host: SearchHost

  constructor(host: SearchHost) {
    this.host = host
    // Close is for touch, where there is no Escape key; a press outside closes too.
    const close = h('button', { class: 'quiet small', type: 'button', 'data-act': 'close-search', 'aria-label': 'Close search', onclick: () => this.close() }, 'Close')
    const hints = h('p', { class: 'r-keys', 'aria-hidden': 'true' }, h('kbd', null, '↑'), h('kbd', null, '↓'), ' preview  ', h('kbd', null, 'Enter'), ' go  ', h('kbd', null, 'Alt'), h('kbd', null, 'Enter'), ' read  ', h('kbd', null, 'Esc'), ' back')
    this.el.append(
      h('div', { class: 'search-head' }, h('span', { class: 'glass', 'aria-hidden': 'true' }, '⌕'), this.input, close),
      h('div', { class: 'search-bar' }, this.scope, this.tabs),
      h('div', { class: 'search-body' }, this.list, this.pane),
      h('div', { class: 'search-foot' }, this.count, hints))
    document.body.append(this.el)
    this.input.addEventListener('input', () => { this.at = 0; this.chosen = false; this.run() })
    this.scope.addEventListener('change', () => { this.at = 0; this.chosen = false; this.run(); this.input.focus() })
    this.input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { this.move(1); e.preventDefault() }
      else if (e.key === 'ArrowUp') { this.move(-1); e.preventDefault() }
      else if (e.key === 'Enter') { const r = this.hits[this.at]; if (r) void (e.altKey ? this.readMeeting(r) : this.travel(r)); e.preventDefault() }
    })
    this.el.addEventListener('keydown', e => {
      // The map's keys never act behind the search (a "/" on a tab reopened it empty); Escape is the app's, which closes it.
      if (e.key !== 'Escape') e.stopPropagation()
      if (e.key === 'Tab') this.cycle(e)
    })
    // A press on the map that closes the search only closes it: it does not also select a card or open a quote.
    document.addEventListener('pointerdown', e => {
      if (!this.isOpen || this.el.contains(e.target as Node)) return
      this.close(false)
      if ((e.target as HTMLElement).id === 'canvas') e.stopPropagation()
    }, true)
    // The phone's soft keyboard shrinks the visual viewport: the search fills what is left of it.
    const fit = () => this.el.style.setProperty('--vvh', `${visualViewport?.height ?? innerHeight}px`)
    visualViewport?.addEventListener('resize', fit)
    addEventListener('resize', fit)
    fit()
  }

  get isOpen() { return !this.el.hidden }

  /**
   * The backlog changed under an open search (a groomer's change, another tab's, new material): the query is run again,
   * the active option kept by what it names where it still matches, and the list, the count, the tabs and the preview
   * change together; the last match gone, "Nothing matches."
   */
  refresh() {
    if (!this.isOpen) return
    loadLines(this.host.backlog(), () => this.refresh())
    if (this.input.value.trim()) this.run(this.chosen ? this.hits[this.at]?.key : undefined)
  }

  open() {
    if (!this.isOpen) { const a = document.activeElement as HTMLElement | null; this.opener = a && a !== document.body ? a : null }
    this.product = this.host.here()
    const name = this.product ? this.host.backlog().states.get(this.product)?.product.name : null
    this.scope.replaceChildren(h('option', { value: '' }, 'Everywhere'), ...nodes([name && h('option', { value: this.product }, `In ${name}`)]))
    this.scope.hidden = !name
    this.el.hidden = false
    document.body.classList.add('searching')
    this.input.value = ''
    // Each search starts with the sample kept apart again.
    this.withSample = false
    this.tab = 'all'
    this.found = this.hits = []
    this.at = 0
    this.chosen = false
    this.render()
    this.input.focus()
    loadLines(this.host.backlog(), () => this.refresh())
  }

  /** Closes the search, the view put back where it was; with `restore`, focus goes back to what opened it. */
  close(restore = true) {
    if (!this.isOpen) return
    this.hide()
    if (this.peeked) { this.peeked = false; this.host.unpeek() }
    const o = this.opener
    this.opener = null
    if (restore && o?.isConnected) o.focus({ preventScroll: true })
  }

  private hide() {
    clearTimeout(this.peekTimer)
    this.el.hidden = true
    document.body.classList.remove('searching')
    this.input.setAttribute('aria-expanded', 'false')
    this.input.removeAttribute('aria-activedescendant')
  }

  /** Runs the query for the scope, keeping the active option on the result named `keep` where it is still found. */
  private run(keep?: string) {
    const all = find(this.host.backlog(), linesOf, { query: this.input.value, here: this.product, scope: this.scope.value || null })
    const { shown, apart } = withoutSample(all, this.withSample || isSample(this.product))
    this.found = shown
    this.inSample = apart
    this.show(keep)
  }

  /** The tab's results listed, in their sections' order (the order the arrows move in). */
  private show(keep?: string) {
    const groups = TABS.find(t => t.tab === this.tab)!.groups
    // One row per decision: a goal, its quote and the change that set it together (searchindex.ts decisions).
    const shown = decisions(this.found.filter(r => groups.includes(r.group))).slice(0, SHOWN)
    this.hits = sections(shown).flatMap(s => s.results)
    const k = keep ? this.hits.findIndex(r => r.key === keep) : -1
    this.at = k >= 0 ? k : this.chosen ? Math.max(0, Math.min(this.at, this.hits.length - 1)) : 0
    this.render()
  }

  private move(by: number) {
    if (!this.hits.length) return
    this.at = Math.max(0, Math.min(this.hits.length - 1, this.at + by))
    this.chosen = true
    this.render()
    // The map previews the result once the keys rest a moment, as no step in history (Escape puts it back).
    clearTimeout(this.peekTimer)
    if (!matchMedia(MAP_PREVIEW).matches) return
    const r = this.hits[this.at]
    this.peekTimer = window.setTimeout(() => { if (this.isOpen && this.hits[this.at] === r) { this.peeked = true; this.host.peek(r.card, this.el.getBoundingClientRect().bottom) } }, 140)
  }

  private setTab(tab: Tab) {
    this.tab = tab
    this.at = 0
    this.chosen = false
    this.show()
    this.tabs.querySelector<HTMLElement>(`[data-tab="${tab}"]`)?.focus()
  }

  /** Tab and Shift+Tab stay inside the search while it is open. */
  private cycle(e: KeyboardEvent) {
    const stops = [...this.el.querySelectorAll<HTMLElement>('input, select:not([hidden]), [role=tab][aria-selected=true], .preview button, [data-act="close-search"]')]
    const k = stops.indexOf(document.activeElement as HTMLElement)
    e.preventDefault()
    stops[k < 0 ? 0 : (k + (e.shiftKey ? stops.length - 1 : 1)) % stops.length]?.focus()
  }

  /**
   * Goes to the result: a card, flown to and named in Details; a quote, its card with the quote lit and focused; a line
   * nothing cites yet, its product with the reader open at the line; material, its product with the reader open; a
   * change, the card it touched with its row in Changes.
   */
  private async travel(r: Result, onMap = false) {
    this.opener = null
    this.peeked = false
    this.hide()
    const d = r.dest
    if (onMap && d.to !== 'quote') { this.host.go(r.card); return }
    if (d.to === 'card') { this.host.go(d.id); return }
    if (d.to === 'change') { this.host.go(d.id); this.host.change(d.productId, d.seq); return }
    if (d.to === 'line') { this.host.go(d.id); this.host.read(d.productId, d.sourceId, { sourceId: d.sourceId, from: d.line, to: d.line, quote: d.quote }, true); return }
    markFound(d.id, d.sourceId, d.to === 'quote' ? d.from : null)
    // On a phone, Details is in the sheet, and at 200% a pane behind the map: it opens first, so the quote or the
    // material's button is in sight there (and when the reader closes). (The page's layout module is loaded here, not at
    // the top: it reads the page as it loads, and search's own tests have none.)
    const { openSheet, ZOOMED } = await import('./layout.ts')
    if (this.host.phone() || matchMedia(ZOOMED).matches) openSheet('details')
    this.host.go(d.id)
    // Searching again already: nothing opens over it or takes its focus.
    if (this.isOpen) return
    // A quote found goes to the quote: its button whole in sight in Details and focused, so Enter opens the cited line.
    if (d.to === 'quote') { focusFound(document.querySelector<HTMLElement>('#details')!); return }
    const button = document.querySelector<HTMLElement>(`#details .sources button[data-source="${CSS.escape(d.sourceId)}"]`)
    // Its row whole in sight (kind, date, pill), as fly's focus on the heading scrolled Details back to its top.
    focusInPanel(button, button?.closest('li') ?? undefined)
    button?.click()
  }

  /** What Read meeting opens for a result: its passage, an item's or a goal's first quote, or a whole source. */
  private readable(r: Result): { productId: ProductId; sourceId: SourceId; ev: Evidence | null; found: boolean } | null {
    const d = r.dest
    if (d.to === 'line') return { productId: d.productId, sourceId: d.sourceId, ev: { sourceId: d.sourceId, from: d.line, to: d.line, quote: d.quote }, found: true }
    if (d.to === 'quote') return { productId: r.productId!, sourceId: d.sourceId, ev: { sourceId: d.sourceId, from: d.from, to: d.to2, quote: d.quote }, found: false }
    if (d.to === 'source') return { productId: d.productId, sourceId: d.sourceId, ev: null, found: false }
    const q = firstQuote(this.host.backlog(), r.card)
    return q && r.productId ? { productId: r.productId, sourceId: q.evidence.sourceId, ev: q.evidence, found: false } : null
  }

  private readMeeting(r: Result) {
    const what = this.readable(r)
    if (!what) return
    this.opener = null
    this.peeked = false
    this.hide()
    this.host.go(r.card)
    this.host.read(what.productId, what.sourceId, what.ev, what.found)
  }

  private render() {
    const bl = this.host.backlog()
    const q = this.input.value.trim()
    // The tabs, each with how many it holds.
    clear(this.tabs)
    for (const t of TABS) {
      const n = decisions(this.found.filter(r => t.groups.includes(r.group))).length, on = t.tab === this.tab
      this.tabs.append(h('button', { type: 'button', role: 'tab', 'data-tab': t.tab, 'aria-selected': on, 'aria-controls': 'search-results', tabindex: on ? 0 : -1, class: n || t.tab === 'all' ? '' : 'none',
        onclick: () => this.setTab(t.tab),
        onkeydown: (e: KeyboardEvent) => {
          const k = TABS.findIndex(x => x.tab === this.tab), by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
          if (by) { e.preventDefault(); this.setTab(TABS[(k + by + TABS.length) % TABS.length].tab) }
        } }, t.word, q ? h('span', { class: 'n' }, String(n)) : null))
    }
    clear(this.list)
    if (q && !this.hits.length) this.list.append(h('p', { class: 'muted empty' }, this.found.length ? 'Nothing of this kind matches.' : loading.size ? 'Reading the meetings…' : 'Nothing matches.'))
    let k = 0
    for (const s of sections(this.hits)) {
      const head = `search-sec-${s.section}`
      const group = h('ul', { role: 'group', 'aria-labelledby': head, class: `r-group sec-${s.section}` }, h('li', { role: 'presentation', class: 'r-head', id: head }, s.word))
      for (const r of s.results) group.append(this.row(bl, r, k++))
      this.list.append(group)
    }
    // The sample's matches, left out, are one choice away: never ranked among your own.
    if (q && this.inSample) this.list.append(h('p', { class: 'muted sample-apart' }, `${this.inSample} more in the sample. `,
      h('button', { type: 'button', class: 'link', 'data-act': 'include-sample', onclick: () => { this.withSample = true; this.run(); this.input.focus() } }, 'Include the sample')))
    this.count.textContent = countWords(decisions(this.found.filter(r => TABS.find(t => t.tab === this.tab)!.groups.includes(r.group))).length)
    this.count.hidden = !q
    this.input.setAttribute('aria-expanded', String(this.hits.length > 0))
    if (this.hits.length) this.input.setAttribute('aria-activedescendant', `search-opt-${this.at}`)
    else this.input.removeAttribute('aria-activedescendant')
    this.preview(this.hits[this.at] ?? null)
    this.el.classList.toggle('blank', !q)
    this.list.querySelector<HTMLElement>('li.on')?.scrollIntoView({ block: 'nearest' })
  }

  private row(bl: Backlog, r: Result, k: number): HTMLElement {
    const n = bl.tree.byId.get(r.card), d = n != null ? bl.data[n] : null
    const f = r.said
    // A change's reason is its row's name: no second line repeats it.
    const snip = f && f.kind !== 'reason' ? snippet(f.text, f.at, f.len, 36) : null
    const quoted = f?.kind === 'quote' || f?.kind === 'line'
    const open = quoted ? '“' : '', shut = quoted ? '”' : ''
    const said = snip && f ? `, ${f.kind === 'line' ? 'line' : f.kind}: ${open}${f.text}${shut}` : ''
    const tone = r.group === 'quote' || r.group === 'meeting' ? 'quote' : r.group === 'change' ? 'change' : d?.tone ?? 'root'
    const on = k === this.at
    // The same decision's other traces, under it: what was said, the change that made it ("Said “…” · Change …").
    const rel = r.related ?? []
    const relWord = (x: Result) => (x.said?.kind === 'quote' || x.said?.kind === 'line' ? 'Said' : x.group === 'change' ? 'Change' : x.group === 'goal' ? 'Goal' : x.group === 'item' ? 'Item' : 'Meeting')
    const relText = (x: Result) => (x.said && x.said.kind !== 'reason' ? (x.said.kind === 'quote' || x.said.kind === 'line' ? `“${x.said.text}”` : x.said.text) : x.name)
    const tally = [...rel.reduce((m, x) => m.set(relWord(x), (m.get(relWord(x)) ?? 0) + 1), new Map<string, number>())]
      .map(([w, c]) => (w === 'Said' ? `${c} ${c === 1 ? 'quote' : 'quotes'}` : `${c} ${w.toLowerCase()}${c === 1 ? '' : 's'}`)).join(' · ')
    const also = rel.length ? `, with ${tally}: ${rel.map(relText).join('; ')}` : ''
    return h('li', { role: 'option', id: `search-opt-${k}`, 'data-card': r.card, class: [on ? 'on' : '', snip ? 'snip' : '', rel.length ? 'decision' : ''].filter(Boolean).join(' '), 'aria-selected': on,
      'aria-label': `${r.name}, ${r.where}${said}, ${r.why}${also}`, title: `${r.name}: ${r.where}${said}`,
      onclick: () => {
        // On a phone the first tap previews the result (the map is out of sight); a tap on the previewed one goes.
        if (this.host.phone() && k !== this.at) { this.at = k; this.chosen = true; this.render(); return }
        void this.travel(r)
      } },
      h('span', { class: `dot tone-${tone}` }), h('span', { class: 'r-title' }, r.name), h('span', { class: `r-why t${r.tier}` }, r.why), h('span', { class: 'r-where' }, r.where),
      snip && h('span', { class: `r-snip in-${f!.kind}` }, open + snip[0], h('mark', null, snip[1]), snip[2] + shut),
      rel.length ? h('span', { class: 'r-rel' },
        ...rel.slice(0, 2).map(x => h('span', { class: `r-rel-line rel-${relWord(x).toLowerCase()}` }, h('span', { class: 'r-rel-kind' }, relWord(x)), h('span', { class: 'r-rel-text' }, relText(x)))),
        h('span', { class: 'r-rel-tally' }, `One decision · ${tally}`)) : null)
  }

  /** The preview of the active result: what it is and where it leads, with Read meeting and Open on map. */
  private preview(r: Result | null) {
    const pane = this.pane
    clear(pane)
    pane.hidden = !r
    if (!r) return
    const bl = this.host.backlog(), st = r.productId ? bl.states.get(r.productId) : undefined
    const n = bl.tree.byId.get(r.card), d = n != null ? bl.data[n] : null
    const parts: (HTMLElement | null)[] = []
    const kicker = (...words: (string | null | undefined)[]) => h('p', { class: 'pv-kicker' }, why(), words.filter(Boolean).join(' · '))
    // Why it is listed, at the head of the preview.
    const why = () => h('span', { class: `pv-why t${r.tier}` }, r.why)
    // A card as the preview names it: its name, then its horizon and status ("This week · Open · waits on 1"), the open
    // work it waits on counted across products as Plan and the map count it (core/deps.ts standing).
    const cardLine = (id: string) => {
      const i = bl.tree.byId.get(id)
      if (i == null) return null
      const c = bl.data[i], it = c.itemId ? st?.items.find(x => x.id === c.itemId) : undefined
      const waits = it && st ? bl.deps.standing(st.product.id, it.id).waitsOn.length : 0
      const facts = it ? [horizonName(it.horizon), STATUS_WORD[it.status], waits ? `waits on ${waits}` : ''] : [c.kind === 'horizon' && c.horizon ? 'Plan' : c.kind === 'product' ? 'Product' : '', c.sub]
      return h('div', { class: 'pv-card' }, h('span', { class: `dot tone-${c.tone}` }), h('span', { class: 'pv-name' }, c.title), h('span', { class: 'pv-facts' }, facts.filter(Boolean).join(' · ')))
    }
    const mark = (text: string, at: number, len: number): (string | HTMLElement)[] => [text.slice(0, at), h('mark', null, text.slice(at, at + len)), text.slice(at + len)]
    // Lines of a source around [from, to], the found words marked: the quote in its meeting.
    const context = (pid: ProductId, sid: SourceId, from: number, to: number, fallback: string) => {
      const all = linesOf(pid, sid)
      const at = r.said && (r.said.kind === 'quote' || r.said.kind === 'line') ? r.said : null
      if (!all) return h('blockquote', { class: 'pv-quote' }, ...(at ? mark(at.text, at.at, at.len) : [fallback]))
      let a = Math.max(1, from - 2), b = Math.min(all.length, to + 2)
      // Blank lines at the edges of the context say nothing (a transcript's gap after its heading).
      while (a < from && !all[a - 1]?.trim()) a++
      while (b > to && !all[b - 1]?.trim()) b--
      const rows: HTMLElement[] = []
      for (let k = a; k <= b; k++) {
        const t = all[k - 1] ?? '', hit = k >= from && k <= to
        // The found words marked where they are on this line.
        const m = hit && at && t.includes(at.text) ? mark(t, t.indexOf(at.text) + at.at, at.len) : [t || ' ']
        rows.push(h('li', { value: k, class: hit ? 'hit' : '' }, h('span', null, ...m)))
      }
      return h('ol', { class: 'pv-lines', start: a }, ...rows)
    }
    const meetingKicker = (sid: SourceId) => {
      const s = st?.sources.find(x => x.id === sid)
      return s ? h('p', { class: 'pv-kicker' }, why(), [s.title, s.occurredOn].join(' · '), s.groomed ? null : h('span', { class: 'pill' }, 'Awaiting grooming')) : null
    }
    const dst = r.dest
    if (r.passage && (dst.to === 'quote' || dst.to === 'line')) {
      const p = r.passage
      parts.push(meetingKicker(p.sourceId), context(p.productId, p.sourceId, p.from, p.to, r.said?.text ?? ''))
      const by = citing(bl, p.productId, p.sourceId, p.from)
      parts.push(by.length ? h('p', { class: 'pv-label' }, `Cited by ${by.length === 1 ? 'one card' : `${by.length} cards`}`) : h('p', { class: 'pv-label' }, 'Not cited by any card yet'))
      for (const id of by.slice(0, 3)) parts.push(cardLine(id))
    } else if (dst.to === 'source') {
      const s = st?.sources.find(x => x.id === dst.sourceId)
      parts.push(meetingKicker(dst.sourceId), h('p', { class: 'pv-title' }, r.name), h('p', { class: 'muted' }, s ? `${s.kind[0].toUpperCase()}${s.kind.slice(1)}, ${s.lineCount} lines, added ${when(s.addedAt)}` : ''))
      const all = linesOf(dst.productId, dst.sourceId)
      if (all) parts.push(h('ol', { class: 'pv-lines' }, ...all.map((t, k) => ({ t, k: k + 1 })).filter(x => x.t).slice(0, 4).map(x => h('li', { value: x.k }, h('span', null, x.t)))))
    } else if (dst.to === 'change') {
      const c = st?.changes.find(x => x.seq === dst.seq)
      if (c && st) {
        parts.push(kicker(`Change ${c.seq}`, c.actor === 'groomer' ? 'Groomer' : 'You', when(c.at), c.undoneBy ? 'undone' : null))
        parts.push(h('p', { class: 'pv-title' }, ...(r.said ? mark(r.said.text, r.said.at, r.said.len) : [headline(c, st)])))
        parts.push(h('p', { class: 'pv-label' }, 'Touched'), cardLine(r.card))
      }
    } else if (d) {
      const it = d.itemId ? st?.items.find(x => x.id === d.itemId) : undefined
      const plan = d.kind === 'horizon' && (d.horizon === 'week' || d.horizon === 'month') ? st?.plans[d.horizon] : null
      parts.push(kicker(d.kind === 'product' ? 'Product' : d.kind === 'horizon' || d.kind === 'done' ? `Plan, ${st?.product.name ?? ''}` : `${d.kind === 'epic' ? 'Epic' : 'Item'}, ${st?.product.name ?? ''}`, plan ? windowText(plan.from, plan.to) : null))
      // A plan's preview is its goal: its horizon and window are in the line above.
      if (!plan) parts.push(cardLine(d.id))
      const words = r.said && (r.said.kind === 'goal' || r.said.kind === 'vision' || r.said.kind === 'summary') ? r.said : null
      const body = words ? mark(words.text, words.at, words.len) : (it && d.summary) || plan?.goal || (d.kind === 'product' ? st?.product.vision : d.goal)
      if (body && (typeof body !== 'string' || body.trim())) parts.push(h('p', { class: `pv-body${words?.kind === 'goal' || plan ? ' goal' : ''}` }, ...(Array.isArray(body) ? body : [body])))
      const q = firstQuote(bl, d.id)
      if (q) parts.push(h('p', { class: 'pv-label' }, `${q.source}, ${lineWords(q.evidence.from, q.evidence.to)}`), h('blockquote', { class: 'pv-quote' }, q.evidence.quote))
    }
    // The decision's other traces, each one press from its own preview (its meeting, the cards citing it, Read meeting):
    // folding them into one row never puts them out of reach.
    const rel = r.related ?? []
    if (rel.length) parts.push(h('p', { class: 'pv-label' }, 'In this decision'), h('div', { class: 'pv-related' }, ...rel.map(x => {
      const src = x.passage ? st?.sources.find(s => s.id === x.passage!.sourceId) : undefined
      const label = x.passage ? `Said in ${src ? meetingName(src.title, src.occurredOn) : x.where}, ${lineWords(x.passage.from, x.passage.to).toLowerCase()}` : x.group === 'change' ? `Change: ${x.name}` : `${x.group === 'goal' ? 'Goal' : 'Item'}: ${x.name}`
      return h('button', { type: 'button', class: 'pv-rel', 'data-act': 'pv-related', 'data-group': x.group, onclick: () => this.preview(x) }, label, ' →')
    })))
    const reads = this.readable(r)
    parts.push(h('div', { class: 'pv-acts' },
      reads ? h('button', { type: 'button', 'data-act': 'read-meeting', onclick: () => this.readMeeting(r) }, dst.to === 'source' ? 'Read it' : 'Read meeting') : null,
      h('button', { type: 'button', class: 'go', 'data-act': 'open-on-map', onclick: () => void this.travel(r, true) }, dst.to === 'change' ? 'Show on map' : 'Open on map'),
      dst.to === 'change' ? h('button', { type: 'button', 'data-act': 'show-change', onclick: () => void this.travel(r) }, 'Show in Changes') : null))
    pane.append(...nodes(parts))
  }
}
