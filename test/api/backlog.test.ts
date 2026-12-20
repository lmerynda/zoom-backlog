import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Change, HorizonPlan, Op } from '../../src/core/types.ts'
import { Backlog, newItem, quote } from './harness.ts'

const api = new Backlog()
beforeAll(() => api.start())
afterAll(() => api.destroy())

const POLISH = 'Zażółć gęślą jaźń'
const plan = (horizon: 'week' | 'month', goal: string, evidence: HorizonPlan['evidence'] = []): HorizonPlan =>
  ({ horizon, goal, from: '2026-11-30', to: '2026-12-06', evidence })
const summaryOf = (r: { body: any }, id: string) => r.body.find((s: any) => s.product.id === id)

describe('products and sources', () => {
  it('creates a product with a slug id and lists it with a summary', async () => {
    const r = await api.call('POST', '/api/products', { name: 'Łódź Racer', vision: 'Fast cars.' })
    expect(r).toEqual({ status: 200, body: { id: 'lodz-racer', name: 'Łódź Racer', vision: 'Fast cars.', slot: 0 } })
    const mine = summaryOf(await api.call('GET', '/api/products'), 'lodz-racer')
    expect(mine).toMatchObject({ weekGoal: null, monthGoal: null, openItems: 0, ungroomedSources: 0, lastChangeAt: null })
  })

  it('refuses a duplicate product and a blank vision', async () => {
    for (const name of ['Łódź Racer', ' łódź  racer', 'ŁÓDŹ-RACER!']) {
      expect(await api.call('POST', '/api/products', { name, vision: 'again' })).toEqual({ status: 409, body: { error: 'There is already a product called “Łódź Racer”. Give this one another name.' } })
    }
    // Refused in the words the form uses, never "name and vision must be non-empty strings" (review 2, rank 18).
    expect(await api.call('POST', '/api/products', { name: 'Nameless', vision: '  ' })).toMatchObject({ status: 422, body: { error: 'Say in a sentence what the product is for.' } })
    expect(await api.call('POST', '/api/products', { name: ' ', vision: 'Fast cars.' })).toMatchObject({ status: 422, body: { error: 'Give the product a name.' } })
    expect(await api.call('POST', '/api/products', {})).toMatchObject({ status: 422, body: { error: 'Give the product a name.' } })
  })

  it('keeps apart products whose names share an id: names without a Latin letter, and one that was renamed', async () => {
    const ids = []
    for (const name of ['配送', '検索', 'поиск', '!!!', '???']) ids.push((await api.call('POST', '/api/products', { name, vision: 'x' })).body.id)
    expect(ids).toEqual(['product', 'product-2', 'product-3', 'product-4', 'product-5'])
    expect(await api.call('POST', '/api/products', { name: '検索', vision: 'x' })).toMatchObject({ status: 409 })
    const id = await api.product('First name')
    const renamed = { op: 'product.update', before: { name: 'First name' }, after: { name: 'Second name' } }
    expect((await api.call('POST', `/api/products/${id}/changes`, { actor: 'user', runId: null, reason: 'renamed', ops: [renamed] })).status).toBe(200)
    expect((await api.call('POST', '/api/products', { name: 'First name', vision: 'x' })).body.id).toBe('first-name-2')
    expect((await api.state(id)).product.name).toBe('Second name')
  })

  it('adds pasted text, keeping non-ASCII intact', async () => {
    const id = await api.product('Paste')
    const src = await api.source(id, `${POLISH}\r\nsecond line\r\n\r\n`)
    expect(src.lines).toEqual([POLISH, 'second line'])
    const state = await api.state(id)
    expect(state.sources).toMatchObject([{ id: src.id, lineCount: 2, groomed: false }])
    expect(state.changes).toHaveLength(1)
  })

  it('refuses empty text and a bad kind with a reason', async () => {
    const id = await api.product('Empty')
    const empty = await api.call('POST', `/api/products/${id}/sources`, { kind: 'notes', title: 'x', text: ' \n\n ' })
    expect(empty.status).toBe(422)
    expect(empty.body.error).toContain('empty')
    const kind = await api.call('POST', `/api/products/${id}/sources`, { kind: 'gossip', title: 'x', text: 'hi' })
    expect(kind.status).toBe(422)
    expect(kind.body.error).toContain('kind')
    expect((await api.state(id)).sources).toEqual([])
  })

  it('uploads a .vtt, dropping header, cue numbers and timestamps but keeping speakers', async () => {
    const id = await api.product('Captions')
    const vtt = `﻿WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.000\r\n<v Zofia>${POLISH}</v>\r\n\r\n2\r\n00:00:03.500 --> 00:00:05.000\r\nNOTE this is speech, not a note\r\n`
    const form = new FormData()
    form.set('file', new Blob([vtt]), 'call.vtt')
    const r = await fetch(`${api.url}/api/products/${id}/sources`, { method: 'POST', body: form })
    expect(r.status).toBe(200)
    const change = (await r.json()) as Change
    const op = change.ops[0] as Extract<Op, { op: 'source.add' }>
    expect(op.source.kind).toBe('transcript')
    expect(op.source.title).toBe('call.vtt')
    expect(op.source.lines).toEqual([`Zofia: ${POLISH}`, 'NOTE this is speech, not a note'])
  })

  it('uploads an .srt, dropping cue numbers and timestamps', async () => {
    const id = await api.product('Subtitles')
    const srt = `1\n00:00:01,000 --> 00:00:03,000\nHello there\n\n2\n00:00:04,000 --> 00:00:06,000\n${POLISH}\n`
    const form = new FormData()
    form.set('file', new Blob([srt]), 'call.srt')
    const r = await fetch(`${api.url}/api/products/${id}/sources`, { method: 'POST', body: form })
    const op = ((await r.json()) as Change).ops[0] as Extract<Op, { op: 'source.add' }>
    expect(op.source.lines).toEqual(['Hello there', POLISH])
  })

  it('uploads a .md file as-is with the given title and date', async () => {
    const id = await api.product('Markdown')
    const form = new FormData()
    form.set('file', new Blob([`# Notes\n\n- ${POLISH}\n`]), 'notes.md')
    form.set('title', 'Planning notes')
    form.set('occurredOn', '2026-11-25')
    const r = await fetch(`${api.url}/api/products/${id}/sources`, { method: 'POST', body: form })
    expect(r.status).toBe(200)
    const state = await api.state(id)
    expect(state.sources[0]).toMatchObject({ title: 'Planning notes', occurredOn: '2026-11-25', kind: 'notes', lineCount: 3 })
  })
})

