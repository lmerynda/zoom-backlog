import { describe, expect, it } from 'vitest'
import { findPlace, type PlaceMap, type Rect } from '../../src/zoom/logic.ts'

/**
 * A portfolio (0) holding a product (1) larger than a 1050 x 848 view, its three columns side by side (2, 3, 4), and
 * This week (2) holding one epic (5). Rects on screen; everything drawn open.
 */
function harbor(product: Rect): PlaceMap {
  const [x, y, w, h] = product, cw = (w - 40) / 3
  const rects: Rect[] = [[x - 2000, y - 2000, 6000, 6000], product]
  for (let k = 0; k < 3; k++) rects.push([x + 10 + k * (cw + 10), y + 60, cw, h - 70])
  rects.push([rects[2][0] + 10, rects[2][1] + 40, cw - 20, 200])
  const kids = [[1], [2, 3, 4], [5], [], [], []]
  return { rect: i => rects[i], children: i => kids[i] }
}
const W = 1050, H = 848

describe('the place follows the zoom\'s anchor and needs half the clear width', () => {
  it('a product 897 wide, all but whole, stays the place with the view\'s centre on its Later column', () => {
    const m = harbor([76, -40, 897, 930])
    expect(findPlace(m, W, H, [W / 2 + 300, H / 2], W, [0])).toEqual([0, 1])
  })
  it('one notch on This week of a product just past the view: the product is the place, not the column at the centre', () => {
    const m = harbor([-30, -20, 1110, 900])
    expect(findPlace(m, W, H, [200, 400], W, [0, 1])).toEqual([0, 1])
  })
  it('a column half the clear width or more under the pointer is the place; the one at the view\'s centre is not', () => {
    const m = harbor([-100, -200, 2400, 1200])
    // Columns are 787 wide: This week shows x 0..697 of the view, This month 707..1050.
    expect(findPlace(m, W, H, [300, 400], W, [0, 1])).toEqual([0, 1, 2])
    expect(findPlace(m, W, H, [800, 400], W, [0, 1])).toEqual([0, 1])
  })
  it('a card narrower than half the clear width is the place when its siblings are off screen', () => {
    // An epic's items stacked one under another, 400 wide on a 1050 wide view: the middle one fills the view's height.
    const rects: Rect[] = [[-5000, -5000, 20000, 20000], [285, -1200, 480, 3200], [325, -1100, 400, 900], [325, 10, 400, 820], [325, 1000, 400, 900]]
    const m: PlaceMap = { rect: i => rects[i], children: i => (i === 0 ? [1] : i === 1 ? [2, 3, 4] : []) }
    expect(findPlace(m, W, H, [500, 400], W, [0])).toEqual([0, 1, 3])
  })
  it('a held column stays the place while it spans a third of the clear width (hysteresis), and goes below that', () => {
    const held = harbor([-30, -200, 1300, 1200]) // columns 420 wide
    expect(findPlace(held, W, H, [200, 400], W, [0, 1, 2])).toEqual([0, 1, 2])
    expect(findPlace(held, W, H, [200, 400], W, [0, 1])).toEqual([0, 1])
    const narrow = harbor([-30, -200, 1060, 1200]) // columns 340 wide: under a third of 1050
    expect(findPlace(narrow, W, H, [200, 400], W, [0, 1, 2])).toEqual([0, 1])
  })
  it('an item at the zoom\'s ceiling under the anchor is the place while it spans half the clear width, however cropped', () => {
    // An epic (1) past the view, its items (2, 3) side by side; item 2 at the ceiling, 0.95 of 1050 wide and 601 tall.
    const at = (x: number, y: number): PlaceMap => {
      const rects: Rect[] = [[-5000, -5000, 20000, 20000], [x - 100, y - 300, 3000, 1400], [x, y, 997.5, 601], [x + 1100, y, 997.5, 601]]
      return { rect: i => rects[i], children: i => (i === 0 ? [1] : i === 1 ? [2, 3] : []) }
    }
    // Cut at the right and the top: 547 of 1050 shown wide, 504 of 848 tall.
    expect(findPlace(at(-450, -97), W, H, [300, 300], W, [0, 1])).toEqual([0, 1, 2])
    // Cut at the left and the foot, the clear width narrowed to 1000 by the minimap: 547 of it shown.
    expect(findPlace(at(503, 284), W, H, [800, 600], 1000, [0, 1])).toEqual([0, 1, 2])
    // Under half the clear width shown: the epic stays the place.
    expect(findPlace(at(-722, 252), W, H, [200, 600], W, [0, 1])).toEqual([0, 1])
    // Short of the ceiling, the same crop is not enough.
    const short: Rect[] = [[-5000, -5000, 20000, 20000], [-400, -397, 3000, 1400], [-300, -97, 900, 540]]
    expect(findPlace({ rect: i => short[i], children: i => (i === 0 ? [1] : i === 1 ? [2] : []) }, W, H, [300, 300], W, [0, 1])).toEqual([0, 1])
  })
  it('a portfolio whole in the view is the place, wherever the anchor is', () => {
    const m: PlaceMap = { rect: i => (i === 0 ? [10, 10, 1000, 800] : [20, 20, 400, 300]), children: i => (i === 0 ? [1] : []) }
    expect(findPlace(m, W, H, [100, 100], W, [0])).toEqual([0])
  })
})

