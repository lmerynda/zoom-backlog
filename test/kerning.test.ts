import { describe, expect, test, vi } from 'vitest'
import { kernings } from '../src/kerning.ts'

/** A face of letters 10 wide where "AV" stands 2 nearer and "VA" 1 nearer. */
const face = (text: string) => [...text].length * 10 - (text === 'AV' ? 2 : 0) - (text === 'VA' ? 1 : 0)

describe('kernings', () => {
  test('a letter keeps its distance after the one before it, in that order', () => {
    const k = kernings(['A', 'V', 'x'], face)
    expect(k.get('V')).toEqual({ A: -2 })
    expect(k.get('A')).toEqual({ V: -1 })
    expect(k.get('x')).toEqual({})
  })
  test('an accented letter stands as its plain one does', () => {
    const k = kernings(['A', 'Ą', 'V', '…', 'ß'], face)
    expect(k.get('V')).toEqual({ A: -2, Ą: -2 })
    expect(k.get('Ą')).toEqual({ V: -1 })
    expect(k.get('…')).toEqual({})
  })
  test('the letters the map bakes are measured by the thousand, not by the hundred thousand', () => {
    const all = Array.from({ length: 0x17e - 0x20 }, (_, i) => String.fromCharCode(0x20 + i))
    const measure = vi.fn(face)
    expect(kernings(all, measure).size).toBe(all.length)
    expect(measure.mock.calls.length).toBeLessThan(10_000)
  })
})
