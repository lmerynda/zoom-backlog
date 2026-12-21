/** An item or a source read in full, in a dialog over its product. Each has its own address, so one leads to the other. */
import { fmtDateTime, fmtRelative } from '@kirocrew/app-sdk'
import { Badge, Btn, EmptyState, Modal, Skeleton } from '@kirocrew/app-sdk/ui'
import { ArrowLeft, Map as MapIcon, SearchX, Sparkles } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { usePlaceTitle } from './address'
import { itemChat, useAgentChat } from './chat'
import { type Evidence, type Item, type ItemHead, type ProductState, type Source, type SourceMeta, byRank, horizonLabel, inForce, plural, steps, useBacklog, useRead } from './data'
import { blockers, heldUp, useIndex, useProductNames } from './ItemIndex'
import { clean } from './mask'
import { ChatFailed, Failed, Muted, NotRead, Open, StatusBadge, day } from './parts'
import { useDialogWays, usePlace } from './place'

const KIND_WORDS = { transcript: 'Transcript', notes: 'Notes', document: 'Document' }

export function Details({ state }: { state: ProductState }) {
  const { params, open } = usePlace()
  const { status } = useBacklog()
  const { back, close } = useDialogWays()
  const chat = useAgentChat()
  const source = state.sources.find((one) => one.id === params.get('source'))
  const item = params.has('source') ? undefined : state.items.find((one) => one.id === params.get('item'))
  const title = (source ?? item)?.title ?? 'Not found'
  usePlaceTitle(title)

  // A link inside the dialog goes away with what it opened: the text it led to takes the focus.
  const text = useRef<HTMLDivElement>(null)
  const shown = useRef(title)
  useEffect(() => {
    if (shown.current !== title) text.current?.focus()
    shown.current = title
  }, [title])

  return (
    <Modal
      open
      onClose={close}
      maxWidth={720}
      ariaLabel={title}
      title={
        <span className="flex items-center gap-2 min-w-0">
          {back && <Btn className="px-1.5 shrink-0" aria-label="Back" title="Back" onClick={back}><ArrowLeft size={14} /></Btn>}
          <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{title}</span>
        </span>
      }
      footer={item && (
        <div className="flex flex-wrap justify-end gap-2">
          <Btn disabled={!status?.online} onClick={() => open({ view: 'map', at: `i:${item.productId}:${item.id}` })}><MapIcon size={14} /> Open on the map</Btn>
          <Btn disabled={!status?.online} onClick={() => void chat.open(itemChat(state.server_id, state.product, item))}><Sparkles size={14} /> Ask the agent about it</Btn>
        </div>
      )}
    >
      <div ref={text} tabIndex={-1} className="outline-hidden [overflow-wrap:anywhere]">
        <ChatFailed chat={chat} />
        {source && <SourceText key={source.id} source={source} state={state} />}
        {item && <ItemText key={item.id} item={item} state={state} />}
      </div>
      {!source && !item && (
        <EmptyState
          icon={<SearchX size={40} />}
          title={params.has('source') ? 'This source is not there' : 'This item is not there'}
          subtitle={`${state.product.name} has nothing at this address.`}
          action={<Btn primary onClick={close}>Show {state.product.name}</Btn>}
        />
      )}
    </Modal>
  )
}

export function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="text-[12px] font-semibold text-muted m-0 mb-2">{title}</h3>
      {children}
    </section>
  )
}

// ── An item ─────────────────────────────────────────────────────────────────

const ItemText = ({ item, state }: { item: Item; state: ProductState }) => (
  <div className="text-[13px]">
    <ItemFacts item={item} state={state} />
    <Quotes item={item} state={state} />
    <Part title="What happened to it"><ItemHistory item={item} state={state} /></Part>
  </div>
)

/** Where an item stands: when, how far, what it waits for and holds up. */
export function ItemFacts({ item, state }: { item: Item; state: ProductState }) {
  const { open } = usePlace()
  const { read, index } = useIndex()
  const epic = state.items.find((one) => one.id === item.parentId)
  const parts = state.items.filter((one) => one.parentId === item.id).sort(byRank)
  const waitsFor = blockers(index, item)
  const holdsUp = heldUp(index, item)
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {item.kind === 'epic' && <Badge variant="aim">Epic</Badge>}
        <Badge variant="muted">{horizonLabel(item.horizon)}</Badge>
        <StatusBadge status={item.status} />
        {epic && <span className="text-muted">Part of <Open onClick={() => open({ product: epic.productId, item: epic.id })}>{epic.title}</Open></span>}
      </div>
      <p className="text-sm m-0 mt-3 whitespace-pre-wrap">{item.summary || <span className="text-muted">No summary.</span>}</p>
      <NotRead what="What waits for what" read={read} />
      {waitsFor.length > 0 && <Part title="Waits for"><ItemLinks items={waitsFor} here={item.productId} /></Part>}
      {holdsUp.length > 0 && <Part title="Holds up"><ItemLinks items={holdsUp} here={item.productId} /></Part>}
      {item.kind === 'epic' && <Part title={plural(parts.length, 'item')}><ItemLinks items={parts} here={item.productId} /></Part>}
    </>
  )
}

