import { describe, expect, it } from 'vitest'
import { clearAreas, diveView, fitZoom, leafWidth, type Rect, type Stage } from '../../src/zoom/logic.ts'

const bare = (w: number, h: number): Stage => ({ w, h, clear: [] })
/** Where a world rect sits on the stage when the camera is at view v. */
const onScreen = ([x, y, w, h]: Rect, [cx, cy, z]: [number, number, number], s: Stage): Rect => [(x - cx) * z + s.w / 2, (y - cy) * z + s.h / 2, w * z, h * z]
const inside = ([x, y, w, h]: Rect, [ax, ay, aw, ah]: Rect) => x >= ax - 1e-6 && y >= ay - 1e-6 && x + w <= ax + aw + 1e-6 && y + h <= ay + ah + 1e-6

describe('where going into a card lands', () => {
  it('fits the card to the share of the view asked for, centred', () => {
    // A 240 x 150 card in a 1000 x 800 view at 0.8: the width binds (800 / 240).
    const [x, y, z] = diveView([100, 50, 240, 150], bare(1000, 800), 0.8)
    expect(z).toBeCloseTo(800 / 240)
    expect([x, y]).toEqual([220, 125])
  })
  it('zooms further when the fit is short of where the card opens', () => {
    const [, , z] = diveView([0, 0, 240, 150], bare(390, 700), 0.8, 520 / 240)
    expect(z).toBeCloseTo(520 / 240)
  })
  it('never passes the ceiling, even when opening asks for more', () => {
    expect(diveView([0, 0, 240, 150], bare(390, 700), 0.8, 10, 3)[2]).toBe(3)
  })
  it('anchors a card wider than the view at its left edge, with a margin', () => {
    const [x, , z] = diveView([100, 0, 240, 150], bare(320, 600), 0.9, 4)
    const left = (100 - x) * z + 320 / 2
    expect(left).toBeCloseTo(Math.min(24, 320 * 0.04))
  })
  it('anchors a card taller than the view at its top, and still centres it across when it fits that way', () => {
    const [x, y, z] = diveView([0, 0, 100, 400], bare(1000, 300), 0.9, 2)
    expect((0 - y) * z + 300 / 2).toBeCloseTo(24)
    expect(x).toBe(50)
  })
  it('keeps a given zoom when the floor and the ceiling are the same', () => {
    expect(diveView([0, 0, 240, 150], bare(800, 600), 1, 1.7, 1.7)[2]).toBe(1.7)
  })
  it('handles a zero-size view without dividing by zero into NaN', () => {
    const v = diveView([0, 0, 240, 150], bare(0, 0), 0.9, 1)
    expect(v.every(Number.isFinite)).toBe(true)
  })
})

describe('landing clear of what floats over the map', () => {
  // A 1050 x 848 stage at 1440 x 900 with the dock: the minimap (200 x 120) bottom left, the map buttons bottom right.
  const minimap: Rect = [12, 716, 200, 120], buttons: Rect = [1000, 714, 38, 122]
  const stage: Stage = { w: 1050, h: 848, clear: clearAreas(1050, 848, [minimap, buttons]) }

  it('offers a band across above the bottom overlays and a band down between them', () => {
    expect(stage.clear).toEqual([[0, 0, 1050, 706], [220, 0, 772, 848]])
  })
  it('is the whole stage when nothing floats over it, or what floats is off the stage', () => {
    expect(clearAreas(400, 300, [])).toEqual([[0, 0, 400, 300]])
    expect(clearAreas(400, 300, [[500, 10, 40, 40], [0, 0, 0, 0]])).toEqual([[0, 0, 400, 300]])
  })
  it('lands a wide product whole in the band across, never under the minimap or the buttons', () => {
    const product: Rect = [0, 0, 1200, 1000]
    const v = diveView(product, stage, 0.9)
    const r = onScreen(product, v, stage)
    expect(inside(r, stage.clear[0])).toBe(true)
    expect(v[2]).toBeCloseTo((706 * 0.9) / 1000)
  })
  it('lands a tall column whole in the band down, beside the overlays', () => {
    const column: Rect = [0, 0, 240, 900]
    const v = diveView(column, stage, 0.9)
    expect(inside(onScreen(column, v, stage), stage.clear[1])).toBe(true)
    expect(v[2]).toBeCloseTo((848 * 0.9) / 900)
  })
  it('anchors a card too large to read whole at the top left of the clear area', () => {
    const product: Rect = [0, 0, 1600, 1000]
    const v = diveView(product, stage, 0.9, 1)
    const [x, y] = onScreen(product, v, stage)
    expect(x).toBeCloseTo(24)
    expect(y).toBeCloseTo(24)
  })
  it('fits to the clear area the card is largest in', () => {
    expect(fitZoom(1200, 1000, stage, 0.9)).toBeCloseTo((706 * 0.9) / 1000)
    expect(fitZoom(240, 900, stage, 0.9)).toBeCloseTo((848 * 0.9) / 900)
  })
})

describe('how wide an item lands', () => {
  it('is the open width where the stage has room', () => {
    expect(leafWidth(bare(1050, 848))).toBe(520)
  })
  it('is the clear width less 12 px each side on a phone or at 200%', () => {
    expect(leafWidth(bare(390, 600))).toBe(366)
    expect(leafWidth({ w: 420, h: 398, clear: clearAreas(420, 398, [[370, 350, 38, 34]]) })).toBe(396)
  })
  it('is never negative on a stage narrower than its margins', () => {
    expect(leafWidth(bare(10, 10))).toBe(0)
  })
})
