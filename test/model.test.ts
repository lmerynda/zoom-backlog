// The tree the viewer draws: an item keeps its own horizon, an epic is drawn in every horizon with its open items.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { buildBacklog, citeText, footNotes, itemOf, spreadFoot, quarterGoal, windowText, type NodeData } from '../src/model.ts'
import { CARD_H, cardSize, contentAspect, gridPlace, layoutJobs, PORTFOLIO_NAME_PX, portfolioGrid, PRODUCT_PAD, ROW_H, slotPlace, stackedSize, stackSize, stacked } from '../src/zoom/layout.ts'
import { NAME_READ_PX } from '../src/zoom/logic.ts'

/** A desktop's portfolio grid, for the jobs of the containers inside it. */
const DESK = { cols: 3, gap: 56, byWidth: false }

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})

function state(items: Item[]): ProductState {
  return {
    product: { id: 'p', name: 'Pröduct', vision: 'v', slot: 0 },
    items,
    plans: { week: null, month: null },
    sources: [{ id: 's1', productId: 'p', kind: 'transcript', title: 'Planning call, 24 Nov', occurredOn: '2026-11-24', addedAt: '', lineCount: 30, groomed: true }],
    changes: [],
  }
}

function build(items: Item[]) {
  const st = state(items)
  const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', null, null, 'folded', false, { has: () => true })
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
    const home = node('i:p:e-sync')
    expect(home.parent).toBe('h:p:week')
    expect(home.d.title).toBe('Sync you can trust')
    expect(home.kids).toEqual(['i:p:queue', 'i:p:retry'])
    expect(home.d.copyOf).toBeNull()
    const copy = node('i:p:e-sync@month')
    expect(copy.parent).toBe('h:p:month')
    expect(copy.d.title).toBe('Sync you can trust')
    expect(copy.d.copyOf).toBe('i:p:e-sync')
    expect(copy.d.itemId).toBe('e-sync')
    expect(copy.d.tone).toBe('month')
    // Every card of the epic says what of it is in its own column first, then where its other open items are, each a way
    // to that horizon's card of it; the epic's progress is said once, on its home (Astra 6.3 review 4, flaw 5).
    expect(home.d.foot).toBe('0 of 3 done · This week 2 · This month 1')
    expect(copy.d.foot).toBe('This month 1 · This week 2')
    // Shortened for a narrow card, the continuation keeps its own count, never the whole epic's tally or another column's.
    expect(footNotes(copy.d.progress, copy.d.foot)).toEqual(['This month 1 · This week 2', 'This month 1'])
    expect(copy.d.spread).toEqual([{ horizon: 'week', open: 2, node: 'i:p:e-sync' }, { horizon: 'month', open: 1, node: 'i:p:e-sync@month' }])
    expect(home.d.spread).toEqual(copy.d.spread)
    // A continuation carries its home's bar: never "1 of 3 here" beside "0 of 3 done" (Opus round ten 4).
    expect(copy.d.progress).toEqual(home.d.progress)
    expect(copy.kids).toEqual(['i:p:merge'])
    expect(node('i:p:merge').d.tone).toBe('month')
  })

  it('keeps an epic in its own horizon when all its open items sit elsewhere', () => {
    const { node, has } = build([
      item('e', { kind: 'epic', horizon: 'week' }),
      item('a', { parentId: 'e', horizon: 'later' }),
      item('b', { parentId: 'e', horizon: 'later' }),
    ])
    expect(node('i:p:e').parent).toBe('h:p:week')
    expect(node('i:p:e').kids).toEqual([])
    // Its home is named with none there, so its card is still one of the places the foot goes.
    expect(node('i:p:e').d.foot).toBe('0 of 2 done · This week 0 · Later 2')
    expect(node('i:p:e@later').kids).toEqual(['i:p:a', 'i:p:b'])
    expect([node('i:p:e@later').d.title, node('i:p:e@later').d.foot]).toEqual(['e', 'Later 2 · This week 0'])
    expect(has('i:p:e@month')).toBe(false)
  })

  it('makes no copy where the epic has only done or dropped items', () => {
    const { has } = build([
      item('e', { kind: 'epic', horizon: 'week' }),
      item('a', { parentId: 'e', horizon: 'month', status: 'done' }),
      item('b', { parentId: 'e', horizon: 'later', status: 'dropped' }),
    ])
    expect(has('i:p:e@month')).toBe(false)
    expect(has('i:p:e@later')).toBe(false)
    expect(has('i:p:a')).toBe(true)
    expect(has('i:p:b')).toBe(false)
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
    expect(pairs.sort()).toEqual(['i:p:accounts>i:p:e-sync', 'i:p:queue>i:p:merge', 'i:p:queue>i:p:retry'])
    expect(node('i:p:e-sync').d.blockers).toBe(1)
    // A copy carries its epic's lock and count: the epic waits on the same work wherever it is drawn.
    expect(node('i:p:e-sync@month').d.blockers).toBe(1)
  })

  it('stands an open epic\'s items loose once the epic is done', () => {
    const { node } = build([item('e', { kind: 'epic', status: 'done' }), item('a', { parentId: 'e', horizon: 'month' })])
    expect(node('i:p:a').parent).toBe('h:p:month')
    expect(node('i:p:e').parent).toBe('d:p')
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
    expect(node('i:p:e-sync').d.progress).toEqual([0, 3])
    expect(node('i:p:e-sync').d.foot).toBe('0 of 3 done · This week 2 · This month 1')
    expect(node('i:p:e2').d.foot).toBe('No items yet')
    // An epic all of whose open items are at home has no spread: its count alone.
    expect(node('i:p:e2').d.spread).toBeNull()
    // Multi-digit counts and quarters keep their order in time, not as text.
    const q = [{ horizon: '2027-Q4', open: 10, node: 'a' }, { horizon: '2028-Q1', open: 2, node: 'b' }] as const
    expect(spreadFoot([12, 120], [...q], '2027-Q4', true)).toBe('12 of 120 done · Q4 2027 10 · Q1 2028 2')
    // A home later in time than a continuation still says its own column first after the tally; the continuation its own.
    expect(spreadFoot([12, 120], [...q], '2028-Q1', true)).toBe('12 of 120 done · Q1 2028 2 · Q4 2027 10')
    expect(spreadFoot([12, 120], [...q], '2027-Q4', false)).toBe('Q4 2027 10 · Q1 2028 2')
    expect(footNotes([0, 4], '0 of 4 done · This week 3 · This month 1')).toEqual(['0 of 4 done · This week 3 · This month 1', '0 of 4 done · This week 3', '0 of 4 done'])
    expect(node('i:p:e2').d.progress).toEqual([0, 0])
  })

  it('Done says what it holds by kind, as the product counts items', () => {
    const { node } = build([item('a', { status: 'done' }), item('b', { status: 'done' }), item('e', { kind: 'epic', status: 'done' }), item('c')])
    expect(node('d:p').d.foot).toBe('2 items and 1 epic finished')
    expect(node('p:p').d.foot).toBe('2 of 3 items done')
    expect(build([item('a', { status: 'done' })]).node('d:p').d.foot).toBe('1 item finished')
    expect(build([item('e', { kind: 'epic', status: 'done' })]).node('d:p').d.foot).toBe('1 epic finished')
  })

  it('Done is a history layer: folded, it holds no cards and its band still counts them; unfolded, it holds them all', () => {
    const items = [...Array.from({ length: 12 }, (_, k) => item(`d${k}`, { status: 'done', rank: k })), item('e', { kind: 'epic', status: 'done' }), item('c')]
    const st = state(items)
    const at = (history: Set<string>, read: { width: number; across: number } | null) => {
      const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', read, null, 'folded', true, history), i = bl.tree.byId.get('d:p')!
      return { kids: bl.tree.children[i].length, d: bl.data[i], size: bl.tree.nodes[i].size!, finished: bl.tree.byId.has('i:p:d11') }
    }
    for (const read of [null, { width: 390, across: 2 }]) {
      const folded = at(new Set(), read), open = at(new Set(['p']), read)
      expect(folded.kids).toBe(0)
      expect(folded.finished).toBe(false)
      expect(folded.d.foot).toBe('12 items and 1 epic finished')
      // Its short form counts the folded cards, never the none drawn: "13 finished", multi-digit.
      expect(folded.d.sub).toBe('13 finished')
      expect(open.kids).toBe(13)
      expect(open.finished).toBe(true)
      expect(folded.size[1]).toBeLessThan(open.size[1])
      expect(folded.size[0]).toBeLessThanOrEqual(open.size[0])
    }
    // Another product's unfolded Done is no reason to unfold this one's.
    expect(at(new Set(['other']), null).kids).toBe(0)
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
    const x = node('i:p:x').d
    expect(x.foot).toBe('2 quotes')
    expect(x.blockers).toBe(1)
    expect(x.quotes.map(citeText)).toEqual(['Planning call, 24 Nov · line 3', 'Planning call, 24 Nov · lines 12 to 14'])
  })
})

