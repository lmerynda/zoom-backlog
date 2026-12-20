/** Every item of every product by its full name `<product>/<item>`, to follow what waits for what across products. */
import { useMemo } from 'react'
import { type ItemHead, type ProductSummary, type Read, useRead } from './data'

export type Index = Map<string, ItemHead>
export const nameOf = (item: ItemHead) => `${item.productId}/${item.id}`

export function useIndex(): { read: Read<ItemHead[]>; index: Index } {
  const read = useRead<ItemHead[]>('/items')
  const index = useMemo(() => new Map((read.data ?? []).map((item) => [nameOf(item), item])), [read.data])
  return { read, index }
}

export function useProductNames(): { read: Read<ProductSummary[]>; names: Map<string, string> } {
  const read = useRead<ProductSummary[]>('/products')
  const names = useMemo(() => new Map((read.data ?? []).map(({ product }) => [product.id, product.name])), [read.data])
  return { read, names }
}

const known = (index: Index, names: string[]) => names.flatMap((name) => index.get(name) ?? [])
export const blockers = (index: Index, item: ItemHead) => known(index, index.get(nameOf(item))?.blockedBy ?? [])
/** Only an item that is still open holds another one up. */
export const openBlockers = (index: Index, item: ItemHead) => blockers(index, item).filter((blocker) => blocker.status === 'open')
export const heldUp = (index: Index, item: ItemHead) =>
  [...index.values()].filter((other) => other.status === 'open' && other.blockedBy.includes(nameOf(item)))
