import { describe, expect, it } from 'vitest'
import { sharedName, type ClosedName } from '../../src/zoom/logic.ts'

/** A name that fits whole at `px` and is cut above it, or (`keeps`) only shrinks. */
const long = (px: number): ClosedName => ({ px, long: at => at > px })
const keeps = (px: number): ClosedName => ({ px, long: () => false })

describe('sharedName', () => {
  it('is the least of the names, and none for no name', () => {
    expect(sharedName([keeps(14), keeps(12), keeps(13)])).toBe(12)
    expect(sharedName([])).toBe(Infinity)
    expect(sharedName([long(11)])).toBe(11)
  })
  it('never lets a long name pull its siblings down', () => {
    expect(sharedName([long(11), keeps(13), keeps(13)])).toBe(13)
  })
  it('nor two long names of one size', () => {
    expect(sharedName([keeps(13.3), long(11.3), long(11.3), keeps(13.3)])).toBe(13.3)
    expect(sharedName([long(11.3), long(11.304), keeps(13.3)])).toBe(13.3)
  })
  it('keeps a size that one of the names at it cannot leave', () => {
    expect(sharedName([long(11.3), keeps(11.3), keeps(13.3)])).toBe(11.3)
  })
  it('is the size of the names themselves where all are long', () => {
    expect(sharedName([long(11.3), long(11.3)])).toBe(11.3)
  })
})
