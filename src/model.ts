// Turns the products' states into the tree the viewer zooms through (docs/design.md, zoom levels):
// portfolio -> product -> three horizons (and a Done box) -> epics and loose items -> an epic's items.
import type { Horizon, Item, Product, ProductId, ProductState } from './core/types.ts'
import { Tree, type TreeNode } from './zoom/tree.ts'

export type NodeKind = 'root' | 'product' | 'horizon' | 'done' | 'epic' | 'item'

/** What a card says; index-aligned with the Tree's nodes. Long text is not here: the details panel reads the state. */
export interface NodeData {
  id: string
  kind: NodeKind
  title: string
  productId: ProductId | null
  /** Colour family: the horizon an item sits in, or 'done'. */
  tone: Horizon | 'done' | 'product' | 'root'
  horizon: Horizon | null
  itemId: string | null
  /** A product's or horizon's goal, shown on its card. */
  goal: string
  /** A horizon's window, or an item's status line. */
  sub: string
  /** The line at the foot of the card. */
  foot: string
  /** A second, warning-coloured foot note (sources the groomer has not read). */
  alert: string
  /** Open items this item waits on. */
  blockers: number
  /** Finished and all work, for a product (its items) and an epic (its children); dropped work counts in neither. Null elsewhere. */
  progress: [done: number, total: number] | null
}

export interface Backlog {
  tree: Tree
  data: NodeData[]
  states: Map<ProductId, ProductState>
  products: Product[]
}

export const HORIZONS: Horizon[] = ['week', 'month', 'later']
export const HORIZON_NAME: Record<Horizon, string> = { week: 'This week', month: 'This month', later: 'Later' }

export const itemId = (id: string) => `i:${id}`
export const productNodeId = (id: ProductId) => `p:${id}`
export const horizonNodeId = (pid: ProductId, h: Horizon | 'done') => (h === 'done' ? `d:${pid}` : `h:${pid}:${h}`)

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "1 Dec - 7 Dec" from two ISO dates. */
export function windowText(from: string, to: string): string {
  const f = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `${f(from)} to ${f(to)}`
}

/** Done against all of a set of items; dropped items are neither. */
function tally(items: Item[]): [number, number] {
  const kept = items.filter(i => i.status !== 'dropped')
  return [kept.filter(i => i.status === 'done').length, kept.length]
}

const byRank = (a: Item, b: Item) => a.rank - b.rank || a.id.localeCompare(b.id)

export function buildBacklog(products: Product[], states: Map<ProductId, ProductState>): Backlog {
  const nodes: TreeNode[] = []
  const data: NodeData[] = [{ id: '', kind: 'root', title: 'Portfolio', productId: null, tone: 'root', horizon: null, itemId: null, goal: '', sub: '', foot: '', alert: '', blockers: 0, progress: null }]
  const links: [string, string][] = []
  const add = (n: TreeNode, d: Omit<NodeData, 'id' | 'kind'>) => {
    nodes.push(n)
    data.push({ id: n.id, kind: n.kind as NodeKind, ...d })
  }
  const blank = { goal: '', sub: '', foot: '', alert: '', blockers: 0, itemId: null, horizon: null, progress: null }

  for (const product of products) {
    const st = states.get(product.id)
    if (!st) continue
    const pid = product.id
    const open = st.items.filter(i => i.status === 'open')
    const ungroomed = st.sources.filter(s => !s.groomed).length
    add({ id: productNodeId(pid), parent: null, kind: 'product', header: 0.2 }, {
      ...blank, title: product.name, productId: pid, tone: 'product',
      goal: st.plans.week?.goal ?? product.vision,
      foot: plural(open.length, 'open item'),
      alert: ungroomed ? `${ungroomed} new ${ungroomed === 1 ? 'source' : 'sources'}` : '',
      progress: tally(st.items.filter(i => i.kind === 'item')),
    })
    const done = st.items.filter(i => i.status === 'done').sort(byRank)
    const openById = new Map(open.map(i => [i.id, i]))
    // An item sits in its epic while that epic is open; otherwise it stands loose in its own horizon.
    const epicOf = (i: Item) => (i.parentId && openById.get(i.parentId)?.kind === 'epic' ? i.parentId : null)

    HORIZONS.forEach((h, col) => {
      const plan = h === 'later' ? null : st.plans[h]
      const here = open.filter(i => i.horizon === h && !epicOf(i)).sort(byRank)
      add({ id: horizonNodeId(pid, h), parent: productNodeId(pid), kind: 'horizon', header: 0.3, cell: [col, 0] }, {
        ...blank, title: HORIZON_NAME[h], productId: pid, tone: h, horizon: h,
        goal: plan?.goal ?? (h === 'later' ? 'Not planned yet.' : 'No goal set yet.'),
        sub: plan ? windowText(plan.from, plan.to) : '',
        foot: plural(here.length, 'epic or item', 'epics and items'),
      })
      for (const it of here) {
        const kids = it.kind === 'epic' ? open.filter(c => c.parentId === it.id).sort(byRank) : []
        addItem(it, kids.length)
        for (const k of kids) addItem(k, 0, itemId(it.id))
      }
    })
    if (done.length) {
      add({ id: horizonNodeId(pid, 'done'), parent: productNodeId(pid), kind: 'done', header: 0.16, cell: [0, 1] }, {
        ...blank, title: 'Done', productId: pid, tone: 'done', foot: plural(done.length, 'finished item'),
      })
      for (const it of done) add({ id: itemId(it.id), parent: horizonNodeId(pid, 'done'), kind: it.kind, header: 0.16 }, itemData(it, 0))
    }

    function itemData(it: Item, kids: number): Omit<NodeData, 'id' | 'kind'> {
      const blockers = it.status === 'open' ? it.blockedBy.filter(b => openById.has(b)).length : 0
      const q = it.evidence.length
      const foot = it.kind === 'epic'
        ? plural(kids, 'item')
        : [blockers ? `blocked by ${blockers}` : '', q ? plural(q, 'quote') : ''].filter(Boolean).join(' / ')
      const progress = it.kind === 'epic' ? tally(st!.items.filter(c => c.parentId === it.id)) : null
      return { ...blank, title: it.title, productId: pid, tone: it.status === 'done' ? 'done' : it.horizon, horizon: it.horizon, itemId: it.id, sub: it.status, foot, blockers, progress }
    }
    function addItem(it: Item, kids: number, parent = horizonNodeId(pid, it.horizon)) {
      add({ id: itemId(it.id), parent, kind: it.kind, header: 0.16 }, itemData(it, kids))
      for (const b of it.blockedBy) if (openById.has(b) && it.status === 'open') links.push([itemId(b), itemId(it.id)])
    }
  }
  return { tree: new Tree(nodes, links), data, states, products }
}
