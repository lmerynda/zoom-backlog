import { describe, expect, it } from 'vitest'
import { CAPPED_CARD_PX, shortColumnZoom, type Rect } from '../../src/zoom/logic.ts'

// This week read by width at 200%: a 107 wide column, its head 32 tall, cards 96 wide and 44 tall, 6 apart.
const column: Rect = [0, 0, 107, 200]
const cards: Rect[] = [[3, 37, 96, 44], [3, 87, 96, 44], [3, 137, 96, 44]]

describe('shortColumnZoom: a column on a short map lands so its first two cards show', () => {
  it('a 374 px map: from z 4.08 (one card under the head) down to where two show, names capped by card width', () => {
    const z = shortColumnZoom(4.08, column, cards, 374 - 18 - 8)
    expect(131 * z).toBeLessThanOrEqual(348 + 1e-9)
    expect(96 * z).toBeLessThanOrEqual(CAPPED_CARD_PX + 1e-9)
    expect(z).toBeCloseTo(Math.min(348 / 131, CAPPED_CARD_PX / 96))
  })
  it('a tall map where two cards already show keeps its zoom', () => {
    expect(shortColumnZoom(3.43, column, cards, 699 - 15 - 8)).toBe(3.43)
  })
  it('a column of one card, or none, keeps its zoom', () => {
    expect(shortColumnZoom(4.08, column, cards.slice(0, 1), 100)).toBe(4.08)
    expect(shortColumnZoom(4.08, column, [], 100)).toBe(4.08)
  })
  it('never zooms in past the fit; with no room at all, as small as it takes', () => {
    expect(shortColumnZoom(2, column, cards, 0)).toBe(0)
    expect(shortColumnZoom(0.5, column, cards, 10000)).toBe(0.5)
  })
})
