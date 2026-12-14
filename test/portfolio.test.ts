// The portfolio's opening screen: plans that have ended say so, wherever they are shown; each product's face says what
// is at risk and wears its own mark.
import { describe, expect, it } from 'vitest'
import type { HorizonPlan, Item, ProductState } from '../src/core/types.ts'
import { endedText, planEnded } from '../src/core/horizon.ts'
import { buildBacklog } from '../src/model.ts'
import { ACCENTS, markOf, SYMBOLS, symbolSvg } from '../src/symbols.ts'

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const plan = (horizon: 'week' | 'month', from: string, to: string, goal = `${horizon} goal`): HorizonPlan => ({ horizon, goal, from, to, evidence: [] })

function state(f: Partial<ProductState> = {}): ProductState {
  return { product: { id: 'p', name: 'Pröduct', vision: 'v', slot: 0 }, items: [item('a')], plans: { week: null, month: null }, sources: [], changes: [], ...f }
}
const backlog = (st: ProductState, today: string) => buildBacklog([st.product], new Map([[st.product.id, st]]), today, null, null, 'folded', false, { has: () => true })
const card = (st: ProductState, today: string, id: string) => { const bl = backlog(st, today); return bl.data[bl.tree.byId.get(id)!] }

describe('a plan whose window is over', () => {
  it('has ended only once its last day is before today: on its last day it is current', () => {
    const p = plan('week', '2026-11-30', '2026-12-06')
    expect(planEnded(p, '2026-12-05')).toBe(false)
    expect(planEnded(p, '2026-12-06')).toBe(false)
    expect(planEnded(p, '2026-12-07')).toBe(true)
    // Across a year and with multi-digit days the ISO order still holds.
    expect(planEnded(plan('month', '2026-12-01', '2026-12-31'), '2027-01-01')).toBe(true)
    expect(planEnded(plan('month', '2026-12-01', '2026-12-31'), '2026-12-10')).toBe(false)
  })
  it('says "Plan ended" and its last day, day before month', () => {
    expect(endedText('2026-12-06')).toBe('Plan ended 6 Dec')
    expect(endedText('2027-01-31')).toBe('Plan ended 31 Jan')
  })
  it('says so before its column\'s goal, which its band draws at every size, and leaves a current column alone', () => {
    const st = state({ plans: { week: plan('week', '2026-11-30', '2026-12-06'), month: plan('month', '2026-11-30', '2026-12-29') } })
    const week = card(st, '2026-12-12', 'h:p:week'), month = card(st, '2026-12-12', 'h:p:month')
    expect(week.goal).toBe('Plan ended 6 Dec: week goal')
    expect(week.ended).toBe('2026-12-06')
    expect(week.sub).toBe('30 Nov–6 Dec')
    expect(month.goal).toBe('month goal')
    expect(month.ended).toBeNull()
    // The same plan, read while it runs, is a goal like any other.
    expect(card(st, '2026-12-01', 'h:p:week').goal).toBe('week goal')
    expect(card(st, '2026-12-01', 'h:p:week').ended).toBeNull()
  })
  it('says so on its product\'s face, in the place new material would take, so an expired plan never reads as current', () => {
    const src = { id: 's', productId: 'p', kind: 'notes' as const, title: 'n', occurredOn: '2026-12-01', addedAt: '', lineCount: 1, groomed: false }
    const st = state({ plans: { week: plan('week', '2026-11-30', '2026-12-06', 'Start passkeys first.'), month: null }, sources: [src] })
    const ended = card(st, '2026-12-12', 'p:p')
    expect([ended.goal, ended.alert, ended.ended]).toEqual(['Start passkeys first.', 'Ended 6 Dec', '2026-12-06'])
    // While it runs, the new material takes that place, quietly.
    const current = card(st, '2026-12-03', 'p:p')
    expect([current.goal, current.alert, current.ended]).toEqual(['Start passkeys first.', '1 new source', null])
    // No plan: the vision, never a warning.
    expect(card(state(), '2026-12-12', 'p:p').goal).toBe('v')
    expect(card(state(), '2026-12-12', 'p:p').ended).toBeNull()
  })
})

describe("a product's face", () => {
  it('counts its This week items waiting on open work as "blocked", not what waits on finished work or later items', () => {
    const st = state({ items: [
      item('up', { horizon: 'month' }), item('done-up', { status: 'done' }),
      item('w1', { blockedBy: ['up'] }), item('w2', { blockedBy: ['up', 'done-up'] }), item('w3', { blockedBy: ['done-up'] }),
      item('m1', { horizon: 'month', blockedBy: ['up'] }), item('x', { status: 'dropped', blockedBy: ['up'] }),
    ] })
    expect(card(st, '2026-12-12', 'p:p').blockers).toBe(2)
    expect(card(state(), '2026-12-12', 'p:p').blockers).toBe(0)
  })
  it('wears a mark from the order products were created: sixteen products, sixteen symbols, kept through a move', () => {
    const states = new Map<string, ProductState>()
    const products = Array.from({ length: 17 }, (_, n) => ({ id: `p${n}`, name: `Prödukt ${n}`, vision: '', slot: 16 - n }))
    for (const p of products) states.set(p.id, { product: p, items: [], plans: { week: null, month: null }, sources: [], changes: [] })
    const bl = buildBacklog(products, states, '2026-12-12', null, null, 'folded', false, { has: () => true })
    const mark = (id: string) => bl.data[bl.tree.byId.get(`p:${id}`)!].mark!
    // Drawn in slot order (p16 first), marked in creation order.
    expect(mark('p0')).toEqual(markOf(0))
    expect(new Set(products.slice(0, 16).map(p => mark(p.id).symbol)).size).toBe(16)
    expect(mark('p16').symbol).toBe(mark('p0').symbol)
    expect(mark('p16').accent).not.toBe(mark('p0').accent)
    expect(new Set(SYMBOLS.map((_, k) => symbolSvg(k))).size).toBe(SYMBOLS.length)
    expect(new Set(ACCENTS).size).toBe(ACCENTS.length)
    // Only products wear one.
    expect(bl.data[bl.tree.byId.get('h:p0:week')!]?.mark ?? null).toBeNull()
  })
})
