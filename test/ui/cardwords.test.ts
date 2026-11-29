import { describe, expect, it } from 'vitest'
import type { NodeData } from '../../src/model.ts'
import { cardWords } from '../../src/ui/details.ts'

const blank: NodeData = { id: 'x', kind: 'item', title: 'T', productId: 'p', tone: 'week', horizon: 'week', itemId: 'x', goal: '', sub: 'open', foot: '', alert: '', blockers: 0, progress: null, copyOf: null, summary: '', quotes: [] }

describe('a card in words, for the live line and the Inside list', () => {
  it('does not say the Done column\'s name twice', () => {
    expect(cardWords({ ...blank, kind: 'done', title: 'Done', tone: 'done', horizon: null, sub: '', foot: '1 finished item' })).toBe('1 finished item')
  })
  it('keeps the kind when it is not the name', () => {
    expect(cardWords({ ...blank, kind: 'horizon', title: 'This week', sub: '', foot: '3 epics and items' })).toBe('Horizon, 3 epics and items')
    expect(cardWords({ ...blank, foot: '2 quotes' })).toBe('Item, This week, 2 quotes')
  })
  it('keeps the kind of an item that happens to be called Done', () => {
    expect(cardWords({ ...blank, title: 'Done' })).toBe('Item, This week')
  })
  it('is empty-safe: no foot, no alert, no place', () => {
    expect(cardWords({ ...blank, kind: 'product', title: 'Harbor', sub: '', horizon: null })).toBe('Product')
  })
})
