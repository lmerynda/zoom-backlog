// The tree the viewer draws: an item keeps its own horizon, an epic is drawn in every horizon with its open items.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { buildBacklog, citeText, columnCell, columnHeight, columnLanes, type NodeData } from '../src/model.ts'
import { cardSize, layoutJobs, ROW_H, stacked } from '../src/zoom/layout.ts'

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
  const bl = buildBacklog([st.product], new Map([['p', st]]), '2026-11-29')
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
    expect(copy.d.title).toBe('Sync you can trust · 1 of 3')
    expect(copy.d.copyOf).toBe('i:e-sync')
    expect(copy.d.itemId).toBe('e-sync')
    expect(copy.d.tone).toBe('month')
    expect(copy.d.foot).toBe('Epic in This week')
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
    expect(node('i:e@later').d.title).toBe('e · 2 of 2')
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
    expect(p.foot).toBe('1 of 2 done')
    expect(p.title).toBe('Pröduct')
  })

  it('an epic writes its bar as a count, and says when it has none', () => {
    const { node } = build([...sync, item('e2', { kind: 'epic' })])
    expect(node('i:e-sync').d.progress).toEqual([0, 3])
    expect(node('i:e-sync').d.foot).toBe('0 of 3 done · 1 elsewhere')
    expect(node('i:e2').d.foot).toBe('No items yet')
    expect(node('i:e2').d.progress).toEqual([0, 0])
  })

  it('a product with no items says so', () => {
    expect(build([]).node('p:p').d.foot).toBe('No items yet')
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

  it('are all as tall as the fullest column needs, Done included, from 170 up to 430 units', () => {
    const { bl, node } = build([...many(2), ...many(1, 'later'), item('d', { status: 'done' })])
    const sizes = ['h:p:week', 'h:p:month', 'h:p:later', 'd:p'].map(id => bl.tree.nodes[node(id).i].size)
    expect(sizes).toEqual([[240, 307], [240, 307], [240, 307], [200, 307]])
    expect(columnHeight(0)).toBe(170)
    expect(columnHeight(1)).toBe(176)
    expect(columnHeight(3)).toBe(430)
    expect(columnHeight(12)).toBe(430)
  })

  it('stacks up to five cards one lane wide, widens into lanes up to fifteen, and packs more as base cards', () => {
    const { bl, node } = build([...many(5), ...many(6, 'later'), ...many(16, 'month')])
    expect(stacked(bl.tree, node('h:p:week').i)).toBe(true)
    expect(cardSize(bl.tree, node('i:week0').i)).toEqual([240, ROW_H])
    expect(bl.tree.nodes[node('h:p:week').i].size![0]).toBe(240)
    // Six cards: two lanes, filled row by row in rank order, each card still a row card.
    const later = node('h:p:later').i
    expect(stacked(bl.tree, later)).toBe(true)
    expect(bl.tree.nodes[later].size![0]).toBe(480)
    expect(cardSize(bl.tree, node('i:later0').i)).toEqual([240, ROW_H])
    const job = layoutJobs(bl.tree).find(j => j.id === later)!
    expect(job.cells).toEqual([[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]])
    // Sixteen: past three lanes, packed as base cards.
    expect(stacked(bl.tree, node('h:p:month').i)).toBe(false)
    expect(cardSize(bl.tree, node('i:month0').i)).toEqual([240, 150])
    expect(columnLanes(5)).toBe(1); expect(columnLanes(6)).toBe(2); expect(columnLanes(10)).toBe(2); expect(columnLanes(11)).toBe(3)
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
    // Eight columns wrap into two rows of four, read like text.
    expect(cols.map(id => bl.tree.nodes[node(id).i].cell)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1]])
    // A quarter with only finished work draws no column.
    expect(has('h:p:2028-Q1')).toBe(false)
    const q2 = node('h:p:2027-Q2').d
    expect([q2.title, q2.tone, q2.sub, q2.goal]).toEqual(['Q2 2027', 'quarter', 'Apr to Jun', 'Ledger cut-over'])
    expect(node('h:p:2026-Q3').d.sub).toBe('Past, Jul to Sep')
    expect(node('h:p:2026-Q4').d.sub).toBe('Now, Oct to Dec')
    expect(node('h:p:2026-Q4').d.goal).toBe('1 item')
    // An item keeps its own quarter: the epic is drawn again in Q1 with the item that sits there.
    expect(node('i:e@2027-Q1').kids).toEqual(['i:e2'])
    expect(node('i:e@2027-Q1').d.foot).toBe('Epic in Q2 2027')
    expect(node('i:e2').d.tone).toBe('quarter')
  })

  it('keep up to six columns in one row and wrap more into even rows', () => {
    expect([0, 1, 2, 3, 4, 5].map(columnCell(6))).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]])
    expect([0, 3, 4, 6].map(columnCell(7))).toEqual([[0, 0], [3, 0], [0, 1], [2, 1]])
    expect([5, 6, 10].map(columnCell(11))).toEqual([[5, 0], [0, 1], [4, 1]])
    expect(columnCell(13)(12)).toEqual([2, 2])
    expect(columnCell(1)(0)).toEqual([0, 0])
  })

  it('leave a product with no quarters as week, month, Later', () => {
    expect(build([item('w')]).node('p:p').kids).toEqual(['h:p:week', 'h:p:month', 'h:p:later'])
  })
})
