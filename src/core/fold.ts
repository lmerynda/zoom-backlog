import type {
  Change, HorizonPlan, Op, Product, ProductState, ProductSummary, Source, SourceId, SourceMeta,
} from './types.ts'

export function emptyState(product: Product): ProductState {
  return { product, items: [], plans: { week: null, month: null }, sources: [], changes: [] }
}

function metaOf(source: Source): SourceMeta {
  const { lines, ...rest } = source
  return { ...rest, lineCount: lines.length, groomed: false }
}

function planFor(op: Extract<Op, { op: 'plan.set' }>): HorizonPlan['horizon'] {
  const plan = op.after ?? op.before
  if (!plan) throw new Error('plan.set with neither before nor after')
  return plan.horizon
}

// Applies one op. The ops of a stored change were validated when it was appended, so a missing id here
// means the log is corrupt and throwing is right.
export function applyOp(state: ProductState, op: Op): ProductState {
  switch (op.op) {
    case 'product.update':
      return { ...state, product: { ...state.product, ...op.after } }
    case 'source.add':
      return { ...state, sources: [...state.sources, metaOf(op.source)] }
    case 'item.create':
      return { ...state, items: [...state.items, op.item] }
    case 'item.update': {
      if (!state.items.some(i => i.id === op.id)) throw new Error(`item.update of unknown item ${op.id}`)
      return { ...state, items: state.items.map(i => (i.id === op.id ? { ...i, ...op.after } : i)) }
    }
    case 'plan.set':
      return { ...state, plans: { ...state.plans, [planFor(op)]: op.after } }
    case 'source.groomed': {
      const ids = new Set<SourceId>(op.sourceIds)
      return { ...state, sources: state.sources.map(s => (ids.has(s.id) ? { ...s, groomed: true } : s)) }
    }
    default: {
      const unreachable: never = op
      throw new Error(`unknown op ${JSON.stringify(unreachable)}`)
    }
  }
}

export function apply(state: ProductState, change: Change): ProductState {
  const next = change.ops.reduce(applyOp, state)
  const changes = state.changes.map(c => (c.seq === change.undoes ? { ...c, undoneBy: change.seq } : c))
  return { ...next, changes: [...changes, { ...change, undoneBy: null }] }
}

export function fold(product: Product, changes: readonly Change[]): ProductState {
  return changes.reduce(apply, emptyState(product))
}

// Full sources (with lines) are not part of ProductState; the server rebuilds them from the same log.
export function sourcesFrom(changes: readonly Change[]): Map<SourceId, Source> {
  const sources = new Map<SourceId, Source>()
  for (const change of changes) for (const op of change.ops) if (op.op === 'source.add') sources.set(op.source.id, op.source)
  return sources
}

export function summarize(state: ProductState): ProductSummary {
  const last = state.changes[state.changes.length - 1]
  return {
    product: state.product,
    weekGoal: state.plans.week?.goal ?? null,
    monthGoal: state.plans.month?.goal ?? null,
    openItems: state.items.filter(i => i.kind === 'item' && i.status === 'open').length, // as the map's tally: an epic groups items
    ungroomedSources: state.sources.filter(s => !s.groomed).length,
    lastChangeAt: last ? last.at : null,
  }
}
