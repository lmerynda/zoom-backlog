// The page's narrow and short layouts (style.css "Narrow and short screens"): the dock's Details and Changes tabs,
// the phone's bottom sheet with its grip, and the phone's More menu that holds Back, Forward, Add material and
// New product. The buttons keep their ids and listeners; only their place in the page changes.

import { cutsOf } from './cut.ts'
import { fitNote } from './undonote.ts'

const $ = (id: string) => document.getElementById(id) as HTMLElement

/** The phone layout: the map full width, the dock a bottom sheet, the bar in two rows. Matches style.css. */
export const PHONE = '(max-width: 699px)'

const dock = $('dock'), grip = $('sheet-grip'), gripName = $('grip-name')
const tabs = [$('tab-details'), $('tab-log')]
const more = $('btn-more'), menu = $('more-menu'), tools = document.querySelector<HTMLElement>('#bar .tools')!
const moved = ['btn-back', 'btn-forward', 'btn-material', 'btn-product'].map($)

function showTab(tab: HTMLElement) {
  for (const t of tabs) t.setAttribute('aria-selected', String(t === tab))
  dock.dataset.tab = tab === tabs[0] ? 'details' : 'log'
}
for (const t of tabs) t.addEventListener('click', () => showTab(t))
dock.querySelector('[role=tablist]')!.addEventListener('keydown', e => {
  const k = (e as KeyboardEvent).key
  if (k !== 'ArrowLeft' && k !== 'ArrowRight') return
  const next = tabs[(tabs.findIndex(t => t.getAttribute('aria-selected') === 'true') + 1) % 2]
  showTab(next); next.focus(); e.preventDefault()
})

/** The phone sheet's state: open or folded to its grip, and the tab it shows. */
export const sheetState = () => ({ open: dock.classList.contains('open'), tab: dock.dataset.tab as 'details' | 'log' })
/** Open the phone sheet, on the given tab (default: keep the current one). */
export function openSheet(tab?: 'details' | 'log') {
  if (tab) showTab(tab === 'details' ? tabs[0] : tabs[1])
  setSheet(true)
}
/** Focus the sheet's grip (the folded sheet's only control). */
export const focusGrip = () => grip.focus()

function setSheet(open: boolean) {
  grip.setAttribute('aria-expanded', String(open))
  dock.classList.toggle('open', open)
  placeNote()
}

/**
 * Where the Undo notice shows: over the map's foot; on a phone with the sheet open, in the sheet under its tabs, since
 * the map is then a strip (320: 187 px) where it covered the item's "Read ›" and "1 more quote". Its focus moves with it.
 */
function placeNote() {
  const note = $('undo-note'), stage = $('stage'), inSheet = phone.matches && dock.classList.contains('open')
  const held = note.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
  const moved = inSheet ? note.parentElement !== dock : note.parentElement !== stage
  if (inSheet && moved) $('dock-tabs').after(note)
  else if (!inSheet && moved) $('welcome').before(note)
  held?.focus({ preventScroll: true })
  if (!moved || note.hidden) return
  // Docked over Details, it starts at its top under the notice; and its words are fitted to their new room.
  if (inSheet) $('panel-details').scrollTo({ top: 0 })
  fitNote()
}
grip.addEventListener('click', () => setSheet(grip.getAttribute('aria-expanded') !== 'true'))

// The grip names what Details shows: the selected card, or the portfolio with what its weekly brief counts
// ("Portfolio · 3 things to look at", "Portfolio · All clear"), so the sheet says whether it is worth opening.
const details = $('details')
const name = () => {
  const t = details.querySelector('.title')
  const input = t?.querySelector('input')
  const words = (input ? input.value : t?.textContent)?.trim() || 'Portfolio'
  // Only the portfolio's Details holds the brief.
  const short = details.querySelector<HTMLElement>('.brief')?.dataset.short
  const said = short ? `Portfolio · ${short}` : words
  if (gripName.textContent !== said) gripName.textContent = said
  // And what it is and where ("Item, Later"), as the grip's description.
  $('grip-says').textContent = details.dataset.says ?? ''
  fitGrip()
}

/**
 * The grip's name where it is too long for its lines (one; two under 360 px, style.css), cut at its words (ui/cut.ts):
 * "Persist the unsent…", never "Persist the unse…". The cut is only drawn (style.css `data-cut`); the grip is still named
 * by the whole name.
 */
function fitGrip() {
  delete gripName.dataset.cut
  grip.classList.remove('stack')
  const over = () => gripName.scrollWidth > gripName.clientWidth + 0.5 || gripName.scrollHeight > gripName.clientHeight + 0.5
  if (!gripName.clientWidth || !over()) return
  // A name its column's dots leave too little room beside them has the row, the dots under it (style.css `.grip.stack`,
  // as under 360 px): eleven of the program's columns left "Q3 2027" 19 px, drawn "Q…" (390).
  if (!dots.hidden) {
    grip.classList.add('stack')
    if (!over()) return
  }
  for (const cut of cutsOf(gripName.textContent ?? '').slice(1)) { gripName.dataset.cut = cut; if (!over()) return }
}
/** A column of the place's product, for the grip's dots (showPeers): its tone, its name, and whether it is the place. */
export interface Peer { tone: string; name: string; here: boolean }

/**
 * On a phone, where the place is one of its product's columns and it has neighbours, the grip row says where they are:
 * a dot per column in reading order, in its column's colour, the place's filled (Fable R22: the carousel gave no hint of
 * its neighbours). Nothing where the place is no column or its product has one.
 */
