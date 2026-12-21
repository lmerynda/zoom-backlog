// After each change you make to a card (Mark done, Drop, Reopen, a move by the Horizon select, Rename): a notice over the
// map for five seconds (eight on a phone and at 200%: ownMs), 'Moved "…" to This month, Undo', whose Undo undoes that change as its row in the change log
// does. Every undo or redo of such a change, however it is made (the notice, Ctrl+Z and Ctrl+Shift+Z, the log), says so
// as long with the step that reverses it: 'Undone: moved "…" to This month, Redo', then 'Redone: …, Undo'.
// Where the change log is out of sight (a phone, 200%) a groomer's change says itself there for six seconds: 'Groomer
// moved "…" to This month, Show'. A notice says the change and its result whole: where its words do not fit (one line
// on a desktop and at 200%, three on a phone) only the card's name is cut short, never where it went. It waits while the pointer
// or the keyboard is on it, and a newer one replaces it; a groomer's waits for your own to go.
// It floats (.float in index.html): the map's landings and fits never make room for it. On a phone with the sheet open
// it sits in the sheet instead (ui/layout.ts), Details scrolled to its top under it.
// A completion of yours that releases work says the release in the same notice, under what was done, beside its Undo:
// one result surface (Astra 6.3 review 5, rank 1 and barrier 1: a separate release line lay over the Undo at 200%).
import type { Change, Op, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { undoRoot } from '../core/undo.ts'
import type { Deps, Unlock } from '../core/deps.ts'
import { releaseWords, stillTrue } from './unlock.ts'
import { horizonNodeId, itemId } from '../model.ts'
import { h } from './dom.ts'
import { cutsOf, renameCuts } from './cut.ts'
import { quiet } from './stage.ts'

/**
 * How long your own change's notice shows, in ms: five seconds on a desktop; eight where the change log is out of sight
 * (`short`: a phone, 200%), since the notice is then the only way back (five read as too short to reach its Undo).
 */
export const ownMs = (short: boolean) => (short ? 8000 : 5000)
/** The phone's and 200%'s layout (ui/layout.ts SHORT, style.css): the change log out of sight, the notices on the map. */
const SHORT = '(max-width: 699px), (max-height: 599px)'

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

/**
 * What a completion of yours released (core/deps.ts unlocks), said under the notice's words: `seqs`, the product's
 * changes it came from, so it joins the notice of one of them, whether that notice is up first or comes after;
 * `show` goes to the first item released.
 */
export type Release = { productId: string; seqs: number[]; us: Unlock[]; show: (() => void) | null }
/** The release read last, kept for the notice of its change should that notice come after it. */
let release: Release | null = null
const releaseOf = (o: Offer | null) => (o && o.step !== 'undone' && release && release.productId === o.productId && release.seqs.includes(o.seq) ? release : null)

let timer = 0, held = { pointer: false, focus: false }, showMs = ownMs(false)
const note = () => document.getElementById('undo-note') as HTMLElement
/**
 * A groomer's change waiting to be said while your own change's notice shows (liveNotice): said as that one goes, never
 * in its place (320: a groomer's move replaced an Undo notice before its time, its Undo gone with it).
 */
let queued: { say: () => void; of: { product: string; change: number } } | null = null

function hide() {
  clearTimeout(timer)
  note().hidden = true
  quiet('notice')
  const q = queued
  queued = null
  q?.say()
}

/**
 * Whether the keyboard is on the notice: focus there that shows (:focus-visible) holds it open. A tap's or a click's focus
 * does not (390, 320, 200%: Redo kept the focus a tap on Undo left, and 'Undone … Redo' was still up after 16 s).
 */
/** Whether the last pointer pressed was a mouse: a finger's :hover stays on what it tapped, and holds nothing. */
let mouse = true
const keyed = (el: HTMLElement) => { const a = document.activeElement; return !!a && el.contains(a) && a.matches(':focus-visible') }
function arm() { clearTimeout(timer); if (!held.pointer && !held.focus) timer = window.setTimeout(hide, showMs) }

let wired = false
function wire(el: HTMLElement) {
  if (wired) return
  wired = true
  addEventListener('pointerdown', e => { mouse = e.pointerType === 'mouse' }, true)
  el.addEventListener('pointerenter', e => { held.pointer = e.pointerType === 'mouse'; arm() })
  el.addEventListener('pointerleave', () => { held.pointer = false; arm() })
  el.addEventListener('focusin', () => { held.focus = keyed(el); arm() })
  el.addEventListener('focusout', e => { held.focus = held.focus && el.contains(e.relatedTarget as Node | null); arm() })
  addEventListener('resize', () => fitNote())
}

/** The notice's words for an offer: 'Marked done "…"', 'Undone: marked done "…"', 'Redone: marked done "…"', and its button. */
export function noticeText(o: Pick<Offer, 'step' | 'did' | 'title'> & { tail?: string; next?: string | null }): { what: string; words: Words; word: 'Undo' | 'Redo' } {
  const words = { lead: o.step === 'did' ? o.did : `${o.step === 'undone' ? 'Undone' : 'Redone'}: ${o.did.toLowerCase()}`, title: o.title, tail: o.tail ?? '', next: o.next ?? null, after: '' }
  return { what: say(words), words, word: o.step === 'undone' ? 'Redo' : 'Undo' }
}

/** A notice's words as shown: text, and a name's shown part with its whole name (a span "t"). */
export type Part = string | { t: string; full: string }

/**
 * The ways to say a notice's words, most said first (ui/cut.ts): its card's name whole, else cut at its words; a rename's
 * two names whole, else the old one cut first, the new one kept whole while any cut of the old one fits (renameCuts).
 * What was done and where it went are never cut.
 */
export function noticeForms(w: Words): Part[][] {
  const tail = w.tail ? ` ${w.tail}` : '', after = w.after ? ` ${w.after}` : ''
  const quoted = (t: string, full: string, gap: boolean): Part[] => [gap ? ' "' : '"', { t, full }, '"']
  const keep = (ps: Part[]) => ps.filter(p => p !== '')
  const title = w.title, next = w.next
  if (title == null) return [keep([w.lead, tail, after])]
  if (next == null) return cutsOf(title).map(t => keep([w.lead, ...quoted(t, title, !!w.lead), tail, after]))
  return renameCuts(title, next).map(([was, now]) => keep([w.lead, ...quoted(was, title, !!w.lead), tail, ...quoted(now, next, true), after]))
}

/** The words the notice shows: fitNote says them again in the room it has as it moves or the window changes. */
let shown: Words | null = null

/**
 * Fits the shown notice's words to its room: the first of its ways to say them (noticeForms) that fits whole, never one
 * that its box clips (320 showed two of four lines of '"S…" to "Stop the white flash of the dark…'), on as many lines as
 * style.css gives `.what`: two on a desktop, between the minimap and the map buttons at the map's foot (risen over the
 * minimap on one line, 1440 covered a card's "1 quote"; on one line there it cut a rename's old name in a 1050 px stage),
 * and at 200%; three on a phone (390 cut the new name to "…at start" with a line free). Where no way fits, the last is
 * shown whole on more lines (.over), never clipped. Called as it shows, moves (into a phone's sheet and back) or the
 * window changes.
 */
export function fitNote() {
  const el = note(), what = el.querySelector<HTMLElement>('.what')
  if (!what || !shown || el.hidden || !what.getClientRects().length) return
  el.classList.remove('over')
  const put = (form: Part[]) => what.replaceChildren(...form.map(p => (typeof p === 'string' ? p : h('span', { class: 't', 'data-full': p.full }, p.t))))
  for (const form of noticeForms(shown)) {
    put(form)
    if (what.scrollHeight <= what.clientHeight + 1 && what.scrollWidth <= what.clientWidth + 0.5) return
  }
  el.classList.add('over')
}

/**
 * Puts words and one button in the notice for `ms` (longer while the pointer or the keyboard is on it); with `freed`,
 * what the change released under the words and its Show after the button, up at least as long as a release is said.
 */
function put(words: Words, word: string, act: string, label: string, onclick: () => void, ms: number, freed: Release | null = null) {
  const el = note()
  shown = words
  wire(el)
  const kept = el.contains(document.activeElement)
  held = { pointer: mouse && el.matches(':hover'), focus: keyed(el) }
  const said = freed && releaseWords(freed.us)
  showMs = said ? Math.max(ms, RELEASE_MS) : ms
  const what = h('span', { class: 'what' }, ...noticeForms(words)[0].map(p => (typeof p === 'string' ? p : h('span', { class: 't', 'data-full': p.full }, p.t))))
  el.classList.toggle('released', !!said)
  el.replaceChildren(
    said ? h('span', { class: 'say' }, what, h('span', { class: 'release', 'data-act': 'release' }, said)) : what,
    h('button', { type: 'button', 'data-act': act, 'aria-label': label, onclick }, word),
    said && freed!.show ? h('button', { type: 'button', class: 'quiet', 'data-act': 'release-show', onclick: freed!.show }, 'Show') : '')
  el.hidden = false
  // A step taken from the notice (Undo, then Redo) keeps focus on its button, which takes the next step.
  if (kept) el.querySelector<HTMLElement>(`[data-act="${act}"]`)?.focus({ preventScroll: true })
  // Your own change's notice docked in a phone's open sheet, over Details: Details starts at its top under it, never cut
  // under its edge. A groomer's notice leaves Details where you are reading it (a live re-render keeps its scroll).
  if (act === 'undo-note' && el.parentElement?.id === 'dock') document.getElementById('panel-details')?.scrollTo({ top: 0 })
  fitNote()
  arm()
}

/** Your own change the notice offers to undo (or redo) now; null while it says a groomer's change or nothing. */
let offered: Offer | null = null

/** How long a notice that says a release shows at least, in ms: as long as the release line over the map is up. */
const RELEASE_MS = 7000

function show(o: Offer) {
  offered = o
  const { what, words, word } = noticeText(o)
  put(words, word, 'undo-note', `${word}: ${what.charAt(0).toLowerCase()}${what.slice(1)}`, () => o.undo(o.productId, o.seq), ownMs(matchMedia(SHORT).matches), releaseOf(o))
}

/** Whether the notice is up with your own change's Undo (or Redo). */
const ownUp = () => !note().hidden && !!note().querySelector('[data-act="undo-note"]')

/**
 * What a completion of yours released, read as its product was refreshed: said in the notice of that change, now if it
 * is up (a Redo from the notice), else as it comes (Details' Mark done says its notice after the refresh).
 */
export function noteRelease(r: Release) {
  release = r
  if (ownUp() && releaseOf(offered)) show(offered!)
}

/**
 * The portfolio changed under the notice (a reopen by the groomer, a new blocker): a release it says that is no longer
 * true goes from it, its Undo kept (Astra 6.3 review 2, flaw 9: never say locked work is ready).
 */
export function reviseRelease(deps: Deps) {
  if (!release || stillTrue(release.us, deps)) return
  const said = ownUp() && !!releaseOf(offered)
  release = null
  if (said) show(offered!)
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
    return { what: say(words), words, node: itemId({ productId: st.product.id, id }) }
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
  const mine = view.selected ? c.ops.filter(op => op.op === 'item.update' && itemId({ productId: st.product.id, id: op.id }) === view.selected) : []
  if (ids.size > 1 && mine.length === 1) return one(mine[0], ids.size - 1)
  if (c.ops.length > 1) return ids.size === 1 ? out(cards[0], 'changed', title(cards[0])) : out(cards[0], `changed ${ids.size} cards`, null)
  return one(c.ops[0])
}

/** How long a groomer's change is said, in ms. */
const LIVE_MS = 6000

/** The groomer's change the notice says now (`change` of `product`), till another notice replaces it; null for none. */
let live: { product: string; change: number } | null = null

/**
 * Says a groomer's change for six seconds, with Show, which goes to the card it changed where it now is. `of`: that
 * change, as its product and seq, so the notice goes once the change is undone (liveUndone).
 */
export function liveNotice(said: { what: string; words: Words }, onShow: () => void, of: { product: string; change: number }) {
  const el = note()
  if (!el.hidden && el.querySelector('[data-act="undo-note"]')) { queued = { say: () => liveNotice(said, onShow, of), of }; return }
  put(said.words, 'Show', 'live-show', `Show: ${said.what}`, () => { hide(); onShow() }, LIVE_MS)
  live = of
  offered = null
}

/** Whether any of a product's `fresh` changes undoes the change `said` names (seq `change` of `product`; null for none). */
export function undoesSaid(said: { product: string; change: number } | null, product: string, fresh: readonly Pick<Change, 'undoes'>[]): boolean {
  return !!said && said.product === product && fresh.some(c => c.undoes === said.change)
}

/**
 * A product's fresh changes are read: where one undoes the groomer's change the notice says, the notice goes, so its
 * Show never points at a card that moved back (390, 200%: "Groomer moved … to This week" stayed after the move was undone).
 */
export function liveUndone(product: string, fresh: readonly Change[]) {
  if (queued && undoesSaid(queued.of, product, fresh)) queued = null
  const el = note()
  // Your own change undone elsewhere (another tab, the API): the notice says so and offers the step back, never an Undo that
  // can only fail (1440: 'Moved … Undo' stayed, and its Undo met 409 with a second notice over it).
  const o = offered, u = o && o.productId === product && !el.hidden && el.querySelector('[data-act="undo-note"]') ? fresh.find(c => c.undoes === o.seq) : undefined
  if (o && u) { show({ ...o, seq: u.seq, step: o.step === 'undone' ? 'redone' : 'undone' }); return }
  if (el.hidden || !el.querySelector('[data-act="live-show"]') || !undoesSaid(live, product, fresh)) return
  live = null
  hide()
}

/** A groomer's change said now goes, and none waiting is said after: a louder live voice or history took the screen. */
export function hushLive() {
  queued = null
  if (note().hidden || !note().querySelector('[data-act="live-show"]')) return
  live = null
  hide()
}

/** Your own change's notice goes at once: an error said in its place replaces it, never lies over it. */
export function dropNote() {
  if (note().hidden || !note().querySelector('[data-act="undo-note"]')) return
  hide()
}

/** Says what was done to a card, change `seq` of its product, and offers its Undo for five seconds (eight on a phone and at 200%). */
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
