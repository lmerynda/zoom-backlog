// Follow blockers (Astra 6.3, proposal D and rank 7): the intervention point of a dependency chain, made effortless. From
// a selected item (Details, or B) or the brief's headline, everything not in the chain recedes under a veil with the
// chain's cards cut out of it, the camera fits the whole chain, and a route in the blocker colour runs through large
// selectable stops, upstream first. A panel says what to unblock first, with its evidence one click away, how each stop
// stands ("Waiting on Design slotting") and how many commitments wait downstream. Within a product a link to another
// team's item is a named destination ("Waits on Atlas Payments: Document ledger"), one click to travel there; Follow
// across products draws the whole route at portfolio scale. Escape or Exit route restores the view it was opened over.
// A DOM layer over the canvas, placed each frame from the renderer's boxes. It is a scene (ui/stage.ts): a phone's sheet folds
// before it is drawn, so the route takes the map and nothing lies under it. Reduced motion: no drawing in.
import { Deps, hasRoute, nameFrom, routeOf, type Dep, type Route } from '../core/deps.ts'
import { horizonName } from '../core/horizon.ts'
import { itemId } from '../model.ts'
import { saidOf } from '../trail.ts'
import { h, type Ctx } from './dom.ts'
import { saidStop } from './trail.ts'
import { leaveScene } from './stage.ts'

/** A rectangle on the stage, in CSS px: x, y, width, height. */
export type Box = [number, number, number, number]

/** What the route needs from the app. */
export interface FollowHost {
  stage: HTMLElement
  ctx: Ctx
  /** On a phone it lies over the page from the map's top down, the sheet too, so the map keeps its size. */
  cover: boolean
  /** Card `node` where it is drawn now (itself, or the card holding it at this zoom), in stage px; null when off the map. */
  rect(node: string): Box | null
  /** Fits the cards `nodes` in the part of the map `panel` (stage px) leaves clear: the products holding them, `across`. */
  fit(nodes: string[], across: boolean, panel: Box): void
  /** It went or changed: the map is drawn again. */
  changed(): void
}

interface Open {
  host: FollowHost
  start: Dep
  across: boolean
  route: Route
  root: HTMLElement
  svg: SVGSVGElement
  panel: HTMLElement
  stops: HTMLElement
  raf: number
  last: string
  back: HTMLElement | null
}
let open: Open | null = null

/** The item the route was followed from (its node id), and whether across products; null when no route is shown. */
export const followOn = () => (open ? { node: itemId(open.start.it.id), across: open.across } : null)

