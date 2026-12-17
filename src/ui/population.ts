// An aggregate row of the brief opens its population, never an arbitrary representative of it (Astra 6.3 review 3, flaw
// 11; review 4, flaw 8): an aggregate opens a collection, a named commitment opens that commitment. The blocked
// commitments by team, each with what it waits on; the ended plans by horizon, each with its goal; the products the
// groomer changed since the last visit, each opening to every change it counts; the sources not yet groomed, each opening in the
// reader. Every row one click from its own card (or source). On a desktop the band's row opens it in the inspector
// beside the map, the map untouched (populationPanel); in Details (a phone's sheet, 200%) the row opens it in place
// under itself. Read from src/brief.ts, so each list and its sentence agree.
import { blockedGroups, brief, type Aggregate, type Brief, type Fresh } from '../brief.ts'
import type { Change } from '../core/types.ts'
import { cardsTouched, headline } from './changes.ts'
import { changeStory, type ChangeStory } from './history.ts'
import { dayText, horizonName, today } from '../core/horizon.ts'
import { isSample } from '../sample.ts'
import { horizonNodeId, horizonTone, itemId, productNodeId } from '../model.ts'
import { markOf, symbolEl } from '../symbols.ts'
import { h, when, type Ctx } from './dom.ts'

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

/**
 * The products whose groomer changes Recent changes lists (Astra 6.3 review 5, flaw 7 and barrier 4: the aggregate
 * stopped at product summaries). Kept across redraws and on every surface that shows the list, and in history (ui/inquiry.ts).
 */
const opened = new Set<string>()
export const changesOpen = (): string[] => [...opened]
/** Lists the changes of products `ids` and no others; false where those were listed already. */
export function setChangesOpen(ids: readonly string[]): boolean {
  if (ids.length === opened.size && ids.every(i => opened.has(i))) return false
  opened.clear()
  for (const i of ids) opened.add(i)
  return true
}

/** The card change `c` of product `pid` is about: the first item it touched, else its column or the product. */
export function changeTarget(pid: string, c: Change): string {
  const cards = cardsTouched(pid, [c])
  return cards.find(n => n.startsWith('i:')) ?? cards[0] ?? productNodeId(pid)
}

/** "13 Dec, 18:20 – 14 Dec, 09:10": from a group's first change to its last; the time alone at the end of one day. */
export function spanText(from: string, to: string): string {
  const a = when(from), b = when(to)
  if (a === b) return a
  return a.split(', ')[0] === b.split(', ')[0] ? `${a}–${b.split(', ')[1]}` : `${a} – ${b}`
}

/**
 * The changes opened to their story in Recent changes, by "<product>/<seq>": kept across redraws, so Back from the card
 * finds the change still open where it was read.
 */
const told = new Set<string>()

/**
 * A change's story under its row (ui/history.ts; Astra 6.3 review 6, flaw 6): what it did, who reversed it and when, what
 * stands now, and the way to the card as it is now (`open`, an investigation step).
 */
function storyOf(s: ChangeStory, node: string, open: () => void): HTMLElement {
  return h('div', { class: 'population-story', 'data-act': 'change-story' },
    // Lines, not list items: a reading anchor counts a surface's list items (ui/anchor.ts), and these come and go.
    ...s.did.map(l => h('p', { class: 'story-did' }, l)),
    s.reversed ? h('p', { class: 'story-reversed' }, `Reversed by ${s.reversed.actor === 'groomer' ? 'the groomer' : 'you'}, ${when(s.reversed.at)}`) : null,
    s.now ? h('p', { class: 'story-now' }, h('span', { class: 'story-label' }, 'Now'), ` ${s.now.title} · ${s.now.where}`) : null,
    h('button', { type: 'button', class: 'quiet small', 'data-act': 'change-open-current', onclick: open }, node.startsWith('i:') ? 'Open current item' : 'Open it'))
}

/**
 * A product's group of Recent changes: its team, how many changes and when, opening to every one of them, newest first.
 * A change opens in place to its story (what it did, whether it was reversed, what stands now), and from there to the card
 * it changed as it is now (an investigation step: Back returns to this group, the change open, at the same place).
 */
