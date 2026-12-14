// An aggregate row of the brief opens its population, never an arbitrary representative of it (Astra 6.3 review 3, flaw
// 11; review 4, flaw 8): an aggregate opens a collection, a named commitment opens that commitment. The blocked
// commitments by team, each with what it waits on; the ended plans by horizon, each with its goal; the products the
// groomer changed since the last visit, each with its latest change; the sources not yet groomed, each opening in the
// reader. Every row one click from its own card (or source). On a desktop the band's row opens it in the inspector
// beside the map, the map untouched (populationPanel); in Details (a phone's sheet, 200%) the row opens it in place
// under itself. Read from src/brief.ts, so each list and its sentence agree.
import { blockedGroups, brief, type Aggregate, type Brief } from '../brief.ts'
import { dayText, horizonName, today } from '../core/horizon.ts'
import { isSample } from '../sample.ts'
import { horizonNodeId, horizonTone, itemId, productNodeId } from '../model.ts'
import { markOf, symbolEl } from '../symbols.ts'
import { dayMonth } from '../trail.ts'
import { h, type Ctx } from './dom.ts'

const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Each population's name: its heading, and Back's while it is the way back ("Back to Ended plans"). */
export const POPULATION_TITLE: Record<Aggregate, string> = { risk: 'Blocked commitments', ended: 'Ended plans', changes: 'Recent changes', material: 'Ungroomed material' }

/** The brief as the portfolio says it now: your products only (the sample is never one of them). */
export const briefNow = (ctx: Ctx, since: string | null): Brief => {
  const bl = ctx.backlog
  return brief(bl.products.filter(p => !isSample(p.id)), bl.states, bl.deps, today(), since)
}

/** A product's symbol and name, as the portfolio draws it. */
function team(ctx: Ctx, pid: string, name: string) {
  const m = markOf(Math.max(0, ctx.backlog.products.findIndex(p => p.id === pid)))
  return h('span', { class: 'risk-team' }, symbolEl(m.symbol, m.accent), h('span', { class: 'risk-team-name' }, name))
}

/** One listed thing: a lead word (its horizon, date or count), its name and a line under it; `open` acts on it. */
function row(node: string, lead: HTMLElement | string, title: HTMLElement | string, under: string, open: () => void) {
  return h('li', null, h('button', { type: 'button', class: 'risk-item population-item', 'data-node': node, onclick: open },
    typeof lead === 'string' ? h('span', { class: 'risk-hz' }, lead) : lead,
    h('span', { class: 'risk-title' }, title),
    h('span', { class: 'risk-waits' }, under)))
}

/** The population of aggregate `kind` of brief `b`: every thing its row counts, each going to its card through `go`. */
export function populationList(ctx: Ctx, b: Brief, kind: Aggregate, go: (node: string) => void): HTMLElement {
  const list = (head: string, ...body: HTMLElement[]) => h('div', { class: `risk-list population-list`, 'data-kind': kind, 'data-act': `${kind}-list`, role: 'region', 'aria-label': POPULATION_TITLE[kind] },
    h('p', { class: 'risk-list-head' }, head), ...body)
  if (kind === 'risk') {
    const r = b.risk, groups = blockedGroups(r, ctx.backlog.deps)
    return list(`${plural(r.week.length, 'This week item')} and ${plural(r.month.length, 'This month item')} wait on open work, in ${plural(groups.length, 'product')}`,
      ...groups.map(g => h('section', { class: 'risk-group', 'data-product': g.productId },
        h('h4', { class: 'risk-group-head' }, team(ctx, g.productId, g.product),
          h('span', { class: 'risk-group-n' }, [g.week ? `${g.week} this week` : '', g.month ? `${g.month} this month` : ''].filter(Boolean).join(' · '))),
        h('ul', { class: 'risk-items' }, ...g.items.map(x => row(itemId(x.ref.id), h('span', { class: `risk-hz tone-${horizonTone(x.ref.horizon)}` }, horizonName(x.ref.horizon)), x.ref.title,
          `Waits on ${names(x.waitsOn.map(w => (w.productId === g.productId ? w.title : `${w.title} (${w.product})`)))}`, () => go(itemId(x.ref.id))))))))
  }
  if (kind === 'ended') {
    const ended = b.populations.ended
    return list(`${plural(ended.length, 'plan')} whose window has ended: set the next from each`,
      ...(['week', 'month'] as const).filter(hz => ended.some(e => e.horizon === hz)).map(hz => h('section', { class: 'risk-group', 'data-horizon': hz },
        h('h4', { class: 'risk-group-head' }, h('span', { class: `tone-${horizonTone(hz)}` }, `${horizonName(hz)} plans`), h('span', { class: 'risk-group-n' }, `${ended.filter(e => e.horizon === hz).length} ended`)),
        h('ul', { class: 'risk-items' }, ...ended.filter(e => e.horizon === hz).map(e => row(horizonNodeId(e.productId, e.horizon), `Ended ${dayText(e.to)}`, team(ctx, e.productId, e.product), `Goal: ${e.goal}`, () => go(horizonNodeId(e.productId, e.horizon))))))))
  }
  if (kind === 'changes') {
    const fresh = b.populations.changes
    return list(`${plural(fresh.reduce((n, f) => n + f.n, 0), 'change')} by the groomer since your last visit, in ${plural(fresh.length, 'product')}`,
      h('ul', { class: 'risk-items' }, ...fresh.map(f => row(productNodeId(f.productId), plural(f.n, 'change'), team(ctx, f.productId, f.product), `Latest ${dayMonth(f.at)}: ${f.reason}`, () => go(productNodeId(f.productId))))))
  }
  const unread = b.populations.material
  return list(`${plural(unread.length, 'source')} not yet groomed, in ${plural(new Set(unread.map(u => u.productId)).size, 'product')}: each opens in the reader`,
    h('ul', { class: 'risk-items' }, ...unread.map(u => row(productNodeId(u.productId), dayText(u.occurredOn), u.title, `${u.product} · ${u.kind}, not groomed`, () => ctx.openSource(u.productId, u.sourceId)))))
}

/** Which population a desktop's inspector reads at the portfolio (the band's row opened it), null for none. */
let shown: Aggregate | null = null
export const populationShown = () => shown
export function setPopulation(kind: Aggregate | null) { shown = kind }

/** A desktop's inspector at the portfolio, reading a population: its heading, the list, and the way back. */
export function populationPanel(ctx: Ctx, kind: Aggregate, since: string | null, go: (node: string) => void): HTMLElement[] {
  return [
    h('div', { class: 'label', 'data-act': 'population-title' }, POPULATION_TITLE[kind]),
    populationList(ctx, briefNow(ctx, since), kind, go),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'quiet', 'data-act': 'population-close', onclick: () => ctx.population(null) }, 'Back to the products')),
  ]
}
