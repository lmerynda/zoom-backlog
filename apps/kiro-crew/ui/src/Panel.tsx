/**
 * The Zoom Backlog tab beside a chat (`contributes.panelTabs[]`): the product, the item or the backlog this chat is
 * about, to glance at while the agent works on it. Everything in it opens in full on the app's own page.
 * The dashboard renders the default export and says which chat it is in.
 */
import { fmtRelative, useAppInfo, useNavigate } from '@kirocrew/app-sdk'
import { Badge, Btn, ContentSkeleton, EmptyState, SearchInput } from '@kirocrew/app-sdk/ui'
import { ArrowUpRight, Layers, ListTodo, SearchX, Settings as Gear, Unplug } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { type Address, type Place, addressOf } from './address'
import { type Subject, type Thing, markOf, subjectOf } from './chat'
import {
  BacklogContext, type ItemHead, type Pass, type Plan, type ProductState, type ProductSummary, type SourceMeta,
  byRank, horizonLabel, inForce, useBacklog, matches, passes, plural, steps, tally, today, useFollowing, useRead,
} from './data'
import { ItemFacts, Part, Quotes } from './Details'
import { openBlockers, useIndex, useProductNames } from './ItemIndex'
import { Muted, NotRead, Open, Shown, Trouble, day } from './parts'
import { PlaceContext, usePlace } from './place'

/** `sessionKey` is empty, and `slotKey` null, in a chat that is not this app's own. */
interface Chat { sessionKey: string; slotKey: string | null }

/** A pass younger than this is what the person is watching: it comes first, step by step. */
const FRESH_MS = 60 * 60_000
/** How much of a list is a glance; the rest is on the page. */
const FEW = 6

export default function BacklogPanel({ session: { sessionKey, slotKey } }: { session: Chat }) {
  const backlog = useFollowing()
  const own = useMemo(() => (slotKey ? subjectOf(slotKey) : null), [slotKey])
  return (
    <BacklogContext.Provider value={backlog}>
      {own ? <Frame about={own}><Beside about={own} choice={null} /></Frame> : <AnyChat key={sessionKey} sessionKey={sessionKey} />}
    </BacklogContext.Provider>
  )
}

/** A chat that is not this app's own: what the person said it is about, or the product its agent has groomed since. */
function AnyChat({ sessionKey }: { sessionKey: string }) {
  const [picked, pick] = usePicked(sessionKey)
  const [changing, setChanging] = useState(false)
  const { data: products } = useRead<ProductSummary[]>('/products')
  const { status } = useBacklog()
  const here = status?.server_id ?? ''
  const { about, since } = picked ?? { about: undefined, since: '' }
  const mark = markOf(sessionKey)
  const choice: Choosing = {
    change: () => setChanging(true),
    forget: () => pick({ about: null, since }),
  }
  return (
    <Frame about={changing ? null : about ?? null}>
      {mark && <News mark={mark} since={since} show={pick} />}
      {about && !changing ? <Beside key={JSON.stringify(about)} about={about} choice={choice} /> : (
        <>
          {about === null && <p role="status" className="m-0 mb-3 text-muted">What this tab showed is not in the backlog any more.</p>}
          <Pick
            onPick={(thing) => { pick({ about: { server: here, thing }, since: latest(products) }); setChanging(false) }}
            onCancel={about ? () => setChanging(false) : null}
          />
        </>
      )}
    </Frame>
  )
}

/** The server's notice, then `children` once there is a server to show something of. */
function Frame({ about, children }: { about: Subject | null; children: React.ReactNode }) {
  const { status, lost } = useBacklog()
  return (
    <Around about={about}>
      <div className="h-full overflow-y-auto p-3 text-[13px] [overflow-wrap:anywhere]">
        <Trouble />
        {!status && !lost && <ContentSkeleton rows={6} />}
        {status && !status.backlog_url && <Unconnected />}
        {status?.backlog_url && children}
      </div>
    </Around>
  )
}

/** The links of the app's pages, as they work beside a chat: they lead to the page. */
function Around({ about, children }: { about: Subject | null; children: React.ReactNode }) {
  const { name } = useAppInfo()
  const navigate = useNavigate()
  const { status } = useBacklog()
  const server = status?.server_id
  // A request for the agent names the thing on screen: none of another server's is.
  const { product, item } = about && about.server === server ? about.thing : ({} as Thing)
  const place = useMemo((): Address => {
    const open = (to: Place) => navigate(addressOf(name, { ...to, server }))
    return { params: new URLSearchParams(addressOf('', { product, item, server }).split('?')[1]), open, refine: open }
  }, [name, navigate, product, item, server])
  return <PlaceContext.Provider value={place}>{children}</PlaceContext.Provider>
}

