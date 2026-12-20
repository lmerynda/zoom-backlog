import { beforeEach, describe, expect, it } from 'vitest'
import { arrowedPlace, clickedPlace, type View } from '../../src/zoom/logic.ts'
import { backTarget, pathDepth, placeUrl, placeWords, Places, PORTFOLIO, type Inquiry } from '../../src/zoom/places.ts'
import { browserVisit } from '../../src/zoom/visit.ts'

// The portfolio (0) holds Harbor (1) and Trailhead (7). Harbor's columns: This week (2), This month (3). This week holds
// the Sync epic (4) with its queue item (5) and its retry item (10), and an item of its own, the dark flash (11); This
// month holds an item (6). Trailhead's This week (8) holds an item (9).
const parent = [-1, 0, 1, 1, 2, 4, 3, 0, 7, 8, 4, 2]
const chain = (i: number) => { const c: number[] = []; for (let a = i; a >= 0; a = parent[a]) c.unshift(a); return c }
const column = (i: number) => i === 2 || i === 3 || i === 8
const leaf = (i: number) => i > 0 && !parent.includes(i)

describe('clickedPlace: a click leaves the view in a place holding its selection', () => {
  it('a card inside the place keeps the place', () => {
    expect(clickedPlace(chain(2), chain(5), leaf)).toEqual(chain(2))
    expect(clickedPlace(chain(4), chain(5), leaf)).toEqual(chain(4))
    expect(clickedPlace(chain(4), chain(10), leaf)).toEqual(chain(4))
  })
  it('a card holding the place keeps the place (This week clicked behind the open Sync epic)', () => {
    expect(clickedPlace(chain(4), chain(2), leaf)).toEqual(chain(4))
    expect(clickedPlace(chain(5), chain(4), leaf)).toEqual(chain(5))
  })
  it('a card beside the epic in its column moves the place to the column (?in=h:harbor:week&at=i:dark-flash)', () => {
    expect(clickedPlace(chain(4), chain(11), leaf)).toEqual(chain(2))
  })
  it('from an open item, another item is the place', () => {
    expect(clickedPlace(chain(5), chain(10), leaf)).toEqual(chain(10))
    expect(clickedPlace(chain(5), chain(11), leaf)).toEqual(chain(11))
    expect(clickedPlace(chain(5), chain(9), leaf)).toEqual(chain(9))
  })
  it('a neighbour column moves the place to the product holding both (This month clicked in This week)', () => {
    expect(clickedPlace(chain(2), chain(3), leaf)).toEqual([0, 1])
    expect(clickedPlace(chain(5), chain(3), leaf)).toEqual([0, 1])
    expect(clickedPlace(chain(4), chain(6), leaf)).toEqual([0, 1])
  })
  it('another product moves the place to the portfolio; a card inside another product, to that product', () => {
    expect(clickedPlace(chain(1), chain(7), leaf)).toEqual([0])
    expect(clickedPlace(chain(2), chain(7), leaf)).toEqual([0])
    expect(clickedPlace(chain(2), chain(9), leaf)).toEqual([0, 7])
    expect(clickedPlace(chain(4), chain(8), leaf)).toEqual([0, 7])
  })
  it('at the portfolio a product stays; a card inside one makes its product the place', () => {
    expect(clickedPlace([0], chain(7), leaf)).toEqual([0])
    expect(clickedPlace([0], chain(8), leaf)).toEqual([0, 7])
    expect(clickedPlace([0], chain(9), leaf)).toEqual([0, 7])
  })
})

describe('arrowedPlace: an arrow out of the place takes the place with it', () => {
  it('a card inside the place keeps the place, at any depth', () => {
    expect(arrowedPlace(chain(2), chain(4), column, leaf)).toEqual(chain(2))
    expect(arrowedPlace(chain(4), chain(5), column, leaf)).toEqual(chain(4))
    expect(arrowedPlace(chain(1), chain(6), column, leaf)).toEqual(chain(1))
  })
  it('from an open item, the item stepped to is the place (the queue, then Retry sends with backoff)', () => {
    expect(arrowedPlace(chain(5), chain(10), column, leaf)).toEqual(chain(10))
    expect(arrowedPlace(chain(10), chain(11), column, leaf)).toEqual(chain(11))
  })
  it('from the epic, a card beside it in its column makes the column the place', () => {
    expect(arrowedPlace(chain(4), chain(11), column, leaf)).toEqual(chain(2))
  })
  it('a card in the next column makes that column the place', () => {
    expect(arrowedPlace(chain(2), chain(6), column, leaf)).toEqual(chain(3))
    expect(arrowedPlace(chain(4), chain(6), column, leaf)).toEqual(chain(3))
    expect(arrowedPlace(chain(5), chain(9), column, leaf)).toEqual(chain(9))
  })
  it('a column stepped to is not its own place: the product holding both is', () => {
    expect(arrowedPlace(chain(4), chain(3), column, leaf)).toEqual([0, 1])
    expect(arrowedPlace(chain(5), chain(3), column, leaf)).toEqual([0, 1])
  })
  it('a product stepped to from inside another: the portfolio', () => {
    expect(arrowedPlace(chain(2), chain(7), column, leaf)).toEqual([0])
  })
})

