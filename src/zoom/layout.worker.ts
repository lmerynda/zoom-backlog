// Adapted from zoom-in-architecture's spike/src/layout.worker.ts (MIT): ELK rectpacking per container
// in a worker, then gutter routes for the level's edges. Dropped: aspect tries, lanes, coupling.
// Added: fixed cells (a product's horizons in one row).
import ElkModule, { type ELK as ElkInstance, type ElkNode } from 'elkjs/lib/elk.bundled.js'
import { CARD_H, CARD_W, GUTTER, type LayoutJob, type LocalLayout } from './layout.ts'
import { ChannelGrid } from './route.ts'

const elk = new (ElkModule as unknown as new () => ElkInstance)()

/** Up to this many arrows in a level, arrows that share no end keep out of each other's gutters. */
const FEW_EDGES = 8

const OPTIONS = {
  'elk.algorithm': 'rectpacking',
  'elk.padding': `[top=${GUTTER},left=${GUTTER},bottom=${GUTTER},right=${GUTTER}]`,
  'elk.spacing.nodeNode': String(GUTTER),
}

/** All of a chunk's packed containers go to ELK in one call: elkjs has a fixed cost per call. */
async function layoutAll(jobs: LayoutJob[]): Promise<LocalLayout[]> {
  const packed = jobs.filter(j => !j.cells)
  const root: ElkNode = {
    id: 'root',
    layoutOptions: { 'elk.algorithm': 'box' },
    children: packed.map(job => ({
      id: `c${job.id}`,
      layoutOptions: { ...OPTIONS, 'elk.aspectRatio': String(job.aspect) },
      children: job.children.map(c => ({ id: String(c), width: CARD_W, height: CARD_H })),
    })),
  }
  const g = packed.length ? await elk.layout(root) : { children: [] }
  const elkOf = new Map<number, ElkNode>()
  packed.forEach((job, n) => elkOf.set(job.id, g.children![n]))
  return jobs.map(job => {
    let pos: number[], w: number, h: number
    if (job.cells) {
      // Each column is as wide as its widest card, each row as tall as its tallest.
      const cols: number[] = [], rows: number[] = []
      job.cells.forEach(([c, r], k) => { cols[c] = Math.max(cols[c] ?? 0, job.sizes[k][0]); rows[r] = Math.max(rows[r] ?? 0, job.sizes[k][1]) })
      const at = (span: number[], n: number) => { let v = GUTTER; for (let q = 0; q < n; q++) v += (span[q] ?? 0) + GUTTER; return v }
      pos = job.cells.flatMap(([c, r]) => [at(cols, c), at(rows, r)])
      w = at(cols, cols.length); h = at(rows, rows.length)
    } else {
      const c = elkOf.get(job.id)!
      const at = new Map(c.children!.map(k => [k.id, k]))
      pos = []
      for (const ch of job.children) {
        const k = at.get(String(ch))!
        pos.push(k.x!, k.y!)
      }
      w = c.width!; h = c.height!
    }
    const index = new Map(job.children.map((ch, k) => [ch, k]))
    const rect = (ch: number) => { const k = index.get(ch)!; return { x: pos[k * 2], y: pos[k * 2 + 1], w: job.sizes[k][0], h: job.sizes[k][1], header: job.headed[k] } }
    const grid = new ChannelGrid(job.children.map(rect), GUTTER / 2)
    // Heavy edges first, so lighter ones join their trunks. A level of few arrows keeps them apart instead.
    const used = new Set<number>()
    const few = job.edges.length <= FEW_EDGES
    const at = new Map<number, Set<number>>()
    const of = (n: number) => at.get(n) ?? at.set(n, new Set()).get(n)!
    const routes = [...job.edges].sort((a, b) => b.count - a.count).flatMap(e => {
      const mine = few ? new Set([...of(e.s), ...of(e.t)]) : used
      const took = new Set<number>()
      const r = grid.route(rect(e.s), rect(e.t), mine, few ? used : undefined, took)
      if (few) for (const k of took) { of(e.s).add(k); of(e.t).add(k); used.add(k) }
      return r ? [{ s: e.s, t: e.t, ...r }] : []
    })
    if (few) separate(routes)
    return { id: job.id, w, h, children: job.children, pos, size: job.sizes.flat(), routes }
  })
}

/** Space between arrows side by side in a gutter, in local units (a gutter is 56). */
const LANE = 7

/** Arrows that run along the same gutter line are drawn side by side, a lane apart, so each can be followed. */
function separate(routes: { s: number; t: number; pts: number[] }[]) {
  const placed: { v: boolean; at: number; a: number; b: number }[] = []
  const stretch = (p: number[], k: number) => {
    const x0 = p[k * 2], y0 = p[k * 2 + 1], x1 = p[k * 2 + 2], y1 = p[k * 2 + 3]
    const v = Math.abs(x0 - x1) < 0.5
    if (!v && Math.abs(y0 - y1) >= 0.5) return null
    return { v, at: v ? x0 : y0, a: Math.min(v ? y0 : x0, v ? y1 : x1), b: Math.max(v ? y0 : x0, v ? y1 : x1) }
  }
  const on = (q: { v: boolean; at: number; a: number; b: number }) => placed.some(o => o.v === q.v && Math.abs(o.at - q.at) < 0.5 && o.a < q.b - 0.5 && q.a < o.b - 0.5)
  for (const r of routes) {
    const p = r.pts, n = p.length / 2
    for (let pass = 0; pass < 4; pass++) {
      let moved = false
      for (let k = 0; k + 1 < n; k++) {
        const q = stretch(p, k)
        if (!q || !on(q)) continue
        let lane = 1
        while (Math.abs(lane) <= 3 && on({ ...q, at: q.at + lane * LANE })) lane = lane > 0 ? -lane : 1 - lane
        if (Math.abs(lane) > 3) continue
        if (q.v) { p[k * 2] += lane * LANE; p[k * 2 + 2] += lane * LANE } else { p[k * 2 + 1] += lane * LANE; p[k * 2 + 3] += lane * LANE }
        moved = true
      }
      if (!moved) break
    }
    for (let k = 0; k + 1 < n; k++) { const q = stretch(p, k); if (q) placed.push(q) }
  }
}

self.onmessage = async (ev: MessageEvent<LayoutJob[]>) => {
  ;(self as unknown as Worker).postMessage(await layoutAll(ev.data))
}
