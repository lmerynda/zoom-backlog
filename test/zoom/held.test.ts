import { describe, expect, it } from 'vitest'
import { heldOver } from '../../src/zoom/logic.ts'

// Round twenty-two L1: a live change under a view scrolled within a place keeps the view's offset in the place's card,
// clamped to the card's new size.
describe('a place a live change resized under a scrolled view', () => {
  const W = 1440, H = 900
  it('keeps the view where the place did not shrink past what was seen', () => {
    expect(heldOver([313, -15, 424, 1200], [313, -15, 424, 1200], W, H)).toEqual([0, 0])
    expect(heldOver([313, -15, 424, 1200], [313, -15, 424, 1500], W, H)).toEqual([0, 0])
    // A column scrolled 30 px whose foot was on the stage loses a card: still no move while its top is above the stage's.
    expect(heldOver([313, 15, 424, 763], [313, 15, 424, 600], W, H)).toEqual([0, 0])
  })
  it('brings a foot that rose into the stage down to the stage foot, or to where it was', () => {
    // Its foot was past the stage's (1185 > 900): now at 800, it comes down to 900.
    expect(heldOver([313, -300, 424, 1485], [313, -300, 424, 1100], W, H)).toEqual([0, 100])
    // Its foot was at 850 on the stage: a lost card leaves it at 700, it comes down to 850.
    expect(heldOver([0, -400, 424, 1250], [0, -400, 424, 1100], W, H)).toEqual([0, 150])
  })
  it('never brings the near edge further in than the stage edge', () => {
    expect(heldOver([313, -30, 424, 1000], [313, -30, 424, 500], W, H)).toEqual([0, 30])
    expect(heldOver([-50, 0, 2000, 300], [-50, 0, 1000, 300], W, H)).toEqual([50, 0])
  })
  it('handles a place of no size', () => {
    expect(heldOver([0, 0, 0, 0], [0, 0, 0, 0], W, H)).toEqual([0, 0])
    expect(heldOver([0, -10, 100, 2000], [0, -10, 100, 0], W, H)).toEqual([0, 10])
  })
})
