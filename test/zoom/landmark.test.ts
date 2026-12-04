import { describe, expect, it } from 'vitest'
import { landmarkPan } from '../../src/zoom/logic.ts'

describe('landmarkPan', () => {
  const area: [number, number, number, number] = [0, 0, 1500, 1000]

  it('is null with no card drawn', () => {
    expect(landmarkPan([], [area])).toBeNull()
  })

  it('leaves a view alone whose card strip is already whole in the clear map', () => {
    expect(landmarkPan([[100, 100, 400, 140]], [area])).toEqual([0, 0])
  })

  it('takes the nearest of several strips, 12 px in', () => {
    // One strip 300 px above the map, one 40 px past its right edge: the second is the shorter way.
    expect(landmarkPan([[200, -440, 400, 140], [1140, 300, 400, 140]], [area])).toEqual([-52, 0])
  })

  it('cuts a strip wider or taller than the map to it from its top left, where a name starts', () => {
    // 1920, This month's card at an item's zoom: 3469 px wide, its top 5030 px above the map.
    expect(landmarkPan([[-2353, -5030, 3469, 308]], [area])).toEqual([2365, 5042])
  })

  it('may use any clear area, whichever needs the least pan', () => {
    const across: [number, number, number, number] = [0, 0, 1500, 300], down: [number, number, number, number] = [1100, 0, 400, 1000]
    expect(landmarkPan([[1200, 500, 200, 100]], [across, down])).toEqual([0, 0])
    expect(landmarkPan([[1200, 1000, 200, 100]], [across, down])).toEqual([0, -112])
  })

  it('handles zero-size and negative positions', () => {
    expect(landmarkPan([[-80, -60, 0, 0]], [area])).toEqual([92, 72])
  })
})
