import { describe, expect, it } from 'vitest'
import { Camera, swipePage, wholeCardPan } from '../../src/zoom/camera.ts'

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
  it('pans straight at the same zoom, never bowing out on the way, within two views; further it bows', () => {
    const near = cam(700), at = (c: Camera, s: number) => { c.set(0, 0, 1); return c.flyTo(-500 + s, -250, 1000, 500, 0, 1) }
    at(near, 900)
    let least = Infinity
    for (let t = 0; t <= 1000; t += 16) { near.step(t, 16); least = Math.min(least, near.z) }
    expect(least).toBeCloseTo(1, 9)
    expect(near.x).toBeCloseTo(900)
    const far = cam(700)
    at(far, 5000)
    least = Infinity
    for (let t = 0; t <= 1000; t += 16) { far.step(t, 16); least = Math.min(least, far.z) }
    expect(least).toBeLessThan(0.9)
  })
  it('lands on the spot it is at for a zero-length flight', () => {
    const c = cam(700)
    const [x, y, z] = c.flyTo(-500, -250, 1000, 500, 0, 1)
    expect(x).toBeCloseTo(0); expect(y).toBeCloseTo(0); expect(z).toBeCloseTo(1)
  })
})

describe('a stage that moves on the page mid-gesture keeps the world pinned to the page', () => {
  /** The world point under page point (px, py) for a stage whose top left is at (left, top) on the page. */
  const under = (c: Camera, left: number, top: number, px: number, py: number) => c.toWorld(px - left, py - top)
  it('a row appearing above the stage (44 px down, 44 px shorter) leaves every page point on its world point, at the same zoom', () => {
    const c = cam(700); c.set(120, -40, 2.5)
    const pts: [number, number][] = [[0, 50], [500, 300], [999, 544], [37, 61]]
    const before = pts.map(([x, y]) => under(c, 0, 0, x, y))
    c.pin(0, 44, 1000, 456)
    expect(c.z).toBe(2.5)
    pts.forEach(([x, y], k) => under(c, 0, 44, x, y).forEach((v, j) => expect(v).toBeCloseTo(before[k][j], 9)))
  })
  it('a wheel easing in keeps its anchor on the same world point, so the zoom does not jump', () => {
    const c = cam(700); c.set(0, 0, 1)
    c.zoomAt(800, 400, 1.2)
    const anchor = c.toWorld(800, 400)
    c.pin(-30, 60, 1030, 440)
    expect(c.zooming).toBe(true)
    for (let k = 0; k < 40; k++) c.step(16 * k, 16)
    // The pointer stayed where it was on the page: 30 px right of and 60 px above its old spot on the moved stage.
    c.toWorld(830, 340).forEach((v, j) => expect(v).toBeCloseTo(anchor[j], 9))
    expect(c.z).toBeCloseTo(1.2, 3)
  })
  it('a stage that does not move or change keeps the camera as it was', () => {
    const c = cam(700); c.set(7, 9, 3)
    c.pin(0, 0, 1000, 500)
    expect([c.x, c.y, c.z, c.w, c.h]).toEqual([7, 9, 3, 1000, 500])
  })
})

// Round twelve P3: under reduced motion + and − and the wheel set the zoom in one frame (1440 eased 3.94 to 5.90 over ~470 ms).
describe('a zoom with no time to move', () => {
  it('is at its zoom at once, the point under the cursor kept, and settled', () => {
    const c = cam(0); c.set(100, 50, 2)
    const before = c.toWorld(800, 100)
    c.zoomAt(800, 100, 1.5)
    expect(c.z).toBeCloseTo(3, 12)
    c.toWorld(800, 100).forEach((v, k) => expect(v).toBeCloseTo(before[k], 9))
    expect(c.settled).toBe(true)
    expect(c.zooming).toBe(false)
  })
  it('stops at its ceiling and its floor at once too', () => {
    const c = cam(0); c.set(0, 0, 2)
    c.zoomAt(10, 10, 10, 5); expect(c.z).toBeCloseTo(5, 12)
    c.zoomAt(10, 10, 0.001, Infinity, 0.5); expect(c.z).toBeCloseTo(0.5, 12)
  })
  it('eases in over frames when it has time', () => {
    const c = cam(700); c.set(0, 0, 2)
    c.zoomAt(500, 250, 1.5)
    expect(c.z).toBe(2)
    expect(c.settled).toBe(false)
  })
})

