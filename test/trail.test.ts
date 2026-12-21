// The decision trail: an item's evidence as said, its commitment history from the log, and each line's references back.
import { describe, expect, it } from 'vitest'
import type { Change, Evidence, Item, ProductState } from '../src/core/types.ts'
import { citations, citeHash, dayMonth, footprint, footprintWords, meetingName, momentsOf, previousCommitment, readCite, saysHorizon, speakerOf, timingOf, trailOf } from '../src/trail.ts'

const ev = (sourceId: string, from: number, quote: string, to = from): Evidence => ({ sourceId, from, to, quote })
const item = (id: string, f: Partial<Item> = {}): Item => ({ id, productId: 'p', parentId: null, kind: 'item', title: id, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f })
const change = (seq: number, f: Partial<Change>): Change => ({ seq, at: `2026-12-0${seq}T10:00:00.000Z`, actor: 'groomer', runId: null, reason: `change ${seq}`, ops: [], undoes: null, undoneBy: null, ...f })

function state(items: Item[], changes: Change[] = []): ProductState {
  return {
    product: { id: 'p', name: 'Identity', vision: '', slot: 0 },
    items,
    plans: { week: { horizon: 'week', goal: 'Start passkeys first.', from: '2026-11-30', to: '2026-12-06', evidence: [ev('sprint', 3, 'Zoë: Goal for the week: start passkeys first.')] }, month: null },
    sources: [
      { id: 'sprint', productId: 'p', kind: 'transcript', title: 'Sprint planning, 30 Nov', occurredOn: '2026-11-30', addedAt: '', lineCount: 9, groomed: true },
      { id: 'offsite', productId: 'p', kind: 'transcript', title: 'Roadmap offsite, 20 Nov', occurredOn: '2026-11-20', addedAt: '', lineCount: 40, groomed: true },
      { id: 'retro', productId: 'p', kind: 'notes', title: 'Retro, 27 Nov', occurredOn: '2026-11-27', addedAt: '', lineCount: 5, groomed: true },
    ],
    changes,
  }
}

const login = item('login', {
  title: 'Instrument login flow',
  evidence: [ev('sprint', 5, 'Lena: This sprint I take instrument login flow.'), ev('offsite', 4, 'Dev: In Q1 2027 we instrument login flow so partners stop asking for it.')],
})

describe('speakers', () => {
  it('reads the name a transcript line opens with, one or two capitalised words, accents too', () => {
    expect(speakerOf('Dev: In Q1 2027 we go.', 'transcript')).toEqual({ speaker: 'Dev', words: 'In Q1 2027 we go.' })
    expect(speakerOf('Zoë: Goal for the week: start.', 'transcript')).toEqual({ speaker: 'Zoë', words: 'Goal for the week: start.' })
    expect(speakerOf('Ana Lima: yes.', 'transcript').speaker).toBe('Ana Lima')
    expect(speakerOf('Tomás: ok', 'transcript').speaker).toBe('Tomás')
  })
  it('names nobody in a heading, a line of notes, an empty line or a lowercase lead', () => {
    expect(speakerOf('Goal for the week: start.', 'transcript').speaker).toBeNull()
    expect(speakerOf('Risk: Payments is late.', 'notes').speaker).toBeNull()
    expect(speakerOf('', 'transcript')).toEqual({ speaker: null, words: '' })
    expect(speakerOf('note: lower', 'transcript').speaker).toBeNull()
    expect(speakerOf('Dev:', 'transcript').speaker).toBeNull()
  })
})

describe('the horizon words commit to', () => {
  it('reads a quarter, a week or sprint and a month, the first one said', () => {
    expect(saysHorizon('In Q1 2027 we instrument login flow')).toBe('2027-Q1')
    expect(saysHorizon('This sprint I take it')).toBe('week')
    expect(saysHorizon('Goal for the week: start')).toBe('week')
    expect(saysHorizon('Goal for the month: done, then Q2 2027')).toBe('month')
    expect(saysHorizon('Then, Q12 2027: no; Q4 2028: yes')).toBe('2028-Q4')
  })
  it('names none where none is said', () => {
    expect(saysHorizon('')).toBeNull()
    expect(saysHorizon('We should do it someday')).toBeNull()
    expect(saysHorizon('Q5 2027')).toBeNull()
  })
})

