// What opens up? (Astra 6.3 review 2: big idea I, proposal D, ranks 4 and 12). Before acting, a person sees exactly what
// finishing an item releases and what stays blocked, and why. The map recedes and the items concerned stand out of it
// as one composition, each by its name and its team's symbol, never as numbered stops on product cards: what the item
// still waits on above it, the item and the sentence that justified it, then what is ready the moment it is finished
// (a hollow tick, "Ready if finished") and what still waits (a lock, "Still waits on Automate pick lists"), joined by
// thin routes. Selecting an item says why it is ready or must wait, with the link as the log recorded it. Mark done
// makes the forecast real in place: the ticks fill ("Ready now"), the locks stay, attention stays on the released work,
// and Undo turns it back into a forecast. Nothing is changed until Mark done. Read from core/opens.ts.
import type { Change } from '../core/types.ts'
import { depKey, linkRecord, refTo, type Dep, type Deps } from '../core/deps.ts'
import { horizonName } from '../core/horizon.ts'
import { hasOpens, openWaiters, opensOf, type Opens, type Stop } from '../core/opens.ts'
import { itemId, horizonTone } from '../model.ts'
import { markOf, symbolEl } from '../symbols.ts'
import { dayMonth, saidOf } from '../trail.ts'
import { h, type Ctx } from './dom.ts'
import { readingNote, saidStop } from './trail.ts'
import { leaveScene } from './stage.ts'
import { finishControl, overrideAsk, sendFinish } from './finish.ts'
import { finishing } from '../core/finish.ts'
import { dayText, planEnded, today } from '../core/horizon.ts'

/** What the composition needs from the app. */
export interface OpensHost {
  stage: HTMLElement
  ctx: Ctx
  /** On a phone it lies over the page from the map's top down, the sheet too. */
  cover: boolean
  /** It went or changed: the map is drawn again. */
  changed(): void
}

interface Open {
  host: OpensHost
  /** The focal item, by product and id: it is read again from the live backlog on every change. */
  pid: string
  id: string
  /** The item selected inside the composition (depKey), whose reason the foot gives. */
  picked: string | null
  /** The Mark done this composition sent, for its Undo. */
  done: { pid: string; seq: number } | null
  /** Mark done anyway… was chosen: the question stands where the verdict was, until it is answered or Escape. */
  asking: boolean
  /** The focal item was finished at the last reading: a change to finished plays the forecast becoming real. */
  finished: boolean
  root: HTMLElement
  scroll: HTMLElement
  content: HTMLElement
  lines: SVGSVGElement
  foot: HTMLElement
  ro: ResizeObserver
  back: HTMLElement | null
}
let open: Open | null = null

const SVG = 'http://www.w3.org/2000/svg'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const Count = (n: number) => NUMBER[n] ?? String(n)
/** An item named from the focal item's product: bare at home, with its team elsewhere. */
const named = (home: string, d: Dep) => (d.st.product.id === home ? d.it.title : `${d.it.title} (${d.st.product.name})`)

/** The card of the item a depKey names. */
const cardOf = (key: string) => { const [productId, id] = key.split('/'); return itemId({ productId, id }) }
const focalCard = (o: Open) => itemId({ productId: o.pid, id: o.id })

/** The focal item and what is selected in the composition, or null when none is shown. */
export const opensOn = () => (open ? { node: focalCard(open), picked: open.picked ? cardOf(open.picked) : null } : null)

/**
 * The composition's verdict, in one or two sentences: the immediate release by teams, then what still waits. Forecast
 * ("If Design slotting is finished, three commitments would become ready…") or, once it is done, what is ("Design
 * slotting is done. Three commitments are ready now…"): one vocabulary on every surface (Astra 6.3 review 5, flaw 4).
 */
