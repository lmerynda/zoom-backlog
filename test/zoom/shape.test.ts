// A product laid out to the map's shape: on a phone or at 200% its columns stack in rows top-down, as few across as
// keep their names readable when the product is fitted by width; a wide desktop keeps its landscape rows.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../../src/core/types.ts'
import { buildBacklog, columnSize, productColumns, productHeader } from '../../src/model.ts'
import { cardSize, CARD_H, CARD_NAME_PX, CARD_NAME_UNITS, CARD_W, COLUMN_GAP, COLUMN_NAME_PX, COLUMN_NAME_UNITS, gridPlace, headerShare, layoutJobs, openScale, placeWorld, PRODUCT_FILL, PRODUCT_PAD, READ_BAND_PX, readBand, readShape, ROW_H, stackColumns, LANED_BAND, epicCard, PAD, stackedSize, stackSize, STACK_GAP, type LocalLayout, besideHeight, boldLines, FOLDED_ONE, rowCardHeight } from '../../src/zoom/layout.ts'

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
    expect(productColumns([3, 3, 4].map(n => Array<number>(n).fill(ROW_H)), [ROW_H], { width: 390, across: 2 }).cells).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]])
    expect(productColumns([3, 3, 4].map(n => Array<number>(n).fill(ROW_H)), [ROW_H], null).cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]])
  })
})

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const state = (items: Item[]): ProductState => ({ product: { id: 'p', name: 'Pröduct', vision: 'v', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes: [] })
const ITEMS = [
  ...['a', 'b', 'c'].map((id, k) => item(id, { rank: k })), ...['d', 'e', 'f'].map((id, k) => item(id, { horizon: 'month', rank: k })),
  ...['g', 'h', 'i', 'j'].map((id, k) => item(id, { horizon: 'later', rank: k })), item('k', { status: 'done' }),
]

/** Lays a backlog out as the worker would (fixed cells only: gridPlace), to read where its cards go. */
function lay(read: Parameters<typeof buildBacklog>[3]) {
  const st = state(ITEMS), bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read, 'open')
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

describe('an epic in a product read by width (council round nine K3)', () => {
  const EPIC = [item('e', { kind: 'epic', rank: 0 }), ...['x', 'y', 'z'].map((id, k) => item(id, { parentId: 'e', rank: k + 1 })), item('w', { rank: 9 })]
  const build = (read: Parameters<typeof buildBacklog>[3]) => { const st = state(EPIC); return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read, 'open') }
  it('lays its items in lanes of base cards: one on a 320 phone, two on a 390 phone and at 200%, three from 510 px', () => {
    for (const [width, across] of [[0, 1], [320, 1], [339, 1], [340, 2], [390, 2], [464, 2], [509, 2], [510, 3], [2000, 3]]) {
      const bl = build({ width, across: 2 }), e = bl.tree.byId.get('i:e')!, n = bl.tree.nodes[e], rows = Math.ceil(3 / across)
      expect(n.size).toEqual(epicCard(3, { width, across: 2 }).size)
      expect(n.lanes).toBe(across)
      // Its items' rows and gaps down, at the card's inner width as many items and gaps across as it takes.
      expect(n.size![1]).toBeCloseTo(LANED_BAND + 1.5 * PAD * CARD_W + (CARD_W * (1 - 2 * PAD) * (rows * CARD_H + (rows + 1) * STACK_GAP)) / (across * 240 + (across + 1) * STACK_GAP), 6)
      // Its band LANED_BAND units: its name over its count.
      expect(headerShare(bl.tree, e) * n.size![1]).toBeCloseTo(LANED_BAND, 6)
      // Its column is as tall as its cards: the epic and the item beside it (as tall as its open face: besideHeight),
      // STACK_GAP apart, under the band.
      const week = bl.tree.byId.get('h:p:week')!, w = bl.tree.nodes[bl.tree.byId.get('i:w')!]
      expect(w.size![1]).toBeLessThanOrEqual(ROW_H)
      expect(bl.tree.nodes[week].size![1]).toBeCloseTo(80 + 2 * 14 + n.size![1] + 22 + w.size![1], 6)
    }
  })
  it('more across where the map has room for them (a tablet held upright), never more than it has items or two', () => {
    expect(epicCard(3, { width: 700, across: 2 }).size[1]).toBeLessThan(epicCard(3, { width: 390, across: 2 }).size[1])
    expect(epicCard(3, { width: 900, across: 2 })).toEqual(epicCard(3, { width: 540, across: 2 }))
    // An epic of one item is never taller than one of two (Neon round ten: 202.8 units to 128.5); an empty one a row's room.
    // At 320 (one lane) a second item is a second row.
    expect(epicCard(1, { width: 320, across: 2 }).size[1]).toBeLessThan(epicCard(2, { width: 320, across: 2 }).size[1])
    for (const width of [390, 464, 2000]) {
      expect(epicCard(1, { width, across: 2 })).toEqual(epicCard(2, { width, across: 2 }))
      expect(epicCard(0, { width, across: 2 })).toEqual(epicCard(1, { width, across: 2 }))
    }
    // At a product's landing an epic costs its band and its items' rows: 1 item at 390 134 units (202.8 before), 2 items
    // 134 (128.5), 5 items 271 (267); at 320 one lane, 2 items 337.
    expect(epicCard(1, { width: 390, across: 2 }).size[1]).toBeLessThan(140)
    expect(epicCard(5, { width: 390, across: 2 }).size[1]).toBeLessThan(275)
    expect(epicCard(2, { width: 320, across: 2 }).size[1]).toBeLessThan(340)
    expect(stackedSize(1, [], 80)).toEqual(stackSize(1, 1, 80))
    expect(stackedSize(2, [ROW_H, 300, ROW_H], 80)[1]).toBe(80 + 28 + 300 + 22 + ROW_H)
  })
  it('its items fill its lanes, as wide as its inner width allows, a lone one as large as one of two', () => {
    const place = (bl: ReturnType<typeof build>) => {
      const local = new Map<number, LocalLayout>()
      for (const j of layoutJobs(bl.tree, { cols: 1, gap: 28, byWidth: true })) {
        expect(j.cells).toBeDefined()
        const g = gridPlace(j.cells!, j.sizes, j.gap)
        local.set(j.id, { id: j.id, w: g.w, h: g.h, children: j.children, pos: g.pos, size: j.sizes.flat(), gap: j.gap, routes: [] })
      }
      return placeWorld(bl.tree, local)
    }
    for (const width of [320, 390]) {
      const bl = build({ width, across: 2 }), world = place(bl), e = bl.tree.byId.get('i:e')!, lanes = bl.tree.nodes[e].lanes!
      const inner = world.rect[e * 4 + 2] * (1 - 2 * PAD)
      for (const id of ['i:x', 'i:y', 'i:z']) {
        const i = bl.tree.byId.get(id)!
        expect(world.rect[i * 4 + 2] / world.rect[i * 4 + 3]).toBeCloseTo(CARD_W / CARD_H, 6)
        expect(world.rect[i * 4 + 2]).toBeCloseTo((inner * CARD_W) / (lanes * CARD_W + (lanes + 1) * STACK_GAP), 6)
        // Inside the epic's card, under its band.
        expect(world.rect[i * 4]).toBeGreaterThan(world.rect[e * 4])
        expect(world.rect[i * 4 + 1] + world.rect[i * 4 + 3]).toBeLessThan(world.rect[e * 4 + 1] + world.rect[e * 4 + 3])
      }
    }
    // One item at 390: as wide as each of two, centred across the epic.
    const one = (() => { const st = state([item('e', { kind: 'epic', rank: 0 }), item('x', { parentId: 'e', rank: 1 })]); return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, 'open') })()
    const w1 = place(one), e1 = one.tree.byId.get('i:e')!, x1 = one.tree.byId.get('i:x')!, two = build({ width: 390, across: 2 }), w2 = place(two)
    expect(w1.rect[x1 * 4 + 2]).toBeCloseTo(w2.rect[two.tree.byId.get('i:x')! * 4 + 2], 6)
    expect(w1.rect[x1 * 4] + w1.rect[x1 * 4 + 2] / 2).toBeCloseTo(w1.rect[e1 * 4] + w1.rect[e1 * 4 + 2] / 2, 6)
  })
  it('a desktop\'s epic, and one in a column too full to stack, keep the row card', () => {
    // A desktop's epic is a row card like the item beside it, never in lanes (its rows as tall as the product's card leaves
    // room for: model.ts productColumns).
    const desk = build(null), de = desk.tree.byId.get('i:e')!
    expect(desk.tree.nodes[de].lanes).toBeUndefined()
    expect(cardSize(desk.tree, de)).toEqual(cardSize(desk.tree, desk.tree.byId.get('i:w')!))
    const many = [item('e', { kind: 'epic', rank: 0 }), item('x', { parentId: 'e', rank: 1 }), ...Array.from({ length: 15 }, (_, k) => item(`l${k}`, { rank: k + 2 }))]
    const st = state(many), bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, 'open')
    expect(bl.tree.nodes[bl.tree.byId.get('i:e')!].size).toBeUndefined()
  })
})

