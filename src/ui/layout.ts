// The page's narrow and short layouts (style.css "Narrow and short screens"): the dock's Details and Changes tabs,
// the phone's bottom sheet with its grip and its three heights, the phone's bottom bar (Back, Map, Plan, Changes and
// Add material) and its More menu that holds Forward and New product, and the single pane of a short wide window (200%
// zoom) switched from its bottom bar (Map, Details, Evidence, Edit, Changes). The buttons keep their ids and listeners;
// only their place in the page changes.

import { cutsOf } from './cut.ts'
import { fitNote } from './undonote.ts'

const $ = (id: string) => document.getElementById(id) as HTMLElement

/** The phone layout: the map full width, the dock a bottom sheet, the bar in two rows. Matches style.css. */
export const PHONE = '(max-width: 699px)'
/** A short wide window (200% zoom, 720 x 450): one pane at a time, from the bottom bar. Matches style.css. */
export const ZOOMED = '(min-width: 700px) and (max-height: 599px)'

const dock = $('dock'), grip = $('sheet-grip'), gripName = $('grip-name')
const tabs = [$('tab-details'), $('tab-log')]
const more = $('btn-more'), menu = $('more-menu'), tools = document.querySelector<HTMLElement>('#bar .tools')!
const [back, forward, material, product] = ['btn-back', 'btn-forward', 'btn-material', 'btn-product'].map($)
const modebar = $('modebar'), stage = $('stage'), plan = $('plan')
const phone = matchMedia(PHONE), zoomed = matchMedia(ZOOMED)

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

/**
 * The phone sheet's heights: folded to its grip, half the screen (the map a strip above it, the selection in it), or the
 * whole of the map's room laid over it. Full never resizes the map: an open item stays exactly as it was drawn under it,
 * every quote in place, and folding the sheet again shows it unchanged (Astra 6.3, flaw 6).
 */
export type Snap = 'peek' | 'half' | 'full'
/** The pane a phone or a 200% window shows: the map, a phone's Plan, or (200%) Details, Evidence, Edit or Changes over the map. */
export type Pane = 'map' | 'plan' | 'details' | 'evidence' | 'edit' | 'log'

/** The phone sheet's state: open (half or full) or folded to its grip, the tab it shows, and its height. */
export const sheetState = () => ({ open: dock.classList.contains('open'), tab: dock.dataset.tab as 'details' | 'log', snap: (dock.dataset.snap ?? 'peek') as Snap })
/** How high the sheet opens from its grip: the app's choice (main.ts: full over an open item, else half). */
let opensTo: () => Snap = () => 'half'
export function sheetOpensTo(f: () => Snap) { opensTo = f }
/**
 * Open the phone sheet, on the given tab (default: keep the current one), to the height the app chooses where it was
 * folded (Changes: half). On a 200% window it brings that tab's pane forward instead: Changes, or Details unless
 * Evidence or Edit (which are Details too) already shows.
 */
export function openSheet(tab?: 'details' | 'log') {
  if (tab) showTab(tab === 'details' ? tabs[0] : tabs[1])
  if (zoomed.matches) { setPane(dock.dataset.tab === 'log' ? 'log' : ['details', 'evidence', 'edit'].includes(pane()) ? pane() : 'details'); return }
  if (phone.matches && pane() === 'plan') setPane('map')
  setSnap(dock.classList.contains('open') ? sheetState().snap : dock.dataset.tab === 'log' ? 'half' : opensTo())
}
/** Focus the sheet's grip (the folded sheet's only control). */
export const focusGrip = () => grip.focus()

function setSnap(snap: Snap) {
  // Full lays the sheet over the map at the map's size as it was, so nothing under it is fitted again.
  if (snap === 'full' && !stage.style.height) { stage.style.height = `${stage.offsetHeight}px`; stage.style.flex = 'none' }
  if (snap !== 'full') { stage.style.removeProperty('height'); stage.style.removeProperty('flex') }
  dock.dataset.snap = snap
  grip.setAttribute('aria-expanded', String(snap !== 'peek'))
  dock.classList.toggle('open', snap !== 'peek')
  $('sheet-handle').setAttribute('aria-label', `Sheet height: ${snap === 'full' ? 'full' : snap === 'half' ? 'half' : 'folded'}. Drag, or press to ${snap === 'full' ? 'halve' : 'fill'} it`)
  placeNote()
  markBar()
}
const setSheet = (open: boolean) => setSnap(open ? opensTo() : 'peek')

/**
 * Where the Undo notice shows: over the map's foot; on a phone with the sheet open, in the sheet under its tabs, since
 * the map is then a strip (320: 187 px) where it covered the item's "Read ›" and "1 more quote". Its focus moves with it.
 */
