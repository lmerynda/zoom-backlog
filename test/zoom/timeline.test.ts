// A product's roadmap as a timeline: week and month, the quarters in time order with empty ones as gaps, then the shelf.
import { describe, expect, it } from 'vitest'
import type { Horizon } from '../../src/core/types.ts'
import { AXIS_STRIP, blockPlace, placeCells, CARD_NAME_PX, CARD_NAME_UNITS, COLUMN_NAME_PX, COLUMN_NAME_UNITS, gridPlace, skylinePlace } from '../../src/zoom/layout.ts'
import { AT_UNITS, axisYears, deskCardHeight, deskType, GAP_W, leadSpan, slotLanes, slotWidth, timelineCells, timelineSlots } from '../../src/zoom/timeline.ts'

const TODAY = '2026-12-13'
const kinds = (used: Horizon[], done = false) => timelineSlots(used, done, TODAY).map(s => `${s.horizon}:${s.kind}`)

describe('timelineSlots', () => {
  it('always draws the Now group and Later, and Done only where something is finished', () => {
    expect(kinds([])).toEqual(['week:now', 'month:now', 'later:later'])
    expect(kinds([], true)).toEqual(['week:now', 'month:now', 'later:later', 'done:done'])
  })
  it('runs the axis from the next quarter to the last scheduled one, an empty quarter between them a gap', () => {
    expect(kinds(['2027-Q2', '2027-Q4'])).toEqual(['week:now', 'month:now', '2027-Q1:gap', '2027-Q2:quarter', '2027-Q3:gap', '2027-Q4:quarter', 'later:later'])
  })
  it('keeps a quarter that has ended, or today\'s, where its date puts it: the axis starts there', () => {
    expect(kinds(['2026-Q3', '2027-Q1'])).toEqual(['week:now', 'month:now', '2026-Q3:quarter', '2026-Q4:gap', '2027-Q1:quarter', 'later:later'])
  })
  it('orders years numerically across the turn of a year and a decade (multi-digit ordering)', () => {
    const q = timelineSlots(['2029-Q4', '2030-Q1', '2030-Q2'], false, '2029-08-01').filter(s => s.kind === 'quarter' || s.kind === 'gap').map(s => s.horizon)
    expect(q).toEqual(['2029-Q4', '2030-Q1', '2030-Q2'])
  })
})

describe('axisYears', () => {
  it('groups the axis columns by year, with each year\'s index range', () => {
    const slots = timelineSlots(['2027-Q3', '2028-Q2'], true, TODAY)
    expect(axisYears(slots)).toEqual([{ year: 2027, from: 2, to: 5 }, { year: 2028, from: 6, to: 7 }])
  })
  it('has no years without an axis', () => {
    expect(axisYears(timelineSlots([], false, TODAY))).toEqual([])
  })
})

describe('timelineCells', () => {
  const slots = timelineSlots(['2027-Q1', '2027-Q2'], true, TODAY)
  it('on a desktop stacks the Now group in column 0, the axis in row 0 beside it, the shelf in row 1 under the axis', () => {
    expect(timelineCells(slots, true, 1)).toEqual([[0, 0], [0, 1], [1, 0], [2, 0], [1, 1], [2, 1]])
  })
  it('on a desktop wraps the axis into two rows in time order, its first half on top, the shelf under both', () => {
    const five = timelineSlots(['2027-Q1', '2027-Q2', '2027-Q3', '2027-Q4', '2028-Q1'], true, TODAY)
    expect(five.map(s => s.kind)).toEqual(['now', 'now', 'quarter', 'quarter', 'quarter', 'quarter', 'quarter', 'later', 'done'])
    expect(timelineCells(five, true, 2)).toEqual([[0, 0], [0, 1], [1, 0], [2, 0], [3, 0], [1, 1], [2, 1], [1, 2], [2, 2]])
    // Two quarters wrap one to a row.
    expect(timelineCells(slots, true, 2)).toEqual([[0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [2, 2]])
  })
  it('read by width keeps Now and the axis in one row in time order, the shelf under it', () => {
    expect(timelineCells(slots, false, 1)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1]])
  })
})

