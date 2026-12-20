/**
 * The Zoom Backlog page in the Kiro Crew dashboard: every product with its goals,
 * one list of all items, and each product with its backlog, material and changes.
 * A person adds material and undoes changes here; the grooming is the agent's.
 */
import { Btn, ContentSkeleton, EmptyState, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { FilePlus2, LayoutGrid, List, ListTodo, Settings as Gear, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { AddMaterial, NotAdded } from './AddMaterial'
import { useAddress, usePlaceTitle } from './address'
import { productsChat, useAgentChat } from './chat'
import { BacklogContext, useBacklog, useFollowing } from './data'
import { Items } from './Items'
import { ChatFailed, Trouble } from './parts'
import { Body, PlaceContext, usePlace } from './place'
import { ProductPage } from './ProductPage'
import { Products } from './Products'
import { Settings } from './Settings'

export default function ZoomBacklog() {
  const backlog = useFollowing()
  const address = useAddress()
  const product = address.params.get('product')
  return (
    <BacklogContext.Provider value={backlog}>
      <PlaceContext.Provider value={address}>
        {product && backlog.status?.backlog_url ? <ProductPage key={product} id={product} server={backlog.status.backlog_url} /> : <Home />}
      </PlaceContext.Provider>
    </BacklogContext.Provider>
  )
}

const VIEWS = [
  { key: 'products', label: 'Products', icon: <LayoutGrid size={14} /> },
  { key: 'items', label: 'Items', icon: <List size={14} /> },
  { key: 'settings', label: 'Settings', icon: <Gear size={14} /> },
]
const TITLES: Record<string, string | null> = { products: null, items: 'Items', settings: 'Settings' }

function Home() {
  const { status, lost } = useBacklog()
  const { params, open } = usePlace()
  const chat = useAgentChat()
  const [adding, setAdding] = useState(false)
  const asked = params.get('view') ?? 'products'
  const view = asked in TITLES ? asked : 'products'
  const server = status?.backlog_url
  usePlaceTitle(TITLES[view])

  return (
    <>
      <PageHeader
        title="Zoom Backlog"
        subtitle="What every product does this week, this month and later, with the words it came from."
        actions={server ? (
          <>
            <Btn onClick={() => chat.open(productsChat(server))}><Sparkles size={14} /> Ask the agent</Btn>
            <Btn primary disabled={!status.online || status.products === 0} onClick={() => setAdding(true)}><FilePlus2 size={14} /> Add material</Btn>
          </>
        ) : undefined}
      />
      <Body key={view}>
        <div className="mb-4 flex">
          <SegmentedControl
            segments={VIEWS}
            value={view}
            onChange={(next) => open({ view: next === 'products' ? null : next })}
            ariaLabel="Zoom Backlog views"
            wrap="hug"
          />
        </div>
        {!adding && <NotAdded here="" />}
        <ChatFailed why={chat.failed} />
        {view !== 'settings' && <Trouble />}
        {!status && !lost && <ContentSkeleton rows={6} />}
        {status && view === 'settings' && <Settings />}
        {status && view !== 'settings' && !server && (
          <EmptyState
            icon={<ListTodo size={40} />}
            title="Connect your Zoom Backlog server"
            subtitle="This page shows the products of a Zoom Backlog server you run. Tell it where that is."
            action={<Btn primary onClick={() => open({ view: 'settings' })}><Gear size={14} /> Open Settings</Btn>}
          />
        )}
        {server && view === 'products' && <Products />}
        {server && view === 'items' && <Items />}
      </Body>
      {adding && server && <AddMaterial product={null} server={server} onClose={() => setAdding(false)} />}
    </>
  )
}