describe('on a desktop the place follows the picture', () => {
  // 1440 Harbor wheeled toward This week's landing: the product past the view, its columns 492 wide; the zoom 1.6x past
  // the product's landing and 0.9 of the columns'.
  const m = harbor([-20, -60, 1517, 973]), anchor: [number, number] = [100, 400], past = (i: number) => (i === 1 ? 1.6 : 0.9)
  it('a column under the anchor that covers 0.4 of the short side, across and down, is the place', () => {
    expect(m.rect(2)[2]).toBeGreaterThanOrEqual(0.4 * H)
    expect(findPlace({ ...m, landed: past }, W, H, anchor, W, [0, 1])).toEqual([0, 1, 2])
    // On a map read by width (no landed), the same picture keeps the product: there the gestures rest on landings.
    expect(findPlace(m, W, H, anchor, W, [0, 1])).toEqual([0, 1])
  })
  it('a column smaller than that is the place from its landing\'s zoom on, the stage\'s centre in it, and not before', () => {
    const small = harbor([300, -40, 900, 900]), at: [number, number] = [400, 400]
    expect(small.rect(2)[2]).toBeLessThan(0.4 * H)
    expect(findPlace({ ...small, landed: past }, W, H, at, W, [0, 1])).toEqual([0, 1])
    expect(findPlace({ ...small, landed: i => (i === 2 ? 1 : 1.6) }, W, H, at, W, [0, 1])).toEqual([0, 1, 2])
    // At its landing's zoom but cut at the map's side, the centre in the column beside it: not the place (1440: This week,
    // a third off the map, was named the place while This month beside it read larger).
    const cut = harbor([-150, -40, 900, 900])
    expect(findPlace({ ...cut, landed: i => (i === 2 ? 1 : 1.6) }, W, H, [60, 400], W, [0, 1])).toEqual([0, 1])
  })
  it('holds down to 0.3 of the short side; under it, back to the product', () => {
    const at = (w: number) => { const k = harbor([-10, -40, w, 900]); return findPlace({ ...k, landed: past }, W, H, [50, 400], W, [0, 1, 2]) }
    expect(at(3 * 0.31 * H + 40)).toEqual([0, 1, 2])
    expect(at(3 * 0.29 * H + 40)).toEqual([0, 1])
  })
  it('at its holder\'s own landing a big column is not the place by its size (a product of two columns at its landing)', () => {
    expect(findPlace({ ...m, landed: i => (i === 1 ? 1 : 0.6) }, W, H, anchor, W, [0, 1])).toEqual([0, 1])
  })
  it('never makes a product the place by its size: the wheel goes into a product by wheeledIn', () => {
    const big: PlaceMap = { rect: i => (i === 0 ? [-500, -500, 3000, 3000] : [100, 100, 500, 400]), children: i => (i === 0 ? [1] : []), landed: () => 2 }
    expect(findPlace(big, W, H, [300, 300], W, [0])).toEqual([0])
  })
})