export function opensWords(o: Opens): string {
  const home = o.focal.st.product.id, title = o.focal.it.title
  const ready = o.ready, noun = ready.length && ready.every(s => s.commitment) ? 'commitment' : 'item'
  const teams = names(o.teams.map(p => ready.find(s => s.dep.st.product.id === p)!.dep.st.product.name))
  const waits = o.waiting.filter(s => s.commitment), later = o.waiting.length - waits.length
  const still = waits.length === 1
    ? `${named(home, waits[0].dep)} still waits on ${names(waits[0].stillOn.map(d => named(home, d)))}.`
    : waits.length ? `${Count(waits.length)} more commitments still wait on other work.` : ''
  const after = [still, later ? `${plural(later, 'later roadmap item')} further on ${later === 1 ? 'waits' : 'wait'} too.` : ''].filter(Boolean).join(' ')
  if (o.finished) {
    const lead = o.overrode.length
      ? `${title} is recorded complete with open prerequisites: ${names(o.overrode.map(d => named(home, d)))} ${o.overrode.length === 1 ? 'is' : 'are'} still open. The change log keeps it as an exception.`
      : `${title} is done.`
    if (!ready.length) return [lead, 'Nothing is ready now because of it.', after].filter(Boolean).join(' ')
    return [lead, `${Count(ready.length)} ${ready.length === 1 ? `${noun} is` : `${noun}s are`} ready now, in ${teams}.`, after].filter(Boolean).join(' ')
  }
  // Open prerequisites are said as what normally comes first, never as "cannot be finished" above a way to finish it
  // anyway (Astra 6.3 review 4, section 0): the same words as the override's question (ui/finish.ts).
  const first = o.before.filter(s => s.tier === -1).map(s => named(home, s.dep))
  const held = first.length ? `${first.length === 1 ? 'One prerequisite is' : `${Count(first.length)} prerequisites are`} still open. ${names(first)} normally ${first.length === 1 ? 'comes' : 'come'} first.` : ''
  if (!o.after.length) return held ? `${held} Nothing else waits on ${title}.` : `Finishing ${title} opens nothing: no open work waits on it.`
  if (!ready.length) return [held, `If ${title} is finished${held ? ' then' : ''}, nothing would become ready yet.`, after].filter(Boolean).join(' ')
  return [held, `If ${title} is finished${held ? ' then' : ''}, ${Count(ready.length).toLowerCase()} ${ready.length === 1 ? noun : `${noun}s`} would become ready, in ${teams}.`, after].filter(Boolean).join(' ')
}

/** How one item stands, in a few words: "Would become ready", "Ready now", "Still waits on Automate pick lists". */
export function fateWords(o: Opens, s: Stop): string {
  const home = o.focal.st.product.id
  if (s.tier < 0) return s.fate === 'ready' ? 'Ready to start' : `Waits on ${names(s.stillOn.map(d => named(home, d)))}`
  if (s.fate === 'ready') return o.finished ? 'Ready now' : 'Would become ready'
  return `Still waits on ${names(s.stillOn.map(d => named(home, d)))}`
}

/**
 * Why a selected item is ready or must wait, read from the graph: each thing it still waits on and where that stands,
 * so a lock is never unexplained ("Harden cycle counts for APAC still waits on Automate pick lists, which is ready the
 * moment Design slotting is finished.").
 */
export function whyWords(o: Opens, s: Stop): string {
  const home = o.focal.st.product.id, focal = o.focal.it.title, me = s.dep.it.title
  if (s.tier < 0) {
    if (s.fate === 'ready') return `${me} waits on nothing open: it is ready now, and ${focal} waits on it.`
    return `${me} waits on ${names(s.stillOn.map(d => named(home, d)))} before it can start; ${focal} waits on it.`
  }
  if (s.fate === 'ready') {
    return o.finished ? `${me} waited only on ${focal}, which is done: it is ready now.`
      : `${me} waits only on ${focal}: it would become ready the moment ${focal} is done.`
  }
  const where = new Map(o.after.map(x => [depKey(x.dep), x]))
  const parts = s.stillOn.map(b => {
    const x = where.get(depKey(b))
    const n = named(home, b)
    if (x?.fate === 'ready') return `${n}, which ${o.finished ? 'is ready now' : `would become ready the moment ${focal} is finished`}`
    if (x) return `${n}, which itself still waits on ${names(x.stillOn.map(d => named(home, d)))}`
    return `${n}, which ${focal} does not finish (${horizonName(b.it.horizon)})`
  })
  return `${me} still waits on ${parts.length > 1 ? `${parts.slice(0, -1).join('; ')}; and ${parts.at(-1)}` : parts[0]}.`
}

