/**
 * The Zoom Backlog page in the Kiro Crew dashboard: every product with its goals,
 * one list of all items, and each product with its backlog, material and changes.
 * A person adds material and undoes changes here; the grooming is the agent's.
 */
import { Btn, EmptyState, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { ArrowLeft, FilePlus2, LayoutGrid, List, ListTodo, Map as MapIcon, Plus, Settings as Gear, Sparkles, Unplug } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AddMaterial, NotAdded } from './AddMaterial'
import { useAddress, usePlaceTitle } from './address'
import { productsChat, useAgentChat } from './chat'
import { BacklogContext, useBacklog, useFollowing } from './data'
import { Items } from './Items'
import { MapView } from './MapView'
import { NewProduct, NotCreated } from './NewProduct'
import { CardsLoading, ChatFailed, Trouble } from './parts'
import { Actions, Body, PlaceContext, Tabs, TabsLoading, useNarrow, usePlace, useServersAddress, useWaysOut } from './place'
import { ProductPage } from './ProductPage'
import { Products } from './Products'
import { Settings } from './Settings'

export default function ZoomBacklog() {
  const backlog = useFollowing()
  const { status, lost } = backlog
  const address = useServersAddress(useAddress(), status?.server_id ?? null)
  const product = address.params.get('product')
  return (
    <BacklogContext.Provider value={backlog}>
      <PlaceContext.Provider value={address}>
        {address.elsewhere ? <Elsewhere />
          : product && !status && !lost ? <Opening />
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
      subtitle={'\u00a0'}
    />
    <TabsLoading />
    <Body><CardsLoading /></Body>
  </>
)

/** A link of another server: what has the same name here is another thing, so it is not opened. */
function Elsewhere() {
  const { status } = useBacklog()
  const { open } = usePlace()
  usePlaceTitle('Another server')
  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Btn className="px-1.5" aria-label="Back" title="Back" onClick={useWaysOut().back}><ArrowLeft size={16} /></Btn>
            Another server
          </span>
        }
      />
      <Body>
        <EmptyState
          icon={<Unplug size={40} />}
          title="This link is of another Zoom Backlog server"
          subtitle={`This page follows ${status?.backlog_url} now. Put the address of the other server in Settings to open the link, or go on with the products of this one.`}
          action={
            <span className="flex flex-wrap justify-center gap-2">
              <Btn onClick={() => open({ view: 'settings' })}><Gear size={14} /> Settings</Btn>
              <Btn primary onClick={() => open({})}><LayoutGrid size={14} /> All products</Btn>
            </span>
          }
        />
      </Body>
    </>
  )
}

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
  const serverId = status?.server_id
  // With nothing to draw, the map's place says what Products says: how to begin.
  const onMap = view === 'map' && server && status.products > 0
  const narrow = useNarrow()
  usePlaceTitle(TITLES[view])
  useEffect(close, [view]) // Back leads away from a dialog too

  const actions = server && status.products > 0 && (
    <>
      <Btn onClick={() => void chat.open(productsChat(serverId as string))}><Sparkles size={14} /> Ask the agent</Btn>
      <Btn disabled={!status.online} aria-label="New product" title="New product" onClick={() => setAdding('product')}><Plus size={14} /> <span className="max-sm:hidden">New product</span></Btn>
      <Btn primary disabled={!status.online} onClick={() => setAdding('material')}><FilePlus2 size={14} /> Add material</Btn>
    </>
  )

  return (
    <>
      <PageHeader title="Zoom Backlog" subtitle="What every product does this week and later" actions={!narrow && actions} />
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
        {!status && !lost && <CardsLoading />}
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
      {/* On the map a phone needs the height more than the buttons: they are one tab away. */}
      {narrow && actions && !onMap && <Actions>{actions}</Actions>}
      {adding === 'material' && server && <AddMaterial product={null} server={server} onClose={close} />}
      {adding === 'product' && server && <NewProduct server={server} onClose={close} />}
    </>
  )
}
