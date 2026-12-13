// The portfolio's opening screen: plans that have ended say so, wherever they are shown.
import { describe, expect, it } from 'vitest'
import type { HorizonPlan, Item, ProductState } from '../src/core/types.ts'
import { endedText, planEnded } from '../src/core/horizon.ts'
import { buildBacklog } from '../src/model.ts'

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const plan = (horizon: 'week' | 'month', from: string, to: string, goal = `${horizon} goal`): HorizonPlan => ({ horizon, goal, from, to, evidence: [] })

function state(f: Partial<ProductState> = {}): ProductState {
  return { product: { id: 'p', name: 'Pröduct', vision: 'v' }, items: [item('a')], plans: { week: null, month: null }, sources: [], changes: [], ...f }
}
const backlog = (st: ProductState, today: string) => buildBacklog([st.product], new Map([[st.product.id, st]]), today, null, 'folded')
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
  it('says so before the goal on its product\'s face, so an expired plan never reads as the current one', () => {
    const st = state({ plans: { week: plan('week', '2026-11-30', '2026-12-06', 'Start passkeys first.'), month: null } })
    expect(card(st, '2026-12-12', 'p:p').goal).toBe('Plan ended 6 Dec: Start passkeys first.')
    expect(card(st, '2026-12-12', 'p:p').ended).toBe('2026-12-06')
    expect(card(st, '2026-12-03', 'p:p').goal).toBe('Start passkeys first.')
    // No plan: the vision, never a warning.
    expect(card(state(), '2026-12-12', 'p:p').goal).toBe('v')
    expect(card(state(), '2026-12-12', 'p:p').ended).toBeNull()
  })
})
