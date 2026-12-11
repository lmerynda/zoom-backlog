import { describe, expect, it } from 'vitest'
import { clearAreas, diveView, leftAligned, type Rect, type Stage } from '../../src/zoom/logic.ts'

/** Where a world rect sits on the stage when the camera is at view v. */
const onStage = (r: Rect, [cx, cy, z]: [number, number, number], s: Stage): Rect => [(r[0] - cx) * z + s.w / 2, (r[1] - cy) * z + s.h / 2, r[2] * z, r[3] * z]

// Harbor at 1440: a 1050 x 848 stage, the minimap bottom left, the map buttons bottom right; This week and This month
// 53.4 x 96 world units side by side, 4.8 apart.
const stage: Stage = { w: 1050, h: 848, clear: clearAreas(1050, 848, [[12, 716, 200, 120], [1000, 700, 38, 136]]) }
const week: Rect = [10, 20, 53.4, 96], month: Rect = [68.2, 20, 53.4, 96]

describe('a first column lands at the clear area\'s left margin, the next one whole beside it', () => {
  it('moves This week left from the middle and zooms out just enough for This month to be whole', () => {
    const v0 = diveView(week, stage, 0.9)
    expect(onStage(week, v0, stage)[0]).toBeGreaterThan(300)
    const v = leftAligned(v0, week, stage, month)
    const w = onStage(week, v, stage), m = onStage(month, v, stage)
    expect(w[0]).toBeCloseTo(220 + 24, 6)
    expect(m[0] + m[2]).toBeLessThanOrEqual(992 - 24 + 1e-6)
    expect(v[2]).toBeLessThan(v0[2])
    expect(v[2]).toBeGreaterThanOrEqual(v0[2] * 0.8)
  })
  it('keeps the zoom where the next column is whole already, and never moves a column right', () => {
    const wide: Stage = { w: 1530, h: 1028, clear: clearAreas(1530, 1028, [[12, 896, 200, 120]]) }
    const v0 = diveView(week, wide, 0.9), v = leftAligned(v0, week, wide, month)
    expect(v[2]).toBe(v0[2])
    expect(onStage(week, v, wide)[0]).toBeLessThanOrEqual(onStage(week, v0, wide)[0])
    const left: [number, number, number] = [week[0] + 1530 / 2 / v0[2], v0[1], v0[2]] // the column at the stage's left edge
    expect(onStage(week, leftAligned(left, week, wide, month), wide)[0]).toBeCloseTo(0, 6)
  })
  it('zooms out no further than 0.8 of the landing, nor under the zoom the column is read at', () => {
    const far: Rect = [200, 20, 53.4, 96]
    const v0 = diveView(week, stage, 0.9)
    expect(leftAligned(v0, week, stage, far)[2]).toBe(v0[2])
    expect(leftAligned(v0, week, stage, month, v0[2] * 0.99)[2]).toBe(v0[2])
  })
})
