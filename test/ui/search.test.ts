// Search: what it finds (every source line, groomed or not; cards, goals, quotes, material, changes), the order it ranks
// them in (exact, then the product you are in, then all words, then the rest), and the words it shows.
import { describe, expect, it } from 'vitest'
import type { Change, Item, ProductState } from '../../src/core/types.ts'
import { buildBacklog } from '../../src/model.ts'
import { countWords, snippet, SHOWN } from '../../src/ui/search.ts'
import { decisions, find, locate, sections, withoutSample, type Lines } from '../../src/ui/searchindex.ts'
import { isSample, SAMPLE_ID, sampleSource, sampleState } from '../../src/sample.ts'

describe('countWords', () => {
  it('says one match in the singular', () => expect(countWords(1)).toBe('1 match'))
  it('counts what fits the list whole', () => {
    expect(countWords(0)).toBe('0 matches')
    expect(countWords(2)).toBe('2 matches')
    expect(countWords(SHOWN)).toBe(`${SHOWN} matches`)
  })
  it('says how many of the matches the list shows once there are more', () => {
    expect(countWords(SHOWN + 1)).toBe(`${SHOWN} of ${SHOWN + 1} matches shown. Type more to narrow.`)
    expect(countWords(1000, 10)).toBe('10 of 1000 matches shown. Type more to narrow.')
  })
})

describe('locate', () => {
  it('finds the whole query, whatever its case', () => expect(locate('So a Restart drops it', 'restart DROPS')).toEqual({ at: 5, len: 13 }))
  it('finds the longest word when every word is there but not together', () => expect(locate('drops it on restart', 'restart drops')).toEqual({ at: 12, len: 7 }))
  it('finds nothing under three letters, in an empty text, or with a word missing', () => {
    expect(locate('a restart', 're')).toBeNull()
    expect(locate('', 'restart')).toBeNull()
    expect(locate('a restart', 'restart drops')).toBeNull()
  })
  it('finds non-ASCII words, with or without their accents, at the right place', () => {
    expect(locate('Le menu du café', 'CAFÉ')).toEqual({ at: 11, len: 4 })
    expect(locate('Le menu du café', 'cafe')).toEqual({ at: 11, len: 4 })
    expect(locate('Zürich: Größe', 'zurich')).toEqual({ at: 0, len: 6 })
  })
})

describe('snippet', () => {
  it('keeps a hit near the start whole, with no ellipsis', () => expect(snippet('a restart drops it', 2, 7)).toEqual(['a ', 'restart', ' drops it']))
  it('cuts a long lead at a word, with an ellipsis', () => {
    const t = 'Dev: The queue of unsent edits is only in memory, so a restart drops it.'
    expect(snippet(t, t.indexOf('restart'), 13)).toEqual(['…only in memory, so a ', 'restart drops', ' it.'])
  })
  it('keeps a hit that is the whole text', () => expect(snippet('abc', 0, 3)).toEqual(['', 'abc', '']))
})

// ----- a program of two products: Shuttle (a fresh transcript) and Notify (an SMS gateway, finished) -----

const item = (pid: string, id: string, f: Partial<Item> = {}): Item => ({
  id, productId: pid, parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f,
})
const LINE = 'This week show the next shuttle at Gate 4.'
const SHUTTLE_LINES = ['Shuttle planning', '', 'Ana: riders keep asking where the bus is.', LINE, 'Ben: and Gate 42 needs a sign too.']
const change = (seq: number, reason: string, f: Partial<Change> = {}): Change => ({ seq, at: `2026-12-1${seq}T10:00:00Z`, actor: 'groomer', runId: 'r1', reason, ops: [], undoes: null, undoneBy: null, ...f })