function changesGroup(ctx: Ctx, f: Fresh, go: (node: string) => void): HTMLElement {
  const st = ctx.backlog.states.get(f.productId), cs = f.changes, bl = ctx.backlog
  const oneDay = when(cs[0].at).split(', ')[0] === when(cs.at(-1)!.at).split(', ')[0]
  const nameOf = (node: string) => { const i = bl.tree.byId.get(node); return i != null ? bl.data[i].title : f.product }
  const items = () => h('ul', { class: 'risk-items population-changes' }, ...[...cs].reverse().map(c => {
    const node = changeTarget(f.productId, c), key = `${f.productId}/${c.seq}`, story = st ? changeStory(c, st) : null
    const li = h('li', null)
    const draw = () => { btn.setAttribute('aria-expanded', String(told.has(key))); li.replaceChildren(btn, ...(told.has(key) && story ? [storyOf(story, node, () => go(node))] : [])) }
    const btn = h('button', { type: 'button', class: `risk-item population-change${story?.reversed ? ' reversed' : ''}`, 'data-node': node, 'data-change': key, 'data-at': c.at, onclick: () => { if (told.has(key)) told.delete(key); else told.add(key); draw() } },
      // The time alone where the group's range says its one day, else the day over the time: as narrow as a horizon's name.
      h('span', { class: 'risk-hz' }, ...(oneDay ? [when(c.at).split(', ')[1]] : when(c.at).split(', ').flatMap((w, k) => (k ? [h('br'), w] : [w])))),
      h('span', { class: 'risk-title' }, st ? headline(c, st) : c.reason, story?.reversed ? h('span', { class: 'population-reversed' }, 'Reversed') : null),
      h('span', { class: 'risk-waits' }, nameOf(node)))
    draw()
    return li
  }))
  const open = () => opened.has(f.productId)
  const head = h('button', { type: 'button', class: 'risk-item population-item population-group-head', 'data-node': productNodeId(f.productId), 'aria-expanded': String(open()), onclick: () => {
    if (open()) opened.delete(f.productId); else opened.add(f.productId)
    head.setAttribute('aria-expanded', String(open()))
    section.querySelector('.population-changes')?.remove()
    if (open()) section.append(items())
  } },
  h('span', { class: 'risk-hz' }, plural(cs.length, 'change')),
  h('span', { class: 'risk-title' }, team(ctx, f.productId, f.product)),
  h('span', { class: 'risk-waits' }, spanText(cs[0].at, cs.at(-1)!.at)))
  const section = h('section', { class: 'risk-group population-group', 'data-product': f.productId, 'data-n': String(cs.length) }, head, ...(open() ? [items()] : []))
  return section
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
    return list(`${plural(ended.length, 'plan')} whose window has ended: each needs a new one`,
      ...(['week', 'month'] as const).filter(hz => ended.some(e => e.horizon === hz)).map(hz => h('section', { class: 'risk-group', 'data-horizon': hz },
        h('h4', { class: 'risk-group-head' }, h('span', { class: `tone-${horizonTone(hz)}` }, `${horizonName(hz)} plans`), h('span', { class: 'risk-group-n' }, `${ended.filter(e => e.horizon === hz).length} ended`)),
        h('ul', { class: 'risk-items' }, ...ended.filter(e => e.horizon === hz).map(e => row(horizonNodeId(e.productId, e.horizon), `Ended ${dayText(e.to)}`, team(ctx, e.productId, e.product), `Goal: ${e.goal}`, () => go(horizonNodeId(e.productId, e.horizon))))))))
  }
  if (kind === 'changes') {
    const fresh = b.populations.changes
    return list(`${plural(fresh.reduce((n, f) => n + f.changes.length, 0), 'change')} by the groomer since your last visit (${when(b.since!)}), in ${plural(fresh.length, 'product')}`,
      ...fresh.map(f => changesGroup(ctx, f, go)))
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
