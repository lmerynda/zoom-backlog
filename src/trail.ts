// The decision trail, read from what the app already holds: an item's evidence in the order it was said, its
// commitment history from the change log, and the reverse, every item and goal a source's line supports. Pure: the
// details panel, the map's Why and the reader draw from it. See docs/design.md, "The decision trail".
import type { Actor, Evidence, Horizon, Item, ProductState, SourceKind, SourceMeta, Status } from './core/types.ts'
import { horizonName, isHorizon, localDay } from './core/horizon.ts'
import { horizonNodeId, itemId } from './model.ts'

/** One cited passage, as it was said: the meeting it is from, who said it where the line names them, and the horizon its words name. */
export interface Said {
  evidence: Evidence
  source: { id: string; title: string; occurredOn: string; kind: SourceKind } | null
  /** The speaker a transcript line opens with ("Dev: In Q1 2027 we…"); notes and documents name none. */
  speaker: string | null
  /** The quote without its speaker's prefix. */
  words: string
  /** The horizon the words commit to, where they name one ("In Q1 2027", "This sprint", "Goal for the month"). */
  says: Horizon | null
  /** The words that horizon is read from, and whether they name it outright (a quarter) or it is read out of them ("this sprint"). */
  reading: Reading | null
}

/** Where a sentence's horizon comes from: its own words (`phrase`), naming it outright (`literal`) or interpreted from them. */
export interface Reading { phrase: string; literal: boolean }

/** One logged change to the item: what moved and who moved it, with the reason they gave. */
export interface Step {
  seq: number; at: string; actor: Actor; reason: string
  /** Undone later (its row in the log is struck); an undo itself is a step too, `undo`. */
  undone: boolean
  /** An undo (or redo) of an earlier change: the log's row, which the trail reads as the strike on the step it undid. */
  undo: boolean
  what: 'created' | 'moved' | 'status' | 'renamed' | 'reworded' | 'cited'
  /** In words: "Q1 2027", "Open", the old title; null for a creation. */
  from: string | null
  to: string
  /** The horizon the step put the item in, for a creation or a move. */
  horizon: Horizon | null
}

/**
 * A commitment the trail holds, by whose voice (Astra 6.3 review 2, proposal E): `said` in a meeting in so many words (a
 * quarter named outright), `interpreted` from a meeting's relative words ("this sprint" read as This week), `recorded`
 * by a change in the log, or where the item is `now`. `label` is the meeting's name or the change's reason; `phrase`
 * the words a said or interpreted horizon was read from.
 */
export interface Commitment { horizon: Horizon; on: string; by: 'said' | 'interpreted' | 'recorded' | 'now'; label: string; who: string | null; phrase: string | null }

export interface Trail { said: Said[]; steps: Step[]; commitments: Commitment[]; /** The commitments name more than one horizon. */ differs: boolean }

/** A card a cited line supports: an item, an epic or a plan's goal, with its node on the map. */
export interface Ref { node: string; itemId: string | null; kind: 'item' | 'epic' | 'goal'; title: string; where: string; status: Status | null }

// A speaker is one or two capitalised words before a colon: "Dev:", "Zoë:", "Ana Lima:". "Goal for the week:" is not.
const SPEAKER = /^([\p{Lu}][\p{L}'’.-]*(?: [\p{Lu}][\p{L}'’.-]*)?):\s+(.+)$/su

/** The speaker and words of a transcript line; a line of notes or a document has no speaker. */
export function speakerOf(text: string, kind: SourceKind | null): { speaker: string | null; words: string } {
  const m = kind === 'transcript' ? SPEAKER.exec(text) : null
  return m ? { speaker: m[1], words: m[2] } : { speaker: null, words: text }
}

const SAYS: [RegExp, (m: RegExpExecArray) => Horizon][] = [
  [/\bQ([1-4])\s+(\d{4})\b/, m => `${m[2]}-Q${m[1]}` as Horizon],
  [/\b(?:this|for the|next) (?:week|sprint)\b/i, () => 'week'],
  [/\b(?:this|for the|next) month\b/i, () => 'month'],
]

/** The horizon a sentence commits to: the first of a quarter ("Q1 2027"), a week or sprint, or a month it names. */
export const saysHorizon = (text: string): Horizon | null => saysOf(text)?.horizon ?? null

