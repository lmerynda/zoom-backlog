// A groom pass read as one story: its changes grouped by run id, summed up in a few plain lines, each change with what
// undoing it would affect; and the log folded back to before a pass, or a week, to replay it step by step.
// Pure: no DOM. The change log (ui/changes.ts), the live run watch (ui/passlive.ts) and the replay (ui/replay.ts) read it.
import type { Change, Evidence, Horizon, Item, Op, ProductState, Status } from '../core/types.ts'
import type { Deps } from '../core/deps.ts'
import { apply, emptyState } from '../core/fold.ts'
import { dayText, horizonName } from '../core/horizon.ts'
import { invert, undoRoot } from '../core/undo.ts'
import type { Fold } from './changes.ts'

/** What one op did, as a fact a summary counts and a line names. */
export type Fact =
  | { k: 'add'; kind: Item['kind']; title: string; horizon: Horizon; id: string }
  | { k: 'move'; title: string; to: Horizon; id: string }
  | { k: 'rename'; from: string; to: string; id: string }
  | { k: 'status'; title: string; to: Status; id: string }
  | { k: 'unblock'; title: string; n: number; id: string }
  | { k: 'block'; title: string; n: number; id: string }
  | { k: 'reword'; title: string; id: string }
  | { k: 'plan'; horizon: 'week' | 'month'; goal: string | null; first: boolean }
  | { k: 'material'; title: string; lines: number }
  | { k: 'read'; n: number }
  | { k: 'product' }

/** The title an item had in `st`, else its id. */
const titleIn = (st: ProductState, id: string) => st.items.find(i => i.id === id)?.title ?? id

/** The facts of one op, its items named as `st` names them (the state the op was made on, or any later one). */
export function factsOf(op: Op, st: ProductState): Fact[] {
  switch (op.op) {
    case 'item.create': return [{ k: 'add', kind: op.item.kind, title: op.item.title, horizon: op.item.horizon, id: op.item.id }]
    case 'item.update': {
      const a = op.after, b = op.before, title = a.title ?? b.title ?? titleIn(st, op.id), out: Fact[] = []
      if (a.status && a.status !== b.status) out.push({ k: 'status', title, to: a.status, id: op.id })
      if (a.horizon && a.horizon !== b.horizon) out.push({ k: 'move', title, to: a.horizon, id: op.id })
      if (a.title != null && b.title != null && a.title !== b.title) out.push({ k: 'rename', from: b.title, to: a.title, id: op.id })
      if (a.blockedBy && b.blockedBy) {
        const gone = b.blockedBy.filter(x => !a.blockedBy!.includes(x)).length, added = a.blockedBy.filter(x => !b.blockedBy!.includes(x)).length
        if (gone) out.push({ k: 'unblock', title, n: gone, id: op.id })
        if (added) out.push({ k: 'block', title, n: added, id: op.id })
      }
      // A quote added or taken away is counted in the pass's cited lines, not as a rewording.
      if (a.summary != null || a.parentId !== undefined) out.push({ k: 'reword', title, id: op.id })
      return out
    }
    case 'plan.set': {
      const plan = op.after ?? op.before!
      return [{ k: 'plan', horizon: plan.horizon, goal: op.after?.goal ?? null, first: !op.before }]
    }
    case 'source.add': return [{ k: 'material', title: op.source.title, lines: op.source.lines.length }]
    case 'source.groomed': return [{ k: 'read', n: op.sourceIds.length }]
    case 'product.update': return [{ k: 'product' }]
  }
}

/** Whether a change is the groomer's in a pass (has a run id). */
export const passOf = (c: Change): string | null => (c.actor === 'groomer' && c.runId ? c.runId : null)

/** A groom pass as the log shows it: its rows (each a change with its undos folded in), oldest first. */
export interface Pass { productId: string; productName: string; runId: string; folds: Fold[]; state: ProductState }

/** The log's rows: a pass of two or more changes as one card, every other change (yours, a lone groomer change) as itself. */
export type Row = { kind: 'one'; fold: Fold } | { kind: 'pass'; pass: Pass }

/**
 * Groups the log's rows (newest first, as foldLog gives them) by pass: a pass's rows are gathered into one card where its
 * newest row stands, even with your own changes made between them; a pass of a single change stays a row.
 */
