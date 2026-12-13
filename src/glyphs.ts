// The icon that says what a card is, drawn white on a 64 x 64 canvas and baked into a texture each card tints.
// The product's frame-and-blocks glyph is zoom-in-architecture's "system"; the rest are the backlog's own.
// A product's own symbol (symbols.ts) is `sym<k>`.
import { Graphics } from 'pixi.js'
import { SYMBOLS, symbolShapes } from './symbols.ts'

const KINDS = ['product', 'week', 'month', 'quarter', 'later', 'done', 'epic', 'item', 'blocked'] as const
export type Glyph = (typeof KINDS)[number] | `sym${number}`
export const GLYPHS: Glyph[] = [...KINDS, ...SYMBOLS.map((_, k) => `sym${k}` as const)]
/** Whether a glyph is a product's own symbol, drawn in its accent. */
export const isSymbol = (g: Glyph) => g.startsWith('sym')

export function drawGlyph(name: Glyph): Graphics {
  const g = new Graphics()
  const line = { width: 5, color: 0xffffff, join: 'round' as const, cap: 'round' as const }
  if (name.startsWith('sym')) {
    for (const s of symbolShapes(Number(name.slice(3)))) {
      if (s.t === 'circle') { g.circle(s.cx, s.cy, s.r); if (s.fill) g.fill(0xffffff); else g.stroke(line) }
      else if (s.t === 'poly') { g.poly(s.pts, true); if (s.fill) g.fill(0xffffff); else g.stroke(line) }
      else { g.moveTo(s.pts[0], s.pts[1]); for (let k = 2; k < s.pts.length; k += 2) g.lineTo(s.pts[k], s.pts[k + 1]); g.stroke(line) }
    }
    return g
  }
  switch (name) {
    case 'product':
      g.roundRect(5, 5, 54, 54, 9).stroke(line)
      g.roundRect(15, 15, 15, 15, 3).roundRect(34, 15, 15, 15, 3).roundRect(15, 34, 34, 15, 3).fill(0xffffff)
      break
    case 'week': // a bolt: what happens now
      g.poly([38, 4, 12, 36, 29, 36, 24, 60, 52, 26, 35, 26, 42, 4]).fill(0xffffff)
      break
    case 'month':
      g.roundRect(7, 12, 50, 45, 7).stroke(line)
      g.moveTo(7, 25).lineTo(57, 25).moveTo(21, 6).lineTo(21, 16).moveTo(43, 6).lineTo(43, 16).stroke(line)
      for (const [x, y] of [[19, 35], [32, 35], [45, 35], [19, 47], [32, 47]]) g.rect(x - 3.5, y - 3.5, 7, 7)
      g.fill(0xffffff)
      break
    case 'quarter': // a milestone flag on a roadmap
      g.moveTo(16, 6).lineTo(16, 58).stroke(line)
      g.poly([19, 8, 52, 18, 19, 32]).fill(0xffffff)
      g.moveTo(8, 58).lineTo(28, 58).stroke(line)
      break
    case 'later': // an hourglass
      g.moveTo(14, 7).lineTo(50, 7).lineTo(32, 32).lineTo(50, 57).lineTo(14, 57).lineTo(32, 32).closePath().stroke(line)
      g.poly([22, 52, 42, 52, 32, 40]).fill(0xffffff)
      break
    case 'done':
      g.circle(32, 32, 25).stroke(line)
      g.moveTo(19, 33).lineTo(28, 42).lineTo(45, 23).stroke({ ...line, width: 6 })
      break
    case 'epic': // stacked layers: an epic holds items
      g.poly([32, 7, 58, 21, 32, 35, 6, 21]).fill(0xffffff)
      g.moveTo(6, 32).lineTo(32, 46).lineTo(58, 32).moveTo(6, 43).lineTo(32, 57).lineTo(58, 43).stroke(line)
      break
    case 'item': // a quest marker
      g.poly([32, 5, 58, 32, 32, 59, 6, 32]).stroke(line)
      g.poly([32, 22, 42, 32, 32, 42, 22, 32]).fill(0xffffff)
      break
    case 'blocked': // a lock
      g.roundRect(11, 28, 42, 30, 6).fill(0xffffff)
      g.moveTo(20, 30).lineTo(20, 20).arc(32, 20, 12, Math.PI, 0).lineTo(44, 30).stroke(line)
      break
  }
  return g
}
