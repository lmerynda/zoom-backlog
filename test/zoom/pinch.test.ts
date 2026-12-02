import { describe, expect, it } from 'vitest'
import { anchorOnMap } from '../../src/zoom/logic.ts'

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
