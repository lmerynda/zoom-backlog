import { describe, expect, it } from 'vitest'
import type { Change } from '../src/core/types.ts'
import { keyUndoTarget, undoReason } from '../src/core/undo.ts'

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

describe('what Ctrl+Z and Ctrl+Shift+Z act on', () => {
  const op = { op: 'item.update' as const, id: 'a', before: { title: 'a' }, after: { title: 'b' } }
  /** A change at minute `m`, by `actor`, undoing `undoes`; `undoneBy` as the server reads it. */
  const at = (seq: number, m: number, o: Partial<Change> = {}): Change => ({ seq, at: `2026-11-29T10:${String(m).padStart(2, '0')}:00Z`, actor: 'user', runId: null, reason: `c${seq}`, ops: [op], undoes: null, undoneBy: null, ...o })
  const log = (changes: Change[], productId = 'harbor') => ({ productId, changes })
  it('undoes your latest change still in effect, not the groomer changes nor material added', () => {
    const changes = [at(1, 1), at(2, 2), at(3, 3, { actor: 'groomer' }), at(4, 4, { ops: [{ op: 'source.add', source: {} as never }] })]
    expect(keyUndoTarget([log(changes)], false)).toEqual({ productId: 'harbor', seq: 2 })
  })
  it('steps back through your changes: an undone one is passed over for the one before it', () => {
    const changes = [at(1, 1), at(2, 2, { undoneBy: 3 }), at(3, 3, { undoes: 2 })]
    expect(keyUndoTarget([log(changes)], false)).toEqual({ productId: 'harbor', seq: 1 })
  })
  it('redoes the last undo first, then the one before, and undoes a redo again', () => {
    // 1 and 2 made, 2 undone by 3, 1 undone by 4: redo acts on 4 (redoing 1) first.
    const changes = [at(1, 1, { undoneBy: 4 }), at(2, 2, { undoneBy: 3 }), at(3, 3, { undoes: 2 }), at(4, 4, { undoes: 1 })]
    expect(keyUndoTarget([log(changes)], true)).toEqual({ productId: 'harbor', seq: 4 })
    // 4 undone by 5 (1 is back): redo now acts on 3, and undo acts on the redo, 5.
    const after = [...changes.slice(0, 3), at(4, 4, { undoes: 1, undoneBy: 5 }), at(5, 5, { undoes: 4 })]
    expect(keyUndoTarget([log(after)], true)).toEqual({ productId: 'harbor', seq: 3 })
    expect(keyUndoTarget([log(after)], false)).toEqual({ productId: 'harbor', seq: 5 })
  })
  it('has nothing to redo once you make a new change after an undo', () => {
    const changes = [at(1, 1, { undoneBy: 2 }), at(2, 2, { undoes: 1 }), at(3, 3)]
    expect(keyUndoTarget([log(changes)], true)).toBeNull()
  })
  it('picks the latest across products by time, then by number (10 after 9)', () => {
    const logs = [log([at(9, 5), at(10, 5)], 'harbor'), log([at(3, 4)], 'ledgerly')]
    expect(keyUndoTarget(logs, false)).toEqual({ productId: 'harbor', seq: 10 })
  })
  it('is null with no changes, or none of yours', () => {
    expect(keyUndoTarget([], false)).toBeNull()
    expect(keyUndoTarget([log([at(1, 1, { actor: 'groomer' })])], false)).toBeNull()
    expect(keyUndoTarget([log([])], true)).toBeNull()
  })
})
