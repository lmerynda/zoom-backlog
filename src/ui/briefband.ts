// The portfolio's first screen on a desktop (Astra 6.3 review 2, proposal A, rank 6): the weekly brief is the head of the
// map, not a sidebar. One arresting sentence and its invitation on the left, what else needs attention on the right, the
// products in their slots under it at the whole width: the kicker says what the move is ranked by, the basis what the
// ranking cannot know (plans that ended). What it says is src/brief.ts's, unchanged: this is its layout.
// A 200% window has it too, as one statement and its invitation over the map (Astra 6.3 review 4, flaw 9 and acceptance
// test 7: the opening map showed the recommendation's consequence marks with the recommendation itself only in Details);
// its other rows stay in Details, where a short window's height goes further. A phone keeps the brief in Plan.
import { brief, MOVE_KICKER } from '../brief.ts'
import { today } from '../core/horizon.ts'
import { isSample } from '../sample.ts'
import { goToRow, KIND_WORD, visitSince } from './brief.ts'
import { populationShown } from './population.ts'
import { DESK } from './desk.ts'
import { ZOOMED } from './layout.ts'
import { h, type Ctx } from './dom.ts'

export class BriefBand {
  readonly el = h('section', { id: 'brief-band', 'aria-label': 'Weekly brief', hidden: true })
  private shownKey = ''
  /** The item the brief recommends finishing, and its title, while it recommends one (ui/overview.ts names its team). */
  lead: { target: string; title: string } | null = null
  private ctx: Ctx
  constructor(stage: HTMLElement, ctx: Ctx) {
    this.ctx = ctx
    stage.append(this.el)
  }

  /** Whether the band belongs on this screen: a desktop or a 200% window with products of yours. */
  applies(): boolean {
    return (matchMedia(DESK).matches || matchMedia(ZOOMED).matches) && this.ctx.backlog.products.some(p => !isSample(p.id))
  }

  /**
   * The band's height on the stage (CSS px) while it applies, shown or not, so the portfolio's fit leaves its room before
   * the band has come back (a flight home from a product); 0 where it does not apply.
   */
  room(): number {
    this.fill()
    return this.applies() ? this.el.offsetHeight : 0
  }

  /** Draws the band from the backlog now, and shows it while `here` (the portfolio is the place). */
  update(here: boolean) {
    this.fill()
    this.el.classList.toggle('away', !here)
    this.el.inert = !here
    // What sits at the stage's top (the lesson tip) sits under the band while it shows, not beneath it.
    this.el.parentElement?.style.setProperty('--band-h', here && !this.el.hidden ? `${this.el.offsetHeight}px` : '0px')
  }

  /** Writes what the brief says now into the band, and takes it off the page where it does not apply. */
  private fill() {
    const bl = this.ctx.backlog
    const date = today(), mine = bl.products.filter(p => !isSample(p.id))
    const b = brief(mine, bl.states, bl.deps, date, visitSince())
    const compact = matchMedia(ZOOMED).matches
    this.lead = b.follow ? { target: b.follow.target, title: b.follow.title } : null
    const key = JSON.stringify([b, date, populationShown(), compact])
    this.el.classList.toggle('compact', compact)
    if (key !== this.shownKey) {
      this.shownKey = key
      const go = (target: string) => goToRow(this.ctx, target)
      const day = new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
      this.el.replaceChildren(
        h('div', { class: 'bb-lead' },
          h('p', { class: 'bb-day' }, b.follow ? `${day} · ${MOVE_KICKER}` : day),
          h('p', { class: `bb-head${b.calm ? ' calm' : ''}` }, b.headline),
          b.basis && h('p', { class: 'bb-basis', 'data-act': 'brief-basis' }, compact ? b.basisShort : b.basis),
          b.follow && h('button', { type: 'button', class: 'bb-follow', 'data-act': 'follow-dependency', 'data-node': b.follow.target, title: `Follow the route to "${b.follow.title}"`, onclick: () => this.ctx.follow(b.follow!.target, b.follow!.across) }, 'Follow the dependency')),
        b.rows.length && !compact ? h('ol', { class: 'bb-rows', 'aria-label': b.calm ? 'For when you have a minute' : 'Also needs attention' }, ...b.rows.map(r => {
          const words = [h('span', { class: 'bb-kind' }, KIND_WORD[r.kind]), h('span', { class: 'bb-text' }, r.text)]
          if (r.target != null) { const to = r.target; return h('li', null, h('button', { type: 'button', class: `bb-row k-${r.kind}`, 'data-node': to, 'data-kind': r.kind, onclick: () => go(to) }, ...words)) }
          // An aggregate opens its population in the inspector beside the map (ui/population.ts), never one of what it counts.
          const kind = r.kind, open = populationShown() === kind
          return h('li', null, h('button', { type: 'button', class: `bb-row k-${kind}`, 'data-kind': kind, 'data-act': 'population-open', 'aria-expanded': String(open), onclick: () => this.ctx.population(open ? null : kind) }, ...words))
        })) : '')
    }
    this.el.hidden = !this.applies()
  }
}
