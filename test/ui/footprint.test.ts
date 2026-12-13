// A footprint accounts for its own number (Astra 6.3 review 2, rank 14 and flaw 11): Retro's eight citations lit four
// Later cards, the other four sitting unseen in folded Done.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../../src/core/types.ts'
import { finishedWords, footprintLit, lineLit } from '../../src/ui/footprint.ts'
import type { Ref } from '../../src/trail.ts'

const ev = { sourceId: 'retro', from: 2, to: 2, quote: 'q' }
const item = (id: string, f: Partial<Item> = {}): Item => ({ id, productId: 'idn', parentId: null, kind: 'item', title: id, summary: '', horizon: 'later', status: 'open', rank: 1, blockedBy: [], evidence: [ev], ...f })
const st: ProductState = {
  product: { id: 'idn', name: 'Atlas Identity', vision: 'v', slot: 0 },
  items: [item('a'), item('b'), item('c'), item('d'), item('e', { status: 'done' }), item('f', { status: 'done' }), item('g', { status: 'done' }), item('h', { status: 'done' }), item('x', { status: 'dropped' })],
  plans: { week: null, month: null },
  sources: [{ id: 'retro', productId: 'idn', kind: 'transcript', title: 'Retro, 27 Nov', occurredOn: '2026-11-27', addedAt: '', lineCount: 4, groomed: true }],
  changes: [],
}

describe('a footprint counts what it cannot show', () => {
  it('names the finished work folded into Done, and lights the shelf for it', () => {
    const lit = footprintLit(st, 'retro', true)
    expect(lit.label).toMatch(/^Retro, 27 Nov: \d+ items cite it · 4 finished, in Done$/)
    expect(lit.finished.sort()).toEqual(['i:e', 'i:f', 'i:g', 'i:h'])
    expect(lit.shelf).toBe('d:idn')
  })
  it('says nothing more where nothing is finished, and counts a line the same way', () => {
    const ref = (node: string, status: Ref['status']): Ref => ({ node, itemId: node.slice(2), kind: 'item', title: node, where: '', status })
    expect(finishedWords([])).toBe('')
    expect(finishedWords([ref('i:a', 'open')])).toBe('')
    expect(finishedWords([ref('i:a', 'open'), ref('i:b', 'done'), ref('i:c', 'done')])).toBe(' · 2 finished, in Done')
    const line = lineLit('idn', 'Retro, 27 Nov', 2, [ref('i:a', 'open'), ref('i:b', 'done')], false)
    expect([line.label, line.finished, line.shelf]).toEqual(['Retro, 27 Nov, line 2: 2 items · 1 finished, in Done', ['i:b'], 'd:idn'])
  })
})