describe('an epic folded at a product\'s and a column\'s landings, open at its own (council round eleven F1)', () => {
  const EPIC = [item('e', { kind: 'epic', rank: 0 }), ...['x', 'y', 'z'].map((id, k) => item(id, { parentId: 'e', rank: k + 1 })), item('w', { rank: 9, summary: 'One short line.' })]
  const build = (epics: 'open' | 'folded', title = 'Sync you can trust') => {
    const st = state(EPIC.map(i => (i.id === 'e' ? { ...i, title } : i)))
    return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, epics)
  }
  it('folded, an epic is as tall as its name, bar and count: taller for a name of more lines, never in lanes', () => {
    // A name is measured in the face's glyphs (round twelve F4) at 23 units: "Reconciliation by noon" (narrow letters) takes
    // fewer lines than "Merge momentum workflows" (wide m's and w's) of about as many letters; 60 m's take the most, four.
    const h = (title: string) => { const bl = build('folded', title), e = bl.tree.nodes[bl.tree.byId.get('i:e')!]; expect(e.lanes).toBeUndefined(); expect(e.header * e.size![1]).toBeCloseTo(0.16 * CARD_H, 6); return e.size![1] }
    expect(h('')).toBeLessThan(h('Reconciliation by noon'))
    expect(h('Reconciliation by noon')).toBeLessThan(h('Merge momentum workflows'))
    expect(h('Ünïcödé ëpic')).toBe(h(''))
    expect(h('m '.repeat(60))).toBe(h('m '.repeat(200)))
    expect(h('m '.repeat(60))).toBeGreaterThan(h('Sync you can trust'))
    // Open, the same epic of three items in two lanes is half as tall again or more.
    const open = build('open'), folded = build('folded'), e = (b: ReturnType<typeof build>) => b.tree.nodes[b.tree.byId.get('i:e')!]
    expect(e(open).size![1]).toBeGreaterThan(1.5 * e(folded).size![1])
    expect(e(open).lanes).toBe(2)
  })
  it('folded, an epic with no items here yet folds as one with items does; open, it keeps a row card (council round thirteen F4)', () => {
    const st = state([item('e', { kind: 'epic', rank: 0, title: 'Share a note by link' }), item('d', { kind: 'epic', rank: 1, title: 'Share a note by link' }), item('x', { parentId: 'd', rank: 2 })])
    const at = (epics: 'open' | 'folded', id: string) => buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, epics).tree.nodes.find(n => n.id === id)!
    expect(at('folded', 'i:e').size).toEqual(at('folded', 'i:d').size)
    expect(at('open', 'i:e').size).toBeUndefined()
    // A desktop lays it out as a row card either way: as tall as the epic beside it, never in lanes.
    const desk = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', null, 'folded').tree, de = desk.byId.get('i:e')!
    expect(desk.nodes[de].lanes).toBeUndefined()
    expect(cardSize(desk, de)).toEqual(cardSize(desk, desk.byId.get('i:d')!))
  })
  it('folded, an item or Done\'s card is as tall as its closed face at the product\'s landing: its name at 23 units over a 12 px foot (council round thirteen F2)', () => {
    const scale = 0.6, long = 'Stop the white flash of the dark theme at launch', four = rowCardHeight(long, 1, false, scale)
    // Each line of name 23 units and a fifth ("Stop the white flash of the dark" takes three, the whole name four); a foot at
    // 12 px on screen (20 units at 0.6 px a unit); an epic's bar 8 more.
    expect(four - rowCardHeight('Stop the white flash of the dark', 1, false, scale)).toBeCloseTo(23 * 1.2, 6)
    expect(rowCardHeight(long, 1, true, scale) - four).toBe(8)
    // A tally that says where else its epic is ("0 of 3 done ·" over "in This week") keeps a second foot line.
    expect(rowCardHeight(long, 2, true, scale) - rowCardHeight(long, 1, true, scale)).toBeCloseTo(20 * 1.2, 6)
    expect(four - rowCardHeight(long, 0, false, scale)).toBeGreaterThanOrEqual(20 * 1.2)
    // Never shorter than before: a short name keeps a row card's ROW_H, a folded epic its foldedHeight.
    expect(rowCardHeight('Fix ledger docs', 1, false, scale)).toBe(ROW_H)
    expect(rowCardHeight('Sync', 1, true, 2)).toBe(FOLDED_ONE)
    // A larger scale (a 320 phone's one across) sizes for 16 px names and the face's own 15.5-unit foot; no scale stays finite.
    expect(rowCardHeight(long, 1, false, 2)).toBeLessThan(four)
    expect(Number.isFinite(rowCardHeight('', 2, true, 0))).toBe(true)
    expect(boldLines('', 23, 100)).toBe(1)
    expect(boldLines('Ünïcödé '.repeat(9), 23, 100)).toBeGreaterThan(1)
    expect(boldLines('x'.repeat(40), 23, 100)).toBe(1)
    // A word longer than the line breaks after its hyphens, as the face wraps it; one that fits stays whole; a lone or
    // trailing hyphen makes no empty piece.
    const hy = 'Internationalization-and-localization-pipeline rework'
    expect(boldLines(hy, 23, 200)).toBeGreaterThanOrEqual(3)
    expect(boldLines(hy, 23, 200)).toBeGreaterThan(boldLines(hy.replace(/-/g, ''), 23, 200))
    expect(boldLines('well-known name', 23, 400)).toBe(1)
    expect(boldLines('-', 23, 1)).toBe(1)
    expect(boldLines('a-', 23, 1)).toBe(1)
    const st = state([item('a', { title: 'Fix ledger docs', evidence: [{ sourceId: 's', from: 1, to: 1, quote: 'q' }] }), item('d', { status: 'done', title: 'Stop the white flash of the dark theme at launch' })])
    const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, 'folded'), at = (id: string) => bl.tree.nodes[bl.tree.byId.get(id)!]
    expect(at('i:a').size![1]).toBeLessThan(at('i:d').size![1])
    expect(at('i:d').size![1]).toBeGreaterThan(ROW_H)
    expect(at('i:a').header * at('i:a').size![1]).toBeCloseTo(0.16 * CARD_H, 6)
  })
  it('open, an item beside the epic is as tall as its open face needs, never taller than a row card', () => {
    const open = build('open'), folded = build('folded'), w = (b: ReturnType<typeof build>) => b.tree.nodes[b.tree.byId.get('i:w')!]
    expect(w(folded).size![1]).toBe(ROW_H)
    const h = w(open).size![1]
    expect(h).toBeLessThan(ROW_H * 0.8)
    expect(w(open).header * h).toBeCloseTo(0.16 * CARD_H, 6)
    const read = { width: 390, across: 2 }
    expect(besideHeight('A name', '', 0, 0, read)).toBeLessThan(besideHeight('A name', 'A summary long enough to wrap onto a second line and a third line of the face, and then more of it', 2, 1, read))
    expect(besideHeight('x'.repeat(400), 'y'.repeat(4000), 9, 9, read)).toBe(ROW_H)
    expect(besideHeight('', '', 0, 0, { width: 0, across: 2 })).toBe(ROW_H)
  })
})