/**
 * `since`: the latest change of the backlog at that time, by its server's clock. What the agent does later is news. It
 * stays when the thing turns out to be gone (null), so that no older pass comes back in its place.
 */
interface Picked { about: Subject | null; since: string }
/** For a chat whose thing is picked: to pick another one, and to forget one that is gone. */
interface Choosing { change: () => void; forget: () => void }

const latest = (products: ProductSummary[] | null) => (products ?? []).reduce((found, { lastChangeAt }) => (lastChangeAt && lastChangeAt > found ? lastChangeAt : found), '')

/**
 * What this chat is about, kept in this browser, where every window of the chat reads it. A chat not begun yet has no
 * name to keep it under.
 */
function usePicked(sessionKey: string): [Picked | null, (picked: Picked) => void] {
  const name = sessionKey && `zoom-backlog.chat.${sessionKey}`
  // What the store has no place for: it is asked again after a reload.
  const [unkept, setUnkept] = useState<string | null>(null)
  const kept = useSyncExternalStore(onStored, () => name && localStorage.getItem(name))
  const raw = unkept ?? kept
  const picked = useMemo(() => {
    try {
      const { about, since } = JSON.parse(raw || '{}') as Partial<Picked>
      return about !== undefined && since !== undefined ? { about, since } : null
    } catch {
      return null // not written by this page: asked again
    }
  }, [raw])
  const pick = useCallback((next: Picked) => {
    const text = JSON.stringify(next)
    setUnkept(null)
    try {
      if (name) localStorage.setItem(name, text)
      else setUnkept(text)
    } catch {
      setUnkept(text)
    }
    window.dispatchEvent(new Event(STORED))
  }, [name])
  return [picked, pick]
}
/** The browser tells the other windows of a change (`storage`), never the one that made it. */
const STORED = 'zoom-backlog:stored'
const onStored = (changed: () => void) => {
  for (const event of ['storage', STORED]) window.addEventListener(event, changed)
  return () => { for (const event of ['storage', STORED]) window.removeEventListener(event, changed) }
}

/** Brings a product to the front when the agent of this chat, known by its `mark`, begins a pass on it after `since`. */
function News({ mark, since, show }: { mark: string; since: string; show: (picked: Picked) => void }) {
  const { data: newest } = useRead<{ product: string; at: string } | null>(`/passes/${mark}`)
  const server = useBacklog().status?.server_id
  useEffect(() => {
    if (server && newest && newest.at > since) show({ about: { server, thing: { product: newest.product } }, since: newest.at })
  }, [server, newest, since, show])
  return null
}

function Beside({ about: { server, thing }, choice }: { about: Subject; choice: Choosing | null }) {
  const { status } = useBacklog()
  const onChange = choice && choice.change
  if (server !== status?.server_id) return <Elsewhere onChange={onChange} />
  if (!thing.product) return <Everything onChange={onChange} />
  return <InProduct product={thing.product} item={thing.item} onChange={onChange} onGone={choice && choice.forget} />
}

/** The chat is about something of a server that is not followed now. What this one has of the same name is something else. */
function Elsewhere({ onChange }: { onChange: (() => void) | null }) {
  const { status } = useBacklog()
  const { open } = usePlace()
  return (
    <EmptyState
      icon={<Unplug size={28} />}
      title="This chat is about another Zoom Backlog server"
      subtitle={`This tab follows ${status?.backlog_url} now. Put the address of the other server in Settings to see what the chat is about.`}
      action={
        <span className="flex flex-wrap justify-center gap-2">
          {onChange && <Btn onClick={onChange}>Change</Btn>}
          <Btn onClick={() => open({ view: 'settings' })}><Gear size={14} /> Settings</Btn>
        </span>
      }
    />
  )
}

/** The name of the thing, which opens it in full. */
function Head({ kind, name, to, onChange }: { kind: string; name: string; to: Place; onChange: (() => void) | null }) {
  const { open } = usePlace()
  return (
    <header className="mb-3 flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <Muted>{kind}</Muted>
        <h2 className="text-[15px] font-semibold text-text-strong m-0">{name}</h2>
      </div>
      {onChange && <Btn onClick={onChange}>Change</Btn>}
      <Btn onClick={() => open(to)}><ArrowUpRight size={14} /> Open</Btn>
    </header>
  )
}

