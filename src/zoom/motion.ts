// The motion vocabulary (Astra 6.3 proposal K): how a go-to moves the camera, so the movement explains the model.
// Where the view lands is the camera's landing rules' business (docs/design.md); this decides only the way there.
//   enter / out  260-360 ms, a zoom about the one point that stays put on screen: the card gone into grows from where it
//                is, its name an anchor that never sweeps across the map.
//   across       a horizontal move at about the same zoom (another horizon of the same product), 300-420 ms, straight.
//   travel       to somewhere far (another product): up far enough to show both ends, then down into the destination,
//                about a second.
//   glide        anything else: the van Wijk-Nuij path the camera always used.

/** A view as its centre x, y and its width, in world units. */
export type ViewW = [number, number, number]
export type MoveKind = 'enter' | 'out' | 'across' | 'travel' | 'glide'
export interface Path { S: number; at: (s: number) => ViewW }

/** Durations, in ms. */
export const ENTER_MS: [number, number] = [260, 360], ACROSS_MS: [number, number] = [300, 420], TRAVEL_MS: [number, number] = [900, 1150]

/**
 * The kind of move from view `a` to view `b` (centre and width, world units) on a stage `aspect` (height / width) tall:
 * enter where `b` is deeper and its centre is in sight now; out where `a` is deeper and its centre is in sight from `b`;
 * across at about the same width (within 1.6 times) less than three widths away; travel where the two are further apart
 * than twice the wider of them; else glide.
 */
export function moveKind(a: ViewW, b: ViewW, aspect: number): MoveKind {
  const ratio = b[2] / a[2], dist = Math.hypot(b[0] - a[0], b[1] - a[1])
  const inside = (v: ViewW, p: ViewW) => Math.abs(p[0] - v[0]) <= v[2] / 2 && Math.abs(p[1] - v[1]) <= (v[2] * aspect) / 2
  if (ratio < 1 / 1.05 && inside(a, b)) return 'enter'
  if (ratio > 1.05 && inside(b, a)) return 'out'
  if (ratio < 1.6 && ratio > 1 / 1.6 && dist < 3 * Math.max(a[2], b[2])) return 'across'
  if (dist > 2 * Math.max(a[2], b[2])) return 'travel'
  return 'glide'
}

/**
 * A zoom about the point that is at the same place on screen in both views (from `a` to `b`): the width eases
 * geometrically, the centre keeps that point fixed. Where the widths are equal, a straight pan.
 */
export function anchoredPath(a: ViewW, b: ViewW): Path {
  const l = Math.log(b[2] / a[2])
  if (Math.abs(l) < 1e-6) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) / a[2]
    return { S: Math.max(d, 1e-6), at: s => { const t = d ? s / d : 1; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2]] } }
  }
  // The fixed point p: (p - a.c) / a.w = (p - b.c) / b.w.
  const k = a[2] / (a[2] - b[2]), px = a[0] + (b[0] - a[0]) * k, py = a[1] + (b[1] - a[1]) * k
  const S = Math.abs(l)
  return { S, at: s => { const w = a[2] * Math.exp((l * s) / S), f = w / a[2]; return [px + (a[0] - px) * f, py + (a[1] - py) * f, w] } }
}

/**
 * Travel from `a` to `b`: up, about a fixed point, to a view `top` that holds both (their bounding box with a margin, on a
 * stage `aspect` tall), then down into `b` about another; the two legs in proportion to how far each zooms, a short
 * level stretch between them where the geography is seen whole.
 */
export function travelPath(a: ViewW, b: ViewW, aspect: number): Path {
  const x0 = Math.min(a[0] - a[2] / 2, b[0] - b[2] / 2), x1 = Math.max(a[0] + a[2] / 2, b[0] + b[2] / 2)
  const y0 = Math.min(a[1] - (a[2] * aspect) / 2, b[1] - (b[2] * aspect) / 2), y1 = Math.max(a[1] + (a[2] * aspect) / 2, b[1] + (b[2] * aspect) / 2)
  const top: ViewW = [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, (y1 - y0) / aspect) * 1.12]
  const up = anchoredPath(a, top), down = anchoredPath(top, b), hold = 0.18 * (up.S + down.S)
  const S = up.S + hold + down.S
  return { S, at: s => (s <= up.S ? up.at(s) : s <= up.S + hold ? top : down.at(s - up.S - hold)) }
}

/** The path and duration (ms) for a move of kind `kind`, or null for the camera's own glide. */
export function movePath(kind: MoveKind, a: ViewW, b: ViewW, aspect: number): { path: Path; ms: number } | null {
  const span = ([lo, hi]: [number, number], t: number) => Math.round(lo + (hi - lo) * Math.min(1, Math.max(0, t)))
  switch (kind) {
    // One level in or out (up to about 12 times) in 260-360 ms; a long dive (the portfolio to an item) a little longer.
    case 'enter': case 'out': { const p = anchoredPath(a, b); return { path: p, ms: p.S <= 2.5 ? span(ENTER_MS, p.S / 2.5) : Math.min(620, Math.round(ENTER_MS[1] + (p.S - 2.5) * 80)) } }
    case 'across': { const p = anchoredPath(a, b); return { path: p, ms: span(ACROSS_MS, Math.hypot(b[0] - a[0], b[1] - a[1]) / (2 * Math.max(a[2], b[2]))) } }
    case 'travel': { const p = travelPath(a, b, aspect); return { path: p, ms: span(TRAVEL_MS, p.S / 8) } }
    case 'glide': return null
  }
}
