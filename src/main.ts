import { Application } from 'pixi.js'
import type { Evidence, ProductId, ProductState, Source } from './core/types.ts'
import { api, ApiError } from './api.ts'
import { buildBacklog, type Backlog, type NodeData } from './model.ts'
import { today } from './core/horizon.ts'
import { COLORS, Renderer } from './render.ts'
import { Camera } from './zoom/camera.ts'
import { CARD_W, layoutJobs, openScale, placeWorld, type World } from './zoom/layout.ts'
import { runLayout } from './zoom/layoutPool.ts'
import { Minimap } from './zoom/minimap.ts'
import { COLUMN_READ_PX, diveView, LEAF_OPEN_PX, neighbour, readingOrder, READ_PX, same, type Dir, type Slot, type View } from './zoom/logic.ts'
import { Places } from './zoom/places.ts'
import { cardsTouched, renderLog, type LogEntry } from './ui/changes.ts'
import { cardWords, renderDetails } from './ui/details.ts'
import { addMaterialDialog, newProductDialog } from './ui/dialogs.ts'
import { h, type Ctx } from './ui/dom.ts'
import { renderReader } from './ui/reader.ts'
import { SearchBox } from './ui/search.ts'
import { focusGrip, openSheet, PHONE, sheetState } from './ui/layout.ts'

/** Cards whose content differs from before, or that are new: a live change lights them up. */
function changedCards(before: NodeData[], after: NodeData[]): string[] {
  const was = new Map(before.map(d => [d.id, JSON.stringify(d)]))
  return after.filter(d => d.id && was.get(d.id) !== JSON.stringify(d)).map(d => d.id)
}

/** How long a live change's log row glows, in ms. */
const ROW_GLOW_MS = 3000

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

class App implements Ctx {
  backlog: Backlog = buildBacklog([], new Map(), today())
  world!: World
  readonly cam = new Camera()
  renderer!: Renderer
  private app!: Application
  private minimap!: Minimap
  private places!: Places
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
  private moved = 0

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
    this.app = new Application()
    await this.app.init({ canvas, width: this.stageEl.clientWidth, height: this.stageEl.clientHeight, antialias: true, resolution: devicePixelRatio, autoDensity: true, backgroundColor: COLORS.stage })
    this.app.ticker.stop()
    this.renderer = new Renderer(this.app, this.cam)
    this.cam.resize(this.stageEl.clientWidth, this.stageEl.clientHeight)
    this.cam.maxFlightMs = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700
    this.places = new Places(v => ({ at: v.selected, in: v.here }), () => this.cam.w)
    this.places.onGo = v => this.goView(v)
    this.search = new SearchBox(() => this.backlog, id => this.fly(id))
    // The map is one focusable widget: arrows move between sibling cards, Enter goes in, Escape out; a live line says where.
    Object.assign(canvas, { tabIndex: 0 })
    canvas.setAttribute('role', 'application')
    canvas.setAttribute('aria-roledescription', 'backlog map')
    canvas.setAttribute('aria-describedby', 'map-status')
    this.stageEl.append(this.status)
    this.wireCanvas(canvas)
    this.wireControls()
    new ResizeObserver(() => {
      const w = this.stageEl.clientWidth, hh = this.stageEl.clientHeight
      if (w === this.cam.w && hh === this.cam.h) return
      this.app.renderer.resize(w, hh, devicePixelRatio)
      const was = { x: this.cam.x, y: this.cam.y, z: this.cam.z, w: this.cam.w }
      this.cam.resize(w, hh)
      // Only the height changed (a phone's bottom sheet opening or closing): keep the zoom, and keep the
      // selected card, else the card the view is in, in the middle of what is left.
      if (w === was.w && !this.cam.flying && this.world) {
        const r = this.renderer, i = r.selected > 0 ? r.selected : r.here[r.here.length - 1]
        const rect = this.world.rect
        // At the same zoom: a card larger than what is left keeps its top left (its header, its first cards) in view.
        if (i > 0) this.cam.set(...diveView([rect[i * 4], rect[i * 4 + 1], rect[i * 4 + 2], rect[i * 4 + 3]], w, hh, 1, was.z, was.z))
        else this.cam.set(was.x, was.y, was.z)
      } else if (w !== was.w && !this.cam.flying && this.world) {
        // The width changed (a phone turned, a window resized): the place is fitted again, as going into it would.
        // The place is the card the view is in, or the selected card holding it (a product gone into shows its first column).
        const r = this.renderer, t = this.backlog.tree, place = r.here[r.here.length - 1]
        const i = r.selected > 0 && (r.selected === place || t.isAncestor(r.selected, place)) ? r.selected : place
        if (i > 0) this.cam.set(...this.diveTarget(i))
        else this.fitAll(true)
      }
      this.dirty = true
    }).observe(this.stageEl)
    await this.loadAll(true)
    this.live()
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(64, now - last); last = now
      // Browser zoom or a move to another screen changes the device pixel ratio: draw at the new density so the
      // map stays sharp. Checked each frame, as not every such change fires a resize or a media-query event.
      if (this.app.renderer.resolution !== devicePixelRatio) {
        this.app.renderer.resize(this.stageEl.clientWidth, this.stageEl.clientHeight, devicePixelRatio)
        this.dirty = true
      }
      const moving = this.cam.step(now, dt)
      if (moving || this.dirty || !this.cam.settled) {
        this.dirty = this.renderer.draw(now)
        this.app.renderer.render({ container: this.app.stage })
        this.minimap?.draw(this.cam)
        this.afterDraw()
      } else if (!this.placed) this.afterDraw()
      // The address and history follow the view once it comes to rest, even on a frame with nothing to draw.
      this.placed = this.cam.settled && !moving
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  // ----- data -----

