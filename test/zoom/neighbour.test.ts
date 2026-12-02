import { describe, expect, it } from 'vitest'
import { arrowTarget, neighbour, readingOrder, type ArrowTree, type Rect, type Slot } from '../../src/zoom/logic.ts'

// A 3 x 2 grid of 100 x 60 cards with 20 gaps, numbered in reading order 1..6, and a short last row.
const grid: Slot[] = [
  { i: 4, x: 0, y: 80, w: 100, h: 60 }, { i: 1, x: 0, y: 0, w: 100, h: 60 }, { i: 3, x: 240, y: 0, w: 100, h: 60 },
  { i: 2, x: 120, y: 0, w: 100, h: 60 }, { i: 5, x: 120, y: 80, w: 100, h: 60 }, { i: 12, x: 0, y: 160, w: 100, h: 60 },
]

describe('reading order', () => {
  it('reads rows top to bottom, each left to right', () => {
    expect(readingOrder(grid).map(s => s.i)).toEqual([1, 2, 3, 4, 5, 12])
  })
  it('keeps a row together when its cards sit a little off line', () => {
    const wobbly: Slot[] = [{ i: 2, x: 120, y: 10, w: 100, h: 60 }, { i: 1, x: 0, y: 0, w: 100, h: 60 }, { i: 3, x: 0, y: 80, w: 100, h: 60 }]
    expect(readingOrder(wobbly).map(s => s.i)).toEqual([1, 2, 3])
  })
  it('reads a product\'s columns of different heights, tops in line, left to right: This week first, not the short Done', () => {
    const columns: Slot[] = [
      { i: 40, x: 645, y: 150, w: 197, h: 120 }, { i: 10, x: 0, y: 150, w: 197, h: 349 },
      { i: 30, x: 430, y: 150, w: 197, h: 200 }, { i: 20, x: 215, y: 150, w: 197, h: 349 }, { i: 50, x: 0, y: 520, w: 197, h: 90 },
    ]
    expect(readingOrder(columns).map(s => s.i)).toEqual([10, 20, 30, 40, 50])
  })
  it('is empty for no cards', () => { expect(readingOrder([])).toEqual([]) })
})

