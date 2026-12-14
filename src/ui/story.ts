// What a meeting became (Astra 6.3 review 3, proposal J, rank 7, flaw 7 and barrier 7): one composed page over the map
// that reads a source's cited lines in order, each sentence with the goals and commitments made from it. A first plan
// opens on it once its whole pass has landed; the sample opens on it; and any source in a product's Material opens it
// again (What it became), so the story is never timed away. It covers the whole map while it shows and lies over no
// card: nothing is half hidden behind it. Explore my roadmap puts it away and lights those cards where they stand.
import type { Evidence, Horizon, ProductId, ProductState, SourceMeta } from '../core/types.ts'
import { horizonName, horizonOrder } from '../core/horizon.ts'
import { horizonNodeId, itemId } from '../model.ts'
import { dayMonth } from '../trail.ts'
import { quiet, speak, voice } from './stage.ts'
import { h } from './dom.ts'

/** What a sentence became: a goal, a commitment or epic in its horizon, or work recorded complete, finished or dropped. */
export type Became =
  | { k: 'goal'; horizon: 'week' | 'month' }
  | { k: 'commitment' | 'epic'; horizon: Horizon }
  | { k: 'recorded' | 'finished' | 'dropped' }

/** One thing made from a line: the card it is (node id), its words and what it is. */
export interface Outcome { node: string; title: string; became: Became }

/** One cited line (or run of lines) of a source: who said it, the words, the evidence, and everything made from it. */
export interface StoryLine { from: number; to: number; speaker: string | null; words: string; ev: Evidence; outcomes: Outcome[] }

/** A source's part of the story: its cited lines in reading order, and how many of its lines are cited. */
export interface StorySource { source: SourceMeta; lines: StoryLine[]; cited: number }

/** The story of what product `productId`'s material became. */
export interface Story { productId: ProductId; sources: StorySource[] }

