// The decision trail, read from what the app already holds: an item's evidence in the order it was said, its
// commitment history from the change log, and the reverse, every item and goal a source's line supports. Pure: the
// details panel, the map's Why and the reader draw from it. See docs/design.md, "The decision trail".
import type { Actor, Evidence, Horizon, Item, ProductState, SourceKind, SourceMeta, Status } from './core/types.ts'
import { horizonName, isHorizon } from './core/horizon.ts'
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
}

/** One logged change to the item: what moved and who moved it, with the reason they gave. */
export interface Step {
  seq: number; at: string; actor: Actor; reason: string
  /** Undone later (its row in the log is struck); an undo itself is a step too. */
  undone: boolean
  what: 'created' | 'moved' | 'status' | 'renamed' | 'reworded' | 'cited'
  /** In words: "Q1 2027", "Open", the old title; null for a creation. */
  from: string | null
  to: string
  /** The horizon the step put the item in, for a creation or a move. */
  horizon: Horizon | null
}

/** A commitment the trail holds: said in a meeting, logged by a change, or where the item is now. */
export interface Commitment { horizon: Horizon; on: string; by: 'said' | 'logged' | 'now'; label: string; who: string | null }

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
export function saysHorizon(text: string): Horizon | null {
  let best: { at: number; h: Horizon } | null = null
  for (const [re, to] of SAYS) {
    const m = re.exec(text)
    if (m && (!best || m.index < best.at)) best = { at: m.index, h: to(m) }
  }
  return best && isHorizon(best.h) ? best.h : null
}

const STATUS_WORD: Record<Status, string> = { open: 'Open', done: 'Done', dropped: 'Dropped' }
const where = (it: Pick<Item, 'horizon' | 'status'>) => (it.status === 'open' ? horizonName(it.horizon) : STATUS_WORD[it.status])

/** Each cited passage in the order it was said: by its meeting's date, then its line. */
export function saidOf(sources: SourceMeta[], evidence: Evidence[]): Said[] {
  const meta = new Map(sources.map(s => [s.id, s]))
  return evidence.map(ev => {
    const s = meta.get(ev.sourceId)
    const { speaker, words } = speakerOf(ev.quote, s?.kind ?? null)
    return { evidence: ev, source: s ? { id: s.id, title: s.title, occurredOn: s.occurredOn, kind: s.kind } : null, speaker, words, says: saysHorizon(words) }
  }).sort((a, b) => (a.source?.occurredOn ?? '').localeCompare(b.source?.occurredOn ?? '') || a.evidence.from - b.evidence.from)
}

/** The log's changes to item `id`, oldest first. */
export function stepsOf(st: ProductState, id: string): Step[] {
  const out: Step[] = []
  for (const c of st.changes) {
    const base = { seq: c.seq, at: c.at, actor: c.actor, reason: c.reason, undone: c.undoneBy != null }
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
    ...said.filter(s => s.says).map(s => ({ horizon: s.says!, on: s.source?.occurredOn ?? '', by: 'said' as const, label: `${s.source?.title ?? s.evidence.sourceId}, line ${s.evidence.from}`, who: s.speaker })),
    ...steps.filter(s => s.horizon && !s.undone).map(s => ({ horizon: s.horizon!, on: s.at.slice(0, 10), by: 'logged' as const, label: s.reason, who: s.actor === 'groomer' ? 'Groomer' : 'You' })),
  ]
  if (it.status === 'open') commitments.push({ horizon: it.horizon, on: '', by: 'now', label: 'Where it is now', who: null })
  return { said, steps, commitments, differs: new Set(commitments.map(c => c.horizon)).size > 1 }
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
