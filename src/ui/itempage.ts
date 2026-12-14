// The item's page (Astra 6.3 review 4, proposal E, flaw 11 and acceptance test 5): the deepest level as the most
// comfortable place to read. W, or Read as a page in Details' "Why this exists", lays one composed page over the map
// and the inspector together, in the first-plan story's design: where the item sits, its name and standing, what done
// looks like, then how it entered the plan as one line of time (ui/trail.ts decisionTrail), every human quotation once;
// a column beside it holds what it needs and what it releases, and the ways to act. Nothing else on screen repeats it:
// the map card and Details lie under it. Escape, Close, Show on map, another card or a scene put it away, focus back
// where it was. A live change draws it again in place, its scroll kept.
import type { Item, ProductState } from '../core/types.ts'
import { horizonName } from '../core/horizon.ts'
import { horizonTone } from '../model.ts'
import { hasRoute, refTo } from '../core/deps.ts'
import { opensLine } from './opens.ts'
import { decisionTrail } from './trail.ts'
import { itemLink } from './details.ts'
import { h, type Ctx } from './dom.ts'

const STATUS_WORD = { done: 'Done', dropped: 'Dropped' } as const

export class ItemPage {
  readonly el: HTMLElement
  /** The item card the page reads (its home node), or null while it is put away. */
  private node: string | null = null
  private back: HTMLElement | null = null
  private ctx: Ctx
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !this.node) return
    // The reader opened from a quote holds Escape: it closes first, back to the page.
    if (!document.getElementById('reader')?.hidden) return
    e.preventDefault(); e.stopPropagation(); this.close()
  }

  constructor(ctx: Ctx, under: HTMLElement) {
    this.ctx = ctx
    this.el = h('section', { id: 'item-page', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'item-page-title', hidden: true })
    under.append(this.el)
  }

  /** The item card the page reads, or null. */
  get on(): string | null { return this.node }

  /** Opens the page of item card `node` (a copy of an epic reads as its home); false when it names no item. */
  open(node: string): boolean {
    const found = this.find(node)
    if (!found) return false
    if (!this.node) this.back = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    this.node = node
    this.render(found.st, found.it)
    this.el.hidden = false
    this.el.scrollTop = 0
    document.body.classList.add('item-page-on')
    addEventListener('keydown', this.onKey, true)
    this.el.querySelector<HTMLElement>('#item-page-title')?.focus({ preventScroll: true })
    return true
  }

  /** Puts the page away; focus goes back where it was (`refocus`). */
  close(refocus = true) {
    if (!this.node) return
    this.node = null
    this.el.hidden = true
    this.el.replaceChildren()
    document.body.classList.remove('item-page-on')
    removeEventListener('keydown', this.onKey, true)
    if (refocus && this.back?.isConnected) this.back.focus({ preventScroll: true })
    this.back = null
  }

  /** Called as the selection changes: the page goes once the card it reads is no longer the one selected. */
  keep(selected: string | null) { if (this.node && selected !== this.node) this.close(false) }

  /** A live change: the page is drawn again as the item now stands, where it was scrolled; gone with the item. */
  refresh() {
    if (!this.node) return
    const found = this.find(this.node)
    if (!found) { this.close(false); return }
    const top = this.el.scrollTop
    this.render(found.st, found.it)
    this.el.scrollTop = top
  }

  private find(node: string): { st: ProductState; it: Item } | null {
    const bl = this.ctx.backlog, i = bl.tree.byId.get(node), d = i != null ? bl.data[i] : null
    const st = d?.productId ? bl.states.get(d.productId) : undefined
    const it = st && d?.itemId ? st.items.find(x => x.id === d.itemId) : undefined
    return st && it ? { st, it } : null
  }

  /** Leaves the page for the map, then does `then` there (a card's link, Follow blockers, What opens up?). */
  private away(then: () => void) { return () => { this.close(false); then() } }

  private render(st: ProductState, it: Item) {
    const ctx = this.ctx, pid = st.product.id, deps = ctx.backlog.deps
    const self = deps.find(pid, it.id), standing = deps.standing(pid, it.id)
    const epic = it.parentId ? st.items.find(x => x.id === it.parentId) : null
    const waiting = it.status === 'open' && standing.named.length > 0
    const where = it.status === 'open' ? horizonName(it.horizon) : STATUS_WORD[it.status]
    const node = this.node!
    // A relation row: the far card by name (another team's says whose), one tap away on the map.
    const rows = (label: string, act: string, list: typeof standing.named) => list.length ? h('div', { class: act === 'item-page-needs' ? 'ip-rel blockers' : 'ip-rel', 'data-act': act },
      h('h4', { class: 'ip-rel-head' }, label),
      h('ul', { class: 'plain' }, ...list.map(b => h('li', null, away(itemLink(ctx, st, refTo(pid, { productId: b.st.product.id, id: b.it.id }))))))) : null
    const away = (b: HTMLElement) => { const go = b.onclick; if (go) b.onclick = e => { this.close(false); go.call(b, e) }; return b }
    this.el.replaceChildren(h('div', { class: 'ip-page' },
      h('header', { class: 'ip-head' },
        h('p', { class: 'ip-eyebrow' }, [st.product.name, epic?.title, where].filter(Boolean).join(' / ')),
        h('div', { class: 'ip-titlerow' },
          h('h2', { id: 'item-page-title', class: 'ip-title', tabindex: -1 }, it.title),
          h('span', { class: `ip-state tone-${it.status === 'open' ? horizonTone(it.horizon) : 'done'}${waiting ? ' blocked' : ''}`, 'data-act': 'item-page-state' },
            waiting ? `Waiting on ${standing.named.length}` : it.status === 'open' ? where : STATUS_WORD[it.status])),
        h('button', { type: 'button', class: 'ip-close', 'data-act': 'item-page-close', 'aria-label': 'Close: back to the map', title: 'Back to the map (Esc)', onclick: () => this.close() }, '✕')),
      // The lede, the column beside it and the trail: on a desktop the column stands right of both; narrower, it
      // comes between them, what it needs and releases read before how it came to be.
      h('div', { class: 'ip-body' },
        h('p', { class: 'ip-lede' }, it.summary || 'No summary yet.'),
        h('section', { class: 'ip-entered', 'aria-labelledby': 'ip-entered-head' },
          h('h3', { class: 'ip-section', id: 'ip-entered-head' }, 'How it entered the plan'),
          ...decisionTrail(ctx, st, it)),
        h('aside', { class: 'ip-side', 'aria-label': 'What it needs and what it releases' },
          rows('Needs', 'item-page-needs', standing.named),
          rows('Releases', 'item-page-releases', standing.holds),
          epic ? h('div', { class: 'ip-rel' }, h('h4', { class: 'ip-rel-head' }, 'Epic'), h('ul', { class: 'plain' }, h('li', null, away(itemLink(ctx, st, epic.id))))) : null,
          // The ways to act: beside the relations on a desktop, after the trail where the page reads in one column.
          h('div', { class: 'ip-do' },
            self && opensLine(ctx, deps, self, node) ? away(opensLine(ctx, deps, self, node)!) : null,
            h('div', { class: 'ip-acts' },
              h('button', { type: 'button', class: 'ip-map', 'data-act': 'item-page-map', onclick: () => this.close() }, 'Show on map'),
              self && hasRoute(deps, self) ? h('button', { type: 'button', class: 'quiet', 'data-act': 'item-page-follow', onclick: this.away(() => ctx.follow(node)) }, 'Follow blockers') : null))))))
  }
}
