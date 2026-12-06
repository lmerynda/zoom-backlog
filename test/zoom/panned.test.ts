import { describe, expect, it } from 'vitest'
import { pannedPlace, type PlaceMap, type Rect } from '../../src/zoom/logic.ts'

/** A 390 x 700 map: the portfolio (0) holding three products (1, 2, 3), the second holding two columns (4, 5). */
function portfolio(rects: Rect[]): PlaceMap {
  const kids = [[1, 2, 3], [], [4, 5], [], [], []]
  return { rect: i => rects[i], children: i => kids[i] }
}
const W = 390, H = 700, all: Rect = [-5000, -5000, 10000, 10000]

describe('pannedPlace: after a drag, the place is the one card the picture shows', () => {
  it('a long drag that leaves one product over 41% of the map, no other on it, names that product', () => {
    const m = portfolio([all, [-900, -900, 400, 400], [-60, 150, 300, 560], [900, 900, 400, 400], [-50, 300, 140, 300], [100, 300, 130, 300]])
    expect(pannedPlace(m, W, H, [0], 3)).toEqual([0, 2])
  })
  it('two products each over a quarter of the map: the one holding its centre', () => {
    const m = portfolio([all, [-10, -10, 400, 380], [-10, 380, 400, 400], [900, 900, 10, 10], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(pannedPlace(m, W, H, [0], 2)).toEqual([0, 1])
  })
  it('two products over a quarter, neither holding the centre: the larger', () => {
    const m = portfolio([all, [-10, -10, 180, 600], [210, -10, 180, 400], [900, 900, 10, 10], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(pannedPlace(m, W, H, [0], 2)).toEqual([0, 1])
  })
  it('none over a quarter and none holding the centre with 15%: stays at the portfolio', () => {
    const m = portfolio([all, [-300, -300, 400, 400], [300, 500, 400, 400], [900, 900, 10, 10], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(pannedPlace(m, W, H, [0], 3)).toEqual([0])
  })
  it('goes on into a column the same way, never deeper than it was', () => {
    const m = portfolio([all, [-900, -900, 10, 10], [-20, -20, 500, 800], [900, 900, 10, 10], [-10, 100, 300, 500], [300, 100, 300, 500]])
    expect(pannedPlace(m, W, H, [0], 3)).toEqual([0, 2, 4])
    expect(pannedPlace(m, W, H, [0], 2)).toEqual([0, 2])
    expect(pannedPlace(m, W, H, [0, 2], 2)).toEqual([0, 2])
  })
  it('names an epic or an item only where its face covers half the stage or more', () => {
    // 320 Harbor after a flick: This week (4) holds three equal cards (6, 7, 8) about a fifth of the stage each.
    const kids = [[1], [4, 5], [], [], [6, 7, 8], [], [], [], []]
    const rects: Rect[] = [all, [-10, -10, 400, 2000], [0, 0, 0, 0], [0, 0, 0, 0], [5, -40, 380, 900], [5, 900, 380, 900], [15, 20, 360, 150], [15, 190, 360, 150], [15, 360, 360, 150]]
    const m: PlaceMap = { rect: i => rects[i], children: i => kids[i] ?? [] }
    const kinds = { card: (i: number) => i >= 6, column: (i: number) => i === 4 || i === 5 }
    expect(pannedPlace(m, W, H, [0, 1, 4, 7], 4, kinds)).toEqual([0, 1, 4])
    expect(pannedPlace(m, W, H, [0, 1], 4, kinds)).toEqual([0, 1, 4])
    rects[7] = [15, 20, 360, 600]
    expect(pannedPlace(m, W, H, [0, 1, 4, 7], 4, kinds)).toEqual([0, 1, 4, 7])
  })
  it('goes one level further than before the drag only into a column filling over 80% of the stage', () => {
    const m = portfolio([all, [-900, -900, 10, 10], [-20, -20, 500, 800], [900, 900, 10, 10], [-10, -10, 410, 720], [400, 100, 300, 500]])
    const kinds = { column: (i: number) => i === 4 || i === 5 }
    expect(pannedPlace(m, W, H, [0, 2], 2, kinds)).toEqual([0, 2, 4])
    const half = portfolio([all, [-900, -900, 10, 10], [-20, -20, 500, 800], [900, 900, 10, 10], [-10, -10, 300, 720], [300, 100, 300, 500]])
    expect(pannedPlace(half, W, H, [0, 2], 2, kinds)).toEqual([0, 2])
  })
  it('a card wholly off the map, or of zero size, covers nothing', () => {
    const m = portfolio([all, [-900, 0, 400, 700], [W, 0, 400, 700], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(pannedPlace(m, W, H, [0], 3)).toEqual([0])
  })
})
