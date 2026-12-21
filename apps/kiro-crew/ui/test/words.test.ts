/** The words and groupings the pages are made of. */
import { expect, test } from 'vitest'
import manifest from '../../app.json'
import { undoRoot, undoReason } from '../../../../src/core/undo.ts'
import { type Change, type Op, failureOf, horizonLabel, horizonOrder, horizonWords, inForce, matches, passes, steps, takingBack, tally, undoable } from '../src/data'
import { PANEL, groomChat, itemChat, productsChat, subjectOf } from '../src/chat'
import { mapReach } from '../src/place'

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

test.each([
  ['http://127.0.0.1:5190', 'localhost', 'here'],
  ['https://backlog.example', '127.0.0.1', 'here'],
  ['http://127.0.0.1:5190', 'laptop.example', 'nowhere'],
  ['https://backlog.example', 'laptop.example', 'tab'],
])('the map of %s, from a dashboard at %s, can be shown %s', (server, dashboard, reach) => expect(mapReach(server, dashboard)).toBe(reach))

test.each([
  ['what the app says itself, with its reason', { status: 502, body: '{"error":"Nothing is running.","detail":"[WinError 10061] refused"}' }, 'Nothing is running.', '[WinError 10061] refused'],
  ['what the app says itself, without one', { status: 409, body: '{"error":"already undone","detail":null}' }, 'already undone', null],
  ['a raw reason in the same form', { status: 502, body: '{"error":"cannot reach it: [WinError 10061]"}' }, /^The dashboard did not pass this on/, '502: cannot reach it: [WinError 10061]'],
  ['an answer that is no JSON', { status: 502, message: 'API 502', body: '<h1>Bad Gateway</h1>' }, /^The dashboard did not pass this on/, '502: <h1>Bad Gateway</h1>'],
  ['an empty answer', { status: 500, message: 'API 500: ', body: '' }, /^The dashboard did not pass this on/, '500: API 500: '],
  ['no answer', new TypeError('Failed to fetch'), /^The dashboard is not answering/, 'Failed to fetch'],
])('of an error the person reads words, and the raw reason is kept apart: %s', (_, reason, words, detail) => {
  const failure = failureOf(reason)
  expect(failure.text).toMatch(words)
  expect(failure.detail).toBe(detail)
})

test('each of the app’s chats names its thing in its key, and the tab beside it is one the dashboard knows', () => {
  const atlas = { id: 'atlas-search', name: 'Atlas' }
  const chats = [groomChat('0a1b2c3d', atlas), itemChat('0a1b2c3d', atlas, { id: 'it.1-2', title: 'x' }), productsChat('0a1b2c3d')]
  expect(chats.map(({ key }) => subjectOf(`zoom-backlog-${key}`))).toEqual([{ product: 'atlas-search' }, { product: 'atlas-search', item: 'it.1-2' }, {}].map((thing) => ({ server: '0a1b2c3d', thing })))
  for (const other of ['zoom-backlog-else', 'zoom-backlog-groom-atlas', 'zoom-backlog-0a1b2c3d-groom-', 'zoom-backlog-0A1B2C3D-everything']) expect(subjectOf(other)).toBeNull()
  expect(manifest.contributes.panelTabs.map(({ id }) => id)).toContain(PANEL)
})
