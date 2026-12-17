// The details panel: what the selected card is, in full, and the simple edits (move, done, drop, rename).
import type { Change, Horizon, HorizonPlan, Item, ProductId, ProductState } from '../core/types.ts'
import { horizonTone, itemId, windowText, type NodeData } from '../model.ts'
import { endedText, horizonName, horizonOrder, isQuarter, moveTargets, planEnded, quarterMonths, today } from '../core/horizon.ts'
import { clear, h, nodes, type Ctx } from './dom.ts'
import { undoNotice } from './undonote.ts'
import { briefSection, goToRow, visitSince } from './brief.ts'
import { populationPanel, populationShown } from './population.ts'
import { DESK } from './desk.ts'
import { planTrail, whyThisExists } from './trail.ts'
import { footprintList } from './footprint.ts'
import { isSample } from '../sample.ts'
import { hasRoute, refTo, targetOf } from '../core/deps.ts'
import { summaryParts } from '../core/recorded.ts'
import { opensLine } from './opens.ts'
import { finishControl } from './finish.ts'

const STATUS_WORD = { open: 'Open', done: 'Done', dropped: 'Dropped' } as const

/**
 * A plan's window: "30 Nov–6 Dec"; once its last day is past, a warning before it ("Plan ended 6 Dec"), so an expired plan
 * never reads as the current one.
 */
export function planWindow(plan: HorizonPlan, date = today()) {
  return planEnded(plan, date)
    ? h('p', { class: 'plan-ended' }, h('span', { class: 'chip ended' }, endedText(plan.to)), ` ${windowText(plan.from, plan.to)}`)
    : h('p', { class: 'muted' }, windowText(plan.from, plan.to))
}

function field(label: string, ...kids: (Node | string)[]) { return h('div', { class: 'field' }, h('div', { class: 'label' }, label), ...kids) }

/**
 * Marks a part of Details as evidence (quotes, the trail, material) or edit (its controls): a 200% window shows each as
 * a pane of its own (ui/layout.ts setPane, style.css).
 */
function tag<T extends HTMLElement>(el: T, part: 'evidence' | 'edit'): T { el.dataset.part = part; return el }

/** A phone (ui/layout.ts PHONE), where Details is the sheet that extends the card. */
const phone = () => matchMedia('(max-width: 699px)').matches

const KIND_WORD: Record<string, string> = { product: 'Product', horizon: 'Horizon', done: 'Done', epic: 'Epic', item: 'Item' }

/** Whether a card is a quarter's column, which says what it holds ("1 epic, 3 items") where another column says its goal. */
const quarterOf = (d: NodeData) => d.kind === 'horizon' && !!d.horizon && isQuarter(d.horizon)

/**
 * What a card is, in words: its kind, where it sits and its foot line ("Epic, This week, 3 items"). A kind
 * that is the card's own name (the Done column) is not said twice: "Done, 1 finished item". A quarter says what it
 * holds once: "Quarter, 1 epic, 3 items" (it said "Horizon, 1 epic or item" over "1 epic, 3 items").
 */
export function cardWords(d: NodeData): string {
  const where = d.kind === 'item' || d.kind === 'epic' ? (d.sub === 'open' && d.horizon ? horizonName(d.horizon) : STATUS_WORD[d.sub as keyof typeof STATUS_WORD]) : ''
  const kind = quarterOf(d) ? 'Quarter' : KIND_WORD[d.kind] === d.title ? '' : KIND_WORD[d.kind]
  return [kind, where, quarterOf(d) ? d.goal : d.foot, d.alert].filter(Boolean).join(', ')
}

/**
 * What a card is and where, in two or three words ("Item, Later", "Horizon, Harbor Notes"): what a phone's folded sheet
 * grip says of the card it names, which a screen reader heard as a bare "button" after Show.
 */
export function kindPlace(ctx: Ctx, d: NodeData | null): string {
  if (!d || d.kind === 'root') return ''
  if (d.kind === 'item' || d.kind === 'epic') return [KIND_WORD[d.kind], d.sub === 'open' && d.horizon ? horizonName(d.horizon) : STATUS_WORD[d.sub as keyof typeof STATUS_WORD]].filter(Boolean).join(', ')
  const product = ctx.backlog.products.find(p => p.id === d.productId)?.name
  return [quarterOf(d) ? 'Quarter' : d.kind === 'done' ? 'Done column' : KIND_WORD[d.kind], d.kind === 'product' ? null : product].filter(Boolean).join(', ')
}

/**
 * The cards inside a container, one button each, in the order the map ranks them (the tree's children):
 * the way to browse the map from the keyboard or a screen reader. A button selects the card and flies to it.
 */
