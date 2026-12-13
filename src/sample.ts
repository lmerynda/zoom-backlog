// The sample meeting (Astra 6.3 proposal J): a short transcript bundled with the viewer and the plan a groom pass would
// make of it, written out ahead of time. It lives in the browser only, is never sent to the server, says it is a sample
// wherever it is shown, and is taken off the map by Remove sample. Nothing in it is groomed live.
import { fold } from './core/fold.ts'
import type { Change, Evidence, HorizonPlan, Item, Op, Product, ProductState, Source } from './core/types.ts'

/** The sample's product id: a slug the server never makes (its ids are lowercase words and dashes). */
export const SAMPLE_ID = '~sample'
export const isSample = (id: string | null | undefined) => id === SAMPLE_ID
/** localStorage: '1' while the sample is on the map. */
export const SAMPLE_KEY = 'zb.sample'

/** The run id its precomputed pass carries, so the log reads it as one pass, and says what it is. */
const RUN = 'sample-precomputed'
const SOURCE = 's-sample-1'

/** The sample meeting's lines, as its transcript reads. */
export const SAMPLE_LINES: readonly string[] = [
  'Mia: Thanks for coming. This is about the arrival board at the terminal.',
  'Mia: Riders keep asking which gate the next shuttle leaves from.',
  'Tom: This week we show the next shuttle at Gate 4, that is where the complaints come from.',
  'Ana: And this month we cover every gate, all twelve of them.',
  'Tom: I will take displaying the next arrival on the Gate 4 screen.',
  'Ana: The dispatch feed is two minutes late, so the board would be wrong.',
  'Raj: I can make the dispatch feed real time, I start on Monday.',
  'Mia: Later we could announce delays by text message, but not before spring.',
  'Mia: Good. Gate 4 this week, every gate this month.',
]

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  const p = (k: number) => String(k).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const cite = (from: number, to = from): Evidence => ({ sourceId: SOURCE, from, to, quote: SAMPLE_LINES.slice(from - 1, to).join('\n') })

/** The bundled transcript, dated `today`: the meeting the sample's plan was made from. */
export function sampleSource(today: string): Source {
  return { id: SOURCE, productId: SAMPLE_ID, kind: 'transcript', title: 'Shuttle planning (sample)', occurredOn: today, addedAt: `${today}T09:00:00.000Z`, lines: [...SAMPLE_LINES] }
}

/** The changes that make the sample: its meeting added, then the precomputed pass, one change per decision. */
export function sampleChanges(today: string): Change[] {
  const at = (m: number) => `${today}T09:${String(m).padStart(2, '0')}:00.000Z`
  const item = (id: string, f: Partial<Item> & Pick<Item, 'title' | 'summary' | 'horizon' | 'evidence'>): Item =>
    ({ id, productId: SAMPLE_ID, parentId: null, kind: 'item', status: 'open', rank: 1, blockedBy: [], ...f })
  const plan = (horizon: 'week' | 'month', goal: string, days: number, evidence: Evidence[]): HorizonPlan => ({ horizon, goal, from: today, to: addDays(today, days - 1), evidence })
  const steps: [string, Op[], 'user' | 'groomer'][] = [
    ['Added the sample meeting', [{ op: 'source.add', source: sampleSource(today) }], 'user'],
    ['Sample pass: the meeting set this week on Gate 4', [{ op: 'plan.set', before: null, after: plan('week', 'Show the next shuttle at Gate 4.', 7, [cite(3)]) }], 'groomer'],
    ['Sample pass: the meeting set this month on every gate', [{ op: 'plan.set', before: null, after: plan('month', 'Cover every gate.', 30, [cite(4)]) }], 'groomer'],
    ['Sample pass: one piece of work, the next shuttle on every screen', [{ op: 'item.create', item: item('s-board', { kind: 'epic', title: 'Next shuttle on every screen', summary: 'Every gate screen shows the next shuttle and when it leaves.', horizon: 'week', rank: 1, evidence: [cite(2)] }) }], 'groomer'],
    ['Sample pass: Raj takes the dispatch feed', [{ op: 'item.create', item: item('s-feed', { title: 'Make the dispatch feed real time', summary: 'The board reads dispatch as it happens, not two minutes late.', horizon: 'week', rank: 2, evidence: [cite(6, 7)] }) }], 'groomer'],
    ['Sample pass: Tom takes the Gate 4 screen, waiting on the feed', [{ op: 'item.create', item: item('s-gate4', { parentId: 's-board', title: 'Display the next arrival at Gate 4', summary: 'The Gate 4 screen shows the next shuttle and its time.', horizon: 'week', rank: 3, blockedBy: ['s-feed'], evidence: [cite(5)] }) }], 'groomer'],
    ['Sample pass: every gate this month', [{ op: 'item.create', item: item('s-gates', { parentId: 's-board', title: 'Show the next shuttle at every gate', summary: 'All twelve gate screens show their next shuttle.', horizon: 'month', rank: 4, evidence: [cite(4)] }) }], 'groomer'],
    ['Sample pass: text messages wait until spring', [{ op: 'item.create', item: item('s-sms', { title: 'Announce delays by text message', summary: 'Riders who ask get a text when their shuttle is late.', horizon: 'later', rank: 5, evidence: [cite(8)] }) }], 'groomer'],
    ['Sample pass: read the sample meeting', [{ op: 'source.groomed', sourceIds: [SOURCE] }], 'groomer'],
  ]
  return steps.map(([reason, ops, actor], k) => ({ seq: k + 1, at: at(k), actor, runId: actor === 'groomer' ? RUN : null, reason, ops, undoes: null, undoneBy: null }))
}

/** The sample product in portfolio slot `slot`. */
export const sampleProduct = (slot: number): Product => ({ id: SAMPLE_ID, name: 'Sample: Arrival board', vision: 'A sample, in this browser only: a short meeting and the plan a groom pass would make of it. Nothing here is saved.', slot })

/** The sample's state as of `today`: the meeting and its precomputed pass, folded as the server folds a log. */
export const sampleState = (slot: number, today: string): ProductState => fold(sampleProduct(slot), sampleChanges(today))

/** Whether the sample is on the map in this browser (kept in localStorage, else for this visit). */
let shown: boolean | null = null
export function sampleShown(): boolean {
  if (shown == null) { try { shown = localStorage.getItem(SAMPLE_KEY) === '1' } catch { shown = false } }
  return shown
}
export function showSample(on: boolean) {
  shown = on
  try { if (on) localStorage.setItem(SAMPLE_KEY, '1'); else localStorage.removeItem(SAMPLE_KEY) } catch { /* this visit only */ }
}
