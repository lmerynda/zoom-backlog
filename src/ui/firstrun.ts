// First run (Astra 6.3 proposal J, rank 13): a product with nothing planned yet opens on "Start with a conversation",
// a panel over its empty map where a meeting's words go in, then on the material's real state while it waits for a groom
// pass. Once the first pass lands, the story of what its words became takes the map (ui/story.ts).
import type { ProductId, ProductState, SourceKind, SourceMeta } from '../core/types.ts'
import { today } from '../core/horizon.ts'
import type { NewSource } from '../api.ts'
import { isSample } from '../sample.ts'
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

