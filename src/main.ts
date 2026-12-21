import { Application } from 'pixi.js'
import type { Change, Evidence, ProductId, ProductState, Source } from './core/types.ts'
import { api, ApiError } from './api.ts'
import { buildBacklog, type DeskArea, horizonNodeId, itemId, itemOf, productNodeId, type Backlog, type NodeData } from './model.ts'
import { today } from './core/horizon.ts'
import { COLORS, Renderer } from './render.ts'
import { see } from './palette.ts'
import { fontsReady } from './fonts.ts'
import { Camera, TOUCH, touchRest, wholeCardPan, type Page, type PageKind } from './zoom/camera.ts'
import { CARD_NAME_PX, CARD_NAME_UNITS, CARD_W, COLUMN_NAME_PX, COLUMN_NAME_UNITS, GUTTER, headerShare, layoutJobs, openScale, placeWorld, portfolioGrid, PRODUCT_FILL, readShape, type LocalLayout, type PortfolioGrid, type ReadShape, type World } from './zoom/layout.ts'
import { DESK_WIDE_W } from './zoom/timeline.ts'
import { runLayout } from './zoom/layoutPool.ts'
import { nextSlot } from './core/portfolio.ts'
import { Minimap, minimapDrop, minimapPlace } from './zoom/minimap.ts'
import { anchorOnMap, arrowedPlace, heldOver, arrowTarget, clickedPlace, inGutter, landmarkPan, coverPan, coverShare, fillPan, ceilingCard, ceilingPx, CHIP_ROOM, clearAreas, COLUMN_READ_PX, diveView, fitZoom, holdScroll, INNER_PX, INSIDE_PX, keepOver, LEAF_OPEN_PX, leafWidth, NOTCH, leftAligned, neighbour, pannedPlace, portfolioZoom, PRODUCT_INNER_PX, READ_PX, readingOrder, restRung, revealView, same, selectionStays, shortColumnZoom, spanZoom, underBand, wheeledIn, wheelFactor, type Dir, type Rect, type Rung, type Slot, type Stage, type View } from './zoom/logic.ts'
import { Places, placeWords, PORTFOLIO } from './zoom/places.ts'
import { browserVisit, HostedVisit, queryOf, type Visit } from './zoom/visit.ts'
import { meetHost, type Act, type Host } from './embed.ts'
import { cardsTouched, renderLog, rowOf, type LogEntry } from './ui/changes.ts'
import { LiveMarks, quietCards } from './ui/livemark.ts'
import { PassWatch, type Run } from './ui/passlive.ts'
import { passOf, passReading, replayOf, rewindReplay } from './ui/passes.ts'
import { ReplayDeck, rewindControl } from './ui/replay.ts'
import { keyUndoTarget, undoRoot } from './core/undo.ts'
import { cardWords, focusFirstQuote, focusInPanel, focusLink, litLinkOn, renderDetails } from './ui/details.ts'
import { addMaterialDialog, moveProductDialog, newProductDialog } from './ui/dialogs.ts'
import { h, type Ctx, type Lit } from './ui/dom.ts'
import { readerRefs, renderReader } from './ui/reader.ts'
import { citations, citeHash, readCite, saidOf } from './trail.ts'
import { saidStop } from './ui/trail.ts'
import { inHistory, leaveScene, enterScene, onScene, sceneNow, speak, stageHost, voice } from './ui/stage.ts'
import { footprintLit, lineLit, litNow, setLitState } from './ui/footprint.ts'
import { SearchBox, type SearchHost } from './ui/search.ts'
import { dockOverMap, fitCrumbs, focusGrip, onPane, openSheet, pane, paneOverMap, PHONE, ZOOMED, placeZoom, setPane, sheetOpensTo, sheetState, showPeers, snapSheet, type Pane, type Snap } from './ui/layout.ts'
import { planReadAt, planReading, renderPlan, wirePlan } from './ui/plan.ts'
import { Teacher } from './ui/teach.ts'
import { movePath, moveKind, type ViewW } from './zoom/motion.ts'
import { cueJump } from './ui/jump.ts'
import { CompareView } from './ui/compare.ts'
import { bySlot } from './core/portfolio.ts'
import { FirstRunPanel, firstRunOf } from './ui/firstrun.ts'
import { StoryView } from './ui/story.ts'
import { ItemPage } from './ui/itempage.ts'
import { portfolioAtlas } from './zoom/atlas.ts'
import { isSample, sampleShown, sampleSource, sampleState, showSample, SAMPLE_ID } from './sample.ts'
import { closeFollow, fitView, followOn, openFollow, refreshFollow } from './ui/follow.ts'
import { closeOpens, openOpens, opensCancelAsk, opensOn, opensPick, refreshOpens } from './ui/opens.ts'
import { anchorOf, scrollToAnchor } from './ui/anchor.ts'
import { backNamed, inquiryNow, putAway, putBack, type InquiryHost } from './ui/inquiry.ts'
import { CrossLayer } from './ui/crossmarks.ts'
import { UnlockMoment } from './ui/unlock.ts'
import { inspectorFor, inspectorMovedAt, inspectorShown, toggleInspector } from './ui/inspector.ts'
import { changesOpen, populationShown, setChangesOpen, setPopulation } from './ui/population.ts'
import { rowOpenNow, setRowOpen } from './ui/brief.ts'
import type { Aggregate } from './brief.ts'
import { DESK } from './ui/desk.ts'
import { BriefBand } from './ui/briefband.ts'
import { fitWords, MoreBelow, type Below } from './ui/overview.ts'
import { frontPane, keepFront } from './ui/front.ts'
import { Deps, unlocks } from './core/deps.ts'
import { dropNote, hushLive, liveNotice, liveUndone, liveWords, noteRelease, noteUndid, reviseRelease, say, undoNotice } from './ui/undonote.ts'

/** The product whose finished card node `id` names (`i:<product>:<id>`, or an epic's copy), or null for any other card. */
function doneOwner(states: Map<ProductId, ProductState>, id: string): ProductId | null {
  const at = itemOf(id)
  return at && states.get(at.productId)?.items.some(x => x.id === at.id && x.status === 'done') ? at.productId : null
}

/** Cards whose content differs from before, or that are new: a live change lights them up. */
function changedCards(before: NodeData[], after: NodeData[]): string[] {
  const was = new Map(before.map(d => [d.id, JSON.stringify(d)]))
  return after.filter(d => d.id && was.get(d.id) !== JSON.stringify(d)).map(d => d.id)
}

/** How long a live change's log row stays lit, in ms. */
const ROW_GLOW_MS = 3000