/** The line Details gives an item that open work waits on: what finishing it releases, with the way into the composition. */
export function opensLine(ctx: Ctx, deps: Deps, self: Dep, node: string) {
  if (!openWaiters(deps, self).length) return null
  const o = opensOf(deps, self)
  const n = o.ready.length
  // Said in the vocabulary every surface shares (Astra 6.3 review 5, flaws 4 and 12): a forecast would become ready, a
  // release is ready now, an item still waiting says on how much.
  const k = o.before.filter(s => s.tier === -1).length
  const lead = o.finished ? (n ? `Done: ${Count(n).toLowerCase()} ready now` : 'Done; what waited is still waiting on other work')
    : k ? `Still waiting on ${k === 1 ? 'one prerequisite' : `${Count(k).toLowerCase()} prerequisites`}; then ${n ? `${Count(n).toLowerCase()} would become ready` : 'nothing would become ready yet'}`
    : n ? `If it is finished, ${Count(n).toLowerCase()} would become ready` : 'If it is finished, nothing would become ready yet'
  return h('button', { type: 'button', class: 'opens-line', 'data-act': 'opens', title: 'What opens up if this is finished (O)', 'aria-keyshortcuts': 'O', onclick: () => ctx.opens(node) },
    h('span', { class: 'opens-line-mark', 'aria-hidden': 'true' }, tick(false)),
    h('span', { class: 'opens-line-words' }, h('b', null, lead), h('span', { class: 'muted' }, ` · ${o.after.length} downstream`)),
    h('span', { class: 'opens-line-go' }, 'What opens up? →'))
}

/** Takes composition `o` off the screen. */
function teardown(o: Open) {
  o.ro.disconnect()
  o.root.remove()
  document.documentElement.classList.remove('opens-open')
}

/**
 * Puts the composition away and ends its route scene (ui/stage.ts): unless `keep` (a go-to elsewhere decides the view),
 * back to the view, sheet and pane it was opened over; false when none was shown.
 */
