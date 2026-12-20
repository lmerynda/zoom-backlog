// The map as a part of another app's page is drawn in that app's theme: every pair the map and its page draw
// (scripts/contrast.ts) reads in each palette Kiro Crew ships, dark and light, as its stylesheet has them.
import { afterEach, describe, expect, it } from 'vitest'
import { allPairs, ownTokens } from '../scripts/contrast.ts'
import { contrast, COLORS, MIDNIGHT, setColors } from '../src/palette.ts'
import { HOST_COLORS, hostLook, type HostColors, type HostTheme } from '../src/hosttheme.ts'
import { ACCENTS, css, setAccents } from '../src/symbols.ts'
import themes from './hostThemes.json' with { type: 'json' }

const num = (c: string) => parseInt(c.slice(1), 16)
const modeOf = (bg: number) => (contrast(bg, 0xffffff) > contrast(bg, 0) ? 'dark' : 'light')
const all = Object.entries(themes).map(([name, c]): [string, HostTheme] => [name, {
  mode: modeOf(num(c.bg)), colors: Object.fromEntries(HOST_COLORS.map(k => [k, num(c[k])])) as HostColors,
}])
const own = [...ACCENTS]
afterEach(() => { setColors(MIDNIGHT); setAccents(own) })

/** The pairs under their floor with the map drawn in a theme. */
function unreadable(theme: HostTheme): string[] {
  const look = hostLook(theme)
  setColors(look.colors); setAccents(look.accents)
  return allPairs({ ...ownTokens(), ...look.page }).filter(p => contrast(p.fg, p.bg) < p.need).map(p => `${p.name}: ${css(p.fg)} on ${css(p.bg)} is ${contrast(p.fg, p.bg).toFixed(2)}`)
}

describe('the map in an app\'s theme', () => {
  it('covers the app\'s themes, dark and light', () => {
    expect(all.filter(([, t]) => t.mode === 'dark').length).toBeGreaterThan(15)
    expect(all.filter(([, t]) => t.mode === 'light').length).toBeGreaterThan(15)
  })

  it.each(all)('%s: every text and mark reads', (_, theme) => expect(unreadable(theme)).toEqual([]))

  it('a theme with no colour to spare still gives words that read', () => {
    for (const grey of [0x000000, 0x777777, 0xffffff]) {
      const { colors } = hostLook({ mode: modeOf(grey), colors: Object.fromEntries(HOST_COLORS.map(k => [k, grey])) as HostColors })
      expect(contrast(colors.title, colors.stage)).toBeGreaterThan(4.4)
      expect(contrast(colors.body, colors.stage)).toBeGreaterThan(4.4)
    }
  })

  it('names every colour the canvas and the page have, so none stays the map\'s own', () => {
    const { colors, page } = hostLook(all[0][1])
    expect(Object.keys(colors).sort()).toEqual(Object.keys(COLORS).sort())
    expect(Object.keys(ownTokens()).filter(name => !(name in page) && !['font', 'mono', 'serif'].includes(name))).toEqual([])
  })
})
