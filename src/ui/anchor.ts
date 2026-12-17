// A reading anchor (Astra 6.3 review 4, flaws 1 and 7, acceptance test 1): where somebody was in a scrolled reading
// surface, as the object they were reading rather than a pixel offset. The first object in sight at the surface's top
// (a row of the blocked population, a step of an item's history, a section of Details) and how far below the top it
// stood. Returning finds the same object again and puts it back at the same height, so the twenty-eighth commitment of
// a list or the recorded action of an item is where the person left it, even where the surface was rebuilt meanwhile.

/** An object in a scrolled surface: the selector that names it, which of its matches it is, and its height below the top. */
export interface Anchor { sel: string; i: number; dy: number }

/**
 * The surfaces a person reads a place on (Astra 6.3 review 5, barrier 2: the anchor covered Details, not the person):
 * Details (a phone's sheet, a 200% pane, a desktop's inspector), a phone's Plan page, and the item's page over the map.
 */
export type Surface = 'details' | 'plan' | 'page'

/** Where a person was reading: the surface in front, the card it showed (its node id, '' the portfolio) and the object at its top. */
export interface Reading extends Anchor { surface: Surface; of: string }

/** The objects an anchor may name, most telling first: cards and steps by their ids, then rows, headings and sections. */
const OBJECTS = '[data-node], [data-seq], li, h2, h3, h4, section, p'

/** The selector naming element `el` among the surface's objects: its card or step id where it has one, else its kind. */
export function selectorOf(el: { tagName: string; dataset: Record<string, string | undefined>; classList: ArrayLike<string> }): string {
  if (el.dataset.node) return `[data-node="${el.dataset.node}"]`
  if (el.dataset.seq) return `[data-seq="${el.dataset.seq}"]`
  const tag = el.tagName.toLowerCase(), cls = el.classList[0]
  return cls ? `${tag}.${cls}` : tag
}

/**
 * Of objects measured from the surface's top (top and bottom, px, in document order), the one being read: the first
 * that starts in sight (a section half scrolled away holds rows that do), else the first still showing at all.
 */
export function firstInSight<T extends { top: number; bottom: number }>(objects: readonly T[], height: number): T | null {
  const shown = objects.filter(o => o.bottom > 1 && o.bottom > o.top && o.top < height)
  return shown.find(o => o.top >= -1) ?? shown[0] ?? null
}

/** Where surface `scroller` is being read now: null where it does not scroll or shows nothing. */
export function anchorOf(scroller: HTMLElement): Anchor | null {
  if (scroller.scrollHeight <= scroller.clientHeight + 1 || !scroller.getClientRects().length) return null
  const top = scroller.getBoundingClientRect().top
  const all = [...scroller.querySelectorAll<HTMLElement>(OBJECTS)].map(el => { const r = el.getBoundingClientRect(); return { el, top: r.top - top, bottom: r.bottom - top } })
  const at = firstInSight(all, scroller.clientHeight)
  if (!at) return null
  const sel = selectorOf(at.el)
  return { sel, i: [...scroller.querySelectorAll(sel)].indexOf(at.el), dy: Math.round(at.top) }
}

/** Scrolls surface `scroller` so anchor `a`'s object stands where it stood; false where the object is gone. */
export function scrollToAnchor(scroller: HTMLElement, a: Anchor): boolean {
  const el = scroller.querySelectorAll<HTMLElement>(a.sel)[a.i]
  if (!el) return false
  scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - a.dy
  return true
}
