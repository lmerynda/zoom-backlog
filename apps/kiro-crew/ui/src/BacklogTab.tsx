/** The backlog by time: each stretch with its goal, its epics and their items in the order they matter. */
import { Badge, Card } from '@kirocrew/app-sdk/ui'
import { Layers } from 'lucide-react'
import { type Horizon, type Item, type Plan, type ProductState, byRank, horizonLabel, horizonOrder, horizonWords, plural, today } from './data'
import { type Index, openBlockers, useIndex } from './ItemIndex'
import { FilterBar, Muted, NotRead, NothingFound, Row, StatusBadge, day, useItemFilter } from './parts'
import { usePlace } from './place'
import { placeAt } from './thing'

export function BacklogTab({ state }: { state: ProductState }) {
  const { items, plans } = state
  const { read, index } = useIndex()
  const filter = useItemFilter()
  const found = items.filter(filter.keep)
  const horizons = horizonOrder(items.map((item) => item.horizon))
  // The goals stay in sight with nothing planned under them, unless the person is looking for something.
  const shown = horizons.filter((horizon) =>
    found.some((item) => item.horizon === horizon) || (!filter.filtered && (horizon === 'week' || horizon === 'month')))
  return (
    <>
      <FilterBar filter={filter} horizons={horizons} />
      <NotRead what="What waits for what" read={read} />
      {found.length === 0 && filter.filtered ? <NothingFound filter={filter} /> : shown.map((horizon) => (
        <Stretch
          key={horizon}
          horizon={horizon}
          plan={horizon === 'week' || horizon === 'month' ? plans[horizon] : undefined}
          items={found.filter((item) => item.horizon === horizon)}
          all={items}
          index={index}
        />
      ))}
    </>
  )
}

function Stretch({ horizon, plan, items, all, index }: {
  horizon: Horizon; plan: Plan | null | undefined; items: Item[]; all: Item[]; index: Index
}) {
  const byId = new Map(all.map((item) => [item.id, item]))
  // An item stands under its epic, also when the epic itself is planned for another time.
  const epics = new Set(items.filter((item) => item.kind === 'epic'))
  for (const item of items) if (item.parentId) epics.add(byId.get(item.parentId) as Item)
  const alone = items.filter((item) => item.kind === 'item' && !item.parentId).sort(byRank)
  const count = items.filter((item) => item.kind === 'item').length
  return (
    <section className="mb-6" aria-label={horizonLabel(horizon)}>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 className="text-sm font-semibold text-text-strong m-0">{horizonLabel(horizon)}</h2>
        <Muted>{plural(count, 'item')}{plan ? ` · ${day(plan.from)} to ${day(plan.to)}` : ''}</Muted>
        {plan && plan.to < today() && <Badge variant="warn">Plan has ended</Badge>}
        {plan !== undefined && (
          <p className="basis-full min-w-0 text-[13px] m-0 [overflow-wrap:anywhere]">{plan ? plan.goal : <span className="text-muted">No goal yet. Groom the product to set one.</span>}</p>
        )}
      </div>
      {items.length === 0 ? <Muted>Nothing is planned for {horizonWords(horizon)}.</Muted> : (
        <Card className="p-0 mb-0 overflow-hidden">
          <ul className="list-none p-0 m-0">
            {alone.map((item) => <ItemRow key={item.id} item={item} index={index} />)}
            {[...epics].sort(byRank).map((epic) => (
              <EpicRows
                key={epic.id}
                epic={epic}
                elsewhere={epic.horizon !== horizon ? epic.horizon : null}
                items={items.filter((item) => item.parentId === epic.id).sort(byRank)}
                index={index}
              />
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}

function EpicRows({ epic, elsewhere, items, index }: { epic: Item; elsewhere: Horizon | null; items: Item[]; index: Index }) {
  const { params } = usePlace()
  return (
    <>
      <Row label={`${epic.title}, epic`} to={{ ...placeAt(params), item: epic.id }} className="bg-bg-elevated">
        <Layers size={14} className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1 text-[13px] font-semibold text-text-strong [overflow-wrap:anywhere]">{epic.title}</span>
        {elsewhere && <Muted>Epic for {horizonWords(elsewhere)}</Muted>}
        <StatusBadge status={epic.status} />
      </Row>
      {items.map((item) => <ItemRow key={item.id} item={item} index={index} inEpic />)}
    </>
  )
}

function ItemRow({ item, index, inEpic = false }: { item: Item; index: Index; inEpic?: boolean }) {
  const { params } = usePlace()
  const waits = openBlockers(index, item)
  return (
    <Row label={item.title} to={{ ...placeAt(params), item: item.id }} className={inEpic ? 'pl-9' : ''}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-text-strong [overflow-wrap:anywhere]">{item.title}</div>
        <div className="text-[12px] text-muted truncate">{item.summary}</div>
      </div>
      {item.status === 'open' && waits.length > 0 && <Badge variant="warn">Waits for {waits.length}</Badge>}
      <StatusBadge status={item.status} />
    </Row>
  )
}