describe('a product\'s columns (council R12)', () => {
  const many = (n: number, h: 'week' | 'month' | 'later' = 'week') => Array.from({ length: n }, (_, k) => item(`${h}${k}`, { horizon: h, rank: k }))
  /** A column's size from its own layout job: its stacked cards, STACK_IN round them, under its 80-unit band. */
  const fromJob = (bl: ReturnType<typeof build>['bl'], i: number): [number, number] => {
    const job = layoutJobs(bl.tree, DESK).find(j => j.id === i)!, g = gridPlace(job.cells!, job.sizes, job.gap)
    return [g.w - 2 * job.gap + 28, 80 + g.h - 2 * job.gap + 28]
  }

  it('are each as tall as their own cards need, Done included, and an empty one a card\'s room', () => {
    const { bl, node } = build([...many(2), ...many(4, 'later'), item('d', { status: 'done' })])
    const ids = ['h:p:week', 'h:p:month', 'h:p:later', 'd:p'], sizes = ids.map(id => bl.tree.nodes[node(id).i].size!)
    // The Now group's cards are 240 wide, the shelf's 190 and side by side: Later's four in one row, Done's one.
    expect(sizes.map(s => s[0])).toEqual([268, 268, 28 + 4 * 190 + 3 * 22, 218])
    for (const id of ['h:p:week', 'h:p:later', 'd:p']) expect(bl.tree.nodes[node(id).i].size).toEqual(fromJob(bl, node(id).i))
    expect(sizes[1]).toEqual([268, 80 + 28 + ROW_H])
    // The band is the same 80 units in every column, whatever its height.
    expect(['h:p:week', 'h:p:later'].map(id => bl.tree.nodes[node(id).i].header * bl.tree.nodes[node(id).i].size![1])).toEqual([80, 80])
  })

  it('draw every stacked card at one size, the column\'s own scale, so a fourth card shrinks nothing', () => {
    const { bl, node } = build([...many(1), ...many(4, 'later'), ...many(7, 'month')])
    const jobs = layoutJobs(bl.tree, DESK)
    // Each stack lays its row cards out unscaled, 22 apart, at its kind's width: the column's size holds exactly that.
    for (const [id, w] of [['h:p:week', 240], ['h:p:later', 190], ['h:p:month', 240]] as const) {
      const job = jobs.find(j => j.id === node(id).i)!
      expect(job.gap).toBe(22)
      expect(job.sizes.every(([cw, h]) => cw === w && h >= 84)).toBe(true)
      expect(bl.tree.nodes[node(id).i].size).toEqual(fromJob(bl, node(id).i))
    }
    expect(jobs.find(j => j.id === node('p:p').i)!.gap).toBe(24)
  })

  it('stacks up to five cards one lane wide, widens into lanes up to fifteen, and packs more as base cards', () => {
    const { bl, node } = build([...many(5), ...many(6, 'month'), ...many(16, 'later')])
    expect(stacked(bl.tree, node('h:p:week').i)).toBe(true)
    const row = cardSize(bl.tree, node('i:p:week0').i)
    expect(row[0]).toBe(240)
    expect(bl.tree.nodes[node('h:p:week').i].size![0]).toBe(268)
    // Six cards: two lanes, filled row by row in rank order, each card still a row card.
    const month = node('h:p:month').i
    expect(stacked(bl.tree, month)).toBe(true)
    expect(bl.tree.nodes[month].size![0]).toBe(28 + 2 * 240 + 22)
    expect(cardSize(bl.tree, node('i:p:month0').i)).toEqual(row)
    expect(layoutJobs(bl.tree, DESK).find(j => j.id === month)!.cells).toEqual([[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]])
    // Sixteen: past STACK_MAX, packed as base cards.
    expect(stacked(bl.tree, node('h:p:later').i)).toBe(false)
    expect(cardSize(bl.tree, node('i:p:later0').i)).toEqual([240, 150])
  })
})

