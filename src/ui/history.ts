// One change of the log read as history (Astra 6.3 review 6, flaw 6 and acceptance test 4): what it did when it was made,
// whether it was later reversed (by whom, when), and what stands now on the card it changed. Recent changes opens a
// change to this, in place under its row, so the operation and the current state are both understood before going to
// the card: "Schedule for the month" read as This week → This month, reversed by you at 14:52, now in This week.
import type { Actor, Change, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { describeOp, plainLine } from './changes.ts'

/** A change's story: what it did, the step that reversed it (null while it is in effect), and what stands now. */
export interface ChangeStory {
  /** What the change did, one line per thing it changed, as the change log says it ("Automate pick lists: horizon This week → This month"). */
  did: string[]
  /** The newest step of its undo chain where that leaves it undone; a Redo after it puts it back in effect (null). */
  reversed: { actor: Actor; at: string; seq: number } | null
  /** What stands now on the card it changed: its name and where it is ("This week", "Done"), or a plan's goal; null for material. */
  now: { title: string; where: string } | null
}

const STATUS = { open: 'Open', done: 'Done', dropped: 'Dropped' } as const

/** Change `c` of product `st` (its live state) as history. */
export function changeStory(c: Change, st: ProductState): ChangeStory {
  const chain: Change[] = []
  for (let x = c; x.undoneBy != null;) {
    const next = st.changes.find(y => y.seq === x.undoneBy)
    if (!next) break
    chain.push(next); x = next
  }
  const tip = chain.at(-1)
  const op = c.ops.find(o => o.op === 'item.create' || o.op === 'item.update' || o.op === 'plan.set')
  let now: ChangeStory['now'] = null
  if (op && op.op !== 'plan.set') {
    const id = op.op === 'item.create' ? op.item.id : op.id, it = st.items.find(i => i.id === id)
    now = it ? { title: it.title, where: it.status === 'open' ? horizonName(it.horizon) : STATUS[it.status] } : { title: id, where: 'No longer in the backlog' }
  } else if (op) {
    const hz = (op.after ?? op.before!).horizon, plan = st.plans[hz]
    now = { title: `${horizonName(hz)} goal`, where: plan ? `“${plan.goal}”` : 'None' }
  }
  return {
    did: c.ops.flatMap(o => describeOp(o, st)).map(plainLine),
    reversed: tip && chain.length % 2 === 1 ? { actor: tip.actor, at: tip.at, seq: tip.seq } : null,
    now,
  }
}
