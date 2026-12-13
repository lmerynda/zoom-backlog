// The weekly brief: what the portfolio says first, from the backlogs alone.
import { describe, expect, it } from 'vitest'
import type { Change, HorizonPlan, Item, ProductState, SourceMeta } from '../src/core/types.ts'
import { brief, CHAIN_ROWS, chains, chainText, count, MAX_ROWS, parseVisits, visit, VISIT_MS } from '../src/brief.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const plan = (horizon: 'week' | 'month', to: string): HorizonPlan => ({ horizon, goal: 'g', from: '2026-11-30', to, evidence: [] })
const source = (pid: string, id: string, groomed: boolean): SourceMeta => ({ id, productId: pid, kind: 'notes', title: id, occurredOn: '2026-12-01', addedAt: '', lineCount: 1, groomed })
const change = (seq: number, at: string, actor: 'groomer' | 'user' = 'groomer'): Change => ({ seq, at, actor, runId: null, reason: 'r', ops: [], undoes: null, undoneBy: null })

function st(id: string, name: string, f: Partial<ProductState> = {}): ProductState {
  return { product: { id, name, vision: '', slot: 0 }, items: [], plans: { week: plan('week', '2026-12-20'), month: plan('month', '2026-12-31') }, sources: [], changes: [], ...f }
}
const run = (sts: ProductState[], date = '2026-12-13', since: string | null = null) =>
  brief(sts.map(s => s.product), new Map(sts.map(s => [s.product.id, s])), date, since)

