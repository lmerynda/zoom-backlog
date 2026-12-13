import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Change, ChangeRequest, Evidence, Item, Op, ProductState, Source } from '../../src/core/types.ts'

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port
      s.close(() => resolve(port))
    })
    s.on('error', reject)
  })
}

export interface Reply { status: number; body: any }

// A real `node server/main.ts` child process on a random port and a temp data dir.
export class Backlog {
  dataDir = ''
  distDir = ''
  port = 0
  private child: ChildProcess | null = null

  /** The line the server printed when it started listening. */
  banner = ''

  async start(dataDir?: string, env: Record<string, string> = {}): Promise<void> {
    this.dataDir = dataDir ?? await mkdtemp(join(tmpdir(), 'zb-data-'))
    this.distDir = this.distDir || await mkdtemp(join(tmpdir(), 'zb-dist-'))
    this.port = await freePort()
    const { HOST: _host, PUBLIC_ORIGINS: _publicOrigins, ...parentEnv } = process.env
    const child = spawn(process.execPath, ['server/main.ts'], {
      env: { ...parentEnv, PORT: String(this.port), BACKLOG_DATA: this.dataDir, BACKLOG_DIST: this.distDir, ...env },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    this.child = child
    await new Promise<void>((resolve, reject) => {
      child.stdout!.on('data', d => { if (String(d).includes('listening')) { this.banner = String(d).trim(); resolve() } })
      child.on('exit', code => { this.child = null; reject(new Error(`server exited early with ${code}`)) })
    })
  }

  async stop(): Promise<void> {
    const child = this.child
    if (!child) return
    this.child = null
    child.removeAllListeners('exit')
    const exited = new Promise(r => child.once('exit', r))
    child.kill()
    await exited
  }

  async destroy(): Promise<void> {
    await this.stop()
    await rm(this.dataDir, { recursive: true, force: true })
    await rm(this.distDir, { recursive: true, force: true })
  }

  /** Stops and removes its own data, keeping a dist it borrowed from another server. */
  async stopKeepingDist(): Promise<void> {
    await this.stop()
    await rm(this.dataDir, { recursive: true, force: true })
  }

  get url(): string { return `http://127.0.0.1:${this.port}` }

  async call(method: string, path: string, body?: unknown): Promise<Reply> {
    const res = await fetch(this.url + path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  async product(name: string, vision = 'A test product.'): Promise<string> {
    const r = await this.call('POST', '/api/products', { name, vision })
    if (r.status !== 200) throw new Error(`create product: ${JSON.stringify(r)}`)
    return r.body.id
  }

  async source(productId: string, text: string, extra: Record<string, unknown> = {}): Promise<Source> {
    const r = await this.call('POST', `/api/products/${productId}/sources`, { kind: 'transcript', title: 'Meeting', occurredOn: '2026-11-20', text, ...extra })
    if (r.status !== 200) throw new Error(`add source: ${JSON.stringify(r)}`)
    const id = (r.body as Change).ops.find((o): o is Extract<Op, { op: 'source.add' }> => o.op === 'source.add')!.source.id
    return (await this.call('GET', `/api/products/${productId}/sources/${id}`)).body
  }

  state(productId: string): Promise<ProductState> {
    return this.call('GET', `/api/products/${productId}`).then(r => r.body)
  }

  change(productId: string, ops: Op[], reason = 'because') {
    const request: ChangeRequest = { actor: 'groomer', runId: 'run-1', reason, ops }
    return this.call('POST', `/api/products/${productId}/changes`, request)
  }

  undo(productId: string, seq: number) {
    return this.call('POST', `/api/products/${productId}/changes/${seq}/undo`)
  }
}

export function newItem(productId: string, id: string, extra: Partial<Item> = {}): Item {
  return {
    id, productId, parentId: null, kind: 'item', title: `Title ${id}`, summary: 'Done when it works.',
    horizon: 'later', status: 'open', rank: 1, blockedBy: [], evidence: [], ...extra,
  }
}

export function quote(source: Source, from: number, to: number): Evidence {
  return { sourceId: source.id, from, to, quote: source.lines.slice(from - 1, to).join('\n') }
}
