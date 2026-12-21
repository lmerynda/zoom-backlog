// Copied from zoom-in-architecture (spike, MIT): tiered fuzzy search (match, fuzzy, words) and the View/same helpers for Back/Forward. searchMap dropped.
/** A camera view to come back to; the selection is an element id, stable across model versions. */
export interface View { x: number; y: number; z: number; selected: string | null; here?: string | null }

/** Whether two views are the same place: one selection, about the same zoom and spot. */
export function same(a: View, b: View, viewportW: number) {
  return a.selected === b.selected && Math.abs(Math.log(a.z / b.z)) < 0.2 && Math.hypot(a.x - b.x, a.y - b.y) * a.z < viewportW * 0.15
}

/**
 * Fuzzy score of `query` against `text`: every query character must appear in order. Matches
 * at word starts and consecutive runs score higher; -1 means no match.
 */
export function fuzzy(query: string, text: string): number {
  // A space in the query stands for any separator, or none: "sign in" finds "sign-in" and "SignIn".
  const q = query.toLowerCase().replace(/\s+/g, ''), t = text.toLowerCase()
  if (!q) return 0
  let score = 0, ti = 0, run = 0
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi]
    let found = -1
    for (let j = ti; j < t.length; j++) if (t[j] === c) { found = j; break }
    if (found < 0) return -1
    const wordStart = found === 0 || /[\s._/-]/.test(text[found - 1]) || (text[found] >= 'A' && text[found] <= 'Z' && text[found - 1] >= 'a' && text[found - 1] <= 'z')
    run = found === ti ? run + 1 : 0
    score += 1 + (wordStart ? 6 : 0) + run * 3 - Math.min(found - ti, 8) * 0.3
    ti = found + 1
  }
  return score - t.length * 0.02
}

/** Words of a text, lower case, plurals folded: "Spies and reports" → spy, and, report. */
export function words(s: string): string[] {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem)
}
const stem = (w: string) => (w.length > 3 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

/**
 * How well `query` names `text`, in tiers that never mix: the whole of it (100), its start (80),
 * the starts of its words (60), anywhere inside it (40), and last, its letters in order (under 20).
 * Plurals and separators do not count: "spy" names "Spies and reports" by a word's start. -1: no match.
 */
export function match(query: string, text: string): number {
  const qw = words(query), tw = words(text)
  if (!qw.length || !tw.length) return -1
  const q = qw.join(''), t = tw.join('')
  if (q === t) return 100
  if (t.startsWith(q)) return 80 + Math.min(10, (10 * q.length) / t.length)
  // Every query word starts a word of the text, in order.
  let k = 0
  for (const w of tw) if (k < qw.length && w.startsWith(qw[k])) k++
  if (k === qw.length) return 60 + Math.min(10, (10 * q.length) / t.length)
  if (t.includes(q)) return 40
  const f = fuzzy(query, text)
  return f < 0 ? -1 : Math.min(19, f / 3)
}

/** A card's rectangle among its siblings, for moving between them with the arrow keys. */
export interface Slot { i: number; x: number; y: number; w: number; h: number }
export type Dir = 'left' | 'right' | 'up' | 'down'

/**
 * Siblings in reading order: rows top to bottom, each left to right. A row is the cards whose tops lie within half
 * the height of the shorter of them and its first card: a product's columns of different heights, tops in line, are
 * one row, so the first is the left one (This week), not the shortest (Done).
 */
export function readingOrder(slots: Slot[]): Slot[] {
  const rest = [...slots].sort((a, b) => a.y - b.y || a.x - b.x)
  const out: Slot[] = []
  while (rest.length) {
    const top = rest[0]
    const row = rest.filter(s => s.y - top.y < Math.min(top.h, s.h) / 2).sort((a, b) => a.x - b.x)
    out.push(...row)
    for (const s of row) rest.splice(rest.indexOf(s), 1)
  }
  return out
}

/**
 * The sibling an arrow key moves to from card `from`: the nearest one lying that way, past the edge of
 * the card it leaves and, for left and right, in its row (the sideways offset counts twice); with none that way, left
 * and right go on to the previous or next card in reading order (the row before or after), while up and down stay put:
 * a card that is not below is never what Down selects. -1 at either end, or when `from` is not among them.
 */
export function neighbour(slots: Slot[], from: number, dir: Dir): number {
  const best = toward(slots, from, dir)
  if (best >= 0 || dir === 'up' || dir === 'down' || !slots.some(s => s.i === from)) return best
  const order = readingOrder(slots), k = order.findIndex(s => s.i === from)
  return order[k + (dir === 'right' ? 1 : -1)]?.i ?? -1
}

/** The nearest sibling lying that way from card `from` (neighbour, without going on in reading order); -1 when none does. */
function toward(slots: Slot[], from: number, dir: Dir): number {
  const a = slots.find(s => s.i === from)
  if (!a) return -1
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2
  const horizontal = dir === 'left' || dir === 'right', sign = dir === 'right' || dir === 'down' ? 1 : -1
  let best = -1, bestScore = Infinity
  for (const s of slots) {
    if (s.i === from) continue
    const dx = s.x + s.w / 2 - ax, dy = s.y + s.h / 2 - ay
    const along = (horizontal ? dx : dy) * sign, across = Math.abs(horizontal ? dy : dx)
    if (along <= (horizontal ? a.w : a.h) / 2) continue
    // Left and right stay in the row: the card must overlap this one's height.
    if (horizontal && (s.y >= a.y + a.h || s.y + s.h <= a.y)) continue
    // Up and down go to a card past this one's middle: a taller card beside it, tops in line, is not below it.
    if (!horizontal && (sign > 0 ? s.y < a.y + a.h / 2 : s.y + s.h > a.y + a.h / 2)) continue
    const score = along + 2 * across
    if (score < bestScore) { bestScore = score; best = s.i }
  }
  return best
}

/** The cards as the arrow keys read them: the card tree with world rectangles, and the cards up and down stay inside. */
export interface ArrowTree extends CardTree {
  parent(i: number): number
  /** A card Up and Down never leave (a product's horizon column): they stay within it. */
  column(i: number): boolean
  /** A card no arrow leaves from a card inside it (a product): only a product selected itself steps to another. */
  product(i: number): boolean
}

/**
 * Where an arrow key goes from card `from`: the nearest sibling that way (neighbour's rule). With none, Left and Right
 * leave for the nearest card holding this one with a sibling that way, up to its column (an item for the next column,
 * never out of the product), and land in that sibling on its card nearest this one's height (the sibling itself when
 * it is empty); Up and Down leave for a
 * sibling above or below of the cards holding this one inside its column (the next epic), never out of the column. With
 * nowhere that way, Left and Right go on in reading order among the siblings, and Up and Down stay put (-1). Down on a
 * column with cards selects its first card. No arrow from a card inside a product leaves it; a product selected steps
 * to the product that way.
 */
export function arrowTarget(t: ArrowTree, from: number, dir: Dir): number {
  const slots = (ids: readonly number[]): Slot[] => ids.map(i => { const [x, y, w, h] = t.rect(i); return { i, x, y, w, h } })
  if (dir === 'down' && t.column(from) && t.children(from).length) return readingOrder(slots(t.children(from)))[0].i
  const p = t.parent(from), near = toward(slots(t.children(p)), from, dir)
  if (near >= 0) return near
  const horizontal = dir === 'left' || dir === 'right'
  for (let a = p; a > 0 && !t.product(a) && (horizontal || !t.column(a)); a = t.parent(a)) {
    const to = toward(slots(t.children(t.parent(a))), a, dir)
    if (to < 0) { if (t.column(a)) break; continue }
    const inside = t.children(to)
    if (!horizontal || !inside.length) return to
    const [, fy, , fh] = t.rect(from), mid = fy + fh / 2
    // How far a card is from this one's middle, up or down: 0 when it spans that height.
    const off = (i: number) => { const [, y, , h] = t.rect(i); return Math.max(y - mid, 0, mid - y - h) }
    return inside.reduce((b, i) => (off(i) < off(b) ? i : b))
  }
  return neighbour(slots(t.children(p)), from, dir)
}

/**
 * How wide (CSS px) an item's card must be for its open face (summary and quotes) to be whole: just past render.ts's
 * ITEM_OPEN_B. Going into an item lands at least this wide where the stage has room (see leafWidth); a narrower
 * stage (a phone, 200% zoom) opens its items at 0.8 of its width (render.ts itemOpenAt), so they land whole there.
 */
export const LEAF_OPEN_PX = 520
/**
 * The on-screen width of a child card at which a container's children can be read: a card's own inside is
 * then about nine tenths open (render.ts OPEN_A..OPEN_B, 105..165). A horizon column is measured by its own width
 * scaled to 240 local units, and a product by its columns' row cards (render.ts COLUMN_OPEN_A..B, 80..105).
 */
export const READ_PX = 155
/** The on-screen width of a child card at which a container's inside is drawn whole (render.ts INNER_FULL, 0.6 open). */
export const INNER_PX = 140
/**
 * The on-screen width of a child card at which a container's inside is drawn at three quarters of its strength
 * (render.ts OPEN_A..OPEN_B, INNER_FROM..INNER_FULL): the least an epic landed across a phone's clear width may show
 * of its cards before going into it lands on its first card instead.
 */
export const INSIDE_PX = 136
/** The on-screen width of a product's closed card at which its face (name, week goal, counts) reads: the portfolio fits at least this. */
export const NAME_READ_PX = 160
/** The row card width at which a product's columns are about nine tenths open (render.ts COLUMN_OPEN_A..B, 80..105). */
export const COLUMN_READ_PX = 100
/** The row card width at which a product's inside, its band and columns, is drawn whole (render.ts INNER_FULL, 0.6 open). */
export const PRODUCT_INNER_PX = 95

/** How much one wheel notch zooms: about an eighth. */
export const NOTCH = Math.exp(0.12)

/**
 * The zoom factor of one wheel event, `dy` its deltaY in CSS px (a line's delta already times 16). A mouse notch is
 * 100 px at 100% and 50 px at 200% (the browser scales its delta down by the page's zoom), so a delta of 33 px or more
 * counts as whole notches (to the nearest hundred, at least one) and zooms the same step at every page zoom and screen.
 * A trackpad's small deltas zoom in proportion, and its pinch (`ctrl`) follows the fingers faster.
 */
export function wheelFactor(dy: number, ctrl: boolean): number {
  if (ctrl) return Math.exp(-dy * 0.01)
  if (Math.abs(dy) < 33) return Math.pow(NOTCH, -dy / 100)
  return Math.pow(NOTCH, -Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 100)))
}

