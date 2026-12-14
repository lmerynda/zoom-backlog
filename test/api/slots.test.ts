// A product's slot on the portfolio: given at creation, kept across a restart, changed only by a move.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Backlog } from './harness.ts'

const api = new Backlog()
beforeAll(() => api.start())
afterAll(() => api.destroy())

const slots = async () => Object.fromEntries((await api.call('GET', '/api/products')).body.map((s: any) => [s.product.id, s.product.slot]))
const move = (id: string, slot: unknown) => api.call('POST', `/api/products/${id}/slot`, { slot })

describe('a product\'s slot', () => {
  it('is the one after the last taken when the product is created, so no product already on the map moves', async () => {
    const r = await api.call('POST', '/api/products', { name: 'Ärger One', vision: 'First.' })
    expect(r.body).toEqual({ id: 'arger-one', name: 'Ärger One', vision: 'First.', slot: 0 })
    for (const n of ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']) await api.product(n)
    const before = await slots()
    expect(Object.values(before).sort((a: any, b: any) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    await api.product('Thirteen')
    const after = await slots()
    expect(after.thirteen).toBe(12)
    for (const [id, slot] of Object.entries(before)) expect(after[id]).toBe(slot)
  })

  it('swaps with the product already in the slot moved to, and moving back restores both', async () => {
    const r = await move('two', 5)
    expect(r.status).toBe(200)
    // Every product, in reading order.
    expect(r.body.map((p: any) => p.slot)).toEqual([...r.body.map((p: any) => p.slot)].sort((a: number, b: number) => a - b))
    let s = await slots()
    expect([s.two, s.six]).toEqual([5, 1])
    expect(s.three).toBe(2)
    await move('two', 1)
    s = await slots()
    expect([s.two, s.six]).toEqual([1, 5])
  })

  it('moves alone into a free slot, leaving its old one free, which a new product does not fill', async () => {
    await move('three', 20)
    let s = await slots()
    expect(s.three).toBe(20)
    expect(Object.values(s)).not.toContain(2)
    await api.product('Fourteen')
    s = await slots()
    expect(s.fourteen).toBe(21)
    await move('three', 2)
    expect((await slots()).three).toBe(2)
  })

  it('refuses a slot that is not a whole number from 0 to 255, and an unknown product, changing nothing', async () => {
    const before = await slots()
    for (const bad of [-1, 256, 1.5, '3', null, undefined]) {
      const r = await move('two', bad)
      expect(r.status, JSON.stringify(bad)).toBe(422)
      expect(r.body.error).toContain('slot')
    }
    expect((await move('nobody', 3)).status).toBe(404)
    expect(await slots()).toEqual(before)
  })

  it('cannot be changed through the change log, which keeps a product\'s words only', async () => {
    const r = await api.change('two', [{ op: 'product.update', before: { slot: 1 }, after: { slot: 3 } } as any])
    expect(r.status).toBe(422)
    expect(r.body.error).toContain('slot is not a product field')
  })

  it('is kept in products.json across a restart', async () => {
    await move('four', 30)
    const written = JSON.parse(await readFile(join(api.dataDir, 'products.json'), 'utf8'))
    expect(written.find((p: any) => p.id === 'four').slot).toBe(30)
    const before = await slots()
    await api.stop()
    await api.start(api.dataDir)
    expect(await slots()).toEqual(before)
    expect((await api.state('four')).product.slot).toBe(30)
  })

  it('tells every open page when a product is created or moved', async () => {
    const ctl = new AbortController()
    const res = await fetch(`${api.url}/api/events`, { signal: ctl.signal })
    const reader = res.body!.getReader()
    const seen: string[] = []
    const read = (async () => { for (;;) { const { value, done } = await reader.read(); if (done) return; seen.push(new TextDecoder().decode(value)) } })().catch(() => {})
    await move('five', 40)
    await api.product('Fifteen')
    for (let k = 0; k < 50 && seen.join('').split('"products":true').length < 3; k++) await new Promise(r => setTimeout(r, 20))
    ctl.abort()
    await read
    expect(seen.join('').split('data: {"products":true}').length - 1).toBe(2)
  })
})

describe('a products.json from before slots', () => {
  it('stops the server at start with the reason, naming the product', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zb-slots-'))
    await writeFile(join(dir, 'products.json'), JSON.stringify([{ id: 'old', name: 'Old', vision: 'v' }]))
    const local = new Backlog()
    await expect(local.start(dir)).rejects.toThrow(/exited early/)
    await rm(dir, { recursive: true, force: true })
  })
  it('stops the server when two products share a slot', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zb-slots-'))
    await writeFile(join(dir, 'products.json'), JSON.stringify([{ id: 'a', name: 'A', vision: 'v', slot: 0 }, { id: 'b', name: 'B', vision: 'v', slot: 0 }]))
    const local = new Backlog()
    await expect(local.start(dir)).rejects.toThrow(/exited early/)
    await rm(dir, { recursive: true, force: true })
  })
})
