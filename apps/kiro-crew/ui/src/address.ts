/**
 * The page's address: which place of this app is open, kept in the query string of
 * `/apps/<name>` so that Back, reload, links and notifications lead to it.
 * The address is the only copy of that state; nothing mirrors it in `useState`.
 */
import { useAppInfo, useNavigate } from '@kirocrew/app-sdk'
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'

export type Place = Record<string, string | null | undefined>

/** The address of a place, such as `/apps/zoom-backlog?product=atlas`. Empty values are left out. */
export function addressOf(app: string, place: Place): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(place)) if (value) query.set(key, value)
  const text = query.toString()
  return `/apps/${app}${text ? `?${text}` : ''}`
}

// One event for every way an address changes: the host's router, replaceState, Back and Forward.
const subscribe = (changed: () => void) => {
  const { navigation } = window as unknown as { navigation: EventTarget }
  navigation.addEventListener('currententrychange', changed)
  return () => navigation.removeEventListener('currententrychange', changed)
}

export interface Address {
  params: URLSearchParams
  /** Opens a place: a new history entry, so Back returns here. */
  open: (place: Place) => void
  /** Changes a detail of this place (a filter, a sub-tab) without a new history entry. */
  refine: (change: Place) => void
}

export function useAddress(): Address {
  const { name } = useAppInfo()
  const navigate = useNavigate()
  const home = `/apps/${name}`
  const memory = `${name}:last-place`
  // While another page is in front, the address is that page's: keep the last one of ours.
  const last = useRef<string | null>(null)
  if (last.current === null) last.current = window.location.pathname === home ? window.location.search : ''
  const search = useSyncExternalStore(subscribe, () => {
    if (window.location.pathname === home) last.current = window.location.search
    return last.current as string
  })

  // Opened without a place, from the sidebar: go back to the last one of this browser tab.
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current) return
    restored.current = true
    const saved = sessionStorage.getItem(memory)
    if (saved && window.location.pathname === home && !window.location.search) {
      window.history.replaceState(window.history.state, '', home + saved)
    }
  }, [home, memory])
  useEffect(() => {
    if (restored.current && window.location.pathname === home) sessionStorage.setItem(memory, window.location.search)
  }, [search, home, memory])

  const params = useMemo(() => new URLSearchParams(search), [search])
  const open = useCallback((place: Place) => {
    const target = addressOf(name, place)
    if (target !== window.location.pathname + window.location.search) navigate(target)
  }, [name, navigate])
  const refine = useCallback((change: Place) => {
    // A name that stands there twice counts as the page reads it: its first value.
    const now = new URLSearchParams(window.location.search)
    const next: Place = Object.fromEntries([...now.keys()].map((key) => [key, now.get(key)]))
    window.history.replaceState(window.history.state, '', addressOf(name, { ...next, ...change }))
  }, [name])
  return { params, open, refine }
}

/** Names the open place in the browser tab: "Atlas Search · Zoom Backlog — Kiro Crew". */
export function usePlaceTitle(place: string | null): void {
  useEffect(() => {
    if (!place) return
    const mark = `${place} · `
    // The dashboard writes the title too, with its count of waiting items in front: "(2) Zoom Backlog — …".
    const name = () => {
      const [, count = '', rest] = /^(\(\d+\) )?(.*)$/s.exec(document.title) as RegExpExecArray
      if (!rest.startsWith(mark)) document.title = count + mark + rest
    }
    name()
    const watcher = new MutationObserver(name)
    watcher.observe(document.querySelector('title') as Element, { childList: true })
    return () => {
      watcher.disconnect()
      document.title = document.title.replace(mark, '')
    }
  }, [place])
}
