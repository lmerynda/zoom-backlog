// "Why this exists" in Details and on the item's page: an item's decision trail as one line of time. What was said, where
// and when (the date, the meeting, the quote in the voice of the person who said it, its line) and the period it names
// or is read as; what the log did with it (each change with who made it and the reason they gave, labelled as theirs);
// where it is now; and over it, where the periods differ, how the timing moved. Three voices are never blurred: what
// was said, what was interpreted from it, and what the log recorded.
import type { Item, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { dayMonth, meetingName, momentsOf, saidOf, timingOf, trailOf, type Said, type Step, type Trail } from '../trail.ts'
import { h, type Ctx } from './dom.ts'

export const lineWords = (from: number, to: number) => (from === to ? `Line ${from}` : `Lines ${from}–${to}`)

/**
 * One stop of the trail: the date and the meeting, its line, the quote in the speaker's voice and who said it. The stop
 * is the quote button Details always had (button.quote, its source and lines), so a click opens the reader at its line,
 * the line kept where the quote was.
 */
export function saidStop(ctx: Ctx, productId: string, s: Said, extra: Record<string, unknown> = {}) {
  const ev = s.evidence
  const title = s.source?.title ?? ev.sourceId, name = s.source ? meetingName(s.source.title, s.source.occurredOn) : title
  return h('button', { class: 'quote said', type: 'button', 'data-product': productId, 'data-source': ev.sourceId, 'data-lines': `${ev.from}-${ev.to}`, ...extra,
    onclick: (e: Event) => ctx.openReader(productId, ev, e.currentTarget as HTMLElement) },
    h('span', { class: 'said-head' },
      h('time', { class: 'said-date', datetime: s.source?.occurredOn ?? '' }, s.source ? dayMonth(s.source.occurredOn) : ''),
      h('span', { class: 'said-where' }, name),
      h('span', { class: 'said-line' }, `${lineWords(ev.from, ev.to)} ↗`)),
    h('q', { class: 'quote-text' }, s.words),
    // The head names the meeting: the foot names only who spoke, where a transcript line says.
    s.speaker ? h('span', { class: 'quote-where' }, h('span', { class: 'said-by' }, s.speaker)) : null)
}

/**
 * Under a quote whose horizon is read out of relative words, that reading, marked as an interpretation and not as what
 * was said ("Interpreted as This week, from “this sprint”"); nothing where the words name the quarter themselves.
 */
export function readingNote(s: Said) {
  if (!s.says || !s.reading || s.reading.literal) return null
  return h('p', { class: 'said-reads', 'data-voice': 'interpreted' }, h('span', { class: 'voice interpreted' }, 'Interpreted'), ` as ${horizonName(s.says)}, from “${s.reading.phrase.toLowerCase()}”`)
}

/** The trail of quotes: one stop each, in the order they were said, joined by a line. */
export function saidTrail(ctx: Ctx, st: ProductState, said: Said[]) {
  if (!said.length) return h('p', { class: 'muted' }, 'No quotes cite this yet.')
  return h('ol', { class: 'quotes trail' }, ...said.map(s => h('li', null, saidStop(ctx, st.product.id, s), readingNote(s))))
}

const STEP_WORDS: Record<Step['what'], (s: Step) => string> = {
  created: s => `Created in ${s.to}`,
  moved: s => `Moved ${s.from ?? ''} → ${s.to}`,
  status: s => (s.to === 'Open' ? 'Reopened' : `Marked ${s.to.toLowerCase()}`),
  renamed: s => `Renamed from “${s.from ?? ''}”`,
  reworded: () => 'Summary reworded',
  cited: s => `Evidence set to ${s.to}`,
}

/** Under a passage whose words name a quarter outright, that period, in the said voice ("Said · Q1 2027"); else its reading. */
function voiceNote(s: Said) {
  if (s.says && s.reading?.literal) return h('p', { class: 'said-reads', 'data-voice': 'said' }, h('span', { class: 'voice said' }, 'Said'), ` for ${horizonName(s.says)}`)
  return readingNote(s)
}

/** A change the log recorded: the date, who, what it did, and the reason labelled as that actor's own words. */
function stepMoment(s: Step) {
  return h('li', { class: `moment step${s.undone ? ' undone' : ''}`, 'data-seq': s.seq },
    h('span', { class: 'step-head' },
      h('time', { class: 'said-date', datetime: s.at }, dayMonth(s.at)),
      h('span', { class: `actor ${s.actor}` }, s.actor === 'groomer' ? 'Groomer' : 'You'),
      h('span', { class: 'step-what' }, STEP_WORDS[s.what](s)),
      s.undone ? h('span', { class: 'state' }, 'undone') : null),
    s.reason ? h('span', { class: 'step-why' }, h('span', { class: 'step-label' }, s.actor === 'groomer' ? 'Groomer’s reasoning' : 'Your note'), ` ${s.reason}`) : null)
}

/**
 * How an item entered the plan (Astra 6.3 review 4, proposal E): one line of time, each passage said where it was said
 * (its date, meeting, line, words and speaker; a click opens the reader there) with the period it names or is read as,
 * each change the log recorded with its reason in its own voice, and where the item is now; over it, where the periods
 * differ, how the timing moved in one plain account. Every quote once: Details and the item's page both read this.
 */
export function decisionTrail(ctx: Ctx, st: ProductState, it: Item, t: Trail = trailOf(st, it)) {
  const timing = timingOf(t, it.status)
  const moments = momentsOf(t)
  if (!moments.length) return [h('p', { class: 'muted' }, 'No quotes cite this yet.')]
  return [
    timing ? h('p', { class: `timing${timing.changed ? ' changed' : ''}`, 'data-act': 'timing' }, h('b', { class: 'timing-head' }, timing.head), ' ', timing.text) : null,
    h('ol', { class: 'timeline' },
      ...moments.map(m => (m.k === 'said' ? h('li', { class: 'moment said' }, saidStop(ctx, st.product.id, m.said), voiceNote(m.said)) : stepMoment(m.step))),
      it.status === 'open' ? h('li', { class: 'moment now', 'data-voice': 'now' }, h('span', { class: 'step-head' }, h('span', { class: 'said-date' }, 'Now'), h('span', { class: 'step-what' }, `In ${horizonName(it.horizon)}`))) : null),
  ].filter(e => e != null) as HTMLElement[]
}

/**
 * The item's "Why this exists" section in Details: its decision trail, with the way to read it as the item's page (W,
 * ui/itempage.ts) where the trail holds anything to read.
 */
export function whyThisExists(ctx: Ctx, st: ProductState, it: Item, node: string) {
  const t = trailOf(st, it)
  return h('section', { class: 'field why', 'aria-labelledby': `why-${it.id}` },
    h('div', { class: 'why-head' },
      h('div', { class: 'label', id: `why-${it.id}`, tabindex: -1 }, 'Why this exists'),
      t.said.length ? h('button', { type: 'button', class: 'quiet small why-page', 'data-act': 'why-page', title: 'Read how it entered the plan as one page (W)', onclick: () => ctx.why(node) }, 'Read as a page', h('kbd', null, 'W')) : null),
    ...decisionTrail(ctx, st, it, t))
}

/** A plan's quotes as a trail (the week's and month's goals): what was said, in the order it was said. */
export function planTrail(ctx: Ctx, st: ProductState, horizon: 'week' | 'month') {
  const plan = st.plans[horizon]
  return plan ? saidTrail(ctx, st, saidOf(st.sources, plan.evidence)) : h('p', { class: 'muted' }, 'No plan yet.')
}
