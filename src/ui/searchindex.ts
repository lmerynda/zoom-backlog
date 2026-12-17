// What search finds, and in what order: every card's name and goal, items' summaries, products' visions, every quote the
// cards cite, every line of every source (groomed or not), material by its title and the change log's reasons. Pure:
// the box (search.ts) hands in the backlog and the source lines it has loaded. See docs/design.md, "Search".
import { match } from '../zoom/logic.ts'
import { horizonNodeId, itemId, productNodeId, type Backlog } from '../model.ts'
import type { ProductId, ProductState, SourceId } from '../core/types.ts'
import { cardsTouched } from './changes.ts'
import { isSample } from '../sample.ts'

/**
 * The kind of thing a result is; each has its section and its filter tab (Meetings holds quotes and meetings). A quote or
 * a line holding the query word for word is an exact quote; one holding its words apart is listed with Meetings.
 */
export type Group = 'place' | 'quote' | 'item' | 'goal' | 'meeting' | 'change'
/**
 * How the words were found: the whole query as words of the text ('exact'), every word starting a word of it ('words'),
 * the query inside a word ('part'), or a name's letters in order ('near').
 */
export type Strength = 'exact' | 'words' | 'part' | 'near'
/** Rank order, never mixed: exact first, then what is in the product you are in, then all words elsewhere, then the rest. */
export type Tier = 0 | 1 | 2 | 3

/** What a result's words were found in: the text, and the hit at [at, at + len). */
export interface Said { kind: 'quote' | 'line' | 'goal' | 'vision' | 'summary' | 'reason'; text: string; at: number; len: number }

/** Where Enter takes a result. */
export type Dest =
  | { to: 'card'; id: string }
  /** A card, the quote of `sourceId` from line `from` lit and focused in Details. */
  | { to: 'quote'; id: string; sourceId: SourceId; from: number; to2: number; quote: string }
  /** A line nothing cites yet (material awaiting grooming): its product, then the reader at the line. */
  | { to: 'line'; id: string; productId: ProductId; sourceId: SourceId; line: number; quote: string }
  /** Material found by its title: its product, then the reader. */
  | { to: 'source'; id: string; productId: ProductId; sourceId: SourceId }
  /** A change: the card it touched, and its row in Changes. */
  | { to: 'change'; id: string; productId: ProductId; seq: number }

export interface Result {
  /** What it names, stable across runs of the same query (the active option is kept by it). */
  key: string
  group: Group
  strength: Strength
  tier: Tier
  /** Higher first, within the whole list. */
  score: number
  /** Why it is here, said on the row: "Exact phrase", "In Harbor Notes", "All words", "Similar spelling". */
  why: string
  name: string
  where: string
  said?: Said
  productId: ProductId | null
  /** The card it shows on the map (Open on map, the arrow keys' preview). */
  card: string
  dest: Dest
  /** A quote's or a line's place in its source: for the preview's context and Read meeting. */
  passage?: { productId: ProductId; sourceId: SourceId; from: number; to: number }
  /** The cards this result belongs to as one decision: its own card, the cards citing its line, the cards a change touched. */
  ties?: string[]
  /** Weaker results about the same decision (decisions): its quote, the goal citing it, the change that made it. */
  related?: Result[]
}

/** Source lines by `${productId}/${sourceId}`, as far as they are loaded. */
export type Lines = (productId: ProductId, sourceId: SourceId) => string[] | undefined

export interface Ask {
  query: string
  /** The product the view is in: its matches rank right after the exact ones. */
  here: ProductId | null
  /** Only this product's results; null, everywhere. */
  scope: ProductId | null
}

const KIND_WORD: Record<string, string> = { product: 'Product', horizon: 'Horizon', done: 'Done', epic: 'Epic', item: 'Item' }

// ----- matching -----

/** A text lower-cased with its accents dropped, and for each of its characters the index in the original it came from. */
interface Folded { s: string; at: number[] }
const MARKS = /\p{M}/gu
const WORDY = /[\p{L}\p{N}]/u

export function fold(text: string): Folded {
  let s = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) {
    const f = text[i].normalize('NFD').replace(MARKS, '').toLowerCase()
    for (let k = 0; k < f.length; k++) at.push(i)
    s += f
  }
  at.push(text.length)
  return { s, at }
}

