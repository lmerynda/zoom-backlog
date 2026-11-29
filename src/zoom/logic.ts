// Copied from zoom-in-architecture (spike, MIT): tiered fuzzy search (match, fuzzy, words) and the View/same helpers for Back/Forward. searchMap dropped.
/** A camera view to come back to; the selection is an element id, stable across model versions. */
export interface View { x: number; y: number; z: number; selected: string | null; here?: string | null }

/** Whether two views are the same place: one selection, about the same zoom and spot. */
export function same(a: View, b: View, viewportW: number) {
  return a.selected === b.selected && Math.abs(Math.log(a.z / b.z)) < 0.2 && Math.hypot(a.x - b.x, a.y - b.y) * a.z < viewportW * 0.15
}

/**
 * Fuzzy score of `query` against `text`: every query character must appear in order. Matches
 * at word starts and consecutive runs score higher; -1 means no match.
 */
export function fuzzy(query: string, text: string): number {
  // A space in the query stands for any separator, or none: "sign in" finds "sign-in" and "SignIn".
  const q = query.toLowerCase().replace(/\s+/g, ''), t = text.toLowerCase()
  if (!q) return 0
  let score = 0, ti = 0, run = 0
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi]
    let found = -1
    for (let j = ti; j < t.length; j++) if (t[j] === c) { found = j; break }
    if (found < 0) return -1
    const wordStart = found === 0 || /[\s._/-]/.test(text[found - 1]) || (text[found] >= 'A' && text[found] <= 'Z' && text[found - 1] >= 'a' && text[found - 1] <= 'z')
    run = found === ti ? run + 1 : 0
    score += 1 + (wordStart ? 6 : 0) + run * 3 - Math.min(found - ti, 8) * 0.3
    ti = found + 1
  }
  return score - t.length * 0.02
}

/** Words of a text, lower case, plurals folded: "Spies and reports" → spy, and, report. */
export function words(s: string): string[] {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem)
}
const stem = (w: string) => (w.length > 3 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

/**
 * How well `query` names `text`, in tiers that never mix: the whole of it (100), its start (80),
 * the starts of its words (60), anywhere inside it (40), and last, its letters in order (under 20).
 * Plurals and separators do not count: "spy" names "Spies and reports" by a word's start. -1: no match.
 */
export function match(query: string, text: string): number {
  const qw = words(query), tw = words(text)
  if (!qw.length || !tw.length) return -1
  const q = qw.join(''), t = tw.join('')
  if (q === t) return 100
  if (t.startsWith(q)) return 80 + Math.min(10, (10 * q.length) / t.length)
  // Every query word starts a word of the text, in order.
  let k = 0
  for (const w of tw) if (k < qw.length && w.startsWith(qw[k])) k++
  if (k === qw.length) return 60 + Math.min(10, (10 * q.length) / t.length)
  if (t.includes(q)) return 40
  const f = fuzzy(query, text)
  return f < 0 ? -1 : Math.min(19, f / 3)
}

/** A card's rectangle among its siblings, for moving between them with the arrow keys. */
export interface Slot { i: number; x: number; y: number; w: number; h: number }
export type Dir = 'left' | 'right' | 'up' | 'down'

/** Siblings in reading order: rows top to bottom (cards whose centres lie within the row's first card's half height), left to right. */
export function readingOrder(slots: Slot[]): Slot[] {
  const rest = [...slots].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x)
  const out: Slot[] = []
  while (rest.length) {
    const top = rest[0], cy = top.y + top.h / 2
    const row = rest.filter(s => Math.abs(s.y + s.h / 2 - cy) < top.h / 2).sort((a, b) => a.x - b.x)
    out.push(...row)
    for (const s of row) rest.splice(rest.indexOf(s), 1)
  }
  return out
}

/**
 * The sibling an arrow key moves to from card `from`: the nearest one lying that way, past the edge of
 * the card it leaves and, for left and right, in its row (the sideways offset counts twice); with none that way, the next (right, down) or
 * previous (left, up) card in reading order. -1 at either end, or when `from` is not among them.
 */
export function neighbour(slots: Slot[], from: number, dir: Dir): number {
  const a = slots.find(s => s.i === from)
  if (!a) return -1
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2
  const horizontal = dir === 'left' || dir === 'right', sign = dir === 'right' || dir === 'down' ? 1 : -1
  let best = -1, bestScore = Infinity
  for (const s of slots) {
    if (s.i === from) continue
    const dx = s.x + s.w / 2 - ax, dy = s.y + s.h / 2 - ay
    const along = (horizontal ? dx : dy) * sign, across = Math.abs(horizontal ? dy : dx)
    if (along <= (horizontal ? a.w : a.h) / 2) continue
    // Left and right stay in the row: the card must overlap this one's height.
    if (horizontal && (s.y >= a.y + a.h || s.y + s.h <= a.y)) continue
    const score = along + 2 * across
    if (score < bestScore) { bestScore = score; best = s.i }
  }
  if (best >= 0) return best
  const order = readingOrder(slots), k = order.findIndex(s => s.i === from)
  return order[k + sign]?.i ?? -1
}
