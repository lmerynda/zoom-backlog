// "Why?" on the map (Astra 6.3, idea II): the selected item's decision trail laid out on the canvas beside it. The rest
// of the roadmap recedes under a veil with the item cut out of it; what was said (in the speaker's voice), what the log
// did and where the item is now stand along a connected trail next to the card, joined to it by a line. The camera never
// moves, so putting it away (Escape, W again, letting go of a held W, a click on the veil, Done) returns exactly to the
// view it was opened over. Reduced motion: it appears and goes at once.
import type { Item, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { dayMonth, previousCommitment, trailOf, type Step } from '../trail.ts'
import { h, type Ctx } from './dom.ts'
import { saidStop } from './trail.ts'

type Box = [number, number, number, number]

/** What the overlay needs from the app: the stage it is laid over and where the item's card is on it. */
export interface WhyHost {
  stage: HTMLElement
  /** The item's card on the stage now, in stage pixels (the card holding it where it is not drawn); null when off the map. */
  rect(): Box | null
  ctx: Ctx
  /**
   * Lay it over the page from the stage's top down, the phone's sheet too, rather than over the stage alone: the map keeps
   * its size (so its view is untouched) and the trail gets the screen's height.
   */
  cover: boolean
  /** It went: the map is drawn again as it was. */
  closed(): void
}

interface Open { root: HTMLElement; nodeId: string; host: WhyHost; at: Box | null; raf: number; back: HTMLElement | null; opened: number }
let open: Open | null = null

/** The card whose trail the map shows, or null. */
export const whyOn = () => open?.nodeId ?? null
/** How long it has been open, in ms (a held W shorter than a tap's time toggles instead of peeking). */
export const whyAge = () => (open ? performance.now() - open.opened : 0)

const STEP: Record<Step['what'], (s: Step) => string> = {
  created: s => `Planned in ${s.to}`,
  moved: s => `Moved from ${s.from ?? '?'} to ${s.to}`,
  status: s => (s.to === 'Open' ? 'Reopened' : `Marked ${s.to.toLowerCase()}`),
  renamed: s => `Renamed from “${s.from ?? ''}”`,
  reworded: () => 'Summary reworded',
  cited: s => `Evidence set to ${s.to}`,
}

/** Puts the trail away; false when none was out. Focus goes back where it was. */
export function closeWhy(): boolean {
  if (!open) return false
  const o = open
  open = null
  cancelAnimationFrame(o.raf)
  o.root.remove()
  o.host.stage.classList.remove('why-open')
  o.host.closed()
  if (o.back?.isConnected) o.back.focus({ preventScroll: true })
  return true
}

/** Lays item `it`'s trail out on the map beside card `nodeId`; the same card again puts it away. */
export function toggleWhy(host: WhyHost, st: ProductState, it: Item, nodeId: string) {
  if (open?.nodeId === nodeId) { closeWhy(); return }
  closeWhy()
  const t = trailOf(st, it)
  const pid = st.product.id
  const stops: HTMLElement[] = [
    ...t.said.map((s, k) => h('li', { class: 'why-stop said', style: `--i: ${k}` }, saidStop(host.ctx, pid, s, { 'data-why': '1' }))),
    ...t.steps.map((s, k) => h('li', { class: `why-stop step${s.undone ? ' undone' : ''}`, style: `--i: ${t.said.length + k}` },
      h('span', { class: 'step-head' }, h('time', { class: 'said-date', datetime: s.at }, dayMonth(s.at)), h('span', { class: `actor ${s.actor}` }, s.actor === 'groomer' ? 'Groomer' : 'You'), h('span', { class: 'step-what' }, STEP[s.what](s)), s.undone ? h('span', { class: 'state' }, 'undone') : null),
      s.reason ? h('span', { class: 'step-why' }, h('span', { class: 'step-label' }, s.actor === 'groomer' ? 'Groomer’s reasoning' : 'Your note'), ` ${s.reason}`) : null)),
  ]
  // Where it stands now, against what it was first said or planned to be where that differs.
  const prev = previousCommitment(t.commitments)
  if (it.status === 'open') stops.push(h('li', { class: 'why-stop now', style: `--i: ${stops.length}` }, h('span', { class: 'step-head' }, h('span', { class: 'said-date' }, 'Now'), h('span', { class: 'step-what' }, 'Current commitment ', h('b', null, horizonName(it.horizon)))),
    prev ? h('span', { class: 'step-why' }, h('span', { class: 'step-label' }, 'Previous commitment'), ` ${horizonName(prev.horizon)}, ${prev.by === 'said' ? `${prev.who ? `${prev.who}, ` : ''}${dayMonth(prev.on)}` : `${prev.who}, ${dayMonth(prev.on)}`}`) : null))
  const panel = h('section', { class: 'why-trail', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'why-title' },
    h('div', { class: 'why-top' },
      h('div', null, h('div', { class: 'label' }, 'Why this exists'), h('h2', { class: 'why-title', id: 'why-title', tabindex: -1 }, it.title)),
      h('button', { class: 'quiet small', type: 'button', 'data-act': 'why-done', onclick: () => closeWhy() }, 'Done', h('kbd', null, 'Esc'))),
    stops.length ? h('ol', { class: 'why-stops' }, ...stops) : h('p', { class: 'muted' }, 'Nothing cites this yet.'))
  const veil = h('div', { class: 'why-veil' })
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'why-line')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
  dot.setAttribute('r', '4')
  svg.append(path, dot)
  // A click on the veil (anywhere but the trail) puts it away, as Escape does; the map takes no gesture meanwhile.
  const root = h('div', { id: 'why', 'data-node': nodeId, onpointerdown: (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.why-trail')) { e.preventDefault(); closeWhy() } } }, veil, svg, panel)
  if (host.cover) { root.classList.add("cover"); root.style.top = `${host.stage.getBoundingClientRect().top}px`; document.body.append(root) }
  else host.stage.append(root)
  host.stage.classList.add('why-open')
  open = { root, nodeId, host, at: null, raf: 0, back: document.activeElement as HTMLElement | null, opened: performance.now() }
  const o = open
  const place = () => {
    if (open !== o) return
    const r = host.rect()
    const same = !!r && !!o.at && r.every((v, k) => Math.abs(v - o.at![k]) < 0.5)
    if (!same) { o.at = r; layout(root, veil, panel, path, dot, r) }
    o.raf = requestAnimationFrame(place)
  }
  place()
  panel.querySelector<HTMLElement>('.why-title')?.focus({ preventScroll: true })
}

/**
 * Where the trail stands: beside the card where a panel's width is free (right first, the way time runs); on a wide map
 * where it is not (an open item filling the view), against the map's side with more room, over the card's far part,
 * its name and near side left in sight; on a narrow one under or over the card, else over the map's foot below the
 * card's name. The veil's hole is the card's part on the map, and the line runs from the card to the trail's first stop.
 */
function layout(root: HTMLElement, veil: HTMLElement, panel: HTMLElement, path: SVGPathElement, dot: SVGCircleElement, r: Box | null) {
  const W = root.clientWidth, H = root.clientHeight, M = 12, GAP = 28
  const c: Box = r ? clip(r, W, H) : [W / 2, H / 2, 0, 0]
  veil.style.cssText = `left:${c[0]}px;top:${c[1]}px;width:${c[2]}px;height:${c[3]}px`
  veil.hidden = !r || c[2] <= 0 || c[3] <= 0
  const PW = Math.min(380, W - 2 * M)
  const right = W - (c[0] + c[2]) - GAP - M, left = c[0] - GAP - M, below = H - (c[1] + c[3]) - GAP - M, above = c[1] - GAP - M
  type Side = 'right' | 'left' | 'edge-right' | 'edge-left' | 'below' | 'above' | 'over'
  const side: Side = right >= PW ? 'right' : left >= PW ? 'left' : W >= 600 ? (right + 120 >= left ? 'edge-right' : 'edge-left')
    : below >= 180 ? 'below' : above >= 180 ? 'above' : 'over'
  root.dataset.side = side
  const s = panel.style
  s.cssText = ''
  const top = Math.max(M, Math.min(c[1], H - M - 160))
  if (side === 'right' || side === 'left') {
    s.width = `${PW}px`
    s.left = `${side === 'right' ? c[0] + c[2] + GAP : c[0] - GAP - PW}px`
    s.top = `${top}px`; s.maxHeight = `${H - M - top}px`
  } else if (side === 'edge-right' || side === 'edge-left') {
    s.width = `${PW}px`
    s[side === 'edge-right' ? 'right' : 'left'] = `${M}px`
    s.top = `${top}px`; s.maxHeight = `${H - M - top}px`
  } else if (side === 'below' || side === 'above') {
    const w = Math.min(560, W - 2 * M)
    s.width = `${w}px`
    s.left = `${Math.max(M, Math.min(c[0] + c[2] / 2 - w / 2, W - M - w))}px`
    if (side === 'below') { s.top = `${c[1] + c[3] + GAP}px`; s.maxHeight = `${below}px` }
    else { s.bottom = `${H - c[1] + GAP}px`; s.maxHeight = `${above}px` }
  } else {
    // The card's name stays in sight over the trail: its top 76 px, the trail taking at least half the map.
    s.left = `${M}px`; s.right = `${M}px`; s.bottom = `${M}px`
    s.maxHeight = `${Math.round(Math.max(H * 0.5, Math.min(H - M - (c[1] + 76), H * 0.8)))}px`
  }
  // The line: from the card to the trail's first stop (its dot), a gentle curve.
  requestAnimationFrame(() => {
    const p = panel.getBoundingClientRect(), st = root.getBoundingClientRect()
    const first = panel.querySelector('.why-stop')?.getBoundingClientRect() ?? p
    const beside = side === 'right' || side === 'left' || side === 'edge-right' || side === 'edge-left'
    const toRight = side === 'right' || side === 'edge-right'
    const tx = (beside ? (toRight ? p.left : p.right) : p.left + 22) - st.left
    const ty = (beside ? first.top + 14 : side === 'above' ? p.bottom : p.top) - st.top
    // Beside, from the card's facing edge, or (the panel over the card's far part) from 28 px short of the panel, by the name.
    const sx = side === 'right' ? c[0] + c[2] : side === 'left' ? c[0] : side === 'edge-right' ? Math.min(c[0] + c[2], tx - 40) : side === 'edge-left' ? Math.max(c[0], tx + 40)
      : Math.max(c[0] + 16, Math.min(c[0] + c[2] - 16, tx))
    const sy = beside ? (side.startsWith('edge') ? Math.min(c[1] + 40, ty) : Math.max(c[1] + 16, Math.min(c[1] + c[3] - 16, ty)))
      : side === 'below' ? c[1] + c[3] : side === 'above' ? c[1] : Math.min(c[1] + c[3], ty - 10)
    const mx = (sx + tx) / 2, my = (sy + ty) / 2
    path.setAttribute('d', beside ? `M${sx},${sy} C${mx},${sy} ${mx},${ty} ${tx},${ty}` : `M${sx},${sy} C${sx},${my} ${tx},${my} ${tx},${ty}`)
    dot.setAttribute('cx', String(sx)); dot.setAttribute('cy', String(sy))
    root.style.setProperty('--len', String(Math.ceil(path.getTotalLength?.() ?? 400)))
  })
}

/** The part of box r on a W x H stage. */
function clip(r: Box, W: number, H: number): Box {
  const x = Math.max(0, r[0]), y = Math.max(0, r[1])
  return [x, y, Math.max(0, Math.min(W, r[0] + r[2]) - x), Math.max(0, Math.min(H, r[1] + r[3]) - y)]
}
