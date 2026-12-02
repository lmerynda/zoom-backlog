import { describe, expect, it } from 'vitest'
import { NOTCH, wheelFactor } from '../../src/zoom/logic.ts'

describe('one wheel notch zooms the same step at every page zoom', () => {
  it('a notch at 100%, 125%, 150%, 200% and 300% is one step, in and out', () => {
    for (const dy of [100, 80, 66.67, 50, 33.4]) {
      expect(wheelFactor(-dy, false)).toBeCloseTo(NOTCH, 12)
      expect(wheelFactor(dy, false)).toBeCloseTo(1 / NOTCH, 12)
    }
  })
  it('a fast spin of several notches is that many steps', () => {
    expect(wheelFactor(-300, false)).toBeCloseTo(NOTCH ** 3, 12)
    expect(wheelFactor(1000, false)).toBeCloseTo(NOTCH ** -10, 12)
  })
  it('a trackpad\'s small deltas zoom in proportion, and no delta is no zoom', () => {
    expect(wheelFactor(-10, false)).toBeCloseTo(NOTCH ** 0.1, 12)
    expect(wheelFactor(0, false)).toBe(1)
    expect(wheelFactor(32.9, false)).toBeCloseTo(NOTCH ** -0.329, 12)
  })
  it('a trackpad pinch (ctrl) follows the fingers faster', () => {
    expect(wheelFactor(-10, true)).toBeCloseTo(Math.exp(0.1), 12)
    expect(wheelFactor(0, true)).toBe(1)
  })
  it('a notch is about an eighth', () => {
    expect(NOTCH).toBeCloseTo(1.1275, 4)
  })
})
