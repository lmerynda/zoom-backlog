import { describe, expect, it } from 'vitest'
import { diveView } from '../../src/zoom/logic.ts'

describe('where going into a card lands', () => {
  it('fits the card to the share of the view asked for, centred', () => {
    // A 240 x 150 card in a 1000 x 800 view at 0.8: the width binds (800 / 240).
    const [x, y, z] = diveView([100, 50, 240, 150], 1000, 800, 0.8)
    expect(z).toBeCloseTo(800 / 240)
    expect([x, y]).toEqual([220, 125])
  })
  it('zooms further when the fit is short of where the card opens', () => {
    const [, , z] = diveView([0, 0, 240, 150], 390, 700, 0.8, 520 / 240)
    expect(z).toBeCloseTo(520 / 240)
  })
  it('never passes the ceiling, even when opening asks for more', () => {
    expect(diveView([0, 0, 240, 150], 390, 700, 0.8, 10, 3)[2]).toBe(3)
  })
  it('anchors a card wider than the view at its left edge, with a margin', () => {
    const [x, , z] = diveView([100, 0, 240, 150], 320, 600, 0.9, 4)
    const left = (100 - x) * z + 320 / 2
    expect(left).toBeCloseTo(Math.min(24, 320 * 0.04))
  })
  it('anchors a card taller than the view at its top, and still centres it across when it fits that way', () => {
    const [x, y, z] = diveView([0, 0, 100, 400], 1000, 300, 0.9, 2)
    expect((0 - y) * z + 300 / 2).toBeCloseTo(24)
    expect(x).toBe(50)
  })
  it('keeps a given zoom when the floor and the ceiling are the same', () => {
    expect(diveView([0, 0, 240, 150], 800, 600, 1, 1.7, 1.7)[2]).toBe(1.7)
  })
  it('handles a zero-size view without dividing by zero into NaN', () => {
    const v = diveView([0, 0, 240, 150], 0, 0, 0.9, 1)
    expect(v.every(Number.isFinite)).toBe(true)
  })
})
