// Compare (Astra 6.3 proposal B): two products' roadmaps under one calendar, so they read quarter by quarter. Pure: read
// from the products' states. The columns are the timeline's (zoom/timeline.ts) for the horizons either product uses,
// so a quarter one of them leaves empty is still a column, and the distance in time is the same for both.
import type { Horizon, Item, ProductState } from './core/types.ts'
import { horizonOrder, isQuarter } from './core/horizon.ts'
import { timelineSlots, type Slot } from './zoom/timeline.ts'
import { epicCopyId, itemId } from './model.ts'
import type { Deps } from './core/deps.ts'

/** A card in a compared column: an epic (with how many of its open items sit in this column) or a loose item. */
export interface CompareCard { node: string; title: string; kind: 'epic' | 'item'; here: number; blocked: boolean }
/** One product's row: its column cards by horizon, and its week and month goals. */
export interface CompareRow { pid: string; name: string; cells: Map<Horizon, CompareCard[]>; goals: Partial<Record<'week' | 'month', string>> }
export interface Comparison { slots: Slot[]; rows: CompareRow[] }

const byRank = (a: Item, b: Item) => a.rank - b.rank || a.id.localeCompare(b.id)

/** One product's cards by horizon, as its timeline draws them: its loose items, its epics at home and where they visit. */
function rowOf(st: ProductState, deps: Deps): CompareRow {
  const open = st.items.filter(i => i.status === 'open'), epics = new Map(open.filter(i => i.kind === 'epic').map(e => [e.id, e]))
  const cells = new Map<Horizon, CompareCard[]>()
  const put = (h: Horizon, c: CompareCard) => { const l = cells.get(h); if (l) l.push(c); else cells.set(h, [c]) }
  // Blocked by open work anywhere, as the map and Plan say it (core/deps.ts standing).
  const waits = (i: Item) => deps.standing(st.product.id, i.id).waitsOn.length > 0
  for (const it of [...open].sort(byRank)) {
    if (it.parentId && epics.has(it.parentId)) continue
    if (it.kind === 'item') { put(it.horizon, { node: itemId(it.id), title: it.title, kind: 'item', here: 1, blocked: waits(it) }); continue }
    const kids = open.filter(k => k.parentId === it.id)
    const hs = [...new Set([it.horizon, ...kids.map(k => k.horizon)])].sort(horizonOrder)
    for (const h of hs) put(h, { node: h === it.horizon ? itemId(it.id) : epicCopyId(it.id, h), title: it.title, kind: 'epic', here: kids.filter(k => k.horizon === h).length, blocked: kids.some(k => k.horizon === h && waits(k)) })
  }
  const goals: CompareRow['goals'] = {}
  if (st.plans.week) goals.week = st.plans.week.goal
  if (st.plans.month) goals.month = st.plans.month.goal
  return { pid: st.product.id, name: st.product.name, cells, goals }
}

/** Products `a` and `b` under one calendar on `today`: the shared columns, then a row each, `a` first. */
export function compare(a: ProductState, b: ProductState, today: string, deps: Deps): Comparison {
  const rows = [rowOf(a, deps), rowOf(b, deps)]
  const used = rows.flatMap(r => [...r.cells.keys()])
  // The shared axis drops Done: what is finished is each product's history, not a plan to compare.
  return { slots: timelineSlots(used, false, today), rows }
}

/** The years a comparison's quarter columns span, each with how many columns it covers, in order. */
export function compareYears(slots: Slot[]): { year: string; span: number }[] {
  const out: { year: string; span: number }[] = []
  for (const s of slots) {
    if (!isQuarter(String(s.horizon))) continue
    const y = String(s.horizon).slice(0, 4), last = out.at(-1)
    if (last?.year === y) last.span++
    else out.push({ year: y, span: 1 })
  }
  return out
}