describe('changes', () => {
  it('creates an epic with items, moves one between horizons, and sets both plans', async () => {
    const id = await api.product('Backlog One')
    const src = await api.source(id, `line one\n${POLISH}\nline three`)
    const created = await api.change(id, [
      { op: 'item.create', item: newItem(id, 'it-epic01', { kind: 'epic', title: 'Epic' }) },
      { op: 'item.create', item: newItem(id, 'it-a00001', { parentId: 'it-epic01', evidence: [quote(src, 2, 2)] }) },
      { op: 'item.create', item: newItem(id, 'it-b00002', { parentId: 'it-epic01', blockedBy: ['it-a00001'] }) },
    ], 'first pass')
    expect(created.status).toBe(200)
    expect(created.body).toMatchObject({ seq: 2, actor: 'groomer', runId: 'run-1', undoes: null, undoneBy: null })

    const moved = await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'later' }, after: { horizon: 'week' } }])
    expect(moved.status).toBe(200)
    const wk = plan('week', 'Ship the first slice', [quote(src, 1, 3)])
    const mo = plan('month', 'Playable beta')
    expect((await api.change(id, [{ op: 'plan.set', before: null, after: wk }, { op: 'plan.set', before: null, after: mo }])).status).toBe(200)

    const state = await api.state(id)
    expect(state.items.find(i => i.id === 'it-a00001')!.horizon).toBe('week')
    expect(state.items.find(i => i.id === 'it-b00002')!.blockedBy).toEqual(['it-a00001'])
    expect(state.plans).toEqual({ week: wk, month: mo })
    const summary = summaryOf(await api.call('GET', '/api/products'), id)
    expect(summary).toMatchObject({ weekGoal: 'Ship the first slice', monthGoal: 'Playable beta', openItems: 2, ungroomedSources: 1 })
  })

  it('marks sources groomed', async () => {
    const id = await api.product('Groomed')
    const src = await api.source(id, 'hello')
    expect((await api.change(id, [{ op: 'source.groomed', sourceIds: [src.id] }])).status).toBe(200)
    expect((await api.state(id)).sources[0].groomed).toBe(true)
  })

  it('keeps an item in a roadmap quarter', async () => {
    const id = await api.product('Quarters')
    expect((await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { horizon: '2027-Q3' }) }])).status).toBe(200)
    expect((await api.state(id)).items[0].horizon).toBe('2027-Q3')
  })

  it('refuses unknown ids, bad enum values, a blank reason and source.add, with reasons', async () => {
    const id = await api.product('Refusals')
    const unknownItem = await api.change(id, [{ op: 'item.update', id: 'it-nope01', before: { horizon: 'later' }, after: { horizon: 'week' } }])
    expect(unknownItem).toMatchObject({ status: 422 })
    expect(unknownItem.body.error).toContain('unknown item')
    const horizon = await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { horizon: 'soon' as never }) }])
    expect(horizon).toMatchObject({ status: 422 })
    expect(horizon.body.error).toContain('horizon')
    for (const q of ['2027-Q5', '2027-Q0', '27-Q1', 'Q1-2027']) expect((await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { horizon: q as never }) }])).status).toBe(422)
    const status = await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { status: 'wip' as never }) }])
    expect(status.body.error).toContain('status')
    const kind = await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { kind: 'story' as never }) }])
    expect(kind.body.error).toContain('kind')
    const noReason = await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }], '  ')
    expect(noReason).toMatchObject({ status: 422 })
    expect(noReason.body.error).toContain('reason')
    const unknownOp = await api.call('POST', `/api/products/${id}/changes`, { actor: 'user', runId: null, reason: 'x', ops: [{ op: 'item.delete', id: 'x' }] })
    expect(unknownOp.status).toBe(422)
    const addSrc = await api.call('POST', `/api/products/${id}/changes`, { actor: 'user', runId: null, reason: 'x', ops: [{ op: 'source.add', source: {} }] })
    expect(addSrc.status).toBe(422)
    const unknownSource = await api.change(id, [{ op: 'source.groomed', sourceIds: ['src-nope00'] }])
    expect(unknownSource.body.error).toContain('unknown source')
    expect((await api.call('POST', `/api/products/${id}/changes`, '{not json')).status).toBe(400)
    expect((await api.state(id)).changes).toHaveLength(0)
  })

  it('refuses a parent that is not an epic of the same product', async () => {
    const a = await api.product('Parent A')
    const b = await api.product('Parent B')
    await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-plain1') }])
    await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-epicb1', { kind: 'epic' }) }])
    const notEpic = await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-kid001', { parentId: 'it-plain1' }) }])
    expect(notEpic).toMatchObject({ status: 422 })
    expect(notEpic.body.error).toContain('not an epic')
    const otherProduct = await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-kid002', { parentId: 'it-epicb1' }) }])
    expect(otherProduct).toMatchObject({ status: 422 })
    expect(otherProduct.body.error).toContain('does not exist')
  })

  it('refuses a blockedBy cycle and names it', async () => {
    const id = await api.product('Cycles')
    await api.change(id, [
      { op: 'item.create', item: newItem(id, 'it-a00001') },
      { op: 'item.create', item: newItem(id, 'it-b00002', { blockedBy: ['it-a00001'] }) },
    ])
    const r = await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { blockedBy: [] }, after: { blockedBy: ['it-b00002'] } }])
    expect(r.status).toBe(422)
    expect(r.body.error).toContain('cycle it-a00001 -> it-b00002 -> it-a00001')
    const self = await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-c00003', { blockedBy: ['it-c00003'] }) }])
    expect(self.status).toBe(422)
    expect(self.body.error).toContain('cycle')
  })

  it('links an item to another product\'s item as <product>/<item>, and undoes the link', async () => {
    const a = await api.product('Cross Identity'), b = await api.product('Cross Payments')
    await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-ledger1') }])
    await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-token01') }])
    const r = await api.change(a, [{ op: 'item.update', id: 'it-token01', before: { blockedBy: [] }, after: { blockedBy: [`${b}/it-ledger1`] } }])
    expect(r.status).toBe(200)
    expect((await api.state(a)).items[0].blockedBy).toEqual([`${b}/it-ledger1`])
    const undo = await api.undo(a, r.body.seq)
    expect(undo.status).toBe(200)
    expect((await api.state(a)).items[0].blockedBy).toEqual([])
  })

  it('refuses a cross-product link to no item, to no product, a self-qualified one and a bad shape, with reasons', async () => {
    const a = await api.product('Refuse Links A'), b = await api.product('Refuse Links B')
    await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-a00001') }])
    await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-b00001') }])
    const link = (ref: string) => api.change(a, [{ op: 'item.update', id: 'it-a00001', before: { blockedBy: [] }, after: { blockedBy: [ref] } }])
    const none = await link(`${b}/it-nothere`)
    expect(none).toMatchObject({ status: 422 })
    expect(none.body.error).toContain(`blockedBy ${b}/it-nothere does not exist in ${b}`)
    const noProduct = await link('no-such-team/it-b00001')
    expect(noProduct.body.error).toContain('there is no product no-such-team')
    const self = await link(`${a}/it-a00001`)
    expect(self.body.error).toContain('name it it-a00001')
    const shape = await link('Bad Ref/Ü')
    expect(shape.status).toBe(422)
    expect(shape.body.error).toContain('<product>/<item id>')
    expect((await api.state(a)).changes).toHaveLength(1)
  })

  it('refuses a cycle of blockers across products and names it', async () => {
    const a = await api.product('Loop A'), b = await api.product('Loop B')
    await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-a00001') }])
    await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-b00001', { blockedBy: [`${a}/it-a00001`] }) }])
    const r = await api.change(a, [{ op: 'item.update', id: 'it-a00001', before: { blockedBy: [] }, after: { blockedBy: [`${b}/it-b00001`] } }])
    expect(r.status).toBe(422)
    expect(r.body.error).toContain(`cycle it-a00001 -> ${b}/it-b00001 -> it-a00001`)
  })

  it('lets only one of two links written at once to different products close a cycle', async () => {
    // Each product has its own write queue: both links were once checked against the other product as it stood before
    // the other's write landed, and both were kept, a cycle nobody could see coming.
    for (let round = 0; round < 5; round++) {
      const a = await api.product(`Race A ${round}`), b = await api.product(`Race B ${round}`)
      // a3 -> b3 and b3 -> a3, written at the same moment to the two products
      await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-b00003') }])
      await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-a00003') }])
      const both = await Promise.all([
        api.change(a, [{ op: 'item.update', id: 'it-a00003', before: { blockedBy: [] }, after: { blockedBy: [`${b}/it-b00003`] } }]),
        api.change(b, [{ op: 'item.update', id: 'it-b00003', before: { blockedBy: [] }, after: { blockedBy: [`${a}/it-a00003`] } }]),
      ])
      expect(both.map(r => r.status).sort()).toEqual([200, 422])
      expect(both.find(r => r.status === 422)!.body.error).toContain('cycle')
      // With b2 -> a4 standing, a link inside b (b1 -> b2) and one across (a4 -> b1) at once close a4 -> b1 -> b2 -> a4:
      // a link that names no other product races too.
      await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-b00001') }])
      await api.change(a, [{ op: 'item.create', item: newItem(a, 'it-a00004') }])
      await api.change(b, [{ op: 'item.create', item: newItem(b, 'it-b00002', { blockedBy: [`${a}/it-a00004`] }) }])
      const mixed = await Promise.all([
        api.change(a, [{ op: 'item.update', id: 'it-a00004', before: { blockedBy: [] }, after: { blockedBy: [`${b}/it-b00001`] } }]),
        api.change(b, [{ op: 'item.update', id: 'it-b00001', before: { blockedBy: [] }, after: { blockedBy: ['it-b00002'] } }]),
      ])
      expect(mixed.map(r => r.status).sort()).toEqual([200, 422])
    }
  })

  it('refuses evidence whose quote differs from the source lines, and out-of-range lines', async () => {
    const id = await api.product('Evidence')
    const src = await api.source(id, 'alpha\nbeta  \ngamma')
    const withEvidence = (e: object) => api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { evidence: [e as never] }) }])

    const wrong = await withEvidence({ sourceId: src.id, from: 1, to: 2, quote: 'alpha\nBETA' })
    expect(wrong.status).toBe(422)
    expect(wrong.body.error).toContain('quote does not match')
    const range = await withEvidence({ sourceId: src.id, from: 3, to: 4, quote: 'gamma' })
    expect(range.status).toBe(422)
    expect(range.body.error).toContain('out of range')
    const zero = await withEvidence({ sourceId: src.id, from: 0, to: 1, quote: 'alpha' })
    expect(zero.body.error).toContain('out of range')
    const backwards = await withEvidence({ sourceId: src.id, from: 2, to: 1, quote: 'alpha' })
    expect(backwards.status).toBe(422)
    const unknown = await withEvidence({ sourceId: 'src-nope00', from: 1, to: 1, quote: 'alpha' })
    expect(unknown.body.error).toContain('unknown source')
    const planWrong = await api.change(id, [{ op: 'plan.set', before: null, after: plan('week', 'g', [{ sourceId: src.id, from: 1, to: 1, quote: 'nope' }]) }])
    expect(planWrong.status).toBe(422)

    const ok = await withEvidence({ sourceId: src.id, from: 2, to: 3, quote: 'beta\ngamma' })
    expect(ok.status).toBe(200)
  })

  it('refuses a stale before with 409 and leaves state untouched', async () => {
    const id = await api.product('Stale')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    expect((await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'later' }, after: { horizon: 'week' } }])).status).toBe(200)
    const stale = await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'later' }, after: { horizon: 'month' } }])
    expect(stale.status).toBe(409)
    expect(stale.body.error).toContain('re-read')
    expect((await api.state(id)).items[0].horizon).toBe('week')
    const stalePlan = await api.change(id, [{ op: 'plan.set', before: plan('week', 'old'), after: plan('week', 'new') }])
    expect(stalePlan.status).toBe(409)
    const staleProduct = await api.change(id, [{ op: 'product.update', before: { vision: 'something else' }, after: { vision: 'x' } }])
    expect(staleProduct.status).toBe(409)
  })

  it('is all or nothing: a bad second op leaves the first unapplied', async () => {
    const id = await api.product('Atomic')
    const r = await api.change(id, [
      { op: 'item.create', item: newItem(id, 'it-a00001') },
      { op: 'item.create', item: newItem(id, 'it-b00002', { parentId: 'it-missing' }) },
    ])
    expect(r.status).toBe(422)
    expect((await api.state(id)).items).toEqual([])
  })

  it('updates the product through product.update', async () => {
    const id = await api.product('Renamed', 'Old vision')
    expect((await api.change(id, [{ op: 'product.update', before: { vision: 'Old vision' }, after: { vision: 'New vision' } }])).status).toBe(200)
    expect((await api.state(id)).product.vision).toBe('New vision')
  })
})