// Products 1, 8 (right of it) and 10 (below it); product 1 (1) with This week (2) and This month (3); This week holds an epic (4) with items 5 and 6 side by side and
// item 7 under the epic; This month holds items 18 (top) and 19 (lower). World rects.
const rects: Record<number, Rect> = {
  1: [0, 0, 1000, 800], 2: [10, 60, 480, 730], 3: [510, 60, 480, 730], 4: [20, 100, 460, 300], 5: [30, 160, 200, 200], 6: [260, 160, 200, 200],
  7: [20, 420, 460, 200], 18: [520, 100, 460, 200], 19: [520, 450, 460, 200], 8: [1100, 0, 1000, 800], 10: [0, 900, 1000, 800],
}
const kids: Record<number, number[]> = { 0: [1, 8, 10], 1: [2, 3], 2: [4, 7], 3: [18, 19], 4: [5, 6] }
const up: Record<number, number> = { 1: 0, 8: 0, 10: 0, 2: 1, 3: 1, 4: 2, 5: 4, 6: 4, 7: 2, 18: 3, 19: 3 }
describe('arrow keys between siblings', () => {
  it('moves to the card that lies that way', () => {
    expect(neighbour(grid, 1, 'right')).toBe(2)
    expect(neighbour(grid, 2, 'down')).toBe(5)
    expect(neighbour(grid, 5, 'left')).toBe(4)
    expect(neighbour(grid, 4, 'up')).toBe(1)
  })
  it('prefers the card straight ahead over a nearer one off to the side', () => {
    expect(neighbour(grid, 1, 'down')).toBe(4)
  })
  it('wraps to the next row at a row end, and back to the previous row at its start', () => {
    expect(neighbour(grid, 3, 'right')).toBe(4)
    expect(neighbour(grid, 4, 'left')).toBe(3)
  })
  it('goes down to the short last row from a column it does not reach', () => {
    expect(neighbour(grid, 5, 'down')).toBe(12)
  })
  it('moves up or down only to a card that lies that way: from This month, beside a taller Later, Down selects nothing', () => {
    // A product's row of columns, tops in line, This month (20) shorter than This week (10) and Later (30), Done (50) under This week only.
    const columns: Slot[] = [
      { i: 10, x: 0, y: 150, w: 197, h: 349 }, { i: 20, x: 215, y: 150, w: 197, h: 200 }, { i: 30, x: 430, y: 150, w: 197, h: 420 },
    ]
    expect(neighbour(columns, 20, 'down')).toBe(-1)
    expect(neighbour(columns, 20, 'up')).toBe(-1)
    expect(neighbour(columns, 20, 'right')).toBe(30)
    expect(neighbour([...columns, { i: 50, x: 0, y: 600, w: 197, h: 90 }], 20, 'down')).toBe(50)
  })
  it('stops at either end of the order', () => {
    expect(neighbour(grid, 1, 'left')).toBe(-1)
    expect(neighbour(grid, 1, 'up')).toBe(-1)
    expect(neighbour(grid, 12, 'right')).toBe(-1)
    expect(neighbour(grid, 12, 'down')).toBe(-1)
  })
  it('is -1 for a lone card, no cards, or a card not among them', () => {
    expect(neighbour([grid[1]], 1, 'right')).toBe(-1)
    expect(neighbour([], 1, 'right')).toBe(-1)
    expect(neighbour(grid, 99, 'right')).toBe(-1)
  })
  it('across columns: Left and Right leave a column for the next one at the same height, Up and Down stay in the column', () => {
    const t = (month = kids[3]): ArrowTree => ({ rect: i => rects[i], children: i => (i === 3 ? month : kids[i] ?? []), parent: i => up[i], column: i => i === 2 || i === 3, product: i => i === 1 || i === 8 || i === 10 })
    expect(arrowTarget(t(), 5, 'right')).toBe(6)
    expect(arrowTarget(t(), 6, 'right')).toBe(18)
    expect(arrowTarget(t(), 7, 'right')).toBe(19)
    expect(arrowTarget(t(), 19, 'left')).toBe(7)
    expect(arrowTarget(t(), 18, 'left')).toBe(4)
    expect(arrowTarget(t(), 5, 'down')).toBe(7)
    expect(arrowTarget(t(), 7, 'up')).toBe(4)
    expect(arrowTarget(t(), 7, 'down')).toBe(-1)
    expect(arrowTarget(t(), 5, 'up')).toBe(-1)
    // The last column: Right goes on in reading order inside it, and stops at its end; never out of the product.
    expect(arrowTarget(t(), 18, 'right')).toBe(19)
    expect(arrowTarget(t(), 19, 'right')).toBe(-1)
    // An empty next column is selected itself.
    expect(arrowTarget(t([]), 7, 'right')).toBe(3)
    // Columns themselves move between each other.
    expect(arrowTarget(t(), 2, 'right')).toBe(3)
  })
  it('never leaves the product from a card inside it: Down on a column selects its first card; only a product steps to another', () => {
    const t = (): ArrowTree => ({ rect: i => rects[i], children: i => kids[i] ?? [], parent: i => up[i], column: i => i === 2 || i === 3, product: i => i === 1 || i === 8 || i === 10 })
    expect(arrowTarget(t(), 2, 'down')).toBe(4)
    expect(arrowTarget(t(), 3, 'down')).toBe(18)
    expect(arrowTarget(t(), 3, 'right')).toBe(-1)
    expect(arrowTarget(t(), 2, 'up')).toBe(-1)
    expect(arrowTarget(t(), 19, 'right')).toBe(-1)
    expect(arrowTarget(t(), 19, 'down')).toBe(-1)
    expect(arrowTarget(t(), 1, 'right')).toBe(8)
    expect(arrowTarget(t(), 1, 'down')).toBe(10)
    expect(arrowTarget(t(), 8, 'left')).toBe(1)
    // An empty column has no first card: Down stays.
    expect(arrowTarget({ ...t(), children: i => (i === 3 ? [] : kids[i] ?? []) }, 3, 'down')).toBe(-1)
  })
  it('handles negative coordinates and multi-digit indices', () => {
    const neg: Slot[] = [{ i: 10, x: -500, y: -40, w: 100, h: 60 }, { i: 9, x: -380, y: -40, w: 100, h: 60 }]
    expect(neighbour(neg, 10, 'right')).toBe(9)
    expect(neighbour(neg, 9, 'left')).toBe(10)
  })
})
