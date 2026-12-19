/**
 * One product: its plans, its backlog by horizon (epics with their items, in
 * rank order), its sources and its recent changes.
 */
import { Badge, Btn, Card, CardTitle, ErrorNotice } from '@kirocrew/app-sdk/ui'
import { useState } from 'react'
import { Goal, Muted } from './parts'
import { API, Horizon, Item, ProductState, ago, horizonLabel, horizonOrder, plural, useLoad } from './data'

const RECENT_CHANGES = 12

export function ProductView({ id, generation, onBack, onGroom }: { id: string; generation: number; onBack: () => void; onGroom: () => void }) {
  const state = useLoad<ProductState>(`${API}/products/${encodeURIComponent(id)}`, generation)
  const [closed, setClosed] = useState(false)

  return (
    <>
      <div className="flex gap-2 mb-4">
        <Btn onClick={onBack}>← All products</Btn>
        <Btn onClick={onGroom}>Groom with the agent</Btn>
        <Btn onClick={() => setClosed((value) => !value)}>{closed ? 'Hide done and dropped' : 'Show done and dropped'}</Btn>
      </div>
      <ErrorNotice message={state.error?.text} className="mb-4" />
      {!state.data && !state.error && <Muted>Loading {id}…</Muted>}
      {state.data && <Backlog state={state.data} closed={closed} />}
    </>
  )
}

function Backlog({ state, closed }: { state: ProductState; closed: boolean }) {
  const { product, plans, items, sources, changes } = state
  const byId = new Map(items.map((item) => [item.id, item]))
  const shown = items.filter((item) => closed || item.status === 'open')
  const horizons = horizonOrder(items.map((item) => item.horizon))

  return (
    <>
      <Card>
        <CardTitle className="mb-1">{product.name}</CardTitle>
        <p className="text-sm text-muted mb-4">{product.vision}</p>
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          <Goal label="This week" goal={plans.week?.goal ?? null} window={plans.week ? `${plans.week.from} – ${plans.week.to}` : undefined} />
          <Goal label="This month" goal={plans.month?.goal ?? null} window={plans.month ? `${plans.month.from} – ${plans.month.to}` : undefined} />
        </div>
      </Card>
      {horizons.map((horizon) => (
        <HorizonSection key={horizon} horizon={horizon} items={shown.filter((item) => item.horizon === horizon)} byId={byId} />
      ))}
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
        <Card>
          <CardTitle>Sources</CardTitle>
          {sources.length === 0 && <Muted>No meeting material yet.</Muted>}
          {[...sources].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)).map((source) => (
            <div key={source.id} className="text-sm mb-2" style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
              <Badge variant={source.groomed ? 'muted' : 'warn'}>{source.groomed ? 'groomed' : 'new'}</Badge>
              <span style={{ flex: 1 }}>{source.title}</span>
              <Muted>{source.occurredOn} · {source.kind} · {plural(source.lineCount, 'line')}</Muted>
            </div>
          ))}
        </Card>
        <Card>
          <CardTitle>Recent changes</CardTitle>
          {changes.length === 0 && <Muted>No changes yet.</Muted>}
          {changes.slice(-RECENT_CHANGES).reverse().map((change) => (
            <div key={change.seq} className="text-sm mb-2" style={{ opacity: change.undoneBy === null ? 1 : 0.6 }}>
              <span className="text-muted">#{change.seq} · {change.actor} · {ago(change.at)}</span>
              {change.undoneBy !== null && <span className="text-muted"> · undone by #{change.undoneBy}</span>}
              <div style={{ textDecoration: change.undoneBy === null ? 'none' : 'line-through' }}>{change.reason}</div>
            </div>
          ))}
        </Card>
      </div>
    </>
  )
}

function HorizonSection({ horizon, items, byId }: { horizon: Horizon; items: Item[]; byId: Map<string, Item> }) {
  const rank = (a: Item, b: Item) => a.rank - b.rank || a.title.localeCompare(b.title)
  // An item sits under its epic, wherever that epic is planned; an epic with no items here stands on its own.
  const children = items.filter((item) => item.kind === 'item').sort(rank)
  const groups = new Map<string | null, Item[]>()
  for (const item of children) {
    const parent = item.parentId && byId.has(item.parentId) ? item.parentId : null
    groups.set(parent, [...(groups.get(parent) ?? []), item])
  }
  const epics = [
    ...items.filter((item) => item.kind === 'epic'),
    ...[...groups.keys()].filter((key): key is string => key !== null && byId.get(key)!.horizon !== horizon).map((key) => byId.get(key)!),
  ].sort(rank)

  return (
    <Card>
      <CardTitle>
        {horizonLabel(horizon)} <Muted>{plural(children.length, 'item')}</Muted>
      </CardTitle>
      {items.length === 0 && <Muted>Nothing planned.</Muted>}
      {epics.map((epic) => (
        <div key={epic.id} className="mb-3">
          <ItemRow item={epic} byId={byId} />
          <div style={{ marginLeft: 18, borderLeft: '2px solid var(--border, #ddd)', paddingLeft: 12 }}>
            {(groups.get(epic.id) ?? []).map((item) => <ItemRow key={item.id} item={item} byId={byId} />)}
          </div>
        </div>
      ))}
      {(groups.get(null) ?? []).map((item) => <ItemRow key={item.id} item={item} byId={byId} />)}
    </Card>
  )
}

function ItemRow({ item, byId }: { item: Item; byId: Map<string, Item> }) {
  const waits = item.blockedBy.map((id) => byId.get(id)?.title ?? id)
  return (
    <div className="text-sm mb-2" style={{ opacity: item.status === 'open' ? 1 : 0.6 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        {item.kind === 'epic' && <Badge variant="aim">epic</Badge>}
        {item.status !== 'open' && <Badge variant={item.status === 'done' ? 'ok' : 'muted'}>{item.status}</Badge>}
        <span style={{ fontWeight: item.kind === 'epic' ? 600 : 500 }}>{item.title}</span>
        {item.evidence.length > 0 && <Muted>{plural(item.evidence.length, 'quote')}</Muted>}
      </div>
      {item.summary && <div className="text-muted">{item.summary}</div>}
      {waits.length > 0 && <div className="text-muted">Waits for: {waits.join(', ')}</div>}
    </div>
  )
}