function placeNote() {
  // At 200% a pane over the map holds it too, so Mark done in Edit says what it did where you are.
  const note = $('undo-note'), stage = $('stage'), inSheet = (phone.matches && dock.classList.contains('open')) || (zoomed.matches && pane() !== 'map')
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
// ("Portfolio · 3 to look at", "Portfolio · All clear"), so the sheet says whether it is worth opening.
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

/** Narrow and short screens (phones, 200% zoom): style.css "Narrow and short screens". */
const SHORT = matchMedia('(max-width: 699px), (max-height: 599px)')
/**
 * Places what moves with the layout. On a phone or at 200% the map's notices ("Nothing further in here…", a link's card
 * gone) sit at the map's top under the crumbs (style.css), off the cards at its foot: at 320 one covered the third card's
 * name, at 390 a "waits on" chip, at 200% a card's name and Details. Elsewhere they float over the page's foot. On a
 * phone Back and Add material are the bottom bar's ends, under the thumb (Astra 6.3, rank 17), and Forward and New
 * product are in More.
 */
function place() {
  const notice = $('notice')
  if (SHORT.matches) $('welcome').after(notice)
  else $('reader').after(notice)
  const search = $('btn-search'), help = $('btn-help')
  if (phone.matches) {
    menu.append(forward, product)
    modebar.prepend(back)
    modebar.append(material)
  } else if (zoomed.matches) {
    // At 200% the place shares the top bar's one row: Forward and New product wait in More.
    tools.insertBefore(back, search); tools.insertBefore(material, help)
    menu.append(forward, product)
  } else {
    tools.insertBefore(back, search); tools.insertBefore(forward, search)
    tools.insertBefore(material, help); tools.insertBefore(product, help)
    setMenu(false)
  }
  // Leaving a layout leaves its panes: the desktop has none, a phone has no Evidence pane, a 200% window no Plan.
  const p = pane()
  setPane(phone.matches ? (p === 'plan' ? p : 'map') : zoomed.matches && p !== 'plan' ? p : 'map')
  if (!phone.matches) setSnap('peek')
  markBar()
}
phone.addEventListener('change', () => { place(); placeNote() })
SHORT.addEventListener('change', place)
zoomed.addEventListener('change', place)

// ----- panes: a phone's Map and Plan, a 200% window's Map, Details, Evidence, Edit and Changes -----

const root = document.documentElement
/** The pane shown (style.css `:root[data-pane]`). */
export const pane = (): Pane => (root.dataset.pane ?? 'map') as Pane
const paneListeners: ((p: Pane) => void)[] = []
/** Called as the pane changes (main.ts draws Plan when it shows). */
export function onPane(f: (p: Pane) => void) { paneListeners.push(f) }

/**
 * Shows pane `p`. Plan lies over the map and the sheet; at 200% Details, Evidence, Edit and Changes lie over the map,
 * full width, one at a time (Astra 6.3, proposal I and flaw 7). The map is never resized by a pane: going back to Map
 * shows it exactly as it was. Focus goes to the pane's heading (the map itself for Map) when `focus`.
 */
export function setPane(p: Pane, focus = false) {
  const was = pane()
  if (p === 'evidence' || p === 'edit') { if (!hasPart(p)) p = 'details' }
  root.dataset.pane = p
  plan.hidden = p !== 'plan'
  if (zoomed.matches) {
    if (p === 'log') showTab(tabs[1])
    else if (p !== 'map') showTab(tabs[0])
    dock.dataset.part = p === 'evidence' || p === 'edit' ? p : ''
  } else dock.dataset.part = ''
  placeNote()
  markBar()
  if (was !== p) for (const f of paneListeners) f(p)
  if (!focus) return
  const target = p === 'map' ? $('canvas') : p === 'plan' ? plan.querySelector<HTMLElement>('.plan-title') : p === 'log' ? $('panel-log') : $('details').querySelector<HTMLElement>('.title')
  target?.focus({ preventScroll: true })
  if (p !== 'map' && p !== 'plan') { $('panel-details').scrollTop = 0 }
}

/** Whether Details shows a part for pane `p` (an item's evidence, its controls). */
const hasPart = (p: 'evidence' | 'edit') => !!$('details').querySelector(`[data-part="${p}"]`)

const modeButtons = [...modebar.querySelectorAll<HTMLButtonElement>('[data-pane]')]
/** The bottom bar says which pane shows; on a phone Changes is pressed while the sheet is open on it, and Map otherwise. */
function markBar() {
  const p = pane(), log = phone.matches && dock.classList.contains('open') && dock.dataset.tab === 'log'
  for (const b of modeButtons) {
    const want = b.dataset.pane as Pane
    const on = phone.matches ? (want === 'log' ? log && p === 'map' : want === 'map' ? p === 'map' && !log : want === p) : want === p
    b.setAttribute('aria-pressed', String(on))
    if (want === 'evidence' || want === 'edit') b.disabled = !hasPart(want)
  }
}
for (const b of modeButtons) b.addEventListener('click', () => {
  const want = b.dataset.pane as Pane
  if (phone.matches) {
    if (want === 'log') {
      // Changes is the sheet on its Changes tab; pressed again, it folds.
      const on = b.getAttribute('aria-pressed') === 'true'
      setPane('map')
      if (on) setSnap('peek'); else openSheet('log')
      return
    }
    if (want === 'map' && dock.classList.contains('open') && dock.dataset.tab === 'log') setSnap('peek')
    setPane(want, want === 'plan')
    return
  }
  setPane(want, true)
})
/** Whether the app's own Escape has something to put away first (a footprint kept lit, a trail on the map): main.ts. */
let appEscape: () => boolean = () => false
export function escapeFirst(f: () => boolean) { appEscape = f }
// At 200%, Escape in a pane over the map goes back to the map (a field's own Escape, such as Rename's, and the app's
// lit footprint or laid-out trail come first).
for (const el of [dock, plan]) el.addEventListener('keydown', e => {
  const t = e.target as HTMLElement
  if (e.key !== 'Escape' || pane() === 'map' || t.closest('input, textarea, select') || appEscape()) return
  if (!zoomed.matches && !(phone.matches && pane() === 'plan')) return
  e.stopPropagation(); e.preventDefault()
  setPane('map', true)
})
// Details changing what it holds (another card) may leave the pane shown nothing: Evidence or Edit falls back to Details.
new MutationObserver(() => {
  const p = pane()
  if ((p === 'evidence' || p === 'edit') && !hasPart(p)) setPane('details')
  else markBar()
}).observe($('details'), { childList: true })

// ----- the phone sheet dragged by its top: let go, it rests at the nearest height, a flick going on the way it was thrown -----

/**
 * A drag starts on the sheet's handle, its folded grip or its tab row and moves its top with the finger, laid over the
 * map so nothing is fitted again until it rests; a tap stays a tap (under 8 px). Its heights in px: the grip's, half, full.
 */
function wireDrag(el: HTMLElement) {
  let from: { id: number; y: number; h: number; t: number; v: number; ly: number; lt: number; moved: boolean } | null = null
  el.addEventListener('pointerdown', e => {
    if (!phone.matches || pane() !== 'map' || e.button !== 0 || !e.isPrimary) return
    from = { id: e.pointerId, y: e.clientY, h: dock.offsetHeight, t: e.timeStamp, v: 0, ly: e.clientY, lt: e.timeStamp, moved: false }
  })
  el.addEventListener('pointermove', e => {
    if (!from || e.pointerId !== from.id) return
    const dy = e.clientY - from.y
    if (!from.moved) {
      if (Math.abs(dy) < 8) return
      from.moved = true
      try { el.setPointerCapture(e.pointerId) } catch { /* a pointer already gone keeps no capture */ }
      if (!stage.style.height) { stage.style.height = `${stage.offsetHeight}px`; stage.style.flex = 'none' }
      dock.classList.add('dragging', 'open')
    }
    const room = dock.parentElement!.clientHeight
    dock.style.height = `${Math.max(48, Math.min(room, from.h - dy))}px`
    // Speed over at least a frame: coalesced moves a hair apart are not a flick.
    from.v = (e.clientY - from.ly) / Math.max(16, e.timeStamp - from.lt)
    from.ly = e.clientY; from.lt = e.timeStamp
  })
  const end = (e: PointerEvent) => {
    if (!from || e.pointerId !== from.id) return
    const f = from
    from = null
    if (!f.moved) return
    swallow = e.timeStamp
    const room = dock.parentElement!.clientHeight, now = dock.offsetHeight
    // Where it would come to rest a little after a flick (v in px/ms; up is negative).
    const aim = now - f.v * 160
    const heights: [Snap, number][] = [['peek', 48], ['half', halfPx()], ['full', room]]
    const snap = heights.reduce((a, b) => (Math.abs(b[1] - aim) < Math.abs(a[1] - aim) ? b : a))[0]
    dock.classList.remove('dragging')
    dock.style.removeProperty('height')
    setSnap(snap)
  }
  el.addEventListener('pointerup', end)
  el.addEventListener('pointercancel', end)
  // The click a drag ends in does not also tap the button it ended on.
  el.addEventListener('click', e => { if (e.timeStamp - swallow < 400) { e.stopImmediatePropagation(); e.preventDefault() } }, true)
}
let swallow = -Infinity
/**
 * Whether the dock lies over the map rather than beside or under it (a phone's full or dragged sheet, a 200% pane): the
 * map's fits then leave it out, as it never resizes the map and going back shows the map as it was.
 */
export const dockOverMap = () => dock.dataset.snap === 'full' || dock.classList.contains('dragging') || zoomed.matches
/** The half height in px, as style.css draws it. */
function halfPx() { return Math.min(innerHeight * 0.5, innerHeight - 330) }
const handle = $('sheet-handle')
for (const el of [handle, grip, $('dock-tabs')]) wireDrag(el)
// The handle as a control for the keyboard and a screen reader: it says the height and changes it.
handle.addEventListener('click', () => { const s = sheetState().snap; setSnap(s === 'full' ? 'half' : 'full') })
handle.addEventListener('keydown', e => {
  if (e.key === 'ArrowUp') { e.preventDefault(); setSnap(sheetState().snap === 'peek' ? 'half' : 'full') }
  if (e.key === 'ArrowDown') { e.preventDefault(); setSnap(sheetState().snap === 'full' ? 'half' : 'peek') }
})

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
