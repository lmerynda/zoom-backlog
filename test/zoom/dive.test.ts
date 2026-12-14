import { describe, expect, it } from 'vitest'
import { clearAreas, diveView, fitZoom, underBand, leafWidth, portfolioZoom, spanZoom, type Rect, type Stage } from '../../src/zoom/logic.ts'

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
  it('sits a card at the top of a portrait stage (a phone), with the margin, and centred across', () => {
    const s = bare(390, 700), card: Rect = [0, 0, 240, 150], v = diveView(card, s, 0.9)
    const [x, y, w] = onScreen(card, v, s)
    expect(y).toBeCloseTo(Math.min(24, 390 * 0.04))
    expect(x + w / 2).toBeCloseTo(195)
  })
  it('leaves the room asked for over a card on a portrait stage, for a link chip there, and none elsewhere', () => {
    const card: Rect = [0, 0, 240, 150], phone = bare(390, 844), wide = bare(1440, 900)
    expect(onScreen(card, diveView(card, phone, 0.8, 0, Infinity, 34), phone)[1]).toBeCloseTo(34)
    expect(onScreen(card, diveView(card, phone, 0.8, 0, Infinity, 0), phone)[1]).toBeCloseTo(390 * 0.04)
    const [, y, , h] = onScreen(card, diveView(card, wide, 0.8, 0, Infinity, 34), wide)
    expect(y + h / 2).toBeCloseTo(450)
  })
  it('centres a card on a stage that is not portrait, up to a quarter taller than wide', () => {
    const s = bare(400, 500), card: Rect = [0, 0, 240, 150], [x, y, w, h] = onScreen(card, diveView(card, s, 0.9), s)
    expect(y + h / 2).toBeCloseTo(250)
    expect(x + w / 2).toBeCloseTo(200)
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
  it('keeps the room left of a docked column and under a bar across to it (history at 1440)', () => {
    // The column runs the whole height, the bar the whole width: each bounds one side only.
    const clear = clearAreas(1440, 848, [[1040, 0, 400, 848], [0, 0, 1440, 45]])
    expect(clear).toContainEqual([0, 53, 1032, 795])
    const s: Stage = { w: 1440, h: 848, clear }, product: Rect = [0, 0, 240, 337]
    const r = onScreen(product, diveView(product, s, 0.9), s)
    expect(inside(r, [0, 53, 1032, 795])).toBe(true)
    expect(r[3]).toBeCloseTo(795 * 0.9)
    // Before, the column counted as a bottom overlay and the bar as a left one: no room at all, the product left at 1:1.
    expect(clear.filter(a => a[2] > 0 && a[3] > 0)).toHaveLength(1)
  })
  it('lets a column alone keep its band down, and a sheet across the foot alone its band across', () => {
    expect(clearAreas(1440, 848, [[1040, 0, 400, 848]])).toEqual([[0, 0, 1440, 0], [0, 0, 1032, 848], [0, 0, 1032, 848]])
    expect(clearAreas(390, 700, [[0, 500, 390, 200]])).toEqual([[0, 0, 390, 492], [0, 0, 0, 700], [0, 0, 390, 492]])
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
  it('puts a column landed in the band down at the stage\'s centre, not the band\'s', () => {
    const column: Rect = [0, 0, 240, 900], [x, , w] = onScreen(column, diveView(column, stage, 0.9), stage)
    expect(x + w / 2).toBeCloseTo(525)
  })
  it('takes the area that puts the card nearest the centre among those within a tenth of the largest', () => {
    // A wide overlay low on the left: the band down beside it would push the card right; the band across, at 0.95 of the size, centres it.
    const s: Stage = { w: 1000, h: 800, clear: clearAreas(1000, 800, [[0, 770, 400, 30]]) }, card: Rect = [0, 0, 400, 800]
    const v = diveView(card, s, 0.9), [x, y, w, h] = onScreen(card, v, s)
    expect(v[2]).toBeCloseTo((762 * 0.9) / 800)
    expect([x + w / 2, y + h / 2].map(Math.round)).toEqual([500, 400])
  })
  it('keeps the largest area when the others show the card more than a tenth smaller', () => {
    const v = diveView([0, 0, 240, 900], stage, 0.9)
    expect(v[2]).toBeCloseTo((848 * 0.9) / 900)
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

describe('the portfolio\'s view', () => {
  // Twelve products laid two across on a 390 x 700 phone: the grid is far taller than the phone.
  const s = bare(390, 700), portfolio: Rect = [0, 0, 700, 2100]
  it('is whole in the clear area when its grid is not read by width', () => {
    const v = portfolioZoom(portfolio, s, false)
    expect(v[2]).toBeCloseTo(fitZoom(700, 2100, s, 0.92))
    expect(inside(onScreen(portfolio, v, s), [0, 0, 390, 700])).toBe(true)
  })
  it('goes across its width, top first, when its grid is read by width', () => {
    const v = portfolioZoom(portfolio, s, true), [x, y, w] = onScreen(portfolio, v, s)
    expect(v[2]).toBeCloseTo((390 * 0.92) / 700)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + w).toBeLessThanOrEqual(390 + 1e-6)
    expect(y).toBeCloseTo(Math.min(24, 390 * 0.04))
  })
  it('gives finite numbers on a zero-size stage', () => {
    expect(portfolioZoom(portfolio, bare(0, 0), true).every(Number.isFinite)).toBe(true)
  })
})

describe('the most a card read across its width is zoomed', () => {
  it('spans the widest clear area less 6 px each side', () => {
    expect(spanZoom(424, bare(390, 700))).toBeCloseTo(378 / 424)
    expect(spanZoom(100, { w: 420, h: 398, clear: clearAreas(420, 398, [[370, 350, 38, 34]]) })).toBeCloseTo(408 / 100)
  })
  it('is zero, not negative, on a stage narrower than its margins', () => {
    expect(spanZoom(100, bare(8, 8))).toBe(0)
  })
})

describe('a landing under the header band of the card holding it', () => {
  const stage = bare(1000, 800)
  // The card at world y 200, 400 high; its parent's band from y 0 to 180. At zoom 1 centred on (500, 400) the card's
  // top is at 200 on the stage and the band shows from 0 to 180.
  const card: Rect = [100, 200, 800, 400], band: Rect = [0, 0, 1000, 180]
  it('moves the view so 48 px of the band show above the card, at the same zoom', () => {
    const v = underBand([500, 400, 1], card, band, stage)
    expect(v[2]).toBe(1)
    const bandBottom = (180 - v[1]) * v[2] + 400, top = (200 - v[1]) * v[2] + 400
    expect(bandBottom).toBeCloseTo(48)
    expect(top).toBeCloseTo(68)
  })
  it('keeps a view that shows 48 px or less as it is', () => {
    expect(underBand([500, 532, 1], card, band, stage)).toEqual([500, 532, 1])
  })
  it('where the band runs down to the card, the card sits 48 px down', () => {
    const v = underBand([500, 400, 1], [100, 180, 800, 400], [0, 0, 1000, 180], stage)
    expect((180 - v[1]) + 400).toBeCloseTo(48)
  })
})