function inside(ctx: Ctx, d: NodeData) {
  const bl = ctx.backlog
  const i = bl.tree.byId.get(d.id)
  const kids = i == null ? [] : bl.tree.children[i]
  if (!kids.length) return null
  // One full-width row per card: its name on the first line, what it is and where it sits on the second, a
  // product's or horizon's goal on a third (zoom-in-architecture's Inside list).
  return field(`Inside · ${kids.length}`, h('ul', { class: 'plain inside' }, ...kids.map(c => {
    const k = bl.data[c]
    const goal = (k.kind === 'product' || k.kind === 'horizon') && k.goal && !quarterOf(k) ? k.goal : null
    return h('li', null, h('button', { class: 'row-link', type: 'button', 'data-node': k.id, onclick: () => ctx.fly(k.id) },
      h('span', { class: 'i-title' }, k.title),
      h('span', { class: 'i-meta' }, cardWords(k)),
      goal && h('span', { class: 'i-goal' }, goal)))
  })))
}

/**
 * An epic as one body of work (Astra 6.3 review 2, proposal C, rank 9), on every card of it, home or copy: all its items
 * in groups by where they are, in time order, then what is finished, so none is missing and none is said twice. The group
 * this card holds is marked "here"; each row goes to the item where it is drawn.
 */
function epicWork(ctx: Ctx, st: ProductState, epic: Item, here: Horizon) {
  const kids = st.items.filter(c => c.parentId === epic.id && c.status !== 'dropped').sort((a, b) => a.rank - b.rank)
  if (!kids.length) return null
  const open = kids.filter(c => c.status === 'open'), done = kids.filter(c => c.status === 'done')
  const hs = [...new Set(open.map(c => c.horizon))].sort(horizonOrder)
  const row = (c: Item) => {
    const id = itemId(c.id), i = ctx.backlog.tree.byId.get(id)
    return h('li', null, h('button', { class: 'row-link', type: 'button', 'data-node': id, onclick: () => ctx.fly(id) },
      h('span', { class: 'i-title' }, c.title),
      i != null ? h('span', { class: 'i-meta' }, cardWords(ctx.backlog.data[i])) : null))
  }
  const group = (label: string, cls: string, items: Item[]) => h('section', { class: `work-group ${cls}` },
    h('h4', { class: 'work-head' }, label, h('span', { class: 'work-n' }, String(items.length))), h('ul', { class: 'plain inside' }, ...items.map(row)))
  return field(`Its work · ${done.length} of ${kids.length} done`,
    ...hs.map(hz => group(hz === here ? `${horizonName(hz)}, here` : horizonName(hz), `tone-${horizonTone(hz)}${hz === here ? ' here' : ''}`, open.filter(c => c.horizon === hz))),
    ...(done.length ? [group('Finished', 'tone-done', done)] : []))
}

/** A link to the item `ref` names from `st` (core/deps.ts): one in another product says whose it is first. */
export function itemLink(ctx: Ctx, st: ProductState, ref: string) {
  const t = targetOf(st.product.id, ref), other = ctx.backlog.states.get(t.productId)
  const it = other?.items.find(i => i.id === t.id)
  if (!other || !it) return h('span', { class: 'muted' }, ref)
  const inTree = ctx.backlog.tree.byId.has(`i:${t.id}`)
  const foreign = other.product.id !== st.product.id
  return h('button', { class: `link${foreign ? ' foreign' : ''}`, type: 'button', 'data-node': `i:${t.id}`, disabled: !inTree, onclick: () => ctx.step(`i:${t.id}`) },
    foreign ? h('span', { class: 'link-product' }, `${other.product.name}:\u00a0`) : null, it.title, it.status !== 'open' ? ` (${STATUS_WORD[it.status].toLowerCase()})` : '')
}

/**
 * Item `it`'s summary as a paragraph of class `cls` (core/recorded.ts): a dependency sentence the live graph no longer
 * bears out is said as recorded, struck, by whom and when, then what is true now; Details, the item page and Plan all
 * say it so (Astra 6.3 review 6, flaw 1).
 */
export function summaryEl(ctx: Ctx, st: ProductState, it: Item, cls: string) {
  if (!it.summary) return h('p', { class: cls }, 'No summary yet.')
  return h('p', { class: cls }, ...summaryParts(st, it, ctx.backlog.deps.standing(st.product.id, it.id)).map(p => ('text' in p ? p.text
    : h('span', { class: 'rec-then', 'data-act': 'summary-recorded' }, h('span', { class: 'rec-by' }, `${p.by}: `), h('s', null, p.then), ' ', h('span', { class: 'rec-now' }, p.now)))))
}

/** A rename in progress: the item, the title it started from, the draft and its selection. */
interface Editing { itemId: string; from: string; draft: string; start: number; end: number; /** The title being saved: once the item carries it, the rename is done. */ saving?: string }
let editing: Editing | null = null

