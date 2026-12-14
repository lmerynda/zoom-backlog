// Whether an item can be finished, and what finishing it releases (Astra 6.3 review 3, flaw 1, rank 2, barrier 2): the
// one answer Details, What opens up?, the release notices and the change log read. A prerequisite is binding: an item
// that waits on open work is not marked done by the ordinary Mark done anywhere. Finishing it anyway is a decision of
// its own, named with the open prerequisites before it acts and recorded in the change log by its reason, so the trail
// shows it. Pure, read from the one graph of blockers (core/deps.ts) and the forecast (core/opens.ts).
import type { ChangeRequest } from './types.ts'
import { nameFrom, type Dep, type Deps } from './deps.ts'
import { opensOf } from './opens.ts'

/** What finishing would leave waiting downstream, and on what besides the item finished. */
export interface StillWaiting { dep: Dep; on: Dep[] }

export type Finishing =
  /** Done or dropped: there is nothing to finish (Reopen is the way back). */
  | { kind: 'closed' }
  /** It waits on nothing open: Mark done. */
  | { kind: 'free'; releases: Dep[]; still: StillWaiting[] }
  /** It waits on open work (`waitsOn`, in any product): only Mark done anyway, which names them first. */
  | { kind: 'held'; waitsOn: Dep[]; releases: Dep[]; still: StillWaiting[] }

/**
 * Whether `d` can be finished, and what finishing it would release: the open items downstream that wait on nothing
 * else open once it is done (`releases`), and the rest with what they still wait on. The same answer the unlock line
 * gives after the fact (core/deps.ts unlocks), so a forecast and its notice never disagree.
 */
export function finishing(deps: Deps, d: Dep): Finishing {
  if (d.it.status !== 'open') return { kind: 'closed' }
  const o = opensOf(deps, d)
  const releases = o.ready.map(s => s.dep)
  const still = o.waiting.map(s => ({ dep: s.dep, on: s.stillOn }))
  const waitsOn = deps.standing(d.st.product.id, d.it.id).waitsOn
  return waitsOn.length ? { kind: 'held', waitsOn, releases, still } : { kind: 'free', releases, still }
}

const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** The open prerequisites of `d`, each named from its product: "Document passkeys and Atlas Payments: Document ledger". */
export const prerequisiteNames = (d: Dep, waitsOn: Dep[]) => names(waitsOn.map(b => nameFrom(d.st.product.id, b)))

/** The words the log keeps for finishing an item anyway: the override, by the prerequisites it went past. */
export const overrideReason = (d: Dep, waitsOn: Dep[]) =>
  `Marked "${d.it.title}" done anyway, while it still waited on ${prerequisiteNames(d, waitsOn)}`

/**
 * The change that finishes `d` as `f` allows: Mark done for a free item; for a held one only when `anyway`, with the
 * override in its reason. Null when the policy refuses (a held item without `anyway`, or one already closed).
 */
export function finishRequest(d: Dep, f: Finishing, anyway: boolean): ChangeRequest | null {
  if (f.kind === 'closed' || (f.kind === 'held' && !anyway)) return null
  const reason = f.kind === 'held' ? overrideReason(d, f.waitsOn) : `Marked "${d.it.title}" done`
  return { actor: 'user', runId: null, reason, ops: [{ op: 'item.update', id: d.it.id, before: { status: 'open' }, after: { status: 'done' } }] }
}
