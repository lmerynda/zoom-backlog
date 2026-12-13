// The motion vocabulary: which way a go-to moves, and that every path starts where the view is and ends where it lands.
import { describe, expect, it } from 'vitest'
import { anchoredPath, ACROSS_MS, ENTER_MS, movePath, moveKind, travelPath, TRAVEL_MS, type ViewW } from '../../src/zoom/motion.ts'

const near = (a: ViewW, b: ViewW) => { expect(a[0]).toBeCloseTo(b[0], 6); expect(a[1]).toBeCloseTo(b[1], 6); expect(a[2] / b[2]).toBeCloseTo(1, 9) }
const ASPECT = 900 / 1440

describe('the kind of move', () => {
  it('names entering, stepping out, crossing, travelling and the rest', () => {
    expect(moveKind([0, 0, 1000], [100, 50, 300], ASPECT)).toBe('enter')
    expect(moveKind([100, 50, 300], [0, 0, 1000], ASPECT)).toBe('out')
    // Another horizon of the same product: about the same zoom, beside it.
    expect(moveKind([0, 0, 300], [320, 0, 260], ASPECT)).toBe('across')
    // Another product, far off at an item's zoom.
    expect(moveKind([0, 0, 50], [5000, 3000, 60], ASPECT)).toBe('travel')
    // A deeper view off screen and near: the camera's own glide.
    expect(moveKind([0, 0, 1000], [1200, 0, 300], ASPECT)).toBe('glide')
  })
})

describe('paths', () => {
  const cases: [string, ViewW, ViewW][] = [
    ['in', [0, 0, 1000], [100, 50, 300]], ['out', [100, 50, 300], [0, 0, 1000]], ['level', [0, 0, 300], [320, -40, 300]],
    ['deep', [0, 0, 20000], [-7000, 4000, 12]], ['zero distance', [5, 5, 100], [5, 5, 100]], ['negative world', [-900, -900, 40], [-1200, -300, 80]],
  ]
  for (const [name, a, b] of cases) {
    it(`an anchored path (${name}) starts at the view and ends at its landing`, () => {
      const p = anchoredPath(a, b)
      near(p.at(0), a); near(p.at(p.S), b)
    })
  }
  it('keeps one point still on screen while it zooms: the card gone into grows from where it is', () => {
    const a: ViewW = [0, 0, 1000], b: ViewW = [200, 100, 250], p = anchoredPath(a, b)
    // The point fixed is where both views put it at the same share of the screen.
    const fixed = (v: ViewW) => [(400 - v[0]) / v[2], (200 - v[1]) / v[2]]
    const k = a[2] / (a[2] - b[2]), px = a[0] + (b[0] - a[0]) * k, py = a[1] + (b[1] - a[1]) * k
    for (const s of [0, 0.3, 0.7, 1].map(t => t * p.S)) {
      const v = p.at(s)
      expect((px - v[0]) / v[2]).toBeCloseTo((px - a[0]) / a[2], 9)
      expect((py - v[1]) / v[2]).toBeCloseTo((py - a[1]) / a[2], 9)
    }
    expect(fixed(a)).toHaveLength(2)
  })
  it('travels up to a view that holds both ends, then down into the destination', () => {
    const a: ViewW = [0, 0, 50], b: ViewW = [5000, 3000, 60], p = travelPath(a, b, ASPECT)
    near(p.at(0), a); near(p.at(p.S), b)
    const widest = Math.max(...Array.from({ length: 101 }, (_, k) => p.at((k / 100) * p.S)[2]))
    expect(widest).toBeGreaterThanOrEqual(5055)
    const top = p.at(p.S / 2)
    for (const v of [a, b]) { expect(Math.abs(v[0] - top[0])).toBeLessThanOrEqual(top[2] / 2); expect(Math.abs(v[1] - top[1])).toBeLessThanOrEqual((top[2] * ASPECT) / 2) }
  })
  it('times each kind within its range', () => {
    const t = (a: ViewW, b: ViewW) => movePath(moveKind(a, b, ASPECT), a, b, ASPECT)!.ms
    const inside = (ms: number, [lo, hi]: [number, number]) => expect(ms >= lo && ms <= hi).toBe(true)
    inside(t([0, 0, 1000], [100, 50, 300]), ENTER_MS)
    inside(t([0, 0, 1000], [100, 50, 900]), ENTER_MS)
    inside(t([0, 0, 300], [320, 0, 260]), ACROSS_MS)
    inside(t([0, 0, 50], [5000, 3000, 60]), TRAVEL_MS)
    expect(t([0, 0, 20000], [100, 100, 12])).toBeLessThanOrEqual(620)
    expect(movePath('glide', [0, 0, 1], [9, 9, 1], ASPECT)).toBeNull()
  })
})