export function closeOpens(keep = false): boolean {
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
 * Opens the composition for item `d` (the same item again puts it away); false when it is not shown after. Says so when
 * nothing waits on it and it waits on nothing. `done`: the completion of `d` the composition offers to undo (a notice's
 * Show opening what it released), null for none.
 */
export function openOpens(host: OpensHost, d: Dep, done: { pid: string; seq: number } | null): boolean {
  if (open && open.pid === d.st.product.id && open.id === d.it.id) { closeOpens(); return false }
  const back = open ? open.back : document.activeElement as HTMLElement | null
  if (open) { teardown(open); open = null }
  const deps = host.ctx.backlog.deps
  const now = deps.find(d.st.product.id, d.it.id)
  if (!now || !hasOpens(deps, now)) { host.ctx.notice(`"${d.it.title}" waits on nothing open, and nothing open waits on it.`); return false }
  const lines = document.createElementNS(SVG, 'svg')
  lines.setAttribute('class', 'opens-lines')
  lines.setAttribute('aria-hidden', 'true')
  const content = h('div', { class: 'opens-content' })
  const scroll = h('div', { class: 'opens-scroll' }, h('div', { class: 'opens-canvas' }, lines, content))
  const foot = h('footer', { class: 'opens-foot' })
  const root = h('section', { id: 'opens', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'opens-title', class: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'still' : '' },
    h('div', { class: 'opens-veil' }), h('div', { class: 'opens-sheet' }, scroll, foot))
  if (host.cover) { root.classList.add('cover'); root.style.top = `${host.stage.getBoundingClientRect().top}px`; document.body.append(root) }
  else host.stage.append(root)
  document.documentElement.classList.add('opens-open')
  const ro = new ResizeObserver(() => { if (open?.root === root) draw(open) })
  open = { host, pid: now.st.product.id, id: now.it.id, picked: null, done: now.it.status === 'open' ? null : done, asking: false, finished: now.it.status !== 'open', root, scroll, content, lines, foot, ro, back }
  fill(open, false)
  ro.observe(content)
  root.querySelector<HTMLElement>('#opens-title')?.focus({ preventScroll: true })
  host.changed()
  return true
}

/** The backlog changed (Mark done, its Undo, a groomer's change): the same item is read again where the composition is. */
export function refreshOpens() {
  if (!open) return
  const o = open
  const deps = o.host.ctx.backlog.deps
  const now = deps.find(o.pid, o.id)
  if (!now) { closeOpens(); return }
  const was = o.finished
  o.finished = now.it.status !== 'open'
  // Undone or reopened elsewhere: the Undo this composition offered is spent. Finished: nothing is left to ask.
  if (!o.finished) o.done = null
  else o.asking = false
  fill(o, !was && o.finished)
}

/** An open tick (the forecast) or a filled one (what is). */
function tick(filled: boolean): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg')
  s.setAttribute('viewBox', '0 0 20 20')
  s.setAttribute('class', `opens-tick${filled ? ' filled' : ''}`)
  const c = document.createElementNS(SVG, 'circle')
  c.setAttribute('cx', '10'); c.setAttribute('cy', '10'); c.setAttribute('r', '8.25')
  const p = document.createElementNS(SVG, 'path')
  p.setAttribute('d', 'M6 10.4l2.7 2.7L14.2 7.4')
  s.append(c, p)
  return s
}
function lock(): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg')
  s.setAttribute('viewBox', '0 0 20 20')
  s.setAttribute('class', 'opens-lock')
  const body = document.createElementNS(SVG, 'rect')
  body.setAttribute('x', '4.5'); body.setAttribute('y', '9'); body.setAttribute('width', '11'); body.setAttribute('height', '8'); body.setAttribute('rx', '1.6')
  const shackle = document.createElementNS(SVG, 'path')
  shackle.setAttribute('d', 'M7 9V6.6a3 3 0 0 1 6 0V9')
  s.append(shackle, body)
  return s
}

/**
 * An open commitment whose plan's window has closed says so where it stands ("Timing needs confirmation · plan ended 6
 * Dec"): the recommendation's first investigation names the expired focal plan and the expired downstream commitments
 * (Astra 6.3 review 5, flaw 5 and barrier 3). Null for a current plan, or no plan.
 */
function endedNote(d: Dep) {
  const hz = d.it.horizon, pl = d.it.status === 'open' && (hz === 'week' || hz === 'month') ? d.st.plans[hz] : null
  return pl && planEnded(pl, today()) ? h('span', { class: 'opens-ended', 'data-ended': pl.to }, `Timing needs confirmation · plan ended ${dayText(pl.to)}`) : null
}

/** The product's symbol and name: where the item lives, as the portfolio draws it. */
function team(ctx: Ctx, d: Dep) {
  const k = ctx.backlog.products.findIndex(p => p.id === d.st.product.id)
  const m = markOf(Math.max(0, k))
  return h('span', { class: 'opens-team' }, symbolEl(m.symbol, m.accent), h('span', { class: 'opens-team-name' }, d.st.product.name))
}

/** One item of the composition, as a button: its team, its name, its horizon and how it stands. */
function card(o: Open, x: Opens, s: Stop, picked: boolean) {
  const key = depKey(s.dep)
  // A card that still waits wears the lock, by name: saffron is for obstacles only (test/palette.test.ts).
  const look = s.fate === 'waiting' ? 'locked' : 'ready', state = s.tier < 0 ? `up ${look}` : look
  return h('button', { type: 'button', class: `opens-card ${state}${s.commitment ? ' commitment' : ''}${picked ? ' picked' : ''}${Math.abs(s.tier) > 1 ? ' far' : ''}`,
    'data-key': key, 'data-node': itemId(s.dep.it), 'data-fate': s.tier < 0 ? `up-${s.fate}` : s.fate, 'aria-pressed': String(picked),
    onclick: () => pick(o, picked ? null : key) },
    h('span', { class: 'opens-card-top' }, team(o.host.ctx, s.dep), h('span', { class: `opens-hz tone-${horizonTone(s.dep.it.horizon)}` }, horizonName(s.dep.it.horizon))),
    h('span', { class: 'opens-card-title' }, s.dep.it.title),
    endedNote(s.dep),
    h('span', { class: 'opens-fate' }, h('span', { class: 'opens-fate-mark', 'aria-hidden': 'true' }, s.fate === 'ready' ? tick(x.finished && s.tier > 0) : lock()), h('span', null, fateWords(x, s))))
}

