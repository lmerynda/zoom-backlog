import type {
  ChangeRequest, Evidence, HorizonPlan, Item, ItemFields, Op, ProductFields, ProductState, Source, SourceId,
} from './types.ts'
import { isHorizon } from './horizon.ts'
import { targetOf } from './deps.ts'

export interface Refusal { status: 409 | 422; reason: string }
export type Result<T> = { ok: true; value: T } | ({ ok: false } & Refusal)

class Refuse extends Error {
  status: 409 | 422
  constructor(status: 409 | 422, reason: string) { super(reason); this.status = status }
}
const bad = (reason: string): never => { throw new Refuse(422, reason) }
const stale = (reason: string): never => { throw new Refuse(409, reason) }

function guarded<T>(fn: () => T): Result<T> {
  try {
    return { ok: true, value: fn() }
  } catch (e) {
    if (e instanceof Refuse) return { ok: false, status: e.status, reason: e.message }
    throw e
  }
}

const STATUSES = ['open', 'done', 'dropped']
const ACTORS = ['groomer', 'user']
const ITEM_KINDS = ['epic', 'item']
const ITEM_FIELD_KEYS: (keyof ItemFields)[] = ['parentId', 'kind', 'title', 'summary', 'horizon', 'status', 'rank', 'blockedBy', 'evidence']
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/
/** A blockedBy entry: an item id of the same product, or `<productId>/<itemId>` for another product's (core/deps.ts). */
const REF_PATTERN = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)?[a-z0-9][a-z0-9-]{1,39}$/

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

function obj(v: unknown, what: string): Obj {
  return isObj(v) ? v : bad(`${what} must be an object`)
}
function text(v: unknown, what: string): string {
  return isText(v) ? v : bad(`${what} must be a non-empty string`)
}
function oneOf<T extends string>(v: unknown, allowed: readonly string[], what: string): T {
  return typeof v === 'string' && allowed.includes(v) ? (v as T) : bad(`${what} must be one of ${allowed.join(', ')} (got ${JSON.stringify(v)})`)
}
export function isoDate(v: unknown, what: string): string {
  const s = text(v, what)
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)
  return ok ? s : bad(`${what} must be a real YYYY-MM-DD date (got ${JSON.stringify(v)})`)
}
function idList(v: unknown, what: string): string[] {
  if (!Array.isArray(v) || !v.every(x => typeof x === 'string')) return bad(`${what} must be an array of ids`)
  return v as string[]
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]))
  if (isObj(a) && isObj(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(k => k in b && deepEqual(a[k], b[k]))
  }
  return false
}

// ---- shape parsing: untrusted JSON to typed values -------------------------------------------------

function parseEvidence(v: unknown, what: string): Evidence {
  const e = obj(v, what)
  const from = e.from, to = e.to
  if (!Number.isInteger(from) || !Number.isInteger(to)) bad(`${what}: from and to must be integers`)
  if (typeof e.quote !== 'string') bad(`${what}: quote must be a string`)
  return { sourceId: text(e.sourceId, `${what}.sourceId`), from: from as number, to: to as number, quote: e.quote as string }
}
function parseEvidenceList(v: unknown, what: string): Evidence[] {
  if (!Array.isArray(v)) return bad(`${what} must be an array`)
  return v.map((e, i) => parseEvidence(e, `${what}[${i}]`))
}

function parseField(key: keyof ItemFields, v: unknown, what: string): unknown {
  switch (key) {
    case 'parentId': return v === null ? null : text(v, `${what}.parentId`)
    case 'kind': return oneOf(v, ITEM_KINDS, `${what}.kind`)
    case 'title': return text(v, `${what}.title`)
    case 'summary': return typeof v === 'string' ? v : bad(`${what}.summary must be a string`)
    case 'horizon': return typeof v === 'string' && isHorizon(v) ? v : bad(`${what}.horizon must be week, month, a quarter such as 2027-Q3, or later`)
    case 'status': return oneOf(v, STATUSES, `${what}.status`)
    case 'rank': return typeof v === 'number' && Number.isFinite(v) ? v : bad(`${what}.rank must be a finite number`)
    case 'blockedBy': {
      const refs = idList(v, `${what}.blockedBy`)
      for (const r of refs) if (!REF_PATTERN.test(r)) bad(`${what}.blockedBy ${JSON.stringify(r)} must be an item id, or <product>/<item id> for another product's item`)
      return refs
    }
    case 'evidence': return parseEvidenceList(v, `${what}.evidence`)
  }
}

