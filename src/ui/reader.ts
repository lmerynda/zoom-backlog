// The reader: a whole source, with the cited lines highlighted and scrolled into view.
import type { Evidence, Source } from '../core/types.ts'
import { h, nodes } from './dom.ts'

export function renderReader(root: HTMLElement, src: Source, cited: Evidence[], onClose: () => void) {
  const marked = new Set<number>()
  for (const ev of cited) for (let n = ev.from; n <= ev.to; n++) marked.add(n)
  const first = cited.length ? Math.min(...cited.map(e => e.from)) : 0
  const lines = h('ol', { class: 'lines', tabindex: 0, 'aria-label': `${src.title}, full text` },
    ...src.lines.map((text, k) => h('li', { class: marked.has(k + 1) ? 'cited' : '', value: k + 1, id: `line-${k + 1}`, 'data-line': k + 1 }, text || ' ')))
  root.replaceChildren(...nodes([
    h('div', { class: 'reader-head' },
      h('div', null, h('div', { class: 'chips' }, h('span', { class: 'chip' }, src.kind)), h('h2', { class: 'title' }, src.title),
        h('p', { class: 'muted' }, `${src.occurredOn}, ${src.lines.length} lines`)),
      h('button', { class: 'ghost', type: 'button', 'data-act': 'close-reader', onclick: onClose }, 'Close')),
    cited.length ? h('p', { class: 'muted' }, cited.length === 1 ? (cited[0].from === cited[0].to ? `Cited: line ${cited[0].from}` : `Cited: lines ${cited[0].from} to ${cited[0].to}`) : `Cited: ${cited.length} passages`) : null,
    lines]))
  if (first) requestAnimationFrame(() => root.querySelector(`#line-${first}`)?.scrollIntoView({ block: 'center' }))
}
