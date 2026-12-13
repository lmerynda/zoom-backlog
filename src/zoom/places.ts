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
 * A place as the cards holding it when the view was there, the product first, joined by "/": "" the portfolio,
 * "p:harbor/h:harbor:week/i:dark-flash". A card moved to another column is in another place.
 */
export type PlacePath = string

/** How deep a place is: 1 the portfolio, 2 a product, one more for each card further in. */
export const pathDepth = (p: PlacePath) => (p ? p.split('/').length + 1 : 1)

/** A view a step up left, for Forward to come down to, and how deep its entry had climbed before that step (its floor). */
interface Down { view: View; floor: number | undefined }

/**
 * A history entry: the view, its place in the visit (k), the furthest place the visit reached (top), for Forward; for
 * Back the places of the visit's entries up to this one (`trail`), how deep each climbed above where it was arrived at
 * (`floors`: Escape, a wheel or pinch out, a step up, a crumb; one above where a minimap move landed; none where it never
 * did) and how deep this one was arrived at (`arrive`); and the views a step up left while this entry was current
 * (`downs`, the last on top), for Forward.
 */
interface Entry extends View { k: number; top: number; trail?: (PlacePath | undefined)[]; floors?: (number | undefined)[]; arrive?: number; downs?: Down[] }

/**
 * The entry Back goes to from entry k, in place `here`, of a visit whose places are `trail` and whose entries climbed to
 * `floors`: the latest one before k in a place shallower than `here`, and no deeper than any entry after it climbed to.
 * So every press climbs: never to a place as deep (a dead press, or sideways back across a jump: a double-click from This
 * week into This month, a link's chip into another product), never down again into a place stepped out of (from Persist
 * the Harbor Notes crumb, then Back: back into Persist), never below where travel climbed to since (after wheel travel
 * out to the portfolio Back left it again for Payments Q3 2027); and it is spent at the portfolio. -1 where none is: Back
 * then steps up a level.
 */