/**
 * A landing a zoom gesture may rest on, on a map that reads products by width: the card that is then the place (0 the
 * portfolio), and how wide the product the gesture is in is drawn there (CSS px), which measures every landing alike
 * whichever layout it is in.
 */
export interface Rung { node: number; w: number }

/** The share of the stage's short side a product's card must span for the wheel to have gone into it on a desktop. */
export const ENTER_SHARE = 0.35
/** How much a product's card must have grown from the portfolio's fit for the wheel to have gone into it (four notches). */
export const ENTER_GROWTH = 1.6

/**
 * Whether the wheel, turned in over a product's card now `w` px wide (`fitW` at the portfolio's fit) on a stage W x H,
 * has gone into it: the card spans ENTER_SHARE of the stage's short side and has grown ENTER_GROWTH times. So four or
 * five notches open the large card of a three-product portfolio and the small one of a dozen alike.
 */
export function wheeledIn(w: number, fitW: number, W: number, H: number): boolean {
  return w >= Math.max(ENTER_SHARE * Math.min(W, H), ENTER_GROWTH * fitW)
}

/** How far past the landing it began on (log zoom, about 8%) a zoom gesture must end to go on to another. */
export const REST_STEP = Math.log(1.08)
/** Landings nearer each other than this (a 320 phone's product, column, epic: 1.25, 1.41, 1.57) are close together. */
export const CLOSE_RUNGS = 1.3
/** The largest gesture (2.5x either way) that steps only one landing where the next one that way is close (CLOSE_RUNGS). */
export const ONE_RUNG = 2.5

/**
 * Where a zoom gesture comes to rest, its landings `rungs` shallowest first (the portfolio's fit, the product's, then the
 * column, epic and item under the gesture), each measured as how wide the product the gesture is in is drawn there (CSS
 * px): the gesture began on rungs[`start`] (the deepest of them holding the place it began in) and ended `w` px wide.
 * Ended within REST_STEP of that landing, it eases back to it; past it either way, it goes on to the nearest landing that
 * way (the next one, or for a big gesture the one it ended nearest beyond). Where the next landing that way lies within
 * CLOSE_RUNGS of the start, a gesture of up to ONE_RUNG is one landing: a 2x pinch on a 320 phone, whose landings lie
 * 12% apart, steps one, not three. So a modest pinch steps one landing, and the
 * view never rests half-way. A gesture made of `steps` discrete steps (each + or - pressed, a lone wheel notch: in
 * positive, out negative) moves exactly that many landings, however close together they lie. A landing at no deeper zoom
 * than the one before it is passed over (one passed over as the start counts as the landing kept before it); with none
 * that way, the landing it began on.
 */