  /** Reads the product list and every product's state, then lays the tree out. */
  async loadAll(first = false) {
    const list = await api.products()
    const states = await Promise.all(list.map(s => api.product(s.product.id)))
    const map = new Map<ProductId, ProductState>()
    states.forEach(st => { map.set(st.product.id, st); this.lastSeq.set(st.product.id, st.changes.at(-1)?.seq ?? 0) })
    this.backlog = buildBacklog(list.map(s => s.product), map, today())
    await this.relayout(first)
    this.$empty()
  }

  async refreshProduct(id: ProductId, seq?: number) {
    // Already fetched (the live event beat the reply): wait for that fetch's layout, so the caller sees the change drawn.
    if (seq != null && (this.lastSeq.get(id) ?? -1) >= seq) { await this.building; return }
    if (!this.backlog.states.has(id)) { await this.loadAll(); return }
    const st = await api.product(id)
    const seen = this.lastSeq.get(id) ?? 0
    this.lastSeq.set(id, st.changes.at(-1)?.seq ?? 0)
    // What the new changes touched glows on the map, and their rows in the log light up.
    const fresh = st.changes.filter(c => c.seq > seen)
    for (const c of fresh) this.freshRows.set(`${id}/${c.seq}`, performance.now())
    this.pendingFlash.push(...cardsTouched(id, fresh))
    const states = new Map(this.backlog.states).set(id, st)
    const products = this.backlog.products.map(p => (p.id === id ? st.product : p))
    this.backlog = buildBacklog(products, states, today())
    await this.relayout(false)
  }

  /** Lays the current backlog out and swaps it in, keeping the camera on what it was looking at. */
  private relayout(first: boolean): Promise<void> {
    if (this.building) { this.rebuildAgain = true; return this.building }
    this.building = (async () => {
      do {
        this.rebuildAgain = false
        const bl = this.backlog
        const local = await runLayout(layoutJobs(bl.tree))
        if (bl !== this.backlog) continue
        this.swap(bl, placeWorld(bl.tree, local), first)
        first = false
      } while (this.rebuildAgain)
    })().finally(() => { this.building = null })
    return this.building
  }

  private swap(bl: Backlog, world: World, first: boolean) {
    const old = this.renderer.tree ? { tree: this.renderer.tree, world: this.world, here: this.renderer.here, data: this.renderer.data, selected: this.renderer.selected } : null
    this.world = world
    this.renderer.setWorld(bl.tree, bl.data, world)
    if (old) this.renderer.flash([...changedCards(old.data, bl.data), ...this.pendingFlash], performance.now())
    this.pendingFlash = []
    this.minimap ??= new Minimap($<HTMLCanvasElement>('minimap'), bl.tree, world)
    this.minimap.tree = bl.tree; this.minimap.world = world
    this.minimap.onPick = (x, y) => this.cam.flyTo(x - this.cam.w / this.cam.z / 4, y - this.cam.h / this.cam.z / 4, this.cam.w / this.cam.z / 2, this.cam.h / this.cam.z / 2, performance.now(), 1, 250)
    this.minimap.onDrag = (x, y) => this.cam.set(x, y, this.cam.z)
    if (first) {
      this.fitAll(true)
      this.fromAddress()
    } else if (old) {
      // Keep the view on the same card: find the deepest card it was in that stayed put (it and every card holding
      // it are the same), and map old onto new. A card that moved is not followed: a move holds the view, and a
      // user's move then flies to where the card went (details.ts), so the move is seen.
      const chain = (t: typeof bl.tree, i: number) => { const ids: string[] = []; for (let a = i; a > 0; a = t.parent[a]) ids.push(t.nodes[a].id); return ids.join('\n') }
      for (let k = old.here.length - 1; k >= 0; k--) {
        const id = old.tree.nodes[old.here[k]].id, ni = bl.tree.byId.get(id)
        if (ni == null || old.here[k] === 0 || chain(old.tree, old.here[k]) !== chain(bl.tree, ni)) continue
        const [ox, oy, ow] = [old.world.rect[old.here[k] * 4], old.world.rect[old.here[k] * 4 + 1], old.world.rect[old.here[k] * 4 + 2]]
        const r = world.rect
        this.cam.remap(ox, oy, r[ni * 4], r[ni * 4 + 1], r[ni * 4 + 2] / ow)
        break
      }
      if (old.selected > 0) {
        const id = old.tree.nodes[old.selected].id
        this.renderer.selected = bl.tree.byId.get(id) ?? -1
      }
    }
    this.herePath = ''
    this.dirty = true
    this.refreshPanels()
  }