const SPEAKER = /^([\p{L}][\p{L} .'-]{0,30}):\s+/u

/**
 * How many rows arrive one after another as the story opens: about a desktop's first screenful. The rest are there at
 * once, and any scroll ends the arrival, so a long story is never blank where someone jumps to (48 rows had their last
 * one wait 7.6 s).
 */
export const STAGGERED = 6

/** "Mira: This week…" → ["Mira", "This week…"]; words with no speaker keep it null. */
export function spoken(quote: string): [string | null, string] {
  const m = SPEAKER.exec(quote.trim())
  return m ? [m[1], quote.trim().slice(m[0].length)] : [null, quote.trim()]
}

/** The label over an outcome: "This week's goal", "Commitment · This month", "Recorded complete". */
export function becameWords(b: Became): string {
  switch (b.k) {
    case 'goal': return b.horizon === 'week' ? 'This week’s goal' : 'This month’s goal'
    case 'commitment': return `Commitment · ${horizonName(b.horizon)}`
    case 'epic': return `Epic · ${horizonName(b.horizon)}`
    case 'recorded': return 'Recorded complete'
    case 'finished': return 'Finished'
    case 'dropped': return 'Dropped'
  }
}

/**
 * The story of product `st`'s material: for each source in `sourceIds` (every source something cites, where none are
 * named), its cited lines in line order, each with the goals and items made from it (an item citing two lines stands
 * under each). An item is recorded complete when the change that made it made it done, finished when it was done later.
 */
export function storyOf(st: ProductState, sourceIds?: string[]): Story {
  const pid = st.product.id
  const byLine = new Map<string, StoryLine>()
  const add = (ev: Evidence, o: Outcome) => {
    const key = `${ev.sourceId}\u0000${ev.from}\u0000${ev.to}`
    let l = byLine.get(key)
    if (!l) { const [speaker, words] = spoken(ev.quote); l = { from: ev.from, to: ev.to, speaker, words, ev, outcomes: [] }; byLine.set(key, l) }
    if (!l.outcomes.some(x => x.node === o.node)) l.outcomes.push(o)
  }
  for (const hz of ['week', 'month'] as const) {
    const p = st.plans[hz]
    for (const ev of p?.evidence ?? []) add(ev, { node: horizonNodeId(pid, hz), title: p!.goal, became: { k: 'goal', horizon: hz } })
  }
  const madeDone = new Set(st.changes.flatMap(c => c.undoneBy != null ? [] : c.ops.flatMap(op => (op.op === 'item.create' && op.item.status === 'done' ? [op.item.id] : []))))
  const items = [...st.items].sort((a, b) => horizonOrder(a.horizon, b.horizon) || a.rank - b.rank)
  for (const it of items) {
    const became: Became = it.status === 'dropped' ? { k: 'dropped' } : it.status === 'done' ? { k: madeDone.has(it.id) ? 'recorded' : 'finished' } : { k: it.kind === 'epic' ? 'epic' : 'commitment', horizon: it.horizon }
    for (const ev of it.evidence) add(ev, { node: itemId(it.id), title: it.title, became })
  }
  const lines = [...byLine.values()]
  const wanted = sourceIds ?? st.sources.filter(s => lines.some(l => l.ev.sourceId === s.id)).map(s => s.id)
  const sources = wanted.flatMap(id => {
    const source = st.sources.find(s => s.id === id)
    if (!source) return []
    const mine = lines.filter(l => l.ev.sourceId === id).sort((a, b) => a.from - b.from || a.to - b.to)
    const cited = new Set(mine.flatMap(l => Array.from({ length: Math.max(1, l.to - l.from + 1) }, (_, k) => l.from + k)))
    return [{ source, lines: mine, cited: cited.size }]
  })
  return { productId: pid, sources }
}

/** What a story made, in words: "2 goals, 1 open item and 1 recorded done", each card counted once. */
export function storyWords(story: Story): string {
  const seen = new Map<string, Became>()
  for (const s of story.sources) for (const l of s.lines) for (const o of l.outcomes) seen.set(o.node, o.became)
  const all = [...seen.values()], n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
  const count = (f: (b: Became) => boolean) => all.filter(f).length
  const goals = count(b => b.k === 'goal'), epics = count(b => b.k === 'epic'), open = count(b => b.k === 'commitment')
  const recorded = count(b => b.k === 'recorded'), finished = count(b => b.k === 'finished'), dropped = count(b => b.k === 'dropped')
  const parts = [goals && n(goals, 'goal'), epics && n(epics, 'epic'), open && n(open, 'open item'), recorded && `${recorded} recorded done`, finished && `${finished} finished`, dropped && `${dropped} dropped`].filter((x): x is string => !!x)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? 'Nothing yet'
}

/** What a source's lines came to: "All 4 lines became the plan." or "3 of 12 lines became the plan; the rest stay in the material." */
export function linesWords(s: StorySource): string {
  const n = s.source.lineCount, k = Math.min(s.cited, n || s.cited)
  if (n && k >= n) return `${n === 1 ? 'Its one line' : `All ${n} lines`} became the plan.`
  return `${k} of ${n} ${n === 1 ? 'line' : 'lines'} became the plan; the rest stay in the material.`
}

/** How the story was asked for: a first plan just made, the sample's, or a source in Material read again. */
export type StoryMode = 'first' | 'sample' | 'again'

/** What the story calls on the app. */
export interface StoryHost {
  stage: HTMLElement
  /** Opens the reader at a cited line (focus returns to `from`). */
  read(pid: ProductId, ev: Evidence, from: HTMLElement): void
  /** Opens a whole source in the reader. */
  source(pid: ProductId, sourceId: string): void
  /** The story is put away and the map goes to card `node`. */
  go(node: string): void
  /** The story is put away and the cards made from `sourceIds` are lit where they stand on the map. */
  explore(pid: ProductId, sourceIds: string[]): void
  /** Replays the pass that read these sources, where there is one; null when none did. */
  review(pid: ProductId, sourceIds: string[]): (() => void) | null
}

/**
 * The page: what the material became, a sentence beside (a phone and 200%: over) what was made of it, in reading order;
 * Explore my roadmap and Review changes; each source reads in the original. The loudest live voice (ui/stage.ts): the pass chip and live
 * notices give way to it, and history or a route ends it. Escape, Close, leaving the product or any card's link put it away.
 */
export class StoryView {
  readonly el: HTMLElement
  private pid: ProductId | null = null
  private host: StoryHost
  private back: HTMLElement | null = null
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !this.pid) return
    // The reader opened from a line holds Escape: it closes first, back to the story.
    if (!document.getElementById('reader')?.hidden) return
    e.preventDefault(); e.stopPropagation(); this.close()
  }

  constructor(host: StoryHost) {
    this.host = host
    this.el = h('section', { id: 'story', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'story-title', hidden: true })
    // Reading on (a scroll, a jump to the end) ends the arrival: every row is there where the reader looks.
    this.el.addEventListener('scroll', () => { if (this.el.scrollTop > 0) this.el.classList.add('arrived') }, { passive: true })
    host.stage.append(this.el)
    voice('story', () => this.close(false))
  }

  /** The product whose story shows, or null. */
  get on(): ProductId | null { return this.pid }

  /** Opens the story of `st`'s material (`sourceIds`, else all of it); false when there is nothing cited or a louder voice speaks. */
  open(st: ProductState, mode: StoryMode, sourceIds?: string[]): boolean {
    const story = storyOf(st, sourceIds)
    if (!story.sources.some(s => s.lines.length)) return false
    if (this.pid) this.close(false)
    if (!speak('story')) return false
    this.pid = st.product.id
    this.back = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    this.render(st, story, mode)
    this.el.classList.remove('arrived')
    this.el.hidden = false
    this.el.scrollTop = 0
    document.body.classList.add('story-on')
    addEventListener('keydown', this.onKey, true)
    this.el.querySelector<HTMLElement>('#story-title')?.focus({ preventScroll: true })
    return true
  }

  /** Puts the story away; focus goes back where it was (`refocus`). */
  close(refocus = true) {
    if (!this.pid) return
    this.pid = null
    this.el.hidden = true
    this.el.replaceChildren()
    document.body.classList.remove('story-on')
    removeEventListener('keydown', this.onKey, true)
    quiet('story')
    if (refocus && this.back?.isConnected) this.back.focus({ preventScroll: true })
    this.back = null
  }

  /** Called on every frame with the product the view is in: the story goes once the view has left its product. */
  keep(here: ProductId | null) { if (this.pid && here !== this.pid) this.close(false) }

  private render(st: ProductState, story: Story, mode: StoryMode) {
    const pid = st.product.id, ids = story.sources.map(s => s.source.id)
    const names = story.sources.map(s => s.source.title)
    const title = mode === 'first' ? 'Your first plan is ready' : mode === 'sample' ? 'The sample meeting became a plan' : `What ${names[0]} became`
    const what = `${storyWords(story)}, each from the line it came from${mode === 'sample' ? '. Made ahead of time, not a live pass.' : '.'}`
    const review = this.host.review(pid, ids)
    let i = 0
    this.el.replaceChildren(h('div', { class: 'story-page' },
      h('header', { class: 'story-head' },
        h('p', { class: 'story-eyebrow' }, `${st.product.name} · ${mode === 'first' ? 'first plan' : mode === 'sample' ? 'sample' : 'material'}`),
        h('h2', { id: 'story-title', class: 'story-title', tabindex: -1 }, title),
        h('p', { class: 'story-what' }, what),
        h('button', { type: 'button', class: 'story-close', 'data-act': 'story-close', 'aria-label': 'Close: back to the map', title: 'Back to the map (Esc)', onclick: () => this.close() }, '✕')),
      ...story.sources.map(s => h('section', { class: 'story-source', 'aria-label': s.source.title },
        h('h3', { class: 'story-src' }, h('span', null, `${s.source.title} · ${s.source.kind}, ${dayMonth(s.source.occurredOn)}`),
          h('button', { type: 'button', class: 'story-original', 'data-act': 'story-source', onclick: () => this.host.source(pid, s.source.id) }, s.source.kind === 'transcript' ? 'Read the transcript ›' : 'Read the notes ›')),
        h('ol', { class: 'story-lines' }, ...s.lines.map(l => this.line(pid, l, i++))),
        h('p', { class: 'story-rest' }, linesWords(s)))),
      h('footer', { class: 'story-acts' },
        h('button', { type: 'button', class: 'story-explore', 'data-act': 'story-explore', onclick: () => { this.close(false); this.host.explore(pid, ids) } }, mode === 'again' ? 'Show them on the map' : mode === 'sample' ? 'Explore the sample roadmap' : 'Explore my roadmap'),
        review ? h('button', { type: 'button', class: 'quiet', 'data-act': 'story-review', title: 'Replay the pass that made this, change by change', onclick: () => { this.close(false); review() } }, 'Review changes') : null)))
  }

  /** One sentence and what was made of it; `i` orders its arrival. */
  private line(pid: ProductId, l: StoryLine, i: number): HTMLElement {
    const said: HTMLButtonElement = h('button', { type: 'button', class: 'story-said', 'data-act': 'story-line', title: `Read it at ${l.from === l.to ? `line ${l.from}` : `lines ${l.from} to ${l.to}`}`,
      onclick: () => this.host.read(pid, l.ev, said) },
      l.speaker ? h('span', { class: 'story-who' }, l.speaker) : null,
      h('q', { class: 'story-words' }, l.words)) as HTMLButtonElement
    // Only the first screenful arrives in turn; a row further down is simply there (Astra 6.3 review 4, flaw 6).
    return h('li', { class: i < STAGGERED ? 'story-line' : 'story-line at-once', style: `--i:${i}` },
      h('span', { class: 'story-n', 'aria-label': l.from === l.to ? `Line ${l.from}` : `Lines ${l.from} to ${l.to}` }, l.from === l.to ? `${l.from}` : `${l.from}–${l.to}`),
      said,
      h('span', { class: 'story-link', 'aria-hidden': 'true' }),
      h('ul', { class: 'story-became', 'aria-label': 'Became' }, ...l.outcomes.map(o => h('li', null,
        h('button', { type: 'button', class: `story-out ${kindClass(o.became)}`, 'data-act': 'story-go', 'data-node': o.node, title: 'Show it on the map', onclick: () => { this.close(false); this.host.go(o.node) } },
          h('span', { class: 'story-kind' }, becameWords(o.became)),
          h('span', { class: 'story-made' }, o.title))))))
  }
}

/** The colour an outcome takes: its horizon's, done's, or quiet for dropped. */
function kindClass(b: Became): string {
  if (b.k === 'goal') return b.horizon
  if (b.k === 'commitment' || b.k === 'epic') return b.horizon === 'week' || b.horizon === 'month' || b.horizon === 'later' ? b.horizon : 'quarter'
  return b.k === 'dropped' ? 'dropped' : 'done'
}
