// Arrows at depth end at the map's edge: the parts of a screen polyline inside the map.
import { describe, expect, it } from 'vitest'
import { clipPolyline, strayLink } from '../../src/zoom/edges.ts'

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
  it('keeps the very vertices it is given where they are inside, so a caller can tell which end stayed on the map', () => {
    // -473.25... + (105.00...801 - -473.25...) is 105.00...796 in floating point: an end recomputed so reads as cut, and
    // 1440's Merge edits landing, reached by a chip, drew its link from the map's edge with no chip (round fourteen L1).
    const full = [-1196.017191977071, 301.82091690544894, -473.25214899712796, 301.8209169054509, -473.25214899712796, 424.0000000000056, 105.00000000000801, 424.0000000000056]
    const parts = clipPolyline(full, 1, 1, 1049, 847)
    expect(parts).toHaveLength(1)
    expect(parts[0].slice(-2)).toEqual(full.slice(-2))
    const back = clipPolyline([...full.slice(-2), ...full.slice(-4, -2), ...full.slice(0, 2)], 1, 1, 1049, 847)
    expect(back[0].slice(0, 2)).toEqual(full.slice(-2))
    expect(clipPolyline([0.1, 0.7, 33.3, 66.6, 99.9, 0.3], 0, 0, 100, 100)).toEqual([[0.1, 0.7, 33.3, 66.6, 99.9, 0.3]])
  })
})

describe('strayLink', () => {
  it('drops a link with both ends off the map whose part on it runs only down the edge strip', () => {
    expect(strayLink([[5, 735, 5, 770]], 1440, 900)).toBe(true)
    expect(strayLink([[3, 100, 3, 800]], 1440, 900)).toBe(true)
  })
  it('drops one whose part on the map is a few px long, wherever it is', () => {
    expect(strayLink([[700, 400, 720, 410]], 1440, 900)).toBe(true)
    expect(strayLink([], 1440, 900)).toBe(true)
  })
  it('keeps one that crosses the map, even from one edge strip to the other', () => {
    expect(strayLink([[1, 400, 1439, 400]], 1440, 900)).toBe(false)
    expect(strayLink([[1, 300, 200, 300, 200, 899]], 1440, 900)).toBe(false)
  })
  it('keeps one whose parts together cross the map, and judges a zero-size map as stray', () => {
    expect(strayLink([[5, 100, 5, 140], [600, 1, 600, 500]], 1440, 900)).toBe(false)
    expect(strayLink([[0, 0, 0, 0]], 0, 0)).toBe(true)
  })
})