  private $empty() {
    const empty = $('empty')
    empty.hidden = this.backlog.products.length > 0
  }

  /** Server-sent events: refetch the product that changed; the camera stays where it is. */
  private live() {
    const dot = $('live')
    const es = new EventSource('/api/events')
    const timers = new Map<string, number>()
    es.onopen = () => { dot.dataset.state = 'on'; dot.title = 'Live: changes appear as they are made' }
    es.onerror = () => { dot.dataset.state = 'off'; dot.title = 'Offline: reconnecting' }
    es.onmessage = ev => {
      try {
        const { productId, seq } = JSON.parse(ev.data) as { productId: string; seq: number }
        clearTimeout(timers.get(productId))
        timers.set(productId, window.setTimeout(() => void this.refreshProduct(productId, seq).catch(() => {}), 120))
      } catch { /* not a change event */ }
    }
  }

  // ----- Ctx -----

  select(nodeId: string | null, fly = false) {
    const i = nodeId ? this.backlog.tree.byId.get(nodeId) ?? -1 : -1
    if (fly && i > 0) this.flyToNode(i, true)
    this.renderer.selected = i > 0 ? i : -1
    this.dirty = true
    this.refreshPanels()
  }

  /** Selects a card from a panel, a search or a crumb and flies to it; focus goes to its heading in Details, not to the page. */
  fly(nodeId: string) {
    this.select(nodeId, true)
    // On a phone with the sheet folded, Details is out of sight: focus goes to the grip that names the card and opens it.
    if (matchMedia(PHONE).matches && !sheetState().open) { focusGrip(); return }
    // With the dock on Changes (a phone's sheet, a short screen's tab), Details comes forward first.
    if (sheetState().tab === 'log') openSheet('details')
    this.details.querySelector<HTMLElement>('.title')?.focus({ preventScroll: true })
  }

  async openReader(productId: ProductId, ev: Evidence) { await this.showSource(productId, ev.sourceId, [ev]) }
  async openSource(productId: ProductId, sourceId: string) { await this.showSource(productId, sourceId, []) }

  private async showSource(productId: ProductId, sourceId: string, cited: Evidence[]) {
    const key = `${productId}/${sourceId}`
    let src = this.sources.get(key)
    try {
      if (!src) { src = await api.source(productId, sourceId); this.sources.set(key, src) }
    } catch { this.notice('Could not load that source.'); return }
    const opener = document.activeElement as HTMLElement | null
    if (this.reader.hidden) this.readerOpener = { el: opener && opener !== document.body ? opener : null, key: this.focusKey() }
    renderReader(this.reader, src, cited, () => this.closeReader())
    this.reader.hidden = false
    document.body.classList.add('reading')
    this.reader.querySelector<HTMLElement>('.title')?.focus({ preventScroll: true })
  }

  /** The control that opened the reader, to give focus back to; it may have been rebuilt meanwhile, so the key that finds its successor too. */
  private readerOpener: { el: HTMLElement | null; key: string | null } | null = null

  closeReader() {
    this.reader.hidden = true
    document.body.classList.remove('reading')
    const o = this.readerOpener
    this.readerOpener = null
    const back = o?.el?.isConnected ? o.el : o ? (o.key ? this.dock.querySelector<HTMLElement>(o.key) : null) ?? this.details.querySelector<HTMLElement>('.title') : null
    back?.focus({ preventScroll: true })
  }

