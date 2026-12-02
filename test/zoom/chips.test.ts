// A link's chip at the map's edge keeps out from under the map buttons, the minimap, open item faces and other chips.
import { describe, expect, it } from 'vitest'
import { chipSpot } from '../../src/zoom/edges.ts'

type R = [number, number, number, number]
const overlaps = (x: number, y: number, w: number, h: number, [rx, ry, rw, rh]: R) => x < rx + rw && rx < x + w && y < ry + rh && ry < y + h

describe('chipSpot', () => {
  const W = 720, H = 450, fit: R = [370, 328, 38, 34]
  it('keeps a chip where it was placed when nothing is in the way', () => {
    expect(chipSpot(300, 100, 120, 22, W, H, [[fit]])).toEqual([300, 100])
  })
  it('slides a chip on the bottom edge across, out from under the Fit button', () => {
    const at = chipSpot(330, H - 6 - 22, 160, 22, W, H, [[fit]])!
    expect(at[1]).toBe(H - 28)
    expect(overlaps(at[0], at[1], 160, 22, fit)).toBe(false)
  })
  it('slides a chip on a side up or down, off an open item face, to the nearest clear spot', () => {
    const face: R = [12, 90, 700, 180]
    const at = chipSpot(W - 6 - 180, 150, 180, 22, W, H, [[face]])!
    expect(at[0]).toBe(W - 186)
    expect(overlaps(at[0], at[1], 180, 22, face)).toBe(false)
    // The nearest clear spot above the face: 4 px off it.
    expect(at[1]).toBe(62)
  })
  it('never slides a chip further than its reach from its line: it gives up instead', () => {
    const face: R = [12, 90, 700, 180]
    expect(chipSpot(W - 6 - 180, 150, 180, 22, W, H, [[face]], 80)).toBeNull()
    expect(chipSpot(W - 6 - 180, 150, 180, 22, W, H, [[face]], 88)).toEqual([W - 186, 62])
  })
  it('keeps a chip on the top edge off a card name below it by sliding across, within reach', () => {
    const name: R = [280, 4, 90, 20]
    const at = chipSpot(300, 6, 100, 22, W, H, [[name]], 120)!
    expect(at[1]).toBe(6)
    expect(overlaps(at[0], at[1], 100, 22, name)).toBe(false)
    expect(Math.abs(at[0] - 300)).toBeLessThanOrEqual(120)
  })
  it('stacks chips that would sit on one another', () => {
    const first: R = [600, 200, 114, 22]
    const at = chipSpot(600, 200, 114, 22, W, H, [[first]])!
    expect(overlaps(at[0], at[1], 114, 22, first)).toBe(false)
  })
  it('keeps off the later layers only when the first cannot be cleared, and gives up when none can', () => {
    const wall: R = [0, 0, W, H]
    expect(chipSpot(300, 6, 100, 22, W, H, [[wall], [fit]])).toEqual([300, 6])
    expect(chipSpot(300, 6, 100, 22, W, H, [[wall]])).toBeNull()
  })
  it('handles an empty or zero-sized map without placing a chip', () => {
    expect(chipSpot(6, 6, 100, 22, 0, 0, [[]])).toBeNull()
  })
})
