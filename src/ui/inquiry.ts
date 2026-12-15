// An investigation, as history keeps it (Astra 6.3 review 3, rank 1, flaws 2 and 3, barriers 1 and 10). The view is a
// history entry's own; this is the rest of what was being looked at when an investigation step left it: the route up
// (What opens up? and the card picked in it, or Follow blockers and the stop chosen on it, with the place it was opened
// over), the reader's line, the pane in front, a phone sheet's height, the item's page open over the map, the groups of
// Recent changes listed, and where the person was reading on whichever surface was in front: Details, a phone's Plan or
// the item's page (its reading anchor, ui/anchor.ts; Astra 6.3 review 4, acceptance test 1; review 5, barriers 2 and 4). A step (a link's chip, a citation's Open on map, a route's destination, a search pick) takes it
// before putting the route and the reader away; Back puts it back, and Back is named for it while it is the way back
// ("Back to Design slotting preview"). Arriving at an entry by Back or Forward shows that entry's investigation and no
// other: a route or reader left up belongs to the entry left.
import type { Inquiry } from '../zoom/places.ts'
import type { View } from '../zoom/logic.ts'
import type { Lit } from './dom.ts'
import type { Reading } from './anchor.ts'
import { opensOn } from './opens.ts'
import { followOn } from './follow.ts'
import { endScene, sceneNow } from './stage.ts'
import { pane, setPane, type Pane, type Snap } from './layout.ts'
import { POPULATION_TITLE } from './population.ts'
import type { Aggregate } from '../brief.ts'

/** Where a route scene was entered from: the view, the phone sheet's height and the pane its Exit returns to. */
export interface SceneFrom { view: View; sheet: Snap | null; pane: Pane }

export interface InquiryHost {
  /** The reader's line as the address says it (#cite=…), null with the reader shut. */
  cite(): string | null
  /** The citation the reader was opened from (its #cite=…), null with the reader shut. */
  opened(): string | null
  /** Opens the reader at the line a #cite=… names, from the citation `opened` names where that is another line. */
  readAt(cite: string, opened?: string): void
  closeReader(): void
  /** The title of card `node`, null where it is not on the map. */
  title(node: string | null): string | null
  /** The selection, else the place: the card an investigation without a route is on (null the portfolio). */
  focus(): string | null
  /** Where the route up was entered from, as the stage noted it; set to put a route back over the place it was opened on. */
  sceneFrom: SceneFrom | null
  opens(node: string): void
  follow(node: string): void
  /** Which population of the brief is open at the portfolio (the inspector, or Details' aggregate row), null for none. */
  population(): Aggregate | null
  setPopulation(kind: Aggregate | null): void
  /** The footprint pinned on the map, null where none is. */
  pinned(): Lit | null
  /** Pins footprint `lit` on the map; null puts away one pinned (it belongs to the entry left). */
  pin(lit: Lit | null): void
  /** Chooses card `node` on the route up (a stop of Follow blockers, a card of What opens up?). */
  pick(node: string): void
  /** The height a phone's sheet is open to; null where it is folded or there is no sheet. */
  sheet(): 'half' | 'full' | null
  /** Opens a phone's sheet to a height, or folds it (null). */
  setSheet(snap: 'half' | 'full' | null): void
  /** Where the surface in front (the item's page, a phone's Plan, Details in sight) is being read; null where none scrolls. */
  anchor(): Reading | null
  /** Puts the surface reading `a` names back where it was read. */
  anchorTo(a: Reading): void
  /** The item card whose page is open over the map, null where none is. */
  page(): string | null
  openPage(node: string): void
  closePage(): void
  /** The products whose groomer changes Recent changes lists. */
  groups(): string[]
  /** Lists the changes of products `ids` and no others; false where those were listed already. */
  setGroups(ids: string[]): boolean
}

/**
 * Back, named for the investigation it returns to while it is a step's way back: "Back to Design slotting preview" in a
 * toolbar, the name alone under the chevron of a phone's bottom bar (style.css). Plain Back otherwise.
 */