function InProduct({ product, item: wanted, onChange, onGone }: { product: string; item?: string; onChange: (() => void) | null; onGone: (() => void) | null }) {
  const read = useRead<ProductState>(`/products/${encodeURIComponent(product)}`)
  const isGone = read.error ? read.error.missing : Boolean(read.data && wanted && !read.data.items.some(({ id }) => id === wanted))
  useEffect(() => { if (isGone) onGone?.() }, [isGone]) // once: it is the picker's turn then
  const gone = (
    <EmptyState
      icon={<SearchX size={28} />}
      title={wanted ? 'This item is not there' : 'This product is not there'}
      subtitle="The server this page follows has nothing of that name."
    />
  )
  return (
    <Shown what={wanted ? 'The item' : 'The product'} read={read} loading={<ContentSkeleton rows={6} />} missing={gone}>
      {(state) => {
        if (!wanted) return <ProductGlance state={state} onChange={onChange} />
        const item = state.items.find((one) => one.id === wanted)
        if (!item) return gone
        return (
          <section aria-label={item.title}>
            <Head kind={`${item.kind === 'epic' ? 'Epic' : 'Item'} in ${state.product.name}`} name={item.title} to={{ product, item: item.id }} onChange={onChange} />
            <ItemFacts item={item} state={state} />
            <Quotes item={item} state={state} />
          </section>
        )
      }}
    </Shown>
  )
}

function ProductGlance({ state, onChange }: { state: ProductState; onChange: (() => void) | null }) {
  const { product, plans, items, sources } = state
  const { read, index } = useIndex()
  const { open } = usePlace()
  const week = items.filter((item) => item.kind === 'item' && item.horizon === 'week' && item.status === 'open').sort(byRank)
  const fresh = sources.filter((source) => !source.groomed)
  const pass = passes(state.changes).find((one) => one.actor === 'groomer')
  const watched = pass && Date.now() - Date.parse(pass.changes[0].at) < FRESH_MS
  return (
    <section aria-label={product.name}>
      <Head kind="Product" name={product.name} to={{ product: product.id }} onChange={onChange} />
      {watched && <Grooming state={state} pass={pass} whole />}
      <Goal title="This week" plan={plans.week} />
      {week.length > 0 && (
        <ul className="list-none p-0 m-0 mt-1 flex flex-col" aria-label="Open this week">
          {week.slice(0, FEW).map((item) => {
            const waits = openBlockers(index, item).length
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-2">
                <Open onClick={() => open({ product: product.id, item: item.id })}>{item.title}</Open>
                {waits > 0 && <Badge variant="warn">Waits for {waits}</Badge>}
              </li>
            )
          })}
        </ul>
      )}
      {week.length > FEW && <Open className="text-[12px]" onClick={() => open({ product: product.id, horizon: 'week' })}>All {week.length} open this week</Open>}
      {week.length > 0 && <NotRead what="What waits for what" read={read} />}
      <Goal title="This month" plan={plans.month} />
      <Waiting sources={fresh} product={product.id} />
      {pass && !watched && <Grooming state={state} pass={pass} whole={false} />}
    </section>
  )
}

function Goal({ title, plan }: { title: string; plan: Plan | null }) {
  return (
    <Part title={title}>
      <p className="m-0">{plan ? plan.goal : <span className="text-muted">No goal yet.</span>}</p>
      {plan && plan.to < today() && <span className="inline-block mt-1"><Badge variant="warn">Plan has ended</Badge></span>}
    </Part>
  )
}

/** Material the agent has not read yet. */
function Waiting({ sources, product }: { sources: SourceMeta[]; product: string }) {
  const { open } = usePlace()
  if (sources.length === 0) return null
  return (
    <Part title={`${plural(sources.length, 'source')} to groom`}>
      <ul className="list-none p-0 m-0">
        {sources.slice(0, FEW).map((source) => (
          <li key={source.id}><Open onClick={() => open({ product, source: source.id })}>{source.title}</Open> <Muted>{day(source.occurredOn)}</Muted></li>
        ))}
      </ul>
      {sources.length > FEW && <Open className="text-[12px]" onClick={() => open({ product, tab: 'material' })}>All {sources.length}</Open>}
    </Part>
  )
}

/** The agent's latest pass, which grows while it works; `whole`: with its latest steps. */
function Grooming({ state, pass, whole }: { state: ProductState; pass: Pass; whole: boolean }) {
  const { open } = usePlace()
  const { product, changes } = state
  const titles = new Map([...state.items, ...state.sources].map((thing) => [thing.id, thing.title]))
  const held = pass.changes.filter((change) => inForce(change, changes))
  const did = held.flatMap((change) => steps(change).map((step) => ({ step, key: `${change.seq} ${step.item ?? step.source ?? step.text}` })))
  const done = tally(held)
  return (
    <Part title="Last grooming">
      <p className="m-0 mb-1">{fmtRelative(pass.changes[0].at)}{done && ` · ${done}`}</p>
      {whole && <ul className="list-none p-0 m-0" aria-live="polite">
        {did.slice(0, FEW).map(({ step: { item, source, text }, key }) => (
          <li key={key} className="text-[12px] text-muted">
            {(item ?? source) && <><Open onClick={() => open({ product: product.id, item, source })}>{titles.get((item ?? source) as string)}</Open>{' '}</>}
            {text}
          </li>
        ))}
      </ul>}
      <Open className="text-[12px]" onClick={() => open({ product: product.id, tab: 'changes', pass: pass.run })}>{whole && did.length > FEW ? `All ${did.length} steps` : 'See the changes'}</Open>
    </Part>
  )
}