export function restRung(start: number, w: number, rungs: readonly Rung[], steps = 0): Rung | null {
  const ladder: Rung[] = []
  let k = 0
  rungs.forEach((r, i) => {
    if (!ladder.length || r.w > ladder.at(-1)!.w * 1.001) ladder.push(r)
    if (i <= start) k = ladder.length - 1
  })
  if (!ladder.length) return null
  const away = (r: Rung, x: number) => Math.abs(Math.log(x / r.w))
  if (steps) return ladder[Math.min(Math.max(k + steps, 0), ladder.length - 1)]
  const d = Math.log(w / ladder[k].w)
  const next = d > REST_STEP ? ladder[k + 1] : d < -REST_STEP ? ladder[k - 1] : undefined
  if (next && away(next, ladder[k].w) < Math.log(CLOSE_RUNGS) && Math.abs(d) <= Math.log(ONE_RUNG)) return next
  const beyond = d > REST_STEP ? ladder.slice(k + 1) : d < -REST_STEP ? ladder.slice(0, k) : []
  return beyond.reduce((b, r) => (away(r, w) < away(b, w) ? r : b), beyond[0] ?? ladder[k])
}

/**
 * The least pan (screen px, to add to the card's position) that brings a card on screen (`card`, CSS px) whole into the
 * clear area `area`, each axis on its own: an axis on which it already lies inside is left alone; one on which it is cut
 * moves the least that makes it whole, `m` px in where there is room; and on one on which it is larger than the area its
 * near edge (its top, its left: its header) comes to the area's edge, unless it already shows in the first third. So
 * revealing a selection never moves the view where it needs no move (a column already across the map keeps its x).
 */
export function revealPan([x, y, w, h]: Rect, [ax, ay, aw, ah]: Rect, m = 8): [number, number] {
  const axis = (a: number, size: number, lo: number, span: number) => {
    if (size >= span) return a >= lo - 0.5 && a <= lo + span / 3 ? 0 : lo - a
    if (a >= lo - 0.5 && a + size <= lo + span + 0.5) return 0
    const g = Math.min(m, (span - size) / 2)
    return a < lo ? lo + g - a : lo + span - g - a - size
  }
  return [axis(x, w, ax, aw), axis(y, h, ay, ah)]
}

/**
 * View `view` (centre and zoom) panned at its zoom the least that shows `card` (world units) whole in one of the
 * stage's clear areas, each axis on its own (revealPan): of the areas, the one that shows the most of it, then the one
 * needing the least pan. The view itself where the card is whole already.
 */
export function revealView(card: Rect, [cx, cy, z]: [number, number, number], stage: Stage, m = 8): [number, number, number] {
  const s: Rect = [(card[0] - cx) * z + stage.w / 2, (card[1] - cy) * z + stage.h / 2, card[2] * z, card[3] * z]
  const best = areas(stage).map(a => {
    const [dx, dy] = revealPan(s, a, m)
    return { dx, dy, seen: Math.min(1, a[2] / s[2]) * Math.min(1, a[3] / s[3]) }
  }).reduce((b, o) => (o.seen > b.seen + 1e-9 || (o.seen > b.seen - 1e-9 && Math.hypot(o.dx, o.dy) < Math.hypot(b.dx, b.dy)) ? o : b))
  return [cx - best.dx / z, cy - best.dy / z, z]
}

/**
 * View `view` of a place `place` (world units) held to its landing `land` (both centre and zoom, the same zoom): on an
 * axis on which the place is larger than the stage, it is never moved so stage shows past the place's edges beyond what
 * its landing shows there (a margin above a column's top, none past its foot); an axis on which it is smaller is left as
 * it is. So revealing a card in a place wider or taller than the map never shows void beside it.
 */
export function keepOver(view: [number, number, number], land: [number, number, number], place: Rect, stage: Stage): [number, number, number] {
  const [cx, cy, z] = view
  const axis = (c: number, lc: number, a: number, size: number, span: number) => {
    const s = size * z
    if (s <= span) return c
    // The place's near edge on screen at the landing, and the least and most it may be at: its far edge no nearer in than the stage's.
    const at = (cc: number) => (a - cc) * z + span / 2, l = at(lc)
    const lo = Math.min(l, span - s), hi = Math.max(l, 0), now = at(c)
    const to = Math.min(Math.max(now, lo), hi)
    return c + (now - to) / z
  }
  return [axis(cx, land[0], place[0], place[2], stage.w), axis(cy, land[1], place[1], place[3], stage.h), z]
}

/**
 * Where a scroll within place `place` at its landing `land` rests (view and landing: centre and zoom, the same zoom):
 * on an axis on which the place is larger than the stage, as keepOver holds it; on one on which it fits, whole on the
 * stage, or no further off it than its landing is. So a scroll never rests past a place's foot over bare stage, nor
 * with a column that fits across cut at the stage's edge (200%: a drag up This month left its foot halfway down the
 * map and its left side cut, a sixth of the stage covered).
 */
export function holdScroll(view: [number, number, number], land: [number, number, number], place: Rect, stage: Stage): [number, number, number] {
  const [cx, cy, z] = view
  const axis = (c: number, lc: number, a: number, size: number, span: number) => {
    const at = (cc: number) => (a - cc) * z + span / 2, l = at(lc), far = span - size * z
    const to = Math.min(Math.max(at(c), Math.min(l, 0, far)), Math.max(l, 0, far))
    return c + (at(c) - to) / z
  }
  return [axis(cx, land[0], place[0], place[2], stage.w), axis(cy, land[1], place[1], place[3], stage.h), z]
}

/**
 * How far (CSS px, across and down) to move what a stage `w` x `h` shows of a place a live change resized, the view kept
 * on the place's top left: `was` and `now` its rectangle on the stage before and after. On each axis its far edge comes
 * no further in than it was, nor than the stage's edge where it was past it, and its near edge no further in than the
 * stage's. So a column scrolled to its foot that loses a card rests on its new foot, never over more bare stage, and a
 * column that grows keeps what was seen.
 */
export function heldOver(was: Rect, now: Rect, w: number, h: number): [number, number] {
  const axis = (a0: number, s0: number, a1: number, s1: number, span: number) => {
    const want = Math.min(a0 + s0, span), far = a1 + s1
    return far >= want ? 0 : Math.min(want - far, Math.max(0, -a1))
  }
  return [axis(was[0], was[2], now[0], now[2], w), axis(was[1], was[3], now[1], now[3], h)]
}

/** A rectangle: x, y, width, height (world units, or CSS px on the stage). */
export type Rect = [number, number, number, number]

/**
 * How wide (CSS px) a card is at the zoom's ceiling on a stage `w` wide: 0.95 of the stage, or LEAF_OPEN_PX on a
 * narrower map (a phone, 200%), where an item's open face needs that room for its quotes.
 */
export const ceilingPx = (w: number) => Math.max(w * 0.95, LEAF_OPEN_PX)

