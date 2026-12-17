// The meeting footprint (Astra 6.3, rank 18): pointing at a source in a product's Material lights every item and goal
// citing it across the map; its Footprint button keeps that lit until Escape, Clear or a second press. A transcript line
// selected in the reader lights what it influenced the same way. The lit cards are the map's (render.ts setLit); this
// module holds what is lit and why, and the pill on the map that names it.
import type { ProductState } from '../core/types.ts'
import { dayMonth, footprint, footprintWords, type Ref } from '../trail.ts'
import { h, type Ctx, type Lit } from './dom.ts'
import { horizonNodeId } from '../model.ts'

let lit: Lit | null = null

/** What the map lights now, and why; null when nothing is. */
export const litNow = () => lit

/** Sets what is lit (main.ts light does this, then lights the map) and shows or hides the pill naming it. */
export function setLitState(next: Lit | null, pill: HTMLElement, clear: () => void) {
  lit = next
  // Every Footprint button says whether its footprint is the one kept lit.
  for (const b of document.querySelectorAll<HTMLElement>('[data-act="footprint"]')) {
    const on = !!next?.pinned && next.key === b.dataset.key
    b.setAttribute('aria-pressed', String(on))
    b.closest('li')?.classList.toggle('pinned', on)
  }
  if (!next?.pinned) { pill.hidden = true; pill.replaceChildren(); return }
  pill.hidden = false
  pill.replaceChildren(
    h('span', { class: 'fp-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'fp-words' }, next.label),
    h('button', { class: 'quiet small', type: 'button', 'data-act': 'clear-lit', 'aria-label': `Clear: ${next.label}`, onclick: clear }, 'Clear'))
}

/**
 * The finished work among what is lit, and the Done shelf of its product (Astra 6.3 review 2, rank 14 and flaw 11): while
 * Done is folded those cards are not drawn, so the shelf is lit in their place (main.ts light) and the pill counts them.
 */
function accounted(productId: string, refs: Ref[]): Pick<Lit, 'finished' | 'shelf'> {
  return { finished: refs.filter(r => r.status === 'done').map(r => r.node), shelf: horizonNodeId(productId, 'done') }
}

/** " · 4 in Done": what of a footprint sits on the Done shelf, in words; '' for none. */
export function finishedWords(refs: Ref[]): string {
  const n = refs.filter(r => r.status === 'done').length
  return n ? ` · ${n} in Done` : ''
}

/** A footprint's lit state: the source's key, the cards citing it, and what it lights in words. */
export function footprintLit(st: ProductState, sourceId: string, pinned: boolean): Lit {
  const src = st.sources.find(s => s.id === sourceId)
  const refs = footprint(st, sourceId)
  return { key: `fp:${st.product.id}/${sourceId}`, ids: refs.map(r => r.node), label: `${src?.title ?? sourceId}: ${footprintWords(refs)} cite it${finishedWords(refs)}`, pinned, ...accounted(st.product.id, refs) }
}

/** A line's references as a lit state: what that sentence influenced. */
export function lineLit(productId: string, sourceTitle: string, line: number, refs: Ref[], pinned: boolean): Lit {
  return { key: `ln:${productId}/${sourceTitle}/${line}`, ids: refs.map(r => r.node), label: `${sourceTitle}, line ${line}: ${footprintWords(refs)}${finishedWords(refs)}`, pinned, ...accounted(productId, refs) }
}

/**
 * A product's Material: one row per source, newest first, its title opening it in the reader. Pointing at the row (or
 * focus on it) lights its footprint on the map while there; its Footprint button keeps it lit (a phone has no pointing);
 * What it became opens its story (ui/story.ts), the first plan's page, at any time.
 */
export function footprintList(ctx: Ctx, st: ProductState) {
  const pid = st.product.id
  return h('ul', { class: 'plain sources' }, ...[...st.sources].reverse().map(s => {
    const refs = footprint(st, s.id), key = `fp:${pid}/${s.id}`
    const peek = () => { if (!lit?.pinned && refs.length) ctx.light(footprintLit(st, s.id, false)) }
    const leave = () => { if (lit && !lit.pinned && lit.key === key) ctx.light(null) }
    const pinned = !!lit?.pinned && lit.key === key
    return h('li', { class: `source-row${pinned ? ' pinned' : ''}`, onpointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse') peek() }, onpointerleave: leave, onfocusin: peek, onfocusout: leave },
      h('span', { class: 'source-main' },
        h('button', { class: 'link', type: 'button', 'data-source': s.id, onclick: () => ctx.openSource(pid, s.id) }, s.title),
        h('span', { class: 'muted' }, ` ${s.kind}, ${dayMonth(s.occurredOn)}`), s.groomed ? null : h('span', { class: 'chip unread' }, 'not groomed')),
      refs.length ? h('button', { class: 'fp-pin quiet small', type: 'button', 'data-act': 'footprint', 'data-source': s.id, 'data-key': key, 'aria-pressed': pinned,
        'aria-label': `Footprint of ${s.title}: light the ${footprintWords(refs)} citing it on the map`,
        onclick: () => ctx.light(lit?.pinned && lit.key === key ? null : footprintLit(st, s.id, true)) }, h('span', { class: 'fp-dot', 'aria-hidden': 'true' }), `${refs.length}`) : null,
      refs.length ? h('button', { class: 'fp-story quiet small', type: 'button', 'data-act': 'story', 'data-source': s.id, title: `What ${s.title} became: each cited line beside what was made of it`, onclick: () => ctx.tellStory(pid, s.id) }, 'What it became') : null)
  }))
}
