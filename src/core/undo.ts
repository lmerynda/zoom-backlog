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
