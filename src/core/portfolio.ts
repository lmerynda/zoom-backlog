// Where each product sits on the portfolio: its slot, a place in reading order that never changes unless someone moves
// it, so the map keeps a geography people learn (docs/design.md, Portfolio). Shared by the server, the fake server's
// callers and the viewer.
import type { Product, ProductId } from './types.ts'

/** The highest slot a product may take: a sanity bound at the API's boundary, far past any real portfolio. */
export const MAX_SLOT = 255

const isSlot = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_SLOT

/**
 * products.json, parsed at the boundary: an array of products, each with an id, a name, a vision and a slot, the slots
 * whole numbers from 0 to MAX_SLOT, no two alike. Throws an Error naming the first thing wrong.
 */
export function parseProducts(raw: unknown): Product[] {
  if (!Array.isArray(raw)) throw new Error('products.json must be an array of products')
  const taken = new Map<number, string>()
  return raw.map((p, k) => {
    const at = `products.json[${k}]`
    if (typeof p !== 'object' || p === null) throw new Error(`${at} must be an object`)
    const { id, name, vision, slot } = p as Record<string, unknown>
    if (typeof id !== 'string' || !id) throw new Error(`${at}.id must be a non-empty string`)
    if (typeof name !== 'string' || typeof vision !== 'string') throw new Error(`${at} (${id}) needs a name and a vision`)
    if (!isSlot(slot)) throw new Error(`${at} (${id}) needs a slot, a whole number from 0 to ${MAX_SLOT}: its place on the portfolio in reading order (got ${JSON.stringify(slot)}); a folder from before slots: node scripts/migrate-slots.mjs <data folder>`)
    const other = taken.get(slot)
    if (other) throw new Error(`${at} (${id}) has slot ${slot}, which ${other} already has: every product needs its own`)
    taken.set(slot, id)
    return { id, name, vision, slot }
  })
}

/** The slot a new product takes: the one after the last taken, so it never fills a gap someone left on purpose. */
export const nextSlot = (products: readonly Product[]) => (products.length ? Math.max(...products.map(p => p.slot)) + 1 : 0)

/** A slot asked for by a client: a whole number from 0 to MAX_SLOT, or null. */
export const slotFrom = (v: unknown): number | null => (isSlot(v) ? v : null)

/**
 * The products after `id` moves to `slot`: a product already there takes `id`'s old slot (a swap); else `id` alone moves
 * and leaves its old slot free. Moving back undoes either. Products other than the two keep their slots.
 */
export function moveTo(products: readonly Product[], id: ProductId, slot: number): Product[] {
  const mover = products.find(p => p.id === id)
  if (!mover) throw new Error(`unknown product ${id}`)
  return products.map(p => (p.id === id ? { ...p, slot } : p.slot === slot ? { ...p, slot: mover.slot } : p))
}

/** The products in reading order: by slot. */
export const bySlot = <T extends { slot: number }>(products: readonly T[]): T[] => [...products].sort((a, b) => a.slot - b.slot)
