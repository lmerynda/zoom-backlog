// What opens up: the immediate release of finishing an item, the work that still waits and on what, what the item itself
// waits on, and the same answer read again once it is marked done.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { Deps, routeOf } from '../src/core/deps.ts'
import { hasOpens, opensOf } from '../src/core/opens.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const st = (id: string, name: string, items: Item[]): ProductState =>
  ({ product: { id, name, vision: '', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes: [] })

// Atlas's Design slotting, as the seed has it: three commitments in three teams wait on it alone; one more waits on the
// first of them; and later work further on.
const atlas = (design: Partial<Item> = {}) => [
  st('wh', 'Warehouse Ops', [
    item('wh', 'design', { title: 'Design slotting', ...design }),
    item('wh', 'pick', { title: 'Automate pick lists', blockedBy: ['design'] }),
    item('wh', 'count', { title: 'Harden cycle counts for APAC', blockedBy: ['pick'] }),
    item('wh', 'later', { title: 'Roll out dock scheduling', horizon: '2027-Q2', blockedBy: ['count'] }),
  ]),
  st('mob', 'Mobile', [item('mob', 'push', { title: 'Automate push permissions', horizon: 'month', blockedBy: ['wh/design'] })]),
  st('api', 'Partner API', [
    item('api', 'hooks', { title: 'Pilot webhooks', horizon: 'month', blockedBy: ['wh/design'] }),
    item('api', 'rest', { title: 'Design REST v2', horizon: 'month' }),
    item('api', 'replay', { title: 'Replay webhooks', horizon: '2027-Q1', blockedBy: ['hooks', 'rest'] }),
  ]),
]

describe('what finishing an item opens', () => {
  it('names the immediate release apart from the work that still waits, across products', () => {
    const deps = new Deps(atlas())
    const o = opensOf(deps, deps.find('wh', 'design')!)
    expect(o.finished).toBe(false)
    expect(o.ready.map(s => s.dep.it.title)).toEqual(['Automate pick lists', 'Automate push permissions', 'Pilot webhooks'])
    expect(o.teams).toEqual(['wh', 'mob', 'api'])
    expect(o.waiting.map(s => [s.dep.it.title, s.tier, s.stillOn.map(d => d.it.title)])).toEqual([
      ['Harden cycle counts for APAC', 2, ['Automate pick lists']],
      ['Replay webhooks', 2, ['Pilot webhooks', 'Design REST v2']],
      ['Roll out dock scheduling', 3, ['Harden cycle counts for APAC']],
    ])
    expect(o.after.length).toBe(6)
    expect(o.before).toEqual([])
  })

  it('counts the commitments downstream as the route through the same item counts them', () => {
    const deps = new Deps(atlas())
    const d = deps.find('wh', 'design')!
    expect(opensOf(deps, d).commitments).toBe(4)
    expect(routeOf(deps, d, true).commitments).toBe(4)
  })

  it('says what the item itself waits on, all of it required, and nothing ready while one prerequisite stays open', () => {
    const deps = new Deps(atlas())
    const o = opensOf(deps, deps.find('api', 'rest')!)
    expect(o.ready).toEqual([])
    expect(o.waiting.map(s => [s.dep.it.title, s.stillOn.map(d => d.it.title)])).toEqual([['Replay webhooks', ['Pilot webhooks']]])
    const r = opensOf(deps, deps.find('api', 'replay')!)
    expect(r.before.map(s => [s.dep.it.title, s.tier, s.fate])).toEqual([
      ['Design REST v2', -1, 'ready'], ['Pilot webhooks', -1, 'waiting'], ['Design slotting', -2, 'ready'],
    ])
    expect(r.after).toEqual([])
  })

  it('reads the same once the item is done: the forecast is what is, and its upstream is gone', () => {
    const deps = new Deps(atlas({ status: 'done' }))
    const o = opensOf(deps, deps.find('wh', 'design')!)
    expect(o.finished).toBe(true)
    expect(o.ready.map(s => s.dep.it.title)).toEqual(['Automate pick lists', 'Automate push permissions', 'Pilot webhooks'])
    expect(o.waiting.map(s => s.dep.it.title)).toEqual(['Harden cycle counts for APAC', 'Replay webhooks', 'Roll out dock scheduling'])
    expect(o.links.filter(([b]) => b.it.id === 'design').map(([, w]) => w.it.id).sort()).toEqual(['hooks', 'pick', 'push'])
  })

  it('leaves out finished and dropped work downstream, and a dropped prerequisite no longer holds anything', () => {
    const states = atlas()
    states[0].items[1].status = 'done'
    states[2].items[1].status = 'dropped'
    const deps = new Deps(states)
    const o = opensOf(deps, deps.find('api', 'hooks')!)
    expect(o.ready.map(s => s.dep.it.title)).toEqual(['Replay webhooks'])
    const d = opensOf(deps, deps.find('wh', 'design')!)
    expect(d.after.map(s => s.dep.it.title)).not.toContain('Automate pick lists')
  })

  it('has nothing to show for an item nothing open waits on and that waits on nothing open, and survives a cycle', () => {
    const deps = new Deps(atlas())
    expect(hasOpens(deps, deps.find('wh', 'later')!)).toBe(true)
    const lone = new Deps([st('x', 'X', [item('x', 'a')])])
    expect(hasOpens(lone, lone.find('x', 'a')!)).toBe(false)
    const loop = new Deps([st('x', 'X', [item('x', 'a', { blockedBy: ['b'] }), item('x', 'b', { blockedBy: ['a'] })])])
    const o = opensOf(loop, loop.find('x', 'a')!)
    expect(o.after.map(s => s.dep.it.id)).toEqual(['b'])
    expect(o.before.map(s => s.dep.it.id)).toEqual(['b'])
  })
})