const SVG = 'http://www.w3.org/2000/svg'
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const el = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** How a stop stands, in words: "Start here", "Ready to start", "Waiting on Design slotting", "Done". */
export function stopWords(route: Route, k: number): string {
  const s = route.stops[k]
  if (s.state === 'done') return 'Done'
  if (s.state === 'ready') return route.first.some(f => f === s.dep) && s.depth === 0 && route.stops.length > 1 ? 'Start here' : 'Ready to start'
  const names = s.waitsOn.map(w => nameFrom(route.home ?? s.dep.st.product.id, w))
  return `Waiting on ${names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`}`
}

/** "2 downstream commitments affected", with later work counted apart; null when nothing waits. */
export function affectedWords(route: Route): string | null {
  const { commitments: c, others: o } = route
  if (!c && !o) return null
  if (!o) return `${plural(c, 'downstream commitment')} affected`
  if (!c) return `${plural(o, 'downstream item')} affected, none committed`
  return `${plural(c, 'downstream commitment')} affected, and ${plural(o, 'later item')}`
}

/** Takes route `o` off the stage. */
function teardown(o: Open) {
  cancelAnimationFrame(o.raf)
  o.root.remove()
  o.host.stage.classList.remove('follow-open')
}

/**
 * Puts the route away and ends its scene (ui/stage.ts): unless `keep` (a go-to elsewhere decides the view), back to the
 * view, sheet and pane it was opened over; false when none was shown.
 */
export function closeFollow(keep = false): boolean {
  if (!open) return false
  const o = open
  open = null
  teardown(o)
  leaveScene('route', !keep)
  o.host.changed()
  if (!keep && o.back?.isConnected) o.back.focus({ preventScroll: true })
  return true
}

/**
 * Lays the route through item `start` out on the map (across products with `across`); the same route again puts it
 * away. Says so, and shows nothing, when nothing waits on the item and it waits on nothing open.
 */
/** A map narrower than this, in px, gives the panel Details' place (ui/follow.css #follow.docked). */
export const DOCK_BELOW = 700

export function openFollow(host: FollowHost, start: Dep, across: boolean): boolean {
  if (open && open.start.it.id === start.it.id && open.across === across) { closeFollow(); return false }
  const keepView = !!open
  if (open) { teardown(open); open = null }
  const deps = new Deps(host.ctx.backlog.states.values())
  const now = deps.find(start.st.product.id, start.it.id)
  if (!now || !hasRoute(deps, now)) { host.ctx.notice(`"${start.it.title}" waits on nothing open, and nothing open waits on it.`); return false }
  const route = routeOf(deps, now, across)
  // A cycle has no first item to unblock (the server refuses one; a race between two products could still leave one).
  if (!route.first.length) { host.ctx.notice(`"${start.it.title}" waits on work that waits on it: there is no first item to unblock.`); return false }
  const root =h('div', { id: 'follow', class: across ? 'across' : '', 'data-node': itemId(now.it.id) })
  const lines = svg('svg', { class: 'follow-map', 'aria-hidden': 'true' })
  const stops = h('div', { class: 'follow-stops' })
  const panel = h('section', { class: 'follow-panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'follow-first' })
  root.append(lines, stops, panel)
  if (host.cover) { root.classList.add('cover'); root.style.top = `${host.stage.getBoundingClientRect().top}px`; document.body.append(root) }
  else host.stage.append(root)
  // A map too narrow to share with the panel (200%: 470 px beside Details): the panel takes Details' place, the map is the route's.
  const dock = document.getElementById('dock')
  if (!host.cover && host.stage.clientWidth < DOCK_BELOW && dock && dock.offsetWidth > 0) {
    const d = dock.getBoundingClientRect()
    root.classList.add('docked')
    panel.style.cssText = `left:${d.left}px;top:${d.top}px;width:${d.width}px;max-height:${d.height}px`
  }
  host.stage.classList.add('follow-open')
  if (reduced()) root.classList.add('still')
  open = { host, start: now, across, route, root, svg: lines, panel, stops, raf: 0, last: '', back: keepView ? null : document.activeElement as HTMLElement | null }
  fill(open)
  const o = open
  const frame = () => { if (open !== o) return; place(o); o.raf = requestAnimationFrame(frame) }
  frame()
  host.fit(fitNodes(route), across, panelBox(o))
  panel.querySelector<HTMLElement>('#follow-first')?.focus({ preventScroll: true })
  host.changed()
  return true
}

/** The data changed (a live change, Mark done): the route is read again from the same start, the camera left where it is. */
export function refreshFollow() {
  if (!open) return
  const o = open
  const deps = new Deps(o.host.ctx.backlog.states.values())
  // The start finished (its route's first item marked done): the route goes on from the stop that waited on it.
  const from = [o.start, ...o.route.stops.map(s => s.dep)].map(d => deps.find(d.st.product.id, d.it.id)).find(d => d && d.it.status === 'open' && hasRoute(deps, d) && routeOf(deps, d, o.across).first.length)
  if (!from) { closeFollow(true); o.host.ctx.notice('Nothing on that route waits any more.'); return }
  o.start = from
  o.route = routeOf(deps, from, o.across)
  o.last = ''
  fill(o)
}

/** The cards the camera fits: the stops, and the items beyond the product's edge are left to their markers. */
const fitNodes = (route: Route) => route.stops.map(s => itemId(s.dep.it.id))

/** Where the panel stands on the stage (a phone's covers the sheet, so only its part over the map counts). */
function panelBox(o: Open): Box {
  if (o.root.classList.contains('docked')) return [0, 0, 0, 0]
  const s = o.host.stage.getBoundingClientRect(), p = o.panel.getBoundingClientRect()
  return [p.left - s.left, p.top - s.top, p.width, Math.min(p.height, s.bottom - p.top)]
}

/** The panel: what to unblock first and its evidence, each stop and how it stands, what waits, the way out. */
function fill(o: Open) {
  const { route, host } = o, ctx = host.ctx
  const home = route.home
  const select = (d: Dep) => ctx.select(itemId(d.it.id))
  const first = route.first[0]
  const said = saidOf(first.st.sources, first.it.evidence)
  const latest = said.at(-1)
  const product = home ? first.st.product.name : 'across products'
  const affected = affectedWords(route)
  const rows = route.stops.map((s, k) => h('li', { class: `follow-row s-${s.state}${route.first.includes(s.dep) ? ' first' : ''}`, style: `--i: ${k}` },
    h('button', { type: 'button', class: 'follow-go', 'data-node': itemId(s.dep.it.id), 'data-stop': k + 1, onclick: () => select(s.dep) },
      h('span', { class: 'follow-n', 'aria-hidden': 'true' }, s.state === 'done' ? '✓' : String(k + 1)),
      h('span', { class: 'follow-what' },
        h('span', { class: 'follow-name' }, home && s.dep.st.product.id === home ? s.dep.it.title : `${s.dep.st.product.name}: ${s.dep.it.title}`),
        h('span', { class: 'follow-state' }, stopWords(route, k), ` · ${horizonName(s.dep.it.horizon)}`)))))
  // A link leaving the product: a named destination, one click to travel there; and the whole route across, on request.
  const beyond = route.beyond.map(b => h('li', null, h('button', { type: 'button', class: 'follow-beyond', 'data-node': itemId(b.other.it.id), 'data-way': b.way,
    onclick: () => { closeFollow(true); ctx.fly(itemId(b.other.it.id)) } },
    h('span', { class: 'follow-way' }, `${b.stop.it.title} ${b.way === 'waits' ? 'waits on' : 'blocks'}`), h('span', { class: 'follow-dest' }, `${b.other.st.product.name}: ${b.other.it.title}`), h('span', { 'aria-hidden': 'true' }, ' ↗'))))
  o.panel.replaceChildren(
    h('div', { class: 'follow-top' },
      h('div', { class: 'label' }, `Follow blockers · ${product}`),
      h('button', { type: 'button', class: 'quiet small', 'data-act': 'follow-exit', onclick: () => closeFollow() }, 'Exit route', h('kbd', null, 'Esc'))),
    h('div', { class: 'follow-body' },
      h('div', { class: 'follow-first' },
        h('div', { class: 'label' }, route.first.length > 1 ? `First unblock these (${route.first.length})` : 'First unblock this'),
        h('h2', { id: 'follow-first', tabindex: -1 }, h('button', { type: 'button', class: 'follow-first-go', 'data-node': itemId(first.it.id), onclick: () => select(first) }, home && first.st.product.id === home ? first.it.title : `${first.st.product.name}: ${first.it.title}`)),
        route.first.length > 1 ? h('p', { class: 'muted follow-also' }, `and ${route.first.slice(1).map(f => nameFrom(home, f)).join(', ')}`) : null,
        latest ? saidStop(ctx, first.st.product.id, latest, { 'data-act': 'follow-evidence' }) : h('p', { class: 'muted' }, 'Nothing cites it yet.'),
        affected ? h('p', { class: 'follow-affected', 'data-act': 'follow-affected' }, affected) : null),
      h('ol', { class: 'follow-route', 'aria-label': 'The route, upstream first' }, ...rows),
      beyond.length ? h('div', { class: 'follow-out' },
        h('div', { class: 'label' }, 'Other teams'),
        h('ul', { class: 'plain' }, ...beyond),
        h('button', { type: 'button', class: 'quiet', 'data-act': 'follow-across', onclick: () => openFollow(host, o.start, true) }, 'Follow across products')) : null))
}

/** Lays the veil, its holes, the route and its stops over the cards where they are drawn now. */
function place(o: Open) {
  const { route, host } = o
  const rects = route.stops.map(s => host.rect(itemId(s.dep.it.id)))
  const W = o.root.clientWidth, H = o.root.clientHeight
  const key = `${W}x${H}|${rects.map(r => (r ? r.map(v => Math.round(v)).join(',') : '-')).join('|')}`
  if (key === o.last) return
  o.last = key
  // Stops sharing a card (a closed epic or product holding several) stand one under another along its left edge.
  const groups = new Map<string, number[]>()
  rects.forEach((r, k) => { if (r) { const g = r.map(Math.round).join(','); groups.set(g, [...(groups.get(g) ?? []), k]) } })
  const R = host.cover ? 17 : 15
  const at: ([number, number] | null)[] = rects.map((r, k) => {
    if (!r) return null
    const g = groups.get(r.map(Math.round).join(','))!, n = g.length, j = g.indexOf(k)
    // On the part of the card the map shows: a card cut by the map's top or left keeps its stop on the map, whole.
    const x = Math.max(r[0], R + 2), top = Math.max(r[1], R + 2), h = Math.max(0, Math.min(r[1] + r[3], H) - top)
    // Where they fit down the left edge with room between them, one under another; else one stop names them all
    // ("1 · 4 · 5": a product holding four stops at portfolio scale), so no stop covers another.
    if (n === 1) return [x, top + Math.min(h / 2, 26)]
    if (h < n * (2 * R + 6)) return [x, top]
    return [x, top + ((j + 1) * h) / (n + 1)]
  })
  // The stops merged into their card's first: k -> the stops it names (one, or several sharing a card that has no room).
  const merged = new Map<number, number[]>()
  for (const g of groups.values()) {
    const r = rects[g[0]]!
    if (g.length > 1 && r[3] < g.length * (2 * R + 6)) merged.set(g[0], g)
  }
  const hidden = new Set([...merged.values()].flatMap(g => g.slice(1)))
  const holes = [...groups.keys()].map(k => k.split(',').map(Number) as Box)
  const firstRect = rects[route.stops.findIndex(s => route.first.includes(s.dep))]
  // The veil: the stage dimmed to a fifth of its strength, the chain's cards cut out of it.
  const pad = 4
  const mask = svg('mask', { id: 'follow-mask' })
  mask.append(svg('rect', { x: 0, y: 0, width: W, height: H, fill: 'white' }), ...holes.map(b => svg('rect', { x: b[0] - pad, y: b[1] - pad, width: b[2] + 2 * pad, height: b[3] + 2 * pad, rx: 12, fill: 'black' })))
  const defs = svg('defs')
  const head = svg('marker', { id: 'follow-head', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' })
  head.append(svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'follow-head' }))
  defs.append(mask, head)
  const veil = svg('rect', { class: 'follow-veil', x: 0, y: 0, width: W, height: H, mask: 'url(#follow-mask)' })
  const rings = holes.map(b => svg('rect', { class: 'follow-hole', x: b[0] - pad, y: b[1] - pad, width: b[2] + 2 * pad, height: b[3] + 2 * pad, rx: 12 }))
  const firstRing = firstRect ? svg('rect', { class: 'follow-start', x: firstRect[0] - 8, y: firstRect[1] - 8, width: firstRect[2] + 16, height: firstRect[3] + 16, rx: 16 }) : null
  const paths = route.links.flatMap(([a, b], n) => {
    const p = at[a], q = at[b]
    // Two stops on one card are side by side; a line looping between them says nothing.
    if (!p || !q || rects[a]!.map(Math.round).join(',') === rects[b]!.map(Math.round).join(',')) return []
    const d = link(p, q, R)
    const delay = `${120 + route.stops[a].depth * 220 + n * 40}ms`
    return [svg('path', { class: 'follow-glow', d, style: `animation-delay:${delay}`, pathLength: 1 }), svg('path', { class: 'follow-line', d, 'marker-end': 'url(#follow-head)', style: `animation-delay:${delay}`, pathLength: 1 })]
  })
  o.svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  o.svg.replaceChildren(defs, veil, ...rings, ...(firstRing ? [firstRing] : []), ...paths)
  // The stops: large buttons on each card's left edge, numbered as the panel lists them; the first item's filled.
  const buttons = route.stops.map((s, k) => {
    const p = at[k], many = merged.get(k)
    if (hidden.has(k)) return null
    if (!p || p[0] < -R || p[1] < -R || p[0] > W + R || p[1] > H + R) return null
    return h('button', { type: 'button', class: `follow-stop s-${s.state}${route.first.includes(s.dep) ? ' first' : ''}${many ? ' many' : ''}`, 'data-node': itemId(s.dep.it.id), 'data-stop': k + 1,
      style: `left:${p[0]}px;top:${p[1]}px;--r:${R}px;animation-delay:${80 + s.depth * 220}ms`, 'aria-label': `${k + 1}. ${s.dep.it.title}: ${stopWords(route, k)}`, title: `${s.dep.it.title}: ${stopWords(route, k)}`,
      onclick: () => host.ctx.select(itemId(s.dep.it.id)) }, many ? many.map(j => j + 1).join(' · ') : s.state === 'done' ? '✓' : String(k + 1))
  }).filter((b): b is HTMLButtonElement => !!b)
  o.stops.replaceChildren(...buttons)
}

/** A route between two stops' centres, `r` short of the far one so its arrowhead meets the stop's edge. */
export function link(p: [number, number], q: [number, number], r: number): string {
  const [x1, y1] = p, [x2, y2] = q
  const stacked = Math.abs(x2 - x1) < 40
  // One over another (a column's cards): out of the stop, along the gutter left of the cards and back in.
  const c1: [number, number] = stacked ? [x1 - 46, y1 + (y2 - y1) * 0.2] : [x1 + (x2 - x1) * 0.5, y1]
  const c2: [number, number] = stacked ? [x2 - 46, y2 - (y2 - y1) * 0.2] : [x1 + (x2 - x1) * 0.5, y2]
  const dx = x2 - c2[0], dy = y2 - c2[1], len = Math.hypot(dx, dy) || 1
  const ex = x2 - (dx / len) * (r + 2), ey = y2 - (dy / len) * (r + 2)
  const sx0 = c1[0] - x1, sy0 = c1[1] - y1, sl = Math.hypot(sx0, sy0) || 1
  const sx = x1 + (sx0 / sl) * r, sy = y1 + (sy0 / sl) * r
  const f = (v: number) => v.toFixed(1)
  return `M${f(sx)},${f(sy)} C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(ex)},${f(ey)}`
}

/**
 * The view (the world point at the stage's centre, and the zoom) that fits world rect `u` in the best of the clear
 * `areas` of a `w` x `h` stage: the one that shows it largest, at 0.88 of it and no closer than `maxZ`, u's centre on
 * the area's centre. With no area of any size, u's centre at the stage's centre.
 */
export function fitView(u: Box, areas: Box[], w: number, h: number, maxZ: number): [number, number, number] {
  const ux = u[0] + u[2] / 2, uy = u[1] + u[3] / 2
  let best: [number, number, number] | null = null
  for (const [ax, ay, aw, ah] of areas) {
    if (aw <= 0 || ah <= 0) continue
    const z = Math.min(maxZ, (0.88 * aw) / Math.max(u[2], 1e-6), (0.88 * ah) / Math.max(u[3], 1e-6))
    if (best && z <= best[2]) continue
    best = [ux + (w / 2 - (ax + aw / 2)) / z, uy + (h / 2 - (ay + ah / 2)) / z, z]
  }
  return best ?? [ux, uy, Math.min(maxZ, (0.88 * w) / Math.max(u[2], 1e-6), (0.88 * h) / Math.max(u[3], 1e-6))]
}