function itemPanel(ctx: Ctx, st: ProductState, it: Item, d: NodeData) {
  const pid = st.product.id
  // Every change made here (Mark done, Drop, Reopen, a move, Rename) says what it did and where to, with an Undo, over the map.
  const offerUndo = (did: { did: string; tail?: string; next?: string }) => (c: Change | null) => { if (c) undoNotice({ title: it.title, tail: '', next: null, ...did }, pid, c.seq, (p, seq) => void ctx.undo(p, seq)) }
  const parent = it.parentId ? st.items.find(i => i.id === it.parentId) : null
  const inEpic = !!parent && parent.kind === 'epic' && parent.status === 'open'
  const send = (reason: string, before: Partial<Item>, after: Partial<Item>) => ctx.send(pid, { actor: 'user', runId: null, reason, ops: [{ op: 'item.update', id: it.id, before, after }] })
  const title = h('h2', { class: 'title', tabindex: -1 }, it.title)
  const note = h('p', { class: 'muted', role: 'status' })
  // Rename, or while editing Save and Cancel in its place: no control stays on screen that drops the draft on a second tap.
  const controls = h('div', { class: 'row', 'data-part': 'edit' })
  // Where a phone's Rename waits under the evidence, kept while its Save and Cancel stand under the field.
  const home = document.createComment('rename')
  const openEditor = (ed: Editing, focus: boolean) => {
    editing = ed
    const input = h('input', { class: 'title-input', type: 'text', value: ed.draft, 'aria-label': 'Title', 'data-act': 'title-input' })
    const keep = () => { ed.draft = input.value; ed.start = input.selectionStart ?? 0; ed.end = input.selectionEnd ?? 0 }
    for (const ev of ['input', 'select', 'keyup', 'pointerup']) input.addEventListener(ev, keep)
    // Whoever focuses the rebuilt editor (this panel, or the app giving focus back) finds the caret where it was.
    input.addEventListener('focus', () => input.setSelectionRange(ed.start, ed.end), { once: true })
    const save = async () => {
      if (ed.saving) return
      const next = input.value.trim()
      if (!next || next === it.title) { cancel(); return }
      // Against the title as it is now: a rename that landed while typing is replaced knowingly, not refused.
      ed.saving = next
      const c = await send(`Renamed "${it.title}"`, { title: it.title }, { title: next })
      if (!c) { ed.saving = undefined; return }
      offerUndo({ did: 'Renamed', tail: 'to', next })(c)
    }
    // Leaving the editor gives focus back to Rename, not to the page.
    const cancel = () => { editing = null; note.textContent = ''; title.replaceChildren(it.title); controls.replaceChildren(edit); home.replaceWith(controls); edit.focus() }
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); void save() } if (e.key === 'Escape') { e.stopPropagation(); cancel() } })
    title.replaceChildren(input)
    // On a phone Rename waits under the evidence; while renaming, Save and Cancel stand under the field, in sight with it.
    if (phone() && controls.isConnected && !home.isConnected) { controls.replaceWith(home); note.after(controls) }
    controls.replaceChildren(h('div', { class: 'actions' },
      h('button', { type: 'button', 'data-act': 'save-title', onclick: () => void save() }, 'Save'),
      h('button', { type: 'button', class: 'quiet', 'data-act': 'cancel-title', onclick: cancel }, 'Cancel')))
    if (ed.from !== it.title) note.textContent = `Renamed to "${it.title}" while you were typing. Your draft is kept: Enter saves it over that, Escape keeps the new name.`
    if (focus) input.focus()
  }
  const edit = h('button', { class: 'ghost', type: 'button', 'data-act': 'edit-title', onclick: () => openEditor({ itemId: it.id, from: it.title, draft: it.title, start: 0, end: it.title.length }, true) }, 'Rename')
  controls.append(edit)
  // A rename in progress survives the panel being rebuilt (a live change, a refresh): same editor, same draft.
  if (editing?.itemId === it.id && editing.saving !== it.title) openEditor(editing, false)
  else editing = null

  const actions = h('div', { class: 'actions', 'data-part': 'edit' })
  // Done and Reopen move the card to Done or back, as a move to another horizon does: the view follows it there.
  const goTo = (c: Change | null) => { if (c) ctx.followMove(itemId(it.id)) }
  // What waits on it, in this product and in others, and what it waits on (core/deps.ts).
  const deps = ctx.backlog.deps, self = deps.find(st.product.id, it.id), standing = deps.standing(st.product.id, it.id)
  if (it.status === 'open') {
    // Mark done as the completion policy allows (core/finish.ts): one that waits on open work offers only Mark done anyway.
    const finish = self && finishControl(ctx, deps, self, (c, anyway) => { offerUndo(anyway ? { did: 'Recorded', tail: 'complete with open prerequisites' } : { did: 'Marked done' })(c); goTo(c) }, 'details')
    actions.append(
      ...(finish ? [finish] : []),
      h('button', { type: 'button', class: 'quiet', 'data-act': 'drop', onclick: () => { const away = ctx.leave(d.id); void send(`Dropped "${it.title}"`, { status: 'open' }, { status: 'dropped' }).then(c => { offerUndo({ did: 'Dropped' })(c); if (c) away() }) } }, 'Drop'),
    )
  } else {
    actions.append(h('button', { type: 'button', 'data-act': 'reopen', onclick: () => void send(`Reopened "${it.title}"`, { status: it.status }, { status: 'open' }).then(c => { offerUndo({ did: 'Reopened' })(c); goTo(c) }) }, 'Reopen'))
  }

  // An epic drawn in another horizon (a copy) is that horizon's part of it; its Horizon control still moves the epic's home.
  const copy = d.copyOf && d.horizon ? { here: d.horizon, count: ctx.backlog.tree.children[ctx.backlog.tree.byId.get(d.id) ?? 0]?.length ?? 0, total: st.items.filter(c => c.parentId === it.id && c.status !== 'dropped').length } : null
  const move = h('select', { 'aria-label': copy ? 'Move epic home to horizon' : 'Move to horizon', 'data-act': 'move', onchange: (e: Event) => {
    const to = (e.target as HTMLSelectElement).value as Horizon
    if (to === it.horizon) return
    const why = `Moved "${it.title}" to ${horizonName(to)}`
    // An item keeps its own horizon: one in an epic moves alone and keeps its place among the epic's items; a loose one goes to the end of the horizon.
    // Once moved, the view follows the card to its new place (main.ts followMove), where it glows; focus stays on this control.
    // Focus is on the rebuilt control, in view (it fell to the page, and the phone's sheet scrolled it away for the notice).
    const moved = (c: Change | null) => { offerUndo({ did: 'Moved', tail: `to ${horizonName(to)}` })(c); goTo(c); if (c) document.querySelector<HTMLElement>('#details [data-act="move"]')?.focus() }
    if (inEpic) { void send(why, { horizon: it.horizon }, { horizon: to }).then(moved); return }
    const rank = Math.max(0, ...st.items.filter(i => i.horizon === to && i.status === 'open' && !i.parentId).map(i => i.rank)) + 1
    void send(why, { horizon: it.horizon, rank: it.rank }, { horizon: to, rank }).then(moved)
  } }, ...moveTargets(st.items.filter(i => i.status === 'open').map(i => i.horizon), today()).map(hz => h('option', { value: hz, selected: hz === it.horizon }, horizonName(hz))))

  const blocks = standing.holds
  // Follow blockers (ui/follow.ts): the chain this item is in, on the map, with what to unblock first.
  if (self && hasRoute(deps, self)) actions.append(h('button', { type: 'button', class: 'quiet follow-btn', 'data-act': 'follow', title: 'Follow blockers on the map (B)', onclick: () => ctx.follow(d.copyOf ?? d.id) }, 'Follow blockers', h('kbd', null, 'B')))
  return [
    h('div', { class: 'chips' },
      copy ? h('span', { class: `chip tone-${horizonTone(copy.here)}` }, horizonName(copy.here)) : h('span', { class: `chip tone-${it.status === 'done' ? 'done' : horizonTone(it.horizon)}` }, it.status === 'open' ? horizonName(it.horizon) : STATUS_WORD[it.status]),
      h('span', { class: 'chip' }, it.kind === 'epic' ? 'Epic' : 'Item')),
    title,
    note,
    // On a phone Rename waits under the evidence: the sheet extends the card, words first (Astra 6.3, flaw 6).
    (!phone() || editing) && controls,
    // "Epic in This month, 3 of 5 here in This week": where the epic lives (a link there), then this part of it.
    copy && h('p', { class: 'muted copy-part' }, 'Epic in ',
      h('button', { class: 'link', type: 'button', 'data-act': 'epic-home', onclick: () => ctx.fly(d.copyOf!) }, horizonName(it.horizon)),
      `, ${copy.count} of ${copy.total} here in ${horizonName(copy.here)}`),
    summaryEl(ctx, st, it, 'summary'),
    // What finishing it releases, before anything is done (ui/opens.ts): the way into What opens up?.
    self && opensLine(ctx, deps, self, d.copyOf ?? d.id),
    // Why the card is here is the first thing Details answers after what done looks like (Astra 6.3, E).
    tag(whyThisExists(ctx, st, it, d.copyOf ?? d.id), 'evidence'),
    phone() && (editing ? home : controls),
    it.kind === 'epic' ? epicWork(ctx, st, it, copy?.here ?? it.horizon) : inside(ctx, d),
    actions,
    it.status === 'open' && tag(field(copy ? 'Move epic home' : 'Horizon', move), 'edit'),
    parent && field('Epic', itemLink(ctx, st, parent.id)),
    // Each row knows its sentence ("Design fraud rules blocks"), which it says when a stub lights it (focusLink).
    standing.named.length > 0 && field('Blocked by', h('ul', { class: 'plain links' }, ...standing.named.map(b => h('li', { 'data-says': `${it.title} is blocked by` }, itemLink(ctx, st, refTo(st.product.id, { productId: b.st.product.id, id: b.it.id })))))),
    blocks.length > 0 && field('Blocks', h('ul', { class: 'plain links' }, ...blocks.map(b => h('li', { 'data-says': `${it.title} blocks` }, itemLink(ctx, st, refTo(st.product.id, { productId: b.st.product.id, id: b.it.id })))))),
  ]
}

