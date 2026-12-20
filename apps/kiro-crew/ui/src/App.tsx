/**
 * The Zoom Backlog page in the Kiro Crew dashboard: every product with its goals,
 * one list of all items, and each product with its backlog, material and changes.
 * A person adds material and undoes changes here; the grooming is the agent's.
 */
import { Btn, ContentSkeleton, EmptyState, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { ArrowLeft, FilePlus2, LayoutGrid, List, ListTodo, Map as MapIcon, Plus, Settings as Gear, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AddMaterial, NotAdded } from './AddMaterial'
import { useAddress, usePlaceTitle } from './address'
import { productsChat, useAgentChat } from './chat'
import { BacklogContext, useBacklog, useFollowing } from './data'
import { Items } from './Items'
import { MapView } from './MapView'
import { NewProduct, NotCreated } from './NewProduct'
import { ChatFailed, Trouble } from './parts'
import { Body, PlaceContext, Tabs, useNarrow, usePlace, useWaysOut } from './place'
import { ProductPage } from './ProductPage'
import { Products, ProductsLoading } from './Products'
import { Settings } from './Settings'

export default function ZoomBacklog() {
  const backlog = useFollowing()
  const address = useAddress()
  const product = address.params.get('product')
  const { status, lost } = backlog
  return (
    <BacklogContext.Provider value={backlog}>
      <PlaceContext.Provider value={address}>
        {product && !status && !lost ? <Opening />
          : product && status?.backlog_url ? <ProductPage key={product} id={product} server={status.backlog_url} />
          : <Home />}
      </PlaceContext.Provider>
    </BacklogContext.Provider>
  )
}

/** A product before the app's first word of the server. */
const Opening = () => (
  <>
    <PageHeader
      title={
        <span className="flex items-center gap-2">
          <Btn className="px-1.5" aria-label="Back" title="Back" onClick={useWaysOut().back}><ArrowLeft size={16} /></Btn>
          <span className="text-muted">Opening…</span>
        </span>
      }
    />
    <Body><ContentSkeleton rows={8} /></Body>
  </>
)

const VIEWS = [
  { key: 'products', label: 'Products', icon: <LayoutGrid size={14} /> },
  { key: 'items', label: 'Items', icon: <List size={14} /> },
  { key: 'map', label: 'Map', icon: <MapIcon size={14} /> },
  { key: 'settings', label: 'Settings', icon: <Gear size={14} /> },
]
const TITLES: Record<string, string | null> = { products: null, items: 'Items', map: null, settings: 'Settings' }

function Home() {
  const { status, lost } = useBacklog()
  const { params, open } = usePlace()
  const chat = useAgentChat()
  const [adding, setAdding] = useState<'material' | 'product' | null>(null)
  const close = () => setAdding(null)
  const asked = params.get('view') ?? 'products'
  const view = asked in TITLES ? asked : 'products'
  const server = status?.backlog_url
  // With nothing to draw, the map's place says what Products says: how to begin.
  const onMap = view === 'map' && server && status.products > 0
  // On a phone the map needs the height more than the line and the buttons of the header do: they are one tab away.
  const bare = useNarrow() && Boolean(onMap)
  usePlaceTitle(TITLES[view])
  useEffect(close, [view]) // Back leads away from a dialog too

  return (
    <>
      <PageHeader
        title="Zoom Backlog"
        subtitle={bare ? undefined : 'What every product does this week, this month and later, with the words it came from.'}
        actions={server && status.products > 0 && !bare ? (
          <>
            <Btn onClick={() => void chat.open(productsChat(server))}><Sparkles size={14} /> Ask the agent</Btn>
            <Btn disabled={!status.online} aria-label="New product" title="New product" onClick={() => setAdding('product')}><Plus size={14} /> <span className="max-sm:hidden">New product</span></Btn>
            <Btn primary disabled={!status.online} onClick={() => setAdding('material')}><FilePlus2 size={14} /> Add material</Btn>
          </>
        ) : undefined}
      />
      <Tabs>
        <SegmentedControl
          segments={VIEWS}
          value={view}
          onChange={(next) => open({ view: next === 'products' ? null : next })}
          ariaLabel="Zoom Backlog views"
          wrap="hug"
        />
      </Tabs>
      {onMap ? (
        <>
          <div className="px-4 md:px-6">
            <NotAdded here="" />
            <NotCreated />
            <ChatFailed chat={chat} />
            <Trouble />
          </div>
          <MapView server={server} />
        </>
      ) : <Body key={view}>
        {adding !== 'material' && <NotAdded here="" />}
        {adding !== 'product' && <NotCreated />}
        <ChatFailed chat={chat} />
        {view !== 'settings' && <Trouble />}
        {!status && !lost && (view === 'products' || view === 'map' ? <ProductsLoading /> : <ContentSkeleton rows={8} />)}
        {status && view === 'settings' && <Settings />}
        {status && view !== 'settings' && !server && (
          <EmptyState
            icon={<ListTodo size={40} />}
            title="Connect your Zoom Backlog server"
            subtitle="This page shows the products of a Zoom Backlog server you run. Tell it where that is."
            action={<Btn primary onClick={() => open({ view: 'settings' })}><Gear size={14} /> Open Settings</Btn>}
          />
        )}
        {server && (view === 'products' || view === 'map') && <Products onNew={() => setAdding('product')} />}
        {server && view === 'items' && <Items />}
      </Body>}
      {adding === 'material' && server && <AddMaterial product={null} server={server} onClose={close} />}
      {adding === 'product' && server && <NewProduct server={server} onClose={close} />}
    </>
  )
}
