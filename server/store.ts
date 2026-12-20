import { EventEmitter } from 'node:events'
import { mkdir, open, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { apply, applyOp, fold, sourcesFrom } from '../src/core/fold.ts'
import { sameName, slug } from '../src/core/ids.ts'
import { bySlot, moveTo, nextSlot, parseProducts } from '../src/core/portfolio.ts'
import type { Change, Op, Product, ProductState, Source, SourceId, Actor } from '../src/core/types.ts'
import { checkOps, type Refusal } from '../src/core/validate.ts'

export interface HttpRefusal { status: 404 | 409 | 422; reason: string }
export type Outcome<T> = { ok: true; value: T } | ({ ok: false } & HttpRefusal)

export interface Pending {
  actor: Actor; runId: string | null; reason: string; ops: Op[]; undoes: number | null
  allowSourceAdd?: boolean
}

interface Rec {
  state: ProductState
  sources: Map<SourceId, Source>
  tail: Promise<unknown>   // writes to one product run one after another
}

async function appendLine(file: string, line: string): Promise<void> {
  const handle = await open(file, 'a')
  try {
    await handle.write(line)
    await handle.datasync()
  } finally {
    await handle.close()
  }
}

/** Whether a change adds or changes a blockedBy: the only ops that can close a cycle of blockers. */
const setsLinks = (ops: readonly Op[]): boolean =>
  ops.some(op => (op.op === 'item.create' && op.item.blockedBy.length > 0) || (op.op === 'item.update' && 'blockedBy' in op.after))

// The only writer of the data directory: products.json and <product>/log.jsonl.
export class Store {
  readonly events = new EventEmitter()
  private records = new Map<string, Rec>()
  private bases: Product[] = []
  private productsTail: Promise<unknown> = Promise.resolve()
  // Changes that set a blockedBy run one after another across every product: a cycle can run through several
  // products, so a link is checked against the others only once every earlier link anywhere has landed.
  private linksTail: Promise<unknown> = Promise.resolve()

  private dataDir: string
  constructor(dataDir: string) { this.dataDir = dataDir }

  async load(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true })
    let raw: string
    try { raw = await readFile(join(this.dataDir, 'products.json'), 'utf8') } catch { raw = '[]' }
    // The boundary: a products.json with a product lacking its slot, or two sharing one, stops the server with the reason.
    this.bases = parseProducts(JSON.parse(raw))
    for (const product of this.bases) {
      let log = ''
      try { log = await readFile(this.logPath(product.id), 'utf8') } catch { /* no changes yet */ }
      const changes = log.split('\n').filter(l => l.trim() !== '').map(l => JSON.parse(l) as Change)
      this.records.set(product.id, { state: fold(product, changes), sources: sourcesFrom(changes), tail: Promise.resolve() })
    }
  }

  private logPath(id: string): string { return join(this.dataDir, id, 'log.jsonl') }

  states(): ProductState[] { return [...this.records.values()].map(r => r.state) }
  state(id: string): ProductState | undefined { return this.records.get(id)?.state }
  source(id: string, sourceId: string): Source | undefined { return this.records.get(id)?.sources.get(sourceId) }

  /** Writes products.json whole (a temp file renamed over it), then takes `next` as the products. */
  private async writeProducts(next: Product[]): Promise<void> {
    const tmp = join(this.dataDir, 'products.json.tmp')
    const handle = await open(tmp, 'w')
    try {
      await handle.write(JSON.stringify(next, null, 2) + '\n')
      await handle.datasync()
    } finally {
      await handle.close()
    }
    await rename(tmp, join(this.dataDir, 'products.json'))
    this.bases = next
  }

  /** Changes that set a blockedBy, in any product, run one after another (each still inside its product's queue). */
  private linksWrite<T>(run: () => Promise<T>): Promise<T> {
    const result = this.linksTail.then(run)
    this.linksTail = result.catch(() => undefined)
    return result
  }

  /** Writes to products.json run one after another. */
  private productsWrite<T>(run: () => Promise<T>): Promise<T> {
    const result = this.productsTail.then(run)
    this.productsTail = result.catch(() => undefined)
    return result
  }

  /** A new product, in the slot after the last taken: no product already on the map moves. */
  createProduct(name: string, vision: string): Promise<Outcome<Product>> {
    return this.productsWrite(async (): Promise<Outcome<Product>> => {
      const there = [...this.records.values()].find(({ state }) => sameName(state.product.name, name))
      if (there) return { ok: false, status: 409, reason: `There is already a product called “${there.state.product.name}”. Give this one another name.` }
      const id = this.freeId(slug(name))
      const product: Product = { id, name, vision, slot: nextSlot(this.bases) }
      await mkdir(join(this.dataDir, id), { recursive: true })
      await this.writeProducts([...this.bases, product])
      this.records.set(id, { state: fold(product, []), sources: new Map(), tail: Promise.resolve() })
      this.events.emit('products')
      return { ok: true, value: product }
    })
  }

  /** `base`, or `base-2` and on: other names may share it (a renamed product keeps its id, and an id has Latin letters only). */
  private freeId(base: string): string {
    let id = base
    for (let n = 2; this.records.has(id); n += 1) id = `${base}-${n}`
    return id
  }

  /** Moves a product to `slot` (core/portfolio.ts moveTo: a product there takes its old slot). Every product, in reading order. */
  moveProduct(id: string, slot: number): Promise<Outcome<Product[]>> {
    return this.productsWrite(async (): Promise<Outcome<Product[]>> => {
      if (!this.records.has(id)) return { ok: false, status: 404, reason: `unknown product ${id}` }
      const next = moveTo(this.bases, id, slot)
      await this.writeProducts(next)
      for (const p of next) {
        const rec = this.records.get(p.id)!
        if (rec.state.product.slot !== p.slot) rec.state = { ...rec.state, product: { ...rec.state.product, slot: p.slot } }
      }
      this.events.emit('products')
      return { ok: true, value: bySlot(this.states().map(s => s.product)) }
    })
  }

  // `build` runs inside the product's write queue, so it sees the state every earlier write left.
  submit(productId: string, build: (state: ProductState) => Outcome<Pending>): Promise<Outcome<Change>> {
    const rec = this.records.get(productId)
    if (!rec) return Promise.resolve({ ok: false, status: 404, reason: `unknown product ${productId}` })
    const run = async (): Promise<Outcome<Change>> => {
      const built = build(rec.state)
      if (!built.ok) return built
      const pending = built.value
      return setsLinks(pending.ops) ? this.linksWrite(() => land(pending)) : land(pending)
    }
    const land = async (pending: Pending): Promise<Outcome<Change>> => {
      const refusal: Refusal | null = checkOps(
        { state: rec.state, sources: rec.sources, others: pid => (pid === productId ? undefined : this.records.get(pid)?.state), applyOp }, pending.ops, { allowSourceAdd: pending.allowSourceAdd },
      )
      if (refusal) return { ok: false, ...refusal }
      const last = rec.state.changes[rec.state.changes.length - 1]
      const change: Change = {
        seq: last ? last.seq + 1 : 1, at: new Date().toISOString(),
        actor: pending.actor, runId: pending.runId, reason: pending.reason, ops: pending.ops,
        undoes: pending.undoes, undoneBy: null,
      }
      await appendLine(this.logPath(productId), JSON.stringify(change) + '\n')
      rec.state = apply(rec.state, change)
      for (const op of change.ops) if (op.op === 'source.add') rec.sources.set(op.source.id, op.source)
      this.events.emit('change', { productId, seq: change.seq })
      return { ok: true, value: change }
    }
    const result = rec.tail.then(run)
    rec.tail = result.catch(() => undefined)
    return result
  }
}