/** The card Details last showed: another card starts at the top of the panel, a live re-render of the same one keeps its scroll. */
let shownId: string | null = null

/** The fade at a scrolled panel's foot (style.css .panel::after): a row under it reads as cut. */
const FADE_PX = 44

/** What a search found on a card: a quote (its source and first line) or a source in Material (no line). */
let found: { cardId: string; sourceId: string; from: number | null; shown: boolean } | null = null

/** Lights a quote or a source on a card the next time Details shows it, until Details shows another card. */
export function markFound(cardId: string, sourceId: string, from: number | null) { found = { cardId, sourceId, from, shown: false } }

function lightFound(root: HTMLElement, d: NodeData | null) {
  if (!found) return
  if (d?.id !== found.cardId) { if (found.shown) found = null; return }
  const sel = found.from == null ? `.sources button[data-source="${CSS.escape(found.sourceId)}"]` : `button.quote[data-source="${CSS.escape(found.sourceId)}"][data-lines^="${found.from}-"]`
  const el = root.querySelector<HTMLElement>(sel)
  el?.classList.add('found')
  // The first time, the panel scrolls (only the panel, never the page) to bring it into sight: its whole row (a source's
  // kind, date and "not groomed" pill too), clear of the fade at the panel's foot.
  const scroller = root.closest<HTMLElement>('.panel')
  if (el && scroller && !found.shown) {
    const r = (el.closest('li') ?? el).getBoundingClientRect(), b = scroller.getBoundingClientRect()
    if (r.bottom > b.bottom - FADE_PX || r.top < b.top) scroller.scrollTop += r.top - b.top - 24
  }
  found.shown = true
}

