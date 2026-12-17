// A change read as history (Astra 6.3 review 6, flaw 6 and acceptance test 4): what it did, whether and by whom it was
// reversed, and what stands now on the card it changed.
import { describe, expect, it } from 'vitest'
import type { Change, Item, Op, ProductState } from '../../src/core/types.ts'
import { changeStory } from '../../src/ui/history.ts'

const item = (f: Partial<Item> = {}): Item => ({
  id: 'pick', productId: 'wh', parentId: null, kind: 'item', title: 'Automate pick lists', summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const change = (seq: number, actor: 'groomer' | 'user', ops: Op[], f: Partial<Change> = {}): Change =>
  ({ seq, at: `2026-12-15T14:${String(40 + seq).padStart(2, '0')}:00.000Z`, actor, runId: null, reason: 'Schedule for the month', ops, undoes: null, undoneBy: null, ...f })
const move: Op = { op: 'item.update', id: 'pick', before: { horizon: 'week' }, after: { horizon: 'month' } }
const back: Op = { op: 'item.update', id: 'pick', before: { horizon: 'month' }, after: { horizon: 'week' } }
const st = (items: Item[], changes: Change[]): ProductState =>
  ({ product: { id: 'wh', name: 'Atlas Warehouse Ops', vision: '', slot: 0 }, items, plans: { week: null, month: { horizon: 'month', goal: 'Pick lists by zone.', from: '2026-12-01', to: '2026-12-30', evidence: [] } }, sources: [], changes })

describe('a change read as history', () => {
  it('says what a move did, and the card where it is now, while it is in effect', () => {
    const c = change(1, 'groomer', [move])
    expect(changeStory(c, st([item({ horizon: 'month' })], [c]))).toEqual({
      did: ['Automate pick lists: horizon This week to This month'], reversed: null, now: { title: 'Automate pick lists', where: 'This month' },
    })
  })

  it('says who reversed it and when, and that the card is back where it was', () => {
    const c = change(1, 'groomer', [move], { undoneBy: 2 }), u = change(2, 'user', [back], { undoes: 1 })
    const s = changeStory(c, st([item()], [c, u]))
    expect(s.reversed).toEqual({ actor: 'user', at: u.at, seq: 2 })
    expect(s.now).toEqual({ title: 'Automate pick lists', where: 'This week' })
  })

  it('is in effect again after a Redo, reversed again after a second Undo: the chain\'s length decides', () => {
    const c = change(1, 'groomer', [move], { undoneBy: 2 }), u = change(2, 'user', [back], { undoes: 1, undoneBy: 3 })
    const r = change(3, 'user', [move], { undoes: 2 }), items = [item({ horizon: 'month' })]
    expect(changeStory(c, st(items, [c, u, r])).reversed).toBeNull()
    const r2 = { ...r, undoneBy: 4 }, u2 = change(4, 'groomer', [back], { undoes: 3 })
    expect(changeStory(c, st([item()], [c, u, r2, u2])).reversed).toEqual({ actor: 'groomer', at: u2.at, seq: 4 })
  })

  it('says a finished, dropped or deleted card as it stands, a plan by its goal, and material as nothing to stand', () => {
    const c = change(1, 'groomer', [move])
    expect(changeStory(c, st([item({ status: 'done' })], [c])).now).toEqual({ title: 'Automate pick lists', where: 'Done' })
    expect(changeStory(c, st([item({ status: 'dropped', title: 'Sélection par zone' })], [c])).now).toEqual({ title: 'Sélection par zone', where: 'Dropped' })
    expect(changeStory(c, st([], [c])).now).toEqual({ title: 'pick', where: 'No longer in the backlog' })
    const p = change(5, 'groomer', [{ op: 'plan.set', before: null, after: { horizon: 'month', goal: 'Pick lists by zone.', from: '2026-12-01', to: '2026-12-30', evidence: [] } }])
    expect(changeStory(p, st([], [p])).now).toEqual({ title: 'This month goal', where: '“Pick lists by zone.”' })
    const m = change(6, 'groomer', [{ op: 'source.groomed', sourceIds: ['a', 'b'] }])
    expect(changeStory(m, st([], [m]))).toEqual({ did: ['read 2 sources'], reversed: null, now: null })
  })
})