/** The products, the one that changed last first. */
function Everything({ onChange }: { onChange: (() => void) | null }) {
  const { open } = usePlace()
  const read = useRead<ProductSummary[]>('/products')
  return (
    <section aria-label="All products">
      <Head kind="Backlog" name="All products" to={{ view: 'products' }} onChange={onChange} />
      <Shown what="The products" read={read} loading={<ContentSkeleton rows={6} />}>
        {(list) => list.length === 0 ? (
          <EmptyState icon={<ListTodo size={28} />} title="No products yet" subtitle="Start the first one on the Zoom Backlog page." />
        ) : (
          <ul className="list-none p-0 m-0">
            {[...list].sort((a, b) => (b.lastChangeAt ?? '').localeCompare(a.lastChangeAt ?? '')).map(({ product, weekGoal, ungroomedSources: fresh }) => (
              <li key={product.id} className="py-2 border-t border-border">
                <div className="flex flex-wrap items-center gap-x-2">
                  <Open onClick={() => open({ product: product.id })}>{product.name}</Open>
                  {fresh > 0 && <Badge variant="warn">{plural(fresh, 'source')} to groom</Badge>}
                </div>
                <Muted>{weekGoal ?? 'No goal for this week yet'}</Muted>
              </li>
            ))}
          </ul>
        )}
      </Shown>
    </section>
  )
}

/** Any other chat: the person says what it is about. Items show once there is something to look for. */
function Pick({ onPick, onCancel }: { onPick: (thing: Thing) => void; onCancel: (() => void) | null }) {
  const [find, setFind] = useState('')
  const products = useRead<ProductSummary[]>('/products')
  const { read: items } = useIndex()
  const { names } = useProductNames()
  const q = find.trim()
  const found = q ? (items.data ?? []).filter((item) => matches(q, item.title)).sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')) : []
  return (
    <section aria-label="What is this chat about?">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-text-strong m-0">What is this chat about?</h2>
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </div>
      <Shown what="The products" read={products} loading={<ContentSkeleton rows={5} />}>
        {(list) => {
          const named = list.filter(({ product }) => matches(q, product.name))
          if (list.length === 0) return <EmptyState icon={<ListTodo size={28} />} title="No products yet" subtitle="Start the first one on the Zoom Backlog page." />
          return (
            <>
              <SearchInput aria-label="Find a product or an item" placeholder="Find a product or an item" value={find} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setFind(event.target.value)} />
              <ul className="list-none p-0 m-0 mt-2">
                {!q && <Choice icon={<ListTodo size={14} />} name="All products" onPick={() => onPick({})} />}
                {named.map(({ product }) => <Choice key={product.id} icon={<ListTodo size={14} />} name={product.name} onPick={() => onPick({ product: product.id })} />)}
                {found.slice(0, 20).map((item) => (
                  <Choice key={`${item.productId}/${item.id}`} icon={<Layers size={14} />} name={item.title} about={about(item, names)} onPick={() => onPick({ product: item.productId, item: item.id })} />
                ))}
              </ul>
              {found.length > 20 && <Muted>{found.length - 20} more items match. Write another word.</Muted>}
              {q && <NotRead what="The items" read={items} />}
              {q && items.data && named.length + found.length === 0 && <p className="text-muted m-0">No product and no item is called “{q}”.</p>}
            </>
          )
        }}
      </Shown>
    </section>
  )
}
const about = (item: ItemHead, names: Map<string, string>) =>
  [names.get(item.productId) ?? item.productId, item.status === 'open' ? horizonLabel(item.horizon) : item.status === 'done' ? 'Done' : 'Dropped'].join(' · ')

const Choice = ({ icon, name, about: words, onPick }: { icon: React.ReactNode; name: string; about?: string; onPick: () => void }) => (
  <li>
    <button type="button" onClick={onPick} className="w-full flex items-center gap-2 px-2 py-2 text-left bg-transparent border-none rounded-md cursor-pointer font-body text-[13px] text-text hover:bg-bg-hover focus-ring">
      <span className="shrink-0 text-muted">{icon}</span>
      <span className="min-w-0"><span className="block">{name}</span>{words && <Muted>{words}</Muted>}</span>
    </button>
  </li>
)

const Unconnected = () => {
  const { open } = usePlace()
  return (
    <EmptyState
      icon={<ListTodo size={28} />}
      title="Connect your Zoom Backlog server"
      subtitle="This tab shows what a chat is about from a server you run."
      action={<Btn primary onClick={() => open({ view: 'settings' })}><Gear size={14} /> Open Settings</Btn>}
    />
  )
}
