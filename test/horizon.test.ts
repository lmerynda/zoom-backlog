// Horizons in time order: the rolling week and month, calendar quarters for a roadmap, then Later.
import { describe, expect, it } from 'vitest'
import { addQuarters, horizonName, horizonOrder, isHorizon, isQuarter, moveTargets, quarterMonths, quarterOf, today } from '../src/core/horizon.ts'
import type { Horizon } from '../src/core/types.ts'

describe('horizons', () => {
  it('know a quarter from anything else', () => {
    expect(isQuarter('2027-Q3')).toBe(true)
    for (const h of ['2027-Q0', '2027-Q5', '2027-Q10', '27-Q1', 'Q1 2027', '', 'later', '٢٠٢٧-Q1']) expect(isQuarter(h)).toBe(false)
    expect(['week', 'month', 'later', '2030-Q1'].every(isHorizon)).toBe(true)
    expect(isHorizon('soon')).toBe(false)
  })

  it('find a date\'s quarter and count across years both ways', () => {
    expect(quarterOf('2026-01-01')).toBe('2026-Q1')
    expect(quarterOf('2026-03-31')).toBe('2026-Q1')
    expect(quarterOf('2026-11-29')).toBe('2026-Q4')
    expect(addQuarters('2026-Q4', 1)).toBe('2027-Q1')
    expect(addQuarters('2026-Q4', 0)).toBe('2026-Q4')
    expect(addQuarters('2027-Q1', -1)).toBe('2026-Q4')
    expect(addQuarters('2027-Q1', -5)).toBe('2025-Q4')
    expect(addQuarters('2026-Q4', 9)).toBe('2029-Q1')
  })

  it('read in words', () => {
    expect(horizonName('2027-Q3')).toBe('Q3 2027')
    expect(horizonName('week')).toBe('This week')
    expect(horizonName('later')).toBe('Later')
    expect(quarterMonths('2027-Q1')).toBe('Jan to Mar')
    expect(quarterMonths('2027-Q4')).toBe('Oct to Dec')
  })

  it('sort week, month, quarters by time (not by text: Q10 years, 2030 after 2029), Later last', () => {
    const hs: Horizon[] = ['later', '2030-Q1', '2027-Q2', 'month', '2029-Q4', 'week', '2027-Q1']
    expect([...hs].sort(horizonOrder)).toEqual(['week', 'month', '2027-Q1', '2027-Q2', '2029-Q4', '2030-Q1', 'later'])
  })

  it('offer moves to the next eight quarters and any quarter already used, past ones included', () => {
    const t = moveTargets(['2025-Q2', '2027-Q1', 'week'], '2026-11-29')
    expect(t).toEqual(['week', 'month', '2025-Q2', '2026-Q4', '2027-Q1', '2027-Q2', '2027-Q3', '2027-Q4', '2028-Q1', '2028-Q2', '2028-Q3', 'later'])
    expect(moveTargets([], '2026-11-29')).toHaveLength(11)
  })

  it('give today as a local ISO date', () => {
    expect(today(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05')
  })
})
