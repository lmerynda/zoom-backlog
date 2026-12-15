// A portfolio read by width (200%: the cards at the size their names read at, top first) never pretends to show it all
// (Astra 6.3 review 5, flaw 6, proposal I and barrier 5): Fit there is two deliberately different acts, Overview (every
// team whole) and Read teams (back to reading size); and while teams lie below the map's foot, a marker at that edge
// names them, the brief's recommended team first and lit, one tap from being framed.
import { markOf, symbolEl } from '../symbols.ts'
import { h } from './dom.ts'

/** What Fit says on a portfolio read by width: Overview, or Read teams on the overview. */
export function fitWords(onOverview: boolean): { words: string; say: string } {
  return onOverview
    ? { words: 'Read teams', say: 'Read teams: the teams at reading size, top first' }
    : { words: 'Overview', say: 'Overview: every team in view' }
}

/** A team below the map's foot: its card's id, its name as the map draws it, its mark's number, and the item the brief recommends finishing in it (null: none). */
export interface Below { id: string; name: string; mark: number; lead: string | null }

/** The teams below the map's foot, the brief's first (it is the one to frame), else in slot order. */
export function belowOrder(teams: readonly Below[]): Below[] {
  return [...teams].sort((a, b) => Number(!!b.lead) - Number(!!a.lead) || a.mark - b.mark)
}

/** The marker's words: "Warehouse Ops (Design slotting) and 4 more below", "5 more teams below", "Departures below". */
export function belowWords(teams: readonly Below[]): string {
  const [first, ...rest] = belowOrder(teams)
  if (!first) return ''
  const more = rest.length ? ` and ${rest.length} more` : ''
  if (first.lead) return `${first.name} (${first.lead})${more} below`
  return teams.length === 1 ? `${first.name} below` : `${teams.length} more teams below`
}

/** The marker at the map's foot. `go` frames a team's row. */
export class MoreBelow {
  readonly el = h('button', { id: 'more-below', type: 'button', class: 'float', 'data-act': 'more-below', hidden: true })
  private key = ''
  private first: string | null = null
  constructor(stage: HTMLElement, go: (id: string) => void) {
    stage.append(this.el)
    this.el.addEventListener('click', () => { if (this.first) go(this.first) })
  }

  /** Shows the teams below the map's foot (none: hides it; null: as it is). */
  show(teams: readonly Below[] | null) {
    if (!teams) return
    const key = JSON.stringify(teams)
    if (key === this.key) return
    this.key = key
    this.el.hidden = !teams.length
    if (!teams.length) { this.first = null; return }
    const order = belowOrder(teams), first = order[0]
    this.first = first.id
    const marks = order.slice(0, 5).map(t => { const m = markOf(t.mark); return h('span', { class: `mb-mark${t.lead ? ' lead' : ''}` }, symbolEl(m.symbol, m.accent)) })
    const words = belowWords(teams)
    this.el.setAttribute('aria-label', `${words}: show ${first.name}`)
    this.el.title = `Show ${first.name}`
    this.el.classList.toggle('lead', !!first.lead)
    this.el.replaceChildren(h('span', { class: 'mb-arrow', 'aria-hidden': 'true' }, '↓'), h('span', { class: 'mb-marks', 'aria-hidden': 'true' }, ...marks), h('span', { class: 'mb-words' }, words))
  }
}
