/**
 * What jsdom lacks of a browser: the Navigation API, on jsdom's own history (entries, the current one, and its change
 * event), and a ResizeObserver, which says once how large a thing is.
 */
import { vi } from 'vitest'

class Navigation extends EventTarget {
  list = [{ key: 'start', url: window.location.href }]
  index = 0
  get currentEntry() {
    return { ...this.list[this.index], index: this.index }
  }
  entries() {
    return this.list
  }
}

export function startAt(path: string): void {
  const { pushState, replaceState } = History.prototype
  replaceState.call(window.history, { at: 0 }, '', path)
  sessionStorage.clear()
  const navigation = new Navigation()
  const changed = () => navigation.dispatchEvent(new Event('currententrychange'))
  window.history.pushState = (_state, _title, url) => {
    navigation.index += 1
    pushState.call(window.history, { at: navigation.index }, '', url)
    navigation.list = [...navigation.list.slice(0, navigation.index), { key: crypto.randomUUID(), url: window.location.href }]
    changed()
  }
  window.history.replaceState = (_state, _title, url) => {
    replaceState.call(window.history, { at: navigation.index }, '', url)
    navigation.list[navigation.index].url = window.location.href
    changed()
  }
  window.onpopstate = (event) => {
    navigation.index = event.state.at
    changed()
  }
  vi.stubGlobal('navigation', navigation)
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly seen: () => void) {}
    observe() { this.seen() }
    disconnect() {}
  })
}