/**
 * Scrolls the panel holding `el` (only the panel, never the page) so `el` is whole in the part of it on screen: under its
 * top and its sticky heading (its scroll-padding), above the fade at its foot and the viewport's foot, 8 px clear. `around`
 * (a log row, a quote's list item) comes whole into view with it where the room holds it. Show focused the Details heading
 * at y -199 above a 320 sheet starting at 347; a log Undo's Redo sat at 596-640 under a 568 px screen.
 */
export function revealInPanel(el: HTMLElement, around: Element[] = headed(el)) {
  const panel = el.closest<HTMLElement>('.panel')
  if (!panel) return
  const s = getComputedStyle(panel), p = panel.getBoundingClientRect()
  const top = Math.max(0, p.top + panel.clientTop + (parseFloat(s.scrollPaddingTop) || 0)) + 8
  const bottom = Math.min(innerHeight, p.top + panel.clientTop + panel.clientHeight) - FADE_PX
  const by = (r: { top: number; bottom: number }) => r.top < top ? r.top - top : r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : 0
  const rs = [el, ...around].map(e => e.getBoundingClientRect()), a = { top: Math.min(...rs.map(r => r.top)), bottom: Math.max(...rs.map(r => r.bottom)) }
  panel.scrollTop += a.bottom - a.top <= bottom - top ? by(a) : by(rs[0])
}

/** A Details heading comes into sight with the chips over it ("Item", "Horizon"): a strip of them was left under a phone's tabs. */
const headed = (el: HTMLElement): Element[] => el.matches('h2.title') && el.previousElementSibling?.matches('.chips') ? [el.previousElementSibling] : []

/**
 * Focuses `el` whole in sight in its panel (revealInPanel): a focus Show, search or a notice places is never off screen.
 * A row of Details (a quote a search found, a source, the first quote, a lit link) goes under the card's heading pinned at
 * the panel's top (revealUnderTitle), as a "+1 link" stub's row does: after a quote search the 1440 heading was cut 5 px
 * under the panel's top, and at 200% and 390 scrolled away with "Epic" or a link 4 px under the tabs.
 */