  async send(productId: ProductId, req: Parameters<typeof api.change>[1]) {
    try {
      const c = await api.change(productId, req)
      await this.refreshProduct(productId, c.seq)
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        this.notice('That changed while you were looking. It is refreshed: check it and try again.')
        await this.refreshProduct(productId).catch(() => {})
      } else this.notice(e instanceof ApiError ? `Not saved: ${e.message}` : 'Could not reach the server.')
      return false
    }
  }

  async undo(productId: ProductId, seq: number) {
    try {
      const c = await api.undo(productId, seq)
      await this.refreshProduct(productId, c.seq)
      // Focus moves to the new row, on its own Undo (which redoes), so the change just made is where the keyboard is.
      const row = this.log.querySelector<HTMLElement>(`li[data-product="${CSS.escape(productId)}"][data-seq="${c.seq}"]`)
      ;(row?.querySelector<HTMLElement>('[data-act="undo"]') ?? row)?.focus({ preventScroll: false })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        this.notice(`Change #${seq} is already undone. The log is refreshed.`)
        await this.refreshProduct(productId).catch(() => {})
      } else this.notice(e instanceof ApiError ? `Not undone: ${e.message}` : 'Could not reach the server.')
    }
  }

  addMaterial(productId: ProductId) {
    const p = this.backlog.products.find(x => x.id === productId)
    if (p) addMaterialDialog(p, () => void this.refreshProduct(productId), t => this.notice(t))
  }

  notice(text: string) {
    const el = $('notice')
    el.textContent = text
    el.hidden = false
    clearTimeout(this.noticeTimer)
    this.noticeTimer = window.setTimeout(() => { el.hidden = true }, 7000)
  }

  // ----- panels -----

  /** The product the log and "Add material" are about: the selection's, else the one the view is inside. */
  contextProduct(): ProductId | null {
    const r = this.renderer
    const d = r.data
    if (r.selected > 0 && d[r.selected].productId) return d[r.selected].productId
    for (let k = r.here.length - 1; k >= 0; k--) if (d[r.here[k]].productId) return d[r.here[k]].productId
    return null
  }

  refreshPanels() {
    const r = this.renderer
    const kept = this.focusKey()
    renderDetails(this.details, this, r.selected > 0 ? r.data[r.selected] : r.here.length > 1 ? r.data[r.here[r.here.length - 1]] : null)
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
    const swap: Record<string, string> = { done: 'reopen', drop: 'reopen', reopen: 'done' }
    const act = /\[data-act="([^"]+)"\]$/.exec(key)?.[1]
    const el = this.dock.querySelector<HTMLElement>(key) ?? (act && swap[act] ? this.dock.querySelector<HTMLElement>(`[data-act="${swap[act]}"]`) : null) ?? this.details.querySelector<HTMLElement>('.title')
    el?.focus({ preventScroll: true })
  }

  private refreshLog() {
    const pid = this.contextProduct()
    const bl = this.backlog
    const entries: LogEntry[] = []
    for (const p of bl.products) {
      if (pid && p.id !== pid) continue
      const st = bl.states.get(p.id)
      if (st) for (const change of st.changes) entries.push({ productId: p.id, productName: p.name, change, state: st })
    }
    entries.sort((a, b) => b.change.at.localeCompare(a.change.at) || b.change.seq - a.change.seq)
    $('log-title').textContent = pid ? `Changes in ${bl.products.find(p => p.id === pid)?.name ?? ''}` : 'Recent changes'
    const kept = this.focusKey()
    renderLog(this.log, this, entries.slice(0, 60), !pid)
    this.restoreFocus(kept)
    this.lightRows()
  }

  /**
   * A row a live change just added is marked `fresh` and glows amber, fading over three seconds; a rebuilt
   * log picks the fade up where it was. Under reduced motion the row is only marked, for the fade's length.
   */
  private lightRows() {
    const now = performance.now(), motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const [key, t] of this.freshRows) {
      if (now - t > ROW_GLOW_MS) { this.freshRows.delete(key); continue }
      const [pid, seq] = key.split('/')
      const row = this.log.querySelector<HTMLElement>(`li[data-product="${CSS.escape(pid)}"][data-seq="${seq}"]`)
      if (!row) continue
      row.classList.add('fresh')
      window.setTimeout(() => row.classList.remove('fresh'), ROW_GLOW_MS - (now - t))
      if (!motion) continue
      const lit = { boxShadow: 'inset 0 0 0 2px rgba(251,191,36,0.9)', backgroundColor: 'rgba(251,191,36,0.22)' }
      const glow = row.animate([lit, { ...lit, offset: 0.5 }, { boxShadow: 'inset 0 0 0 2px rgba(251,191,36,0)', backgroundColor: 'rgba(251,191,36,0)' }], { duration: ROW_GLOW_MS, easing: 'ease-in' })
      glow.currentTime = now - t
    }
  }

  private refreshBar() {
    const pid = this.contextProduct()
    $<HTMLButtonElement>('btn-material').disabled = !pid && this.backlog.products.length !== 1
    // Back steps back through the visit, or up a level when the visit has nowhere further back; Forward only after a Back.
    if (this.places) {
      $<HTMLButtonElement>('btn-back').disabled = !this.places.canBack && this.renderer.here.length <= 1
      $<HTMLButtonElement>('btn-forward').disabled = !this.places.canForward
    }
  }

  private afterDraw() {
    const r = this.renderer
    const path = r.here.join(',')
    if (path !== this.herePath) {
      this.herePath = path
      const crumbs = $('crumbs')
      crumbs.replaceChildren(...r.here.flatMap((i, k) => [
        k ? h('span', { class: 'sep', 'aria-hidden': 'true' }, '/') : null,
        h('button', { class: 'crumb', type: 'button', 'data-node': r.data[i].id, onclick: () => (i === 0 ? this.home() : this.fly(r.data[i].id)) }, i === 0 ? 'Portfolio' : r.data[i].title),
      ]).filter((x): x is HTMLElement => !!x))
      if (r.selected <= 0) this.refreshPanels()
      else { this.refreshLog(); this.announce() }
    }
    if (this.cam.settled) { this.places.update(this.view()); this.refreshBar() }
  }

  /** The map's name and live line: the place it is in and the selected card, in words. */
  private announce() {
    const r = this.renderer
    if (!r.tree) return
    const place = r.here.map(i => (i === 0 ? 'Portfolio' : r.data[i].title)).join(', ')
    const sel = r.selected > 0 ? r.data[r.selected] : null
    const text = `In ${place}. ${sel ? `Selected: ${sel.title}, ${cardWords(sel)}.` : 'Nothing selected.'}`
    this.canvas.setAttribute('aria-label', `Backlog map, in ${place}. Arrow keys move between cards, Enter goes in, Escape goes out.`)
    if (text !== this.said) { this.said = text; this.status.textContent = text }
  }

  /**
   * An arrow key on the map: with a card selected, its sibling that way; with nothing selected, or the
   * selected card being the place the view is in, the first card inside it. The view follows a card that is off screen.
   */
  private arrow(dir: Dir) {
    const r = this.renderer, tree = this.backlog.tree, rect = this.world.rect
    const place = r.here[r.here.length - 1]
    const into = r.selected <= 0 ? place : r.selected === place && tree.children[place].length ? place : -1
    const slots = (ids: number[]): Slot[] => ids.map(i => ({ i, x: rect[i * 4], y: rect[i * 4 + 1], w: rect[i * 4 + 2], h: rect[i * 4 + 3] }))
    // Only cards that are drawn can be selected: a card inside one too closed to show it stands for its drawn holder.
    const drawn = (i: number) => r.inner(tree.parent[i]) > 0.5
    let from = r.selected
    if (into < 0) while (from > 0 && !drawn(from)) from = tree.parent[from]
    // A selection out of sight: the first arrow selects the drawn card holding it, so the ring is seen before moving on.
    if (into < 0 && from !== r.selected) { if (from > 0) this.select(this.backlog.data[from].id); return }
    const next =into >= 0 ? readingOrder(slots(tree.children[into]))[0]?.i ?? -1 : from > 0 ? neighbour(slots(tree.children[tree.parent[from]]), from, dir) : -1
    if (next <= 0) return
    this.select(this.backlog.data[next].id)
    // Arrowing into a place too closed to show its cards goes in, where they can be read.
    if (into > 0 && !drawn(next)) { this.flyToNode(into, true); return }
    const [x, y, w, hh] = r.screenRect(next)
    if (x < 0 || y < 0 || x + w > this.cam.w || y + hh > this.cam.h) {
      const vw = this.cam.w / this.cam.z, vh = this.cam.h / this.cam.z
      this.cam.flyTo(rect[next * 4] + rect[next * 4 + 2] / 2 - vw / 2, rect[next * 4 + 1] + rect[next * 4 + 3] / 2 - vh / 2, vw, vh, performance.now(), 1)
    }
  }

  // ----- camera -----

  view(): View {
    const r = this.renderer
    return { x: this.cam.x, y: this.cam.y, z: this.cam.z, selected: r.selected > 0 ? r.data[r.selected].id : null, here: r.here.length > 1 ? r.data[r.here[r.here.length - 1]].id : null }
  }

  /** Shows the whole portfolio: at once on the first load, else as a flight; returns where the view ends. */
  private fitAll(instant: boolean): [number, number, number] {
    const rw = this.world.rect[2], rh = this.world.rect[3]
    if (!instant) return this.cam.flyTo(0, 0, rw, rh, performance.now(), 0.92)
    const z = Math.min((this.cam.w * 0.92) / rw, (this.cam.h * 0.92) / rh)
    this.cam.set(rw / 2, rh / 2, z)
    return [rw / 2, rh / 2, z]
  }

  /** Home: the whole portfolio, nothing selected, as a step Back can return from (Fit, Up from a product, the Portfolio crumb). */
  private home() {
    this.upTo = 0
    const from = this.view()
    const [x, y, z] = this.fitAll(false)
    this.select(null)
    this.places.record(from, { x, y, z, selected: null, here: null })
  }

  /**
   * Where going into card i lands (centre and zoom). An item lands at most of the view and at least wide
   * enough for its open face (its summary and quotes), even where that is wider than a small map.
   */
  private diveTarget(i: number): [number, number, number] {
    const r = this.world.rect, card: [number, number, number, number] = [r[i * 4], r[i * 4 + 1], r[i * 4 + 2], r[i * 4 + 3]]
    if (!this.backlog.tree.children[i].length) return diveView(card, this.cam.w, this.cam.h, 0.8, LEAF_OPEN_PX / card[2], this.leafCeiling(i))
    // A container lands open enough to read its cards; a product, its first horizon's cards too.
    const t = this.backlog.tree, first = t.children[i][0]
    const minZ = Math.max(this.readZ(i), first != null && t.nodes[first].size && t.children[first].length ? this.readZ(first) : 0)
    return diveView(card, this.cam.w, this.cam.h, 0.9, minZ)
  }

  /** The zoom at which container i's cards can be read (see READ_PX). */
  private readZ(i: number): number {
    const size = this.backlog.tree.nodes[i].size
    // A column opens by its own width scaled to its local width (render.ts open()); other containers by a child card's width.
    return size ? (COLUMN_READ_PX * size[0]) / (this.world.rect[i * 4 + 2] * CARD_W) : READ_PX / (CARD_W * openScale(this.world, i))
  }

  /** Flies to a view given as its centre and zoom; returns where it lands. */
  private flyToView([cx, cy, z]: [number, number, number]): [number, number, number] {
    const vw = this.cam.w / z, vh = this.cam.h / z
    return this.cam.flyTo(cx - vw / 2, cy - vh / 2, vw, vh, performance.now(), 1)
  }

  /** Flies into a card: see diveTarget. */
  private flyToNode(i: number, record: boolean) {
    this.upTo = null
    const from = this.view()
    // The destination comes from the flight itself, so an instant one (reduced motion) is recorded too.
    const [x, y, z] = this.flyToView(this.diveTarget(i))
    if (record) this.places.record(from, { x, y, z, selected: this.backlog.data[i].id, here: this.backlog.data[i].id })
    this.dirty = true
  }

  private goView(v: View) {
    const i = v.selected ? this.backlog.tree.byId.get(v.selected) ?? -1 : -1
    this.renderer.selected = i > 0 ? i : -1
    this.cam.flyTo(v.x - this.cam.w / (2 * v.z), v.y - this.cam.h / (2 * v.z), this.cam.w / v.z, this.cam.h / v.z, performance.now(), 1)
    this.dirty = true
    this.refreshPanels()
  }

  /** A link's `in` and `at` words open the view there, with no flight: fitted to the place `in` names (else to the `at` card), with the `at` card selected. */
  private fromAddress() {
    const q = new URLSearchParams(location.search)
    const node = (k: string) => { const i = this.backlog.tree.byId.get(q.get(k) ?? ''); return i != null && i > 0 ? i : -1 }
    const at = node('at'), inn = node('in'), place = inn > 0 ? inn : at
    if (place > 0) this.cam.set(...this.diveTarget(place))
    if (at > 0) this.renderer.selected = at
  }

  /**
   * The zoom an item stops growing at: once it fills the view, or once its open face is whole where that is
   * wider than the view (a phone, 200% zoom), so the last level is always reachable.
   */
  private leafCeiling(i: number): number { return Math.max(this.cam.w * 0.95, LEAF_OPEN_PX) / this.world.rect[i * 4 + 2] }

  /** Whether wheel zoom may go on: a card with nothing inside it stops growing at its ceiling. */
  private zoomCeiling(sx: number, sy: number): number {
    const i = this.renderer.pick(sx, sy)
    if (i > 0 && !this.backlog.tree.children[i].length) return this.leafCeiling(i)
    return Infinity
  }

  private zoomBy(f: number, sx = this.cam.w / 2, sy = this.cam.h / 2) {
    const ceiling = this.zoomCeiling(sx, sy)
    this.ceilingHint(f, this.cam.targetZ * f, ceiling, 'Escape steps out')
    this.cam.zoomAt(sx, sy, f, ceiling, this.fitZoom() * 0.6)
    this.dirty = true
  }

  /** The item the zoom last stopped at its ceiling on, so the hint is said once per stop; -1 once the zoom backs off. */
  private stoppedAt = -1

  /** Zooming into an item past its ceiling says once that there is nothing further, and how to step out. */
  private ceilingHint(f: number, wanted: number, ceiling: number, out: string) {
    if (f < 1) { this.stoppedAt = -1; return }
    if (f === 1 || ceiling === Infinity || wanted <= ceiling * 1.001) return
    const i = this.renderer.selected > 0 ? this.renderer.selected : this.renderer.here[this.renderer.here.length - 1]
    if (this.stoppedAt === i) return
    this.stoppedAt = i
    this.notice(`Nothing further in here; ${out}.`)
  }

  private fitZoom() { return Math.min(this.cam.w / this.world.rect[2], this.cam.h / this.world.rect[3]) }

  private wireCanvas(canvas: HTMLCanvasElement) {
    let down: { x: number; y: number; t: number; px: number; py: number } | null = null
    let vx = 0, vy = 0, lastMove = 0
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const r = canvas.getBoundingClientRect()
      this.zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0017)), e.clientX - r.left, e.clientY - r.top)
    }, { passive: false })
    // Every finger or pointer on the map. One drags (a tap selects, two quick taps dive); two pinch, zooming
    // about their midpoint with the world point under it following the fingers; lifting ends a pinch with no selection.
    const pts = new Map<number, { x: number; y: number }>()
    let pinch: { d0: number; z0: number; wx: number; wy: number } | null = null
    /** A pinch happened since the first finger came down: lifting the last one selects nothing. */
    let pinched = false
    let lastTap = { t: -Infinity, x: 0, y: 0 }
    let lastType = 'mouse'
    const local = (e: { clientX: number; clientY: number }) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    const pair = () => { const [a, b] = [...pts.values()]; return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } }
    const startPinch = () => {
      const { mx, my, d } = pair()
      const [wx, wy] = this.cam.toWorld(mx, my)
      pinch = { d0: d, z0: this.cam.z, wx, wy }
      pinched = true
      down = null
    }
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      lastType = e.pointerType
      canvas.setPointerCapture(e.pointerId)
      this.cam.stop()
      pts.set(e.pointerId, local(e))
      if (pts.size === 2) { startPinch(); return }
      if (pts.size > 2) return
      pinched = false
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, px: e.clientX, py: e.clientY }
      this.moved = 0; vx = vy = 0
    })
    canvas.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, local(e))
      if (pinch && pts.size >= 2) {
        const { mx, my, d } = pair()
        const want = pinch.z0 * (d / pinch.d0), ceiling = Math.max(this.zoomCeiling(mx, my), this.fitZoom())
        this.ceilingHint(want / this.cam.z, want, ceiling, 'pinch out or tap Fit to step out')
        const z = Math.min(Math.max(want, this.fitZoom() * 0.6), ceiling)
        this.cam.set(pinch.wx - (mx - this.cam.w / 2) / z, pinch.wy - (my - this.cam.h / 2) / z, z)
        this.dirty = true
        return
      }
      const r = canvas.getBoundingClientRect()
      if (!down) {
        if (pinched) return
        const i = this.renderer.pick(e.clientX - r.left, e.clientY - r.top)
        const next = i > 0 && !(this.backlog.tree.children[i].length && this.renderer.open(i) > 0.5) ? i : -1
        if (next !== this.renderer.hover) { this.renderer.hover = next; this.dirty = true; canvas.style.cursor = next > 0 ? 'pointer' : 'grab' }
        return
      }
      const dx = e.clientX - down.px, dy = e.clientY - down.py
      this.moved += Math.abs(dx) + Math.abs(dy)
      down.px = e.clientX; down.py = e.clientY
      if (this.moved > 4) { this.cam.panBy(dx, dy); canvas.style.cursor = 'grabbing'; this.dirty = true }
      const dt = Math.max(1, e.timeStamp - lastMove); lastMove = e.timeStamp
      vx = 0.8 * vx + 0.2 * (dx / dt); vy = 0.8 * vy + 0.2 * (dy / dt)
    })
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId)
      if (pinch) {
        if (pts.size >= 2) startPinch()
        else pinch = null
        return
      }
      if (!down) return
      const { x, y } = local(e)
      if (this.moved <= 4 && !pinched) {
        // A second tap close in time and place dives into the card, as a double-click does.
        if (e.pointerType !== 'mouse' && e.timeStamp - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) { lastTap.t = -Infinity; this.dive(x, y) }
        else { this.clickAt(x, y); lastTap = { t: e.timeStamp, x, y } }
      } else if (e.timeStamp - lastMove < 60) this.cam.release(vx, vy)
      down = null
      canvas.style.cursor = 'grab'
    }
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('pointerleave', () => { if (!down && this.renderer.hover !== -1) { this.renderer.hover = -1; this.dirty = true } })
    // A touch double tap is handled above; the browser's own dblclick after it would dive twice.
    canvas.addEventListener('dblclick', e => { if (lastType === 'mouse') { const { x, y } = local(e); this.dive(x, y) } })
  }

  /** Into the card at a screen point: a quote card inside an open item opens its source at the cited line; any other card is selected and flown to. */
  private dive(sx: number, sy: number) {
    const q = this.renderer.pickQuote(sx, sy)
    if (q) { void this.openReader(q.productId, q.evidence); return }
    const i = this.renderer.pick(sx, sy)
    if (i > 0) this.select(this.backlog.data[i].id, true)
  }

  private clickAt(sx: number, sy: number) {
    const i = this.renderer.pick(sx, sy)
    this.select(i > 0 ? this.backlog.data[i].id : null)
  }

  private openSearch() { this.search.open() }

  private goBack() { if (!this.places.back()) this.goUp() }

  /** Where the last step up is flying to, while it flies: a press during the flight steps up from there. */
  private upTo: number | null = null

  private goUp() {
    // Escape pressed again before the last step up has landed steps on from where that step is going, so
    // hammering it climbs a level per press instead of re-deciding from wherever the camera is mid-flight.
    const here = this.cam.flying && this.upTo != null ? this.chain(this.upTo) : this.renderer.here
    if (here.length <= 1) return
    // A level whose view is the one already shown (a product's full-height column passes for "here") is stepped over.
    const now = this.view()
    for (let k = here.length - 2; k > 0; k--) {
      const [x, y, z] = this.diveTarget(here[k])
      if (!same(now, { x, y, z, selected: now.selected }, this.cam.w)) { this.flyToNode(here[k], true); this.upTo = here[k]; return }
    }
    this.home()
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
    $('btn-material').addEventListener('click', () => {
      const pid = this.contextProduct() ?? (this.backlog.products.length === 1 ? this.backlog.products[0].id : null)
      if (pid) this.addMaterial(pid)
      else this.notice('Zoom into a product first, or select one.')
    })
    $('zoom-in').addEventListener('click', () => this.zoomBy(1.5))
    $('zoom-out').addEventListener('click', () => this.zoomBy(1 / 1.5))
    $('zoom-fit').addEventListener('click', () => this.home())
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
      if (this.search.isOpen) this.search.close()
      else if (!this.reader.hidden) this.closeReader()
      else if (typing) (t as HTMLElement).blur()
      else if (this.renderer.selected > 0) this.select(null)
      else this.goUp()
      e.preventDefault()
      return
    }
    if (inDialog) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.openSearch(); return }
    if (typing) return
    if (e.key === '/') { e.preventDefault(); this.openSearch() }
    else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); this.goBack() }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); this.places.forward() }
    else if (onControl) return
    else if (e.key === 'Backspace') { e.preventDefault(); this.goBack() }
    else if (e.key === 'Enter') { if (this.renderer.selected > 0) { e.preventDefault(); this.flyToNode(this.renderer.selected, true) } }
    else if (e.key.startsWith('Arrow') && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); this.arrow(e.key.slice(5).toLowerCase() as Dir) }
    else if (e.key === '+' || e.key === '=') this.zoomBy(1.5)
    else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.5)
  }
}