describe('backTarget: Back climbs, never down into a place stepped out of nor to the place it is in', () => {
  // Places as the cards holding them, product first; '' is the portfolio. `none`: no entry climbed.
  const P = '', harbor = 'p:h', week = 'p:h/w', month = 'p:h/m', sync = 'p:h/w/s', queue = 'p:h/w/s/q', tweek = 'p:t/w', none: number[] = []
  it('goes to the place before', () => {
    expect(backTarget([P, harbor, week, sync], none, 3, sync)).toBe(2)
    expect(backTarget([P, harbor, week], none, 2, week)).toBe(1)
    expect(backTarget([P, harbor], none, 1, harbor)).toBe(0)
  })
  it('every press is strictly shallower: never sideways or down again across a jump (a double-click from This week into This month, a chip into Trailhead)', () => {
    expect(backTarget([P, queue, tweek], none, 2, tweek)).toBe(0)
    expect(backTarget([P, week, tweek], none, 2, tweek)).toBe(0)
    expect(backTarget([P, harbor, week, month], none, 3, month)).toBe(1)
    expect(backTarget([week, month], none, 1, month)).toBe(-1)
    expect(backTarget([P, 'p:h/w/f', 'p:h/m/f'], none, 2, 'p:h/m/f')).toBe(0)
  })
  it('a minimap move drops the visits at or below where it landed (floor one above it): from Ledgerly\'s This week, Harbor\'s week and queue are behind', () => {
    // Harbor (2), its week (3), the queue (5), then the minimap to Trailhead's week (3, floor 2), then wheeled into an epic there.
    expect(backTarget([P, harbor, week, queue, tweek], [undefined, undefined, undefined, undefined, 2], 4, tweek)).toBe(1)
    expect(backTarget([P, harbor, week, queue, 'p:t/w/e'], [undefined, undefined, undefined, undefined, 2], 4, 'p:t/w/e')).toBe(1)
    expect(backTarget([P, week, queue, tweek], [undefined, undefined, undefined, 2], 3, tweek)).toBe(0)
  })
  it('never below where an entry after it climbed to: wheeled out to the portfolio, never back into Q3', () => {
    // Q3 (3), then into its epic and wheeled out to Harbor (2), then into Search's month (3): Back reaches Harbor's entry,
    // then passes over Q3.
    expect(backTarget(['p:a/q3', harbor, month], [undefined, 2], 2, month)).toBe(1)
    expect(backTarget(['p:a/q3', harbor, month], [undefined, 2], 1, harbor)).toBe(-1)
    expect(backTarget([P, 'p:a/q3', harbor], [undefined, undefined, 2], 2, harbor)).toBe(0)
    expect(backTarget([sync, week, month], [undefined, 3], 2, month)).toBe(-1)
    expect(backTarget([sync, harbor, month], [undefined, 3], 2, month)).toBe(1)
    expect(backTarget([sync, week, month], [undefined, 3], 1, week)).toBe(-1)
  })
  it('is spent at the portfolio, whatever came before', () => {
    expect(backTarget([week, P], none, 1, P)).toBe(-1)
    expect(backTarget([harbor, sync, P], none, 2, P)).toBe(-1)
  })
  it('passes over the place it is in (stepped out of the epic to This month: the month entry before it)', () => {
    expect(backTarget([P, harbor, month, month], [undefined, undefined, undefined, 3], 3, month)).toBe(1)
    expect(backTarget([P, harbor, harbor], none, 2, harbor)).toBe(0)
  })
  it('none at the start of a visit, nor past an entry never seen', () => {
    expect(backTarget([], none, 0, sync)).toBe(-1)
    expect(backTarget([sync], none, 0, sync)).toBe(-1)
    expect(backTarget([undefined, week], none, 1, week)).toBe(-1)
  })
  it('counts the entries a visit has, not more: k past the trail reads only what it holds', () => {
    expect(backTarget([harbor], none, 5, week)).toBe(0)
  })
  it('depth: the portfolio 1, a product 2, one more a card', () => {
    expect([P, harbor, week, sync].map(pathDepth)).toEqual([1, 2, 3, 4])
  })
})