describe('undo', () => {
  it('undoes an item.update, then refuses a second undo with 409', async () => {
    const id = await api.product('Undo Update')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'later', rank: 1 }, after: { horizon: 'week', rank: 5 } }])
    const undo = await api.undo(id, 2)
    expect(undo.status).toBe(200)
    expect(undo.body).toMatchObject({ seq: 3, undoes: 2, actor: 'user' })
    const state = await api.state(id)
    expect(state.items[0]).toMatchObject({ horizon: 'later', rank: 1 })
    expect(state.changes.find(c => c.seq === 2)!.undoneBy).toBe(3)
    const again = await api.undo(id, 2)
    expect(again.status).toBe(409)
    expect(again.body.error).toContain('already undone')
    expect((await api.state(id)).changes).toHaveLength(3)
  })

  it('logs an undo by the change it undoes, and a redo by the first change, never a nested chain', async () => {
    const id = await api.product('Undo Words')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    expect((await api.call('POST', `/api/products/${id}/changes`, { actor: 'user', runId: null, reason: `Renamed "${POLISH}"`, ops: [{ op: 'item.update', id: 'it-a00001', before: { title: 'Title it-a00001' }, after: { title: POLISH } }] })).status).toBe(200)
    for (const seq of [2, 3, 4]) expect((await api.undo(id, seq)).status).toBe(200)
    const reasons = (await api.state(id)).changes.slice(2).map(c => c.reason)
    expect(reasons).toEqual([`Undo of change 2: Renamed "${POLISH}"`, `Redo of change 2: Renamed "${POLISH}"`, `Undo of change 2: Renamed "${POLISH}"`])
  })

  it('undoes an item.create by dropping the item', async () => {
    const id = await api.product('Undo Create')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    expect((await api.undo(id, 1)).status).toBe(200)
    const state = await api.state(id)
    expect(state.items).toHaveLength(1)
    expect(state.items[0].status).toBe('dropped')
    expect(summaryOf(await api.call('GET', '/api/products'), id).openItems).toBe(0)
  })

  it('undoes a plan.set to the previous plan, and a first plan.set to none', async () => {
    const id = await api.product('Undo Plan')
    const first = plan('week', 'first goal')
    const second = plan('week', 'second goal')
    await api.change(id, [{ op: 'plan.set', before: null, after: first }])
    await api.change(id, [{ op: 'plan.set', before: first, after: second }])
    expect((await api.undo(id, 2)).status).toBe(200)
    expect((await api.state(id)).plans.week).toEqual(first)
    // change 1 can no longer be undone: the plan it set has been replaced by an undo of change 2
    expect((await api.undo(id, 1)).status).toBe(200)
    expect((await api.state(id)).plans.week).toBeNull()
    // undoing the undo (redo) restores the plan
    expect((await api.undo(id, 4)).status).toBe(200)
    expect((await api.state(id)).plans.week).toEqual(first)
  })

  it('refuses to undo a source-only change, and leaves sources out of a mixed change inverse', async () => {
    const id = await api.product('Undo Sources')
    const src = await api.source(id, 'hello')
    const r = await api.undo(id, 1)
    expect(r.status).toBe(422)
    expect(r.body.error).toContain('cannot be undone')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }, { op: 'source.groomed', sourceIds: [src.id] }])
    expect((await api.undo(id, 2)).status).toBe(200)
    const state = await api.state(id)
    expect(state.items[0].status).toBe('dropped')
    expect(state.sources[0].groomed).toBe(true)
    expect(state.changes[2].ops).toHaveLength(1)
  })

  it('refuses undo when a later change made it stale, and an unknown seq with 404', async () => {
    const id = await api.product('Undo Stale')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'later' }, after: { horizon: 'week' } }])
    await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'week' }, after: { horizon: 'month' } }])
    expect((await api.undo(id, 2)).status).toBe(409)
    expect((await api.undo(id, 99)).status).toBe(404)
  })
})

