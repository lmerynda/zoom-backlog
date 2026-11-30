// The change log panel: newest first, who and why, a short readable diff per op, Undo.
import type { Change, Op, ProductState } from '../core/types.ts'
import { invert } from '../core/undo.ts'
import { horizonNodeId, itemId, productNodeId } from '../model.ts'
import { horizonName, isHorizon } from '../core/horizon.ts'
import { clear, h, when, type Ctx } from './dom.ts'

const clip = (s: string, n = 60) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s }
const nice = (k: string, v: unknown): string => {
  if (v == null) return 'none'
  if (k === 'horizon' && typeof v === 'string') return isHorizon(v) ? horizonName(v) : v
  if (Array.isArray(v)) return v.length ? `${v.length} linked` : 'none'
  if (typeof v === 'string') return `"${clip(v)}"`
  return String(v)
}

/**
 * The part of a long text that changed, before and after, with a little of what stands around it: a
 * summary edited at its end reads "…when airplane-mode edits survive" to "…survive a restart", not two
 * copies of the same opening. Texts that fit are whole. Counts characters, not UTF-16 units.
 */
export function changedSpan(before: string, after: string, room = 60, around = 14): [string, string] {
  const a = [...before], b = [...after]
  if (a.length <= room && b.length <= room) return [before, after]
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const cut = (t: string[]) => {
    const from = Math.max(0, p - around), to = Math.min(t.length, t.length - s + around)
    let mid = t.slice(from, to)
    const long = mid.length > room
    if (long) mid = mid.slice(0, room - 1)
    return `${from > 0 ? '…' : ''}${mid.join('')}${long || to < t.length ? '…' : ''}`
  }
  return [cut(a), cut(b)]
}

const pair = (k: string, before: unknown, after: unknown): string => {
  if (typeof before === 'string' && typeof after === 'string' && k !== 'horizon') {
    const [x, y] = changedSpan(before, after)
    return `"${x}" to "${y}"`
  }
  return `${nice(k, before)} to ${nice(k, after)}`
}

/** The cards a change's operations touch, as node ids: an item's card, a plan's horizon, the product for its own fields and its material. */
export function cardsTouched(productId: string, changes: Change[]): string[] {
  const out = new Set<string>()
  for (const c of changes) for (const op of c.ops) {
    switch (op.op) {
      case 'item.create': out.add(itemId(op.item.id)); break
      case 'item.update': out.add(itemId(op.id)); break
      case 'plan.set': { const hz = op.after?.horizon ?? op.before?.horizon; if (hz) out.add(horizonNodeId(productId, hz)); break }
      case 'source.add': case 'source.groomed': case 'product.update': out.add(productNodeId(productId)); break
    }
  }
  return [...out]
}

/** One short line per thing an op changed. */
export function describeOp(op: Op, st: ProductState): string[] {
  const title = (id: string) => st.items.find(i => i.id === id)?.title ?? id
  switch (op.op) {
    case 'item.create': return [`added ${op.item.kind} "${clip(op.item.title)}" to ${horizonName(op.item.horizon)}`]
    case 'item.update': {
      const keys = Object.keys(op.after).filter(k => k !== 'rank' || Object.keys(op.after).length === 1)
      return keys.map(k => `${clip(title(op.id), 36)}: ${k} ${pair(k, (op.before as Record<string, unknown>)[k], (op.after as Record<string, unknown>)[k])}`)
    }
    case 'plan.set':
      if (!op.after) return [`${op.before!.horizon} goal removed: ${nice('goal', op.before!.goal)}`]
      return [`${op.after.horizon} goal: ${op.before ? pair('goal', op.before.goal, op.after.goal) : nice('goal', op.after.goal)}`]
    case 'source.add': return [`added ${op.source.kind} "${clip(op.source.title)}"`]
    case 'source.groomed': return [`read ${op.sourceIds.length} ${op.sourceIds.length === 1 ? 'source' : 'sources'}`]
    case 'product.update': return Object.keys(op.after).map(k => `${k}: ${pair(k, (op.before as Record<string, unknown>)[k], (op.after as Record<string, unknown>)[k])}`)
  }
}

/**
 * What undoing a change does, in words: a change that undoes an undo redoes the first one, so its button
 * says Redo; the label names the change it acts on ("Undo #9: Moved …", "Redo #9: Moved …").
 */
export function undoWords(c: Change, changes: Change[]): { word: 'Undo' | 'Redo'; label: string } {
  let root = c, depth = 0
  for (let x = c; x.undoes != null; depth++) {
    const prev = changes.find(y => y.seq === x.undoes)
    if (!prev) break
    root = x = prev
  }
  const word = depth % 2 ? 'Redo' : 'Undo'
  return { word, label: `${word} #${root.seq}: ${root.reason}` }
}

function undoButton(ctx: Ctx, productId: string, c: Change, state: ProductState) {
  // Material added or read stays: a change of nothing else has nothing to undo, and the server refuses it.
  if (!invert(c).length) return h('span', { class: 'muted', 'data-act': 'kept' }, 'Material is kept')
  const { word, label } = undoWords(c, state.changes)
  return h('button', { class: 'quiet small', type: 'button', 'data-act': 'undo', 'aria-label': label, title: label, onclick: () => void ctx.undo(productId, c.seq) }, word)
}

export interface LogEntry { productId: string; productName: string; change: Change; state: ProductState }

export function renderLog(root: HTMLElement, ctx: Ctx, entries: LogEntry[], showProduct: boolean) {
  clear(root)
  if (!entries.length) { root.append(h('p', { class: 'muted' }, 'No changes yet. Edits by you and by the groomer are listed here.')); return }
  root.append(h('ol', { class: 'log' }, ...entries.map(({ productId, productName, change: c, state }) => {
    const undone = c.undoneBy != null
    return h('li', { class: `change${undone ? ' undone' : ''}`, 'data-seq': c.seq, 'data-product': productId, tabindex: -1 },
      h('div', { class: 'change-head' },
        h('span', { class: `actor ${c.actor}` }, c.actor === 'groomer' ? 'Groomer' : 'You'),
        h('span', { class: 'muted' }, `#${c.seq}, ${when(c.at)}`),
        showProduct && h('span', { class: 'chip' }, productName)),
      h('p', { class: 'reason' }, c.reason),
      h('ul', { class: 'diff' }, ...c.ops.flatMap(op => describeOp(op, state)).map(l => h('li', null, l))),
      h('div', { class: 'change-foot' },
        c.undoes != null ? h('span', { class: 'muted' }, `Undoes #${c.undoes}`) : null,
        undone ? h('span', { class: 'muted' }, `Undone by #${c.undoneBy}`) : undoButton(ctx, productId, c, state)))
  })))
}
