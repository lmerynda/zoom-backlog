/** Adds a meeting's transcript or notes to a product: pasted, or from a file. The draft itself is in `material.ts`. */
import { useAppApi, useNotify } from '@kirocrew/app-sdk'
import { Btn, ErrorNotice, Input, Modal, SegmentedControl, Select } from '@kirocrew/app-sdk/ui'
import { FileText, FileUp, MessagesSquare, NotebookPen } from 'lucide-react'
import { useEffect, useId, useMemo, useRef } from 'react'
import { type Captions, readCaptions } from './captions'
import { API, type ProductSummary, errorText, isUnreachable, plural, today, useBacklog, useRead } from './data'
import { ACCEPT, begun, chooseFile, discard, keepBefore, save, setOwn, setProduct, setText, textFile, useDraft, valuesOf } from './material'
import { Muted } from './parts'
import { usePlace } from './place'

const KINDS = [
  { key: 'transcript' as const, label: 'Transcript', icon: <MessagesSquare size={14} /> },
  { key: 'notes' as const, label: 'Notes', icon: <NotebookPen size={14} /> },
  { key: 'document' as const, label: 'Document', icon: <FileText size={14} /> },
]

export function AddMaterial({ product: given, onClose }: { product: string | null; onClose: () => void }) {
  const api = useAppApi()
  const notify = useNotify()
  const { open } = usePlace()
  const { status, lost, retry } = useBacklog()
  const products = useRead<ProductSummary[]>('/products').data ?? []
  const key = given ?? ''
  const draft = useDraft(key)
  const { product, text, file, saving, failed } = draft
  const captions = useMemo(() => readCaptions(text), [text])
  const values = valuesOf(draft, captions)
  const title = values.title.trim()
  const chooser = useRef<HTMLInputElement>(null)
  const ids = useId()
  const shown = useRef(false)
  const heard = useRef(status)
  heard.current = status
  useEffect(() => {
    shown.current = true
    return () => { shown.current = false }
  }, [])

  const missing =
    lost ? 'The dashboard is not answering. Your text is kept.'
    : !status?.online ? 'The Zoom Backlog server is not answering. Your text is kept.'
    : file?.state === 'reading' ? `Reading ${file.name}…`
    : file?.state === 'refused' ? 'Choose another file, or go on without this one.'
    : !product ? 'Choose a product.'
    : !text.trim() ? 'Paste the text or choose a file.'
    : !title ? 'Give it a title.'
    : !values.occurredOn ? 'Say when it was.'
    : null
  // A lost connection is said until there is newer word of the server: then it is back, or said to be down above.
  const error = failed && !(failed.unreachable && (failed.heard !== status || !status?.online)) ? failed.text : null

  const add = async () => {
    const added = await save(
      key,
      () => api.post(`${API}/products/${encodeURIComponent(product)}/sources`, { ...values, title, text }),
      (reason) => ({ text: errorText(reason), unreachable: isUnreachable(reason), heard: heard.current }),
    )
    if (!added) {
      if (!shown.current) notify(`“${title}” was not added. Your text is kept under Add material.`, { type: 'error' })
      return
    }
    notify(`Added “${title}”. Groom the product to take its items from it.`, { type: 'success' })
    retry()
    if (!shown.current) return
    onClose()
    open({ product, tab: 'material' })
  }

  const leave = () => {
    if (begun(draft)) notify('What you entered is kept. Add material opens it again.', { type: 'info' })
    onClose()
  }

  return (
    <Modal
      open
      onClose={leave}
      title="Add material"
      maxWidth={640}
      dismissDisabled={saving}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-3">
          {missing && !saving && <Muted>{missing}</Muted>}
          <Btn onClick={() => { discard(key); onClose() }} disabled={saving}>{begun(draft) ? 'Discard' : 'Cancel'}</Btn>
          <Btn primary busy={saving} disabled={missing !== null} onClick={() => void add()}>{saving ? 'Adding…' : 'Add material'}</Btn>
        </div>
      }
    >
      <fieldset disabled={saving} className="border-none p-0 m-0 min-w-0 flex flex-col gap-4">
        {given === null && (
          <div className="flex flex-col gap-1.5">
            <Label>Product</Label>
            <Select
              options={products.map((entry) => entry.product.id)}
              optionLabels={products.map((entry) => entry.product.name)}
              value={product}
              clearLabel="Choose a product"
              onChange={(chosen) => setProduct(key, chosen)}
              aria-label="Product"
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`${ids}text`}>Text</Label>
            <Btn onClick={() => chooser.current?.click()}><FileUp size={14} /> Choose a file</Btn>
            <input
              ref={chooser}
              type="file"
              hidden
              accept={ACCEPT}
              aria-label="Choose a file"
              onChange={(event) => {
                const [chosen] = event.target.files ?? []
                if (chosen) void chooseFile(key, chosen)
                event.target.value = '' // so that the same file can be chosen again
              }}
            />
          </div>
          <textarea
            id={`${ids}text`}
            rows={9}
            value={text}
            onChange={(event) => setText(key, event.target.value)}
            placeholder="Paste a Zoom transcript, captions or your notes"
            className="w-full bg-bg-elevated border border-border rounded-md px-3 py-2 text-text text-[13px] font-body outline-hidden transition-colors focus-ring resize-y min-h-[120px]"
          />
          {textFile(draft) && <div className="min-w-0 [overflow-wrap:anywhere]"><Muted>From {textFile(draft)}</Muted></div>}
          {file?.state === 'refused' && (
            <ErrorNotice
              message={file.why}
              impact="minor"
              actions={<button type="button" onClick={() => keepBefore(key)}>{file.before ? `Keep ${file.before}` : 'Go on without it'}</button>}
            />
          )}
          {values.kind === 'transcript' && captions.cues > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><Muted>{captionWords(values.captions, captions)}</Muted></div>
              <Btn onClick={() => setOwn(key, { captions: !values.captions })}>{values.captions ? 'Keep every line' : 'Leave the times out'}</Btn>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}title`}>Title</Label>
          <Input id={`${ids}title`} className="flex-none" value={values.title} onChange={(event) => setOwn(key, { title: event.target.value })} placeholder="Sprint review, 14 December" />
        </div>
        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}when`}>When it was</Label>
            <Input id={`${ids}when`} type="date" className="flex-none" value={values.occurredOn} max={today()} onChange={(event) => setOwn(key, { occurredOn: event.target.value })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>What it is</Label>
            <SegmentedControl segments={KINDS} value={values.kind} onChange={(kind) => setOwn(key, { kind })} ariaLabel="What it is" collapse={false} layoutId="material-kind" />
          </div>
        </div>
        {error && <ErrorNotice title="It was not added" message={error} />}
      </fieldset>
    </Modal>
  )
}

/** What happens to the lines of captions, and which words would go with the times. */
function captionWords(leaveOut: boolean, { lost }: Captions): string {
  const also = lost.length ? `${plural(lost.length, 'line')} that nobody says, such as “${lost[0].slice(0, 60)}”` : ''
  if (leaveOut) return `Only what was said is kept, without the times and cue numbers${also ? `, and without ${also}` : ''}.`
  return `Every line is kept, with the times.${also ? ` Leaving the times out also drops ${also}.` : ''}`
}

function Label({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  if (!htmlFor) return <span className="text-[13px] font-medium text-text">{children}</span>
  return <label htmlFor={htmlFor} className="text-[13px] font-medium text-text">{children}</label>
}
