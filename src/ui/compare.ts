// Compare (Astra 6.3 proposal B): a product's roadmap with a second one pinned beneath it under the same calendar, over
// the map (src/compare.ts says what it holds). The map stays where it was under it: Exit, Escape or a card gone to
// return to the map, in the same place.
import type { ProductId, ProductState } from '../core/types.ts'
import type { Deps } from '../core/deps.ts'
import { horizonName, quarterMonths, isQuarter, today } from '../core/horizon.ts'
import { compare, compareYears, type CompareCard } from '../compare.ts'
import { horizonTone } from '../model.ts'
import { h } from './dom.ts'

export interface CompareDeps {
  states(): Map<ProductId, ProductState>
  /** Who waits on whom across every product (Backlog.deps): a card is blocked by another team's open work too. */
  graph(): Deps
  /** The products that can be compared, in the portfolio's reading order. */
  products(): { id: ProductId; name: string }[]
  /** Goes to card `node` on the map (after the comparison is put away). */
  go(node: string): void
}

/** Column widths in CSS px by kind: the Now group widest, a gap narrow. */
const WIDTH = { now: 230, quarter: 200, gap: 96, later: 200, done: 0 } as const

export class CompareView {
  private dlg: HTMLDialogElement | null = null
  private opener: HTMLElement | null = null
  private a: ProductId | null = null
  private b: ProductId | null = null
  private stage: HTMLElement
  private deps: CompareDeps

  constructor(stage: HTMLElement, deps: CompareDeps) { this.stage = stage; this.deps = deps }

  get open() { return !!this.dlg }

  /** Compares product `a` with `b` (else the product after `a` in reading order). */
  show(a: ProductId, b?: ProductId) {
    const list = this.deps.products().filter(p => p.id !== a)
    if (!list.length) return
    this.a = a
    this.b = b && list.some(p => p.id === b) ? b : (list.find(p => this.deps.products().findIndex(q => q.id === p.id) > this.deps.products().findIndex(q => q.id === a)) ?? list[0]).id
    if (!this.dlg) {
      this.opener = document.activeElement as HTMLElement | null
      this.dlg = h('dialog', { id: 'compare', 'aria-label': 'Compare two roadmaps' }) as HTMLDialogElement
      this.dlg.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close() } })
      this.dlg.addEventListener('cancel', e => { e.preventDefault(); this.close() })
      this.stage.append(this.dlg)
      this.dlg.show()
    }
    this.render()
    this.dlg.querySelector<HTMLElement>('[data-act="compare-exit"]')?.focus()
  }

  /** Puts the comparison away; the map is as it was. */
  close() {
    if (!this.dlg) return
    this.dlg.close(); this.dlg.remove(); this.dlg = null
    if (this.opener?.isConnected) this.opener.focus()
    this.opener = null
  }

  /** A live change: the comparison reads the states again. */
  refresh() { if (this.dlg) this.render() }

  private render() {
    const states = this.deps.states(), sa = this.a && states.get(this.a), sb = this.b && states.get(this.b)
    if (!this.dlg || !sa || !sb) { this.close(); return }
    const c = compare(sa, sb, today(), this.deps.graph()), years = compareYears(c.slots)
    const cols = c.slots.map(s => `${WIDTH[s.kind]}px`).join(' ')
    const pick = h('select', { 'aria-label': 'Compare with', 'data-act': 'compare-with', onchange: (e: Event) => this.show(this.a!, (e.target as HTMLSelectElement).value) },
      ...this.deps.products().filter(p => p.id !== this.a).map(p => h('option', { value: p.id, selected: p.id === this.b }, p.name)))
    const firstQ = c.slots.findIndex(s => s.kind === 'quarter' || s.kind === 'gap')
    const yearRow = years.length ? [h('div', { class: 'cmp-corner' }), ...(firstQ > 0 ? [h('div', { class: 'cmp-now', style: `grid-column: span ${firstQ}` }, 'Now')] : []),
      ...years.map(y => h('div', { class: 'cmp-year', style: `grid-column: span ${y.span}` }, y.year)),
      ...(c.slots.length - firstQ - years.reduce((n, y) => n + y.span, 0) > 0 ? [h('div', { class: 'cmp-year quiet', style: `grid-column: span ${c.slots.length - firstQ - years.reduce((n, y) => n + y.span, 0)}` })] : [])] : []
    const head = [h('div', { class: 'cmp-corner' }), ...c.slots.map(s => {
      const hz = s.horizon as Exclude<typeof s.horizon, 'done'>
      return h('div', { class: `cmp-col c-${horizonTone(hz)} k-${s.kind}`, title: isQuarter(String(hz)) ? quarterMonths(hz as never) : '' }, s.kind === 'quarter' || s.kind === 'gap' ? horizonName(hz).slice(0, 2) : horizonName(hz))
    })]
    const card = (k: CompareCard) => h('button', { type: 'button', class: `cmp-card ${k.kind}${k.blocked ? ' blocked' : ''}`, 'data-node': k.node, onclick: () => { this.close(); this.deps.go(k.node) } },
      h('span', { class: 'cmp-name' }, k.title), k.kind === 'epic' ? h('span', { class: 'cmp-meta' }, k.here ? `${k.here} ${k.here === 1 ? 'item' : 'items'} here` : 'Epic, no open items here') : k.blocked ? h('span', { class: 'cmp-meta warn' }, 'blocked') : null)
    const rows = c.rows.flatMap((r, n) => [
      h('div', { class: 'cmp-product', 'data-row': n ? 'pinned' : 'first' }, h('b', null, r.name), h('span', null, n ? 'pinned beneath' : 'this product')),
      ...c.slots.map(s => {
        const hz = s.horizon as Exclude<typeof s.horizon, 'done'>, cards = r.cells.get(hz) ?? [], goal = hz === 'week' || hz === 'month' ? r.goals[hz] : undefined
        return h('div', { class: `cmp-cell k-${s.kind} c-${horizonTone(hz)}`, 'data-row': n ? 'pinned' : 'first' },
          goal ? h('p', { class: 'cmp-goal' }, goal) : null,
          ...cards.map(card),
          !cards.length && !goal ? h('p', { class: 'cmp-none' }, s.kind === 'gap' || s.kind === 'quarter' ? 'Nothing planned' : 'Nothing here') : null)
      }),
    ])
    this.dlg.replaceChildren(
      h('header', { class: 'cmp-head' },
        h('h2', null, 'Compare'),
        h('p', { class: 'cmp-pair' }, h('b', null, sa.product.name), h('span', { class: 'muted' }, ' with '), pick, h('span', { class: 'muted' }, ', quarter by quarter')),
        h('button', { type: 'button', class: 'quiet', 'data-act': 'compare-exit', onclick: () => this.close() }, 'Exit compare')),
      h('div', { class: 'cmp-scroll' }, h('div', { class: 'cmp-grid', style: `grid-template-columns: var(--cmp-label) ${cols}` }, ...yearRow, ...head, ...rows)))
  }
}
