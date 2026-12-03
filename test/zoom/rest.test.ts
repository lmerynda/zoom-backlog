import { describe, expect, it } from 'vitest'
import { restRung } from '../../src/zoom/logic.ts'

// A 390 phone's program: Payments 153 px wide at the portfolio's fit, 367 at its by-width landing, 734 at This
// month's, 1120 at an item's.
const ladder = [{ node: 0, w: 153 }, { node: 1, w: 367 }, { node: 2, w: 734 }, { node: 3, w: 1120 }]

describe('a zoom gesture on a narrow map rests on the nearest landing', () => {
  it('between the portfolio\'s fit and the product\'s landing, the nearer one (the midpoint in zoom is 237 px)', () => {
    expect(restRung(200, ladder)?.node).toBe(0)
    expect(restRung(236, ladder)?.node).toBe(0)
    expect(restRung(238, ladder)?.node).toBe(1)
    expect(restRung(458, ladder)?.node).toBe(1)
  })
  it('deeper in, the column or the item, whichever is nearer', () => {
    expect(restRung(600, ladder)?.node).toBe(2)
    expect(restRung(1000, ladder)?.node).toBe(3)
  })
  it('out past the fit rests on the fit, and on past the last landing on the last: never half-way, never beyond', () => {
    expect(restRung(40, ladder)?.node).toBe(0)
    expect(restRung(0, ladder)?.node).toBe(0)
    expect(restRung(5000, ladder)?.node).toBe(3)
  })
  it('a landing at no deeper zoom than the one before it is passed over', () => {
    const odd = [{ node: 0, w: 153 }, { node: 1, w: 367 }, { node: 2, w: 300 }, { node: 3, w: 367.1 }, { node: 4, w: 900 }]
    expect(restRung(380, odd)?.node).toBe(1)
    expect(restRung(330, odd)?.node).toBe(1)
    expect(restRung(800, odd)?.node).toBe(4)
  })
  it('no landing, no rest; one landing is always it', () => {
    expect(restRung(300, [])).toBeNull()
    expect(restRung(1, [{ node: 7, w: 500 }])?.node).toBe(7)
  })
})
