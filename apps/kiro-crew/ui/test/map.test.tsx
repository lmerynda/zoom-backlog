// @vitest-environment jsdom
/** The map in the page: its frame, its address, Back, and the page's controls around it. */
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { begin, world } from './backlog'
import { HERE, beginPage, button, endPage, goBack, goForward, leave, pass, place, press, show, status, text } from './page'
import { server, theme } from './sdk'

const LOOK = vi.hoisted(() => ({ mode: 'dark', colors: {}, sans: 'Sans', mono: 'Mono', faces: [] }))
vi.mock('../src/theme', () => ({ fonts: () => ({ sans: LOOK.sans }), colors: () => ({ mode: LOOK.mode }), look: async () => LOOK }))

const SERVER = 'http://127.0.0.1:5190'
const MAP = '/apps/zoom-backlog?view=map'
const frame = () => document.querySelector('iframe') as HTMLIFrameElement
let told: Record<string, unknown>[]
const hears = () => {
  told = []
  frame().contentWindow!.postMessage = ((message: Record<string, unknown>, origin: string) => { told.push({ ...message, to: origin }) }) as never
}
const says = (data: Record<string, unknown>, from: Partial<MessageEventInit> = {}) =>
  act(async () => { window.dispatchEvent(new MessageEvent('message', { data, origin: SERVER, source: frame().contentWindow, ...from })) })
const ATLAS = { crumbs: [{ id: 'root', title: 'Portfolio' }, { id: 'p:atlas', title: 'Atlas' }], product: 'atlas', item: null }
/** The page at `path`, and the viewer in it, which has drawn the map. */
const open = async (path = MAP, state: object = { ...ATLAS, crumbs: [ATLAS.crumbs[0]], product: null }) => {
  beginPage(path)
  await show()
  hears()
  await says({ zoom: 'ready' })
  await says({ zoom: 'state', state })
}

beforeEach(begin)
afterEach(() => { LOOK.mode = theme.mode = 'dark'; endPage() })

test('the map opens in the page, in the dashboard’s own look, and the frame tells nobody else', async () => {
  await open()
  expect(frame().src).toBe(`${SERVER}/?embed=1`)
  expect(told).toEqual([{ zoom: 'theme', theme: LOOK, link: `${window.location.origin}${MAP}&${HERE}`, to: SERVER }])
  expect(button('All products')).toBeTruthy()
  told = []
  await says({ zoom: 'ready' }, { origin: 'https://elsewhere.example' })
  await says({ zoom: 'ready' }, { source: window })
  expect(told).toEqual([])
})

test('what one goes into on the map is a step of the page, with its name in the tab; a selection only changes the address', async () => {
  await open()
  await says({ zoom: 'place', query: 'at=p%3Aatlas&in=all', push: false, seq: 0 })
  expect(place()).toBe(`${MAP}&at=p%3Aatlas&in=all`)
  await says({ zoom: 'place', query: 'in=p%3Aatlas', push: true, seq: 0 })
  await says({ zoom: 'state', state: ATLAS })
  expect(place()).toBe(`${MAP}&in=p%3Aatlas`)
  expect(document.title).toContain('Atlas · Map')
  told = []
  await goBack()
  expect(place()).toBe(`${MAP}&at=p%3Aatlas&in=all`)
  expect(told).toEqual([{ zoom: 'go', query: 'at=p%3Aatlas&in=all', seq: 1, to: SERVER }])
  // Said before the map had followed: about the place already left.
  await says({ zoom: 'place', query: 'in=p%3Apay', push: true, seq: 0 })
  expect(place()).toBe(`${MAP}&at=p%3Aatlas&in=all`)
  await goForward()
  expect(told.at(-1)).toMatchObject({ zoom: 'go', query: 'in=p%3Aatlas', seq: 2 })
})

