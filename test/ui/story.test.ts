// What a meeting became (ui/story.ts): each cited line beside what was made of it, in reading order; and the pass that read
// a source, which Review changes replays (ui/passes.ts passReading).
import { describe, expect, it } from 'vitest'
import { becameWords, linesWords, spoken, storyOf, storyWords } from '../../src/ui/story.ts'
import { passReading } from '../../src/ui/passes.ts'
import { sampleState } from '../../src/sample.ts'
import type { Change, Evidence, Item, Op, ProductState } from '../../src/core/types.ts'

const LINES = ['Mira: This week show the next shuttle at Gate 4.', 'Li: I will wire up the departures feed.', 'Zoë: The platform survey is already finished.', 'Mira: By the end of the month cover all twelve gates.']
const ev = (n: number, to = n, sourceId = 's1'): Evidence => ({ sourceId, from: n, to, quote: LINES[(n - 1) % 4] })
const item = (id: string, f: Partial<Item>): Item => ({ id, productId: 'ad', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f })
let seq = 0
const change = (ops: Op[], runId: string | null = 'pass-1', f: Partial<Change> = {}): Change => ({ seq: ++seq, at: '2026-12-13T10:00:00Z', actor: runId ? 'groomer' : 'user', runId, reason: 'r', ops, undoes: null, undoneBy: null, ...f })
const source = (id: string, lineCount: number) => ({ id, productId: 'ad', kind: 'transcript' as const, title: id === 's1' ? 'Shuttle planning' : 'Gate review', occurredOn: '2026-12-13', addedAt: '', lineCount, groomed: true })

function departures(): ProductState {
  seq = 0
  const feed = item('feed', { title: 'Connect the departures feed', evidence: [ev(2)] })
  const survey = item('survey', { title: 'Survey the platform', status: 'done', rank: 2, evidence: [ev(3)] })
  return {
    product: { id: 'ad', name: 'Atlas Departures', vision: '', slot: 0 },
    plans: { week: { horizon: 'week', goal: 'Show the next shuttle at Gate 4', from: '2026-12-13', to: '2026-12-19', evidence: [ev(1)] }, month: { horizon: 'month', goal: 'Cover all twelve gates', from: '2026-12-13', to: '2027-01-11', evidence: [ev(4)] } },
    items: [survey, feed],
    sources: [source('s1', 4)],
    changes: [
      change([{ op: 'source.add', source: { id: 's1', productId: 'ad', kind: 'transcript', title: 'Shuttle planning', occurredOn: '2026-12-13', addedAt: '', lines: LINES } }], null),
      change([{ op: 'item.create', item: { ...feed } }]),
      change([{ op: 'item.create', item: { ...survey } }, { op: 'source.groomed', sourceIds: ['s1'] }]),
    ],
  }
}

