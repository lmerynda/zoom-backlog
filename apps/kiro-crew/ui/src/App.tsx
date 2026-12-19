/**
 * The Zoom Backlog page in the Kiro Crew dashboard: every product's week and
 * month plan, then one product's backlog by horizon, its sources and its recent
 * changes. It only reads; the "groom" buttons hand the work to the backlog agent.
 */
import { useAppApi, useAppInfo, useChatLauncher } from '@kirocrew/app-sdk'
import { Badge, Btn, Card, CardTitle, ErrorNotice, Input, PageHeader, SegmentedControl } from '@kirocrew/app-sdk/ui'
import { useEffect, useState } from 'react'
import { AGENT, API, Config, ProductSummary, ago, errorText, plural, useLoad } from './data'
import { Goal, Muted } from './parts'
import { ProductView } from './Product'

type View = 'products' | 'settings'
const REFRESH_MS = 30_000

export default function ZoomBacklog() {
  const { openChat } = useChatLauncher()
  const { active } = useAppInfo()
  const [generation, setGeneration] = useState(0)
  const [view, setView] = useState<View | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const config = useLoad<Config>(`${API}/config`, generation)
  const configured = Boolean(config.data?.backlog_url)
  // With no address saved the page opens on Settings and stays there: a later read, failed or not, never closes it.
  if (view === null && config.data && !configured) setView('settings')
  const current: View = view ?? 'products'

  // The groomer may change the backlog while the page is open: re-read while it is on screen.
  useEffect(() => {
    if (active === false) return
    const timer = setInterval(() => setGeneration((value) => value + 1), REFRESH_MS)
    return () => clearInterval(timer)
  }, [active])

  const ask = (message: string) => openChat({ agent: AGENT, message, autoSend: false })

  return (
    <>
      <PageHeader
        title="Zoom Backlog"
        subtitle={config.data?.backlog_url ? `Plans and backlog · ${config.data.backlog_url}` : 'Plans and backlog'}
        actions={
          <div className="flex gap-2">
            <Btn onClick={() => ask('Which products need grooming, and what is planned for this week?')}>Ask the backlog agent</Btn>
            <Btn onClick={() => setGeneration((value) => value + 1)}>Refresh</Btn>
          </div>
        }
      />
      <div className="px-6 pb-8 overflow-y-auto flex-1 min-h-0">
        <div className="mb-5">
          <SegmentedControl<View>
            segments={[
              { key: 'products', label: 'Products' },
              { key: 'settings', label: 'Settings' },
            ]}
            value={current}
            onChange={(next: View) => {
              setView(next)
              setOpen(null)
            }}
            ariaLabel="Zoom Backlog section"
            collapse={false}
            wrap
          />
        </div>
        <ErrorNotice message={config.error?.text} className="mb-4" />
        {current === 'settings' && (
          <Settings
            config={config.data}
            onSaved={() => {
              setGeneration((value) => value + 1)
              setView('products')
            }}
          />
        )}
        {current === 'products' && configured && open === null && (
          <Products generation={generation} onOpen={setOpen} onGroom={(id) => ask(groomMessage(id))} />
        )}
        {current === 'products' && configured && open !== null && (
          <ProductView id={open} generation={generation} onBack={() => setOpen(null)} onGroom={() => ask(groomMessage(open))} />
        )}
      </div>
    </>
  )
}

const groomMessage = (id: string) => `Groom the backlog of product ${id}.`

function Products({ generation, onOpen, onGroom }: { generation: number; onOpen: (id: string) => void; onGroom: (id: string) => void }) {
  const products = useLoad<ProductSummary[]>(`${API}/products`, generation)
  if (products.error) return <ErrorNotice message={products.error.text} />
  if (!products.data) return <Muted>Loading products…</Muted>
  if (products.data.length === 0) {
    return (
      <Card>
        <CardTitle>No products yet</CardTitle>
        <Muted>Add a product in Zoom Backlog, or ask the backlog agent to create one.</Muted>
      </Card>
    )
  }
  const sorted = [...products.data].sort((a, b) => (b.lastChangeAt ?? '').localeCompare(a.lastChangeAt ?? ''))
  return (
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}>
      {sorted.map((summary) => (
        <Card key={summary.product.id} className="mb-0">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
            <CardTitle className="mb-1">{summary.product.name}</CardTitle>
            <Muted>{ago(summary.lastChangeAt)}</Muted>
          </div>
          <p className="text-sm text-muted mb-3">{summary.product.vision}</p>
          <Goal label="This week" goal={summary.weekGoal} />
          <Goal label="This month" goal={summary.monthGoal} />
          <div className="flex gap-2 flex-wrap mt-3 mb-3">
            <Badge variant="muted">{plural(summary.openItems, 'open item')}</Badge>
            {summary.ungroomedSources > 0 ? (
              <Badge variant="warn">{plural(summary.ungroomedSources, 'ungroomed source')}</Badge>
            ) : (
              <Badge variant="ok">groomed</Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Btn primary onClick={() => onOpen(summary.product.id)}>Open backlog</Btn>
            <Btn onClick={() => onGroom(summary.product.id)}>Groom with the agent</Btn>
          </div>
        </Card>
      ))}
    </div>
  )
}

function Settings({ config, onSaved }: { config: Config | null; onSaved: () => void }) {
  const api = useAppApi()
  // What the user typed, null until they edit: the page's refreshes move the saved address, never this.
  const [draft, setDraft] = useState<string | null>(null)
  const url = draft ?? config?.backlog_url ?? ''
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await api.put(`${API}/config`, { backlog_url: url })
      onSaved()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardTitle>Settings</CardTitle>
      <label className="text-sm" style={{ display: 'grid', gap: 6, maxWidth: 560 }}>
        <span className="text-muted">Zoom Backlog server URL</span>
        <Input
          value={url}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)}
          placeholder="http://127.0.0.1:5190"
          aria-label="Zoom Backlog server URL"
        />
        <Muted>
          The origin of a running Zoom Backlog server, as seen from this gateway. The page and the backlog agent both read
          it from here; it is stored with the installed app, not in its source.
        </Muted>
      </label>
      <ErrorNotice message={error} className="mt-3" />
      <div className="mt-4">
        <Btn primary disabled={saving || !url.trim()} onClick={save}>{saving ? 'Saving…' : 'Save'}</Btn>
      </div>
    </Card>
  )
}
