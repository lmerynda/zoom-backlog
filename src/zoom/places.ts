// Adapted from zoom-in-architecture's spike/src/places.ts (MIT): Back/Forward in the browser's history, the address holding words. Changed: only at/in are words.
import { same, type View } from './logic.ts'

/**
 * The portfolio's word for `in`: the place when a card is selected on the portfolio itself (?in=all&at=p:harbor). A card's
 * id always has a kind prefix (p:, h:, i:), so the word names no card.
 */
export const PORTFOLIO = 'all'

/** What a place is in words, for its address: the card you are in (`in`) and the selected card (`at`). */
export interface PlaceWords { at: string | null; in?: string | null }

/** The address of a place: the page's own query, then the place's words; a selection that is the place itself is said once. */
export function placeUrl(search: string, w: PlaceWords): string {
  const q = new URLSearchParams(search)
  for (const k of ['at', 'in']) q.delete(k)
  if (w.in && w.in !== w.at) q.set('in', w.in)
  if (w.at) q.set('at', w.at)
  return `?${q.toString().replace(/%2F/g, '/')}`
}

/** The place's words an address carries, as placeUrl writes them; a word with no value (`?in=`, `?at=`) is no word. */
export function placeWords(search: string): PlaceWords {
  const q = new URLSearchParams(search)
  return { at: q.get('at') || null, in: q.get('in') || null }
}

/** A history entry: the view, its place in the visit (k) and the furthest place the visit reached (top), for Forward. */
interface Entry extends View { k: number; top: number }

/**
 * Places are the browser's history: every place you leave is an entry, so the browser's Back and
 * Forward work like the map's, the address names where you are, and a link opens there. The
 * current entry follows the view as it moves; leaving it pushes a new one. Camera and selection
 * live in the entry's state; the address holds only words (a card's id, a file, a line, a lens).
 */
export class Places {
  /** Called when the browser moves to another entry: fly there. */
  onGo: (v: View) => void = () => {}

  private words: (v: View) => PlaceWords
  private viewportW: () => number

  constructor(words: (v: View) => PlaceWords, viewportW: () => number) {
    this.words = words; this.viewportW = viewportW
    this.top = Math.max(this.k, (history.state as Entry | null)?.top ?? 0)
    addEventListener('popstate', e => {
      const s = e.state as Entry | null
      if (!s || typeof s.z !== 'number') return
      this.top = Math.max(this.top, s.top ?? s.k)
      this.onGo(s)
    })
  }

  private get k() { return (history.state as Entry | null)?.k ?? 0 }

  /** The current entry becomes this view, without adding one. */
  update(v: View) {
    this.moved(v)
    const url = placeUrl(location.search, this.words(v))
    history.replaceState({ ...v, k: this.k, top: this.top } satisfies Entry, '', url)
  }

  /** Where the current entry started, while nothing has moved since: leaving it again adds nothing. */
  private fresh: View | null = null

  /**
   * Leaving `from` for `to` (by default, for wherever the view goes next): `from` keeps its entry
   * and `to` gets a new one. Leaving a place just arrived at, before it moved, adds nothing.
   */
  record(from: View, to: View = from) {
    if (this.fresh && same(this.fresh, from, this.viewportW())) return
    const k = this.k
    this.top = k + 1
    history.replaceState({ ...from, k, top: this.top } satisfies Entry, '', placeUrl(location.search, this.words(from)))
    history.pushState({ ...to, k: k + 1, top: this.top } satisfies Entry, '', placeUrl(location.search, this.words(to)))
    this.fresh = to === from ? from : null
  }

  /** The view moved on from where its entry started. */
  moved(v: View) { if (this.fresh && !same(this.fresh, v, this.viewportW())) this.fresh = null }

  /** Back one place; false when this is the first place of the visit. */
  back(): boolean {
    if (this.k <= 0) return false
    history.back()
    return true
  }

  forward() { if (this.canForward) history.forward() }

  /** The furthest entry of this visit: going Back leaves it ahead, a new place cuts it to the new one. */
  private top = 0
  get canBack() { return this.k > 0 }
  get canForward() { return this.k < this.top }
}
