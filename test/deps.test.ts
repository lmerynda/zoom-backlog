// Dependencies within and across products: refs, the route Follow blockers draws, and what finishing a blocker unlocks.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { Deps, hasRoute, isForeign, nameFrom, refTo, routeOf, targetOf, unlocks } from '../src/core/deps.ts'
import { brief, moves } from '../src/brief.ts'
import { stillTrue } from '../src/ui/unlock.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const st = (id: string, name: string, items: Item[]): ProductState =>
  ({ product: { id, name, vision: '', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes: [] })

const warehouse = (f: { design?: Partial<Item> } = {}) => st('wh', 'Warehouse Ops', [
  item('wh', 'design', { title: 'Design slotting', ...f.design }),
  item('wh', 'pick', { title: 'Automate pick lists', blockedBy: ['design'] }),
  item('wh', 'count', { title: 'Harden cycle counts for APAC', blockedBy: ['pick'] }),
  item('wh', 'aside', { title: 'Label printing', horizon: 'month' }),
])

describe('refs', () => {
  it('reads a bare id as its own product and a qualified one as another, and writes them back the same', () => {
    expect(targetOf('id', 'it-a1')).toEqual({ productId: 'id', id: 'it-a1' })
    expect(targetOf('id', 'atlas-payments/it-paym-1-1')).toEqual({ productId: 'atlas-payments', id: 'it-paym-1-1' })
    expect(refTo('id', { productId: 'id', id: 'x' })).toBe('x')
    expect(refTo('id', { productId: 'pay', id: 'x' })).toBe('pay/x')
    expect([isForeign('x'), isForeign('pay/x')]).toEqual([false, true])
  })
})

describe('the route Follow blockers draws', () => {
  it('is the whole chain from any stop: the first item to unblock, then everything waiting on it, upstream first', () => {
    const deps = new Deps([warehouse()])
    for (const from of ['design', 'pick', 'count']) {
      const r = routeOf(deps, deps.find('wh', from)!, false)
      expect(r.stops.map(s => s.dep.it.id), from).toEqual(['design', 'pick', 'count'])
      expect(r.stops.map(s => s.state)).toEqual(['ready', 'waiting', 'waiting'])
      expect(r.stops.map(s => s.depth)).toEqual([0, 1, 2])
      expect(r.first.map(d => d.it.title)).toEqual(['Design slotting'])
      expect(r.links).toEqual([[0, 1], [1, 2]])
      expect([r.commitments, r.others]).toEqual([2, 0])
    }
    expect(hasRoute(deps, deps.find('wh', 'aside')!)).toBe(false)
  })
  it('counts later work apart from commitments, and orders a stop by its longest run of links', () => {
    const p = st('p', 'P', [
      item('p', 'a'), item('p', 'b', { blockedBy: ['a'], horizon: '2027-Q3' }),
      item('p', 'c', { blockedBy: ['a', 'b'], horizon: 'later' }),
    ])
    const deps = new Deps([p]), r = routeOf(deps, deps.find('p', 'c')!, false)
    expect(r.stops.map(s => [s.dep.it.id, s.depth])).toEqual([['a', 0], ['b', 1], ['c', 2]])
    expect([r.commitments, r.others]).toEqual([0, 2])
  })
  it('leaves finished work out: a done blocker neither locks nor starts a route', () => {
    const deps = new Deps([warehouse({ design: { status: 'done' } })])
    const r = routeOf(deps, deps.find('wh', 'count')!, false)
    expect(r.stops.map(s => s.dep.it.id)).toEqual(['pick', 'count'])
    expect(r.first.map(d => d.it.id)).toEqual(['pick'])
  })
  it('stays in its product and names the links that leave it; across products it follows them', () => {
    const pay = st('pay', 'Payments', [item('pay', 'ledger', { title: 'Ledger API' })])
    const idn = st('idn', 'Identity', [item('idn', 'token', { title: 'Pilot token exchange', horizon: 'month', blockedBy: ['pay/ledger'] }), item('idn', 'sso', { blockedBy: ['token'] })])
    const deps = new Deps([pay, idn])
    const inside = routeOf(deps, deps.find('idn', 'sso')!, false)
    expect(inside.stops.map(s => s.dep.it.id)).toEqual(['token', 'sso'])
    expect(inside.stops[0].state).toBe('waiting')
    expect(inside.beyond.map(b => [b.stop.it.id, b.way, nameFrom('idn', b.other)])).toEqual([['token', 'waits', 'Payments: Ledger API']])
    const across = routeOf(deps, deps.find('idn', 'sso')!, true)
    expect(across.stops.map(s => s.dep.it.id)).toEqual(['ledger', 'token', 'sso'])
    expect(across.beyond).toEqual([])
    expect(deps.standing('idn', 'token').waitsOn.map(d => d.it.id)).toEqual(['ledger'])
    // From Payments' side, the item it blocks is a link leaving the product.
    expect(routeOf(deps, deps.find('pay', 'ledger')!, false).beyond.map(b => [b.way, b.other.it.id])).toEqual([['blocks', 'token']])
  })
  it('ends at a cycle instead of looping', () => {
    const p = st('p', 'P', [item('p', 'a', { blockedBy: ['b'] }), item('p', 'b', { blockedBy: ['a'] }), item('p', 'c', { blockedBy: ['a'] })])
    const deps = new Deps([p])
    const r = routeOf(deps, deps.find('p', 'c')!, false)
    expect(r.stops.length).toBeLessThanOrEqual(3)
  })
})

describe('the disappearing lock', () => {
  it('opens the lock of a waiting item with nothing else open, and keeps the others shut with what they still wait on', () => {
    const before = warehouse()
    const after = st('wh', 'Warehouse Ops', before.items.map(i => (i.id === 'design' ? { ...i, status: 'done' as const } : i)))
    const u = unlocks(new Deps([before]), new Deps([after]), [after])
    expect(u.map(x => [x.blocker.it.title, x.opened.map(d => d.it.title), x.still.map(s => s.dep.it.title)]))
      .toEqual([['Design slotting', ['Automate pick lists'], []]])
  })
  it('keeps a lock shut while a second prerequisite, in another product, is open', () => {
    const pay = st('pay', 'Payments', [item('pay', 'ledger')])
    const was = st('idn', 'Identity', [item('idn', 'keys'), item('idn', 'token', { blockedBy: ['keys', 'pay/ledger'] })])
    const now = st('idn', 'Identity', [item('idn', 'keys', { status: 'done' }), was.items[1]])
    const [u] = unlocks(new Deps([pay, was]), new Deps([pay, now]), [pay, now])
    expect(u.opened).toEqual([])
    expect(u.still.map(s => [s.dep.it.id, s.waitsOn.map(w => w.it.id)])).toEqual([['token', ['ledger']]])
  })
  it('holds what it said only while it is true: an Undo of the Mark done makes "can start now" false', () => {
    const before = warehouse()
    const after = st('wh', 'Warehouse Ops', before.items.map(i => (i.id === 'design' ? { ...i, status: 'done' as const } : i)))
    const u = unlocks(new Deps([before]), new Deps([after]), [after])
    expect(stillTrue(u, new Deps([after]))).toBe(true)
    // Undo: the blocker is open again, and the item it opened waits on it again.
    expect(stillTrue(u, new Deps([before]))).toBe(false)
    // The opened item gained another open blocker, or was finished meanwhile: no longer "can start now".
    const more = st('wh', 'Warehouse Ops', after.items.map(i => (i.id === 'pick' ? { ...i, blockedBy: [...i.blockedBy, 'aside'] } : i)))
    expect(stillTrue(u, new Deps([more]))).toBe(false)
    expect(stillTrue(u, new Deps([st('wh', 'Warehouse Ops', after.items.map(i => (i.id === 'pick' ? { ...i, status: 'done' as const } : i)))]))).toBe(false)
    expect(stillTrue([], new Deps([]))).toBe(true)
  })
  it('says nothing for a drop, an item already done, or a blocker nothing waits on', () => {
    const before = warehouse()
    const dropped = st('wh', 'Warehouse Ops', before.items.map(i => (i.id === 'design' ? { ...i, status: 'dropped' as const } : i.id === 'aside' ? { ...i, status: 'done' as const } : i)))
    expect(unlocks(new Deps([before]), new Deps([dropped]), [dropped])).toEqual([])
  })
})

describe('the brief across products', () => {
  it('follows a commitment to the team it waits on', () => {
    const pay = st('pay', 'Atlas Payments', [item('pay', 'ledger', { title: 'Document ledger', horizon: 'later' })])
    const idn = st('idn', 'Atlas Identity', [item('idn', 'token', { title: 'Pilot token exchange', horizon: 'month', blockedBy: ['pay/ledger'] })])
    const deps = new Deps([pay, idn])
    expect(moves([pay, idn], deps).map(c => [c.upstream.id, c.opens.map(w => w.id), c.waiting.map(w => w.id)])).toEqual([['ledger', ['token'], ['token']]])
    const b = brief([pay.product, idn.product], new Map([[pay.product.id, pay], [idn.product.id, idn]]), deps, '2026-12-13', null)
    expect(b.headline).toBe('Finish "Document ledger" in Atlas Payments. Its one near-term commitment could start at once, in Atlas Identity.')
  })
})
