import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { summarize } from '../src/core/fold.ts'
import { newId } from '../src/core/ids.ts'
import { MAX_SLOT, slotFrom } from '../src/core/portfolio.ts'
import { textToLines } from '../src/core/sources.ts'
import type { Actor, Source, SourceKind } from '../src/core/types.ts'
import { invert, undoReason } from '../src/core/undo.ts'
import { isoDate, parseChangeRequest } from '../src/core/validate.ts'
import { Store, type Outcome } from './store.ts'

const MAX_BODY = 25 * 1024 * 1024
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json) })
  res.end(json)
}

function respond<T>(res: ServerResponse, outcome: Outcome<T>): void {
  if (outcome.ok) send(res, 200, outcome.value)
  else send(res, outcome.status, { error: outcome.reason })
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw new HttpError(413, 'request body too large')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

const mediaType = (req: IncomingMessage): string => (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()

// A browser sends text/plain (and form types) cross-site without asking first; application/json it never does.
async function readJson(req: IncomingMessage): Promise<unknown> {
  if (mediaType(req) !== 'application/json') throw new HttpError(415, 'send the body as content-type: application/json')
  const body = await readBody(req)
  try { return JSON.parse(body.toString('utf8')) } catch { throw new HttpError(400, 'body is not valid JSON') }
}

const KINDS = ['transcript', 'notes', 'document']
const field = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined)

interface SourceForm { kind?: string; title?: string; occurredOn?: string; actor?: string; text: string; filename?: string }

async function readSourceForm(req: IncomingMessage): Promise<SourceForm> {
  const type = req.headers['content-type'] ?? ''
  if (mediaType(req) === 'multipart/form-data') {
    const body = await readBody(req)
    let form: FormData
    try { form = await new Response(new Uint8Array(body), { headers: { 'content-type': type } }).formData() } catch { throw new HttpError(400, 'malformed multipart body') }
    const file = form.get('file')
    if (!(file instanceof File)) throw new HttpError(422, 'multipart upload needs a "file" part')
    const get = (k: string) => field(form.get(k))
    return { kind: get('kind'), title: get('title'), occurredOn: get('occurredOn'), actor: get('actor'), text: await file.text(), filename: file.name }
  }
  const o = await readJson(req)
  if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new HttpError(422, 'body must be an object')
  const r = o as Record<string, unknown>
  if (typeof r.text !== 'string') throw new HttpError(422, 'text must be a string')
  return { kind: field(r.kind), title: field(r.title), occurredOn: field(r.occurredOn), actor: field(r.actor), text: r.text }
}

function sourceFrom(productId: string, form: SourceForm): Source {
  const kind = form.kind ?? (form.filename && /\.(vtt|srt)$/i.test(form.filename) ? 'transcript' : 'notes')
  if (!KINDS.includes(kind)) throw new HttpError(422, `kind must be one of ${KINDS.join(', ')} (got ${JSON.stringify(kind)})`)
  const title = form.title ?? form.filename
  if (!title) throw new HttpError(422, 'title must be a non-empty string')
  const today = new Date().toISOString().slice(0, 10)
  let occurredOn: string
  try { occurredOn = isoDate(form.occurredOn ?? today, 'occurredOn') } catch (e) { throw new HttpError(422, (e as Error).message) }
  const lines = textToLines(form.text, form.filename)
  if (lines.every(l => l.trim() === '')) throw new HttpError(422, 'the text is empty: nothing to add')
  return { id: newId('src'), productId, kind: kind as SourceKind, title, occurredOn, addedAt: new Date().toISOString(), lines }
}

async function serveStatic(dist: string, pathname: string, res: ServerResponse): Promise<boolean> {
  // The folder as the platform writes it (BACKLOG_DIST may use forward slashes or end in one), so a file in it is seen inside.
  const root = resolve(dist)
  const rel = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '')
  const target = join(root, rel)
  const inside = target.startsWith(root + sep)
  for (const file of inside ? [target, join(root, 'index.html')] : [join(root, 'index.html')]) {
    try {
      if (!(await stat(file)).isFile()) continue
    } catch { continue }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
    return true
  }
  return false
}

/**
 * The pages a reverse proxy serves this app under, from PUBLIC_ORIGINS: comma-separated origins such as
 * `https://name.example:8450`. Throws on anything that is not a bare http(s) origin.
 */
export function parsePublicOrigins(value: string): URL[] {
  return value.split(',').map(entry => {
    const text = entry.trim()
    let url: URL | null = null
    try { url = new URL(text) } catch { /* reported below */ }
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== text.replace(/\/$/, '').toLowerCase()) {
      throw new Error(`PUBLIC_ORIGINS entry ${JSON.stringify(text)} is not an origin like https://name.example:8450`)
    }
    return url
  })
}

