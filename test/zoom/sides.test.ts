// A wide map's link keeps its runs along the map's side 24 px off it, where its gutter has room (round sixteen F4).
import { describe, expect, it } from 'vitest'
import { offSides } from '../../src/zoom/edges.ts'

// 1440's epic landing: the queue's link up over the epic, down its right gutter 9 px from the map's edge, out at the foot.
const W = 1050, H = 848
const queue: number[] = [304, 248, 304, 223, 962, 223, 962, 320, 1041, 320, 1041, 682, 1200, 682]
const epic: [number, number, number, number] = [53, 150, 945, 440]

describe('offSides', () => {
  it('moves a run along the right side in to 24 px, the runs it joins shortened to meet it', () => {
    expect(offSides(queue, W, H, 24, [epic])).toEqual([304, 248, 304, 223, 962, 223, 962, 320, 1026, 320, 1026, 682, 1200, 682])
  })
  it('moves a run along the left side and one along the top', () => {
    expect(offSides([200, 300, 200, 200, 5, 200, 5, 500, 300, 500], W, H, 24, [])).toEqual([200, 300, 200, 200, 24, 200, 24, 500, 300, 500])
    expect(offSides([100, 300, 100, 2, 600, 2, 600, 300], W, H, 24, [])).toEqual([100, 300, 100, 24, 600, 24, 600, 300])
  })
  it('keeps a run at 24 px or more, and one off the map, where it is', () => {
    const inner = [304, 248, 304, 223, 962, 223, 962, 320, 1020, 320, 1020, 682, 1200, 682]
    expect(offSides(inner, W, H, 24, [])).toEqual(inner)
    const off = [304, 248, 304, 223, 1100, 223, 1100, 682, 1200, 682]
    expect(offSides(off, W, H, 24, [])).toEqual(off)
  })
  it('keeps a run whose new place would cross a card, or come within 6 px of one', () => {
    expect(offSides(queue, W, H, 24, [[1015, 400, 100, 100]])).toEqual(queue)
    expect(offSides(queue, W, H, 24, [[953, 150, 70, 440]])).toEqual(queue)
  })
  it('keeps a run that would newly pass under what lies over the map (the map buttons), moves one already under it', () => {
    const buttons: [number, number, number, number] = [1000, 600, 38, 110]
    expect(offSides(queue, W, H, 24, [epic], [buttons])).toEqual(queue)
    const wide: [number, number, number, number] = [1000, 600, 44, 110]
    expect(offSides(queue, W, H, 24, [epic], [wide])[8]).toBe(1026)
  })
  it('never moves a first or last run, which leave or reach a card', () => {
    const ends = [1041, 100, 1041, 300, 600, 300, 600, 500, 1045, 500, 1045, 700]
    expect(offSides(ends, W, H, 24, [])).toEqual(ends)
  })
  it('never turns a run it joins back on itself', () => {
    // The run before it starts at 1030 (the line's first, down from a card): moved to 1026 it would double back.
    const back = [1030, 100, 1030, 300, 1041, 300, 1041, 600, 1200, 600]
    expect(offSides(back, W, H, 24, [])).toEqual(back)
  })
  it('leaves an empty or two-point line alone', () => {
    expect(offSides([], W, H, 24, [])).toEqual([])
    expect(offSides([1041, 10, 1041, 600], W, H, 24, [])).toEqual([1041, 10, 1041, 600])
  })
})
