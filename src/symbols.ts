// Each product's own mark: a monochrome symbol and an accent colour, so a product is known by its look before its name
// is read (Astra 6.3 review, proposal A). Drawn on the map (glyphs.ts bakes each into a texture) and in the page (svg),
// from the one list here, on the icons' 64 unit grid.
//
// A product's mark comes from its place in the order products were created (products.json's order, which
// GET /api/products keeps): the nth product has symbol n mod 16 and accent n mod 7, so sixteen products have sixteen
// symbols, the pair does not repeat before the 112th, and a mark never changes when its product is moved or renamed.

type Shape =
  | { t: 'circle'; cx: number; cy: number; r: number; fill?: true }
  | { t: 'poly'; pts: number[]; fill?: true }
  | { t: 'line'; pts: number[] }

/** Points round (cx, cy) at radius r, `n` of them from angle a0 (degrees, 0 to the right, clockwise on screen). */
const ring = (n: number, r: number, a0: number, cx = 32, cy = 32, r2 = r): number[] =>
  Array.from({ length: n }, (_, k) => { const a = ((a0 + (360 / n) * k) * Math.PI) / 180, rr = k % 2 ? r2 : r; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)] }).flat().map(v => Math.round(v * 10) / 10)
/** An arc from angle a to b (degrees) in `n` steps. */
const arc = (cx: number, cy: number, r: number, a: number, b: number, n = 12): number[] =>
  Array.from({ length: n + 1 }, (_, k) => { const t = ((a + ((b - a) * k) / n) * Math.PI) / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)] }).flat().map(v => Math.round(v * 10) / 10)

/** The symbols, in the order products take them. */
export const SYMBOLS: { name: string; shapes: Shape[] }[] = [
  { name: 'ring', shapes: [{ t: 'circle', cx: 32, cy: 32, r: 22 }] },
  { name: 'peak', shapes: [{ t: 'poly', pts: [32, 8, 58, 54, 6, 54], fill: true }] },
  { name: 'hexagon', shapes: [{ t: 'poly', pts: ring(6, 25, 30) }] },
  { name: 'star', shapes: [{ t: 'poly', pts: ring(10, 27, -90, 32, 34, 11), fill: true }] },
  { name: 'target', shapes: [{ t: 'circle', cx: 32, cy: 32, r: 24 }, { t: 'circle', cx: 32, cy: 32, r: 9, fill: true }] },
  { name: 'cross', shapes: [{ t: 'poly', pts: [24, 6, 40, 6, 40, 24, 58, 24, 58, 40, 40, 40, 40, 58, 24, 58, 24, 40, 6, 40, 6, 24, 24, 24], fill: true }] },
  { name: 'waves', shapes: [16, 32, 48].map(y => ({ t: 'line' as const, pts: [6, y + 4, 19, y - 4, 32, y + 4, 45, y - 4, 58, y + 4] })) },
  { name: 'box', shapes: [{ t: 'poly', pts: [10, 10, 54, 10, 54, 54, 10, 54] }, { t: 'circle', cx: 32, cy: 32, r: 8, fill: true }] },
  { name: 'chevrons', shapes: [{ t: 'line', pts: [14, 12, 32, 32, 14, 52] }, { t: 'line', pts: [34, 12, 52, 32, 34, 52] }] },
  { name: 'dots', shapes: [[20, 20], [44, 20], [20, 44], [44, 44]].map(([cx, cy]) => ({ t: 'circle' as const, cx, cy, r: 8, fill: true as const })) },
  { name: 'pentagon', shapes: [{ t: 'poly', pts: ring(5, 26, -90, 32, 34) }] },
  { name: 'spark', shapes: [[32, 5, 32, 59], [5, 32, 59, 32], [13, 13, 51, 51], [51, 13, 13, 51]].map(pts => ({ t: 'line' as const, pts })) },
  { name: 'half', shapes: [{ t: 'circle', cx: 32, cy: 32, r: 23 }, { t: 'poly', pts: arc(32, 32, 23, 90, 270), fill: true }] },
  { name: 'arch', shapes: [{ t: 'line', pts: [12, 58, ...arc(32, 32, 20, 180, 360), 52, 58] }, { t: 'line', pts: [4, 58, 60, 58] }] },
  { name: 'vee', shapes: [{ t: 'poly', pts: [6, 10, 58, 10, 32, 56] }] },
  { name: 'drop', shapes: [{ t: 'poly', pts: [32, 4, ...arc(32, 40, 19, -30, 210, 14)], fill: true }] },
]

/** The accents, in the order products take them: soft, distinct hues bright enough on the midnight surfaces, none of them the saffron of a blocker. */
export const ACCENTS = [0x8fc8e8, 0xb7d38e, 0xdcb3e6, 0x93d5c0, 0xd5dde8, 0xeba9a9, 0xaab2f0]
/** The accents as an app's theme needs them (hosttheme.ts): the same hues, read when a mark is drawn. */
export const setAccents = (accents: number[]) => { ACCENTS.splice(0, ACCENTS.length, ...accents) }

/** The mark of the product created `n`th (0 the first). */
export const markOf = (n: number) => ({ symbol: n % SYMBOLS.length, accent: ACCENTS[n % ACCENTS.length] })

/** A colour as CSS: "#8fc8e8". */
export const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`

/** Symbol `k` as svg markup on the 64 unit grid, in `currentColor`. */
export function symbolSvg(k: number): string {
  const s = SYMBOLS[k % SYMBOLS.length]
  const stroke = 'fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"'
  const body = s.shapes.map(sh => {
    if (sh.t === 'circle') return `<circle cx="${sh.cx}" cy="${sh.cy}" r="${sh.r}" ${sh.fill ? 'fill="currentColor"' : stroke}/>`
    const pts = sh.pts.join(' ')
    return sh.t === 'poly' ? `<polygon points="${pts}" ${sh.fill ? 'fill="currentColor"' : stroke}/>` : `<polyline points="${pts}" ${stroke}/>`
  }).join('')
  return `<svg class="sym" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`
}

/** Symbol `k` as an element, tinted `accent`. */
export function symbolEl(k: number, accent: number): HTMLElement {
  const span = document.createElement('span')
  span.className = 'sym-mark'
  span.style.color = css(accent)
  span.innerHTML = symbolSvg(k)
  return span
}

/** The symbol's shapes, for the map's glyph textures (glyphs.ts). */
export const symbolShapes = (k: number) => SYMBOLS[k % SYMBOLS.length].shapes
