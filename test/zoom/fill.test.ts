import { describe, expect, it } from 'vitest'
import { coverShare, fillPan } from '../../src/zoom/logic.ts'

type R = [number, number, number, number]
const area: R = [0, 0, 1000, 800]

describe('coverShare', () => {
  it('is 0 with no faces and on a zero-size area', () => {
    expect(coverShare([], area)).toBe(0)
    expect(coverShare([[0, 0, 1000, 800]], [0, 0, 0, 0])).toBe(0)
  })

  it('is 1 for a face over the whole area, and about the share a face covers', () => {
    expect(coverShare([[-10, -10, 1100, 900]], area)).toBe(1)
    expect(coverShare([[0, 0, 500, 800]], area)).toBeCloseTo(0.5, 1)
  })

  it('reads faces moved by a pan', () => {
    expect(coverShare([[-1000, 0, 1000, 800]], area, 1000, 0)).toBe(1)
  })
})

describe('fillPan', () => {
  it('is null where the faces already cover enough, or there are none', () => {
    expect(fillPan([[0, 0, 600, 800]], area, 0.15)).toBeNull()
    expect(fillPan([], area, 0.15)).toBeNull()
  })

  it('brings a face whole into a nearly empty map, 12 px in, the nearer of two that cover about as much', () => {
    // One strip of cut cards along the top (7.5%, 12.5% were it whole), two large cards above the map: the nearer one
    // comes in, as bringing the strip whole would not cover enough.
    const faces: R[] = [[0, -40, 1000, 100], [100, -700, 400, 500], [100, -1500, 400, 500]]
    const pan = fillPan(faces, area, 0.15)!
    expect(pan).toEqual([0, 712])
    expect(coverShare(faces, area, ...pan)).toBeGreaterThanOrEqual(0.15)
  })

  it('takes the best it can when nothing reaches the share, only if it is a twentieth better', () => {
    // A phone: cards hard against the left edge, most of the stage empty; the most it can show is more of them.
    const faces: R[] = [[-300, 0, 280, 400], [-300, 420, 280, 380], [-10, 0, 300, 400], [-10, 420, 300, 380]]
    const pan = fillPan(faces, area, 0.6)
    expect(pan).not.toBeNull()
    expect(coverShare(faces, area, ...pan!)).toBeGreaterThan(coverShare(faces, area) + 0.05)
    // Nothing to gain: a lone small face already whole.
    expect(fillPan([[400, 300, 100, 100]], area, 0.5)).toBeNull()
  })

  it('handles negative positions and faces larger than the map', () => {
    const big: R = [-5000, -4000, 3000, 3000]
    const pan = fillPan([big], area, 0.5)!
    expect(coverShare([big], area, ...pan)).toBe(1)
  })
})
