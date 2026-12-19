// @vitest-environment jsdom
/** Every place of the page by its address, and what a person does there. */
import { act } from 'react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Change, Item, ProductState, Status } from '../src/data'
import { beginPage, button, endPage, field, fill, goBack, pass, place, press, show, status, text } from './page'
import { chats, server } from './sdk'

const item = (id: string, change: Partial<Item> = {}): Item => ({
  id, productId: 'atlas', parentId: null, kind: 'item', title: `Title of ${id}`, summary: `Summary of ${id}.`,
  horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [{ sourceId: 'src-1', from: 2, to: 2, quote: 'Zoë: we need it.' }], ...change,
})
const change = (seq: number, more: Partial<Change> = {}): Change => ({
  seq, at: '2026-12-19T12:00:00Z', actor: 'groomer', runId: 'run-1', reason: `Reason ${seq}`, undoes: null, undoneBy: null,
  ops: [{ op: 'item.create', item: item('it-fast') }], ...more,
})
const atlas: ProductState = {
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
const pay: ProductState = { ...atlas, product: { id: 'pay', name: 'Payments', vision: '' }, items: [ledger], changes: [] }

let now: Status
let state: ProductState
let sent: [path: string, body: unknown][]
const summary = ({ product }: ProductState) => ({ product, weekGoal: 'Start typeahead.', monthGoal: null, openItems: 2, ungroomedSources: 1, lastChangeAt: null })

beforeEach(() => {
  now = status({ products: 2 })
  state = atlas
  sent = []
  server.answer = async (method, path, body) => {
    const [, rest] = path.split('/apps/zoom-backlog/api')
    if (method === 'post') {
      sent.push([rest, body])
      if (rest === '/products/atlas/sources') {
        const { title } = body as { title: string }
        state = { ...state, sources: [...state.sources, { ...state.sources[0], id: 'src-2', title }] }
        now = { ...now, version: 'v2' }
      }
      return { id: 'src-2', seq: 3 }
    }
    const full = (one: Item) => ({ ...one, blockedBy: one.blockedBy.map((ref) => (ref.includes('/') ? ref : `${one.productId}/${ref}`)) })
    const answers: Record<string, unknown> = {
      '/status': now,
      '/products': [summary(state), summary(pay)],
      '/items': [...state.items, ...pay.items].map(full),
      '/products/atlas': state,
      '/products/pay': pay,
      '/products/atlas/sources/src-1': { id: 'src-1', kind: 'transcript', title: 'Planning', occurredOn: '2026-12-01', lines: ['Planning', 'Zoë: we need it.', 'Bye.'] },
    }
    if (rest !== '/status' && !now.online) throw Object.assign(new Error('502'), { status: 502, body: '{"code":"upstream_unreachable","error":"down"}' })
    if (!(rest in answers)) throw Object.assign(new Error('404'), { status: 404, body: '{"code":"not_found","error":"unknown"}' })
    return answers[rest]
  }
})
afterEach(endPage)
const at = async (path: string) => {
  beginPage(path)
  await show()
}
/** The last button of that name: the page's header may carry the same one. */
const last = (label: string) => [...document.querySelectorAll('button')].filter((one) => one.textContent?.trim() === label).at(-1)!
const pressLast = (label: string) => act(async () => last(label).click())
const dialog = () => document.querySelector('[role=dialog]')?.textContent ?? null

test('a product, opened from its card, has its address and its name in the tab; Back returns to the cards', async () => {
  await at('/apps/zoom-backlog')
  await press('Atlas')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
  expect(document.title).toContain('Atlas')
  expect(text()).toContain('Start typeahead.')
  expect(text()).toContain('Plan has ended')
  await goBack()
  expect(button('Payments')).toBeTruthy()
})

test('an item is read in full at its own address: what it waits for, the quote, and the source at that line', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Title of it-fast')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&item=it-fast')
  expect(dialog()).toContain('Summary of it-fast.')
  expect(dialog()).toContain('Waits forA ledger')
  expect(dialog()).toContain('Zoë: we need it.')
  await press('Planning, line 2')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&source=src-1&line=2-2')
  expect(document.querySelector('[aria-current]')!.textContent).toBe('2Zoë: we need it.')
  expect(dialog()).toContain('What came from it')
})

