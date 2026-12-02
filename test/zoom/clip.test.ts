// Arrows at depth end at the map's edge: the parts of a screen polyline inside the map.
import { describe, expect, it } from 'vitest'
import { clipPolyline } from '../../src/zoom/edges.ts'

describe('clipPolyline', () => {
  it('keeps a line wholly inside as one part', () => {
    expect(clipPolyline([10, 10, 50, 10, 50, 40], 0, 0, 100, 100)).toEqual([[10, 10, 50, 10, 50, 40]])
  })
  it('ends a line that leaves the map on its edge', () => {
    expect(clipPolyline([50, 50, 150, 50, 150, 90], 0, 0, 100, 100)).toEqual([[50, 50, 100, 50]])
  })
  it('starts a line that comes in from off the map on its edge', () => {
    expect(clipPolyline([50, -40, 50, 60], 0, 0, 100, 100)).toEqual([[50, 0, 50, 60]])
  })
  it('splits a line that leaves and comes back into two parts, and drops one wholly outside', () => {
    expect(clipPolyline([50, 50, 150, 50, 150, 80, 50, 80], 0, 0, 100, 100)).toEqual([[50, 50, 100, 50], [100, 80, 50, 80]])
    expect(clipPolyline([-50, -50, -10, -50], 0, 0, 100, 100)).toEqual([])
    expect(clipPolyline([], 0, 0, 100, 100)).toEqual([])
  })
})