function program(groomed: boolean) {
  const ev = { sourceId: 's1', from: 4, to: 4, quote: LINE }
  const shuttle: ProductState = {
    product: { id: 'shuttle', name: 'Arrival Board', vision: 'Riders always know when the next shuttle leaves.', slot: 0 },
    items: groomed ? [item('shuttle', 'next-arrival', { title: 'Display next arrival', evidence: [ev] })] : [],
    plans: { week: groomed ? { horizon: 'week', goal: 'Show the next shuttle at Gate 4', from: '2026-12-07', to: '2026-12-13', evidence: [ev] } : null, month: null },
    sources: [{ id: 's1', productId: 'shuttle', kind: 'transcript', title: 'Shuttle planning, 12 Dec', occurredOn: '2026-12-12', addedAt: '2026-12-12T09:00:00Z', lineCount: SHUTTLE_LINES.length, groomed }],
    changes: groomed ? [change(2, 'Planned the Gate 4 arrival board from the shuttle call')] : [],
  }
  const notify: ProductState = {
    product: { id: 'notify', name: 'Notify', vision: 'Messages that arrive.', slot: 1 },
    items: [item('notify', 'sms', { title: 'SMS gateway v4 failover', status: 'done' }), item('notify', 'sms2', { title: 'SMS gateway', summary: 'Route through the provider gateway on 4G' }), item('notify', 'sms3', { title: 'Design SMS gateway', horizon: '2028-Q4' })],
    plans: { week: null, month: null },
    sources: [],
    changes: [change(1, 'Moved the SMS gateway to done')],
  }
  const states = new Map([['shuttle', shuttle], ['notify', notify]])
  return buildBacklog([shuttle.product, notify.product], states, '2026-12-12', null, null, 'folded', false, { has: () => true })
}
const lines: Lines = (pid, sid) => (pid === 'shuttle' && sid === 's1' ? SHUTTLE_LINES : undefined)
const ask = (query: string, here: string | null = null, scope: string | null = null) => ({ query, here, scope })

describe('flaw 5: an exact phrase never loses to a fuzzy one', () => {
  it('finds a line of a transcript nobody has groomed yet, first, going to the line', () => {
    const rs = find(program(false), lines, ask('Gate 4'))
    expect(rs[0]).toMatchObject({ group: 'quote', strength: 'exact', tier: 0, why: 'Exact phrase', dest: { to: 'line', productId: 'shuttle', sourceId: 's1', line: 4 } })
    expect(rs[0].said).toMatchObject({ kind: 'line', text: LINE })
    expect(LINE.slice(rs[0].said!.at, rs[0].said!.at + rs[0].said!.len)).toBe('Gate 4')
    expect(rs[0].where).toContain('awaiting grooming')
    // Nothing about an SMS gateway ranks as exact.
    expect(rs.filter(r => r.tier === 0).every(r => !r.name.includes('SMS'))).toBe(true)
  })
  it('after grooming, ranks the exact goal and the quote first, the quote going to the item that cites it', () => {
    const rs = find(program(true), lines, ask('Gate 4'))
    expect(rs.slice(0, 2).map(r => r.group)).toEqual(['goal', 'quote'])
    expect(rs[0]).toMatchObject({ card: 'h:shuttle:week', strength: 'exact', said: { kind: 'goal' } })
    expect(rs[1]).toMatchObject({ card: 'i:shuttle:next-arrival', dest: { to: 'quote', id: 'i:shuttle:next-arrival', sourceId: 's1', from: 4 } })
    // The cited line is listed once, as its quote: no second row for the same line.
    expect(rs.filter(r => r.passage?.sourceId === 's1' && r.passage.from === 4)).toHaveLength(1)
    const sms = rs.filter(r => r.name.startsWith('SMS gateway'))
    expect(sms.length).toBeGreaterThan(0)
    expect(sms.every(r => r.tier > 0 && rs.indexOf(r) > 1)).toBe(true)
  })
  it('tells "Gate 4" from "Gate 42": a number is a whole word', () => {
    const rs = find(program(false), lines, ask('Gate 4'))
    const g42 = rs.find(r => r.said?.text.includes('Gate 42'))
    expect(g42?.strength).toBe('words')
    expect(rs.indexOf(g42!)).toBeGreaterThan(0)
  })
  it("reads a card's place by whole words: 4 is not found in Q4 2028", () => {
    const r = find(program(true), lines, ask('Gate 4')).find(x => x.card === 'i:notify:sms3')
    expect(r?.strength ?? 'none').not.toBe('words')
  })
  it('ranks a finished item under an open one found as well', () => {
    const rs = find(program(true), lines, ask('sms gateway'))
    expect(rs.map(r => r.name).slice(0, 3)).toEqual(['SMS gateway', 'Design SMS gateway', 'SMS gateway v4 failover'])
  })
})

