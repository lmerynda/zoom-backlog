// The reader: a whole source, with the cited lines highlighted and scrolled into view. It is a dialog: it is
// named by its heading, takes focus when it opens (the app gives it back to the quote that opened it), and Tab
// stays inside it until it closes. It is modal: a scrim dims the page behind it, and a click there closes it.
// Opened from a quote, the cited line opens where the quote was and the conversation grows round it. Each line some
// card cites carries a mark: selecting the line shows what it is referenced by, every item and goal it supports, each
// with Open on map, and lights them on the map (the decision trail read backwards).
import type { Evidence, Source } from '../core/types.ts'
import type { Ref } from '../trail.ts'
import { h, nodes } from './dom.ts'

/** The open reader's close, for a click outside it. */
let closeReader: (() => void) | null = null
/** The open reader's references, renewed from the backlog as it is now (a live rename, move or undo): see readerRefs. */
let renewRefs: ((refs: Map<number, Ref[]>) => void) | null = null

/**
 * What each line of the open reader supports, as the backlog stands now (Astra 6.3 review 4, flaw 3 and test 3): the
 * words stay as they were said, the references under them name each card by its title and place today. The line picked
 * stays picked and the text keeps its scroll; a reference that had focus keeps it.
 */
export function readerRefs(refs: Map<number, Ref[]>) { renewRefs?.(refs) }

export interface ReaderOpts {
  /** The screen y the first cited line opens at: where the quote that opened the reader was. */
  anchorY?: number | null
  /** What each line supports (trail.ts citations). */
  refs?: Map<number, Ref[]>
  /** A line was selected (null: let go): the map lights what it influenced. */
  onPick?: (line: number | null, refs: Ref[]) => void
  /** Open on map: the reader closes, the line's cards stay lit, and the view goes to `ref`. */
  openOnMap?: (ref: Ref, line: number) => void
  /** The address of a line's citation, for its Copy link. */
  linkOf?: (from: number, to: number) => string
  /** The card the reader was opened from, by its name: a phone's reader keeps a way back to it at its foot. */
  returnTo?: string | null
  /** Forward from here, named for where it returns (a phone's bars are under the reader: it offers Forward itself). */
  forward?: { name: string; go: () => void } | null
  /** The line being inspected when the reader opens, where it is not the citation it was opened from (history's Back). */
  inspect?: number | null
}

/**
 * The reader's note on its lines (Astra 6.3 review 5, flaw 10: it said "Cited: line 5" while line 6 was inspected): the
 * citation it was opened from, and the line being inspected where that is another: "Opened from line 5 · Inspecting
 * line 6". Null where nothing is cited.
 */
export function citedNote(cited: readonly { from: number; to: number }[], said: 'Cited' | 'Found', picked: number | null): string | null {
  if (!cited.length) return null
  const lines = cited.length === 1 ? (cited[0].from === cited[0].to ? `line ${cited[0].from}` : `lines ${cited[0].from} to ${cited[0].to}`) : `${cited.length} passages`
  const inside = picked == null || cited.some(e => picked >= e.from && picked <= e.to)
  return inside ? `${said}: ${lines}` : `${said === 'Cited' ? 'Opened from' : 'Found at'} ${lines} · Inspecting line ${picked}`
}

const KIND_MARK: Record<Ref['kind'], string> = { item: '◇', epic: '◈', goal: '◎' }
const KIND_WORD: Record<Ref['kind'], string> = { item: 'Item', epic: 'Epic', goal: 'Goal' }