export function focusInPanel(el: HTMLElement | null | undefined, around?: Element) {
  if (!el) return
  const details = el.closest<HTMLElement>('#details')
  if (details && !el.matches('h2.title')) revealUnderTitle(details, el, around ?? el.closest('li') ?? el)
  else revealInPanel(el, around ? [around] : undefined)
  el.focus({ preventScroll: true })
}

/** The card whose heading Details keeps pinned at its top (a route focused one of its rows), until Details shows another. */
let pinnedOn: string | null = null

/**
 * What may be left cut under the pinned heading when `row` is shown, as rects: Details' fields, each whole; or, `fine`,
 * the field that holds the row as its head (its label and the rows before the row, together) apart from the row, so a
 * later row can stand under the heading with all before it out of sight (320: a second quote's heading fell to one line,
 * cut mid-word, the quote before it half under it). The heading itself is never one.
 */
function parts(root: Element, row: Element, fine: boolean): DOMRect[] {
  const prev = fine ? row.previousElementSibling : null
  const field = prev ? [...root.children].find(e => e !== row && e.contains(row)) : undefined
  return [...root.children].filter(e => !e.matches('h2.title')).map(e => {
    const r = e.getBoundingClientRect()
    return e === field && prev ? new DOMRect(r.left, r.top, r.width, prev.getBoundingClientRect().bottom - r.top) : r
  })
}

/**
 * Pins Details' heading at its panel's top and scrolls the panel (only the panel) so `row`, which holds `el`, is whole
 * under it: with its field's heading ("Blocks", "Why this exists") 8 px under it where the row fits so, the row
 * itself in any case, clear of the fading foot and the viewport's foot. No field is left cut by the pinned heading's foot
 * (390 Payments Q3: a strip of the Horizon select showed under the sheet's tabs): it goes out of sight where the row stays
 * whole, else it comes whole into sight where the row stays clear of the fade. A phone's heading takes two lines where
 * that leaves no field cut, else one (320: the lit "Blocks" row's field cut under a two-line heading).
 */
function revealUnderTitle(root: HTMLElement, el: HTMLElement, row: Element) {
  const scroller = root.closest<HTMLElement>('.panel')
  if (!scroller) return
  pinnedOn = shownId
  root.classList.add('pin-title')
  root.classList.remove('pin-one')
  root.classList.toggle('pin-room', scroller.scrollHeight > scroller.clientHeight + 1 || root.classList.contains('pin-room'))
  const title = root.querySelector<HTMLElement>('h2.title'), at = scroller.scrollTop
  /** How far the panel scrolls, and whether that leaves no field cut under the heading. */
  const plan = (fine = false) => {
    const b = scroller.getBoundingClientRect()
    const top = b.top + scroller.clientTop + (title?.offsetHeight ?? 0), foot = Math.min(innerHeight, b.bottom) - FADE_PX
    const r = row.getBoundingClientRect()
    const head = el.closest('.field')?.querySelector('.label')?.getBoundingClientRect().top ?? r.top
    const most = scroller.scrollHeight - scroller.clientHeight
    const reach = (d: number) => Math.min(most, Math.max(0, at + d)) - at
    let by = r.bottom > foot || head < top || r.top < top ? reach(Math.min(r.top - top - 8, Math.max(head - top - 8, r.bottom - foot))) : 0
    const cut = parts(root, row, fine).find(c => c.top - by < top - 0.5 && c.bottom - by > top + 0.5)
    if (!cut) return { by, whole: true, short: 0 }
    const down = reach(cut.bottom - top), up = reach(cut.top - top)
    if (cut.bottom - down <= top + 0.5 && r.top - down >= top) return { by: down, whole: true, short: 0 }
    if (cut.top - up >= top - 0.5 && r.bottom - up <= foot) return { by: up, whole: true, short: 0 }
    // The panel's foot came first: the room it lacks to take what is cut out of sight above the row.
    return { by, whole: false, short: r.top - (cut.bottom - top) >= top ? Math.ceil(at + cut.bottom - top - most) : 0 }
  }
  root.style.removeProperty('--pin-more')
  const two = () => !!title && title.offsetHeight > parseFloat(getComputedStyle(title).lineHeight) * 1.5 + 12
  let p = plan()
  // One line where two leave a field cut (320: a lit "Blocks" row keeps its field's label in sight so).
  if (!p.whole && two()) { root.classList.add('pin-one'); p = plan(); if (!p.whole) root.classList.remove('pin-one') }
  // Else a later row stands under the heading with its field's head and the rows before it out of sight, the panel
  // scrolling as far as that needs (200%: the second of two quotes); one line only where two cannot.
  if (!p.whole) {
    p = plan(true)
    if (!p.whole && p.short > 0 && root.classList.contains('pin-room')) { root.style.setProperty('--pin-more', `${p.short}px`); p = plan(true) }
    if (!p.whole && two()) { root.classList.add('pin-one'); p = plan(true) }
  }
  scroller.scrollTop = at + p.by
}

