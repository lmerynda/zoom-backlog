import type { LayoutJob, LocalLayout } from './layout.ts'

/**
 * Each container's layout, by the job that made it with its children named by their place in the job (a node's index
 * changes with every new tree; its place among its siblings does not): a live change, or a replay's step, lays out
 * again only the containers it changed, not the whole portfolio.
 */
const done = new Map<string, LocalLayout>()
const DONE_MAX = 20000

/** A job with its children and edges by their place among its children, as a key. */
function keyOf(job: LayoutJob): string {
  const at = new Map(job.children.map((c, k) => [c, k]))
  return JSON.stringify({ ...job, id: 0, children: job.children.length, edges: job.edges.map(e => [at.get(e.s), at.get(e.t), e.count]) })
}

/** A layout with its children named by place (`to` false: by place, from `job`'s nodes; true: back to them). */
function relabel(L: LocalLayout, job: LayoutJob, to: boolean): LocalLayout {
  const at = new Map(job.children.map((c, k) => [c, k]))
  const map = (c: number) => (to ? job.children[c] : at.get(c)!)
  return { ...L, id: to ? job.id : 0, children: L.children.map(map), routes: L.routes.map(r => ({ ...r, s: map(r.s), t: map(r.t) })) }
}

/** Runs ELK over the containers not laid out before, spread across a few workers so the UI thread only draws. */
export async function runLayout(jobs: LayoutJob[]): Promise<Map<number, LocalLayout>> {
  const out = new Map<number, LocalLayout>()
  const keys = new Map<LayoutJob, string>()
  const todo = jobs.filter(j => {
    const key = keyOf(j), hit = done.get(key)
    keys.set(j, key)
    if (hit) out.set(j.id, relabel(hit, j, true))
    return !hit
  })
  if (!todo.length) return out
  const workers = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1, Math.ceil(todo.length / 200)))
  const chunks: LayoutJob[][] = Array.from({ length: workers }, () => [])
  // Biggest jobs first, each to the lightest chunk, so workers finish together.
  const load = new Array(workers).fill(0)
  for (const j of [...todo].sort((a, b) => b.children.length - a.children.length)) {
    const k = load.indexOf(Math.min(...load))
    chunks[k].push(j)
    load[k] += j.children.length + j.edges.length
  }
  const results = await Promise.all(chunks.map(chunk => new Promise<LocalLayout[]>((resolve, reject) => {
    const w = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ev => { resolve(ev.data); w.terminate() }
    w.onerror = ev => { reject(new Error(ev.message)); w.terminate() }
    w.postMessage(chunk)
  })))
  if (done.size > DONE_MAX) done.clear()
  const byId = new Map(todo.map(j => [j.id, j]))
  for (const r of results) for (const L of r) {
    out.set(L.id, L)
    const job = byId.get(L.id)
    if (job) done.set(keys.get(job)!, relabel(L, job, false))
  }
  return out
}
