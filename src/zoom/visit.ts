// Where the map's history is kept: the browser's, or that of the page the map is a part of (embed.ts).

/** An entry's state is the visit's own business (places.ts Entry). */
export interface Visit {
  readonly state: unknown
  /** The place's words, as an address's query has them, and the citation the reader shows (`#cite=…`). */
  readonly search: string
  readonly hash: string
  replace: (state: unknown, search: string, hash: string) => void
  push: (state: unknown, search: string) => void
  go: (n: number) => void
  /** Another entry is the current one, by Back or Forward, ours or the browser's. */
  onMove: (moved: (state: unknown) => void) => void
}

/** The browser's own history and address. */
export const browserVisit: Visit = {
  get state() { return history.state as unknown },
  get search() { return location.search },
  get hash() { return location.hash },
  replace: (state, search, hash) => history.replaceState(state, '', `${location.pathname}${search}${hash}`),
  push: (state, search) => history.pushState(state, '', `${location.pathname}${search}`),
  go: n => history.go(n),
  onMove: moved => addEventListener('popstate', e => moved(e.state)),
}

/** What the page around the map does for its history. */
export interface Shelf {
  /** The map is at another place; `push`: one to come back from. */
  place: (query: string, push: boolean) => void
  /** Back (below 0) or Forward by `n` of the page's own steps. */
  travel: (n: number) => void
}

const WORDS = ['at', 'cite', 'in']
/** A place's words in one line, for the page's address: sorted, so that equal places are equal text. */
export function queryOf(search: string, hash: string): string {
  const q = new URLSearchParams(search), cite = /^#cite=(.+)$/.exec(hash)
  if (cite) q.set('cite', cite[1])
  return new URLSearchParams(WORDS.flatMap(k => (q.get(k) ? [[k, q.get(k)!]] : []))).toString()
}
/** The same words back as a place's query and citation. */
export function wordsOf(query: string): { search: string; hash: string } {
  const q = new URLSearchParams(query), cite = q.get('cite')
  q.delete('cite')
  const search = q.toString()
  return { search: search && `?${search}`, hash: cite ? `#cite=${cite}` : '' }
}

/** `step`: which of the page's steps the entry is on. Two entries of one place are one step: an address has no second name for it. */
interface Kept { state: unknown; search: string; hash: string; step: number }

/**
 * The history kept by the page around the map: its address names the places and its Back walks them. A frame that wrote
 * history of its own would add steps the page cannot name. The entries' states (cameras, investigations) stay here, so
 * Back returns to a place as it was left.
 */
export class HostedVisit implements Visit {
  private entries: Kept[]
  private at = 0
  /** The entry our own Back or Forward asked the page for. */
  private asked: number | null = null
  private moved: (state: unknown) => void = () => {}
  /** The words the page's address has. */
  private said: string
  /** The page went to a place this visit has no entry of. */
  onNew: () => void = () => {}

  private shelf: Shelf

  constructor(shelf: Shelf, query: string) {
    this.shelf = shelf
    this.said = query
    this.entries = [{ state: null, ...wordsOf(query), step: 0 }]
  }

  private get here() { return this.entries[this.at] }
  get state() { return this.here.state }
  get search() { return this.here.search }
  get hash() { return this.here.hash }
  onMove(moved: (state: unknown) => void) { this.moved = moved }

  private tell(push: boolean) {
    const query = queryOf(this.here.search, this.here.hash)
    if (query === this.said) return
    this.said = query
    this.shelf.place(query, push)
  }

  replace(state: unknown, search: string, hash: string) {
    // An entry of the place before it, gone on to another one: that is a step now. One with entries after it stays where it is.
    const before = this.entries[this.at - 1]
    const on = this.at === this.entries.length - 1 && before?.step === this.here.step && queryOf(search, hash) !== queryOf(before.search, before.hash)
    this.entries[this.at] = { state, search, hash, step: this.here.step + (on ? 1 : 0) }
    this.tell(on)
  }

  push(state: unknown, search: string) {
    const step = this.here.step + (queryOf(search, '') === this.said ? 0 : 1)
    this.entries.splice(++this.at, Infinity, { state, search, hash: '', step })
    this.tell(true)
  }

  go(n: number) {
    const to = this.entries[this.at + n]
    if (!to) return
    const steps = to.step - this.here.step
    // The same step of the page: the move is ours alone. It is heard later, as a browser's is.
    if (steps === 0) { const at = this.at + n; queueMicrotask(() => this.land(at)); return }
    this.asked = this.at + n
    this.shelf.travel(steps)
  }

  private land(at: number) {
    this.at = at
    this.asked = null
    this.moved(this.here.state)
    this.tell(false)
  }

  /** The page moved to a place: the entry our own move asked for, else the nearest one of that place, else a new visit. */
  arrived(query: string) {
    this.said = query
    const named = (k: number) => this.entries[k] && this.entries[k].state !== null && queryOf(this.entries[k].search, this.entries[k].hash) === query
    const near = this.entries.map((_, k) => k).filter(named).sort((a, b) => Math.abs(a - this.at) - Math.abs(b - this.at))
    const at = this.asked !== null && named(this.asked) ? this.asked : near[0]
    if (at !== undefined) { this.land(at); return }
    this.asked = null
    this.at = 0
    this.entries = [{ state: null, ...wordsOf(query), step: 0 }]
    this.onNew()
  }
}
