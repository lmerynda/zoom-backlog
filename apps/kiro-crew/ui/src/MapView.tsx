/** The map of every product, filling the page under the tabs. Where it is stands in the address, as `at`, `in` and `cite`. */
import { useAppInfo, useTheme } from '@kirocrew/app-sdk'
import { Btn, EmptyState, Skeleton } from '@kirocrew/app-sdk/ui'
import { ArrowLeft, ChevronRight, ExternalLink, FileText, HelpCircle, Map as MapIcon, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { addressOf, usePlaceTitle } from './address'
import { type Failure, useBacklog } from './data'
import { type MapControl, MapFrame, type MapState } from './MapFrame'
import { Failed } from './parts'
import { mapReach, usePlace, useWaysOut } from './place'
import { colors, fonts } from './theme'

const WORDS = ['at', 'cite', 'in']
/** The words of a place in one order, so that equal places are equal text; the viewer writes them the same way. */
const queryOf = (params: URLSearchParams) => new URLSearchParams(WORDS.flatMap((word) => (params.get(word) ? [[word, params.get(word) as string]] : []))).toString()

/** What the frame is drawn in. Another theme is another frame, at the same place. */
function useLook(): string {
  const { mode, accent, colorTheme } = useTheme()
  const read = () => JSON.stringify([colors(), fonts()])
  const [look, setLook] = useState(read)
  useEffect(() => setLook(read()), [mode, accent, colorTheme])
  return look
}

export function MapView({ server }: { server: string }) {
  const { name } = useAppInfo()
  const { status } = useBacklog()
  const { params, open, refine } = usePlace()
  const { back } = useWaysOut()
  const control = useRef<MapControl>(null)
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([server, useLook(), attempt])
  const [said, setSaid] = useState<{ key: string; state: MapState | null; failed: Failure | null }>({ key: '', state: null, failed: null })
  // What was said of another drawing does not hold for this one.
  const { state, failed } = said.key === key ? said : { state: null, failed: null }
  const { origin } = new URL(server)
  const query = queryOf(params)
  const reach = mapReach(server)
  // Once drawn, the map stays when its server stops: it is as old as the rest of the page, and that is said above it.
  const [began, setBegan] = useState(false)
  const ready = Boolean(status?.online) || began
  useEffect(() => { if (ready) setBegan(true) }, [ready])
  const here = state?.crumbs.at(-1)
  usePlaceTitle(state && state.crumbs.length > 1 ? `${here?.title} · Map` : 'Map')

  if (reach !== 'here') {
    return (
      <div className="px-4 md:px-6 pb-8">
        <EmptyState
          icon={<MapIcon size={40} />}
          title="The map opens on the server's own machine"
          subtitle={reach === 'tab'
            ? 'This dashboard is open from another machine, and the map can only be a part of the page where the dashboard runs. It has a page of its own.'
            : `This dashboard is open from another machine, which cannot reach ${server}. Products and Items show the same backlog.`}
          action={reach === 'tab' && <Btn primary onClick={() => window.open(`${origin}/?${query}`, '_blank', 'noopener')}><ExternalLink size={14} /> Open the map in a new tab</Btn>}
        />
      </div>
    )
  }
  // Why it does not answer is said above.
  if (!ready) return status && <p className="m-0 px-4 md:px-6 text-[13px] text-muted">The map opens here once the server answers.</p>
  const product = state?.product
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-4 md:px-6 pb-2 flex items-center gap-2 min-w-0" role="toolbar" aria-label="Map">
        <Btn className="px-1.5 shrink-0" aria-label="Back" title="Back" onClick={back}><ArrowLeft size={16} /></Btn>
        <Crumbs state={state} onGo={(id) => control.current?.act('crumb', id)} />
        {product && (
          <Btn className="shrink-0" aria-label={state.item ? 'Open this item' : 'Open this product'} title={state.item ? 'Open this item' : 'Open this product'} onClick={() => open({ product, item: state.item })}>
            <FileText size={14} /> <span className="max-sm:hidden">{state.item ? 'Open this item' : 'Open this product'}</span>
          </Btn>
        )}
        <Btn className="shrink-0" aria-label="Search the map" title="Search the map" disabled={!state} onClick={() => control.current?.act('search')}><Search size={14} /></Btn>
        <Btn className="shrink-0" aria-label="Keys and colours" title="Keys and colours" disabled={!state} onClick={() => control.current?.act('help')}><HelpCircle size={14} /></Btn>
      </div>
      {failed ? (
        <div className="px-4 md:px-6">
          <Failed
            title="The map did not open"
            failure={failed}
            retry={() => setAttempt(attempt + 1)}
            settings
            ask="The map of Zoom Backlog does not open on its page in the dashboard. Find out why."
            actions={<button type="button" onClick={() => window.open(`${origin}/?${query}`, '_blank', 'noopener')}>Open in a new tab</button>}
          />
        </div>
      ) : (
        <div className="relative flex-1 min-h-0 border-t border-border overflow-hidden">
          {!state && <Drawing />}
          <MapFrame
            key={key}
            control={control}
            origin={origin}
            link={`${window.location.origin}${addressOf(name, { view: 'map' })}`}
            query={query}
            onPlace={(words, push) => {
              // Behind another page of the dashboard the address is that page's: what the map does there is no visit.
              if (window.location.pathname !== addressOf(name, {})) return false
              const place = { view: 'map', at: null, cite: null, in: null, ...Object.fromEntries(new URLSearchParams(words)) }
              if (push) open(place)
              else refine(place)
              return true
            }}
            onState={(next) => setSaid({ key, state: next, failed: null })}
            onFailed={(reason) => setSaid({ key, state: null, failed: reason === null
              ? { text: 'The Zoom Backlog server answers, but its map does not. The server may be older than this page, or be starting still. Update it, or try again.', detail: null }
              : { text: 'The map could not read the backlog from its server. Try again in a moment.', detail: reason } })}
          />
        </div>
      )}
    </div>
  )
}

/** The way down to where the map is; on a narrow page only the level above and the one open. */
function Crumbs({ state, onGo }: { state: MapState | null; onGo: (id: string) => void }) {
  const crumbs = state?.crumbs ?? []
  return (
    <nav aria-label="Where you are on the map" className="flex-1 min-w-0 flex items-center gap-1 overflow-hidden">
      {crumbs.map(({ id, title }, at) => {
        const last = at === crumbs.length - 1
        return (
          <span key={id} className={`flex items-center gap-1 min-w-0 ${at < crumbs.length - 2 ? 'max-sm:hidden' : ''}`}>
            {at > 0 && <ChevronRight size={14} className={`text-muted shrink-0 ${at === crumbs.length - 2 ? 'max-sm:hidden' : ''}`} aria-hidden="true" />}
            <button
              type="button"
              onClick={() => onGo(id)}
              aria-current={last ? 'location' : undefined}
              title={title}
              className={`min-w-0 truncate rounded-md px-1 py-1 bg-transparent border-none cursor-pointer font-body text-[13px] focus-ring ${last ? 'text-text-strong font-medium' : 'text-muted hover:text-text'}`}
            >
              {at ? title : 'All products'}
            </button>
          </span>
        )
      })}
    </nav>
  )
}

/** Cards where the map's cards will be. */
const Drawing = () => (
  <div role="status" aria-label="Opening the map" className="absolute inset-0 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 overflow-hidden">
    {Array.from({ length: 6 }, (_, at) => <Skeleton key={at} className="h-40 w-full rounded-lg" />)}
  </div>
)
