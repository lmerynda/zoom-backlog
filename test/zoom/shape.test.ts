// A product laid out to the map's shape: on a phone or at 200% its columns stack in rows top-down, as few across as
// keep their names readable when the product is fitted by width; a wide desktop keeps its landscape rows.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../../src/core/types.ts'
import { TYPE } from '../../src/fonts.ts'
import { buildBacklog, PORTFOLIO_HEADER } from '../../src/model.ts'
import { cardSize, CARD_H, CARD_NAME_PX, CARD_NAME_UNITS, CARD_W, COLUMN_GAP, COLUMN_NAME_PX, COLUMN_NAME_UNITS, gridPlace, headerShare, layoutJobs, openScale, placeWorld, PRODUCT_FILL, PRODUCT_PAD, READ_BAND_PX, readShape, ROW_H, LANED_BAND, epicCard, PAD, stackedSize, stackSize, STACK_GAP, type LocalLayout, besideHeight, boldLines, BREAK_LETTERS, FOLDED_ONE, hyphenParts, rowCardHeight, ELSEWHERE, elsewhereCols, elsewhereHeight, placeCells, PLACE_NAME_PX } from '../../src/zoom/layout.ts'

/** The scale a product's columns draw at when it is fitted to `width` px of map (main.ts landing, by width). */
const scaleAt = (sizes: [number, number][], cells: [number, number][], width: number) => (width * PRODUCT_FILL * (1 - 2 * PRODUCT_PAD)) / (gridPlace(cells, sizes, COLUMN_GAP).w - COLUMN_GAP)
const readable = (s: number) => s * COLUMN_NAME_UNITS >= COLUMN_NAME_PX - 1e-9 && s * CARD_NAME_UNITS >= CARD_NAME_PX - 1e-9
const across = (cells: [number, number][]) => Math.max(...cells.map(c => c[0])) + 1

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
  const st = state(ITEMS), bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read, null, 'open', !!read, { has: () => true })
  const local = new Map<number, LocalLayout>()
  for (const j of layoutJobs(bl.tree, { cols: 1, gap: 28, byWidth: true })) {
    const g = gridPlace(j.cells!, j.sizes, j.gap)
    local.set(j.id, { id: j.id, w: g.w, h: g.h, children: j.children, pos: g.pos, size: j.sizes.flat(), gap: j.gap, routes: [] })
  }
  return { bl, world: placeWorld(bl.tree, local) }
}

describe('a product read by width', () => {
  it('keeps its timeline in one row in time order, its shelf under it, and lands on a leading window that reads', () => {
    const { bl, world } = lay({ width: 390, across: 2 })
    const p = bl.tree.byId.get('p:p')!, n = bl.tree.nodes[p], r = (c: number) => [0, 1, 2, 3].map(k => world.rect[c * 4 + k])
    expect(n.size![0]).toBe(CARD_W)
    expect(n.timeline).toBe('row')
    const kids = bl.tree.children[p], ids = kids.map(c => bl.tree.nodes[c].id)
    expect(ids).toEqual(['h:p:week', 'h:p:month', 'h:p:later', 'd:p'])
    expect(kids.map(c => bl.tree.nodes[c].cell)).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]])
    // Left to right in time: This week, then This month beside it, on one line.
    expect(r(kids[1])[0]).toBeGreaterThan(r(kids[0])[0] + r(kids[0])[2])
    expect(r(kids[1])[1]).toBe(r(kids[0])[1])
    // Landed on its first two columns across PRODUCT_FILL of 390 px (main.ts leadWidth), their names and their cards'
    // names read at their floors or more, and the product's band at READ_BAND_PX or more.
    const gap = r(kids[1])[0] - r(kids[0])[0] - r(kids[0])[2], end = r(kids[1])[0] + r(kids[1])[2] + gap - r(p)[0], z = (390 * PRODUCT_FILL) / end
    expect(readable(Math.min(...kids.slice(0, 2).map(c => (r(c)[2] * z) / bl.tree.nodes[c].size![0])))).toBe(true)
    expect(headerShare(bl.tree, p) * r(p)[3] * z).toBeGreaterThanOrEqual(READ_BAND_PX * 0.95)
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
    expect(bl.tree.nodes[p].header).toBe(PORTFOLIO_HEADER)
  })
})

