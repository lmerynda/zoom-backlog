import { describe, expect, it } from 'vitest'
import { Camera } from '../../src/zoom/camera.ts'

const cam = (maxFlightMs: number) => { const c = new Camera(); c.resize(1000, 500); c.maxFlightMs = maxFlightMs; return c }

describe('a flight says where it lands', () => {
  it('returns the same end whether it flies or is placed at once', () => {
    const slow = cam(700), now = cam(0)
    const a = slow.flyTo(-400, 100, 200, 100, 0, 0.5), b = now.flyTo(-400, 100, 200, 100, 0, 0.5)
    expect(a[0]).toBeCloseTo(-300); expect(a[1]).toBeCloseTo(150); expect(a[2]).toBeCloseTo(2.5)
    b.forEach((v, k) => expect(v).toBeCloseTo(a[k]))
    expect(slow.destination!.map((v, k) => v - a[k]).every(d => Math.abs(d) < 1e-9)).toBe(true)
  })
  it('with reduced motion is there already and has no destination left', () => {
    const c = cam(0)
    const [x, y, z] = c.flyTo(0, 0, 4000, 2000, 0, 1)
    expect([c.x, c.y, c.z]).toEqual([x, y, z])
    expect(c.flying).toBe(false)
    expect(c.destination).toBeNull()
  })
  it('lands on the spot it is at for a zero-length flight', () => {
    const c = cam(700)
    const [x, y, z] = c.flyTo(-500, -250, 1000, 500, 0, 1)
    expect(x).toBeCloseTo(0); expect(y).toBeCloseTo(0); expect(z).toBeCloseTo(1)
  })
})