export function groupRows(folds: Fold[]): Row[] {
  const groups = new Map<string, Fold[]>()
  const key = (f: Fold) => { const r = passOf(f.root); return r == null ? null : `${f.productId}\u0000${r}` }
  for (const f of folds) { const k = key(f); if (k != null) groups.set(k, [...(groups.get(k) ?? []), f]) }
  const out: Row[] = [], seen = new Set<string>()
  for (const f of folds) {
    const k = key(f), g = k != null ? groups.get(k)! : null
    if (!g || g.length < 2) { out.push({ kind: 'one', fold: f }); continue }
    if (seen.has(k!)) continue
    seen.add(k!)
    const folds = [...g].sort((a, b) => a.root.seq - b.root.seq)
    out.push({ kind: 'pass', pass: { productId: f.productId, productName: f.productName, runId: passOf(f.root)!, folds, state: f.state } })
  }
  return out
}

/** Whether a row's change stands undone now: an odd number of undos and redos followed it. */
export const isUndone = (f: Pick<Fold, 'chain'>) => f.chain.length % 2 === 1

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const into = (h: Horizon) => (h === 'week' || h === 'month' ? `into ${horizonName(h)}` : `to ${horizonName(h)}`)

/** A pass's editorial summary: a heading and a few counted lines, from what is still in effect, then what needs you. */
export interface Summary { heading: string; lines: string[]; attention: string[] }

/**
 * Sums up changes (each with its facts) in a few lines: "3 commitments moved into This week", "1 dependency resolved",
 * "This week's goal set"; what was undone since is counted on its own line. `attention`: the cards it touched that are
 * open and still wait on open work in any product, as `deps` (Backlog.deps, the live graph) reads it.
 */
export function summarize(folds: Fold[], now: ProductState, productName: string, deps: Deps, arriving = false): Summary {
  const live = folds.filter(f => !isUndone(f)), undone = folds.length - live.length
  const facts = live.flatMap(f => f.root.ops.flatMap(op => factsOf(op, f.state)))
  const lines: string[] = []
  const count = (k: Fact['k']) => facts.filter(f => f.k === k)
  const adds = count('add') as Extract<Fact, { k: 'add' }>[]
  const items = adds.filter(a => a.kind === 'item').length, epics = adds.length - items
  if (adds.length) lines.push(`${[items && plural(items, 'item'), epics && plural(epics, 'epic')].filter(Boolean).join(' and ')} added`)
  const moves = count('move') as Extract<Fact, { k: 'move' }>[]
  const byTo = new Map<Horizon, number>()
  for (const m of moves) byTo.set(m.to, (byTo.get(m.to) ?? 0) + 1)
  for (const [to, n] of byTo) lines.push(`${plural(n, to === 'week' || to === 'month' ? 'commitment' : 'item')} moved ${into(to)}`)
  const status = count('status') as Extract<Fact, { k: 'status' }>[]
  for (const [to, words] of [['done', 'marked done'], ['dropped', 'dropped'], ['open', 'reopened']] as const) {
    const n = status.filter(s => s.to === to).length
    if (n) lines.push(`${plural(n, 'item')} ${words}`)
  }
  const unblocked = (count('unblock') as Extract<Fact, { k: 'unblock' }>[]).reduce((s, f) => s + f.n, 0)
  if (unblocked) lines.push(`${plural(unblocked, 'dependency', 'dependencies')} resolved`)
  const blocked = (count('block') as Extract<Fact, { k: 'block' }>[]).reduce((s, f) => s + f.n, 0)
  if (blocked) lines.push(`${plural(blocked, 'dependency', 'dependencies')} added`)
  const renamed = count('rename').length, reworded = count('reword').length
  if (renamed) lines.push(`${plural(renamed, 'item')} renamed`)
  if (reworded) lines.push(`${plural(reworded, 'item')} reworded`)
  for (const p of count('plan') as Extract<Fact, { k: 'plan' }>[]) lines.push(`${horizonName(p.horizon)}'s goal ${p.goal == null ? 'removed' : p.first ? 'set' : 'changed'}`)
  if (undone) lines.push(`${plural(undone, 'change')} since undone`)
  const touched = new Set(facts.flatMap(f => ('id' in f ? [f.id] : [])))
  const waiting = now.items.filter(i => touched.has(i.id) && deps.standing(now.product.id, i.id).waitsOn.length > 0)
  const attention = waiting.length ? [`${plural(waiting.length, 'card')} it touched still ${waiting.length === 1 ? 'waits' : 'wait'} on open work`] : []
  return { heading: `${productName} ${arriving ? 'is being' : 'has been'} updated`, lines, attention }
}

