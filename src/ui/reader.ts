// The reader: a whole source, with the cited lines highlighted and scrolled into view. It is a dialog: it is
// named by its heading, takes focus when it opens (the app gives it back to the quote that opened it), and Tab
// stays inside it until it closes. It is modal: a scrim dims the page behind it, and a click there closes it.
import type { Evidence, Source } from '../core/types.ts'
import { h, nodes } from './dom.ts'

/** The open reader's close, for a click outside it. */
let closeReader: (() => void) | null = null

/** `said`: how the marked lines came to be marked: cited by a card, or found by a search (nothing cites them yet). */
export function renderReader(root: HTMLElement, src: Source, cited: Evidence[], said: 'Cited' | 'Found', onClose: () => void) {
  const marked = new Set<number>()
  for (const ev of cited) for (let n = ev.from; n <= ev.to; n++) marked.add(n)
  const first = cited.length ? Math.min(...cited.map(e => e.from)) : 0
  const lines = h('ol', { class: 'lines', tabindex: 0, 'aria-label': `${src.title}, full text` },
    ...src.lines.map((text, k) => h('li', { class: marked.has(k + 1) ? 'cited' : '', value: k + 1, id: `line-${k + 1}`, 'data-line': k + 1 }, text || ' ')))
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'reader-title')
  closeReader = onClose
  root.replaceChildren(...nodes([
    h('div', { class: 'reader-head' },
      h('div', null, h('div', { class: 'chips' }, h('span', { class: 'chip' }, src.kind)), h('h2', { class: 'title', id: 'reader-title', tabindex: -1 }, src.title),
        h('p', { class: 'muted' }, `${src.occurredOn}, ${src.lines.length} lines`)),
      h('button', { class: 'quiet', type: 'button', 'data-act': 'close-reader', onclick: onClose }, 'Close')),
    cited.length ? h('p', { class: 'muted' }, cited.length === 1 ? (cited[0].from === cited[0].to ? `${said}: line ${cited[0].from}` : `${said}: lines ${cited[0].from} to ${cited[0].to}`) : `${said}: ${cited.length} passages`) : null,
    lines]))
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
  if (first) requestAnimationFrame(() => root.querySelector(`#line-${first}`)?.scrollIntoView({ block: 'center' }))
}
