/** The whole page on a stand-in dashboard, and the hands of a person on it. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import ZoomBacklog from '../src/App'
import type { Status } from '../src/data'
import { startAt } from './browser'
import { chats } from './sdk'

let root: Root

export function beginPage(path = '/apps/zoom-backlog'): void {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('CSS', { escape: (text: string) => text })
  document.head.append(document.createElement('title'))
  Object.assign(chats, { created: [], opened: [], sessions: [] })
  startAt(path)
  root = createRoot(document.body.appendChild(document.createElement('div')))
}

export function endPage(): void {
  act(() => root.unmount())
  document.body.replaceChildren()
  document.head.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
}

export const status = (change: Partial<Status> = {}): Status => ({
  backlog_url: 'http://127.0.0.1:5190', online: true, error: null, stack: null, version: 'v1', read_at: '2026-12-19T12:00:00Z', products: 1, ...change,
})

export const show = () => act(async () => root.render(<ZoomBacklog />))
export const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
export const text = () => document.body.textContent as string
export const place = () => window.location.pathname + window.location.search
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
/** Back in the browser; jsdom answers a little later. */
export const goBack = () =>
  act(async () => {
    const left = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
    window.history.back()
    await left
  })