/** Where a change was made: the place the view was in (by id; null the portfolio) and the selection then. */
type Made = { here: string | null; selected: string | null }
const MADE_KEY = 'zb.made', MADE_KEPT = 200
/** The places your changes were made from, as this browser kept them; none where storage is off. */
function readMade(): [string, Made][] {
  try { return Object.entries(JSON.parse(localStorage.getItem(MADE_KEY) ?? '{}') as Record<string, Made>) } catch { return [] }
}
function writeMade(m: Map<string, Made>) {
  try { localStorage.setItem(MADE_KEY, JSON.stringify(Object.fromEntries([...m].slice(-MADE_KEPT)))) } catch { /* kept for this visit only */ }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

/** A laid-out backlog: the model's tree with its cards placed. */
type Build = { backlog: Backlog; world: World }
type Builds = { flat: Build; inside: Build | null; read: Build | null; open: Build | null }
/** A view as its centre in world units and its zoom. */
type View3 = [number, number, number]

/**
 * Where the view last came to rest, by a go-to or by a move, or is on its way to: its place's card by id ('' the
 * portfolio), never by its index in a layout, so a live change laid out on the way, at a rest or mid-ease finds the same
 * card on the new layout (390: a groomer's move 45 ms into a search's flight to "Prefix matching" landed on "Highlight
 * the hit", whose index it then had). `frame` works its view out on the layout shown, its cards named by id too; the
 * room the notices take is added over it (viewOf), so the frame is the place's own picture with no notice showing.
 */
interface Aim {
  readonly id: string
  frame: () => View3
  /** The card an Undo notice over the map's foot keeps clear (overNote), by id, or null. */
  over: string | null
  /** The flight there (to know it is still this one), or null. */
  flight: object | null
  /** Where it lands, or rests. */
  end: View3
  /** A link opened it on load and the view has not moved since. */
  address: boolean
  /** A move rested there (a drag, a swipe or a held scroll, its place read off the stage) rather than a go-to. */
  rest: boolean
}
/** Where a finger came down on a phone's pages (pageStart): the pages, the one the view was on, the place and the view's centre (world). */
type PageStart = { pages: Page[]; from: Page; place: number; x: number; y: number }
/** The deepest a column's band lands, CSS px, on a short map that is no phone (landing). */
const COLUMN_BAND_MAX_PX = 120
/** The portfolio of products read by width (one map's products as a column of tall cards, each spanning the width). */
const READ_GRID: PortfolioGrid = { cols: 1, gap: GUTTER / 2, byWidth: true }

class App implements Ctx {
  /** The backlog the map shows: the model laid out as the portfolio or as products read by width (useBuild). */
  backlog: Backlog = buildBacklog([], new Map(), today(), null, null, 'folded', false, new Set())
  /** The latest model, its products as landscape cards: what the next layout lays out (relayout). */
  private model: Backlog = this.backlog
  /**
   * The model's layouts: the portfolio's, its products landscape cards; and, on a map that reads products by width
   * (layout.ts readShape: a phone, 200%), each product as tall as its columns stacked to be read across the map. The
   * view is in the second inside a product and in the first at the portfolio, so a phone's portfolio keeps its dozen
   * compact cards and the product gone into unfolds to the map's shape (useBuild). Read by width twice: `read` with its
   * epics folded to row cards (name, bar, count) for a product's and a column's landings, `open` with each epic as tall
   * as its items for an epic's landing and the cards in it (ensureFor), so neither landing draws an empty epic.
   */
  private builds: Builds | null = null
  world!: World
  readonly cam = new Camera()
  renderer!: Renderer
  private app!: Application
  private minimap!: Minimap
  private places!: Places
  /** The page the map is a part of (embed.ts), or null; and where its history is kept: that page's address, or the browser's. */
  private host: Host | null = null
  private visit: Visit = browserVisit
  private search!: SearchBox
  private dirty = true
  private lastSeq = new Map<ProductId, number>()
  private sources = new Map<string, Source>()
  private herePath = ''
  private building: Promise<void> | null = null
  private rebuildAgain = false
  private noticeTimer = 0
  /** The view was at rest on the last frame, and the address and history were brought up to it. */
  private placed = false
  /** Cards the changes just fetched touched, to light when their layout is swapped in. */
  private pendingFlash: string[] = []
  /** Log rows of live changes ("product/seq") and when they arrived: each lights up for a moment. */
  private freshRows = new Map<string, number>()
  /** Live changes shown by what they changed (ui/livemark.ts), passes watched arriving (ui/passlive.ts), and the replay. */
  private marks!: LiveMarks
  private cross?: CrossLayer
  private unlocker!: UnlockMoment
  private passWatch!: PassWatch
  private deck!: ReplayDeck
  /** A product shown as the log stood at a replay's step, in place of its live state; and its model, built once per step. */
  private replayed: { pid: ProductId; st: ProductState; bl?: Backlog; of?: Backlog } | null = null
  /** Cards a live change only renamed: their words are marked (livemark), and they do not glow whole. */
  private quiet = new Set<string>()
  /** The products whose Done is unfolded on the map: a history layer, folded to its one line until asked for (model.ts). */
  private history = new Set<ProductId>()
  /** A new product's first-run panel (ui/firstrun.ts), and the story of what its material became (ui/story.ts). */
  private firstRun!: FirstRunPanel
  private story!: StoryView
  private itemPage!: ItemPage
  /** The desktop portfolio's head: the weekly brief over the map (ui/briefband.ts). */
  private briefBand!: BriefBand
  private below!: MoreBelow
  /** The map's gestures, taught when each becomes useful, each once (ui/teach.ts). */
  private teach!: Teacher
  /** Two roadmaps under one calendar, over the map (ui/compare.ts). */
  private comparing!: CompareView
  private moved = 0
  /** Each layout's cards that hold no cards, as world rects: the bounds a pan keeps in view (camera.ts past). */
  private boundsOf = new WeakMap<World, Rect[]>()

  readonly stageEl = $('stage')
  readonly details = $('details')
  readonly log = $('log')
  readonly reader = $('reader')
  readonly dock = $('dock')
  readonly canvas = $<HTMLCanvasElement>('canvas')
  /** Says where the map is and what is selected, for a screen reader; hidden from sight by its own style. */
  readonly status = h('p', { id: 'map-status', 'aria-live': 'polite', style: 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap' })
  private said = ''

  async start() {
    const canvas = $<HTMLCanvasElement>('canvas')
    this.host = await meetHost()
    if (this.host) this.joinPage(this.host)
    this.app = new Application()
    await this.app.init({ canvas, width: this.stageEl.clientWidth, height: this.stageEl.clientHeight, antialias: true, resolution: devicePixelRatio, autoDensity: true, backgroundColor: COLORS.stage })
    this.app.ticker.stop()
    // The map bakes its faces into bitmap fonts and measures every word with them: only once they have loaded.
    await fontsReady()
    this.renderer = new Renderer(this.app, this.cam)
    this.renderer.placeOf = () => this.where().at(-1)!
    this.marks = new LiveMarks(this.stageEl, () => this.renderer, () => this.backlog.tree)
    // Links across products named on their cards (ui/crossmarks.ts), and the disappearing lock (ui/unlock.ts).
    const asItself = (node: string): Rect | null => {
      const r = this.renderer, t = this.backlog.tree, k = t.byId.get(node)
      return k != null && k > 0 && r.inner(t.parent[k]) > 0.5 ? r.screenRect(k) : null
    }
    this.cross = new CrossLayer({ stage: this.stageEl, states: () => this.backlog.states.values(), rect: asItself, go: node => this.step(node) })
    this.unlocker = new UnlockMoment({ stage: this.stageEl, rect: node => this.drawnAt(node), icon: node => this.renderer.iconRect(node), go: node => this.showCard(node) })
    this.passWatch = new PassWatch(this.stageEl, pid => this.model.products.find(p => p.id === pid)?.name ?? pid, (pid, seqs) => this.replay(pid, seqs), r => this.passEnded(r))
    voice('notice', () => hushLive())
    this.deck = new ReplayDeck({
      stage: this.stageEl,
      live: pid => this.model.states.get(pid),
      states: () => this.model.states.values(),
      graph: () => this.model.deps,
      show: (pid, st, changes, was) => this.showFold(pid, st, changes, was),
      place: async (pid, always) => {
        // History names one product: the one replayed is the place, landed as going into it lands (its read layout first,
        // whole in the room the bar and the deck leave: overlays holds the scene's parts), no step in Back.
        const id = productNodeId(pid)
        if (this.backlog.tree.byId.has(id) && (always || this.productHere() !== pid)) {
          this.ensureFor(this.backlog.tree.byId.get(id)!)
          const i = this.backlog.tree.byId.get(id)
          if (i != null) { const { node } = this.landing(i); this.aimAt(node, this.landed(node)) }
        }
        for (let n = 0; this.cam.flying && n < 120; n++) await new Promise(r => requestAnimationFrame(r))
      },
      rectOf: node => this.marks.rectOf(node),
      // The step's card drawn as the selection (the rest of the replayed product recedes round it), never a step in Back.
      focus: node => {
        const i = (node != null ? this.backlog.tree.byId.get(node) : undefined) ?? -1
        this.renderer.selected = i; this.dirty = true
        // A card drawn only as part of its epic: the epic is landed on open, so the change reads on the card itself, among
        // its neighbours, not on the epic, quarter or product that holds it (flaw 12).
        const p = i > 0 ? this.backlog.tree.parent[i] : -1
        if (p > 0 && this.renderer.rep(i) !== i) { const { node: n } = this.landing(p); this.aimAt(n, this.landed(n)) }
      },
      reveal: (r, [x, y, w, h]) => {
        // The least pan, at this zoom, that brings the step's card whole into the map's room.
        const [dx, dy] = coverPan([r[0] - x, r[1] - y, r[2], r[3]], w, h), [cx, cy] = this.cam.toWorld(this.cam.w / 2, this.cam.h / 2), z = this.cam.z
        if (Math.abs(dx) + Math.abs(dy) >= 1) this.flyToView([cx - dx / z, cy - dy / z, z])
      },
      quote: (pid, ev) => { const st = this.model.states.get(pid), said = st ? saidOf(st.sources, ev).at(-1) : undefined; return said ? saidStop(this, pid, said, { 'data-act': 'replay-evidence' }) : null },
      undo: (pid, seq) => this.undo(pid, seq),
      today: () => today(),
    })
    this.cam.resize(this.stageEl.clientWidth, this.stageEl.clientHeight)
    this.cam.maxFlightMs = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700
    this.renderer.still = this.cam.maxFlightMs <= 0
    // A selection on the portfolio says the portfolio is the place: `?at=p:harbor` alone would open Harbor itself.
    this.places = new Places(this.visit, v => ({ at: v.selected, in: v.here ?? (v.selected ? PORTFOLIO : null) }), () => this.cam.w, here => {
      const i = here ? this.backlog.tree.byId.get(here) : 0
      return i == null ? here! : this.chain(i).slice(1).map(c => this.backlog.data[c].id).join('/')
    })
    // Another entry: its view, then its investigation and only it (ui/inquiry.ts); a step up's return keeps what is up.
    this.places.onGo = (v, inquiry) => {
      this.goView(v)
      // Putting a route back opens it without a new entry: the entry arrived at is its own.
      const keepPane = this.leftRouteIn; this.leftRouteIn = null
      if (inquiry !== undefined) { this.restoring = true; try { putBack(this.inq, inquiry && keepPane ? { ...inquiry, pane: keepPane } : inquiry) } finally { this.restoring = false } }
    }
    this.places.inquire = () => inquiryNow(this.inq)
    // One stage (ui/stage.ts): a route or history takes the map; the sheet or pane over it gives way and comes back after,
    // and leaving returns to the view it was entered from.
    stageHost({
      entering: scene => {
        // A route opened by hand is an investigation of its own: an entry, as a step from what was up (Astra 6.3 review 3,
        // barrier 1: Back from inside it returns to where it was opened; Forward opens it again).
        if (scene === 'route' && !this.restoring) { const o = inquiryNow(this.inq); delete o.route; this.places.opened(o, this.view()) }
        const s = sheetState()
        this.sceneFrom = { view: this.view(), sheet: matchMedia(PHONE).matches && s.open ? s.snap : null, pane: pane() }
        if (this.sceneFrom.sheet) snapSheet('peek')
        if (pane() !== 'map') setPane('map')
      },
      left: (_s, keep) => {
        const f = this.sceneFrom
        this.sceneFrom = null
        if (!f) return
        if (f.sheet) snapSheet(f.sheet)
        if (f.pane !== 'map' && f.pane !== pane()) setPane(f.pane)
        // Its own Exit on the entry its opening added is Back: Forward opens it again.
        // Leaving a route peels only the route: a pane opened over it stays (Escape goes one layer at a time).
        if (!keep) { this.leftRouteIn = pane(); if (!this.places.leaveRoute()) { this.leftRouteIn = null; this.goView(f.view) } }
      },
    })
    this.itemPage = new ItemPage(this, this.stageEl.parentElement!)
    onScene(s => {
      // A scene takes the map: the item's page goes first.
      if (s !== 'map') this.itemPage.close(false)
      // History is read only: the crumbs, the toolbar, the panels, Plan and the bottom bar are out of reach, so no live edit
      // (or a go-to into the live plan) can be made from it; its own bar holds Return to live.
      const history = s === 'review'
      for (const el of [$('crumbs'), document.querySelector<HTMLElement>('#bar .tools'), this.dock, $('modebar'), $('plan')]) el?.toggleAttribute('inert', history)
      if (!history) this.passWatch.resume()
      this.refreshBar()
      this.dirty = true
    })
    this.firstRun = new FirstRunPanel(this.stageEl, {
      add: async (pid, s) => {
        const c = 'file' in s ? await api.uploadSource(pid, s.file, { kind: s.kind, title: s.title, occurredOn: s.occurredOn }) : await api.addSource(pid, s)
        await this.refreshProduct(pid, c.seq)
      },
      openSource: (pid, sid) => void this.openSource(pid, sid),
      sample: () => void this.sample(true),
    })
    const link = placeWords(this.visit.search)
    this.teach = new Teacher($('welcome'), !!(link.at || link.in))
    this.comparing = new CompareView(this.stageEl, {
      states: () => this.model.states,
      graph: () => this.model.deps,
      products: () => bySlot(this.model.products).map(p => ({ id: p.id, name: p.name })),
      go: node => this.fly(node),
    })
    this.story = new StoryView({
      stage: this.stageEl,
      read: (pid, ev, el) => void this.openReader(pid, ev, el),
      source: (pid, sid) => void this.openSource(pid, sid),
      go: node => this.fly(node),
      explore: (pid, sids) => {
        const st = this.model.states.get(pid)
        this.fly(productNodeId(pid))
        if (st && sids[0]) this.light(footprintLit(st, sids[0], true))
      },
      review: (pid, sids) => {
        const seqs = this.model.states.get(pid) ? passReading(this.model.states.get(pid)!, sids) : []
        return seqs.length ? () => this.replay(pid, seqs) : null
      },
    })
    this.briefBand = new BriefBand(this.stageEl, this)
    this.below = new MoreBelow(this.stageEl, id => this.showRow(id))
    this.search = new SearchBox(this.searchHost())
    // The map is one focusable widget: arrows move between sibling cards, Enter goes in, Escape out; a live line says where.
    Object.assign(canvas, { tabIndex: 0 })
    canvas.setAttribute('role', 'application')
    canvas.setAttribute('aria-roledescription', 'backlog map')
    canvas.setAttribute('aria-describedby', 'map-status')
    this.stageEl.append(this.status)
    this.wireCanvas(canvas)
    this.wireControls()
    // A phone's Plan (ui/plan.ts): drawn as it shows, swiped between columns; the sheet opens over an open item at its
    // full height, which leaves the map as it is (flaw 6), and to half elsewhere, the selection in the strip above it.
    // A pane chosen in the bottom bar (Map, Plan, Changes) is what is asked for: the item's page goes.
    onPane(() => { this.itemPage.close(false); this.refreshPanels() })
    wirePlan($('plan'), this)
    sheetOpensTo(() => {
      const s = this.renderer.selected > 0 ? this.renderer.selected : this.where().at(-1)!
      return s > 0 && this.renderer.faceOpen(s) ? 'full' : 'half'
    })
    this.placeButtons()
    let at = this.stageEl.getBoundingClientRect()
    new ResizeObserver(() => {
      const w = this.stageEl.clientWidth, hh = this.stageEl.clientHeight, s = this.stageEl.getBoundingClientRect()
      if (w === this.cam.w && hh === this.cam.h) { at = s; return }
      this.placeButtons()
      this.app.renderer.resize(w, hh, devicePixelRatio)
      // In the middle of a gesture (a finger or the mouse down, a wheel turning, a pinch) nothing is fitted again: the
      // world stays pinned to the page, so the card under the finger is the one a tap selects and a wheel's or pinch's
      // anchor stays on its world point. A new grid (a phone turned) is still laid out, keeping the view on its card.
      if (this.gesturing()) {
        const a = this.renderer.anchor
        if (a) this.renderer.anchor = [a[0] - (s.left - at.left), a[1] - (s.top - at.top)]
        this.cam.pin(s.left - at.left, s.top - at.top, w, hh); at = s
        this.dirty = true
        if (this.world && this.reshaped()) void this.relayout(false)
        return
      }
      at = s
      // Fit's words follow the sheet (refreshBar) before anything is fitted to what the overlays leave clear.
      if (this.world) this.refreshBar()
      const was = { x: this.cam.x, y: this.cam.y, z: this.cam.z, w: this.cam.w, h: this.cam.h }, resting = this.atAim(), addressed = this.aim?.address && resting
      // The place and the selection as they were on the old stage: resizing the camera moves the view off them.
      const ids = this.world ? this.placeIds() : null, place = this.world ? this.where().at(-1)! : 0, sel = this.world ? this.renderer.selected : -1
      this.cam.resize(w, hh)
      // Only the height changed (a phone's sheet opening or closing) with the view resting on a place and a card inside it
      // selected: the view eases to the frame the address ?in=<place>&at=<card> opens on the new stage (linkFrame), so the
      // card is in the strip the open sheet leaves (it sat under the sheet), and the sheet closed the view rests on the
      // link's frame (the column's top was left at -474 where its link has it at 16). From the old picture: its top kept.
      if (w === was.w && hh !== was.h && ids && !this.cam.flying && resting && sel > 0 && sel !== place && this.backlog.tree.isAncestor(place, sel)) {
        this.cam.set(was.x, was.y - (was.h - hh) / (2 * was.z), was.z)
        const f = this.linkFrame(place, sel)
        this.aimAt(f.node, f.view, { over: sel })
      }
      // A card selected outside the place (a link's "+1 link" stub on the next epic's card, at the map's foot): the sheet
      // opening eases it into the strip left by the least pan, at the same zoom, the place kept (it was left off the map).
      else if (w === was.w && hh !== was.h && ids && !this.cam.flying && resting && sel > 0 && sel !== place && !this.backlog.tree.isAncestor(place, sel) && !this.backlog.tree.isAncestor(sel, place)) {
        this.cam.set(was.x, was.y - (was.h - hh) / (2 * was.z), was.z)
        const v = revealView(this.rectOf(sel), [this.cam.x, this.cam.y, this.cam.z], this.stage())
        this.aimAt(place, this.onCard(place, v), { over: sel })
      }
      // The desktop's inspector came over the map's right (ui/inspector.ts) with the view resting: the picture keeps its left
      // edge, nothing on it moves under the pointer (a double-click's second click lands where the first did), and a
      // selection it covers eases into what is left once a double-click would have gone in.
      else if (w < was.w && hh === was.h && ids && !this.cam.flying && resting && performance.now() - inspectorMovedAt < 500) {
        this.cam.set(was.x - (was.w - w) / (2 * was.z), was.y, was.z)
        this.revealSoon()
      }
      // A landing on its way, or a link's just opened, is aimed again at the new stage (reaim); else the view is kept as below.
      else if (this.reaim(addressed)) this.dirty = true
      // Only the height changed (a phone's bottom sheet opening or closing, a window made shorter): the place is fitted
      // again to what is left, as going into it would, so an open item stays whole; a selected card inside the place
      // keeps the zoom, in the middle of what is left.
      else if (w === was.w && !this.cam.flying && ids) {
        // A selected card holding the place (a product landed on its first column) gives way to the place.
        const r = this.renderer, i = r.selected > 0 && !this.backlog.tree.isAncestor(r.selected, place) ? r.selected : place
        if (i === place) this.refit(...ids)
        // At the same zoom: a card larger than what is left keeps its top left (its header, its first cards) in view.
        else this.cam.set(...diveView(this.rectOf(i), this.stage(), 1, was.z, was.z))
      } else if (w !== was.w && !this.cam.flying && ids) this.refit(...ids)
      this.dirty = true
      // A map turned, or zoomed to 200%, whose portfolio wants another grid: the portfolio is laid out again for it, and
      // the place refitted on it. (A phone's sheet opening halves the stage's height and is no reason: see layoutGrid.)
      // Somewhere gone to while it was being laid out stays the place (the swap keeps it): the old one is not gone back to.
      // A selection easing out from under Details (revealSoon) is no going: the place is refitted, its flight or not.
      if (ids && w !== was.w && this.reshaped())
        void this.relayout(false).then(() => {
          const a = this.aim
          if (this.gesturing() || (a && a.id !== ids[0]) || (this.cam.flying && a?.flight !== this.cam.flight)) return
          this.refit(...ids)
        })
    }).observe(this.stageEl)
    // A map button changes size on its own (the Fit button once its font loads): a landing still on its way, or one
    // shown at once and not moved since (the first load's portfolio, a link's place), is aimed again. Never during a
    // gesture: what is under a finger or the pointer stays there.
    const overlays = new ResizeObserver(() => { if (this.world && !this.gesturing() && this.reaim(!!this.aim?.address && this.atAim())) this.dirty = true })
    for (const id of ['minimap', 'zoomctl']) overlays.observe($(id))
    // The Undo notice showing, changing or going: the map's chips are placed again clear of it (renderer.over), a landing it
    // covers rises clear of it (overNote: Mark done, Drop and Move rested before it showed and kept none), and one that rose
    // clear of it eases back to its address as it goes (200%: the column's top stayed off the map).
    new MutationObserver(() => { this.dirty = true; this.noticeRoom() }).observe($('undo-note'), { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true })
    // The map's notice showing, changing or going: a landing it is docked over makes room for it (noticeRoom).
    // Words it lies over are drawn below it or not at all (renderer.avoid), so it is drawn again.
    new MutationObserver(() => { this.dirty = true; this.noticeRoom() }).observe($('notice'), { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true })
    // The ceiling's notice goes at the next touch or click anywhere, as at the next gesture (quietCeiling).
    document.addEventListener('pointerdown', () => this.quietCeiling(), true)
    await this.loadAll(true)
    // A citation's link (#cite=…): the place and item its ?in and ?at name, and the reader open at its line.
    const cite = readCite(this.visit.hash)
    if (cite) this.readAddress()
    // A phone opens on its front door (ui/front.ts): Plan on a first visit, else the pane last used; a citation reads first,
    // and a link to a place (?in, ?at) opens on the map at it.
    else if (matchMedia(PHONE).matches && this.model.products.length && !link.in && !link.at) setPane(frontPane())
    onPane(p => { if (matchMedia(PHONE).matches && (p === 'plan' || p === 'map')) keepFront(p) })
    this.live()
    let last = performance.now(), drawn = ''
    const frame = (now: number) => {
      const dt = Math.min(64, now - last); last = now
      // Browser zoom or a move to another screen changes the device pixel ratio: draw at the new density so the
      // map stays sharp. Checked each frame, as not every such change fires a resize or a media-query event.
      if (this.app.renderer.resolution !== devicePixelRatio) {
        this.app.renderer.resize(this.stageEl.clientWidth, this.stageEl.clientHeight, devicePixelRatio)
        this.dirty = true
      }
      // The map's products bound a pan (camera.ts past); under a finger the view is not eased back to them.
      if (this.world) {
        let b = this.boundsOf.get(this.world)
        // The cards that hold no cards (items, empty columns and products), not the products' whole cards: at an item's zoom
        // the strip kept of a product's or a column's edge was its blank margin.
        const t = this.backlog.tree
        if (!b) this.boundsOf.set(this.world, (b = t.nodes.flatMap((_, i) => (i > 0 && !t.children[i].length ? [this.rectOf(i)] : []))))
        this.cam.bounds = b
        this.cam.clear = this.stage().clear.reduce<Rect | null>((a, r) => (!a || r[2] * r[3] > a[2] * a[3] ? r : a), null)
      }
      this.cam.held = this.pointers > 0 || !!this.miniFrom
      const moving = this.cam.step(now, dt)
      // A view put somewhere at once (reduced motion's jump, a link, a refit) is drawn on this frame, with its place,
      // Details, crumbs and address, whichever path put it there: never one landing behind till the pointer moves.
      const at = `${this.cam.x},${this.cam.y},${this.cam.z},${this.cam.w},${this.cam.h}`
      if (at !== drawn) { drawn = at; this.dirty = true }
      // A fading glow draws on its own pace (render.ts glowDue); asked on every frame, so it knows what the last one took.
      const glow = this.renderer.glowDue(now)
      if (moving || this.dirty || glow || !this.cam.settled) {
        this.renderer.avoid = this.noticeDocked() ? this.overlays([$('minimap'), $('zoomctl'), this.dock, $('notice')]) : this.overlays()
        this.renderer.over = this.overlays([$('undo-note'), $('pass-chip'), $('replay'), $('replay-bar'), this.litPill])
        this.renderer.fade = this.overlays([$('minimap')])[0] ?? null
        // A flight is a go-to: the place it passes and lands on is followed about the view's centre, not a pointer.
        if (this.cam.flying) this.renderer.anchor = null
        // A go-to's place, while the view flies there or rests where it landed, is what findHere holds on to: never a
        // card held from before it (a column that spans a phone's width, held after its product's crumb was tapped).
        if (this.aim && (this.cam.flying || this.atAim())) this.renderer.setPlace(this.where())
        // Resting where it landed, the go-to's place is the place a drag from here keeps (render.ts findHere); resting where a
        // move came to rest, the place settle read off the stage is the place drawn, kept as it is.
        if (this.aim && this.atAim()) { if (this.aim.rest) this.renderer.setPlace(this.where(), true); this.renderer.hereZ = this.cam.z }
        this.dirty = this.renderer.draw(now)
        this.app.renderer.render({ container: this.app.stage })
        this.minimap?.draw(this.cam)
        $('minimap').classList.toggle('faded', this.renderer.faded)
        this.afterDraw()
      } else if (!this.placed) this.afterDraw()
      // Every move ends here once nothing moves it, whatever moved it: a drag or a fling come to rest and drawn so first
      // shows a name (landmark, which may ease on); then the place, the selection and the address are settled from where
      // the view rests (settle).
      const still = this.cam.settled && !this.cam.flying && !moving && !this.gesturing() && this.zoomFrom == null
      if (this.panned && still && !this.dirty) { this.panned = false; this.landmark() }
      else if (still && !this.panned) this.settle()
      this.placed = this.cam.settled && !moving
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  /** The map is a part of a page: the page's address names its places, and the page's bar does what the viewer's would. */
  private joinPage(host: Host) {
    const visit = new HostedVisit(host, queryOf(location.search, `#cite=${new URLSearchParams(location.search).get('cite') ?? ''}`))
    this.visit = visit
    // A place this visit was never at (a link on the page, a step from before a reload): opened as a link is.
    visit.onNew = () => {
      this.places.begin()
      putAway(this.inq)
      if (pane() !== 'map') setPane('map')
      this.fromAddress()
      this.readAddress()
      this.refreshPanels()
      this.dirty = true
    }
    const acts: Record<Act, (arg: string) => void> = {
      search: () => this.openSearch(),
      help: () => $('btn-help').click(),
      crumb: id => { const i = this.backlog.tree.byId.get(id); if (i != null) this.crumb(i) },
    }
    host.onOrder = o => {
      if (o.zoom === 'go') { if (this.world) visit.arrived(o.query) }
      else if (o.zoom === 'do') acts[o.act](o.arg)
    }
  }

  /** The reader opens at the line the address names, if it names one. */
  private readAddress() {
    const cite = readCite(this.visit.hash)
    if (cite && this.backlog.states.has(cite.productId)) void this.openReader(cite.productId, { sourceId: cite.sourceId, from: cite.from, to: cite.to, quote: '' })
  }

  // ----- data -----

  /** Reads the product list and every product's state, then lays the tree out. */
  async loadAll(first = false) {
    const list = await api.products()
    const states = await Promise.all(list.map(s => api.product(s.product.id)))
    const map = new Map<ProductId, ProductState>()
    states.forEach(st => { map.set(st.product.id, st); this.lastSeq.set(st.product.id, st.changes.at(-1)?.seq ?? 0) })
    const products = list.map(s => s.product)
    if (first) { const w = placeWords(this.visit.search); for (const id of [w.at, w.in]) { const pid = id ? doneOwner(map, id) : null; if (pid) this.history.add(pid) } }
    // The sample (sample.ts) is laid out after the products, in the next free place, while it is shown in this browser.
    if (sampleShown() && !map.has(SAMPLE_ID)) { const st = sampleState(nextSlot(products), today()); map.set(SAMPLE_ID, st); products.push(st.product) }
    this.model = buildBacklog(products, map, today(), null, null, 'folded', false, this.history)
    await this.relayout(first)
    this.$empty()
  }

  async refreshProduct(id: ProductId, seq?: number) {
    // The sample lives in this browser only: the server has nothing to say about it.
    if (isSample(id)) return
    // Already fetched (the live event beat the reply): wait for that fetch's layout, so the caller sees the change drawn.
    if (seq != null && (this.lastSeq.get(id) ?? -1) >= seq) { await this.building; return }
    if (!this.model.states.has(id)) { await this.loadAll(); return }
    const st = await api.product(id)
    const seen = this.lastSeq.get(id) ?? 0
    this.lastSeq.set(id, st.changes.at(-1)?.seq ?? 0)
    // What the new changes touched glows on the map, and their rows in the log light up.
    const fresh = st.changes.filter(c => c.seq > seen), prior = this.model.states.get(id)
    // Shown by what they changed: a rename's words, a move's travel; unless the map shows this product replayed.
    const marked = prior && this.replayed?.pid !== id ? this.marks.capture(fresh, prior) : null
    if (marked) for (const q of quietCards(id, fresh)) this.quiet.add(q)
    for (const c of fresh) this.freshRows.set(`${id}/${c.seq}`, performance.now())
    this.pendingFlash.push(...cardsTouched(id, fresh))
    const before = this.model.states
    const states = new Map(this.model.states).set(id, st)
    const products = this.model.products.map(p => (p.id === id ? st.product : p))
    if (fresh.some(c => c.actor === 'user' && c.ops.some(o => o.op === 'item.update' && o.after.status === 'done'))) this.history.add(id)
    this.model = buildBacklog(products, states, today(), null, null, 'folded', false, this.history)
    // The selection and the place holding it, by id, before the change is laid out: a change made elsewhere may move it out.
    const was = this.view(), t0 = this.backlog.tree, from = this.contextProduct()
    const held = !!was.selected && !!was.here && was.selected !== was.here && t0.isAncestor(t0.byId.get(was.here) ?? -1, this.renderer.selected)
    // What a blocker marked done opens, and where each blocker was drawn before its card goes on to Done (ui/unlock.ts).
    const opened = this.replayed?.pid === id ? [] : unlocks(new Deps(before.values()), new Deps(states.values()), [st])
    const blockersWere = new Map(opened.map(u => [itemId(u.blocker.it), this.drawnAt(itemId(u.blocker.it))]))
    await this.relayout(false)
    marked?.()
    // A new product's first plan has landed: its story is told once whole (ui/story.ts), a page of
    // what each sentence became. A pass still arriving tells it as it ends (passEnded), never on its first change;
    // one that ended in this batch has told it already; a plan made in one change is told now.
    const firstPlan = !!prior && !!firstRunOf(prior) && !firstRunOf(st) && this.productHere() === id
    if (firstPlan) this.firstPlans.add(id)
    this.passWatch.see(id, fresh)
    if (firstPlan && this.firstPlans.has(id) && !fresh.some(c => passOf(c) && this.passWatch.arriving(id, c.seq))) { this.firstPlans.delete(id); this.story.open(st, 'first') }
    // A route on the map is read again from the new state, where it is: the camera stays.
    refreshFollow()
    // What opens up? reads the same item again: Mark done turns its forecast into what is, in place (ui/opens.ts).
    refreshOpens()
    // A blocker marked done: its line traces forward and the locks it held open (ui/unlock.ts); not on a replayed product,
    // nor under What opens up?, which shows that moment itself. A line already up that this change made false (an Undo
    // of the Mark done) goes first (review 2, flaw 9).
    this.unlocker.revise(this.model.deps)
    reviseRelease(this.model.deps)
    // Your own completion says its release in its Undo notice, one result surface (ui/undonote.ts noteRelease); the map
    // traces it without a line of its own. A groomer's, another tab's or the API's keeps the line over the map.
    const yours = fresh.every(c => c.actor !== 'groomer' && (this.own.has(`${id}/${c.seq}`) || this.sending > 0))
    if (opened.length && yours) {
      // Show goes to what the notice names: one release to its card; several to the group, What opened up from the item
      // finished, its Undo there (Astra 6.3 review 6, flaw 5 and acceptance test 2: Show opened one card of three).
      const freed = opened.flatMap(u => u.opened), first = freed[0] ?? opened[0].still[0]?.dep
      const blocker = opened[0].blocker, done = fresh.find(c => c.ops.some(o => o.op === 'item.update' && o.id === blocker.it.id && o.after.status === 'done'))
      const group = freed.length > 1 ? () => { dropNote(); if (opensOn()?.node !== itemId(blocker.it)) this.opensWith(itemId(blocker.it), done ? { pid: id, seq: done.seq } : null) } : null
      noteRelease({ productId: id, seqs: fresh.map(c => c.seq), us: opened, show: group ?? (first ? () => this.showCard(itemId(first.it)) : null) })
    }
    if (!opensOn()) this.unlocker.play(opened, blockersWere, !yours)
    // A groomer's change the notice says, undone (here, in another tab, by the API): the notice goes with it.
    liveUndone(id, fresh)
    // Changes made elsewhere: the groomer's, or another tab's or the API's (this tab's own are in `own`, or on their way).
    const others = fresh.filter(c => c.actor === 'groomer' || (!this.own.has(`${id}/${c.seq}`) && !this.sending))
    // What they touched keeps a small marker on the map once its light fades, till you look at it (render.ts unseen).
    this.renderer.markUnseen(cardsTouched(id, others))
    const t = this.backlog.tree, s = t.byId.get(was.selected ?? '') ?? -1, place = t.byId.get(was.here ?? '') ?? -1
    // A change made elsewhere took the selected card out of the place the view is in (an undo by the API sent it back to
    // This week under This month's frame, the grip still naming it): it is said wherever you are, the selection goes so
    // the place and the address are the view's, and Show goes to the card where it now is.
    if (held && others.length && s > 0 && place > 0 && !t.isAncestor(place, s)) {
      const c = others.at(-1)!, d = this.backlog.data[s], column = this.backlog.data[this.columnOf(s)]
      const words = liveWords(c, st, { product: from, selected: was.selected })?.words ?? { lead: '', title: d.title, tail: `moved ${c.undoes != null ? 'back ' : ''}to ${column.title}`, next: null, after: '' }
      this.renderer.selected = -1
      // The view eases to the place's rest frame, as a fresh load of its address (?in=<place>) frames it: the frame that
      // revealed the card is not left over the hole it took (200%: This week's top at y -429, 200 of 374 px empty).
      if (!this.gesturing()) { const f = this.linkFrame(place, -1); this.aimAt(f.node, f.view) }
      this.dirty = true
      this.refreshPanels()
      if (speak('notice')) liveNotice({ what: say(words), words }, () => this.showCard(d.id), { product: id, change: c.seq })
      return
    }
    // A change made elsewhere took the selected card off the map (dropped): the view eases to the place's rest frame, as
    // for a move out (1440: This week stayed at z 6.49 with 310 x 142 cards where a fresh load gives 10.94).
    if (held && others.length && s <= 0 && place > 0 && !this.gesturing()) { const f = this.linkFrame(place, -1); this.aimAt(f.node, f.view) }
    // Where the log is out of sight (a phone, 200% on Details), a groomer's change would leave the view without a word: the
    // notice says it. Its Show goes to the card where it now is, glowing (it vanished from This week with no notice); to a
    // goal's horizon, its plan in Details; and to a card gone from the map (dropped), its row in Changes with its Undo.
    // A change to another product than the one the log is about (Ledgerly's log on a desktop) is out of sight too: the
    // notice names that product, and Show goes there first.
    const unseen = !this.log.getClientRects().length || (from != null && from !== id)
    const said = unseen ? others.map(c => ({ c, w: liveWords(c, st, { product: from, selected: was.selected }) })).filter(x => !!x.w).at(-1) : null
    // A change of a pass of two or more still arriving is the pass chip's to say (one voice at a time, ui/stage.ts).
    if (said && !this.passWatch.tells(id, said.c.seq) && speak('notice')) liveNotice(said.w!, () => this.showCard(said.w!.node, id, said.c.seq), { product: id, change: said.c.seq })
  }

  /** This tab's own changes ("product/seq"), and how many it is sending: a live change not among them was made elsewhere. */
  private own = new Set<string>()
  private sending = 0

  /** A change this tab sends (a change, an undo), counted while on its way and kept as its own once made. */
  private async mine<C extends { seq: number }>(productId: ProductId, sent: Promise<C>): Promise<C> {
    this.sending++
    try {
      const c = await sent
      this.own.add(`${productId}/${c.seq}`)
      return c
    } finally { this.sending-- }
  }

  /**
   * A notice's Show: a card where it now is, as every move rests (restAfterChange's rule), its column framed as
   * ?in=<column>&at=<card>, glowing; a column (a goal changed) as the place, selected, its plan in Details; a card no
   * longer on the map, change `seq` of product `pid` in Changes, its row in view and focus on its Undo; seen from
   * another product, the view first goes to the column the card left, so the log is that product's.
   */
  private showCard(node: string, pid?: ProductId, seq?: number) {
    if (this.unfoldFor(node, () => this.showCard(node, pid, seq))) return
    const t = this.backlog.tree, i = t.byId.get(node) ?? -1
    if (i > 0) {
      const column = !!t.nodes[i].cell
      this.restOn(column ? i : this.columnOf(i), i)
      this.renderer.flash([node], performance.now())
      this.dirty = true
      // Focus goes to what names the card shown, never to the page: on a phone with the sheet folded, the grip naming it
      // (the card stays in sight on the map); else the Details heading, as a goal's Show opens its plan.
      if (!column && matchMedia(PHONE).matches && !sheetState().open) { focusGrip(); return }
      if ((column && matchMedia(PHONE).matches) || sheetState().tab === 'log') openSheet('details')
      focusInPanel(this.details.querySelector<HTMLElement>('.title'))
      return
    }
    if (pid == null || seq == null) return
    if (this.contextProduct() !== pid) {
      const hz = this.model.states.get(pid)?.items.find(x => itemId(x) === node)?.horizon
      const k = (hz && t.byId.get(horizonNodeId(pid, hz))) || t.byId.get(productNodeId(pid)) || -1
      if (k > 0) this.restOn(k, -1)
    }
    this.showChangeRow(pid, seq)
  }

  /** Change `seq` of product `pid` in Changes: its row in view, focus on its Undo. */
  private showChangeRow(pid: ProductId, seq: number) {
    openSheet('log')
    const row = rowOf(this.log, pid, seq)
    if (!row) return
    focusInPanel(row.querySelector<HTMLElement>('[data-act="undo"]') ?? row, row)
  }

  /** The portfolio's grid in the last layout, and so whether the portfolio is read by width (portfolioView). */
  private grid: PortfolioGrid = { cols: 1, gap: 0, byWidth: false }
  /** How the last layout reads a product (layout.ts readShape): by the map's width, or (null) as a landscape card. */
  private read: ReadShape | null = null
  /** The desktop's clear map a product lands whole in, that the inside build sizes its cards for (model.ts buildBacklog). */
  private desk: DeskArea | null = null

  /**
   * The grid the portfolio wants on this map, for its clear areas (the same the portfolio is fitted in), and how it
   * reads a product. It is asked when the map's width changes, never its height alone: a phone's sheet opening lays
   * nothing out again.
   */
  private layoutShape(): { grid: PortfolioGrid; read: ReadShape | null; desk: DeskArea | null } {
    const s = this.stageEl.getBoundingClientRect()
    // The live map's overlays, never history's bar and deck: a replay shows the map laid out as live, its fits leaving the scene clear.
    const live = this.overlays([$('minimap'), $('zoomctl'), this.dock]), areas = clearAreas(s.width, s.height, live)
    // A 200% window's portfolio is fitted under the brief's compact band (portfolioView), a third of its short map, so its grid
    // is chosen for the map under it; a desktop's grid was tuned for its whole stage and keeps it.
    const band = matchMedia(ZOOMED).matches ? this.briefBand.room() : 0, home = band ? clearAreas(s.width, s.height, [...live, [0, 0, s.width, band]]) : areas
    const read = readShape(s.width, s.height, Math.max(0, ...areas.map(a => a[2])))
    // A desktop's product lands whole in the largest clear area (landing), so its cards are sized for that scale.
    const big = areas.reduce<Rect | null>((b, a) => (!b || a[2] * a[3] > b[2] * b[3] ? a : b), null)
    return { grid: portfolioGrid(nextSlot(this.model.products), home.map(a => [a[2], a[3]])), read, desk: read || !big ? null : { w: big[2], h: big[3], stageW: s.width } }
  }

  /** Whether the map now wants another layout than the last (layoutShape): another grid, or another read shape. */
  private reshaped(): boolean {
    const { grid: g, read: r, desk: d } = this.layoutShape(), was = this.read, dw = this.desk
    // The desktop's clear map moved by more than a twentieth across or down: its cards are sized again for it.
    const moved = !d !== !dw || (!!d && !!dw && (Math.abs(Math.log(d.w / dw.w)) > 0.05 || Math.abs(Math.log(d.h / dw.h)) > 0.05 || (d.stageW >= DESK_WIDE_W) !== (dw.stageW >= DESK_WIDE_W)))
    return moved || g.cols !== this.grid.cols || g.gap !== this.grid.gap || g.byWidth !== this.grid.byWidth || !r !== !was || (!!r && !!was && (r.width !== was.width || r.across !== was.across))
  }

  /** The place the view is in and the selection, by id, to refit after the layout changes. */
  private placeIds(): [string, string | null] {
    const r = this.renderer
    return [r.data[this.where().at(-1)!].id, r.selected > 0 ? r.data[r.selected].id : null]
  }

  /**
   * The width changed (a phone turned, a window resized): the place is fitted again, as going into it would. The place
   * is the card the view is in, or the selected card holding it (a product gone into shows its first column).
   */
  private refit(place: string, selected: string | null) {
    this.renderer.anchor = null
    const t = this.backlog.tree, p = t.byId.get(place) ?? 0, s = selected ? t.byId.get(selected) ?? -1 : -1
    const i = s > 0 && (s === p || t.isAncestor(s, p)) ? s : p
    this.ensureFor(i)
    if (i > 0) {
      const v = this.upView(i) ?? this.landing(i).view
      this.cam.set(...v)
      // The place gone to stays the place, resting on its new fit.
      if (this.aim && this.nodeOf(this.aim) === p) this.aim.end = v
    } else this.fitAll(true)
    this.dirty = true
  }

  /** Lays the current backlog out and swaps it in, keeping the camera on what it was looking at. */
  private relayout(first: boolean): Promise<void> {
    if (this.building) { this.rebuildAgain = true; return this.building }
    this.building = (async () => {
      do {
        this.rebuildAgain = false
        const bl = this.shownModel()
        // The portfolio's grid follows the map (layoutShape): a phone lays a dozen products two across; and a map that
        // reads products by width lays them out a second time, each tall, its columns stacked to that width.
        const { grid, read, desk } = this.layoutShape()
        this.grid = grid; this.read = read; this.desk = desk
        // A desktop lays its products out a second time too, each shaped to its timeline (model.ts buildBacklog, fitted): the
        // portfolio keeps its landscape cards, and the product gone into is as tall as its columns, no taller.
        const tall = read ? buildBacklog(bl.products, bl.states, today(), read, null, 'folded', true, this.history) : null, open = read ? buildBacklog(bl.products, bl.states, today(), read, null, 'open', true, this.history) : null
        const inside = read ? null : buildBacklog(bl.products, bl.states, today(), null, desk, 'folded', true, this.history)
        const [local, tallLocal, openLocal, insideLocal] = await Promise.all([runLayout(layoutJobs(bl.tree, grid)), tall ? runLayout(layoutJobs(tall.tree, READ_GRID)) : null, open ? runLayout(layoutJobs(open.tree, READ_GRID)) : null, inside ? runLayout(layoutJobs(inside.tree, grid)) : null])
        if (bl !== this.shownModel()) continue
        const build = (b: Backlog | null, l: Map<number, LocalLayout> | null): Build | null => (b && l ? { backlog: b, world: placeWorld(b.tree, l) } : null)
        this.swap({ flat: { backlog: bl, world: placeWorld(bl.tree, local) }, inside: build(inside, insideLocal), read: build(tall, tallLocal), open: build(open, openLocal) }, first)
        const loaded = first
        first = false
        // The first load's grid was chosen before the products were in, when the brief took no room: it is chosen again for
        // the map under the brief (200%: 92 px cards, not 144). Later layouts keep the grid until the width changes.
        // Laid out again as the first load, so the address's place lands as it would have.
        if (loaded && this.reshaped()) { this.rebuildAgain = true; first = true }
      } while (this.rebuildAgain)
    })().finally(() => { this.building = null })
    return this.building
  }

  /** Swaps new layouts in, the view staying in the one it was in (the portfolio's, or products read by width) where it can. */
  private swap(builds: Builds, first: boolean) {
    const was = this.builds?.open?.backlog === this.backlog ? builds.open : this.builds?.read?.backlog === this.backlog ? builds.read : this.builds?.inside?.backlog === this.backlog ? builds.inside : null
    this.builds = builds
    const { backlog: bl, world } = was ?? builds.flat
    const old = this.renderer.tree ? { tree: this.renderer.tree, world: this.world, here: this.where(), data: this.renderer.data, selected: this.renderer.selected } : null
    // The aim names its card by id, so it outlives the new layout where the view is on its way there (a go-to's flight, a
    // rest's ease) or rests there; an aim the view has moved off ends.
    const a = this.aim, camWas = [this.cam.x, this.cam.y, this.cam.z]
    const flying = !!old && !!a && this.cam.flying && a.flight === this.cam.flight
    const pinned = old && !flying && this.atAim() ? a!.id : null
    // The cards holding the aim's, nearest first: where a change takes it off the map mid-flight, the flight goes on to them.
    const holders = flying ? this.chain(Math.max(0, this.nodeOf(a!))).reverse().map(k => old!.data[k].id) : []
    // Where the place's card stood on the stage; and the room the notices showing took off its frame, in px, so the frame kept
    // is the place's own picture and gives that room back as they go (320: a groomer's change under the ceiling's notice
    // left This month 27 px down once it went).
    const pinnedWas = pinned != null ? (this.renderer.screenRect(this.nodeOf(a!)) as Rect) : null
    const room = pinned != null ? (() => { const f = a!.frame(), v = this.viewOf(a!); return [(v[0] - f[0]) * v[2], (v[1] - f[1]) * v[2]] })() : [0, 0]
    if (old && !flying) this.aim = null
    this.backlog = bl
    this.world = world
    this.renderer.setWorld(bl.tree, bl.data, world)
    this.renderer.atlas = portfolioAtlas(bl.products.filter(p => !isSample(p.id)), bl.states, bl.deps)
    this.cross?.reset()
    // On a desktop the place follows the picture: a card inside a product is the place from its landing's zoom on.
    this.renderer.landed = builds.read ? null : i => { const k = this.backlog.tree.nodes[i].kind; return this.cam.z / this.landing(i, k === 'product' || k === 'epic').view[2] }
    if (old) this.renderer.flash([...changedCards(old.data, bl.data), ...this.pendingFlash].filter(id => !this.quiet.has(id.split('@')[0])), performance.now())
    this.pendingFlash = []
    this.quiet.clear()
    this.minimap ??= new Minimap($<HTMLCanvasElement>('minimap'), bl.tree, world)
    this.minimap.tree = bl.tree; this.minimap.world = world
    this.minimap.accent = i => this.backlog?.data[i]?.mark?.accent ?? null
    this.minimap.onPick = (x, y) => this.miniPick(x, y)
    // A drag on the minimap steers the view at its zoom, as a drag on the map does: let go, it rests as a drag does
    // (landmark), a step Back returns to where it began, and a selection outside the place it rests in goes.
    this.minimap.onGrab = () => { this.cam.stop(); this.quietCeiling(); this.miniFrom = this.view() }
    // The view's centre is the point under the pointer, 1:1, with no give past the map's cards and no glide once let go:
    // the marker never lags the pointer (it lagged 67 px at an item's zoom), and where it is let go is where it lands.
    this.minimap.onDrag = (x, y) => { this.renderer.anchor = null; this.aim = null; this.cam.set(x, y, this.cam.z); this.dirty = true }
    this.minimap.onDrop = () => this.miniDrop()
    if (first) {
      this.fitAll(true)
      this.fromAddress()
    } else if (old) {
      // Keep the view on the same card: find the deepest card it was in that stayed put (it and every card holding
      // it are the same), and map old onto new. A card that moved is not followed: a move holds the view, and a
      // user's move then flies to where the card went (details.ts), so the move is seen.
      const chain = (t: typeof bl.tree, i: number) => { const ids: string[] = []; for (let a = i; a > 0; a = t.parent[a]) ids.push(t.nodes[a].id); return ids.join('\n') }
      let stayed = false, kept = false
      for (let k = old.here.length - 1; k >= 0; k--) {
        const id = old.tree.nodes[old.here[k]].id, ni = bl.tree.byId.get(id)
        if (ni == null || old.here[k] === 0 || chain(old.tree, old.here[k]) !== chain(bl.tree, ni)) continue
        const [ox, oy, ow] = [old.world.rect[old.here[k] * 4], old.world.rect[old.here[k] * 4 + 1], old.world.rect[old.here[k] * 4 + 2]]
        const r = world.rect
        this.cam.remap(ox, oy, r[ni * 4], r[ni * 4 + 1], r[ni * 4 + 2] / ow)
        this.renderer.hereZ = this.cam.z
        stayed = k === old.here.length - 1
        kept = true
        break
      }
      // A finger on the map as a live change is laid out (a groomer's move mid-swipe): what it came down on is read again on
      // the new layout, the view kept on its card above, so it rests as it would have with no change (390: a swipe across
      // This week rested on an epic in This month, the pages it began on read off the old layout).
      if (this.pointers > 0) {
        const k = camWas[2] / this.cam.z, c = this.cam
        this.relaid?.(kept ? (x, y) => [c.x + (x - camWas[0]) * k, c.y + (y - camWas[1]) * k] : null, k, old.tree)
      }
      if (old.selected > 0) {
        const id = old.tree.nodes[old.selected].id
        this.renderer.selected = bl.tree.byId.get(id) ?? -1
      }
      // A change made elsewhere (a groom pass, another tab) that leaves the place the view rests on where it was keeps the
      // view as it is: the cards it touched glow, nothing moves (1440 This week jumped from 6.486 to 10.94 as the groomer
      // moved one card out). A place the change moved goes on resting on a landing: its own, framed as its link frames it
      // with the selection revealed, or where the change took it off the map the nearest card that held it. Your own
      // changes then rest by restAfterChange.
      // A place scrolled within (a column dragged 30 px) keeps the view's offset in its card, clamped to its new size
      // (logic.ts heldOver): a column that lost a card under a view at its foot rests on its new foot.
      // The rest kept is the same aim, its frame the view kept less the notices' room: as they go, the view eases to it.
      if (pinned != null && stayed && !this.cam.flying) {
        const ni = bl.tree.byId.get(pinned)!, c = this.cam
        if (ni > 0 && pinnedWas) { const [dx, dy] = heldOver(pinnedWas, this.renderer.screenRect(ni) as Rect, c.w, c.h); if (dx || dy) c.set(c.x - dx / c.z, c.y - dy / c.z, c.z) }
        a!.frame = this.onCard(ni, [c.x - room[0] / c.z, c.y - room[1] / c.z, c.z])
        a!.end = [c.x, c.y, c.z]; a!.flight = null; a!.address = false
        this.aim = a
      } else if (pinned != null && !this.cam.flying && !this.gesturing()) {
        const ni = bl.tree.byId.get(pinned) ?? old.here.slice(0, -1).reverse().map(k => bl.tree.byId.get(old.tree.nodes[k].id) ?? -1).find(k => k >= 0) ?? 0
        const sel = this.renderer.selected, at = sel > 0 && (ni === 0 || bl.tree.isAncestor(ni, sel)) ? sel : -1, f = this.linkFrame(ni, at)
        const next = this.aimOn(f.node, f.view, [this.cam.x, this.cam.y, this.cam.z], { over: at }), v = this.viewOf(next)
        if (Math.hypot(v[0] - this.cam.x, v[1] - this.cam.y) * this.cam.z >= 1 || Math.abs(Math.log(v[2] / this.cam.z)) > 1e-3) this.aimAt(f.node, f.view, { over: at })
        else this.aim = next
      }
      // A go-to (a search pick, a crumb, Back) or a rest's ease under way: its card, found by id on the new layout, is where
      // it lands, the flight bent there over the time it has left (camera.ts aim), with the crumbs, the address, Details
      // and the selection; where the change took that card off the map, the nearest card that held it.
      if (flying) {
        const n = this.nodeOf(a!)
        if (n >= 0) { const v = this.viewOf(a!); if (this.cam.aim(...v)) a!.end = v }
        else {
          const k = holders.map(id => bl.tree.byId.get(id) ?? -1).find(i => i >= 0) ?? 0, f = this.linkFrame(k, -1)
          this.aimAt(f.node, f.view)
        }
      }
    }
    this.herePath = ''
    this.dirty = true
    this.refreshPanels()
    // An open search reads the backlog now shown, and an open comparison the states.
    this.search.refresh()
    this.comparing?.refresh()
  }

  /**
   * Puts the view in the layout that suits card `target`: inside a product (target > 0) a map that reads products by
   * width shows them tall, their columns stacked to its width; at the portfolio (0) its compact grid. A card in view
   * keeps its spot and width on screen: going in, the place's deepest card (else `target`'s product); going out, the
   * product the view is in (else the one nearest the view's centre). So a product unfolds, or folds back, where it
   * stands, and the cards round it move. Inside, an epic read by width (layout.ts epicCard) and the cards in it are read
   * with the epics open, every other place with them folded to row cards, so a product's and a column's landings draw
   * each epic as its name, bar and count; between the two the epic keeps its spot and width, unfolding downward.
   */
  private ensureFor(target: number) {
    const b = this.buildFor(target)
    if (!b || b.backlog === this.backlog) return
    const here = this.where(), epic = this.openEpic(target)
    const anchor = target > 0 ? (epic > 0 && this.readLayout() ? epic : here.length > 1 ? here.at(-1)! : this.chain(target)[1]) : here[1] ?? this.nearestProduct()
    this.useBuild(b, anchor)
  }

  /** The layout card `target` is read in (ensureFor), or null on a map that reads no product by width. */
  private buildFor(target: number): Build | null {
    const { flat, inside, read, open } = this.builds ?? {}
    if (flat && inside) return target <= 0 ? flat : inside
    if (!flat || !read || !open) return null
    return target <= 0 ? flat : this.openEpic(target) > 0 ? open : read
  }

  /** The epic read by width that card `target` is or is in, or -1. */
  private openEpic(target: number): number {
    const open = this.builds?.open?.backlog.tree
    return (open && target > 0 && this.chain(target).find(a => (open.nodes[a]?.lanes ?? 0) > 0)) || -1
  }

  /** Whether the map shows a layout whose products are read by width (useBuild). */
  readLayout(): boolean { const b = this.builds; return !!b?.read && (this.backlog === b.read.backlog || this.backlog === b.open?.backlog) }

  /** The product whose card is nearest the view's centre (on it, 0 away), or the portfolio when there is none. */
  private nearestProduct(): number {
    const [cx, cy] = this.cam.toWorld(this.cam.w / 2, this.cam.h / 2)
    const away = (i: number) => { const [x, y, w, h] = this.rectOf(i); return Math.hypot(Math.max(x - cx, 0, cx - x - w), Math.max(y - cy, 0, cy - y - h)) }
    return this.backlog.tree.children[0].reduce((b, i) => (b === 0 || away(i) < away(b) ? i : b), 0)
  }

  /** Shows layout `b` in place of the current one, card `anchor` keeping its spot and width on screen. */
  private useBuild(b: Build, anchor: number) {
    const r = this.renderer, selected = r.selected
    const [ox, oy, ow] = this.rectOf(anchor)
    this.backlog = b.backlog; this.world = b.world
    r.setWorld(b.backlog.tree, b.backlog.data, b.world)
    r.selected = selected
    this.minimap.tree = b.backlog.tree; this.minimap.world = b.world
    const n = b.world.rect, nx = n[anchor * 4], ny = n[anchor * 4 + 1], k = n[anchor * 4 + 2] / ow
    this.cam.remap(ox, oy, nx, ny, k)
    if (this.aim) { const [x, y, z] = this.aim.end; this.aim.end = [nx + (x - ox) * k, ny + (y - oy) * k, z / k] }
    if (this.zoomFrom != null) this.zoomFrom /= k
    // The place carries over by id (setWorld) and is kept at the new zoom: a layout swap is no zoom (render.ts findHere).
    r.hereZ = this.cam.z
    this.herePath = ''
    this.dirty = true
  }

  private $empty() {
    const empty = $('empty')
    empty.hidden = this.model.products.length > 0
  }

  /** Server-sent events: refetch the product that changed; the camera stays where it is. */
  private live() {
    const dot = $('live')
    const es = new EventSource('/api/events')
    const timers = new Map<string, number>()
    // The dot's tooltip and its accessible name say the same: live or offline.
    const say = (state: 'on' | 'off', words: string) => { dot.dataset.state = state; dot.title = words; dot.setAttribute('aria-label', words) }
    es.onopen = () => say('on', 'Live: changes appear as they are made')
    es.onerror = () => say('off', 'Offline: reconnecting')
    es.onmessage = ev => {
      try {
        const e = JSON.parse(ev.data) as { productId: string; seq: number } | { products: true }
        // A product created or moved: the products and their slots are read again (the portfolio's arrangement).
        if ('products' in e) { clearTimeout(timers.get('')); timers.set('', window.setTimeout(() => void this.loadAll().catch(() => {}), 120)); return }
        const { productId, seq } = e
        clearTimeout(timers.get(productId))
        timers.set(productId, window.setTimeout(() => void this.refreshProduct(productId, seq).catch(() => {}), 120))
      } catch { /* not a change event */ }
    }
  }

  // ----- Ctx -----

  /** Selects a card, and with `fly` goes into it, as a step Back returns from unless `record` is false; `named` when it was named outright (see landing). */
  select(nodeId: string | null, fly = false, named = false, record = true) {
    // A finished card in a folded Done (a search pick, a quote's Open on map, a replay's step): Done unfolds, then it is selected.
    if (this.unfoldFor(nodeId, () => this.select(nodeId, fly, named, record))) return
    let i = nodeId ? this.backlog.tree.byId.get(nodeId) ?? -1 : -1
    if (!fly && i > 0 && i !== this.where().at(-1)) this.teach.selected(this.backlog.data[i].title, true)
    // A flight may land on a card inside this one (a product too large to read whole lands on its first column): that card is selected.
    if (fly && i > 0) i = this.flyToNode(i, record, named)
    this.renderer.selected = i > 0 ? i : -1
    this.dirty = true
    this.refreshPanels()
    // A card chosen on a route up (a forecast's card, a stop) is part of its entry's investigation as soon as it is chosen,
    // so leaving by any way (its Exit too, which puts the route away first) finds it again (zoom/places.ts note).
    if (sceneNow() === 'route' && !this.restoring) this.places.note(inquiryNow(this.inq))
  }

  compare(pid: ProductId) { this.comparing.show(pid) }

  historyOpen(pid: ProductId): boolean { return this.history.has(pid) }

  /** What search reads: the backlog shown, with every Done unfolded, so a finished card is found where it is folded away. */
  private findable(): Backlog {
    const f = this.found
    if (f?.of === this.backlog) return f.bl
    const bl = buildBacklog(this.backlog.products, this.backlog.states, today(), null, null, 'folded', false, { has: () => true })
    this.found = { of: this.backlog, bl }
    return bl
  }
  private found: { of: Backlog; bl: Backlog } | null = null

  /**
   * Unfolds (open) or folds product pid's Done in place: the product is laid out again with its finished cards on the
   * shelf, or without them, and the view goes to Done.
   */
  setHistory(pid: ProductId, open: boolean) { void this.foldHistory(pid, open, true) }

  private async foldHistory(pid: ProductId, open: boolean, go: boolean) {
    if (this.history.has(pid) === open) return
    if (open) this.history.add(pid)
    else this.history.delete(pid)
    this.model = buildBacklog(this.model.products, this.model.states, today(), null, null, 'folded', false, this.history)
    await this.relayout(false)
    const done = this.backlog.tree.byId.get(horizonNodeId(pid, 'done')) ?? -1
    if (go && done > 0) { this.renderer.selected = done; this.restOn(done, done) }
    this.refreshPanels()
  }

  /**
   * Card `nodeId` is a finished card of a product whose Done is folded, so it is not on the map: Done unfolds, then `then`
   * runs (true). False where the card is on the map, or is no finished card.
   */
  private unfoldFor(nodeId: string | null, then: () => void): boolean {
    if (!nodeId || this.backlog.tree.byId.has(nodeId)) return false
    const pid = doneOwner(this.model.states, nodeId)
    if (!pid || this.history.has(pid)) return false
    void this.foldHistory(pid, true, false).then(then)
    return true
  }

  /**
   * Selects a card where it is (a click or a tap): a card inside the place leaves the view where it is; one outside it
   * moves the place (logic.ts clickedPlace) to the deepest card holding both, or from an open item to the item clicked,
   * and the view settles there (settlePlace), so the crumbs name a place the selection stays in and the address settle
   * writes reopens the same picture (?in=p:harbor&at=h:harbor:month, never an `at` the link rule lets go).
   */
  private selectHere(nodeId: string | null) {
    const here = this.where()
    this.select(nodeId)
    const s = this.renderer.selected
    if (s <= 0) return
    const place = clickedPlace(here, this.chain(s), this.isLeaf).at(-1)!
    if (place !== here.at(-1)) this.settlePlace(place, s)
  }

  /** A product's column (a horizon or Done). */
  private isColumn = (i: number) => !!this.backlog.tree.nodes[i].cell
  /** An item: a card holding no cards. */
  private isLeaf = (i: number) => i > 0 && !this.backlog.tree.children[i].length

  /**
   * A click or an arrow moved the place to card `place` (0 the portfolio), card `at` selected: the view flies to the
   * frame the address it writes opens (linkFrame), so the picture live is the picture reopened (1440: a click on This
   * month from This week's landing left Harbor the place at z 6.49, whose address reopened at 3.94). Unrecorded, as the
   * place it leaves holds or sits beside it: Back climbs on from here.
   */
  private settlePlace(place: number, at: number) {
    this.upTo = null
    // An item inside an epic rests on the epic's landing, where it is drawn as itself, as restOn does (1440: from
    // Payments' Q3 a click on "Pilot currency conversion" in Q2 flew to Payments, the item folded away in its epic).
    const t = this.backlog.tree, holder = at > 0 ? t.parent[at] : -1
    if (holder > 0 && holder !== place && t.nodes[holder].kind === 'epic' && t.isAncestor(place, holder)) place = holder
    this.ensureFor(place)
    const f = this.linkFrame(place, at)
    this.aimAt(f.node, f.view)
    this.refreshPanels()
  }

  /**
   * Selects a card from a panel, a search or a crumb and flies to it; focus goes to its heading in Details, not to the
   * page. With `sheet` false (a crumb) the map moves and nothing else: the phone's sheet stays folded or on its tab.
   */
  fly(nodeId: string, sheet = true, record = true) {
    if (this.unfoldFor(nodeId, () => this.fly(nodeId, sheet, record))) return
    this.select(nodeId, true, true, record)
    // A product too large to read on a phone lands whole as the place: the sheet opens on its Details, whose Inside
    // list names its horizons to go on to.
    const i = this.renderer.selected
    if (sheet && matchMedia(PHONE).matches && i > 0 && this.backlog.tree.nodes[i].kind === 'product' && this.landing(i).node !== i) openSheet('details')
    // On a phone with the sheet folded, Details is out of sight: focus goes to the grip that names the card and opens it.
    if (matchMedia(PHONE).matches && (!sheetState().open || (!sheet && sheetState().tab === 'log'))) { focusGrip(); return }
    // With the dock on Changes (a phone's sheet, a short screen's tab), Details comes forward first.
    if (sheetState().tab === 'log') openSheet('details')
    focusInPanel(this.details.querySelector<HTMLElement>('.title'))
    // Details out of sight (a 200% window on its Map): focus stays on the map, which shows the card, never the page.
    if (!this.details.contains(document.activeElement)) this.canvas.focus({ preventScroll: true })
  }

  /**
   * Follows a reference to card `nodeId` (a link's chip or row, a citation's Open on map, a route's destination, a search
   * pick) as an investigation step: what was being investigated (`inquiry`, taken before the caller put anything away) is
   * kept on the entry left, the route and reader go, and one Back puts them back (ui/inquiry.ts).
   */
  step(nodeId: string, inquiry = inquiryNow(this.inq)) {
    putAway(this.inq)
    // The portfolio with nothing up is no investigation: the go-to is travel, and Back climbs (a search pick from it).
    this.places.step(inquiry.name || inquiry.cite || inquiry.lit ? inquiry : null)
    this.fly(nodeId)
    // Flown with no new entry (its card was the place already), the step is taken back; a Done unfolding first records it.
    if (this.backlog.tree.byId.has(nodeId)) this.places.step(null)
  }

  /** The parts of an investigation, as history takes and puts them back (ui/inquiry.ts). */
  private readonly inq: InquiryHost = (app => ({
    // The reader's own line, not the address's: Back and Forward have changed the address before they ask.
    cite: () => (app.reader.hidden ? null : app.readerCite),
    opened: () => (app.reader.hidden ? null : app.readerOpened || null),
    // Opened again from the citation it was first opened from, at the line inspected where that is another (flaw 10).
    readAt: (cite, opened) => {
      const c = readCite(cite), o = opened ? readCite(opened) : null
      if (!c || !app.backlog.states.has(c.productId)) return
      const from = o && o.productId === c.productId && o.sourceId === c.sourceId ? o : c
      void app.showSource(c.productId, c.sourceId, [{ sourceId: c.sourceId, from: from.from, to: from.to, quote: '' }], 'Cited', null, from === c ? null : c.from)
    },
    closeReader: () => app.closeReader(),
    title: node => { const i = node ? app.backlog.tree.byId.get(node) : undefined; return i != null && i > 0 ? app.backlog.data[i].title : null },
    // Previewing a search result moved the selection: the investigation is where the preview began.
    focus: () => {
      if (app.peekFrom) return app.peekFrom.selected ?? app.peekFrom.here ?? null
      const i = app.renderer.selected > 0 ? app.renderer.selected : app.where().at(-1)!
      return i > 0 ? app.backlog.data[i].id : null
    },
    get sceneFrom() { return app.sceneFrom },
    set sceneFrom(f) { app.sceneFrom = f },
    opens: node => app.opens(node),
    follow: node => app.follow(node),
    pinned: () => (litNow()?.pinned ? litNow() : null),
    pin: lit => app.light(lit),
    population: () => populationShown() ?? rowOpenNow(),
    // A desktop reads them in the inspector; a phone and 200% in Details' risk row, open in place.
    setPopulation: kind => { if (matchMedia(DESK).matches) app.population(kind); else { setRowOpen(kind); app.refreshPanels() } },
    pick: node => { if (opensOn()) opensPick(node); else app.select(node, false, false, false) },
    sheet: () => { const s = sheetState(); return matchMedia(PHONE).matches && s.open && s.snap !== 'peek' ? s.snap : null },
    setSheet: snap => snapSheet(snap ?? 'peek'),
    // The surface in front: the item's page over everything, a phone's Plan, else Details where it is in sight (a phone's
    // open sheet, a 200% Details pane, a desktop's inspector).
    anchor: () => {
      const page = app.itemPage.on
      if (page) { const at = anchorOf(app.itemPage.el); return at && { ...at, surface: 'page', of: page } }
      const phone = matchMedia(PHONE).matches
      if (phone && pane() === 'plan') { const r = planReading($('plan')); return r && { ...r.at, surface: 'plan', of: r.of } }
      const panel = $('panel-details')
      const seen = phone ? sheetState().open : matchMedia(ZOOMED).matches ? ['details', 'evidence', 'edit'].includes(pane()) : inspectorShown()
      const at = seen && panel.clientHeight > 40 ? anchorOf(panel) : null
      return at && { ...at, surface: 'details', of: '' }
    },
    anchorTo: a => {
      if (a.surface === 'page') { if (app.itemPage.on === a.of) scrollToAnchor(app.itemPage.el, a) }
      else if (a.surface === 'plan') planReadAt($('plan'), a.of, a)
      else scrollToAnchor($('panel-details'), a)
    },
    page: () => app.itemPage.on,
    openPage: node => app.why(node),
    closePage: () => app.itemPage.close(false),
    groups: () => changesOpen(),
    setGroups: ids => setChangesOpen(ids),
  }))(this)

  /** Plan's way to a card (ui/plan.ts): selected and flown to on the map behind the page, as a step Back returns from. */
  planGo(nodeId: string) {
    if (!this.backlog.tree.byId.has(nodeId)) return
    this.select(nodeId, true, true)
  }

  /** Plan's Show on map and Edit in Details: the map, as it now stands, with the sheet on Details where `details`. */
  showMap(details = false) {
    setPane('map', !details)
    if (details) { openSheet('details'); focusInPanel(this.details.querySelector<HTMLElement>('.title')) }
  }

  /**
   * Where the view was when Search first previewed a result on the map (search.ts): while it is set the view's moves
   * write no history and no address, and the step a pick then records leaves from here; Escape flies back to it.
   */
  private peekFrom: View | null = null

  /**
   * A preview's flight frames the card's place, which can leave the card under the search: the view is aimed again so
   * the card is whole in the band below the search (top, a viewport y), at the landing's zoom or less, its x kept.
   */
  private peekBelow(id: string, top: number) {
    const i = this.backlog.tree.byId.get(id), a = this.aim
    if (i == null || i <= 0 || !a?.end) return
    const [rx, ry, rw, rh] = this.rectOf(i), [x, , z] = a.end, { w, h } = this.cam
    const t = top - this.stageEl.getBoundingClientRect().top + 16, b = h - 16
    if (b - t < 80) return
    const z2 = Math.min(z, (b - t) / rh, (w - 32) / rw)
    const sx = Math.max(16 + (rw * z2) / 2, Math.min(w - 16 - (rw * z2) / 2, (rx + rw / 2 - x) * z + w / 2))
    const v: View3 = [rx + rw / 2 - (sx - w / 2) / z2, ry + rh / 2 - ((t + b) / 2 - h / 2) / z2, z2]
    this.aimAt(this.where().at(-1)!, () => v)
  }

  private searchHost(): SearchHost {
    return {
      backlog: () => this.findable(),
      here: () => this.contextProduct(),
      phone: () => matchMedia(PHONE).matches,
      go: id => { this.step(id); this.peekFrom = null },
      read: (pid, sid, ev, found) => void this.showSource(pid, sid, ev ? [ev] : [], found ? 'Found' : 'Cited', null),
      change: (pid, seq) => this.showChangeRow(pid, seq),
      peek: (id, top) => {
        if (!this.peekFrom) { this.peekFrom = this.view(); if (this.cam.settled) this.keepFrame(this.where().at(-1)!) }
        this.select(id, true, true, false)
        this.peekBelow(id, top)
      },
      unpeek: () => { const v = this.peekFrom; this.peekFrom = null; if (v) this.goView(v) },
    }
  }

  /** `from`: the quote it opens from (a control, or a quote card's top on the page): its cited line opens there. */
  async openReader(productId: ProductId, ev: Evidence, from?: HTMLElement | number) {
    const y = typeof from === 'number' ? from : from?.getBoundingClientRect().top
    await this.showSource(productId, ev.sourceId, [ev], 'Cited', y ?? null)
  }
  async openSource(productId: ProductId, sourceId: string) { await this.showSource(productId, sourceId, [], 'Cited', null) }

  /** `said` Found: the lines marked are a search's find, not a citation. */
  async showSource(productId: ProductId, sourceId: string, cited: Evidence[], said: 'Cited' | 'Found', anchorY: number | null, inspect: number | null = null) {
    const key = `${productId}/${sourceId}`
    this.teach.read()
    let src = isSample(productId) ? sampleSource(today()) : this.sources.get(key)
    const searching = this.search.isOpen
    try {
      if (!src) { src = await api.source(productId, sourceId); this.sources.set(key, src) }
    } catch { this.notice('Could not load that source.'); return }
    // A search opened while it loaded is what is wanted now: the reader would open over it and take the words typed.
    if (!searching && this.search.isOpen) return
    const opener = document.activeElement as HTMLElement | null
    if (this.reader.hidden) this.readerOpener = { el: opener && opener !== document.body ? opener : null, key: this.focusKey() }
    const st = this.backlog.states.get(productId), title = src.title
    this.readerOf = { productId, sourceId }
    renderReader(this.reader, src, cited, said, () => this.closeReader(), {
      anchorY, refs: st ? citations(st, sourceId) : undefined,
      // A line selected lights what it influenced on the map; a line opened on the map keeps it lit there.
      onPick: (line, refs) => {
        if (line == null || !refs.length) { if (!litNow()?.pinned) this.light(null) }
        else if (!litNow()?.pinned || litNow()!.key.startsWith('ln:')) this.light(lineLit(productId, title, line, refs, false))
        this.citeAddress(productId, sourceId, line)
      },
      openOnMap: (ref, line) => {
        // Taken before the reader and the route go: Back returns to them, at this line (ui/inquiry.ts).
        const inquiry = inquiryNow(this.inq)
        const now = this.backlog.states.get(productId)
        const refs = (now ? citations(now, sourceId).get(line) : null) ?? [ref]
        this.closeReader()
        // The map comes forward from under What opens up? too: the line's cards are what was asked for.
        closeOpens(true)
        // On the map, whatever pane the reader was opened from (a phone's Plan, a 200% pane).
        setPane('map')
        this.light(lineLit(productId, title, line, refs, true))
        this.step(ref.node, inquiry)
      },
      linkOf: (from, to) => {
        const { search } = this.visit, hash = citeHash(productId, { sourceId, from, to })
        return this.host ? `${this.host.link}&${queryOf(search, hash)}` : `${location.origin}${location.pathname}${search}${hash}`
      },
      returnTo: this.renderer.selected > 0 ? this.renderer.data[this.renderer.selected].title : this.where().length > 1 ? this.renderer.data[this.where().at(-1)!].title : null,
      forward: (name => (name ? { name, go: () => this.places.forward() } : null))(this.places.forwardName),
      inspect,
    })
    this.citeAddress(productId, sourceId, cited[0]?.from ?? null, cited[0]?.to)
    this.readerOpened = this.readerCite
    this.reader.hidden = false
    document.body.classList.add('reading')
    // On a desktop the selected card (else the place) eases out from under the reader, whole left of it, smaller where
    // it must be, its top kept (council R23 O5: 1440's reader covered the open item's right third).
    const sel = this.renderer.selected > 0 ? this.renderer.selected : this.where().at(-1)!
    const room = this.reader.getBoundingClientRect().left - this.stageEl.getBoundingClientRect().left - 16
    const [rx, ry, rw] = sel > 0 ? this.rectOf(sel) : [0, 0, 0], { x, y, z, w } = this.cam
    if (sel > 0 && !matchMedia(PHONE).matches && room > 200 && (rx + rw - x) * z + w / 2 > room) {
      const z2 = Math.min(z, (room - 16) / rw)
      this.aimAt(this.where().at(-1)!, () => [rx + rw / 2 + (w / 2 - room / 2 - 8) / z2, ry - ((ry - y) * z) / z2, z2])
    }
    this.reader.querySelector<HTMLElement>('.title')?.focus({ preventScroll: true })
  }

  /** The control that opened the reader, to give focus back to; it may have been rebuilt meanwhile, so the key that finds its successor too. */
  private readerOpener: { el: HTMLElement | null; key: string | null } | null = null

  /**
   * The address names the citation the reader shows (#cite=<product>/<source>/<from>-<to>, after the place's ?in and
   * ?at): copied, it opens the same product, item and reader at that line. No line, no citation in the address.
   */
  private citeAddress(productId: ProductId, sourceId: string, from: number | null, to = from) {
    const hash = from != null ? citeHash(productId, { sourceId, from, to: to ?? from }) : ''
    this.readerCite = hash
    if (this.visit.hash !== hash) this.visit.replace(this.visit.state, this.visit.search, hash)
  }

  /** The line the reader shows, as its #cite=… ('' with none). */
  private readerCite = ''
  /** The citation the reader was opened from, as its #cite=… ('' with none): history keeps it beside the line inspected. */
  private readerOpened = ''
  /** The source the reader shows: its references follow the backlog live (refreshPanels). */
  private readerOf: { productId: ProductId; sourceId: string } | null = null

  closeReader() {
    this.readerCite = ''
    this.readerOpened = ''
    this.readerOf = null
    if (this.visit.hash) this.visit.replace(this.visit.state, this.visit.search, '')
    // What a line lit while it was read goes with the reader, unless it was opened on the map.
    if (litNow() && !litNow()!.pinned) this.light(null)
    this.reader.hidden = true
    document.body.classList.remove('reading')
    const o = this.readerOpener
    this.readerOpener = null
    const back = o?.el?.isConnected ? o.el : o ? (o.key ? this.dock.querySelector<HTMLElement>(o.key) : null) ?? this.details.querySelector<HTMLElement>('.title') : null
    back?.focus({ preventScroll: true })
  }

  /**
   * Where each of your changes was made ("product/seq" of the change a chain of undos starts from): the place and the
   * selection then, by id. Every Undo and Redo of it rests there, also after a reload (kept in this browser).
   */
  private made = new Map<string, Made>(readMade())

  /** Where the change about to be sent is made from, for the move that follows it (followMove). */
  private sentFrom: Made | null = null

  /** The place the view is in and the selection, by id: where a change made now is made from. */
  private madeHere(): Made {
    const { here, selected } = this.view()
    return { here: here ?? null, selected }
  }

  private remember(key: string, m: Made) {
    this.made.set(key, m)
    writeMade(this.made)
  }

  async send(productId: ProductId, req: Parameters<typeof api.change>[1]) {
    if (this.sampleRefused(productId)) return null
    const from = this.madeHere()
    try {
      const c = await this.mine(productId, api.change(productId, req))
      this.remember(`${productId}/${c.seq}`, from)
      this.sentFrom = from
      await this.refreshProduct(productId, c.seq)
      return c
    } catch (e) {
      // What went wrong is said in the Undo notice's place, never over it.
      dropNote()
      if (e instanceof ApiError && e.status === 409) {
        this.notice('That changed while you were looking. It is refreshed: check it and try again.')
        await this.refreshProduct(productId).catch(() => {})
      } else this.notice(e instanceof ApiError ? `Not saved: ${e.message}` : 'Could not reach the server.')
      return null
    }
  }

  /** The undo in flight, till its product is refreshed: Ctrl+Z and Ctrl+Shift+Z pick their change after it (undoKey). */
  private undoing: Promise<void> = Promise.resolve()

  /**
   * Undoes change `seq` where it is shown, for a view that keeps attention in place (What opens up?'s Undo): no notice, no
   * move of the map, no focus taken; the backlog is read again and the view redraws itself.
   */
  async undoInPlace(productId: ProductId, seq: number): Promise<void> {
    if (this.sampleRefused(productId)) return
    try {
      const c = await this.mine(productId, api.undo(productId, seq))
      await this.refreshProduct(productId, c.seq)
    } catch (e) {
      this.notice(e instanceof ApiError && e.status === 409 ? `Change #${seq} is already undone.` : e instanceof ApiError ? `Not undone: ${e.message}` : 'Could not reach the server.')
      await this.refreshProduct(productId).catch(() => {})
    }
  }

  undo(productId: ProductId, seq: number): Promise<void> {
    if (this.sampleRefused(productId)) return Promise.resolve()
    this.undoing = this.undoNow(productId, seq)
    return this.undoing
  }

  private async undoNow(productId: ProductId, seq: number) {
    // The change the chain starts from records where it was made, once: every Undo and Redo of it returns there. A change
    // you did not make here (a groom pass, another tab) records the place its first undo is made from.
    const before = this.model.states.get(productId)?.changes ?? [], target = before.find(x => x.seq === seq)
    const key = `${productId}/${target ? undoRoot(target, before).root.seq : seq}`
    const from = this.made.get(key) ?? this.madeHere()
    // The cards holding where it was made, nearest first: a Redo that drops the card it was made on (an item landing)
    // rests on the nearest of them still on the map, as the Drop did (leave), never on the portfolio.
    const t = this.backlog.tree, holders: string[] = []
    for (const id of [from.here, from.selected]) for (let a = t.parent[t.byId.get(id ?? '') ?? 0] ?? -1; a > 0; a = t.parent[a]) holders.push(t.nodes[a].id)
    try {
      const c = await this.mine(productId, api.undo(productId, seq))
      this.remember(key, from)
      // An undone or redone Mark done or Drop says so in the notice at once, offering the step back (Redo, then Undo): the
      // product as shown holds the change `c` undid, which names the chain's first change.
      const st = this.model.states.get(productId)
      if (st) noteUndid(productId, c, st, (p, s) => void this.undo(p, s))
      await this.refreshProduct(productId, c.seq)
      // The card it changed: the selection then where the change touched it, else the first card it touched.
      const now = this.backlog.tree, touched = cardsTouched(productId, [c]).filter(id => (now.byId.get(id) ?? 0) > 0)
      // A replay keeps the map on its step: the undo is seen on the live map once it ends.
      if (!this.deck.active) this.restAfterChange(from, from.selected && touched.includes(from.selected) ? from.selected : touched[0] ?? null, holders)
      // Focus moves to the row now holding the change (an undo folds into the row of the change it undoes), on its own
      // Undo (which redoes), so the change just made is where the keyboard is.
      const row = rowOf(this.log, productId, c.seq)
      // Where the log is out of sight (a phone's sheet or a short screen on Details), focus goes to the restored card's
      // heading in Details, or on a phone with the sheet folded to the grip that names it: never to the page.
      // An undo or redo made from the notice keeps focus on the notice's button, which now takes the step back.
      const redo = row?.querySelector<HTMLElement>('[data-act="undo"]') ?? row
      if ($('undo-note').contains(document.activeElement)) { /* stays */ }
      else if (redo?.getClientRects().length) focusInPanel(redo, row!)
      else if (matchMedia(PHONE).matches && !sheetState().open) focusGrip()
      else focusInPanel(this.details.querySelector<HTMLElement>('.title'))
    } catch (e) {
      dropNote()
      if (e instanceof ApiError && e.status === 409) {
        this.notice(`Change #${seq} is already undone. The log is refreshed.`)
        await this.refreshProduct(productId).catch(() => {})
      } else this.notice(e instanceof ApiError ? `Not undone: ${e.message}` : 'Could not reach the server.')
    }
  }

  /**
   * The one rest after a change that moves or removes a card (Mark done, Drop, a move, Reopen, Undo, Redo): the view
   * rests on a landing, never a free pan. That is the landing the change was made from (`from`), where it is still on the
   * map and holds the card; else the landing of the card's column, as its link ?in=<column>&at=<card> frames it. The
   * card is selected and revealed in it. A card gone from the map (dropped) leaves the place it was made from, or the
   * nearest of `holders` (the cards that held it, nearest first) still on the map.
   */
  private restAfterChange(from: Made, card: string | null, holders: string[] = []) {
    const t = this.backlog.tree, c = card ? t.byId.get(card) ?? -1 : -1, was = from.here ? t.byId.get(from.here) ?? -1 : 0
    const holds = (p: number, i: number) => p === 0 || p === i || t.isAncestor(p, i)
    const place = c > 0
      ? (was >= 0 && holds(was, c) ? was : this.columnOf(c))
      : was >= 0 ? was : holders.map(id => t.byId.get(id) ?? -1).find(k => k > 0) ?? 0
    const s = from.selected ? t.byId.get(from.selected) ?? -1 : -1
    this.restOn(place, c > 0 ? c : s > 0 && holds(place, s) ? s : -1)
  }

  /** The horizon column card i stands in (a product's This week, Done), or i itself where it is in none. */
  private columnOf(i: number): number {
    const t = this.backlog.tree
    for (let a = i; a > 0; a = t.parent[a]) if (t.nodes[a].cell) return a
    return i
  }

  /**
   * The view goes to place `place` (0 the portfolio) framed as its link frames it, card `at` selected (-1 none), as a step
   * Back returns from; with `drop` (a minimap move) the visits at or below the place it lands on are behind it.
   */
  private restOn(place: number, at: number, from = this.view(), drop = false) {
    const t = this.backlog.tree
    // The card selected is drawn where the view rests, its name on the map: a card inside an epic, folded at its column's
    // landing, rests on the epic's landing (Show on the queue framed This week: none of its words drawn, the ring on
    // "Sync you can trust").
    if (at > 0 && place > 0) { const holder = t.parent[at]; if (holder !== place && t.nodes[holder].kind === 'epic' && t.isAncestor(place, holder)) place = holder }
    this.upTo = null
    this.ensureFor(place)
    const f = this.linkFrame(place, at)
    this.renderer.selected = at
    const [x, y, z] = this.aimAt(f.node, f.view, { over: at })
    this.places.record(from, { x, y, z, selected: at > 0 ? this.backlog.data[at].id : null, here: f.node > 0 ? this.backlog.data[f.node].id : null }, drop)
    this.refreshPanels()
  }

  /**
   * The frame a link ?in=<place>&at=<at> opens, and the card that is then the place: the place's landing (a product or
   * an epic named outright, as a search pick is), the `at` card inside it revealed by the least pan, never moved so stage
   * shows past an edge of the place where it is larger than the map (logic.ts keepOver). Where the place lands on a card
   * inside it that does not hold `at` (a phone lands a column on its first card), the `at` card's own frame. The
   * portfolio (0) is its fit, the product holding `at` revealed.
   */
  private linkFrame(place: number, at: number): { node: number; view: () => [number, number, number] } {
    const t = this.backlog.tree
    // The cards by id (ref): the frame is worked out again on whatever layout is shown when it is asked.
    const reveal = (node: number, land: (n: number) => [number, number, number], card: number) => {
      const n = this.ref(node), c = this.ref(card)
      return () => {
        const k = n(), j = c(), l = land(k)
        return j > 0 && j !== k ? keepOver(revealView(this.rectOf(j), l, this.stage()), l, this.rectOf(k), this.stage()) : l
      }
    }
    if (place <= 0) return { node: 0, view: reveal(0, () => this.portfolioView(), at > 0 ? this.chain(at)[1] : -1) }
    const kind = t.nodes[place].kind, named = kind === 'product' || kind === 'epic', node = this.landing(place, named).node
    if (at > 0 && at !== node && !t.isAncestor(node, at) && t.isAncestor(place, at)) return this.linkFrame(at, at)
    return { node, view: reveal(node, k => this.landing(k, named && node === place).view, at > 0 && t.isAncestor(node, at) ? at : -1) }
  }

  /**
   * After the user's own move, Mark done or Reopen (details.ts), on the new layout: the view rests on the landing the
   * change was made from where it still holds the card, else on the card's column (restAfterChange), the card selected.
   */
  /** Card `node` where it is drawn now: itself, or the card holding it; in stage px. */
  private drawnAt(node: string): Rect | null {
    const r = this.renderer, t = this.backlog.tree, k = t.byId.get(node)
    if (k == null) return null
    const at = r.inner(t.parent[k]) > 0.5 ? k : r.rep(k)
    return at > 0 ? (r.screenRect(at) as Rect) : null
  }

  followMove(nodeId: string) {
    // With a route laid out, the view stays on it: the route goes on from where it now starts (ui/follow.ts refreshFollow).
    const on = followOn()
    if (on) { this.select(on.node); return }
    // Under What opens up? attention stays on the work it released: the map does not fly to Done behind it.
    if (opensOn()) return
    this.restAfterChange(this.sentFrom ?? this.madeHere(), nodeId)
  }

  /**
   * Before card `nodeId` leaves the map (Drop): once it has, the view rests on the landing it was dropped from, or where
   * that was the card itself on the nearest card that held it and is still there (restAfterChange), as a step Back can
   * return from; never left on the empty room it took.
   */
  leave(nodeId: string): () => void {
    const t = this.backlog.tree, ids: string[] = [], from = this.madeHere()
    for (let a = t.parent[t.byId.get(nodeId) ?? 0] ?? 0; a > 0; a = t.parent[a]) ids.push(t.nodes[a].id)
    return () => this.restAfterChange(from, null, ids)
  }

  /** Ctrl+Z: undoes your latest change in the products the log shows (core/undo.ts keyUndoTarget); with `redo`, redoes your last undo. */
  private undoKey(redo: boolean) {
    // A quick Ctrl+Shift+Z after Ctrl+Z redoes that undo, not the change before it: it waits for the undo's refresh.
    void this.undoing.then(() => this.undoKeyNow(redo))
  }

  private undoKeyNow(redo: boolean) {
    const pid = this.contextProduct()
    const logs = [...this.model.states.values()].filter(st => !pid || st.product.id === pid).map(st => ({ productId: st.product.id, changes: st.changes }))
    const t = keyUndoTarget(logs, redo)
    if (t) void this.undo(t.productId, t.seq)
    else this.notice(redo ? 'Nothing to redo.' : 'Nothing of yours to undo here.')
  }

/** The model the map lays out: the live one, with a replayed product as the log stood at the replay's step. */
  private shownModel(): Backlog {
    const r = this.replayed
    if (!r) return this.model
    if (r.of !== this.model || !r.bl) { r.bl = buildBacklog(this.model.products, new Map(this.model.states).set(r.pid, r.st), today(), null, null, 'folded', false, this.history); r.of = this.model }
    return r.bl
  }

  /**
   * Shows product `pid` on the map as `st` (a replay's step; null: live again), the view kept where it is as for any live
   * change; `changes` (taken from `was`) are marked as they land.
   */
  private async showFold(pid: ProductId, st: ProductState | null, changes: Change[], was: ProductState | null) {
    const marked = was && changes.length ? this.marks.capture(changes, was) : null
    if (marked) for (const q of quietCards(pid, changes)) this.quiet.add(q)
    this.replayed = st ? { pid, st } : null
    this.renderer.solo = !!st
    await this.relayout(false)
    marked?.()
  }

  /** Products whose first plan is arriving in a pass still going: told whole when it ends (passEnded). */
  private firstPlans = new Set<ProductId>()

  /**
   * A pass has ended: where it made a product's first plan, its story is told now, as the whole pass left the product,
   * on the map it describes; true when told, so no chip offers it too. Elsewhere (another product, a route, history) the
   * chip offers its review as for any pass.
   */
  private passEnded(r: Run): boolean {
    if (!this.firstPlans.delete(r.productId)) return false
    const st = this.model.states.get(r.productId)
    if (!st || this.productHere() !== r.productId || sceneNow() !== 'map') return false
    return this.story.open(st, 'first')
  }

  /** Replays a product's changes `seqs` (a groom pass) on the map, from the log folded to just before them. */
  replay(productId: ProductId, seqs: number[]) {
    const st = this.model.states.get(productId)
    if (st) void this.deck.start(replayOf(st, seqs, `${st.product.name}: groom pass`))
  }

  addMaterial(productId: ProductId | null) {
    if (productId && this.sampleRefused(productId)) return
    addMaterialDialog(this.model.products.filter(p => !isSample(p.id)), productId, id => void this.refreshProduct(id), t => this.notice(t))
  }

  /**
   * Move product, then a notice whose Undo moves it back to the place it left (a swap swaps back). A move is no change
   * of a product's log: its notice stands outside the log's undo and redo (seq -1 matches no change).
   */
  moveProduct(productId: ProductId) {
    if (this.sampleRefused(productId)) return
    const p = this.model.products.find(x => x.id === productId)
    if (!p) return
    const back = (from: number, to: number) => {
      undoNotice({ did: 'Moved', title: p.name, tail: `to place ${to + 1}`, next: null }, productId, -1, () => {
        api.moveProduct(productId, from).then(() => this.notice(`Moved "${p.name}" back to place ${from + 1}.`), e => this.notice(e instanceof ApiError ? e.message : 'Could not reach the server.'))
      })
    }
    moveProductDialog(p, this.model.products, back)
  }

  /** Says `text` in the map's notice for `ms` (the ceiling's says why a zoom stopped for less: CEILING_MS). */
  notice(text: string, ms = 7000) {
    const el = $('notice')
    el.textContent = text
    el.hidden = false
    clearTimeout(this.noticeTimer)
    this.noticeTimer = window.setTimeout(() => { el.hidden = true }, ms)
  }
  /** The pill on the map naming what is kept lit (a pinned footprint, a line opened on the map), with its Clear. */
  private readonly litPill = h('div', { id: 'lit-pill', class: 'float', role: 'status', hidden: true })

  light(lit: Lit | null) {
    if (!this.litPill.isConnected) this.stageEl.append(this.litPill)
    setLitState(lit, this.litPill, () => this.light(null))
    // Finished work folded into Done is not drawn: its shelf is lit for it, so the lit cards add up to the count (rank 14).
    const t = this.backlog.tree, folded = !!lit?.finished.some(id => !t.byId.has(id))
    this.renderer.setLit(lit ? new Set([...lit.ids, ...(folded ? [lit.shelf] : [])]) : null)
    this.dirty = true
  }

  /** What source `sourceId` became, the first plan's page (ui/story.ts), from Material at any time. */
  tellStory(productId: ProductId, sourceId: string) {
    const st = this.model.states.get(productId)
    if (!st) return
    // The story takes the map: a phone's sheet folds, a 200% pane gives way to the map, and the view goes to the product.
    if (matchMedia(PHONE).matches && sheetState().open) snapSheet('peek')
    if (pane() !== 'map') setPane('map')
    if (this.productHere() !== productId) this.fly(productNodeId(productId), false)
    this.story.open(st, 'again', [sourceId])
  }

  /**
   * Why (W): the item's page (ui/itempage.ts; Astra 6.3 review 4, proposal E): how it entered the plan as one composed
   * page over the map and the inspector, every quote once, the card and Details it explains under it. The item is
   * selected first, so Close returns to it selected where the map left it.
   */
  why(nodeId: string) {
    const i = this.backlog.tree.byId.get(nodeId), d = i != null ? this.backlog.data[i] : null
    if (i == null || !d?.itemId) return
    if (this.renderer.selected !== i) this.select(nodeId)
    this.itemPage.open(nodeId)
  }

  /** The view, the phone sheet's height and the pane a scene (a route, history) was entered from: leaving returns to them. */
  private sceneFrom: { view: View; sheet: Snap | null; pane: Pane } | null = null

  /** The item card `nodeId` names, with its product's state; null for any other card. */
  private itemAt(nodeId: string) {
    const t = this.backlog.tree, i = t.byId.get(nodeId), d = i != null ? this.backlog.data[i] : null
    const st = d?.productId ? this.backlog.states.get(d.productId) : undefined, it = st?.items.find(x => x.id === d?.itemId)
    return i != null && st && it ? { i, st, it } : null
  }

  /** Follow blockers within the item's product; across products, the chain is What opens up? item by item (rank 12). */
  follow(nodeId: string, across = false) {
    if (across) { this.opens(nodeId); return }
    const at = this.itemAt(nodeId)
    if (!at) return
    // The route takes the map (ui/stage.ts): from a pane over it (a phone's Plan, a 200% pane) the map comes forward, and
    // a phone's sheet folds before the route is drawn, so no line or stop lies over the inspector (Astra 6.3 review 2, flaw 3).
    // What opens up? is the same scene: entering the route ends it.
    const entered = !followOn()
    if (entered) enterScene('route', keep => { closeOpens(true); closeFollow(keep) })
    // The item followed from is the selection, so Details shows it beside the route.
    if (this.renderer.selected !== at.i) this.select(nodeId, false, false, false)
    const shown = this.routeShown(openFollow({
      stage: this.stageEl, ctx: this, cover: matchMedia(PHONE).matches,
      rect: node => this.drawnAt(node),
      fit: (nodes, panel) => this.fitRoute(nodes, panel),
      changed: () => { this.dirty = true },
    }, { st: at.st, it: at.it }))
    // Nothing to follow (it said so), or the same route again put it away: back to where it was entered from.
    if (!shown) leaveScene('route')
  }

  /**
   * A route drawn: its entry keeps it as it is, for Back and Forward to return to (zoom/places.ts note). One put back by
   * Back or Forward is that entry's kept investigation already, its picked card still to come: noting it bare would lose
   * the card for the next return (Exit, then Forward, after a Back and Forward over the forecast).
   */
  private routeShown(shown: boolean) {
    if (shown && !this.restoring) this.places.note(inquiryNow(this.inq))
    return shown
  }

  /** Putting an entry's investigation back (Back, Forward): a route it opens is no new entry. */
  private restoring = false

  /** The pane up when a route was left by its own Exit: the Back that leaving is keeps it. */
  private leftRouteIn: Pane | null = null

  /**
   * What opens up? (ui/opens.ts) for item card `nodeId`: a composition over the receded map, which never moves; the item
   * is the selection, so Details shows it beside. Again, puts it away.
   */
  opens(nodeId: string) { this.opensWith(nodeId, null) }

  /** What opens up? for item card `nodeId`, offering to undo `done`, its completion (a notice's Show), where it is finished. */
  private opensWith(nodeId: string, done: { pid: ProductId; seq: number } | null) {
    const at = this.itemAt(nodeId)
    if (!at) return
    // A route scene (ui/stage.ts): it takes the map, a phone's sheet folds, and leaving returns to the view, sheet and
    // pane it was entered from. Entering it ends Follow blockers, or history, first.
    if (!opensOn()) enterScene('route', keep => { closeFollow(true); closeOpens(keep) })
    if (this.renderer.selected !== at.i) this.select(nodeId, false, false, false)
    const shown = this.routeShown(openOpens({ stage: this.stageEl, ctx: this, cover: matchMedia(PHONE).matches, changed: () => { this.dirty = true } }, { st: at.st, it: at.it }, done))
    if (!shown) leaveScene('route')
  }

  /**
   * Flies to the view that fits the route's cards in the map's clear part beside its panel (`panel`, stage px), at most
   * 320 px a card so none opens into its face. The place is the deepest card holding them all.
   */
  private fitRoute(nodes: string[], panel: Rect) {
    const ids = () => {
      const tt = this.backlog.tree
      return nodes.map(n => tt.byId.get(n)).filter((k): k is number => k != null && k > 0)
    }
    const ks = ids()
    if (!ks.length) return
    const anchor = ks.reduce((a, k) => this.backlog.tree.lca(a, k))
    this.aimAt(anchor, () => {
      const rs = ids().map(k => this.rectOf(k))
      if (!rs.length) return [this.cam.x, this.cam.y, this.cam.z]
      const x0 = Math.min(...rs.map(r => r[0])), y0 = Math.min(...rs.map(r => r[1]))
      const u: Rect = [x0, y0, Math.max(...rs.map(r => r[0] + r[2])) - x0, Math.max(...rs.map(r => r[1] + r[3])) - y0]
      const widest = Math.max(...rs.map(r => r[2]))
      return fitView(u, clearAreas(this.cam.w, this.cam.h, [...this.overlays(), panel]), this.cam.w, this.cam.h, 320 / widest)
    })
  }

  /** The page y of card `node`'s quote card at stage y `sy` (its first with null): where the reader opens that line. */
  private quoteTop(node: string, sy: number | null): number | undefined {
    const qs = this.renderer.quoteRects(node), q = sy == null ? qs[0] : qs.find(r => sy >= r[1] && sy <= r[1] + r[3])
    return q ? this.stageEl.getBoundingClientRect().top + q[1] : undefined
  }

  /** The item card W lays the trail out for: the selection, else an open item the view is in. */
  private whyTarget(): string | null {
    const r = this.renderer, i = r.selected > 0 ? r.selected : this.where().at(-1)!
    const d = i > 0 ? r.data[i] : null
    return d && (d.kind === 'item' || d.kind === 'epic') && d.itemId ? d.id : null
  }

  /** How long the ceiling's notice shows, in ms: it read as sticky after one mis-pinch at 8 s (390, round twenty-one). */
  private static readonly CEILING_MS = 4000

  /**
   * On a phone or at 200% the map's notice docks over the map's top (style.css): where the view rests on a landing whose
   * place's top it would cover, the landing moves down under it while it shows, and back as it goes (320 ?in=i:harbor:e-sync with
   * a link's card gone: the two-line notice lay over "Sync you can trust" for seven seconds). A view moved since its
   * landing is left where it is. A link's place, opened at once, makes its room at once; a flight on its way to a landing
   * (a zoom held back to where it began) is aimed again at the room; any other eases there. A wheel held at the ceiling
   * moves nothing, so it makes room at once (200%: the notice cut "This week" in half while the wheel had turned in the
   * last 250 ms). With a finger or the mouse down, the minimap dragged or a zoom easing in, what is under them stays: the
   * room is made, or given back, once the view rests (settle; a tap that dismissed the notice left the view 25 px down).
   */
  private noticeRoom() {
    const a = this.aim
    if (!a || !this.world) return
    if (this.pointers > 0 || this.miniFrom || this.cam.zooming) { this.noticeDue = true; return }
    const flying = this.cam.flying && a.flight === this.cam.flight
    if (!flying && !this.atAim()) return
    this.roomed = a
    const v = this.viewOf(a)
    if (Math.abs(v[1] - a.end[1]) * v[2] < 0.5) return
    if (a.address && !flying) { this.cam.set(...v); a.end = v } else { a.end = this.flyToView(v, App.PAGE_MS); a.flight = this.cam.flight }
    this.dirty = true
  }
  /** The aim the notices' room was last worked out for (noticeRoom): a landing reached since makes it on arrival (settle). */
  private roomed: Aim | null = null
  /** The notice showed or went while the view could not move: noticeRoom runs once the view rests (settle). */
  private noticeDue = false
  /** The notice shows docked over the map's top (a phone, 200%), where a landing makes room for it. */
  private noticeDocked(): boolean {
    const el = $('notice')
    return !el.hidden && el.parentElement === this.stageEl
  }

  /**
   * View v moved up so card i ends 6 px above the Undo notice floating over the map's foot, where the notice lies over
   * it and the card stays whole on the map (200%: an undo's notice covered the foot of the card it restored).
   */
  private overNote(i: number, v: [number, number, number]): [number, number, number] {
    const el = $('undo-note')
    if (el.hidden || el.parentElement !== this.stageEl) return v
    const s = this.stageEl.getBoundingClientRect(), n = el.getBoundingClientRect(), [x, y, w, hh] = this.rectOf(i), [cx, cy, z] = v
    // Its foot chip's room too (a link leaving its foot): the chip keeps its slot under the card, never moved into it. (A
    // phone's open item drawn tall ends above the notice by itself: render.ts tallItem.)
    const left = (x - cx) * z + this.cam.w / 2, top = (y - cy) * z + this.cam.h / 2, foot = top + hh * z, below = this.renderer.roomBelow(i)
    if (left > n.right - s.left || left + w * z < n.left - s.left || foot < n.top - s.top - below) return v
    const need = Math.min(foot - (n.top - s.top - below), top - 6)
    return need > 0 ? [cx, cy + need / z, z] : v
  }

  /** View v moved down so the notice docked over the map's top, while it shows, ends 6 px above card i's top (or its top link's chip). */
  private underNotice(i: number, v: [number, number, number]): [number, number, number] {
    const el = $('notice')
    if (el.hidden || el.parentElement !== this.stageEl) return v
    const [, y, z] = v, top = (this.rectOf(i)[1] - y) * z + this.cam.h / 2, need = el.offsetHeight + this.renderer.roomAbove(i) - top
    return top < -1 || need <= 0 ? v : [v[0], y - need / z, z]
  }

  // ----- panels -----

  /** The product the log and "Add material" are about: the selection's, else the one the view is inside. */
  contextProduct(): ProductId | null {
    const r = this.renderer
    const d = r.data
    if (r.selected > 0 && d[r.selected].productId) return d[r.selected].productId
    const here = this.where()
    for (let k = here.length - 1; k >= 0; k--) if (d[here[k]].productId) return d[here[k]].productId
    return null
  }

  /** A population of the brief in a desktop's inspector at the portfolio (an aggregate row's), or its products again (null; ui/population.ts). */
  population(kind: Aggregate | null) {
    const on = kind != null
    setPopulation(kind)
    if (on && !inspectorShown()) toggleInspector()
    this.refreshPanels()
    this.briefBand.update(this.bandHere())
    if (on) this.details.querySelector<HTMLElement>('.population-item')?.focus({ preventScroll: true })
  }

  refreshPanels() {
    const r = this.renderer
    // The trail on the map belongs to the card it was laid out for: another selection puts it away.
    const kept = this.focusKey()
    const shown = r.selected > 0 ? r.data[r.selected] : this.where().length > 1 ? r.data[this.where().at(-1)!] : null
    renderDetails(this.details, this, shown)
    // The desktop's dock shows by itself for a card deeper than a product (ui/inspector.ts).
    inspectorFor(shown)
    this.briefBand.update(this.bandHere())
    // A phone's Plan reads the same card (ui/plan.ts), so it and the map never disagree.
    renderPlan($('plan'), this, shown)
    // An open reader names each card a line supports as it is now (a live rename, move or undo), its words untouched.
    const read = this.reader.hidden ? null : this.readerOf, rst = read && this.backlog.states.get(read.productId)
    if (read && rst) readerRefs(citations(rst, read.sourceId))
    this.itemPage?.refresh()
    this.refreshLog()
    this.refreshBar()
    this.announce()
    this.restoreFocus(kept)
  }

  /** Where focus is in the dock, as a selector that finds the same control after the panels are rebuilt; null when focus is elsewhere. */
  private focusKey(): string | null {
    const a = document.activeElement as HTMLElement | null
    if (!a || !this.dock.contains(a)) return null
    // A log row is one product's change: its number alone would find another product's row with the same number.
    const row = a.closest<HTMLElement>('li[data-seq]')
    const attr = (k: string) => (a.dataset[k] != null ? `[data-${k}="${CSS.escape(a.dataset[k]!)}"]` : '')
    // A quote is its product, source and lines: two quotes from one source are told apart.
    const own = a.dataset.act ? attr('act') : a.dataset.node ? attr('node') : a.dataset.source ? `${attr('product')}${attr('source')}${attr('lines')}` : a.classList.contains('title') ? '.title' : ''
    return `${row ? `li[data-product="${CSS.escape(row.dataset.product ?? '')}"][data-seq="${row.dataset.seq}"] ` : ''}${own || '.title'}`
  }

  /**
   * Puts focus back on the control it was on before a rebuild, or on the one that replaced it (Mark done
   * becomes Reopen), or on the Details heading: never on the page itself.
   */
  private restoreFocus(key: string | null) {
    if (!key) return
    const a = document.activeElement
    if (a && a !== document.body && a.isConnected) return
    const swap: Record<string, string[]> = { done: ['reopen'], 'done-anyway-confirm': ['reopen'], drop: ['reopen'], reopen: ['done', 'done-anyway'] }
    const act = /\[data-act="([^"]+)"\]$/.exec(key)?.[1]
    const el = this.dock.querySelector<HTMLElement>(key) ?? (act && swap[act] ? this.dock.querySelector<HTMLElement>(swap[act].map(a => `[data-act="${a}"]`).join()) : null) ?? this.details.querySelector<HTMLElement>('.title')
    el?.focus({ preventScroll: true })
  }

  private refreshLog() {
    const pid = this.contextProduct()
    const bl = this.backlog
    const entries: LogEntry[] = []
    for (const p of bl.products) {
      // The sample's changes are its own: listed inside it, never among your recent changes (review 2, rank 13).
      if (pid ? p.id !== pid : isSample(p.id)) continue
      const st = this.model.states.get(p.id)
      if (st) for (const change of st.changes) entries.push({ productId: p.id, productName: p.name, change, state: st })
    }
    entries.sort((a, b) => b.change.at.localeCompare(a.change.at) || b.change.seq - a.change.seq)
    $('log-title').textContent = pid ? `Changes in ${bl.products.find(p => p.id === pid)?.name ?? ''}` : 'Recent changes'
    const kept = this.focusKey()
    renderLog(this.log, this, entries.slice(0, 60), !pid)
    rewindControl($('log-title'), pid ? this.model.states.get(pid) ?? null : null, Date.now(), st => void this.deck.start(rewindReplay(st, Date.now()), true))
    this.restoreFocus(kept)
    this.lightRows()
  }

  /**
   * A row a live change just added is marked `fresh`: a bright edge at its left and a faint wash, fading over three seconds; a rebuilt
   * log picks the fade up where it was. Under reduced motion the row is only marked, for the fade's length.
   */
  private lightRows() {
    const now = performance.now(), motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const [key, t] of this.freshRows) {
      if (now - t > ROW_GLOW_MS) { this.freshRows.delete(key); continue }
      const [pid, seq] = key.split('/')
      const row = this.log.querySelector<HTMLElement>(`li[data-product="${CSS.escape(pid)}"][data-chain~="${seq}"]`)
      if (!row) continue
      row.classList.add('fresh')
      window.setTimeout(() => row.classList.remove('fresh'), ROW_GLOW_MS - (now - t))
      if (!motion) continue
      const lit = { boxShadow: `inset 2px 0 0 ${see(COLORS.title, 0.9)}`, backgroundColor: see(COLORS.title, 0.07) }
      const glow = row.animate([lit, { ...lit, offset: 0.4 }, { boxShadow: `inset 2px 0 0 ${see(COLORS.title, 0)}`, backgroundColor: see(COLORS.title, 0) }], { duration: ROW_GLOW_MS, easing: 'ease-in' })
      glow.currentTime = now - t
    }
  }

  private refreshBar() {
    // Once there are products, Add material is the header's main action and New product a quiet one (Astra 6.3, flaw 9).
    // At depth (a column, an epic, an item) or with a scene up, the question is about the work in view: the global action
    // recedes to a quiet one, so the next useful action there is the brightest (Astra 6.3 review 2, rank 19).
    const any = this.model.products.length > 0, deep = this.where().length > 2 || sceneNow() !== 'map'
    document.documentElement.dataset.depth = deep ? 'deep' : 'top'
    $<HTMLButtonElement>('btn-material').disabled = !any
    $('btn-material').classList.toggle('primary', any && !deep)
    $('btn-product').classList.toggle('primary', !any)
    // Back climbs back through the visit, or up a level when the visit has nowhere further back; Forward only after a Back.
    if (this.places) {
      $<HTMLButtonElement>('btn-back').disabled = !this.places.canBack(this.view().here ?? null) && this.where().length <= 1
      $<HTMLButtonElement>('btn-forward').disabled = !this.places.canForward
      backNamed($('btn-back'), this.places.backName)
    }
    // Fit says what it will show: the product the view is in, or everything. Off the map (a phone's grip row, the
    // toolbar) its visible words say so too ("Fit product", "Fit all"), and its accessible name begins with them; in
    // the open sheet's top row, beside the tabs and Map, it keeps to "Fit".
    if (this.world) {
      const fit = $('zoom-fit'), product = !!this.fitTarget(), home = document.documentElement.dataset.zoom
      // On a portfolio read by width it is two deliberately different acts (fitWords): Overview, every product whole, and
      // from there Read teams, back to the cards at the size they read at.
      const turn = product || this.where().length > 1 ? null : this.overviewView()
      const said = turn ? fitWords(this.viewAt(turn)) : null
      const words = said ? said.words : home === 'bar' || (home === 'sheet' && !sheetState().open) ? (product ? 'Fit product' : 'Fit all') : 'Fit'
      // Never "show" in its name: voice control and getByRole('button', { name: 'Show' }) took it for a notice's Show.
      const say = said ? said.say : `${words}: ${product ? 'the whole product in view' : 'everything in view'}`
      if (fit.textContent !== words) fit.textContent = words
      if (fit.getAttribute('aria-label') !== say) { fit.setAttribute('aria-label', say); fit.title = say }
      // Where it would do nothing (the whole portfolio shown, nothing selected) it is off, as Back is (council R23 O7).
      ;(fit as HTMLButtonElement).disabled = !turn && !product && !this.view().selected && this.viewAt(this.portfolioView())
    }
  }

  private afterDraw() {
    const r = this.renderer
    const path = this.where().join(',')
    if (path !== this.herePath) {
      this.herePath = path
      this.briefBand.update(this.bandHere())
      const at = this.where(), last = r.data[at.at(-1)!]
      this.teach.placed(at.length - 1)
      if (last?.kind === 'item' && last.quotes.length) this.teach.opened()
      const crumbs = $('crumbs')
      crumbs.replaceChildren(...this.where().flatMap((i, k) => [
        k ? h('span', { class: 'sep', 'aria-hidden': 'true' }, '/') : null,
        h('button', { class: 'crumb', type: 'button', 'data-node': r.data[i].id, onclick: () => this.crumb(i) }, i === 0 ? 'Portfolio' : r.data[i].title),
      ]).filter((x): x is HTMLElement => !!x))
      fitCrumbs()
      if (r.selected <= 0) this.refreshPanels()
      else { this.refreshLog(); this.announce() }
    }
    // A column that is the place, and what the grip names, says where its neighbours are (ui/layout.ts showPeers): read off the
    // tree drawn, which where() names too, never the model a live change is still being laid out from (a card dropped or
    // added there threw here, and the frame loop stopped).
    const here = this.where().at(-1) ?? 0, t = r.tree
    showPeers(here > 0 && t.nodes[here].cell && (r.selected <= 0 || r.selected === here) ? t.children[t.parent[here]].map(c => ({ tone: r.data[c].tone, name: r.data[c].title, here: c === here })) : [])
    if (this.cam.settled) this.refreshBar()
    const on = r.selected > 0 ? r.data[r.selected] : r.data[here]
    this.host?.state({
      crumbs: this.where().map((i, k) => ({ id: r.data[i].id, title: k ? r.data[i].title : 'Portfolio' })),
      product: on.itemId ? on.productId : this.productHere(), item: on.itemId,
    })
    this.below.show(this.belowNow())
    if (this.cam.settled) {
      const ov = this.where().length === 1 ? this.overviewView() : null, on = !!ov && this.viewAt(ov)
      if (on !== this.overviewShown) { this.overviewShown = on; this.briefBand.update(this.bandHere()) }
    }
    const pid = this.productHere()
    this.firstRun.show(pid && !this.deck?.active ? this.backlog.states.get(pid) ?? null : null)
    this.story.keep(pid)
    this.itemPage.keep(r.selected > 0 ? r.data[r.selected].id : null)
  }

  /** The product the view is in, or null at the portfolio. */
  private productHere(): ProductId | null {
    const p = this.where()[1]
    return p ? this.backlog.data[p]?.productId ?? null : null
  }

  /** The sample refuses every change: nothing in it is saved. Says so, and returns true, for the sample's id. */
  private sampleRefused(pid: ProductId): boolean {
    if (!isSample(pid)) return false
    this.notice('This is the sample: nothing in it is saved. Remove sample is in its Details.')
    return true
  }

  /**
   * Shows the sample (on) and goes into it, its plan's sentences beside its cards; or takes it off the map, back to the
   * portfolio. It lives in this browser only (sample.ts).
   */
  async sample(on: boolean) {
    showSample(on)
    if (!on && this.productHere() === SAMPLE_ID) this.home()
    await this.loadAll()
    if (!on) { this.notice('The sample is off the map. Explore a sample meeting brings it back.'); return }
    this.fly(`p:${SAMPLE_ID}`)
    const st = this.model.states.get(SAMPLE_ID)
    if (st) this.story.open(st, 'sample')
  }

  /**
   * A crumb clicked: the Portfolio's goes home; an ancestor's steps up to it in place, as Escape and Fit do (Places.climbed),
   * so Back climbs on above it, never down again into the place left (from Persist, the Harbor Notes crumb, then Back:
   * Persist), and Forward comes down to it again; the place's own frames it again. In a page it is a step, as every place
   * a person opens there is: the page's Back returns to the place left.
   */
  private crumb(i: number) {
    const here = this.where(), k = here.indexOf(i), up = k >= 0 && k < here.length - 1
    if (up && this.host) this.places.record(this.view())
    else if (up && i > 0) this.places.climbed(this.view())
    if (i === 0) { this.home(!this.host); return }
    this.fly(this.backlog.data[i].id, false, !up)
  }

  /** The map's name and live line: the place it is in and the selected card, in words. */
  private announce() {
    const r = this.renderer
    if (!r.tree) return
    const place = this.where().map(i => (i === 0 ? 'Portfolio' : r.data[i].title)).join(', ')
    const sel = r.selected > 0 ? r.data[r.selected] : null
    const text = `In ${place}. ${sel ? `Selected: ${sel.title}, ${cardWords(sel)}.` : 'Nothing selected.'}`
    this.canvas.setAttribute('aria-label', `Backlog map, in ${place}. Arrow keys move between cards, Enter goes in, Escape goes out.`)
    if (text !== this.said) { this.said = text; this.status.textContent = text }
  }

  /**
   * An arrow key on the map: with a card selected, its sibling that way; with nothing selected, or the
   * selected card being the place the view is in, the first card inside it; on an open item with nothing selected, the
   * item's sibling that way, as from the item selected. The view follows a card that is off screen.
   */
  private arrow(dir: Dir) {
    const r = this.renderer, tree = this.backlog.tree, rect = this.world.rect
    const place = this.where().at(-1)!
    const start = r.selected > 0 ? r.selected : this.isLeaf(place) ? place : -1
    const into = start <= 0 ? place : start === place && tree.children[place].length ? place : -1
    const slots = (ids: number[]): Slot[] => ids.map(i => ({ i, x: rect[i * 4], y: rect[i * 4 + 1], w: rect[i * 4 + 2], h: rect[i * 4 + 3] }))
    // Only cards that are drawn can be selected: a card inside one too closed to show it stands for its drawn holder.
    const drawn = (i: number) => r.inner(tree.parent[i]) > 0.5
    let from = start
    if (into < 0) while (from > 0 && !drawn(from)) from = tree.parent[from]
    // A selection out of sight: the first arrow selects the drawn card holding it, so the ring is seen before moving on.
    if (into < 0 && from !== start) { if (from > 0) this.select(this.backlog.data[from].id); return }
    const cards = { rect: (i: number) => this.rectOf(i), children: (i: number) => tree.children[i], parent: (i: number) => tree.parent[i], column: (i: number) => !!tree.nodes[i].cell, product: (i: number) => tree.nodes[i].kind === 'product' }
    let next = into >= 0 ? readingOrder(slots(tree.children[into]))[0]?.i ?? -1 : from > 0 ? arrowTarget(cards, from, dir) : -1
    // A card the step lands on in a column too closed to show it stands for its drawn holder.
    if (into < 0) while (next > 0 && !drawn(next)) next = tree.parent[next]
    if (next <= 0 || (into < 0 && next === from)) return
    // The place follows the card into another column (logic.ts arrowedPlace), so the crumbs, the dimming and the address
    // name where the selection is.
    const dest = arrowedPlace(this.where(), this.chain(next), this.isColumn, this.isLeaf).at(-1)!
    this.select(this.backlog.data[next].id)
    // Arrowing into a place too closed to show its cards goes in, where they can be read.
    if (into > 0 && !drawn(next)) { this.flyToNode(into, true); return }
    // A card in another place (the next column, the next open item) takes the view to that place's frame, as its
    // address opens it (settlePlace).
    if (dest !== place) { this.settlePlace(dest, next); return }
    // At the place's own zoom the view rests on the frame its address opens (linkFrame), so the picture live is the one
    // reopened (200%: up This month's tall column the view stayed 142 px below where ?in=h:harbor:month&at=i:harbor:tablet-crash
    // opens). At any other zoom a card out of the clear map is brought into it by the least pan, each axis on its own
    // (logic.ts revealView): a column taller than the map read from its top, and an axis it already lies inside never
    // moved. The zoom is kept, and so is the place: the flight there is aimed at it, as a flight bows out on its way and
    // would otherwise pass the place to a card it crosses.
    const f = this.linkFrame(place, next), framed = f.node === place ? f.view() : null
    const v = framed && Math.abs(Math.log(framed[2] / this.cam.z)) < 1e-3 ? framed : revealView(this.rectOf(next), [this.cam.x, this.cam.y, this.cam.z], this.stage())
    if (Math.hypot(v[0] - this.cam.x, v[1] - this.cam.y) * this.cam.z >= 1) this.aimAt(place, this.onCard(place, v))
  }

  /**
   * Enter on the map: into the selected card, or with nothing selected the place the view is in; on the place itself
   * (gone into already), on to its first card, as an arrow would; on an item open with its quotes drawn, its first quote
   * opens in the reader, as a click on it would.
   */
  private enter() {
    const s = this.renderer.selected > 0 ? this.renderer.selected : this.where().at(-1)!, d = this.renderer.data[s]
    if (!this.backlog.tree.children[s].length && d.productId && d.quotes.length && this.renderer.quoteRects(d.id).length) void this.openReader(d.productId, d.quotes[0].evidence, this.quoteTop(d.id, null))
    else if (s === this.where().at(-1) && this.backlog.tree.children[s].length) this.arrow('right')
    else this.select(this.renderer.data[s].id, true)
  }

  // ----- camera -----

  view(): View {
    const r = this.renderer, here = this.where().length > 1 ? this.where().at(-1)! : 0
    // A view is said in the layout its place is read in (buildFor), whatever layout shows now: a go-to lays out its
    // destination's layout before the place it leaves is saved, and an epic read by width is laid out open round its
    // items. Back and Forward then show that layout first (goView), so the view lands on its card there (390: Forward to
    // an open item left it at y 930 of 844, its view kept against where the card stood in the column's layout).
    let [x, y, z] = [this.cam.x, this.cam.y, this.cam.z]
    const b = here > 0 ? this.buildFor(here) : null, k = b && b.backlog !== this.backlog ? b.backlog.tree.byId.get(r.data[here].id) : undefined
    if (b && k != null) {
      const [ox, oy, ow] = this.rectOf(here), n = b.world.rect, s = n[k * 4 + 2] / ow
      x = n[k * 4] + (x - ox) * s; y = n[k * 4 + 1] + (y - oy) * s; z /= s
    }
    return { x, y, z, selected: r.selected > 0 ? r.data[r.selected].id : null, here: here > 0 ? r.data[here].id : null }
  }

  /** Shows the whole portfolio, clear of the map's overlays: at once on the first load, else as a flight; returns where the view ends. */
  private fitAll(instant: boolean): [number, number, number] {
    if (!instant) return this.aimAt(0, () => this.portfolioView())
    this.ensureFor(0)
    this.renderer.anchor = null
    const v = this.portfolioView()
    this.cam.set(...v)
    // Shown at once (the first load, a refit): the portfolio is the place, fitted again if the stage settles differently.
    this.aim = this.aimOn(0, () => this.portfolioView(), v, { address: true })
    return v
  }

  /**
   * The whole portfolio, clear of the overlays; where its grid is laid out to be read by width (layout.ts portfolioGrid:
   * a dozen products two across on a phone), across its width, top first, to be read by panning down.
   */
  private portfolioView(): [number, number, number] {
    // The desktop's brief heads the portfolio (ui/briefband.ts): its room is left whether it shows yet or not.
    const band = this.briefBand.room()
    return portfolioZoom(this.rectOf(0), this.stage(band ? [...this.overlays(), [0, 0, this.cam.w, band]] : this.overlays()), this.grid.byWidth)
  }

  /**
   * Where the portfolio is read by width (200%, a phone), its overview: every product whole on the map, as small
   * named faces (Astra 6.3 review 5, flaw 6 and proposal I: Fit all was off on a home that showed eight of thirteen);
   * null where the portfolio's fit already shows it whole.
   */
  private overviewView(): [number, number, number] | null {
    // The whole map: the brief stands aside while the overview shows (bandHere), so a 200% overview's cards are 100 px
    // across with every name, not 70 px under the band with three names left out.
    return this.grid.byWidth ? portfolioZoom(this.rectOf(0), this.stage(), false) : null
  }

  /** Whether the view rests on the overview (afterDraw). */
  private overviewShown = false

  /** Whether the brief's band shows: at the portfolio, unless the view rests on its overview. */
  private bandHere(): boolean {
    return this.where().length === 1 && !this.overviewShown
  }

  /** Whether the view rests on frame `v`: the same zoom, and within 2 px of it. */
  private viewAt(v: [number, number, number]): boolean {
    const now = this.view()
    return Math.abs(Math.log(now.z / v[2])) < 0.01 && Math.hypot(now.x - v[0], now.y - v[1]) * now.z < 2
  }

  /**
   * Home: the whole portfolio, nothing selected (Fit, Up from a product, the Portfolio crumb). A step up like any other:
   * the current entry moves up with it, Back is spent there and Forward comes down again (Places.climbed); `climb` false
   * where the caller has said so already (goUp).
   */
  private home(climb = true) {
    if (climb && this.where().length > 1) this.places.climbed(this.view())
    this.upTo = 0
    this.fitAll(false)
    this.select(null)
  }

  /**
   * A zoom gesture at the portfolio come to rest out past its fit (`fit`, the flat build's zoom) and nearer its overview's
   * zoom: the view rests on the overview, so a pinch out from a portfolio read by width shows every product.
   */
  private outPastFit(fit: number): boolean {
    const whole = this.overviewView()
    if (!whole || this.cam.z >= Math.sqrt(whole[2] * fit)) return false
    this.overview()
    return true
  }

  /**
   * The teams whose cards lie mostly below the map's foot on a 200% portfolio read by width (ui/overview.ts MoreBelow);
   * none elsewhere. Null while the view moves: the marker keeps what it says until the view rests.
   */
  private belowNow(): Below[] | null {
    const r = this.renderer, t = r.tree
    if (!t || !this.world || !this.grid.byWidth || this.where().length > 1 || !matchMedia(ZOOMED).matches || inHistory()) return []
    if (!this.cam.settled) return null
    const clear = this.stage().clear, foot = clear.length ? Math.max(...clear.map(a => a[1] + a[3])) : this.cam.h
    const lead = this.briefBand.lead, at = lead ? t.byId.get(lead.target) : undefined, leadP = at != null ? this.chain(at)[1] : -1
    return t.children[0].flatMap(c => {
      const [, y, , hh] = r.screenRect(c), pid = r.data[c].productId
      return y + hh / 2 > foot ? [{ id: r.data[c].id, name: r.mapName(c), mark: Math.max(0, this.backlog.products.findIndex(p => p.id === pid)), lead: c === leadP ? lead!.title : null }] : []
    })
  }

  /**
   * The portfolio read by width moved down so product `id`'s row stands where its first row stands at home, or as far
   * as its last row stays at the map's foot (ui/overview.ts MoreBelow). The zoom and the place stay.
   */
  private showRow(id: string) {
    const t = this.backlog.tree, i = t.byId.get(id), first = t.children[0][0]
    if (i == null || first == null) return
    this.aimAt(0, () => {
      const [x, y, z] = this.portfolioView(), [, py, , ph] = this.rectOf(0), clear = this.stage().clear
      const foot = clear.length ? Math.max(...clear.map(a => a[1] + a[3])) : this.cam.h
      const most = Math.max(y, py + ph - (foot - this.cam.h / 2) / z)
      return [x, Math.min(y + this.rectOf(i)[1] - this.rectOf(first)[1], most), z]
    })
    this.select(null)
  }

  /** The portfolio's overview (overviewView), nothing selected; the place stays the portfolio. */
  private overview() {
    this.upTo = 0
    this.aimAt(0, () => this.overviewView() ?? this.portfolioView())
    this.select(null)
  }

  /**
   * After the desktop's inspector came over the map (ui/inspector.ts): the selection it covers eases into what is left, at
   * the same zoom, the place kept, or with none the place lands again; never during a flight (a double-click went in) or a gesture.
   */
  private revealSoon() {
    clearTimeout(this.revealTimer)
    this.revealTimer = window.setTimeout(() => {
      const sel = this.renderer.selected, place = this.where().at(-1)!
      if (this.cam.flying || this.gesturing() || !this.world) return
      // No selection: the place itself (an item Forward landed on) lands again in what is left, as going into it would.
      if (sel <= 0) {
        if (place <= 0) return
        const v = this.landing(place).view
        if (Math.hypot(v[0] - this.cam.x, v[1] - this.cam.y) * this.cam.z > 1 || Math.abs(Math.log(v[2] / this.cam.z)) > 0.01) this.aimAt(place, () => this.landing(place).view)
        return
      }
      const v = revealView(this.rectOf(sel), [this.cam.x, this.cam.y, this.cam.z], this.stage())
      if (Math.hypot(v[0] - this.cam.x, v[1] - this.cam.y) * this.cam.z > 1) this.aimAt(place, this.onCard(place, v), { over: sel })
    }, 400)
  }
  private revealTimer = 0

  /** Card i's world rectangle. */
  private rectOf(i: number): Rect {
    const r = this.world.rect
    return [r[i * 4], r[i * 4 + 1], r[i * 4 + 2], r[i * 4 + 3]]
  }

  /**
   * The stage as a landing sees it: its size, and the parts of it that the minimap, the map buttons and anything
   * else laid over it (a sheet) leave clear. Measured from the page, so it follows the stylesheet's layouts.
   */
  private stage(over = this.overlays()): Stage {
    return { w: this.cam.w, h: this.cam.h, clear: clearAreas(this.cam.w, this.cam.h, over) }
  }

  /**
   * What the page lays over the map, as rects on the stage: the minimap, the map buttons and a sheet over it. Nothing
   * else counts: what is marked `.float` (the first-visit line, #welcome) floats over the top margin and is never part of a fit, so a first
   * visit is fitted as every later one is and its going (at the first touch, wheel or key) moves nothing.
   */
  private overlays(only?: Element[]): Rect[] {
    const s = this.stageEl.getBoundingClientRect(), out: Rect[] = [], els = only ?? [$('minimap'), $('zoomctl'), this.dock]
    const rect = (el: Element): Rect | null => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? [r.left - s.left, r.top - s.top, r.width, r.height] : null }
    for (const el of els) {
      // A sheet or a pane laid over the whole map (ui/layout.ts dockOverMap) is no part of a fit: it hides the map, it
      // does not shrink it, and going back shows the map as it was.
      if (this.dock.contains(el) && dockOverMap()) continue
      const r = rect(el)
      if (r) out.push(r)
    }
    // History's bar and deck are bands across the map or down its side, edge to edge along their length (logic.ts
    // clearAreas): the bar beside a docked column is no overlay at the map's left.
    if (!only) for (const el of inHistory() ? this.deck.parts : []) {
      const r = rect(el)
      if (r) out.push(r[2] / s.width >= r[3] / s.height ? [0, r[1], s.width, r[3]] : [r[0], 0, r[2], s.height])
    }
    return out
  }

  /**
   * Where going into card i lands, and the card that is then the place (docs/design.md, "Going in and out"). Never
   * larger than the stage's clear area: an item lands at most of it and wide enough for its open face where there
   * is room; a container lands whole where its cards can be read so, else across its whole width, top first, where
   * they can be read that way, else (a product on a phone or a program's roadmap on a small window) on its first
   * column, which is then the place. A product read by width (a phone, 200%) lands across the clear width, top first.
   * A product `named` outright (a search pick, its crumb, an Inside row) is the place even where its columns cannot be
   * read: it lands whole, and its Details list its horizons to go on to; an epic named so lands across the map. Whatever
   * lands shows no more than a strip of the header band of the card holding it (logic.ts underBand).
   */
  private landing(i: number, named = false): { node: number; view: [number, number, number] } {
    const t = this.backlog.tree, card = this.rectOf(i), stage = this.stage(), p = t.parent[i]
    const band = (v: [number, number, number]): [number, number, number] => {
      if (p <= 0) return v
      const [x, y, w, h] = this.rectOf(p)
      return underBand(v, card, [x, y, w, headerShare(t, p) * h], stage)
    }
    // An item: wide enough for its open face, but never more than it is whole in (a phone with its sheet open).
    if (!t.children[i].length) return { node: i, view: band(diveView(card, stage, 0.8, Math.min(leafWidth(stage) / card[2], fitZoom(card[2], card[3], stage, 0.95)), this.leafCeiling(i), CHIP_ROOM)) }
    // Its cards can be read from this zoom. A product's cards are its columns: it needs only to be open (its columns
    // drawn whole), and its first column's cards to be read.
    const first = t.children[i][0], columns = !!t.nodes[first].cell
    const minZ = columns ? Math.max(this.readZ(i, PRODUCT_INNER_PX), t.children[first].length ? this.readZ(first, READ_PX) : 0) : this.readZ(i, READ_PX)
    // A product's first column (This week) lands at the clear area's left margin, not in the middle: nothing is left of
    // it, and the room goes to the column after it, which then shows whole where it fits.
    const lead = (v: [number, number, number]) => (p > 0 && t.nodes[i].cell && t.children[p][0] === i && t.children[p].length > 1 ? leftAligned(v, card, stage, this.rectOf(t.children[p][1]), minZ) : v)
    // A product read by width (a phone, 200%: layout.ts readShape) lands across PRODUCT_FILL of the clear width, top first:
    // its first row of columns (This week, This month) at the top, their names and their cards' names readable, the rest
    // read by panning down.
    // So does every card inside it that holds cards (a column, an epic, whose items it wraps to the map's width: layout.ts
    // epicCard): by width each is never smaller than the landing one level up (it is narrower), never wider than the
    // map, and its cards read larger than on the product (not a whole column's fit: a 181 px strip with 11 px names at 320).
    const product = this.chain(i)[1] ?? 0
    if (product > 0 && t.nodes[product].size && t.children[i].length && this.builds?.read) {
      // A product's timeline lands on its leading window (zoom/timeline.ts leadSpan): its first columns from the Now group
      // on, as many as read across the map, the rest past its right edge to page to.
      if (i === product) card[2] = this.leadWidth(i, stage)
      const z = fitZoom(card[2], 0, stage, PRODUCT_FILL), across = stage.clear.filter(a => a[2] * PRODUCT_FILL >= card[2] * z - 1e-6), v = diveView(card, { ...stage, clear: across }, PRODUCT_FILL, z, z)
      // A column on a short map that is no phone (200%) whose first two cards would not show under its head lands smaller,
      // from the clear area's top left corner, until they do, its names about 22 px (logic.ts shortColumnZoom); the column
      // beside it shows in the room on its right. A phone's column stays across its width, its sheet open or not.
      const a = (across.length ? across : stage.clear).reduce<Rect | null>((b, r) => (!b || r[3] > b[3] ? r : b), null)
      if (t.nodes[i].cell && a && !matchMedia(PHONE).matches) {
        const m = Math.min(24, a[2] * 0.04), kids = readingOrder(t.children[i].map(c => { const [x, y, w, hh] = this.rectOf(c); return { i: c, x, y, w, h: hh } }))
        // Nor is its band ever over COLUMN_BAND_MAX_PX deep: its words stop growing at their cap, so across the map a column
        // of one epic drew a 202 px band round a 24 px name, then 117 px of nothing over the epic (Astra 6.3 review 5, flaw 8).
        const zc = Math.min(shortColumnZoom(z, card, kids.map(k => this.rectOf(k.i)), a[3] - m - 8), COLUMN_BAND_MAX_PX / (headerShare(t, i) * card[3]))
        if (zc < z) return { node: i, view: band([card[0] + (stage.w / 2 - a[0] - m) / zc, card[1] + (stage.h / 2 - a[1] - m) / zc, zc]) }
      }
      return { node: i, view: t.nodes[i].kind === 'product' ? v : band(v) }
    }
    // A product lands on its overview however it was gone into (a double-click on the portfolio too, as on a phone and at
    // 200%): its roadmap is composed to be read whole (Astra 6.3 review 2, flaw 6).
    if (fitZoom(card[2], card[3], stage, 0.9) >= minZ) return { node: i, view: lead(band(diveView(card, stage, 0.9))) }
    // A height of 0 fits the width alone. A product whose whole overview would be too small to open (Harbor Notes, tall,
    // on a map 1050 to 1300 px wide or at 1440 with Details beside it: an empty frame round a row of dots) lands so too,
    // across the map, top first, its columns open and the rest read by panning down.
    if (fitZoom(card[2], 0, stage, 0.9) >= minZ) {
      const across = stage.clear.filter(a => a[2] * 0.9 >= card[2] * minZ)
      return { node: i, view: band(diveView(card, { ...stage, clear: across }, 0.9, minZ, minZ)) }
    }
    if (t.nodes[i].kind === 'product') return { node: i, view: lead(band(diveView(card, stage, 0.9))) }
    if (t.children[first].length) return this.landing(first)
    // Never wider than the clear area: across all of it, where its inside is drawn whole there (an epic on a 390 px
    // phone), its names below reading size but over their floor; else (a 320 px phone) on its first card.
    const z = spanZoom(card[2], stage)
    // An epic named outright (a link, a search pick, its crumb) is the place even so, nothing inside it selected: from its
    // left edge, its band at the top and its first cards drawn whole at a size they read at, the rest past the map's
    // right edge to be panned to.
    if (z < this.readZ(i, INSIDE_PX)) {
      if (!named) return this.landing(first)
      const zr = this.readZ(i, INSIDE_PX)
      return { node: i, view: band(diveView(card, stage, 1, zr, zr)) }
    }
    const across = stage.clear.filter(a => a[2] - 12 >= card[2] * z - 1e-6)
    return { node: i, view: band(diveView(card, { ...stage, clear: across }, 1, z, z)) }
  }

  /**
   * The world width of product i's leading window on a map read by width (zoom/timeline.ts leadSpan): from its left edge
   * to the end of as many of its first row's columns, up to the read shape's `across`, as draw their names at
   * COLUMN_NAME_PX and their cards' names at CARD_NAME_PX across PRODUCT_FILL of the clear width; one at least.
   */
  private leadWidth(i: number, stage: Stage): number {
    const t = this.backlog.tree, [x, , w] = this.rectOf(i), clearW = Math.max(0, ...stage.clear.map(a => a[2]))
    const row = t.children[i].filter(c => t.nodes[c].cell?.[1] === 0).sort((a, b) => this.rectOf(a)[0] - this.rectOf(b)[0])
    const gap = row.length > 1 ? this.rectOf(row[1])[0] - this.rectOf(row[0])[0] - this.rectOf(row[0])[2] : 0
    const end = (n: number) => Math.min(w, this.rectOf(row[n - 1])[0] + this.rectOf(row[n - 1])[2] + gap - x)
    const most = Math.min(row.length, this.read?.across ?? Infinity)
    for (let n = most; n > 1; n--) {
      const z = (clearW * PRODUCT_FILL) / end(n), u = Math.min(...row.slice(0, n).map(c => (this.rectOf(c)[2] * z) / t.nodes[c].size![0]))
      if (u * COLUMN_NAME_UNITS >= COLUMN_NAME_PX && u * CARD_NAME_UNITS >= CARD_NAME_PX) return end(n)
    }
    return row.length ? end(1) : w
  }

  /**
   * Where stepping up to card i (Escape, Fit, a turned phone) lands: its landing; where that is a card inside it, the
   * whole card, if it is open there (its columns drawn, if not yet readable); else null, and the step passes it by. A
   * product is a place stepping up always reaches (Fit and Escape on a phone too): it lands whole, as when named.
   */
  private upView(i: number): [number, number, number] | null {
    const l = this.landing(i, true)
    if (l.node === i) return l.view
    const whole = diveView(this.rectOf(i), this.stage(), 0.9)
    const columns = !!this.backlog.tree.nodes[this.backlog.tree.children[i][0]]?.cell
    return whole[2] >= this.readZ(i, columns ? PRODUCT_INNER_PX : INNER_PX) ? whole : null
  }

  /**
   * The zoom at which container i's child cards are `px` wide on screen: READ_PX, its cards can be read; INNER_PX,
   * its inside is drawn whole. A column opens by its own width scaled to its local width (render.ts open()) and is
   * read at COLUMN_READ_PX whichever is asked.
   */
  private readZ(i: number, px: number): number {
    const { cell, size } = this.backlog.tree.nodes[i]
    return cell && size ? (COLUMN_READ_PX * size[0]) / (this.world.rect[i * 4 + 2] * CARD_W) : px / (CARD_W * openScale(this.world, i))
  }

  /** Flies to a view given as its centre and zoom; returns where it lands. */
  private flyToView([cx, cy, z]: [number, number, number], ms?: number): [number, number, number] {
    const vw = this.cam.w / z, vh = this.cam.h / z
    // A go-to from rest takes the motion vocabulary's way there (zoom/motion.ts): in and out about the point that stays
    // put, across straight, far away up and down again. One already flying, or timed by its caller, glides as before.
    const a: ViewW = [this.cam.x, this.cam.y, this.cam.w / this.cam.z], b: ViewW = [cx, cy, vw], aspect = this.cam.h / this.cam.w
    const m = ms == null && !this.cam.flying ? movePath(moveKind(a, b, aspect), a, b, aspect) : null
    return this.cam.flyTo(cx - vw / 2, cy - vh / 2, vw, vh, performance.now(), 1, m?.ms ?? ms, m?.path)
  }

  /** Flies into a card (see landing); returns the card landed on, which the caller selects. */
  private flyToNode(i: number, record: boolean, named = false): number {
    // The place left, as it stood: a step back out returns there (leftView).
    if (this.cam.settled && !this.peekFrom) this.keepFrame(this.where().at(-1)!)
    // Going into a folded Done unfolds it in place: its finished cards are laid out on the shelf, and the view goes on there.
    const d = this.backlog.data[i]
    if (d.kind === 'done' && !this.history.has(d.productId!)) { void this.foldHistory(d.productId!, true, true); return i }
    this.ensureFor(i)
    const { node } = this.landing(i, named)
    this.flyToPlace(node, this.landed(node, named), record)
    return node
  }

  /**
   * Flies to the view of card i that `view` works out, recording it as a step Back can return from; where card i is the
   * place already (a double-click on the band of the epic you are in) nothing is recorded, so Back never returns to
   * where it is (1440 ?in=i:e-sync: the first Back only selected the epic, the second did nothing).
   */
  private flyToPlace(i: number, view: () => [number, number, number], record: boolean) {
    this.upTo = null
    const from = this.peekFrom ?? this.view(), here = this.peekFrom ? this.peekFrom.here === this.backlog.data[i].id : this.where().at(-1) === i
    // The destination comes from the flight itself, so an instant one (reduced motion) is recorded too.
    const [x, y, z] = this.aimAt(i, view)
    if (record && !here) this.places.record(from, { x, y, z, selected: this.backlog.data[i].id, here: this.backlog.data[i].id })
    this.dirty = true
  }

  /**
   * Where the view last came to rest, by a go-to or by a move: its place's card, how to work its view out again, the flight
   * there (to know it is still this one), where it lands, whether a link opened it on load, and whether a move rested
   * there (`rest`: a drag, a swipe or a held scroll, its place read off the stage, drawn as it is) rather than a go-to.
   * While the view rests there, that card is the place (see where()): a live change keeps it, a notice makes its room
   * there, a sheet opening refits it, whichever way the view got there.
   */
  private aim: Aim | null = null

  /** The card aim `a` names, on the layout shown now (0 the portfolio), or -1 where a change took it off the map. */
  private nodeOf(a: Aim): number { return this.backlog.tree.byId.get(a.id) ?? -1 }

  /**
   * Card i named by its id: a frame worked out later (a flight aimed again, a live change laid out under it, a notice
   * making room) finds it on whatever layout is then current, never another card that took its index (-1 once gone).
   */
  private ref(i: number): () => number {
    if (i <= 0) return () => i
    const id = this.backlog.data[i].id
    return () => this.backlog.tree.byId.get(id) ?? -1
  }

  /** View v, as it stands over card i now, kept on that card: on a new layout, the same spot and scale on it. */
  private onCard(i: number, v: View3): () => View3 {
    const n = this.ref(i), [ox, oy, ow] = this.rectOf(i)
    return () => {
      const k = n()
      if (k < 0) return v
      const [x, y, w] = this.rectOf(k), s = w / ow
      return [x + (v[0] - ox) * s, y + (v[1] - oy) * s, v[2] / s]
    }
  }

  /** Card i's landing (see landing), worked out on whatever layout is shown when asked: card i found by id (ref). */
  private landed(i: number, named = false): () => View3 { const n = this.ref(i); return () => this.landing(Math.max(0, n()), named).view }

  /** An aim at card i (0 the portfolio) by its id, framed by `frame`, which lands (or rests) at `end`. */
  private aimOn(i: number, frame: () => View3, end: View3, o: { flight?: object | null; address?: boolean; rest?: boolean; over?: number } = {}): Aim {
    const id = (k: number) => (k > 0 ? this.backlog.data[k].id : '')
    return { id: id(i), frame, over: (o.over ?? -1) > 0 ? id(o.over!) : null, flight: o.flight ?? null, end, address: !!o.address, rest: !!o.rest }
  }

  /**
   * Aim `a`'s view on the layout and the stage now: its frame, moved so the notices showing keep their room (an Undo
   * notice at the map's foot clear of its `over` card, else of an item that is the place; the map's notice docked over
   * its top clear of its place's top).
   */
  private viewOf(a: Aim): View3 {
    const n = this.nodeOf(a)
    if (n < 0) return a.end
    // An item that is the place itself is kept clear too (390 ?in=i:sync-queue: a groomer's notice lay over its foot).
    const v = a.frame(), o = a.over != null ? this.backlog.tree.byId.get(a.over) ?? -1 : this.isLeaf(n) ? n : -1
    return this.underNotice(n, o > 0 ? this.overNote(o, v) : v)
  }

  /**
   * Starts the flight to card i's view (over `ms` where given), kept so a stage that changes on the way (resize observer)
   * can aim it again. `frame` names its cards by id (ref, onCard), so a live change laid out on the way re-aims it (swap).
   */
  private aimAt(i: number, frame: () => View3, o: { ms?: number; over?: number; rest?: boolean } = {}): View3 {
    this.ensureFor(i)
    this.renderer.anchor = null
    this.panned = false
    const a = this.aimOn(i, frame, [this.cam.x, this.cam.y, this.cam.z], { over: o.over, rest: o.rest }), was = [this.cam.x, this.cam.y, this.cam.z]
    a.end = this.flyToView(this.viewOf(a), o.ms)
    // Reduced motion puts the view there at once: a short fade and the destination's name say where it went.
    if (this.cam.maxFlightMs <= 0 && (Math.hypot(a.end[0] - was[0], a.end[1] - was[1]) * a.end[2] > 4 || Math.abs(Math.log(a.end[2] / was[2])) > 0.01))
      cueJump(this.canvas, this.stageEl, i > 0 ? this.chain(i).slice(1).map(c => this.backlog.data[c].title).join(' / ') : 'Portfolio')
    a.flight = this.cam.flight
    this.aim = a
    this.dirty = true
    return a.end
  }

  /**
   * After the stage or what floats over it changed: a flight into a place (the crumbs' row appearing, a sheet
   * opening) is aimed again at the new stage, and a link's place opened on load and not moved since (`addressed`)
   * is fitted again at once, so either still lands whole. Returns whether it did either.
   */
  private reaim(addressed: boolean | undefined): boolean {
    const a = this.aim
    if (a && this.cam.flying && a.flight === this.cam.flight) {
      const n = this.nodeOf(a)
      if (n < 0) return false
      this.aimAt(n, a.frame, { over: a.over != null ? this.backlog.tree.byId.get(a.over) : -1, rest: a.rest })
      return true
    }
    if (a && addressed) { const v = this.viewOf(a); this.cam.set(...v); a.end = v; return true }
    return false
  }

  /** Whether the view rests where the last go-to landed: nothing has moved it since. */
  private atAim(): boolean {
    const a = this.aim
    if (!a || this.cam.flying) return false
    return Math.abs(Math.log(this.cam.z / a.end[2])) < 0.01 && Math.hypot(this.cam.x - a.end[0], this.cam.y - a.end[1]) * this.cam.z < 2
  }

  /**
   * The place the view is in, root first: the card a go-to (a dive, a search pick, an Inside button, a crumb, Fit,
   * Back, a link) landed on, while the view rests there, so an explicit destination is the place the crumbs and
   * Details name; once the view is moved, the deepest card that fills it (render.ts findHere).
   */
  where(): number[] {
    // While a go-to flies, its destination is the place: the crumbs' row (which changes the stage's height) then
    // stays put instead of following the cards the flight passes, which could resize the stage on every frame.
    const a = this.aim
    if (a && this.cam.flying && a.flight === this.cam.flight) return this.chain(Math.max(0, this.nodeOf(a)))
    return this.atAim() ? this.chain(Math.max(0, this.nodeOf(a!))) : this.renderer.here
  }

  private goView(v: View) {
    if (this.unfoldFor(v.selected ?? v.here ?? null, () => this.goView(v))) return
    const i = v.selected ? this.backlog.tree.byId.get(v.selected) ?? -1 : -1
    this.renderer.selected = i > 0 ? i : -1
    // A saved view is in the layout its place is read in (an epic read by width is laid out open round it): that layout
    // is shown first, so the view is kept on its card there, not on where the card stands in the layout shown now.
    this.ensureFor(v.here ? this.backlog.tree.byId.get(v.here) ?? 0 : 0)
    const place = v.here ? this.backlog.tree.byId.get(v.here) ?? 0 : 0
    // The desktop's inspector shows or goes with the card this view reads (ui/inspector.ts): a view saved on the other width
    // is not this map's, so the place lands as going into it would, aimed again once the map has its new width (reaim):
    // as its address opens it, the card selected in sight (linkFrame; a product read across the map from its top showed
    // This month 22 px lower after Escape from a search's preview than before it).
    const moved = inspectorMovedAt
    inspectorFor(i > 0 ? this.backlog.data[i] : place > 0 ? this.backlog.data[place] : null)
    const framed = inspectorMovedAt !== moved && place > 0 ? this.linkFrame(place, i) : null
    if (framed) this.aimAt(place, framed.node === place ? framed.view : () => this.landing(place).view)
    else this.aimAt(place, this.onCard(place, [v.x, v.y, v.z]))
    this.dirty = true
    this.refreshPanels()
  }

  /**
   * A link's `in` and `at` words open the view there, with no flight: fitted to the place `in` names (else to the `at`
   * card), with the `at` card selected; where the `at` card is inside that place but its landing does not show it whole
   * (a phone lands an epic on its first card), it lands on the `at` card instead, so the selection is in sight.
   */
  private fromAddress() {
    this.renderer.anchor = null
    const w = placeWords(this.visit.search)
    const node = (id: string | null | undefined) => { const i = id ? this.backlog.tree.byId.get(id) : undefined; return i != null && i > 0 ? i : -1 }
    const named = node(w.at)
    // The portfolio as the place: fitted to everything, the product holding the `at` card selected (the portfolio draws
    // products, never a card inside one: ?in=all&at=i:harbor:sync-queue selects Harbor) and brought into the clear map by the
    // least pan where the portfolio is read by panning down (320, 200%, a dozen products on a phone: Trailhead was below).
    const portfolio = (at: number) => {
      const p = at > 0 ? this.chain(at)[1] : -1
      this.renderer.selected = p
      if (p <= 0) return
      const f = this.linkFrame(0, p), view = f.view()
      this.cam.set(...view)
      this.aim = this.aimOn(0, f.view, view, { address: true })
    }
    // An item's id is its product's own: two products may hold the same one, so a link has to say whose card it means.
    const vague = [w.in, w.at].some(id => id?.startsWith('i:') && !itemOf(id))
    const lost = vague ? 'That link does not say which product its card is in' : 'That link names a card that is not here any more'
    if (w.in === PORTFOLIO) {
      if (w.at && named <= 0) this.notice(`${lost}: showing everything.`)
      portfolio(named)
      return
    }
    const inn = node(w.in)
    // An `at` outside the place `in` names moves the place where a click on it there would (logic.ts clickedPlace): to
    // the card holding both, or from an open item to the item named. So a link opens as the app writes it
    // (?in=h:harbor:week&at=h:harbor:month opens Harbor with This month selected; ?in=i:harbor:e-sync&at=i:harbor:dark-flash, This week).
    const place = inn > 0 && named > 0 ? clickedPlace(this.chain(inn), this.chain(named), this.isLeaf).at(-1)! : inn > 0 ? inn : named
    // A link naming a card that is not here (gone, or mistyped) says so, instead of opening silently on the portfolio.
    if ((w.in && inn <= 0) || (w.at && named <= 0)) this.notice(place <= 0 ? `${lost}: showing everything.` : vague ? `${lost}.` : 'Part of that link names a card that is not here any more.')
    if (place === 0) { portfolio(named); return }
    if (place < 0) return
    const at = named
    // The link's frame (linkFrame): a product or an epic it names is the place it lands on, the `at` card inside it
    // revealed by the least pan at the place's own zoom (an item a key selected far down Harbor: Harbor stays the place,
    // the item in view), never a landing on the selection instead.
    this.ensureFor(place)
    const f = this.linkFrame(place, at), view = f.view()
    this.cam.set(...view)
    // The crumbs' row may yet change the stage: until the view is moved, the link's place is fitted again.
    this.aim = this.aimOn(f.node, f.view, view, { address: true })
    // A place too large to read whole lands on its first card (a product's first column, an epic's first item on a
    // 320 px phone), which is then selected so Details, the grip and the crumbs all name it, as a dive there does; so too
    // when the `at` card is that place itself (?in=i:harbor:e-sync&at=i:harbor:e-sync). An `at` holding the place `in` names stays
    // selected, as a click on it there left it (200%: This week clicked behind the open Sync epic).
    const t = this.backlog.tree, passed = (i: number) => i > 0 && t.isAncestor(i, f.node)
    this.renderer.selected = at > 0 && (!passed(at) || t.isAncestor(at, place)) ? at : passed(place) ? f.node : -1
  }

  /**
   * The zoom an item stops growing at: once it fills 0.95 of the view, or, on a narrower map (a phone, 200%), once it
   * is LEAF_OPEN_PX wide (logic.ts ceilingPx). It lands whole there (leafWidth); zooming on gives its open face the room for its quotes.
   */
  private leafCeiling(i: number): number { return ceilingPx(this.cam.w) / this.world.rect[i * 4 + 2] }

  /**
   * How far a zoom about a screen point may go, and the card that sets it (logic.ts ceilingCard): the deepest card
   * holding the point, or from a band or a gutter the nearest card, stops growing at its ceiling. There is no zoom
   * at which the stage is blank.
   */
  private zoomCeiling(sx: number, sy: number): { z: number; card: number; band?: boolean } {
    const t = this.backlog.tree, r = this.world.rect, tall = this.renderer.tallAt(sx, sy)
    const [wx, wy] = this.cam.toWorld(sx, sy)
    const card = tall > 0 ? tall : ceilingCard({ rect: i => [r[i * 4], r[i * 4 + 1], r[i * 4 + 2], r[i * 4 + 3]], children: i => t.children[i] }, wx, wy)
    // On a desktop, over a column's or an epic's band or a gap between its cards, the wheel stops at that card's
    // landing, which stays the place: it never dives on to the nearest card (1440 This week's band reached z 20.85 on
    // "Sync you can trust", 43% of the map blank band). So too over a product's band or its empty body (1440 Atlas
    // Payments, five notches under its short quarter columns went from z 3.94 to 13.07 on nothing). A gutter between a
    // product's columns still dives on to the nearest column (round seven K1, logic.ts inGutter); a map read by width rests
    // on its landings (restOnLanding).
    // Off every product (the black round a product landed on, a column's margin past the product's edge), the nearest
    // product is the card: it stops at its landing, never at an item's ceiling for its width (1440 Harbor's landing went
    // 3.94 to 4.16 on a notch over the margin above its band, saying "Nothing further in here").
    const [x, y, w, hh] = this.rectOf(card), off = !(wx >= x && wy >= y && wx <= x + w && wy <= y + hh)
    const holder = off && t.parent[card] === 0 && t.children[card].length ? card : t.parent[card]
    const gutter = () => holder !== card && t.nodes[holder].kind === 'product' && inGutter({ rect: i => this.rectOf(i), children: i => t.children[i] }, holder, wx, wy)
    if (!this.builds?.read && tall <= 0 && holder > 0 && off && !gutter()) {
      const l = this.landing(holder, true)
      if (l.node === holder) return { z: l.view[2], card: holder, band: true }
    }
    return { z: this.leafCeiling(card), card }
  }

  /** How near a card's edge (screen px) a wheel turned beside it, inside the card holding it, counts as on the card. */
  private static readonly EDGE_PX = 6

  /**
   * The point a wheel zooms about: (sx, sy), or where it is in a card's padding, EDGE_PX or less outside a card inside
   * the card holding the point (its ring, the room between it and its column's edge), the nearest point 1 px inside that
   * card, so the wheel takes it as the card (1440, This week's landing held silently 1 px off "Sync you can trust").
   */
  private ontoCard(sx: number, sy: number): [number, number] {
    const t = this.backlog.tree, [wx, wy] = this.cam.toWorld(sx, sy)
    const card = ceilingCard({ rect: i => this.rectOf(i), children: i => t.children[i] }, wx, wy)
    if (card <= 0 || t.parent[card] <= 0) return [sx, sy]
    const [x, y, w, hh] = this.rectOf(card), z = this.cam.z
    const cx = Math.min(Math.max(wx, x + 1 / z), x + w - 1 / z), cy = Math.min(Math.max(wy, y + 1 / z), y + hh - 1 / z)
    const d = Math.hypot(cx - wx, cy - wy) * z
    return d > 0 && d <= App.EDGE_PX + 1 ? this.cam.toScreen(cx, cy) : [sx, sy]
  }

  /**
   * What a zoom in about screen point (sx, sy) may go into, resolved once before the view moves, the same at every size:
   * the deepest card under the point when it is inside the place, or -1, where the zoom holds and says so: the place is
   * an item (the last landing), or the point is on the place's own band, a gap between its cards, its margin, or outside
   * it (1440 Harbor's landing: a notch on Trailhead's sliver at the stage's foot paged to Trailhead at z 3.94; 200%
   * This week's landing: a notch mid-gap dove into "Sync you can trust"). At the portfolio every product is inside the
   * place: the nearest is the target. On a desktop a gutter between a product's columns goes on to the nearest column, its
   * zoom free (round seven K1); a map read by width steps landing to landing, and there a gutter is a gap that holds.
   * On a desktop short of the place's landing (wheeled part way in) the place is not landed on yet: its own band and
   * body go on in to it, as the card holding it would.
   * A pinch (`pinch`) goes on in an item up to its open ceiling (leafCeiling), as a pinch on its grip did, and from a
   * gutter to the nearest column on a map read by width too: two fingers straddle the gutter between the columns they
   * aim at (390 Payments by width: a spread mid-way between This week and This month held).
   */
  private zoomTarget(sx: number, sy: number, pinch = false): number {
    const t = this.backlog.tree
    let place = this.where().at(-1)!
    while (!this.builds?.read && place > 0 && this.cam.z < this.landing(place, true).view[2] * 0.98) place = t.parent[place]
    const [wx, wy] = this.cam.toWorld(sx, sy), cards = { rect: (i: number) => this.rectOf(i), children: (i: number) => t.children[i] }
    if (place === 0) { const p = ceilingCard(cards, wx, wy); return p > 0 ? p : -1 }
    const on = ([x, y, w, hh]: Rect) => wx >= x && wy >= y && wx <= x + w && wy <= y + hh
    let under = this.renderer.tallAt(sx, sy)
    if (under <= 0) { under = 0; for (let next = 0; next >= 0; ) { under = next; next = t.children[under].find(c => on(this.rectOf(c))) ?? -1 } }
    if (t.isAncestor(place, under)) return under
    if (under !== place) return -1
    // On an item, the last landing, a zoom goes on only short of that landing; landed on, it holds and says so, as + does
    // (1440, a notch on the queue's band zoomed 46 to 55, reflowing its face, before "Nothing further").
    if (!t.children[place].length) return this.cam.z < (pinch ? this.leafCeiling(place) * 0.999 : this.landing(place).view[2] * 0.99) ? place : -1
    return (pinch || !this.builds?.read) && t.nodes[place].kind === 'product' && inGutter(cards, place, wx, wy) ? ceilingCard(cards, wx, wy) : -1
  }

  /** The card the zoom gesture under way may go into (zoomTarget), resolved where it began; -1 where it holds. */
  private target = -1

  /** The zoom a zoom gesture (the wheel, a pinch, + and -) began at; null between gestures. */
  private zoomFrom: number | null = null
  /** The place a zoom gesture began in, root first, and the view it began at (a zoom in that would go back out holds there). */
  private zoomPlace: number[] = [0]
  private zoomView: [number, number, number] | null = null
  /** The screen point a zoom gesture last came to rest about on a map read by width: a notch there again is the pointer unmoved. */
  private restedAt: [number, number] | null = null
  private settleTimer = 0

  /**
   * A zoom gesture begins: the ceiling's notice from the last one goes (said once per card stopped at, it stays unsaid
   * there), and where the view rests, the place's card on screen is kept: stepping back out to it returns to that frame.
   */
  private zoomStarts() {
    if (this.zoomFrom != null) return
    this.zoomFrom = this.cam.z
    this.zoomView = [this.cam.x, this.cam.y, this.cam.z]
    this.panned = false
    this.zoomPlace = this.where()
    this.zoomSteps = 0
    this.stepOnly = false
    this.holding = false
    this.pinching = false
    this.pinchCapped = false
    this.target = -1
    if (this.cam.settled) this.keepFrame(this.zoomPlace.at(-1)!)
    this.quietCeiling()
  }

  /** Where each place's card stood on the map (CSS px, by id) when a zoom last left it: a step back out returns there. */
  private leftFrom = new Map<string, Rect>()

  private keepFrame(i: number) {
    const [x, y, w, hh] = this.rectOf(i), [sx, sy] = this.cam.toScreen(x, y)
    this.leftFrom.set(this.backlog.data[i].id, [sx, sy, w * this.cam.z, hh * this.cam.z])
  }

  /**
   * Stepping out to card `node` (0 the portfolio) from card `inner` inside it: the frame the view left it at, as the user
   * left it (panned or not), held over the place (logic.ts keepOver) and only while it is still that landing's zoom and
   * shows `inner`; else null (the caller uses its link frame).
   */
  private leftView(node: number, inner: number): (() => [number, number, number]) | null {
    const kept = this.leftFrom.get(this.backlog.data[node].id)
    if (!kept) return null
    const n = this.ref(node), at = () => Math.max(0, n())
    const land = () => (at() === 0 ? this.portfolioView() : this.landing(at()).view)
    const view = (): [number, number, number] => {
      const [wx, wy, ww] = this.rectOf(at()), z = kept[2] / ww
      return keepOver([wx - (kept[0] - this.cam.w / 2) / z, wy - (kept[1] - this.cam.h / 2) / z, z], land(), this.rectOf(at()), this.stage())
    }
    const v = view(), l = land()
    if (Math.abs(Math.log(v[2] / l[2])) > 0.01) return null
    if (inner > 0) {
      const [x, y, w, hh] = this.rectOf(inner), sx = (x + w / 2 - v[0]) * v[2] + this.cam.w / 2, sy = (y + hh / 2 - v[1]) * v[2] + this.cam.h / 2
      if (sx < 0 || sy < 0 || sx > this.cam.w || sy > this.cam.h) return null
    }
    return view
  }

  /** The ceiling's notice ("Nothing further in here", "Point at a card…") goes at the next gesture, a drag or a zoom. */
  private quietCeiling() {
    const el = $('notice')
    if (!el.hidden && /^(Nothing further|Point at a card)/.test(el.textContent ?? '')) { el.hidden = true; clearTimeout(this.noticeTimer) }
  }

  /**
   * A zoom gesture's discrete steps so far, in positive (restRung's `steps`): each + or - pressed, or one lone wheel
   * notch; null once it is a continuous gesture (a pinch, a trackpad, a burst of notches), which rests by where it ended.
   */
  private zoomSteps: number | null = 0

  /**
   * + or - (a key, a map button): one landing in or out. In, about the card it enters: of the place's cards, the one
   * under the pointer where it rests on the map, else the selection (or the card holding it), else the first in reading
   * order on the map (the portfolio's first product too). Out, about the place's card. The point
   * is that card's on the map nearest the map's centre, 8 px in, so a step never goes into a card beside it.
   */
  private keyZoom(f: number) {
    // The last stop's notice goes at the next press, as at the next wheel turn: it outlived three - presses (1440).
    this.quietCeiling()
    const place = this.where().at(-1)!, cx = this.cam.w / 2, cy = this.cam.h / 2
    const into = f > 1 ? this.entered(place) : -1, card = into > 0 ? into : place
    // On a desktop too a press is one landing, as Help says (it zoomed 1.5x and entered on the second press, painting
    // two zoom changes under reduced motion): + goes into that card, landing as a dive does; - steps up to the card
    // holding the place, or the portfolio's frame, as Escape does. On an item, + says there is no further.
    if (!this.builds?.read && this.zoomFrom == null) {
      // An item is the last landing: + onto one selects it, as a dive does (its ring, its links lit, ?at= in the address);
      // + on one already landed on says so and moves nothing (it zoomed on to the ceiling, reflowing the face, first).
      const leaf = (i: number) => i > 0 && !this.backlog.tree.children[i].length
      const to = into > 0 ? into : f > 1 && leaf(place) && this.cam.z < this.landing(place).view[2] * 0.99 ? place : -1
      if (to > 0) {
        const landed = this.flyToNode(to, true)
        if (!leaf(landed)) this.selectWithin(landed)
        else { this.renderer.selected = landed; this.dirty = true; this.refreshPanels() }
        return
      }
      if (f > 1 && leaf(place)) { this.notice('Nothing further in here; Escape steps out.'); return }
      if (f < 1 && place > 0) { this.goUp(); return }
    }
    if (card <= 0) { this.zoomBy(f, cx, cy); return }
    const [x, y, w, hh] = this.rectOf(card), [sx, sy] = this.cam.toScreen(x, y), z = this.cam.z
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(this.cam.w, sx + w * z), y1 = Math.min(this.cam.h, sy + hh * z)
    // Into a card, about the middle of what shows of it, so it grows into the map; else the place's point nearest the centre.
    const at = (c: number, lo: number, hi: number) => (hi - lo < 16 || into > 0 ? (lo + hi) / 2 : Math.min(Math.max(c, lo + 8), hi - 8))
    this.zoomBy(f, x1 > x0 ? at(cx, x0, x1) : cx, y1 > y0 ? at(cy, y0, y1) : cy)
  }

  /** Where the pointer rests on the map (CSS px), while it does: + goes into the card under it. */
  private hoverAt: [number, number] | null = null

  /** The card of place p that + goes into (keyZoom): the one under the pointer, else holding the selection, else the first in reading order on the map; -1 where p has none on the map. */
  private entered(p: number): number {
    const t = this.backlog.tree, kids = t.children[p], z = this.cam.z
    const box = (i: number): Rect => { const [x, y, w, hh] = this.rectOf(i), [sx, sy] = this.cam.toScreen(x, y); return [sx, sy, w * z, hh * z] }
    const holds = (i: number, [px, py]: [number, number]) => { const [x, y, w, hh] = box(i); return px >= x && py >= y && px <= x + w && py <= y + hh }
    const under = this.hoverAt ? kids.find(i => holds(i, this.hoverAt!)) : undefined
    if (under != null) return under
    const s = this.renderer.selected, mine = s > 0 ? kids.find(i => i === s || t.isAncestor(i, s)) : undefined
    if (mine != null) return mine
    // Else the first in reading order on the map, at the portfolio too (it went about the map's centre: the fifth product).
    const seen = kids.filter(i => { const [x, y, w, hh] = box(i); return x < this.cam.w && y < this.cam.h && x + w > 0 && y + hh > 0 })
    return readingOrder(seen.map(i => { const [x, y, w, hh] = this.rectOf(i); return { i, x, y, w, h: hh } }))[0]?.i ?? -1
  }

  /** The step of a lone notch, + or - on a map read by width, in ms: it starts at once and eases there (0 under reduced motion). */
  private static readonly STEP_MS = 300
  /** The gesture so far is the one step already under way (zoomBy): its rest is that step's landing. */
  private stepOnly = false
  /** On a map read by width, the gesture's first step in held where the view rests (zoomBy): the rest of it holds too. */
  private holding = false
  /** The zoom gesture is a pinch: the ceiling's notice says how a finger steps out, not Escape. */
  private pinching = false
  private static readonly PINCH_OUT = 'pinch in or tap Fit to step out'

  /** Zooms by `f` about a screen point; `kind` says what did it: a key press, a wheel notch, or a continuous gesture. */
  private zoomBy(f: number, sx = this.cam.w / 2, sy = this.cam.h / 2, kind: 'key' | 'notch' | 'free' = 'key') {
    const fresh = this.zoomFrom == null
    this.zoomStarts()
    this.wheelBy = (fresh ? 1 : this.wheelBy) * f
    const step = Math.sign(Math.log(f)) * Math.max(1, Math.round(Math.abs(Math.log(f)) / Math.log(kind === 'key' ? 1.5 : NOTCH)))
    if (kind === 'free' || (kind === 'notch' && !fresh)) this.zoomSteps = null
    else if (this.zoomSteps != null) this.zoomSteps += step
    // The place follows the branch under the point the zoom is about (render.ts findHere).
    this.renderer.anchor = [sx, sy]
    const ceiling = this.zoomCeiling(sx, sy)
    clearTimeout(this.settleTimer)
    const rest = () => { if (this.pointers > 0) return; if (this.gesturing()) this.settleTimer = window.setTimeout(rest, 120); else this.settleZoom(sx, sy) }
    this.settleTimer = window.setTimeout(rest, 300)
    // A zoom in with nothing to go into under the point (zoomTarget, resolved here once, before the view moves) holds at
    // once and says so, at every size: it never zooms first, never pages to a neighbour at the same zoom. On a map read
    // by width so does a notch or + that would only hold where the view rests (restOnLanding, dry: no landing further in
    // under the point; 200%: the product's landing went 1.817 to 2.07 and back). So does every notch after it in the
    // same gesture.
    if (fresh) this.target = f > 1 ? this.zoomTarget(sx, sy) : -1
    if (f > 1 && (fresh ? this.target < 0 || (kind !== 'free' && !!this.builds?.read && this.restOnLanding(sx, sy, this.cam.z, undefined, true)) : this.holding)) {
      if (fresh) {
        this.holding = this.stepOnly = true
        if (this.builds?.read) this.restedAt = [sx, sy]
      }
      // Every notch that holds says so again, so the notice stays while the wheel holds (1440, 200%: the first notch said
      // "Point at a card…", the second and third hid it and said nothing).
      this.stoppedAt = -1
      this.ceilingHint(f, Infinity, { z: this.cam.z, card: this.zoomPlace.at(-1)! }, 'Escape steps out')
      return
    }
    // On a map read by width, a step that begins a gesture starts for its landing at once, never a drift and a pause
    // before it moves: + or - at the press; a wheel notch once no other has followed it within LONE_MS (a burst of
    // notches zooms notch by notch, and rests by where it ends). Past the last landing it stays, and says so.
    // A step that lands back on the place the gesture began in held, and says so; one that went in says nothing (the
    // place under the point moves with the zoom before the step: 200%, a notch on "Sync you can trust" entered it and
    // said "Point at a card").
    const step1 = () => {
      if (!this.restOnLanding(sx, sy, this.zoomFrom, App.STEP_MS)) return false
      this.stepOnly = true
      if (f > 1 && this.aim && this.nodeOf(this.aim) === this.zoomPlace.at(-1)) this.ceilingHint(f, Infinity, { z: this.cam.z, card: this.zoomPlace.at(-1)! }, 'Escape steps out')
      return true
    }
    if (fresh && kind === 'key' && this.builds?.read && step1()) return
    if (fresh && kind === 'notch' && this.builds?.read) {
      const steps = this.zoomSteps
      window.setTimeout(() => { if (this.zoomFrom != null && this.zoomSteps === steps && !this.stepOnly) step1() }, App.LONE_MS)
    }
    // A notch that comes while a lone notch's step flies makes it a burst: the zoom goes on to where the burst's notches
    // take it from where the gesture began (every notch the same step), not from wherever the step's flight had got to.
    const by = this.stepOnly && this.zoomFrom != null ? (this.zoomFrom * this.wheelBy) / this.cam.z : f
    this.stepOnly = false
    this.ceilingHint(f, this.cam.targetZ * f, ceiling, 'Escape steps out')
    this.cam.zoomAt(sx, sy, by, ceiling.z, this.floorZoom() * 0.6)
    this.dirty = true
  }

  /** The zoom a gesture's wheel notches, keys and trackpad deltas have asked for so far, as a factor of where it began. */
  private wheelBy = 1

  /** How long a wheel notch waits for another before it is a lone one and steps to its landing (a burst's come 10-50 ms apart). */
  private static readonly LONE_MS = 120

  /**
   * A zoom gesture (the wheel, a pinch, + and -) has come to rest about screen point (sx, sy). A pan never comes here:
   * it changes neither the zoom, the place nor the layout. On a map that reads products by width (a phone, 200%) the
   * view eases to the nearest landing (restOnLanding). On a desktop, out past the portfolio's fit the portfolio eases back
   * to its fit, and a product zoomed into is never left a closed card: while its cards cannot be named yet, the view
   * eases on to its landing. Stopped at the zoom's ceiling about a point off the card that set it (a gutter, a band), the
   * view eases the least way onto that card (logic.ts coverPan), so the stop never rests on a strip of empty stage.
   */
  private settleZoom(sx: number, sy: number) {
    const from = this.zoomFrom, began = this.zoomPlace
    this.zoomFrom = null
    // A lone step (a notch, + or -) already started for its landing (zoomBy): that is its rest.
    if (this.stepOnly) { this.stepOnly = false; return }
    // A spread over nothing to go into (a band, a gap: zoomTarget) held where it began: it rests there, the place too, and
    // says so (pinchRests), at every size (390, a spread on Sync's band eased onto "Stop the white flash…"; 320 held).
    if (this.pinching && this.target < 0 && from != null && Math.abs(this.cam.z / from - 1) < 1e-3) return
    if (this.builds?.read) { if (this.restOnLanding(sx, sy, from)) return }
    else {
      if (this.cam.targetZ < this.portfolioView()[2] * 0.999) { this.fitAll(false); return }
      const place = this.where().at(-1)!
      if (from != null && this.cam.z > from * 1.001 && place > 0 && this.backlog.tree.nodes[place].kind === 'product' && !this.atAim() && this.renderer.innerShown(place) <= 0.02) {
        this.flyToPlace(place, this.landed(place, true), false)
        return
      }
      // Wheeled in from outside a product, short of its landing: once its card is large enough (logic.ts wheeledIn) it is
      // gone into, the view easing to its landing.
      const P = this.chain(this.zoomCeiling(sx, sy).card)[1] ?? 0
      if (from != null && this.cam.z > from * 1.001 && P > 0 && !began.includes(P)) {
        const w = this.rectOf(P)[2]
        if (this.cam.z < this.landing(P, true).view[2] * 0.999 && wheeledIn(w * this.cam.z, w * this.portfolioView()[2], this.cam.w, this.cam.h)) {
          this.flyToPlace(P, this.landed(P, true), false)
          this.selectWithin(P)
          return
        }
      }
    }
    const c = this.zoomCeiling(sx, sy), z = this.cam.z, [x, y, w, hh] = this.rectOf(c.card), [ax, ay] = this.cam.toWorld(sx, sy)
    // A zoom in never goes back out: over a band, a gap or a body whose landing is shallower than the view (the product's
    // strip over a column landed on, the margin beside an item's open face) the view holds where it is, the place too,
    // as over a gap inside a column at its landing; the ceiling's notice says to point at a card (it flew out to the
    // ancestor's landing: 1440 This week 6.49 to Harbor 3.94, the queue 46.26 to its epic 19.76).
    if (c.band && from != null && z >= from * 0.999 && z > c.z * 1.02) return
    // Stopped over a band or a gap at the landing of the card holding it: the view eases to that landing's frame, the card
    // the place; held still on that landing already, it is not fitted again (1440, Harbor's landing 3.938 to 3.937 over
    // the margin above its band).
    if (c.band && z >= c.z * 0.98) {
      if (from != null && Math.abs(z / from - 1) < 1e-3 && this.where().at(-1) === c.card) return
      this.flyToPlace(c.card, this.landed(c.card, true), false)
      return
    }
    // A zoom in held still at its ceiling moves nothing: it never pans onto a card holding the place (1440, at the dark
    // flash's landing a second notch over the Sync epic's pinned label panned onto the epic, the place going up to it).
    if (from != null && this.wheelBy > 1 && Math.abs(z / from - 1) < 1e-3) return
    // Only a stop off the card (in a gutter, on a band): zoomed about a point on the card, the view stays where it was put.
    if (z < c.z * 0.98 || (ax >= x && ay >= y && ax <= x + w && ay <= y + hh)) return
    const [px, py] = this.cam.toScreen(x, y)
    const [dx, dy] = coverPan([px, py, w * z, hh * z], this.cam.w, this.cam.h)
    if (Math.abs(dx) + Math.abs(dy) >= 1) this.flyToView([this.cam.x - dx / z, this.cam.y - dy / z, z])
  }

  /** A drag or a fling was let go and the view has not come to rest since: at rest it shows a name (landmark). */
  private panned = false

  /** The view before a drag on the minimap began: the step it records leaves from there. */
  private miniFrom: View | null = null

  /** Where the view last settled (settle): a rest at another spot is a move to settle. */
  private settledAt: [number, number, number] | null = null
  /** The view's words the address was last written with (settle). */
  private addressed = ''
  /** The deepest place a rest has had since the zoom last changed: a move at the same zoom names none deeper (pannedPlace). */
  private restDepth = 1

  /**
   * A move at the same zoom rests in place `node` at view `end` (settle reads it off the stage; a phone's swipe, a desktop
   * drag and a held scroll name it: lookAtRest): that is where the view rests, as a go-to's landing is (aim). So a live
   * change keeps it the place, a docked notice makes its room there and a sheet opening refits it (a groomer's move under
   * a column scrolled 30 px made a card of another column the place: the rest named it by its index in the old layout).
   */
  private restAt(node: number, end: [number, number, number]) {
    this.aim = this.aimOn(node, this.onCard(node, end), end, { rest: true, flight: this.cam.flight })
  }

  /**
   * The one step every move ends in, once nothing moves the view (a drag, a fling and the ease after them, the minimap
   * dragged or clicked, the wheel, a pinch, a key, a go-to): from where the view rests, the place; a selection outside it
   * goes (logic.ts selectionStays); then the address and the history entry are written from the same view. A move at the
   * same zoom names the place from the stage alone (pannedPlace from the portfolio), never from the way the view got there
   * (390: a 16 ms flick and a 50 ms one to the same spot, Harbor over 94% of the map, named Portfolio and Harbor Notes;
   * 1440: from This week a drag to Later kept the week's card selected, Rename edited it and the address carried both; a
   * minimap drag left the address on the place it began). A go-to's own place stands where it landed: it chose it, and
   * the selection with it. Runs on every still frame; does nothing where nothing changed.
   */
  /** The place a move at the same zoom rests in, read off the stage alone (logic.ts pannedPlace), root first. */
  private pannedHere(): number[] {
    const kept = this.keptPlace()
    if (kept > 0) return this.chain(kept)
    const t = this.backlog.tree, r = this.renderer, c = this.cam
    const map = { rect: (i: number) => r.screenRect(i) as Rect, children: (i: number) => t.children[i] }
    const kinds = { card: (i: number) => !t.nodes[i].cell && t.nodes[i].kind !== 'product', column: r.landed ? (i: number) => !!t.nodes[i].cell : undefined }
    return pannedPlace(map, c.w, c.h, [0], this.restDepth, kinds)
  }

  /**
   * The place the view last landed or rested on (the aim's card), where a move at its zoom is a nudge: under NUDGE_PX from
   * there, and that card still holds the map's centre where it held it there. A nudge keeps the place and its zoom, whatever
   * else the stage now shows (1440 ?in=i:e-sync: an 8 px drag named This week, the landing frame showing its siblings too,
   * and eased from z 19.76 to 6.49). A longer drag names the place from the stage (a 340 px drag leaves an epic taller than
   * the map, its card still over all of it). -1 where it does not.
   */
  private keptPlace(): number {
    const a = this.aim, c = this.cam
    if (!a) return -1
    const n = this.nodeOf(a), [ex, ey, ez] = a.end
    if (n <= 0 || Math.abs(Math.log(c.z / ez)) > 1e-6) return -1
    const [x, y, w, h] = this.renderer.screenRect(n), lx = x + (c.x - ex) * c.z, ly = y + (c.y - ey) * c.z
    // The centre only where it held it there (1280: This week's landing stands left of the centre, its neighbours beside it).
    const centred = (l: number, t: number) => l <= c.w / 2 && l + w >= c.w / 2 && t <= c.h / 2 && t + h >= c.h / 2
    if (centred(lx, ly) && !centred(x, y)) return -1
    return Math.hypot(lx - x, ly - y) < App.NUDGE_PX ? n : -1
  }

  /** How far a move goes, CSS px, and still keeps the place it began in (keptPlace). */
  private static readonly NUDGE_PX = 24

  /**
   * Whether the view's last move has been settled (settle), no zoom gesture or drag waits to come to rest, and no layout is
   * being made: one started by Details opening beside the map swaps in after the camera rests, and reshapes the cards.
   */
  settledNow(): boolean {
    const c = this.cam, s = this.settledAt
    return !this.building && this.zoomFrom == null && !this.panned && !!s && s[0] === c.x && s[1] === c.y && s[2] === c.z && this.addressed === JSON.stringify(this.view())
  }

  private settle() {
    // The notice's room, owed since a gesture, or for a landing reached while the notice shows, is made where the view rests.
    if (this.noticeDue || (this.noticeDocked() && this.roomed !== this.aim && this.atAim())) { this.noticeDue = false; this.noticeRoom() }
    const c = this.cam, was = this.settledAt, aimed = this.atAim()
    if (!was || was[0] !== c.x || was[1] !== c.y || was[2] !== c.z) {
      const pan = !!was && Math.abs(Math.log(c.z / was[2])) < 1e-6
      if (!pan) this.restDepth = this.where().length
      // A rest a phone's swipe named its place for (landmark) keeps it.
      if (pan && aimed && this.aim!.rest) this.restDepth = Math.max(this.restDepth, this.chain(this.nodeOf(this.aim!)).length)
      else if (pan && !aimed) {
        const here = this.pannedHere()
        this.restAt(here.at(-1)!, [c.x, c.y, c.z])
        this.restDepth = Math.max(this.restDepth, here.length)
        this.dirty = true
      }
      const s = this.renderer.selected
      // A go-to's landing too (390: a pinch out rested on the portfolio's landing with Checkout's This week selected).
      if (s > 0 && !selectionStays(this.where(), this.chain(s))) {
        this.renderer.selected = -1
        this.dirty = true
        this.refreshPanels()
      }
      this.settledAt = [c.x, c.y, c.z]
    }
    // A search's preview is no place the view has been: nothing is written till it ends.
    if (this.peekFrom) return
    const v = this.view(), key = JSON.stringify(v)
    // A step recorded with words the view no longer has (a card gone into, then let go as the place) is written again.
    if (key === this.addressed && this.places.says(v)) return
    this.addressed = key
    this.places.update(v)
    this.refreshBar()
  }

  /**
   * A drag on the minimap let go. Far from where it began (more than a stage away) and deeper than a column's landing,
   * where the view is a speck on the minimap, it lands as a click there does (miniPick: the column or the product it is
   * on, framed as its link frames it), never on a slab of blank epic ground (1920, from the queue at z 64.9 to Ledgerly:
   * 85% of the stage blank). Else it rests as a drag on the map does. Either way it is a step from where it began that
   * drops the visits at or below where it lands: Back from there climbs.
   */
  private miniDrop() {
    const from = this.miniFrom!, c = this.cam, t = this.backlog.tree
    this.miniFrom = null
    // Let go over the black between products it lands as a click on the nearest product there does (minimapDrop), the
    // same at any speed (it rested by how far the rubber band had given: Ledgerly in 20 steps, Harbor's Done in 3).
    if (minimapPlace(t, this.world.rect, c.x, c.y) < 0) {
      const i = minimapDrop(t, this.world.rect, c.x, c.y), s = this.renderer.selected
      if (i > 0) { this.restOn(i, s > 0 && t.isAncestor(i, s) ? s : -1, from, true); return }
    }
    const far = Math.abs(c.x - from.x) * c.z > c.w || Math.abs(c.y - from.y) * c.z > c.h
    const i = far ? minimapPlace(t, this.world.rect, c.x, c.y) : -1
    // The column the release is on, else the product's column nearest it: deeper than its landing is past a column's zoom.
    const gap = (k: number) => { const [x, y, w, hh] = this.rectOf(k); return Math.hypot(Math.max(x - c.x, 0, c.x - x - w), Math.max(y - c.y, 0, c.y - y - hh)) }
    const col = i > 0 && t.nodes[i].cell ? i : i > 0 ? t.children[i].filter(k => !!t.nodes[k].cell).reduce((b, k) => (b < 0 || gap(k) < gap(b) ? k : b), -1) : -1
    if (i > 0 && col > 0 && c.z > this.landing(col, true).view[2] * 1.05) {
      const s = this.renderer.selected
      this.restOn(i, s > 0 && t.isAncestor(i, s) ? s : -1, from, true)
      return
    }
    this.panned = true
    this.dragFrom = from.here ? t.byId.get(from.here) ?? 0 : 0
    this.landmarked = false; this.carded = false; this.held = false
    this.places.record(from, from, true)
  }

  /**
   * A click on the minimap goes to the place it is on (minimapPlace: a column, else a product) as its link frames it,
   * a step that drops the visits at or below it, so Back from there climbs: a selection inside it stays, any other goes.
   * A click on the black between products names nothing and does nothing.
   */
  private miniPick(wx: number, wy: number) {
    const t = this.backlog.tree, i = minimapPlace(t, this.world.rect, wx, wy), s = this.renderer.selected
    if (i <= 0) return
    this.restOn(i, s > 0 && t.isAncestor(i, s) ? s : -1, this.view(), true)
  }

  /**
   * A drag or a fling at rest: where no card's or band's name is whole in the clear map (a drag let go over a gap inside a
   * column at an item's zoom: 1920, This month over 73% of the map and not a word on it), the view eases the shortest way
   * that brings a drawn card's top strip, where its name stands, into the clear map (logic.ts landmarkPan), at the same
   * zoom; the place then follows what it shows, as after any drag.
   */
  private landmark() {
    this.lookAtRest()
    // The place the drag began in is asked about until its rest is final: an ease below (a card brought whole) can take the
    // view into another place, which then rests on its landing (1920: a drag from This week eased a card in and rested in
    // This month, 74 px off its frame).
    if (!this.panned) this.dragFrom = -1
  }

  private lookAtRest() {
    // A phone's drag rests as its one touch model says (camera.ts TOUCH): on a page, never between two, never past its foot.
    // A desktop or 200% drag that leaves the place it began in, or its zoom, rests on a landing (deskRest).
    const page = this.swipeRest() ?? this.deskRest()
    // A scroll held over its place eases there, and its rest is then looked at once more (a short column held whole at
    // 1440 can still leave the map mostly bare: the eases below bring cards in).
    if (page && 'scroll' in page && page.scroll) { this.flyToView(page.view); this.held = true; this.panned = true; return }
    if (page) {
      const c = this.cam, v = page.view, t = this.backlog.tree
      const end = Math.hypot(v[0] - c.x, v[1] - c.y) * c.z >= 0.5 || Math.abs(Math.log(v[2] / c.z)) > 1e-6 ? this.flyToView(v, App.PAGE_MS) : [c.x, c.y, c.z] as [number, number, number]
      // The page it rests on is the place there (settle keeps it); a selection outside that place and the cards holding it goes.
      this.restAt(page.place, end)
      const s = this.renderer.selected
      if (s > 0 && s !== page.place && !t.isAncestor(page.place, s) && !t.isAncestor(s, page.place)) { this.renderer.selected = -1; this.refreshPanels() }
      this.dirty = true
      return
    }
    const r = this.renderer, t = this.backlog.tree, s = this.stage(), areas = s.clear.length ? s.clear : [[0, 0, s.w, s.h] as Rect]
    const whole = ([x, y, w, hh]: Rect) => areas.some(a => x >= a[0] - 0.5 && y >= a[1] - 0.5 && x + w <= a[0] + a[2] + 0.5 && y + hh <= a[1] + a[3] + 0.5)
    if (r.shownText().some(l => /^(title|otitle|htitle|tsticky|hsticky)$/.test(l.role) && l.alpha > 0.5 && l.px >= l.floor - 0.01 && whole(l.box))) {
      // A name is whole, but a rest that leaves the map mostly empty (a 13 px label in a corner over 80% blank at 1440;
      // over half the stage black on a phone) eases at the same zoom to bring cards in (logic.ts fillPan). On a desktop a
      // card counts by its face, an open one by its band; on a phone an open card counts whole. A product counts not at
      // all: what is empty there is its ground and the black between products (1920 program, z 29: a rest 70% black and
      // 30% bare Atlas Data Pipeline ground counted as covered). At the portfolio the products are the cards, counted whole
      // (390: a drag rested 70% black, its cards counted as none). The cards list holds the epics and items among them.
      // A rest held over its place (deskRest) brings in only that place's cards: 1440, Harbor dragged 283 px and
      // held back over itself was eased on into Ledgerly's This week, whose cards cover more of the map than Harbor's timeline.
      const kept = this.held ? this.pannedHere().at(-1)! : 0
      const phone = matchMedia(PHONE).matches, portfolio = this.where().length <= 1, area = areas.reduce((b, a) => (a[2] * a[3] > b[2] * b[3] ? a : b)), faces: Rect[] = [], cards: Rect[] = []
      for (let i = 1; i < t.nodes.length; i++) {
        if (r.innerShown(t.parent[i]) < 0.5 || (!portfolio && t.nodes[i].kind === 'product') || (kept > 0 && !t.isAncestor(kept, i))) continue
        const [x, y, w, hh] = r.screenRect(i)
        if (x > 2 * s.w || y > 2 * s.h || x + w < -s.w || y + hh < -s.h) continue
        // An open card on the stage whose band is not drawn (a phone's Done column cut above its band: one card over an
        // empty stage, counted as 90% covered) is ground: only the cards drawn in it count.
        const onStage = x < s.w && y < s.h && x + w > 0 && y + hh > 0
        if (phone && r.innerShown(i) >= 0.5 && onStage && !r.bandDrawn(i)) continue
        const face: Rect = !phone && r.innerShown(i) >= 0.5 ? [x, y, w, hh * headerShare(t, i)] : [x, y, w, hh]
        faces.push(face)
        if (!t.nodes[i].cell && t.nodes[i].kind !== 'product') cards.push(face)
      }
      const x0 = Math.min(...areas.map(a => a[0])), y0 = Math.min(...areas.map(a => a[1]))
      const span: Rect = [x0, y0, Math.max(...areas.map(a => a[0] + a[2])) - x0, Math.max(...areas.map(a => a[1] + a[3])) - y0]
      // A desktop rest shows one card whole, clear of the minimap, else eases the least way to one (1440 Q3 2027 at z 20: two
      // folded epics cut off the left edge and a quarter's header under the minimap, 6% of the stage; a scroll down Atlas
      // Payments' Q3 left its one epic under the minimap and off the left edge over a well-covered map), then is looked at
      // once more.
      const seen = !phone && !portfolio && !this.carded ? wholeCardPan(cards, areas) : null
      if (seen) {
        this.flyToView([this.cam.x - seen[0] / this.cam.z, this.cam.y - seen[1] / this.cam.z, this.cam.z])
        this.carded = true
        this.panned = true
        return
      }
      // A phone wants half its map covered: the ease fires under 55%, a margin over half, and takes a pan that reaches it
      // where one does; a desktop under 30% (1440, a drag rested on the black between Harbor and its neighbour, under 15%
      // of the stage covered; 1920's program 75% bare product ground), and first epics and items over 15% of it where
      // a pan reaches them (200%: from an item a drag rested on an empty This month, its band alone over 30%), never
      // trading them for bands (the 30% pan there took 28% of epics off the stage for This month's band).
      const least = Math.min(0.15, coverShare(cards, span)), bands = phone ? null : fillPan(faces, area, 0.3, 12, span)
      const fill = phone ? fillPan(faces, area, 0.55, 12, span) : fillPan(cards, area, 0.15, 12, span) ?? (bands && coverShare(cards, span, ...bands) >= least ? bands : null)
      if (fill) {
        this.flyToView([this.cam.x - fill[0] / this.cam.z, this.cam.y - fill[1] / this.cam.z, this.cam.z])
        if (!this.landmarked) { this.landmarked = true; this.panned = true }
      }
      return
    }
    const tall = Math.max(...areas.map(a => a[3])), spots: Rect[] = []
    for (let i = 1; i < t.nodes.length; i++) {
      if (r.innerShown(t.parent[i]) < 0.5) continue
      const [x, y, w, hh] = r.screenRect(i)
      if (w >= 60) spots.push([x, y, w, Math.min(hh, Math.max(140, 0.3 * tall))])
    }
    const pan = landmarkPan(spots, areas)
    if (pan && Math.hypot(...pan) >= 1) {
      this.flyToView([this.cam.x - pan[0] / this.cam.z, this.cam.y - pan[1] / this.cam.z, this.cam.z])
      // Once that ease rests, the rest is looked at once more, a name now whole: the map may still be mostly empty (390,
      // Harbor's Done cut above its card's name: the ease brought "Ship the Tuesday release" in over a 73% empty stage).
      if (!this.landmarked) { this.landmarked = true; this.panned = true }
    }
  }

  /** The rest after this drag has been looked at once already (landmark): an ease that brought a name in is looked at once more, never again. */
  private landmarked = false
  /** This drag's rest has eased once to bring a card whole into a bare map (landmark): never twice. */
  private carded = false
  /** This drag's scroll is held over its place (deskRest), eased there or let go there: looked at once, so the rest's other eases are not undone. */
  private held = false

  /** How long a swipe's ease onto its page takes, in ms; how long a finger may stand still before it lifts and still flick. */
  private static readonly PAGE_MS = 320
  private static readonly SWIPE_WINDOW = 100

  /**
   * The drag a finger last let go on a phone's pages: the pages and the place when it came down, the view's centre then
   * (world), how fast it was let go across or, a scroll, down (screen px/ms) and whether it went more across than down.
   */
  private swipe: (PageStart & { liftY: number; vx: number; vy: number; sideways: boolean }) | null = null

  /** The page a drag on a phone begins on from the view now (pageStart), and the clear map's height, as the browser suite reads them. */
  touchPage() {
    const p = this.pageStart()?.from, s = this.stage(), [, , , h] = (s.clear.length ? s.clear : [[0, 0, s.w, s.h] as Rect]).reduce((b, a) => (a[2] > b[2] ? a : b))
    return p ? { id: this.renderer.data[p.i].id, kind: p.kind, x: p.x, z: p.z, lo: p.lo, hi: p.hi, h } : null
  }

  /**
   * The pages a drag at the view's zoom can rest on (camera.ts TOUCH, a phone only), read where the finger comes down: the
   * deepest card of the place whose landing is this zoom and spans the clear width, and as its kind says either it alone
   * (the portfolio at its fit) or the cards beside it under the same card that land so too (the products one under
   * another; 390 This week and This month; 320 Harbor's four columns one under another). With them the page the view is
   * on, the place and the view's centre. Null elsewhere: on a desktop and at 200% a drag rests where it is let go.
   */
  private pageStart(): PageStart | null {
    if (!this.builds?.read || !matchMedia(PHONE).matches) return null
    const c = this.cam, at = this.where(), place = at.at(-1) ?? 0
    for (const i of [...at].reverse()) {
      const from = this.pageOf(i, c.z)
      if (from) return { pages: this.pagesBeside(from), from, place, x: c.x, y: c.y }
    }
    return null
  }

  /** Card i as a page a drag at zoom z can rest on (pageStart), or null where its landing is at another zoom or narrower than the clear map. */
  private pageOf(i: number, z: number): Page | null {
    const t = this.backlog.tree, s = this.stage(), clear = s.clear.length ? s.clear : [[0, 0, s.w, s.h] as Rect]
    const [, top, clearW, tall] = clear.reduce((b, a) => (a[2] > b[2] ? a : b))
    if (i < 0 || i >= t.nodes.length) return null
    const kind: PageKind = i === 0 ? 'portfolio' : t.nodes[i].kind === 'product' ? 'product' : t.nodes[i].cell ? 'column' : t.children[i].length ? 'epic' : 'item'
    const l = i === 0 ? { node: 0, view: this.portfolioView() } : this.landing(i), [, y, w, hh] = this.rectOf(i), [lx, ly, lz] = l.view
    if (l.node !== i || Math.abs(Math.log(lz / z)) >= 0.02 || (i > 0 && w * lz < 0.8 * clearW)) return null
    // Its landing's height, top first; taller than the clear map, down to where its foot meets the clear map's foot.
    const hi = hh * lz <= tall ? ly : Math.max(ly, y + hh - (top + tall - this.cam.h / 2) / lz)
    return { i, kind, x: lx, z: lz, top: y, foot: y + hh, lo: ly, hi }
  }

  /** The pages a drag from page `from` can rest on: it alone, or as its kind says the cards beside it under the same card that land so too. */
  private pagesBeside(from: Page): Page[] {
    const t = this.backlog.tree
    return TOUCH[from.kind].pages === 'itself' ? [from] : t.children[t.parent[from.i]].map(i => this.pageOf(i, from.z)).filter((p): p is Page => !!p)
  }

  /**
   * A drag's pages read again on a new layout (a live change laid out under the finger): the same cards by id, at their new
   * landings, and the view's centre it began at carried over as the view was (`map`, the world scaled by `k`). Null where
   * the view was not kept on a card, or the page it began on is no page now.
   */
  private rebasePages(p: PageStart, map: (x: number, y: number) => [number, number], k: number, old: Backlog['tree']): PageStart | null {
    const t = this.backlog.tree, id = (i: number) => (i === 0 ? 0 : t.byId.get(old.nodes[i].id) ?? -1)
    const from = this.pageOf(id(p.from.i), p.from.z / k)
    if (!from) return null
    const [x, y] = map(p.x, p.y), place = id(p.place)
    return { pages: this.pagesBeside(from), from, place: place >= 0 ? place : from.i, x, y }
  }

  /** Called as a new layout is swapped in under a finger (swap): the pointer handlers carry what they hold over to it. */
  private relaid: ((map: ((x: number, y: number) => [number, number]) | null, k: number, old: Backlog['tree']) => void) | null = null

  /**
   * Where a drag let go on a phone rests (landmark), and the place there: where touchRest puts it, at its page's zoom. Back
   * on the page it began on, the place it began in stays while it still shows half of itself (or half the map): a nudge
   * on an item a phone frames in its column (320) keeps the item. On another page, that page is the place: a swipe from
   * the queue that rests on "Retry sends with backoff" alone is in it, not in their epic. Null with no swipe on pages.
   */
  private swipeRest(): { view: [number, number, number]; place: number } | null {
    const sw = this.swipe
    this.swipe = null
    if (!sw) return null
    const s = this.stage(), [, top, w, tall] = (s.clear.length ? s.clear : [[0, 0, s.w, s.h] as Rect]).reduce((b, a) => (a[2] > b[2] ? a : b))
    const c = this.cam, r = touchRest(sw.pages, { from: sw.from, fromX: sw.x, fromY: sw.y, liftY: sw.liftY, vx: sw.vx, vy: sw.vy, sideways: sw.sideways }, c.x, c.y, c.z, w, tall)
    const view: [number, number, number] = [r.x, r.y, r.page.z]
    if (r.page.i !== sw.from.i) return { view, place: r.page.i }
    const [, y, , hh] = this.rectOf(sw.place), y0 = (y - view[1]) * view[2] + c.h / 2, y1 = y0 + hh * view[2]
    const shown = Math.min(y1, top + tall) - Math.max(y0, top)
    return { view, place: shown >= 0.5 * Math.min(hh * view[2], tall) - 0.5 ? sw.place : r.page.i }
  }

  /** The place a desktop or 200% drag began in (a phone's drags rest by its pages); -1 for none. Read once, where it rests (deskRest). */
  private dragFrom = -1

  /**
   * Where a desktop or 200% drag rests (landmark) that left the place it began in, or whose zoom is not the landing zoom of
   * the place it rests in: on a landing, framed as that place's address reopens it (linkFrame), so a card is whole and the
   * address reopens what is seen. A column or an epic is its own landing; a product the view is deeper than (bare ground
   * between its columns at an item's zoom) gives way to the card drawn nearest the map's centre whose landing is nearest
   * this zoom: an item's open face at item depth. A drag within the place it began in, at that place's zoom, is a scroll and
   * rests where let go. (1440: from the queue, (-400,0) then (-325,-491) rested in This week at z 19.76, every card cut,
   * which reopened at 6.49; 200%: from This week a (-128,202) drag rested between This week and This month at z 2.4,
   * cards cut on both sides.) Null for a drag it does not take.
   */
  private deskRest(): { view: [number, number, number]; place: number; scroll: boolean } | null {
    const began = this.dragFrom
    if (began < 0 || matchMedia(PHONE).matches) return null
    const t = this.backlog.tree, r = this.renderer, c = this.cam, here = this.pannedHere().at(-1)!
    if (here <= 0) return null
    const depth = (i: number) => Math.abs(Math.log(this.linkFrame(i, -1).view()[2] / c.z))
    const off = depth(here)
    if (here === began && off < 0.02) {
      // A scroll, held over the place once (logic.ts holdScroll): never past its foot or off a side it fits within.
      const f = this.linkFrame(here, -1)
      if (this.held || f.node !== here) return null
      const held = holdScroll([c.x, c.y, c.z], f.view(), this.rectOf(here), this.stage())
      if (Math.hypot(held[0] - c.x, held[1] - c.y) * c.z >= 0.5) return { view: held, place: here, scroll: true }
      // Over its place as it was let go: held there too, so a bare rest brings in this place's own cards only (1440: Harbor
      // dragged 100 px, whole on the map, was eased on to Trailhead, two products along, and landed in its Q1).
      this.held = true
      return null
    }
    let place = here
    if (t.nodes[here].kind === 'product' && this.linkFrame(here, -1).view()[2] < c.z / 1.02) {
      let best = -1, score = [Infinity, Infinity]
      for (let i = 1; i < t.nodes.length; i++) {
        if (t.nodes[i].kind === 'product' || r.innerShown(t.parent[i]) < 0.5 || !t.isAncestor(here, i)) continue
        const [x, y, w, hh] = r.screenRect(i)
        if (x > c.w || y > c.h || x + w < 0 || y + hh < 0) continue
        const d = depth(i), gap = Math.hypot(Math.max(x - c.w / 2, 0, c.w / 2 - x - w), Math.max(y - c.h / 2, 0, c.h / 2 - y - hh))
        // Depths within a fifth of each other count alike: the nearest of those to the centre.
        const sc = [Math.round(d / 0.2), gap]
        if (sc[0] < score[0] || (sc[0] === score[0] && sc[1] < score[1])) { score = sc; best = i }
      }
      if (best > 0) place = best
    }
    // An empty column is no rest for a drag (1920: from This week a drag rested on Ledgerly's empty Later, "Nothing here
    // yet" over 5% of the map): the column beside it nearest the map's centre that holds cards is.
    if (t.nodes[place].cell && !t.children[place].length) {
      const gap = (i: number) => { const [x, y, w, hh] = r.screenRect(i); return Math.hypot(Math.max(x - c.w / 2, 0, c.w / 2 - x - w), Math.max(y - c.h / 2, 0, c.h / 2 - y - hh)) }
      place = t.children[t.parent[place]].filter(i => t.nodes[i].cell && t.children[i].length).reduce((b, i) => (b === place || gap(i) < gap(b) ? i : b), place)
    }
    // The place's own layout (a column at 200% draws its epics folded, as ?in=<column> does; an epic open), then its frame.
    this.ensureFor(place)
    const s = r.selected, f = this.linkFrame(place, s > 0 && t.isAncestor(place, s) ? s : -1)
    return { view: f.view(), place: f.node, scroll: false }
  }

  /**
   * On a map that reads products by width, a zoom gesture at rest about screen point (sx, sy) eases to the nearest
   * landing (logic.ts restRung): the portfolio's fit; the by-width landing of the product under the point; or, inside a
   * product read by width, the landing of the column, epic or item under the point. The layout is switched only here and
   * on a go-to, never mid-gesture or on a pan. A landing taller than the map keeps the point's spot (the part read stays
   * in view), except that from the portfolio a product lands top first. Stepping back out to a landing the gesture began
   * inside returns to the frame the view left it at (leftView). On past an item's landing it eases back to it: its frame
   * is the last landing (the ceiling's notice says so). False with no product on the map. `ms`: the flight's length.
   * With `dry`, nothing moves: whether a step in from here holds (the landing it would rest on is the one the view rests
   * on, or one it would go back out to), so a notch that holds never zooms first (200%: 1.817 to 2.07 and back).
   */
  private restOnLanding(sx: number, sy: number, from: number | null, ms?: number, dry = false): boolean {
    const builds = this.builds!, read = builds.read!, t = this.backlog.tree, stage = this.stage(), steps = this.zoomSteps ?? 0
    const [ax, ay] = this.cam.toWorld(sx, sy)
    const tall = this.renderer.tallAt(sx, sy)
    const line = this.chain(tall > 0 ? tall : ceilingCard({ rect: i => this.rectOf(i), children: i => t.children[i] }, ax, ay)), P = line[1] ?? 0
    const fr = builds.flat.world.rect, fit = portfolioZoom([fr[0], fr[1], fr[2], fr[3]], stage, this.grid.byWidth)[2]
    if (P <= 0) { if (dry || this.cam.z > fit * 1.001 || this.readLayout()) return false; if (!this.outPastFit(fit)) this.fitAll(false); return true }
    const clearW = Math.max(...(stage.clear.length ? stage.clear : [[0, 0, stage.w, stage.h] as Rect]).map(a => a[2]))
    const pw = this.rectOf(P)[2], now = pw * this.cam.z, inside = this.readLayout()
    // The landings are measured in the product's read layout, so only once the view is in it: its own too, which is wider
    // than the map where the product lands on its leading columns (390: a pinch out of Atlas Payments, 1484 px wide there,
    // was taken for one in, and went on into This week). From the portfolio's layout the product is the deepest landing,
    // PRODUCT_FILL of the clear width.
    const own = inside ? this.landing(P) : null
    const rungs: Rung[] = [{ node: 0, w: fr[P * 4 + 2] * fit }, { node: P, w: own?.node === P ? pw * own.view[2] : PRODUCT_FILL * clearW }]
    if (inside) for (const c of line.slice(2)) { const l = this.landing(c); if (l.node === c) rungs.push({ node: c, w: pw * l.view[2] }) }
    // The landing the gesture began on: the deepest of these holding the place it began in (a sibling item under the
    // fingers, beside the epic landed on, counts from their column).
    // A step in counts from the deepest landing the view is already as deep as, so it goes in under the pointer, never to
    // a neighbour's landing at the same zoom (200%: at This week's landing a notch over This month went to This month).
    const start = rungs.reduce((b, r, k) => (r.node === 0 || this.zoomPlace.includes(r.node) || (steps > 0 && from != null && r.w <= pw * from * 1.001) ? k : b), 0)
    const to = restRung(start, now, rungs, steps)
    if (!to) return false
    // A zoom in never goes back out: a landing it would rest on that is shallower than where it began, or a card holding
    // the place it began in, is no step in (200%: from This month's landing over the product's body, a notch went out to
    // Harbor). Nor is an item's landing left for its neighbour by a notch with the pointer where it landed (200%: "Stop
    // the white flash…", then "Move Export…" at the same zoom). The view holds where the gesture began, and says so.
    const began = this.zoomPlace.at(-1)!, inward = steps > 0 || (steps === 0 && from != null && this.cam.z > from * 1.001)
    const still = !!this.restedAt && Math.hypot(sx - this.restedAt[0], sy - this.restedAt[1]) < 4
    const back0 = to.node !== began && (to.node === 0 || t.isAncestor(to.node, began) || (from != null && to.w < pw * from * (steps > 0 ? 1.001 : 0.999)) || (began > 0 && !t.children[began].length && still))
    if (dry) return inward && from != null && (back0 || (to.node === began && this.atAim()))
    if (inward && from != null && this.zoomView && back0) {
      const v = this.zoomView
      this.aimAt(began, this.onCard(began, v), { ms })
      // Each gesture that holds here says so again (a second spread over the same band was silent: stoppedAt still named it).
      this.stoppedAt = -1
      this.ceilingHint(2, Infinity, { z: this.cam.z, card: began }, this.pinching ? App.PINCH_OUT : 'Escape steps out')
      this.restedAt = [sx, sy]
      return true
    }
    this.restedAt = [sx, sy]
    // Out to a landing the gesture began inside: the card it began in, just below that landing.
    const k = this.zoomPlace.indexOf(to.node), innerId = k >= 0 && k + 1 < this.zoomPlace.length ? this.backlog.data[this.zoomPlace[k + 1]].id : null
    const back = (node: number) => (innerId ? this.leftView(node, this.backlog.tree.byId.get(innerId) ?? -1) : null)
    if (to.node === 0) {
      if (!inside && this.outPastFit(fit)) return true
      // The portfolio as the view left it; else, read by width (a dozen products two across), keeping the gesture's spot at its fit's zoom and x.
      this.ensureFor(0)
      const wy = this.cam.toWorld(sx, sy)[1]
      this.aimAt(0, back(0) ?? (() => this.keepSpot(this.portfolioView(), 0, wy, sy)), { ms })
      this.selectWithin(0)
      return true
    }
    if (!inside) this.useBuild(read, P)
    // Every other landing a gesture rests on is framed as its link frames it (landing), or stepping back out as the view
    // left it: one frame, whichever way there.
    const node = to.node
    this.aimAt(node, back(node) ?? this.landed(node), { ms })
    this.selectWithin(node)
    return true
  }

  /**
   * A gesture or a key landed on card i (0 the portfolio): a selection outside it goes, so Details names the place, as
   * its link does; a selection inside it (an item zoomed out from to its epic) stays.
   */
  private selectWithin(i: number) {
    const s = this.renderer.selected
    if (s <= 0 || s === i || i === 0 || this.backlog.tree.isAncestor(i, s)) return
    this.renderer.selected = -1
    this.refreshPanels()
  }

  /**
   * Landing `view` of card i, moved up or down so world height `wy` stays at screen height `sy` where the card is taller
   * than the clear map: its top no lower than the landing puts it, its foot no higher than the clear map's foot.
   */
  private keepSpot(view: [number, number, number], i: number, wy: number, sy: number): [number, number, number] {
    const [lx, ly, z] = view, [, cy, , ch] = this.rectOf(i), H = this.cam.h, s = this.stage()
    const [, top, , tall] = (s.clear.length ? s.clear : [[0, 0, s.w, s.h] as Rect]).reduce((b, a) => (a[2] > b[2] ? a : b))
    if (ch * z <= tall) return view
    const keep = wy - (sy - H / 2) / z, most = cy + ch - (top + tall - H / 2) / z
    return [lx, Math.min(Math.max(keep, ly), Math.max(ly, most)), z]
  }

  /** The pinch under way met its ceiling: once it rests, pinchRests says why, if it held. */
  private pinchCapped = false

  /**
   * A pinch that met its ceiling has been let go: its notice says why it stopped only where it held, resting on the place
   * it began in: in an item, the last landing, "Nothing further"; elsewhere "Point at a card". One that went in says
   * nothing, wherever it rests (320, a 3.7x spread over Harbor's foot rested one landing in on This week and said "Nothing
   * further in here"; 390, a spread on "Stop the white flash…" from This week entered it and said "Point at a card").
   */
  private pinchRests() {
    if (!this.pinchCapped) return
    this.pinchCapped = false
    const place = this.where().at(-1)!
    if (place !== this.zoomPlace.at(-1)) return
    this.stoppedAt = -1
    this.ceilingHint(2, Infinity, { z: this.cam.z, card: place }, App.PINCH_OUT)
  }

  /** The card the zoom last stopped at its ceiling on, so the hint is said once per stop; -1 once the zoom backs off. */
  private stoppedAt = -1

  /**
   * Zooming past the ceiling says once, and truly, why it stops, and how to step out. The words come from the gesture's
   * target (zoomTarget), the same test that decided whether it moves: "Nothing further in here" only at an item's
   * ceiling (the place the gesture began in is an item, or the zoom went into one and stopped at its ceiling); anywhere
   * else (a band, a gap, the margin round a column or a product landed on) there are cards further in: "Point at a card
   * to go further in" (1440, This week's margin said "Nothing further" beside its three cards; 320, a pinch over Harbor's
   * foot that rested on This week said "Nothing further" for the nearest item's ceiling).
   */
  private ceilingHint(f: number, wanted: number, ceiling: { z: number; card: number }, out: string) {
    if (f < 1) { this.stoppedAt = -1; return }
    if (f === 1 || wanted <= ceiling.z * 1.001) return
    if (this.stoppedAt === ceiling.card) return
    this.stoppedAt = ceiling.card
    const t = this.backlog.tree, leaf = (i: number) => i > 0 && !t.children[i].length, aim = this.target
    const nothing = leaf(this.zoomPlace.at(-1)!) || (aim > 0 && leaf(ceiling.card) && (ceiling.card === aim || t.isAncestor(aim, ceiling.card)))
    this.notice(`${nothing ? 'Nothing further in here' : 'Point at a card to go further in'}; ${out}.`, App.CEILING_MS)
  }

  /** Fingers or mouse buttons down on the map, and when the wheel last turned (performance.now()). */
  private pointers = 0
  private wheelAt = -Infinity

  /** A gesture is under way: a finger or the mouse is down on the map or dragging the minimap, or a wheel is turning or still easing in. */
  private gesturing(): boolean {
    return this.pointers > 0 || !!this.miniFrom || this.cam.zooming || performance.now() - this.wheelAt < 250
  }

  /** The zoom at which the whole portfolio fills the view: zooming out stops at 0.6 of it. */
  private floorZoom() { return Math.min(this.cam.w / this.world.rect[2], this.cam.h / this.world.rect[3]) }

  private wireCanvas(canvas: HTMLCanvasElement) {
    // Where the first finger came down: on the page, the last spot it moved to, and the world point under it, which a
    // tap selects even if the map moved under the finger meanwhile.
    let down: { x: number; y: number; t: number; px: number; py: number; wx: number; wy: number } | null = null
    let vx = 0, vy = 0, lastMove = 0, paging: PageStart | null = null, placeDown = -1
    /** The finger's last spots across the page in a drag, with when (the events' time): a swipe's speed is read off its last SWIPE_WINDOW ms. */
    let track: [number, number, number][] = []
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      this.wheelAt = performance.now()
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const r = canvas.getBoundingClientRect()
      // One notch zooms the same step at every page zoom and screen (logic.ts wheelFactor).
      const [sx, sy] = this.ontoCard(e.clientX - r.left, e.clientY - r.top)
      this.zoomBy(wheelFactor(dy, e.ctrlKey), sx, sy, e.ctrlKey || Math.abs(dy) < 33 ? 'free' : 'notch')
    }, { passive: false })
    // Every finger or pointer on the map. One drags (a tap selects, two quick taps dive); two pinch, zooming
    // about their midpoint with the world point under it following the fingers; lifting ends a pinch with no selection.
    const pts = new Map<number, { x: number; y: number }>()
    let pinch: { d0: number; z0: number; wx: number; wy: number; ox: number; oy: number } | null = null
    /** A pinch happened since the first finger came down: lifting the last one selects nothing. */
    let pinched = false
    let lastTap = { t: -Infinity, x: 0, y: 0 }
    let lastType = 'mouse'
    // A live change laid out while a finger is down (swap): the world points held, the pages and the place a drag began
    // on are carried over to the new layout, so it rests as it would have with no change.
    this.relaid = (map, k, old) => {
      const id = (i: number) => (i > 0 ? this.backlog.tree.byId.get(old.nodes[i].id) ?? -1 : i)
      if (!map) { paging = null; placeDown = -1; return }
      if (down) [down.wx, down.wy] = map(down.wx, down.wy)
      if (pinch) { [pinch.wx, pinch.wy] = map(pinch.wx, pinch.wy); pinch.z0 /= k }
      if (paging) paging = this.rebasePages(paging, map, k, old)
      placeDown = id(placeDown)
    }
    const local = (e: { clientX: number; clientY: number }) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const pair = () => { const [a, b] = [...pts.values()]; return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } }
    // The place's world rectangle on screen (not the face drawn for it, which may stand taller than the card's own room).
    const pinchAnchor = (mx: number, my: number) => {
      const [x, y, w, hh] = this.rectOf(this.where().at(-1)!), [sx, sy] = this.cam.toScreen(x, y)
      return anchorOnMap([mx, my], this.cam.w, this.cam.h, [sx, sy, w * this.cam.z, hh * this.cam.z])
    }
    const startPinch = () => {
      const { mx, my, d } = pair()
      // Fingers whose midpoint is off the map (both on the folded sheet's grip) zoom about the nearest point of the
      // place on the map, kept that far from the fingers as they move: never about a blank strip below the cards.
      const [ax, ay] = pinchAnchor(mx, my)
      const [wx, wy] = this.cam.toWorld(ax, ay)
      this.zoomStarts()
      this.zoomSteps = null
      this.pinching = true
      // What it may go into, and its notice, come from the wheel's target test, resolved once where the fingers began
      // (zoomTarget): a spread over a band, a gap or a neighbour's sliver holds, as a notch there does.
      this.target = this.zoomTarget(ax, ay, true)
      pinch = { d0: d, z0: this.cam.z, wx, wy, ox: ax - mx, oy: ay - my }
      pinched = true
      down = null
    }
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      lastType = e.pointerType
      canvas.setPointerCapture(e.pointerId)
      this.cam.stop()
      this.quietCeiling()
      // A press ends a zoom gesture still waiting to rest (its wait gives up while a finger is down): the move it starts
      // comes to rest on its own (settle), never held waiting for that zoom.
      if (!pts.size && this.zoomFrom != null) { clearTimeout(this.settleTimer); this.zoomFrom = null }
      pts.set(e.pointerId, local(e))
      this.pointers = pts.size
      if (pts.size === 2) { startPinch(); return }
      if (pts.size > 2) return
      pinched = false
      const at = local(e), [wx, wy] = this.cam.toWorld(at.x, at.y)
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, px: e.clientX, py: e.clientY, wx, wy }
      this.moved = 0; vx = vy = 0
      paging = this.pageStart(); placeDown = paging ? -1 : this.where().at(-1)!
      track = [[e.timeStamp, e.clientX, e.clientY]]
      this.swipe = null
    })
    /** Two fingers down, moved: the zoom follows their spread about their midpoint. */
    const pinchMove = (p: NonNullable<typeof pinch>) => {
      const f = pair(), d = f.d, mx = f.mx + p.ox, my = f.my + p.oy
      // A ceiling never pulls the zoom under where the pinch began: a spread holds or zooms in, only a pinch in zooms out.
      const want = p.z0 * (d / p.d0), c = this.zoomCeiling(mx, my), ceiling = { ...c, z: Math.max(c.z, this.floorZoom(), p.z0) }
      // Met, the ceiling is said once the fingers lift, from where the pinch rests (pinchRests).
      if (want < this.cam.z) this.stoppedAt = -1
      // Spread where there is nothing to go into, it holds where it began, and says so once the fingers lift.
      if (want > p.z0 && this.target < 0) { this.pinchCapped = true; return }
      if (want > ceiling.z * 1.001) this.pinchCapped = true
      const z = Math.min(Math.max(want, this.floorZoom() * 0.6), ceiling.z)
      this.cam.set(p.wx - (mx - this.cam.w / 2) / z, p.wy - (my - this.cam.h / 2) / z, z)
      this.renderer.anchor = [mx, my]
      this.dirty = true
    }
    canvas.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, local(e))
      if (pinch && pts.size >= 2) { pinchMove(pinch); return }
      const r = canvas.getBoundingClientRect()
      if (!down) {
        if (pinched) return
        const sx = e.clientX - r.left, sy = e.clientY - r.top, i = this.renderer.pick(sx, sy)
        if (e.pointerType === 'mouse') this.hoverAt = [sx, sy]
        const next = i > 0 && !(this.backlog.tree.children[i].length && this.renderer.open(i) > 0.5) ? i : -1
        if (this.renderer.pointAt(sx, sy)) this.dirty = true
        if (next !== this.renderer.hover) { this.renderer.hover = next; this.dirty = true }
        // A quote on an open item opens its transcript at a click: the pointer says so.
        canvas.style.cursor = next > 0 || this.renderer.pickQuote(sx, sy) || this.renderer.pickChip(sx, sy) || this.renderer.pickSpread(sx, sy) || this.renderer.pickMore(sx, sy) ? 'pointer' : 'grab'
        return
      }
      const dx = e.clientX - down.px, dy = e.clientY - down.py
      this.moved += Math.abs(dx) + Math.abs(dy)
      down.px = e.clientX; down.py = e.clientY
      if (this.moved > 4) { this.cam.panBy(dx, dy); this.renderer.anchor = null; canvas.style.cursor = 'grabbing'; this.dirty = true }
      const dt = Math.max(1, e.timeStamp - lastMove); lastMove = e.timeStamp
      // Moves stamped alike are one sample (a burst of events from one frame): the latest place at that time.
      if (track.at(-1)![0] === e.timeStamp) { track.at(-1)![1] = e.clientX; track.at(-1)![2] = e.clientY }
      else { track.push([e.timeStamp, e.clientX, e.clientY]); if (track.length > 2) track.shift() }
      vx = 0.8 * vx + 0.2 * (dx / dt); vy = 0.8 * vy + 0.2 * (dy / dt)
    })
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId)
      this.pointers = pts.size
      // The last finger off after a pinch: out past the portfolio's fit it eases back to its fit, at the ceiling onto its card.
      if (!pts.size && pinched) { this.settleZoom(...(this.renderer.anchor ?? [this.cam.w / 2, this.cam.h / 2])); this.pinchRests() }
      if (pinch) {
        if (pts.size >= 2) startPinch()
        else pinch = null
        return
      }
      if (!down) return
      if (this.moved <= 4 && !pinched) {
        // The card under the finger when it came down, wherever the map has put it since.
        const [x, y] = this.cam.toScreen(down.wx, down.wy)
        // A second tap close in time and place dives into the card, as a double-click does.
        if (e.pointerType !== 'mouse' && e.timeStamp - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) { lastTap.t = -Infinity; this.dive(x, y) }
        else { this.clickAt(x, y); lastTap = { t: e.timeStamp, x, y } }
      } else {
        const fast = e.timeStamp - lastMove < 60, paged = !!paging
        // A drag more down than across is a scroll: it turns no page across (390 Later, a scroll 504 px up and 99 px left
        // turned to the short Done column, the stage 45% covered); it goes on to the next row only well past its page.
        const sideways = !!down && Math.abs(e.clientX - down.x) > Math.abs(e.clientY - down.y)
        // On a phone's pages a sideways swipe glides nowhere: its rest is the page it goes on to (swipeRest), eased from
        // where it is let go, whichever way its last moment went (390: a swipe across whose last sample dipped glided down
        // before it sprang back). A scroll down the page glides on as it always has.
        if (fast) this.cam.release(paged ? 0 : vx, paged && sideways ? 0 : vy)
        // How fast the finger crossed the page between its last two distinct moments (none if it stood still SWIPE_WINDOW ms
        // before lifting): read over the whole touch, a single 25 px move stamped a moment after the press counted as a flick.
        const speed = (k: 1 | 2) => { const [a, c = track[0]] = track; return e.timeStamp - c[0] > App.SWIPE_WINDOW || c[0] - a[0] <= 0 ? 0 : (c[k] - a[k]) / (c[0] - a[0]) }
        this.swipe = paging && { ...paging, liftY: this.cam.y, vx: sideways ? speed(1) : 0, vy: sideways ? 0 : speed(2), sideways }
        this.dragFrom = placeDown
        this.panned = true
        this.landmarked = false; this.carded = false; this.held = false
      }
      down = null
      canvas.style.cursor = 'grab'
    }
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    // The folded phone sheet's grip, at the map's foot, takes no gesture of its own but a tap (style.css gives it
    // touch-action: none while folded): fingers on it count as fingers on the map, so two pinch the map, with a finger on
    // the map or both on the grip, never the page. One finger alone on it only taps it.
    const grip = $('sheet-grip')
    // A tap on the folded grip opens the sheet on its own lift, not on the browser's click: after a pinch a touch
    // screen may send no click for the next tap, which would then take two. The click that may still follow is swallowed,
    // as is one after a pinch that ends on the grip.
    let gripTap: { id: number; x: number; y: number } | null = null, swallowAt = -Infinity
    grip.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || sheetState().open) return
      pts.set(e.pointerId, local(e))
      this.pointers = pts.size
      if (pts.size === 1) pinched = false
      gripTap = pts.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null
      if (pts.size === 2) { this.cam.stop(); startPinch() }
    })
    grip.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return
      pts.set(e.pointerId, local(e))
      if (gripTap?.id === e.pointerId && Math.hypot(e.clientX - gripTap.x, e.clientY - gripTap.y) > 10) gripTap = null
      if (pinch && pts.size >= 2) pinchMove(pinch)
    })
    const gripUp = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return
      const tap = e.type === 'pointerup' && gripTap?.id === e.pointerId && !pinched
      gripTap = null
      if (pinched || tap) swallowAt = e.timeStamp
      up(e)
      if (tap) openSheet()
    }
    grip.addEventListener('pointerup', gripUp)
    grip.addEventListener('pointercancel', gripUp)
    grip.addEventListener('click', e => { if (e.timeStamp - swallowAt < 500) e.stopImmediatePropagation() }, true)
    // The sheet opened under the finger: the tap's own click, hit-tested after the lift, would land on whatever the open
    // sheet put there (Drop, Mark done). A tap or pinch that ended on the grip sends no click at all.
    grip.addEventListener('touchend', e => { if (e.timeStamp - swallowAt < 500) e.preventDefault() }, { passive: false })
    canvas.addEventListener('pointerleave', () => {
      this.hoverAt = null
      if (this.renderer.pointAt(null)) this.dirty = true
      if (!down && this.renderer.hover !== -1) { this.renderer.hover = -1; this.dirty = true }
    })
    // A touch double tap is handled above; the browser's own dblclick after it would dive twice.
    canvas.addEventListener('dblclick', e => { if (lastType === 'mouse') { const { x, y } = local(e); this.dive(x, y) } })
  }

  /**
   * Into the card at a screen point: a link's chip (drawn over everything) goes to the card it names; a quote card
   * inside an open item opens its source at the cited line; any other card is selected and flown to.
   */
  private dive(sx: number, sy: number) {
    const chip = this.renderer.pickChip(sx, sy)
    if (chip) { this.toChip(chip); return }
    const spread = this.renderer.pickSpread(sx, sy)
    if (spread) { this.select(spread, true); return }
    const q = this.renderer.pickQuote(sx, sy)
    if (q) { void this.openReader(q.productId, q.evidence, this.quoteTop(q.node, sy)); return }
    const i = this.pickAt(sx, sy)
    if (i <= 0) return
    this.select(this.backlog.data[i].id, true)
    // Gone into, a card holding cards is the place with nothing inside it selected, as its link opens it: no ring round
    // the whole view, neighbours not dimmed, and the first arrow picks its first card. An item stays selected.
    if (this.renderer.selected === i && this.backlog.tree.children[i].length) { this.renderer.selected = -1; this.refreshPanels() }
  }

  /**
   * A click or tap: a link's chip goes to the card it names, over anything under it (it is drawn on top); a quote card
   * inside an open item opens its source at the cited line; elsewhere the card under it is selected.
   */
  private clickAt(sx: number, sy: number) {
    const chip = this.renderer.pickChip(sx, sy)
    if (chip) { this.toChip(chip); return }
    // A horizon named in an epic's foot goes to the epic's card there (render.ts drawSpreads).
    const spread = this.renderer.pickSpread(sx, sy)
    if (spread) { this.select(spread, true); return }
    const more = this.renderer.pickMore(sx, sy)
    if (more) { this.toQuotes(more); return }
    const q = this.renderer.pickQuote(sx, sy)
    if (q) { void this.openReader(q.productId, q.evidence, this.quoteTop(q.node, sy)); return }
    const i = this.pickAt(sx, sy)
    this.lastPick = { x: sx, y: sy, t: performance.now(), i }
    this.selectHere(i > 0 ? this.backlog.data[i].id : null)
  }

  /** The last click's card and where and when it was picked (clickAt). */
  private lastPick: { x: number; y: number; t: number; i: number } | null = null

  /**
   * The card at a screen point; the second click and the double-click on the spot of a click just made mean that click's
   * card, as the view may be settling into its place under them (settlePlace): a double-click on "Stop the white flash…"
   * at the Sync epic goes into it, never into whatever the flight has brought under the pointer.
   */
  private pickAt(sx: number, sy: number): number {
    const l = this.lastPick
    if (l && performance.now() - l.t < 600 && Math.hypot(sx - l.x, sy - l.y) < 8) return l.i
    return this.renderer.pick(sx, sy)
  }

  /**
   * A click or tap on a link's chip goes to the card it names. A "+1 link" stub names none, so it goes to the link: the
   * card its line leaves selected, Details brought forward (a phone's sheet opened) with that link's row lit and focused,
   * whose tap then goes on (320: a tap on the queue's stub flew to "Merge edits…" with Details folded), as does a second
   * tap on the stub. The card selected is the one the link really leaves: an item inside a folded epic, whose Details
   * read "Design fraud rules · Blocks: Automate refund flow" (200%: the folded epic's stub flew straight to Q4). Where
   * Details lists no such row, it goes to the card as a chip does. A tap on a stub of the card whose link Details has lit
   * goes to that link's far card, whatever the stub now counts (320: the sheet opening made it "+2 links", and the second
   * tap lit the other link instead of going on).
   */
  private toChip(chip: { id: string; near: string; src: string; stub: boolean }) {
    if (!chip.stub) { this.select(chip.id, true); return }
    const lit = this.view().selected === chip.src ? litLinkOn(chip.src) : null
    if (lit) { this.select(lit, true); return }
    if (this.view().selected !== chip.src) {
      // The card the link leaves is drawn where it is selected: one inside a folded epic rests on the epic's landing
      // (restOn), never selected as a 50 x 29 px box at the sheet's edge with the epic ringed (320, Q3 2027).
      const t = this.backlog.tree, src = t.byId.get(chip.src) ?? -1, holder = src > 0 ? t.parent[src] : -1
      if (holder > 0 && t.nodes[holder].kind === 'epic' && this.renderer.innerShown(holder) < 0.5) this.restOn(holder, src)
      else this.selectHere(chip.src)
    }
    if (!focusLink(this.details, chip.src, chip.id)) { this.select(chip.id, true); return }
    // At 200% Details is a pane of its own: it comes forward over the map, else the lit row would be out of sight and the
    // stub gone with nothing on the map to go on by (Payments' refund flow: "+1 link", then nothing).
    const zoomed = matchMedia(ZOOMED).matches && !['details', 'evidence', 'edit'].includes(pane())
    if (matchMedia(PHONE).matches || sheetState().tab === 'log' || zoomed) {
      // The sheet or pane opens under the finger: the tap's own click, hit-tested after the lift, would land on what it put
      // there (its Map button folded it again at 320's epic landing).
      const swallow = (e: Event) => { e.stopImmediatePropagation(); e.preventDefault() }
      document.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => document.removeEventListener('click', swallow, true), 500)
      if (zoomed) setPane('details')
      else openSheet('details')
    }
    // After the tap's own mouse events, which would focus the map again.
    setTimeout(() => focusLink(this.details, chip.src, chip.id), 0)
  }

  /**
   * A click or tap on an open item's "N quotes in the details panel" line: the item selected, Details brought forward
   * (a phone's sheet opened on it) and focus on its first quote, the way on to the quotes the face had no room for.
   */
  private toQuotes(id: string) {
    if (this.view().selected !== id) this.selectHere(id)
    if (matchMedia(PHONE).matches || sheetState().tab === 'log') openSheet('details')
    // After the tap's own mouse events, which would focus the map again.
    setTimeout(() => focusFirstQuote(this.details), 0)
  }

  /** The map did not start (its server went away while it loaded): the page around it says so. On its own it is an error of the page. */
  failed(reason: unknown) {
    this.host?.failed(String(reason))
    throw reason
  }

  private openSearch() { this.search.open() }

  /**
   * Back climbs: to the last place of the visit in another place no deeper than this one (places.ts backTarget), else
   * (the visit began here: a link, or wheel and drag travel that moved the first entry along) one level up. That step up
   * becomes the current entry instead of adding one after it, so the next Back climbs on from it, never down again to
   * where it began (wheel into Sync: Back flipped This week and Sync for ever); Back is spent at the portfolio.
   */
  private goBack() {
    if (this.places.back(this.view().here ?? null)) return
    // Over the reader (Back stays in reach over it), Back with no entry to return to is a return from reading.
    if (!this.reader.hidden) this.closeReader()
    else this.goUp()
  }

  /** Where the last step up is flying to, while it flies: a press during the flight steps up from there. */
  private upTo: number | null = null

  /**
   * Up one level (Escape, -, Back with nowhere to go back to): the current entry moves up with the view instead of a
   * new one being added, so Back never goes down again into the place stepped out of (Escape from Search's epic to This
   * month, then Backspace: back into the epic); Forward comes down to it again (Places.climbed).
   */
  private goUp() {
    // Escape pressed again before the last step up has landed steps on from where that step is going, so
    // hammering it climbs a level per press instead of re-deciding from wherever the camera is mid-flight.
    const here = this.cam.flying && this.upTo != null ? this.chain(this.upTo) : this.where()
    if (here.length <= 1) return
    if (!(this.cam.flying && this.upTo != null)) this.places.climbed(this.view())
    // A level whose view is the one already shown (a product's full-height column passes for "here"), or that has no
    // view of its own to show (a product too large to open whole lands on its first column), is stepped over.
    for (let k = here.length - 2; k > 0; k--) {
      const v = this.shows(here[k])
      if (v) { this.flyToPlace(here[k], this.upAim(here[k]), false); this.upTo = here[k]; return }
    }
    this.home(false)
  }

  /** Works out card i's view going up to it, for a flight there (aimAt); a stage that cannot show it whole any more lands as going in would. */
  private upAim(i: number): () => [number, number, number] { const n = this.ref(i); return () => { const k = Math.max(0, n()); return this.upView(k) ?? this.landing(k).view } }

  /**
   * Card i's view going up to it (upView), when that is not the view already shown; else null. A product the view is
   * inside but not at is always shown (a phone or 200% reads This week across about the product's own view): going up
   * there makes the product the place, never skips it for the portfolio.
   */
  private shows(i: number): [number, number, number] | null {
    const v = this.upView(i), now = this.view()
    if (v && this.backlog.tree.nodes[i].kind === 'product' && this.where().at(-1) !== i) return v
    return v && !same(now, { x: v[0], y: v[1], z: v[2], selected: now.selected }, this.cam.w) ? v : null
  }

  /** The product Fit shows and its view: the one the view is in, unless it is shown whole already or cannot be (then Fit shows the portfolio). */
  private fitTarget(): { node: number; view: [number, number, number] } | null {
    const here = this.where(), v = here.length > 1 ? this.shows(here[1]) : null
    return v ? { node: here[1], view: v } : null
  }

  /** Fit: the whole product the view is in, then the whole portfolio; a step up, as Escape's (Places.climbed). */
  private fit() {
    const p = this.fitTarget(), whole = this.where().length > 1 ? null : this.overviewView()
    if (!p && whole && !this.viewAt(whole)) { this.overview(); return }
    if (!p) { this.home(); return }
    if (this.where().at(-1) !== p.node) this.places.climbed(this.view())
    this.flyToPlace(p.node, this.upAim(p.node), false)
    this.select(this.backlog.data[p.node].id)
  }

  /**
   * The map buttons go to their home for the map's width (ui/layout.ts placeZoom: off a narrow map, into the sheet's
   * grip row or the toolbar). A short or narrow stage (200% zoom, a phone, a small window) keeps only Fit, as a touch
   * phone does: the wheel, a pinch and the + and - keys zoom.
   */
  private placeButtons() {
    placeZoom(this.stageEl.clientWidth)
    const compact = this.stageEl.clientHeight < 520 || this.stageEl.clientWidth < 600
    $('zoom-in').hidden = $('zoom-out').hidden = compact
  }

  /** Node i and the cards holding it, root first. */
  private chain(i: number): number[] {
    const out: number[] = []
    for (let a = i; a >= 0; a = this.backlog.tree.parent[a]) out.unshift(a)
    return out
  }

  private wireControls() {
    $('btn-search').addEventListener('click', () => this.openSearch())
    $('btn-back').addEventListener('click', () => this.goBack())
    $('btn-forward').addEventListener('click', () => this.places.forward())
    $('btn-product').addEventListener('click', () => newProductDialog(async id => { await this.loadAll(); this.select(`p:${id}`, true) }))
    $('btn-material').addEventListener('click', () => this.addMaterial(this.contextProduct()))
    $('zoom-in').addEventListener('click', () => this.keyZoom(1.5))
    $('zoom-out').addEventListener('click', () => this.keyZoom(1 / 1.5))
    $('zoom-fit').addEventListener('click', () => this.fit())
    addEventListener('keydown', e => this.onKey(e))
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
    // A dialog or the reader holds the keyboard: nothing behind it (search, history, the map) acts.
    const inDialog = !!document.querySelector('dialog[open]') || !this.reader.hidden
    // A control's own keys stay its own: Enter, Space and the arrows on a button, a link or a quote work it,
    // and the map's keys apply only while focus is on the map or on something that is not a control.
    const onControl = !!t && t !== this.canvas && !!t.closest('button, a[href], input, select, textarea, summary, [role="option"], [contenteditable], #reader')
    if (e.key === 'Escape') {
      if (document.querySelector('dialog[open]')) return
      this.quietCeiling()
      if (this.search.isOpen) this.search.close()
      else if (!this.reader.hidden) this.closeReader()
      // The route Follow blockers laid out goes, the view returning to where it was opened; then what is kept lit, each
      // before the selection or the place.
      else if (closeFollow()) { /* exited */ }
      // Mark done anyway… asking in What opens up? is answered Keep waiting first; then What opens up? goes, the map under it never moved.
      else if (opensCancelAsk()) { /* the verdict again */ }
      else if (closeOpens()) { /* put away */ }
      else if (litNow()) this.light(null)
      else if (typing) (t as HTMLElement).blur()
      // A pane over the map (200%, a phone's Plan) goes back to the map, focus on it, before the selection.
      else if (paneOverMap()) setPane('map', true)
      else if (this.renderer.selected > 0) this.select(null)
      else this.goUp()
      e.preventDefault()
      return
    }
    if (inDialog) return
    // History is read only (ui/stage.ts): only the keys that move about its map act (arrows, Enter, + and -); no edit, no
    // search, no Back into the live plan. Escape is the deck's: Return to live.
    if (inHistory() && (e.ctrlKey || e.metaKey || e.altKey || !(e.key.startsWith('Arrow') || ['Enter', '+', '=', '-', '_'].includes(e.key)))) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.openSearch(); return }
    // Ctrl+Z and Ctrl+Shift+Z (Cmd on a Mac) undo and redo your latest change; a text field keeps its own undo. A select
    // has none: with focus still on the Horizon control just used to move a card, they undo and redo that move.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.key.toLowerCase() === 'z') && (!typing || t?.tagName === 'SELECT')) { e.preventDefault(); this.undoKey(e.shiftKey); return }
    if (typing) return
    // W opens the selected item's page (why), and puts it away again. On a control too, as long as it is not a text field.
    if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      if (e.repeat) return
      if (this.itemPage.on) { this.itemPage.close(); return }
      const id = this.whyTarget()
      if (id) this.why(id)
      return
    }
    // B follows the selected item's blockers on the map (ui/follow.ts); again, or Escape, exits the route.
    if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      if (e.repeat) return
      const on = followOn(), id = this.whyTarget()
      if (on && (!id || id === on.node)) closeFollow()
      else if (id) this.follow(id)
      return
    }
    // O shows what finishing the selected item opens up (ui/opens.ts); again, or Escape, puts it away.
    if ((e.key === 'o' || e.key === 'O') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      if (e.repeat) return
      const on = opensOn(), id = this.whyTarget()
      if (on && (!id || id === on.node || id === on.picked)) closeOpens()
      else if (id) this.opens(id)
      return
    }
    if (e.key === '/') { e.preventDefault(); this.openSearch() }
    else if ((e.key === 'i' || e.key === 'I') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); toggleInspector() }
    else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); this.goBack() }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); this.places.forward() }
    else if (onControl) return
    else if (e.key === 'Backspace') { e.preventDefault(); this.goBack() }
    else if (e.key === 'Enter') { e.preventDefault(); this.enter() }
    else if (e.key.startsWith('Arrow') && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); this.arrow(e.key.slice(5).toLowerCase() as Dir) }
    else if (e.key === '+' || e.key === '=') this.keyZoom(1.5)
    else if (e.key === '-' || e.key === '_') this.keyZoom(1 / 1.5)
  }
}

