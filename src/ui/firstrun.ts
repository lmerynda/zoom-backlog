// First run (Astra 6.3 proposal J, rank 13): a product with nothing planned yet opens on "Start with a conversation",
// a panel over its empty map where a meeting's words go in, then on the material's real state while it waits for a groom
// pass; and once the first pass lands, the sentences the plan came from stand for a while beside the cards they made.
import type { Evidence, Horizon, ProductId, ProductState, SourceKind, SourceMeta } from '../core/types.ts'
import { horizonOrder, today } from '../core/horizon.ts'
import type { NewSource } from '../api.ts'
import { isSample } from '../sample.ts'
import { quiet, speak, voice } from './stage.ts'
import { h } from './dom.ts'

/** What a product with no plan yet shows: nothing added ("empty"), or its material waiting for a groom pass. */
export type FirstRun = { kind: 'empty' } | { kind: 'waiting'; sources: SourceMeta[] }

/**
 * A product is new while nothing has been planned in it: no item and no goal, ever (an item dropped since still counts as
 * planned). The sample is never new: it is the plan.
 */
export function firstRunOf(st: ProductState): FirstRun | null {
  if (isSample(st.product.id) || st.items.length || st.plans.week || st.plans.month) return null
  return st.sources.length ? { kind: 'waiting', sources: st.sources } : { kind: 'empty' }
}

/** "Shuttle planning saved · 2 lines". */
export const savedText = (s: SourceMeta) => `${s.title} saved · ${s.lineCount} ${s.lineCount === 1 ? 'line' : 'lines'}`

