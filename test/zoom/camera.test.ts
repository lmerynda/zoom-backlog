import { describe, expect, it } from 'vitest'
import { Camera, TOUCH, touchRest, wholeCardPan, type Page, type PageKind } from '../../src/zoom/camera.ts'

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

describe('one touch model on a phone, a row per kind of place (touchRest, TOUCH)', () => {
  // A clear map 390 x 700 at z 1; a landing puts a page's top 16 px under the map's top; a page taller than the map scrolls
  // down to its foot at the map's foot.
  const W = 390, H = 700, M = 16
  const page = (i: number, kind: PageKind, x: number, top: number, foot: number): Page => {
    const lo = top - M + H / 2
    return { i, kind, x, z: 1, top, foot, lo, hi: foot - top + M > H ? Math.max(lo, foot - H / 2) : lo }
  }
  /** A drag from page `from` at (fx, fy), the finger moving the view by (dx, dy) world, let go at (vx, vy), gliding on `glide` more. */
  const drag = (pages: Page[], from: Page, fx: number, fy: number, dx: number, dy: number, vx = 0, glide = 0, vy = 0) =>
    touchRest(pages, { from, fromX: fx, fromY: fy, liftY: fy + dy, vx, vy, sideways: Math.abs(dx) > Math.abs(dy) }, fx + dx, fy + dy + glide, 1, W, H)
  const small = [[0, 5], [0, -5], [0, 23], [0, -23], [0, 40], [0, -40], [5, 0], [-23, 0], [40, 0], [-40, 0], [30, 0], [-30, 0]]

  it('the table: every kind but the portfolio goes on to its neighbours; only the portfolio and a product spring back across', () => {
    expect(Object.entries(TOUCH).map(([k, r]) => `${k} ${r.pages} ${r.across} ${r.onward}`)).toEqual([
      'portfolio itself spring false', 'product siblings spring true', 'column siblings carousel true', 'epic siblings carousel true', 'item siblings carousel true',
    ])
  })

  describe('portfolio: one page, scrolled down its height, never left', () => {
    const port = page(0, 'portfolio', 58, 0, 1600), pages = [port]
    it('small drags and 40% swipes either way rest at its landing x, a sideways one at the height it began at', () => {
      for (const [dx, dy] of [...small, [0.4 * W, 0], [-0.4 * W, -25]]) expect(drag(pages, port, port.x, port.lo, dx, dy)).toMatchObject({ page: port, x: 58, y: Math.abs(dx) > Math.abs(dy) ? port.lo : Math.max(port.lo, port.lo + dy) })
    })
    it('a scroll rests where let go between its top and foot; far past its foot it holds at its foot, still the portfolio', () => {
      expect(drag(pages, port, 58, port.lo, 0, 250).y).toBe(port.lo + 250)
      expect(drag(pages, port, 58, port.lo, 0, 5000)).toMatchObject({ page: port, y: port.hi })
      expect(drag(pages, port, 58, port.hi, 0, -5000)).toMatchObject({ page: port, y: port.lo })
    })
  })

  describe('product: one page wide, the products one under another (390 samples and the 12-team program)', () => {
    // Harbor 853 tall, Trailhead 363, Ledgerly 448, Atlas Payments 1522 (390 at z 1.527, in screen px).
    const harbor = page(1, 'product', 148, 0, 853), trailhead = page(2, 'product', 148, 900, 1263), ledgerly = page(3, 'product', 148, 1310, 1758), payments = page(4, 'product', 148, 1800, 3322)
    const pages = [harbor, trailhead, ledgerly, payments]
    it('a 5, 23 or 40 px touch any way keeps a short product at its landing (Trailhead slid 230 px; Ledgerly went to Harbor)', () => {
      for (const p of [trailhead, ledgerly]) for (const [dx, dy] of small) expect(drag(pages, p, p.x, p.lo, dx, dy)).toEqual({ page: p, x: 148, y: p.lo })
    })
    it('a 30 px sideways nudge springs back to the landing x, however fast (Harbor rested at x 128 or 168, the landing 148)', () => {
      for (const [dx, vx] of [[30, 0], [-30, 0], [0.4 * W, 0], [-60, 1.2]]) expect(drag(pages, harbor, 148, harbor.lo, dx, 0, vx)).toEqual({ page: harbor, x: 148, y: harbor.lo })
    })
    it('260 px upward swipes from Atlas Payments\' landing go down it and rest at its foot, never back up (16, -244, -504, -371, -631, -371…)', () => {
      let y = payments.lo
      const rests = []
      for (let k = 0; k < 6; k++) { const r = drag(pages, payments, 148, y, 0, 260); expect(r.page).toBe(payments); expect(r.y).toBeGreaterThanOrEqual(y); y = r.y; rests.push(y - payments.lo) }
      expect(rests).toEqual([260, 520, 780, 838, 838, 838])
      expect(payments.hi - payments.lo).toBe(838)
    })
    it('170 px swipes go one way only (Harbor alternated -42 and -212)', () => {
      const a = drag(pages, harbor, 148, harbor.lo, 0, 170), b = drag(pages, harbor, 148, a.y, 0, 170)
      expect([a.y - harbor.lo, b.y - harbor.lo]).toEqual([169, 169])
    })
    it('it goes on to the product below only once its foot is past mid-map, resting at that one\'s top; up, to the one above at its foot', () => {
      expect(drag(pages, harbor, 148, harbor.hi, 0, 0.5 * H).page).toBe(harbor)
      expect(drag(pages, harbor, 148, harbor.hi, 0, 0.5 * H + 2)).toEqual({ page: trailhead, x: 148, y: trailhead.lo })
      expect(drag(pages, ledgerly, 148, ledgerly.lo, 0, -0.5 * H - 2)).toEqual({ page: trailhead, x: 148, y: trailhead.hi })
      expect(drag(pages, trailhead, 148, trailhead.lo, 0, -0.5 * H - 2)).toEqual({ page: harbor, x: 148, y: harbor.hi })
      // The first product holds going up; the last going down.
      expect(drag(pages, harbor, 148, harbor.lo, 0, -2000).page).toBe(harbor)
      expect(drag(pages, payments, 148, payments.hi, 0, 2000).page).toBe(payments)
    })
    it('on a product taller than the map a flick 48 px or more past its foot goes on, fast as a carousel flick (390 Harbor: a quick 200 px flick at the foot stayed); slow, small or short of the foot it stays', () => {
      // The finger moving up (vy < 0) takes the view down past the foot.
      expect(drag(pages, harbor, 148, harbor.hi, 0, 200, 0, 0, -1)).toEqual({ page: trailhead, x: 148, y: trailhead.lo })
      expect(drag(pages, harbor, 148, harbor.hi, 0, 48, 0, 0, -0.5)).toEqual({ page: trailhead, x: 148, y: trailhead.lo })
      expect(drag(pages, payments, 148, payments.lo, 0, -60, 0, 0, 1)).toEqual({ page: ledgerly, x: 148, y: ledgerly.hi })
      // A product no taller than the map is never scrolled: a 100 px flick on it is a small drag (R19 M1), either way.
      expect(drag(pages, ledgerly, 148, ledgerly.lo, 0, -100, 0, 0, 2).page).toBe(ledgerly)
      expect(drag(pages, ledgerly, 148, ledgerly.lo, 0, 100, 0, 0, -2).page).toBe(ledgerly)
      // 300 px slow, 47 px fast, a flick the wrong way: all stay. A flick down the page stops at its foot first, however far
      // past it the finger goes, so a scroll never skips its last cards.
      expect(drag(pages, harbor, 148, harbor.hi, 0, 300, 0, 0, -0.2).page).toBe(harbor)
      expect(drag(pages, harbor, 148, harbor.hi, 0, 47, 0, 0, -2).page).toBe(harbor)
      expect(drag(pages, harbor, 148, harbor.hi, 0, 200, 0, 0, 1).page).toBe(harbor)
      expect(drag(pages, harbor, 148, harbor.hi - 100, 0, 300, 0, 0, -2)).toEqual({ page: harbor, x: 148, y: harbor.hi })
      // The last product holds whatever the flick.
      expect(drag(pages, payments, 148, payments.hi, 0, 200, 0, 0, -3).page).toBe(payments)
      for (const [dx, dy] of small) expect(drag(pages, trailhead, 148, trailhead.lo, dx, dy, 0, 0, -3)).toEqual({ page: trailhead, x: 148, y: trailhead.lo })
    })
    it('a glide on from where the finger lifted stays on the page: only the finger takes it on', () => {
      expect(drag(pages, harbor, 148, harbor.hi, 0, 200, 0, 600)).toEqual({ page: harbor, x: 148, y: harbor.hi })
      expect(drag(pages, payments, 148, payments.lo, 0, 300, 0, 400).y).toBe(payments.lo + 700)
    })
    it('a drag from a view off its page\'s heights never throws it back past where it began', () => {
      expect(drag(pages, harbor, 148, harbor.hi + 40, 0, 20).y).toBe(harbor.hi + 40)
      expect(drag(pages, harbor, 148, harbor.lo - 40, 0, -20).y).toBe(harbor.lo - 40)
      expect(drag(pages, harbor, 148, harbor.lo - 40, 0, 60).y).toBe(harbor.lo + 20)
    })
  })

  describe('column: a carousel across, scrolled down, the next row past mid-map (390 Harbor: This week, This month; Later, Done)', () => {
    const week = page(1, 'column', 0, 0, 811), month = page(2, 'column', 400, 0, 747), later = page(3, 'column', 0, 790, 1712), done = page(4, 'column', 400, 790, 1124)
    const pages = [week, month, later, done]
    it('a slow swipe short of a quarter of the width springs back; past it goes on that way, never resting between', () => {
      expect(drag(pages, week, 0, week.lo, 0.24 * W, 0).page).toBe(week)
      for (const k of [0.26, 0.6, 0.9]) expect(drag(pages, week, 0, week.lo, k * W, 0)).toEqual({ page: month, x: 400, y: month.lo })
      expect(drag(pages, month, 400, month.lo, -0.3 * W, 0).page).toBe(week)
      expect(drag(pages, month, 400, month.lo, 0.6 * W, 0).page).toBe(month)
    })
    it('a flick needs 48 px across and a fast finger: one 25 px move counts as none (Later went to Done), 60 px at 1 px/ms goes on', () => {
      expect(drag(pages, later, 0, later.lo, 25, -19, -5).page).toBe(later)
      expect(drag(pages, later, 0, later.lo, 47, 0, -1).page).toBe(later)
      expect(drag(pages, later, 0, later.lo, 48, 0, -1).page).toBe(done)
      expect(drag(pages, later, 0, later.lo, 95, 0, -0.29).page).toBe(later)
      // Its way is the finger's: a finger moving right that moved the view right is no flick.
      expect(drag(pages, later, 0, later.lo, 60, 0, 1).page).toBe(later)
    })
    it('a short column\'s small drags keep it, its next row under the map\'s centre', () => {
      for (const [dx, dy] of small) expect(drag(pages, done, 400, done.lo, dx, dy)).toEqual({ page: done, x: 400, y: done.lo })
    })
    it('a scroll stays till its foot is past mid-map, then goes to the row that way, on the page under the one it left', () => {
      expect(drag(pages, week, 0, week.lo, 0, 300).y).toBe(week.hi)
      expect(drag(pages, week, 0, week.hi, 0, 0.5 * H + 1)).toEqual({ page: later, x: 0, y: later.lo })
      expect(drag(pages, month, 400, month.hi, 0, 0.5 * H + 1).page).toBe(done)
      expect(drag(pages, later, 0, later.lo, 0, -0.5 * H - 1)).toEqual({ page: week, x: 0, y: week.hi })
    })
  })

  describe('epic and item: the same carousel over the cards beside them', () => {
    it('an epic one page wide springs back across and scrolls its column\'s epics one under another', () => {
      const a = page(1, 'epic', 0, 0, 500), b = page(2, 'epic', 0, 540, 1400), pages = [a, b]
      for (const [dx, dy] of small) expect(drag(pages, a, 0, a.lo, dx, dy)).toEqual({ page: a, x: 0, y: a.lo })
      expect(drag(pages, a, 0, a.lo, 0.4 * W, 0).page).toBe(a)
      expect(drag(pages, a, 0, a.lo, 0, 0.5 * H + 1)).toEqual({ page: b, x: 0, y: b.lo })
    })
    it('an open item goes on to the item beside it past a quarter of the width, and holds on a small drag', () => {
      const a = page(1, 'item', 0, 0, 600), b = page(2, 'item', 400, 0, 600), pages = [a, b]
      for (const [dx, dy] of small) expect(drag(pages, a, 0, a.lo, dx, dy).page).toBe(a)
      expect(drag(pages, a, 0, a.lo, 0.5 * W, 0)).toEqual({ page: b, x: 400, y: b.lo })
    })
  })

  it('fuzz: 12-drag sequences from wherever each rested, at every kind, never rest further back than where the drag began, never past a page\'s top or foot, always at its landing x', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const sets: Page[][] = [
      [page(0, 'portfolio', 58, 0, 1600)],
      [page(1, 'product', 148, 0, 853), page(2, 'product', 148, 900, 1263), page(3, 'product', 148, 1310, 1758), page(4, 'product', 148, 1800, 3322)],
      [page(1, 'column', 0, 0, 811), page(2, 'column', 400, 0, 747), page(3, 'column', 0, 790, 1712), page(4, 'column', 400, 790, 1124)],
      [page(1, 'column', 0, 0, 300), page(2, 'column', 0, 330, 630), page(3, 'column', 0, 660, 1500), page(4, 'column', 0, 1530, 1800)],
      [page(1, 'epic', 0, 0, 500), page(2, 'epic', 0, 540, 1400)],
      [page(1, 'item', 0, 0, 600), page(2, 'item', 400, 0, 600), page(3, 'item', 0, 640, 1240)],
    ]
    let n = 0
    for (const pages of sets) for (let run = 0; run < 40; run++) {
      let from = pages[Math.floor(rnd() * pages.length)], y = from.lo
      for (let k = 0; k < 12; k++) {
        const big = rnd() < 0.5, d = (big ? 60 + rnd() * 390 : 5 + rnd() * 35) * (rnd() < 0.5 ? -1 : 1), across = rnd() < 0.35
        const r = drag(pages, from, from.x, y, across ? d : 0, across ? 0 : d, across && rnd() < 0.3 ? -Math.sign(d) * (0.2 + rnd()) : 0, across ? 0 : rnd() * d)
        if (!across) expect((r.y - y) * Math.sign(d)).toBeGreaterThanOrEqual(-1e-9)
        expect(r.x).toBe(r.page.x)
        expect(r.y).toBeGreaterThanOrEqual(r.page.lo - 1e-9)
        expect(r.y).toBeLessThanOrEqual(r.page.hi + 1e-9)
        from = r.page; y = r.y; n++
      }
    }
    expect(n).toBe(6 * 40 * 12)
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