export function backTarget(trail: readonly (PlacePath | undefined)[], floors: readonly (number | undefined)[], k: number, here: PlacePath): number {
  if (here === '') return -1
  let bound = pathDepth(here) - 1
  for (let j = Math.min(k, trail.length) - 1; j >= 0; j--) {
    bound = Math.min(bound, floors[j + 1] ?? Infinity)
    const p = trail[j]
    if (p !== undefined && pathDepth(p) <= bound) return j
  }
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
  private path: (here: string | null) => PlacePath

  /** `path`: the place a card id (null the portfolio) names, as the cards holding it now (PlacePath). */
  constructor(words: (v: View) => PlaceWords, viewportW: () => number, path: (here: string | null) => PlacePath) {
    this.words = words; this.viewportW = viewportW; this.path = path
    const s = history.state as Entry | null
    this.top = Math.max(this.k, s?.top ?? 0)
    this.trail = [...(s?.trail ?? [])]
    this.floors = [...(s?.floors ?? [])]
    this.arrive = s?.arrive
    this.downs = [...(s?.downs ?? [])]
    addEventListener('popstate', e => {
      const s = e.state as Entry | null
      if (!s || typeof s.z !== 'number') return
      this.top = Math.max(this.top, s.top ?? s.k)
      // This session's trail is the newer; an entry from before a reload fills what it has not seen.
      ;(s.trail ?? []).forEach((h, j) => { if (this.trail[j] === undefined) this.trail[j] = h })
      ;(s.floors ?? []).forEach((f, j) => { if (this.floors[j] === undefined) this.floors[j] = f })
      if (s.trail?.[s.k] !== undefined) this.trail[s.k] = s.trail[s.k]
      this.arrive = s.arrive
      this.downs = [...(s.downs ?? [])]
      this.fresh = null
      this.onGo(s)
    })
  }

  private get k() { return (history.state as Entry | null)?.k ?? 0 }

  /** Each entry's place, for Back (backTarget). */
  private trail: (PlacePath | undefined)[]
  /** How deep each entry climbed above where it was arrived at, for Back (backTarget). */
  private floors: (number | undefined)[]
  /** How deep the current entry was arrived at: written by its first rest where a record did not say. */
  private arrive: number | undefined
  /** The views a step up left in the current entry, the last on top: Forward goes down again to them. */
  private downs: Down[]
  /** A minimap drag let go, its place named by its first rest: that rest drops the visits at or below it (record). */
  private dropAtRest = false

  private entry(v: View, k: number, downs: Down[], arrive: number | undefined): Entry {
    return { ...v, k, top: this.top, trail: this.trail.slice(0, k + 1), floors: this.floors.slice(0, k + 1), arrive, downs }
  }

  /** The current entry becomes this view, without adding one; a place above where the entry was arrived at is a climb. */
  update(v: View) {
    this.moved(v)
    const k = this.k, p = this.path(v.here ?? null), d = pathDepth(p)
    this.trail[k] = p
    if (this.arrive === undefined) {
      this.arrive = d
      if (this.dropAtRest) this.floors[k] = Math.min(this.floors[k] ?? Infinity, d - 1)
      this.dropAtRest = false
    } else if (d < this.arrive) this.floors[k] = Math.min(this.floors[k] ?? Infinity, d)
    // A citation the reader shows (#cite=…) stays in the address while the view under it settles.
    history.replaceState(this.entry(v, k, this.downs, this.arrive), '', placeUrl(location.search, this.words(v)) + location.hash)
  }

  /** Whether the address says view v's words, as update writes them. */
  says(v: View): boolean { return placeUrl(location.search, this.words(v)) === location.search }

  /** Where the current entry started, while nothing has moved since: leaving it again adds nothing. */
  private fresh: View | null = null

  /**
   * Leaving `from` for `to` (by default, for wherever the view goes next): `from` keeps its entry
   * and `to` gets a new one. Leaving a place just arrived at, before it moved, adds nothing. With `drop` (a minimap move)
   * the visits at or below the level it lands on are behind it: Back from there climbs above that level (backTarget).
   */
  record(from: View, to: View = from, drop = false) {
    if (this.fresh && same(this.fresh, from, this.viewportW())) {
      if (drop && to !== from) this.floors[this.k] = Math.min(this.floors[this.k] ?? Infinity, pathDepth(this.path(to.here ?? null)) - 1)
      else if (drop) { this.arrive = undefined; this.dropAtRest = true }
      return
    }
    const k = this.k
    this.top = k + 1
    // The place `from` was last written at keeps its path: a card moved since (Mark done, a move to This month) was there.
    const was = this.trail[k], id = from.here ?? null
    if (was === undefined || !(id == null ? was === '' : was === id || was.endsWith(`/${id}`))) this.trail[k] = this.path(id)
    this.trail[k + 1] = this.path(to.here ?? null)
    this.trail.length = k + 2
    this.floors[k + 1] = drop && to !== from ? pathDepth(this.trail[k + 1]!) - 1 : undefined
    this.floors.length = k + 2
    this.dropAtRest = drop && to === from
    const left = this.arrive
    // Where the view goes next (a drag let go), the first rest says how deep it arrived.
    this.arrive = to === from ? undefined : pathDepth(this.trail[k + 1]!)
    // Gone on from here, the steps up taken in this entry are behind: Forward from it goes to the new place.
    this.downs = []
    history.replaceState(this.entry(from, k, [], left), '', placeUrl(location.search, this.words(from)))
    history.pushState(this.entry(to, k + 1, [], this.arrive), '', placeUrl(location.search, this.words(to)))
    this.fresh = to === from ? from : null
  }

  /** The view moved on from where its entry started. */
  moved(v: View) { if (this.fresh && !same(this.fresh, v, this.viewportW())) this.fresh = null }

  /**
   * Back from view `here`'s place to the entry backTarget picks; false where there is none, and the caller steps up a
   * level (climbed).
   */
  back(here: string | null): boolean {
    const j = backTarget(this.trail, this.floors, this.k, this.path(here))
    if (j < 0) return false
    history.go(j - this.k)
    return true
  }

  /**
   * A step up a level from view `from` (Back with nowhere to go back to, Escape, -, Fit, an ancestor's crumb): the current
   * entry moves up with it, and Forward comes down to `from` again.
   */
  climbed(from: View) { this.downs.push({ view: from, floor: this.floors[this.k] }) }

  /**
   * Forward: down again to the place the last step up left, the entry's floor as it was there (after Fit and Forward, Back
   * skipped This week), else the entry Back left ahead.
   */
  forward() {
    const d = this.downs.pop()
    if (d) { this.floors[this.k] = d.floor; this.onGo(d.view); return }
    if (this.k < this.top) history.forward()
  }

  /** The furthest entry of this visit: going Back leaves it ahead, a new place cuts it to the new one. */
  private top = 0
  canBack(here: string | null) { return backTarget(this.trail, this.floors, this.k, this.path(here)) >= 0 }
  get canForward() { return this.downs.length > 0 || this.k < this.top }
}