/**
 * The horizon a sentence commits to and the words it is read from: "In Q1 2027" names its quarter outright, "this
 * sprint" and "this month" are read relative to the meeting (an interpretation).
 */
export function saysOf(text: string): (Reading & { horizon: Horizon }) | null {
  let best: { at: number; h: Horizon; phrase: string; literal: boolean } | null = null
  for (const [k, [re, to]] of SAYS.entries()) {
    const m = re.exec(text)
    if (!m || (best && m.index >= best.at)) continue
    // "In Q1 2027": the preposition in front of a quarter is part of what was said.
    const lead = k === 0 ? /\b(?:in|by|for|from|until)\s+$/i.exec(text.slice(0, m.index)) : null
    best = { at: lead ? lead.index : m.index, h: to(m), phrase: text.slice(lead ? lead.index : m.index, m.index + m[0].length), literal: k === 0 }
  }
  return best && isHorizon(best.h) ? { horizon: best.h, phrase: best.phrase, literal: best.literal } : null
}

const STATUS_WORD: Record<Status, string> = { open: 'Open', done: 'Done', dropped: 'Dropped' }
const where = (it: Pick<Item, 'horizon' | 'status'>) => (it.status === 'open' ? horizonName(it.horizon) : STATUS_WORD[it.status])

/** Each cited passage in the order it was said: by its meeting's date, then its line. */
export function saidOf(sources: SourceMeta[], evidence: Evidence[]): Said[] {
  const meta = new Map(sources.map(s => [s.id, s]))
  return evidence.map(ev => {
    const s = meta.get(ev.sourceId)
    const { speaker, words } = speakerOf(ev.quote, s?.kind ?? null)
    const r = saysOf(words)
    return { evidence: ev, source: s ? { id: s.id, title: s.title, occurredOn: s.occurredOn, kind: s.kind } : null, speaker, words, says: r?.horizon ?? null, reading: r ? { phrase: r.phrase, literal: r.literal } : null }
  }).sort((a, b) => (a.source?.occurredOn ?? '').localeCompare(b.source?.occurredOn ?? '') || a.evidence.from - b.evidence.from)
}

/** The log's changes to item `id`, oldest first. */
export function stepsOf(st: ProductState, id: string): Step[] {
  const out: Step[] = []
  for (const c of st.changes) {
    const base = { seq: c.seq, at: c.at, actor: c.actor, reason: c.reason, undone: c.undoneBy != null, undo: c.undoes != null }
    for (const op of c.ops) {
      if (op.op === 'item.create' && op.item.id === id) out.push({ ...base, what: 'created', from: null, to: where(op.item), horizon: op.item.status === 'open' ? op.item.horizon : null })
      if (op.op !== 'item.update' || op.id !== id) continue
      const { before: b, after: a } = op
      if (a.horizon !== undefined && a.horizon !== b.horizon) out.push({ ...base, what: 'moved', from: b.horizon ? horizonName(b.horizon) : null, to: horizonName(a.horizon), horizon: a.horizon })
      if (a.status !== undefined && a.status !== b.status) out.push({ ...base, what: 'status', from: b.status ? STATUS_WORD[b.status] : null, to: STATUS_WORD[a.status], horizon: null })
      if (a.title !== undefined && a.title !== b.title) out.push({ ...base, what: 'renamed', from: b.title ?? null, to: a.title, horizon: null })
      if (a.summary !== undefined && a.summary !== b.summary) out.push({ ...base, what: 'reworded', from: null, to: a.summary, horizon: null })
      if (a.evidence !== undefined) out.push({ ...base, what: 'cited', from: null, to: `${a.evidence.length} ${a.evidence.length === 1 ? 'quote' : 'quotes'}`, horizon: null })
    }
  }
  return out
}