describe('the weekly brief', () => {
  it('says so plainly on an ordinary day, with no action', () => {
    const b = run([st('a', 'Atlas'), st('b', 'Börse')])
    expect(b.calm).toBe(true)
    expect(b.headline).toBe('Nothing needs your attention today: nothing is blocked and every plan is current.')
    expect(b.follow).toBeNull()
    expect(b.rows).toEqual([])
    expect(b.short).toBe('All clear')
  })
  it('has nothing to say of an empty portfolio', () => {
    const b = brief([], new Map(), '2026-12-13', null)
    expect([b.headline, b.rows.length, b.follow]).toEqual(['No products yet.', 0, null])
  })
  it('leads with the chain most commitments wait on, and follows it to the first item that can be worked on now', () => {
    const ops = st('w', 'Warehouse Ops', { items: [
      item('w', 'slotting', { title: 'Design slotting', horizon: 'later' }),
      item('w', 'zones', { title: 'Zone map', horizon: 'month', blockedBy: ['slotting'] }),
      item('w', 'pick', { blockedBy: ['zones'] }), item('w', 'pack', { blockedBy: ['slotting'] }),
      item('w', 'other', { blockedBy: ['x'] }), item('w', 'x', { title: 'Löschen', horizon: 'month' }),
    ] })
    const b = run([ops])
    // zones (month) waits on slotting too: three commitments in all wait on it, through zones or directly.
    expect(b.headline).toBe('Warehouse Ops has three commitments waiting on "Design slotting".')
    expect(b.follow).toEqual({ target: 'i:slotting', title: 'Design slotting' })
    expect(b.rows[0]).toEqual({ kind: 'chain', text: 'Warehouse Ops has one commitment waiting on "Löschen".', target: 'i:x' })
    expect(b.calm).toBe(false)
  })
  it('ignores what waits on finished work, later items waiting, and a cycle with no way in', () => {
    const p = st('p', 'P', { items: [
      item('p', 'done', { status: 'done' }), item('p', 'a', { blockedBy: ['done'] }),
      item('p', 'later', { horizon: 'later', blockedBy: ['up'] }), item('p', 'up', { horizon: 'later' }),
      item('p', 'c1', { blockedBy: ['c2'] }), item('p', 'c2', { blockedBy: ['c1'] }),
    ] })
    expect(chains([p])).toEqual([])
    // The cycle still blocks both This week items: each is named as blocked.
    expect(run([p]).rows).toEqual([{ kind: 'blocked', text: 'P: two items blocked this week.', target: 'i:c1' }])
  })
  it('names several products waiting on one item in one sentence', () => {
    const c = { upstream: { productId: 'd', product: 'Design', id: 'u', title: 'Tokens', horizon: 'month' as const }, waiting: ['A', 'B', 'C'].map(n => ({ productId: n, product: n, id: n, title: n, horizon: 'week' as const })) }
    expect(chainText(c)).toBe('Three commitments in A, B and 1 more wait on "Tokens" in Design.')
  })
  it('groups ended plans into one line per horizon, going to the oldest', () => {
    const sts = ['a', 'b', 'c'].map((id, n) => st(id, id.toUpperCase(), { plans: { week: plan('week', n ? '2026-12-06' : '2026-12-05'), month: plan('month', '2026-12-31') } }))
    const b = run(sts)
    expect(b.rows).toEqual([{ kind: 'ended', text: 'This week plans in three products ended, the oldest 5 Dec: set the next.', target: 'h:a:week' }])
    expect(b.calm).toBe(false)
    expect(b.short).toBe('one thing to look at')
    const one = run([st('a', 'Atlas', { plans: { week: null, month: plan('month', '2026-12-12') } })])
    expect(one.rows[0].text).toBe("Atlas's This month plan ended 12 Dec: set the next.")
    // On its last day a plan is current.
    expect(run([st('a', 'A', { plans: { week: plan('week', '2026-12-13'), month: null } })]).calm).toBe(true)
  })
  it("counts the groomer's changes after the last visit, never the user's, and none on a first visit", () => {
    const a = st('a', 'Atlas', { changes: [change(1, '2026-12-10T08:00:00Z'), change(2, '2026-12-12T09:00:00Z'), change(3, '2026-12-12T10:00:00Z', 'user')] })
    const b = st('b', 'Börse', { changes: [change(1, '2026-12-12T11:00:00Z'), change(2, '2026-12-12T12:00:00Z')] })
    expect(run([a, b], '2026-12-13', '2026-12-11T00:00:00Z').rows).toEqual([{ kind: 'changes', text: 'The groomer made three changes since your last visit, in two products.', target: 'p:b' }])
    expect(run([a, b], '2026-12-13', null).rows).toEqual([])
    // Changes and material alone leave the day calm: worth a look, not a worry.
    expect(run([a, b], '2026-12-13', '2026-12-11T00:00:00Z').calm).toBe(true)
  })
  it('counts material not yet groomed, going to the product with the most', () => {
    const a = st('a', 'Atlas', { sources: [source('a', 's1', false), source('a', 's2', true)] })
    const b = st('b', 'Börse', { sources: [source('b', 's3', false), source('b', 's4', false)] })
    expect(run([a, b]).rows).toEqual([{ kind: 'material', text: 'Three sources not yet groomed, in two products.', target: 'p:b' }])
    expect(run([a]).rows[0].text).toBe('One source not yet groomed in Atlas.')
  })
  it(`keeps to ${MAX_ROWS} rows, ${CHAIN_ROWS} more chains at most, so ended plans and the rest keep their room`, () => {
    const sts = Array.from({ length: 12 }, (_, n) => st(`p${n}`, `P${n}`, {
      items: [item(`p${n}`, `u${n}`, { horizon: 'month' }), item(`p${n}`, `w${n}`, { blockedBy: [`u${n}`] })],
      sources: [source(`p${n}`, `s${n}`, false)], plans: { week: plan('week', '2026-12-06'), month: plan('month', '2026-12-31') },
    }))
    const b = run(sts, '2026-12-13', '2026-12-01T00:00:00Z')
    expect(b.rows.length).toBe(MAX_ROWS)
    expect(b.rows.map(r => r.kind)).toEqual(['chain', 'chain', 'blocked', 'ended', 'material'])
    // The chains with no line of their own are counted in one.
    expect(b.rows[2].text).toBe('Nine items blocked this week in P3, P4 and 7 more.')
    expect(b.short).toBe('13 things to look at')
  })
  it('ranks chains by how many commitments wait, then by how many of them are This week', () => {
    const p = st('p', 'P', { items: [
      item('p', 'a', { horizon: 'month' }), item('p', 'a1', { blockedBy: ['a'] }), item('p', 'a2', { blockedBy: ['a'] }),
      item('p', 'b', { horizon: 'month' }), ...['b1', 'b2', 'b3'].map(id => item('p', id, { horizon: 'month', blockedBy: ['b'] })),
      item('p', 'c', { horizon: 'month' }), item('p', 'c1', { horizon: 'month', blockedBy: ['c'] }), item('p', 'c2', { horizon: 'month', blockedBy: ['c'] }),
    ] })
    expect(chains([p]).map(c => c.upstream.id)).toEqual(['b', 'a', 'c'])
  })
  it('counts in words up to ten, then in figures', () => {
    expect([count(0, 'item'), count(1, 'item'), count(2, 'item'), count(10, 'item'), count(11, 'item'), count(123, 'change')]).toEqual(['no items', 'one item', 'two items', 'ten items', '11 items', '123 changes'])
  })
})

describe('the last visit', () => {
  const t0 = '2026-12-12T08:00:00.000Z', at = (ms: number) => new Date(Date.parse(t0) + ms).toISOString()
  it('is none on a first load, and the same visit within half an hour of the last load', () => {
    const first = visit(null, t0)
    expect(first).toEqual({ since: null, keep: { before: null, last: t0 } })
    const again = visit(first.keep, at(VISIT_MS - 1))
    expect(again.since).toBeNull()
  })
  it('starts a new visit after half an hour, counting from where the last one ended', () => {
    const v1 = visit({ before: null, last: t0 }, at(VISIT_MS))
    expect(v1).toEqual({ since: t0, keep: { before: t0, last: at(VISIT_MS) } })
    // Reloads in the new visit keep counting from the same moment.
    expect(visit(v1.keep, at(VISIT_MS + 60_000)).since).toBe(t0)
  })
  it('reads only what it wrote: anything else is a first visit', () => {
    expect(parseVisits(JSON.stringify({ before: null, last: t0 }))).toEqual({ before: null, last: t0 })
    for (const raw of [null, '', 'not json', '{}', '{"last":"yesterday","before":null}', '{"last":"2026-12-12T08:00:00Z","before":7}']) expect(parseVisits(raw)).toBeNull()
  })
})
