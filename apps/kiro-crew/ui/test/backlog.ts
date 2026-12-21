/** A small backlog of two products behind the page, as the app's backend answers for it. */
import type { Change, Item, ProductState, Status } from '../src/data'
import { idOf, status } from './page'
import { server } from './sdk'

export const item = (id: string, change: Partial<Item> = {}): Item => ({
  id, productId: 'atlas', parentId: null, kind: 'item', title: `Title of ${id}`, summary: `Summary of ${id}.`,
  horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [{ sourceId: 'src-1', from: 2, to: 2, quote: 'Zoë: we need it.' }], ...change,
})
export const change = (seq: number, more: Partial<Change> = {}): Change => ({
  seq, at: '2026-12-19T12:00:00Z', actor: 'groomer', runId: 'run-1', reason: `Reason ${seq}`, undoes: null, undoneBy: null,
  ops: [{ op: 'item.create', item: item('it-fast') }], ...more,
})
export const atlas: ProductState = {
  server: 'http://127.0.0.1:5190', server_id: idOf('http://127.0.0.1:5190'),
  product: { id: 'atlas', name: 'Atlas', vision: 'Find it.' },
  items: [
    item('it-epic', { kind: 'epic', horizon: '2027-Q2', title: 'Typeahead' }),
    item('it-fast', { parentId: 'it-epic', blockedBy: ['pay/it-ledger'] }),
    item('it-old', { status: 'done', title: 'Finished thing' }),
  ],
  plans: { week: { horizon: 'week', goal: 'Start typeahead.', from: '2026-12-01', to: '2026-12-07', evidence: [] }, month: null },
  sources: [{ id: 'src-1', kind: 'transcript', title: 'Planning', occurredOn: '2026-12-01', addedAt: '2026-12-01T10:00:00Z', lineCount: 3, groomed: false }],
  changes: [change(1), change(2, { ops: [{ op: 'source.groomed', sourceIds: ['src-1'] }] })],
}
const ledger = item('it-ledger', { productId: 'pay', title: 'A ledger', horizon: '2027-Q3' })
export const pay: ProductState = { ...atlas, product: { id: 'pay', name: 'Payments', vision: '' }, items: [ledger], changes: [] }

/** What the backend would answer now, and what was sent to it. */
export const world = {} as { now: Status; state: ProductState; sent: [path: string, body: unknown][]; empty: boolean; made: ProductState | null }
const summary = ({ product, changes }: ProductState) => ({ product, weekGoal: 'Start typeahead.', monthGoal: null, openItems: 1, ungroomedSources: 1, lastChangeAt: changes.at(-1)?.at ?? null })

export function begin(): void {
  Object.assign(world, { now: status({ products: 2 }), state: atlas, sent: [], empty: false, made: null })
  server.answer = async (method, path, body) => {
    const [, rest] = path.split('/apps/zoom-backlog/api')
    if (method === 'post') {
      world.sent.push([rest, body])
      if (rest === '/products') {
        world.made = { ...atlas, product: { id: 'zolw', ...(body as { name: string; vision: string }) }, items: [], sources: [], changes: [], plans: { week: null, month: null } }
        world.now = { ...world.now, version: 'v2', products: world.now.products + 1 }
        return { id: 'zolw' }
      }
      if (rest === '/products/atlas/sources') {
        const { title } = body as { title: string }
        world.state = { ...world.state, sources: [...world.state.sources, { ...world.state.sources[0], id: 'src-2', title }] }
        world.now = { ...world.now, version: 'v2' }
      }
      return { id: 'src-2', seq: 3 }
    }
    const full = (one: Item) => ({ ...one, blockedBy: one.blockedBy.map((ref) => (ref.includes('/') ? ref : `${one.productId}/${ref}`)) })
    // The first change of the newest pass whose id ends with the chat's mark, as `newest_pass` in the backend finds it.
    const mark = rest.startsWith('/passes/') ? rest.slice('/passes/'.length) : null
    const mine = mark && world.state.changes.findLast(({ runId }) => runId?.endsWith(mark))?.runId
    const answers: Record<string, unknown> = {
      [`/passes/${mark}`]: mine ? { product: 'atlas', at: world.state.changes.find(({ runId }) => runId === mine)!.at } : null,
      '/status': world.now,
      '/products': [...(world.empty ? [] : [summary(world.state), summary(pay)]), ...(world.made ? [summary(world.made)] : [])],
      '/items': [...world.state.items, ...pay.items].map(full),
      '/products/atlas': world.state,
      '/products/pay': pay,
      ...(world.made && { '/products/zolw': world.made }),
      '/products/atlas/sources/src-1': { id: 'src-1', kind: 'transcript', title: 'Planning', occurredOn: '2026-12-01', lines: ['Planning', 'Zoë: we need it.', 'Bye.'] },
    }
    if (rest !== '/status' && !world.now.online) throw Object.assign(new Error('502'), { status: 502, body: '{"code":"upstream_unreachable","error":"down","detail":null}' })
    if (!(rest in answers)) throw Object.assign(new Error('404'), { status: 404, body: '{"code":"not_found","error":"unknown","detail":null}' })
    return answers[rest]
  }
}