/** The cards as the zoom's ceiling reads them: each card's world rectangle and the cards inside it. */
export interface CardTree {
  rect(i: number): Rect
  children(i: number): readonly number[]
}

/**
 * The card the zoom's ceiling is measured by at world point (wx, wy): down from the portfolio (0) through the cards
 * holding the point to the deepest; where the point is on a card's own band or a gutter inside it (no card inside holds
 * it), the card inside nearest to it. Zooming about the point stops once that card is ceilingPx wide, so wheeling or
 * pinching in a gutter or on empty space ends with the nearest card filling the stage, never on a blank one.
 */
export function ceilingCard(t: CardTree, wx: number, wy: number): number {
  const away = ([x, y, w, h]: Rect) => Math.hypot(Math.max(x - wx, 0, wx - x - w), Math.max(y - wy, 0, wy - y - h))
  for (let cur = 0; ;) {
    let best = -1, d = Infinity
    for (const c of t.children(cur)) { const dc = away(t.rect(c)); if (dc < d) { d = dc; best = c } }
    if (best < 0) return cur
    if (d > 0) return best
    cur = best
  }
}

/**
 * Whether world point (wx, wy), inside card `holder` and on none of its cards, is in a gutter between two of them: a
 * card each side of it across, both beside it, or one above and one below it, both over it, no further apart than a
 * quarter of the narrower (across) or the shorter (down) of the two. Anywhere else is the holder's empty body: the room
 * under a program product's short quarter columns, 151 px between the row above and the row below.
 */
export function inGutter(t: CardTree, holder: number, wx: number, wy: number): boolean {
  const rs = t.children(holder).map(c => t.rect(c))
  const pair = (k: 0 | 1, at: number, other: number) => {
    const by = rs.filter(r => r[1 - k] <= other && r[1 - k] + r[3 - k] >= other)
    const before = by.filter(r => r[k] + r[k + 2] <= at).reduce<Rect | null>((b, r) => (!b || r[k] + r[k + 2] > b[k] + b[k + 2] ? r : b), null)
    const after = by.filter(r => r[k] >= at).reduce<Rect | null>((b, r) => (!b || r[k] < b[k] ? r : b), null)
    return !!before && !!after && after[k] - (before[k] + before[k + 2]) <= 0.25 * Math.min(before[k + 2], after[k + 2])
  }
  return pair(0, wx, wy) || pair(1, wy, wx)
}

/**
 * The screen point a pinch zooms about, for fingers whose midpoint is `at` on a map w x h: the midpoint itself where it
 * is on the map; off it (two fingers on the folded sheet's grip, below the map), the nearest point of `place` (the
 * place's card on screen) on the map, else the nearest point of the map. A pinch is never anchored where no card is.
 */
export function anchorOnMap([x, y]: [number, number], w: number, h: number, place: Rect): [number, number] {
  if (x >= 0 && y >= 0 && x <= w && y <= h) return [x, y]
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
  // A few px inside the place's edge, so the point is on the card, not on the gutter its edge meets.
  const [px, py, pw, ph] = place, x0 = Math.max(0, px), y0 = Math.max(0, py), x1 = Math.min(w, px + pw), y1 = Math.min(h, py + ph)
  if (x1 <= x0 || y1 <= y0) return [clamp(x, 0, w), clamp(y, 0, h)]
  const ix = Math.min(8, (x1 - x0) / 2), iy = Math.min(8, (y1 - y0) / 2)
  return [clamp(x, x0 + ix, x1 - ix), clamp(y, y0 + iy, y1 - iy)]
}

/**
 * The least pan (screen px, to add to the card's position) that brings a card on screen (`card`, CSS px) to cover the
 * map w x h where it is larger than it, else to lie whole on it: a zoom stopped at its ceiling in a gutter or on a card's
 * edge eases onto the card that set the ceiling, never resting on an empty strip beside it. [0, 0] when it already does.
 */
export function coverPan([x, y, cw, ch]: Rect, w: number, h: number): [number, number] {
  // Larger than the map: its near edge no further in than the map's, its far edge no further in either. Smaller: whole.
  const axis = (a: number, size: number, span: number) =>
    size >= span ? (a > 0 ? -a : a + size < span ? span - a - size : 0) : (a < 0 ? -a : a + size > span ? span - a - size : 0)
  return [axis(x, cw, w), axis(y, ch, h)]
}

/**
 * The least pan (screen px, to add to every position) that brings one of `spots` (where cards' names stand on screen:
 * each drawn card's top left corner) whole into one of the clear areas `areas`, `m` px in; null with no spot. A spot
 * larger than an area is cut to it from its top left, where a name starts. So a drag let go over a gap inside a column,
 * every name off the stage (1920: This month over 73% of the map and not a word on it), eases the shortest way to one.
 */
export function landmarkPan(spots: readonly Rect[], areas: readonly Rect[], m = 12): [number, number] | null {
  let best: [number, number] | null = null
  for (const a of areas) {
    for (const [x, y, w, h] of spots) {
      const [dx, dy] = revealPan([x, y, Math.min(w, a[2] - 2 * m), Math.min(h, a[3] - 2 * m)], a, m)
      if (!best || Math.hypot(dx, dy) < Math.hypot(...best)) best = [dx, dy]
    }
  }
  return best
}

/**
 * The share of area `a` that `boxes`, moved by (dx, dy), cover: the area of their union clipped to it, exactly. (A 24 x
 * 15 sample read a 390 phone's three products, one cut 43 px at the top, as 52% where they showed 47%.)
 */
export function coverShare(boxes: readonly Rect[], [ax, ay, aw, ah]: Rect, dx = 0, dy = 0): number {
  if (aw <= 0 || ah <= 0) return 0
  const clipped: [number, number, number, number][] = []
  for (const [bx, by, bw, bh] of boxes) {
    const x0 = Math.max(ax, bx + dx), y0 = Math.max(ay, by + dy), x1 = Math.min(ax + aw, bx + dx + bw), y1 = Math.min(ay + ah, by + dy + bh)
    if (x1 > x0 && y1 > y0) clipped.push([x0, y0, x1, y1])
  }
  // Slabs between every box's left and right edge; in each, the length of the union of the boxes' spans down.
  const xs = [...new Set(clipped.flatMap(c => [c[0], c[2]]))].sort((a, b) => a - b)
  let covered = 0
  for (let s = 0; s + 1 < xs.length; s++) {
    const spans = clipped.filter(c => c[0] <= xs[s] && c[2] >= xs[s + 1]).map(c => [c[1], c[3]]).sort((a, b) => a[0] - b[0])
    let len = 0, top = -Infinity
    for (const [y0, y1] of spans) {
      if (y1 <= top) continue
      len += y1 - Math.max(y0, top)
      top = y1
    }
    covered += len * (xs[s + 1] - xs[s])
  }
  return covered / (aw * ah)
}

