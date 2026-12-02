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
  return { rect: i => rects[i], open: () => 1, children: i => kids[i] }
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
    const m: PlaceMap = { rect: i => rects[i], open: () => 1, children: i => (i === 0 ? [1] : i === 1 ? [2, 3, 4] : []) }
    expect(findPlace(m, W, H, [500, 400], W, [0])).toEqual([0, 1, 3])
  })
  it('a held column stays the place while it spans a third of the clear width (hysteresis), and goes below that', () => {
    const held = harbor([-30, -200, 1300, 1200]) // columns 420 wide
    expect(findPlace(held, W, H, [200, 400], W, [0, 1, 2])).toEqual([0, 1, 2])
    expect(findPlace(held, W, H, [200, 400], W, [0, 1])).toEqual([0, 1])
    const narrow = harbor([-30, -200, 1060, 1200]) // columns 340 wide: under a third of 1050
    expect(findPlace(narrow, W, H, [200, 400], W, [0, 1, 2])).toEqual([0, 1])
  })
  it('a portfolio whole in the view is the place, wherever the anchor is', () => {
    const m: PlaceMap = { rect: i => (i === 0 ? [10, 10, 1000, 800] : [20, 20, 400, 300]), open: () => 1, children: i => (i === 0 ? [1] : []) }
    expect(findPlace(m, W, H, [100, 100], W, [0])).toEqual([0])
  })
})
