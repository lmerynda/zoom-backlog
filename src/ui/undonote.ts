// After Drop or Mark done: a notice over the map for five seconds, 'Dropped "…" · Undo', whose Undo undoes that change
// as its row in the change log does. It waits while the pointer or the keyboard is on it, and a newer one replaces it.
// It floats (.float in index.html): the map's landings and fits never make room for it.
import { h } from './dom.ts'

const SHOW_MS = 5000
const clip = (s: string, n = 48) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s }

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

/** Says what was done to a card ("Dropped", "Marked done") and offers its Undo for five seconds. */
export function undoNotice(did: string, title: string, undo: () => void) {
  const el = note()
  wire(el)
  held = { pointer: el.matches(':hover'), focus: false }
  el.replaceChildren(
    h('span', { class: 'what' }, `${did} "${clip(title)}"`),
    h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'),
    h('button', { type: 'button', 'data-act': 'undo-note', 'aria-label': `Undo: ${did.toLowerCase()} "${title}"`, onclick: () => { hide(); undo() } }, 'Undo'))
  el.hidden = false
  arm()
}
