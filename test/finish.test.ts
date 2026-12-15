// The completion policy: whether an item can be finished, what finishing it releases, and the change each answer sends.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { Deps, unlocks } from '../src/core/deps.ts'
import { finishRequest, finishing, overrideReason } from '../src/core/finish.ts'
import { opensOf } from '../src/core/opens.ts'
import { releaseWords, stillTrue, unlockWords } from '../src/ui/unlock.ts'
import { opensWords } from '../src/ui/opens.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const st = (id: string, name: string, items: Item[]): ProductState =>
  ({ product: { id, name, vision: '', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes: [] })
const titles = (ds: { it: Item }[]) => ds.map(d => d.it.title)

// Identity's Pilot token exchange, as the seed has it: it waits on a Document passkeys of its own and on Atlas Payments'
// Document ledger; Platform Core's Roll out job scheduler waits on it alone.
const atlas = (keys: Partial<Item> = {}, ledger: Partial<Item> = {}) => [
  st('idn', 'Atlas Identity', [
    item('idn', 'keys', { title: 'Document passkeys', ...keys }),
    item('idn', 'pilot', { title: 'Pilot token exchange', horizon: 'month', blockedBy: ['keys', 'pay/ledger'] }),
  ]),
  st('pay', 'Atlas Payments', [item('pay', 'ledger', { title: 'Document ledger', horizon: 'month', ...ledger })]),
  st('core', 'Platform Core', [
    item('core', 'sched', { title: 'Roll out job scheduler', horizon: 'month', blockedBy: ['idn/pilot'] }),
    item('core', 'gate', { title: 'Gate the scheduler', blockedBy: ['sched', 'idn/keys'] }),
  ]),
]
const of = (states: ProductState[], pid: string, id: string) => { const deps = new Deps(states); return { deps, d: deps.find(pid, id)! } }

describe('whether an item can be finished', () => {
  it('lets an item with no prerequisites be marked done, and names what it releases', () => {
    const { deps, d } = of([st('a', 'A', [item('a', 'x', { title: 'Żółć ✓' }), item('a', 'y', { blockedBy: ['x'] })])], 'a', 'x')
    const f = finishing(deps, d)
    expect(f.kind).toBe('free')
    expect(f.kind === 'free' && titles(f.releases)).toEqual(['y'])
    expect(finishRequest(d, f, false)?.reason).toBe('Marked "Żółć ✓" done')
  })

  it('lets an item be marked done once every prerequisite is done or dropped', () => {
    const { deps, d } = of(atlas({ status: 'done' }, { status: 'dropped' }), 'idn', 'pilot')
    const f = finishing(deps, d)
    expect(f.kind).toBe('free')
    expect(f.kind === 'free' && titles(f.releases)).toEqual(['Roll out job scheduler'])
    expect(finishRequest(d, f, false)?.ops).toEqual([{ op: 'item.update', id: 'pilot', before: { status: 'open' }, after: { status: 'done' } }])
  })

  it('holds an item that waits on one open prerequisite: no ordinary Mark done, only the override naming it', () => {
    const { deps, d } = of(atlas({}, { status: 'done' }), 'idn', 'pilot')
    const f = finishing(deps, d)
    expect(f.kind).toBe('held')
    expect(f.kind === 'held' && titles(f.waitsOn)).toEqual(['Document passkeys'])
    expect(finishRequest(d, f, false)).toBeNull()
    expect(finishRequest(d, f, true)?.reason).toBe('Recorded "Pilot token exchange" complete with open prerequisites: Document passkeys')
  })

  it('holds an item on an open prerequisite in another product, named with its product', () => {
    const { deps, d } = of(atlas({ status: 'done' }), 'idn', 'pilot')
    const f = finishing(deps, d)
    expect(f.kind === 'held' && titles(f.waitsOn)).toEqual(['Document ledger'])
    expect(finishRequest(d, f, true)?.reason).toBe('Recorded "Pilot token exchange" complete with open prerequisites: Atlas Payments: Document ledger')
  })

  it('names every open prerequisite of the override, its own product first as the item names them', () => {
    const { deps, d } = of(atlas(), 'idn', 'pilot')
    const f = finishing(deps, d)
    expect(f.kind === 'held' && titles(f.waitsOn)).toEqual(['Document passkeys', 'Document ledger'])
    expect(f.kind === 'held' && titles(f.releases)).toEqual(['Roll out job scheduler'])
    expect(f.kind === 'held' && f.still.map(s => [s.dep.it.title, titles(s.on)])).toEqual([['Gate the scheduler', ['Roll out job scheduler', 'Document passkeys']]])
  })

  it('says a finished or dropped item has nothing to finish, and sends nothing for it', () => {
    for (const status of ['done', 'dropped'] as const) {
      const { deps, d } = of(atlas({ status }), 'idn', 'keys')
      expect(finishing(deps, d)).toEqual({ kind: 'closed' })
      expect(finishRequest(d, finishing(deps, d), true)).toBeNull()
    }
  })

  it('holds both items of a cycle (the server refuses one, an old log may hold it) and terminates', () => {
    const { deps, d } = of([st('a', 'A', [item('a', 'x', { blockedBy: ['y'] }), item('a', 'y', { blockedBy: ['x'] })])], 'a', 'x')
    const f = finishing(deps, d)
    expect(f.kind).toBe('held')
    expect(f.kind === 'held' && titles(f.waitsOn)).toEqual(['y'])
    expect(f.kind === 'held' && titles(f.releases)).toEqual(['y'])
  })

  it('forecasts exactly what the unlock line says after the override is made', () => {
    const before = atlas()
    const { deps, d } = of(before, 'idn', 'pilot')
    const f = finishing(deps, d)
    const after = before.map(s => (s.product.id === 'idn' ? { ...s, items: s.items.map(i => (i.id === 'pilot' ? { ...i, status: 'done' as const } : i)) } : s))
    const now = new Deps(after)
    const [u] = unlocks(deps, now, after)
    expect(titles(u.opened)).toEqual(f.kind === 'held' ? titles(f.releases) : [])
    // Further on (Gate the scheduler) the forecast keeps waiting; the line speaks only for what waited on it directly.
    expect(u.still).toEqual([])
    expect(titles(u.overrode)).toEqual(['Document passkeys', 'Document ledger'])
    expect(titles(opensOf(now, now.find('idn', 'pilot')!).overrode)).toEqual(['Document passkeys', 'Document ledger'])
  })

  it('says nothing was overridden for an item finished in order, or not finished', () => {
    const { deps } = of(atlas({ status: 'done' }, { status: 'done' }), 'idn', 'pilot')
    expect(opensOf(deps, deps.find('idn', 'pilot')!).overrode).toEqual([])
    const open = of(atlas(), 'idn', 'pilot')
    expect(opensOf(open.deps, open.d).overrode).toEqual([])
  })

  it('names many prerequisites as a list', () => {
    const { deps, d } = of([st('a', 'A', [item('a', 'x', { blockedBy: ['p1', 'p2', 'p10'] }), item('a', 'p1'), item('a', 'p2'), item('a', 'p10')])], 'a', 'x')
    const f = finishing(deps, d)
    expect(f.kind === 'held' && overrideReason(d, f.waitsOn)).toBe('Recorded "x" complete with open prerequisites: p1, p2 and p10')
  })
})

describe('what the views say once an item is marked done anyway', () => {
  const overridden = () => {
    const before = atlas()
    const after = before.map(s => (s.product.id === 'idn' ? { ...s, items: s.items.map(i => (i.id === 'pilot' ? { ...i, status: 'done' as const } : i)) } : s))
    return { was: new Deps(before), now: new Deps(after), after }
  }
  it('the unlock line names the release and the prerequisites still open, never the release alone', () => {
    const { was, now, after } = overridden()
    expect(unlockWords(unlocks(was, now, after))).toBe('Platform Core: Roll out job scheduler is ready now. Pilot token exchange is recorded complete with open prerequisites: Document passkeys and Atlas Payments: Document ledger are still open.')
  })
  it('the Undo notice, which names the item and how it was recorded, says the release and what it went past without naming it again', () => {
    const { was, now, after } = overridden()
    expect(releaseWords(unlocks(was, now, after))).toBe('Platform Core: Roll out job scheduler is ready now. Document passkeys and Atlas Payments: Document ledger are still open.')
    expect(releaseWords([])).toBeNull()
  })
  it('the line stops being true once a prerequisite it names as open is finished', () => {
    const { was, now, after } = overridden()
    const us = unlocks(was, now, after)
    expect(stillTrue(us, now)).toBe(true)
    const keysDone = after.map(s => (s.product.id === 'idn' ? { ...s, items: s.items.map(i => (i.id === 'keys' ? { ...i, status: 'done' as const } : i)) } : s))
    expect(stillTrue(us, new Deps(keysDone))).toBe(false)
  })
  it('What opens up? says it was marked done anyway, with one prerequisite as with two', () => {
    const { now } = overridden()
    expect(opensWords(opensOf(now, now.find('idn', 'pilot')!))).toBe('Pilot token exchange is recorded complete with open prerequisites: Document passkeys and Document ledger (Atlas Payments) are still open. The change log keeps it as an exception. One commitment is ready now, in Platform Core. Gate the scheduler (Platform Core) still waits on Roll out job scheduler (Platform Core) and Document passkeys.')
    const one = new Deps(atlas({}, { status: 'done' }).map(s => (s.product.id === 'idn' ? { ...s, items: s.items.map(i => (i.id === 'pilot' ? { ...i, status: 'done' as const } : i)) } : s)))
    expect(opensWords(opensOf(one, one.find('idn', 'pilot')!))).toMatch(/^Pilot token exchange is recorded complete with open prerequisites: Document passkeys is still open\./)
  })
})