function parseFields(v: unknown, what: string): Partial<ItemFields> {
  const o = obj(v, what)
  const out: Obj = {}
  for (const k of Object.keys(o)) {
    if (!(ITEM_FIELD_KEYS as string[]).includes(k)) bad(`${what}: ${k} is not an item field (id and productId never change)`)
    out[k] = parseField(k as keyof ItemFields, o[k], what)
  }
  return out as Partial<ItemFields>
}

function parseItem(v: unknown): Item {
  const o = obj(v, 'item')
  const id = text(o.id, 'item.id')
  if (!ID_PATTERN.test(id)) bad(`item.id ${JSON.stringify(id)} must be lowercase letters, digits and dashes (like it-k3j9x2)`)
  const fields: Obj = {}
  for (const k of ITEM_FIELD_KEYS) fields[k] = parseField(k, o[k], 'item')
  return { id, productId: text(o.productId, 'item.productId'), ...(fields as unknown as ItemFields) }
}

function parsePlan(v: unknown, what: string): HorizonPlan {
  const o = obj(v, what)
  return {
    horizon: oneOf(o.horizon, ['week', 'month'], `${what}.horizon`),
    goal: text(o.goal, `${what}.goal`),
    from: isoDate(o.from, `${what}.from`),
    to: isoDate(o.to, `${what}.to`),
    evidence: parseEvidenceList(o.evidence, `${what}.evidence`),
  }
}

function parseProductFields(v: unknown, what: string): Partial<ProductFields> {
  const o = obj(v, what)
  const out: Partial<ProductFields> = {}
  for (const k of Object.keys(o)) {
    if (k !== 'name' && k !== 'vision') bad(`${what}: ${k} is not a product field`)
    out[k as 'name' | 'vision'] = text(o[k], `${what}.${k}`)
  }
  return out
}

function parseOp(v: unknown, i: number): Op {
  const at = `ops[${i}]`
  const o = obj(v, at)
  switch (o.op) {
    case 'product.update':
      return { op: 'product.update', before: parseProductFields(o.before, `${at}.before`), after: parseProductFields(o.after, `${at}.after`) }
    case 'item.create':
      return { op: 'item.create', item: parseItem(o.item) }
    case 'item.update':
      return { op: 'item.update', id: text(o.id, `${at}.id`), before: parseFields(o.before, `${at}.before`), after: parseFields(o.after, `${at}.after`) }
    case 'plan.set':
      return {
        op: 'plan.set',
        before: o.before === null ? null : parsePlan(o.before, `${at}.before`),
        after: o.after === null ? null : parsePlan(o.after, `${at}.after`),
      }
    case 'source.groomed':
      return { op: 'source.groomed', sourceIds: idList(o.sourceIds, `${at}.sourceIds`) }
    case 'source.add':
      return bad(`${at}: sources are added through POST /api/products/:id/sources, not through changes`)
    default:
      return bad(`${at}.op ${JSON.stringify(o.op)} is unknown`)
  }
}

// Boundary parse of what a client POSTs to /changes.
export function parseChangeRequest(body: unknown): Result<ChangeRequest> {
  return guarded(() => {
    const o = obj(body, 'change')
    if (!Array.isArray(o.ops) || o.ops.length === 0) bad('ops must be a non-empty array')
    return {
      actor: oneOf(o.actor, ACTORS, 'actor'),
      runId: o.runId === null || o.runId === undefined ? null : text(o.runId, 'runId'),
      reason: text(o.reason, 'reason'),
      ops: (o.ops as unknown[]).map(parseOp),
    }
  })
}