describe('an item trail', () => {
  it('lists what was said in the order it was said, by meeting date then line', () => {
    const t = trailOf(state([login]), login)
    expect(t.said.map(s => [s.source?.title, s.evidence.from, s.speaker])).toEqual([['Roadmap offsite, 20 Nov', 4, 'Dev'], ['Sprint planning, 30 Nov', 5, 'Lena']])
    expect(t.said[0].words).toBe('In Q1 2027 we instrument login flow so partners stop asking for it.')
  })
  it('compares commitments when the evidence and where the item is now name different horizons', () => {
    const t = trailOf(state([login]), login)
    expect(t.commitments.map(c => [c.by, c.horizon])).toEqual([['said', '2027-Q1'], ['interpreted', 'week'], ['now', 'week']])
    expect(t.differs).toBe(true)
  })
  it('tells words that name a quarter (said) from a horizon read out of relative words (interpreted), with the words it was read from', () => {
    const t = trailOf(state([login]), login)
    expect(t.said.map(s => s.reading)).toEqual([{ phrase: 'In Q1 2027', literal: true }, { phrase: 'This sprint', literal: false }])
    expect(t.commitments.filter(c => c.by !== 'now').map(c => [c.by, c.phrase, c.who, c.label])).toEqual([
      ['said', 'In Q1 2027', 'Dev', 'Roadmap offsite'], ['interpreted', 'This sprint', 'Lena', 'Sprint planning']])
    const none = item('n', { evidence: [ev('retro', 2, 'Went well: shipped the fixes.')] })
    expect(trailOf(state([none]), none).said[0].reading).toBeNull()
  })
  it('has nothing to compare where every commitment agrees, or there is none', () => {
    const same = item('x', { horizon: 'week', evidence: [ev('sprint', 5, 'Lena: This sprint I take it.')] })
    expect(trailOf(state([same]), same).differs).toBe(false)
    const bare = item('y')
    const t = trailOf(state([bare]), bare)
    expect([t.said, t.steps, t.differs]).toEqual([[], [], false])
  })
  it('reads the item history from the log: created, moved, done, renamed, with undone steps struck and left out of the comparison', () => {
    const changes = [
      change(1, { ops: [{ op: 'item.create', item: { ...login, horizon: '2027-Q1' } }] }),
      change(2, { actor: 'user', reason: 'Pulled in for the sprint', ops: [{ op: 'item.update', id: 'login', before: { horizon: '2027-Q1' }, after: { horizon: 'week' } }] }),
      change(3, { ops: [{ op: 'item.update', id: 'login', before: { horizon: 'week' }, after: { horizon: 'later' } }], undoneBy: 4 }),
      change(4, { undoes: 3, ops: [{ op: 'item.update', id: 'login', before: { horizon: 'later' }, after: { horizon: 'week' } }] }),
      change(5, { ops: [{ op: 'item.update', id: 'other', before: { horizon: 'week' }, after: { horizon: 'month' } }, { op: 'item.update', id: 'login', before: { title: 'a', status: 'open' }, after: { title: 'b', status: 'done' } }] }),
    ]
    const t = trailOf(state([login], changes), login)
    expect(t.steps.map(s => [s.seq, s.what, s.from, s.to, s.undone])).toEqual([
      [1, 'created', null, 'Q1 2027', false], [2, 'moved', 'Q1 2027', 'This week', false], [3, 'moved', 'This week', 'Later', true],
      [4, 'moved', 'Later', 'This week', false], [5, 'status', 'Open', 'Done', false], [5, 'renamed', 'a', 'b', false],
    ])
    expect(t.commitments.filter(c => c.by === 'recorded').map(c => [c.horizon, c.who])).toEqual([['2027-Q1', 'Groomer'], ['week', 'You']])
    // The undo is read as the strike on the move it undid: the chronology has no row of its own for it.
    expect(momentsOf(t).flatMap(m => (m.k === 'step' ? [[m.step.seq, m.step.undone]] : []))).toEqual([[1, false], [2, false], [3, true], [5, false], [5, false]])
  })
  it('dates a recorded commitment on the day its history step shows, in the reader\'s time zone, even near midnight', () => {
    // Review 3, flaw 10: 2026-12-14T04:19Z was the Recorded row's 14 Dec and the history's 13 Dec in a zone behind UTC.
    for (const at of ['2026-12-14T04:19:39.137Z', '2026-12-13T23:59:59.999Z', '2026-12-31T23:30:00Z', '2027-01-01T00:10:00+14:00']) {
      const t = trailOf(state([login], [{ ...change(1, { ops: [{ op: 'item.create', item: { ...login, horizon: '2027-Q1' } }] }), at }]), login)
      const recorded = t.commitments.find(c => c.by === 'recorded')!, d = new Date(at)
      expect(dayMonth(recorded.on)).toBe(dayMonth(t.steps[0].at))
      expect(recorded.on).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
    }
  })
  it('keeps a meeting\'s date as written, whatever the reader\'s time zone', () => {
    expect(dayMonth('2026-12-14')).toBe('14 Dec')
    expect(dayMonth('2027-01-01')).toBe('1 Jan')
  })
})

