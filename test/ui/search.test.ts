// Search: the count line, and how a query reaches the evidence (quotes, summaries, material titles) with a snippet.
import { describe, expect, it } from 'vitest'
import type { Item, ProductState } from '../../src/core/types.ts'
import { buildBacklog } from '../../src/model.ts'
import { countWords, locate, search, SHOWN, snippet } from '../../src/ui/search.ts'

describe('countWords', () => {
  it('says one match in the singular', () => expect(countWords(1)).toBe('1 match'))
  it('counts what fits the list whole', () => {
    expect(countWords(2)).toBe('2 matches')
    expect(countWords(SHOWN)).toBe(`${SHOWN} matches`)
  })
  it('says how many of the matches the list shows once there are more', () => {
    expect(countWords(SHOWN + 1)).toBe(`${SHOWN} of ${SHOWN + 1} matches shown. Type more to narrow.`)
    expect(countWords(1000, 10)).toBe('10 of 1000 matches shown. Type more to narrow.')
  })
})

const item = (id: string, f: Partial<Item> = {}): Item => ({
  id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})

function backlog(items: Item[], plan = false) {
  const st: ProductState = {
    product: { id: 'p', name: 'Pröduct', vision: 'v', slot: 0 },
    items,
    plans: { week: plan ? { horizon: 'week', goal: 'Ship it', from: '2026-11-30', to: '2026-12-06', evidence: [{ sourceId: 's1', from: 9, to: 9, quote: 'Let us ship the café menu this week' }] } as ProductState['plans']['week'] : null, month: null },
    sources: [{ id: 's1', productId: 'p', kind: 'transcript', title: 'Planning call, 24 Nov', occurredOn: '2026-11-24', addedAt: '', lineCount: 30, groomed: true }],
    changes: [],
  }
  return buildBacklog([st.product], new Map([['p', st]]), '2026-11-29', null, 'folded', false, { has: () => true })
}

describe('locate', () => {
  it('finds the whole query, whatever its case', () => expect(locate('So a Restart drops it', 'restart DROPS')).toEqual({ at: 5, len: 13 }))
  it('finds the longest word when every word is there but not together', () => expect(locate('drops it on restart', 'restart drops')).toEqual({ at: 12, len: 7 }))
  it('finds nothing under three letters, in an empty text, or with a word missing', () => {
    expect(locate('a restart', 're')).toBeNull()
    expect(locate('', 'restart')).toBeNull()
    expect(locate('a restart', 'restart drops')).toBeNull()
  })
  it('finds non-ASCII words', () => expect(locate('Le menu du café', 'CAFÉ')).toEqual({ at: 11, len: 4 }))
})

describe('snippet', () => {
  it('keeps a hit near the start whole, with no ellipsis', () => expect(snippet('a restart drops it', 2, 7)).toEqual(['a ', 'restart', ' drops it']))
  it('cuts a long lead at a word, with an ellipsis', () => {
    const t = 'Dev: The queue of unsent edits is only in memory, so a restart drops it.'
    expect(snippet(t, t.indexOf('restart'), 13)).toEqual(['…only in memory, so a ', 'restart drops', ' it.'])
  })
  it('keeps a hit that is the whole text', () => expect(snippet('abc', 0, 3)).toEqual(['', 'abc', '']))
})

describe('search reaches the evidence', () => {
  const quoted = item('queue', { title: 'Persist the queue', evidence: [{ sourceId: 's1', from: 5, to: 5, quote: 'Dev: the queue is only in memory, so a restart drops it.' }] })
  it('finds a card by the words of a quote it cites, with where they were found', () => {
    const [top] = search(backlog([quoted, item('other')]), 'restart drops')
    expect(top).toMatchObject({ id: 'i:queue', found: { kind: 'quote', sourceId: 's1', from: 5, len: 13 } })
    expect(top.found!.text.slice(top.found!.at, top.found!.at + 13)).toBe('restart drops')
  })
  it('ranks a card named by the query above a card that only quotes it', () => {
    const hits = search(backlog([quoted, item('named', { title: 'Restart drops' })]), 'restart drops')
    expect(hits.map(h => h.id).slice(0, 2)).toEqual(['i:named', 'i:queue'])
    expect(hits[0].found).toBeUndefined()
  })
  it("finds a week's plan by its quote, on the horizon card", () => {
    expect(search(backlog([item('a')], true), 'café menu')[0]).toMatchObject({ id: 'h:p:week', found: { kind: 'quote', from: 9 } })
  })
  // Round fourteen N7: a horizon found by its goal said nothing of why ("This month" for "sync").
  it('finds a horizon by its goal, with the goal line', () => {
    const hits = search(backlog([item('a')], true), 'ship it')
    expect(hits.find(h => h.id === 'h:p:week')).toMatchObject({ found: { kind: 'goal', text: 'Ship it', at: 0, len: 7 } })
    // A horizon found by its own name shows no goal line.
    expect(search(backlog([item('a')], true), 'this week').find(h => h.id === 'h:p:week')?.found).toBeUndefined()
  })
  it('finds an item by its summary, with the snippet', () => {
    const hits = search(backlog([item('x', { title: 'Zzz', summary: 'Done when airplane-mode edits survive' })]), 'airplane')
    expect(hits[0]).toMatchObject({ id: 'i:x', score: 5, found: { kind: 'summary', at: 10, len: 8 } })
  })
  it('lists material by its title, on the product card', () => {
    const hits = search(backlog([item('a')]), 'planning call')
    expect(hits.find(h => h.found?.kind === 'source')).toMatchObject({ id: 'p:p', found: { sourceId: 's1', text: 'Planning call, 24 Nov', at: 0, len: 13 } })
  })
  it('reads no evidence for a query under three letters', () => {
    expect(search(backlog([quoted]), 're').some(h => h.found)).toBe(false)
  })
})
