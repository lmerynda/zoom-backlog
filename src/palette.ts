// The canvas palette and the colours each card state draws with, kept apart from the renderer so a test can
// check every text and mark against every fill it can sit on (WCAG 2.1 AA: 4.5:1 for text, 3:1 for an edge, a mark or
// a bar's track).

/**
 * Precision cartography: a transport map seen in a dark observatory. The ground is midnight ink, cards are blue-black
 * surfaces told apart by depth (an open card is a tray a step darker than the cards it holds), and colour is spent only
 * where it means something: a thin tinted edge and the small icon say which horizon a card is in, the brightest ink is
 * kept for names.
 *
 * The page's CSS carries the same values as custom properties (src/style.css). One meaning per colour:
 * - turquoise: this week; periwinkle: this month; cool blue-grey: a roadmap quarter; slate: later; mint: finished;
 *   steel: a product.
 * - saffron: an obstacle, only: blocked work and the dependency routes (`in`, the saffron route to what blocks the
 *   selection; `out`, a paler saffron to what the selection holds up).
 * - lilac: the human voice: a quote, the transcript lines it cites, and new material not read yet (`source`).
 * - white: focus and the selection; `fresh`, the bright ink of a change you have not looked at yet.
 */
export const MIDNIGHT = {
  stage: 0x090e18, base: 0x111b2a, raised: 0x182438, title: 0xeef3fa, body: 0xb7c2d4, dim: 0x8a98ae, grid: 0x8aa0c8,
  week: 0x55dfcb, month: 0xa6acff, quarter: 0x93a6c4, later: 0x959dac, done: 0x7fcfa4, product: 0x9fb4d3, root: 0x9fb4d3,
  edge: 0x60749a, out: 0xf3d7a6, in: 0xffbd59, warn: 0xffbd59, focus: 0xffffff, quote: 0xc9b5ff, source: 0xc9b5ff, fresh: 0xeef3fa,
  hot: 0x1f2d45, // a leaf's surface under the pointer: a step up from `raised`
} as const
export type Colors = Record<keyof typeof MIDNIGHT, number>

/** The colours in use: the map's own, or an app's it stands in (hosttheme.ts). Read when drawing, never when a module loads. */
export const COLORS: Colors = { ...MIDNIGHT }
export const setColors = (colors: Colors) => { Object.assign(COLORS, colors) }

export type Tone = 'week' | 'month' | 'quarter' | 'later' | 'done' | 'product' | 'root'

export function mix(a: number, b: number, t: number) {
  const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t
  const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t
  const bl = (a & 255) * (1 - t) + (b & 255) * t
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl)
}

/** A colour for a 2D canvas or a style, see-through by `alpha`. */
export const see = (c: number, alpha: number) => `rgba(${c >> 16},${(c >> 8) & 255},${c & 255},${alpha})`

/** WCAG relative luminance and contrast ratio of two colours. */
export function contrast(a: number, b: number) {
  const lum = (c: number) => {
    const [r, g, bl] = [(c >> 16) & 255, (c >> 8) & 255, c & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const x = lum(a), y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** A card's state: hovered, and how far it is open (containers). */
export interface CardState { container: boolean; open: number; hot: boolean }

/** How much of a card's own colour its surface carries: a breath of it, so the surface reads as depth, not as a fill. */
const SURFACE_TINT = 0.06, TRAY_TINT = 0.03

/**
 * A card's surface. A closed card is a raised blue-black surface with a breath of its colour, a step lighter under the
 * pointer; a selected one keeps its surface (its white ring says selected). A container sinks toward the darker tray as it
 * opens, so the cards it holds stand on it a step lighter than it.
 */
export function cardFill(tone: number, s: CardState): number {
  if (s.container) return mix(mix(COLORS.raised, COLORS.base, s.open), tone, SURFACE_TINT + (TRAY_TINT - SURFACE_TINT) * s.open)
  return mix(s.hot ? COLORS.hot : COLORS.raised, tone, SURFACE_TINT)
}

/** An open container's header band: the tray with a little more of its colour, so the band is read as the card's own. */
export const bandFill = (tone: number) => mix(COLORS.base, tone, 0.1)

/**
 * A card's edge: a thin line in its own colour, eased into the surface as far as it can go and still read at 3:1 against
 * the darkest tray it can stand on (the plain tray, or its own colour's): as quiet as an edge may be, never quieter.
 */
export function edgeColor(tone: number): number {
  const trays = [COLORS.base, mix(COLORS.base, tone, TRAY_TINT)]
  let t = 0.6
  while (t > 0 && trays.some(b => contrast(mix(tone, COLORS.raised, t), b) < EDGE_MIN)) t -= 0.02
  return mix(tone, COLORS.raised, Math.max(0, t))
}
const EDGE_MIN = 3.1

/** Small text on a card or band: a foot line, a window, a count. Half the card's colour, half the body's ink: tinted, never loud. */
export const metaColor = (tone: number) => mix(tone, COLORS.body, 0.5)

/** A card's icon: its colour itself, the one identifying mark it carries. */
export const iconColor = (tone: number) => mix(tone, COLORS.title, 0.15)

/** A quote card inside an open item: a lilac rule at its left on a surface with a breath of lilac. */
export const quoteFill = () => mix(COLORS.raised, COLORS.quote, 0.07)
/** A quote card under the pointer: its surface a step lighter (its lilac edge thickens), its words still at AA. */
export const quoteHotFill = () => mix(quoteFill(), COLORS.quote, 0.08)
/** A quote card's thin outline: lilac eased into its surface, 3:1 on the face it sits on. */
export const quoteEdge = () => mix(COLORS.quote, COLORS.raised, 0.35)

/** A progress bar's track: dark inside, outlined in the card's colour, so the empty bar reads as a bar. */
export const trackEdge = (tone: number) => mix(tone, COLORS.raised, 0.18)

/**
 * A plan whose window is over ("Plan ended 6 Dec: …"): the names' bright ink, not a colour. Saffron is kept for what
 * blocks; an ended plan asks to be looked at, and its words say why.
 */
export const staleColor = () => COLORS.title
