// What opens up?'s words: the verdict before and after Mark done, how each item stands, why one must still wait, and
// the link as the log recorded it.
import { describe, expect, it } from 'vitest'
import type { Change, Item, ProductState } from '../../src/core/types.ts'
import { Deps } from '../../src/core/deps.ts'
import { linkRecord, opensOf } from '../../src/core/opens.ts'
import { fateWords, opensWords, whyWords } from '../../src/ui/opens.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const st = (id: string, name: string, items: Item[], changes: Change[] = []): ProductState =>
  ({ product: { id, name, vision: '', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes })

const atlas = (design: Partial<Item> = {}) => [
  st('wh', 'Atlas Warehouse Ops', [
    item('wh', 'design', { title: 'Design slotting', ...design }),
    item('wh', 'pick', { title: 'Automate pick lists', blockedBy: ['design'] }),
    item('wh', 'count', { title: 'Harden cycle counts for APAC', blockedBy: ['pick'] }),
    item('wh', 'later', { title: 'Roll out dock scheduling', horizon: '2027-Q2', blockedBy: ['count'] }),
  ]),
  st('mob', 'Atlas Mobile', [item('mob', 'push', { title: 'Automate push permissions', horizon: 'month', blockedBy: ['wh/design'] })]),
  st('api', 'Atlas Partner API', [
    item('api', 'hooks', { title: 'Pilot webhooks', horizon: 'month', blockedBy: ['wh/design'] }),
    item('api', 'rest', { title: 'Design REST v2', horizon: 'month' }),
  ]),
]
const of = (states: ProductState[], pid: string, id: string) => { const deps = new Deps(states); return opensOf(deps, deps.find(pid, id)!) }

describe('the verdict', () => {
  it('forecasts the immediate release by team, then names the commitment that still waits and the later work', () => {
    expect(opensWords(of(atlas(), 'wh', 'design'))).toBe('Finishing Design slotting makes three commitments ready at once, in Atlas Warehouse Ops, Atlas Mobile and Atlas Partner API. '
      + 'Harden cycle counts for APAC still waits on Automate pick lists. 1 later item further on waits too.')
  })
  it('says what is, once the item is done, with the same numbers', () => {
    expect(opensWords(of(atlas({ status: 'done' }), 'wh', 'design'))).toBe('Design slotting is done. Three commitments can start now, in Atlas Warehouse Ops, Atlas Mobile and Atlas Partner API. '
      + 'Harden cycle counts for APAC still waits on Automate pick lists. 1 later item further on waits too.')
  })
  it('says an item that waits cannot be finished yet, and that nothing is ready at once when another prerequisite stays', () => {
    const states = atlas()
    states[2].items.push(item('api', 'replay', { title: 'Replay webhooks', horizon: '2027-Q1', blockedBy: ['hooks', 'rest'] }))
    expect(opensWords(of(states, 'api', 'rest'))).toBe('Finishing Design REST v2 makes nothing ready at once. 1 later item further on waits too.')
    expect(opensWords(of(states, 'api', 'hooks'))).toBe('Pilot webhooks cannot be finished yet: it waits on Design slotting (Atlas Warehouse Ops). Once it is, nothing is ready at once. 1 later item further on waits too.')
  })
})

describe('each item', () => {
  it('stands ready if finished, ready now once done, or still waiting on what it names', () => {
    const o = of(atlas(), 'wh', 'design')
    expect(o.after.map(s => fateWords(o, s))).toEqual(['Ready if finished', 'Ready if finished', 'Ready if finished', 'Still waits on Automate pick lists', 'Still waits on Harden cycle counts for APAC'])
    const d = of(atlas({ status: 'done' }), 'wh', 'design')
    expect(d.ready.map(s => fateWords(d, s))).toEqual(['Ready now', 'Ready now', 'Ready now'])
  })
  it('says why it must still wait, down to the work that releases it', () => {
    const o = of(atlas(), 'wh', 'design')
    const count = o.waiting.find(s => s.dep.it.id === 'count')!
    expect(whyWords(o, count)).toBe('Harden cycle counts for APAC still waits on Automate pick lists, which is ready the moment Design slotting is finished.')
    const later = o.waiting.find(s => s.dep.it.id === 'later')!
    expect(whyWords(o, later)).toBe('Roll out dock scheduling still waits on Harden cycle counts for APAC, which itself still waits on Automate pick lists.')
    expect(whyWords(o, o.ready[1])).toBe('Automate push permissions waits only on Design slotting: it can start the moment Design slotting is done.')
  })
})

describe('the link as recorded', () => {
  const change = (seq: number, reason: string, ops: Change['ops'], f: Partial<Change> = {}): Change => ({ seq, at: `2026-12-1${seq}T10:00:00Z`, actor: 'groomer', runId: null, reason, ops, undoes: null, undoneBy: null, ...f })
  it('is the change that made the item wait on it, created so or linked later, and none once that change is undone', () => {
    const made = st('mob', 'Mobile', [], [change(1, 'Q1 2027 from the offsite', [{ op: 'item.create', item: item('mob', 'push', { blockedBy: [] }) }]),
      change(2, 'Automate push permissions waits on Warehouse Ops: Design slotting', [{ op: 'item.update', id: 'push', before: { blockedBy: [] }, after: { blockedBy: ['wh/design'] } }])])
    expect(linkRecord(made, 'push', 'wh/design')).toEqual({ at: '2026-12-12T10:00:00Z', actor: 'groomer', reason: 'Automate push permissions waits on Warehouse Ops: Design slotting' })
    const created = st('wh', 'WH', [], [change(1, 'Q1 2027 from the offsite', [{ op: 'item.create', item: item('wh', 'pick', { blockedBy: ['design'] }) }])])
    expect(linkRecord(created, 'pick', 'design')?.reason).toBe('Q1 2027 from the offsite')
    made.changes[1].undoneBy = 3
    expect(linkRecord(made, 'push', 'wh/design')).toBeNull()
  })
})