// Round thirteen P1: pan and fling have bounds (two flicks on a phone's portfolio left an empty stage).
describe('a pan past the map\'s cards', () => {
  /** A 1000 x 500 stage at zoom 1 over two rows of cards: a long one, and a short one under it (a ragged last row). */
  const mapped = () => { const c = cam(700); c.bounds = [[0, 0, 2000, 400], [0, 500, 600, 400]]; c.set(500, 250, 1); return c }
  const run = (c: Camera, ms: number) => { for (let t = 0; t < ms; t += 16) c.step(t, 16) }
  it('is not past them while 250 px (a quarter of the stage) of them is on it on each axis, and is past them beyond', () => {
    const c = mapped()
    expect(c.past()).toEqual([0, 0])
    expect(c.past(2000 + 500 - 250, 200)).toEqual([0, 0])
    expect(c.past(2000 + 500 - 250 + 10, 200)[0]).toBeCloseTo(10, 9)
    expect(c.past(500, -250 + 125 - 7)[1]).toBeCloseTo(-7, 9)
    // In the short row's band, its own end bounds it, not the long row's.
    expect(c.past(600 + 500 - 250, 900)[0]).toBeCloseTo(0, 9)
    expect(c.past(1500, 900)[0]).toBeGreaterThan(600)
  })
  it('keeps the whole of cards smaller than a quarter of the stage', () => {
    const c = cam(700); c.bounds = [[0, 0, 100, 50]]; c.set(50, 25, 1)
    expect(c.past(50 + 450, 25)).toEqual([0, 0])
    expect(c.past(50 + 451, 25)[0]).toBeCloseTo(1, 9)
  })
  it('meets a drag past them with a rubber band, and eases back once let go', () => {
    const c = mapped()
    c.held = true
    for (let k = 0; k < 20; k++) c.panBy(-100, 0)
    const over = c.past()[0]
    expect(over).toBeGreaterThan(0)
    expect(over).toBeLessThan(400)
    run(c, 100)
    expect(c.past()[0]).toBe(over)
    c.held = false
    expect(c.settled).toBe(false)
    run(c, 1500)
    expect(Math.abs(c.past()[0])).toBeLessThan(0.5)
    expect(c.settled).toBe(true)
  })
  it('stops a fling past them and brings the view back', () => {
    const c = mapped()
    c.release(0, -40)
    run(c, 3000)
    expect(Math.abs(c.past()[1])).toBeLessThan(0.5)
    expect(c.settled).toBe(true)
  })
  it('keeps them in the clear part of the stage, not under what is laid over it (1920: the strip kept lay under the dock)', () => {
    const c = mapped(); c.clear = [0, 0, 600, 500]
    // Their left end no further right than 600 - 150 (a quarter of the clear width) on the stage: the view's centre at 50.
    expect(c.past(50, 200)[0]).toBeCloseTo(0, 9)
    expect(c.past(40, 200)[0]).toBeCloseTo(-10, 9)
    // Their right end no further left than 150 px into the clear part: the centre at 2000 - 150 + 500.
    expect(c.past(2350, 200)[0]).toBeCloseTo(0, 9)
    expect(c.past(2354, 200)[0]).toBeCloseTo(4, 9)
  })
  it('leaves a view the page put past them where it is (a turned phone\'s refit was pulled 57 px up)', () => {
    const c = mapped(); c.set(5000, 250, 1)
    expect(c.settled).toBe(true)
    run(c, 500)
    expect(c.x).toBe(5000)
    const d = mapped(); d.flyTo(4500, 0, 1000, 500, 0, 1)
    run(d, 2000)
    expect(d.x).toBeCloseTo(5000, 6)
  })
  it('has no bounds with no cards', () => {
    const c = cam(700); c.set(1e6, -1e6, 1)
    expect(c.past()).toEqual([0, 0])
    c.panBy(-500, 0)
    expect(c.x).toBe(1e6 + 500)
  })
})

