// A product laid out to the map's shape: on a phone or at 200% its columns stack in rows top-down, as few across as
// keep their names readable when the product is fitted by width; a wide desktop keeps its landscape rows.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../../src/core/types.ts'
import { buildBacklog, columnSize, productColumns, productHeader } from '../../src/model.ts'
import { CARD_NAME_PX, CARD_NAME_UNITS, CARD_W, COLUMN_GAP, COLUMN_NAME_PX, COLUMN_NAME_UNITS, gridPlace, headerShare, layoutJobs, openScale, placeWorld, PRODUCT_FILL, PRODUCT_PAD, READ_BAND_PX, readBand, readShape, stackColumns, type LocalLayout } from '../../src/zoom/layout.ts'

/** The scale a product's columns draw at when it is fitted to `width` px of map (main.ts landing, by width). */
const scaleAt = (sizes: [number, number][], cells: [number, number][], width: number) => (width * PRODUCT_FILL * (1 - 2 * PRODUCT_PAD)) / (gridPlace(cells, sizes, COLUMN_GAP).w - COLUMN_GAP)
const readable = (s: number) => s * COLUMN_NAME_UNITS >= COLUMN_NAME_PX - 1e-9 && s * CARD_NAME_UNITS >= CARD_NAME_PX - 1e-9
const across = (cells: [number, number][]) => Math.max(...cells.map(c => c[0])) + 1

// Harbor: This week 3, This month 3, Later 4, Done 1. The program's teams: eleven columns.
const HARBOR = [...[3, 3, 4].map(columnSize), columnSize(1)]
const PROGRAM = [5, 3, 1, 1, 1, 1, 1, 1, 1, 4, 3].map(columnSize)

describe('the map\'s shape', () => {
  it('a wide landscape desktop keeps the landscape rows; a phone, 200% and a narrow window read products by width', () => {
    expect(readShape(1440, 836, 1050)).toBeNull()
    expect(readShape(1920, 1016, 1500)).toBeNull()
    expect(readShape(390, 700, 390)).toEqual({ width: 390, across: 2 })
    expect(readShape(320, 450, 320)).toEqual({ width: 320, across: 2 })
    expect(readShape(720, 330, 720)).toEqual({ width: 720, across: Infinity })
    // Just under the desktop's width, and a portrait tablet however wide.
    expect(readShape(1100, 700, 999)).toEqual({ width: 999, across: Infinity })
    expect(readShape(1024, 1300, 1024)).toEqual({ width: 1024, across: 2 })
  })
  it('an empty or zero map reads nothing by width it cannot draw', () => {
    expect(readShape(0, 0, 0)).toEqual({ width: 0, across: 2 })
  })
})

describe('a product\'s columns stacked to the map', () => {
  it('two across on a 390 phone, one on a 320 phone, where two would put names under 14 px', () => {
    const at390 = stackColumns(HARBOR, 390, 2), at320 = stackColumns(HARBOR, 320, 2)
    expect(across(at390)).toBe(2)
    expect(readable(scaleAt(HARBOR, at390, 390))).toBe(true)
    expect(across(at320)).toBe(1)
    expect(readable(scaleAt(HARBOR, stackColumns(HARBOR, 320, 1), 320))).toBe(true)
    expect(readable(scaleAt(HARBOR, HARBOR.map((_, k) => [k % 2, Math.floor(k / 2)]), 320))).toBe(false)
  })
  it('rows run top-down in time order: This week and This month first, Done last', () => {
    expect(stackColumns(HARBOR, 390, 2)).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]])
    expect(stackColumns(PROGRAM, 390, 2).slice(0, 3)).toEqual([[0, 0], [1, 0], [0, 1]])
  })
  it('the program\'s eleven columns read on a phone and at 200%, as many across as stay readable', () => {
    for (const [w, most] of [[390, 2], [320, 2], [720, Infinity], [999, Infinity]] as const) {
      const cells = stackColumns(PROGRAM, w, most)
      expect(readable(scaleAt(PROGRAM, cells, w)), `${w}`).toBe(true)
      // One more across would not be readable (or there is none to add).
      const n = across(cells)
      if (n < Math.min(most, PROGRAM.length)) expect(readable(scaleAt(PROGRAM, PROGRAM.map((_, k) => [k % (n + 1), Math.floor(k / (n + 1))]), w)), `${w} +1`).toBe(false)
    }
    expect(across(stackColumns(PROGRAM, 720, Infinity))).toBeGreaterThanOrEqual(3)
  })
  it('a map too narrow for even one column readable still lays them one across', () => {
    expect(stackColumns(HARBOR, 100, 2)).toEqual(HARBOR.map((_, k) => [0, k]))
    expect(stackColumns([], 390, 2)).toEqual([])
  })
  it('productColumns stacks on a narrow map and wraps on a wide one', () => {
    expect(productColumns([3, 3, 4], 1, { width: 390, across: 2 }).cells).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]])
    expect(productColumns([3, 3, 4], 1, null).cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]])
  })
})

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const state = (items: Item[]): ProductState => ({ product: { id: 'p', name: 'Pröduct', vision: 'v' }, items, plans: { week: null, month: null }, sources: [], changes: [] })
const ITEMS = [
  ...['a', 'b', 'c'].map((id, k) => item(id, { rank: k })), ...['d', 'e', 'f'].map((id, k) => item(id, { horizon: 'month', rank: k })),
  ...['g', 'h', 'i', 'j'].map((id, k) => item(id, { horizon: 'later', rank: k })), item('k', { status: 'done' }),
]

