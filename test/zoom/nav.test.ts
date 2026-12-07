import { describe, expect, it } from 'vitest'
import { arrowedPlace, clickedPlace } from '../../src/zoom/logic.ts'
import { backTarget, placeUrl, placeWords, PORTFOLIO } from '../../src/zoom/places.ts'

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
  // Places by id, as the history's entries name them; null is the portfolio.
  const ids: Record<string, number> = { harbor: 1, week: 2, month: 3, sync: 4, queue: 5, trail: 7, tweek: 8 }
  const depth = (h: string | null) => (h == null ? 1 : h in ids ? chain(ids[h]).length : Infinity)
  it('goes to the place before, as far back as it climbs', () => {
    expect(backTarget([null, 'harbor', 'week', 'sync'], 3, 'sync', depth)).toBe(2)
    expect(backTarget([null, 'harbor', 'week'], 2, 'week', depth)).toBe(1)
    expect(backTarget([null, 'harbor'], 1, 'harbor', depth)).toBe(0)
  })
  it('goes sideways to a place as deep (Trailhead\'s This week, then Harbor\'s)', () => {
    expect(backTarget([null, 'week', 'tweek'], 2, 'tweek', depth)).toBe(1)
  })
  it('passes over a place deeper than this one: wheeled out to the portfolio, never back into Q3', () => {
    expect(backTarget(['week', null], 1, null, depth)).toBe(-1)
    expect(backTarget(['sync', 'harbor', 'week'], 2, 'harbor', depth)).toBe(-1)
    expect(backTarget([null, 'sync', 'harbor'], 2, 'harbor', depth)).toBe(0)
  })
  it('passes over the place it is in (stepped out of the epic to This month: the month entry before it)', () => {
    expect(backTarget([null, 'harbor', 'month', 'month'], 3, 'month', depth)).toBe(1)
    expect(backTarget([null, 'harbor', 'harbor'], 2, 'harbor', depth)).toBe(0)
  })
  it('none at the start of a visit, nor past a card that is gone or an entry never seen', () => {
    expect(backTarget([], 0, 'sync', depth)).toBe(-1)
    expect(backTarget(['sync'], 0, 'sync', depth)).toBe(-1)
    expect(backTarget(['gone', 'week'], 1, 'week', depth)).toBe(-1)
    // eslint-disable-next-line no-sparse-arrays
    expect(backTarget([, 'week'] as (string | null)[], 1, 'week', depth)).toBe(-1)
  })
  it('counts the entries a visit has, not more: k past the trail reads only what it holds', () => {
    expect(backTarget(['harbor'], 5, 'week', depth)).toBe(0)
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
