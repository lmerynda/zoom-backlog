// What opens up (Astra 6.3 review 2, big idea I and proposal D, rank 4): the consequence of finishing one item, read
// from the one graph of blockers (Deps.standing, core/deps.ts) before anything is changed. Its dependents that wait on nothing else
// open are ready the moment it is finished (the immediate release); the rest of the work downstream still waits on
// something, and each says on what. Upstream, what the item itself still waits on. Pure: the composition
// (ui/opens.ts), Details' line and the tests all read this one answer, before and after the item is marked done.
import type { ProductId } from './types.ts'
import { depKey, type Dep, type Deps } from './deps.ts'
import { horizonOrder } from './horizon.ts'

/**
 * Where one item of the composition stands. Downstream, with the focal item finished: `ready` waits on nothing open
 * then, `waiting` still waits on other open work. Upstream, as it is now: `ready` to start, or `waiting`.
 */
export type Fate = 'ready' | 'waiting'

export interface Stop {
  dep: Dep
  /** Links from the focal item: 1 for what waits on it directly, -1 for what it waits on directly; the longest run. */
  tier: number
  fate: Fate
  /** The open items it waits on besides the focal item (downstream), or at all (upstream). */
  stillOn: Dep[]
  /** An open This week or This month item: a commitment. */
  commitment: boolean
}

export interface Opens {
  focal: Dep
  /** The focal item is done or dropped: the forecast has become what is. */
  finished: boolean
  /** Done while what it names is still open (marked done anyway, core/finish.ts): those open prerequisites. */
  overrode: Dep[]
  /** What the focal item still waits on, nearest first (tier -1, then -2…): it cannot be finished before them. */
  before: Stop[]
  /** Everything open downstream of it, nearest first (tier 1, then 2…). */
  after: Stop[]
  /** Blocker to waiter between any two items of the composition, the focal one included. */
  links: [Dep, Dep][]
  /** The immediate release: what waits on nothing open once the focal item is finished. */
  ready: Stop[]
  /** The rest downstream: each still waits on other open work. */
  waiting: Stop[]
  /** How many items downstream are commitments: the number the brief counts for its chain. */
  commitments: number
  /** The products the immediate release is in. */
  teams: ProductId[]
}

const isCommitment = (d: Dep) => d.it.status === 'open' && (d.it.horizon === 'week' || d.it.horizon === 'month')

/** The order a tier reads in: the focal item's own product first, commitments, then by horizon, rank and name. */
const byPlace = (home: ProductId) => (a: Stop, b: Stop) =>
  (a.dep.st.product.id === home ? 0 : 1) - (b.dep.st.product.id === home ? 0 : 1)
  || horizonOrder(a.dep.it.horizon, b.dep.it.horizon) || a.dep.it.rank - b.dep.it.rank
  || a.dep.it.title.localeCompare(b.dep.it.title, undefined, { numeric: true })

/**
 * Every item reachable from `start` by `next`, with the longest run of links to it (so an item stands after every one
 * of its links that is also in the set). A cycle (the server refuses one) stops at a visit already made.
 */
function tiers(start: Dep, next: (d: Dep) => Dep[]): Map<string, { dep: Dep; tier: number }> {
  const out = new Map<string, { dep: Dep; tier: number }>()
  const queue: { dep: Dep; tier: number }[] = [{ dep: start, tier: 0 }]
  for (let k = 0; k < queue.length && k < 10000; k++) {
    const { dep, tier } = queue[k]
    for (const w of next(dep)) {
      const key = depKey(w)
      if (key === depKey(start) || (out.get(key)?.tier ?? 0) >= tier + 1 || tier + 1 > out.size + 1) continue
      out.set(key, { dep: w, tier: tier + 1 })
      queue.push({ dep: w, tier: tier + 1 })
    }
  }
  return out
}

/** What finishing `focal` opens and what stays blocked, and what it still waits on itself. */
export function opensOf(deps: Deps, focal: Dep): Opens {
  const home = focal.st.product.id
  const finished = focal.it.status !== 'open'
  const standing = (d: Dep) => deps.standing(d.st.product.id, d.it.id)
  // Downstream: the open items that name it, through any links; read the same before and after it is finished.
  const down = tiers(focal, d => openWaiters(deps, d))
  const after: Stop[] = [...down.values()].map(({ dep, tier }) => {
    const stillOn = standing(dep).waitsOn.filter(b => depKey(b) !== depKey(focal))
    return { dep, tier, fate: stillOn.length ? 'waiting' : 'ready', stillOn, commitment: isCommitment(dep) }
  })
  after.sort((a, b) => a.tier - b.tier || (a.fate === b.fate ? 0 : a.fate === 'ready' ? -1 : 1) || byPlace(home)(a, b))
  // Upstream: what it waits on now, through any links; none once it is finished.
  const up = finished ? new Map() : tiers(focal, d => standing(d).waitsOn)
  const before: Stop[] = [...up.values()].map(({ dep, tier }) => {
    const stillOn = standing(dep).waitsOn
    return { dep, tier: -tier, fate: stillOn.length ? 'waiting' : 'ready', stillOn, commitment: isCommitment(dep) }
  })
  before.sort((a, b) => b.tier - a.tier || byPlace(home)(a, b))
  const inside = new Map<string, Dep>([[depKey(focal), focal], ...[...before, ...after].map(s => [depKey(s.dep), s.dep] as [string, Dep])])
  const links: [Dep, Dep][] = []
  for (const w of inside.values()) for (const b of standing(w).named) {
    const at = inside.get(depKey(b))
    // A finished blocker no longer holds an open item, except the focal one: its links are the forecast being drawn.
    if (at && (at.it.status === 'open' || at === focal) && w.it.status === 'open') links.push([at, w])
  }
  const ready = after.filter(s => s.fate === 'ready')
  return {
    focal, finished, overrode: focal.it.status === 'done' ? deps.openNamed(focal) : [], before, after, links, ready,
    waiting: after.filter(s => s.fate === 'waiting'),
    commitments: after.filter(s => s.commitment).length,
    teams: [...new Set(ready.map(s => s.dep.st.product.id))],
  }
}

/** Whether the composition has anything to show for `d`: open work waits on it, or it waits on open work. */
export const hasOpens = (deps: Deps, d: Dep) => openWaiters(deps, d).length > 0 || deps.standing(d.st.product.id, d.it.id).waitsOn.length > 0

/**
 * The open items waiting on `d`: what it holds (Deps.standing) while it is open; once it is finished, the open items that
 * still name it, so the composition reads the same before and after Mark done (the forecast turned into what is).
 */
export function openWaiters(deps: Deps, d: Dep): Dep[] {
  return d.it.status === 'open' ? deps.standing(d.st.product.id, d.it.id).holds : deps.dependents(d).filter(w => w.it.status === 'open')
}