/**
 * Where a drag left the clear map `area` mostly empty (what `faces`, the cards' faces and bands on screen, cover is under
 * `least` of it), the pan (screen px, to add to every position) that brings a face whole into it `m` px in (revealPan) and
 * so covers the most of it, a pan as long as the area's diagonal costing a tenth of the area; null where none covers a
 * twentieth more than now (1440 Q3 2027 dragged off left 75% of the stage blank under one row of cut cards; a 390 fling,
 * 55% of the stage black, its cards hard against one edge). The share is measured over `over` (by default the area): the
 * whole map the clear areas span, so a strip of cards over the minimap's corner is no fill (1440, a minimap drag into the
 * program's empty corner rested with 14% of the stage covered, 16% of the band above the minimap).
 */
export function fillPan(faces: readonly Rect[], area: Rect, least: number, m = 12, over: Rect = area): [number, number] | null {
  const now = coverShare(faces, over)
  if (now >= least) return null
  const diag = Math.hypot(area[2], area[3])
  // Each face brought whole into the area, and steps of a quarter and a half of the area each way: the cards beside a
  // face too wide to bring whole (a neighbouring product's band and the columns under it) come in by part.
  const pans: [number, number][] = faces.map(f => revealPan([f[0], f[1], Math.min(f[2], area[2] - 2 * m), Math.min(f[3], area[3] - 2 * m)], area, m))
  for (const i of [-0.5, -0.25, 0, 0.25, 0.5]) for (const j of [-0.5, -0.25, 0, 0.25, 0.5]) pans.push([i * area[2], j * area[3]])
  // A pan that brings the cover to `least` beats every one that does not, however near (390: the nearest gain rested
  // Harbor's Later at 55% by this sample and 49% of the stage); among the same kind the cover wins, less a little for the way.
  let best: { pan: [number, number]; k: number; score: number } | null = null
  for (const pan of pans) {
    const d = Math.hypot(...pan)
    if (d < 1) continue
    const k = coverShare(faces, over, pan[0], pan[1]), score = (k >= least ? 1 : 0) + k - (0.1 * d) / diag
    if (!best || score > best.score) best = { pan, k, score }
  }
  return best && best.k >= now + 0.05 ? best.pan : null
}

/**
 * The map as findPlace reads it: cards on screen and the cards inside each. How open a card is drawn is no part of it:
 * the place is decided by where the cards are, and a card is drawn open because it is the place, never the reverse.
 */
export interface PlaceMap {
  /** Card i's rectangle on screen, CSS px. */
  rect(i: number): Rect
  children(i: number): readonly number[]
  /**
   * How far the view's zoom is past card i's landing zoom, as a ratio (1 at the landing). Given only on a map that reads
   * products as landscape cards (a desktop), where the place follows what the picture shows (see findPlace); absent on a
   * map read by width, whose gestures rest on landings.
   */
  landed?(i: number): number
}

/** On a desktop, the share of the stage's short side a card inside a product must cover, across and down, to be the place. */
export const SHOWN_SHARE = 0.4
/** Once the place, it stays so while it covers this share of the short side, across and down. */
export const SHOWN_HOLD = 0.3
/** A card is the place by its size only once the view is this far past its holder's landing: at a product's own landing its few big columns are not the place. */
export const SHOWN_PAST = 1.08

/**
 * The place the view is in (render.ts findHere), root (0) first: the deepest card that fills the view. A child of the
 * place goes on to be the place when it holds the zoom's anchor (`anchor`: the pointer a wheel turns at, a pinch's
 * centre; the view's centre after a drag or a go-to), its card holding it does not fit in the view, and it is what the
 * view is about: it spans half the clear width (`clearW`, the widest part of the stage nothing floats over), or
 * outweighs its siblings on screen (they are mostly off it); and it fits in the view and spans half of it on one axis
 * (as going into it lands it), or spans nine tenths of the view on one axis and nearly half on the other (a card zoomed
 * past the view's edges); or it is an item (no cards inside) at the zoom's ceiling (ceilingPx wide) spanning half the
 * clear width, however much of it is cropped: zoomed into as far as it goes, it is what the view is about. So a column
 * beside two others while their product is all but whole is not the place, and the
 * branch followed is the one under the pointer or fingers, not whichever card the view's centre happens to fall on.
 * Once a child of a card is the place it holds (hysteresis, `was`: the last place): that child, or a sibling the anchor
 * moves on to, stays while it spans half the view on one axis and, on the other, three tenths of the view or half of
 * itself, and a third of the clear width or outweighs its siblings; the held child stays so too while the anchor is on
 * a gap or on a sibling that does not qualify. So wheeling into a product, or dragging it part way off, never flips the
 * place out and back. On a desktop (`map.landed` given) a column, epic or item under the anchor is also the place once
 * the picture shows it: it covers SHOWN_SHARE of the stage's short side across and down with the view SHOWN_PAST its
 * holder's landing, or it holds the stage's centre with the view at or past its
 * landing's zoom (as a product is gone into by its size, logic.ts wheeledIn); and it holds at SHOWN_HOLD. So wheeling
 * or + into This week names This week from its landing's zoom on, not only once it spans half the stage.
 */
export function findPlace(map: PlaceMap, W: number, H: number, anchor: [number, number], clearW: number, was: readonly number[]): number[] {
  const out = [0]
  const [ax, ay] = anchor
  const seen = (c: number) => {
    const [x, y, w, h] = map.rect(c)
    const vw = Math.max(0, Math.min(x + w, W) - Math.max(x, 0)), vh = Math.max(0, Math.min(y + h, H) - Math.max(y, 0))
    return { c, at: ax >= x && ay >= y && ax <= x + w && ay <= y + h, mid: W / 2 >= x && H / 2 >= y && W / 2 <= x + w && H / 2 <= y + h, fits: x >= -1 && y >= -1 && x + w <= W + 1 && y + h <= H + 1, vw, vh, area: vw * vh, sw: vw / W, sh: vh / H, own: vw / W < vh / H ? vw / w : vh / h, limit: !map.children(c).length && w >= ceilingPx(W) * 0.98 }
  }
  type Seen = ReturnType<typeof seen>
  const short = Math.min(W, H), landed = map.landed
  // On a desktop, inside a product: the card the picture shows, by its size or by the zoom being at its landing's.
  const pictured = (v: Seen, cur: number, share: number) => !!landed && cur > 0 && ((Math.min(v.vw, v.vh) >= share * short && landed(cur) >= SHOWN_PAST) || (v.mid && landed(v.c) >= 0.98))
  let cur = 0
  for (;;) {
    const [px, py, pw, ph] = map.rect(cur)
    if (px >= -1 && py >= -1 && px + pw <= W + 1 && py + ph <= H + 1) break
    const held = was[out.length - 1] === cur && out.length < was.length ? was[out.length] : -1
    const kids = map.children(cur).map(c => ({ c, v: seen(c) }))
    const shown = kids.reduce((s, k) => s + k.v.area, 0)
    // It outweighs its siblings on screen: they are mostly off it.
    const alone = (v: Seen) => v.area >= 0.6 * shown
    const enters = (v: Seen) => pictured(v, cur, SHOWN_SHARE) || (v.limit && v.vw >= 0.5 * clearW) || ((v.vw >= 0.5 * clearW || alone(v)) && (v.fits ? Math.max(v.sw, v.sh) >= 0.5 : Math.max(v.sw, v.sh) >= 0.9 && Math.min(v.sw, v.sh) >= 0.45))
    const holds = (v: Seen) => pictured(v, cur, SHOWN_HOLD) || ((v.vw >= clearW / 3 || alone(v)) && Math.max(v.sw, v.sh) >= 0.5 && (Math.min(v.sw, v.sh) >= 0.3 || v.own >= 0.5))
    const under = kids.find(k => k.v.at)
    let next = under && (enters(under.v) || (held > 0 && holds(under.v))) ? under.c : undefined
    if (next == null && held > 0 && map.children(cur).includes(held) && holds(seen(held))) next = held
    if (next == null) break
    out.push(next); cur = next
  }
  return out
}