/** So many items of one-letter names. */
const named = (n: number) => Array.from({ length: n }, () => ({ title: 'x', foot: '' }))

describe('an epic in a product read by width (council round nine K3)', () => {
  const EPIC = [item('e', { kind: 'epic', rank: 0 }), ...['x', 'y', 'z'].map((id, k) => item(id, { parentId: 'e', rank: k + 1 })), item('w', { rank: 9 })]
  const build = (read: Parameters<typeof buildBacklog>[3]) => { const st = state(EPIC); return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read, null, 'open', !!read, { has: () => true }) }
  it('lays its items in lanes of base cards: one on a 320 phone, two on a 390 phone and at 200%, three from 510 px', () => {
    for (const [width, across] of [[0, 1], [320, 1], [339, 1], [340, 2], [390, 2], [464, 2], [509, 2], [510, 3], [2000, 3]]) {
      const bl = build({ width, across: 2 }), e = bl.tree.byId.get('i:p:e')!, n = bl.tree.nodes[e], rows = Math.ceil(3 / across)
      expect(n.size).toEqual(epicCard(named(3), { width, across: 2 }, []).size)
      expect(n.lanes).toBe(across)
      // Its items' rows and gaps down, at the card's inner width as many items and gaps across as it takes.
      expect(n.size![1]).toBeCloseTo(LANED_BAND + 1.5 * PAD * CARD_W + (CARD_W * (1 - 2 * PAD) * (rows * CARD_H + (rows + 1) * STACK_GAP)) / (across * 240 + (across + 1) * STACK_GAP), 6)
      // Its band LANED_BAND units: its name over its count.
      expect(headerShare(bl.tree, e) * n.size![1]).toBeCloseTo(LANED_BAND, 6)
      // Its column is as tall as its cards: the epic and the item beside it (as tall as its open face: besideHeight),
      // STACK_GAP apart, under the band.
      const week = bl.tree.byId.get('h:p:week')!, w = bl.tree.nodes[bl.tree.byId.get('i:p:w')!]
      expect(w.size![1]).toBeLessThanOrEqual(ROW_H)
      expect(bl.tree.nodes[week].size![1]).toBeCloseTo(80 + 2 * 14 + n.size![1] + 22 + w.size![1], 6)
    }
  })
  it('names each at 16 px or more on a 390, a 375 and a 360 phone: whole words, in no more room than its card has', () => {
    const names = ['Prefix matching in search', 'Recent notes on the empty search screen', 'Highlight the hit inside the note', 'Internationalisierungsunterstützung', 'Persist the unsent edit queue to disk', 'Überprüfung der Größenänderung für Straßenschilder', '同期の競合を端末ごとに解決して利用者に知らせる', 'A', '']
    // Alone and each beside the longest, so that neither one's room is the other's by chance.
    const sets = [...names.map(n => [n]), ...names.map(n => [n, names[1]]), names]
    for (const width of [390, 375, 360]) for (const set of sets) {
      const st = state([item('e', { kind: 'epic', rank: 0 }), ...set.map((title, k) => item(`k${k}`, { title, parentId: 'e', rank: k + 1, evidence: [{ sourceId: 's', from: 1, to: 1, quote: 'q' }] }))])
      const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width, across: 2 }, null, 'open', true, { has: () => true })
      const lanes = bl.tree.nodes[bl.tree.byId.get('i:p:e')!].lanes!
      // CSS px a unit of an item draws at at the epic's landing, and its name's units at 16 px (never under a card's 23 x 0.72).
      const k = (width * PRODUCT_FILL * (1 - 2 * PAD)) / (lanes * CARD_W + (lanes + 1) * STACK_GAP), size = Math.max(16 / k, 23 * 0.72), room = CARD_W - 32 - size * 1.45
      set.forEach((title, n) => {
        const h = bl.tree.nodes[bl.tree.byId.get(`i:p:k${n}`)!].size?.[1] ?? CARD_H
        expect(14 + boldLines(title, size, room) * size * 1.2 + 4 + 15.5 * 1.2 + 8, `${width} "${title}" in ${set.length}`).toBeLessThanOrEqual(h)
      })
    }
    // Beside another one a name takes four lines at most: longer ones are one under another, and shorter ones two across, as tall as they need.
    const lanesOf = (titles: string[], width: number) => epicCard(titles.map(title => ({ title, foot: '2 quotes' })), { width, across: 2 }, []).lanes
    for (const width of [390, 375, 360]) {
      expect(lanesOf(['Roll out refund flow', 'Pilot tokens'], width)).toBe(2)
      expect(lanesOf([names[4], 'Pilot tokens'], width)).toBe(2)
      expect(lanesOf([`${names[1]} before anything is typed`, 'Pilot tokens'], width)).toBe(1)
    }
    // Five lines on a 360 phone, four on a 390 one.
    expect([390, 360].map(width => lanesOf([names[1], 'Pilot tokens'], width))).toEqual([2, 1])
  })
  it('more across where the map has room for them (a tablet held upright), never more than it has items or two', () => {
    expect(epicCard(named(3), { width: 700, across: 2 }, []).size[1]).toBeLessThan(epicCard(named(3), { width: 390, across: 2 }, []).size[1])
    expect(epicCard(named(3), { width: 900, across: 2 }, [])).toEqual(epicCard(named(3), { width: 540, across: 2 }, []))
    // An epic of one item is never taller than one of two (Neon round ten: 202.8 units to 128.5); an empty one a row's room.
    // At 320 (one lane) a second item is a second row.
    expect(epicCard(named(1), { width: 320, across: 2 }, []).size[1]).toBeLessThan(epicCard(named(2), { width: 320, across: 2 }, []).size[1])
    for (const width of [390, 464, 2000]) {
      expect(epicCard(named(1), { width, across: 2 }, [])).toEqual(epicCard(named(2), { width, across: 2 }, []))
      expect(epicCard([], { width, across: 2 }, [])).toEqual(epicCard(named(1), { width, across: 2 }, []))
    }
    // At a product's landing an epic costs its band and its items' rows: 1 item at 390 134 units (202.8 before), 2 items
    // 134 (128.5), 5 items 271 (267); at 320 one lane, 2 items 337.
    expect(epicCard(named(1), { width: 390, across: 2 }, []).size[1]).toBeLessThan(140)
    expect(epicCard(named(5), { width: 390, across: 2 }, []).size[1]).toBeLessThan(275)
    expect(epicCard(named(2), { width: 320, across: 2 }, []).size[1]).toBeLessThan(340)
    expect(stackedSize(1, [], 80, CARD_W)).toEqual(stackSize(1, 1, 80))
    expect(stackedSize(2, [ROW_H, 300, ROW_H], 80, CARD_W)[1]).toBe(80 + 28 + 300 + 22 + ROW_H)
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
      const bl = build({ width, across: 2 }), world = place(bl), e = bl.tree.byId.get('i:p:e')!, lanes = bl.tree.nodes[e].lanes!
      const inner = world.rect[e * 4 + 2] * (1 - 2 * PAD)
      for (const id of ['i:p:x', 'i:p:y', 'i:p:z']) {
        const i = bl.tree.byId.get(id)!
        expect(world.rect[i * 4 + 2] / world.rect[i * 4 + 3]).toBeCloseTo(CARD_W / CARD_H, 6)
        expect(world.rect[i * 4 + 2]).toBeCloseTo((inner * CARD_W) / (lanes * CARD_W + (lanes + 1) * STACK_GAP), 6)
        // Inside the epic's card, under its band.
        expect(world.rect[i * 4]).toBeGreaterThan(world.rect[e * 4])
        expect(world.rect[i * 4 + 1] + world.rect[i * 4 + 3]).toBeLessThan(world.rect[e * 4 + 1] + world.rect[e * 4 + 3])
      }
    }
    // One item at 390: as wide as each of two, centred across the epic.
    const one = (() => { const st = state([item('e', { kind: 'epic', rank: 0 }), item('x', { parentId: 'e', rank: 1 })]); return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, null, 'open', true, { has: () => true }) })()
    const w1 = place(one), e1 = one.tree.byId.get('i:p:e')!, x1 = one.tree.byId.get('i:p:x')!, two = build({ width: 390, across: 2 }), w2 = place(two)
    expect(w1.rect[x1 * 4 + 2]).toBeCloseTo(w2.rect[two.tree.byId.get('i:p:x')! * 4 + 2], 6)
    expect(w1.rect[x1 * 4] + w1.rect[x1 * 4 + 2] / 2).toBeCloseTo(w1.rect[e1 * 4] + w1.rect[e1 * 4 + 2] / 2, 6)
  })
  it('a desktop\'s epic, and one in a column too full to stack, keep the row card', () => {
    // A desktop's epic is a row card like the item beside it, never in lanes: as wide, as tall as its name, bar and foot.
    const desk = build(null), de = desk.tree.byId.get('i:p:e')!, dw = cardSize(desk.tree, desk.tree.byId.get('i:p:w')!)
    expect(desk.tree.nodes[de].lanes).toBeUndefined()
    expect(cardSize(desk.tree, de)[0]).toBe(dw[0])
    expect(cardSize(desk.tree, de)[1]).toBeGreaterThanOrEqual(dw[1])
    const many = [item('e', { kind: 'epic', rank: 0 }), item('x', { parentId: 'e', rank: 1 }), ...Array.from({ length: 15 }, (_, k) => item(`l${k}`, { rank: k + 2 }))]
    const st = state(many), bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, null, 'open', true, { has: () => true })
    expect(bl.tree.nodes[bl.tree.byId.get('i:p:e')!].size).toBeUndefined()
  })
})