/** A query folded as texts are, its spaces collapsed, and its words. */
export interface Query { phrase: string; words: string[] }
export function query(q: string): Query {
  const phrase = fold(q.trim()).s.replace(/\s+/g, ' ')
  return { phrase, words: phrase.split(/[^\p{L}\p{N}]+/u).filter(Boolean) }
}

/** The least fuzzy score (logic.ts match) a similar spelling needs. */
const NEAR = 6
const wordAt = (s: string, i: number) => i >= 0 && i < s.length && WORDY.test(s[i])
/** Whether `w` starts a word of folded text `s` ("4" starts none of "Q4 2026"). */
function startsWord(s: string, w: string): boolean {
  for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) if (!wordAt(s, i - 1)) return true
  return false
}

/** Where and how well query `q` is in `text`; `near` too (letters in order) for a short text such as a name. */
export function locateIn(text: string, q: Query, near = false): { strength: Strength; at: number; len: number; near?: number } | null {
  if (!q.phrase || !text) return null
  const f = fold(text), s = f.s, back = (i: number, n: number) => ({ at: f.at[i], len: f.at[i + n] - f.at[i] })
  let part = -1
  for (let i = s.indexOf(q.phrase); i >= 0; i = s.indexOf(q.phrase, i + 1)) {
    const starts = !wordAt(s, i - 1) || !WORDY.test(q.phrase[0]), ends = !wordAt(s, i + q.phrase.length) || !WORDY.test(q.phrase.at(-1)!)
    if (starts && ends) return { strength: 'exact', ...back(i, q.phrase.length) }
    if (part < 0) part = i
  }
  // Every word of the query starts a word of the text, in any order ("gate shuttle" in "the shuttle at Gate 4").
  if (q.words.length) {
    let best = -1, bestLen = 0
    const all = q.words.every(w => {
      for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) if (!wordAt(s, i - 1)) { if (w.length > bestLen) { best = i; bestLen = w.length } return true }
      return false
    })
    if (all) return { strength: 'words', ...back(best, bestLen) }
  }
  if (part >= 0) return { strength: 'part', ...back(part, q.phrase.length) }
  if (near && text.length <= 120) {
    // Letters in order count only where they mostly start words or run together ("dsply nxt" 11, "harbr" 13.5): "gate 4"
    // scattered through "Migrate saved cards (Q4 2026)" scores 3.4 and says nothing.
    const m = match(q.phrase, text)
    if (m >= NEAR) return { strength: 'near', at: 0, len: 0, near: m }
  }
  return null
}

/**
 * Where a query of three or more letters sits in a text, for the snippet's mark: the whole query, or else, when every
 * word of it is there, its longest word. Null when the text does not hold it.
 */
export function locate(text: string, q: string): { at: number; len: number } | null {
  if (q.trim().length < 3) return null
  const m = locateIn(text, query(q))
  return m && m.strength !== 'near' ? { at: m.at, len: m.len } : null
}

// ----- ranking -----

/** What the words were found in counts within a tier: a name above a goal above a quote above a summary. */
const WEIGHT = { title: 50, goal: 44, quote: 40, vision: 30, summary: 25, reason: 15 } as const

function tierOf(strength: Strength, here: boolean): Tier {
  if (strength === 'exact') return 0
  if (here && strength !== 'near') return 1
  return strength === 'words' ? 2 : 3
}

function whyOf(strength: Strength, here: boolean, whole: boolean, product: string): string {
  if (strength === 'exact') return whole ? 'Exact title' : 'Exact phrase'
  const how = strength === 'words' ? 'all words' : strength === 'part' ? 'inside a word' : 'similar spelling'
  if (here && strength !== 'near') return `In ${product}, ${how}`
  return how[0].toUpperCase() + how.slice(1)
}

/** Where a card sits, its holders from the product down ("Harbor Notes › This week"), so same-named cards tell apart. */
export function wherePath(bl: Backlog, id: string): string {
  const t = bl.tree, out: string[] = []
  const i = t.byId.get(id)
  if (i == null) return ''
  for (let a = t.parent[i]; a > 0; a = t.parent[a]) out.unshift(bl.data[a].title)
  return out.join(' › ')
}

/** A quote the cards cite: its source lines, its words, and the cards citing it, items first. */
interface Passage { productId: ProductId; sourceId: SourceId; from: number; to: number; quote: string; cards: string[] }

