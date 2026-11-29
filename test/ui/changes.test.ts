import { describe, expect, it } from 'vitest'
import type { Change } from '../../src/core/types.ts'
import { undoWords } from '../../src/ui/changes.ts'

const ch = (seq: number, reason: string, undoes: number | null = null): Change => ({ seq, at: '2026-11-29T10:00:00Z', actor: 'user', runId: null, reason, ops: [], undoes, undoneBy: null })

describe('undo button words', () => {
  const log = [ch(9, 'Moved "Ünïcode ✓" to This month'), ch(10, 'Undid #9', 9), ch(11, 'Undid #10', 10), ch(12, 'Undid #11', 11)]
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
    expect(undoWords(ch(30, 'Undid #2', 2), log)).toEqual({ word: 'Undo', label: 'Undo #30: Undid #2' })
  })
})