/** One "+" line of a pass card: where or what (This week, → This month, Renamed), the card or goal, and whether undone. */
export interface PlusLine { label: string; text: string; more: number; undone: boolean; kept: boolean }

/** A change's "+" line: its first fact, the rest counted. Material read or added is `kept`: undo never removes it. */
export function plusLine(f: Fold): PlusLine {
  const facts = f.root.ops.flatMap(op => factsOf(op, f.state))
  const first = facts.find(x => x.k !== 'read' && x.k !== 'material') ?? facts[0]
  const more = Math.max(0, facts.length - 1), undone = isUndone(f)
  const line = (label: string, text: string, kept = false): PlusLine => ({ label, text, more, undone, kept })
  if (!first) return line('Change', f.root.reason)
  switch (first.k) {
    case 'add': return line(horizonName(first.horizon), first.title)
    case 'move': return line(`→ ${horizonName(first.to)}`, first.title)
    case 'rename': return line('Renamed', first.to)
    case 'status': return line(first.to === 'done' ? 'Done' : first.to === 'dropped' ? 'Dropped' : 'Reopened', first.title)
    case 'unblock': return line('Unblocked', first.title)
    case 'block': return line('Now waits', first.title)
    case 'reword': return line('Reworded', first.title)
    case 'plan': return line(`${first.horizon === 'week' ? 'Week' : 'Month'} goal`, first.goal ?? 'removed')
    case 'material': return line('Material', `${first.title} · ${plural(first.lines, 'line')}`, true)
    case 'read': return line('Read', plural(first.n, 'source'), true)
    case 'product': return line('Product', f.root.reason)
  }
}

/** The evidence an op cites. */
const citesOf = (op: Op): Evidence[] =>
  op.op === 'item.create' ? op.item.evidence : op.op === 'item.update' ? op.after.evidence ?? [] : op.op === 'plan.set' ? op.after?.evidence ?? [] : []

/** How many distinct source lines the changes cite. */
export function citedLines(changes: Change[]): number {
  const lines = new Set<string>()
  for (const c of changes) for (const op of c.ops) for (const e of citesOf(op)) for (let l = e.from; l <= e.to; l++) lines.add(`${e.sourceId}:${l}`)
  return lines.size
}

/** The sources a pass read or added: material, which undo never removes. */
export function keptMaterial(changes: Change[], st: ProductState): string[] {
  const out: string[] = []
  for (const c of changes) for (const op of c.ops) {
    if (op.op === 'source.add') out.push(`${op.source.title} (${plural(op.source.lines.length, 'line')})`)
    if (op.op === 'source.groomed') for (const id of op.sourceIds) { const s = st.sources.find(x => x.id === id); out.push(s ? `${s.title} (${plural(s.lineCount, 'line')})` : id) }
  }
  return out
}

/**
 * What undoing `tip` (the newest step of a change: the change, or its last undo or redo) would do, in plain words, as
 * `st` stands now: '"Display next arrival" is dropped from This week', 'This week's goal goes back to "…"'. Ends with
 * what it leaves: material, and later changes to the same cards still in effect. Empty when there is nothing to undo.
 */