describe('an open epic keeps the room for its items in other horizons (Astra 6.3 review 6: 390 Later over "Build currency conversion")', () => {
  const SPREAD = [
    item('e', { kind: 'epic', rank: 0 }), ...['x', 'y', 'z'].map((id, k) => item(id, { parentId: 'e', rank: k + 1 })),
    item('m1', { parentId: 'e', horizon: 'month', rank: 5, title: 'Roll out refund flow' }), item('m2', { parentId: 'e', horizon: 'month', rank: 6, title: 'Build currency conversion' }),
    item('l', { horizon: 'later', rank: 9, title: 'Tidy refund flow dashboards' }),
  ]
  const build = (items: Item[], read: Parameters<typeof buildBacklog>[3]) => { const st = state(items); return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read, null, 'open', true, { has: () => true }) }
  /** Places a backlog as the worker does for fixed cells (placeCells: a product's row timeline stacked by skylinePlace). */
  const place = (bl: ReturnType<typeof build>) => {
    const local = new Map<number, LocalLayout>()
    for (const j of layoutJobs(bl.tree, { cols: 1, gap: 28, byWidth: true })) {
      const g = placeCells(j.cells!, j.sizes, j.gap, j.timeline)
      local.set(j.id, { id: j.id, w: g.w, h: g.h, children: j.children, pos: g.pos, size: j.sizes.flat(), gap: j.gap, routes: [] })
    }
    return placeWorld(bl.tree, local)
  }
  const rectOf = (bl: ReturnType<typeof build>, w: ReturnType<typeof place>, id: string) => { const i = bl.tree.byId.get(id)!; return [...w.rect.subarray(i * 4, i * 4 + 4)] }
  it('its card holds the whole list under its items at its landing, and the next horizon stacks under that card', () => {
    for (const width of [320, 390, 720]) {
      const bl = build(SPREAD, { width, across: 2 }), w = place(bl), e = rectOf(bl, w, 'i:p:e'), px = width * PRODUCT_FILL, s = px / e[2]
      const kids = ['i:p:x', 'i:p:y', 'i:p:z'].map(id => rectOf(bl, w, id)), under = Math.max(...kids.map(r => r[1] + r[3]))
      // drawElsewhere's area: from ELSEWHERE.pad under the items to ELSEWHERE.pad over the card's foot.
      const room = (e[1] + e[3] - under) * s - 2 * ELSEWHERE.pad
      // Its rows are named as large as the epic's own items are: 18.5 px at 320, 18 at 390, 20 at 200%.
      const list = elsewhereHeight([['Roll out refund flow', 'Build currency conversion']], Math.min(TYPE.name, Math.max(PLACE_NAME_PX, (23 * kids[0][2] * s) / CARD_W)), px)
      expect(room).toBeGreaterThanOrEqual(list)
      // No more than a little over it: the card leaves no tall empty stretch.
      expect(room - list).toBeLessThan(4)
      // Its items stay at the top of its body, under its band, not centred down the room kept for the list.
      expect(Math.min(...kids.map(r => r[1])) - e[1]).toBeCloseTo(headerShare(bl.tree, bl.tree.byId.get('i:p:e')!) * e[3] + 0.5 * PAD * e[2] + (STACK_GAP * kids[0][2]) / CARD_W, 6)
      const week = rectOf(bl, w, 'h:p:week'), later = rectOf(bl, w, 'h:p:later')
      expect(week[1] + week[3]).toBeGreaterThanOrEqual(e[1] + e[3])
      // Later lies under This week wherever the two share the map's width.
      const shared = later[0] < week[0] + week[2] && later[0] + later[2] > week[0]
      expect(!shared || later[1] >= week[1] + week[3]).toBe(true)
    }
  })
  it('an epic all in its own horizon keeps no room: its card is as it was', () => {
    const own = SPREAD.filter(i => !i.id.startsWith('m')), bl = build(own, { width: 390, across: 2 }), n = bl.tree.nodes[bl.tree.byId.get('i:p:e')!]
    expect(n.rest).toBe(0)
    expect(n.size).toEqual(epicCard(named(3), { width: 390, across: 2 }, []).size)
    expect(epicCard(named(3), { width: 390, across: 2 }, [['Roll out refund flow']]).size[1]).toBeGreaterThan(n.size![1])
  })
  it('the list grows with its horizons, its items and its names\' lines, and sits two across where the body has the room', () => {
    const one = elsewhereHeight([['A']], 16, 366), two = elsewhereHeight([['A', 'B']], 16, 366), groups = elsewhereHeight([['A'], ['B']], 16, 366)
    expect(two).toBeGreaterThan(one)
    expect(groups).toBeGreaterThan(two)
    expect(elsewhereHeight([['A', 'B']], 16, 700)).toBe(one)
    expect(elsewhereCols(366).cols).toBe(1)
    expect(elsewhereCols(700).cols).toBe(2)
    expect(elsewhereCols(0).cols).toBe(1)
    const long = 'Reconcile every ledger entry against the processor’s settlement files nightly, across all currencies and regions'
    expect(elsewhereHeight([[long]], 16, 366)).toBeGreaterThan(one)
    // A name is drawn on three lines at most.
    expect(elsewhereHeight([[`${long} ${long}`]], 16, 366)).toBe(elsewhereHeight([[long]], 16, 366))
    expect(elsewhereHeight([['Überprüfung der Währungsumrechnung für alle Märkte']], 16, 366)).toBeGreaterThan(one)
    expect(elsewhereHeight([], 16, 366)).toBe(0)
  })
})

