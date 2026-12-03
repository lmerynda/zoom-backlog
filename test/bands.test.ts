// A band's name reads over what its band says beside and under it.
import { describe, expect, it } from 'vitest'
import { GOAL_TWO_Y, goalUnder, NAME_OVER, productBand, twoLineGoal } from '../src/bands.ts'

// Widths per unit of size, as a 40 px font measures them: "Harbor Notes" bold, "1 of 13 items done", "1 of 13 done".
const harbor = { nameW: 6.2, notes: [9.1, 6.4], alertW: 0, dotW: 1 }

describe('productBand', () => {
  it('keeps the name at its largest and the tally at most the name over NAME_OVER (a phone landed Harbor at 16 beside 22)', () => {
    const b = productBand({ width: 290, height: 44, nameMax: 22, least: 15.4, tallyMax: 26, floor: 10.5, ...harbor })!
    expect(b.name).toBe(22)
    expect(b.tally).toBeLessThanOrEqual(22 / NAME_OVER + 1e-9)
    expect(b.name >= NAME_OVER * b.tally - 1e-9).toBe(true)
  })
  it('says the long form where it reads as large as the short one, the short one where only it reads larger', () => {
    const wide = productBand({ width: 800, height: 44, nameMax: 22, least: 15.4, tallyMax: 14, floor: 10.5, ...harbor })!
    expect(wide.note).toBe(0)
    const tight = productBand({ width: 260, height: 44, nameMax: 22, least: 15.4, tallyMax: 19, floor: 10.5, ...harbor })!
    expect(tight.note).toBe(1)
  })
  it('stacks new material under the tally where the band holds both lines, else puts it after the tally', () => {
    const two = productBand({ width: 290, height: 44, nameMax: 22, least: 15.4, tallyMax: 26, floor: 10.5, ...harbor, alertW: 6.5 })!
    expect(two.stacked).toBe(true)
    expect(two.tally * 2.4).toBeLessThanOrEqual(44 - 2.6 + 1e-9)
    const flat = productBand({ width: 900, height: 22, nameMax: 11, least: 11, tallyMax: 9, floor: 8.5, ...harbor, alertW: 6.5 })!
    expect(flat.stacked).toBe(false)
    expect(flat.note).toBe(0)
    expect(flat.tallyWidth).toBeCloseTo((9.1 + 1 + 6.5) * flat.tally, 6)
  })
  it('shrinks the name, never under `least`, before it gives up the tally; null where even that leaves no room at the floor', () => {
    const shrunk = productBand({ width: 240, height: 35, nameMax: 17.5, least: 12.3, tallyMax: 20, floor: 8.4, nameW: 9.56, notes: [8.9, 6.1], alertW: 6.5, dotW: 1 })!
    expect(shrunk.name).toBeLessThan(17.5)
    expect(shrunk.name).toBeGreaterThanOrEqual(12.3)
    // The name in its room exactly is not wrapped by rounding: the room holds it with slack.
    expect(240 - 18 - shrunk.gap - shrunk.tallyWidth - 1.45 * shrunk.name - 9.56 * shrunk.name).toBeGreaterThan(0)
    expect(productBand({ width: 120, height: 35, nameMax: 17.5, least: 12.3, tallyMax: 20, floor: 8.4, nameW: 9.56, notes: [8.9, 6.1], alertW: 6.5, dotW: 1 })).toBeNull()
  })
  it('returns the least name when it equals the largest (a band with no room to shrink)', () => {
    const b = productBand({ width: 400, height: 44, nameMax: 12, least: 12, tallyMax: 26, floor: 10, ...harbor })!
    expect(b.name).toBe(12)
    expect(b.tally).toBeCloseTo(12 / NAME_OVER, 9)
  })
})

describe('goalUnder', () => {
  it('draws a goal at most its name over NAME_OVER and its own top', () => {
    expect(goalUnder(26, 22, 10)).toBe(22)
    expect(goalUnder(23, 22, 10)).toBeCloseTo(20, 9)
  })
  it('leaves the goal out where the name is too small to stand over one at its floor', () => {
    expect(goalUnder(11.2, 22, 10.5)).toBeNull()
    expect(goalUnder(10.5 * NAME_OVER, 22, 10.5)).toBeCloseTo(10.5, 9)
  })
})

describe('twoLineGoal', () => {
  it('fits two lines of goal between the name and the band\'s foot, `pad` units clear of it', () => {
    const s = twoLineGoal(80, 6)
    expect(GOAL_TWO_Y + 2 * 1.2 * s).toBeCloseTo(80 - 6, 9)
    expect(twoLineGoal(80, 10)).toBeLessThan(s)
    expect(twoLineGoal(36, 6)).toBeLessThan(0)
  })
})