export const Quotes = ({ item, state }: { item: Item; state: ProductState }) => (
  <Part title="Where it comes from">
    {item.evidence.length === 0 && <Muted>No one is quoted for it.</Muted>}
    {item.evidence.map((one, at) => <Quote key={at} evidence={one} state={state} />)}
  </Part>
)

function ItemLinks({ items, here }: { items: ItemHead[]; here: string }) {
  const { open } = usePlace()
  const { names } = useProductNames()
  return (
    <ul className="list-none p-0 m-0 flex flex-col gap-1">
      {items.map((item) => (
        <li key={`${item.productId}/${item.id}`} className="flex flex-wrap items-baseline gap-x-2">
          <Open onClick={() => open({ product: item.productId, item: item.id })}>{item.title}</Open>
          <Muted>{horizonLabel(item.horizon)}{item.productId === here ? '' : ` · ${names.get(item.productId) ?? item.productId}`}</Muted>
          <StatusBadge status={item.status} />
        </li>
      ))}
    </ul>
  )
}

function Quote({ evidence, state }: { evidence: Evidence; state: ProductState }) {
  const { open } = usePlace()
  const source = state.sources.find((one) => one.id === evidence.sourceId) as SourceMeta
  const lines = evidence.from === evidence.to ? `line ${evidence.from}` : `lines ${evidence.from} to ${evidence.to}`
  return (
    <figure className="m-0 mb-3 pl-3 border-l-2 border-border">
      <blockquote className="m-0 whitespace-pre-wrap">{evidence.quote}</blockquote>
      <figcaption className="text-[12px] mt-1">
        <Open onClick={() => open({ product: state.product.id, source: source.id, line: `${evidence.from}-${evidence.to}` })}>
          {source.title}, {lines}
        </Open>
      </figcaption>
    </figure>
  )
}

function ItemHistory({ item, state }: { item: Item; state: ProductState }) {
  const did = state.changes.flatMap((change) => steps(change).filter((step) => step.item === item.id).map((step) => ({ change, step })))
  return (
    <ul className="list-none p-0 m-0 flex flex-col gap-2">
      {did.reverse().map(({ change, step }, at) => (
        <li key={at} className={inForce(change, state.changes) ? '' : 'opacity-60 line-through'}>
          <div>{step.text[0].toUpperCase() + step.text.slice(1)} <span className="text-[12px] text-muted" title={fmtDateTime(change.at)}>{fmtRelative(change.at)}, by {change.actor === 'groomer' ? 'the agent' : 'hand'}</span></div>
          <Muted>{change.reason}</Muted>
        </li>
      ))}
    </ul>
  )
}

// ── A source ────────────────────────────────────────────────────────────────

function SourceText({ source, state }: { source: SourceMeta; state: ProductState }) {
  const { params } = usePlace()
  const { status, retry } = useBacklog()
  const read = useRead<Source>(`/products/${encodeURIComponent(state.product.id)}/sources/${encodeURIComponent(source.id)}`)
  const [from, to = from] = (params.get('line') ?? '').split('-').map(Number)
  const came = state.items.filter((item) => item.evidence.some((one) => one.sourceId === source.id)).sort(byRank)
  return (
    <div className="text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        {!source.groomed && <Badge variant="warn">Not groomed</Badge>}
        <Muted>{KIND_WORDS[source.kind]} · {day(source.occurredOn)} · {plural(source.lineCount, 'line')}</Muted>
      </div>
      {read.data && (
        <ol className="list-none p-0 m-0 mt-3">
          {read.data.lines.map((line, at) => (
            <Line key={at} number={at + 1} marked={at + 1 >= from && at + 1 <= to} first={at + 1 === from}>{line}</Line>
          ))}
        </ol>
      )}
      {!read.data && read.error && (
        <Failed
          className="mt-3"
          title="The text could not be read"
          failure={status?.online ? read.error : { text: 'It shows here once the server answers again.', detail: null }}
          retry={retry}
          ask={`The text of “${clean(source.title)}” could not be read in Zoom Backlog. Find out why.`}
        />
      )}
      {!read.data && !read.error && (
        <div className="mt-3 flex flex-col gap-2">
          {Array.from({ length: Math.min(source.lineCount, 8) }, (_, at) => <Skeleton key={at} className="h-4 w-full" />)}
        </div>
      )}
      <Part title="What came from it">
        {came.length > 0 && <ItemLinks items={came} here={state.product.id} />}
        {came.length === 0 && <Muted>{source.groomed ? 'Nothing in it became an item.' : 'Nothing yet. Groom the product to take its items from it.'}</Muted>}
      </Part>
    </div>
  )
}

/** One numbered line. The lines an item quotes are marked, and the first of them is brought into view. */
function Line({ number, marked, first, children }: { number: number; marked: boolean; first: boolean; children: string }) {
  return (
    <li
      aria-current={marked || undefined}
      className={`flex gap-3 px-2 py-1 rounded ${marked ? 'bg-accent-subtle' : ''}`}
      ref={(node) => {
        if (!first || !node || node.dataset.seen) return
        node.dataset.seen = 'yes'
        node.scrollIntoView({ block: 'center' })
      }}
    >
      <span className="shrink-0 w-6 text-right text-[12px] text-muted tabular-nums select-none">{number}</span>
      <span className="min-w-0 whitespace-pre-wrap">{children}</span>
    </li>
  )
}
