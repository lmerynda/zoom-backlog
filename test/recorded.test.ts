// A summary's dependency sentence follows the live graph (Astra 6.3 review 6, flaw 1 and acceptance test 1): where the
// graph no longer bears it out it is said as recorded, by whom and when, with what is true now, on every surface.
import { describe, expect, it } from 'vitest'
import type { Change, Item, ProductState } from '../src/core/types.ts'
import { Deps } from '../src/core/deps.ts'
import { summaryParts, summaryText } from '../src/core/recorded.ts'
import { buildBacklog } from '../src/model.ts'
import { itemId } from '../src/model.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const created = (seq: number, at: string, it: Item, actor: 'groomer' | 'user' = 'groomer'): Change =>
  ({ seq, at, actor, runId: null, reason: `added ${it.title}`, ops: [{ op: 'item.create', item: it }], undoes: null, undoneBy: null })
const st = (id: string, name: string, items: Item[], changes: Change[] = []): ProductState =>
  ({ product: { id, name, vision: '', slot: 0 }, items, plans: { week: null, month: null }, sources: [], changes })

/** Warehouse Ops' Design slotting (open or done) and Mobile's push permissions, whose summary says it waits on Warehouse Ops. */
function program(design: 'open' | 'done', summary = 'Done when push permissions are live in every market. Waits on Warehouse Ops.') {
  const wh = st('wh', 'Atlas Warehouse Ops', [item('wh', 'design', { title: 'Design slotting', status: design })])
  const push = item('mob', 'push', { title: 'Automate push permissions', summary, blockedBy: ['wh/design'] })
  const mob = st('mob', 'Atlas Mobile', [push], [created(1, '2026-11-30T09:00:00.000Z', push)])
  return { wh, mob, push, deps: new Deps([wh, mob]) }
}

describe('a summary\'s dependency sentence', () => {
  it('stands as written while the graph bears it out', () => {
    const { mob, push, deps } = program('open')
    const parts = summaryParts(mob, push, deps.standing('mob', 'push'))
    expect(parts).toEqual([{ text: push.summary }])
    expect(summaryText(parts)).toBe(push.summary)
  })

  it('is said as recorded, by whom and when, with what is true now, once its blocker is finished', () => {
    const { mob, push, deps } = program('done')
    const parts = summaryParts(mob, push, deps.standing('mob', 'push'))
    expect(parts).toEqual([
      { text: 'Done when push permissions are live in every market. ' },
      { then: 'Waits on Warehouse Ops.', by: 'Recorded by the groomer, 30 Nov', now: 'Now it waits on nothing open.' },
    ])
    expect(summaryText(parts)).toBe('Done when push permissions are live in every market. Recorded by the groomer, 30 Nov: “Waits on Warehouse Ops.” Now it waits on nothing open.')
  })

  it('names what the item waits on now when that is other work, its team where it is another product\'s', () => {
    const { wh, push } = program('done')
    const idn = st('idn', 'Atlas Identity', [item('idn', 'tok', { title: 'Pilot token exchange' })])
    const other = { ...push, blockedBy: ['wh/design', 'idn/tok', 'local'] }
    const local = item('mob', 'local', { title: 'Écrire les textes' })
    const mob = st('mob', 'Atlas Mobile', [other, local], [created(4, '2026-12-02T10:00:00.000Z', other, 'user')])
    const parts = summaryParts(mob, other, new Deps([wh, mob, idn]).standing('mob', 'push'))
    expect(parts.at(-1)).toEqual({ then: 'Waits on Warehouse Ops.', by: 'Recorded by you, 2 Dec', now: 'Now it waits on Pilot token exchange (Atlas Identity) and Écrire les textes.' })
  })

  it('keeps a sentence that names open work it still waits on, by that work\'s own name too', () => {
    const { mob, push, deps } = program('open', 'Blocked by Design slotting. Still waiting on the moon.')
    const parts = summaryParts(mob, { ...push, summary: 'Blocked by Design slotting. Still waiting on the moon.' }, deps.standing('mob', 'push'))
    expect(parts[0]).toEqual({ text: 'Blocked by Design slotting. ' })
    expect(parts[1]).toMatchObject({ then: 'Still waiting on the moon.' })
  })

  it('says a finished item is finished, and leaves a summary with no such sentence, or none at all, alone', () => {
    const { mob, push, deps } = program('done')
    const done = { ...push, status: 'done' as const }
    expect(summaryParts(mob, done, deps.standing('mob', 'push')).at(-1)).toMatchObject({ now: 'It is finished.' })
    expect(summaryParts(mob, { ...push, summary: 'Waiting room redesign, 12 screens.' }, deps.standing('mob', 'push'))).toEqual([{ text: 'Waiting room redesign, 12 screens.' }])
    expect(summaryParts(mob, { ...push, summary: '' }, deps.standing('mob', 'push'))).toEqual([])
  })

  it('reads the same on the map\'s face as in Details: the model\'s summary is the live one', () => {
    const { wh, mob } = program('done')
    const bl = buildBacklog([wh.product, mob.product], new Map([['wh', wh], ['mob', mob]]), '2026-12-13', null, null, 'folded', false, { has: () => true })
    const d = bl.data[bl.tree.byId.get(itemId({ productId: 'mob', id: 'push' }))!]
    expect(d.summary).toBe('Done when push permissions are live in every market. Recorded by the groomer, 30 Nov: “Waits on Warehouse Ops.” Now it waits on nothing open.')
  })
})
