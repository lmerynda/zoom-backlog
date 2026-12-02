// Every small text the canvas draws on a card or band reads at WCAG AA (4.5:1) against each fill it can sit on,
// in every state: normal, hovered, selected (keeps its fill), dimmed (a thinner body over the dark), lit by a change.
import { describe, expect, it } from 'vitest'
import { bandFill, cardFill, COLORS, contrast, metaColor, mix, quoteFill, quoteHotFill, trackEdge, type Tone } from '../src/palette.ts'

const TONES: Tone[] = ['week', 'month', 'quarter', 'later', 'done', 'product']
const steps = [0, 0.25, 0.5, 0.75, 1]

/** Every fill a card of this tone can show, opaque and as a dimmed body (half strength over the stage). */
function fills(tone: number, container: boolean): [string, number][] {
  const out: [string, number][] = []
  for (const hot of [false, true]) for (const flash of steps) for (const open of container ? steps : [0]) {
    const f = cardFill(tone, { container, open, hot, flash })
    out.push([`hot=${hot} flash=${flash} open=${open}`, f], [`dimmed hot=${hot} flash=${flash} open=${open}`, mix(f, COLORS.stage, 0.5)])
  }
  out.push(['band', bandFill(tone)], ['dimmed band', mix(bandFill(tone), COLORS.stage, 0.5)])
  return out
}

function worst(text: number, on: [string, number][]) {
  return on.reduce((w, [name, f]) => { const c = contrast(text, f); return c < w.c ? { c, name } : w }, { c: Infinity, name: '' })
}

describe('small text on the canvas meets AA', () => {
  for (const t of TONES) {
    const tone = COLORS[t]
    for (const container of [false, true]) {
      const on = fills(tone, container)
      const texts: [string, number][] = [['title', COLORS.title], ['dimmed title and goal', COLORS.body], ['foot, window, count', metaColor(tone)], ['blocked, new material', COLORS.warn]]
      for (const [role, color] of texts) {
        it(`${t} ${container ? 'container' : 'leaf'}: ${role}`, () => {
          const w = worst(color, on)
          expect(w.c, `${w.c.toFixed(2)}:1 on ${w.name}`).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  }

  it('a quote card\'s quote and citation read on its violet body', () => {
    expect(contrast(COLORS.body, quoteFill)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(metaColor(COLORS.quote), quoteFill)).toBeGreaterThanOrEqual(4.5)
  })

  it('a quote card under the pointer is lighter and still reads at AA', () => {
    expect(contrast(quoteHotFill, COLORS.base)).toBeGreaterThan(contrast(quoteFill, COLORS.base))
    expect(contrast(COLORS.body, quoteHotFill)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(metaColor(COLORS.quote), quoteHotFill)).toBeGreaterThanOrEqual(4.5)
  })
})

describe('a progress bar\'s empty track is visible (WCAG 1.4.11, 3:1)', () => {
  for (const t of TONES) {
    it(`${t}`, () => {
      const tone = COLORS[t]
      for (const container of [false, true]) {
        const w = worst(trackEdge(tone), fills(tone, container).filter(([n]) => !n.startsWith('dimmed')))
        expect(w.c, `${w.c.toFixed(2)}:1 on ${w.name}`).toBeGreaterThanOrEqual(3)
      }
    })
  }
})

describe('contrast', () => {
  it('is 21:1 for black on white and 1:1 for a colour on itself', () => {
    expect(contrast(0x000000, 0xffffff)).toBeCloseTo(21, 5)
    expect(contrast(0x123456, 0x123456)).toBe(1)
  })
})