/** A pasted text reads as a transcript when most of its lines open with a speaker ("Mia: …"), else as notes. */
export function kindOf(text: string): SourceKind {
  const lines = text.split(/\r\n|\r|\n/).map(l => l.trim()).filter(Boolean)
  const said = lines.filter(l => /^[\p{L}][\p{L} .'-]{0,30}:\s+\S/u.test(l)).length
  return lines.length && said * 2 >= lines.length ? 'transcript' : 'notes'
}

/** What the first-run panel calls on the app. */
export interface FirstRunDeps {
  add(pid: ProductId, s: NewSource | { file: File; kind: SourceKind; title: string; occurredOn: string }): Promise<void>
  openSource(pid: ProductId, sourceId: string): void
  sample(): void
}

/**
 * The panel over a new product's map: the form ("Start with a conversation"), or its material's state with Add another.
 * `show` is called on every frame with the product the view is in (null elsewhere) and draws only what changed.
 */
export class FirstRunPanel {
  readonly el: HTMLElement
  private key = ''
  /** Add another, asked for: the form again over the waiting state, until it is sent or put away. */
  private adding = false
  private st: ProductState | null = null

  private deps: FirstRunDeps

  constructor(stage: HTMLElement, deps: FirstRunDeps) {
    this.deps = deps
    this.el = h('section', { id: 'firstrun', 'aria-label': 'Start with a conversation', hidden: true })
    stage.append(this.el)
  }

  /** Whether the panel is over the map. */
  get open() { return !this.el.hidden }

  show(st: ProductState | null) {
    const fr = st ? firstRunOf(st) : null
    if (!st || !fr) {
      if (!this.el.hidden) { this.el.hidden = true; document.body.classList.remove('firstrun-on') }
      this.key = ''; this.adding = false; this.st = null
      return
    }
    const key = `${st.product.id}|${st.changes.length}|${fr.kind}|${this.adding}`
    if (key === this.key) return
    const kept = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.act ?? null : null
    if (this.st?.product.id !== st.product.id) this.adding = false
    this.key = key; this.st = st
    this.el.replaceChildren(...(fr.kind === 'empty' || this.adding ? this.form(st, fr.kind === 'waiting') : this.waiting(st, fr.sources)))
    this.el.dataset.kind = this.adding ? 'adding' : fr.kind
    this.el.hidden = false
    document.body.classList.add('firstrun-on')
    if (kept) this.el.querySelector<HTMLElement>(`[data-act="${kept}"]`)?.focus()
  }

  private head(st: ProductState, title: string, lead: string) {
    return [h('p', { class: 'fr-eyebrow' }, `${st.product.name} · a new roadmap`), h('h2', { class: 'fr-title' }, title), h('p', { class: 'fr-lead' }, lead)]
  }

  private promises() {
    return h('ul', { class: 'fr-promises', 'aria-label': 'What happens to it' },
      h('li', { class: 'p-words' }, h('span', { class: 'fr-mark', 'aria-hidden': 'true' }, '“'), 'Your original words are preserved.'),
      h('li', { class: 'p-plan' }, h('span', { class: 'fr-mark', 'aria-hidden': 'true' }, '◇'), 'The groomer uses them to create goals and commitments.'),
      h('li', { class: 'p-undo' }, h('span', { class: 'fr-mark', 'aria-hidden': 'true' }, '↶'), 'Every planning edit can be reviewed and reversed.'))
  }

  private sampleLink() {
    return h('button', { type: 'button', class: 'fr-sample', 'data-act': 'sample', onclick: () => this.deps.sample() }, 'Explore a sample meeting →')
  }

  /** The form: a paste and drop area, its title and date, Add material; Explore a sample; the three promises. */
  private form(st: ProductState, another: boolean): HTMLElement[] {
    const pid = st.product.id
    const text = h('textarea', { 'data-act': 'paste', rows: 7, 'aria-label': 'Meeting notes or transcript', placeholder: 'Paste meeting notes or drop a transcript here.' })
    const title = h('input', { type: 'text', 'data-act': 'title', 'aria-label': 'Title', placeholder: 'Title, e.g. Shuttle planning' })
    const date = h('input', { type: 'date', 'data-act': 'date', 'aria-label': 'Date of the meeting', value: today() })
    const err = h('p', { class: 'form-error', role: 'alert' })
    const drop = h('div', { class: 'fr-drop' }, text)
    let file: File | null = null
    const take = (f: File) => {
      file = f
      if (!title.value) title.value = f.name.replace(/\.[^.]+$/, '')
      text.value = ''
      text.disabled = true
      text.placeholder = `${f.name} will be added as it is.`
      drop.classList.add('has-file')
    }
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
    drop.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop.addEventListener('drop', e => {
      e.preventDefault(); drop.classList.remove('over')
      const f = e.dataTransfer?.files?.[0]
      if (f) take(f)
      else { const t = e.dataTransfer?.getData('text/plain'); if (t) text.value = t }
    })
    const pick = h('input', { type: 'file', accept: '.txt,.md,.vtt,.srt', class: 'fr-file', 'aria-label': 'Or choose a file' })
    pick.addEventListener('change', () => { const f = pick.files?.[0]; if (f) take(f) })
    const submit = h('button', { type: 'submit', class: 'fr-add', 'data-act': 'add' }, 'Add material')
    const form = h('form', { class: 'fr-form', novalidate: true },
      drop,
      h('div', { class: 'fr-row' }, title, date),
      h('div', { class: 'fr-actions' }, submit,
        h('label', { class: 'fr-choose' }, 'Choose a file', pick),
        another ? h('button', { type: 'button', class: 'quiet', 'data-act': 'cancel-add', onclick: () => { this.adding = false; this.key = ''; this.show(this.st) } }, 'Cancel') : this.sampleLink()),
      err)
    form.addEventListener('submit', async e => {
      e.preventDefault()
      err.textContent = ''
      const words = text.value.trim()
      if (!file && !words) { err.textContent = 'Paste the meeting’s words, or drop a file.'; text.focus(); return }
      const name = title.value.trim() || (words ? firstWords(words) : '')
      if (!name) { err.textContent = 'Give it a title.'; title.focus(); return }
      submit.disabled = true
      submit.textContent = 'Adding…'
      try {
        await this.deps.add(pid, file ? { file, kind: 'transcript', title: name, occurredOn: date.value || today() } : { kind: kindOf(words), title: name, occurredOn: date.value || today(), text: words })
        this.adding = false
      } catch (x) {
        err.textContent = x instanceof Error && x.message ? x.message : 'Could not reach the server.'
        submit.disabled = false
        submit.textContent = 'Add material'
      }
    })
    return [...this.head(st, another ? 'Add another conversation.' : 'Start with a conversation.', another
      ? 'It joins what the next grooming pass reads.'
      : 'Paste what was said in a meeting about it. A plan is made from those words, and every goal and commitment in it points back to the line it came from.'), form, ...(another ? [] : [this.promises()])]
  }

  /** Its material's real state: each source saved, with its lines, and the pass it waits for. */
  private waiting(st: ProductState, sources: SourceMeta[]): HTMLElement[] {
    const pid = st.product.id, pending = sources.filter(s => !s.groomed), last = sources.at(-1)!
    return [
      ...this.head(st, pending.length ? 'Your conversation is in.' : 'Read, and nothing planned yet.', pending.length
        ? 'Nothing is planned from it until the groomer reads it. The groomer is a Claude Code skill on this computer, not part of this page: it runs when you ask it to, with /groom-backlog in Claude Code. Its plan appears here as it lands.'
        : 'The groomer read this material and made no goal or commitment from it. Add the conversation where the plan was made.'),
      h('ul', { class: 'fr-status', 'aria-label': 'Material' },
        ...sources.map(s => h('li', { class: 'fr-saved' }, h('span', { class: 'fr-tick', 'aria-hidden': 'true' }, '✓'), savedText(s))),
        pending.length ? h('li', { class: 'fr-wait' }, h('span', { class: 'fr-ring', 'aria-hidden': 'true' }), 'Waiting for the next grooming pass') : null),
      h('div', { class: 'fr-actions' },
        h('button', { type: 'button', class: 'fr-add', 'data-act': 'view-source', onclick: () => this.deps.openSource(pid, last.id) }, last.kind === 'transcript' ? 'View original transcript' : 'View original notes'),
        h('button', { type: 'button', class: 'quiet', 'data-act': 'add-another', onclick: () => { this.adding = true; this.key = ''; this.show(this.st) } }, 'Add another'),
        this.sampleLink()),
    ]
  }
}

/** A title from a paste with none: its first words, up to about 40 characters. */
export function firstWords(text: string): string {
  const line = text.split(/\r\n|\r|\n/).map(l => l.trim()).find(Boolean) ?? ''
  const body = line.replace(/^[\p{L}][\p{L} .'-]{0,30}:\s+/u, '')
  if (body.length <= 40) return body
  const cut = body.slice(0, 40)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).trim()}…`
}

/** One sentence beside the card it made: the card (node id), the quote and where it is from. */
export interface Origin { node: string; ev: Evidence; source: string; label: string }

/**
 * What a first pass made, each with the sentence it came from, in the order the map reads them: the week's goal and the
 * month's (their columns), then each column's top cards in time order and rank. Only cards citing a line; at most `most`.
 */
export function originsOf(st: ProductState, most = 3): Origin[] {
  const title = new Map(st.sources.map(s => [s.id, s.title]))
  const out: Origin[] = []
  const pid = st.product.id
  for (const hz of ['week', 'month'] as const) {
    const p = st.plans[hz]
    if (p?.evidence[0]) out.push({ node: `h:${pid}:${hz}`, ev: p.evidence[0], source: title.get(p.evidence[0].sourceId) ?? '', label: `${hz === 'week' ? 'This week' : 'This month'}: ${p.goal}` })
  }
  const open = st.items.filter(i => i.status === 'open')
  const top = open.filter(i => !i.parentId || !open.some(e => e.id === i.parentId && e.kind === 'epic'))
  const order = (a: { horizon: Horizon; rank: number }, b: { horizon: Horizon; rank: number }) => horizonOrder(a.horizon, b.horizon) || a.rank - b.rank
  for (const it of [...top].sort(order)) if (it.evidence[0]) out.push({ node: `i:${it.id}`, ev: it.evidence[0], source: title.get(it.evidence[0].sourceId) ?? '', label: it.title })
  return out.slice(0, most)
}

/** How long the sentences stay beside their cards, in ms: long enough to read three, then the map is the map again. */
export const ORIGIN_MS = 14000

/** The first plan in words, counted from the product as the whole pass left it: "2 goals, 1 open item and 1 recorded done". */
export function planWords(st: ProductState): string {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`
  const goals = (st.plans.week ? 1 : 0) + (st.plans.month ? 1 : 0)
  const open = st.items.filter(i => i.status === 'open' && i.kind !== 'epic').length, epics = st.items.filter(i => i.status === 'open' && i.kind === 'epic').length
  const done = st.items.filter(i => i.status === 'done').length
  const parts = [goals && n(goals, 'goal'), epics && n(epics, 'epic'), open && n(open, 'open item'), done && `${done} recorded done`].filter((x): x is string => !!x)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? 'Nothing yet'
}

/**
 * The story of a first plan (Astra 6.3 proposal J; review 2, rank 7 and flaw 4): told once the whole pass has landed,
 * never on its first change, and only on the map it describes. A line over the map's foot says what the conversation
 * became, counted from the product as the pass left it, with Review on map (the pass replayed) and Got it; the sentences
 * it came from stand beside the cards they made for ORIGIN_MS, each a button that opens the meeting at its line. It is
 * the loudest live voice (ui/stage.ts): the pass chip and a live notice give way to it, and history or a route ends it.
 * Each sentence is placed on every frame (place) beside its card where that card is drawn large enough to point at,
 * right of it where there is room, else left, else under it; hidden while it is not.
 */
export class Origins {
  private items: { o: Origin; el: HTMLButtonElement }[] = []
  private head: HTMLElement | null = null
  private pid: ProductId | null = null
  private until = 0

  private stage: HTMLElement
  private open: (pid: ProductId, ev: Evidence, from: HTMLElement) => void

  constructor(stage: HTMLElement, open: (pid: ProductId, ev: Evidence, from: HTMLElement) => void) {
    this.stage = stage; this.open = open
    voice('story', () => this.stop())
  }

  get on() { return this.items.length > 0 }

  /**
   * Tells product `st`'s first plan, as the whole pass left it; `sample` says the plan is the sample's, `review` replays
   * the pass. Refused while a louder voice speaks or history shows (ui/stage.ts).
   */
  start(st: ProductState, sample: boolean, review: (() => void) | null = null) {
    this.stop()
    // A phone's map has room beside its cards for two sentences, not three.
    const origins = originsOf(st, this.stage.clientWidth < 560 ? 2 : 3)
    if (!origins.length || !speak('story')) return
    this.pid = st.product.id
    this.until = performance.now() + ORIGIN_MS
    this.head = h('div', { class: 'origin-head', role: 'status' },
      h('b', null, sample ? 'The sample meeting became a plan' : 'Your first plan is ready'),
      h('span', { class: 'origin-what' }, `${planWords(st)}, each citing the line it came from${sample ? '. Made ahead of time, not a live pass.' : '.'}`),
      h('span', { class: 'origin-acts' },
        review ? h('button', { type: 'button', class: 'act', 'data-act': 'origins-review', onclick: () => { this.stop(); review() } }, 'Review on map') : null,
        h('button', { type: 'button', class: 'quiet', 'data-act': 'origins-done', onclick: () => this.stop() }, 'Got it')))
    this.stage.append(this.head)
    this.items = origins.map(o => {
      const el = h('button', { type: 'button', class: 'origin', 'data-node': o.node, title: `Read it in ${o.source}`, onclick: () => { if (this.pid) this.open(this.pid, o.ev, el) } },
        h('span', { class: 'origin-quote' }, o.ev.quote.replace(/^[\p{L}][\p{L} .'-]{0,30}:\s+/u, '')),
        h('span', { class: 'origin-cite' }, `${o.source} · ${o.ev.from === o.ev.to ? `line ${o.ev.from}` : `lines ${o.ev.from} to ${o.ev.to}`} ›`)) as HTMLButtonElement
      el.hidden = true
      this.stage.append(el)
      return { o, el }
    })
  }

  stop() {
    for (const { el } of this.items) el.remove()
    this.head?.remove()
    if (this.head) quiet('story')
    this.items = []; this.head = null; this.pid = null
  }

  /**
   * Places each sentence beside its card (`rect`: the card's screen rect where it is drawn as itself, else null), clear
   * of the rects in `avoid`; ends them once their time is up or the view has left the product (`here`).
   */
  place(rect: (node: string) => [number, number, number, number] | null, here: ProductId | null, w: number, hgt: number) {
    if (!this.items.length) return
    if (performance.now() > this.until || here !== this.pid) { this.stop(); return }
    const taken: [number, number, number, number][] = this.head ? [[this.head.offsetLeft, this.head.offsetTop, this.head.offsetWidth, this.head.offsetHeight]] : []
    for (const { el, o } of this.items) {
      const r = rect(o.node)
      if (!r || r[2] < 60 || r[0] + r[2] < 0 || r[0] > w || r[1] + r[3] < 0 || r[1] > hgt) { el.hidden = true; continue }
      el.hidden = false
      const bw = el.offsetWidth, bh = el.offsetHeight, gap = 10
      const spots: [number, number, string][] = [
        [r[0] + r[2] + gap, r[1] + 6, 'right'],
        [r[0] - bw - gap, r[1] + 6, 'left'],
        // under or over the whole card, never on it (a narrow map has no room at its sides)
        [r[0] + 12, r[1] + r[3] + gap, 'below'],
        [r[0] + 12, r[1] - bh - gap, 'above'],
      ]
      const free = (x: number, y: number) => x >= 4 && y >= 4 && x + bw <= w - 4 && y + bh <= hgt - 4 && !taken.some(t => x < t[0] + t[2] && x + bw > t[0] && y < t[1] + t[3] && y + bh > t[1])
      const at = spots.find(([x, y]) => free(x, y)) ?? spots.map(([x, y, s]): [number, number, string] => [Math.min(Math.max(4, x), w - bw - 4), Math.min(Math.max(4, y), hgt - bh - 4), s]).find(([x, y]) => free(x, y))
      if (!at) { el.hidden = true; continue }
      el.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px)`
      el.dataset.side = at[2]
      taken.push([at[0], at[1], bw, bh])
    }
  }
}
