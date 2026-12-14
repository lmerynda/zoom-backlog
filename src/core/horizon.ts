// Where open work sits, in time order: the rolling week and month the plans cover, then calendar quarters for a
// roadmap ("2027-Q3", read "Q3 2027"), then Later for what is wanted but not scheduled. See docs/design.md.
import type { Horizon, Quarter } from './types.ts'

const QUARTER = /^(\d{4})-Q([1-4])$/
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const isQuarter = (h: string): h is Quarter => QUARTER.test(h)
export const isHorizon = (h: string): h is Horizon => h === 'week' || h === 'month' || h === 'later' || isQuarter(h)

const parts = (q: Quarter): [number, number] => { const m = QUARTER.exec(q)!; return [Number(m[1]), Number(m[2])] }

/** The quarter an ISO date (or the start of one) falls in. */
export function quarterOf(date: string): Quarter {
  const [y, m] = date.split('-').map(Number)
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}` as Quarter
}

/** The quarter `n` after `q` (before it when negative). */
export function addQuarters(q: Quarter, n: number): Quarter {
  const [y, k] = parts(q)
  const i = y * 4 + (k - 1) + n
  return `${Math.floor(i / 4)}-Q${(i % 4) + 1}` as Quarter
}

/** "Q3 2027". */
export const quarterName = (q: Quarter) => { const [y, k] = parts(q); return `Q${k} ${y}` }
/** "Jul to Sep". */
export const quarterMonths = (q: Quarter) => { const k = parts(q)[1]; return `${MONTH[(k - 1) * 3]} to ${MONTH[(k - 1) * 3 + 2]}` }

export const horizonName = (h: Horizon) => (h === 'week' ? 'This week' : h === 'month' ? 'This month' : h === 'later' ? 'Later' : quarterName(h))

/** Week, month, the quarters in time order, Later. */
export function horizonOrder(a: Horizon, b: Horizon): number {
  const at = (h: Horizon) => (h === 'week' ? -2 : h === 'month' ? -1 : h === 'later' ? Infinity : parts(h)[0] * 4 + parts(h)[1])
  return at(a) - at(b)
}

/**
 * The app's one date rule (Astra 6.3 review 3, flaw 10): a meeting's date is a calendar date, kept as written; a timed
 * event (a change's `at`, an upload) is a moment, read in the viewer's own time zone wherever it is shown or dated.
 * Today's local date as an ISO date (or `now`'s).
 */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** The local calendar date of a timestamp: the day a change happened where it is read, never its UTC date. */
export const localDay = (at: string) => today(new Date(at))

/** Where an item can be moved: week, month, the next eight quarters (two years), any quarter already in use, Later. */
export function moveTargets(inUse: Horizon[], date: string): Horizon[] {
  const now = quarterOf(date)
  const ahead = Array.from({ length: 8 }, (_, k) => addQuarters(now, k))
  return [...new Set<Horizon>(['week', 'month', ...ahead, ...inUse, 'later'])].sort(horizonOrder)
}

/** Whether a plan's window is over: its last day (`to`, an ISO date) is before `date`. The plan stays until the groomer sets the next one. */
export const planEnded = (plan: { to: string }, date: string) => plan.to < date

/** "6 Dec" from an ISO date. */
export const dayText = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** What a plan whose window is over says wherever it is shown: "Plan ended 6 Dec". */
export const endedText = (to: string) => `Plan ended ${dayText(to)}`

/**
 * The days on which two or more of `plans` ended before `date` (Astra 6.3 review 2, rank 20): a programme whose plans ran
 * out on one day is said once, by the portfolio's brief, not again on every product's face.
 */
export function sharedEnds(plans: readonly ({ to: string } | null | undefined)[], date: string): Set<string> {
  const n = new Map<string, number>()
  for (const p of plans) if (p && planEnded(p, date)) n.set(p.to, (n.get(p.to) ?? 0) + 1)
  return new Set([...n].filter(([, k]) => k > 1).map(([d]) => d))
}