describe('placeWords: the address read back as the words placeUrl wrote', () => {
  it('an empty `in` or `at` is no word, not a card that is gone', () => {
    expect(placeWords('?in=')).toEqual({ in: null, at: null })
    expect(placeWords('?at=')).toEqual({ in: null, at: null })
    expect(placeWords('?in=&at=i:sync-queue')).toEqual({ in: null, at: 'i:sync-queue' })
    expect(placeWords('')).toEqual({ in: null, at: null })
  })
  it('reads back every place placeUrl writes, other words kept', () => {
    const cases = [
      { in: 'h:harbor:week', at: 'i:sync-queue' },
      { in: 'p:harbor', at: 'h:harbor:month' },
      { in: null, at: 'i:e-sync' },
      { in: 'i:e-sync', at: null },
      { in: null, at: null },
      { in: 'i:ünïcødé:42', at: 'i:q-10' },
    ]
    for (const w of cases) {
      const url = placeUrl('?lens=risk&in=old&at=old', w)
      expect(placeWords(url)).toEqual(w)
      expect(new URLSearchParams(url).get('lens')).toBe('risk')
    }
  })
  it('a selection on the portfolio names the portfolio, unlike a selection that is the place', () => {
    const url = placeUrl('', { in: PORTFOLIO, at: 'p:harbor' })
    expect(url).toBe('?in=all&at=p%3Aharbor')
    expect(placeWords(url)).toEqual({ in: PORTFOLIO, at: 'p:harbor' })
    expect(url).not.toBe(placeUrl('', { in: 'p:harbor', at: 'p:harbor' }))
  })
  it('a selection that is the place is written once and read as the selection', () => {
    expect(placeUrl('', { in: 'i:e-sync', at: 'i:e-sync' })).toBe('?at=i%3Ae-sync')
    expect(placeWords('?at=i:e-sync')).toEqual({ in: null, at: 'i:e-sync' })
  })
})

/**
 * The browser's history for Places, in memory: entries, the current one, and popstate fired as a step lands (the real one
 * fires a moment later, which changes nothing Places does).
 */
function fakeHistory() {
  const entries: { state: unknown; url: string }[] = [{ state: null, url: '' }]
  let at = 0
  const listeners: ((e: { state: unknown }) => void)[] = []
  const g = globalThis as Record<string, unknown>
  g.location = { pathname: '', hash: '', get search() { return entries[at].url } }
  g.addEventListener = (type: string, f: (e: { state: unknown }) => void) => { if (type === 'popstate') listeners.push(f) }
  const go = (n: number) => { const to = Math.max(0, Math.min(entries.length - 1, at + n)); if (to === at) return; at = to; for (const f of listeners) f({ state: entries[at].state }) }
  g.history = {
    get state() { return entries[at].state },
    replaceState(state: unknown, _t: string, url: string) { entries[at] = { state: structuredClone(state), url } },
    pushState(state: unknown, _t: string, url: string) { entries.length = at + 1; entries.push({ state: structuredClone(state), url }); at++ },
    go, back: () => go(-1), forward: () => go(1),
  }
}

