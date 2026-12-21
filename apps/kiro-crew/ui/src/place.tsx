/**
 * The places of this app and the way between them. Every one is an address:
 *
 *   ?view=items|settings          &q= &horizon= &status= &in=<product>   (filters of the item list)
 *   ?view=map                     &at= &in= &cite=    (where the map is, in its own words)
 *   ?product=<id>                 &tab=material|changes &pass=<run>      (&q= &horizon= &status=)
 *   ?product=<id>&item=<id>       an item, read in a dialog over its product
 *   ?product=<id>&source=<id>     a source, with &line=<from>-<to> marked
 *
 * Each also says which server it is of: &server= its short id (`server_id` in backend/settings.py). The page adds it to
 * the address of what it opens, and says so when a link is of another server than the one it follows.
 *
 * Every place a person opens, a tab too, is a step in the browser's history. Filters change the step they are in.
 */
import { useAppInfo } from '@kirocrew/app-sdk'
import { SegmentedControl, Skeleton } from '@kirocrew/app-sdk/ui'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type Address, type Place, addressOf } from './address'
import { namesThing } from './thing'

export const PlaceContext = createContext<Address | null>(null)
/** The one `useAddress` of the page: a second one, mounted later, would restore the last place again. */
export const usePlace = () => useContext(PlaceContext) as Address

/**
 * The page's address, every one with the id of `server`, the one the page follows (null: none, or not known yet).
 * `elsewhere`: it names something of another server. A page that is open when the server is changed goes with it, and
 * with it what is being written there.
 */
export function useServersAddress(address: Address, server: string | null): Address & { elsewhere: boolean } {
  const { name } = useAppInfo()
  const { params, refine } = address
  const said = params.get('server')
  const before = useRef(server)
  const moved = said !== null && said === before.current
  const elsewhere = Boolean(server && said && said !== server) && !moved && namesThing(params)
  useEffect(() => {
    // Behind another page of the dashboard the address is that page's.
    if (server && said !== server && !elsewhere && window.location.pathname === addressOf(name, {})) refine({ server })
    before.current = server
  }, [server, said, elsewhere, name, refine])
  return { ...address, open: (place) => address.open({ ...place, server }), elsewhere }
}

interface Entry { key: string; url: string }
const visited = () => {
  const { navigation } = window as unknown as { navigation: { entries: () => Entry[]; currentEntry: Entry & { index: number } } }
  return { entries: navigation.entries(), at: navigation.currentEntry.index, key: navigation.currentEntry.key }
}
const ours = (entry: Entry | undefined) => entry !== undefined && new URL(entry.url).pathname === window.location.pathname
const isDialog = (entry: Entry) => /[?&](item|source)=/.test(new URL(entry.url).search)

/** `list`: to the products, in place of this step. `back`: where the person came from, or the list when that was not in this app. */
export function useWaysOut(): { back: () => void; list: () => void } {
  const { params, refine } = usePlace()
  const list = () => refine(Object.fromEntries([...params.keys()].map((key) => [key, null])))
  return {
    list,
    back: () => {
      const { entries, at } = visited()
      if (ours(entries[at - 1])) window.history.back()
      else list()
    },
  }
}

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

/** What a place in the history remembers, kept for this browser tab so that a reload does not lose it. */
interface Left { row?: string; scroll?: number; own?: Record<string, unknown> }
const nameOf = (key: string) => `zoom-backlog.place.${key}`
const leftAt = (key: string): Left => JSON.parse(sessionStorage.getItem(nameOf(key)) ?? '{}') as Left
const remember = (change: Left) => {
  const { key } = visited()
  try {
    sessionStorage.setItem(nameOf(key), JSON.stringify({ ...leftAt(key), ...change }))
  } catch {
    // The browser's store is full: coming back starts at the top.
  }
}

/** What a row or a card that opens `place` needs. Coming back, `Body` puts the focus on it again. */
export function useOpener(place: Place) {
  const { open } = usePlace()
  const row = addressOf('', place)
  return {
    'data-row': row,
    onClick: () => {
      remember({ row })
      open(place)
    },
  }
}

/** A state that is the place's own, such as how much of a list is shown: coming back in the history finds it again. */
export function useKept<T>(name: string, start: T): [T, (value: T) => void] {
  const [value, set] = useState(() => (leftAt(visited().key).own?.[name] as T | undefined) ?? start)
  return [value, (next) => {
    remember({ own: { ...leftAt(visited().key).own, [name]: next } })
    set(next)
  }]
}

const PHONE = '(max-width: 639.98px)'
/** Whether the window is as narrow as a phone, where `max-sm:` holds. */
export const useNarrow = (): boolean => useSyncExternalStore((changed) => {
  const list = window.matchMedia(PHONE)
  list.addEventListener('change', changed)
  return () => list.removeEventListener('change', changed)
}, () => window.matchMedia(PHONE).matches)

