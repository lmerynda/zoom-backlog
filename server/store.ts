import { EventEmitter } from 'node:events'
import { mkdir, open, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { apply, applyOp, fold, sourcesFrom } from '../src/core/fold.ts'
import { slug } from '../src/core/ids.ts'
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

// The only writer of the data directory: products.json and <product>/log.jsonl.
export class Store {
  readonly events = new EventEmitter()
  private records = new Map<string, Rec>()
  private bases: Product[] = []
  private productsTail: Promise<unknown> = Promise.resolve()

  private dataDir: string
  constructor(dataDir: string) { this.dataDir = dataDir }

  async load(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true })
    let raw: string
    try { raw = await readFile(join(this.dataDir, 'products.json'), 'utf8') } catch { raw = '[]' }
    this.bases = JSON.parse(raw) as Product[]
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

  createProduct(name: string, vision: string): Promise<Outcome<Product>> {
    const run = async (): Promise<Outcome<Product>> => {
      const id = slug(name)
      if (this.records.has(id)) return { ok: false, status: 409, reason: `product ${id} already exists` }
      const product: Product = { id, name, vision }
      await mkdir(join(this.dataDir, id), { recursive: true })
      const next = [...this.bases, product]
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
      this.records.set(id, { state: fold(product, []), sources: new Map(), tail: Promise.resolve() })
      return { ok: true, value: product }
    }
    const result = this.productsTail.then(run)
    this.productsTail = result.catch(() => undefined)
    return result
  }

  // `build` runs inside the product's write queue, so it sees the state every earlier write left.
  submit(productId: string, build: (state: ProductState) => Outcome<Pending>): Promise<Outcome<Change>> {
    const rec = this.records.get(productId)
    if (!rec) return Promise.resolve({ ok: false, status: 404, reason: `unknown product ${productId}` })
    const run = async (): Promise<Outcome<Change>> => {
      const built = build(rec.state)
      if (!built.ok) return built
      const pending = built.value
      const refusal: Refusal | null = checkOps(
        { state: rec.state, sources: rec.sources, applyOp }, pending.ops, { allowSourceAdd: pending.allowSourceAdd },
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
