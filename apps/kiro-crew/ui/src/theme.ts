/**
 * The dashboard's look, read off the page for the viewer to draw in: the colours
 * of the theme in use (any of its palettes, or an installed one) and the faces
 * its text is set in.
 */
const COLORS = {
  bg: '--bg', card: '--card', raised: '--bg-elevated', hover: '--bg-hover', strong: '--text-strong', text: '--text', muted: '--muted',
  border: '--border', borderStrong: '--border-strong', accent: '--accent', accentInk: '--accent-fg', ok: '--ok', warn: '--warn', danger: '--danger',
} as const

interface Face { family: string; weight: string; style: string; data: ArrayBuffer }
export interface Look {
  mode: 'dark' | 'light'
  colors: Record<keyof typeof COLORS, string>
  sans: string
  mono: string
  faces: Face[]
}

/** `color` as it shows on `ground`, in #rrggbb: a theme may write it in any notation, see-through included. */
function solid(brush: CanvasRenderingContext2D, color: string, ground: string): string {
  for (const fill of [ground, color]) {
    brush.fillStyle = fill
    brush.fillRect(0, 0, 1, 1)
  }
  return `#${[...brush.getImageData(0, 0, 1, 1).data].slice(0, 3).map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

// The viewer takes plain lists of family names; other characters are no part of one.
const families = (list: string) => list.replace(/[^\w\s"',.-]/g, '').replace(/\s+/g, ' ').trim() || 'sans-serif'

export function fonts(): { sans: string; mono: string } {
  const style = getComputedStyle(document.documentElement)
  return { sans: families(style.getPropertyValue('--font-body')), mono: families(style.getPropertyValue('--mono')) }
}

/** The theme's own font files for these families: the Latin ones, basic and extended, whose letters the map draws. */
async function facesOf(lists: string[]): Promise<Face[]> {
  const wanted = new Set(lists.flatMap((list) => list.split(',').map((name) => name.trim().replace(/["']/g, ''))))
  const found: { family: string; weight: string; style: string; url: string }[] = []
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue // another site's sheet
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const value = (name: string) => rule.style.getPropertyValue(name).trim()
      const family = value('font-family').replace(/["']/g, '')
      const range = value('unicode-range')
      const url = /url\(["']?([^"')]+)/.exec(value('src'))?.[1]
      if (url && wanted.has(family) && (!range || /U\+(0{1,4}|0?100)-/i.test(range))) {
        found.push({ family, weight: value('font-weight') || '400', style: value('font-style') || 'normal', url: new URL(url, sheet.href ?? document.baseURI).href })
      }
    }
  }
  const read = await Promise.all(found.map(async ({ url, ...face }) => {
    const answer = await fetch(url).catch(() => null)
    return answer?.ok ? { ...face, data: await answer.arrayBuffer() } : null
  }))
  return read.filter((face): face is Face => face !== null)
}

export function colors(): Pick<Look, 'mode' | 'colors'> {
  const style = getComputedStyle(document.documentElement)
  const brush = document.createElement('canvas').getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
  const bg = solid(brush, style.getPropertyValue('--bg'), '#000000')
  const read = Object.fromEntries(Object.entries(COLORS).map(([key, name]) => [key, solid(brush, style.getPropertyValue(name), bg)]))
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(bg.slice(at, at + 2), 16))
  return { mode: r * 0.3 + g * 0.59 + b * 0.11 < 128 ? 'dark' : 'light', colors: read as Look['colors'] }
}

export async function look(): Promise<Look> {
  const { sans, mono } = fonts()
  return { ...colors(), sans, mono, faces: await facesOf([sans, mono]) }
}
