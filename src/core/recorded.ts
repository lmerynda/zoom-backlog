// A summary is recorded prose: who wrote it and when is in the log, and what it said then can outlive the graph. A
// sentence of it that says what the item waits on ("Waits on Warehouse Ops.") is the graph's to answer: where the live
// graph no longer bears it out (its blocker finished, its link removed), it is said as what was recorded, by whom and
// when, followed by what is true now (Astra 6.3 review 6, flaw 1 and acceptance test 1: Show announced Automate push
// permissions ready, and its description under the notice still said it waited on Warehouse Ops). Pure: Details, the
// item page, Plan, search and the map's face all read the same parts.
import type { Actor, Item, ProductState } from './types.ts'
import type { Standing } from './deps.ts'

/** A run of a summary: as written, or a dependency sentence the live graph no longer bears out (`then`) and what is true `now`. */
export type SummaryPart = { text: string } | { then: string; by: string; now: string }

/** A sentence that says what the item waits on: "Waits on Warehouse Ops.", "Still blocked by Payments.", "Depends on the ledger." */
const CLAIM = /^(?:it\s+)?(?:still\s+)?(?:waits|waiting|is\s+waiting|blocked|is\s+blocked|depends|is\s+dependent)\s+(?:on|by|for)\s+(.+?)[.!]?$/i

/** Who last wrote item `it`'s summary, and when ("the groomer, 30 Nov"): its creation or the last change that set it. */
export function recordedBy(st: ProductState, it: Item): { actor: Actor; at: string } | null {
  for (let k = st.changes.length - 1; k >= 0; k--) {
    const c = st.changes[k]
    if (c.ops.some(op => (op.op === 'item.create' && op.item.id === it.id) || (op.op === 'item.update' && op.id === it.id && op.after.summary != null))) return { actor: c.actor, at: c.at }
  }
  return null
}

/** "Recorded by the groomer, 30 Nov": who wrote the words, and when, its day in the reader's own time zone as the change log reads it. */
const byWords = (by: { actor: Actor; at: string } | null) => (by ? `Recorded by ${by.actor === 'groomer' ? 'the groomer' : 'you'}, ${new Date(by.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Recorded earlier')

/** What the item waits on now, said as the graph says it. */
function nowWords(it: Item, standing: Standing): string {
  if (it.status === 'done') return 'It is finished.'
  if (it.status === 'dropped') return 'It was dropped.'
  const w = standing.waitsOn
  if (!w.length) return 'Now it waits on nothing open.'
  const names = w.map(d => (d.st.product.id === it.productId ? d.it.title : `${d.it.title} (${d.st.product.name})`))
  return `Now it waits on ${names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}.`
}

/**
 * Item `it`'s summary in parts: each sentence as written, except one that says the item waits on something none of the
 * open work it waits on now is (by its product's or its own name), which is said as recorded with what is true now.
 */
export function summaryParts(st: ProductState, it: Item, standing: Standing): SummaryPart[] {
  const out: SummaryPart[] = []
  const sentences = it.summary.match(/[^.!?]+(?:[.!?]+|$)\s*/g) ?? []
  for (const s of sentences) {
    const m = CLAIM.exec(s.trim())
    const named = m?.[1].toLowerCase()
    const holds = !!named && it.status === 'open' && standing.waitsOn.some(d => [d.st.product.name, d.it.title].some(n => { const x = n.toLowerCase(); return x.includes(named) || named.includes(x) }))
    if (!m || holds) { const last = out.at(-1); if (last && 'text' in last) last.text += s; else out.push({ text: s }); continue }
    out.push({ then: s.trim(), by: byWords(recordedBy(st, it)), now: nowWords(it, standing) })
    if (/\s$/.test(s)) out.push({ text: ' ' })
  }
  return out
}

/** The parts as plain words, for the map's face and search: 'Recorded by the groomer, 30 Nov: “Waits on Warehouse Ops.” Now it waits on nothing open.' */
export const summaryText = (parts: SummaryPart[]): string => parts.map(p => ('text' in p ? p.text : `${p.by}: “${p.then}” ${p.now}`)).join('').trim()