describe('referenced by', () => {
  const kids = [
    login,
    item('token', { kind: 'epic', title: 'Token exchange', horizon: '2027-Q2', evidence: [ev('offsite', 4, 'Dev: In Q1 2027 we instrument login flow so partners stop asking for it.'), ev('offsite', 10, 'x\ny', 11)] }),
    item('gone', { status: 'dropped', evidence: [ev('offsite', 4, 'Dev: …')] }),
    item('shipped', { status: 'done', evidence: [ev('retro', 3, 'Done this month: a.')] }),
  ]
  it('maps each cited line to every item and goal it supports, a range on each of its lines, dropped items left out', () => {
    const c = citations(state(kids), 'offsite')
    expect(c.get(4)!.map(r => [r.node, r.where])).toEqual([['i:p:login', 'This week'], ['i:p:token', 'Q2 2027']])
    expect(c.get(10)!.map(r => r.node)).toEqual(['i:p:token'])
    expect(c.get(11)!.map(r => r.node)).toEqual(['i:p:token'])
    expect(c.has(5)).toBe(false)
    expect(citations(state(kids), 'retro').get(3)![0].where).toBe('Done')
  })
  it('names a plan goal by its column', () => {
    const c = citations(state(kids), 'sprint')
    expect(c.get(3)).toEqual([{ node: 'h:p:week', itemId: null, kind: 'goal', title: 'Start passkeys first.', where: "This week's goal", status: null }])
  })
  it('lights a meeting footprint once per card, goals first, and says what it lights', () => {
    const f = footprint(state(kids), 'sprint')
    expect(f.map(r => r.node)).toEqual(['h:p:week', 'i:p:login'])
    expect(footprintWords(f)).toBe('1 item and 1 goal')
    expect(footprintWords(footprint(state(kids), 'offsite'))).toBe('2 items')
    expect(footprintWords([])).toBe('nothing on the map')
    expect(footprint(state(kids), 'nope')).toEqual([])
  })
})

describe('dates and names', () => {
  it('says a meeting date as day and month, a bad one as given', () => {
    expect(dayMonth('2026-11-20')).toBe('20 Nov')
    expect(dayMonth('2027-01-05')).toBe('5 Jan')
    expect(dayMonth('someday')).toBe('someday')
    expect(dayMonth('')).toBe('')
  })
  it('drops the date a meeting title ends with when it is the meeting date, and only then', () => {
    expect(meetingName('Roadmap offsite, 20 Nov', '2026-11-20')).toBe('Roadmap offsite')
    expect(meetingName('Roadmap offsite, 20 Nov', '2026-11-21')).toBe('Roadmap offsite, 20 Nov')
    expect(meetingName(', 20 Nov', '2026-11-20')).toBe(', 20 Nov')
    expect(meetingName('Réunion, 3 Déc', '2026-12-03')).toBe('Réunion, 3 Déc')
  })
  it('finds the earliest commitment that differs from now', () => {
    const t = trailOf(state([login]), login)
    expect(previousCommitment(t.commitments)?.horizon).toBe('2027-Q1')
    expect(previousCommitment([])).toBeNull()
    expect(previousCommitment([{ horizon: 'week', on: '', by: 'now', label: '', who: null, phrase: null }])).toBeNull()
  })
})

