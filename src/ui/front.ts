// A phone's front door (Astra 6.3 review 2, proposal H, rank 11): a first visit opens on Plan, the place read as a page,
// which answers a meeting's questions at a glance; a returning visitor reopens the pane they last used, Plan or Map. A
// visitor who has used the map before this rule (a lesson taught: localStorage `zb.taught`) counts as one who chose Map.
const KEY = 'zb.pane'

export type Front = 'plan' | 'map'

/** The pane a phone opens on: the last one chosen, else Plan on a first visit and Map for one who has used the map. */
export function frontPane(): Front {
  try {
    const kept = localStorage.getItem(KEY)
    if (kept === 'plan' || kept === 'map') return kept
    return localStorage.getItem('zb.taught') ? 'map' : 'plan'
  } catch { return 'plan' }
}

/** Keeps the pane a phone shows now as the one to reopen on. */
export function keepFront(p: Front) {
  try { localStorage.setItem(KEY, p) } catch { /* nothing kept: the next visit is a first one */ }
}