/** Every quote the product's cards cite, by source, items before plans. */
function passagesOf(bl: Backlog, st: ProductState): Passage[] {
  const pid = st.product.id, by = new Map<string, Passage>()
  const cite = (card: string, ev: { sourceId: SourceId; from: number; to: number; quote: string }) => {
    if (!bl.tree.byId.has(card)) return
    const k = `${ev.sourceId}/${ev.from}/${ev.to}`
    const p = by.get(k) ?? { productId: pid, sourceId: ev.sourceId, from: ev.from, to: ev.to, quote: ev.quote, cards: [] }
    if (!p.cards.includes(card)) p.cards.push(card)
    by.set(k, p)
  }
  for (const it of st.items) for (const ev of it.evidence) cite(itemId(it.id), ev)
  for (const h of ['week', 'month'] as const) for (const ev of st.plans[h]?.evidence ?? []) cite(horizonNodeId(pid, h), ev)
  return [...by.values()]
}

/** The cards that cite line `n` of a source, items first. */
export function citing(bl: Backlog, productId: ProductId, sourceId: SourceId, n: number): string[] {
  const st = bl.states.get(productId)
  if (!st) return []
  return [...new Set(passagesOf(bl, st).filter(p => p.sourceId === sourceId && p.from <= n && n <= p.to).flatMap(p => p.cards))]
}

/** Every result for the query, best first (see Tier); each says why it is here. */
/**
 * The sample kept apart (Astra 6.3 review 2, rank 13, flaw 5): its results are listed only where asked for (`sample`: the
 * view is in the sample, or Include the sample was chosen), so a demonstration never wins a search against your own work.
 * `apart` is how many of `all` are the sample's and were left out.
 */
export function withoutSample(all: Result[], sample: boolean): { shown: Result[]; apart: number } {
  const shown = sample ? all : all.filter(r => !isSample(r.productId))
  return { shown, apart: all.length - shown.length }
}