describe('a citation address', () => {
  it('round-trips product, source and lines, non-ASCII and slashes escaped', () => {
    const h = citeHash('atlas-idéntity', { sourceId: 's/1', from: 4, to: 12 })
    expect(readCite(h)).toEqual({ productId: 'atlas-idéntity', sourceId: 's/1', from: 4, to: 12 })
  })
  it('refuses a malformed, zero or reversed range', () => {
    for (const bad of ['', '#cite=', '#cite=p/s/0-1', '#cite=p/s/5-4', '#cite=p/s/-1-2', '#cite=p/s/a-b', '#other=p/s/1-1']) expect(readCite(bad)).toBeNull()
  })
})

describe('one chronology and how the timing moved (Astra 6.3 review 4, proposal E)', () => {
  const created = (reason: string, horizon: Item['horizon'] = 'week', actor: Change['actor'] = 'groomer') =>
    change(1, { actor, reason, at: '2026-12-01T10:00:00.000Z', ops: [{ op: 'item.create', item: { ...login, horizon } }] })
  it('reads what was said and what the log did as one line of time, a meeting before a change on its day', () => {
    const sameDay = change(2, { at: '2026-11-30T12:00:00.000Z', ops: [{ op: 'item.update', id: 'login', before: { horizon: 'week' }, after: { horizon: 'month' } }] })
    const t = trailOf(state([login], [created('Q1 2027 from the roadmap offsite'), sameDay]), login)
    expect(momentsOf(t).map(m => (m.k === 'said' ? `said ${m.said.evidence.sourceId}` : `step ${m.step.seq}`))).toEqual(['said offsite', 'said sprint', 'step 2', 'step 1'])
    expect(momentsOf({ said: [], steps: [] })).toEqual([])
  })
  it('says the timing changed when the later words stand and the log recorded them, and what the recorded reason cites', () => {
    const t = trailOf(state([login], [created('Q1 2027 from the roadmap offsite')]), login)
    expect(timingOf(t)).toEqual({ changed: true, head: 'The timing changed',
      text: 'from Q1 2027 at Roadmap offsite (20 Nov) to This week at Sprint planning (30 Nov). Recorded for This week. The groomer’s explanation refers to Q1 2027.' })
  })
  it('says nothing more of a reason that cites the period it recorded, or none, and names your own note as yours', () => {
    expect(timingOf(trailOf(state([login], [created('Pulled into this week')]), login))!.text).toMatch(/Recorded for This week\.$/)
    expect(timingOf(trailOf(state([login], [created('as discussed')]), login))!.text).toMatch(/Recorded for This week\.$/)
    expect(timingOf(trailOf(state([login], [created('Q2 2027, said Ana', 'week', 'user')]), login))!.text).toMatch(/Your note refers to Q2 2027\.$/)
  })
  it('calls it a difference, not a change, when the log records other than the latest words, and says where it is now', () => {
    const later = item('login', { ...login, horizon: 'later' })
    const t = trailOf(state([later], [created('Q1 2027 from the roadmap offsite', '2027-Q1')]), later)
    expect(timingOf(t)).toEqual({ changed: false, head: 'The evidence and the log differ.',
      text: 'Said for Q1 2027 at Roadmap offsite (20 Nov), then for This week at Sprint planning (30 Nov). Recorded for Q1 2027. Now in Later.' })
  })
  it('says a finished item is done rather than where it was', () => {
    const done = item('login', { ...login, status: 'done' })
    expect(timingOf(trailOf(state([done], [created('x', '2027-Q1')]), done), 'done')!.text).toMatch(/Now done\.$/)
  })
  it('has nothing to say where every period agrees', () => {
    const same = item('x', { horizon: 'week', evidence: [ev('sprint', 5, 'Lena: This sprint I take it.')] })
    expect(timingOf(trailOf(state([same]), same))).toBeNull()
  })
})