export function backNamed(b: HTMLElement, name: string | null) {
  if ((b.dataset.to ?? null) === name) return
  if (name) {
    b.dataset.to = name
    const word = document.createElement('span'), to = document.createElement('span')
    word.className = 'back-word'; word.textContent = 'Back to '
    to.className = 'back-name'; to.textContent = name
    b.replaceChildren(word, to)
    b.title = `Back to ${name} (Backspace or Alt+Left)`
    b.setAttribute('aria-label', `Back to ${name}`)
  } else {
    delete b.dataset.to
    b.textContent = 'Back'
    b.title = 'Back (Backspace or Alt+Left)'
    b.removeAttribute('aria-label')
  }
}

/** What is being investigated now. */
export function inquiryNow(host: InquiryHost): Inquiry {
  const o = opensOn(), f = followOn(), cite = host.cite() ?? undefined
  const r = o ?? f, title = r ? host.title(r.node) : null
  const from = host.sceneFrom
  // The card chosen on the route: picked in the forecast, or the stop of Follow blockers selected (its start is none).
  const chosen = o ? o.picked : f && host.focus() !== f.node ? host.focus() : null
  const route = r && from ? { kind: o ? 'opens' as const : 'follow' as const, node: r.node, picked: chosen, from } : undefined
  // The portfolio with nothing up is no investigation to name: Back is plain Back there.
  // A population of the brief read at the portfolio is an investigation of its own: Back to Blocked commitments, Back to Ended plans.
  const population = !r && host.focus() == null ? host.population() : null
  const name = r && title ? (o ? `${title} preview` : `${title} blockers`) : population ? POPULATION_TITLE[population] : host.title(host.focus()) ?? ''
  const inq: Inquiry = { name, pane: pane() }
  if (population) inq.population = population
  const groups = population === 'changes' ? host.groups() : []
  if (groups.length) inq.groups = groups
  if (route) inq.route = route
  if (cite) inq.cite = cite
  const opened = cite ? host.opened() : null
  if (opened && opened !== cite) inq.opened = opened
  const lit = host.pinned()
  if (lit) inq.lit = lit
  const page = host.page()
  if (page) inq.page = page
  // What is being read beside a place: the sheet's height and Details' anchor. A route takes the map: it has neither.
  if (!route) {
    const sheet = host.sheet(), anchor = host.anchor()
    if (sheet) inq.sheet = sheet
    if (anchor) inq.anchor = anchor
  }
  return inq
}

/** Before a step: the route and the reader go, the view left to the step. */
export function putAway(host: InquiryHost) {
  if (sceneNow() === 'route') endScene(true)
  if (host.cite() != null) host.closeReader()
  if (host.population()) host.setPopulation(null)
  if (host.page()) host.closePage()
}

/** Arrived at an entry by Back or Forward: its investigation (`inq`) is put back, and only it. */
export function putBack(host: InquiryHost, inq: Inquiry | null) {
  const r = inq?.route, up = opensOn() ?? followOn()
  const same = !!r && !!up && up.node === r.node && (r.kind === 'opens') === !!opensOn()
  if (sceneNow() === 'route' && !same) endScene(true)
  if (host.cite() != null && host.cite() !== inq?.cite) host.closeReader()
  const regrouped = host.setGroups(inq?.groups ?? [])
  if (host.population() !== (inq?.population ?? null) || (regrouped && inq?.population === 'changes')) host.setPopulation(inq?.population ?? null)
  if (!inq) return
  if (inq.lit || host.pinned()) host.pin(inq.lit ?? null)
  if (r) {
    if (!same) { if (r.kind === 'opens') host.opens(r.node); else host.follow(r.node) }
    // Its Exit returns to the place it was opened over, not to where Back put the view.
    host.sceneFrom = r.from as SceneFrom
    if (r.picked) host.pick(r.picked)
  } else {
    if (inq.pane !== pane()) setPane(inq.pane as Pane)
    if ((inq.sheet ?? null) !== host.sheet()) host.setSheet(inq.sheet ?? null)
    // The item's page over the place, once the pane and the sheet under it are back.
    if ((inq.page ?? null) !== host.page()) { if (inq.page) host.openPage(inq.page); else host.closePage() }
  }
  if (inq.cite && inq.cite !== host.cite()) host.readAt(inq.cite, inq.opened)
  // Last, once the population, the pane, the sheet and the page are up: the surface in front where it was being read.
  if (inq.anchor) host.anchorTo(inq.anchor)
}