// ---- semantic checks against current state ---------------------------------------------------------

function checkEvidence(sources: ReadonlyMap<SourceId, Source>, ev: Evidence, what: string): void {
  const source = sources.get(ev.sourceId)
  if (!source) return bad(`${what}: unknown source ${ev.sourceId}`)
  const lines = source.lines
  if (ev.from < 1 || ev.to < ev.from || ev.to > lines.length) {
    bad(`${what}: lines ${ev.from}..${ev.to} are out of range for ${ev.sourceId} (1..${lines.length})`)
  }
  const trim = (s: string) => s.replace(/\s+$/, '')
  const actual = lines.slice(ev.from - 1, ev.to).map(trim).join('\n')
  const claimed = ev.quote.split(/\r\n|\r|\n/).map(trim).join('\n')
  if (actual !== claimed) {
    bad(`${what}: quote does not match ${ev.sourceId} lines ${ev.from}..${ev.to}; the source says ${JSON.stringify(actual)}`)
  }
}

/**
 * A cycle of blockers through `start`, across products: keys are `product/id`, and `blockersOf` gives an item's
 * blockers as keys. Null when there is none.
 */
function findCycle(blockersOf: (key: string) => string[], start: string): string[] | null {
  const path: string[] = []
  const done = new Set<string>()
  const visit = (id: string): string[] | null => {
    const at = path.indexOf(id)
    if (at >= 0) return [...path.slice(at), id]
    if (done.has(id)) return null
    path.push(id)
    for (const dep of blockersOf(id)) {
      const cycle = visit(dep)
      if (cycle) return cycle
    }
    path.pop()
    done.add(id)
    return null
  }
  return visit(start)
}

// `state` already holds the item as it will be after the op.
function checkItem(state: ProductState, sources: ReadonlyMap<SourceId, Source>, others: Others, itemId: string): void {
  const item = state.items.find(i => i.id === itemId)!
  const at = `item ${item.id}`
  if (item.productId !== state.product.id) bad(`${at}: productId ${item.productId} is not ${state.product.id}`)
  if (item.kind === 'epic' && item.parentId !== null) bad(`${at}: an epic cannot have a parent`)
  if (item.parentId !== null) {
    const parent = state.items.find(i => i.id === item.parentId)
    if (!parent) bad(`${at}: parent ${item.parentId} does not exist in ${state.product.id}`)
    else if (parent.kind !== 'epic') bad(`${at}: parent ${item.parentId} is not an epic`)
  }
  if (new Set(item.blockedBy).size !== item.blockedBy.length) bad(`${at}: blockedBy has duplicates`)
  const home = state.product.id
  // Another product's items by its id: what a qualified ref must name, and what the cycle check walks across.
  const itemsOf = (pid: string) => (pid === home ? state.items : others(pid)?.items)
  for (const ref of item.blockedBy) {
    const t = targetOf(home, ref)
    if (t.productId === home && ref.includes('/')) bad(`${at}: blockedBy ${ref} is in ${home} itself: name it ${t.id}`)
    const items = itemsOf(t.productId)
    if (!items) bad(`${at}: blockedBy ${ref}: there is no product ${t.productId}`)
    else if (!items.some(i => i.id === t.id)) bad(`${at}: blockedBy ${ref} does not exist in ${t.productId}`)
  }
  const blockersOf = (key: string) => {
    const t = targetOf(home, key)
    const it = itemsOf(t.productId)?.find(i => i.id === t.id)
    return (it?.blockedBy ?? []).map(r => { const b = targetOf(t.productId, r); return `${b.productId}/${b.id}` })
  }
  const cycle = findCycle(blockersOf, `${home}/${item.id}`)
  if (cycle) bad(`${at}: blockedBy cycle ${cycle.map(k => (k.startsWith(`${home}/`) ? k.slice(home.length + 1) : k)).join(' -> ')}`)
  item.evidence.forEach((ev, i) => checkEvidence(sources, ev, `${at} evidence[${i}]`))
}

