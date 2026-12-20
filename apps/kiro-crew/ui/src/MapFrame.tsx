/**
 * The map itself: the Zoom Backlog server's own viewer in a frame, drawn in the dashboard's colours and fonts, with the
 * page's controls around it. The two talk by messages (the viewer's side is `src/embed.ts` of the repository), each only
 * to the other's exact origin. The page's address names the place and its history holds the steps: the frame adds none.
 */
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { look } from './theme'

/** What the viewer says of the map, for the page's controls. `crumbs`: root first. */
export interface MapState { crumbs: { id: string; title: string }[]; product: string | null; item: string | null }
export type Act = 'search' | 'help' | 'crumb'
export interface MapControl { act: (act: Act, arg?: string) => void }

/** The viewer says it is there within a moment of its page loading; past this it is not going to draw. */
const PATIENCE = 20_000

interface Props {
  origin: string
  /** The address of the map on this page: a place's words go after it. */
  link: string
  /** The place the address names, in the viewer's words. */
  query: string
  control: Ref<MapControl>
  /** The map moved; `push`: to a place to come back from. False when the page did not take it as its address. */
  onPlace: (query: string, push: boolean) => boolean
  onState: (state: MapState) => void
  /** `reason`: what the viewer said; null when it said nothing at all. */
  onFailed: (reason: string | null) => void
}

export function MapFrame(props: Props) {
  const { origin, link, query, control } = props
  const frame = useRef<HTMLIFrameElement>(null)
  // Its first address only: from then on the frame is moved by messages.
  const [src] = useState(() => `${origin}/?embed=1${query && `&${query}`}`)
  const [drawn, setDrawn] = useState(false)
  /** The place the map and the address agree on, and how many times the page has moved the map. */
  const told = useRef(query)
  const moves = useRef(0)
  const handlers = useRef(props)
  handlers.current = props
  const post = (message: Record<string, unknown>) => frame.current?.contentWindow?.postMessage(message, origin)

  useEffect(() => {
    let over = false
    const hear = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin) return
      const message = event.data as Record<string, unknown>
      const on = handlers.current
      if (message.zoom === 'ready') {
        const theme = await look()
        if (!over) post({ zoom: 'theme', theme, link })
      } else if (message.zoom === 'place') {
        // Said before the viewer had followed the page's last move: about a place already left.
        if (message.seq !== moves.current) return
        const before = told.current
        told.current = message.query as string
        if (!on.onPlace(told.current, message.push as boolean)) told.current = before
      } else if (message.zoom === 'travel') {
        window.history.go(message.n as number)
      } else if (message.zoom === 'state') {
        setDrawn(true)
        on.onState(message.state as MapState)
      } else if (message.zoom === 'failed') {
        on.onFailed(message.reason as string)
      }
    }
    window.addEventListener('message', hear)
    return () => {
      over = true
      window.removeEventListener('message', hear)
    }
  }, [origin, link])

  useEffect(() => {
    if (drawn) return
    const timer = setTimeout(() => handlers.current.onFailed(null), PATIENCE)
    return () => clearTimeout(timer)
  }, [drawn])

  // The address moved without the map: Back, Forward, a link.
  useEffect(() => {
    if (!drawn || query === told.current) return
    told.current = query
    moves.current += 1
    post({ zoom: 'go', query, seq: moves.current })
  }, [query, drawn])

  useImperativeHandle(control, () => ({
    act: (act, arg = '') => {
      frame.current?.contentWindow?.focus()
      post({ zoom: 'do', act, arg })
    },
  }))

  return (
    <iframe
      ref={frame}
      title="Map of the backlog"
      src={src}
      className={`absolute inset-0 w-full h-full border-none ${drawn ? '' : 'opacity-0'}`}
      allow="clipboard-write"
    />
  )
}
