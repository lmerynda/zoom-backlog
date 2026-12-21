// Instant replay (Astra 6.3 rank 14, idea III) and Friday's rewind: the log folded to just before a groom pass, or a
// week, played back on the map one change at a time. Cards move between horizons, appear and get done where they are
// drawn (ui/livemark.ts shows the travel and the words); the change's reason stands beside the card it changed.
// History is a scene of its own (ui/stage.ts; Astra 6.3 review 2, rank 8 and flaw 8): a bar over the map's top says
// History, where in it the map stands and Return to live; a compact deck over its foot says the step's change in one line,
// unfolds to its reasoning and the words it cites, and holds the transport and the playhead. The live inspector, the
// change log and every global action are out of reach meanwhile; the one live act left, a step's Undo, says it acts on
// the live plan. Under reduced motion nothing travels: Play steps through, slower, each card marked where it landed.
// The map keeps its room (Astra 6.3 review 3, rank 8, flaws 8 and 9): the product replayed is the place throughout,
// framed whole in the room the bar and the deck leave, never a neighbour; a wide map reads the explanation in a column
// beside it, a phone and 200% read it as a page of its own with Map to go back, so it never lies over the map it explains.
// State is a fold of the log (core/fold.ts): every frame of a replay is the product exactly as the log stood then.
import type { Change, Evidence, ProductId, ProductState } from '../core/types.ts'
import { itemId } from '../model.ts'
import { cardsTouched, headline, undoWords } from './changes.ts'
import { h, when } from './dom.ts'
import { plusLine, rewindSummary, statesBefore, summarize, undoEffect, type Replay } from './passes.ts'
import { enterScene, leaveScene } from './stage.ts'
import { Deps } from '../core/deps.ts'

/** A map wide and tall enough to read the explanation in a column beside it (stage px); smaller maps give it a page. */
export const SIDE_W = 1000, SIDE_H = 600

/** What the replay needs from the page. */
export interface ReplayHost {
  stage: HTMLElement
  /** The product as the live log has it now. */
  live(pid: ProductId): ProductState | undefined
  /** Every product as the live logs have them, and who waits on whom across them now (Backlog.deps). */
  states(): Iterable<ProductState>
  graph(): Deps
  /**
   * Shows the product as `st` on the map (null: the live map again), `changes` being the step just taken from `was`, so
   * their cards are marked as they land; resolves once it is drawn.
   */
  show(pid: ProductId, st: ProductState | null, changes: Change[], was: ProductState | null): Promise<void>
  /**
   * Keeps product `pid` the place: the view goes to it as going into it lands, in the room the scene leaves, when it is not
   * the place or `always`; resolves once the view rests.
   */
  place(pid: ProductId, always: boolean): Promise<void>
  /** The card's drawn rect on screen now (itself or the card holding it at this zoom), or null. */
  rectOf(node: string): [number, number, number, number] | null
  /**
   * The step's card is what the map is about (Astra 6.3 review 4, flaw 12): `node` drawn as the selection, what holds it
   * and what it waits on or releases kept, the rest receding; null for none (before the first step, leaving history).
   */
  focus(node: string | null): void
  /** Pans the map the least way that brings `rect` (stage px) whole into `room` (stage px: x, y, w, h). */
  reveal(rect: [number, number, number, number], room: [number, number, number, number]): void
  /** The words evidence `ev` cites, as the trail's quote (a click opens the reader at its line), or null. */
  quote(pid: ProductId, ev: Evidence[]): HTMLElement | null
  undo(pid: ProductId, seq: number): Promise<void>
  /** Today, as an ISO date. */
  today(): string
}

/**
 * Friday's rewind, offered beside the change log's heading (`title`) for the product the log is about (`st`; null at the
 * portfolio): "Rewind the week" while the last seven days (to `now`, ms) hold any change of it.
 */
export function rewindControl(title: HTMLElement, st: ProductState | null, now: number, start: (st: ProductState) => void) {
  let btn = document.getElementById('btn-rewind') as HTMLButtonElement | null
  if (!btn) {
    btn = h('button', { id: 'btn-rewind', type: 'button', class: 'quiet small', title: 'Replay the last 7 days of changes on the map, ending on what was finished, committed and is still open' }, 'Rewind the week')
    title.after(btn)
  }
  const n = st ? st.changes.filter(c => Date.parse(c.at) >= now - 7 * 864e5).length : 0
  btn.hidden = !n
  btn.onclick = st ? () => start(st) : null
  btn.setAttribute('aria-label', `Rewind the week: replay ${n} ${n === 1 ? 'change' : 'changes'} from the last 7 days on the map`)
}