export function showPeers(peers: Peer[]) {
  const shown = peers.length > 1 && peers.some(p => p.here) ? peers : []
  const key = shown.map(p => `${p.tone}${p.here ? '*' : ''}`).join()
  if (dots.dataset.key === key) return
  dots.dataset.key = key
  dots.replaceChildren(...shown.map(p => {
    const dot = document.createElement('span')
    dot.className = `dot tone-${p.tone}${p.here ? ' here' : ''}`
    return dot
  }))
  const at = shown.findIndex(p => p.here)
  dots.hidden = !shown.length
  dots.title = shown.length ? `Column ${at + 1} of ${shown.length}: ${shown.map(p => p.name).join(', ')}` : ''
  fitGrip()
}
const dots = document.createElement('span')
dots.id = 'grip-dots'
dots.className = 'dots'
dots.setAttribute('aria-hidden', 'true')
dots.hidden = true
gripName.after(dots)

new MutationObserver(name).observe(details, { childList: true, subtree: true, characterData: true, attributeFilter: ['data-says'] })
new ResizeObserver(fitGrip).observe(grip)
name()

// A panel with more below its fold says so: style.css fades its foot while `more-below` is set.
for (const panel of dock.querySelectorAll<HTMLElement>('.panel')) {
  const mark = () => panel.classList.toggle('more-below', panel.scrollTop + panel.clientHeight < panel.scrollHeight - 2)
  panel.addEventListener('scroll', mark, { passive: true })
  new ResizeObserver(mark).observe(panel)
  new MutationObserver(mark).observe(panel, { childList: true, subtree: true, characterData: true })
}

// How the user last moved: by keys (outside a text field), by typing in one, or by pointer. style.css draws the Details
// heading's focus bar only after such a key, so a heading that a search pick or a click gave focus to shows none.
const editable = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
addEventListener('keydown', e => { document.documentElement.dataset.input = editable(e.target) ? 'text' : 'key' }, true)
addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer' }, true)

function setMenu(open: boolean) {
  menu.hidden = !open
  more.setAttribute('aria-expanded', String(open))
}
more.addEventListener('click', () => {
  setMenu(!!menu.hidden)
  if (!menu.hidden) (menu.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus()
})
// A pick runs the button's own listener, then the menu closes.
menu.addEventListener('click', e => { if ((e.target as HTMLElement).closest('button')) setMenu(false) })
menu.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  e.stopPropagation(); setMenu(false); more.focus()
})
document.addEventListener('pointerdown', e => {
  if (!menu.hidden && !(e.target as HTMLElement).closest('.more')) setMenu(false)
})

const phone = matchMedia(PHONE)
/** Narrow and short screens (phones, 200% zoom): style.css "Narrow and short screens". */
const SHORT = matchMedia('(max-width: 699px), (max-height: 599px)')
/**
 * Places what moves with the layout. On a phone or at 200% the map's notices ("Nothing further in here…", a link's card
 * gone) sit at the map's top under the crumbs (style.css), off the cards at its foot: at 320 one covered the third card's
 * name, at 390 a "waits on" chip, at 200% a card's name and Details. Elsewhere they float over the page's foot.
 */
function place() {
  const notice = $('notice')
  if (SHORT.matches) $('welcome').after(notice)
  else $('reader').after(notice)
  if (phone.matches) menu.append(...moved)
  else {
    const search = $('btn-search'), help = $('btn-help')
    tools.insertBefore(moved[0], search); tools.insertBefore(moved[1], search)
    tools.insertBefore(moved[2], help); tools.insertBefore(moved[3], help)
    setMenu(false)
  }
}
phone.addEventListener('change', () => { place(); placeNote() })
SHORT.addEventListener('change', place)
place()

/**
 * Where the map buttons (+, − and Fit) live: on the map's foot on a map 800 px wide or more; on a narrower one, where
 * every corner of the map is a card's, in the page's chrome: a phone's sheet grip row beside Details, else (200% zoom, a
 * small window) the toolbar, so nothing on the map is ever under them. Called as the map changes size, before anything
 * is fitted to what they leave clear; marks the page with it (`data-zoom` on the root) for the stylesheet.
 */
export function placeZoom(mapWidth: number) {
  const home = phone.matches ? 'sheet' : mapWidth < 800 ? 'bar' : 'map', ctl = $('zoomctl'), stage = $('stage')
  if (home === 'sheet' && ctl.parentElement !== dock) grip.after(ctl)
  else if (home === 'bar' && ctl.parentElement !== tools) tools.prepend(ctl)
  else if (home === 'map' && ctl.parentElement !== stage) $('minimap').after(ctl)
  document.documentElement.dataset.zoom = home
}

/** Where the crumbs show only the place and its parent (style.css), the rest folded into "…". */
const SHORT_CRUMBS = matchMedia('(max-width: 699px), (max-height: 599px)')

/**
 * The place's name has the crumbs' room first: where it and its parent's name do not both fit whole, the parent folds to
 * "…" (its name still its button's) before either is cut; only a place's name longer than the whole row is cut (320 read
 * "… / Sync you c… / Merge edits from two devi…"). Called as the crumbs change and as the window does.
 */
export function fitCrumbs() {
  const crumbs = [...$('crumbs').querySelectorAll<HTMLElement>('.crumb')], place = crumbs.at(-1), parent = crumbs.at(-2)
  for (const c of crumbs) c.classList.remove('folded')
  if (!place || !parent || !SHORT_CRUMBS.matches) return
  const cut = (e: HTMLElement) => e.scrollWidth > e.clientWidth + 0.5
  if (cut(place) || cut(parent)) parent.classList.add('folded')
}
addEventListener('resize', fitCrumbs)
