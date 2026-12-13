// "Why this exists" in Details: an item's decision trail. What was said, in the order it was said (the date, the
// meeting, the quote in the voice of the person who said it, its line), then what the log did with it (each move with
// who made it and the reason they gave, labelled as theirs), then the commitments side by side where they differ.
import type { Item, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { dayMonth, meetingName, previousCommitment, saidOf, trailOf, type Commitment, type Said, type Step } from '../trail.ts'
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
    'aria-label': `${s.speaker ? `${s.speaker} said` : 'Written'} in ${title}${s.source ? ` on ${dayMonth(s.source.occurredOn)}` : ''}, ${lineWords(ev.from, ev.to).toLowerCase()}: ${s.words}`,
    onclick: (e: Event) => ctx.openReader(productId, ev, e.currentTarget as HTMLElement) },
    h('span', { class: 'said-head' },
      h('time', { class: 'said-date', datetime: s.source?.occurredOn ?? '' }, s.source ? dayMonth(s.source.occurredOn) : ''),
      h('span', { class: 'said-where' }, name),
      h('span', { class: 'said-line' }, `${lineWords(ev.from, ev.to)} ↗`)),
    h('q', { class: 'quote-text' }, s.words),
    h('span', { class: 'quote-where' }, s.speaker ? h('span', { class: 'said-by' }, s.speaker) : null, s.speaker ? ` said in ${name}` : `Written in ${name}`))
}

/** The trail of quotes: one stop each, in the order they were said, joined by a line. */
export function saidTrail(ctx: Ctx, st: ProductState, said: Said[]) {
  if (!said.length) return h('p', { class: 'muted' }, 'No quotes cite this yet.')
  return h('ol', { class: 'quotes trail' }, ...said.map(s => h('li', null, saidStop(ctx, st.product.id, s))))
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

/** "Previous commitment Q1 2027 · Current commitment This week": the earliest commitment that differs from now, and now. */
function commitmentRows(cs: Commitment[]) {
  const now = cs.find(c => c.by === 'now'), prev = previousCommitment(cs)
  if (!now && !prev) return null
  const said = (c: Commitment) => c.by === 'said' ? `${c.who ? `${c.who}, ` : ''}${c.label.replace(/, line \d+$/, '')}` : `${c.who}, ${dayMonth(c.on)}`
  return h('dl', { class: 'commit' },
    prev && h('dt', null, 'Previous commitment'), prev && h('dd', null, h('b', null, horizonName(prev.horizon)), h('span', { class: 'muted' }, ` ${said(prev)}`)),
    now && h('dt', null, 'Current commitment'), now && h('dd', null, h('b', null, horizonName(now.horizon))))
}

/** Every commitment the trail holds, in time order, each with its source: what each meeting said and what each change did. */
function compareTable(cs: Commitment[]) {
  const rows = [...cs].sort((a, b) => (a.by === 'now' ? 1 : b.by === 'now' ? -1 : a.on.localeCompare(b.on)))
  const by = { said: 'Said', logged: 'Logged', now: 'Now' }
  return h('table', { class: 'compare' },
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'When'), h('th', { scope: 'col' }, 'Commitment'), h('th', { scope: 'col' }, 'From'))),
    h('tbody', null, ...rows.map(c => h('tr', { class: `by-${c.by}` },
      h('td', null, c.by === 'now' ? 'Now' : dayMonth(c.on)),
      h('td', null, h('b', null, horizonName(c.horizon))),
      h('td', null, h('span', { class: 'by' }, by[c.by]), ' ', c.by === 'said' ? `${c.who ? `${c.who}, ` : ''}${c.label}` : c.by === 'logged' ? `${c.who}: ${c.label}` : 'Where the item is now')))))
}

/** Whether Compare commitments is open, per item, while the page lives: a live re-render keeps it as it was. */
const comparing = new Set<string>()

/**
 * The item's "Why this exists" section: its Why? control (the trail laid out on the map), the trail of quotes, its
 * commitments and the log's history of it.
 */
export function whyThisExists(ctx: Ctx, st: ProductState, it: Item, onWhy: (() => void) | null) {
  const t = trailOf(st, it)
  const table = h('div', { class: 'compare-wrap', id: `compare-${it.id}`, hidden: !comparing.has(it.id) }, compareTable(t.commitments))
  const compare = t.differs ? h('button', { class: 'quiet small', type: 'button', 'data-act': 'compare', 'aria-expanded': comparing.has(it.id), 'aria-controls': `compare-${it.id}`,
    onclick: (e: Event) => {
      const b = e.currentTarget as HTMLButtonElement, open = !comparing.has(it.id)
      if (open) comparing.add(it.id); else comparing.delete(it.id)
      b.setAttribute('aria-expanded', String(open)); table.hidden = !open
    } }, 'Compare commitments') : null
  return h('section', { class: 'field why', 'aria-labelledby': `why-${it.id}` },
    h('div', { class: 'why-head' },
      h('div', { class: 'label', id: `why-${it.id}` }, 'Why this exists'),
      onWhy && t.said.length + t.steps.length > 0 ? h('button', { class: 'quiet small why-btn', type: 'button', 'data-act': 'why', title: 'Lay the trail out on the map (W; hold to peek)', 'aria-keyshortcuts': 'W', onclick: onWhy }, 'Why? on the map') : null),
    saidTrail(ctx, st, t.said),
    t.steps.length || t.differs ? h('div', { class: 'commitments' },
      commitmentRows(t.commitments),
      compare, t.differs ? table : null,
      t.steps.length ? h('div', { class: 'label hist-label' }, 'History, from the change log') : null,
      t.steps.length ? history(t.steps) : null) : null)
}

/** A plan's quotes as a trail (the week's and month's goals): what was said, in the order it was said. */
export function planTrail(ctx: Ctx, st: ProductState, horizon: 'week' | 'month') {
  const plan = st.plans[horizon]
  return plan ? saidTrail(ctx, st, saidOf(st.sources, plan.evidence)) : h('p', { class: 'muted' }, 'No plan yet.')
}
