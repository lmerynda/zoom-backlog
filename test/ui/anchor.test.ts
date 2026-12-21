import { describe, expect, it } from 'vitest'
import { firstInSight, selectorOf } from '../../src/ui/anchor.ts'

const el = (tagName: string, dataset: Record<string, string> = {}, classes: string[] = []) => ({ tagName, dataset, classList: classes })
const at = (top: number, bottom: number, name = '') => ({ top, bottom, name })

describe('a reading anchor names the object being read', () => {
  it('names a card or a step by its id, before its kind', () => {
    expect(selectorOf(el('BUTTON', { node: 'i:atlas-warehouse-ops:it-ware-1-2' }, ['risk-item']))).toBe('[data-node="i:atlas-warehouse-ops:it-ware-1-2"]')
    expect(selectorOf(el('LI', { seq: '12' }))).toBe('[data-seq="12"]')
  })

  it('names anything else by its tag and first class, or its tag alone', () => {
    expect(selectorOf(el('SECTION', {}, ['risk-group', 'here']))).toBe('section.risk-group')
    expect(selectorOf(el('H3'))).toBe('h3')
  })

  it('takes the first object that starts in sight, past a section half scrolled away', () => {
    const shown = firstInSight([at(-300, 500, 'group'), at(-40, -2, 'gone'), at(12, 60, 'row 28'), at(70, 120, 'row 29')], 400)
    expect(shown?.name).toBe('row 28')
  })

  it('takes one still showing where none starts in sight (one long paragraph)', () => {
    expect(firstInSight([at(-900, 900, 'long')], 400)?.name).toBe('long')
  })

  it('ignores what is below the window, empty or zero-high', () => {
    expect(firstInSight([at(500, 560, 'below'), at(20, 20, 'empty')], 400)).toBeNull()
    expect(firstInSight([], 400)).toBeNull()
  })

  it('reads an object exactly at the top as in sight, and one ending exactly there as gone', () => {
    expect(firstInSight([at(-60, 0, 'ended'), at(0, 40, 'top')], 400)?.name).toBe('top')
  })
})