/** Picks item card `node`'s card in the composition up, as a click on it does (Back putting an investigation back). */
export function opensPick(node: string) {
  const key = open?.content.querySelector<HTMLElement>(`.opens-card[data-node="${CSS.escape(node)}"]`)?.dataset.key
  if (open && key) pick(open, key)
}

/** Selects item `key` in the composition (null: the whole picture again); Details shows it beside, the map unmoved. */
function pick(o: Open, key: string | null) {
  o.picked = key
  fill(o, false)
  if (key) {
    const node = cardOf(key)
    o.host.ctx.select(node, false)
    o.root.querySelector<HTMLElement>('.opens-why h3')?.focus({ preventScroll: true })
    // The picked card stays in sight with what explains it: the foot beside a desktop's, its reason under it in a small window.
    o.content.querySelector<HTMLElement>('.opens-reason')?.scrollIntoView({ block: 'nearest' })
    o.content.querySelector<HTMLElement>('.opens-card.picked')?.scrollIntoView({ block: 'nearest' })
  } else o.host.ctx.select(focalCard(o), false)
}

/** Builds the composition from the live backlog: header, upstream, the focal item, downstream by tier, and the foot. */
function fill(o: Open, landing: boolean) {
  const { host } = o, ctx = host.ctx
  const deps = ctx.backlog.deps
  const focal = deps.find(o.pid, o.id)
  if (!focal) { closeOpens(); return }
  const x = opensOf(deps, focal)
  const all = [...x.before, ...x.after]
  if (o.picked && !all.some(s => depKey(s.dep) === o.picked)) o.picked = null
  const picked = all.find(s => depKey(s.dep) === o.picked) ?? null
  const tiers = new Map<number, Stop[]>()
  for (const s of all) tiers.set(s.tier, [...(tiers.get(s.tier) ?? []), s])
  const order = [...tiers.keys()].sort((a, b) => a - b)
  const row = (t: number) => {
    const ss = tiers.get(t)!
    const label = t === -1 ? (ss.length > 1 ? `It waits on these · all ${ss.length} required` : 'It waits on')
      : t < -1 ? 'Before them'
      : t === 1 ? labelOne(x, ss) : t === 2 ? 'Further on · still waiting' : null
    return h('div', { class: `opens-tier t${t < 0 ? 'u' : ''}${Math.abs(t)}`, 'data-tier': t, style: `--i: ${order.indexOf(t)}` },
      label ? h('div', { class: 'opens-tier-label' }, label) : null,
      h('div', { class: 'opens-row' }, ...ss.map(s => card(o, x, s, depKey(s.dep) === o.picked))))
  }
  const said = saidOf(focal.st.sources, focal.it.evidence).at(-1)
  const focalCard = h('div', { class: `opens-focal${x.finished ? ' finished' : ''}`, 'data-key': depKey(focal), 'data-node': itemId(focal.it), style: `--i: ${order.filter(t => t < 0).length}` },
    h('span', { class: 'opens-card-top' }, team(ctx, focal), h('span', { class: `opens-hz tone-${x.finished ? 'done' : horizonTone(focal.it.horizon)}` }, x.finished ? 'Done' : horizonName(focal.it.horizon))),
    h('span', { class: 'opens-focal-title' }, focal.it.title),
    x.finished ? null : endedNote(focal),
    h('span', { class: 'opens-fate' }, x.finished ? h('span', { class: 'opens-fate-mark', 'aria-hidden': 'true' }, tick(true)) : null,
      h('span', null, x.finished ? (x.overrode.length ? 'Recorded complete with open prerequisites' : 'Finished') : x.before.length ? `Waits on ${names(x.before.filter(s => s.tier === -1).map(s => named(o.pid, s.dep)))}` : 'Ready to start')),
    // The sentence that justified the work, one click from its meeting (the reader at its line).
    said ? saidStop(ctx, focal.st.product.id, said, { 'data-act': 'opens-evidence' }) : h('p', { class: 'muted' }, 'Nothing cites it yet.'), said ? readingNote(said) : null)
  const head = h('header', { class: 'opens-head' },
    h('div', { class: 'opens-kicker' }, x.finished ? 'What opened up' : 'What opens up?'),
    h('h2', { id: 'opens-title', tabindex: -1 }, x.finished ? `${focal.it.title} is done` : `If ${focal.it.title} is finished`),
    tally(x))
  // A reading again (a pick, Mark done, its Undo) does not rise in again: an 8 px rise under a picked card's scroll left
  // its top under the scroller's edge once it settled (200%, a card with a "Timing needs confirmation" line).
  if (o.content.childElementCount) o.root.classList.add('settled')
  o.content.replaceChildren(head,...order.filter(t => t < 0).map(row), focalCard, ...order.filter(t => t > 0).map(row))
  o.root.classList.toggle('finished', x.finished)
  o.root.classList.toggle('picking', !!picked)
  if (landing) { o.root.classList.remove('landing'); void o.root.offsetWidth; o.root.classList.add('landing') }
  o.root.dataset.node = itemId(focal.it)
  foot(o, x, focal, picked)
  draw(o)
  // The forecast just became real: attention goes to the work it released, which a small window reads below the item.
  if (landing) o.content.querySelector<HTMLElement>('.opens-tier[data-tier="1"]')?.scrollIntoView({ block: 'nearest' })
}