/**
 * The place after a drag took the view off the place it was in, found from `from` (the cards that still hold the view,
 * root first) on a stage W x H: going down from its deepest card, the one card inside it that covers `share` of the
 * stage, else the card inside it that holds the stage's centre and covers `least`, else the largest of those covering
 * `share`, and so on no deeper than `depth`
 * cards. So a long drag from Harbor's Later that leaves Ledgerly over 41% of a 390 phone's map, and no other product on
 * it, names Ledgerly, not "Portfolio · 3 products". A drag names a product or a column; an epic or an item (`kinds.card`)
 * only where its face covers CARD_NAMED of the stage (320: a flick off Harbor named "Stop the white flash…" with three
 * equal week cards on the map); and no deeper than `depth`, except one column further where it fills COLUMN_FILLS.
 * Among a product's columns (`kinds.column`), one shown whole beats one cut: the whole one nearest the stage's centre
 * that covers `least` (1440, from This week dragged 400 px left: This month whole at the centre, Later cut at its foot
 * and named). From `[0]` this is the place a rest is in, read off the stage alone (main.ts settle).
 */
export function pannedPlace(map: PlaceMap, W: number, H: number, from: readonly number[], depth: number, kinds: PannedKinds = {}, share = 0.25, least = 0.15): number[] {
  const cover = (c: number) => {
    const [x, y, w, h] = map.rect(c)
    return (Math.max(0, Math.min(x + w, W) - Math.max(x, 0)) * Math.max(0, Math.min(y + h, H) - Math.max(y, 0))) / (W * H)
  }
  const mid = (c: number) => { const [x, y, w, h] = map.rect(c); return W / 2 >= x && H / 2 >= y && W / 2 <= x + w && H / 2 <= y + h }
  const named = (c: number) => !kinds.card?.(c) || cover(c) >= CARD_NAMED
  const fits = (c: number) => { const [x, y, w, h] = map.rect(c); return x >= -1 && y >= -1 && x + w <= W + 1 && y + h <= H + 1 }
  const off = (c: number) => { const [x, y, w, h] = map.rect(c); return Math.hypot(x + w / 2 - W / 2, y + h / 2 - H / 2) }
  // The cards that still hold the view are kept only while an epic or an item among them shows its face over half the stage.
  const out = [...from]
  while (out.length > 1 && !named(out.at(-1)!)) out.pop()
  while (out.length < depth) {
    const kids = map.children(out.at(-1)!).filter(named).map(c => ({ c, k: cover(c) }))
    const whole = kids.filter(k => !!kinds.column?.(k.c) && k.k >= least && fits(k.c)).sort((a, b) => off(a.c) - off(b.c))
    const big = kids.filter(k => k.k >= share)
    const next = whole.length ? whole[0].c : big.length === 1 ? big[0].c : kids.find(k => k.k >= least && mid(k.c))?.c ?? big.sort((a, b) => b.k - a.k)[0]?.c
    if (next == null) break
    out.push(next)
  }
  // One level further only for a column that fills the stage (1440, Trailhead named while only its This week showed).
  if (out.length >= depth) {
    const col = map.children(out.at(-1)!).find(c => !!kinds.column?.(c) && cover(c) > COLUMN_FILLS)
    if (col != null) out.push(col)
  }
  return out
}

/**
 * Whether a selection stays where a move came to rest (main.ts settle), a click or an arrow leaves the view, or a link
 * opens (fromAddress), as chains root first: the place holds it, or it is the place or a card holding the place. At the
 * portfolio any selection stays. So every address names a selection the place shows: a card selected in This week and
 * dragged off to Later goes (1440: Rename edited the week's item while the crumb said Later), an item zoomed out from to
 * its column stays, and a card beside the place in its column is outside it (1440: at the Sync epic's landing a click
 * on "Stop the white flash…" wrote ?in=i:harbor:e-sync&at=i:harbor:dark-flash, which reopened with the card off the frame).
 */
export function selectionStays(place: readonly number[], selected: readonly number[]): boolean {
  // The portfolio draws its products closed: a card inside one is no selection there (390: a pinch out to the portfolio
  // kept Payments' This week selected, which ?in=all&at=… reopens as Payments).
  if (place.length <= 1) return selected.length <= 2
  return selected.includes(place.at(-1)!) || place.includes(selected.at(-1)!)
}

/**
 * The place a click leaves the view in, as chains root first: the place, while the selection stays there
 * (selectionStays); from an open item, another item, which is then the place, as an arrow onto it makes it; else the
 * deepest card holding both, so the address the click writes is one a link reopens (1440: in This week a click on This
 * month wrote ?in=h:harbor:week&at=h:harbor:month, which reloaded with nothing selected; now
 * ?in=p:harbor&at=h:harbor:month; at the Sync epic a click on "Stop the white flash…": ?in=h:harbor:week&at=i:harbor:dark-flash).
 */
export function clickedPlace(place: readonly number[], selected: readonly number[], leaf: (i: number) => boolean): number[] {
  if (selectionStays(place, selected)) return [...place]
  if (leaf(place.at(-1)!) && leaf(selected.at(-1)!)) return [...selected]
  let k = 0
  while (k < place.length && k < selected.length && place[k] === selected[k]) k++
  // Never the portfolio for a card inside a product: the product holding it, where the card is drawn.
  return k <= 1 && selected.length > 2 ? selected.slice(0, 2) : place.slice(0, k)
}

