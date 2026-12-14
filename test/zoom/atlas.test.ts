// The best move drawn into the portfolio (Astra 6.3 review 3, rank 5): the same move the brief leads with, as marks on
// the products it touches.
import { describe, expect, it } from 'vitest'
import type { HorizonPlan, Item, ProductState } from '../../src/core/types.ts'
import { Deps } from '../../src/core/deps.ts'
import { moves } from '../../src/brief.ts'
import { NO_ATLAS, portfolioAtlas, sharedPrefix, shortTitle } from '../../src/zoom/atlas.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const plan = (horizon: 'week' | 'month'): HorizonPlan => ({ horizon, goal: 'g', from: '2026-11-30', to: '2026-12-20', evidence: [] })
const st = (id: string, items: Item[]): ProductState => ({ product: { id, name: id, vision: '', slot: 0 }, items, plans: { week: plan('week'), month: plan('month') }, sources: [], changes: [] })
const atlas = (sts: ProductState[]) => portfolioAtlas(sts.map(s => s.product), new Map(sts.map(s => [s.product.id, s])), new Deps(sts))

describe('portfolioAtlas', () => {
  it('marks the move\'s product with what it frees and each product it frees work in with how much could start', () => {
    const ops = st('ops', [item('ops', 'slot', { title: 'Design slotting', horizon: 'later' }), item('ops', 'pick', { blockedBy: ['slot'] })])
    const mob = st('mob', [item('mob', 'scan', { blockedBy: ['ops/slot'] }), item('mob', 'route', { horizon: 'month', blockedBy: ['ops/slot'] })])
    const api = st('api', [item('api', 'keys', { blockedBy: ['ops/slot', 'other'] }), item('api', 'other')])
    const a = atlas([ops, mob, api])
    const best = moves([ops, mob, api], new Deps([ops, mob, api]))[0]
    expect(best.upstream.title).toBe('Design slotting')
    expect(a.from).toBe('p:ops')
    expect(a.marks.get('p:ops')).toEqual({ frees: { id: 'slot', title: 'Design slotting', n: 3 }, couldStart: ['pick'] })
    expect(a.marks.get('p:mob')).toEqual({ frees: null, couldStart: ['scan', 'route'] })
    // Waiting on two open things, api's commitment is not freed by the move alone: no mark, no route.
    expect(a.marks.has('p:api')).toBe(false)
    expect(a.to).toEqual(['p:mob'])
  })
  it('draws nothing on an ordinary day, an empty portfolio, or where the best move frees nothing at once', () => {
    expect(atlas([st('a', [item('a', 'x')])])).toEqual(NO_ATLAS)
    expect(atlas([])).toEqual(NO_ATLAS)
    const cyc = st('c', [item('c', 'p', { blockedBy: ['q'] }), item('c', 'q', { blockedBy: ['p'] })])
    expect(atlas([cyc])).toEqual(NO_ATLAS)
  })
})

describe('shortTitle', () => {
  it('keeps a short name whole and cuts a long one at a word', () => {
    expect(shortTitle('Design slotting')).toBe('Design slotting')
    expect(shortTitle('Harden cycle counts for APAC warehouses')).toBe('Harden cycle counts for…')
    expect(shortTitle('Überprüfungsverfahrenszertifizierung', 12)).toBe('Überprüfung…')
    expect(shortTitle('')).toBe('')
  })
})

describe('sharedPrefix', () => {
  it('finds the word every product name starts with, from three products up', () => {
    expect(sharedPrefix(['Atlas Identity', 'Atlas Payments', 'Atlas Data Pipeline'])).toBe('Atlas ')
    expect(sharedPrefix(['Ölwerk Nord', 'Ölwerk Süd', 'Ölwerk Ost'])).toBe('Ölwerk ')
  })
  it('finds none under three products, where one differs, or where a name would be left empty', () => {
    expect(sharedPrefix([])).toBeNull()
    expect(sharedPrefix(['Atlas Identity', 'Atlas Payments'])).toBeNull()
    expect(sharedPrefix(['Atlas Identity', 'Atlas Payments', 'Harbor'])).toBeNull()
    expect(sharedPrefix(['Atlas Identity', 'Atlas Payments', 'Atlas'])).toBeNull()
    expect(sharedPrefix(['Atlas Identity', 'Atlas Payments', 'Atlas '])).toBeNull()
    expect(sharedPrefix(['Atlas', 'Atlas', 'Atlas'])).toBeNull()
    // Only a whole word: "Atlantic" is not "Atlas".
    expect(sharedPrefix(['Atlas Identity', 'Atlas Payments', 'Atlantic Ops'])).toBeNull()
  })
})
