import { describe, expect, it } from 'vitest'
import { holdScroll, keepOver, NOTCH, restRung, revealPan, revealView, wheeledIn } from '../../src/zoom/logic.ts'

// A 390 phone's program: Payments 153 px wide at the portfolio's fit, 367 at its by-width landing, 734 at This
// month's, 1120 at an item's.
const ladder = [{ node: 0, w: 153 }, { node: 1, w: 367 }, { node: 2, w: 734 }, { node: 3, w: 1120 }]
const rest = (start: number, k: number, steps = 0) => restRung(start, ladder[start].w * k, ladder, steps)?.node

describe('a zoom gesture on a narrow map rests on the next landing the way it moved', () => {
  it('a 1.3x pinch or a burst of notches from the portfolio opens the product (the gap is 2.4x)', () => {
    expect(rest(0, 1.3)).toBe(1)
    expect(rest(0, NOTCH ** 3)).toBe(1)
  })
  it('a 0.7x pinch out of a landing steps out exactly one landing', () => {
    expect(rest(3, 0.7)).toBe(2)
    expect(rest(2, 0.7)).toBe(1)
    expect(rest(1, 0.7)).toBe(0)
  })
  it('under 8% past the landing it began on, either way, it eases back to it', () => {
    expect(rest(1, 1.07)).toBe(1)
    expect(rest(1, 0.93)).toBe(1)
    expect(rest(1, 1)).toBe(1)
    expect(rest(1, 1.09)).toBe(2)
    expect(rest(1, 0.92)).toBe(0)
  })
  it('a big burst goes on to the landing it ended nearest beyond: never half-way', () => {
    expect(rest(0, 5)).toBe(2)
    expect(rest(0, 7)).toBe(3)
    expect(rest(3, 0.2)).toBe(0)
    expect(rest(3, 0.4)).toBe(1)
  })
  it('out past the fit rests on the fit, and on past the last landing on the last', () => {
    expect(rest(0, 0.2)).toBe(0)
    expect(restRung(0, 0, ladder)?.node).toBe(0)
    expect(rest(3, 4)).toBe(3)
  })
  it('each + or - and a lone notch move exactly one landing, however near or far it lies (320: 12% apart)', () => {
    const tight = [{ node: 0, w: 120 }, { node: 1, w: 301 }, { node: 2, w: 338 }, { node: 3, w: 377 }, { node: 4, w: 960 }]
    expect(restRung(1, 301 * 1.5, tight, 1)?.node).toBe(2)
    expect(restRung(2, 338 * 1.5, tight, 1)?.node).toBe(3)
    expect(restRung(3, 377 * 1.5, tight, 1)?.node).toBe(4)
    expect(restRung(4, 960 / 1.5, tight, -1)?.node).toBe(3)
    expect(restRung(1, 301 / 1.5, tight, -1)?.node).toBe(0)
    expect(restRung(1, 301 * 2.25, tight, 2)?.node).toBe(3)
    expect(restRung(0, 120 * NOTCH, tight, 1)?.node).toBe(1)
  })
  it('steps past either end stop at the end', () => {
    expect(restRung(3, 2000, ladder, 3)?.node).toBe(3)
    expect(restRung(0, 50, ladder, -2)?.node).toBe(0)
  })
  it('a start passed over (no deeper than the landing before it) counts as that landing', () => {
    const odd = [{ node: 0, w: 153 }, { node: 1, w: 367 }, { node: 2, w: 300 }, { node: 3, w: 367.1 }, { node: 4, w: 900 }]
    expect(restRung(1, 380, odd)?.node).toBe(1)
    expect(restRung(1, 420, odd)?.node).toBe(4)
    expect(restRung(3, 420, odd)?.node).toBe(4)
    expect(restRung(2, 330, odd)?.node).toBe(0)
    expect(restRung(3, 900, odd, 1)?.node).toBe(4)
  })
  it('no landing, no rest; one landing is always it', () => {
    expect(restRung(0, 400, [])).toBeNull()
    expect(restRung(0, 9000, [{ node: 7, w: 500 }])?.node).toBe(7)
    expect(restRung(0, 9000, [{ node: 7, w: 500 }], 1)?.node).toBe(7)
  })
})

describe('landings close together count a gesture up to 2.5x as one', () => {
  // A 320 phone's Harbor: the portfolio's fit, the product, This week, its epic and its item at zooms 0.6, 1.253, 1.408, 1.572, 2.012.
  const phone = [0.6, 1.253, 1.408, 1.572, 2.012].map((z, node) => ({ node, w: 320 * z }))
  const at = (start: number, k: number) => restRung(start, phone[start].w * k, phone)?.node
  it('a 2x pinch from the product goes into This week, not on to the item', () => {
    expect(at(1, 2)).toBe(2)
    expect(at(1, 2.5)).toBe(2)
  })
  it('a 0.5x pinch out of the item or the epic steps out one landing, never straight to the portfolio', () => {
    expect(at(4, 0.5)).toBe(3)
    expect(at(3, 0.5)).toBe(2)
  })
  it('past 2.5x it goes on to the landing it ended nearest', () => {
    expect(at(1, 3.2)).toBe(4)
  })
  it('where the next landing is 1.3x or further, the landing it ended nearest that way, as before', () => {
    expect(at(0, 2.2)).toBe(1)
    expect(at(0, 2.6)).toBe(3)
  })
})

