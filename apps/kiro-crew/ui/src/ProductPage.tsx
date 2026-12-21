/** One product: its backlog by time with the goals, the material it came from, and every change. */
import { Badge, Btn, EmptyState, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { ArrowLeft, FilePlus2, FileText, History, ListTodo, Map as MapIcon, MessageSquare, SearchX, Sparkles } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AddMaterial, NotAdded } from './AddMaterial'
import { usePlaceTitle } from './address'
import { BacklogTab } from './BacklogTab'
import { ChangesTab } from './ChangesTab'
import { groomChat, groomKey, useAgentChat } from './chat'
import { plural, type ProductState, useBacklog, useRead } from './data'
import { Details } from './Details'
import { MaterialTab, NoMaterial } from './MaterialTab'
import { ChatFailed, Shown, Trouble } from './parts'
import { Actions, Body, Tabs, TabsLoading, useNarrow, usePlace, useTiny, useWaysOut } from './place'
import { placeAt } from './thing'

/** As wide as the title may be beside the page's buttons, so that they too stay on its line. Under 640 px they are at the page's foot. */
const BESIDE_BUTTONS = { maxWidth: 'max(12rem, 100cqw - 36rem)' }

/** The product's name on one line, so that the page below stays where it is; `onCut` hears whether some of it does not fit. */
function Name({ name, onCut }: { name: string; onCut: (cut: boolean) => void }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const line = ref.current as HTMLSpanElement
    const sizes = new ResizeObserver(() => onCut(line.scrollWidth > line.clientWidth))
    sizes.observe(line)
    return () => sizes.disconnect()
  }, [name, onCut])
  return <span ref={ref} title={name} className="truncate">{name}</span>
}

export function ProductPage({ id, server }: { id: string; server: string }) {
  const { status } = useBacklog()
  const { params, open } = usePlace()
  const { back, list } = useWaysOut()
  const state = useRead<ProductState>(`/products/${encodeURIComponent(id)}`)
  const { data } = state
  const chat = useAgentChat()
  const [adding, setAdding] = useState(false)
  const tab = ['material', 'changes'].find((one) => one === params.get('tab')) ?? 'backlog'
  useEffect(() => setAdding(false), [tab]) // Back leads away from a dialog too
  const missing = Boolean(state.error?.missing)
  const waiting = !data && !state.error
  const narrow = useNarrow()
  const tiny = useTiny()
  const [cut, setCut] = useState(false)
  const name = missing ? 'Not found' : state.data?.product.name
  const atWork = chat.stateOf(groomKey(id))
  const begun = state.data !== null && state.data.changes.length > 0
  const fresh = (state.data?.sources ?? []).filter((source) => !source.groomed)
  const toDo = (data?.items ?? []).filter((item) => item.kind === 'item' && item.status === 'open').length
  const reading = params.has('item') || params.has('source')
  usePlaceTitle(reading && !missing ? null : (name ?? null))

  const actions = data && !missing && (
    <>
      <Btn disabled={!status?.online} onClick={() => open({ view: 'map', at: `p:${id}` })}><MapIcon size={14} /> Open the map</Btn>
      {begun && <Btn disabled={!status?.online} onClick={() => setAdding(true)}><FilePlus2 size={14} /> Add material</Btn>}
      {begun && <Btn primary disabled={!status?.online && !atWork} onClick={() => void chat.open(groomChat(data.server_id, data.product))}>
        {atWork ? <MessageSquare size={14} /> : <Sparkles size={14} />}
        {{ running: 'Grooming chat · running', waiting: 'Grooming chat · waits for you', none: 'Groom' }[atWork ?? 'none']}
      </Btn>}
    </>
  )

  return (
    <>
      <div style={{ containerType: 'inline-size' }}><PageHeader
        title={
          <span className="flex min-w-0 items-center gap-2" style={narrow ? undefined : BESIDE_BUTTONS}>
            <Btn className="px-1.5" aria-label="Back" title="Back" onClick={back}><ArrowLeft size={16} /></Btn>
            {name ? <Name name={name} onCut={setCut} /> : <span className="text-muted">Opening…</span>}
          </span>
        }
        subtitle={missing ? undefined : data ? plural(toDo, 'open item') : '\u00a0'}
        actions={!narrow && actions}
      /></div>
      {waiting && <TabsLoading />}
      {state.data && !missing && (
        <Tabs>
          <SegmentedControl
            segments={[
              { key: 'backlog', label: 'Backlog', icon: !tiny && <ListTodo size={14} /> },
              { key: 'material', label: 'Material', icon: !tiny && <FileText size={14} />, count: state.data.sources.length },
              { key: 'changes', label: 'Changes', icon: !tiny && <History size={14} />, count: state.data.changes.length },
            ]}
            value={tab}
            onChange={(next) => open({ ...placeAt(params), tab: next === 'backlog' ? null : next, pass: null })}
            ariaLabel={`${state.data.product.name} views`}
            wrap="hug"
          />
        </Tabs>
      )}
      <Body key={tab}>
        {!adding && <NotAdded here={id} />}
        {cut && name && <p className="m-0 mb-3 text-[15px] font-semibold text-text-strong [overflow-wrap:anywhere]">{name}</p>}
        <ChatFailed chat={chat} />
        <Trouble />
        <Shown
          what="This product"
          read={state}
          missing={
            <EmptyState
              icon={<SearchX size={40} />}
              title="This product is not there"
              subtitle={`Your server has no product called “${id}”.`}
              action={<Btn primary onClick={list}><ArrowLeft size={14} /> All products</Btn>}
            />
          }
        >
          {(data) => (
            <>
              {tab === 'backlog' && (
                <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
                  <p className="min-w-0 text-[13px] m-0 [overflow-wrap:anywhere]">{data.product.vision}</p>
                  {fresh.length > 0 && <Badge variant="warn">{fresh.length === 1 ? '1 source is' : `${fresh.length} sources are`} not groomed yet</Badge>}
                </div>
              )}
              {tab === 'backlog' && (begun ? <BacklogTab state={data} /> : <NoMaterial onAdd={() => setAdding(true)} />)}
              {tab === 'material' && <MaterialTab state={data} onAdd={() => setAdding(true)} />}
              {tab === 'changes' && <ChangesTab state={data} />}
              {reading && <Details state={data} />}
            </>
          )}
        </Shown>
      </Body>
      {narrow && actions && <Actions>{actions}</Actions>}
      {adding && <AddMaterial product={id} server={server} onClose={() => setAdding(false)} />}
    </>
  )
}
