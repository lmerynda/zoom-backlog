import { describe, expect, it } from 'vitest'
import { changeTarget, changesOpen, setChangesOpen, spanText } from '../../src/ui/population.ts'
import type { Change, Op } from '../../src/core/types.ts'

const change = (ops: Op[]): Change => ({ seq: 7, at: '2026-12-14T09:10:00Z', actor: 'groomer', runId: 'r1', reason: 'groomed', ops }) as Change

describe("Recent changes lists every change the groomer made, each going to what it changed", () => {
  it('goes to the item a change touched before its column or product', () => {
    const plan = { op: 'plan.set', before: null, after: { horizon: 'week' } } as unknown as Op
    const item = { op: 'item.update', id: 'it-9', before: {}, after: {} } as unknown as Op
    expect(changeTarget('atlas', change([plan, item]))).toBe('i:atlas:it-9')
    expect(changeTarget('atlas', change([plan]))).toBe('h:atlas:week')
    expect(changeTarget('atlas', change([]))).toBe('p:atlas')
  })

  it('says a group’s time range, the day once where it is one day', () => {
    expect(spanText('2026-12-13T18:20:00', '2026-12-13T18:20:00')).toBe('13 Dec, 18:20')
    // One pass in one minute is said once, never "18:20–18:20".
    expect(spanText('2026-12-13T18:20:01', '2026-12-13T18:20:59')).toBe('13 Dec, 18:20')
    expect(spanText('2026-12-13T08:05:00', '2026-12-13T18:20:00')).toBe('13 Dec, 08:05–18:20')
    expect(spanText('2026-12-13T18:20:00', '2026-12-14T09:10:00')).toBe('13 Dec, 18:20 – 14 Dec, 09:10')
  })

  it('keeps which products are listed open, and says whether that changed', () => {
    expect(setChangesOpen([])).toBe(false)
    expect(setChangesOpen(['atlas-warehouse-ops', 'börse'])).toBe(true)
    expect(setChangesOpen(['börse', 'atlas-warehouse-ops'])).toBe(false)
    expect(changesOpen().sort()).toEqual(['atlas-warehouse-ops', 'börse'])
    expect(setChangesOpen([])).toBe(true)
    expect(changesOpen()).toEqual([])
  })
})
