// Adapted from zoom-in-architecture's spike/src/places.ts (MIT): Back/Forward in the browser's history, the address holding words. Changed: only at/in are words.
import { same, type View } from './logic.ts'
import type { Visit } from './visit.ts'
import type { Lit } from '../ui/dom.ts'
import type { Reading } from '../ui/anchor.ts'
import type { Aggregate } from '../brief.ts'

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
 * "p:harbor/h:harbor:week/i:harbor:dark-flash". A card moved to another column is in another place.
 */
export type PlacePath = string

/** How deep a place is: 1 the portfolio, 2 a product, one more for each card further in. */
export const pathDepth = (p: PlacePath) => (p ? p.split('/').length + 1 : 1)

/**
 * What an investigation was, beyond its view (Astra 6.3 review 3, rank 1 and barrier 1): the route up and the card picked
 * in it, the reader's line, the pane in front, a phone sheet's height and where Details was being read (review 4,
 * acceptance test 1: "remembering what somebody was actually reading completes it"). An investigation step (a link's chip, a citation's Open on map, a route's
 * destination, a search pick) keeps it on the entry it left, and Back puts it back with the view. `name` is what Back is
 * called while it is the way back there: "Design slotting preview", "Instrument login flow".
 */
export interface Inquiry {
  name: string
  /**
   * The route scene up, on item card `node`: What opens up? or Follow blockers, `picked` the card picked in the forecast
   * or the stop chosen on the route (Astra 6.3 review 4: Exit, then Forward, returned the route to its start); `from`
   * the view, phone sheet and pane it was entered from, where its Exit returns.
   */
  route?: { kind: 'opens' | 'follow'; node: string; picked: string | null; from: { view: View; sheet: string | null; pane: string } }
  /** The reader open at a line: the address's #cite=…. */
  cite?: string
  /** The citation the reader was opened from, where the line read (`cite`) is another (Astra 6.3 review 5, flaw 10). */
  opened?: string
  /** The pane in front of the map (a phone's Plan, a 200% Details), 'map' where none. */
  pane: string
  /** A population of the brief open at the portfolio (ui/population.ts), where a row of it was followed. */
  population?: Aggregate
  /** A footprint pinned on the map (a citation's Open on map lit the cards its line shaped). */
  lit?: Lit
  /** The height a phone's sheet was open to (Astra 6.3 review 4, flaw 1: Forward found Details folded); folded where none. */
  sheet?: 'half' | 'full'
  /**
   * Where it was being read (ui/anchor.ts), on whichever surface was in front: Details at an item's recorded action, a
   * phone's Plan at the final row of the blocked population, the item's page at its Needs.
   */
  anchor?: Reading
  /** The item card whose page (ui/itempage.ts) was open over the map: Back from a link followed on it opens it again (Astra 6.3 review 5, flaw 3). */
  page?: string
  /** Products whose groomer changes were listed in Recent changes (ui/population.ts; Astra 6.3 review 5, flaw 7). */
  groups?: string[]
}

/** A view a step up left, for Forward to come down to, and how deep its entry had climbed before that step (its floor). */
interface Down { view: View; floor: number | undefined }

/**
 * A history entry: the view, its place in the visit (k), the furthest place the visit reached (top), for Forward; for
 * Back the places of the visit's entries up to this one (`trail`), how deep each climbed above where it was arrived at
 * (`floors`: Escape, a wheel or pinch out, a step up, a crumb; one above where a minimap move landed; none where it never
 * did) and how deep this one was arrived at (`arrive`); and the views a step up left while this entry was current
 * (`downs`, the last on top), for Forward.
 */
interface Entry extends View {
  k: number; top: number; trail?: (PlacePath | undefined)[]; floors?: (number | undefined)[]; arrive?: number; downs?: Down[]
  /** Which of the visit's entries up to this one an investigation step arrived at. */
  steps?: boolean[]
  /** What was being investigated here when a step, our Back or our Forward left it: returning puts it back. */
  inquiry?: Inquiry
  /** Arrived at by a step: the investigation it left, which Back returns to and is named for. */
  came?: Inquiry
}

