// The HTTP API of src/core/types.ts, as the viewer calls it.
import type { Change, ChangeRequest, Product, ProductId, ProductState, ProductSummary, Source, SourceId, SourceKind } from './core/types.ts'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) {
    let msg = ''
    try { const b = await res.json(); msg = b.error ?? b.reason ?? b.message ?? JSON.stringify(b) } catch { msg = await res.text().catch(() => '') }
    throw new ApiError(res.status, msg || res.statusText)
  }
  return res.json() as Promise<T>
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export interface NewSource { kind: SourceKind; title: string; occurredOn: string; text: string }

export const api = {
  products: () => call<ProductSummary[]>('/api/products'),
  product: (id: ProductId) => call<ProductState>(`/api/products/${encodeURIComponent(id)}`),
  source: (id: ProductId, sourceId: SourceId) => call<Source>(`/api/products/${encodeURIComponent(id)}/sources/${encodeURIComponent(sourceId)}`),
  createProduct: (name: string, vision: string) => call<Product>('/api/products', json('POST', { name, vision })),
  /** Puts a product in a slot of the portfolio (a taken one swaps); resolves to every product, by slot. */
  moveProduct: (id: ProductId, slot: number) => call<Product[]>(`/api/products/${encodeURIComponent(id)}/slot`, json('POST', { slot })),
  change: (id: ProductId, req: ChangeRequest) => call<Change>(`/api/products/${encodeURIComponent(id)}/changes`, json('POST', req)),
  undo: (id: ProductId, seq: number) => call<Change>(`/api/products/${encodeURIComponent(id)}/changes/${seq}/undo`, { method: 'POST' }),
  addSource: (id: ProductId, s: NewSource) => call<Change>(`/api/products/${encodeURIComponent(id)}/sources`, json('POST', s)),
  /** A caption or text file goes up as it is; the server leaves the times and cue numbers of .vtt and .srt out. */
  uploadSource: (id: ProductId, file: File, s: Omit<NewSource, 'text'>) => {
    const form = new FormData()
    form.set('kind', s.kind); form.set('title', s.title); form.set('occurredOn', s.occurredOn); form.set('file', file)
    return call<Change>(`/api/products/${encodeURIComponent(id)}/sources`, { method: 'POST', body: form })
  },
}
