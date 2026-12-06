// First visit and Help: a one-line welcome over the stage until the first scroll, click or key, remembered in
// localStorage; the "?" button and the ? key open the Help dialog with the keys and the colour key (index.html).

import { placeWords } from '../zoom/places.ts'

const WELCOMED = 'zb.welcomed'

const stored = (): string | null => { try { return localStorage.getItem(WELCOMED) } catch { return null } }

const welcome = document.getElementById('welcome') as HTMLElement
// A deep link (?at= or ?in= naming a card) opens on a place whose top band the line would cover: no welcome there.
const link = placeWords(location.search), deepLink = !!(link.at || link.in)
if (!stored() && !deepLink) {
  // On a touch screen the line speaks of fingers; the keys are no use there, the ? button still explains the colours.
  // A phone's top margin holds one short line (style.css).
  const touch = matchMedia('(pointer: coarse)').matches, narrow = matchMedia('(max-width: 699px)').matches
  if (narrow) welcome.textContent = touch ? 'Pinch to zoom, drag to move, double-tap a card to go in.' : 'Scroll to zoom, drag to move, double-click a card to go in.'
  else if (touch) welcome.textContent = 'Pinch to zoom in, drag to move, double-tap a card to go into it. The ? button explains the colours.'
  welcome.hidden = false
  const events = ['wheel', 'pointerdown', 'keydown'] as const
  const dismiss = () => {
    // A map too short for the line never shows it (style.css): it waits for a visit that does.
    if (!welcome.getClientRects().length) return
    welcome.hidden = true
    try { localStorage.setItem(WELCOMED, '1') } catch { /* a private window: the welcome comes back next visit */ }
    for (const ev of events) removeEventListener(ev, dismiss, true)
  }
  for (const ev of events) addEventListener(ev, dismiss, { capture: true, passive: true })
}

const help = document.getElementById('dlg-help') as HTMLDialogElement
const open = () => { if (!help.open) help.showModal() }
document.getElementById('btn-help')!.addEventListener('click', open)
help.querySelector('[data-act="close-help"]')!.addEventListener('click', () => help.close())
// A click on the backdrop (outside the dialog's box) closes it too.
help.addEventListener('click', e => {
  const r = help.getBoundingClientRect()
  if (e.target === help && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) help.close()
})

addEventListener('keydown', e => {
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return
  const t = e.target as HTMLElement | null
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
  if (document.querySelector('dialog[open]') || !document.getElementById('reader')!.hidden) return
  e.preventDefault()
  open()
})