/**
 * The forecast's populations, each said for what it is (Astra 6.3 review 4, flaw 4): how many of the near-term
 * commitments downstream are ready at once, then the later roadmap items it also holds, as the brief counts them
 * ("3 of 4 near-term commitments ready at once · 4 later roadmap items also wait on it").
 */
function tally(x: Opens) {
  const when = x.finished ? 'ready now' : 'would become ready'
  const near = x.after.filter(s => s.commitment).length, nearReady = x.ready.filter(s => s.commitment).length
  const later = x.after.length - near, laterReady = x.ready.length - nearReady
  // Once it is done nothing waits on it: what waited is said as ready now or still waiting on other work (review 5,
  // flaw 4: "1 later roadmap item also waits on it, 1 ready now" said an item waited on recorded work).
  const laterWords = x.finished ? `${laterReady} of ${plural(later, 'later roadmap item')} ready now`
    : `${plural(later, 'later roadmap item')} also ${later === 1 ? 'waits' : 'wait'} on it${laterReady ? `, ${laterReady} would become ready` : ''}`
  return h('p', { class: 'opens-tally', 'data-act': 'opens-tally' },
    // No commitment to release is no release: said plainly, without the tick a release wears.
    near ? h('span', { class: 'opens-tally-ready' }, h('span', { 'aria-hidden': 'true' }, tick(x.finished)), ` ${nearReady} of ${plural(near, 'near-term commitment')} ${when}`)
      : h('span', { class: 'opens-tally-all' }, x.finished ? 'No near-term commitment waited on it' : 'No near-term commitment waits on it'),
    later ? h('span', { class: 'opens-tally-all' }, laterWords) : null)
}

/** The tier the focal item releases: how many are ready, and how many of them still wait on other work. */
function labelOne(x: Opens, ss: Stop[]): string {
  const r = ss.filter(s => s.fate === 'ready').length, w = ss.length - r
  const lead = r ? `${x.finished ? 'Ready now' : 'Would become ready'} · ${r}` : 'Waits on it'
  return w && r ? `${lead} · ${w} still waiting on more` : lead
}

/**
 * Where the window cannot hold the item and its release together (a phone, a short window at 200%): one column of
 * reading (opens.css). There the foot keeps only the actions, the reason for a selected card travels with the card, and
 * the verdict closes the page (Astra 6.3 review 4, flaw 9: a persistent footer repeated a long explanation of the
 * release in the room that could show the sentence behind it).
 */