describe('Places: Back climbs a level or more on every press, Forward comes down again', () => {
  // A card id's place, as the cards holding it (main.ts placePath).
  const paths: Record<string, string> = { 'p:h': 'p:h', 'h:w': 'p:h/h:w', 'i:s': 'p:h/h:w/i:s', 'i:q': 'p:h/h:w/i:s/i:q', 'h:lw': 'p:l/h:lw', 'p:l': 'p:l' }
  const view = (here: string | null, x = 0): View => ({ x, y: 0, z: 1, selected: null, here })
  let went: View[] = []
  let places: Places
  /** Where the view is now and what Back does there: a step back along the history, else a step up (main.ts goUp). */
  const backFrom = (here: string | null) => { if (!places.back(here)) return 'up'; const v = history.state as View; places.update(view(v.here ?? null, v.x)); return v.here ?? null }
  beforeEach(() => {
    fakeHistory()
    went = []
    places = new Places(browserVisit, v => ({ at: v.selected, in: v.here }), () => 1000, h => (h ? paths[h] : ''))
    places.onGo = v => { went.push(v) }
    places.update(view(null))
  })
  /** A dive (a double-click, Enter, a search pick): a step Back returns from. */
  const dive = (from: string | null, to: string, x: number) => { places.record(view(from, x - 1), view(to, x)); places.update(view(to, x)) }

  it('an ancestor crumb steps up in place: from Persist the Harbor crumb, Back climbs to the portfolio and Forward comes down to Persist', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3); dive('i:s', 'i:q', 4)
    places.climbed(view('i:q', 4)); places.update(view('p:h', 5))
    expect(places.canForward).toBe(true)
    places.forward(); places.update(went.at(-1)!)
    expect(went.at(-1)?.here).toBe('i:q')
    places.climbed(view('i:q', 4)); places.update(view('p:h', 5))
    expect(backFrom('p:h')).toBe(null)
    expect(backFrom(null)).toBe('up')
  })
  it('a go-to recorded to a shallower place that is no investigation step never sends Back down again into the place it left', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3); dive('i:s', 'i:q', 4)
    dive('i:q', 'p:h', 5)
    expect(backFrom('p:h')).toBe(null)
  })
  it('Forward after Fit restores the floor: the next Back steps up one level to This week, never skipping it', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3)
    places.climbed(view('i:s', 3)); places.update(view('p:h', 6))
    places.forward(); places.update(went.at(-1)!)
    expect(backFrom('i:s')).toBe('h:w')
    expect(backFrom('h:w')).toBe('p:h')
    expect(backFrom('p:h')).toBe(null)
  })
  it('Forward after the Portfolio crumb restores the floor too: Back climbs This week, Harbor, the portfolio', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3)
    places.climbed(view('i:s', 3)); places.update(view(null, 7))
    places.forward(); places.update(went.at(-1)!)
    expect(backFrom('i:s')).toBe('h:w')
    expect(backFrom('h:w')).toBe('p:h')
  })
  it('Forward down two steps up restores each floor in turn', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3)
    places.climbed(view('i:s', 3)); places.update(view('h:w', 8))
    places.climbed(view('h:w', 8)); places.update(view(null, 9))
    places.forward(); places.update(went.at(-1)!)
    expect(went.at(-1)?.here).toBe('h:w')
    places.forward(); places.update(went.at(-1)!)
    expect(went.at(-1)?.here).toBe('i:s')
    expect(backFrom('i:s')).toBe('h:w')
  })
  it('a minimap click drops the visits at or below where it lands: from Ledgerly\'s week Back climbs over Harbor\'s week and queue', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3); dive('i:s', 'i:q', 4)
    places.record(view('i:q', 4), view('h:lw', 5), true); places.update(view('h:lw', 5))
    expect(backFrom('h:lw')).toBe('p:h')
  })
  it('a minimap drag let go drops them at its first rest', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3)
    const left = view('i:s', 3); places.record(left, left, true); places.update(view('h:lw', 6))
    expect(backFrom('h:lw')).toBe('p:h')
  })
  it('a minimap move from a place just arrived at, which adds no entry, drops them all the same', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2)
    places.record(view('h:w', 2))
    places.record(view('h:w', 2), view('h:lw', 7), true); places.update(view('h:lw', 7))
    expect(backFrom('h:lw')).toBe('p:h')
  })
})

