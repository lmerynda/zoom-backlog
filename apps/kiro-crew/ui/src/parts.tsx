/** Pieces shared by the pages. */
import { fmtDate, fmtRelative, useAppInfo, useNavigate } from '@kirocrew/app-sdk'
import { Badge, Btn, EmptyState, ErrorNotice, SearchInput, Select, Skeleton } from '@kirocrew/app-sdk/ui'
import { SearchX } from 'lucide-react'
import { type Place, addressOf } from './address'
import { type Failure, type Horizon, type ItemHead, type ItemStatus, type Read, type Status, horizonLabel, horizonOrder, matches, useBacklog } from './data'
import { clean } from './mask'
import { useOpener, usePlace } from './place'
import { thingAt } from './thing'
import type { AgentChat } from './chat'

/** A calendar day such as 2026-11-30, in the person's own format. */
export const day = (iso: string) => fmtDate(`${iso}T00:00`)
export const Muted = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-muted">{children}</span>

/** Words that open something, inside a text or a list; 24 px high at least, to be hit with a thumb. */
export function Open({ onClick, children, className = '' }: { onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-block bg-transparent border-none px-0 py-[3px] text-left [overflow-wrap:anywhere] font-body cursor-pointer text-accent hover:underline focus-ring rounded ${className}`}
    >
      {children}
    </button>
  )
}

/** A row that opens as a whole. A control inside it needs `relative`, to lie above the row's own button. */
export function Row({ label, to, className = '', children }: { label: string; to: Place; className?: string; children: React.ReactNode }) {
  const opener = useOpener(to)
  return (
    <li className={`relative flex items-center gap-3 px-3 py-2 border-t border-border first:border-t-0 hover:bg-bg-hover ${className}`}>
      <button
        type="button"
        aria-label={label}
        {...opener}
        className="absolute inset-0 cursor-pointer bg-transparent border-none p-0 focus-visible:-outline-offset-2"
      />
      {children}
    </li>
  )
}

export function StatusBadge({ status }: { status: ItemStatus }) {
  if (status === 'open') return null
  return <Badge variant={status === 'done' ? 'ok' : 'muted'}>{status === 'done' ? 'Done' : 'Dropped'}</Badge>
}

/**
 * A failure as the person reads it: what did not work, and what to do. The raw reason waits under "Details". Both are
 * masked, whoever worded them. `ask` is the request for the agent, about the place on screen. It opens a chat in place of this page, so a notice
 * beside something typed that only the page holds has none.
 */
export function Failed({ title, failure, retry, settings = false, ask, actions, impact = 'blocking', onDismiss, className = 'mb-4' }: {
  title: string
  failure: Failure
  retry?: () => void
  /** The server's address may be the cause. */
  settings?: boolean
  ask?: string
  actions?: React.ReactNode
  impact?: 'blocking' | 'partial' | 'minor'
  onDismiss?: () => void
  className?: string
}) {
  const { open, params } = usePlace()
  const { name } = useAppInfo()
  return (
    <ErrorNotice
      className={className}
      impact={impact}
      title={title}
      message={clean(failure.text)}
      askAgent={ask !== undefined}
      askAgentPrompt={ask && `${ask}\n\n${window.location.origin}${addressOf(name, thingAt(params))}`}
      onDismiss={onDismiss}
      actions={
        <>
          {retry && <button type="button" onClick={retry}>Retry</button>}
          {settings && <button type="button" onClick={() => open({ view: 'settings' })}>Settings</button>}
          {actions}
        </>
      }
      footer={failure.detail && <Raw>{failure.detail}</Raw>}
    />
  )
}

export function Label({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  if (!htmlFor) return <span className="text-[13px] font-medium text-text">{children}</span>
  return <label htmlFor={htmlFor} className="text-[13px] font-medium text-text">{children}</label>
}

export const Raw = ({ children }: { children: string }) => (
  <details className="mt-1 text-[12px]">
    <summary className="w-fit py-1 leading-4 cursor-pointer text-muted focus-ring rounded">Details</summary>
    <div className="text-text [overflow-wrap:anywhere]">{clean(children)}</div>
  </details>
)

/** The one notice of a server, or a dashboard, that does not answer, or of a read that failed. What was read before stays under it. */
export function Trouble() {
  const { status, lost, retry, old: late } = useBacklog()
  const navigate = useNavigate()
  if (!lost && !status?.error) {
    if (late.size === 0) return null
    const [oldest] = [...late.values()].sort()
    return (
      <Failed
        impact="partial"
        title="This is not up to date"
        failure={{ text: `The last read failed. Below is the backlog as it was read ${fmtRelative(oldest)}. This page keeps trying.`, detail: null }}
        retry={retry}
        ask="Zoom Backlog shows an old backlog, because it cannot read the new one. Find out why."
      />
    )
  }
  const old = status?.read_at ? ` The backlog was last read ${fmtRelative(status.read_at)}.` : ''
  const impact = old ? 'partial' : 'blocking'
  if (lost) return <Failed impact={impact} title="The dashboard is not answering" failure={{ text: `This page keeps trying.${old}`, detail: null }} retry={retry} />
  const { error, detail, stack } = status as Status
  return (
    <Failed
      impact={impact}
      title="The Zoom Backlog server is not answering"
      failure={{ text: `${error} This page keeps trying.${old}`, detail }}
      retry={retry}
      settings
      ask="The Zoom Backlog server is not answering. Find out why, and help me get it running again."
      actions={stack && <button type="button" onClick={() => navigate(stack)}>Open Stack</button>}
    />
  )
}

/**
 * Beside a list that stands without a part: the part never came. One that came before and is old now has the notice
 * of `Trouble`, and so has a server that is down.
 */
export function NotRead({ what, read, ask = true }: { what: string; read: Read<unknown>; ask?: boolean }) {
  const { status, retry } = useBacklog()
  if (read.data !== null || !read.error || !status?.online) return null
  return (
    <Failed
      className="my-3"
      impact="partial"
      title={`${what} could not be read`}
      failure={read.error}
      retry={retry}
      ask={ask ? `${what} could not be read in Zoom Backlog. Find out why, and help me fix it.` : undefined}
    />
  )
}

/** Said where it was pressed, until the next try. */
export const ChatFailed = ({ chat: { failed } }: { chat: AgentChat }) =>
  failed && <Failed title="The chat did not open" failure={failed} retry={failed.retry} />

/** Columns of cards, as many and as far apart as the dashboard draws them while it loads the page. */
export const CARDS = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3' /* class */

/**
 * What stands under the tabs until there is something to show, whichever tab it is: the picture the dashboard draws
 * while it loads this page ("layout": "cards" in app.json), at the same place, so that a reload shows one and not two.
 */
export const CardsLoading = ({ label = 'Loading' }: { label?: string }) => (
  <div role="status" aria-label={label}>
    <div className={CARDS}>
      {Array.from({ length: 6 }, (_, at) => (
        <div key={at} className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </div>
    <p className="text-[12px] text-muted m-0 mt-4">Loading Zoom Backlog…</p>
  </div>
)

/** Shows what was read; before that its skeleton, or what went wrong. */
export function Shown<T>({ what, read, loading = <CardsLoading />, missing, children }: {
  /** As a sentence begins: "The items". */
  what: string
  read: Read<T>
  /** In the shape of what will be there. */
  loading?: React.ReactNode
  missing?: React.ReactNode
  children: (data: T) => React.ReactNode
}) {
  const { status, retry } = useBacklog()
  if (read.error?.missing && missing) return <>{missing}</>
  if (read.data !== null) return <>{children(read.data)}</>
  if (!read.error) return <>{loading}</>
  // A server that is down has its own notice above.
  if (!status?.online) return null
  return (
    <Failed
      title={`${what} could not be read`}
      failure={read.error}
      retry={retry}
      ask={`${what} could not be read in Zoom Backlog. Find out why, and help me fix it.`}
    />
  )
}

// ── Finding items ───────────────────────────────────────────────────────────

const STATUSES = ['open', 'done', 'dropped', 'all']
const STATUS_LABELS = ['Open', 'Done', 'Dropped', 'Any status']

/** The search and the filters, kept in the address. `keep` says whether an item passes them. */
export function useItemFilter() {
  const { params, refine } = usePlace()
  const q = params.get('q') ?? ''
  const horizon = params.get('horizon') ?? ''
  const status = params.get('status') ?? 'open'
  const product = params.get('in') ?? ''
  return {
    q, horizon, status, product, refine,
    filtered: Boolean(q || horizon || product || status !== 'open'),
    clear: () => refine({ q: null, horizon: null, status: null, in: null }),
    keep: (item: ItemHead) =>
      (status === 'all' || item.status === status) &&
      (!horizon || item.horizon === horizon) &&
      (!product || item.productId === product) &&
      matches(q, item.title, item.summary),
  }
}
export type ItemFilter = ReturnType<typeof useItemFilter>

export function FilterBar({ filter, horizons, children }: { filter: ItemFilter; horizons: Iterable<Horizon>; children?: React.ReactNode }) {
  const options = horizonOrder(horizons)
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="flex-1 min-w-[200px]">
        <SearchInput
          value={filter.q}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => filter.refine({ q: event.target.value })}
          placeholder="Find items by title or summary"
          aria-label="Find items"
        />
      </div>
      <Select
        options={STATUSES}
        optionLabels={STATUS_LABELS}
        value={filter.status}
        onChange={(value) => filter.refine({ status: value === 'open' ? null : value })}
        aria-label="Status"
      />
      {children}
      <div className="flex-1 md:flex-initial">
        <Select
          options={options}
          optionLabels={options.map(horizonLabel)}
          value={filter.horizon}
          clearLabel="Any time"
          onChange={(value) => filter.refine({ horizon: value })}
          aria-label="When"
        />
      </div>
    </div>
  )
}

export function NothingFound({ filter }: { filter: ItemFilter }) {
  return (
    <EmptyState
      icon={<SearchX size={40} />}
      title="No items match"
      subtitle={filter.q ? `Nothing here says “${filter.q}” with these filters.` : 'Nothing here passes these filters.'}
      action={<Btn onClick={filter.clear}>Clear the search and filters</Btn>}
    />
  )
}
