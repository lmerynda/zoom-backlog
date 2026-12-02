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
