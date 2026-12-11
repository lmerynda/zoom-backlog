import { describe, expect, it } from 'vitest'
import { minimapDrop, minimapPlace } from '../../src/zoom/minimap.ts'
import { Tree } from '../../src/zoom/tree.ts'

// Two products side by side and one under the first (the sample's minimap): Harbor (1) with This week (2) and a band
// over it, Ledgerly (3) with This month (4) and an epic (5) in it; the lower right quadrant is empty.
const tree = new Tree([
  { id: 'p:harbor', parent: null, kind: 'product', header: 0.1 },
  { id: 'h:harbor:week', parent: 'p:harbor', kind: 'horizon', header: 0.1, cell: [0, 0] },
  { id: 'p:ledgerly', parent: null, kind: 'product', header: 0.1 },
  { id: 'h:ledgerly:month', parent: 'p:ledgerly', kind: 'horizon', header: 0.1, cell: [1, 0] },
  { id: 'i:e-remind', parent: 'h:ledgerly:month', kind: 'epic', header: 0.1 },
  { id: 'p:trailhead', parent: null, kind: 'product', header: 0.1 },
], [])
const rect = [
  0, 0, 2000, 1200,
  0, 0, 900, 500, 10, 100, 400, 390,
  1000, 0, 900, 500, 1500, 100, 390, 390, 1510, 150, 300, 100,
  0, 600, 900, 500,
]

describe('a click on the minimap names the place it is on', () => {
  it('on a column, the column', () => expect(minimapPlace(tree, rect, 200, 300)).toBe(2))
  it('on a card inside a column, the column: the minimap draws no deeper', () => expect(minimapPlace(tree, rect, 1600, 200)).toBe(4))
  it('on a product\'s band, or off its columns, the product', () => {
    expect(minimapPlace(tree, rect, 450, 40)).toBe(1)
    expect(minimapPlace(tree, rect, 1200, 300)).toBe(3)
  })
  it('on a product with no columns, the product', () => expect(minimapPlace(tree, rect, 100, 700)).toBe(6))
  it('on the black between products, or off the map, nothing', () => {
    expect(minimapPlace(tree, rect, 1500, 900)).toBe(-1)
    expect(minimapPlace(tree, rect, 950, 300)).toBe(-1)
    expect(minimapPlace(tree, rect, -50, -50)).toBe(-1)
    expect(minimapPlace(tree, rect, 2400, 300)).toBe(-1)
  })
  it('on an edge, the card whose edge it is', () => expect(minimapPlace(tree, rect, 900, 500)).toBe(1))
})

describe('a drag on the minimap let go lands as a click there does (minimapDrop)', () => {
  it('on a column or a product, what a click names', () => {
    expect(minimapDrop(tree, rect, 200, 300)).toBe(2)
    expect(minimapDrop(tree, rect, 1200, 300)).toBe(3)
  })
  it('over the black between products or off the map, the nearest product at its point nearest the release, never nothing', () => {
    // Under Ledgerly's left part: Ledgerly 60 away beats Harbor's corner (162) and Trailhead's (155).
    expect(minimapDrop(tree, rect, 1050, 560)).toBe(3)
    // Between Harbor and Ledgerly: Harbor's edge 25 away beats Ledgerly's 75; off This week there, the product.
    expect(minimapDrop(tree, rect, 925, 300)).toBe(1)
    expect(minimapDrop(tree, rect, 1950, 300)).toBe(3)
    expect(minimapDrop(tree, rect, 200, -80)).toBe(1)
    // The empty lower right, nearest Trailhead's right edge.
    expect(minimapDrop(tree, rect, 960, 900)).toBe(6)
  })
  it('names the column the product\'s nearest point is on', () => {
    const r2 = [...rect]; r2[8] = 0
    expect(minimapDrop(tree, r2, -30, 300)).toBe(2)
  })
})
