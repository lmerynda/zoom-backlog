import { describe, expect, it } from 'vitest'
import type { NodeData } from '../../src/model.ts'
import { cardWords } from '../../src/ui/details.ts'

const blank: NodeData = { id: 'x', kind: 'item', title: 'T', productId: 'p', tone: 'week', horizon: 'week', itemId: 'x', goal: '', sub: 'open', foot: '', alert: '', blockers: 0, progress: null, copyOf: null, spread: null, summary: '', quotes: [], ended: null, mark: null, lead: null }

describe('a card in words, for the live line and the Inside list', () => {
  it('does not say the Done column\'s name twice', () => {
    expect(cardWords({ ...blank, kind: 'done', title: 'Done', tone: 'done', horizon: null, sub: '', foot: '1 finished item' })).toBe('1 finished item')
  })
  it('keeps the kind when it is not the name', () => {
    expect(cardWords({ ...blank, kind: 'horizon', title: 'This week', sub: '', foot: '3 epics and items' })).toBe('Horizon, 3 epics and items')
    expect(cardWords({ ...blank, foot: '2 quotes' })).toBe('Item, This week, 2 quotes')
  })
  it('says a quarter once, by what it holds, never "Horizon, 1 epic or item" over "1 epic, 3 items"', () => {
    const q = { ...blank, kind: 'horizon' as const, title: 'Q3 2028', tone: 'quarter' as const, horizon: '2028-Q3' as const, sub: 'Jul–Sep 2028', goal: '1 epic, 3 items', foot: '1 epic or item' }
    expect(cardWords(q)).toBe('Quarter, 1 epic, 3 items')
    expect(cardWords({ ...q, goal: '' })).toBe('Quarter')
    expect(cardWords({ ...q, horizon: 'later', title: 'Later', foot: '4 epics and items' })).toBe('Horizon, 4 epics and items')
  })
  it('keeps the kind of an item that happens to be called Done', () => {
    expect(cardWords({ ...blank, title: 'Done' })).toBe('Item, This week')
  })
  it('is empty-safe: no foot, no alert, no place', () => {
    expect(cardWords({ ...blank, kind: 'product', title: 'Harbor', sub: '', horizon: null })).toBe('Product')
  })
})
