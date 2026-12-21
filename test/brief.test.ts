// The weekly brief: what the portfolio says first, from the backlogs alone, every figure one the other views agree with.
import { describe, expect, it } from 'vitest'
import type { Change, HorizonPlan, Item, ProductState, SourceMeta } from '../src/core/types.ts'
import { Deps } from '../src/core/deps.ts'
import { basisText, blockedGroups, brief, count, MAX_ROWS, MOVE_ROWS, moves, moveText, parseVisits, riskText, visit, VISIT_MS } from '../src/brief.ts'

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
  brief(sts.map(s => s.product), new Map(sts.map(s => [s.product.id, s])), new Deps(sts), date, since)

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
    const b = brief([], new Map(), new Deps([]), '2026-12-13', null)
    expect([b.headline, b.rows.length, b.follow, b.short]).toEqual(['No products yet.', 0, null, 'All clear'])
  })
  it('leads with the move that frees the most, its populations stated, then the week\'s risk whole, then the next move', () => {
    const ops = st('w', 'Warehouse Ops', { items: [
      item('w', 'slotting', { title: 'Design slotting', horizon: 'later' }),
      item('w', 'zones', { title: 'Zone map', horizon: 'month', blockedBy: ['slotting'] }),
      item('w', 'pick', { blockedBy: ['zones'] }), item('w', 'pack', { blockedBy: ['slotting'] }),
      item('w', 'other', { blockedBy: ['x'] }), item('w', 'x', { title: 'Löschen', horizon: 'month' }),
    ] })
    const b = run([ops])
    // zones and pack wait on slotting alone; pick waits on it through zones.
    expect(b.headline).toBe('Finish "Design slotting" in Warehouse Ops. Two of three near-term commitments would become ready, in Warehouse Ops.')
    expect(b.basis).toBe('Ranked by the near-term work it frees, not by value or urgency.')
    expect(b.follow).toEqual({ target: 'i:w:slotting', title: 'Design slotting', across: false })
    expect(b.rows).toEqual([
      { kind: 'risk', text: 'Three This week items are blocked, in one product, and one This month item. They trace back to two items that wait on nothing open.', target: null },
      { kind: 'move', text: '"Löschen" in Warehouse Ops: its one near-term commitment would become ready.', target: 'i:w:x' },
    ])
    expect(b.risk.week.map(r => r.id)).toEqual(['pick', 'pack', 'other'])
    expect(b.short).toBe('3 blocked this week')
    expect(b.calm).toBe(false)
  })
  it('opens the risk, an aggregate, to its whole population by team: as many as it counts, each with what it waits on', () => {
    // Review 3, flaw 11: the row went to its first weekly item, an arbitrary destination for 11 + 17 commitments.
    const a = st('a', 'Atlas Ä', { items: [item('a', 'up', { horizon: 'later' }), item('a', 'w1', { blockedBy: ['up'] }), item('a', 'm1', { horizon: 'month', blockedBy: ['b/far'] })] })
    const b2 = st('b', 'Börse', { items: [item('b', 'far', { title: 'Far ledger', horizon: '2027-Q1' }), item('b', 'w2', { blockedBy: ['far'] }), item('b', 'w3', { blockedBy: ['far', 'a/up'] }), item('b', 'free')] })
    const r = run([a, b2])
    expect(r.rows.find(x => x.kind === 'risk')?.target).toBeNull()
    const g = blockedGroups(r.risk, new Deps([a, b2]))
    expect(g.map(x => [x.product, x.week, x.month])).toEqual([['Börse', 2, 0], ['Atlas Ä', 1, 1]])
    expect(g.flatMap(x => x.items).length).toBe(r.risk.week.length + r.risk.month.length)
    expect(g[0].items.map(x => [x.ref.id, x.waitsOn.map(w => `${w.productId}/${w.id}`)])).toEqual([['w2', ['b/far']], ['w3', ['b/far', 'a/up']]])
    expect(g[1].items.map(x => x.ref.id)).toEqual(['w1', 'm1'])
    expect(blockedGroups({ week: [], month: [], moves: 0 }, new Deps([]))).toEqual([])
  })
  it('puts the move that lets the most start at once ahead of the one the most wait on', () => {
    // Astra's Atlas: Harden tokens holds five commitments but frees one; Design slotting holds four and frees three.
    const ds = st('ds', 'Design System', { items: [
      item('ds', 'tokens', { title: 'Harden tokens', horizon: 'month' }), item('ds', 'other', { horizon: 'later' }),
      item('ds', 't1', { blockedBy: ['tokens'] }), ...['t2', 't3', 't4', 't5'].map(id => item('ds', id, { horizon: 'month', blockedBy: ['tokens', 'other'] })),
    ] })
    const wh = st('wh', 'Warehouse Ops', { items: [
      item('wh', 'slotting', { title: 'Design slotting', horizon: 'month' }), item('wh', 'labels', { horizon: 'later' }),
      ...['s1', 's2', 's3'].map(id => item('wh', id, { blockedBy: ['slotting'] })), item('wh', 's4', { blockedBy: ['slotting', 'labels'] }),
    ] })
    const ms = moves([ds, wh], new Deps([ds, wh]))
    expect(ms.map(m => [m.upstream.title, m.opens.length, m.waiting.length])).toEqual([['Design slotting', 3, 4], ['Harden tokens', 1, 5], ['other', 0, 4], ['labels', 0, 1]])
    expect(run([ds, wh]).headline.startsWith('Finish "Design slotting"')).toBe(true)
  })
  it('counts what waits on finished work as free, leaves later items out, and names a cycle as risk with no move', () => {
    const p = st('p', 'P', { items: [
      item('p', 'done', { status: 'done' }), item('p', 'a', { blockedBy: ['done'] }),
      item('p', 'later', { horizon: 'later', blockedBy: ['up'] }), item('p', 'up', { horizon: 'later' }),
      item('p', 'c1', { blockedBy: ['c2'] }), item('p', 'c2', { blockedBy: ['c1'] }),
    ] })
    expect(moves([p], new Deps([p]))).toEqual([])
    const b = run([p])
    expect([b.headline, b.rows, b.follow, b.short, b.calm]).toEqual(['Two This week items are blocked, in one product.', [], null, '2 blocked this week', false])
  })
  it('names several products in one sentence, and a move that frees nothing yet', () => {
    const r = (product: string, id: string) => ({ productId: product, product, id, title: id, horizon: 'week' as const })
    const m = { upstream: { productId: 'd', product: 'Design', id: 'u', title: 'Tokens', horizon: 'month' as const }, opens: [r('A', 'a'), r('B', 'b'), r('C', 'c')], waiting: [r('A', 'a'), r('B', 'b'), r('C', 'c')], later: 0 }
    expect(moveText(m, true)).toBe('Finish "Tokens" in Design. All three near-term commitments waiting on it would become ready, in three products.')
    expect(moveText({ ...m, opens: [] }, false)).toBe('"Tokens" in Design: three near-term commitments wait on it, though each waits on other open work too.')
    expect(moveText({ ...m, opens: [] }, true)).toBe('Start "Tokens" in Design. Three near-term commitments wait on it, though each waits on other open work too.')
    expect(moveText({ ...m, opens: [r('A', 'a'), r('B', 'b')] }, false)).toBe('"Tokens" in Design: two of three near-term commitments would become ready.')
    expect(moveText({ ...m, opens: [r('A', 'a'), r('B', 'b')], waiting: [r('A', 'a'), r('B', 'b')] }, false)).toBe('"Tokens" in Design: both near-term commitments waiting on it would become ready.')
  })
  it('states the later roadmap items apart from the near-term commitments, as What opens up? counts them', () => {
    // Review 4, flaw 4: "four wait on it in all" and "8 downstream" described two populations without saying so.
    const wh = st('wh', 'Warehouse Ops', { items: [
      item('wh', 'design', { title: 'Design slotting' }), item('wh', 'pick', { blockedBy: ['design'] }), item('wh', 'count', { blockedBy: ['pick'] }),
      item('wh', 'push', { horizon: 'month', blockedBy: ['design'] }), item('wh', 'q2', { horizon: '2027-Q2', blockedBy: ['count'] }), item('wh', 'q3', { horizon: '2027-Q3', blockedBy: ['push'] }),
    ] })
    const b = run([wh])
    expect(b.headline).toBe('Finish "Design slotting" in Warehouse Ops. Two of three near-term commitments would become ready, in Warehouse Ops. Two later roadmap items are also affected.')
    expect(moves([wh], new Deps([wh]))[0].later).toBe(2)
    expect(moveText({ ...moves([wh], new Deps([wh]))[0], later: 1 }, true).endsWith('One later roadmap item is also affected.')).toBe(true)
  })
  it('says what the ranking rests on, and names the move itself and each of its commitments that sit in plans that ended', () => {
    const r = (product: string, horizon: 'week' | 'month') => ({ productId: product, product, id: product + horizon, title: `${product.toUpperCase()} ${horizon}`, horizon })
    const m = { upstream: r('a', 'month'), opens: [r('a', 'week')], waiting: [r('a', 'week'), r('b', 'week'), r('b', 'month'), r('c', 'week')], later: 0 }
    const states = new Map([
      ['a', st('a', 'A', { plans: { week: plan('week', '2026-12-06'), month: plan('month', '2026-12-31') } })],
      ['b', st('b', 'B', { plans: { week: plan('week', '2026-12-05'), month: plan('month', '2026-12-31') } })],
      ['c', st('c', 'C', { plans: { week: null, month: null } })],
    ])
    // Review 5, flaw 5: "two of them" made the reader work out which two; each is named, the current ones never.
    expect(basisText(m, states, '2026-12-14')).toBe('Ranked by the near-term work it frees, not by value or urgency. Timing needs confirmation: A week and B week sit in plans that ended, the oldest 5 Dec.')
    expect(basisText({ ...m, waiting: [r('a', 'week')] }, states, '2026-12-14')).toBe('Ranked by the near-term work it frees, not by value or urgency. Timing needs confirmation: A week sits in a plan that ended 6 Dec.')
    // The move's own item in an ended plan is named first, as itself.
    expect(basisText({ ...m, upstream: r('a', 'week') }, states, '2026-12-14')).toBe('Ranked by the near-term work it frees, not by value or urgency. Timing needs confirmation: A week itself, A week and B week sit in plans that ended, the oldest 5 Dec.')
    expect(basisText({ ...m, upstream: r('b', 'week'), waiting: [r('b', 'month')] }, states, '2026-12-14')).toBe('Ranked by the near-term work it frees, not by value or urgency. Timing needs confirmation: B week itself sits in a plan that ended 5 Dec.')
    // A 200% band's one short line counts them, its first investigation naming each.
    expect(basisText({ ...m, upstream: r('a', 'week') }, states, '2026-12-14', true)).toBe('Ranked by the near-term work it frees, not by value or urgency. Timing needs confirmation for three of these: plans that ended, the oldest 5 Dec.')
    expect(basisText({ ...m, waiting: [r('a', 'week')] }, states, '2026-12-14', true)).toBe('Ranked by the near-term work it frees, not by value or urgency. Timing needs confirmation for one of these: a plan that ended 6 Dec.')
    // On its last day a plan is current.
    expect(basisText(m, states, '2026-12-05')).toBe('Ranked by the near-term work it frees, not by value or urgency.')
  })
  it('says the risk whole, This month alone, and one item in the singular', () => {
    const w = (p: string) => ({ productId: p, product: p, id: p, title: p, horizon: 'week' as const }), m = (p: string) => ({ ...w(p), horizon: 'month' as const })
    expect(riskText({ week: [], month: [m('A'), m('B')], moves: 1 })).toBe('No This week item is blocked; two This month items are, in two products. They trace back to one item that waits on nothing open.')
    expect(riskText({ week: [w('A')], month: [], moves: 1 })).toBe('One This week item is blocked, in one product. It traces back to one item that waits on nothing open.')
    expect(run([st('a', 'A', { items: [item('a', 'u', { horizon: 'later' }), item('a', 'm', { horizon: 'month', blockedBy: ['u'] })] })]).short).toBe('1 blocked this month')
  })
  it('groups ended plans into one line per horizon, going to the oldest', () => {
    const sts = ['a', 'b', 'c'].map((id, n) => st(id, id.toUpperCase(), { plans: { week: plan('week', n ? '2026-12-06' : '2026-12-05'), month: plan('month', '2026-12-31') } }))
    const b = run(sts)
    // An aggregate: it opens every ended plan, the oldest first, never one of them (review 4, flaw 8).
    expect(b.rows).toEqual([{ kind: 'ended', text: 'The This week plans in three products ended, the oldest 5 Dec, and each needs a new one.', target: null }])
    expect(b.populations.ended.map(e => [e.productId, e.horizon, e.to])).toEqual([['a', 'week', '2026-12-05'], ['b', 'week', '2026-12-06'], ['c', 'week', '2026-12-06']])
    expect(b.calm).toBe(false)
    expect(b.headline).toBe('Nothing is blocked today.')
    expect(b.short).toBe('3 plans ended')
    const one = run([st('a', 'Atlas', { plans: { week: null, month: plan('month', '2026-12-12') } })])
    expect(one.rows[0].text).toBe("Atlas's This month plan ended 12 Dec, and it needs a new one.")
    expect(one.short).toBe('1 plan ended')
    // On its last day a plan is current.
    expect(run([st('a', 'A', { plans: { week: plan('week', '2026-12-13'), month: null } })]).calm).toBe(true)
  })
  it("counts the groomer's changes after the last visit, never the user's, and none on a first visit", () => {
    const a = st('a', 'Atlas', { changes: [change(1, '2026-12-10T08:00:00Z'), change(2, '2026-12-12T09:00:00Z'), change(3, '2026-12-12T10:00:00Z', 'user')] })
    const b = st('b', 'Börse', { changes: [change(1, '2026-12-12T11:00:00Z'), change(2, '2026-12-12T12:00:00Z')] })
    const after = run([a, b], '2026-12-13', '2026-12-11T00:00:00Z')
    expect(after.rows).toEqual([{ kind: 'changes', text: 'The groomer made three changes since your last visit, in two products.', target: null }])
    // Each product lists the very changes it counts, oldest first, from the visit the brief says.
    expect(after.populations.changes.map(f => [f.productId, f.changes.map(c => c.at)])).toEqual([['b', ['2026-12-12T11:00:00Z', '2026-12-12T12:00:00Z']], ['a', ['2026-12-12T09:00:00Z']]])
    expect(after.since).toBe('2026-12-11T00:00:00Z')
    expect(run([a, b], '2026-12-13', null).rows).toEqual([])
    expect(run([a, b], '2026-12-13', null).populations.changes).toEqual([])
    // Changes and material alone leave the day calm: worth a look, not a worry.
    expect(run([a, b], '2026-12-13', '2026-12-11T00:00:00Z').calm).toBe(true)
  })
  it('counts material not yet groomed, opening every such source', () => {
    const a = st('a', 'Atlas', { sources: [source('a', 's1', false), source('a', 's2', true)] })
    const b = st('b', 'Börse', { sources: [source('b', 's3', false), source('b', 's4', false)] })
    expect(run([a, b]).rows).toEqual([{ kind: 'material', text: 'Three sources not yet groomed, in two products.', target: null }])
    expect(run([a, b]).populations.material.map(u => u.sourceId).sort()).toEqual(['s1', 's3', 's4'])
    expect(run([a]).rows[0].text).toBe('One source not yet groomed in Atlas.')
  })
  it(`keeps to ${MAX_ROWS} rows, ${MOVE_ROWS} more moves at most, the risk counted whole however many moves there are`, () => {
    const sts = Array.from({ length: 12 }, (_, n) => st(`p${n}`, `P${n}`, {
      items: [item(`p${n}`, `u${n}`, { horizon: 'month' }), item(`p${n}`, `w${n}`, { blockedBy: [`u${n}`] })],
      sources: [source(`p${n}`, `s${n}`, false)], plans: { week: plan('week', '2026-12-06'), month: plan('month', '2026-12-31') },
    }))
    const b = run(sts, '2026-12-13', '2026-12-01T00:00:00Z')
    expect(b.rows.map(r => r.kind)).toEqual(['risk', 'move', 'move', 'ended', 'material'])
    expect(b.rows[0].text).toBe('12 This week items are blocked, in 12 products. They trace back to 12 items that wait on nothing open.')
    expect(b.short).toBe('12 blocked this week')
    expect(b.rows.length).toBeLessThanOrEqual(MAX_ROWS)
  })
  it('ranks moves by how many can start at once, then how many of them are This week', () => {
    const p = st('p', 'P', { items: [
      item('p', 'a', { horizon: 'month' }), item('p', 'a1', { blockedBy: ['a'] }), item('p', 'a2', { blockedBy: ['a'] }),
      item('p', 'b', { horizon: 'month' }), ...['b1', 'b2', 'b3'].map(id => item('p', id, { horizon: 'month', blockedBy: ['b'] })),
      item('p', 'c', { horizon: 'month' }), item('p', 'c1', { horizon: 'month', blockedBy: ['c'] }), item('p', 'c2', { horizon: 'month', blockedBy: ['c'] }),
    ] })
    expect(moves([p], new Deps([p])).map(c => c.upstream.id)).toEqual(['b', 'a', 'c'])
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
