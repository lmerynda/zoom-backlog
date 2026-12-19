// @vitest-environment jsdom
/** Settings while the page re-reads itself every 30 seconds. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import ZoomBacklog from '../src/App'
import { server } from './sdk'

const SAVED = 'http://127.0.0.1:5190'
let root: Root
let saved: string | null

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  saved = SAVED
  server.answer = async (method, path, body) => {
    if (path.endsWith('/products')) return []
    if (method === 'put') saved = (body as { backlog_url: string }).backlog_url
    return { backlog_url: saved }
  }
  root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const field = () => document.querySelector<HTMLInputElement>('input[aria-label="Zoom Backlog server URL"]')!
const press = (label: string) =>
  act(async () => [...document.querySelectorAll('button')].find((button) => button.textContent === label)!.click())
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })
async function openSettings() {
  await act(async () => root.render(<ZoomBacklog />))
  await press('Settings')
}

test.each(['http://127.0.0.1:52', 'http://żółw.example:5290', ''])('%j, typed but not saved, outlives the refreshes', async (typed) => {
  await openSettings()
  expect(field().value).toBe(SAVED)
  await type(typed)
  await pass(95_000)
  expect(field().value).toBe(typed)
})

test('a refresh that fails leaves the typed address alone', async () => {
  await openSettings()
  await type('http://127.0.0.1:52')
  server.answer = async () => {
    throw new Error('gateway restarting')
  }
  await pass(30_000)
  expect(document.querySelector('[role=alert]')!.textContent).toBe('gateway restarting')
  expect(field().value).toBe('http://127.0.0.1:52')
})

test('an address not being edited follows the saved one', async () => {
  await openSettings()
  saved = 'http://127.0.0.1:5999'
  await pass(30_000)
  expect(field().value).toBe('http://127.0.0.1:5999')
})

test('saving after a refresh saves what was typed, and Settings then shows it', async () => {
  await openSettings()
  await type('http://127.0.0.1:5290')
  await pass(30_000)
  await press('Save')
  expect(saved).toBe('http://127.0.0.1:5290')
  await press('Settings')
  expect(field().value).toBe('http://127.0.0.1:5290')
})

test('a first address, typed before any is saved, outlives the refreshes', async () => {
  saved = null
  await act(async () => root.render(<ZoomBacklog />))
  await type('http://127.0.0.1:52')
  await pass(30_000)
  expect(field().value).toBe('http://127.0.0.1:52')
})

test('a first address outlives a refresh that fails, and the one after it', async () => {
  saved = null
  await act(async () => root.render(<ZoomBacklog />))
  await type('http://127.0.0.1:52')
  const answer = server.answer
  server.answer = async () => {
    throw new Error('gateway restarting')
  }
  await pass(30_000)
  expect(document.querySelector('[role=alert]')!.textContent).toBe('gateway restarting')
  expect(field()?.value).toBe('http://127.0.0.1:52')
  server.answer = answer
  await pass(30_000)
  expect(document.querySelector('[role=alert]')).toBe(null)
  expect(field()?.value).toBe('http://127.0.0.1:52')
})

test('a first address being typed stays open when one is saved from elsewhere', async () => {
  saved = null
  await act(async () => root.render(<ZoomBacklog />))
  await type('http://127.0.0.1:52')
  saved = SAVED
  await pass(30_000)
  expect(field()?.value).toBe('http://127.0.0.1:52')
})

test('a fresh install opens on Settings, and on the products once the address is saved', async () => {
  saved = null
  await act(async () => root.render(<ZoomBacklog />))
  await type('http://127.0.0.1:5290')
  await press('Save')
  expect(field()).toBe(null)
  expect(document.body.textContent).toContain('No products yet')
})