describe('the portfolio grid: columns from the map\'s width alone, each product in its slot (Astra 6.3 rank 10)', () => {
  /** A card's width on screen when the grid spans the width w (CSS px). */
  const byWidth = (g: { cols: number; gap: number }, w: number) => (0.92 * w * 240) / (g.cols * 240 + (g.cols + 1) * g.gap)
  /** And when it fits the area whole, `n` slots in it. */
  const whole = (g: { cols: number; gap: number }, n: number, [w, h]: [number, number]) => {
    const rows = Math.ceil(n / g.cols)
    return 0.92 * 240 * Math.min(w / (g.cols * 240 + (g.cols + 1) * g.gap), h / (rows * 150 + (rows + 1) * g.gap))
  }

  it('takes four columns at 1440, three at 200%, two on a 390 and a 320 phone, whatever the count past that', () => {
    for (const n of [12, 13, 20, 40]) {
      expect(portfolioGrid(n, [[1050, 760]]).cols, `1440, ${n}`).toBe(4)
      expect(portfolioGrid(n, [[464, 375]]).cols, `200%, ${n}`).toBe(3)
      expect(portfolioGrid(n, [[374, 620]]).cols, `390, ${n}`).toBe(2)
      expect(portfolioGrid(n, [[304, 400], [320, 380]]).cols, `320, ${n}`).toBe(2)
    }
    // A portrait tablet is wide enough for four.
    expect(portfolioGrid(12, [[768, 900]]).cols).toBe(4)
  })
  it('spreads across a wide desktop: six columns at 1440, five at 1280, four at 1100, by width alone', () => {
    for (const n of [12, 13, 40]) {
      expect(portfolioGrid(n, [[1440, 452], [1130, 848]]).cols, `1440, ${n}`).toBe(6)
      expect(portfolioGrid(n, [[1280, 452]]).cols, `1280, ${n}`).toBe(5)
      expect(portfolioGrid(n, [[1100, 452]]).cols, `1100, ${n}`).toBe(4)
    }
    // Thirteen products at 1440 draw cards as large as twelve do (three rows either way), and far larger than four
    // columns' four rows did (129 px).
    const area: [number, number] = [1440, 452]
    expect(whole(portfolioGrid(13, [area]), 13, area)).toBeCloseTo(whole(portfolioGrid(18, [area]), 18, area))
    expect(whole(portfolioGrid(13, [area]), 13, area)).toBeGreaterThan(170)
    // Never more columns than products.
    expect(portfolioGrid(3, [area]).cols).toBe(3)
  })
  it('never takes more columns than the slots fill: three products on a desktop are one row, a third of a gutter apart', () => {
    expect(portfolioGrid(3, [[1050, 760]])).toEqual({ cols: 3, gap: 56 / 3, byWidth: false })
    expect(portfolioGrid(2, [[1050, 760]]).cols).toBe(2)
    expect(portfolioGrid(1, [[1050, 760]]).cols).toBe(1)
    expect(whole(portfolioGrid(3, [[1050, 760]]), 3, [1050, 760])).toBeGreaterThan(285)
    // Three on a phone: two across, the third under the first, where a fourth will go beside it.
    expect(portfolioGrid(3, [[374, 650]]).cols).toBe(2)
  })
  it('keeps its names readable: a dozen read by width on a phone and at 200%, whole at 1440', () => {
    const phone = portfolioGrid(12, [[390, 678]])
    expect(phone).toEqual({ cols: 2, gap: 28, byWidth: true })
    expect(byWidth(phone, 390)).toBeGreaterThan(152)
    const zoom = portfolioGrid(12, [[464, 375]])
    expect(zoom).toEqual({ cols: 3, gap: 28, byWidth: true })
    expect((byWidth(zoom, 464) * 24) / 240).toBeGreaterThanOrEqual(12)
    const desk = portfolioGrid(12, [[1050, 760]])
    expect(desk).toEqual({ cols: 4, gap: 28, byWidth: false })
    expect(whole(desk, 12, [1050, 760])).toBeGreaterThanOrEqual(PORTFOLIO_NAME_PX)
    expect(whole(desk, 12, [1050, 760])).toBeGreaterThanOrEqual(NAME_READ_PX)
  })
  it('keeps a gutter between a desktop\'s four to eight products in two rows, half a gutter from three rows', () => {
    expect(portfolioGrid(5, [[1050, 760]])).toEqual({ cols: 4, gap: 56, byWidth: false })
    expect(portfolioGrid(8, [[1050, 760]]).gap).toBe(56)
    expect(portfolioGrid(9, [[1050, 760]]).gap).toBe(28)
  })
  it('handles no products and a zero-sized map with one column', () => {
    expect(portfolioGrid(0, [[1050, 760]]).cols).toBe(1)
    expect(portfolioGrid(0, [[1050, 760]]).byWidth).toBe(false)
    expect(portfolioGrid(12, [[0, 0]]).cols).toBe(1)
    expect(portfolioGrid(12, []).cols).toBe(1)
  })
  it('puts each product in its slot\'s cell, holes kept, so a thirteenth product moves none of the twelve', () => {
    const states = new Map<string, ProductState>()
    const add = (k: number, slot: number) => { const id = `p${k}`; states.set(id, { ...state([]), product: { id, name: `Pröduct ${k}`, vision: 'v', slot } }) }
    for (let k = 0; k < 12; k++) add(k, k)
    const place = () => {
      const bl = buildBacklog([...states.values()].map(s => s.product), states, '2026-11-29', null, null, 'folded', false, { has: () => true })
      const g = portfolioGrid(Math.max(...[...states.values()].map(s => s.product.slot)) + 1, [[1050, 760]])
      const job = layoutJobs(bl.tree, g).find(j => j.id === 0)!
      expect(job.slots).toBe(true)
      const { pos } = slotPlace(job.cells!, job.sizes[0], job.gap)
      return new Map(job.children.map((c, k) => [bl.data[c].id, `${pos[k * 2]},${pos[k * 2 + 1]}`]))
    }
    const before = place()
    add(12, 12)
    const after = place()
    expect(after.size).toBe(13)
    for (const [id, at] of before) expect(after.get(id), id).toBe(at)
    // The thirteenth starts a fourth row, under the first product.
    expect(after.get('p:p12')!.split(',')[0]).toBe(before.get('p:p0')!.split(',')[0])
    // A product moved into slot 15 leaves its old cell empty: nothing closes up behind it.
    states.get('p5')!.product.slot = 15
    const moved = place()
    for (const [id, at] of before) if (id !== 'p:p5') expect(moved.get(id), id).toBe(at)
  })
  it('places cards of one size at their own cells, empty cells keeping their room', () => {
    const { pos, w, h } = slotPlace([[0, 0], [2, 0], [1, 2]], [240, 150], 28)
    expect(pos).toEqual([28, 28, 28 + 2 * 268, 28, 28 + 268, 28 + 2 * 178])
    expect([w, h]).toEqual([28 + 3 * 268, 28 + 3 * 178])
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
    // On a desktop the Now group stacks at the left, the axis runs in one row beside it, the shelf under the axis.
    expect(cols.map(id => bl.tree.nodes[node(id).i].cell)).toEqual([[0, 0], [0, 1], [1, 0], [2, 0], [3, 0], [4, 0], [1, 1], [2, 1]])
    expect(bl.tree.nodes[node('p:p').i].timeline).toBe('block')
    // A quarter with only finished work draws no column.
    expect(has('h:p:2028-Q1')).toBe(false)
    const q2 = node('h:p:2027-Q2').d
    // Its one epic's name is on the card under the band: the band says what the quarter holds, not the name again.
    expect([q2.title, q2.tone, q2.sub, q2.goal]).toEqual(['Q2 2027', 'quarter', 'Apr to Jun', '1 epic, 1 item'])
    expect(node('h:p:2026-Q3').d.sub).toBe('Past, Jul to Sep')
    expect(node('h:p:2026-Q4').d.sub).toBe('Now, Oct to Dec')
    expect(node('h:p:2026-Q4').d.goal).toBe('1 item')
    // An item keeps its own quarter: the epic is drawn again in Q1 with the item that sits there.
    expect(node('i:p:e@2027-Q1').kids).toEqual(['i:p:e2'])
    expect(node('i:p:e@2027-Q1').d.foot).toBe('Q1 2027 1 · Q2 2027 1')
    expect(node('i:p:e').d.foot).toBe('0 of 2 done · Q2 2027 1 · Q1 2027 1')
    expect(node('i:p:e2').d.tone).toBe('quarter')
  })

  it('lay a row out like a line of text: a wide column pushes the rest of its own row along, not every row\'s column', () => {
    const g = gridPlace([[0, 0], [1, 0], [0, 1], [1, 1]], [[100, 50], [100, 50], [300, 60], [100, 50]], 10)
    expect(g.pos).toEqual([10, 10, 120, 10, 10, 70, 320, 70])
    expect([g.w, g.h]).toEqual([430, 140])
  })

  it('keep a roadmap on one timeline: an empty quarter between two scheduled ones is a narrow gap, not dropped', () => {
    const { bl, node } = build([item('a', { horizon: '2027-Q1' }), item('b', { horizon: '2027-Q4' }), item('l', { horizon: 'later' })])
    expect(node('p:p').kids).toEqual(['h:p:week', 'h:p:month', 'h:p:2027-Q1', 'h:p:2027-Q2', 'h:p:2027-Q3', 'h:p:2027-Q4', 'h:p:later'])
    const gap = node('h:p:2027-Q2')
    expect(gap.kids).toEqual([])
    expect([gap.d.title, gap.d.goal]).toEqual(['Q2 2027', 'Nothing planned'])
    expect(bl.tree.nodes[gap.i].size![0]).toBeLessThan(bl.tree.nodes[node('h:p:2027-Q1').i].size![0])
    // The quarters between today's and the first scheduled one are not drawn: the axis starts at the next quarter.
    expect(build([item('far', { horizon: '2028-Q2' })]).node('p:p').kids.filter(k => k.includes('Q'))).toEqual(['h:p:2027-Q1', 'h:p:2027-Q2', 'h:p:2027-Q3', 'h:p:2027-Q4', 'h:p:2028-Q1', 'h:p:2028-Q2'])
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
  it('says an epic copy\'s home one way, "epic in <home>", or not at all: never "· in <home>" (council round twenty-two P5)', () => {
    expect(footNotes([0, 3], '0 of 3 done · epic in This week')).toEqual(['0 of 3 done · epic in This week', '0 of 3 done'])
    expect(footNotes([12, 120], '12 of 120 done · epic in Q2 2027')).toEqual(['12 of 120 done · epic in Q2 2027', '12 of 120 done'])
    expect(footNotes([0, 0], 'No items yet · epic in Later')).toEqual(['No items yet · epic in Later', 'No items yet'])
    expect(footNotes([0, 3], '0 of 3 done · epic in Später')).toEqual(['0 of 3 done · epic in Später', '0 of 3 done'])
    expect(footNotes([0, 5], '0 of 5 done · 3 elsewhere')).toEqual(['0 of 5 done · 3 elsewhere', '0 of 5 done'])
    expect(footNotes([0, 3], '0 of 3 done · epic in This week').some(n => / · in /.test(n))).toBe(false)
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

describe('an item id is its product\'s own', () => {
  const twin = (pid: string, title: string, more: Partial<Item> = {}): ProductState => ({
    ...state([{ ...item('it-2-1', { title, parentId: 'e', ...more }), productId: pid }, { ...item('e', { kind: 'epic', title: `${title}'s epic`, horizon: 'month' }), productId: pid }]),
    product: { id: pid, name: pid, vision: '', slot: 0 },
  })
  it('two products with items of the same id keep a card each, inside their own product, and links stay inside too', () => {
    const search = twin('search', 'Roll out query parser', { blockedBy: ['e'] }), identity = twin('identity', 'Żółw')
    const bl = buildBacklog([search.product, identity.product], new Map([['search', search], ['identity', identity]]), '2026-11-29', null, null, 'folded', false, { has: () => true })
    const inside = (id: string) => { const up: string[] = []; for (let i = bl.tree.byId.get(id)!; i > 0; i = bl.tree.nodes[i].parent == null ? -1 : bl.tree.byId.get(bl.tree.nodes[i].parent!) ?? -1) up.push(bl.tree.nodes[i].id); return up }
    expect(inside('i:search:it-2-1')).toEqual(['i:search:it-2-1', 'i:search:e@week', 'h:search:week', 'p:search'])
    expect(inside('i:identity:it-2-1')).toEqual(['i:identity:it-2-1', 'i:identity:e@week', 'h:identity:week', 'p:identity'])
    expect([bl.data[bl.tree.byId.get('i:search:it-2-1')!].title, bl.data[bl.tree.byId.get('i:identity:it-2-1')!].title]).toEqual(['Roll out query parser', 'Żółw'])
    expect([...bl.tree.rels].map(i => bl.tree.nodes[i].id)).toEqual(['i:search:e', 'i:search:it-2-1'])
  })
  it('a card\'s id says its product and item, an epic\'s copy its epic, and one without a product names nothing', () => {
    expect(itemOf('i:search:it-2-1')).toEqual({ productId: 'search', id: 'it-2-1' })
    expect(itemOf('i:search:e@2027-Q1')).toEqual({ productId: 'search', id: 'e' })
    for (const no of ['i:it-2-1', 'i:', 'i::x', 'i:search:', 'p:search', 'h:search:week', '', 'i:a:b:c']) expect(itemOf(no), no).toBeNull()
  })
})