describe('ranking: exact, then the product you are in, then all words, then the rest', () => {
  it('lists a match in the product you are in before the same match elsewhere, and says why', () => {
    const rs = find(program(true), lines, ask('gateway', 'notify'))
    const top = rs[0]
    expect(top.productId).toBe('notify')
    expect(find(program(true), lines, ask('shuttle next', 'shuttle'))[0]).toMatchObject({ tier: 1, why: 'In Arrival Board, all words' })
  })
  it('never puts a match in the product you are in above an exact one elsewhere', () => {
    const rs = find(program(true), lines, ask('Gate 4', 'notify'))
    expect(rs[0].productId).toBe('shuttle')
    expect(rs[0].tier).toBe(0)
  })
  it('says a match inside a word and a similar spelling are only possible, at the foot', () => {
    const rs = find(program(true), lines, ask('ateway'))
    expect(rs.length).toBeGreaterThan(0)
    expect(rs.every(r => r.tier === 3 && r.why === 'Inside a word')).toBe(true)
    const near = find(program(true), lines, ask('dsply nxt'))
    expect(near[0]).toMatchObject({ name: 'Display next arrival', strength: 'near', why: 'Similar spelling' })
    expect(sections(near).at(-1)!.word).toBe('Other possible matches')
  })
  it('names an exact title for what it is', () => {
    expect(find(program(true), lines, ask('Notify'))[0]).toMatchObject({ card: 'p:notify', why: 'Exact title' })
  })
})

describe('what search reaches', () => {
  it('finds material by its title, going to its product', () => {
    expect(find(program(false), lines, ask('shuttle planning'))[0]).toMatchObject({ group: 'meeting', dest: { to: 'source', id: 'p:shuttle', sourceId: 's1' } })
  })
  it('finds a change by its reason, going to the card it touched', () => {
    const r = find(program(true), lines, ask('moved the sms')).find(x => x.group === 'change')
    expect(r).toMatchObject({ dest: { to: 'change', productId: 'notify', seq: 1 }, card: 'p:notify' })
  })
  it('finds a product by its vision and an item by its summary', () => {
    expect(find(program(true), lines, ask('riders always know'))[0]).toMatchObject({ group: 'goal', card: 'p:shuttle', said: { kind: 'vision' } })
    expect(find(program(true), lines, ask('provider gateway')).find(r => r.card === 'i:notify:sms2')).toMatchObject({ said: { kind: 'summary' } })
  })
  it('reads no lines, quotes, summaries or changes for a query under three letters', () => {
    expect(find(program(true), lines, ask('ga')).some(r => r.said)).toBe(false)
  })
  it('finds nothing for an empty or blank query', () => {
    expect(find(program(true), lines, ask(''))).toEqual([])
    expect(find(program(true), lines, ask('   '))).toEqual([])
  })
  it('keeps to the product the scope names', () => {
    const rs = find(program(true), lines, ask('gate', null, 'notify'))
    expect(rs.length).toBeGreaterThan(0)
    expect(rs.every(r => r.productId === 'notify')).toBe(true)
  })
  it('finds lines with accents folded, and lines not loaded yet are not guessed at', () => {
    const café: Lines = (pid, sid) => (pid === 'shuttle' && sid === 's1' ? ['Le menu du Café'] : undefined)
    expect(find(program(false), café, ask('cafe'))[0]).toMatchObject({ said: { at: 11, len: 4 } })
    expect(find(program(false), () => undefined, ask('Gate 4')).some(r => r.group === 'quote')).toBe(false)
  })
})

