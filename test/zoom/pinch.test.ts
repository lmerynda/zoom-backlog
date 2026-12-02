import { describe, expect, it } from 'vitest'
import { anchorOnMap, coverPan } from '../../src/zoom/logic.ts'

// A 320 x 470 map.
describe('a zoom stopped at its ceiling eases onto the card that set it', () => {
  it('a card larger than the map, cut off on the right of the map with a gutter left of it, moves left just enough to cover it', () => {
    expect(coverPan([40, -100, 520, 900], 320, 470)).toEqual([-40, 0])
  })
  it('a card larger than the map ending inside it moves right and down just enough', () => {
    expect(coverPan([-300, -500, 520, 900], 320, 470)).toEqual([100, 70])
  })
  it('a card smaller than the map, cut by an edge, moves to lie whole on it', () => {
    expect(coverPan([-30, 400, 200, 100], 320, 470)).toEqual([30, -30])
  })
  it('a card already covering the map, or whole on it, does not move', () => {
    expect(coverPan([-10, -10, 520, 900], 320, 470)).toEqual([0, 0])
    expect(coverPan([10, 10, 100, 100], 320, 470)).toEqual([0, 0])
    expect(coverPan([0, 0, 320, 470], 320, 470)).toEqual([0, 0])
  })
})

// A 390 x 699 map; the place's card on screen spans x 12..378, y 34..633; the folded sheet's grip lies below y 699.
describe('a pinch is anchored on the map, inside the place', () => {
  it('a midpoint on the map is the anchor, wherever it is', () => {
    expect(anchorOnMap([195, 300], 390, 699, [12, 34, 366, 599])).toEqual([195, 300])
    expect(anchorOnMap([0, 0], 390, 699, [12, 34, 366, 599])).toEqual([0, 0])
    expect(anchorOnMap([390, 699], 390, 699, [12, 34, 366, 599])).toEqual([390, 699])
  })
  it('a midpoint on the grip below the map moves up into the place, 8 px inside its foot', () => {
    expect(anchorOnMap([195, 723], 390, 699, [12, 34, 366, 599])).toEqual([195, 625])
    expect(anchorOnMap([-40, 900], 390, 699, [12, 34, 366, 599])).toEqual([20, 625])
  })
  it('a place larger than the map: the anchor stays 8 px inside the map', () => {
    expect(anchorOnMap([195, 723], 390, 699, [-500, -800, 2000, 3000])).toEqual([195, 691])
  })
  it('a place off the map: the nearest point of the map', () => {
    expect(anchorOnMap([195, 723], 390, 699, [500, 0, 100, 100])).toEqual([195, 699])
  })
  it('a place a few px tall: its middle', () => {
    expect(anchorOnMap([100, 800], 390, 699, [10, 690, 50, 4])).toEqual([52, 692])
  })
})
