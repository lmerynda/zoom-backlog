// The tree the viewer draws: an item keeps its own horizon, an epic is drawn in every horizon with its open items.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { buildBacklog, citeText, columnLanes, footNotes, columnSize, productColumns, productHeader, quarterGoal, windowText, type NodeData } from '../src/model.ts'
import { CARD_H, cardSize, contentAspect, gridPlace, layoutJobs, PORTFOLIO_NAME_PX, portfolioGrid, PRODUCT_PAD, ROW_H, stackedSize, stackSize, stacked, wrapColumns } from '../src/zoom/layout.ts'
import { NAME_READ_PX } from '../src/zoom/logic.ts'

/** A desktop's portfolio grid, for the jobs of the containers inside it. */
const DESK = { cols: 3, gap: 56, byWidth: false }
/** Columns of row cards, `counts` of them each, as productColumns takes them (each card's height in units). */
const rowCards = (counts: number[]) => counts.map(n => Array<number>(n).fill(ROW_H))

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})

function state(items: Item[]): ProductState {
  return {
    product: { id: 'p', name: 'Pröduct', vision: 'v' },
    items,
    plans: { week: null, month: null },
    sources: [{ id: 's1', productId: 'p', kind: 'transcript', title: 'Planning call, 24 Nov', occurredOn: '2026-11-24', addedAt: '', lineCount: 30, groomed: true }],
    changes: [],
  }
}

function build(items: Item[]) {
  const st = state(items)
  const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', null, 'folded')
  const node = (id: string) => {
    const i = bl.tree.byId.get(id)
    if (i == null) throw new Error(`no node ${id}`)
    return { i, d: bl.data[i] as NodeData, parent: bl.tree.nodes[i].parent, kids: bl.tree.children[i].map(c => bl.data[c].id) }
  }
  return { bl, node, has: (id: string) => bl.tree.byId.has(id) }
}

const sync = [
  item('e-sync', { kind: 'epic', title: 'Sync you can trust', horizon: 'week', blockedBy: ['accounts'] }),
  item('queue', { parentId: 'e-sync', horizon: 'week', rank: 1 }),
  item('retry', { parentId: 'e-sync', horizon: 'week', rank: 2, blockedBy: ['queue'] }),
  item('merge', { parentId: 'e-sync', horizon: 'month', rank: 3, blockedBy: ['queue'] }),
  item('accounts', { horizon: 'later' }),
]