describe('a phone swipe rests on one page, as a carousel does (swipePage)', () => {
  // 390: This week and This month side by side at z 1 (each 367 wide, landings 400 apart), Later and Done under them.
  const row1 = [{ i: 1, x: 0, z: 1, top: 0, foot: 800 }, { i: 2, x: 400, z: 1, top: 0, foot: 740 }]
  const row2 = [{ i: 3, x: 0, z: 1, top: 840, foot: 1760 }, { i: 4, x: 400, z: 1, top: 840, foot: 1500 }]
  const pages = [...row1, ...row2], W = 390, H = 800
  /** A sideways swipe from page `from` (its landing x), the view now at x (and y), let go at vx. */
  const at = (x: number, vx = 0, y = 400, from = 1) => { const f = pages.find(p => p.i === from)!; return swipePage(pages, { from: f, fromX: f.x, restY: y, vx, sideways: true }, x, y, 1, W, H).i }
  /** A scroll from page `from`, the view's centre now at y, where `from` would rest at restY. */
  const down = (y: number, restY: number, from = 1, x = pages.find(p => p.i === from)!.x) => swipePage(pages, { from: pages.find(p => p.i === from)!, fromX: x, restY, vx: 0, sideways: false }, x, y, 1, W, H).i
  it('a slow swipe short of a quarter of the width goes back to the page it began on, either way', () => {
    expect(at(0.24 * W)).toBe(1)
    expect(at(-0.24 * W)).toBe(1)
    expect(at(0)).toBe(1)
  })
  it('past a quarter of the width it goes on to the next page that way, never resting between (30%, 60%, 90%)', () => {
    for (const k of [0.26, 0.3, 0.6, 0.9]) expect(at(k * W)).toBe(2)
    expect(at(400 - 0.3 * W, 0, 400, 2)).toBe(1)
  })
  it('a flick faster than 0.3 px/ms goes on however short; its way is the finger\'s, not the distance\'s', () => {
    expect(at(30, -0.31)).toBe(2)
    expect(at(30, -0.29)).toBe(1)
    expect(at(370, 0.5, 400, 2)).toBe(1)
    expect(at(-10, -0.8)).toBe(2)
  })
  it('the last page of a row holds: a swipe on past it comes back to it', () => {
    expect(at(400 + 0.6 * W, 0, 400, 2)).toBe(2)
    expect(at(-0.6 * W)).toBe(1)
  })
  it('the row is the page it began on\'s, wherever the view\'s centre is: a short page with the next row under the centre keeps it', () => {
    // 390 Q3 2027, 308 px tall: its landing has the view's centre in Q3 2028 under it (a 40 px nudge rested there).
    const q = [{ i: 1, x: 0, z: 1, top: 0, foot: 308 }, { i: 2, x: 400, z: 1, top: 0, foot: 308 }, { i: 3, x: 0, z: 1, top: 340, foot: 648 }, { i: 4, x: 400, z: 1, top: 340, foot: 648 }]
    const nudge = (dx: number, from = 1) => { const f = q.find(p => p.i === from)!; return swipePage(q, { from: f, fromX: f.x, restY: 380, vx: 0, sideways: true }, f.x + dx, 380, 1, W, H).i }
    expect([nudge(-40), nudge(40), nudge(-40, 4), nudge(40, 4), nudge(0.3 * W)]).toEqual([1, 1, 4, 4, 2])
    expect(at(0.6 * W, 0, 1200)).toBe(2)
  })
  it('a scroll stays on its page till a quarter of the map past where that page rests, then goes to the row that way, the page under the one it left', () => {
    expect(down(400 + 0.25 * H, 400)).toBe(1)
    expect(down(400 - 0.25 * H, 400)).toBe(1)
    expect(down(400 + 0.26 * H, 400)).toBe(3)
    expect(down(400 + 0.26 * H, 400, 2)).toBe(4)
    expect(down(1100 - 0.3 * H, 1100, 3)).toBe(1)
    // The first row up from the first row is none: it stays.
    expect(down(400 - 0.6 * H, 400)).toBe(1)
    // Past a whole row to the row the view's centre is nearest (320, four short columns one under another).
    const stacked = [0, 1, 2, 3].map(k => ({ i: k + 1, x: 0, z: 1, top: k * 330, foot: k * 330 + 300 }))
    const scroll = (y: number) => swipePage(stacked, { from: stacked[0], fromX: 0, restY: 284, vx: 0, sideways: false }, 0, y, 1, 320, 568).i
    expect([scroll(284 + 100), scroll(284 + 30), scroll(284 + 150), scroll(820), scroll(1150)]).toEqual([1, 1, 2, 3, 4])
  })
  it('a map one page wide springs back across, however far or fast (320; a phone\'s portfolio)', () => {
    const one = [{ i: 0, x: 0, z: 0.64, top: 0, foot: 2000 }]
    for (const [dx, vx] of [[-40, 0], [40, 0], [0.4 * 390, 0], [-0.4 * 390, 0], [-30, -1.2]]) expect(swipePage(one, { from: one[0], fromX: 0, restY: 600, vx, sideways: true }, dx / 0.64, 600, 0.64, W, H).i).toBe(0)
    expect(swipePage(one, { from: one[0], fromX: 0, restY: 600, vx: 0, sideways: false }, 0, 600 + 900 / 0.64, 0.64, W, H).i).toBe(0)
  })
})

describe('a desktop rest over a bare map shows one card whole (wholeCardPan)', () => {
  // 1440's clear map at Q3 2027, z 20: the stage 1050 x 848, less the minimap's corner (12..212 x 768..888).
  const areas = [[0, 0, 1050, 716], [224, 0, 826, 848]] as const
  it('two folded epics cut off the left edge: the least pan that brings one whole', () => {
    expect(wholeCardPan([[-80, 0, 340, 230], [-80, 280, 340, 350]], areas)).toEqual([80, 0])
  })
  it('none when a card is whole already, or one larger than the map covers it', () => {
    expect(wholeCardPan([[-80, 0, 340, 230], [400, 300, 300, 200]], areas)).toBeNull()
    expect(wholeCardPan([[-20, -30, 1200, 1000]], areas)).toBeNull()
    expect(wholeCardPan([], areas)).toBeNull()
  })
  it('a card larger than the map that leaves a strip bare is brought to cover it; a card under the minimap is brought clear of it', () => {
    expect(wholeCardPan([[300, -30, 1200, 1000]], areas)).toEqual([-76, 0])
    expect(wholeCardPan([[20, 600, 150, 200]], areas)).toEqual([0, -84])
  })
})