/** Focuses the first quote Details lists (the way on from a card's "N quotes in the details panel" line); false when it lists none. */
export function focusFirstQuote(root: HTMLElement): boolean {
  const q = root.querySelector<HTMLElement>('button.quote')
  focusInPanel(q, q?.closest('li') ?? undefined)
  return !!q
}

/** Focuses the quote a search found on the card Details shows (markFound), whole in sight; false when Details lists none. */
export function focusFound(root: HTMLElement): boolean {
  const q = root.querySelector<HTMLElement>('button.quote.found')
  focusInPanel(q)
  return !!q
}

/** The link a "+1 link" stub lit in Details: the card Details shows and the far card's id, until Details shows another card. */
let litLink: { cardId: string; id: string } | null = null

/** The far card of the link Details has lit on card `cardId` (a stub's first tap showed it), or null: where the next tap goes. */
export function litLinkOn(cardId: string): string | null { return litLink?.cardId === cardId ? litLink.id : null }

/**
 * Lights the row naming card `id` in Details' Blocked by or Blocks list as a whole sentence, both ends together, run on as
 * one line of text: "Design fraud rules blocks Automate refund flow", the far card's name its link (390 Payments Q3: the
 * row said only "Automate refund flow", the item it leaves named 242 px up, scrolled away, while the map ringed its folded
 * epic; then the subject sat on a grey line of its own over a blank band). Every other relation reads as a sentence too,
 * without the lit row's box; one row is lit at a time (a second stub tap on the same card lit a second row and gave two
 * elements the id link-says). Returns the row's button, or null.
 */
function lightLink(root: HTMLElement, id: string): HTMLElement | null {
  const el = root.querySelector<HTMLElement>(`ul.links button[data-node="${CSS.escape(id)}"]`)
  const li = el?.closest('li')
  if (!el || !li) return null
  for (const o of root.querySelectorAll('ul.links .found')) o.classList.remove('found')
  for (const o of root.querySelectorAll('ul.links [aria-describedby="link-says"]')) o.removeAttribute('aria-describedby')
  root.querySelector('#link-says')?.removeAttribute('id')
  for (const ul of root.querySelectorAll('ul.links')) ul.classList.add('sentences')
  for (const row of root.querySelectorAll<HTMLElement>('ul.links li')) if (!row.querySelector('.says')) row.prepend(h('span', { class: 'says' }, `${row.dataset.says ?? ''} `))
  li.classList.add('found')
  el.classList.add('found')
  li.querySelector('.says')!.id = 'link-says'
  el.setAttribute('aria-describedby', 'link-says')
  return el
}

/**
 * Lights and focuses the row of Details' Blocked by or Blocks list naming card `id` (the way on from a link's "+1 link"
 * stub on card `cardId`, which Details shows), scrolling the panel to it clear of its fading foot; false when Details
 * lists no such link. The row stays lit while Details shows that card, a live re-render too.
 */
export function focusLink(root: HTMLElement, cardId: string, id: string): boolean {
  const el = lightLink(root, id)
  if (!el) return false
  litLink = { cardId, id }
  // The card's heading stays pinned at the panel's top over the lit row (320 Payments Q3: "Design fraud rules" was
  // scrolled to y -52 while the map showed its epic): the row goes under it, not under the panel's top.
  focusInPanel(el, el.closest('li')!)
  return true
}

export function renderDetails(root: HTMLElement, ctx: Ctx, d: NodeData | null) {
  fillDetails(root, ctx, d)
  root.dataset.says = kindPlace(ctx, d)
  lightFound(root, d)
  const lit = !!litLink && litLink.cardId === d?.id
  // A live re-render keeps the heading pinned while Details shows the card whose row a route focused.
  root.classList.toggle('pin-title', !!d && pinnedOn === d.id)
  if (!root.classList.contains('pin-title')) { root.classList.remove('pin-room', 'pin-one'); root.style.removeProperty('--pin-more') }
  if (lit) lightLink(root, litLink!.id)
}