describe('a selection is revealed by the least pan, each axis on its own', () => {
  const map: [number, number, number, number] = [0, 0, 464, 450]
  it('a column already across the map that is cut only at the foot moves only up and down (200%: This month stayed in view)', () => {
    expect(revealPan([14, -200, 436, 815], map)).toEqual([0, 200])
    expect(revealPan([14, 18, 436, 815], map)).toEqual([0, 0])
  })
  it('a card cut at the right moves left just enough, a margin in where there is room; one cut at the top moves down', () => {
    expect(revealPan([400, 100, 100, 50], map)).toEqual([-44, 0])
    expect(revealPan([100, -30, 100, 50], map)).toEqual([0, 38])
  })
  it('a card whole on the map does not move; one larger than the map shows its top left', () => {
    expect(revealPan([0, 0, 464, 450], map)).toEqual([0, 0])
    expect(revealPan([-50, -60, 600, 900], map)).toEqual([50, 60])
    expect(revealPan([10, 300, 300, 900], map)).toEqual([0, -300])
  })
  it('the view moves by the pan at its zoom, and not at all for a card whole in the clear area', () => {
    const stage = { w: 464, h: 450, clear: [] }
    expect(revealView([0, 0, 100, 50], [50, 25, 1], stage)).toEqual([50, 25, 1])
    const [x, y, z] = revealView([1000, 0, 50, 20], [0, 0, 2], stage)
    expect(z).toBe(2)
    expect((1000 + 50 - x) * 2 + 232).toBeCloseTo(456)
    expect(y).toBe(0)
  })
})

describe('the desktop wheel goes into a product by how large its card has grown', () => {
  // 1440: a 1050 x 848 map; Harbor 334 px wide at the fit of three products, Payments 178 at the fit of fifteen.
  const notches = (fitW: number) => { let n = 0; while (!wheeledIn(fitW * NOTCH ** n, fitW, 1050, 848)) n++; return n }
  it('four or five notches open the large card and the small one alike', () => {
    expect(notches(334)).toBe(4)
    expect(notches(178)).toBe(5)
    expect(notches(427)).toBe(4)
  })
  it('a card already large is not gone into before it has grown', () => {
    expect(wheeledIn(900, 900, 1050, 848)).toBe(false)
    expect(wheeledIn(0, 0, 1050, 848)).toBe(false)
  })
})

describe('a reveal held over a place larger than the map', () => {
  const stage = { w: 464, h: 374, clear: [] as [number, number, number, number][] }
  // A 200% product read by width: 240 world units wide and 530 tall at zoom 1.817 (436 x 963 px), its landing at its top.
  const place: [number, number, number, number] = [0, 0, 240, 530], z = 1.817
  const land: [number, number, number] = [120, 374 / 2 / z, z]
  const top = ([, cy]: [number, number, number]) => (0 - cy) * z + 374 / 2
  it('never pans past the place\'s foot where it is taller than the map', () => {
    expect(top(keepOver([120, 600, z], land, place, stage)) + 530 * z).toBeCloseTo(374)
  })
  it('never above where its landing puts its top', () => {
    expect(top(keepOver([120, -50, z], land, place, stage))).toBeCloseTo(0)
  })
  it('leaves an axis on which the place is smaller than the map, and a view already over it, as they are', () => {
    expect(keepOver([200, 300, z], land, place, stage)[0]).toBe(200)
    expect(keepOver([120, 300, z], land, place, stage)).toEqual([120, 300, z])
  })
})

describe('a scroll within a place held over it', () => {
  // 200% This month at its landing: 107 world units wide and 209 tall at zoom 2.404 (257 x 502 px), its top-left at
  // (19, 19) on a 720 x 374 stage, so it fits across and is taller than the map.
  const stage = { w: 720, h: 374, clear: [] as [number, number, number, number][] }, z = 2.404
  const place: [number, number, number, number] = [0, 0, 107, 209]
  const land: [number, number, number] = [(360 - 19) / z, (187 - 19) / z, z]
  const left = ([cx]: [number, number, number]) => (0 - cx) * z + 360, top = ([, cy]: [number, number, number]) => (0 - cy) * z + 187
  const by = (dx: number, dy: number): [number, number, number] => [land[0] - dx / z, land[1] - dy / z, z]
  it('never rests past its foot over bare stage, nor with its left side cut where it fits across (the drag up This month)', () => {
    const v = holdScroll(by(-32, -292), land, place, stage)
    expect(top(v) + 209 * z).toBeCloseTo(374)
    expect(left(v)).toBeCloseTo(0)
  })
  it('never further down than its landing, nor past the stage\'s right edge', () => {
    expect(top(holdScroll(by(0, 120), land, place, stage))).toBeCloseTo(19)
    expect(left(holdScroll(by(900, 0), land, place, stage)) + 107 * z).toBeCloseTo(720)
  })
  it('leaves a scroll that keeps it over the stage, and its landing, as they are', () => {
    expect(holdScroll(by(150, -60), land, place, stage)).toEqual(by(150, -60))
    expect(holdScroll(land, land, place, stage)).toEqual(land)
  })
  it('holds its edge at the stage\'s at zero and one past', () => {
    expect(left(holdScroll(by(-19, 0), land, place, stage))).toBeCloseTo(0)
    expect(left(holdScroll(by(-20, 0), land, place, stage))).toBeCloseTo(0)
  })
})
