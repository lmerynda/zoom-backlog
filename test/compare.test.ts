// Compare: two products under one calendar, every quarter either uses a column for both, epics where their items are.
import { describe, expect, it } from 'vitest'
import { compare, compareYears } from '../src/compare.ts'
import { Deps } from '../src/core/deps.ts'
import type { Item, ProductState } from '../src/core/types.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({ id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f })
const st = (pid: string, items: Item[]): ProductState => ({ product: { id: pid, name: pid.toUpperCase(), vision: '', slot: 0 }, items, plans: { week: { horizon: 'week', goal: `${pid} week`, from: '2026-12-13', to: '2026-12-19', evidence: [] }, month: null }, sources: [], changes: [] })

describe('compare', () => {
  const a = st('a', [item('a', 'e', { kind: 'epic', horizon: '2027-Q1' }), item('a', 'x', { parentId: 'e', horizon: '2027-Q1' }), item('a', 'y', { parentId: 'e', horizon: 'week' }), item('a', 'd', { status: 'done' })])
  const b = st('b', [item('b', 'q', { horizon: '2027-Q4', blockedBy: ['r'] }), item('b', 'r', { horizon: 'later' }), item('b', 'z', { horizon: '2028-Q2', status: 'dropped' })])
  const c = compare(a, b, '2026-12-13', new Deps([a, b]))

  it('puts both under one axis: the Now group, every quarter between the first and last either uses (gaps kept), Later; never Done', () => {
    expect(c.slots.map(s => `${s.horizon}:${s.kind}`)).toEqual(['week:now', 'month:now', '2027-Q1:quarter', '2027-Q2:gap', '2027-Q3:gap', '2027-Q4:quarter', 'later:later'])
    expect(compareYears(c.slots)).toEqual([{ year: '2027', span: 4 }])
  })

  it('reads each product as its timeline does: an epic at home and in each horizon its items visit, counted there', () => {
    const [ra, rb] = c.rows
    expect(ra.name).toBe('A')
    expect(ra.cells.get('2027-Q1')).toEqual([{ node: 'i:a:e', title: 'e', kind: 'epic', here: 1, blocked: false }])
    expect(ra.cells.get('week')).toEqual([{ node: 'i:a:e@week', title: 'e', kind: 'epic', here: 1, blocked: false }])
    expect(ra.goals.week).toBe('a week')
    expect(rb.cells.get('2027-Q4')?.[0]).toMatchObject({ node: 'i:b:q', blocked: true })
    // Finished and dropped work is in no column.
    expect([...ra.cells.values(), ...rb.cells.values()].flat().map(k => k.node)).not.toContain('i:a:d')
    expect([...rb.cells.keys()]).not.toContain('2028-Q2')
  })

  it('spans years in order, multi-digit spans counted', () => {
    const long = compare(st('a', [item('a', 'p', { horizon: '2027-Q1' })]), st('b', [item('b', 'q', { horizon: '2029-Q4' })]), '2026-12-13', new Deps([]))
    expect(compareYears(long.slots)).toEqual([{ year: '2027', span: 4 }, { year: '2028', span: 4 }, { year: '2029', span: 4 }])
    expect(long.slots.filter(s => s.kind === 'gap')).toHaveLength(10)
    const none = compare(st('a', []), st('b', []), '2026-12-13', new Deps([]))
    expect(none.slots.map(s => s.kind)).toEqual(['now', 'now', 'later'])
    expect(compareYears(none.slots)).toEqual([])
  })
})
