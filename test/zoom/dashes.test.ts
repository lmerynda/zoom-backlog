// The dashed "continues" line between an epic's home card and its copy: dashes follow the route, corners included.
import { describe, expect, it } from 'vitest'
import { dashSegments } from '../../src/zoom/edges.ts'

const length = (s: number[]) => Math.hypot(s[2] - s[0], s[3] - s[1])

describe('dashSegments', () => {
  it('cuts a straight line into dashes and gaps, the last dash cut short at the end', () => {
    const d = dashSegments([0, 0, 25, 0], 6, 4)
    expect(d.map(s => s[0])).toEqual([0, 10, 20])
    expect(d.map(length)).toEqual([6, 6, 5])
  })

  it('carries a dash round a corner', () => {
    const d = dashSegments([0, 0, 4, 0, 4, 10], 6, 4)
    // The first dash runs 4 along x and 2 down y; the next starts after a 4 px gap.
    expect(d[0]).toEqual([0, 0, 4, 0])
    expect(d[1]).toEqual([4, 0, 4, 2])
    expect(d[2]).toEqual([4, 6, 4, 10])
  })

  it('draws nothing for an empty or zero-length route', () => {
    expect(dashSegments([], 6, 4)).toEqual([])
    expect(dashSegments([5, 5], 6, 4)).toEqual([])
    expect(dashSegments([5, 5, 5, 5], 6, 4)).toEqual([])
  })

  it('never draws more than the route is long', () => {
    const d = dashSegments([0, 0, 1000, 0, 1000, 333], 7, 3)
    const drawn = d.reduce((a, s) => a + length(s), 0)
    expect(drawn).toBeLessThanOrEqual(1333 + 1e-6)
    expect(drawn).toBeGreaterThan(1333 * 0.69)
  })
})
