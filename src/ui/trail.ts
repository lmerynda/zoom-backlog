// "Why this exists" in Details: an item's decision trail. What was said, in the order it was said (the date, the
// meeting, the quote in the voice of the person who said it, its line), then what the log did with it (each move with
// who made it and the reason they gave, labelled as theirs), then the commitments side by side where they differ. Three
// voices are never blurred: what was said, what was interpreted from it, and what the log recorded.
import type { Item, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { dayMonth, meetingName, saidOf, trailOf, type Commitment, type Said, type Step } from '../trail.ts'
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
    h('span', { class: 'quote-where' }, s.speaker ? h('span', { class: 'said-by' }, s.speaker) : null, s.speaker ? ` said in ${name}` : `Written in ${name}`))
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

/** The log's steps for the item, oldest first: the date, who, what it did, and the reason labelled as that actor's own words. */
function history(steps: Step[]) {
  return h('ol', { class: 'plain history' }, ...steps.map(s => h('li', { class: s.undone ? 'undone' : '', 'data-seq': s.seq },
    h('span', { class: 'step-head' },
      h('time', { class: 'said-date', datetime: s.at }, dayMonth(s.at)),
      h('span', { class: `actor ${s.actor}` }, s.actor === 'groomer' ? 'Groomer' : 'You'),
      h('span', { class: 'step-what' }, STEP_WORDS[s.what](s)),
      s.undone ? h('span', { class: 'state' }, 'undone') : null),
    s.reason ? h('span', { class: 'step-why' }, h('span', { class: 'step-label' }, s.actor === 'groomer' ? 'Groomer’s reasoning' : 'Your note'), ` ${s.reason}`) : null)))
}

/** The three voices a commitment can come in, and where the item is now: the words each row is tagged with. */
export const VOICE: Record<Commitment['by'], string> = { said: 'Said', interpreted: 'Interpreted', recorded: 'Recorded', now: 'Now' }

/** Who gave a commitment, in a few words: "Dev, Roadmap offsite, 20 Nov", "from “this sprint”, Lena, …", "Groomer, 13 Dec: …". */
export function voiceSource(c: Commitment): string {
  const meeting = [c.who, c.label, c.on ? dayMonth(c.on) : ''].filter(Boolean).join(', ')
  if (c.by === 'said') return meeting
  if (c.by === 'interpreted') return `from “${(c.phrase ?? '').toLowerCase()}”, ${meeting}`
  if (c.by === 'recorded') return `${c.who}, ${dayMonth(c.on)}: ${c.label}`
  return 'Where the item is now'
}

/**
 * Where the evidence and the log name different periods (Astra 6.3 review 2, proposal E and barrier 7): every
 * commitment side by side in time order, each tagged with its voice (said in so many words, interpreted from relative
 * words, recorded by a change, or now), and the disagreement named without settling it. Nothing where they agree.
 */
function voices(cs: Commitment[]) {
  const rows = [...cs].sort((a, b) => (a.by === 'now' ? 1 : b.by === 'now' ? -1 : a.on.localeCompare(b.on)))
  const named = [...new Set(rows.filter(c => c.by !== 'now').map(c => horizonName(c.horizon)))]
  return h('section', { class: 'voices', 'data-act': 'voices', 'aria-label': 'Commitments, by who gave them' },
    h('p', { class: 'voices-head' }, h('span', { class: 'label' }, 'They disagree'), ` The evidence and the log name ${named.length > 2 ? `${named.length} periods` : named.join(' and ')}; nothing here settles it.`),
    h('ol', { class: 'plain voices-rows' }, ...rows.map(c => h('li', { class: `voice-row by-${c.by}`, 'data-voice': c.by },
      h('span', { class: `voice ${c.by}` }, VOICE[c.by]),
      h('b', null, horizonName(c.horizon)),
      h('span', { class: 'voice-from' }, voiceSource(c))))))
}

/**
 * The item's "Why this exists" section: its Why? control (the trail laid out on the map), the trail of quotes (each
 * interpretation marked as one), the commitments by voice where they disagree, and what the change log recorded.
 */
export function whyThisExists(ctx: Ctx, st: ProductState, it: Item, onWhy: (() => void) | null) {
  const t = trailOf(st, it)
  return h('section', { class: 'field why', 'aria-labelledby': `why-${it.id}` },
    h('div', { class: 'why-head' },
      h('div', { class: 'label', id: `why-${it.id}` }, 'Why this exists'),
      onWhy && t.said.length + t.steps.length > 0 ? h('button', { class: 'quiet small why-btn', type: 'button', 'data-act': 'why', title: 'Lay the trail out on the map (W; hold to peek)', 'aria-keyshortcuts': 'W', onclick: onWhy }, 'Why? on the map') : null),
    saidTrail(ctx, st, t.said),
    t.steps.length || t.differs ? h('div', { class: 'commitments' },
      t.differs ? voices(t.commitments) : null,
      t.steps.length ? h('div', { class: 'label hist-label' }, h('span', { class: 'voice recorded' }, 'Recorded'), ' in the change log') : null,
      t.steps.length ? history(t.steps) : null) : null)
}

/** A plan's quotes as a trail (the week's and month's goals): what was said, in the order it was said. */
export function planTrail(ctx: Ctx, st: ProductState, horizon: 'week' | 'month') {
  const plan = st.plans[horizon]
  return plan ? saidTrail(ctx, st, saidOf(st.sources, plan.evidence)) : h('p', { class: 'muted' }, 'No plan yet.')
}
