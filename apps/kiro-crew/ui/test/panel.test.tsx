// @vitest-environment jsdom
/** The tab beside a chat: what the chat is about, by its key or by what the person said. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import BacklogPanel from '../src/Panel'
import { atlas, begin, change, item, world } from './backlog'
import { markOf } from '../src/chat'
import { button, fill, idOf, pass, place, plain, press, slotOf, status, text } from './page'
import { startAt } from './browser'
import { server } from './sdk'

let root: Root
const mount = () => { root = createRoot(document.body.appendChild(document.createElement('div'))) }
const beside = (slotKey: string | null, sessionKey = 'dashboard:chat-1') => act(async () => root.render(<BacklogPanel session={{ slotKey, sessionKey }} />))
const heading = () => document.querySelector('h2')!.textContent
const pressFirst = (label: string) => act(async () => [...document.querySelectorAll('button')].find((one) => one.textContent!.trim().startsWith(label))!.click())

const NOON = '2026-12-19T12:00:00Z' // when the agent's steps in ./backlog were made
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(Date.parse(NOON) + 60_000)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  startAt('/chat/some-chat')
  begin()
  mount()
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a grooming chat shows its product: the last pass, the goals, the week and what waits, each a way to its page', async () => {
  await beside(slotOf('groom-atlas'))
  expect(heading()).toBe('Atlas')
  for (const words of ['Last grooming', '1 added', 'Start typeahead.', 'Plan has ended', 'No goal yet.', '1 source to groom', 'Waits for 1']) expect(text()).toContain(words)
  expect(button('Change')).toBeUndefined()
  await pressFirst('Title of it-fast')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&item=it-fast')
  await press('Open')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
  await press('See the changes')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&tab=changes&pass=run-1')
})

/** The address of the server is changed in Settings, to one that has things of the same names. */
const OTHER = 'http://192.0.2.7:5190'
const follow = async (url: string, version: string) => {
  world.state = { ...world.state, server: url, server_id: idOf(url), product: { ...world.state.product, name: url === OTHER ? 'The other Atlas' : 'Atlas' } }
  world.now = { ...status({ backlog_url: url, products: 2 }), version }
  await pass(4_000)
}

test.each(['groom-atlas', 'item-atlas.it-fast', 'everything'])('a chat about something of another server says so, and shows nothing of the same name here: %s', async (about) => {
  await beside(slotOf(about))
  const own = heading()
  await follow(OTHER, 'v2')
  expect(text()).toContain('This chat is about another Zoom Backlog server')
  expect(text()).toContain(`This tab follows ${OTHER} now.`)
  for (const words of ['Atlas', 'Title of it-fast', 'All products', 'Start typeahead.']) expect(text()).not.toContain(words)
  await press('Settings')
  expect(plain(window.location.pathname + window.location.search, `server=${idOf(OTHER)}`)).toBe('/apps/zoom-backlog?view=settings')
  // The same chat of this server, and the first one again once its server is back.
  await beside(slotOf(about, OTHER))
  expect(text()).not.toContain('This chat is about another')
  expect(heading()).toBeTruthy()
  await beside(slotOf(about))
  await follow('http://127.0.0.1:5190', 'v3')
  expect(heading()).toBe(own)
})

test('what a person picked for a chat is of the server it was picked on: on another one the tab says so and can be asked again', async () => {
  await beside(null)
  await press('Atlas')
  await follow(OTHER, 'v2')
  expect(text()).toContain('This chat is about another Zoom Backlog server')
  expect(text()).not.toContain('The other Atlas')
  await press('Change')
  await press('The other Atlas')
  expect(heading()).toBe('The other Atlas')
  await follow('http://127.0.0.1:5190', 'v3')
  expect(text()).toContain('This chat is about another Zoom Backlog server')
  // Its agent begins a pass on the server that is followed: that is what the chat is about now.
  await grooms(`atlas-7${markOf(CHAT)}`, '2026-12-19T12:30:00Z', 'v4')
  expect(heading()).toBe('Atlas')
})

test('a pass of another day is one line under what is planned now', async () => {
  vi.setSystemTime(Date.parse(NOON) + 86_400_000)
  await beside(slotOf('groom-atlas'))
  expect(text().indexOf('1 source to groom')).toBeLessThan(text().indexOf('Last grooming'))
  expect(text()).toContain(`at ${NOON} · 1 added`)
  expect(button('Planning')).toBeTruthy()
  expect([...document.querySelectorAll('button')].filter((one) => one.textContent === 'Title of it-fast')).toHaveLength(1)
})

test('it grows while the agent works, and an undone step is not counted', async () => {
  await beside(slotOf('groom-atlas'))
  const more = item('it-new', { title: 'Retry once' })
  world.state = { ...atlas, items: [...atlas.items, more], changes: [...atlas.changes, change(3, { ops: [{ op: 'item.create', item: more }] })] }
  world.now = { ...world.now, version: 'v2' }
  await pass(4_000)
  expect(text()).toContain('2 added')
  expect(button('Retry once')).toBeTruthy()
  world.state = { ...world.state, changes: [...world.state.changes.slice(0, 2), { ...world.state.changes[2], undoneBy: 4 }, change(4, { actor: 'user', runId: null, undoes: 3, ops: [] })] }
  world.now = { ...world.now, version: 'v3' }
  await pass(4_000)
  expect(text()).toContain('1 added')
})

