import { describe, expect, it } from 'vitest'
import { neighbour, readingOrder, type Slot } from '../../src/zoom/logic.ts'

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
  it('handles negative coordinates and multi-digit indices', () => {
    const neg: Slot[] = [{ i: 10, x: -500, y: -40, w: 100, h: 60 }, { i: 9, x: -380, y: -40, w: 100, h: 60 }]
    expect(neighbour(neg, 10, 'right')).toBe(9)
    expect(neighbour(neg, 9, 'left')).toBe(10)
  })
})
