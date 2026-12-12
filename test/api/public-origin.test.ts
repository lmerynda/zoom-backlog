import { request } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Backlog } from './harness.ts'

// An HTTPS reverse proxy on another port delivers the browser's own Host and Origin. PUBLIC_ORIGINS names those
// pages; nothing else gains access.

const PUBLIC = 'https://pc.tailnet.example:8450'
const HOST = 'pc.tailnet.example:8450'

interface Raw { status: number; body: any; type: string }

/** A request with exactly these headers (fetch cannot set Host). An event stream resolves on its response head. */
function raw(api: Backlog, method: string, path: string, headers: Record<string, string>, body?: string): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: api.port, method, path, headers, setHost: false }, res => {
      const type = String(res.headers['content-type'] ?? '')
      if (type.startsWith('text/event-stream')) { res.destroy(); resolve({ status: res.statusCode ?? 0, body: null, type }); return }
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let parsed: unknown = text
        try { parsed = JSON.parse(text) } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, body: parsed, type })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

const product = (name: string) => JSON.stringify({ name, vision: 'Zażółć gęślą jaźń.' })
const json = { 'content-type': 'application/json' }
const names = async (api: Backlog) => (await api.call('GET', '/api/products')).body.map((s: any) => s.product.name) as string[]

describe('with PUBLIC_ORIGINS set', () => {
  const api = new Backlog()
  beforeAll(() => api.start(undefined, { PUBLIC_ORIGINS: ` http://other.example:9000 ,${PUBLIC}` }))
  afterAll(() => api.destroy())

  it("accepts the proxied page's GET, POST and event stream", async () => {
    expect((await raw(api, 'GET', '/api/products', { host: HOST, origin: PUBLIC })).status).toBe(200)
    expect((await raw(api, 'POST', '/api/products', { host: HOST, origin: PUBLIC, ...json }, product('Ł Proxied'))).status).toBe(200)
    const events = await raw(api, 'GET', '/api/events', { host: HOST, origin: PUBLIC })
    expect(events.status).toBe(200)
    expect(events.type).toContain('text/event-stream')
    // A top-level navigation carries no Origin.
    expect((await raw(api, 'GET', '/api/products', { host: HOST })).status).toBe(200)
    expect(await names(api)).toContain('Ł Proxied')
  })

  it('accepts every listed origin, its Host in any case', async () => {
    const r = await raw(api, 'GET', '/api/products', { host: 'OTHER.example:9000', origin: 'http://other.example:9000' })
    expect(r.status).toBe(200)
  })

  it('refuses another https origin, another port and plain http of the same host', async () => {
    for (const origin of ['https://evil.example', 'https://pc.tailnet.example:8451', 'http://pc.tailnet.example:8450', 'https://pc.tailnet.example', `${PUBLIC}.evil.example`, 'null']) {
      const r = await raw(api, 'POST', '/api/products', { host: HOST, origin, ...json }, product('Evil'))
      expect(r.status, origin).toBe(403)
    }
    // An origin listed for the other host is not this page.
    expect((await raw(api, 'GET', '/api/products', { host: HOST, origin: 'http://other.example:9000' })).status).toBe(403)
    expect(await names(api)).not.toContain('Evil')
  })

  it('refuses the listed host on another port or with no port, and other names', async () => {
    expect((await raw(api, 'GET', '/api/products', { host: 'pc.tailnet.example:8451', origin: 'https://pc.tailnet.example:8451' })).status).toBe(403)
    expect((await raw(api, 'GET', '/api/products', { host: 'pc.tailnet.example:8451' })).status).toBe(403)
    expect((await raw(api, 'GET', '/api/products', { host: 'pc.tailnet.example' })).status).toBe(403)
    expect((await raw(api, 'GET', '/api/events', { host: 'evil.example:8450', origin: PUBLIC })).status).toBe(403)
  })

  it('serves the local app as before, but not the public page under the local name', async () => {
    const own = `127.0.0.1:${api.port}`
    expect((await raw(api, 'POST', '/api/products', { host: own, origin: `http://${own}`, ...json }, product('Local'))).status).toBe(200)
    expect((await raw(api, 'GET', '/api/products', { host: own, origin: PUBLIC })).status).toBe(403)
  })
})

describe('without PUBLIC_ORIGINS', () => {
  const api = new Backlog()
  beforeAll(() => api.start())
  afterAll(() => api.destroy())

  it('refuses the proxied Host, with or without its Origin', async () => {
    expect((await raw(api, 'GET', '/api/products', { host: HOST, origin: PUBLIC })).status).toBe(403)
    expect((await raw(api, 'GET', '/api/products', { host: HOST })).status).toBe(403)
    expect((await raw(api, 'GET', '/api/events', { host: HOST, origin: PUBLIC })).status).toBe(403)
  })

  it('serves the local app', async () => {
    const own = `localhost:${api.port}`
    expect((await raw(api, 'GET', '/api/products', { host: own, origin: `http://${own}` })).status).toBe(200)
  })
})

describe('a malformed PUBLIC_ORIGINS', () => {
  for (const value of ['pc.tailnet.example:8450', 'https://pc.tailnet.example:8450/app', 'ftp://pc.tailnet.example', ',']) {
    it(`stops the server at start: ${JSON.stringify(value)}`, async () => {
      const api = new Backlog()
      try {
        await expect(api.start(undefined, { PUBLIC_ORIGINS: value })).rejects.toThrow('exited early with 2')
      } finally { await api.destroy() }
    })
  }
})
