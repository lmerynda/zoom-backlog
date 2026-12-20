/** Pieces shared by the pages. */
import { fmtDate, fmtRelative, useNavigate } from '@kirocrew/app-sdk'
import { Badge, Btn, ContentSkeleton, EmptyState, ErrorNotice, SearchInput, Select } from '@kirocrew/app-sdk/ui'
import { SearchX } from 'lucide-react'
import type { Place } from './address'
import { type Horizon, type ItemHead, type ItemStatus, type Read, horizonLabel, horizonOrder, matches, useBacklog } from './data'
import { useOpener, usePlace } from './place'

/** A calendar day such as 2026-11-30, in the person's own format. */
export const day = (iso: string) => fmtDate(`${iso}T00:00`)
export const Muted = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-muted">{children}</span>

/** Words that open something, inside a text or a list. */
export function Open({ onClick, children, className = '' }: { onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`bg-transparent border-none p-0 text-left [overflow-wrap:anywhere] font-body cursor-pointer text-accent hover:underline focus-ring rounded ${className}`}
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

/** The one notice of a server, or a dashboard, that does not answer, or of a read that failed. What was read before stays under it. */
export function Trouble() {
  const { status, lost, retry, old: late } = useBacklog()
  const navigate = useNavigate()
  if (!lost && !status?.error) {
    if (late.size === 0) return null
    const [oldest] = [...late.values()].sort()
    return (
      <ErrorNotice
        className="mb-4"
        impact="partial"
        title="This is not up to date"
        message={`The last read failed. Below is the backlog as it was read ${fmtRelative(oldest)}. This page keeps trying.`}
        actions={<button type="button" onClick={retry}>Try again</button>}
      />
    )
  }
  const old = status?.read_at ? ` Below is the backlog as it was read ${fmtRelative(status.read_at)}.` : ''
  return (
    <ErrorNotice
      className="mb-4"
      impact={old ? 'partial' : 'blocking'}
      title={lost ? 'The dashboard is not answering' : 'The Zoom Backlog server is not answering'}
      message={(lost ? 'This page keeps trying.' : status?.error) + old}
      actions={
        <>
          <button type="button" onClick={retry}>Try again</button>
          {!lost && status?.stack && <button type="button" onClick={() => navigate(status.stack as string)}>Open Stack</button>}
        </>
      }
    />
  )
}

/** Said where it was pressed, until the next try. */
export const ChatFailed = ({ why }: { why: string | null }) =>
  why === null ? null : <ErrorNotice className="mb-4" title="The chat did not open" message={why} />

/** Shows what was read; before that its skeleton, or what went wrong. */
export function Shown<T>({ read, rows = 4, missing, children }: {
  read: Read<T>
  rows?: number
  missing?: React.ReactNode
  children: (data: T) => React.ReactNode
}) {
  const { status, retry } = useBacklog()
  if (read.error?.missing && missing) return <>{missing}</>
  if (read.data !== null) return <>{children(read.data)}</>
  if (!read.error) return <ContentSkeleton rows={rows} />
  // A server that is down has its own notice above.
  if (!status?.online) return null
  return (
    <ErrorNotice
      title="This could not be read"
      message={read.error.text}
      actions={<button type="button" onClick={retry}>Try again</button>}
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
