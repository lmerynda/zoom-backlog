import { describe, expect, it } from 'vitest'
import { arrowedPlace, clickedPlace } from '../../src/zoom/logic.ts'
import { placeUrl, placeWords, PORTFOLIO } from '../../src/zoom/places.ts'

// The portfolio (0) holds Harbor (1) and Trailhead (7). Harbor's columns: This week (2), This month (3). This week holds
// the Sync epic (4) with its queue item (5); This month holds an item (6). Trailhead's This week (8) holds an item (9).
const parent = [-1, 0, 1, 1, 2, 4, 3, 0, 7, 8]
const chain = (i: number) => { const c: number[] = []; for (let a = i; a >= 0; a = parent[a]) c.unshift(a); return c }
const column = (i: number) => i === 2 || i === 3 || i === 8

describe('clickedPlace: a click leaves the view in a place its selection stays in', () => {
  it('a card inside the place keeps the place', () => {
    expect(clickedPlace(chain(2), chain(5), column)).toEqual(chain(2))
    expect(clickedPlace(chain(4), chain(5), column)).toEqual(chain(4))
  })
  it('a card holding the place keeps the place (This week clicked behind the open Sync epic)', () => {
    expect(clickedPlace(chain(4), chain(2), column)).toEqual(chain(4))
    expect(clickedPlace(chain(5), chain(4), column)).toEqual(chain(5))
  })
  it('a neighbour column moves the place to the product holding both (This month clicked in This week)', () => {
    expect(clickedPlace(chain(2), chain(3), column)).toEqual([0, 1])
    expect(clickedPlace(chain(5), chain(6), column)).toEqual([0, 1])
  })
  it('a card of another product moves the place to the portfolio', () => {
    expect(clickedPlace(chain(2), chain(9), column)).toEqual([0])
    expect(clickedPlace(chain(1), chain(7), column)).toEqual([0])
  })
  it('at the portfolio every selection stays', () => {
    expect(clickedPlace([0], chain(9), column)).toEqual([0])
  })
})

describe('arrowedPlace: an arrow into another column takes the place with it', () => {
  it('a card in the same column keeps the place, at any depth', () => {
    expect(arrowedPlace(chain(2), chain(4), column)).toEqual(chain(2))
    expect(arrowedPlace(chain(4), chain(5), column)).toEqual(chain(4))
  })
  it('a card in the next column makes that column the place', () => {
    expect(arrowedPlace(chain(2), chain(6), column)).toEqual(chain(3))
    expect(arrowedPlace(chain(4), chain(6), column)).toEqual(chain(3))
    expect(arrowedPlace(chain(5), chain(9), column)).toEqual(chain(8))
  })
  it('a column stepped to is not its own place: the product holding both is', () => {
    expect(arrowedPlace(chain(4), chain(3), column)).toEqual([0, 1])
  })
  it('a product stepped to from inside another: the portfolio', () => {
    expect(arrowedPlace(chain(2), chain(7), column)).toEqual([0])
  })
  it('at a product every card in it stays', () => {
    expect(arrowedPlace(chain(1), chain(6), column)).toEqual(chain(1))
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