test('a chat about an item shows where it stands and whose words it came from', async () => {
  await beside(slotOf('item-atlas.it-fast'))
  expect(heading()).toBe('Title of it-fast')
  for (const words of ['Item in Atlas', 'This week', 'Summary of it-fast.', 'Waits for', 'A ledger', 'Zoë: we need it.', 'Planning, line 2']) expect(text()).toContain(words)
  await press('Open')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&item=it-fast')
})

test('the chat about the whole backlog shows every product with its week', async () => {
  await beside(slotOf('everything'))
  expect(heading()).toBe('All products')
  await press('Payments')
  expect(place()).toBe('/apps/zoom-backlog?product=pay')
})

test('any other chat is asked once what it is about; the answer is that chat’s, and can be changed', async () => {
  await beside(null)
  expect(heading()).toBe('What is this chat about?')
  await fill('Find a product or an item', 'LEDGER')
  await act(async () => [...document.querySelectorAll('li button')].find((one) => one.textContent!.includes('A ledger'))!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  expect(heading()).toBe('A ledger')
  await beside(null, 'dashboard:chat-2')
  expect(heading()).toBe('What is this chat about?')
  // A reload, and the first chat again.
  act(() => root.unmount())
  document.body.replaceChildren()
  mount()
  await beside(null)
  expect(heading()).toBe('A ledger')
  await press('Change')
  await fill('Find a product or an item', 'zzz')
  expect(text()).toContain('No product and no item is called “zzz”.')
  await press('Cancel')
  expect(heading()).toBe('A ledger')
  await press('Change')
  await press('Atlas')
  expect(heading()).toBe('Atlas')
})

test('a chat not begun yet has no name to remember the answer by', async () => {
  await beside(null, '')
  await press('Atlas')
  expect(heading()).toBe('Atlas')
  expect(localStorage.length).toBe(0)
  await beside(null, 'dashboard:chat-9')
  expect(heading()).toBe('What is this chat about?')
})

test('what is not there, a server that is down and one not connected are said in the tab, with what to do', async () => {
  await beside(slotOf('groom-gone'))
  expect(text()).toContain('This product is not there')
  await beside(slotOf('item-atlas.it-gone'))
  expect(text()).toContain('This item is not there')
  await beside(slotOf('groom-atlas'))
  world.now = { ...world.now, online: false, error: 'Nothing is running at its address.' }
  await pass(4_000)
  expect(heading()).toBe('Atlas')
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(button('Retry')).toBeTruthy()
  world.now = status({ backlog_url: null, online: false })
  await pass(4_000)
  await press('Open Settings')
  expect(window.location.search).toBe('?view=settings')
})

test('a read that fails has its notice, and a way to try again', async () => {
  const { answer } = server
  server.answer = async (method, path, body) => {
    if (path.endsWith('/products/atlas')) throw Object.assign(new Error('500'), { status: 500, body: 'boom' })
    return answer(method, path, body)
  }
  await beside(slotOf('groom-atlas'))
  expect(text()).toContain('The product could not be read')
  server.answer = answer
  await press('Retry')
  expect(heading()).toBe('Atlas')
})

// ── The choice in a chat that is not the app's own ──────────────────────────

const CHAT = 'dashboard:chat-1'
const KEPT = `zoom-backlog.chat.${CHAT}`
/** Another window of the same browser writes, and the browser says so here. */
const elsewhere = (value: string | null) => act(async () => {
  if (value === null) localStorage.removeItem(KEPT)
  else localStorage.setItem(KEPT, value)
  window.dispatchEvent(new StorageEvent('storage', { key: KEPT, newValue: value }))
})
/** The agent of a chat grooms Atlas at `at`, as the dashboard hears of it. */
const grooms = async (run: string, at: string, version: string) => {
  world.state = { ...world.state, changes: [...world.state.changes, change(world.state.changes.length + 1, { runId: run, at })] }
  world.now = { ...world.now, version }
  await pass(4_000)
}

test('two windows of one chat show the same choice, and lose it together', async () => {
  await beside(null)
  await press('Atlas')
  const atlasPick = localStorage.getItem(KEPT) as string
  await press('Change')
  await press('Payments')
  expect(heading()).toBe('Payments')
  await elsewhere(atlasPick)
  expect(heading()).toBe('Atlas')
  await elsewhere(null)
  expect(heading()).toBe('What is this chat about?')
})

test('what the agent of this chat begins after the choice comes to the front; another chat’s work does not', async () => {
  const mine = markOf(CHAT)
  await beside(null)
  await press('Payments')
  await grooms(`atlas-1${markOf('dashboard:chat-2')}`, '2026-12-19T12:01:00Z', 'v2')
  expect(heading()).toBe('Payments')
  await grooms(`atlas-2${mine}`, '2026-12-19T12:02:00Z', 'v3')
  expect(heading()).toBe('Atlas')
  // While the same pass goes on, another choice holds.
  await press('Change')
  await press('Payments')
  await grooms(`atlas-2${mine}`, '2026-12-19T12:03:00Z', 'v4')
  expect(heading()).toBe('Payments')
  await grooms(`atlas-3${mine}`, '2026-12-19T12:04:00Z', 'v5')
  expect(heading()).toBe('Atlas')
})

test('a chat nobody picked for shows what its agent has groomed', async () => {
  world.state = { ...atlas, changes: [change(1, { runId: `atlas-1${markOf(CHAT)}` })] }
  await beside(null)
  expect(heading()).toBe('Atlas')
})

test('the mark is the one the agent’s command gives its passes', () => {
  expect(markOf('dashboard:żółw')).toBe('-cd3b642b8')
  expect(markOf('')).toBe('')
})

test('a choice that is gone is forgotten; one that could not be read is not', async () => {
  const { answer } = server
  await beside(null)
  await press('Atlas')
  const refuse = (status: number, body: string) => {
    server.answer = async (method, path, sent) => {
      if (path.endsWith('/products/atlas')) throw Object.assign(new Error(String(status)), { status, body })
      return answer(method, path, sent)
    }
  }
  for (const [status, body, version] of [[502, '{"code":"upstream_error","error":"broken","detail":null}', 'v2'], [404, '<h1>Not Found</h1>', 'v3']] as const) {
    refuse(status, body)
    world.now = { ...world.now, version }
    await pass(4_000)
    expect(heading(), body).toBe('Atlas')
  }
  refuse(404, '{"code":"not_found","error":"This product is not there any more.","detail":"unknown product atlas"}')
  world.now = { ...world.now, version: 'v4' }
  await pass(4_000)
  expect(heading()).toBe('What is this chat about?')
  expect(text()).toContain('What this tab showed is not in the backlog any more.')
  await press('Payments')
  expect(heading()).toBe('Payments')
  expect(text()).not.toContain('What this tab showed')
})

test('a choice that is gone does not bring back an old pass of this chat, in neither window; a new one still comes', async () => {
  const mine = markOf(CHAT)
  await beside(null)
  await grooms(`atlas-1${mine}`, '2026-12-19T12:01:00Z', 'v2')
  expect(heading()).toBe('Atlas')
  await press('Change')
  await press('Payments')
  const { answer } = server
  server.answer = async (method, path, sent) => {
    if (path.endsWith('/products/pay')) throw Object.assign(new Error('404'), { status: 404, body: '{"code":"not_found","error":"This product is not there any more.","detail":null}' })
    return answer(method, path, sent)
  }
  world.now = { ...world.now, version: 'v3' }
  await pass(4_000)
  expect(heading()).toBe('What is this chat about?')
  const kept = localStorage.getItem(KEPT)
  // The other window: opened new, and told by the browser.
  act(() => root.unmount())
  mount()
  await beside(null)
  await elsewhere(kept)
  await pass(4_000)
  expect(heading()).toBe('What is this chat about?')
  expect(text()).toContain('What this tab showed is not in the backlog any more.')
  await grooms(`atlas-2${mine}`, '2026-12-19T12:05:00Z', 'v4')
  expect(heading()).toBe('Atlas')
})

test('the newest pass of this chat is found however many products changed since', async () => {
  const { answer } = server
  const others = Array.from({ length: 9 }, (_, index) => ({ product: { id: `p${index}`, name: `Product ${index}`, vision: '' }, weekGoal: null, monthGoal: null, openItems: 0, ungroomedSources: 0, lastChangeAt: `2026-12-19T12:3${index}:00Z` }))
  server.answer = async (method, path, sent) => {
    const said = await answer(method, path, sent)
    return path.endsWith('/products') ? [...(said as unknown[]), ...others] : said
  }
  world.state = { ...atlas, changes: [change(1, { runId: `atlas-1${markOf(CHAT)}` })] }
  await beside(null)
  expect(heading()).toBe('Atlas')
})

test('without the items the picker says what it cannot find, and tries again', async () => {
  const { answer } = server
  server.answer = async (method, path, body) => {
    if (path.endsWith('/items')) throw Object.assign(new Error('502'), { status: 502, body: '{"code":"upstream_error","error":"It answers with an error.","detail":"[WinError 10061]"}' })
    return answer(method, path, body)
  }
  await beside(null)
  await fill('Find a product or an item', 'ledger')
  expect(text()).toContain('The items could not be read')
  expect(text()).not.toContain('No product and no item is called')
  expect(document.querySelector('details')!.open).toBe(false)
  expect(document.querySelector('details')!.textContent).toContain('[WinError 10061]')
  server.answer = answer
  await press('Retry')
  expect([...document.querySelectorAll('li button')].some((one) => one.textContent!.includes('A ledger'))).toBe(true)
})