describe('sections', () => {
  it('lists every exact match first as "Exact matches", a line with the words apart under Meetings, the possible matches last', () => {
    const s = sections(find(program(false), lines, ask('Gate 4')))
    expect(s[0].word).toBe('Exact matches')
    expect(s.find(x => x.section === 'meeting')?.results.some(r => r.said?.text.includes('Gate 42'))).toBe(true)
    expect(s.findIndex(x => x.section === 'other')).toBe(s.some(x => x.section === 'other') ? s.length - 1 : -1)
  })
  it('puts an exact goal, quote and change reason in one band, ahead of any category', () => {
    const s = sections(find(program(true), lines, ask('Gate 4')))
    expect(s[0].section).toBe('exact')
    expect(new Set(s[0].results.map(r => r.group))).toEqual(new Set(['goal', 'quote', 'change']))
    expect(s.slice(1).every(x => x.results.every(r => r.tier !== 0))).toBe(true)
  })
})

describe('decisions (rank 15)', () => {
  it('folds the quote a goal and an item rest on, and the change that set them, under the best of them', () => {
    const ds = decisions(find(program(true), lines, ask('Gate 4')))
    expect(ds[0]).toMatchObject({ group: 'goal', card: 'h:shuttle:week' })
    expect(ds[0].related?.map(r => r.group)).toEqual(expect.arrayContaining(['quote']))
    // The quote is listed once, folded, never again as a row of its own.
    expect(ds.filter(r => r.group === 'quote' && r.said?.text === LINE)).toHaveLength(0)
  })
  it('keeps unrelated results apart and touches nothing when nothing is shared, empty included', () => {
    expect(decisions([])).toEqual([])
    const rs = find(program(true), lines, ask('sms gateway'))
    const ds = decisions(rs)
    expect(ds.map(r => r.card)).toEqual(expect.arrayContaining(['i:notify:sms', 'i:notify:sms2', 'i:notify:sms3']))
  })
  it('never joins two decisions through a product card that every change touches', () => {
    const ds = decisions(find(program(true), lines, ask('notify')))
    expect(ds.every(r => !(r.related ?? []).some(x => x.card === 'p:notify' && r.card !== 'p:notify'))).toBe(true)
  })
})

describe('flaw 5 of review 2: the sample never wins a search against your own work', () => {
  // Your own product, groomed from your Gate 4 sentence, beside the bundled sample, whose Gate 4 item names it too.
  const sample = sampleState(2, '2026-12-12')
  const own = program(true).states.get('shuttle')!
  const states = new Map([[own.product.id, own], [sample.product.id, sample]])
  const bl = buildBacklog([own.product, sample.product], states, '2026-12-12', null, null, 'folded', false, { has: () => true })
  const both: Lines = (pid, sid) => (pid === SAMPLE_ID ? sampleSource('2026-12-12').lines : lines(pid, sid))
  it('leaves the sample out unless asked, and says how many it left out', () => {
    const all = find(bl, both, ask('Gate 4', 'shuttle'))
    expect(all.some(r => isSample(r.productId))).toBe(true)
    const { shown, apart } = withoutSample(all, false)
    expect(shown[0]).toMatchObject({ productId: 'shuttle', card: 'h:shuttle:week' })
    expect(shown.every(r => !isSample(r.productId))).toBe(true)
    expect(apart).toBe(all.length - shown.length)
    expect(apart).toBeGreaterThan(0)
  })
  it('lists it whole where asked: in the sample, or with Include the sample', () => {
    const all = find(bl, both, ask('Gate 4', SAMPLE_ID))
    expect(withoutSample(all, true)).toEqual({ shown: all, apart: 0 })
    expect(withoutSample([], false)).toEqual({ shown: [], apart: 0 })
  })
})