// There is no sign-in, so the server trusts only its own pages. A DNS-rebinding page reaches it under the attacker's
// own name, so the Host must be localhost, an IP address or the name the server was told to listen on. A browser
// names the page behind every cross-site request in Origin; when it does, that page must be this server itself.
// A reverse proxy (an HTTPS front on another port) passes on the browser's Host and Origin: a Host named in
// PUBLIC_ORIGINS is accepted, and then Origin, when sent, must be that very origin.
function checkCaller(req: IncomingMessage, listenHost: string, publicOrigins: URL[]): void {
  const host = req.headers.host
  if (!host) throw new HttpError(400, 'the request has no Host header')
  const origin = req.headers.origin
  const named = host.toLowerCase()
  const proxied = publicOrigins.find(o => named === o.host || named === `${o.hostname}:${o.protocol === 'https:' ? 443 : 80}`)
  if (proxied) {
    if (origin !== undefined && origin !== proxied.origin) {
      throw new HttpError(403, `refused a request from another site (${origin})`)
    }
    return
  }
  let self: URL
  try { self = new URL(`http://${host}`) } catch { throw new HttpError(400, `bad Host header ${JSON.stringify(host)}`) }
  const name = self.hostname
  if (name !== 'localhost' && isIP(name.replace(/^\[|\]$/g, '')) === 0 && name !== listenHost.toLowerCase()) {
    throw new HttpError(403, `this server answers to localhost or its address, not ${JSON.stringify(host)}`)
  }
  if (origin === undefined) return
  let from: URL | null = null
  try { from = new URL(origin) } catch { /* "null" and other opaque origins */ }
  if (from?.protocol !== 'http:' || from.host !== self.host) throw new HttpError(403, `refused a request from another site (${origin})`)
}

export function createApp(store: Store, distDir: string, listenHost: string, publicOrigins: URL[]): Server {
  const route = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    checkCaller(req, listenHost, publicOrigins)
    const url = new URL(req.url ?? '/', 'http://localhost')
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    const method = req.method ?? 'GET'

    if (parts[0] !== 'api') {
      if (method === 'GET' && await serveStatic(distDir, url.pathname, res)) return
      throw new HttpError(404, 'not found')
    }

    if (parts[1] === 'events' && parts.length === 2 && method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      res.write(': connected\n\n')
      const onChange = (e: { productId: string; seq: number }) => res.write(`data: ${JSON.stringify(e)}\n\n`)
      const onProducts = () => res.write(`data: ${JSON.stringify({ products: true })}\n\n`)
      const beat = setInterval(() => res.write(': ping\n\n'), 25000)
      store.events.on('change', onChange)
      store.events.on('products', onProducts)
      req.on('close', () => { clearInterval(beat); store.events.off('change', onChange); store.events.off('products', onProducts) })
      return
    }

    if (parts[1] !== 'products') throw new HttpError(404, 'not found')

    if (parts.length === 2) {
      if (method === 'GET') return send(res, 200, store.states().map(summarize))
      if (method === 'POST') {
        const o = await readJson(req) as Record<string, unknown> | null
        const name = field(o?.name), vision = field(o?.vision)
        if (!name || !vision) throw new HttpError(422, !name ? 'Give the product a name.' : 'Say in a sentence what the product is for.')
        return respond(res, await store.createProduct(name.trim(), vision.trim()))
      }
    }

    const id = parts[2]
    const state = store.state(id)
    if (!state) throw new HttpError(404, `unknown product ${id}`)

    if (parts.length === 3 && method === 'GET') return send(res, 200, state)

    if (parts[3] === 'slot' && parts.length === 4 && method === 'POST') {
      const slot = slotFrom((await readJson(req) as Record<string, unknown> | null)?.slot)
      if (slot === null) throw new HttpError(422, `slot must be a whole number from 0 to ${MAX_SLOT}`)
      return respond(res, await store.moveProduct(id, slot))
    }

    if (parts[3] === 'sources') {
      if (parts.length === 5 && method === 'GET') {
        const source = store.source(id, parts[4])
        if (!source) throw new HttpError(404, `unknown source ${parts[4]}`)
        return send(res, 200, source)
      }
      if (parts.length === 4 && method === 'POST') {
        const form = await readSourceForm(req)
        const source = sourceFrom(id, form)
        const actor: Actor = form.actor === 'groomer' ? 'groomer' : 'user'
        return respond(res, await store.submit(id, () => ({
          ok: true,
          value: { actor, runId: null, reason: `Added ${source.kind} "${source.title}"`, ops: [{ op: 'source.add', source }], undoes: null, allowSourceAdd: true },
        })))
      }
    }

    if (parts[3] === 'changes') {
      if (parts.length === 4 && method === 'POST') {
        const parsed = parseChangeRequest(await readJson(req))
        if (!parsed.ok) throw new HttpError(parsed.status, parsed.reason)
        const request = parsed.value
        return respond(res, await store.submit(id, () => ({ ok: true, value: { ...request, undoes: null } })))
      }
      if (parts.length === 6 && parts[5] === 'undo' && method === 'POST') {
        const seq = Number(parts[4])
        return respond(res, await store.submit(id, current => {
          const target = current.changes.find(c => c.seq === seq)
          if (!target) return { ok: false, status: 404, reason: `no change ${parts[4]} in ${id}` }
          if (target.undoneBy !== null) return { ok: false, status: 409, reason: `change ${seq} was already undone by change ${target.undoneBy}` }
          const ops = invert(target)
          if (ops.length === 0) return { ok: false, status: 422, reason: `change ${seq} only adds or grooms sources; that cannot be undone` }
          return { ok: true, value: { actor: 'user', runId: null, reason: undoReason(target, current.changes), ops, undoes: seq } }
        }))
      }
    }

    throw new HttpError(404, 'not found')
  }

  return createServer((req, res) => {
    route(req, res).catch(e => {
      if (res.headersSent) return res.end()
      if (e instanceof HttpError) return send(res, e.status, { error: e.message })
      console.error(e)
      send(res, 500, { error: 'internal error' })
    })
  })
}