describe('an epic folded at a product\'s and a column\'s landings, open at its own (council round eleven F1)', () => {
  const EPIC = [item('e', { kind: 'epic', rank: 0 }), ...['x', 'y', 'z'].map((id, k) => item(id, { parentId: 'e', rank: k + 1 })), item('w', { rank: 9, summary: 'One short line.' })]
  const build = (epics: 'open' | 'folded', title = 'Sync you can trust') => {
    const st = state(EPIC.map(i => (i.id === 'e' ? { ...i, title } : i)))
    return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, null, epics, true, { has: () => true })
  }
  it('folded, an epic is as tall as its name, bar and count: taller for a name of more lines, never in lanes', () => {
    // A name is measured in the face's glyphs (round twelve F4) at 23 units: "Reconciliation by noon" (narrow letters) takes
    // fewer lines than "Merge momentum workflows" (wide m's and w's) of about as many letters; 60 m's take the most, four.
    const h = (title: string) => { const bl = build('folded', title), e = bl.tree.nodes[bl.tree.byId.get('i:p:e')!]; expect(e.lanes).toBeUndefined(); expect(e.header * e.size![1]).toBeCloseTo(0.16 * CARD_H, 6); return e.size![1] }
    expect(h('')).toBeLessThan(h('Reconciliation by noon'))
    expect(h('Reconciliation by noon')).toBeLessThan(h('Merge momentum workflows'))
    expect(h('Ünïcödé ëpic')).toBe(h(''))
    expect(h('m '.repeat(60))).toBe(h('m '.repeat(200)))
    expect(h('m '.repeat(60))).toBeGreaterThan(h('Sync you can trust'))
    // Open, the same epic of three items in two lanes is half as tall again or more.
    const open = build('open'), folded = build('folded'), e = (b: ReturnType<typeof build>) => b.tree.nodes[b.tree.byId.get('i:p:e')!]
    expect(e(open).size![1]).toBeGreaterThan(1.5 * e(folded).size![1])
    expect(e(open).lanes).toBe(2)
  })
  it('folded, an epic with no items here yet folds as one with items does; open, it keeps a row card (council round thirteen F4)', () => {
    const st = state([item('e', { kind: 'epic', rank: 0, title: 'Share a note by link' }), item('d', { kind: 'epic', rank: 1, title: 'Share a note by link' }), item('x', { parentId: 'd', rank: 2 })])
    const at = (epics: 'open' | 'folded', id: string) => buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, null, epics, true, { has: () => true }).tree.nodes.find(n => n.id === id)!
    expect(at('folded', 'i:p:e').size).toEqual(at('folded', 'i:p:d').size)
    expect(at('open', 'i:p:e').size).toBeUndefined()
    // A desktop lays it out as a row card either way: as tall as the epic beside it, never in lanes.
    const desk = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', null, null, 'folded', false, { has: () => true }).tree, de = desk.byId.get('i:p:e')!
    expect(desk.nodes[de].lanes).toBeUndefined()
    expect(cardSize(desk, de)).toEqual(cardSize(desk, desk.byId.get('i:p:d')!))
  })
  it('folded, an item or Done\'s card is as tall as its closed face at the product\'s landing: its name at 23 units over a 12 px foot (council round thirteen F2)', () => {
    const scale = 0.6, long = 'Stop the white flash of the dark theme at launch', four = rowCardHeight(long, 1, false, scale, CARD_W)
    // Each line of name 23 units and a fifth ("Stop the white flash of the dark" takes three, the whole name four); a foot at
    // 12 px on screen (20 units at 0.6 px a unit); an epic's bar 8 more.
    expect(four - rowCardHeight('Stop the white flash of the dark', 1, false, scale, CARD_W)).toBeCloseTo(23 * 1.2, 6)
    expect(rowCardHeight(long, 1, true, scale, CARD_W) - four).toBe(8)
    // A tally that says where else its epic is ("0 of 3 done ·" over "in This week") keeps a second foot line.
    expect(rowCardHeight(long, 2, true, scale, CARD_W) - rowCardHeight(long, 1, true, scale, CARD_W)).toBeCloseTo(20 * 1.2, 6)
    expect(four - rowCardHeight(long, 0, false, scale, CARD_W)).toBeGreaterThanOrEqual(20 * 1.2)
    // Never shorter than before: a short name keeps a row card's ROW_H, a folded epic its foldedHeight.
    expect(rowCardHeight('Fix ledger docs', 1, false, scale, CARD_W)).toBe(ROW_H)
    expect(rowCardHeight('Sync', 1, true, 2, CARD_W)).toBe(FOLDED_ONE)
    // A larger scale (a 320 phone's one across) sizes for 16 px names and the face's own 15.5-unit foot; no scale stays finite.
    expect(rowCardHeight(long, 1, false, 2, CARD_W)).toBeLessThan(four)
    expect(Number.isFinite(rowCardHeight('', 2, true, 0, CARD_W))).toBe(true)
    expect(boldLines('', 23, 100)).toBe(1)
    expect(boldLines('Ünïcödé '.repeat(9), 23, 100)).toBeGreaterThan(1)
    // A run of letters longer than the line breaks where the line ends (hyphenParts); one of digits is cut, on one line.
    expect(boldLines('x'.repeat(40), 23, 100)).toBeGreaterThan(1)
    expect(boldLines('1'.repeat(40), 23, 100)).toBe(1)
    // A word longer than the line breaks after its hyphens first, as the face wraps it; one that fits stays whole; a lone
    // or trailing hyphen makes no empty piece.
    const hy = 'Internationalization-and-localization-pipeline rework'
    expect(boldLines(hy, 23, 200)).toBeGreaterThanOrEqual(3)
    expect(boldLines('well-known name', 23, 400)).toBe(1)
    expect(boldLines('-', 23, 1)).toBe(1)
    expect(boldLines('a-', 23, 1)).toBe(1)
    const st = state([item('a', { title: 'Fix ledger docs', evidence: [{ sourceId: 's', from: 1, to: 1, quote: 'q' }] }), item('d', { status: 'done', title: 'Stop the white flash of the dark theme at launch' })])
    const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', { width: 390, across: 2 }, null, 'folded', true, { has: () => true }), at = (id: string) => bl.tree.nodes[bl.tree.byId.get(id)!]
    expect(at('i:p:a').size![1]).toBeLessThan(at('i:p:d').size![1])
    expect(at('i:p:d').size![1]).toBeGreaterThan(ROW_H)
    expect(at('i:p:a').header * at('i:p:a').size![1]).toBeCloseTo(0.16 * CARD_H, 6)
  })
  it('open, an item beside the epic is as tall as its open face needs, never taller than a row card', () => {
    const open = build('open'), folded = build('folded'), w = (b: ReturnType<typeof build>) => b.tree.nodes[b.tree.byId.get('i:p:w')!]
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

describe('hyphenParts', () => {
  const room = (n: number) => (s: string) => [...s].length <= n
  it('breaks a word of letters wider than its line between two consonants, else where the line ends, three letters a piece at least', () => {
    expect(hyphenParts('Reconciliation', room(8))).toEqual(['Recon-', 'ciliat-', 'ion'])
    expect(hyphenParts('Interoperability', room(9))).toEqual(['Interope-', 'rability'])
    // No pair of consonants in the line's second half: it breaks where the line ends.
    expect(hyphenParts('Reconciliation', room(5))).toEqual(['Reco-', 'ncil-', 'iat-', 'ion'])
    expect(hyphenParts('Überprüfungen', room(7))).toEqual(['Überp-', 'rüfun-', 'gen'])
    // Its last piece keeps three letters: never "Reconciliati-" over "on".
    expect(hyphenParts('Reconciliation', room(13)).at(-1)!.length).toBeGreaterThanOrEqual(3)
  })
  it('leaves whole what it cannot break: short words, digits, a line under three letters and a hyphen, empty', () => {
    // A word under BREAK_LETTERS is never broken (Astra 6.3 review 3 flaw 12: "everyw-here", "dash-boards"); its name
    // steps down a size to hold it.
    expect(hyphenParts('everywhere', room(6))).toEqual(['everywhere'])
    expect(hyphenParts('dashboards', room(8))).toEqual(['dashboards'])
    expect(hyphenParts('a'.repeat(BREAK_LETTERS - 1), room(4))).toEqual(['a'.repeat(BREAK_LETTERS - 1)])
    expect(hyphenParts('a'.repeat(BREAK_LETTERS), room(4)).length).toBeGreaterThan(1)
    expect(hyphenParts('ledger', room(3))).toEqual(['ledger'])
    expect(hyphenParts('12345678', room(4))).toEqual(['12345678'])
    expect(hyphenParts('Reconciliation', room(3))).toEqual(['Reconciliation'])
    expect(hyphenParts('', room(0))).toEqual([''])
  })
})