const SMALL = '(max-width: 699px), (max-height: 599px)'

/**
 * The foot: the verdict and the actions, or for a selected item why it is ready or waits, with its link as recorded.
 * In a small window the why goes under the selected card and the verdict to the end of the page; the foot is actions.
 */
function foot(o: Open, x: Opens, focal: Dep, picked: Stop | null) {
  const ctx = o.host.ctx
  const small = matchMedia(SMALL).matches
  const exit = h('button', { type: 'button', class: 'quiet', 'data-act': 'opens-exit', onclick: () => closeOpens() }, 'Exit', h('kbd', null, 'Esc'))
  // The completion's Undo, filled like the notice's (Astra 6.3 review 6, flaw 2: a grey system button read as disabled),
  // and kept wherever the foot is, a released card picked or not.
  const undo = x.finished && o.done ? h('button', { type: 'button', class: 'primary', 'data-act': 'opens-undo', onclick: () => { const d = o.done!; o.done = null; void ctx.undoInPlace(d.pid, d.seq) } }, 'Undo') : null
  if (picked && small) {
    const why = reason(o, x, focal, picked)
    const at = o.content.querySelector<HTMLElement>('.opens-card.picked'), row = at?.closest<HTMLElement>('.opens-row')
    // Under the card itself where the cards stand in one column (a phone), else under the row that holds it.
    if (at && row) (getComputedStyle(row).flexDirection === 'column' ? at : row).after(why)
  } else if (picked) {
    o.foot.replaceChildren(...reason(o, x, focal, picked).children)
    // The way out stays where it was, a card picked or not (Astra 6.3 review 4, acceptance test 7).
    o.foot.querySelector('.opens-actions')!.append(...(undo ? [undo] : []), exit)
    return
  }
  // Mark done as the completion policy allows (core/finish.ts): the forecast becomes what is, in place, with Undo.
  // An item that still waits on open work offers only Mark done anyway, which names what it goes past first.
  const done = (c: Change | null) => { if (c && open === o) { o.done = { pid: focal.st.product.id, seq: c.seq }; refreshOpens() } }
  const f = finishing(ctx.backlog.deps, focal)
  o.root.classList.toggle('asking', o.asking && f.kind === 'held')
  // Mark done anyway… asked: one bounded reading column in the verdict's place, its two choices and the way out.
  if (o.asking && f.kind === 'held') {
    const q = overrideAsk(focal, f, a => `opens-${a}`, () => sendFinish(ctx, focal, f, true, done), () => opensCancelAsk(), exit)
    o.foot.replaceChildren(h('div', { class: 'opens-ask' }, q))
    q.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    return
  }
  const finish = x.finished ? null : finishControl(ctx, ctx.backlog.deps, focal, done, 'opens', () => { o.asking = true; fill(o, false) })
  const verdict = h('p', { class: 'opens-verdict', 'data-act': 'opens-verdict', role: 'status' }, opensWords(x))
  if (small) o.content.append(verdict)
  o.foot.replaceChildren(
    small ? '' : verdict,
    h('div', { class: 'opens-actions' },
      finish,
      undo,
      exit))
}


