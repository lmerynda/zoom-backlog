// The sample meeting is a log the server itself would accept: every quote matches its lines, every op is valid in order.
import { describe, expect, it } from 'vitest'
import { applyOp, emptyState } from '../src/core/fold.ts'
import { checkOps } from '../src/core/validate.ts'
import { planEnded } from '../src/core/horizon.ts'
import { isSample, SAMPLE_ID, sampleChanges, sampleSource, sampleState } from '../src/sample.ts'
import type { Source } from '../src/core/types.ts'

describe('the sample meeting', () => {
  for (const today of ['2026-12-13', '2027-02-28', '2028-12-31']) {
    it(`passes the server's own checks, change by change, on ${today}`, () => {
      let state = emptyState({ id: SAMPLE_ID, name: 'Sample', vision: '', slot: 0 })
      let sources = new Map<string, Source>()
      for (const c of sampleChanges(today)) {
        expect(checkOps({ state, sources, applyOp, others: () => undefined }, c.ops, { allowSourceAdd: true }), c.reason).toBeNull()
        for (const op of c.ops) { if (op.op === 'source.add') sources = new Map(sources).set(op.source.id, op.source); state = applyOp(state, op) }
      }
    })
    it(`is current on ${today}: its plans start that day and have not ended`, () => {
      const st = sampleState(3, today)
      expect(st.plans.week?.from).toBe(today)
      expect(planEnded(st.plans.week!, today)).toBe(false)
      expect(planEnded(st.plans.month!, today)).toBe(false)
      expect(st.plans.week!.to < st.plans.month!.to).toBe(true)
    })
  }

  it('reads as one groomer pass over one meeting, every item citing it, the meeting marked read', () => {
    const st = sampleState(12, '2026-12-13')
    const pass = st.changes.filter(c => c.actor === 'groomer')
    expect(new Set(pass.map(c => c.runId)).size).toBe(1)
    expect(st.sources).toHaveLength(1)
    expect(st.sources[0].groomed).toBe(true)
    expect(st.items.length).toBeGreaterThan(3)
    expect(st.items.every(i => i.evidence.length > 0 && i.evidence.every(e => e.sourceId === sampleSource('2026-12-13').id))).toBe(true)
    expect(st.product.slot).toBe(12)
    expect(st.product.name).toMatch(/^Sample/)
  })

  it('has an id the server never makes', () => {
    expect(isSample(SAMPLE_ID)).toBe(true)
    expect(isSample('sample')).toBe(false)
    expect(isSample(null)).toBe(false)
    expect(/^[a-z0-9-]+$/.test(SAMPLE_ID)).toBe(false)
  })
})