export function undoEffect(tip: Change, st: ProductState): string[] {
  const ops = invert(tip)
  if (!ops.length) return []
  const item = (id: string) => st.items.find(i => i.id === id)
  const q = (s: string) => `"${s}"`
  const redo = undoRoot(tip, st.changes).depth % 2 === 1
  const out: string[] = []
  for (const op of ops) {
    if (op.op === 'item.update') {
      const it = item(op.id), name = q(it?.title ?? op.id), a = op.after, b = op.before
      if (a.status === 'dropped') out.push(`${name} is dropped${it && it.status === 'open' ? ` from ${horizonName(it.horizon)}` : ''}`)
      else if (a.status === 'open') out.push(`${name} ${b.status === 'done' ? 'reopens' : `comes back to ${horizonName(a.horizon ?? it?.horizon ?? 'later')}`}`)
      else if (a.status === 'done') out.push(`${name} is marked done again`)
      if (a.horizon && a.horizon !== b.horizon) out.push(`${name} ${redo ? 'moves again' : 'goes back'} to ${horizonName(a.horizon)}`)
      if (a.title != null && b.title != null) out.push(`${q(b.title)} is renamed ${redo ? '' : 'back '}to ${q(a.title)}`)
      if (a.blockedBy && b.blockedBy) {
        const more = a.blockedBy.length - b.blockedBy.length
        if (more > 0) out.push(`${name} waits on ${plural(more, 'item')} again`)
        else if (more < 0) out.push(`${name} stops waiting on ${plural(-more, 'item')}`)
      }
      if (a.summary != null) out.push(`${name}'s summary ${redo ? 'is reworded again' : 'goes back'}`)
      if (a.evidence && b.evidence && a.evidence.length !== b.evidence.length) {
        const n = a.evidence.length - b.evidence.length
        out.push(n > 0 ? `${name} gets ${plural(n, 'quote')} back` : `${name} loses the ${plural(-n, 'quote')} it gained`)
      }
    } else if (op.op === 'plan.set') {
      const plan = op.after ?? op.before!
      out.push(op.after ? `${horizonName(plan.horizon)}'s goal ${redo ? 'is' : 'goes back to'} ${q(op.after.goal)}` : `${horizonName(plan.horizon)}'s goal is removed`)
    } else if (op.op === 'product.update') out.push(`the product's ${Object.keys(op.after).join(' and ')} ${redo ? 'changes again' : 'goes back'}`)
  }
  if (tip.ops.some(op => op.op === 'source.add' || op.op === 'source.groomed')) out.push('its material stays')
  // Later changes to the same cards, still in effect, are not reversed with it.
  const { root } = undoRoot(tip, st.changes), chain = new Set<number>([root.seq])
  for (let c: Change | undefined = root; c?.undoneBy != null;) { chain.add(c.undoneBy); c = st.changes.find(x => x.seq === c!.undoneBy) }
  const ids = new Set(root.ops.flatMap(op => (op.op === 'item.create' ? [op.item.id] : op.op === 'item.update' ? [op.id] : [])))
  const later = st.changes.filter(c => c.seq > root.seq && !chain.has(c.seq) && c.undoneBy == null && c.undoes == null && c.ops.some(op => op.op === 'item.update' && ids.has(op.id)))
  if (later.length) out.push(`${plural(later.length, 'later change')} to ${ids.size === 1 ? 'it' : 'these cards'} ${later.length === 1 ? 'stays' : 'stay'}`)
  return out
}

/**
 * The groom pass that read sources `sourceIds` most recently (a change of a run that marks one of them groomed): its
 * changes' seqs in log order, what the story's Review changes replays; [] when no pass read them.
 */
export function passReading(st: ProductState, sourceIds: string[]): number[] {
  const read = [...st.changes].reverse().find(c => passOf(c) && c.undoneBy == null && c.ops.some(op => op.op === 'source.groomed' && op.sourceIds.some(s => sourceIds.includes(s))))
  const run = read ? passOf(read) : null
  return run ? st.changes.filter(c => passOf(c) === run).map(c => c.seq).sort((a, b) => a - b) : []
}

/** A replay: the product as it stood before, then one step per change, each with the product as that change left it. */
export interface Replay { productId: string; title: string; before: ProductState; steps: { change: Change; state: ProductState }[] }

/**
 * Folds the log of `st` to just before its first change in `seqs`, then steps through those changes in order; a change
 * made between two of them by someone else is folded into the step before it, so every step is the log as it was.
 */
export function replayOf(st: ProductState, seqs: number[], title: string): Replay {
  const want = new Set(seqs), changes = [...st.changes].sort((a, b) => a.seq - b.seq)
  const firstAt = changes.findIndex(c => want.has(c.seq))
  let s = emptyState(st.product)
  const strip = (c: Change): Change => ({ ...c, undoneBy: null })
  for (const c of changes.slice(0, Math.max(0, firstAt))) s = apply(s, strip(c))
  const before = s, steps: Replay['steps'] = []
  if (firstAt < 0) return { productId: st.product.id, title, before, steps }
  // What came after the last step is not part of the replay: the last step shows the log as that change left it.
  const end = Math.max(...seqs)
  for (const c of changes.slice(firstAt)) {
    if (c.seq > end) break
    s = apply(s, strip(c))
    if (want.has(c.seq)) steps.push({ change: st.changes.find(x => x.seq === c.seq)!, state: s })
    else steps[steps.length - 1].state = s
  }
  return { productId: st.product.id, title, before, steps }
}

/** A pass's replay: the log just before the pass, then each of its changes. */
export function passReplay(p: Pass): Replay {
  return replayOf(p.state, p.folds.map(f => f.root.seq), `${p.productName}: groom pass`)
}

/** The last `days` days (to `now`, ms) of a product's changes, replayed: Friday's rewind. */
export function rewindReplay(st: ProductState, now: number, days = 7): Replay {
  const since = now - days * 864e5
  const seqs = st.changes.filter(c => Date.parse(c.at) >= since).map(c => c.seq)
  return replayOf(st, seqs, `${st.product.name}: the last ${days} days`)
}