describe('blockPlace', () => {
  it('stacks column 0 down the left and starts the rest right of it, the axis at the top however tall the block is', () => {
    const g = blockPlace([[0, 0], [0, 1], [1, 0], [1, 1]], [[100, 300], [100, 200], [50, 40], [60, 30]], 10, 0)
    expect(g.pos).toEqual([10, 10, 10, 320, 120, 10, 120, 60])
    expect([g.w, g.h]).toEqual([190, 530])
  })
  it('with no block is gridPlace', () => {
    const cells: [number, number][] = [[0, 0], [1, 0]], sizes: [number, number][] = [[10, 10], [20, 20]]
    expect(blockPlace(cells.map(([x, y]) => [x + 1, y]), sizes, 5, 0)).toEqual(gridPlace(cells.map(([x, y]) => [x + 1, y]), sizes, 5))
  })
  it('leaves the axis strip over the axis: beside the block on a desktop, over the whole row read by width', () => {
    const cells: [number, number][] = [[0, 0], [1, 0]], sizes: [number, number][] = [[100, 100], [50, 40]]
    const b = placeCells(cells, sizes, 10, 'block')
    expect([b.pos[1], b.pos[3]]).toEqual([10, 10 + AXIS_STRIP])
    const r = placeCells(cells, sizes, 10, 'row'), g = gridPlace(cells, sizes, 10)
    expect(r.pos).toEqual(g.pos.map((v, k) => (k % 2 ? v + AXIS_STRIP : v)))
    expect(r.h).toBe(g.h + AXIS_STRIP)
    // Any other container's cells are gridPlace's, and an empty timeline takes no strip.
    expect(placeCells(cells, sizes, 10, null)).toEqual(g)
    expect(placeCells([], [], 10, 'row')).toEqual(gridPlace([], [], 10))
  })
  it('leaves a strip over each row of a wrapped axis, none more over the shelf', () => {
    const cells: [number, number][] = [[0, 0], [1, 0], [1, 1], [1, 2]], sizes: [number, number][] = [[100, 100], [50, 40], [50, 30], [50, 20]]
    const b = blockPlace(cells, sizes, 10, 48)
    expect([b.pos[3], b.pos[5], b.pos[7]]).toEqual([10 + 48, 10 + 40 + 10 + 96, 10 + 40 + 10 + 30 + 10 + 96])
    expect(b.h).toBe(10 + 40 + 10 + 30 + 10 + 20 + 10 + 96)
  })
  it('places nothing for no cells', () => {
    expect(blockPlace([], [], 10, 0)).toEqual({ pos: [], w: 10, h: 10 })
  })
})

describe('skylinePlace', () => {
  // This week (short) beside This month (tall) in row 0; Later under This week, Done under both, in row 1.
  const cells: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1]]
  const sizes: [number, number][] = [[100, 50], [100, 400], [80, 30], [90, 20]]
  it('hangs a card under the short lane above it, not under its row\'s tallest card', () => {
    const g = skylinePlace(cells, sizes, 10)
    // Later sits 10 under This week's foot (10 + 50), where gridPlace put it under This month's (10 + 400).
    expect(g.pos.slice(4, 6)).toEqual([10, 70])
    expect(gridPlace(cells, sizes, 10).pos[5]).toBe(420)
  })
  it('puts a card spanning two lanes under the lower of them, never over either', () => {
    // Done runs from x 100 to 190, across This week's foot (to 110) and This month's (from 120): under This month.
    expect(skylinePlace(cells, sizes, 10).pos.slice(6, 8)).toEqual([100, 420])
  })
  it('is as tall as its lowest card and as wide as gridPlace; a single row is gridPlace', () => {
    const g = skylinePlace(cells, sizes, 10)
    expect([g.w, g.h]).toEqual([gridPlace(cells, sizes, 10).w, 10 + 400 + 10 + 20 + 10])
    const one: [number, number][] = [[0, 0], [1, 0], [2, 0]], s1: [number, number][] = [[30, 5], [1000, 70], [0, 0]]
    expect(skylinePlace(one, s1, 3)).toEqual(gridPlace(one, s1, 3))
  })
  it('places nothing for no cells', () => {
    expect(skylinePlace([], [], 10)).toEqual({ pos: [], w: 10, h: 10 })
  })
  it('places a timeline read by width so, under its strip', () => {
    const r = placeCells(cells, sizes, 10, 'row')
    expect([r.pos[1], r.pos[5]]).toEqual([10 + AXIS_STRIP, 70 + AXIS_STRIP])
  })
})

