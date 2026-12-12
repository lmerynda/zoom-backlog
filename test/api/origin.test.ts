import { request } from 'node:http'
import { connect } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Backlog } from './harness.ts'

// The server holds private transcripts and has no sign-in: only this PC, and only the app's own pages, may use it.

const api = new Backlog()
beforeAll(() => api.start())
afterAll(() => api.destroy())

interface Raw { status: number; body: any }

/** A request with exactly these headers (fetch cannot set Host). */
function raw(method: string, path: string, headers: Record<string, string>, body?: string, address = '127.0.0.1'): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = request({ host: address, port: api.port, method, path, headers, setHost: false }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let parsed: unknown = text
        try { parsed = JSON.parse(text) } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, body: parsed })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

const own = () => `127.0.0.1:${api.port}`
const product = (name: string) => JSON.stringify({ name, vision: 'Zażółć gęślą jaźń.' })
const names = async () => (await api.call('GET', '/api/products')).body.map((s: any) => s.product.name) as string[]

function reachable(address: string): Promise<boolean> {
  return new Promise(resolve => {
    const s = connect({ host: address, port: api.port })
    s.once('connect', () => { s.destroy(); resolve(true) })
    s.once('error', () => resolve(false))
  })
}

describe('listening address', () => {
  it('listens on 127.0.0.1 only by default, not on every interface', async () => {
    expect(api.banner).toContain(`http://127.0.0.1:${api.port}`)
    expect(await reachable('127.0.0.1')).toBe(true)
    expect(await reachable('::1')).toBe(false)
  })

  it('listens where HOST says when it is set', async () => {
    const other = new Backlog()
    await other.start(undefined, { HOST: '::1' })
    try {
      expect(other.banner).toContain(`http://[::1]:${other.port}`)
      const r = await new Promise<number>((resolve, reject) => {
        request({ host: '::1', port: other.port, path: '/api/products' }, res => { res.resume(); resolve(res.statusCode ?? 0) }).on('error', reject).end()
      })
      expect(r).toBe(200)
    } finally { await other.destroy() }
  })
})

describe('cross-site writes (CSRF)', () => {
  it('refuses a text/plain POST from another site and writes nothing', async () => {
    const r = await raw('POST', '/api/products', { host: own(), origin: 'http://evil.example', 'content-type': 'text/plain' }, product('Csrf'))
    expect(r.status).toBe(403)
    expect(await names()).not.toContain('Csrf')
  })

  it('refuses a text/plain POST even with no Origin: writes must say JSON', async () => {
    const r = await raw('POST', '/api/products', { host: own(), 'content-type': 'text/plain' }, product('Plain'))
    expect(r.status).toBe(415)
    expect(r.body.error).toContain('application/json')
    const none = await raw('POST', '/api/products', { host: own() }, product('Untyped'))
    expect(none.status).toBe(415)
    expect(await names()).not.toContain('Plain')
    expect(await names()).not.toContain('Untyped')
  })

  it('refuses a JSON POST, a multipart upload and an Undo from another origin', async () => {
    const json = await raw('POST', '/api/products', { host: own(), origin: 'https://evil.example', 'content-type': 'application/json' }, product('Evil'))
    expect(json.status).toBe(403)
    const id = await api.product('Target')
    const form = '--b\r\nContent-Disposition: form-data; name="file"; filename="x.txt"\r\n\r\nhi\r\n--b--\r\n'
    const upload = await raw('POST', `/api/products/${id}/sources`, { host: own(), origin: 'http://evil.example', 'content-type': 'multipart/form-data; boundary=b' }, form)
    expect(upload.status).toBe(403)
    const undo = await raw('POST', `/api/products/${id}/changes/1/undo`, { host: own(), origin: 'null' })
    expect(undo.status).toBe(403)
    // Same host, other port: another local app is another origin.
    const port = await raw('POST', '/api/products', { host: own(), origin: `http://127.0.0.1:${api.port + 1}`, 'content-type': 'application/json' }, product('Port'))
    expect(port.status).toBe(403)
    expect(await names()).toEqual(expect.not.arrayContaining(['Evil', 'Port']))
    expect((await api.state(id)).sources).toEqual([])
  })

  it('refuses a cross-site read of the backlog too', async () => {
    const r = await raw('GET', '/api/products', { host: own(), origin: 'http://evil.example' })
    expect(r.status).toBe(403)
  })
})

describe('DNS rebinding', () => {
  it('refuses a request whose Host is a name other than localhost', async () => {
    const r = await raw('GET', '/api/products', { host: `evil.example:${api.port}` })
    expect(r.status).toBe(403)
    expect(r.body.error).toContain('evil.example')
    const page = await raw('GET', '/', { host: 'rebind.attacker.test' })
    expect(page.status).toBe(403)
  })

  it('refuses a request with no Host', async () => {
    expect((await raw('GET', '/api/products', {})).status).toBe(400)
  })
})

describe("the app's own requests", () => {
  it('accepts same-origin JSON writes under every loopback name', async () => {
    for (const [i, host] of [`127.0.0.1:${api.port}`, `localhost:${api.port}`, `LOCALHOST:${api.port}`].entries()) {
      const r = await raw('POST', '/api/products', { host, origin: `http://${host}`, 'content-type': 'application/json; charset=utf-8' }, product(`Own ${i}`))
      expect(r.status).toBe(200)
    }
    expect(await names()).toEqual(expect.arrayContaining(['Own 0', 'Own 1', 'Own 2']))
  })

  it('accepts the Vite dev proxy, which keeps the browser Host and Origin of port 5191', async () => {
    const r = await raw('GET', '/api/products', { host: 'localhost:5191', origin: 'http://localhost:5191' })
    expect(r.status).toBe(200)
  })

  it('accepts scripts and the groomer, which send JSON with no Origin', async () => {
    const id = await api.product('Groomed')
    expect((await api.call('GET', `/api/products/${id}`)).status).toBe(200)
    const r = await raw('POST', `/api/products/${id}/sources`, { host: own(), 'content-type': 'application/json' }, JSON.stringify({ kind: 'notes', title: 'Ł', text: 'Zażółć' }))
    expect(r.status).toBe(200)
  })

  it('accepts a same-origin multipart upload and an Undo', async () => {
    const id = await api.product('Uploads')
    const form = '--b\r\nContent-Disposition: form-data; name="file"; filename="x.txt"\r\n\r\nhi\r\n--b--\r\n'
    const upload = await raw('POST', `/api/products/${id}/sources`, { host: own(), origin: `http://${own()}`, 'content-type': 'multipart/form-data; boundary=b' }, form)
    expect(upload.status).toBe(200)
    const r = await api.call('POST', `/api/products/${id}/changes`, { actor: 'user', runId: null, reason: 'x', ops: [{ op: 'product.update', before: { vision: 'A test product.' }, after: { vision: 'New vision.' } }] })
    expect(r.status).toBe(200)
    const undo = await raw('POST', `/api/products/${id}/changes/${r.body.seq}/undo`, { host: own(), origin: `http://${own()}` })
    expect(undo.status).toBe(200)
  })
})
