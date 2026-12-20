/**
 * The places of this app and the way between them. Every one is an address:
 *
 *   ?view=items|settings          &q= &horizon= &status= &in=<product>   (filters of the item list)
 *   ?product=<id>                 &tab=material|changes &pass=<run>      (&q= &horizon= &status=)
 *   ?product=<id>&item=<id>       an item, read in a dialog over its product
 *   ?product=<id>&source=<id>     a source, with &line=<from>-<to> marked
 */
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { type Address, type Place, addressOf } from './address'
import { useBacklog } from './data'

export const PlaceContext = createContext<Address | null>(null)
/** The one `useAddress` of the page: a second one, mounted later, would restore the last place again. */
export const usePlace = () => useContext(PlaceContext) as Address

interface Entry { key: string; url: string }
const visited = () => {
  const { navigation } = window as unknown as { navigation: { entries: () => Entry[]; currentEntry: Entry & { index: number } } }
  return { entries: navigation.entries(), at: navigation.currentEntry.index, key: navigation.currentEntry.key }
}
const ours = (entry: Entry | undefined) => entry !== undefined && new URL(entry.url).pathname === window.location.pathname
const isDialog = (entry: Entry) => /[?&](item|source)=/.test(new URL(entry.url).search)

/** How a dialog goes away: one step back to the dialog it was opened from, or closed, to the page it was opened over. */
export function useDialogWays(): { back: (() => void) | null; close: () => void } {
  const { refine } = usePlace()
  const { entries, at } = visited()
  const nested = ours(entries[at - 1]) && isDialog(entries[at - 1])
  return {
    back: nested ? () => window.history.back() : null,
    close: () => {
      let under = at - 1
      while (ours(entries[under]) && isDialog(entries[under])) under -= 1
      if (ours(entries[under])) window.history.go(under - at)
      else refine({ item: null, source: null, line: null })
    },
  }
}

/** What a row or a card that opens `place` needs. Coming back, `Body` puts the focus on it again. */
export function useOpener(place: Place) {
  const { open } = usePlace()
  const { read } = useBacklog()
  const row = addressOf('', place)
  return {
    'data-row': row,
    onClick: () => {
      read.set(`row ${visited().key}`, row)
      open(place)
    },
  }
}

/** A state that is the place's own, such as how much of a list is shown: coming back in the history finds it again. */
export function useKept<T>(name: string, start: T): [T, (value: T) => void] {
  const { read } = useBacklog()
  const [value, set] = useState(() => (read.get(`${name} ${visited().key}`) as T | undefined) ?? start)
  return [value, (next) => {
    read.set(`${name} ${visited().key}`, next)
    set(next)
  }]
}

/** The scrolling part of a page. Coming back to a place in the history finds it where it was left. */
export function Body({ children }: { children: React.ReactNode }) {
  const { read } = useBacklog()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current as HTMLDivElement
    const { key } = visited()
    box.scrollTop = (read.get(`scroll ${key}`) as number | undefined) ?? 0
    const row = read.get(`row ${key}`) as string | undefined
    if (row) box.querySelector<HTMLElement>(`[data-row="${CSS.escape(row)}"]`)?.focus({ preventScroll: true })
  }, [read])
  return (
    <div
      ref={ref}
      onScroll={(event) => read.set(`scroll ${visited().key}`, event.currentTarget.scrollTop)}
      className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 pb-8"
    >
      {children}
    </div>
  )
}

const isLoopback = (host: string) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(host)
/** The map opened at a card; null when the server is known by an address that only its own machine can reach. */
export function mapUrl(server: string, card: string, dashboard = window.location.hostname): string | null {
  return isLoopback(new URL(server).hostname) && !isLoopback(dashboard) ? null : `${server}/?at=${encodeURIComponent(card)}`
}