/**
 * The entry Back goes to from entry k, in place `here`, of a visit whose places are `trail` and whose entries climbed to
 * `floors`: the latest one before k in a place shallower than `here`, and no deeper than any entry after it climbed to.
 * So every press climbs: never to a place as deep (a dead press, or sideways back across a jump: a double-click from This
 * week into This month, a link's chip into another product), never down again into a place stepped out of (from Persist
 * the Harbor Notes crumb, then Back: back into Persist), never below where travel climbed to since (after wheel travel
 * out to the portfolio Back left it again for Payments Q3 2027); and it is spent at the portfolio. -1 where none is: Back
 * then steps up a level.
 *
 * An investigation is never skipped (`steps`: the entries an investigation step arrived at; Astra 6.3 review 3, flaw 2):
 * from an entry a step arrived at, Back returns to the entry the step left, whatever its depth and wherever the view has
 * climbed to since; and an entry a step left is where any press reaching it stops: travel on from a step's destination
 * (a double-click across, a move's landing) climbs back to the investigation the step left, never past it to the
 * portfolio above both.
 */
export function backTarget(trail: readonly (PlacePath | undefined)[], floors: readonly (number | undefined)[], k: number, here: PlacePath, steps: readonly (boolean | undefined)[] = []): number {
  if (steps[k] && k > 0 && trail[k - 1] !== undefined) return k - 1
  if (here === '') return -1
  let bound = pathDepth(here) - 1
  for (let j = Math.min(k, trail.length) - 1; j >= 0; j--) {
    bound = Math.min(bound, floors[j + 1] ?? Infinity)
    const p = trail[j]
    if (p !== undefined && (pathDepth(p) <= bound || steps[j + 1])) return j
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
  /**
   * Called when the browser moves to another entry, or Forward returns from a step up: fly there. Moving to another entry
   * also says what was being investigated there (`inquiry`: put back the route, the reader's line and the pane; null:
   * none, so a route or the reader left up belongs to the entry left and goes); a step up's return says nothing (undefined).
   */
  onGo: (v: View, inquiry?: Inquiry | null) => void = () => {}

  private words: (v: View) => PlaceWords
  private viewportW: () => number
  private path: (here: string | null) => PlacePath
  private visit: Visit

  /** `path`: the place a card id (null the portfolio) names, as the cards holding it now (PlacePath). */
  constructor(visit: Visit, words: (v: View) => PlaceWords, viewportW: () => number, path: (here: string | null) => PlacePath) {
    this.visit = visit; this.words = words; this.viewportW = viewportW; this.path = path
    this.begin()
    visit.onMove(state => {
      const s = state as Entry | null
      if (!s || typeof s.z !== 'number') return
      this.top = Math.max(this.top, s.top ?? s.k)
      // This session's trail is the newer; an entry from before a reload fills what it has not seen.
      ;(s.trail ?? []).forEach((h, j) => { if (this.trail[j] === undefined) this.trail[j] = h })
      ;(s.floors ?? []).forEach((f, j) => { if (this.floors[j] === undefined) this.floors[j] = f })
      ;(s.steps ?? []).forEach((f, j) => { if (this.steps[j] === undefined) this.steps[j] = f })
      if (s.trail?.[s.k] !== undefined) this.trail[s.k] = s.trail[s.k]
      // The browser's own Back or Forward leaves the entry as ours does: what was up there is kept for returning to it
      // (the entry left can no longer be written: the browser has moved on, so this session keeps it).
      if (!this.going && this.inquire) this.kept[this.at] = this.inquire()
      this.at = s.k
      this.arrive = s.arrive
      this.downs = [...(s.downs ?? [])]
      this.inquiry = this.kept[s.k] ?? s.inquiry
      this.came = s.came
      this.fresh = null
      // The browser's own Back or Forward, not ours: the entries our Back left ahead are no longer what Forward means.
      if (!this.going) this.ahead = []
      this.going = false
      this.onGo(s, this.inquiry ?? null)
    })
  }

  /** The visit as its current entry has it: at the start, and again when the page around the map goes to a place this visit never was at. */
  begin() {
    const s = this.visit.state as Entry | null
    this.at = this.k
    this.top = Math.max(this.k, s?.top ?? 0)
    this.trail = [...(s?.trail ?? [])]
    this.floors = [...(s?.floors ?? [])]
    this.arrive = s?.arrive
    this.downs = [...(s?.downs ?? [])]
    this.steps = [...(s?.steps ?? [])]
    this.inquiry = s?.inquiry
    this.came = s?.came
    this.dropAtRest = false
    this.kept = []
    this.pending = null
    this.ahead = []
    this.going = false
    this.routes = []
    this.fresh = null
  }

  /** The entry this session last stood on: popstate names it, as the entry left, after the browser has moved. */
  private at = 0
  /** What was up on each entry as this session last left it, by Back or Forward, ours or the browser's. */
  private kept: (Inquiry | undefined)[] = []

  private get k() { return (this.visit.state as Entry | null)?.k ?? 0 }

  /** Each entry's place, for Back (backTarget). */
  private trail: (PlacePath | undefined)[] = []
  /** How deep each entry climbed above where it was arrived at, for Back (backTarget). */
  private floors: (number | undefined)[] = []
  /** How deep the current entry was arrived at: written by its first rest where a record did not say. */
  private arrive: number | undefined
  /** The views a step up left in the current entry, the last on top: Forward goes down again to them. */
  private downs: Down[] = []
  /** A minimap drag let go, its place named by its first rest: that rest drops the visits at or below it (record). */
  private dropAtRest = false
  /** Which entries an investigation step arrived at, for Back (backTarget). */
  private steps: (boolean | undefined)[] = []
  /** What the current entry was investigating when a step left it (put back by Back), and the investigation a step to it left. */
  private inquiry: Inquiry | undefined
  private came: Inquiry | undefined
  /** The investigation the next record leaves by a step (step), taken before the step put its surfaces away. */
  private pending: Inquiry | null = null
  /** The entries our Back left, the last on top: Forward returns to the one it left, not to the entry after where it landed. */
  private ahead: number[] = []
  /** Our Back or Forward is moving the browser (popstate then keeps `ahead`). */
  private going = false

  private entry(v: View, k: number, downs: Down[], arrive: number | undefined, own: { inquiry?: Inquiry; came?: Inquiry } = { inquiry: this.inquiry, came: this.came }): Entry {
    const e: Entry = { ...v, k, top: this.top, trail: this.trail.slice(0, k + 1), floors: this.floors.slice(0, k + 1), arrive, downs, steps: this.steps.slice(0, k + 1).map(Boolean) }
    if (own.inquiry) e.inquiry = own.inquiry
    if (own.came) e.came = own.came
    return e
  }

  /**
   * The next go-to is an investigation step from `inquiry` (a link's chip, a citation's Open on map, a route's destination,
   * a search pick): the entry it leaves keeps the investigation for Back, and the entry it arrives at is named for it.
   * Null takes back a step that went nowhere (its card was the place already).
   */
  step(inquiry: Inquiry | null) { this.pending = inquiry }

  /** What is being investigated now, taken as Back or Forward leaves an entry so returning to it finds it as it was. */
  inquire: (() => Inquiry) | null = null

  /** The current entry keeps what is being investigated, as Back or Forward leaves it. */
  private keep() {
    if (!this.inquire) return
    this.inquiry = this.inquire()
    this.kept[this.k] = this.inquiry
    const s = this.visit.state as Entry | null
    if (s) this.visit.replace({ ...s, inquiry: this.inquiry }, this.visit.search, this.inquiry.cite ?? '')
  }

  /** Which entries a route's opening added (opened): its own Exit leaves them as Back does. */
  private routes: (boolean | undefined)[] = []

  /**
   * A route (What opens up?, Follow blockers) opens over view `at`: an investigation of its own, so it gets an entry, as
   * a step from `origin` (what was up before it). Back from inside it returns to the origin, named for it; Forward opens
   * it again; Back from a destination it led to returns into it.
   */
  opened(origin: Inquiry, at: View) {
    this.pending = origin
    this.record(at, at)
    this.routes[this.k] = true
  }

  /** What is up on the current entry now (a route just drawn), for returning to it by Back or Forward. */
  note(inq: Inquiry) { this.kept[this.k] = inq }

  /**
   * The route's own Exit (or Escape) on the entry its opening added: back to the entry it was opened from, as Back, so
   * Forward opens it again and no Back is left that returns to where Exit already went. False on any other entry.
   */
  leaveRoute(): boolean {
    const k = this.k
    if (!this.routes[k] || !this.steps[k] || k === 0 || this.downs.length) return false
    this.ahead.push(k)
    this.going = true
    this.visit.go(-1)
    return true
  }

  /** What Forward returns to, by the name of what was up there when it was left (a phone's reader offers it). */
  get forwardName(): string | null {
    if (this.downs.length) return null
    const k = this.k, a = this.ahead.filter(j => j > k && j <= this.top).at(-1)
    const j = a ?? (k < this.top ? k + 1 : -1)
    return j > k ? this.kept[j]?.name || null : null
  }

  /** What Back is named for: the investigation a step to this entry left, null where Back is no such return. */
  get backName(): string | null { return this.steps[this.k] && this.came?.name ? this.came.name : null }

  private url(v: View) { return placeUrl(this.visit.search, this.words(v)) }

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
    this.visit.replace(this.entry(v, k, this.downs, this.arrive), this.url(v), this.visit.hash)
  }

  /** Whether the address says view v's words, as update writes them. */
  says(v: View): boolean { return this.url(v) === this.visit.search }

  /** Where the current entry started, while nothing has moved since: leaving it again adds nothing. */
  private fresh: View | null = null

  /**
   * Leaving `from` for `to` (by default, for wherever the view goes next): `from` keeps its entry
   * and `to` gets a new one. Leaving a place just arrived at, before it moved, adds nothing. With `drop` (a minimap move)
   * the visits at or below the level it lands on are behind it: Back from there climbs above that level (backTarget).
   */
  record(from: View, to: View = from, drop = false) {
    const inquiry = this.pending
    this.pending = null
    // A step always leaves its own entry: the investigation it leaves is one Back returns to, however fresh.
    if (!inquiry && this.fresh && same(this.fresh, from, this.viewportW())) {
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
    this.steps[k + 1] = !!inquiry
    this.steps.length = k + 2
    this.dropAtRest = drop && to === from
    const left = this.arrive
    // Where the view goes next (a drag let go), the first rest says how deep it arrived.
    this.arrive = to === from ? undefined : pathDepth(this.trail[k + 1]!)
    // Gone on from here, the steps up taken in this entry are behind: Forward from it goes to the new place.
    this.downs = []
    this.ahead = []
    // The entry left keeps what a step left it investigating (its reader's line in its address too); left by travel, it
    // is a place again, and Back to it puts back no route or reader the view went on from.
    this.visit.replace(this.entry(from, k, [], left, { inquiry: inquiry ?? undefined, came: this.came }), this.url(from), inquiry?.cite ?? '')
    this.kept[k] = inquiry ?? undefined
    this.kept.length = k + 1
    this.routes.length = k + 1
    this.at = k + 1
    this.inquiry = undefined
    this.came = inquiry ?? undefined
    this.visit.push(this.entry(to, k + 1, [], this.arrive), this.url(to))
    this.fresh = to === from ? from : null
  }

  /** The view moved on from where its entry started. */
  moved(v: View) { if (this.fresh && !same(this.fresh, v, this.viewportW())) this.fresh = null }

  /**
   * Back from view `here`'s place to the entry backTarget picks; false where there is none, and the caller steps up a
   * level (climbed).
   */
  back(here: string | null): boolean {
    const j = backTarget(this.trail, this.floors, this.k, this.path(here), this.steps)
    if (j < 0) return false
    this.keep()
    this.ahead.push(this.k)
    this.going = true
    this.visit.go(j - this.k)
    return true
  }

  /**
   * A step up a level from view `from` (Back with nowhere to go back to, Escape, -, Fit, an ancestor's crumb): the current
   * entry moves up with it, and Forward comes down to `from` again.
   */
  climbed(from: View) { this.downs.push({ view: from, floor: this.floors[this.k] }) }

  /**
   * Forward: down again to the place the last step up left, the entry's floor as it was there (after Fit and Forward, Back
   * skipped This week), else the entry our last Back left (one Forward undoes one Back, however many entries it passed
   * over), else the next entry.
   */
  forward() {
    const d = this.downs.pop()
    if (d) { this.floors[this.k] = d.floor; this.onGo(d.view); return }
    const k = this.k
    while (this.ahead.length && (this.ahead.at(-1)! <= k || this.ahead.at(-1)! > this.top)) this.ahead.pop()
    const j = this.ahead.pop() ?? (k < this.top ? k + 1 : k)
    if (j === k) return
    this.keep()
    this.going = true
    this.visit.go(j - k)
  }

  /** The furthest entry of this visit: going Back leaves it ahead, a new place cuts it to the new one. */
  private top = 0
  canBack(here: string | null) { return backTarget(this.trail, this.floors, this.k, this.path(here), this.steps) >= 0 }
  get canForward() { return this.downs.length > 0 || this.k < this.top }
}