/** `said`: how the marked lines came to be marked: cited by a card, or found by a search (nothing cites them yet). */
export function renderReader(root: HTMLElement, src: Source, cited: Evidence[], said: 'Cited' | 'Found', onClose: () => void, opts: ReaderOpts = {}) {
  let refs = opts.refs ?? new Map<number, Ref[]>()
  const marked = new Set<number>()
  for (const ev of cited) for (let n = ev.from; n <= ev.to; n++) marked.add(n)
  const first = cited.length ? Math.min(...cited.map(e => e.from)) : 0
  let picked: number | null = null
  const noteText = citedNote(cited, said, null)
  const note = noteText ? h('p', { class: 'muted', 'data-act': 'reader-cited' }, noteText) : null
  const pick = (n: number | null, focus = false) => {
    if (picked != null) {
      const was = lines.querySelector<HTMLElement>(`#line-${picked}`)
      was?.classList.remove('picked')
      was?.querySelector('.ref-mark')?.setAttribute('aria-expanded', 'false')
      was?.querySelector('.refs')?.remove()
    }
    picked = n === picked ? null : n
    const li = picked != null ? lines.querySelector<HTMLElement>(`#line-${picked}`) : null
    if (li && picked != null) {
      const at = picked, list = refs.get(at) ?? []
      li.classList.add('picked')
      li.querySelector('.ref-mark')?.setAttribute('aria-expanded', 'true')
      li.append(refsBlock(at, list))
      if (focus) li.querySelector<HTMLElement>('.refs button')?.focus({ preventScroll: true })
      const box = li.getBoundingClientRect(), view = lines.getBoundingClientRect()
      if (box.bottom > view.bottom - 8) lines.scrollTop += Math.min(box.bottom - view.bottom + 8, box.top - view.top - 8)
    }
    if (note) note.textContent = citedNote(cited, said, picked)
    opts.onPick?.(picked, picked != null ? refs.get(picked) ?? [] : [])
  }
  const refsBlock = (n: number, list: Ref[]) => {
    const copy = opts.linkOf ? h('button', { class: 'quiet small', type: 'button', 'data-act': 'copy-cite', onclick: async (e: Event) => {
      const b = e.currentTarget as HTMLButtonElement, url = opts.linkOf!(n, n)
      try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied' } catch { b.textContent = 'Link in the address bar' }
      setTimeout(() => { b.textContent = 'Copy link' }, 2500)
    } }, 'Copy link') : null
    return h('div', { class: 'refs', role: 'group', 'aria-label': `Line ${n} is referenced by`, 'data-key': list.map(r => `${r.node}\u0000${r.title}\u0000${r.where}`).join('\u0001') },
      h('div', { class: 'refs-head' }, h('span', { class: 'label' }, 'Referenced by'), copy),
      // Divs, not a list: the text's own lines are the reader's only list items.
      list.length ? null : h('p', { class: 'muted' }, 'Nothing on the map cites this line now.'),
      h('div', { role: 'list' }, ...list.map(r => h('div', { role: 'listitem', class: `ref kind-${r.kind}` },
        h('span', { class: 'ref-mark-kind', 'aria-hidden': 'true' }, KIND_MARK[r.kind]),
        h('span', { class: 'ref-name' }, h('span', { class: 'ref-title' }, r.title), h('span', { class: 'ref-where' }, `${KIND_WORD[r.kind]} · ${r.where}`)),
        opts.openOnMap ? h('button', { class: 'quiet small', type: 'button', 'data-act': 'open-on-map', 'data-node': r.node, 'aria-label': `Open on map → ${r.title}`, onclick: () => opts.openOnMap!(r, n) }, 'Open on map →') : null))))
  }
  const markOf = (n: number, rs: Ref[]) => h('button', { class: 'ref-mark', type: 'button', 'data-act': 'refs', 'aria-expanded': String(picked === n), 'aria-label': `Line ${n} is referenced by ${rs.length}: show them`, onclick: (e: Event) => { e.stopPropagation(); pick(n, true) } },
    h('span', { 'aria-hidden': 'true' }, `${KIND_MARK[rs[0].kind]} ${rs.length}`))
  const lines = h('ol', { class: 'lines', tabindex: 0, 'aria-label': `${src.title}, full text` },
    ...src.lines.map((text, k) => {
      const n = k + 1, rs = refs.get(n)
      const cls = [marked.has(n) ? 'cited' : '', rs ? 'referenced' : ''].filter(Boolean).join(' ')
      return h('li', { class: cls, value: n, id: `line-${n}`, 'data-line': n, style: first ? `--d: ${Math.min(24, Math.abs(n - first))}` : null },
        h('span', { class: 'line-text' }, text || ' '),
        rs ? markOf(n, rs) : null)
    }))
  // The words are never touched: only each line's mark and the picked line's references are drawn again, in place.
  renewRefs = next => {
    refs = next
    for (const li of lines.querySelectorAll<HTMLElement>(':scope > li')) {
      const n = Number(li.dataset.line), rs = refs.get(n), mark = li.querySelector(':scope > .ref-mark')
      li.classList.toggle('referenced', !!rs || picked === n)
      if (rs && mark) { if (mark.textContent !== `${KIND_MARK[rs[0].kind]} ${rs.length}`) mark.replaceWith(markOf(n, rs)) }
      else if (rs) li.querySelector('.line-text')!.after(markOf(n, rs))
      else mark?.remove()
    }
    const block = picked != null ? lines.querySelector<HTMLElement>(`#line-${picked} > .refs`) : null
    if (!block || picked == null) return
    // Unchanged references stay as they are (a glow under way, a focus, a hover): only a change draws them again.
    const key = (refs.get(picked) ?? []).map(r => `${r.node}\u0000${r.title}\u0000${r.where}`).join('\u0001')
    if (block.dataset.key === key) return
    const had = block.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
    const was = new Map([...block.querySelectorAll<HTMLElement>('.ref')].map(r => [r.querySelector('[data-node]')?.getAttribute('data-node'), r.querySelector('.ref-name')?.textContent]))
    const again = refsBlock(picked, refs.get(picked) ?? [])
    // A reference the change renamed or moved glows once, as a live edit does on the map.
    for (const r of again.querySelectorAll<HTMLElement>('.ref')) {
      const node = r.querySelector('[data-node]')?.getAttribute('data-node')
      if (was.has(node) && was.get(node) !== r.querySelector('.ref-name')?.textContent) r.classList.add('renewed')
    }
    block.replaceWith(again)
    if (had) (again.querySelector<HTMLElement>(had.dataset.node ? `[data-node="${CSS.escape(had.dataset.node)}"]` : `[data-act="${had.dataset.act}"]`) ?? lines).focus({ preventScroll: true })
  }
  // A click on a referenced line's words selects it too (the mark is its keyboard way).
  lines.addEventListener('click', e => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('li.referenced')
    if (li && !(e.target as HTMLElement).closest('.refs') && !getSelection()?.toString()) pick(Number(li.dataset.line))
  })
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'reader-title')
  closeReader = onClose
  const anyRefs = refs.size > 0
  root.replaceChildren(...nodes([
    h('div', { class: 'reader-head' },
      h('div', null, h('div', { class: 'chips' }, h('span', { class: 'chip' }, src.kind)), h('h2', { class: 'title', id: 'reader-title', tabindex: -1 }, src.title),
        h('p', { class: 'muted' }, `${src.occurredOn}, ${src.lines.length} lines`)),
      h('button', { class: 'quiet', type: 'button', 'data-act': 'close-reader', onclick: onClose }, 'Close')),
    note,
    anyRefs ? h('p', { class: 'muted reader-hint' }, h('span', { class: 'ref-sample', 'aria-hidden': 'true' }, '◇'), ' marks a line the backlog cites: select it to see what it shaped.') : null,
    lines,
    // On a phone, the way back to the card it was opened from stays under the thumb at the foot (Astra 6.3, proposal H).
    opts.returnTo || opts.forward ? h('div', { class: 'reader-return' },
      opts.returnTo ? h('button', { type: 'button', 'data-act': 'return-to-item', onclick: onClose }, `‹  Back to ${opts.returnTo}`) : null,
      opts.forward ? h('button', { type: 'button', class: 'reader-forward', 'data-act': 'reader-forward', onclick: opts.forward.go }, `Forward to ${opts.forward.name}  ›`) : null) : null]))
  if (!root.dataset.trap) {
    root.dataset.trap = '1'
    // Tab and Shift+Tab cycle through the reader's own stops (Close and the text) while it is open.
    root.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return
      const stops = [...root.querySelectorAll<HTMLElement>('button, [tabindex="0"]')]
      if (!stops.length) return
      const k = stops.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      const next = k < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (k + (e.shiftKey ? stops.length - 1 : 1)) % stops.length
      stops[next].focus()
    })
    // A click outside the reader lands on the page's scrim (body.reading::after in style.css) and closes it, as Help's backdrop does.
    document.addEventListener('click', e => { if (!root.hidden && e.target === document.body) closeReader?.() })
  }
  if (!first) return
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  // The cited line opens where the quote was (the reader's own text area permitting), the lines round it growing in
  // from it; with reduced motion they are simply there. Else it opens in the middle of the text.
  if (opts.anchorY != null && !still) lines.classList.add('expand')
  requestAnimationFrame(() => {
    // The line being inspected where history returns to one other than the citation, else the citation itself.
    const li = root.querySelector<HTMLElement>(`#line-${opts.inspect ?? first}`)
    if (!li) return
    // A cited line the backlog refers to opens picked, its references under it, before it is placed, so the placing
    // knows how tall the line and its references stand.
    const cite = opts.inspect ?? cited.find(e => refs.has(e.from))?.from
    if (cite != null) pick(cite)
    // Where the quote was, held inside the text's own area (a quote scrolled out of its panel opens at the text's top)
    // and high enough that the line and its references show whole.
    const box = lines.getBoundingClientRect()
    if (opts.anchorY != null) lines.scrollTop += li.getBoundingClientRect().top - Math.max(box.top + 8, Math.min(opts.anchorY, box.bottom - Math.max(96, li.offsetHeight + 8)))
    else li.scrollIntoView({ block: 'center' })
  })
}
