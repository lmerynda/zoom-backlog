import { describe, expect, it } from 'vitest'
import type { Change, Op } from '../../src/core/types.ts'
import { watchRuns, type Run } from '../../src/ui/passlive.ts'
import { stepMs } from '../../src/ui/replay.ts'

const c = (seq: number, runId: string | null, ops: Op[] = [], actor: 'groomer' | 'user' = 'groomer'): Change => ({ seq, at: '', actor, runId, reason: '', ops, undoes: null, undoneBy: null })
const groomed: Op = { op: 'source.groomed', sourceIds: ['s'] }

describe('watching a groom pass arrive from the live stream', () => {
  it('gathers a run’s changes until its source.groomed ends it', () => {
    const runs = new Map<string, Run>()
    expect(watchRuns(runs, 'p', [c(5, 'r1')], 0).map(r => [r.seqs, r.ended])).toEqual([[[5], false]])
    expect(watchRuns(runs, 'p', [c(6, 'r1'), c(7, 'r1', [groomed])], 10).map(r => [r.seqs, r.ended, r.last])).toEqual([[[5, 6, 7], true, 10]])
  })
  it('ignores your own changes and the groomer’s without a run id', () => {
    const runs = new Map<string, Run>()
    expect(watchRuns(runs, 'p', [c(1, null), c(2, 'r', [], 'user')], 0)).toEqual([])
    expect(runs.size).toBe(0)
  })
  it('keeps runs of two products, and a run id seen again after it ended, apart', () => {
    const runs = new Map<string, Run>()
    watchRuns(runs, 'p', [c(1, 'r', [groomed])], 0)
    const [again] = watchRuns(runs, 'p', [c(9, 'r')], 5)
    expect([again.seqs, again.ended]).toEqual([[9], false])
    const [other] = watchRuns(runs, 'q', [c(1, 'r')], 5)
    expect(other.productId).toBe('q')
  })
})

describe('the pace of a replay', () => {
  it('plays ten changes in about ten seconds, a long rewind faster but never under 260 ms a step, and slower under reduced motion', () => {
    expect(stepMs(10, false)).toBe(1000)
    expect(stepMs(1, false)).toBe(1000)
    expect(stepMs(30, false)).toBeCloseTo(366.7, 0)
    expect(stepMs(144, false)).toBe(260)
    expect(stepMs(0, false)).toBe(1000)
    expect(stepMs(10, true)).toBe(1800)
  })
})