describe('what a meeting became', () => {
  it('reads each cited line in order, its speaker apart, beside what was made of it', () => {
    const s = storyOf(departures())
    expect(s.sources.map(x => x.source.id)).toEqual(['s1'])
    const lines = s.sources[0].lines
    expect(lines.map(l => l.from)).toEqual([1, 2, 3, 4])
    expect(lines.map(l => l.speaker)).toEqual(['Mira', 'Li', 'Zoë', 'Mira'])
    expect(lines[0].words).toBe('This week show the next shuttle at Gate 4.')
    expect(lines.map(l => l.outcomes.map(o => [o.node, becameWords(o.became), o.title]))).toEqual([
      [['h:ad:week', 'This week’s goal', 'Show the next shuttle at Gate 4']],
      [['i:ad:feed', 'Commitment · This week', 'Connect the departures feed']],
      [['i:ad:survey', 'Recorded complete', 'Survey the platform']],
      [['h:ad:month', 'This month’s goal', 'Cover all twelve gates']],
    ])
    expect(storyWords(s)).toBe('2 goals, 1 open item and 1 recorded done')
    expect(linesWords(s.sources[0])).toBe('All 4 lines became the plan.')
  })

  it('tells work finished later from work recorded complete, and says dropped and epics', () => {
    const st = departures()
    st.items.push(item('late', { title: 'Finished since', status: 'done', evidence: [ev(2)] }), item('gone', { title: 'Dropped since', status: 'dropped', evidence: [ev(2)] }), item('big', { kind: 'epic', horizon: '2027-Q2', title: 'All gates', evidence: [ev(4)] }))
    const lines = storyOf(st).sources[0].lines
    expect(lines[1].outcomes.map(o => becameWords(o.became))).toEqual(['Commitment · This week', 'Finished', 'Dropped'])
    expect(becameWords(lines[3].outcomes[1].became)).toMatch(/^Epic · /)
    expect(storyWords(storyOf(st))).toBe('2 goals, 1 epic, 1 open item, 1 recorded done, 1 finished and 1 dropped')
  })

  it('orders lines by number, not as text (line 10 after line 9), groups a range, and stands an item under each line it cites', () => {
    const st = departures()
    st.sources = [source('s1', 12)]
    st.items.push(item('ten', { title: 'Tenth', evidence: [{ sourceId: 's1', from: 10, to: 10, quote: 'Ana: Ten.' }] }), item('nine', { title: 'Ninth', evidence: [{ sourceId: 's1', from: 9, to: 9, quote: 'Nine, no speaker' }, ev(1)] }), item('pair', { title: 'Pair', evidence: [{ sourceId: 's1', from: 5, to: 6, quote: 'Ana: Five and six.' }] }))
    const s = storyOf(st).sources[0]
    expect(s.lines.map(l => `${l.from}-${l.to}`)).toEqual(['1-1', '2-2', '3-3', '4-4', '5-6', '9-9', '10-10'])
    expect(s.lines[5].speaker).toBeNull()
    expect(s.lines[0].outcomes.map(o => o.node)).toEqual(['h:ad:week', 'i:ad:nine'])
    expect(s.cited).toBe(8)
    expect(linesWords(s)).toBe('8 of 12 lines became the plan; the rest stay in the material.')
  })

  it('keeps to the sources asked for, in their order, and is empty for none cited or an unknown source', () => {
    const st = departures()
    st.sources.push(source('s2', 1))
    st.items.push(item('other', { title: 'From the review', evidence: [{ sourceId: 's2', from: 1, to: 1, quote: 'Ola: One gate.' }] }))
    expect(storyOf(st).sources.map(x => x.source.id)).toEqual(['s1', 's2'])
    expect(storyOf(st, ['s2']).sources.map(x => [x.source.id, x.lines.length])).toEqual([['s2', 1]])
    expect(linesWords(storyOf(st, ['s2']).sources[0])).toBe('Its one line became the plan.')
    expect(storyOf(st, ['nope']).sources).toEqual([])
    const empty = { ...departures(), items: [], plans: { week: null, month: null } }
    expect(storyOf(empty).sources).toEqual([])
    expect(storyWords(storyOf(empty))).toBe('Nothing yet')
  })

  it('tells the sample\'s plan, every card counted once', () => {
    const s = storyOf(sampleState(0, '2026-12-13'))
    expect(s.sources.length).toBeGreaterThan(0)
    expect(storyWords(s)).toBe('2 goals, 1 epic and 4 open items')
    const nodes = s.sources.flatMap(x => x.lines.flatMap(l => l.outcomes.map(o => o.node)))
    expect(nodes).toContain('h:~sample:week')
  })

  it('parts a speaker from the words only where the line opens with one', () => {
    expect(spoken('Zoë: Fertig.')).toEqual(['Zoë', 'Fertig.'])
    expect(spoken('  Łukasz:  tak ')).toEqual(['Łukasz', 'tak'])
    expect(spoken('At 10:30 we ship')).toEqual([null, 'At 10:30 we ship'])
    expect(spoken('')).toEqual([null, ''])
  })
})

describe('the pass that read a source', () => {
  it('is the run of the change that marked it groomed: every change of that run, in order', () => {
    const st = departures()
    expect(passReading(st, ['s1'])).toEqual([2, 3])
  })
  it('is the newest such run, and none for a source no pass read or one read by hand', () => {
    const st = departures()
    st.changes.push(change([{ op: 'item.update', id: 'feed', before: { title: 'a' }, after: { title: 'b' } }], 'pass-2'), change([{ op: 'source.groomed', sourceIds: ['s1'] }], 'pass-2'))
    expect(passReading(st, ['s1'])).toEqual([4, 5])
    expect(passReading(st, ['s9'])).toEqual([])
    const byHand = departures()
    byHand.changes[2] = { ...byHand.changes[2], actor: 'user', runId: null }
    expect(passReading(byHand, ['s1'])).toEqual([])
  })
})
