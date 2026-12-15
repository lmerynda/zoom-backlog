import { describe, expect, it } from 'vitest'
import { belowOrder, belowWords, fitWords, type Below } from '../../src/ui/overview.ts'

const team = (name: string, mark: number, lead: string | null = null): Below => ({ id: `p:${name.toLowerCase().replace(/ /g, '-')}`, name, mark, lead })

describe('the teams below a portfolio read by width', () => {
  it('names the brief\'s team first, with the item to finish, and counts the rest', () => {
    const below = [team('Notifications', 8), team('Partner API', 9), team('Warehouse Ops', 10, 'Design slotting'), team('Design System', 11), team('Departures', 12)]
    expect(belowOrder(below).map(t => t.name)).toEqual(['Warehouse Ops', 'Notifications', 'Partner API', 'Design System', 'Departures'])
    expect(belowWords(below)).toBe('Warehouse Ops (Design slotting) and 4 more below')
  })

  it('counts the teams when the brief\'s is not among them, in slot order past ten', () => {
    const below = [team('Twelve', 12), team('Ten', 10), team('Eleven', 11)]
    expect(belowOrder(below).map(t => t.mark)).toEqual([10, 11, 12])
    expect(belowWords(below)).toBe('3 more teams below')
  })

  it('names a lone team, and the brief\'s alone without "and 0 more"', () => {
    expect(belowWords([team('Departures', 12)])).toBe('Departures below')
    expect(belowWords([team('Zoë’s Team', 3, 'Café sync')])).toBe('Zoë’s Team (Café sync) below')
  })

  it('says nothing for no team', () => {
    expect(belowWords([])).toBe('')
    expect(belowOrder([])).toEqual([])
  })
})

describe('Fit on a portfolio read by width', () => {
  it('offers the Overview, and from it Read teams', () => {
    expect(fitWords(false).words).toBe('Overview')
    expect(fitWords(true).words).toBe('Read teams')
    // Its accessible name begins with its visible words (WCAG 2.5.3), and never says "Show".
    for (const on of [false, true]) {
      const f = fitWords(on)
      expect(f.say.startsWith(f.words)).toBe(true)
      expect(f.say).not.toMatch(/\bshow\b/i)
    }
  })
})