test('closing goes to the page under the dialogs, however many were opened on the way', async () => {
  await at('/apps/zoom-backlog?product=atlas&q=title')
  await press('Title of it-fast')
  await press('A ledger')
  expect(place()).toBe('/apps/zoom-backlog?product=pay&item=it-ledger')
  expect(dialog()).toContain('Holds upTitle of it-fast')
  await press('Close')
  await pass(100)
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&q=title')
  expect(dialog()).toBe(null)
})

test('an item opened by its link alone closes onto its product', async () => {
  await at('/apps/zoom-backlog?product=atlas&item=it-fast')
  await press('Close')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
})

test.each([
  ['?product=gone', 'This product is not there', 'All products', '/apps/zoom-backlog'],
  ['?product=atlas&item=it-gone', 'This item is not there', 'Show Atlas', '/apps/zoom-backlog?product=atlas'],
  ['?product=atlas&source=src-gone', 'This source is not there', 'Show Atlas', '/apps/zoom-backlog?product=atlas'],
])('%s is said plainly, with a way back', async (address, words, way, back) => {
  await at(`/apps/zoom-backlog${address}`)
  expect(text()).toContain(words)
  await pressLast(way)
  expect(place()).toBe(back)
})
test('items are found across products by words, time, status and product, and the address keeps it', async () => {
  await at('/apps/zoom-backlog?view=items')
  expect(text()).toContain('3 items')
  expect(text()).not.toContain('Finished thing')
  await fill('Find items', 'LEDGER a')
  expect(place()).toBe('/apps/zoom-backlog?view=items&q=LEDGER+a')
  expect(text()).toContain('1 item')
  await fill('Find items', '')
  await fill('Status', 'done')
  expect(text()).toContain('Finished thing')
  await fill('Product', 'pay')
  expect(text()).toContain('No items match')
  await press('Clear the search and filters')
  await fill('When', '2027-Q3')
  expect(text()).toContain('A ledger')
  expect(place()).toBe('/apps/zoom-backlog?view=items&horizon=2027-Q3')
})

test('a filter of a product is kept through reload and left out of the history', async () => {
  await at('/apps/zoom-backlog?product=atlas&status=all&q=finished')
  expect(button('Finished thing')).toBeTruthy()
  expect(button('Title of it-fast')).toBeFalsy()
  expect(field('Find items').value).toBe('finished')
})

test('a change is undone from the list, and one that only marks material groomed cannot be', async () => {
  await at('/apps/zoom-backlog?product=atlas&tab=changes')
  expect(button('Undo: Reason 2')).toBeFalsy()
  await press('Undo: Reason 1')
  expect(sent).toEqual([['/products/atlas/changes/1/undo', undefined]])
})

test('a refused undo says why, next to the change', async () => {
  await at('/apps/zoom-backlog?product=atlas&tab=changes')
  const answer = server.answer
  server.answer = async (method, path, body) => {
    if (method === 'post') throw Object.assign(new Error('409'), { status: 409, body: '{"code":"refused","error":"change 1 was already undone by change 3"}' })
    return answer(method, path, body)
  }
  await press('Undo: Reason 1')
  expect(document.querySelector('[role=alert]')!.textContent).toContain('already undone by change 3')
})

test('the link of a bell note opens its run; an unknown run is said', async () => {
  await at('/apps/zoom-backlog?product=atlas&tab=changes&pass=run-1')
  expect(document.querySelector('[aria-label="The linked grooming run"]')!.textContent).toContain('1 added')
  endPage()
  await at('/apps/zoom-backlog?product=atlas&tab=changes&pass=run-9')
  expect(text()).toContain('is not in this product')
})