/** An item's whole trail: what was said, what the log did, and every commitment the two hold with where it is now. */
export function trailOf(st: ProductState, it: Item): Trail {
  const said = saidOf(st.sources, it.evidence)
  const steps = stepsOf(st, it.id)
  const commitments: Commitment[] = [
    ...said.filter(s => s.says && s.reading).map(s => ({ horizon: s.says!, on: s.source?.occurredOn ?? '', by: s.reading!.literal ? 'said' as const : 'interpreted' as const,
      label: s.source ? meetingName(s.source.title, s.source.occurredOn) : s.evidence.sourceId, who: s.speaker, phrase: s.reading!.phrase })),
    ...steps.filter(s => s.horizon && !s.undone && !s.undo).map(s => ({ horizon: s.horizon!, on: localDay(s.at), by: 'recorded' as const, label: s.reason, who: s.actor === 'groomer' ? 'Groomer' : 'You', phrase: null })),
  ]
  if (it.status === 'open') commitments.push({ horizon: it.horizon, on: '', by: 'now', label: 'Where it is now', who: null, phrase: null })
  return { said, steps, commitments, differs: new Set(commitments.map(c => c.horizon)).size > 1 }
}

/**
 * One moment of an item's trail, in the order it happened (Astra 6.3 review 4, proposal E): a passage said in a meeting,
 * a change the log recorded, or where the item is now. `on` is the day (a meeting's date, a change's local day).
 */
export type Moment =
  | { k: 'said'; on: string; said: Said }
  | { k: 'step'; on: string; step: Step }

/** The trail as one chronology: what was said and what the log did, by day (a meeting before a change on its day); an undo is read as the strike on what it undid, not a row. */
export function momentsOf(t: Pick<Trail, 'said' | 'steps'>): Moment[] {
  const said: Moment[] = t.said.map(s => ({ k: 'said', on: s.source?.occurredOn ?? '', said: s }))
  const steps: Moment[] = t.steps.filter(s => !s.undo).map(s => ({ k: 'step', on: localDay(s.at), step: s }))
  // A stable sort keeps the said in the order they were said and the steps in the log's order.
  return [...said, ...steps].sort((a, b) => a.on.localeCompare(b.on) || Number(a.k === 'step') - Number(b.k === 'step'))
}

/**
 * How the timing of a commitment moved, in one plain account where the trail names more than one period (null where
 * it names one): `changed` when the chronology carries it (each later word stands, and the log recorded the latest of
 * them), else the evidence and the log simply differ. Where the recorded reason cites an older period it says so, as
 * the reason's own words do (Astra 6.3 review 4, proposal E: "Recorded for This week. The groomer's explanation refers
 * to Q1 2027.").
 */
export interface Timing { changed: boolean; head: string; text: string }

export function timingOf(t: Trail, status: Status = 'open'): Timing | null {
  if (!t.differs) return null
  const said = t.commitments.filter(c => c.by === 'said' || c.by === 'interpreted').sort((a, b) => a.on.localeCompare(b.on))
  const recorded = t.steps.filter(s => s.horizon && !s.undone && !s.undo).at(-1) ?? null
  const now = t.commitments.find(c => c.by === 'now') ?? null
  // Each period once, in the order the meetings named them: "Q1 2027 at the Roadmap offsite (20 Nov), then This week…".
  const runs = said.filter((c, k) => k === 0 || c.horizon !== said[k - 1].horizon)
  const at = (c: Commitment) => `${horizonName(c.horizon)} at ${c.label}${c.on ? ` (${dayMonth(c.on)})` : ''}`
  const parts: string[] = []
  // The timing changed is read on into its periods as one sentence ("The timing changed from Q1 2027 at Roadmap offsite
  // (20 Nov) to This week at Sprint planning (30 Nov).", Astra 6.3 review 5, flaw 12: "The timing changed Q1 2027 at…").
  const latest = said.at(-1)?.horizon
  const changed = runs.length > 1 && latest === (recorded?.horizon ?? now?.horizon)
  if (changed) parts.push(`from ${at(runs[0])} to ${runs.slice(1).map(at).join(', then to ')}.`)
  else if (runs.length) parts.push(`Said for ${runs.map(at).join(', then for ')}.`)
  if (recorded) {
    const cites = saysOf(recorded.reason)?.horizon
    const who = recorded.actor === 'groomer' ? 'The groomer’s explanation' : 'Your note'
    parts.push(`Recorded for ${horizonName(recorded.horizon!)}${cites && cites !== recorded.horizon ? `. ${who} refers to ${horizonName(cites)}` : ''}.`)
  }
  const last = recorded?.horizon ?? said.at(-1)?.horizon ?? null
  if (status !== 'open') parts.push(`Now ${status === 'done' ? 'done' : 'dropped'}.`)
  else if (now && now.horizon !== last) parts.push(`Now in ${horizonName(now.horizon)}.`)
  // The timing changed where the latest words are what the log recorded (or, with none recorded, where the item is).
  return { changed, head: changed ? 'The timing changed' : 'The evidence and the log differ.', text: parts.join(' ') }
}