test('Back in the map’s own keys walks the page’s history', async () => {
  await open()
  await says({ zoom: 'place', query: 'in=p%3Aatlas', push: true, seq: 0 })
  const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})
  await says({ zoom: 'travel', n: -1 })
  expect(go).toHaveBeenCalledWith(-1)
  go.mockRestore()
})

test('the page’s controls work the map, and lead from it to the product or the item that is open', async () => {
  await open(MAP, ATLAS)
  told = []
  await press('All products')
  await press('Search the map')
  await press('Keys and colours')
  expect(told).toEqual([['crumb', 'root'], ['search', ''], ['help', '']].map(([act, arg]) => ({ zoom: 'do', act, arg, to: SERVER })))
  await says({ zoom: 'state', state: { ...ATLAS, item: 'it-fast' } })
  await press('Open this item')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&item=it-fast')
  expect(document.querySelector('[role=dialog] h2')!.textContent).toContain('Title of it-fast')
})

test.each([
  ['a product', '?product=atlas', 'Open the map', '&at=p%3Aatlas'],
  ['an item', '?product=atlas&item=it-fast', 'Open on the map', '&at=i%3Aatlas%3Ait-fast'],
])('%s opens on the map in the page, and Back returns to it', async (_, from, label, words) => {
  beginPage(`/apps/zoom-backlog${from}`)
  await show()
  await press(label)
  expect(place()).toBe(MAP + words)
  expect(new URL(frame().src).search).toBe(`?embed=1${words}`)
  await goBack()
  expect(place()).toBe(`/apps/zoom-backlog${from}`)
})

test('in another theme the map is drawn anew, where it was', async () => {
  await open()
  await says({ zoom: 'place', query: 'in=p%3Aatlas', push: true, seq: 0 })
  const first = frame()
  LOOK.mode = theme.mode = 'light'
  await says({ zoom: 'state', state: ATLAS }) // the dashboard draws the page again by itself
  expect(frame()).not.toBe(first)
  expect(frame().src).toBe(`${SERVER}/?embed=1&in=p%3Aatlas`)
})

test('a map that says nothing, or cannot read its backlog, is said in words, with a way to try again', async () => {
  beginPage(MAP)
  await show()
  // The same cards as while the page itself loads, over the map's controls until there is a map for them.
  expect(document.querySelector('[role=status]')!.getAttribute('aria-label')).toBe('Opening the map')
  expect(document.querySelectorAll('[role=status] .grid > div')).toHaveLength(6)
  expect(document.querySelector('[role=toolbar][aria-label=Map]')!.className).toContain('invisible')
  await pass(20_000)
  expect(text()).toContain('The map did not open')
  expect(frame()).toBeNull()
  expect(document.querySelector('[role=toolbar][aria-label=Map]')!.className).not.toContain('invisible')
  await press('Retry')
  hears()
  await says({ zoom: 'failed', reason: 'TypeError: fetch failed' })
  expect(text()).toContain('The map could not read the backlog from its server')
  expect(document.querySelector('details')!.textContent).toContain('TypeError: fetch failed')
  expect(button('Settings')).toBeTruthy()
})

test('a server that stops leaves the map that is drawn, and says so once; with none drawn there is no frame to wait for', async () => {
  await open()
  world.now = { ...world.now, online: false, error: 'Nothing is running at its address.' }
  await pass(4_000)
  expect(frame()).toBeTruthy()
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  await leave()
  await show()
  expect(frame()).toBeNull()
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(text()).toContain('The map opens here once the server answers.')
  // Nothing of the backlog is on this page: the notice must not point below itself.
  expect(document.querySelector('[role=alert]')!.textContent).toContain('The backlog was last read at')
  expect(text()).not.toContain('Below')
})

test('with no products yet, the map’s place says how to begin', async () => {
  world.now = status({ products: 0 })
  const { answer } = server
  server.answer = async (method, path, body) => (path.endsWith('/api/products') ? [] : answer(method, path, body))
  beginPage(MAP)
  await show()
  expect(text()).toContain('No products yet')
  expect(frame()).toBeNull()
})