/** Lays a backlog out as the worker would (fixed cells only: gridPlace), to read where its cards go. */
function lay(read: Parameters<typeof buildBacklog>[3]) {
  const st = state(ITEMS), bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read)
  const local = new Map<number, LocalLayout>()
  for (const j of layoutJobs(bl.tree, { cols: 1, gap: 28, byWidth: true })) {
    const g = gridPlace(j.cells!, j.sizes, j.gap)
    local.set(j.id, { id: j.id, w: g.w, h: g.h, children: j.children, pos: g.pos, size: j.sizes.flat(), gap: j.gap, routes: [] })
  }
  return { bl, world: placeWorld(bl.tree, local) }
}

describe('a product read by width', () => {
  it('is as tall as its stacked columns need, its band as tall in units as a landscape product\'s', () => {
    const { bl, world } = lay({ width: 390, across: 2 })
    const p = bl.tree.byId.get('p:p')!, n = bl.tree.nodes[p]
    expect(n.size![0]).toBe(CARD_W)
    expect(n.size![1]).toBeGreaterThan(CARD_W)
    // Its band as tall as a landscape product's, or as draws it READ_BAND_PX tall at the read width (a phone's).
    expect(headerShare(bl.tree, p) * n.size![1]).toBeCloseTo(readBand({ width: 390, across: 2 }, productHeader(2) * 150), 6)
    expect((headerShare(bl.tree, p) * n.size![1] * 390 * PRODUCT_FILL) / CARD_W).toBeGreaterThanOrEqual(READ_BAND_PX - 1e-9)
    expect(readBand({ width: 1000, across: 2 }, 15)).toBe(15)
    // Its columns fill its width (less its inset), so fitted by width they draw at the scale stackColumns read them at.
    const cols = bl.tree.children[p].map(c => [world.rect[c * 4], world.rect[c * 4 + 2]])
    const left = Math.min(...cols.map(c => c[0])), right = Math.max(...cols.map(c => c[0] + c[1]))
    expect((right - left) / world.rect[p * 4 + 2]).toBeGreaterThan(0.9)
    // Fitted by width to 390 px, the columns' names and their cards' names read at their floors or more.
    const s = (390 * PRODUCT_FILL * openScale(world, p)) / world.rect[p * 4 + 2]
    expect(readable(s)).toBe(true)
  })
  it('a column of a product read by width is still a stacked column; the product is not', () => {
    const { bl } = lay({ width: 390, across: 2 })
    const p = bl.tree.byId.get('p:p')!, week = bl.tree.byId.get('h:p:week')!
    const jobs = layoutJobs(bl.tree, { cols: 1, gap: 28, byWidth: true })
    expect(jobs.find(j => j.id === p)!.gap).toBe(COLUMN_GAP)
    expect(jobs.find(j => j.id === week)!.cells).toEqual([[0, 0], [0, 1], [0, 2]])
  })
  it('a wide map\'s product keeps the base card and no size of its own', () => {
    const { bl } = lay(null)
    const p = bl.tree.byId.get('p:p')!
    expect(bl.tree.nodes[p].size).toBeUndefined()
    expect(bl.tree.nodes[p].header).toBe(productHeader(1))
  })
})