const app = new App()
void app.start()

// A small read-only window for the browser test: where the view is and where cards stand on screen.
Object.assign(window, {
  __zb: {
    here: () => app.renderer.here.map(i => app.renderer.data[i].id),
    selected: () => (app.renderer.selected > 0 ? app.renderer.data[app.renderer.selected].id : null),
    settled: () => app.cam.settled && !app.cam.flying,
    flying: () => app.cam.flying,
    ready: () => !!app.world && app.backlog.products.length > 0,
    cardRect: (id: string) => { const i = app.renderer.tree.byId.get(id); return i == null ? null : app.renderer.screenRect(i) },
    open: (id: string) => { const i = app.renderer.tree.byId.get(id); return i == null ? 0 : app.renderer.open(i) },
    /** Whether a card is drawn as itself: the card holding it is open enough to show it. */
    drawn: (id: string) => { const t = app.renderer.tree, i = t.byId.get(id); return i != null && i > 0 && app.renderer.inner(t.parent[i]) > 0.5 },
    /** Cards lit by a change in the last `ms` milliseconds. */
    lit: (ms = 3200) => app.renderer.flashing().filter(([, t]) => performance.now() - t < ms).map(([id]) => id),
    zoom: () => app.cam.z,
    view: () => app.view(),
    quoteRects: (id: string) => app.renderer.quoteRects(id),
    children: (id: string) => { const t = app.renderer.tree, i = t.byId.get(id); return i == null ? [] : t.children[i].map(c => ({ id: app.renderer.data[c].id, title: app.renderer.data[c].title })) },
    same,
  },
})