describe('slot widths and lanes', () => {
  it('a gap is narrow; a shelf spreads across on a desktop and is a column read by width', () => {
    expect(slotWidth('gap', 0, true)).toBe(GAP_W)
    expect(slotWidth('gap', 0, true)).toBeLessThan(slotWidth('quarter', 1, true))
    expect(slotLanes('later', 6, true)).toBe(4)
    expect(slotLanes('later', 0, true)).toBe(1)
    expect(slotLanes('later', 6, false)).toBe(2)
    expect([0, 5, 6, 10, 11, 15].map(n => slotLanes('quarter', n, true))).toEqual([1, 1, 2, 2, 3, 3])
  })
})

describe('leadSpan', () => {
  const readable = (s: number) => s * COLUMN_NAME_UNITS >= COLUMN_NAME_PX - 1e-9 && s * CARD_NAME_UNITS >= CARD_NAME_PX - 1e-9
  it('takes as many leading columns as read, up to the most allowed', () => {
    const w = [268, 268, 218, 218, 218]
    expect(leadSpan(w, 390, 2).n).toBe(2)
    expect(readable(leadSpan(w, 390, 2).scale)).toBe(true)
    const wide = leadSpan(w, 1000, Infinity)
    expect(readable(wide.scale)).toBe(true)
    expect(wide.n).toBeGreaterThanOrEqual(3)
  })
  it('falls back to one column on a map too narrow, and on no columns', () => {
    expect(leadSpan([268, 268], 100, 2).n).toBe(1)
    expect(leadSpan([], 390, 2).n).toBe(1)
    expect(leadSpan([], 0, 2).scale).toBe(0)
  })
})

describe('deskCardHeight', () => {
  it("grows with the name's lines and the foot, never under 84, and caps at four name lines", () => {
    expect(deskCardHeight('Sync', '', false, 190, AT_UNITS)).toBe(84)
    const long = 'Stop the white flash of the dark theme at launch on every platform we ship today'
    expect(deskCardHeight(long, 'quotes', false, 190, AT_UNITS)).toBeGreaterThan(deskCardHeight('Sync', 'quotes', false, 190, AT_UNITS))
    expect(deskCardHeight(long + ' and more words still', 'quotes', false, 190, AT_UNITS)).toBe(deskCardHeight(long, 'quotes', false, 190, AT_UNITS))
    expect(deskCardHeight(long, 'quotes', true, 190, AT_UNITS) - deskCardHeight(long, 'quotes', false, 190, AT_UNITS)).toBe(10)
    expect(Number.isFinite(deskCardHeight('Überprüfung — 日本語の名前', 'quotes', true, 190, AT_UNITS))).toBe(true)
    expect(deskCardHeight('', '', false, 0, AT_UNITS)).toBe(84)
  })
  it('sizes a name for the least size it is drawn at where the landing draws 23 units smaller (1440 Atlas Payments)', () => {
    const at = (scale: number) => deskCardHeight('Fix ledger docs', 'quotes', false, 190, deskType(1050, scale))
    // At 0.7 px a unit 23 units is 16.1 px and 15.5 is 10.9: name and foot keep their units; at 0.416 (1440 Atlas Payments) 11 px is 26.4 units.
    expect(at(0.7)).toBe(deskCardHeight('Fix ledger docs', 'quotes', false, 190, AT_UNITS))
    expect(at(0.416)).toBeGreaterThan(at(0.7))
    expect(at(0.3)).toBeGreaterThan(at(0.416))
    // A wider map draws names and feet at 12 px at least.
    expect(deskCardHeight('Fix ledger docs', 'quotes', false, 190, deskType(1530, 0.416))).toBeGreaterThan(at(0.416))
    expect(deskType(1199, 1).namePx).toBe(11)
    expect(deskType(1200, 1).namePx).toBe(12)
    expect(Number.isFinite(deskCardHeight('Fix ledger docs', 'quotes', true, 190, deskType(1050, 1e-6)))).toBe(true)
  })
})