const app = new App()
app.start().catch(reason => app.failed(reason))

// A small read-only window for the browser test: where the view is and where cards stand on screen.
Object.assign(window, {
  __zb: {
    here: () => app.where().map(i => app.renderer.data[i].id),
    selected: () => (app.renderer.selected > 0 ? app.renderer.data[app.renderer.selected].id : null),
    settled: () => app.cam.settled && !app.cam.flying && app.settledNow(),
    flying: () => app.cam.flying,
    ready: () => !!app.world && app.backlog.products.length > 0,
    cardRect: (id: string) => { const i = app.renderer.tree.byId.get(id); return i == null ? null : app.renderer.screenRect(i) },
    /** A card's header band on screen (its top share of the card). */
    bandRect: (id: string) => { const t = app.renderer.tree, i = t.byId.get(id); if (i == null) return null; const r = app.renderer.screenRect(i); return [r[0], r[1], r[2], r[3] * headerShare(t, i)] },
    open: (id: string) => { const i = app.renderer.tree.byId.get(id); return i == null ? 0 : app.renderer.open(i) },
    /** Whether a card is drawn as itself: the card holding it is open enough to show it. */
    drawn: (id: string) => { const t = app.renderer.tree, i = t.byId.get(id); return i != null && i > 0 && app.renderer.inner(t.parent[i]) > 0.5 },
    /** Cards lit by a change in the last `ms` milliseconds. */
    lit: (ms = 3200) => app.renderer.flashing().filter(([, t]) => performance.now() - t < ms).map(([id]) => id),
    zoom: () => app.cam.z,    view: () => app.view(),
    /** The page a drag on a phone begins on from the view now (camera.ts TOUCH): its card, kind, landing x and zoom, and the heights it rests between (world), with the clear map's height (px); null off a phone's pages. */
    page: () => app.touchPage(),
    /** Whether the map shows its products read by width (a phone, 200%: layout.ts readShape) rather than the portfolio's layout. */
    read: () => app.readLayout(),
    quoteRects: (id: string) => app.renderer.quoteRects(id),
    /** The cards a footprint or a line lights, ringed where they are drawn: their ids and screen boxes. */
    litRings: () => app.renderer.litRings,
    /** The card whose decision trail is laid out on the map, or null. */
    /** The route Follow blockers shows (the item followed from and whether across products), or null. */
    follow: () => followOn(),
    /** What opens up? (the focal item and the item selected inside it), or null. */
    opens: () => opensOn(),
    moreRects: () => app.renderer.moreRects(),
    chipRects: () => app.renderer.chipRects(),
    children: (id: string) => { const t = app.renderer.tree, i = t.byId.get(id); return i == null ? [] : t.children[i].map(c => ({ id: app.renderer.data[c].id, title: app.renderer.data[c].title })) },
    same,
  },
})
