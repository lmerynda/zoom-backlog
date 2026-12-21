/** Every change to the product, newest first, one card per grooming run. Each can be taken back on its own. */
import { fmtDateTime, fmtRelative, useAppApi } from '@kirocrew/app-sdk'
import { Badge, Btn, Card, EmptyState } from '@kirocrew/app-sdk/ui'
import { History, Redo2, Undo2 } from 'lucide-react'
import { API, type Change, type Pass, type ProductState, inForce, passes, steps, takingBack, tally, undoable, useBacklog, useSend } from './data'
import { clean } from './mask'
import { Failed, Muted, Open } from './parts'
import { useKept, usePlace } from './place'
import { placeAt } from './thing'

const SHORT = 8
const STEPS = 3

export function ChangesTab({ state }: { state: ProductState }) {
  const { params } = usePlace()
  const linked = params.get('pass')
  const found = passes(state.changes)
  if (found.length === 0) {
    return <EmptyState icon={<History size={40} />} title="No changes yet" subtitle="Every item the agent adds or moves is listed here, and can be undone." />
  }
  return (
    <>
      {linked && !found.some((pass) => pass.run === linked) && (
        <p className="text-[13px] text-muted m-0 mb-3">The grooming run this link names is not in this product's changes. These are the latest.</p>
      )}
      {found.map((pass) => (
        <PassCard key={pass.key} pass={pass} state={state} linked={linked !== null && pass.run === linked} newest={pass === found[0]} />
      ))}
    </>
  )
}

function PassCard({ pass, state, linked, newest }: { pass: Pass; state: ProductState; linked: boolean; newest: boolean }) {
  const [whole, setWhole] = useKept(`whole ${pass.key}`, linked)
  const shown = whole ? pass.changes : pass.changes.slice(0, SHORT)
  const done = tally(pass.changes.filter((change) => inForce(change, state.changes)))
  const [last] = pass.changes
  return (
    <section
      className="mb-5 scroll-mt-4"
      aria-label={linked ? 'The linked grooming run' : undefined}
      ref={(node) => {
        // The newest run is in sight already, under the tabs.
        if (!linked || newest || !node || node.dataset.seen) return
        node.dataset.seen = 'yes'
        node.scrollIntoView({ block: 'start' })
      }}
    >
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
        <h2 className="text-sm font-semibold text-text-strong m-0">{pass.run === null ? 'By hand' : 'Groomed by the agent'}</h2>
        <span title={fmtDateTime(last.at)}><Muted>{fmtRelative(last.at)}{done ? ` · ${done}` : ''}</Muted></span>
      </div>
      <Card className={`p-0 mb-0 overflow-hidden ${linked ? 'border-accent' : ''}`}>
        <ul className="list-none p-0 m-0">
          {shown.map((change) => <ChangeRow key={change.seq} change={change} state={state} />)}
        </ul>
        {pass.changes.length > shown.length && (
          <div className="border-t border-border px-3 py-2">
            <Btn onClick={() => setWhole(true)}>Show all {pass.changes.length} changes</Btn>
          </div>
        )}
      </Card>
    </section>
  )
}

function ChangeRow({ change, state }: { change: Change; state: ProductState }) {
  const api = useAppApi()
  const { status, retry } = useBacklog()
  const { params, open } = usePlace()
  const { busy, error, send, clear } = useSend()
  const [whole, setWhole] = useKept(`whole ${change.seq}`, false)
  const undone = !inForce(change, state.changes)
  const act = takingBack(change, state.changes)
  const titles = new Map([...state.items, ...state.sources].map((thing) => [thing.id, thing.title]))
  const did = steps(change)
  const undo = () => send(async () => {
    await api.post(`${API}/products/${encodeURIComponent(state.product.id)}/changes/${change.seq}/undo`, { server: state.server })
    retry()
  })
  return (
    <li className="px-3 py-2 border-t border-border first:border-t-0">
      <div className="flex items-start gap-3">
        <div className={`min-w-0 flex-1 ${undone ? 'opacity-60' : ''}`}>
          <div className={`text-[13px] text-text-strong [overflow-wrap:anywhere] ${undone ? 'line-through' : ''}`}>{change.reason}</div>
          {(whole ? did : did.slice(0, STEPS)).map((step, at) => {
            const target = step.item ?? step.source
            return (
              <div key={at} className="text-[12px] text-muted [overflow-wrap:anywhere]">
                {target && (
                  <><Open onClick={() => open({ ...placeAt(params), item: step.item, source: step.source })}>{titles.get(target) ?? target}</Open>{' '}</>
                )}
                {step.text}
              </div>
            )
          })}
          {!whole && did.length > STEPS && (
            <Open className="text-[12px]" onClick={() => setWhole(true)}>and {did.length - STEPS} more</Open>
          )}
        </div>
        {undone && <Badge variant="muted">Undone</Badge>}
        {undoable(change) && (
          <Btn
            busy={busy}
            disabled={!status?.online}
            aria-label={`${act}: ${change.reason}`}
            onClick={() => void undo()}
          >
            {act === 'Undo' ? <Undo2 size={14} /> : <Redo2 size={14} />} {act}
          </Btn>
        )}
      </div>
      {error && (
        <Failed
          className="mt-2"
          title={act === 'Undo' ? 'It was not undone' : 'It was not redone'}
          failure={error}
          retry={() => void undo()}
          ask={`“${clean(change.reason)}” in ${clean(state.product.name)} could not be ${act === 'Undo' ? 'undone' : 'redone'}. Find out why.`}
          onDismiss={clear}
        />
      )}
    </li>
  )
}