/**
 * The place an arrow key leaves the view in, as chains root first: the place, while the card stepped to stays there
 * (selectionStays); from an open item, the item stepped to (390: from the queue's open face a step to "Retry sends with
 * backoff" kept the crumbs, the grip and the address on the queue); else the column holding that card (its product, or
 * the deepest card holding both, where no column does), so the crumbs, the dimming and the address follow the selection
 * (1440: arrows from This week into This month kept the crumbs on This week; from the Sync epic down onto "Stop the white
 * flash…" kept them on the epic, its card off the frame).
 */
export function arrowedPlace(place: readonly number[], selected: readonly number[], column: (i: number) => boolean, leaf: (i: number) => boolean): number[] {
  if (selectionStays(place, selected)) return [...place]
  if (leaf(place.at(-1)!) && leaf(selected.at(-1)!)) return [...selected]
  const k = selected.slice(0, -1).findLastIndex(column)
  return k >= 0 ? selected.slice(0, k + 1) : clickedPlace(place, selected, leaf)
}

/** What pannedPlace needs to know of a card's kind: an epic or an item (`card`), a product's column (`column`). */
export interface PannedKinds { card?(i: number): boolean; column?(i: number): boolean }
/** The least share of the stage an epic's or an item's face covers for a drag to name it the place. */
export const CARD_NAMED = 0.5
/** The share of the stage over which a column is named the place after a drag, one level under the place before it. */
export const COLUMN_FILLS = 0.8

/**
 * The map stage as a landing sees it: its size in CSS px and the parts of it nothing floats over (the minimap, the
 * map buttons), each a band across the stage above and below the overlays or a band down it beside them.
 */
export interface Stage { w: number; h: number; clear: Rect[] }

/**
 * The clear parts of a stage w x h with `overlays` (screen rects) floating over it, `pad` px off each overlay: a
 * band across (under the overlays in the top half, over those in the bottom half) and a band down (right of those in
 * the left half, left of those in the right half). With no overlay on the stage, the whole stage.
 * An overlay that runs the stage's whole height (a column docked at its side) bounds only the room beside it, and one
 * that runs its whole width (a bar across it) only the room under or over it: neither band can pass it, so the room
 * inside them all is then a third area (history's bar and column: the map left of the column and under the bar, where
 * the column counted as a bottom overlay and the bar as a left one left no room at all).
 */
export function clearAreas(w: number, h: number, overlays: Rect[], pad = 8): Rect[] {
  let top = 0, bottom = h, left = 0, right = w, any = false, across = true, down = true
  for (const [x, y, ow, oh] of overlays) {
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(w, x + ow), y1 = Math.min(h, y + oh)
    if (x1 <= x0 || y1 <= y0) continue
    any = true
    if (y0 <= 0 && y1 >= h) across = false
    else if ((y0 + y1) / 2 < h / 2) top = Math.max(top, y1 + pad)
    else bottom = Math.min(bottom, y0 - pad)
    if (x0 <= 0 && x1 >= w) down = false
    else if ((x0 + x1) / 2 < w / 2) left = Math.max(left, x1 + pad)
    else right = Math.min(right, x0 - pad)
  }
  if (!any) return [[0, 0, w, h]]
  const tall = Math.max(0, bottom - top), wide = Math.max(0, right - left)
  return [[0, top, w, across ? tall : 0], [left, 0, down ? wide : 0, h], ...(across && down ? [] : [[left, top, wide, tall] as Rect])]
}

const areas = (s: Stage): Rect[] => (s.clear.length ? s.clear : [[0, 0, s.w, s.h]])

/** The zoom at which a w x h card fills `fill` of the stage's clear area it is largest in. */
export function fitZoom(w: number, h: number, stage: Stage, fill: number): number {
  let best = 0
  for (const [, , aw, ah] of areas(stage)) best = Math.max(best, Math.min((aw * fill) / w, (ah * fill) / h))
  return best
}

/**
 * The room a leaf's landing on a portrait stage leaves over it: a link chip (22 px) 12 px in and 8 px clear of the card's
 * selection ring as painted, 9 px past the card, docked to the card its line leaves (render.ts dockChips; at 34 px it
 * fitted only as a "+1 link", at 44 only 1 px off the ring).
 */
export const CHIP_ROOM = 12 + 22 + 8 + 9

/**
 * Where going into a card lands, as the view's centre and zoom: the card fits `fill` of the stage's clear area it is
 * largest in, zoomed in further when that is short of `minZ` (where the card is open enough to read), and never past
 * `maxZ`. Inside its area the card sits as near the stage's centre as the area allows, so a column beside the
 * minimap is not pushed off to one side. A card larger than its area at that zoom is anchored at its top left (its
 * header, its first cards) with a small margin, in the clear area that shows the most of it. Of the areas that show
 * the card about as large (within a tenth of the largest), the one that puts it nearest the stage's centre wins.
 */
export function diveView(card: Rect, stage: Stage, fill: number, minZ = 0, maxZ = Infinity, top = 0): [number, number, number] {
  const [x, y, w, h] = card
  const near = (c: number, lo: number, hi: number) => Math.min(Math.max(c, lo), hi)
  const options = areas(stage).map(([ax, ay, aw, ah]) => {
    const z = Math.min(maxZ, Math.max(Math.min((aw * fill) / w, (ah * fill) / h), minZ)) || 1
    const seen = Math.min(1, aw / (w * z)) * Math.min(1, ah / (h * z))
    const cw = w * z, ch = h * z, m = Math.min(24, aw * 0.04)
    // Where the card's centre goes on the stage. On a portrait stage (a phone) a card sits at the top too: what follows
    // it fills the rest, not the wordless bands of the cards holding it; at least `top` px under the area's top.
    const sx = cw <= aw ? near(stage.w / 2, ax + cw / 2, ax + aw - cw / 2) : ax + m + cw / 2
    const sy = ch <= ah && stage.h <= stage.w * 1.25 ? near(stage.h / 2, ay + ch / 2, ay + ah - ch / 2) : ay + Math.max(m, stage.h > stage.w * 1.25 ? top : 0) + ch / 2
    return { z, seen, sx, sy, off: Math.hypot(sx - stage.w / 2, sy - stage.h / 2) }
  })
  const best = options.reduce((b, o) => (o.seen > b.seen + 1e-9 || (o.seen > b.seen - 1e-9 && o.z > b.z) ? o : b))
  const { z, sx, sy } = options.filter(o => o.seen > best.seen - 1e-9 && o.z >= best.z * 0.9).reduce((b, o) => (o.off < b.off - 1e-9 ? o : b), best)
  // The camera's centre is the stage's: the world point that lands there.
  return [x + w / 2 + (stage.w / 2 - sx) / z, y + h / 2 + (stage.h / 2 - sy) / z, z]
}