describe('an item keeps its own horizon', () => {
  it('draws the epic at home with the items there, and a titled copy in each other horizon with its items', () => {
    const { node } = build(sync)
    const home = node('i:e-sync')
    expect(home.parent).toBe('h:p:week')
    expect(home.d.title).toBe('Sync you can trust')
    expect(home.kids).toEqual(['i:queue', 'i:retry'])
    expect(home.d.copyOf).toBeNull()
    const copy = node('i:e-sync@month')
    expect(copy.parent).toBe('h:p:month')
    expect(copy.d.title).toBe('Sync you can trust')
    expect(copy.d.copyOf).toBe('i:e-sync')
    expect(copy.d.itemId).toBe('e-sync')
    expect(copy.d.tone).toBe('month')
    expect(copy.d.foot).toBe('0 of 3 done · epic in This week')
    // A continuation carries its home's bar: never "1 of 3 here" beside "0 of 3 done" (Opus round ten 4).
    expect(copy.d.progress).toEqual(home.d.progress)
    expect(copy.kids).toEqual(['i:merge'])
    expect(node('i:merge').d.tone).toBe('month')
  })

  it('keeps an epic in its own horizon when all its open items sit elsewhere', () => {
    const { node, has } = build([
      item('e', { kind: 'epic', horizon: 'week' }),
      item('a', { parentId: 'e', horizon: 'later' }),
      item('b', { parentId: 'e', horizon: 'later' }),
    ])
    expect(node('i:e').parent).toBe('h:p:week')
    expect(node('i:e').kids).toEqual([])
    expect(node('i:e').d.foot).toBe('0 of 2 done · 2 elsewhere')
    expect(node('i:e@later').kids).toEqual(['i:a', 'i:b'])
    expect([node('i:e@later').d.title, node('i:e@later').d.foot]).toEqual(['e', '0 of 2 done · epic in This week'])
    expect(has('i:e@month')).toBe(false)
  })

  it('makes no copy where the epic has only done or dropped items', () => {
    const { has } = build([
      item('e', { kind: 'epic', horizon: 'week' }),
      item('a', { parentId: 'e', horizon: 'month', status: 'done' }),
      item('b', { parentId: 'e', horizon: 'later', status: 'dropped' }),
    ])
    expect(has('i:e@month')).toBe(false)
    expect(has('i:e@later')).toBe(false)
    expect(has('i:a')).toBe(true)
    expect(has('i:b')).toBe(false)
  })

  it('gives every node a unique id', () => {
    const { bl } = build(sync)
    const ids = bl.tree.nodes.map(n => n.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('counts a copy among its horizon\'s epics and items', () => {
    const { node } = build(sync)
    expect(node('h:p:month').d.foot).toBe('1 epic or item')
    expect(node('h:p:week').d.foot).toBe('1 epic or item')
  })

  it('says an empty column holds nothing yet, never "0 epics and items" (round nineteen P5)', () => {
    const { node } = build([item('w'), item('w2', { horizon: 'week', rank: 2 })])
    expect(node('h:p:later').d.foot).toBe('Nothing here yet')
    expect(node('h:p:month').d.foot).toBe('Nothing here yet')
    expect(node('h:p:week').d.foot).toBe('2 epics and items')
  })

  it('connects blocker links to the cards of the items themselves, wherever they sit', () => {
    const { bl, node } = build(sync)
    const pairs: string[] = []
    for (let k = 0; k < bl.tree.rels.length; k += 2) pairs.push(`${bl.data[bl.tree.rels[k]].id}>${bl.data[bl.tree.rels[k + 1]].id}`)
    expect(pairs.sort()).toEqual(['i:accounts>i:e-sync', 'i:queue>i:merge', 'i:queue>i:retry'])
    expect(node('i:e-sync').d.blockers).toBe(1)
    // A copy carries its epic's lock and count: the epic waits on the same work wherever it is drawn.
    expect(node('i:e-sync@month').d.blockers).toBe(1)
  })

  it('stands an open epic\'s items loose once the epic is done', () => {
    const { node } = build([item('e', { kind: 'epic', status: 'done' }), item('a', { parentId: 'e', horizon: 'month' })])
    expect(node('i:a').parent).toBe('h:p:month')
    expect(node('i:e').parent).toBe('d:p')
  })
})

describe('progress and foot count the same population', () => {
  it('a product counts its items, not its epics, and dropped work in neither', () => {
    const { node } = build([
      item('e', { kind: 'epic' }), item('a', { status: 'done' }), item('b'), item('c', { status: 'dropped' }),
    ])
    const p = node('p:p').d
    expect(p.progress).toEqual([1, 2])
    expect(p.foot).toBe('1 of 2 items done')
    expect(p.title).toBe('Pröduct')
  })

  it('an epic writes its bar as a count, and says when it has none', () => {
    const { node } = build([...sync, item('e2', { kind: 'epic' })])
    expect(node('i:e-sync').d.progress).toEqual([0, 3])
    expect(node('i:e-sync').d.foot).toBe('0 of 3 done · 1 elsewhere')
    expect(node('i:e2').d.foot).toBe('No items yet')
    expect(node('i:e2').d.progress).toEqual([0, 0])
  })

  it('Done says what it holds by kind, as the product counts items', () => {
    const { node } = build([item('a', { status: 'done' }), item('b', { status: 'done' }), item('e', { kind: 'epic', status: 'done' }), item('c')])
    expect(node('d:p').d.foot).toBe('2 items and 1 epic finished')
    expect(node('p:p').d.foot).toBe('2 of 3 items done')
    expect(build([item('a', { status: 'done' })]).node('d:p').d.foot).toBe('1 item finished')
    expect(build([item('e', { kind: 'epic', status: 'done' })]).node('d:p').d.foot).toBe('1 epic finished')
  })

  it('a product with no items says so', () => {
    expect(build([]).node('p:p').d.foot).toBe('No items yet')
    expect(build([]).node('p:p').d.sub).toBe('')
  })

  it('a product says in one line what its columns hold, in time order, as their feet count them (council R22 Y1)', () => {
    // The epic and the copy of it in This month each count where they sit, as the columns' feet do.
    expect(build([...sync, item('m2', { horizon: 'month' })]).node('p:p').d.sub).toBe('1 this week · 2 this month · 1 later')
    expect(build([item('a', { horizon: '2027-Q1' }), item('b', { horizon: 'later' }), item('c')]).node('p:p').d.sub).toBe('1 this week · 1 in Q1 2027 · 1 later')
    // Many quarters are counted together; empty columns and Done are left out.
    const roadmap = ['2027-Q1', '2027-Q2', '2027-Q3'].flatMap((h, k) => Array.from({ length: 4 + k }, (_, n) => item(`${h}-${n}`, { horizon: h as Item['horizon'] })))
    expect(build([...roadmap, item('d', { status: 'done' })]).node('p:p').d.sub).toBe('15 in 3 quarters')
    // Twelve or more in a column, multi-digit, keep their order.
    expect(build([...Array.from({ length: 12 }, (_, n) => item(`w${n}`)), item('l', { horizon: 'later' })]).node('p:p').d.sub).toBe('12 this week · 1 later')
  })

  it('keeps an item\'s quote count neutral and its blockers apart', () => {
    const ev = { sourceId: 's1', from: 3, to: 3, quote: 'q' }
    const { node } = build([...sync.slice(0, 3), item('x', { blockedBy: ['queue'], evidence: [ev, { ...ev, from: 12, to: 14 }] })])
    const x = node('i:x').d
    expect(x.foot).toBe('2 quotes')
    expect(x.blockers).toBe(1)
    expect(x.quotes.map(citeText)).toEqual(['Planning call, 24 Nov · line 3', 'Planning call, 24 Nov · lines 12 to 14'])
  })
})

describe('a product\'s columns (council R12)', () => {
  const many = (n: number, h: 'week' | 'month' | 'later' = 'week') => Array.from({ length: n }, (_, k) => item(`${h}${k}`, { horizon: h, rank: k }))

  it('are each as tall as their own cards need, Done included, and an empty one a card\'s room', () => {
    const { bl, node } = build([...many(2), ...many(4, 'later'), item('d', { status: 'done' })])
    const sizes = ['h:p:week', 'h:p:month', 'h:p:later', 'd:p'].map(id => bl.tree.nodes[node(id).i].size)
    // 14 around the cards, 110 per row card, 22 between, under an 80-unit band (two goal lines).
    expect(sizes).toEqual([[268, 350], [268, 218], [268, 614], [268, 218]])
    expect(sizes.map(s => s![1])).toEqual([0, 1, 2, 3].map(k => columnSize([2, 0, 4, 1][k])[1]))
    expect(columnSize(0)).toEqual(columnSize(1))
    // The band is the same 80 units in every column, whatever its height.
    expect(['h:p:week', 'h:p:later'].map(id => bl.tree.nodes[node(id).i].header * bl.tree.nodes[node(id).i].size![1])).toEqual([80, 80])
  })

  it('draw every stacked card at one size, the column\'s own scale, so a fourth card shrinks nothing', () => {
    const { bl, node } = build([...many(1), ...many(4, 'later'), ...many(7, 'month')])
    const sizes = new Map(bl.tree.nodes.map(n => [n.id, n.size]))
    const jobs = layoutJobs(bl.tree, DESK)
    // Each stack lays its row cards out unscaled, 22 apart: the column's size holds exactly that.
    for (const id of ['h:p:week', 'h:p:later', 'h:p:month']) {
      const job = jobs.find(j => j.id === node(id).i)!
      expect(job.gap).toBe(22)
      expect(job.sizes.every(([w, h]) => w === 240 && h === ROW_H)).toBe(true)
      const lanes = Math.max(...job.cells!.map(c => c[0])) + 1, rows = Math.max(...job.cells!.map(c => c[1])) + 1
      expect(sizes.get(id)).toEqual([28 + lanes * 240 + (lanes - 1) * 22, 80 + 28 + rows * ROW_H + (rows - 1) * 22])
    }
    expect(jobs.find(j => j.id === node('p:p').i)!.gap).toBe(24)
  })

  it('stacks up to five cards one lane wide, widens into lanes up to fifteen, and packs more as base cards', () => {
    const { bl, node } = build([...many(5), ...many(6, 'later'), ...many(16, 'month')])
    expect(stacked(bl.tree, node('h:p:week').i)).toBe(true)
    // A row card: a base card's width, ROW_H tall or taller where the product's card leaves room (productColumns).
    const row = cardSize(bl.tree, node('i:week0').i)
    expect(row[0]).toBe(240)
    expect(row[1]).toBeGreaterThanOrEqual(ROW_H)
    expect(row[1]).toBeLessThanOrEqual(CARD_H)
    expect(bl.tree.nodes[node('h:p:week').i].size![0]).toBe(268)
    // Six cards: two lanes, filled row by row in rank order, each card still a row card.
    const later = node('h:p:later').i
    expect(stacked(bl.tree, later)).toBe(true)
    expect(bl.tree.nodes[later].size![0]).toBe(530)
    expect(cardSize(bl.tree, node('i:later0').i)).toEqual(row)
    const job = layoutJobs(bl.tree, DESK).find(j => j.id === later)!
    expect(job.cells).toEqual([[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]])
    // Sixteen: past three lanes, packed as base cards.
    expect(stacked(bl.tree, node('h:p:month').i)).toBe(false)
    expect(cardSize(bl.tree, node('i:month0').i)).toEqual([240, 150])
    expect(columnLanes(5)).toBe(1); expect(columnLanes(6)).toBe(2); expect(columnLanes(10)).toBe(2); expect(columnLanes(11)).toBe(3)
  })
})

describe('the portfolio grid (council round four C8, C11)', () => {
  /** A card's width on screen when a grid of n products fits an area w wide by its width. */
  const byWidth = (g: { cols: number; gap: number }, w: number) => (0.92 * w * 240) / (g.cols * 240 + (g.cols + 1) * g.gap)
  /** And when it fits the area whole. */
  const whole = (g: { cols: number; gap: number }, n: number, [w, h]: [number, number]) => {
    const rows = Math.ceil(n / g.cols)
    return 0.92 * 240 * Math.min(w / (g.cols * 240 + (g.cols + 1) * g.gap), h / (rows * 150 + (rows + 1) * g.gap))
  }

  it('lays a dozen products two across on a 320 phone, names at 14 px, its later rows below the view, read by width', () => {
    const g = portfolioGrid(12, [[304, 400], [320, 380]])
    expect(g).toEqual({ cols: 2, gap: 28, byWidth: true })
    expect(byWidth(g, 304)).toBeGreaterThanOrEqual(PORTFOLIO_NAME_PX)
    expect(byWidth({ cols: 3, gap: 28 }, 304)).toBeLessThan(PORTFOLIO_NAME_PX)
  })
  it('lays a dozen products two across on a 390 phone and as many across as keep names readable on a wider small map', () => {
    expect(portfolioGrid(12, [[374, 620]]).cols).toBe(2)
    // Fifteen fit whole only in the band beside the Fit button at about 113 px; by the map's width they are 152 px.
    expect(portfolioGrid(15, [[390, 672], [328, 743]])).toEqual({ cols: 2, gap: 28, byWidth: true })
    const g = portfolioGrid(12, [[464, 398]])
    expect(g.cols).toBe(3)
    expect(byWidth(g, 464)).toBeGreaterThanOrEqual(PORTFOLIO_NAME_PX)
  })
  // Round six C8: a tenth larger by width is worth reading top first below NAME_READ_PX whole.
  it('fills a 390 phone\'s width with a dozen products, two across at 153 px rather than 137 px whole', () => {
    const g = portfolioGrid(12, [[390, 678]])
    expect(g).toEqual({ cols: 2, gap: 28, byWidth: true })
    expect(byWidth(g, 390)).toBeGreaterThan(152)
    expect(whole(g, 12, [390, 678])).toBeLessThan(137)
  })
  it('reads a dozen products by width at 200%, so a two-line name at 24 of 240 units is 12 px or more', () => {
    // A 720 x 450 window at 200%: a 464 x 375 map beside the dock.
    const g = portfolioGrid(12, [[464, 375]])
    expect(g).toEqual({ cols: 3, gap: 28, byWidth: true })
    expect((byWidth(g, 464) * 24) / 240).toBeGreaterThanOrEqual(12)
    expect((whole(g, 12, [464, 375]) * 24) / 240).toBeLessThan(12)
  })
  it('keeps the whole grid where the width draws its cards less than a tenth larger', () => {
    // A tall 640 px map: a dozen whole in two columns, by width hardly larger.
    const g = portfolioGrid(12, [[640, 900]])
    expect(g.byWidth).toBe(false)
  })
  it('shows a dozen products whole at 1440 in the column count that draws them largest', () => {
    const area: [number, number] = [1050, 760]
    const g = portfolioGrid(12, [area])
    // In rows, a board: half a gutter apart (council round ten F7: 880 x 440 of a 1050 x 848 stage a gutter apart).
    expect(g.gap).toBe(28)
    expect(g.byWidth).toBe(false)
    for (const cols of [1, 2, 3, 4, 5, 6, 12]) expect(whole(g, 12, area)).toBeGreaterThanOrEqual(whole({ cols, gap: 28 }, 12, area) - 1e-9)
    // Its cards a tenth larger or more than the best a gutter apart.
    expect(whole(g, 12, area)).toBeGreaterThanOrEqual(Math.max(...[1, 2, 3, 4, 5, 6, 12].map(cols => whole({ cols, gap: 56 }, 12, area))) * 1.1)
    expect(whole(g, 12, area)).toBeGreaterThanOrEqual(NAME_READ_PX)
    // A wider, lower map takes four across rather than three.
    expect(portfolioGrid(12, [[1500, 760]]).cols).toBe(4)
  })
  it('lays three or fewer products on a landscape desktop in one row, a third of a gutter apart', () => {
    // 1440 and 1920: no 2 x 2 grid with a blank fourth slot.
    expect(portfolioGrid(3, [[1050, 760]])).toEqual({ cols: 3, gap: 56 / 3, byWidth: false })
    expect(portfolioGrid(3, [[1530, 940]])).toEqual({ cols: 3, gap: 56 / 3, byWidth: false })
    expect(portfolioGrid(2, [[1050, 760]]).cols).toBe(2)
    expect(portfolioGrid(1, [[1050, 760]]).cols).toBe(1)
    // The row spans the map's width at 1440: its cards near 290 px, every one of them in it.
    expect(whole(portfolioGrid(3, [[1050, 760]]), 3, [1050, 760])).toBeGreaterThan(285)
  })
  it('keeps a gutter between a desktop\'s four to six products in two rows, and the grid on a portrait tablet', () => {
    expect(portfolioGrid(4, [[1050, 760]])).toEqual({ cols: 2, gap: 56, byWidth: false })
    expect(portfolioGrid(6, [[1500, 760]]).gap).toBe(56)
    expect(portfolioGrid(3, [[768, 900]]).cols).not.toBe(3)
  })
  it('shows three products one across on a portrait phone, close together, taking its width', () => {
    const g = portfolioGrid(3, [[374, 650]])
    expect(g).toEqual({ cols: 1, gap: 28, byWidth: false })
    expect(whole(g, 3, [374, 650]) / 374).toBeGreaterThan(0.6)
    // A 320 phone: one across at the map's width (cards near 240 px, not 159 px whole), the third below to pan to.
    const small = portfolioGrid(3, [[320, 405]])
    expect(small).toEqual({ cols: 1, gap: 28, byWidth: true })
    expect(byWidth(small, 320)).toBeGreaterThan(0.7 * 320)
    // Two or one product too; a short, wide map (a phone turned) keeps the whole grid's choice.
    expect(portfolioGrid(1, [[320, 405]]).cols).toBe(1)
    expect(portfolioGrid(3, [[560, 300]]).cols).toBeGreaterThan(1)
  })
  it('handles no products and a zero-sized map with one column', () => {
    expect(portfolioGrid(0, [[1050, 760]]).cols).toBe(1)
    expect(portfolioGrid(12, [[0, 0]]).cols).toBe(1)
    expect(portfolioGrid(12, []).cols).toBe(1)
  })
  it('lays the portfolio\'s job out in the grid\'s cells, row by row, the grid\'s gap apart', () => {
    const { bl } = build([item('w')])
    const job = layoutJobs(bl.tree, { cols: 2, gap: 28, byWidth: true }).find(j => j.id === 0)!
    expect(job.cells).toEqual([[0, 0]])
    expect(job.gap).toBe(28)
  })
})

describe('a plan\'s window (council round four C4)', () => {
  it('is short enough to sit beside a column\'s name: one month once, across months and years both', () => {
    expect(windowText('2026-12-01', '2026-12-07')).toBe('1–7 Dec')
    expect(windowText('2026-11-30', '2026-12-06')).toBe('30 Nov–6 Dec')
    expect(windowText('2026-12-28', '2027-01-03')).toBe('28 Dec–3 Jan')
    expect(windowText('2026-12-01', '2027-12-07')).toBe('1 Dec–7 Dec')
  })
})

describe('roadmap quarters', () => {
  it('draw a column per quarter with open work, in time order between This month and Later, then Done', () => {
    const { bl, node, has } = build([
      item('w'), item('l', { horizon: 'later' }),
      item('e', { kind: 'epic', title: 'Ledger cut-over', horizon: '2027-Q2' }),
      item('e1', { parentId: 'e', horizon: '2027-Q2' }), item('e2', { parentId: 'e', horizon: '2027-Q1' }),
      item('old', { horizon: '2026-Q3' }), item('now', { horizon: '2026-Q4' }),
      item('gone', { horizon: '2028-Q1', status: 'done' }),
      item('d', { status: 'done' }),
    ])
    const cols = node('p:p').kids
    expect(cols).toEqual(['h:p:week', 'h:p:month', 'h:p:2026-Q3', 'h:p:2026-Q4', 'h:p:2027-Q1', 'h:p:2027-Q2', 'h:p:later', 'd:p'])
    // Eight short columns wrap into two rows of four, read like text: in a 1.8-wide product that draws them largest.
    expect(cols.map(id => bl.tree.nodes[node(id).i].cell)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]])
    expect(bl.tree.nodes[node('p:p').i].header).toBe(productHeader(2))
    // A quarter with only finished work draws no column.
    expect(has('h:p:2028-Q1')).toBe(false)
    const q2 = node('h:p:2027-Q2').d
    // Its one epic's name is on the card under the band: the band says what the quarter holds, not the name again.
    expect([q2.title, q2.tone, q2.sub, q2.goal]).toEqual(['Q2 2027', 'quarter', 'Apr to Jun', '1 epic, 1 item'])
    expect(node('h:p:2026-Q3').d.sub).toBe('Past, Jul to Sep')
    expect(node('h:p:2026-Q4').d.sub).toBe('Now, Oct to Dec')
    expect(node('h:p:2026-Q4').d.goal).toBe('1 item')
    // An item keeps its own quarter: the epic is drawn again in Q1 with the item that sits there.
    expect(node('i:e@2027-Q1').kids).toEqual(['i:e2'])
    expect(node('i:e@2027-Q1').d.foot).toBe('0 of 2 done · epic in Q2 2027')
    expect(node('i:e2').d.tone).toBe('quarter')
  })

  it('lay a row out like a line of text: a wide column pushes the rest of its own row along, not every row\'s column', () => {
    const g = gridPlace([[0, 0], [1, 0], [0, 1], [1, 1]], [[100, 50], [100, 50], [300, 60], [100, 50]], 10)
    expect(g.pos).toEqual([10, 10, 120, 10, 10, 70, 320, 70])
    expect([g.w, g.h]).toEqual([430, 140])
  })

  it('give a roadmap\'s Done of four or more cards two lanes where that draws the product larger (council round four C5)', () => {
    // The 12-team program's Atlas Payments: ten horizons, then Done with four cards, in two rows.
    const { sizes, cells, rowH } = productColumns(rowCards([2, 3, 1, 1, 1, 1, 1, 1, 1, 2]), rowCards([4])[0], null)
    expect(Math.max(...cells.map(c => c[1]))).toBe(1)
    expect(sizes.at(-1)).toEqual(stackedSize(2, [rowH, rowH, rowH, rowH], 80))
    // Three cards stay one lane.
    expect(productColumns(rowCards([2, 3, 1, 1, 1, 1, 1, 1, 1, 2]), rowCards([3])[0], null).sizes.at(-1)![0]).toBe(columnSize(3)[0])
    expect(productColumns([], [], null)).toEqual({ sizes: [], cells: [], rowH: ROW_H })
  })

  it('on a desktop, grow row cards into the room the product\'s card leaves under its rows, never drawing it smaller (council round fourteen F2)', () => {
    const aspect = (rows: number) => contentAspect(productHeader(rows), undefined, undefined, PRODUCT_PAD)
    const counts = [2, 3, 1, 1, 1, 1, 1, 1, 1, 2]
    // The columns' and Done's (four cards, two lanes) sizes for row cards h tall, and the scale they draw at.
    const scaleAt = (h: number) => wrapColumns([...counts.map(n => stackedSize(columnLanes(n), Array<number>(n).fill(h), 80)), stackedSize(2, [h, h, h, h], 80)], aspect).scale
    // Atlas Payments: eleven short columns in two rows, its card wide for them: taller row cards at the same scale.
    const pay = productColumns(rowCards(counts), rowCards([4])[0], null)
    expect(pay.rowH).toBeGreaterThan(ROW_H)
    expect(pay.rowH).toBeLessThanOrEqual(CARD_H)
    expect(scaleAt(pay.rowH)).toBeGreaterThanOrEqual(scaleAt(ROW_H) * (1 - 1e-9))
    // A column of five already as tall as the card holds: row cards stay ROW_H.
    expect(productColumns(rowCards([5, 1]), [], null).rowH).toBe(ROW_H)
    // A column past STACK_MAX packs base cards: its size never takes the taller row.
    const full = productColumns(rowCards([16, 1]), [], null)
    expect(full.sizes[0]).toEqual(columnSize(16))
    // Read by width (a phone), rows are as tall as their own cards.
    expect(productColumns(rowCards([1, 1]), [], { width: 390, across: 2 }).rowH).toBe(ROW_H)
  })

  it('wrap by the product\'s shape: a few columns in one row, a two-year roadmap in rows read like text', () => {
    const aspect = (rows: number) => contentAspect(productHeader(rows))
    const rowsOf = (cells: [number, number][]) => Math.max(...cells.map(c => c[1])) + 1
    // A product of week, month, Later and Done (two to four cards each) keeps one row.
    expect(wrapColumns([3, 3, 4, 1].map(columnSize), aspect).cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]])
    // The 12-team stress program's product: eleven columns, most with one or two cards, wraps into two rows, six and five.
    const program = productColumns(rowCards([2, 3, 1, 1, 1, 1, 1, 1, 1, 2]), rowCards([4])[0], null).cells
    expect(rowsOf(program)).toBe(2)
    expect(program.slice(5, 7)).toEqual([[5, 0], [0, 1]])
    // Every wrap reads like text: the k-th column is at (k mod n, k div n).
    for (const n of [1, 2, 5, 9, 14, 30]) {
      const cells = wrapColumns(Array.from({ length: n }, (_, k) => columnSize(k % 6)), aspect).cells
      const per = Math.max(...cells.map(c => c[0])) + 1
      expect(cells).toEqual(cells.map((_, k) => [k % per, Math.floor(k / per)]))
    }
    expect(wrapColumns([], aspect).cells).toEqual([])
  })

  it('say how much Later holds; empty, only its foot says so, once (round twenty P5)', () => {
    const many = Array.from({ length: 4 }, (_, k) => item(`l${k}`, { horizon: 'later', rank: k }))
    expect(build(many).node('h:p:later').d.goal).toBe('4 wanted, not scheduled')
    expect(build([item('l', { horizon: 'later' })]).node('h:p:later').d.goal).toBe('1 wanted, not scheduled')
    const empty = build([item('w')]).node('h:p:later').d
    expect([empty.goal, empty.foot].filter(Boolean)).toEqual(['Nothing here yet'])
  })

  it('leave a product with no quarters as week, month, Later', () => {
    expect(build([item('w')]).node('p:p').kids).toEqual(['h:p:week', 'h:p:month', 'h:p:later'])
  })
})