test('material is pasted into a product, its captions recognised, and shown afterwards', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  expect(last('Add material').disabled).toBe(true)
  await fill('Text', 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nZoë: żółw.')
  await fill('Title', ' Review ')
  await fill('When it was', '2026-12-14')
  await pressLast('Add material')
  expect(sent).toEqual([['/products/atlas/sources', {
    kind: 'transcript', title: 'Review', occurredOn: '2026-12-14', text: 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nZoë: żółw.', ending: '.vtt',
  }]])
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&tab=material')
  expect(button('Review')).toBeTruthy()
})

test('Groom opens the one chat of the product, the request as a draft that names everything the agent needs', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Groom')
  expect(chats.created).toEqual([{ slotKey: 'zoom-backlog-groom-atlas', agent: 'zoom-backlog-groomer', title: 'Groom Atlas' }])
  const [{ slotKey, message, autoSend }] = chats.opened
  expect([slotKey, autoSend]).toEqual(['zoom-backlog-groom-atlas', false])
  expect(message).toContain('the $zoom-backlog skill')
  expect(message).toContain('New material: Planning.')
  expect(message).toContain('The week plan has ended')
  expect(message).toContain('Server: http://127.0.0.1:5190')
  expect(message).toContain(`${window.location.origin}/apps/zoom-backlog?product=atlas&tab=changes`)
})

test('a grooming chat that has finished leaves Groom to be pressed again', async () => {
  beginPage('/apps/zoom-backlog?product=atlas')
  chats.sessions = [{ key: 'zoom-backlog-groom-atlas', running: false, waitingForInput: true, pendingApproval: null, needsFullChat: false }]
  await show()
  await press('Groom')
  expect(chats.opened[0].message).toContain('Groom Atlas')
})

test.each([
  ['running', { running: true, pendingApproval: null }, 'Grooming chat · running'],
  ['waiting for an approval', { running: true, pendingApproval: {} }, 'Grooming chat · waits for you'],
])('a grooming chat that is %s shows on the product, and opens as it is', async (_, session, label) => {
  beginPage('/apps/zoom-backlog?product=atlas')
  chats.sessions = [{ key: 'zoom-backlog-groom-atlas', waitingForInput: false, needsFullChat: false, ...session }]
  await show()
  await press(label)
  expect(chats.opened).toEqual([{ slotKey: 'zoom-backlog-groom-atlas' }])
})

test('a server that stops is said once; what was read stays, and nothing that needs it can be pressed', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  now = { ...now, online: false, error: 'Nothing is running at http://127.0.0.1:5190.', stack: '/apps/stack' }
  await pass(4_000)
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(document.querySelector('[role=alert]')!.textContent).toContain('as it was read at 2026-12-19T12:00:00Z')
  expect(button('Title of it-fast')).toBeTruthy()
  for (const label of ['Open the map', 'Add material', 'Groom']) expect(button(label).disabled, label).toBe(true)
  await press('Title of it-fast')
  for (const label of ['Open on the map', 'Ask the agent about it']) expect(button(label).disabled, label).toBe(true)
  await press('Close')
  await press('Open Stack')
  expect(place()).toBe('/apps/stack')
})

test('a server that was never reached shows the reason and no empty list', async () => {
  now = status({ online: false, error: 'Nothing is running there.', read_at: null, version: '' })
  await at('/apps/zoom-backlog')
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(text()).not.toContain('No products yet')
  expect(button('Open Stack')).toBeFalsy()
})

test('the page follows a change made elsewhere without being asked', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  state = { ...atlas, items: [...atlas.items, item('it-new')] }
  now = { ...now, version: 'v2' }
  await pass(4_000)
  expect(button('Title of it-new')).toBeTruthy()
})
