import { describe, expect, it } from 'vitest'
import type { Change } from '../../src/core/types.ts'
import { cardsTouched, changedSpan, undoWords } from '../../src/ui/changes.ts'

describe('the changed part of a long text', () => {
  const head = 'The queue survives a restart or a crash. Done when airplane-mode edits are still there after killing the app.'
  it('shows a short text whole', () => {
    expect(changedSpan('Sync', 'Sync you can trust')).toEqual(['Sync', 'Sync you can trust'])
    expect(changedSpan('', 'x')).toEqual(['', 'x'])
  })
  it('shows the end that changed, not the common opening', () => {
    const [b, a] = changedSpan(head, `${head} Now with a journal.`)
    expect(b.startsWith('…')).toBe(true)
    expect(a).toContain('Now with a journal.')
    expect(b).not.toContain('The queue survives')
  })
  it('shows a change in the middle with a little either side', () => {
    const [b, a] = changedSpan(head, head.replace('airplane-mode', 'offline'))
    expect(b).toContain('airplane-mode')
    expect(a).toContain('offline')
    expect(b.startsWith('…') && b.endsWith('…')).toBe(true)
  })
  it('keeps a long rewrite within its room', () => {
    const [b, a] = changedSpan('a'.repeat(200), 'b'.repeat(200))
    expect([...b].length).toBeLessThanOrEqual(61)
    expect(a.endsWith('…')).toBe(true)
  })
  it('counts characters, never splitting one in two', () => {
    const long = `${'é'.repeat(70)}🙂`
    const [, a] = changedSpan(long, `${'é'.repeat(70)}🙃`)
    expect(a.endsWith('🙃')).toBe(true)
  })
})

describe('cards a change touches', () => {
  const c = (ops: Change['ops']): Change => ({ seq: 1, at: '', actor: 'groomer', runId: 'r', reason: '', ops, undoes: null, undoneBy: null })
  it('names each op\'s card once, a summary-only edit included', () => {
    expect(cardsTouched('harbor', [c([
      { op: 'item.update', id: 'sync-queue', before: { summary: 'a' }, after: { summary: 'b' } },
      { op: 'item.update', id: 'sync-queue', before: { title: 'a' }, after: { title: 'b' } },
      { op: 'plan.set', before: null, after: { horizon: 'month', from: '2026-12-01', to: '2026-12-31', goal: 'g', evidence: [] } },
      { op: 'source.groomed', sourceIds: ['s1'] },
    ])])).toEqual(['i:sync-queue', 'h:harbor:month', 'p:harbor'])
  })
  it('is empty for no changes', () => { expect(cardsTouched('harbor', [])).toEqual([]) })
})

const ch = (seq: number, reason: string, undoes: number | null = null): Change => ({ seq, at: '2026-11-29T10:00:00Z', actor: 'user', runId: null, reason, ops: [], undoes, undoneBy: null })

describe('undo button words', () => {
  const log = [ch(9, 'Moved "Ünïcode ✓" to This month'), ch(10, 'Undo of change 9: Moved', 9), ch(11, 'Redo of change 9: Moved', 10), ch(12, 'Undo of change 9: Moved', 11)]
  it('names the change it undoes', () => {
    expect(undoWords(log[0], log)).toEqual({ word: 'Undo', label: 'Undo #9: Moved "Ünïcode ✓" to This month' })
  })
  it('says Redo on an undo, naming the first change', () => {
    expect(undoWords(log[1], log)).toEqual({ word: 'Redo', label: 'Redo #9: Moved "Ünïcode ✓" to This month' })
  })
  it('alternates down a longer chain', () => {
    expect(undoWords(log[2], log).word).toBe('Undo')
    expect(undoWords(log[3], log)).toEqual({ word: 'Redo', label: 'Redo #9: Moved "Ünïcode ✓" to This month' })
  })
  it('stops at a change no longer in the log', () => {
    expect(undoWords(ch(30, 'Undo of change 2: Moved', 2), log)).toEqual({ word: 'Undo', label: 'Undo #30: Undo of change 2: Moved' })
  })
})