/** How long a step shows while playing, in ms: ten changes in ten seconds; a long rewind faster, never under 260 ms. */
export const stepMs = (steps: number, still: boolean) => (still ? 1800 : Math.max(260, Math.min(1000, 11000 / Math.max(1, steps))))

/** The evidence a change cites: what it created, set or re-cited carries it. */
export function evidenceOf(c: Change): Evidence[] {
  for (const op of c.ops) {
    if (op.op === 'item.create' && op.item.evidence.length) return op.item.evidence
    if (op.op === 'item.update' && op.after.evidence?.length) return op.after.evidence
    if (op.op === 'plan.set' && op.after?.evidence.length) return op.after.evidence
  }
  return []
}

/** The card a change is about: the first item card it touched, else the first card at all. */
const nodeOf = (pid: string, c: Change) => {
  for (const op of c.ops) if (op.op === 'item.create') return itemId(op.item); else if (op.op === 'item.update') return itemId({ productId: pid, id: op.id })
  return cardsTouched(pid, [c])[0] ?? null
}

export class ReplayDeck {
  /** The scene's two parts: its bar over the map's top (what, where in it, the way back) and its deck over the foot. */
  private bar: HTMLElement
  private el: HTMLElement
  private r: Replay | null = null
  private rewind = false
  /** The step shown: 0 the product before, k after the k-th change. */
  private at = 0
  /** The step asked for; shown as soon as the one before is drawn. */
  private want = 0
  private drawing = false
  private playing = 0
  /** Whether the step's reasoning and evidence are unfolded: beside the map where it is wide, else as a page over it. */
  private more = true
  private onKey = (e: KeyboardEvent) => {
    if (!this.r || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable], #reader') && e.key !== 'Escape') return
    // The reader opened from a step's quote holds Escape: it closes first, back into history.
    if (e.key === 'Escape' && !document.getElementById('reader')?.hidden) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); void this.exit() }
    else if (e.key === ' ' && this.el.contains(document.activeElement) && !(document.activeElement instanceof HTMLButtonElement)) { e.preventDefault(); this.toggle() }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && (this.el.contains(document.activeElement) || this.bar.contains(document.activeElement))) {
      if ((document.activeElement as HTMLElement | null)?.dataset.act === 'playhead') return
      e.preventDefault(); this.stop(); this.go(this.want + (e.key === 'ArrowRight' ? 1 : -1))
    }
  }

  private host: ReplayHost

  constructor(host: ReplayHost) {
    this.host = host
    this.el = h('section', { id: 'replay', class: 'float', 'aria-label': 'History: the change and its evidence', hidden: true })
    this.bar = h('div', { id: 'replay-bar', class: 'float', role: 'region', 'aria-label': 'History', hidden: true })
    host.stage.append(this.bar, this.el)
  }

  get active() { return !!this.r }

  /** The scene's parts on the stage, for the map's fits to leave clear; a page over the whole map hides it, it does not shrink it. */
  get parts(): HTMLElement[] { return this.full ? [this.bar] : [this.bar, this.el] }

  /** Whether the map is wide enough for the explanation in a column beside it. */
  private get wide() { return this.host.stage.clientWidth >= SIDE_W && this.host.stage.clientHeight >= SIDE_H }
  /** The explanation unfolded as a page over the map (a phone, 200%). */
  private get full() { return !!this.r && this.more && !this.wide }

  /** Starts a replay: history takes the map (ui/stage.ts), which goes to the product as it stood before the first change. */
  async start(r: Replay, rewind = false) {
    if (this.r) await this.exit(false)
    if (!r.steps.length) return
    this.r = r; this.rewind = rewind; this.at = 0; this.want = 0
    this.more = this.wide
    enterScene('review', () => void this.exit(false))
    addEventListener('keydown', this.onKey, true)
    this.render()
    this.bar.hidden = false
    this.el.hidden = false
    await this.host.show(r.productId, r.before, [], null)
    this.render()
    await this.keep(null, true)
    this.el.querySelector<HTMLElement>('[data-act="play"]')?.focus({ preventScroll: true })
    // A rewind plays at once: it is the thing asked for, unless a step was asked for while it opened. A pass's review waits on its first step.
    if (rewind && this.r === r && this.want === 0) this.play()
  }

  /** Back to the live map, where history was opened from (`restore`), else where the scene that replaced it decides. */
  async exit(restore = true) {
    if (!this.r) return
    const pid = this.r.productId
    this.stop()
    this.r = null
    removeEventListener('keydown', this.onKey, true)
    this.el.hidden = true; this.bar.hidden = true
    this.el.classList.remove('side', 'full'); this.bar.classList.remove('side'); this.el.style.top = ''
    this.host.focus(null)
    await this.host.show(pid, null, [], null)
    leaveScene('review', restore)
  }

  private stateAt(k: number) { return k === 0 ? this.r!.before : this.r!.steps[k - 1].state }

  /** Asks for step k: drawn after the one drawing now, so a scrub shows its last position, never a queue of them. */
  go(k: number) {
    if (!this.r) return
    this.want = Math.max(0, Math.min(this.r.steps.length, k))
    void this.draw()
  }

  private async draw() {
    if (this.drawing || !this.r) return
    this.drawing = true
    try {
      while (this.r && this.want !== this.at) {
        const k = this.want, was = this.stateAt(this.at)
        // One step forward shows that change landing; a jump shows the product as it stood there, without travel.
        const step = k === this.at + 1 ? [this.r.steps[k - 1].change] : []
        await this.host.show(this.r.productId, this.stateAt(k), step, was)
        this.at = k
        this.render()
        await this.keep(step[0] ? nodeOf(this.r.productId, step[0]) : null, false)
        // Stepped to or jumped to, the change shown is the one the map points at: once the product is placed, its card.
        if (this.r && this.at === k) this.host.focus(k > 0 ? nodeOf(this.r.productId, this.r.steps[k - 1].change) : null)
      }
    } finally { this.drawing = false }
  }

  private play() {
    if (!this.r) return
    if (this.at >= this.r.steps.length) this.go(0)
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, ms = stepMs(this.r.steps.length, still)
    const tick = () => {
      if (!this.r) return
      if (this.want >= this.r.steps.length) { this.stop(); return }
      this.go(this.want + 1)
      this.playing = window.setTimeout(tick, ms)
    }
    this.playing = window.setTimeout(tick, this.at === 0 ? 350 : 0)
    this.render()
  }

  private stop() { clearTimeout(this.playing); this.playing = 0; if (this.r) this.render() }
  private toggle() { if (this.playing) this.stop(); else this.play() }

  /**
   * The map's room: the stage left of the column (wide), else between the bar and the deck at its foot (stage px).
   */
  private room(): [number, number, number, number] {
    const s = this.host.stage, top = this.bar.offsetTop + this.bar.offsetHeight + 8
    if (this.el.classList.contains('side')) return [8, top, Math.max(0, this.el.offsetLeft - 16), s.clientHeight - top - 8]
    return [8, top, s.clientWidth - 16, Math.max(0, this.el.offsetTop - 8 - top)]
  }

  /**
   * The product stays the place, framed whole where the map is wide (its card is then whole too); where the map shows a
   * part of it (a phone, 200%) it is framed again only once it stopped being the place, and the step's card `node` is
   * brought into the room by the least pan. Nothing moves while the explanation is a page over the map.
   */
  private async keep(node: string | null, always: boolean) {
    if (!this.r || this.full) return
    await this.host.place(this.r.productId, always || this.wide)
    const rect = node && !this.wide ? this.host.rectOf(node) : null
    if (rect && this.r) this.host.reveal(rect, this.room())
  }

  /** Why, Less and Map: the explanation unfolds beside the map or as a page over it, and folds back to the deck's line. */
  private fold() {
    this.more = !this.more
    this.render()
    const c = this.at > 0 && this.r ? this.r.steps[this.at - 1].change : null
    void this.keep(c && this.r ? nodeOf(this.r.productId, c) : null, true)
    this.el.querySelector<HTMLElement>('[data-act="replay-why"]')?.focus({ preventScroll: true })
  }

  /**
   * The bar: History, what is replayed, where in it the map stands and Return to live. The deck: the step's change in one
   * line, its reasoning and the words it cites (unfoldable where height is scarce), its Undo in the live plan, the
   * transport and the playhead; at the end, the summary.
   */
  private render() {
    const r = this.r
    if (!r) return
    const n = r.steps.length, k = this.at, c = k > 0 ? r.steps[k - 1].change : null
    const live = this.host.live(r.productId) ?? r.steps.at(-1)!.state
    const lc = c ? live.changes.find(x => x.seq === c.seq) ?? c : null
    // The step's Undo acts on the live log: the change's newest undo or redo, if it has been undone since.
    let tip = lc
    while (tip?.undoneBy != null) tip = live.changes.find(x => x.seq === tip!.undoneBy) ?? null
    const effect = tip ? undoEffect(tip, live) : []
    const word = tip ? undoWords(tip, live.changes).word : 'Undo'
    const pl = lc ? plusLine({ productId: r.productId, productName: '', root: lc, chain: [], state: live }) : null
    const btn = (act: string, label: string, text: string, on: () => void, disabled = false) => h('button', { type: 'button', class: 'quiet small', 'data-act': act, 'aria-label': label, title: label, disabled, onclick: on }, text)
    const range = h('input', { type: 'range', min: 0, max: n, step: 1, value: k, 'aria-label': 'Playhead', 'aria-valuetext': k === 0 ? 'Before' : `After change ${k} of ${n}`, 'data-act': 'playhead' }) as HTMLInputElement
    range.oninput = () => { this.stop(); this.go(Number(range.value)) }
    const ticks = h('div', { class: 'ticks', 'aria-hidden': 'true' }, ...r.steps.map((s, j) => h('span', { class: `tick ${s.change.actor}${j < k ? ' past' : ''}${j === k - 1 ? ' now' : ''}${live.changes.find(x => x.seq === s.change.seq)?.undoneBy != null ? ' undone' : ''}`, style: `left:${n === 1 ? 50 : (j / (n - 1)) * 100}%` })))
    const end = k === n
    const name = r.title.split(':')[0]
    const side = this.wide && this.more, full = this.full
    this.el.classList.toggle('side', side); this.el.classList.toggle('full', full); this.bar.classList.toggle('side', side)
    this.bar.replaceChildren(
      h('span', { class: 'replay-tag' }, h('span', { class: 'replay-clock', 'aria-hidden': 'true' }), this.rewind ? 'History · the week' : 'History'),
      h('b', { class: 'replay-title' }, r.title),
      // A phone's bar drops the start's "Before," and "changes" (replay.css), never its way out (Astra 6.3 review 5, flaw 11).
      h('span', { class: 'replay-count', 'aria-live': 'polite' }, ...(k === 0 ? [h('span', { class: 'count-long' }, 'Before, '), `${n} `, h('span', { class: 'count-long' }, n === 1 ? 'change ' : 'changes '), 'to play'] : [`Change ${k} of ${n}`])),
      h('button', { type: 'button', class: 'live-return', 'data-act': 'exit', 'aria-label': 'Return to live: leave history for the live roadmap', title: 'Return to the live roadmap (Esc)' }, h('span', { class: 'live-dot', 'aria-hidden': 'true' }), 'Return to live'))
    this.bar.querySelector<HTMLButtonElement>('[data-act="exit"]')!.onclick = () => void this.exit()
    const evidence = c ? evidenceOf(c) : []
    const quote = evidence.length ? this.host.quote(r.productId, evidence) : null
    const reasoning = c && /\s/.test(c.reason.trim()) ? c.reason.trim() : null
    const detail = c && lc && pl ? h('div', { class: 'replay-more', id: 'replay-more', hidden: !this.more },
      h('p', { class: 'replay-what' }, h('span', { class: 'lbl' }, pl.label), ' ', pl.text, lc.undoneBy != null ? h('span', { class: 'state' }, 'undone since') : null),
      reasoning ? h('p', { class: 'replay-reasoning' }, h('span', { class: 'step-label' }, c.actor === 'groomer' ? 'Groomer’s reasoning' : 'Your note'), ` ${reasoning}`) : null,
      quote ? h('div', { class: 'replay-said' }, quote) : null,
      h('div', { class: 'replay-undo' },
        effect.length ? h('span', { class: 'effect' }, `${word} in the live plan: ${effect.join('; ')}.`) : h('span', { class: 'effect kept' }, 'Material is kept: nothing to undo.'),
        effect.length && tip ? h('button', { type: 'button', class: 'small', 'data-act': 'replay-undo', title: `${word} this change in the live roadmap, not only in history`, onclick: async () => { await this.host.undo(r.productId, tip!.seq); this.render() } }, `${word} in live plan`) : null),
      end ? this.summary(r, live) : null) : end ? h('div', { class: 'replay-more', id: 'replay-more', hidden: !this.more }, this.summary(r, live)) : null
    this.el.replaceChildren(
      c && lc ? h('div', { class: 'replay-step' },
        h('p', { class: 'replay-reason' }, h('span', { class: `actor ${c.actor}` }, c.actor === 'groomer' ? 'Groomer' : 'You'), ' ', h('span', { class: 'replay-head-words' }, headline(c, live)), h('span', { class: 'muted' }, ` #${c.seq}, ${when(c.at)}`)),
        h('button', { type: 'button', class: 'quiet small replay-why', 'data-act': 'replay-why', 'aria-expanded': String(this.more), 'aria-controls': 'replay-more', title: full ? 'Back to the map' : this.more ? 'Fold the explanation to one line' : 'Why: what it did, its reasoning and the words it cites', onclick: () => this.fold() }, full ? 'Map' : this.more ? 'Less' : 'Why'))
        : h('p', { class: 'replay-step muted' }, `${name} as it stood before ${this.rewind ? 'the week' : 'the pass'}. Play, step or drag the playhead.`),
      detail ?? '',
      h('div', { class: 'transport' },
        btn('first', 'Before: the product before the first change', '|◀', () => { this.stop(); this.go(0) }, k === 0),
        btn('back', 'Step back', '◀', () => { this.stop(); this.go(this.want - 1) }, k === 0),
        btn('play', this.playing ? 'Pause' : k === n ? 'Play again' : 'Play', this.playing ? 'Pause' : 'Play', () => this.toggle()),
        btn('step', 'Step forward', '▶', () => { this.stop(); this.go(this.want + 1) }, k === n),
        btn('last', 'After: the product after the last change', '▶|', () => { this.stop(); this.go(n) }, k === n),
        h('div', { class: 'scrub' }, ticks, range)))
    const play = this.el.querySelector<HTMLElement>('[data-act="play"]')
    play?.classList.toggle('on', !!this.playing)
    // The column and the page start under the bar.
    this.el.style.top = side || full ? `${this.bar.offsetTop + this.bar.offsetHeight + 8}px` : ''
  }

  /** The closing summary: a pass's editorial lines, or a rewind's finished work, new commitments and what is outstanding. */
  private summary(r: Replay, live: ProductState) {
    if (!this.rewind) {
      const folds = r.steps.map(s => { const c = live.changes.find(x => x.seq === s.change.seq) ?? s.change; return { productId: r.productId, productName: live.product.name, root: c, chain: c.undoneBy != null ? [c] : [], state: live } })
      const s = summarize(folds, live, live.product.name, this.host.graph())
      return h('div', { class: 'replay-sum' }, h('b', null, s.heading), h('p', null, [...s.lines, ...s.attention].join(' · ')))
    }
    const s = rewindSummary(r, live, this.host.today(), this.host.graph(), new Deps(statesBefore(r, this.host.states())))
    const more = (xs: string[], n: number) => (xs.length > n ? ` and ${xs.length - n} more` : '')
    const list = (title: string, xs: string[], none: string, foot: HTMLElement | null = null) => h('div', null, h('h4', null, title),
      xs.length ? h('ul', null, ...xs.slice(0, 5).map(x => h('li', null, x)), xs.length > 5 ? h('li', { class: 'muted' }, more(xs, 5).trim()) : null) : h('p', { class: 'muted' }, none), foot)
    // Work first recorded as already done is no work of this week (its finishing day is unknown): said apart, under Finished.
    const recorded = s.recorded.length ? h('p', { class: 'muted rewind-recorded' }, `Recorded this week as already done: ${s.recorded.slice(0, 3).join(', ')}${more(s.recorded, 3)}`) : null
    return h('div', { class: 'replay-sum rewind' },
      h('b', null, `${live.product.name}, the last 7 days: ${s.changes} ${s.changes === 1 ? 'change' : 'changes'} (${s.byGroomer} by the groomer, ${s.byYou} by you)`),
      h('div', { class: 'cols' },
        list('Finished', s.finished, 'Nothing finished this week', recorded),
        list('Committed', s.committed, 'No new commitments'),
        list('Now possible', s.possible, 'Nothing newly unblocked'),
        list('Still waiting', s.waiting, 'Nothing waits on open work')),
      s.also.length ? h('p', { class: 'muted rewind-also' }, `Also: ${s.also.join('; ')}.`) : null)
  }
}