describe('backTarget: an investigation is never skipped (Astra 6.3 review 3, flaw 2)', () => {
  const P = '', harbor = 'p:h', week = 'p:h/w', sync = 'p:h/w/s', tq = 'p:t/w/q', tr = 'p:t/w/r', none: number[] = []
  it('from an entry a step arrived at, Back is the entry the step left, however deep or sideways', () => {
    // Pilot token exchange (an item in Identity) to Document ledger (an item in Payments) by its chip.
    expect(backTarget([P, sync, tq], none, 2, tq, [false, false, true])).toBe(1)
    expect(backTarget([P, sync, tq], none, 2, tq)).toBe(0)
    // Climbed out to Payments since: still back to the item the step left.
    expect(backTarget([P, sync, tq], [undefined, undefined, 2], 2, 'p:t', [false, false, true])).toBe(1)
    // Wheeled out to the portfolio after a step: the step's origin, not spent.
    expect(backTarget([P, sync, 'p:t'], none, 2, P, [false, false, true])).toBe(1)
  })
  it('travel on from a step\'s destination climbs back to the investigation the step left, never past it', () => {
    // Pilot (1), its chip to the ledger (2), a double-click across to a sibling (3): never sideways to the ledger, and
    // not past Pilot to the portfolio either.
    expect(backTarget([P, sync, tq, tr], none, 3, tr, [false, false, true, false])).toBe(1)
    expect(backTarget([P, harbor, week, sync, tq, tr], none, 5, tr, [false, false, false, false, true])).toBe(3)
    // Climbed within the destination's product first: still a shallower place there wins.
    expect(backTarget([P, sync, tq, 'p:t/w', tr], none, 4, tr, [false, false, true, false, false])).toBe(3)
  })
  it('none without a seen origin', () => {
    expect(backTarget([undefined, tq], none, 1, tq, [false, true])).toBe(-1)
    expect(backTarget([tq], none, 0, tq, [true])).toBe(-1)
  })
})

