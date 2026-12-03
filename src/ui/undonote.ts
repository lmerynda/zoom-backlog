// After Drop or Mark done: a notice over the map for five seconds, 'Dropped "…" · Undo', whose Undo undoes that change
// as its row in the change log does. Once that change is undone (here, by Ctrl+Z or from the log) it says so for its
// remaining seconds, 'Undone: dropped "…" · Redo', and a redo closes it: it never offers to undo what is undone.
// It waits while the pointer or the keyboard is on it, and a newer one replaces it.
// It floats (.float in index.html): the map's landings and fits never make room for it.
import { h } from './dom.ts'

const SHOW_MS = 5000
const clip = (s: string, n = 48) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s }

/** What the notice offers: to undo change `seq` of a product, or (`undone`) to redo it by undoing that undo. */
type Offer = { productId: string; seq: number; undone: boolean; did: string; title: string; undo: (productId: string, seq: number) => void }

let timer = 0, held = { pointer: false, focus: false }, offer: Offer | null = null
const note = () => document.getElementById('undo-note') as HTMLElement

function hide() { clearTimeout(timer); note().hidden = true; offer = null }
function arm() { clearTimeout(timer); if (!held.pointer && !held.focus) timer = window.setTimeout(hide, SHOW_MS) }

let wired = false
function wire(el: HTMLElement) {
  if (wired) return
  wired = true
  el.addEventListener('pointerenter', () => { held.pointer = true; arm() })
  el.addEventListener('pointerleave', () => { held.pointer = false; arm() })
  el.addEventListener('focusin', () => { held.focus = true; arm() })
  el.addEventListener('focusout', e => { held.focus = el.contains(e.relatedTarget as Node | null); arm() })
}

function show(o: Offer) {
  offer = o
  const what = o.did.toLowerCase(), word = o.undone ? 'Redo' : 'Undo'
  note().replaceChildren(
    h('span', { class: 'what' }, o.undone ? `Undone: ${what} "${clip(o.title)}"` : `${o.did} "${clip(o.title)}"`),
    h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'),
    h('button', { type: 'button', 'data-act': 'undo-note', 'aria-label': `${word}: ${what} "${o.title}"`, onclick: () => o.undo(o.productId, o.seq) }, word))
}

/** Says what was done to a card ("Dropped", "Marked done"), change `seq` of its product, and offers its Undo for five seconds. */
export function undoNotice(did: string, title: string, productId: string, seq: number, undo: (productId: string, seq: number) => void) {
  const el = note()
  wire(el)
  held = { pointer: el.matches(':hover'), focus: false }
  show({ productId, seq, undone: false, did, title, undo })
  el.hidden = false
  arm()
}

/**
 * Change `seq` of a product was undone, however (the notice, Ctrl+Z, the log), by change `by`: a notice offering to undo
 * it now offers to redo it (undo `by`) for its remaining seconds; one offering to redo it (its undo was `seq`) closes.
 */
export function noteUndid(productId: string, seq: number, by: number) {
  if (!offer || note().hidden || offer.productId !== productId || offer.seq !== seq) return
  if (offer.undone) hide()
  else show({ ...offer, seq: by, undone: true })
}