// Round nine C2: a short foot keeps its "N of M done" and drops only what follows it.
// Round nine C9: a one-epic quarter's band does not repeat the epic's name its card shows right under it.
describe('quarterGoal', () => {
  it('names a quarter\'s epics where it has two or more', () => {
    expect(quarterGoal(['Payouts in a day', 'Refunds without tickets'], 9)).toBe('Payouts in a day, Refunds without tickets')
  })
  it('says what a one-epic quarter holds instead of the epic\'s name', () => {
    expect(quarterGoal(['Payouts in a day'], 4)).toBe('1 epic, 4 items')
    expect(quarterGoal(['Payouts in a day'], 1)).toBe('1 epic, 1 item')
    expect(quarterGoal(['Payouts in a day'], 0)).toBe('1 epic')
  })
  it('counts the items of a quarter with no epic, none included', () => {
    expect(quarterGoal([], 1)).toBe('1 item')
    expect(quarterGoal([], 12)).toBe('12 items')
    expect(quarterGoal([], 0)).toBe('0 items')
  })
})

describe('footNotes', () => {
  it('shortens an epic foot to "0 of 5 done", never to "0 done · 3 elsewhere": every form says how many of how many', () => {
    expect(footNotes([0, 5], '0 of 5 done · 3 elsewhere')).toEqual(['0 of 5 done · 3 elsewhere', '0 of 5 done'])
    expect(footNotes([12, 120], '12 of 120 done · 14 elsewhere')).toEqual(['12 of 120 done · 14 elsewhere', '12 of 120 done'])
    expect(footNotes([0, 5], '0 of 5 done · 3 elsewhere').every(n => /^\d+ of \d+ done/.test(n) && !n.includes('/'))).toBe(true)
  })
  it('shortens an epic copy\'s foot to "in <home>" before it drops its home (council round twelve F5)', () => {
    expect(footNotes([0, 3], '0 of 3 done · epic in This week')).toEqual(['0 of 3 done · epic in This week', '0 of 3 done · in This week', '0 of 3 done'])
    expect(footNotes([12, 120], '12 of 120 done · epic in Q2 2027')).toEqual(['12 of 120 done · epic in Q2 2027', '12 of 120 done · in Q2 2027', '12 of 120 done'])
    expect(footNotes([0, 0], 'No items yet · epic in Later')).toEqual(['No items yet · epic in Later', 'No items yet · in Later', 'No items yet'])
    expect(footNotes([0, 3], '0 of 3 done · epic in Später')).toEqual(['0 of 3 done · epic in Später', '0 of 3 done · in Später', '0 of 3 done'])
    // Only a copy's home shortens so: an epic's "elsewhere" and an item's foot drop whole parts.
    expect(footNotes([0, 5], '0 of 5 done · 3 elsewhere')).toEqual(['0 of 5 done · 3 elsewhere', '0 of 5 done'])
  })
  it('keeps a foot with no tally whole', () => {
    expect(footNotes(null, '2 quotes')).toEqual(['2 quotes'])
    expect(footNotes(null, '')).toEqual([''])
  })
  it('shortens a product tally without inventing an elsewhere count', () => {
    expect(footNotes([3, 51], '3 of 51 items done')).toEqual(['3 of 51 items done', '3 of 51 done'])
  })
  it('keeps a foot with no tally, an empty one and an epic with no items as they are', () => {
    expect(footNotes(null, '2 quotes')).toEqual(['2 quotes'])
    expect(footNotes([0, 0], '')).toEqual([''])
    expect(footNotes([0, 0], 'No items yet')).toEqual(['No items yet'])
  })
})
