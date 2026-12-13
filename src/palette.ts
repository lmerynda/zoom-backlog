// The canvas palette and the colours each card state draws with, kept apart from the renderer so a test can
// check every small text against every fill it can sit on (WCAG 2.1 AA: 4.5:1 for text, 3:1 for a bar's track).

/**
 * The palette, as numbers for the canvas; the page's CSS carries the same values as custom properties.
 * One colour per place work sits (week, month, a roadmap quarter, later, done) and one for products. Amber says out (what the
 * selection blocks) and wait (blocked, new material); cyan says in (what blocks the selection); violet is a
 * quote; white is focus.
 */
export const COLORS = {
  stage: 0x04060c, base: 0x0b0f17, title: 0xf1f5f9, body: 0xcbd5e1, dim: 0x8a99b0, grid: 0x8193bd,
  week: 0x2dd4bf, month: 0x818cf8, quarter: 0xf472b6, later: 0x94a3b8, done: 0x4ade80, product: 0x60a5fa, root: 0x60a5fa,
  edge: 0x8193bd, out: 0xfbbf24, in: 0x22d3ee, warn: 0xfbbf24, focus: 0xffffff, quote: 0xc4b5fd,
} as const

export type Tone = 'week' | 'month' | 'quarter' | 'later' | 'done' | 'product' | 'root'

export function mix(a: number, b: number, t: number) {
  const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t
  const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t
  const bl = (a & 255) * (1 - t) + (b & 255) * t
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl)
}

/** WCAG relative luminance and contrast ratio of two colours. */
export function contrast(a: number, b: number) {
  const lum = (c: number) => {
    const [r, g, bl] = [(c >> 16) & 255, (c >> 8) & 255, c & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const x = lum(a), y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** A card's state: hovered, how far it is open (containers), and how lit a live change has left it (0..1). */
export interface CardState { container: boolean; open: number; hot: boolean; flash: number }

/**
 * A card's body. A leaf lightens a little when hovered or lit by a change; a selected one keeps its fill
 * (its white ring says selected). A container darkens as it opens, to tray its children.
 */
export function cardFill(tone: number, s: CardState): number {
  if (s.container) return mix(mix(tone, COLORS.base, 0.86 - 0.04 * s.open), tone, 0.12 * s.flash)
  return mix(tone, COLORS.base, 0.66 - 0.04 * Math.max(s.hot ? 1 : 0, s.flash))
}

/** An open container's header band. */
export const bandFill = (tone: number) => mix(tone, COLORS.base, 0.62)

/** Small text on a card or band: a foot line, a window, a count. A light mix of the card's own colour. */
export const metaColor = (tone: number) => mix(tone, 0xffffff, 0.72)

/** A quote card inside an open item: violet edge, a dark violet body. */
export const quoteFill = mix(COLORS.quote, COLORS.base, 0.8)
/** A quote card under the pointer: its body a step lighter (its violet edge thickens), its words still at AA. */
export const quoteHotFill = mix(quoteFill, 0xffffff, 0.07)

/** A progress bar's track: dark inside, its outline the card's meta colour, so the empty bar reads as a bar. */
export const trackEdge = (tone: number) => mix(tone, 0xffffff, 0.35)

/** A plan whose window is over ("Plan ended 6 Dec: …"): amber toward the body text, a warning quieter than a blocker's. */
export const staleColor = mix(COLORS.warn, COLORS.body, 0.35)
