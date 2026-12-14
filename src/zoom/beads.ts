// An epic's trajectory as beads (render.ts drawSpreads): a path of straight runs and rounded turns, and points spaced
// evenly along it. A dependency is a line with an arrow; the same work going on is a row of beads (Astra 6.3 review 4,
// proposal B).

type Pt = [number, number]

/** A path from `start`: straight runs (to) and quadratic turns (curve), flattened to points as it is built. */
export class Polyline {
  readonly pts: Pt[]
  constructor(start: Pt) { this.pts = [start] }

  to(p: Pt): this { this.pts.push(p); return this }

  /** A quadratic turn through control `c` to `p`, as Graphics.quadraticCurveTo draws it, in eight steps. */
  curve(c: Pt, p: Pt): this {
    const [ax, ay] = this.pts.at(-1)!
    for (let q = 1; q <= 8; q++) {
      const f = q / 8, m = 1 - f
      this.pts.push([m * m * ax + 2 * m * f * c[0] + f * f * p[0], m * m * ay + 2 * m * f * c[1] + f * f * p[1]])
    }
    return this
  }

  /** Its length along every run. */
  length(): number {
    let s = 0
    for (let k = 1; k < this.pts.length; k++) s += Math.hypot(this.pts[k][0] - this.pts[k - 1][0], this.pts[k][1] - this.pts[k - 1][1])
    return s
  }

  /**
   * Points along it about `spacing` apart, the spacing stretched so they fall evenly between its ends, the ends left out
   * (each end has a ring of its own). None where it is shorter than two spacings.
   */
  beads(spacing: number): Pt[] {
    const total = this.length(), n = Math.floor(total / spacing)
    if (!(spacing > 0) || n < 2) return []
    const step = total / n, out: Pt[] = []
    let want = step, walked = 0
    for (let k = 1; k < this.pts.length && out.length < n - 1; k++) {
      const [ax, ay] = this.pts[k - 1], [bx, by] = this.pts[k], len = Math.hypot(bx - ax, by - ay)
      while (len > 0 && walked + len >= want - 1e-9 && out.length < n - 1) {
        const f = (want - walked) / len
        out.push([ax + (bx - ax) * f, ay + (by - ay) * f])
        want += step
      }
      walked += len
    }
    return out
  }
}
