import { describe, expect, it } from 'vitest'
import { Polyline } from '../../src/zoom/beads.ts'

describe('an epic trajectory as beads', () => {
  it('spaces beads evenly between its ends, the ends left to their rings', () => {
    const b = new Polyline([0, 0]).to([0, 100]).beads(10)
    expect(b).toHaveLength(9)
    b.forEach(([x, y], k) => { expect(x).toBe(0); expect(y).toBeCloseTo(10 * (k + 1)) })
  })

  it('stretches the spacing so the last bead is as far from its end as the first from its start', () => {
    const b = new Polyline([0, 0]).to([105, 0]).beads(10)
    expect(b).toHaveLength(9)
    expect(b[0][0]).toBeCloseTo(105 / 10)
    expect(105 - b.at(-1)![0]).toBeCloseTo(b[0][0])
  })

  it('follows turns: a run down, a rounded corner and a run across measure as one path', () => {
    const p = new Polyline([0, 0]).to([0, 40]).curve([0, 50], [10, 50]).to([50, 50])
    expect(p.length()).toBeGreaterThan(40 + 40 + 14)
    expect(p.length()).toBeLessThan(40 + 40 + 20)
    const b = p.beads(6)
    // Every bead lies on the path: on the run down, on the run across, or inside the corner's box.
    expect(b.every(([x, y]) => (x === 0 && y <= 40) || (y === 50 && x >= 10) || (x >= 0 && x <= 10 && y >= 40 && y <= 50))).toBe(true)
  })

  it('draws no beads on a path too short for two, nor for a zero, negative or NaN spacing', () => {
    expect(new Polyline([0, 0]).to([0, 15]).beads(10)).toEqual([])
    expect(new Polyline([0, 0]).to([0, 0]).beads(10)).toEqual([])
    expect(new Polyline([0, 0]).to([0, 100]).beads(0)).toEqual([])
    expect(new Polyline([0, 0]).to([0, 100]).beads(-5)).toEqual([])
    expect(new Polyline([0, 0]).to([0, 100]).beads(Number.NaN)).toEqual([])
  })
})