/** Why selected item `picked` is ready or waits, with its link as the log recorded it, and where to go from it. */
function reason(o: Open, x: Opens, focal: Dep, picked: Stop): HTMLElement {
  const ctx = o.host.ctx, d = picked.dep
  // The link the selected item waits on through, as the log recorded it: the change that made it wait, and why.
  const names = (w: Dep, b: Dep) => ctx.backlog.deps.standing(w.st.product.id, w.it.id).named.some(n => depKey(n) === depKey(b))
  const via = picked.tier > 0 ? [focal, ...x.after.map(s => s.dep)].find(b => names(d, b))
    : [...x.before.map(s => s.dep), focal].find(w => names(w, d))
  const rec = via ? (picked.tier > 0 ? linkRecord(d.st, d.it.id, refTo(d.st.product.id, { productId: via.st.product.id, id: via.it.id }))
    : linkRecord(via.st, via.it.id, refTo(via.st.product.id, { productId: d.st.product.id, id: d.it.id }))) : null
  return h('div', { class: 'opens-reason' },
    h('div', { class: 'opens-why', 'data-act': 'opens-why' },
      h('div', { class: 'opens-why-top' },
        h('h3', { tabindex: -1 }, d.it.title),
        h('span', { class: 'muted' }, `${d.st.product.name} · ${horizonName(d.it.horizon)}`)),
      h('p', { class: 'opens-why-words' }, whyWords(x, picked)),
      rec ? h('p', { class: 'opens-record' }, h('span', { class: 'step-label' }, rec.actor === 'groomer' ? 'Linked by the groomer' : 'Linked by you'), ` ${dayMonth(rec.at)} · “${rec.reason}”`) : null),
    h('div', { class: 'opens-actions' },
      h('button', { type: 'button', class: 'quiet', 'data-act': 'opens-back', onclick: () => pick(o, null) }, 'The whole picture'),
      h('button', { type: 'button', class: 'quiet', 'data-act': 'opens-refocus', onclick: () => openOpens(o.host, d, null) }, 'What opens up from here'),
      h('button', { type: 'button', class: 'primary', 'data-act': 'opens-show', onclick: () => ctx.step(itemId(d.it)) }, 'Show on map')))
}

/** Escape or Keep waiting while Mark done anyway… asks: the verdict again, nothing sent; false when nothing was asked. */
export function opensCancelAsk(): boolean {
  if (!open?.asking) return false
  const o = open
  o.asking = false
  fill(o, false)
  o.foot.querySelector<HTMLElement>('[data-act="opens-done-anyway"]')?.focus({ preventScroll: true })
  return true
}

/** The thin routes between the cards, drawn from where the layout put them; none where cards stand in one column. */
function draw(o: Open) {
  const box = (o.lines.parentElement ?? o.content).getBoundingClientRect()
  o.lines.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
  o.lines.style.width = `${box.width}px`
  o.lines.style.height = `${box.height}px`
  const at = new Map<string, DOMRect>()
  for (const el of o.content.querySelectorAll<HTMLElement>('[data-key]')) at.set(el.dataset.key!, el.getBoundingClientRect())
  const deps = o.host.ctx.backlog.deps
  const focal = deps.find(o.pid, o.id)
  if (!focal) return
  const x = opensOf(deps, focal)
  const fate = new Map([...x.before, ...x.after].map(s => [depKey(s.dep), s]))
  // The path to the selected item: what it waits on inside the composition, back to the focal item.
  const lit = new Set<string>()
  if (o.picked) {
    const up = (k: string) => { lit.add(k); for (const [b, w] of x.links) if (depKey(w) === k && !lit.has(depKey(b))) up(depKey(b)) }
    const down = (k: string) => { lit.add(k); for (const [b, w] of x.links) if (depKey(b) === k && !lit.has(depKey(w))) down(depKey(w)) }
    up(o.picked)
    if (fate.get(o.picked)!.tier < 0) down(o.picked)
  }
  for (const el of o.content.querySelectorAll<HTMLElement>('[data-key]')) el.classList.toggle('on-path', lit.has(el.dataset.key!))
  const paths: SVGPathElement[] = []
  for (const [b, w] of x.links) {
    const p = at.get(depKey(b)), q = at.get(depKey(w))
    if (!p || !q || q.top - p.bottom < 8) continue
    const x1 = p.left + p.width / 2 - box.left, y1 = p.bottom - box.top, x2 = q.left + q.width / 2 - box.left, y2 = q.top - box.top
    const my = (y1 + y2) / 2
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', `M${x1.toFixed(1)},${y1.toFixed(1)} C${x1.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${(y2 - 3).toFixed(1)}`)
    const s = fate.get(depKey(w))
    const kind = s && s.tier > 0 && s.fate === 'ready' ? 'ready' : 'waiting'
    path.setAttribute('class', `opens-route ${kind}${o.picked ? (lit.has(depKey(b)) && lit.has(depKey(w)) ? ' lit' : ' faint') : ''}`)
    paths.push(path)
  }
  o.lines.replaceChildren(...paths)
}
