/** Every product with its goals; the one that changed last comes first. */
import { fmtRelative } from '@kirocrew/app-sdk'
import { Badge, Btn, Card, EmptyState, Skeleton } from '@kirocrew/app-sdk/ui'
import { ListTodo, Plus } from 'lucide-react'
import { groomKey, useAgentChat } from './chat'
import { type ProductSummary, plural, useRead } from './data'
import { Muted, Shown } from './parts'
import { useOpener } from './place'

const GRID = 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 list-none p-0 m-0' /* class */

export function Products({ onNew }: { onNew: () => void }) {
  const products = useRead<ProductSummary[]>('/products')
  return (
    <Shown what="The products" read={products} loading={<ProductsLoading />}>
      {(list) => list.length === 0 ? (
        <EmptyState
          icon={<ListTodo size={40} />}
          title="No products yet"
          subtitle="A product gathers what its meetings agree on: goals for the week and the month, and the items that lead there."
          action={<Btn primary onClick={onNew}><Plus size={14} /> New product</Btn>}
        />
      ) : (
        <ul className={GRID}>
          {[...list].sort((a, b) => (b.lastChangeAt ?? '').localeCompare(a.lastChangeAt ?? '')).map((summary) => (
            <ProductCard key={summary.product.id} summary={summary} />
          ))}
        </ul>
      )}
    </Shown>
  )
}

/** The cards before they are there. */
export const ProductsLoading = () => (
  <div className={GRID} role="status" aria-label="Loading the products">
    {Array.from({ length: 6 }, (_, at) => (
      <Card key={at} className="h-full mb-0 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-12" /></div>
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-5 w-24 rounded-full" />
      </Card>
    ))}
  </div>
)

function ProductCard({ summary }: { summary: ProductSummary }) {
  const opener = useOpener({ product: summary.product.id })
  const chat = useAgentChat().stateOf(groomKey(summary.product.id))
  const { product, ungroomedSources: fresh } = summary
  return (
    <li className="relative min-w-0 [overflow-wrap:anywhere]">
      <Card className="h-full mb-0 p-4 flex flex-col gap-3">
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 text-sm font-semibold text-text-strong m-0">{product.name}</h3>
            <Muted>{summary.lastChangeAt ? fmtRelative(summary.lastChangeAt) : 'New'}</Muted>
          </div>
          <p className="text-[12px] text-muted m-0 mt-1">{product.vision}</p>
        </div>
        <Goal label="This week" goal={summary.weekGoal} />
        <Goal label="This month" goal={summary.monthGoal} />
        <div className="flex flex-wrap gap-1.5 mt-auto">
          <Badge variant="muted">{plural(summary.openItems, 'open item')}</Badge>
          {fresh > 0 && <Badge variant="warn">{plural(fresh, 'source')} to groom</Badge>}
          {chat === 'running' && <Badge variant="aim">Grooming now</Badge>}
          {chat === 'waiting' && <Badge variant="warn">The agent waits for you</Badge>}
        </div>
      </Card>
      <button
        type="button"
        aria-label={product.name}
        {...opener}
        className="absolute inset-0 z-10 cursor-pointer bg-transparent border border-transparent hover:border-border-strong rounded-lg p-0"
      />
    </li>
  )
}

function Goal({ label, goal }: { label: string; goal: string | null }) {
  return (
    <div>
      <Muted>{label}</Muted>
      <div className="text-[13px]">{goal ?? <span className="text-muted">No goal yet</span>}</div>
    </div>
  )
}