describe('log, restart and order', () => {
  it('returns changes 1..12 in numeric order', async () => {
    const id = await api.product('Order')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001', { rank: 0 }) }])
    for (let rank = 1; rank <= 11; rank++) {
      const r = await api.change(id, [{ op: 'item.update', id: 'it-a00001', before: { rank: rank - 1 }, after: { rank } }])
      expect(r.status).toBe(200)
    }
    expect((await api.state(id)).changes.map(c => c.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })

  it('serializes concurrent writes to one product: each gets its own seq', async () => {
    const id = await api.product('Concurrent')
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => api.change(id, [{ op: 'item.create', item: newItem(id, `it-c0000${i}`) }])))
    expect(results.map(r => r.status)).toEqual(Array(8).fill(200))
    expect(results.map(r => r.body.seq).sort((a: number, b: number) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const log = (await readFile(join(api.dataDir, id, 'log.jsonl'), 'utf8')).trim().split('\n')
    expect(log.map(l => JSON.parse(l).seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('gives identical state after the server restarts on the same data dir', async () => {
    const local = new Backlog()
    await local.start()
    try {
      const id = await local.product('Restart Me', 'Persistent.')
      const src = await local.source(id, `${POLISH}\nline two`)
      await local.change(id, [
        { op: 'item.create', item: newItem(id, 'it-epic01', { kind: 'epic' }) },
        { op: 'item.create', item: newItem(id, 'it-a00001', { parentId: 'it-epic01', evidence: [quote(src, 1, 1)] }) },
      ])
      await local.change(id, [{ op: 'plan.set', before: null, after: plan('week', 'Goal', [quote(src, 2, 2)]) }])
      await local.undo(id, 3)
      const before = await local.state(id)
      const sourceBefore = (await local.call('GET', `/api/products/${id}/sources/${src.id}`)).body
      const listBefore = (await local.call('GET', '/api/products')).body

      await local.stop()
      await local.start(local.dataDir)
      expect(await local.state(id)).toEqual(before)
      expect((await local.call('GET', `/api/products/${id}/sources/${src.id}`)).body).toEqual(sourceBefore)
      expect((await local.call('GET', '/api/products')).body).toEqual(listBefore)
      const next = await local.change(id, [{ op: 'item.update', id: 'it-a00001', before: { horizon: 'later' }, after: { horizon: 'week' } }])
      expect(next.body.seq).toBe(5)
    } finally {
      await local.destroy()
    }
  })

  it('writes one JSON line per change, never storing the derived undoneBy', async () => {
    const id = await api.product('Logfile')
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    await api.undo(id, 1)
    const lines = (await readFile(join(api.dataDir, id, 'log.jsonl'), 'utf8')).trim().split('\n').map(l => JSON.parse(l))
    expect(lines.map(l => l.seq)).toEqual([1, 2])
    expect(lines[0].undoneBy).toBeNull()
    expect(lines[1].undoes).toBe(1)
    const products = JSON.parse(await readFile(join(api.dataDir, 'products.json'), 'utf8'))
    expect(products.map((p: any) => p.id)).toContain('logfile')
  })
})

describe('events and static files', () => {
  it('streams an SSE event for a change', async () => {
    const id = await api.product('Events')
    const ctrl = new AbortController()
    const res = await fetch(`${api.url}/api/events`, { signal: ctrl.signal })
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    const received = (async () => {
      let text = ''
      while (!text.includes('"seq"')) {
        const { value, done } = await reader.read()
        if (done) break
        text += decoder.decode(value)
      }
      return text
    })()
    await api.change(id, [{ op: 'item.create', item: newItem(id, 'it-a00001') }])
    const text = await received
    ctrl.abort()
    expect(text).toContain(`data: {"productId":"${id}","seq":1}`)
  })

  it('answers 404 for unknown products, sources and routes', async () => {
    expect((await api.call('GET', '/api/products/nope')).status).toBe(404)
    const id = await api.product('Missing Source')
    expect((await api.call('GET', `/api/products/${id}/sources/src-nope00`)).status).toBe(404)
    expect((await api.call('GET', '/api/nothing')).status).toBe(404)
  })

  it('serves the built viewer from dist, with index.html as the fallback', async () => {
    await mkdir(join(api.distDir, 'assets'), { recursive: true })
    await writeFile(join(api.distDir, 'index.html'), '<h1>viewer</h1>')
    await writeFile(join(api.distDir, 'assets', 'app.js'), 'console.log(1)')
    expect(await (await fetch(`${api.url}/`)).text()).toBe('<h1>viewer</h1>')
    const js = await fetch(`${api.url}/assets/app.js`)
    expect(js.headers.get('content-type')).toContain('javascript')
    expect(await js.text()).toBe('console.log(1)')
    expect(await (await fetch(`${api.url}/p/some-product/epic`)).text()).toBe('<h1>viewer</h1>')
    expect(await (await fetch(`${api.url}/..%2f..%2fpackage.json`)).text()).toBe('<h1>viewer</h1>')
  })

  it('serves dist named with forward slashes and a trailing one, as a deployment writes BACKLOG_DIST', async () => {
    const other = new Backlog()
    other.distDir = `${api.distDir.replace(/\\/g, '/')}/`
    await other.start()
    try {
      const js = await fetch(`${other.url}/assets/app.js`)
      expect(js.headers.get('content-type')).toContain('javascript')
      expect(await js.text()).toBe('console.log(1)')
      expect(await (await fetch(`${other.url}/..%2f..%2fpackage.json`)).text()).toBe('<h1>viewer</h1>')
    } finally {
      await other.stopKeepingDist()
    }
  })
})
