/** The whole page on a stand-in dashboard, and the hands of a person on it. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import ZoomBacklog from '../src/App'
import type { Status } from '../src/data'
import { startAt } from './browser'
import { discard } from '../src/material'
import { discardProduct } from '../src/NewProduct'
import { chats, said } from './sdk'

let root: Root

export function beginPage(path = '/apps/zoom-backlog'): void {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('CSS', { escape: (text: string) => text })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  document.head.append(document.createElement('title'))
  Object.assign(chats, { created: [], opened: [], handed: [], sessions: [], loading: false, refused: null })
  said.length = 0
  localStorage.clear()
  startAt(path)
  root = createRoot(document.body.appendChild(document.createElement('div')))
}

/** Another page of the dashboard comes to the front, and this one is taken down. */
export const leave = () => act(async () => {
  root.unmount()
  root = createRoot(document.body.firstElementChild as Element)
})

export function endPage(): void {
  act(() => root.unmount())
  document.body.replaceChildren()
  document.head.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const key of ['', 'atlas', 'pay', 'zolw']) discard(key)
  discardProduct()
}

/** A server's short id as the tests' backend makes it. */
export const idOf = (url: string) => [...url].reduce((sum, one) => Math.imul(sum ^ one.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5).toString(16).padStart(8, '0')
/** The key of a chat of this app about something of a server. */
export const slotOf = (about: string, url = 'http://127.0.0.1:5190') => `zoom-backlog-${idOf(url)}-${about}`
export const HERE = `server=${idOf('http://127.0.0.1:5190')}`

const withId = (now: Omit<Status, 'server_id'>): Status => ({ ...now, server_id: now.backlog_url && idOf(now.backlog_url) })
export const status = (change: Partial<Status> = {}): Status => withId({
  backlog_url: 'http://127.0.0.1:5190', online: true, error: null, detail: null, stack: null, version: 'v1', read_at: '2026-12-19T12:00:00Z', products: 1, ...change,
})

export const show = () => act(async () => root.render(<ZoomBacklog />))
export const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
export const text = () => document.body.textContent as string
/** An address of the page without the id of its server, which every one of them has. */
export const plain = (address: string, server = HERE) => {
  if (!address.startsWith('/apps/zoom-backlog') || address.startsWith('/apps/zoom-backlog-')) return address
  const [path, query = ''] = address.split('?'), names = query.split('&')
  if (names.filter((one) => one === server).length !== 1) throw new Error(`${address} does not say its server, ${server}`)
  const rest = names.filter((one) => one !== server).join('&')
  return path + (rest && `?${rest}`)
}
export const place = (server = HERE) => plain(window.location.pathname + window.location.search, server)
const named = (label: string) => (element: Element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === label
export const button = (label: string) => [...document.querySelectorAll('button')].find(named(label)) as HTMLButtonElement
export const press = (label: string) => act(async () => button(label).click())
export const field = (label: string) => [...document.querySelectorAll('input, textarea, select')].find(
  (one) => one.getAttribute('aria-label') === label || document.querySelector(`label[for="${one.id}"]`)?.textContent === label,
) as HTMLInputElement
export const fill = (label: string, value: string) =>
  act(async () => {
    const one = field(label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(one), 'value')!.set!.call(one, value)
    one.dispatchEvent(new Event(one.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
/** Back or Forward in the browser; jsdom answers a little later. */
const travel = (way: 'back' | 'forward') => () =>
  act(async () => {
    const left = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
    window.history[way]()
    await left
  })
export const goBack = travel('back')
export const goForward = travel('forward')
/** Chooses files as the file window does; each answers with its text when it is read. */
export const choose = (name: string, read: Promise<string>) =>
  act(async () => {
    const one = field('Choose a file')
    Object.defineProperty(one, 'files', { configurable: true, value: [Object.assign(new File([], name), { text: () => read })] })
    one.dispatchEvent(new Event('change', { bubbles: true }))
  })
