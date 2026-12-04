// After each change you make to a card (Mark done, Drop, Reopen, a move by the Horizon select, Rename): a notice over the
// map for five seconds, 'Moved "…" to This month · Undo', whose Undo undoes that change as its row in the change log
// does. Every undo or redo of such a change, however it is made (the notice, Ctrl+Z and Ctrl+Shift+Z, the log), says so
// for five seconds with the step that reverses it: 'Undone: moved "…" to This month · Redo', then 'Redone: … · Undo'.
// Where the change log is out of sight (a phone, 200%) a groomer's change says itself there for six seconds: 'Groomer
// moved "…" to This month · Show'. A notice says the change and its result whole: where its words do not fit (one line
// on a desktop, two on a phone) only the card's name is cut short, never where it went. It waits while the pointer or
// the keyboard is on it, and a newer one replaces it.
// It floats (.float in index.html): the map's landings and fits never make room for it. On a phone with the sheet open
// it sits in the sheet instead (ui/layout.ts), Details scrolled to its top under it.
import type { Change, Op, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { undoRoot } from '../core/undo.ts'
import { horizonNodeId } from '../model.ts'
import { h } from './dom.ts'

const SHOW_MS = 5000

/**
 * A notice's words: what was done, the card's name (quoted; none for "2 cards"), the result ("to This month"), a
 * second name after it (a rename's new name, quoted; null for none), and words after the names that are never cut
 * ("and 1 more", "in Harbor Notes"; '' for none).
 */
export type Words = { lead: string; title: string | null; tail: string; next: string | null; after: string }
/** The words as one line of text. */
export const say = (w: Words) => [w.lead, w.title != null ? `"${w.title}"` : '', w.tail, w.next != null ? `"${w.next}"` : '', w.after].filter(Boolean).join(' ')

/** Where the change the notice names stands: just made, undone, or redone; its button takes the step back. */
type Step = 'did' | 'undone' | 'redone'
/** What a change did, for its notice: 'Moved', the card's name, 'to This month'; 'Renamed', the old name, 'to', the new one. */
type Did = { did: string; title: string; tail: string; next: string | null }
/** What the notice offers: to undo change `seq` of a product (which, after an undo, redoes). */
type Offer = Did & { productId: string; seq: number; step: Step; undo: (productId: string, seq: number) => void }

let timer = 0, held = { pointer: false, focus: false }, showMs = SHOW_MS
const note = () => document.getElementById('undo-note') as HTMLElement

function hide() { clearTimeout(timer); note().hidden = true }
function arm() { clearTimeout(timer); if (!held.pointer && !held.focus) timer = window.setTimeout(hide, showMs) }

let wired = false
function wire(el: HTMLElement) {
  if (wired) return
  wired = true
  el.addEventListener('pointerenter', () => { held.pointer = true; arm() })
  el.addEventListener('pointerleave', () => { held.pointer = false; arm() })
  el.addEventListener('focusin', () => { held.focus = true; arm() })
  el.addEventListener('focusout', e => { held.focus = el.contains(e.relatedTarget as Node | null); arm() })
  addEventListener('resize', () => fitNote())
}

/** The notice's words for an offer: 'Marked done "…"', 'Undone: marked done "…"', 'Redone: marked done "…"', and its button. */
export function noticeText(o: Pick<Offer, 'step' | 'did' | 'title'> & { tail?: string; next?: string | null }): { what: string; words: Words; word: 'Undo' | 'Redo' } {
  const words = { lead: o.step === 'did' ? o.did : `${o.step === 'undone' ? 'Undone' : 'Redone'}: ${o.did.toLowerCase()}`, title: o.title, tail: o.tail ?? '', next: o.next ?? null, after: '' }
  return { what: say(words), words, word: o.step === 'undone' ? 'Redo' : 'Undo' }
}

/**
 * Fits the shown notice's words to its room, one line where they keep to one (a desktop), else two (a phone, 200%): the
 * names are cut, each in its own quotes with its own "…", to one length (a name shorter than it whole), till what was
 * done and where it went read whole; a rename's old name keeps NAME_KEPT characters (the new one ran on to a third line
 * at 320, and off the box with no "…" at 390). Called as it shows, moves (into a phone's sheet and back) or the window changes.
 */
export function fitNote() {
  const el = note(), what = el.querySelector<HTMLElement>('.what'), names = [...(what?.querySelectorAll<HTMLElement>('.t') ?? [])]
  if (!what || !names.length || el.hidden || !what.getClientRects().length) return
  const full = names.map(t => t.dataset.full ?? ''), css = getComputedStyle(what)
  const wraps = css.whiteSpace !== 'nowrap', line = parseFloat(css.lineHeight) || 20
  const fits = () => (wraps ? what.scrollHeight <= line * 2 + 1 : what.scrollWidth <= what.clientWidth + 0.5)
  const cut = (n: number) => cutNames(full, n).forEach((t, k) => { names[k].textContent = t })
  const most = Math.max(...full.map(f => [...f].length))
  cut(most)
  if (fits()) return
  let lo = 0, hi = most - 1
  while (lo < hi) { const m = Math.ceil((lo + hi) / 2); cut(m); if (fits()) lo = m; else hi = m - 1 }
  cut(lo)
}

/** The least of a rename's old name a notice keeps, cut for room. */
const NAME_KEPT = 8

/**
 * A notice's names cut to `n` characters each, with "…" (a name that fits whole stays whole; a rename's old name keeps
 * NAME_KEPT or more). The names are whole till here (the words and the accessible label carry them whole): a rename's two
 * names that share their first words and do not fit whole keep the old name's head and the words where they differ, the
 * shared middle cut: '"Keep the last … airplane-mode sessions" to "…low-battery sessions"' (cut to 48 characters first,
 * a 78-character shared start read the same twice: '"Keep the last confi…" to "Keep the last confi…"').
 */
export function cutNames(full: string[], n: number): string[] {
  const cs = full.map(f => [...f])
  const m = cs.map((f, k) => Math.max(n, cs.length > 1 && k === 0 ? Math.min(NAME_KEPT, f.length) : 0))
  const front = cs.map((f, k) => (m[k] >= f.length ? full[k] : `${f.slice(0, m[k]).join('').trimEnd()}…`))
  if (cs.length !== 2 || full[0] === full[1] || cs.every((f, k) => m[k] >= f.length)) return front
  let d = 0
  while (cs[0][d] === cs[1][d]) d++
  // From the start of the word the first difference is in; a word longer than the cut is entered halfway to it.
  let s = d
  while (s > 0 && /\S/u.test(cs[0][s - 1])) s--
  const w = Math.min(...m)
  if (d - s >= w) s = d - Math.floor(w / 2)
  if (s === 0) return front
  return cs.map((f, k) => {
    const rest = f.slice(s), kept = rest.slice(0, m[k]).join('').trim(), diff = rest.length <= m[k] ? rest.join('') : kept ? `${kept}…` : ''
    // The old name's head: its first whole words that fit before " … " and what differs.
    const room = m[k] - rest.length - 3, head = k === 0 && room > 0 ? headOf(f.slice(0, s).join('').trimEnd(), room) : ''
    return head ? `${head} … ${diff}` : `…${diff}`
  })
}

/** The first whole words of `text` that fit in `room` characters; '' when not even the first does. */
function headOf(text: string, room: number): string {
  const c = [...text]
  if (c.length <= room) return text
  const cut = c.slice(0, room + 1).join(''), sp = cut.lastIndexOf(' ')
  return sp > 0 ? cut.slice(0, sp).trimEnd() : ''
}

/** Puts words and one button in the notice for `ms` (longer while the pointer or the keyboard is on it). */
function put(words: Words, word: string, act: string, label: string, onclick: () => void, ms: number) {
  const el = note()
  wire(el)
  held = { pointer: el.matches(':hover'), focus: el.contains(document.activeElement) }
  const kept = held.focus
  showMs = ms
  const quoted = (s: string | null, gap: boolean) => (s != null ? [gap ? ' "' : '"', h('span', { class: 't', 'data-full': s }, s), '"'] : [])
  el.replaceChildren(
    h('span', { class: 'what' }, words.lead, ...quoted(words.title, !!words.lead), words.tail ? ` ${words.tail}` : '', ...quoted(words.next, true), words.after ? ` ${words.after}` : ''),
    h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'),
    h('button', { type: 'button', 'data-act': act, 'aria-label': label, onclick }, word))
  el.hidden = false
  // A step taken from the notice (Undo, then Redo) keeps focus on its button, which takes the next step.
  if (kept) el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  // Your own change's notice docked in a phone's open sheet, over Details: Details starts at its top under it, never cut
  // under its edge. A groomer's notice leaves Details where you are reading it (a live re-render keeps its scroll).
  if (act === 'undo-note' && el.parentElement?.id === 'dock') document.getElementById('panel-details')?.scrollTo({ top: 0 })
  fitNote()
  arm()
}

function show(o: Offer) {
  const { what, words, word } = noticeText(o)
  put(words, word, 'undo-note', `${word}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`, () => o.undo(o.productId, o.seq), SHOW_MS)
}

/**
 * What a change the groomer made says where the change log is out of sight: 'Groomer moved "…" to This month', and the
 * card its Show goes to; a plan's goal names its horizon ('Groomer changed This week's goal'), whose Show goes to that
 * horizon's column; null for a change of no card or plan (a source read) or not the groomer's. Seen from outside the
 * product (`view.product` the product the view is in, null for the portfolio), it names the product: '… in Harbor
 * Notes'. `view.selected` is the selected card's node id, null for none.
 */
export function liveWords(c: Change, st: ProductState, view: { product: string | null; selected: string | null }): { what: string; words: Words; node: string } | null {
  if (c.actor !== 'groomer') return null
  const after = view.product === st.product.id ? '' : `in ${st.product.name}`
  const cards = c.ops.flatMap(op => (op.op === 'item.update' ? [op.id] : op.op === 'item.create' ? [op.item.id] : []))
  const plan = c.ops.find(op => op.op === 'plan.set'), hz = plan?.op === 'plan.set' ? (plan.after ?? plan.before)?.horizon : undefined
  if (!cards.length && hz) { const words = { lead: `Groomer changed ${horizonName(hz)}'s goal`, title: null, tail: '', next: null, after }; return { what: say(words), words, node: horizonNodeId(st.product.id, hz) } }
  if (!cards.length) return null
  const title = (id: string) => st.items.find(i => i.id === id)?.title ?? id
  const out = (id: string, lead: string, name: string | null, tail = '', next: string | null = null, more = 0) => {
    const words = { lead: `Groomer ${lead}`, title: name, tail, next, after: [more ? `and ${more} more` : '', after].filter(Boolean).join(' ') }
    return { what: say(words), words, node: `i:${id}` }
  }
  /** One op of one card, said, with `more` other cards of its change counted after it. */
  const one = (op: Op, more = 0) => {
    if (op.op === 'item.create') return out(op.item.id, 'added', op.item.title, `to ${horizonName(op.item.horizon)}`, null, more)
    if (op.op !== 'item.update') return null
    const a = op.after, said = (lead: string, tail = '') => out(op.id, lead, title(op.id), tail, null, more)
    return a.status === 'done' ? said('marked', 'done') : a.status === 'dropped' ? said('dropped') : a.status === 'open' ? said('reopened')
      : a.horizon ? said('moved', `to ${horizonName(a.horizon)}`) : a.title ? out(op.id, 'renamed', op.before.title ?? '', 'to', a.title, more) : said('changed')
  }
  const ids = new Set(cards)
  // A change of several cards that holds the selected one says what it did to that card, the others counted ('Groomer
  // moved "…" to Later and 1 more'), and its Show goes there: the selection the change took away is the card you followed.
  const mine = view.selected ? c.ops.filter(op => op.op === 'item.update' && `i:${op.id}` === view.selected) : []
  if (ids.size > 1 && mine.length === 1) return one(mine[0], ids.size - 1)
  if (c.ops.length > 1) return ids.size === 1 ? out(cards[0], 'changed', title(cards[0])) : out(cards[0], `changed ${ids.size} cards`, null)
  return one(c.ops[0])
}

/** How long a groomer's change is said, in ms. */
const LIVE_MS = 6000

/** Says a groomer's change for six seconds, with Show, which goes to the card it changed where it now is. */
export function liveNotice(said: { what: string; words: Words }, onShow: () => void) {
  put(said.words, 'Show', 'live-show', `Show: ${said.what}`, () => { hide(); onShow() }, LIVE_MS)
}

/** Says what was done to a card, change `seq` of its product, and offers its Undo for five seconds. */
export function undoNotice(d: Did, productId: string, seq: number, undo: (productId: string, seq: number) => void) {
  show({ ...d, productId, seq, step: 'did', undo })
}

/**
 * What a change of one card did, in the notice's words: "Marked done", "Dropped", "Reopened", "Moved" (to its horizon) or
 * "Renamed" (to its new name), with the card's name; null for a change of several cards or of none.
 */
export function noticeWords(c: Change, st: ProductState): Did | null {
  if (c.ops.length !== 1) return null
  const op = c.ops[0]
  if (op.op !== 'item.update') return null
  const a = op.after, keys = Object.keys(a).join()
  const title = st.items.find(i => i.id === op.id)?.title
  if (title == null) return null
  if (a.horizon) return { did: 'Moved', title, tail: `to ${horizonName(a.horizon)}`, next: null }
  if (keys === 'title' && a.title != null) return { did: 'Renamed', title: op.before.title ?? title, tail: 'to', next: a.title }
  if (keys !== 'status') return null
  const did = a.status === 'done' ? 'Marked done' : a.status === 'dropped' ? 'Dropped' : a.status === 'open' ? 'Reopened' : null
  return did ? { did, title, tail: '', next: null } : null
}

/**
 * Change `c` of a product undid another (state `st`, which holds that one): where the chain it ends started with a change
 * the notice speaks for, the notice says it is undone (offering Redo) or redone (offering Undo), each by undoing `c`.
 */
export function noteUndid(productId: string, c: Change, st: ProductState, undo: (productId: string, seq: number) => void) {
  const { root, depth } = undoRoot(c, st.changes), words = noticeWords(root, st)
  if (!words || depth === 0) return
  show({ productId, seq: c.seq, step: depth % 2 ? 'undone' : 'redone', ...words, undo })
}
