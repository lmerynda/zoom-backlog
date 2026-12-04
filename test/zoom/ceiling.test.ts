import { describe, expect, it } from 'vitest'
import { ceilingCard, ceilingPx, inGutter, type CardTree, type Rect } from '../../src/zoom/logic.ts'

/**
 * A portfolio (0) of two products (1, 2) with a gutter between them; product 1 holds This week (3) and This month (4)
 * with a gutter between them, This week holds an epic (5) with a band above its two items (6, 7); This month is empty.
 */
const rects: Rect[] = [[0, 0, 3000, 1000], [0, 0, 1400, 1000], [1600, 0, 1400, 1000], [20, 100, 600, 880], [700, 100, 600, 880], [40, 140, 560, 400], [60, 240, 250, 200], [330, 240, 250, 200]]
const kids = [[1, 2], [3, 4], [], [5], [], [6, 7], [], []]
const tree: CardTree = { rect: i => rects[i], children: i => kids[i] }

describe('the zoom has a ceiling everywhere', () => {
  it('on an item, that item', () => {
    expect(ceilingCard(tree, 100, 300)).toBe(6)
    expect(ceilingCard(tree, 579, 439)).toBe(7)
  })
  it('on an epic\'s band, the epic\'s nearest item', () => {
    expect(ceilingCard(tree, 120, 160)).toBe(6)
    expect(ceilingCard(tree, 500, 160)).toBe(7)
  })
  it('in the gutter between two columns, the nearer column', () => {
    expect(ceilingCard(tree, 640, 500)).toBe(3)
    expect(ceilingCard(tree, 690, 500)).toBe(4)
  })
  it('in an empty column, the column; in the gutter between products or past the portfolio\'s edge, the nearest product', () => {
    expect(ceilingCard(tree, 900, 500)).toBe(4)
    expect(ceilingCard(tree, 1450, 500)).toBe(1)
    expect(ceilingCard(tree, 1590, 500)).toBe(2)
    expect(ceilingCard(tree, -500, -800)).toBe(1)
    expect(ceilingCard(tree, 2000, 500)).toBe(2)
  })
  it('a portfolio with no products is its own ceiling', () => {
    expect(ceilingCard({ rect: () => [0, 0, 10, 10], children: () => [] }, 5, 5)).toBe(0)
  })
  it('a card is 0.95 of the stage wide at the ceiling, and never under 520 px on a narrow map', () => {
    expect(ceilingPx(1440)).toBeCloseTo(1368)
    expect(ceilingPx(390)).toBe(520)
    expect(ceilingPx(0)).toBe(520)
  })
})

describe('inGutter: a gutter between two cards, or the holder\'s empty body', () => {
  // A program product (0) with a row of columns, the second short (1, 2, 3), and a row below (4, 5).
  const prog: Rect[] = [[0, 0, 1000, 700], [20, 60, 140, 380], [173, 60, 140, 114], [326, 60, 140, 380], [20, 453, 140, 114], [173, 453, 140, 114]]
  const pk = [[1, 2, 3, 4, 5], [], [], [], [], []]
  const pt: CardTree = { rect: i => prog[i], children: i => pk[i] }
  it('between two columns side by side, 13 apart: a gutter', () => {
    expect(inGutter(pt, 0, 166, 100)).toBe(true)
    expect(inGutter(tree, 1, 640, 500)).toBe(true)
  })
  it('between a row and the row below, 13 apart: a gutter', () => {
    expect(inGutter(pt, 0, 90, 446)).toBe(true)
  })
  it('under a short column, 279 above the row below: the empty body', () => {
    expect(inGutter(pt, 0, 240, 300)).toBe(false)
    expect(inGutter(pt, 0, 240, 446)).toBe(false)
  })
  it('above the columns (the band), past the last column or past every row: the empty body', () => {
    expect(inGutter(pt, 0, 90, 30)).toBe(false)
    expect(inGutter(pt, 0, 700, 100)).toBe(false)
    expect(inGutter(pt, 0, 90, 650)).toBe(false)
  })
  it('a holder with no cards has no gutter', () => {
    expect(inGutter(tree, 4, 900, 500)).toBe(false)
  })
})
