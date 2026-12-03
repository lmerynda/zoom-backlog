// After Drop or Mark done: a notice over the map for five seconds, 'Dropped "…" · Undo', whose Undo undoes that change
// as its row in the change log does. Every undo or redo of such a change, however it is made (the notice, Ctrl+Z and
// Ctrl+Shift+Z, the log), says so for five seconds with the step that reverses it: 'Undone: dropped "…" · Redo', then
// 'Redone: dropped "…" · Undo'. It waits while the pointer or the keyboard is on it, and a newer one replaces it.
// It floats (.float in index.html): the map's landings and fits never make room for it. On a phone with the sheet open
// it sits in the sheet instead (ui/layout.ts).
import type { Change, ProductState } from '../core/types.ts'
import { undoRoot } from '../core/undo.ts'
import { h } from './dom.ts'

const SHOW_MS = 5000
const clip = (s: string, n = 48) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s }

/** Where the change the notice names stands: just made, undone, or redone; its button takes the step back. */
type Step = 'did' | 'undone' | 'redone'
/** What the notice offers: to undo change `seq` of a product (which, after an undo, redoes). */
type Offer = { productId: string; seq: number; step: Step; did: string; title: string; undo: (productId: string, seq: number) => void }

let timer = 0, held = { pointer: false, focus: false }
const note = () => document.getElementById('undo-note') as HTMLElement

function hide() { clearTimeout(timer); note().hidden = true }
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

/** The notice's words for an offer: 'Marked done "…"', 'Undone: marked done "…"', 'Redone: marked done "…"', and its button. */
export function noticeText(o: Pick<Offer, 'step' | 'did' | 'title'>): { what: string; word: 'Undo' | 'Redo' } {
  const what = o.step === 'did' ? `${o.did} "${clip(o.title)}"` : `${o.step === 'undone' ? 'Undone' : 'Redone'}: ${o.did.toLowerCase()} "${clip(o.title)}"`
  return { what, word: o.step === 'undone' ? 'Redo' : 'Undo' }
}

function show(o: Offer) {
  const el = note()
  wire(el)
  held = { pointer: el.matches(':hover'), focus: el.contains(document.activeElement) }
  const { what, word } = noticeText(o)
  el.replaceChildren(
    h('span', { class: 'what' }, what),
    h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'),
    h('button', { type: 'button', 'data-act': 'undo-note', 'aria-label': `${word}: ${o.did.toLowerCase()} "${o.title}"`, onclick: () => o.undo(o.productId, o.seq) }, word))
  el.hidden = false
  arm()
}

/** Says what was done to a card ("Dropped", "Marked done"), change `seq` of its product, and offers its Undo for five seconds. */
export function undoNotice(did: string, title: string, productId: string, seq: number, undo: (productId: string, seq: number) => void) {
  show({ productId, seq, step: 'did', did, title, undo })
}

/** What a change the notice speaks for did, in its words ("Marked done", "Dropped") with the card's name; null for any other change. */
export function noticeWords(c: Change, st: ProductState): { did: string; title: string } | null {
  if (c.ops.length !== 1) return null
  const op = c.ops[0]
  if (op.op !== 'item.update' || Object.keys(op.after).join() !== 'status') return null
  const did = op.after.status === 'done' ? 'Marked done' : op.after.status === 'dropped' ? 'Dropped' : null
  const title = st.items.find(i => i.id === op.id)?.title
  return did && title != null ? { did, title } : null
}

/**
 * Change `c` of a product undid another (state `st`, which holds that one): where the chain it ends started with a Mark done
 * or a Drop, the notice says it is undone (offering Redo) or redone (offering Undo), each by undoing `c`.
 */
export function noteUndid(productId: string, c: Change, st: ProductState, undo: (productId: string, seq: number) => void) {
  const { root, depth } = undoRoot(c, st.changes), words = noticeWords(root, st)
  if (!words || depth === 0) return
  show({ productId, seq: c.seq, step: depth % 2 ? 'undone' : 'redone', ...words, undo })
}