function sameKeys(before: object, after: object, at: string): string[] {
  const keys = Object.keys(after)
  if (keys.length === 0) bad(`${at}: after is empty`)
  if (keys.length !== Object.keys(before).length || !keys.every(k => k in before)) bad(`${at}: before and after must name the same fields`)
  return keys
}

/** Another product's state by its id, for a blockedBy that names one of its items; undefined for no such product. */
export type Others = (productId: string) => ProductState | undefined

export interface CheckContext {
  state: ProductState
  /** The other products as they stand now. */
  others: Others
  sources: ReadonlyMap<SourceId, Source>
  applyOp: (state: ProductState, op: Op) => ProductState
}

// Checks ops in order, each against the state the earlier ops leave, so one change can create an epic and
// its items. Returns null when all are acceptable; 409 for a stale `before`, 422 for anything else.
export function checkOps(ctx: CheckContext, ops: readonly Op[], opts: { allowSourceAdd?: boolean } = {}): Refusal | null {
  const outcome = guarded(() => {
    let state = ctx.state
    let sources = ctx.sources
    ops.forEach((op, i) => {
      const at = `ops[${i}] ${op.op}`
      switch (op.op) {
        case 'product.update': {
          for (const k of sameKeys(op.before, op.after, at)) {
            const key = k as 'name' | 'vision'
            if (op.before[key] !== state.product[key]) stale(`${at}: ${key} is now ${JSON.stringify(state.product[key])}, not ${JSON.stringify(op.before[key])}; re-read the product`)
          }
          state = ctx.applyOp(state, op)
          break
        }
        case 'source.add': {
          if (!opts.allowSourceAdd) bad(`${at}: not allowed here`)
          if (state.sources.some(s => s.id === op.source.id)) bad(`${at}: source ${op.source.id} already exists`)
          sources = new Map(sources).set(op.source.id, op.source)
          state = ctx.applyOp(state, op)
          break
        }
        case 'item.create': {
          if (state.items.some(it => it.id === op.item.id)) bad(`${at}: item ${op.item.id} already exists`)
          state = ctx.applyOp(state, op)
          checkItem(state, sources, ctx.others, op.item.id)
          break
        }
        case 'item.update': {
          const item = state.items.find(it => it.id === op.id)
          if (!item) return bad(`${at}: unknown item ${op.id}`)
          for (const k of sameKeys(op.before, op.after, at)) {
            const key = k as keyof ItemFields
            if (!deepEqual(op.before[key], item[key])) {
              stale(`${at}: ${op.id}.${key} is now ${JSON.stringify(item[key])}, not ${JSON.stringify(op.before[key])}; re-read the product`)
            }
          }
          state = ctx.applyOp(state, op)
          checkItem(state, sources, ctx.others, op.id)
          break
        }
        case 'plan.set': {
          if (op.before === null && op.after === null) bad(`${at}: before and after are both null`)
          const horizon = (op.after ?? op.before)!.horizon
          if (op.before && op.after && op.before.horizon !== op.after.horizon) bad(`${at}: before and after are for different horizons`)
          const current = state.plans[horizon]
          if (!deepEqual(op.before, current)) stale(`${at}: the ${horizon} plan is now ${JSON.stringify(current)}; re-read the product`)
          if (op.after) {
            if (op.after.to < op.after.from) bad(`${at}: plan ends (${op.after.to}) before it starts (${op.after.from})`)
            op.after.evidence.forEach((ev, j) => checkEvidence(sources, ev, `${at} evidence[${j}]`))
          }
          state = ctx.applyOp(state, op)
          break
        }
        case 'source.groomed': {
          if (op.sourceIds.length === 0) bad(`${at}: sourceIds is empty`)
          for (const id of op.sourceIds) if (!state.sources.some(s => s.id === id)) bad(`${at}: unknown source ${id}`)
          state = ctx.applyOp(state, op)
          break
        }
        default: {
          const unreachable: never = op
          bad(`unknown op ${JSON.stringify(unreachable)}`)
        }
      }
    })
  })
  return outcome.ok ? null : { status: outcome.status, reason: outcome.reason }
}