/** The earliest commitment, said or logged, that differs from where the item is now; null when none does. */
export function previousCommitment(cs: Commitment[]): Commitment | null {
  const now = cs.find(c => c.by === 'now')
  return (now && cs.filter(c => c.by !== 'now' && c.horizon !== now.horizon).sort((a, b) => a.on.localeCompare(b.on))[0]) || null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "20 Nov" from an ISO date or timestamp (its date part as written: a meeting's date has no time zone). */
export function dayMonth(iso: string): string {
  // A change's timestamp is read in the viewer's own time zone, as the change log reads it.
  const t = iso.includes('T') ? new Date(iso) : null
  if (t && !Number.isNaN(t.getTime())) return `${t.getDate()} ${MONTHS[t.getMonth()]}`
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : iso
}

/** A meeting's name without the date its title ends with when that is its date ("Roadmap offsite, 20 Nov" on 20 Nov). */
export function meetingName(title: string, occurredOn: string): string {
  const tail = `, ${dayMonth(occurredOn)}`
  return title.endsWith(tail) && title.length > tail.length ? title.slice(0, -tail.length) : title
}

/** Every item and goal citing source `sourceId`, by the line it cites (each line of a range): a dropped item is left out. */
export function citations(st: ProductState, sourceId: string): Map<number, Ref[]> {
  const out = new Map<number, Ref[]>()
  const add = (ev: Evidence, ref: Ref) => {
    if (ev.sourceId !== sourceId) return
    for (let n = ev.from; n <= ev.to; n++) {
      const list = out.get(n) ?? []
      if (!list.some(r => r.node === ref.node)) list.push(ref)
      out.set(n, list)
    }
  }
  for (const h of ['week', 'month'] as const) {
    const plan = st.plans[h]
    if (plan) for (const ev of plan.evidence) add(ev, { node: horizonNodeId(st.product.id, h), itemId: null, kind: 'goal', title: plan.goal, where: `${horizonName(h)}'s goal`, status: null })
  }
  for (const it of st.items) {
    if (it.status === 'dropped') continue
    for (const ev of it.evidence) add(ev, { node: itemId(it.id), itemId: it.id, kind: it.kind, title: it.title, where: where(it), status: it.status })
  }
  return out
}

/** The meeting footprint: every item and goal citing source `sourceId`, once each, goals first then the log's order. */
export function footprint(st: ProductState, sourceId: string): Ref[] {
  const seen = new Map<string, Ref>()
  for (const [, refs] of [...citations(st, sourceId)].sort((a, b) => a[0] - b[0])) for (const r of refs) if (!seen.has(r.node)) seen.set(r.node, r)
  return [...seen.values()].sort((a, b) => Number(b.kind === 'goal') - Number(a.kind === 'goal'))
}

/** "3 items and 1 goal": what a footprint lights, in words. */
export function footprintWords(refs: Ref[]): string {
  const goals = refs.filter(r => r.kind === 'goal').length, items = refs.length - goals
  const part = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '')
  return [part(items, 'item'), part(goals, 'goal')].filter(Boolean).join(' and ') || 'nothing on the map'
}

/** A citation's address part: `#cite=<product>/<source>/<from>-<to>`, and back. */
export const citeHash = (productId: string, ev: Pick<Evidence, 'sourceId' | 'from' | 'to'>) => `#cite=${encodeURIComponent(productId)}/${encodeURIComponent(ev.sourceId)}/${ev.from}-${ev.to}`

export function readCite(hash: string): { productId: string; sourceId: string; from: number; to: number } | null {
  const m = /^#cite=([^/]+)\/([^/]+)\/(\d+)-(\d+)$/.exec(hash)
  if (!m) return null
  const from = Number(m[3]), to = Number(m[4])
  if (from < 1 || to < from) return null
  return { productId: decodeURIComponent(m[1]), sourceId: decodeURIComponent(m[2]), from, to }
}
