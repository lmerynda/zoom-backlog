// One answer about dependencies everywhere (Astra 6.3 review 2, rank 1 and flaw 1): the phone's Plan counted only its
// own product's open work and said "waits on 1" where search and the map said 2. Every view now reads the graph through
// Deps.standing, and nothing outside core/ reads an item's blockedBy itself.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../src/core/types.ts'
import { Deps } from '../src/core/deps.ts'
import { buildBacklog } from '../src/model.ts'
import { brief } from '../src/brief.ts'
import { compare } from '../src/compare.ts'

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({ id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f })
const st = (id: string, name: string, slot: number, items: Item[]): ProductState =>
  ({ product: { id, name, vision: 'v', slot }, items, plans: { week: null, month: null }, sources: [], changes: [] })

// Identity's Pilot token exchange waits on its own Document passkeys and on Payments' Document ledger.
const pay = st('pay', 'Atlas Payments', 0, [item('pay', 'ledger', { title: 'Document ledger', horizon: 'month' }), item('pay', 'old', { title: 'Old ledger', status: 'done' })])
const idn = st('idn', 'Atlas Identity Ü', 1, [
  item('idn', 'passkeys', { title: 'Document passkeys', horizon: 'month' }),
  item('idn', 'token', { title: 'Pilot token exchange', blockedBy: ['passkeys', 'pay/ledger', 'pay/old'] }),
  item('idn', 'sso', { title: 'Partner SSO', horizon: 'month', blockedBy: ['pay/old'] }),
])
const states = new Map([[pay.product.id, pay], [idn.product.id, idn]])
const bl = buildBacklog([pay.product, idn.product], states, '2026-12-13', null, null, 'folded', false, new Set())

describe('one dependency model for every view', () => {
  it('counts another product\'s open work, and never finished work, in what an item waits on', () => {
    const s = bl.deps.standing('idn', 'token')
    expect(s.waitsOn.map(d => d.it.title)).toEqual(['Document passkeys', 'Document ledger'])
    expect(s.named.map(d => d.it.title)).toEqual(['Document passkeys', 'Document ledger', 'Old ledger'])
    expect(bl.deps.standing('idn', 'sso').waitsOn).toEqual([])
    // What Payments' ledger holds up is in another product.
    expect(bl.deps.standing('pay', 'ledger').holds.map(d => d.it.title)).toEqual(['Pilot token exchange'])
    // An item no product holds stands alone; a finished one waits on nothing.
    expect(bl.deps.standing('idn', 'nothing')).toEqual({ named: [], waitsOn: [], holds: [] })
    expect(bl.deps.standing('pay', 'old').holds).toEqual([])
  })
  it('gives the map\'s card, the product\'s face, the brief and Compare the same count', () => {
    const card = bl.data[bl.tree.byId.get('i:idn:token')!]
    expect(card.blockers).toBe(2)
    const face = bl.data[bl.tree.byId.get('p:idn')!]
    expect(face.blockers).toBe(1)
    const b = brief(bl.products, bl.states, bl.deps, '2026-12-13', null)
    expect(b.risk.week.map(r => r.id)).toEqual(['token'])
    expect(b.short).toBe('1 blocked this week')
    expect(compare(idn, pay, '2026-12-13', bl.deps).rows[0].cells.get('week')![0]).toMatchObject({ node: 'i:idn:token', blocked: true })
    // The map draws an arrow only for the link inside the product; the other is a cross-product marker.
    const rels = [...bl.tree.rels], ids = rels.filter((_, k) => k % 2 === 0).map((a, k) => `${bl.tree.nodes[a].id}>${bl.tree.nodes[rels[2 * k + 1]].id}`)
    expect(ids).toEqual(['i:idn:passkeys>i:idn:token'])
  })
  it('is the graph a fresh read of the same states gives', () => {
    const fresh = new Deps(states.values())
    for (const s of states.values()) for (const it of s.items) {
      const a = bl.deps.standing(s.product.id, it.id), b = fresh.standing(s.product.id, it.id)
      expect([a.waitsOn.length, a.holds.length, a.named.length]).toEqual([b.waitsOn.length, b.holds.length, b.named.length])
    }
  })
})

describe('nothing reads blockedBy but the model', () => {
  const root = join(import.meta.dirname, '..', 'src')
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []))
  // The graph itself, the server's boundary and the fold that applies changes; passes.ts reads only a change's before
  // and after (a diff of what a change set), never an item's current blockers.
  const allowed = new Set(['core/deps.ts', 'core/validate.ts', 'core/types.ts', 'core/fold.ts'])
  it('so no view can count only its own product again', () => {
    const offenders = files(root).map(f => relative(root, f).replace(/\\/g, '/')).filter(f => !allowed.has(f)).flatMap(f => {
      const text = readFileSync(join(root, f), 'utf8')
      // In passes.ts `a` and `b` are a change's after and before.
      const diff = f === 'ui/passes.ts' ? /\b[ab]\.blockedBy\b/g : /$^/g
      return text.split('\n').flatMap((line, k) => (/\.blockedBy\b/.test(line.replace(diff, '')) ? [`${f}:${k + 1}: ${line.trim()}`] : []))
    })
    expect(offenders, 'read what an item waits on or holds through Backlog.deps.standing(productId, itemId) (core/deps.ts)').toEqual([])
  })
})