/**
 * Every product as it stood when replay `r` begins: its own product as the replay folds it (`r.before`), every other one
 * folded to its changes made before the replay's first. The graph a rewind reads "what waited then" from.
 */
export function statesBefore(r: Replay, states: Iterable<ProductState>): ProductState[] {
  const first = r.steps[0]?.change.at
  return [...states].map(st => {
    if (st.product.id === r.productId) return r.before
    if (first == null) return st
    let s = emptyState(st.product)
    for (const c of [...st.changes].sort((a, b) => a.seq - b.seq)) if (c.at < first) s = apply(s, { ...c, undoneBy: null })
    return s
  })
}

/**
 * What a rewind ends on, as a short editorial sequence (Astra 6.3 review 2, rank 16): what the team finished, what it
 * committed to, what became possible, and what is still waiting; then what else is outstanding. Work first recorded as
 * already done (an item created done: its finishing day is unknown) is kept apart from work finished in the week.
 */
export interface Rewind {
  /** Items marked done in the window and still done. */
  finished: string[]
  /** Items the window first recorded as already done, still done: finished at some unknown time, not this week's work. */
  recorded: string[]
  /** Items added to or moved into This week or This month in the window, still there and open. */
  committed: string[]
  /** Open commitments that waited on open work when the window began and wait on nothing open now. */
  possible: string[]
  /** Open commitments waiting on open work now, each with what it waits on. */
  waiting: string[]
  /** Anything else to decide: a plan whose window has ended, material the groomer has not read. */
  also: string[]
  changes: number; byGroomer: number; byYou: number
}

/**
 * The rewind's closing summary, from the replay's changes and the product as it is now (`now`, `today` an ISO date).
 * `deps` is the live graph (Backlog.deps), `before` the graph as the window began (statesBefore): a blocker in another
 * product is named with its product, and counts in both.
 */
export function rewindSummary(r: Replay, now: ProductState, today: string, deps: Deps, before: Deps): Rewind {
  const live = r.steps.map(s => s.change).filter(c => c.undoneBy == null && c.undoes == null)
  const pid = now.product.id, item = (id: string) => now.items.find(i => i.id === id)
  const finished = new Set<string>(), recorded = new Set<string>(), committed = new Set<string>()
  for (const c of live) for (const op of c.ops) {
    if (op.op === 'item.update' && op.after.status === 'done' && item(op.id)?.status === 'done') finished.add(op.id)
    if (op.op === 'item.create' && op.item.status === 'done' && item(op.item.id)?.status === 'done') recorded.add(op.item.id)
    const id = op.op === 'item.create' ? op.item.id : op.op === 'item.update' && op.after.horizon ? op.id : null
    const it = id ? item(id) : undefined
    if (it && it.kind === 'item' && it.status === 'open' && (it.horizon === 'week' || it.horizon === 'month')) committed.add(it.id)
  }
  // Created done and then reopened and finished again in the week is this week's work.
  for (const id of finished) recorded.delete(id)
  const possible: string[] = [], waiting: string[] = []
  for (const it of now.items) {
    if (it.status !== 'open' || it.kind !== 'item' || (it.horizon !== 'week' && it.horizon !== 'month')) continue
    const waits = deps.standing(pid, it.id).waitsOn
    if (waits.length) waiting.push(`"${it.title}" waits on ${waits.map(w => `"${w.it.title}"${w.st.product.id === pid ? '' : ` in ${w.st.product.name}`}`).join(' and ')}`)
    else if (before.standing(pid, it.id).waitsOn.length) possible.push(it.title)
  }
  const also: string[] = []
  for (const p of [now.plans.week, now.plans.month]) if (p && p.to < today) also.push(`${horizonName(p.horizon)}'s plan ended ${dayText(p.to)}, with no newer goal yet`)
  const unread = now.sources.filter(s => !s.groomed)
  if (unread.length) also.push(`${plural(unread.length, 'source')} not yet read by the groomer`)
  const steps = r.steps.map(s => s.change)
  const titles = (ids: Set<string>) => [...ids].map(id => item(id)!.title)
  return {
    finished: titles(finished), recorded: titles(recorded), committed: titles(committed), possible, waiting, also,
    changes: steps.length,
    byGroomer: steps.filter(c => c.actor === 'groomer').length,
    byYou: steps.filter(c => c.actor === 'user').length,
  }
}