/**
 * The tabs of a page, above its scrolling part: they stay in sight, and keep the focus when one is pressed. They
 * and the room below them are as high as in the dashboard's own picture of the loading page.
 */
const Tabs = ({ children }: { children: React.ReactNode }) => (
  <div className="shrink-0 px-4 md:px-6 mb-4 flex flex-wrap items-center gap-3">{children}</div>
)

interface View { key: string; label: string; icon: React.ReactNode; count?: number }
/**
 * The tabs that lead between the views of a page, always on one line. Where they do not fit on it in full, `tight` says
 * what goes: the `names` of all but the one that is open, or the `pictures`. It is measured, because their width is the
 * dashboard's font and the counts in them.
 */
export function ViewTabs({ views, value, onChange, ariaLabel, tight }: {
  views: View[]; value: string; onChange: (key: string) => void; ariaLabel: string; tight: 'names' | 'pictures'
}) {
  const line = useRef<HTMLDivElement>(null)
  // The room that was not enough for them in full; null while it is.
  const [short, setShort] = useState<number | null>(null)
  const seen = useRef(short)
  seen.current = short
  useLayoutEffect(() => {
    const box = line.current as HTMLDivElement
    const measure = () => {
      const room = box.clientWidth
      if (seen.current !== null) {
        if (room > seen.current) setShort(null) // in full again, which is measured as it comes
        return
      }
      const tabs = [...box.querySelectorAll('button')]
      if (tabs[tabs.length - 1].offsetTop > tabs[0].offsetTop) setShort(room)
    }
    measure() // before the paint: tabs on two lines are never seen
    const watch = new ResizeObserver(measure)
    watch.observe(box)
    watch.observe(box.firstElementChild as Element)
    return () => watch.disconnect()
  }, [])
  const full = short === null
  return (
    <Tabs>
      <div ref={line} className="flex w-full min-w-0">
        <SegmentedControl
          segments={full || tight === 'names' ? views : views.map((view) => ({ ...view, icon: undefined }))}
          value={value}
          onChange={onChange}
          ariaLabel={ariaLabel}
          wrap="hug"
          collapse={false}
          compact={!full && tight === 'names'}
        />
      </div>
    </Tabs>
  )
}

/** The tabs of a page that has yet to be read: a bar over the box of one, which is as high as they will be. */
export const TabsLoading = () => (
  <Tabs>
    <div className="relative w-full max-w-xs" aria-hidden="true">
      <div className="rounded-lg border border-transparent p-0.5"><div className="px-2.5 py-1.5 text-[12px] font-medium">{'\u00a0'}</div></div>
      <Skeleton className="absolute inset-0" />
    </div>
  </Tabs>
)

/** The buttons of a page on a phone, at its lower edge: in the header they would push the page down as they come. */
export const Actions = ({ children }: { children: React.ReactNode }) => (
  <div role="toolbar" aria-label="Actions" className="shrink-0 border-t border-border px-4 py-2 flex flex-wrap items-center gap-2.5">{children}</div>
)

/**
 * The scrolling part of a page. Coming back to a place in the history finds it where it was left: at once, or after a
 * reload when its rows arrive, unless the person did something first.
 */
export function Body({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current as HTMLDivElement
    const { row, scroll = 0 } = leftAt(visited().key)
    /** Puts back what can be put back by now, and says whether that was all. */
    const back = () => {
      box.scrollTop = scroll
      if (!row) return box.scrollTop >= scroll - 1
      const found = box.querySelector<HTMLElement>(`[data-row="${CSS.escape(row)}"]`)
      found?.focus({ preventScroll: true })
      return Boolean(found)
    }
    if (back()) return
    const waiting = new MutationObserver(() => { if (back()) stop() })
    const acts = ['pointerdown', 'keydown', 'wheel'] as const
    const stop = () => {
      waiting.disconnect()
      acts.forEach((one) => window.removeEventListener(one, stop, true))
    }
    waiting.observe(box, { childList: true, subtree: true })
    acts.forEach((one) => window.addEventListener(one, stop, true))
    return stop
  }, [])
  return (
    <div
      ref={ref}
      onScroll={(event) => remember({ scroll: event.currentTarget.scrollTop })}
      className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 pb-8"
    >
      {children}
    </div>
  )
}

const isLoopback = (host: string) => /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(host)
/**
 * Where the map can be shown: `here`, in the page; in a `tab` of its own, when the dashboard is open from another
 * machine, since the viewer answers only to a page of its own; `nowhere`, when that machine cannot reach the server either.
 */
export function mapReach(server: string, dashboard = window.location.hostname): 'here' | 'tab' | 'nowhere' {
  if (isLoopback(dashboard)) return 'here'
  return isLoopback(new URL(server).hostname) ? 'nowhere' : 'tab'
}
