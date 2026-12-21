// @vitest-environment jsdom
/** The server's address while the page asks for the status every few seconds. */
import { afterEach, beforeEach, expect, test } from 'vitest'
import { beginPage, button, endPage, field, fill, idOf, pass, place, press, show, status, text } from './page'
import { server } from './sdk'

const SAVED = 'http://127.0.0.1:5190'
let saved: string | null

beforeEach(() => {
  beginPage('/apps/zoom-backlog?view=settings')
  saved = SAVED
  server.answer = async (method, path, body) => {
    if (path.endsWith('/products')) return []
    if (method === 'put') saved = (body as { backlog_url: string }).backlog_url
    return status({ backlog_url: saved, online: saved !== null, products: 0 })
  }
})
afterEach(endPage)

const address = () => field('Address')?.value
const down = async () => {
  throw new Error('gateway restarting')
}

test.each(['http://127.0.0.1:52', 'http://żółw.example:5290', ''])('%j, typed but not saved, outlives the refreshes', async (typed) => {
  await show()
  expect(address()).toBe(SAVED)
  await fill('Address', typed)
  await pass(95_000)
  expect(address()).toBe(typed)
})

test('a refresh that fails leaves the typed address alone and is said next to it', async () => {
  await show()
  await fill('Address', 'http://127.0.0.1:52')
  server.answer = down
  await pass(4_000)
  expect(text()).toContain('The dashboard is not answering')
  expect(address()).toBe('http://127.0.0.1:52')
})

test('an address not being edited follows the saved one', async () => {
  await show()
  saved = 'http://127.0.0.1:5999'
  await pass(4_000)
  expect(address()).toBe('http://127.0.0.1:5999')
})

test('saving after a refresh saves what was typed, and stays on Settings', async () => {
  await show()
  await fill('Address', 'http://127.0.0.1:5290')
  await pass(4_000)
  await press('Save')
  expect(saved).toBe('http://127.0.0.1:5290')
  expect(address()).toBe('http://127.0.0.1:5290')
  expect(text()).toContain('Connected')
})

test('an address the app refuses is said in its words, and stays in the field', async () => {
  await show()
  await fill('Address', 'not an address')
  const answer = server.answer
  server.answer = async (method, path, body) => {
    if (method === 'put') throw Object.assign(new Error('422'), { status: 422, body: '{"code":"invalid_url","error":"it must start with http://","detail":null}' })
    return answer(method, path, body)
  }
  await press('Save')
  expect(document.querySelector('[role=alert]')!.textContent).toContain('it must start with http://')
  expect(address()).toBe('not an address')
})

test('a fresh install says what to do, and opens the products once the address is saved', async () => {
  endPage()
  beginPage()
  saved = null
  await show()
  expect(text()).toContain('Connect your Zoom Backlog server')
  await press('Open Settings')
  expect(button('Save').disabled).toBe(true)
  await fill('Address', 'http://127.0.0.1:5290')
  await press('Save')
  expect(place(`server=${idOf('http://127.0.0.1:5290')}`)).toBe('/apps/zoom-backlog')
  expect(text()).toContain('No products yet')
})

test('a first address being typed outlives a refresh that fails, the one after it, and one saved from elsewhere', async () => {
  saved = null
  await show()
  await fill('Address', 'http://127.0.0.1:52')
  const answer = server.answer
  server.answer = down
  await pass(4_000)
  server.answer = answer
  saved = SAVED
  await pass(4_000)
  expect(address()).toBe('http://127.0.0.1:52')
})
