/** The words and groupings the pages are made of. */
import { expect, test } from 'vitest'
import { textToLines } from '../../../../src/core/sources.ts'
import { undoRoot, undoReason } from '../../../../src/core/undo.ts'
import { readCaptions } from '../src/captions'
import { type Change, type Op, errorText, horizonLabel, horizonOrder, horizonWords, inForce, matches, passes, steps, takingBack, tally, undoable } from '../src/data'
import { mapUrl } from '../src/place'

const change = (seq: number, ops: unknown[], more: Partial<Change> = {}): Change => ({
  seq, at: '2026-12-19T12:00:00Z', actor: 'groomer', runId: 'a', reason: 'r', undoes: null, undoneBy: null, ops: ops as Op[], ...more,
})
const create = (id: string) => ({ op: 'item.create', item: { id, kind: 'item' } })
const update = (id: string, after: object, before: object = {}) => ({ op: 'item.update', id, before, after })

test('horizons stand in the order of time, quarters by year and not by text', () => {
  expect(horizonOrder(['later', '2028-Q1', '2027-Q4', 'week', '2027-Q4'])).toEqual(['week', 'month', '2027-Q4', '2028-Q1', 'later'])
  expect(horizonLabel('2027-Q4')).toBe('Q4 2027')
  expect(['week', 'later', '2027-Q4'].map((one) => horizonWords(one as 'week'))).toEqual(['this week', 'later', 'Q4 2027'])
})

test('a run counts each item once, by the most it went through', () => {
  expect(tally([change(1, [create('a'), create('b')]), change(2, [update('a', { horizon: 'week' }), update('c', { horizon: 'week' })]), change(3, [update('d', { status: 'done' })])]))
    .toBe('2 added, 1 finished, 1 moved')
  expect(tally([])).toBe('')
})

test('runs are told apart even when a person edits between their changes, and edits by hand stay in their place', () => {
  const found = passes([
    change(1, []), change(2, [], { runId: null, actor: 'user' }), change(3, []), change(4, [], { runId: null, actor: 'user' }), change(5, [], { runId: null, actor: 'user' }), change(6, [], { runId: 'b' }),
  ])
  expect(found.map((pass) => [pass.run, pass.changes.map((one) => one.seq)])).toEqual([['b', [6]], [null, [5, 4]], ['a', [3, 1]], [null, [2]]])
})

test('a step says what happened in words', () => {
  const [moved, waits, goal] = steps(change(1, [
    update('a', { horizon: 'week', status: 'open' }, { horizon: 'later', status: 'dropped' }),
    update('b', { blockedBy: ['a'] }, { blockedBy: [] }),
    { op: 'plan.set', before: { horizon: 'week', goal: 'Old' }, after: null },
  ]))
  expect([moved.text, waits.text, goal.text]).toEqual(['reopened, Later → This week', 'got a blocker', 'Week goal removed'])
})

test('only a change that did something to the plan can be undone, once', () => {
  expect(undoable(change(1, [{ op: 'source.add', source: {} }]))).toBe(false)
  expect(undoable(change(1, [create('a'), { op: 'source.groomed', sourceIds: [] }]))).toBe(true)
  expect(undoable(change(1, [create('a')], { undoneBy: 2 }))).toBe(false)
})

test('a search finds every word anywhere, in any case and script', () => {
  expect(matches('ŻÓŁW fast', 'A fast thing', 'for the żółw')).toBe(true)
  expect(matches('fast slow', 'A fast thing')).toBe(false)
  expect(matches('', 'anything')).toBe(true)
})

test('whether a change holds, and what its button does, agrees with the undo chain of the backlog itself', () => {
  for (let length = 1; length <= 6; length++) {
    const chain = Array.from({ length }, (_, n) => change(n + 1, [create('a')], { undoes: n || null, undoneBy: n + 1 < length ? n + 2 : null }))
    const core = chain as unknown as Parameters<typeof undoRoot>[1]
    const end = chain.at(-1)!
    const { depth } = undoRoot(core.at(-1)!, core)
    expect([inForce(chain[0], chain), takingBack(end, chain)], `${length} long`).toEqual([depth % 2 === 0, depth % 2 ? 'Redo' : 'Undo'])
    expect(undoReason(core.at(-1)!, core)).toContain(takingBack(end, chain))
    expect(inForce(end, chain)).toBe(true)
  }
})

const CUE = '00:00:01.000 --> 00:00:02.000'
/** What is read from a text, what would be lost of it, and what the backlog itself would keep of it as captions. */
test.each([
  ['nothing at all', '', 0, []],
  ['notes', 'Zoë: 1\n2', 0, ['Zoë: 1', '2']],
  ['only a header', 'WEBVTT\n\n', 0, []],
  ['plain captions', `\uFEFFWEBVTT\nKind: captions\n\n1\n${CUE}\n<v Zoë>Żółw</v>\n\na1b2-3\n${CUE}\n\n12\n`, 2, ['12']],
  ['subrip', '1\r\n00:00:01,000 --> 00:00:02,000\r\n<i>Hi</i>\r\n', 1, []],
  ['a header with words', `WEBVTT launch notes\n\n${CUE}\nHi`, 1, ['launch notes']],
  ['a note', `WEBVTT\n\nNOTE ask Zoë\nabout it\n\n${CUE}\nHi`, 1, ['ask Zoë', 'about it']],
  ['words between the cues', `WEBVTT\n\nThis is important\n\n${CUE}\nHi`, 1, ['This is important']],
  ['a cue named in words', `Opening\n${CUE}\nHi`, 1, ['Opening']],
  ['angle brackets that are no markup', `${CUE}\nPut it in <the box> now`, 1, ['<the box>']],
])('of %s read as captions', (_, text, cues, lost) => {
  expect(readCaptions(text)).toEqual({ cues, lost })
  const kept = textToLines(text, 'material.vtt').join('\n')
  for (const words of lost) expect(kept).not.toContain(words)
  // Every line that is neither kept nor said to be lost is a time, a cue's name, or a header.
  const gone = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim() && !kept.includes(line.replace(/<\/?[a-z][^>]*>/g, '').trim()))
  for (const line of gone.filter((one) => !lost.some((words) => one.includes(words)))) expect(line).toMatch(/-->|^\S*\d\S*$|^WEBVTT$|^Kind:/)
})

test.each([
  ['http://127.0.0.1:5190', 'localhost', 'http://127.0.0.1:5190/?at=p%3Aatlas'],
  ['http://127.0.0.1:5190', 'laptop.example', null],
  ['https://backlog.example', 'laptop.example', 'https://backlog.example/?at=p%3Aatlas'],
])('the map of %s from a dashboard at %s is %s', (server, dashboard, url) => expect(mapUrl(server, 'p:atlas', dashboard)).toBe(url))

test('an error is told in the words of whoever refused', () => {
  expect(errorText({ message: '409', body: '{"error":"already undone"}' })).toBe('already undone')
  expect(errorText({ message: '502 Bad Gateway', body: 'proxy died' })).toBe('proxy died')
  expect(errorText(new Error('network down'))).toBe('network down')
})
