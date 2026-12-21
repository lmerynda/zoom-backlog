// Follow blockers' words and geometry, the disappearing lock's line, and the cross-product markers' words.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../../src/core/types.ts'
import { Deps, routeOf, unlocks } from '../../src/core/deps.ts'
import { affectedWords, fitView, link, stopWords } from '../../src/ui/follow.ts'
import { unlockWords } from '../../src/ui/unlock.ts'
import { crossMarks, markWords } from '../../src/ui/crossmarks.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const st = (id: string, name: string, items: Item[]): ProductState =>
  ({ product: { id, name, vision: '', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes: [] })
const wh = st('wh', 'Warehouse Ops', [
  item('wh', 'design', { title: 'Design slotting' }),
  item('wh', 'pick', { title: 'Automate pick lists', blockedBy: ['design'] }),
  item('wh', 'count', { title: 'Harden cycle counts for APAC', blockedBy: ['pick', 'pay/ledger'] }),
])
const pay = st('pay', 'Atlas Payments', [item('pay', 'ledger', { title: 'Ledger API', horizon: '2027-Q2' })])

describe('the route panel says', () => {
  it('where each stop stands, naming another product\'s blocker with its product', () => {
    const deps = new Deps([wh, pay]), r = routeOf(deps, deps.find('wh', 'count')!, false)
    expect(r.stops.map((_, k) => stopWords(r, k))).toEqual(['Start here', 'Waiting on Design slotting', 'Waiting on Automate pick lists and Atlas Payments: Ledger API'])
  })
  it('what waits downstream, committed or later, and nothing when nothing does', () => {
    const base = { home: null, stops: [], links: [], first: [], beyond: [] }
    expect(affectedWords({ ...base, commitments: 2, others: 0 })).toBe('2 downstream commitments affected')
    expect(affectedWords({ ...base, commitments: 1, others: 0 })).toBe('1 downstream commitment affected')
    expect(affectedWords({ ...base, commitments: 0, others: 3 })).toBe('3 downstream items affected, none committed')
    expect(affectedWords({ ...base, commitments: 2, others: 1 })).toBe('2 downstream commitments affected, and 1 later item')
    expect(affectedWords({ ...base, commitments: 0, others: 0 })).toBeNull()
  })
})

describe('the route on the map', () => {
  it('runs a stacked link out along the gutter left of the cards, and stops short of the far stop for its head', () => {
    expect(link([100, 50], [102, 150], 15)).toMatch(/^M[\d.]+,[\d.]+ C54\.0,70\.0 56\.0,130\.0 /)
    const end = link([0, 0], [200, 0], 15).split(' ').at(-1)!.split(',').map(Number)
    expect(end[0]).toBeCloseTo(183, 0)
  })
  it('fits a rect in the clear area that shows it largest, never closer than the cap', () => {
    // A 1440 x 900 stage, a panel on the right: the band down beside it shows the chain largest.
    const v = fitView([0, 0, 100, 50], [[0, 0, 1440, 0], [0, 0, 1080, 900]], 1440, 900, 100)
    expect(v[2]).toBeCloseTo(9.504, 3)
    // Its centre lands on the area's centre, 540 px from the stage's left, not the stage's 720.
    expect((50 - v[0]) * v[2] + 720).toBeCloseTo(540, 3)
    expect(fitView([0, 0, 100, 50], [[0, 0, 1080, 900]], 1440, 900, 2)[2]).toBe(2)
    expect(fitView([10, 10, 0, 0], [], 300, 300, 3)).toEqual([10, 10, 3])
  })
})

describe('the disappearing lock says', () => {
  it('what is ready now, and what still waits on other open work', () => {
    const was = new Deps([wh, pay])
    const now = st('wh', 'Warehouse Ops', wh.items.map(i => (i.id === 'design' ? { ...i, status: 'done' as const } : i)))
    expect(unlockWords(unlocks(was, new Deps([now, pay]), [now]))).toBe('Automate pick lists is ready now.')
    const later = st('wh', 'Warehouse Ops', now.items.map(i => (i.id === 'pick' ? { ...i, status: 'done' as const } : i)))
    expect(unlockWords(unlocks(new Deps([now, pay]), new Deps([later, pay]), [later]))).toBe('Harden cycle counts for APAC still waits on Atlas Payments: Ledger API.')
    expect(unlockWords([])).toBeNull()
  })
  it('names the blocker\'s own team\'s items first, other teams\' with their product', () => {
    const mob = st('mob', 'Atlas Mobile', [item('mob', 'push', { title: 'Automate push permissions', blockedBy: ['wh/design'] })])
    const now = st('wh', 'Warehouse Ops', wh.items.map(i => (i.id === 'design' ? { ...i, status: 'done' as const } : i)))
    expect(unlockWords(unlocks(new Deps([wh, pay, mob]), new Deps([now, pay, mob]), [now]))).toBe('Automate pick lists and Atlas Mobile: Automate push permissions are ready now.')
  })
})

describe('a cross-product marker', () => {
  it('is on each card with a link to another product, waiting before blocking, and counts the rest', () => {
    const ms = crossMarks([wh, pay])
    expect(ms.map(m => [m.node, m.way, m.dest.it.id, m.more])).toEqual([['i:wh:count', 'waits on', 'ledger', 0], ['i:pay:ledger', 'blocks', 'count', 0]])
  })
  it('says the product and the item where they fit, else the product alone, in ASCII and not', () => {
    const [m] = crossMarks([wh, pay]), em = (s: string) => s.length * 7
    expect(markWords(m, em, 400).dest).toBe('Atlas Payments: Ledger API')
    expect(markWords(m, em, 120).dest).toBe('Atlas Payments')
    expect(markWords(m, em, 120).title).toBe('waits on Atlas Payments: Ledger API')
    const zb = st('zb', 'Zażółć', [item('zb', 'x', { title: 'Gęślą jaźń' })]), w = st('w', 'W', [item('w', 'y', { blockedBy: ['zb/x'] })])
    expect(markWords(crossMarks([zb, w])[1], em, 400).dest).toBe('Zażółć: Gęślą jaźń')
  })
})