function fillDetails(root: HTMLElement, ctx: Ctx, d: NodeData | null) {
  if (d?.kind !== 'item' && d?.kind !== 'epic') editing = null
  const id = d?.id ?? ''
  if (id !== shownId) {
    shownId = id
    litLink = null
    pinnedOn = null
    const scroller = root.closest<HTMLElement>('.panel') ?? root
    scroller.scrollTop = 0
  }
  clear(root)
  const bl = ctx.backlog
  if (!d || d.kind === 'root') {
    // The weekly brief in place of a directory: what needs attention first, the products folded under it.
    if (!bl.products.length) { root.append(h('h2', { class: 'title', tabindex: -1 }, 'Portfolio'), h('p', null, 'No products yet. Create one with New product.')); return }
    // A desktop's brief heads the map (ui/briefband.ts): its Details, opened from the bar, list the products.
    const desk = matchMedia(DESK).matches
    root.append(h('h2', { class: 'title', tabindex: -1 }, 'Portfolio'), ...(desk && populationShown() ? populationPanel(ctx, populationShown()!, visitSince(), node => goToRow(ctx, node)) : [desk ? inside(ctx, bl.data[0]) ?? '' : briefSection(ctx, inside(ctx, bl.data[0]))]))
    return
  }
  const st = d.productId ? bl.states.get(d.productId) : undefined
  if (!st) return
  if (d.kind === 'item' || d.kind === 'epic') {
    const it = st.items.find(i => i.id === d.itemId)
    if (it) root.append(...nodes(itemPanel(ctx, st, it, d)))
    return
  }
  if (d.kind === 'horizon' && (d.horizon === 'week' || d.horizon === 'month')) {
    const plan = st.plans[d.horizon]
    root.append(
      ...nodes([h('div', { class: 'chips' }, h('span', { class: `chip tone-${d.horizon}` }, 'Horizon')),
      h('h2', { class: 'title', tabindex: -1 }, d.title),
      plan ? planWindow(plan) : null,
      h('p', { class: 'summary' }, plan?.goal ?? d.goal),
      inside(ctx, d),
      tag(field('Why this exists', planTrail(ctx, st, d.horizon)), 'evidence')]),
    )
    return
  }
  if (d.kind === 'horizon' || d.kind === 'done') {
    const q = quarterOf(d)
    root.append(h('div', { class: 'chips' }, h('span', { class: `chip tone-${d.tone}` }, q ? 'Quarter' : 'Horizon')), h('h2', { class: 'title', tabindex: -1 }, d.title), h('p', { class: 'summary' }, d.kind === 'done' ? 'Finished work stays readable here; select an item to reopen it.' : d.horizon && isQuarter(d.horizon) ? `The roadmap for ${quarterMonths(d.horizon)}: open work scheduled in this quarter.` : 'Open work that is wanted but not scheduled.'), h('p', { class: 'muted' }, q ? d.goal : d.foot), ...nodes([d.kind === 'done' ? historyToggle(ctx, d.productId!) : null, inside(ctx, d)]))
    return
  }
  // Product
  const pr = st.product
  root.append(
    h('div', { class: 'chips' }, h('span', { class: 'chip' }, 'Product')),
    h('h2', { class: 'title', tabindex: -1 }, pr.name),
    isSample(pr.id) ? sampleNote(ctx) : h('p', { class: 'summary' }, pr.vision),
    ...(['week', 'month'] as const).flatMap(hz => { const plan = st.plans[hz]; return plan ? [field(horizonName(hz), h('p', { class: 'summary' }, plan.goal), planWindow(plan))] : [] }),
    ...nodes([isSample(pr.id) ? null : h('div', { class: 'actions', 'data-part': 'edit' }, h('button', { type: 'button', 'data-act': 'add-material', onclick: () => ctx.addMaterial(pr.id) }, 'Add material'),
      h('button', { type: 'button', class: 'quiet', 'data-act': 'move-product', onclick: () => ctx.moveProduct(pr.id) }, 'Move product'))]),
    ...nodes([ctx.backlog.products.length > 1 ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'quiet', 'data-act': 'compare', onclick: () => ctx.compare(pr.id) }, 'Compare with another product')) : null]),
    ...nodes([inside(ctx, d)]),
    tag(field('Material', st.sources.length ? footprintList(ctx, st) : h('p', { class: 'muted' }, 'Nothing added yet. Paste a transcript or notes with Add material.')), 'evidence'),
  )
}

/** Done is a history layer, folded to its one line by default: one button unfolds it in place, and folds it again. */
function historyToggle(ctx: Ctx, pid: ProductId) {
  const open = ctx.historyOpen(pid)
  return h('div', { class: 'actions' }, h('button', { type: 'button', 'data-act': 'history', 'aria-expanded': open, onclick: () => ctx.setHistory(pid, !open) }, open ? 'Fold the history' : 'Unfold the history'))
}

/** The sample says what it is where its vision would be, and how to take it off the map. */
function sampleNote(ctx: Ctx) {
  return h('div', { class: 'sample-note' },
    h('p', null, h('b', null, 'A sample, in this browser only. '), 'A short meeting and the plan a groom pass would make of it, written ahead of time: nothing here was groomed live, and nothing in it is saved. Your own material is read when you run the groomer, a Claude Code skill on this computer.'),
    h('button', { type: 'button', class: 'quiet', 'data-act': 'remove-sample', onclick: () => ctx.sample(false) }, 'Remove sample'))
}
