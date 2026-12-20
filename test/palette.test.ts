// The palette's promises: every text and mark the canvas and the page draw reads at WCAG AA in every state
// (scripts/contrast.ts lists the pairs), surfaces are told apart by depth, and saffron means an obstacle and nothing else.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { allPairs, cssTokens, over } from '../scripts/contrast.ts'
import { cardFill, COLORS, contrast } from '../src/palette.ts'

const root = join(import.meta.dirname, '..')
const css = readFileSync(join(root, 'src', 'style.css'), 'utf8')

describe('every text and mark reads at AA', () => {
  const pairs = allPairs()
  it('covers the canvas and the page', () => {
    expect(pairs.length).toBeGreaterThan(500)
    expect(pairs.some(p => p.name.startsWith('--text'))).toBe(true)
    expect(pairs.some(p => p.name.includes('change marker'))).toBe(true)
  })
  for (const p of pairs) {
    it(p.name, () => {
      const r = contrast(p.fg, p.bg)
      expect(r, `${r.toFixed(2)}:1, needs ${p.need}`).toBeGreaterThanOrEqual(p.need)
    })
  }
})

describe('surfaces are told apart by depth', () => {
  it('a closed card stands lighter than the tray of an open one, which is lighter than the stage', () => {
    for (const tone of [COLORS.week, COLORS.month, COLORS.later, COLORS.product]) {
      const leaf = cardFill(tone, { container: false, open: 0, hot: false }), tray = cardFill(tone, { container: true, open: 1, hot: false })
      expect(contrast(leaf, COLORS.stage)).toBeGreaterThan(contrast(tray, COLORS.stage))
      expect(contrast(tray, COLORS.stage)).toBeGreaterThan(1)
    }
  })

  it('a surface carries only a breath of its colour: never a fill as bright as twice the raised surface', () => {
    for (const tone of [COLORS.week, COLORS.month, COLORS.quarter, COLORS.later, COLORS.done, COLORS.product]) {
      expect(contrast(cardFill(tone, { container: false, open: 0, hot: true }), COLORS.raised)).toBeLessThan(1.35)
    }
  })

  it('a hovered card steps up from a resting one', () => {
    expect(contrast(cardFill(COLORS.week, { container: false, open: 0, hot: true }), COLORS.stage)).toBeGreaterThan(contrast(cardFill(COLORS.week, { container: false, open: 0, hot: false }), COLORS.stage))
  })
})

describe('saffron is reserved for obstacles', () => {
  it('only blocked work and the routes to and from a blocker are saffron on the canvas', () => {
    const saffron = Object.entries(COLORS).filter(([, c]) => c === COLORS.warn).map(([k]) => k)
    expect(saffron.sort()).toEqual(['in', 'warn'])
    expect(COLORS.source).not.toBe(COLORS.warn)
  })

  it('the page uses it only through --warn and --in, and no amber is left anywhere', () => {
    const v = cssTokens(css)
    expect(over(v.warn, 0)).toBe(COLORS.warn)
    expect(Object.entries(v).filter(([, c]) => c === v.warn).map(([k]) => k).sort()).toEqual(['in', 'warn'])
    const files = ['index.html', ...readdirSync(join(root, 'src')).filter(f => /\.(ts|css)$/.test(f)).map(f => `src/${f}`), ...readdirSync(join(root, 'src', 'ui')).map(f => `src/ui/${f}`)]
    const amber = files.filter(f => /#fbbf24|251,\s*191,\s*36|#ffbd59|255,\s*189,\s*89/i.test(readFileSync(join(root, f), 'utf8').replace(/--(warn|in): #ffbd59;/g, '')))
    expect(amber).toEqual([])
  })

  it('every rule that paints saffron is about something blocked: never a stale plan or material awaiting grooming', () => {
    // Astra 6.3 review 2, rank 20: saffron on phone Plan's ended plans and on search's "Awaiting grooming" pill.
    const sheets = ['src/style.css', 'src/trail.css', ...readdirSync(join(root, 'src', 'ui')).filter(f => f.endsWith('.css')).map(f => `src/ui/${f}`)]
    const obstacle = /block|warn|follow|lock|cross-mark|k-risk|k-move|route/
    const off = sheets.flatMap(f => [...readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(m => /var\(--(warn|in)\)/.test(m[2]) && !m[1].split(',').every(sel => obstacle.test(sel)))
      .map(m => `${f}: ${m[1].trim()}`))
    expect(off, 'saffron means an obstacle: give a stale plan the names\' ink (--title) and new material lilac (--source)').toEqual([])
  })
})

describe('every stylesheet speaks the one palette', () => {
  const sheets = [...readdirSync(join(root, 'src')).filter(f => f.endsWith('.css')).map(f => `src/${f}`), ...readdirSync(join(root, 'src', 'ui')).filter(f => f.endsWith('.css')).map(f => `src/ui/${f}`)]

  it('finds the panels\' own stylesheets', () => {
    expect(sheets).toEqual(expect.arrayContaining(['src/style.css', 'src/trail.css', 'src/ui/search.css', 'src/ui/plan.css', 'src/ui/replay.css', 'src/ui/firstrun.css', 'src/ui/compare.css', 'src/ui/follow.css']))
  })

  it('keeps none of the old palette\'s violet, slate or night', () => {
    // #c4b5fd violet, #94a3b8 slate, the old stage and bar: the cartography palette's lilac, steel and midnight replace them
    const old = /196,\s*181,\s*253|#c4b5fd|148,\s*163,\s*184|#94a3b8|\b4,\s*6,\s*12\b|11,\s*16,\s*25|#22d3ee|#a78bfa|#fff\b|#ffffff\b/i
    expect(sheets.filter(f => old.test(readFileSync(join(root, f), 'utf8').replace(/--(focus|act-hover): #ffffff;/g, '')))).toEqual([])
  })

  it('marks a live change in the change colour, never in a horizon\'s', () => {
    const replay = readFileSync(join(root, 'src', 'ui', 'replay.css'), 'utf8')
    expect(replay).toMatch(/\.wordmark span \{[^}]*var\(--fresh\)/)
    expect(replay).not.toMatch(/\.wordmark span \{[^}]*var\(--week\)/)
    expect(replay.match(/@keyframes word-land \{[^}]*\}/)![0]).toContain('var(--title)')
  })

  it('reads the panels the slices added', () => {
    const names = allPairs().map(p => p.name)
    for (const where of ['the replay deck', 'search\'s results', 'Plan\'s page', 'the Why trail', 'the first-run panel', 'Compare', 'a pass card', 'the Follow panel']) expect(names.some(n => n.endsWith(`on ${where}`))).toBe(true)
  })
})

describe('contrast', () => {
  it('is 21:1 for black on white and 1:1 for a colour on itself', () => {
    expect(contrast(0x000000, 0xffffff)).toBeCloseTo(21, 5)
    expect(contrast(0x123456, 0x123456)).toBe(1)
  })

  it('composites a translucent colour over its ground', () => {
    expect(over('rgba(255, 255, 255, 0.5)', 0x000000)).toBe(0x808080)
    expect(over('#123456', 0xffffff)).toBe(0x123456)
    expect(() => over('tomato', 0)).toThrow()
  })
})
