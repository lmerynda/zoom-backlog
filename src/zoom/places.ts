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

/**
 * A history entry: the view, its place in the visit (k), the furthest place the visit reached (top), for Forward, the
 * places of the visit's entries up to this one (`trail`, each entry's `here`, null the portfolio), for Back, and the views
 * Back stepped up from while this entry was current (`downs`, the last on top), for Forward.
 */
interface Entry extends View { k: number; top: number; trail?: (string | null)[]; downs?: View[] }

/**
 * The entry Back goes to from entry k of a visit whose places are `trail`, the view in place `here`: the latest one
 * before k in another place no deeper than `here` (`depth`: the cards holding a place, 1 the portfolio). Back only
 * climbs: it never goes down again into a place stepped out of (Escape from Search's epic to This month, then
 * Backspace: back into the epic), never to the place it is in (a dead press), and once it has climbed, never below
 * where it is (after wheel travel out to the portfolio Back left it again for Payments Q3 2027). -1 where none is: Back
 * then steps up a level.
 */
export function backTarget(trail: readonly (string | null)[], k: number, here: string | null, depth: (here: string | null) => number): number {
  const d = depth(here)
  for (let j = Math.min(k, trail.length) - 1; j >= 0; j--) if (trail[j] !== undefined && trail[j] !== here && depth(trail[j]) <= d) return j
  return -1
}

/**
 * Places are the browser's history: every place you leave is an entry, so the browser's Back and
 * Forward work like the map's, the address names where you are, and a link opens there. The
 * current entry follows the view as it moves; leaving it pushes a new one. Camera and selection
 * live in the entry's state; the address holds only words (a card's id, a file, a line, a lens).
 */
export class Places {
  /** Called when the browser moves to another entry, or Forward returns from a step up: fly there. */
  onGo: (v: View) => void = () => {}

  private words: (v: View) => PlaceWords
  private viewportW: () => number
  private depth: (here: string | null) => number

  /** `depth`: how many cards hold a place, itself and the portfolio counted (1 the portfolio; Infinity a card gone). */
  constructor(words: (v: View) => PlaceWords, viewportW: () => number, depth: (here: string | null) => number) {
    this.words = words; this.viewportW = viewportW; this.depth = depth
    const s = history.state as Entry | null
    this.top = Math.max(this.k, s?.top ?? 0)
    this.trail = [...(s?.trail ?? [])]
    this.downs = [...(s?.downs ?? [])]
    addEventListener('popstate', e => {
      const s = e.state as Entry | null
      if (!s || typeof s.z !== 'number') return
      this.top = Math.max(this.top, s.top ?? s.k)
      // This session's trail is the newer; an entry from before a reload fills what it has not seen.
      ;(s.trail ?? []).forEach((h, j) => { if (this.trail[j] === undefined) this.trail[j] = h })
      this.trail[s.k] = s.here ?? null
      this.downs = [...(s.downs ?? [])]
      this.fresh = null
      this.onGo(s)
    })
  }

  private get k() { return (history.state as Entry | null)?.k ?? 0 }

  /** Each entry's place, for Back (backTarget). */
  private trail: (string | null)[]
  /** The views Back stepped up from in the current entry, the last on top: Forward goes down again to them. */
  private downs: View[]

  private entry(v: View, k: number, downs: View[]): Entry {
    return { ...v, k, top: this.top, trail: this.trail.slice(0, k + 1), downs }
  }

  /** The current entry becomes this view, without adding one. */
  update(v: View) {
    this.moved(v)
    this.trail[this.k] = v.here ?? null
    history.replaceState(this.entry(v, this.k, this.downs), '', placeUrl(location.search, this.words(v)))
  }

  /** Whether the address says view v's words, as update writes them. */
  says(v: View): boolean { return placeUrl(location.search, this.words(v)) === location.search }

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
    this.trail[k] = from.here ?? null
    this.trail[k + 1] = to.here ?? null
    this.trail.length = k + 2
    // Gone on from here, the steps up taken in this entry are behind: Forward from it goes to the new place.
    this.downs = []
    history.replaceState(this.entry(from, k, []), '', placeUrl(location.search, this.words(from)))
    history.pushState(this.entry(to, k + 1, []), '', placeUrl(location.search, this.words(to)))
    this.fresh = to === from ? from : null
  }

  /** The view moved on from where its entry started. */
  moved(v: View) { if (this.fresh && !same(this.fresh, v, this.viewportW())) this.fresh = null }

  /**
   * Back from view `here`'s place to the entry backTarget picks; false where there is none, and the caller steps up a
   * level (climbed).
   */
  back(here: string | null): boolean {
    const j = backTarget(this.trail, this.k, here, this.depth)
    if (j < 0) return false
    history.go(j - this.k)
    return true
  }

  /** A step up a level from view `from` (Back with nowhere to go back to, Escape, -): the current entry moves up with it, and Forward comes down to `from` again. */
  climbed(from: View) { this.downs.push(from) }

  /** Forward: down again to the place the last step up left, else the entry Back left ahead. */
  forward() {
    const v = this.downs.pop()
    if (v) { this.onGo(v); return }
    if (this.k < this.top) history.forward()
  }

  /** The furthest entry of this visit: going Back leaves it ahead, a new place cuts it to the new one. */
  private top = 0
  canBack(here: string | null) { return backTarget(this.trail, this.k, here, this.depth) >= 0 }
  get canForward() { return this.downs.length > 0 || this.k < this.top }
}
