// The portfolio map's share of the opening recommendation (Astra 6.3 review 3, proposal A and rank 5): the brief's best
// move is drawn into the geography. The product holding the move's item says what finishing it would free ("Design slotting
// would free 3"), each product holding a commitment it alone holds says how many would become ready ("1 would become ready"), and the map
// joins them (render.ts drawAtlas). Read from the same moves() the brief's headline is, so the two never disagree.
import { moves } from '../brief.ts'
import type { Deps } from '../core/deps.ts'
import type { Product, ProductId, ProductState } from '../core/types.ts'
import { productNodeId } from '../model.ts'

/** What one product's face says of the best move: the move's own item where it is here, and how many of its commitments it frees. */
export interface AtlasMark {
  /** The move's item, where this product holds it, and how many commitments finishing it lets start. */
  frees: { id: string; title: string; n: number } | null
  /** This product's commitments that could start the moment the move's item is done, by title (the map names them). */
  couldStart: string[]
}

/** The portfolio's recommendation on the map: each product node id's mark, and the move's product and beneficiaries. */
export interface Atlas {
  marks: Map<string, AtlasMark>
  /** The product node holding the move's item, and the product nodes it frees work in (none: no move today). */
  from: string | null
  to: string[]
}

export const NO_ATLAS: Atlas = { marks: new Map(), from: null, to: [] }

/** The best move (brief.ts moves, its first) as marks on `products` (the sample left out by the caller). */
export function portfolioAtlas(products: readonly Product[], states: ReadonlyMap<ProductId, ProductState>, deps: Deps): Atlas {
  const sts = products.map(p => states.get(p.id)).filter((s): s is ProductState => !!s)
  const best = moves(sts, deps)[0]
  if (!best || !best.opens.length) return NO_ATLAS
  const marks = new Map<string, AtlasMark>()
  const mark = (pid: ProductId) => {
    const id = productNodeId(pid)
    let m = marks.get(id)
    if (!m) { m = { frees: null, couldStart: [] }; marks.set(id, m) }
    return m
  }
  const from = productNodeId(best.upstream.productId)
  mark(best.upstream.productId).frees = { id: best.upstream.id, title: best.upstream.title, n: best.opens.length }
  for (const o of best.opens) mark(o.productId).couldStart.push(o.title)
  const to = [...new Set(best.opens.map(o => productNodeId(o.productId)))].filter(id => id !== from)
  return { marks, from, to }
}

/**
 * The word every product's name starts with, where three or more share it and each has more after it ("Atlas " of "Atlas
 * Identity", "Atlas Payments", ...): the map says the program once, not on every face (Astra 6.3 review 4, flaw 10 and
 * proposal A). Null where any name does not start with it.
 */
export function sharedPrefix(names: readonly string[]): string | null {
  if (names.length < 3) return null
  const first = /^(\S+\s+)\S/u.exec(names[0])?.[1]
  return first && names.every(n => n.startsWith(first) && n.length > first.length && n.slice(first.length).trim().length > 0) ? first : null
}

/** A move's item named short enough for a product's face: whole up to `most` characters, else cut at a word with "…". */
export function shortTitle(title: string, most = 24): string {
  if (title.length <= most) return title
  const head = title.slice(0, most - 1), cut = (/\s/.test(title[most - 1]) ? head : head.replace(/\s+\S*$/, '')).trimEnd()
  return `${cut || title.slice(0, most - 1)}…`
}
