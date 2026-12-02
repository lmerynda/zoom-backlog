import { describe, expect, it } from 'vitest'
import type { Change } from '../src/core/types.ts'
import { undoReason } from '../src/core/undo.ts'

const ch = (seq: number, reason: string, undoes: number | null = null): Change => ({ seq, at: '2026-11-29T10:00:00Z', actor: 'user', runId: null, reason, ops: [], undoes, undoneBy: null })

describe('the log line of an undo', () => {
  const first = ch(11, 'Renamed "Zażółć ✓"')
  const log = [ch(10, 'Moved "a" to Later'), first, ch(12, undoReason(first, [first]), 11)]
  it('undoing a change names it and its reason', () => {
    expect(undoReason(first, log)).toBe('Undo of change 11: Renamed "Zażółć ✓"')
  })
  it('undoing an undo is a redo of the first change, not a nested chain', () => {
    expect(undoReason(log[2], log)).toBe('Redo of change 11: Renamed "Zażółć ✓"')
  })
  it('undoing a redo is an undo of the first change again', () => {
    const redo = ch(13, undoReason(log[2], log), 12)
    expect(undoReason(redo, [...log, redo])).toBe('Undo of change 11: Renamed "Zażółć ✓"')
  })
  it('a chain whose first change is no longer in the log stops at the oldest one it holds', () => {
    const orphan = ch(30, 'Undo of change 2: Moved "b"', 2)
    expect(undoReason(orphan, [orphan])).toBe('Undo of change 30: Undo of change 2: Moved "b"')
  })
  it('counts multi-digit changes by number, not by text', () => {
    const big = ch(100, 'Dropped "x"'), undo = ch(101, undoReason(big, [big]), 100)
    expect(undoReason(undo, [ch(9, 'other'), big, undo])).toBe('Redo of change 100: Dropped "x"')
  })
})