export function find(bl: Backlog, lines: Lines, ask: Ask): Result[] {
  const q = query(ask.query)
  if (!q.phrase) return []
  // Quotes, lines, summaries and reasons are read from three letters: under that every sentence would match.
  const deep = q.phrase.length >= 3
  const out: Result[] = []
  const name = (pid: ProductId | null) => (pid ? bl.states.get(pid)?.product.name ?? '' : '')
  const push = (r: Omit<Result, 'tier' | 'score' | 'why'>, weight: number, bonus = 0, whole = false) => {
    if (ask.scope && r.productId !== ask.scope) return
    const here = !!ask.here && r.productId === ask.here
    const tier = tierOf(r.strength, here)
    out.push({ ...r, tier, why: whyOf(r.strength, here, whole, name(r.productId)), score: (3 - tier) * 1000 + weight + bonus + (here ? 8 : 0) })
  }

  // Cards: by name; a multi-word query also by where the card sits and its name together ("Atlas Payments Q3 2027").
  bl.data.forEach((d, i) => {
    // An epic drawn in several horizons is listed once, by its home card.
    if (!i || d.copyOf) return
    const group: Group = d.kind === 'epic' || d.kind === 'item' ? 'item' : 'place'
    const where = [KIND_WORD[d.kind], wherePath(bl, d.id)].filter(Boolean).join(', ')
    const st = d.productId ? bl.states.get(d.productId) : undefined
    const item = d.itemId ? st?.items.find(x => x.id === d.itemId) : undefined
    // Done and dropped work ranks under open work of the same strength: a finished "SMS gateway" is rarely the goal.
    const status = item ? (item.status === 'open' ? 6 : item.status === 'done' ? -6 : -12) : 0
    const base = { group, name: d.title, where, productId: d.productId, card: d.id, ties: [d.id], dest: { to: 'card', id: d.id } as Dest }
    let m = locateIn(d.title, q, true)
    let bonus = status + (m?.near ?? 0) / 10
    if ((!m || m.strength === 'near') && q.words.length > 1) {
      // Every word in the card's place and name ("harbor this week"); the card whose own name holds more of them first.
      const title = fold(d.title).s, hay = `${fold(wherePath(bl, d.id)).s} ${title}`
      if (q.words.every(w => startsWord(hay, w))) { m = { strength: 'words', at: 0, len: 0 }; bonus = status + (10 * q.words.filter(w => startsWord(title, w)).length) / q.words.length }
    }
    if (m) push({ ...base, key: `card\n${d.id}`, strength: m.strength }, WEIGHT.title, bonus + (m.strength === 'exact' && fold(d.title).s.trim() === q.phrase ? 30 : 0), m.strength === 'exact' && fold(d.title).s.trim() === q.phrase)
    else if (deep && item?.summary) {
      // The summary as every surface says it (core/recorded.ts): a dependency sentence the graph no longer bears out, as recorded.
      const s = locateIn(d.summary, q)
      if (s) push({ ...base, key: `card\n${d.id}`, strength: s.strength, said: { kind: 'summary', text: d.summary, at: s.at, len: s.len } }, WEIGHT.summary, status)
    }
    // A horizon's goal and a product's vision are Goals of their own.
    const goal = d.kind === 'horizon' ? d.goal : d.kind === 'product' ? st?.product.vision ?? '' : ''
    const g = goal ? locateIn(goal, q, d.kind === 'horizon') : null
    if (g && (deep || g.strength === 'exact')) {
      const kind = d.kind === 'product' ? 'vision' : 'goal'
      push({ group: 'goal', key: `goal\n${d.id}`, strength: g.strength, name: d.title, where, said: g.strength === 'near' ? undefined : { kind, text: goal, at: g.at, len: g.len }, productId: d.productId, card: d.id, ties: [d.id], dest: { to: 'card', id: d.id } }, kind === 'vision' ? WEIGHT.vision : WEIGHT.goal, (g.near ?? 0) / 10)
    }
  })

  for (const [pid, st] of bl.states) {
    const productCard = productNodeId(pid)
    if (!bl.tree.byId.has(productCard)) continue
    const titleOf = new Map(st.sources.map(s => [s.id, s]))
    // Material by its title ("Planning call"): it opens in the reader, from its product.
    for (const src of st.sources) {
      const m = locateIn(src.title, q, true)
      if (!m || (m.strength === 'near' && !deep)) continue
      push({ group: 'meeting', key: `source\n${pid}\n${src.id}`, strength: m.strength, name: src.title, where: `Material, ${st.product.name}${src.groomed ? '' : ', awaiting grooming'}`, productId: pid, card: productCard, dest: { to: 'source', id: productCard, productId: pid, sourceId: src.id } }, WEIGHT.title, (m.near ?? 0) / 10, m.strength === 'exact' && fold(src.title).s.trim() === q.phrase)
    }
    if (!deep) continue
    // The quotes the cards cite, each once, going to the first card citing it (an item before a plan).
    const passages = passagesOf(bl, st), lit = new Set<string>()
    for (const p of passages) {
      const m = locateIn(p.quote, q)
      if (!m) continue
      lit.add(`${p.sourceId}/${p.from}/${p.to}`)
      const card = p.cards[0], src = titleOf.get(p.sourceId)
      push({ group: m.strength === 'exact' ? 'quote' : 'meeting', key: `quote\n${pid}\n${p.sourceId}\n${p.from}`, strength: m.strength, name: bl.data[bl.tree.byId.get(card)!].title, where: `${src?.title ?? 'Quote'}, ${lineWords(p.from, p.to)}`, said: { kind: 'quote', text: p.quote, at: m.at, len: m.len }, productId: pid, card, ties: p.cards, dest: { to: 'quote', id: card, sourceId: p.sourceId, from: p.from, to2: p.to, quote: p.quote }, passage: p }, WEIGHT.quote)
    }
    // Every line of every source, groomed or not, that no quote found above already stands for.
    for (const src of st.sources) {
      const all = lines(pid, src.id)
      if (!all) continue
      all.forEach((text, k) => {
        const n = k + 1, m = text && locateIn(text, q)
        if (!m) return
        const over = passages.filter(p => p.sourceId === src.id && p.from <= n && n <= p.to)
        if (over.some(p => lit.has(`${p.sourceId}/${p.from}/${p.to}`))) return
        const p = over[0]
        const dest: Dest = p ? { to: 'quote', id: p.cards[0], sourceId: src.id, from: p.from, to2: p.to, quote: p.quote } : { to: 'line', id: productCard, productId: pid, sourceId: src.id, line: n, quote: text }
        push({ group: m.strength === 'exact' ? 'quote' : 'meeting', key: `line\n${pid}\n${src.id}\n${n}`, strength: m.strength, name: src.title, where: `${lineWords(n, n)}, ${src.groomed ? (p ? 'cited' : 'not cited') : 'awaiting grooming'}, ${st.product.name}`, said: { kind: 'line', text, at: m.at, len: m.len }, productId: pid, card: dest.id, ties: over.flatMap(o => o.cards), dest, passage: { productId: pid, sourceId: src.id, from: n, to: n } }, WEIGHT.quote)
      })
    }
    // The change log, by each change's reason.
    for (const c of st.changes) {
      const m = locateIn(c.reason, q)
      if (!m) continue
      const card = cardsTouched(pid, [c]).find(id => bl.tree.byId.has(id)) ?? productCard
      push({ group: 'change', key: `change\n${pid}\n${c.seq}`, strength: m.strength, name: c.reason, where: `Change ${c.seq}, ${c.actor === 'groomer' ? 'groomer' : 'you'}, ${st.product.name}${c.undoneBy ? ', undone' : ''}`, said: { kind: 'reason', text: c.reason, at: m.at, len: m.len }, productId: pid, card, ties: cardsTouched(pid, [c]).filter(id => bl.tree.byId.has(id)), dest: { to: 'change', id: card, productId: pid, seq: c.seq } }, WEIGHT.reason, c.seq / 1e4)
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

export const lineWords = (from: number, to: number) => (from === to ? `line ${from}` : `lines ${from} to ${to}`)


// ----- the list -----

/**
 * Results about one decision as one (Astra 6.3 review 2, proposal F and rank 15): a goal, the quote it rests on and the
 * change that set it, or an item and its quotes, are listed under the best of them, which keeps its place; the rest
 * ride along as `related`. Two results are one decision when they share a card (a product's own card ties nothing: every
 * change touches it).
 */
export function decisions(results: Result[]): Result[] {
  const heads: { r: Result; ties: Set<string> }[] = []
  for (const r of results) {
    const ties = (r.ties ?? []).filter(t => !t.startsWith('p:'))
    const at = ties.length ? heads.find(x => ties.some(t => x.ties.has(t))) : undefined
    if (!at) { heads.push({ r, ties: new Set(ties) }); continue }
    at.r = { ...at.r, related: [...(at.r.related ?? []), r] }
    for (const t of ties) at.ties.add(t)
  }
  return heads.map(x => x.r)
}

/**
 * The section a result is listed under: every exact match first, whatever it is, so a category never pulls its weaker
 * members ahead of an exact quote; then each group while it is a confident match; the possible matches at the foot.
 */
export type Section = 'exact' | Group | 'other'
export const sectionOf = (r: Result): Section => (r.tier === 0 ? 'exact' : r.tier === 3 ? 'other' : r.group)

export const SECTION_WORD: Record<Section, string> = { exact: 'Exact matches', place: 'Places', quote: 'Quotes', item: 'Items', goal: 'Goals', meeting: 'Meetings', change: 'Changes', other: 'Other possible matches' }

/** The filter tabs and the groups each shows. */
export type Tab = 'all' | 'item' | 'goal' | 'meeting' | 'change'
export const TABS: { tab: Tab; word: string; groups: Group[] }[] = [
  { tab: 'all', word: 'All', groups: ['place', 'quote', 'item', 'goal', 'meeting', 'change'] },
  { tab: 'item', word: 'Items', groups: ['item'] },
  { tab: 'goal', word: 'Goals', groups: ['goal'] },
  { tab: 'meeting', word: 'Meetings', groups: ['quote', 'meeting'] },
  { tab: 'change', word: 'Changes', groups: ['change'] },
]

/** The results a tab shows, in sections: each section where its best result ranks, the possible matches last. */
export function sections(results: Result[]): { section: Section; word: string; results: Result[] }[] {
  const by = new Map<Section, Result[]>()
  for (const r of results) { const s = sectionOf(r); by.set(s, [...(by.get(s) ?? []), r]) }
  return [...by].sort(([a], [b]) => (a === 'exact' ? -1 : b === 'exact' ? 1 : a === 'other' ? 1 : b === 'other' ? -1 : 0))
    .map(([section, rs]) => ({ section, results: rs, word: SECTION_WORD[section] }))
}