/**
 * The portfolio's view (`card` is the whole portfolio): whole in the clear area; or, where its grid is laid out to be
 * read by width (layout.ts portfolioGrid: a dozen products two across on a phone), across its width, top first, in the
 * clear areas as wide as that, to be read by panning down.
 */
export function portfolioZoom(card: Rect, stage: Stage, byWidth: boolean, fill = 0.92): [number, number, number] {
  if (!byWidth) return diveView(card, stage, fill)
  // A height of 0 fits the width alone.
  const z = fitZoom(card[2], 0, stage, fill)
  return diveView(card, { ...stage, clear: stage.clear.filter(a => a[2] * fill >= card[2] * z - 1e-6) }, fill, z, z)
}

/**
 * A landing `view` of `card` moved left so the card's left edge sits at the margin diveView keeps (min(24, 4% of the
 * width)) inside the clear area the card stands in, where it stood further right: for a first column, whose right
 * holds the `next` card (world units). Of the areas holding the card's height, the one reaching furthest left. Where
 * the next card is then cut by the area's right edge, the view zooms out about the card's left edge until it is whole,
 * by at most `most` (0.8: the column stays near the size it is read at) and never under `minZ`. Never moved right; a
 * card in no clear area stays where it is.
 */
export function leftAligned(view: [number, number, number], card: Rect, stage: Stage, next: Rect, minZ = 0, most = 0.8): [number, number, number] {
  const [cx, cy, z] = view
  const sx = (card[0] - cx) * z + stage.w / 2, sy = (card[1] - cy) * z + stage.h / 2, sh = card[3] * z
  const holding = areas(stage).filter(([ax, ay, aw, ah]) => sy >= ay - 0.5 && sy + sh <= ay + ah + 0.5 && sx >= ax - 0.5 && sx <= ax + aw)
  if (!holding.length) return view
  const [ax, , aw] = holding.reduce((b, a) => (a[0] < b[0] ? a : b))
  const m = Math.min(24, aw * 0.04), to = Math.min(sx, ax + m)
  // The zoom at which the next card's right edge meets the area's right margin, the card's left edge at `to`.
  const fit = (ax + aw - m - to) / (next[0] + next[2] - card[0])
  const z2 = fit < z && fit >= z * most && fit >= minZ ? fit : z
  // The card's left edge at `to` and its vertical middle where it was, at zoom z2.
  const mid = card[1] + card[3] / 2, smid = (mid - cy) * z + stage.h / 2
  return [card[0] + (stage.w / 2 - to) / z2, mid + (stage.h / 2 - smid) / z2, z2]
}

/** How wide a short column's cards are drawn at most where shortColumnZoom caps its landing: their names about 22 px. */
export const CAPPED_CARD_PX = 230

/**
 * The zoom a column read by width lands at, from `z` (its fit across the clear width): where its first two cards
 * (`cards`, in reading order, world units) do not then show whole in `room` px of height under the column's top (a 200%
 * map, 374 px high: its head took 130 px and one card with a 37 px name showed), the zoom at which they do, and no more
 * than the one at which its cards are CAPPED_CARD_PX wide; else `z`. A column of fewer than two cards keeps `z`.
 */
export function shortColumnZoom(z: number, column: Rect, cards: readonly Rect[], room: number): number {
  if (cards.length < 2) return z
  const foot = cards[1][1] + cards[1][3] - column[1]
  if (foot * z <= room) return z
  return Math.min(z, room / foot, CAPPED_CARD_PX / cards[0][2])
}

/** The most of the header band of the card holding a landed card that may show above it, in CSS px. */
export const BAND_SHOWN_PX = 48

/**
 * A landing `view` of `card`, moved so no more than BAND_SHOWN_PX of `band` (the header band of the card holding it,
 * world units) shows above it: a wordless slab of the parent's colour over an epic or item is pushed up off the stage.
 * The card, below the band, stays at least that far from the stage's top. The zoom is kept.
 */
export function underBand(view: [number, number, number], card: Rect, band: Rect, stage: Stage): [number, number, number] {
  const [cx, cy, z] = view
  const sy = (wy: number) => (wy - cy) * z + stage.h / 2
  const top = sy(card[1]), shown = Math.min(sy(band[1] + band[3]), top) - Math.max(0, sy(band[1]))
  const d = shown - BAND_SHOWN_PX
  return d > 0 ? [cx, cy + d / z, z] : view
}

/**
 * How wide (CSS px) going into an item lands it: wide enough for its open face, and never wider than the stage's
 * clear width less a 12 px margin each side, so the open face and its ring are whole on a phone or at 200%.
 */
export function leafWidth(stage: Stage): number {
  const clearW = Math.max(...areas(stage).map(a => a[2]))
  return Math.max(0, Math.min(LEAF_OPEN_PX, clearW - 24))
}

/**
 * The zoom at which a card `w` wide spans the stage's widest clear area less `margin` px each side: the most a
 * landing may zoom a card that is read across its width, so it is never wider than what it lands in.
 */
export function spanZoom(w: number, stage: Stage, margin = 6): number {
  return Math.max(0, ...areas(stage).map(a => a[2] - 2 * margin)) / w
}

/** A closed card's name: the size in CSS px it fits its card whole at, and whether it is long at a size (cut there with "…"). */
export interface ClosedName { px: number; long: (px: number) => boolean }

/**
 * The size closed cards' names share: the least any of them fits whole at, save those that are long at the size the rest
 * share. A long name is cut there, so it never pulls its siblings', nor the product's, size down, and neither do two long
 * ones of one size (390 Atlas Payments drew every name and foot at 11.3 px, under its floor, for "Tidy refund flow
 * dashboards" and "Speed up invoice export dashboards", each long only at the size the other kept it from). Infinity for none.
 */
export function sharedName(names: ClosedName[]): number {
  const left = [...names].sort((a, b) => a.px - b.px)
  for (;;) {
    if (!left.length) return Infinity
    const least = left[0].px, more = left.findIndex(n => n.px > least + 0.01)
    if (more < 0 || !left.slice(0, more).every(n => n.long(left[more].px))) return least
    left.splice(0, more)
  }
}

/**
 * Whether a map `w` x `h` CSS px draws its links as a narrow one does: a phone's, or a 200% window's, as wide as the window
 * since Details became a pane of its own there and only some 350 px tall. A link leaving such a map is named beside the card
 * it leaves, never by a line led round the map's edge (at 200% one ran through two cards' "1 quote", another stopped on
 * nothing). A taller map of that width (a half-screen window) has the gutters to lead one.
 */
export const narrowLinks = (w: number, h: number) => w < 600 || (w < 1000 && h < 600)
