import type { Change, Op } from './types.ts'

function invertOp(op: Op): Op | null {
  switch (op.op) {
    case 'product.update':
      return { op: 'product.update', before: op.after, after: op.before }
    case 'item.update':
      return { op: 'item.update', id: op.id, before: op.after, after: op.before }
    case 'item.create':
      // Items are never deleted; undoing a creation drops the item.
      return { op: 'item.update', id: op.item.id, before: { status: op.item.status }, after: { status: 'dropped' } }
    case 'plan.set':
      return { op: 'plan.set', before: op.after, after: op.before }
    case 'source.add':
    case 'source.groomed':
      return null
    default: {
      const unreachable: never = op
      throw new Error(`unknown op ${JSON.stringify(unreachable)}`)
    }
  }
}

// Ops that undo `change`, last first; empty when nothing in it can be undone.
export function invert(change: Change): Op[] {
  const inverse: Op[] = []
  for (const op of [...change.ops].reverse()) {
    const inv = invertOp(op)
    if (inv) inverse.push(inv)
  }
  return inverse
}

/** The change a chain of undos starts from, and how many undos stand between it and `c` (0: `c` is that change). */
export function undoRoot(c: Change, changes: Change[]): { root: Change; depth: number } {
  let root = c, depth = 0
  while (root.undoes != null) {
    const prev = changes.find(x => x.seq === root.undoes)
    if (!prev) break
    root = prev
    depth++
  }
  return { root, depth }
}

/**
 * The log line of a change that undoes `target`: "Undo of change 11: Renamed …", and for undoing an undo
 * "Redo of change 11: Renamed …", always naming the first change and its reason, never a nested chain.
 * The server and the fake server both write it.
 */
export function undoReason(target: Change, changes: Change[]): string {
  const { root, depth } = undoRoot(target, changes)
  return `${depth % 2 ? 'Redo' : 'Undo'} of change ${root.seq}: ${root.reason}`
}

/**
 * The change Ctrl+Z undoes among the user's own changes in `logs` (each product's changes, oldest first): the latest
 * one still in effect that does something (an edit, or a redo of one), skipping material, which has nothing to undo.
 * With `redo` (Ctrl+Shift+Z), the latest of the user's undos still in effect made since their last new change, whose
 * undoing redoes what it undid. Null when there is nothing to act on.
 */
export function keyUndoTarget(logs: { productId: string; changes: Change[] }[], redo: boolean): { productId: string; seq: number } | null {
  const mine = logs.flatMap(l => l.changes.filter(c => c.actor === 'user').map(c => ({ productId: l.productId, c, depth: undoRoot(c, l.changes).depth })))
  const later = (a: { c: Change }, b: { c: Change }) => a.c.at.localeCompare(b.c.at) || a.c.seq - b.c.seq
  const latest = <T extends { c: Change }>(xs: T[]) => xs.reduce<T | null>((b, x) => (!b || later(x, b) > 0 ? x : b), null)
  const live = mine.filter(m => m.c.undoneBy == null && invert(m.c).length > 0)
  if (!redo) {
    const t = latest(live.filter(m => m.depth % 2 === 0))
    return t && { productId: t.productId, seq: t.c.seq }
  }
  const fresh = latest(mine.filter(m => m.c.undoes == null))
  const t = latest(live.filter(m => m.depth % 2 === 1 && (!fresh || later(m, fresh) > 0)))
  return t && { productId: t.productId, seq: t.c.seq }
}
