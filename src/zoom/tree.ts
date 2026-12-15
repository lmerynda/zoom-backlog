// The Tree and aggregateEdges core of zoom-in-architecture's spike/src/model.ts (MIT), reduced to what a
// backlog needs: a node hierarchy with a virtual root, and edges rolled up to the deepest nodes shown.

export interface TreeNode {
  id: string
  parent: string | null
  kind: string
  /** Header band of the node's card as a share of its height; only containers use it. */
  header: number
  /** Where a container's layout puts this child, in grid cells, instead of letting ELK pack it. */
  cell?: [number, number]
  /** The card's size in its container's local units when it has a cell (a product's full-height horizon columns); the base card's otherwise. */
  size?: [number, number]
  /** An epic read by width (layout.ts epicCard): its items in this many lanes of row cards. */
  lanes?: number
  /** With lanes: the units under its items its body keeps for its items in other horizons (layout.ts epicCard). */
  rest?: number
  /** A product's slot on the portfolio (core/portfolio.ts): the cell the portfolio's grid puts it in (layout.ts layoutJobs). */
  slot?: number
  /** A product's timeline: its Now group stacked as a block left of its axis, or in one row (layout.ts placeCells). */
  timeline?: 'block' | 'row'
}

/** Node 0 is a virtual root holding the top-level nodes, so the whole landscape is one more container. */
export class Tree {
  readonly nodes: TreeNode[]
  readonly parent: Int32Array
  readonly depth: Int32Array
  readonly children: number[][]
  readonly byId = new Map<string, number>()
  /** Links as node index pairs (from, to). */
  readonly rels: Int32Array
  readonly maxDepth: number

  constructor(nodes: TreeNode[], links: [string, string][]) {
    this.nodes = [{ id: '', parent: null, kind: 'root', header: 0 }, ...nodes]
    const n = this.nodes.length
    this.parent = new Int32Array(n).fill(-1)
    this.depth = new Int32Array(n)
    this.children = Array.from({ length: n }, () => [])
    this.nodes.forEach((e, i) => this.byId.set(e.id, i))
    for (let i = 1; i < n; i++) {
      const p = this.nodes[i].parent
      const pi = p == null ? 0 : this.byId.get(p)
      if (pi == null) throw new Error(`unknown parent ${p} of ${this.nodes[i].id}`)
      this.parent[i] = pi
      this.children[pi].push(i)
    }
    let maxDepth = 0
    for (const i of this.dfs()) if (i) { this.depth[i] = this.depth[this.parent[i]] + 1; maxDepth = Math.max(maxDepth, this.depth[i]) }
    this.maxDepth = maxDepth
    const pairs: number[] = []
    for (const [a, b] of links) {
      const s = this.byId.get(a), t = this.byId.get(b)
      if (s == null || t == null || s === t || this.isAncestor(s, t) || this.isAncestor(t, s)) continue
      pairs.push(s, t)
    }
    this.rels = Int32Array.from(pairs)
  }

  get size() { return this.nodes.length }

  /** Pre-order: every parent comes before its children. */
  dfs(): number[] {
    const out: number[] = []
    const stack = [0]
    while (stack.length) {
      const i = stack.pop()!
      out.push(i)
      const c = this.children[i]
      for (let k = c.length - 1; k >= 0; k--) stack.push(c[k])
    }
    return out
  }

  isAncestor(a: number, b: number): boolean {
    for (let p = this.parent[b]; p >= 0; p = this.parent[p]) if (p === a) return true
    return false
  }

  /** Ancestor of `i` (or `i` itself) that sits directly under `container`. */
  childUnder(container: number, i: number): number {
    let c = i
    while (c >= 0 && this.parent[c] !== container) c = this.parent[c]
    return c
  }

  lca(a: number, b: number): number {
    let da = this.depth[a], db = this.depth[b]
    while (da > db) { a = this.parent[a]; da-- }
    while (db > da) { b = this.parent[b]; db-- }
    while (a !== b) { a = this.parent[a]; b = this.parent[b] }
    return a
  }

  /** For each container, its links rolled up to edges between its direct children. */
  siblingEdges(): Map<number, SiblingEdge[]> {
    const acc = new Map<number, Map<string, SiblingEdge>>()
    for (let k = 0; k < this.rels.length; k += 2) {
      const s = this.rels[k], t = this.rels[k + 1]
      const c = this.lca(s, t)
      const cs = this.childUnder(c, s), ct = this.childUnder(c, t)
      const key = `${cs}>${ct}`
      let m = acc.get(c)
      if (!m) acc.set(c, (m = new Map()))
      const e = m.get(key)
      if (e) e.count++
      else m.set(key, { s: cs, t: ct, count: 1 })
    }
    const out = new Map<number, SiblingEdge[]>()
    for (const [c, m] of acc) out.set(c, [...m.values()])
    return out
  }
}

/** A sibling-level edge: links between descendants of two children of one container, rolled up. */
export interface SiblingEdge { s: number; t: number; count: number }

export interface ShownEdge {
  s: number
  t: number
  count: number
  /** Links also run t to s, so the edge gets arrowheads at both ends. */
  both: boolean
}

/**
 * Rolls every link up to the deepest ancestors that are currently shown, merging duplicates and both
 * directions into one edge. `rep(i)` returns the shown stand-in for node i. Links whose two ends
 * collapse onto one node, or onto a node and its own ancestor, are dropped.
 */
export function aggregateEdges(tree: Tree, rep: (i: number) => number): ShownEdge[] {
  const out = new Map<number, ShownEdge>()
  const n = tree.size
  for (let k = 0; k < tree.rels.length; k += 2) {
    const s = rep(tree.rels[k]), t = rep(tree.rels[k + 1])
    if (s === t || tree.isAncestor(s, t) || tree.isAncestor(t, s)) continue
    const key = Math.min(s, t) * n + Math.max(s, t)
    let e = out.get(key)
    if (!e) out.set(key, (e = { s, t, count: 0, both: false }))
    e.count++
    if (e.s !== s) e.both = true
  }
  return [...out.values()]
}
