import { describe, expect, it } from 'vitest'
import type { Change, Op } from '../../src/core/types.ts'
import { fold } from '../../src/core/fold.ts'
import { addedRanges, marksOf, quietCards, shownRanges } from '../../src/ui/livemark.ts'

const words = (name: string, r: [number, number][]) => r.map(([a, b]) => name.slice(a, b))

describe("a rename's added words", () => {
  it('are the words added, never the spaces round them', () => {
    const name = 'Document passkeys for support'
    expect(words(name, addedRanges('Document passkeys', name))).toEqual(['for support'])
    expect(words('Partner SSO for every market', addedRanges('Partner SSO', 'Partner SSO for every market'))).toEqual(['for every market'])
  })
  it('are each word replaced, apart, and none where words were only taken away', () => {
    const name = 'Ship quiet mode on Android'
    expect(words(name, addedRanges('Ship dark mode on iOS', name))).toEqual(['quiet', 'Android'])
    expect(addedRanges('Partner SSO for every market', 'Partner SSO')).toEqual([])
    expect(addedRanges('same', 'same')).toEqual([])
  })
  it('keep accents and non-Latin words whole', () => {
    const name = 'Zoë signe le reçu 東京'
    expect(words(name, addedRanges('Zoë signe', name))).toEqual(['le reçu 東京'])
  })
})

describe('where the added words fall in a name as the map drew it', () => {
  const name = 'Partner SSO for every market'
  const added = addedRanges('Partner SSO', name)
  it('on one line', () => {
    expect(shownRanges(name, name, added)).toEqual([[0, 12, 28]])
  })
  it('across a wrap, each line its own run', () => {
    expect(shownRanges(name, 'Partner SSO for\nevery market', added)).toEqual([[0, 12, 15], [1, 0, 12]])
  })
  it('up to where a cut name ends in "…", and in a copy that adds words after the name', () => {
    expect(shownRanges(name, 'Partner SSO\nfor every…', added)).toEqual([[1, 0, 9]])
    expect(shownRanges(name, `${name} · 1 of 3`, added)).toEqual([[0, 12, 28]])
  })
  it('nowhere for nothing added or nothing drawn', () => {
    expect(shownRanges(name, name, [])).toEqual([])
    expect(shownRanges(name, '', added)).toEqual([])
  })
})

const item = (id: string, title: string, horizon: '2027-Q3' | 'week' = 'week') => ({ id, productId: 'p', parentId: null, kind: 'item' as const, title, summary: '', horizon, status: 'open' as const, rank: 1, blockedBy: [], evidence: [] })
const st = fold({ id: 'p', name: 'P', vision: '', slot: 0 }, [{ seq: 1, at: '2026-12-01T00:00:00Z', actor: 'groomer', runId: 'r', reason: 'x', undoes: null, undoneBy: null, ops: [{ op: 'item.create', item: item('a', 'Build role model', '2027-Q3') }, { op: 'item.create', item: item('b', 'Document passkeys') }] }])
const change = (ops: Op[]): Change => ({ seq: 2, at: '2026-12-01T01:00:00Z', actor: 'groomer', runId: 'r', reason: 'y', undoes: null, undoneBy: null, ops })

describe('what a live change shows on the map', () => {
  it('a rename marks its words; a move between horizons travels, named by its title then', () => {
    const c = change([
      { op: 'item.update', id: 'b', before: { title: 'Document passkeys' }, after: { title: 'Document passkeys for support' } },
      { op: 'item.update', id: 'a', before: { horizon: '2027-Q3' }, after: { horizon: '2027-Q2' } },
    ])
    expect(marksOf([c], st)).toEqual([
      { k: 'words', node: 'i:p:b', before: 'Document passkeys', after: 'Document passkeys for support' },
      { k: 'travel', node: 'i:p:a', title: 'Build role model', from: '2027-Q3', to: '2027-Q2' },
    ])
  })
  it('a status change or a create shows nothing of its own here (the glow says it)', () => {
    expect(marksOf([change([{ op: 'item.update', id: 'a', before: { status: 'open' }, after: { status: 'done' } }])], st)).toEqual([])
    expect(marksOf([], st)).toEqual([])
  })
  it('only a card the change just renamed stays quiet: a rename with a move, or a second op on it, glows', () => {
    const rename = { op: 'item.update' as const, id: 'b', before: { title: 'Document passkeys' }, after: { title: 'Docs' } }
    expect(quietCards('p', [change([rename])])).toEqual(['i:p:b'])
    expect(quietCards('p', [change([rename, { op: 'item.update', id: 'b', before: { horizon: 'week' }, after: { horizon: 'month' } }])])).toEqual([])
    expect(quietCards('p', [change([{ op: 'item.update', id: 'b', before: { title: 'a', horizon: 'week' }, after: { title: 'b', horizon: 'month' } }])])).toEqual([])
  })
})
