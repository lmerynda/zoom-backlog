/** One product: its backlog by time with the goals, the material it came from, and every change. */
import { Badge, Btn, EmptyState, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { ArrowLeft, ExternalLink, FilePlus2, FileText, History, ListTodo, MessageSquare, SearchX, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { AddMaterial, NotAdded } from './AddMaterial'
import { usePlaceTitle } from './address'
import { BacklogTab } from './BacklogTab'
import { ChangesTab } from './ChangesTab'
import { groomChat, groomKey, useAgentChat } from './chat'
import { type ProductState, today, useBacklog, useRead } from './data'
import { Details } from './Details'
import { MaterialTab } from './MaterialTab'
import { ChatFailed, Shown, Trouble } from './parts'
import { Body, mapUrl, usePlace } from './place'

export function ProductPage({ id, server }: { id: string; server: string }) {
  const { status } = useBacklog()
  const { params, open, refine } = usePlace()
  const state = useRead<ProductState>(`/products/${encodeURIComponent(id)}`)
  const chat = useAgentChat()
  const [adding, setAdding] = useState(false)
  const tab = ['material', 'changes'].find((one) => one === params.get('tab')) ?? 'backlog'
  const missing = Boolean(state.error?.missing)
  const name = missing ? 'Not found' : state.data?.product.name
  const atWork = chat.stateOf(groomKey(id))
  const fresh = (state.data?.sources ?? []).filter((source) => !source.groomed)
  const map = mapUrl(server, `p:${id}`)
  const reading = params.has('item') || params.has('source')
  usePlaceTitle(reading && !missing ? null : (name ?? null))

  const groom = (data: ProductState) => {
    const { product, plans } = data
    void chat.open(groomChat(data.server, product, fresh.map((source) => source.title), plans.week !== null && plans.week.to < today()))
  }

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Btn className="px-1.5" aria-label="All products" title="All products" onClick={() => open({})}><ArrowLeft size={16} /></Btn>
            {name ?? <span className="text-muted">Opening…</span>}
          </span>
        }
        subtitle={missing ? undefined : state.data?.product.vision}
        actions={state.data && !missing ? (
          <>
            {map && <Btn disabled={!status?.online} onClick={() => window.open(map, '_blank', 'noopener')}><ExternalLink size={14} /> Open the map</Btn>}
            <Btn disabled={!status?.online} onClick={() => setAdding(true)}><FilePlus2 size={14} /> Add material</Btn>
            <Btn primary disabled={!status?.online && !atWork} onClick={() => groom(state.data as ProductState)}>
              {atWork ? <MessageSquare size={14} /> : <Sparkles size={14} />}
              {{ running: 'Grooming chat · running', waiting: 'Grooming chat · waits for you', none: 'Groom' }[atWork ?? 'none']}
            </Btn>
          </>
        ) : undefined}
      />
      <Body>
        {!adding && <NotAdded here={id} />}
        <ChatFailed why={chat.failed} />
        <Trouble />
        <Shown
          read={state}
          rows={8}
          missing={
            <EmptyState
              icon={<SearchX size={40} />}
              title="This product is not there"
              subtitle={`Your server has no product called “${id}”.`}
              action={<Btn primary onClick={() => open({})}><ArrowLeft size={14} /> All products</Btn>}
            />
          }
        >
          {(data) => (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <SegmentedControl
                  segments={[
                    { key: 'backlog', label: 'Backlog', icon: <ListTodo size={14} /> },
                    { key: 'material', label: 'Material', icon: <FileText size={14} />, count: data.sources.length },
                    { key: 'changes', label: 'Changes', icon: <History size={14} />, count: data.changes.length },
                  ]}
                  value={tab}
                  onChange={(next) => refine({ tab: next === 'backlog' ? null : next, pass: null })}
                  ariaLabel={`${data.product.name} views`}
                  wrap="hug"
                />
                {fresh.length > 0 && tab === 'backlog' && (
                  <Badge variant="warn">{fresh.length === 1 ? '1 source is' : `${fresh.length} sources are`} not groomed yet</Badge>
                )}
              </div>
              {tab === 'backlog' && <BacklogTab state={data} />}
              {tab === 'material' && <MaterialTab state={data} onAdd={() => setAdding(true)} />}
              {tab === 'changes' && <ChangesTab state={data} />}
              {reading && <Details state={data} server={server} />}
            </>
          )}
        </Shown>
      </Body>
      {adding && <AddMaterial product={id} server={server} onClose={() => setAdding(false)} />}
    </>
  )
}
