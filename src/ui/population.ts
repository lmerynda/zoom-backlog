// The brief's risk row is an aggregate ("Eleven This week items are blocked, in six products, and 17 This month items"):
// it opens its population, never an arbitrary first item of it (Astra 6.3 review 3, flaw 11). Every blocked commitment
// its figures count, by team, where most is blocked This week first; each with its horizon and what it waits on, and
// each one click from its card. On a desktop the band's row opens it in the inspector beside the map, the map untouched
// (populationPanel); in Details (a phone's sheet, 200%) the row opens it in place under itself. Read from src/brief.ts
// blockedGroups, so the list and the sentence agree.
import { blockedGroups, brief, type Risk } from '../brief.ts'
import { horizonName, today } from '../core/horizon.ts'
import { isSample } from '../sample.ts'
import { horizonTone, itemId } from '../model.ts'
import { markOf, symbolEl } from '../symbols.ts'
import { h, type Ctx } from './dom.ts'

const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The population of risk `r`: groups by team, each row going to its card through `go`. */
export function riskList(ctx: Ctx, r: Risk, go: (node: string) => void): HTMLElement {
  const groups = blockedGroups(r, ctx.backlog.deps)
  const team = (pid: string, name: string) => {
    const m = markOf(Math.max(0, ctx.backlog.products.findIndex(p => p.id === pid)))
    return h('span', { class: 'risk-team' }, symbolEl(m.symbol, m.accent), h('span', { class: 'risk-team-name' }, name))
  }
  return h('div', { class: 'risk-list', 'data-act': 'risk-list', role: 'region', 'aria-label': 'Blocked commitments' },
    h('p', { class: 'risk-list-head' }, `${plural(r.week.length, 'This week item')} and ${plural(r.month.length, 'This month item')} wait on open work, in ${plural(groups.length, 'product')}`),
    ...groups.map(g => h('section', { class: 'risk-group', 'data-product': g.productId },
      h('h4', { class: 'risk-group-head' }, team(g.productId, g.product),
        h('span', { class: 'risk-group-n' }, [g.week ? `${g.week} this week` : '', g.month ? `${g.month} this month` : ''].filter(Boolean).join(' · '))),
      h('ul', { class: 'risk-items' }, ...g.items.map(b => h('li', null,
        h('button', { type: 'button', class: 'risk-item', 'data-node': itemId(b.ref.id), onclick: () => go(itemId(b.ref.id)) },
          h('span', { class: `risk-hz tone-${horizonTone(b.ref.horizon)}` }, horizonName(b.ref.horizon)),
          h('span', { class: 'risk-title' }, b.ref.title),
          h('span', { class: 'risk-waits' }, `Waits on ${names(b.waitsOn.map(w => (w.productId === g.productId ? w.title : `${w.title} (${w.product})`)))}`))))))))
}

/** Whether a desktop's inspector reads the risk's population at the portfolio (the band's row opened it). */
let shown = false
export const populationShown = () => shown
export function setPopulation(on: boolean) { shown = on }

/** A desktop's inspector at the portfolio, reading the risk's population: its heading, the list, and the way back. */
export function populationPanel(ctx: Ctx, go: (node: string) => void): HTMLElement[] {
  const bl = ctx.backlog
  const b = brief(bl.products.filter(p => !isSample(p.id)), bl.states, bl.deps, today(), null)
  return [
    h('div', { class: 'label', 'data-act': 'risk-title' }, 'Blocked commitments'),
    riskList(ctx, b.risk, go),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'quiet', 'data-act': 'risk-close', onclick: () => ctx.population(false) }, 'Back to the products')),
  ]
}