describe('Places: one Back returns to the investigation a step left, one Forward to where it went', () => {
  const paths: Record<string, string> = { 'p:h': 'p:h', 'h:w': 'p:h/h:w', 'i:s': 'p:h/h:w/i:s', 'p:l': 'p:l', 'h:lw': 'p:l/h:lw', 'i:l': 'p:l/h:lw/i:l' }
  const view = (here: string | null, x = 0, selected: string | null = here): View => ({ x, y: 0, z: 1, selected, here })
  let went: { v: View; inquiry: Inquiry | null | undefined }[] = []
  let places: Places
  const land = () => { const w = went.at(-1)!; places.update(view(w.v.here ?? null, w.v.x, w.v.selected)) }
  beforeEach(() => {
    fakeHistory()
    went = []
    places = new Places(browserVisit, v => ({ at: v.selected, in: v.here }), () => 1000, h => (h ? paths[h] : ''))
    places.onGo = (v, inquiry) => { went.push({ v, inquiry }) }
    places.update(view(null))
  })
  const dive = (from: string | null, to: string, x: number) => { places.record(view(from, x - 1), view(to, x)); places.update(view(to, x)) }
  const forecast: Inquiry = { name: 'Design slotting preview', pane: 'map', cite: '#cite=wh/sprint/6-6', route: { kind: 'opens', node: 'i:s', picked: null, from: { view: view(null), sheet: null, pane: 'map' } } }

  it('Back from a chip\'s destination is the item it left, with what was up there; Forward is the destination with nothing', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3)
    expect(places.backName).toBe(null)
    places.step(forecast); places.record(view('i:s', 3), view('i:l', 4)); places.update(view('i:l', 4))
    expect(places.backName).toBe('Design slotting preview')
    expect(places.back('i:l')).toBe(true); land()
    expect(went.at(-1)).toEqual({ v: expect.objectContaining({ here: 'i:s', x: 3 }), inquiry: forecast })
    expect(places.backName).toBe(null)
    places.forward(); land()
    expect(went.at(-1)).toEqual({ v: expect.objectContaining({ here: 'i:l', x: 4 }), inquiry: null })
    expect(places.backName).toBe('Design slotting preview')
  })
  it('the investigation stays on its entry through the rests that rewrite it, and goes when travel leaves it', () => {
    dive(null, 'h:w', 1)
    places.step(forecast); places.record(view('h:w', 1), view('i:l', 2)); places.update(view('i:l', 2))
    places.back('i:l'); land(); places.update(view('h:w', 1.5))
    places.forward(); land(); places.back('i:l'); land()
    expect(went.at(-1)?.inquiry).toEqual(forecast)
    // Left by a double-click (no step): Back to it later is a place again.
    dive('h:w', 'i:s', 3)
    places.back('i:s'); land()
    expect(went.at(-1)).toEqual({ v: expect.objectContaining({ here: 'h:w' }), inquiry: null })
  })
  it('a step from a place just arrived at, before it moved, still leaves its own entry', () => {
    dive(null, 'p:h', 1)
    places.record(view('p:h', 1))
    places.step(forecast); places.record(view('p:h', 1), view('i:l', 2)); places.update(view('i:l', 2))
    places.back('i:l'); land()
    expect(went.at(-1)?.v.here).toBe('p:h')
  })
  it('one Forward undoes one Back, however many entries the Back passed over', () => {
    dive(null, 'p:h', 1); dive('p:h', 'h:w', 2); dive('h:w', 'i:s', 3)
    places.climbed(view('i:s', 3)); places.update(view('p:h', 4))
    // Back from Harbor passes over This week and the item, to the portfolio.
    places.back('p:h'); land()
    expect(went.at(-1)?.v.here).toBe(null)
    places.forward(); land()
    expect(went.at(-1)?.v.here).toBe('p:h')
  })
  it('Back and Forward keep what was up where they leave: Forward finds the destination\'s footprint, Back the origin as last seen', () => {
    const lit = { key: 'ln:sprint:6', ids: ['i:l'], label: 'line 6', pinned: true, finished: [], shelf: '' }
    let now: Inquiry = { name: '', pane: 'map', lit }
    places.inquire = () => now
    dive(null, 'h:w', 1)
    places.step(forecast); places.record(view('h:w', 1), view('i:l', 2)); places.update(view('i:l', 2))
    places.back('i:l'); land()
    expect(went.at(-1)?.inquiry).toEqual(forecast)
    now = { name: 'Design slotting preview', pane: 'map' }
    places.forward(); land()
    expect(went.at(-1)?.inquiry).toEqual({ name: '', pane: 'map', lit })
    places.back('i:l'); land()
    expect(went.at(-1)?.inquiry).toEqual({ name: 'Design slotting preview', pane: 'map' })
  })
  it('the browser\'s own Back and Forward keep what was up on the entry they leave, as ours do', () => {
    const lit = { key: 'ln:sprint:6', ids: ['i:l'], label: 'line 6', pinned: true, finished: [], shelf: '' }
    let now: Inquiry = { name: 'Automate pick lists', pane: 'map', lit }
    places.inquire = () => now
    dive(null, 'h:w', 1)
    places.step(forecast); places.record(view('h:w', 1), view('i:l', 2)); places.update(view('i:l', 2))
    history.back(); land()
    expect(went.at(-1)?.inquiry).toEqual(forecast)
    expect(places.forwardName).toBe('Automate pick lists')
    now = { name: 'Design slotting preview', pane: 'details' }
    history.forward(); land()
    expect(went.at(-1)?.inquiry).toEqual({ name: 'Automate pick lists', pane: 'map', lit })
    history.back(); land()
    expect(went.at(-1)?.inquiry).toEqual({ name: 'Design slotting preview', pane: 'details' })
  })
  it('a route opened is an entry: Back from inside it returns to where it was opened, its Exit too, and Forward opens it again', () => {
    const origin: Inquiry = { name: 'Pilot token exchange', pane: 'details' }
    dive(null, 'i:s', 1)
    expect(places.leaveRoute()).toBe(false)
    places.opened(origin, view('i:s', 1)); places.update(view('i:s', 1.2))
    places.note(forecast)
    expect(places.backName).toBe('Pilot token exchange')
    places.back('i:s'); land()
    expect(went.at(-1)).toEqual({ v: expect.objectContaining({ here: 'i:s', x: 1 }), inquiry: origin })
    expect(places.forwardName).toBe('Design slotting preview')
    places.forward(); land()
    expect(went.at(-1)).toEqual({ v: expect.objectContaining({ x: 1.2 }), inquiry: forecast })
    // Exit on the route's entry is Back: one Forward opens it again, and no Back is left that returns to where Exit went.
    expect(places.leaveRoute()).toBe(true); land()
    expect(went.at(-1)?.inquiry).toEqual(origin)
    places.forward(); land()
    expect(went.at(-1)?.inquiry).toEqual(forecast)
    // A step on from the route: Back returns into it, the route up.
    places.step(forecast); places.record(view('i:s', 1.2), view('i:l', 2)); places.update(view('i:l', 2))
    expect(places.leaveRoute()).toBe(false)
    places.back('i:l'); land()
    expect(went.at(-1)?.inquiry).toEqual(forecast)
  })
  it('a step that went nowhere is taken back: the next go-to is travel', () => {
    dive(null, 'p:h', 1)
    places.step(forecast); places.step(null)
    dive('p:h', 'h:w', 2)
    expect(places.backName).toBe(null)
    places.back('h:w'); land()
    expect(went.at(-1)?.inquiry).toBe(null)
  })
})
