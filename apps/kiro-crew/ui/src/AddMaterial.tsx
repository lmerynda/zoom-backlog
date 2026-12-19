/** Adds a meeting's transcript or notes to a product: pasted, or from a file. */
import { useAppApi, useNotify } from '@kirocrew/app-sdk'
import { Btn, ErrorNotice, Input, Modal, SegmentedControl, Select } from '@kirocrew/app-sdk/ui'
import { FileText, FileUp, MessagesSquare, NotebookPen } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { API, type ProductSummary, type SourceKind, today, useBacklog, useRead, useSend } from './data'
import { Muted } from './parts'
import { usePlace } from './place'

const ENDINGS = ['.txt', '.md', '.vtt', '.srt']
const KINDS = [
  { key: 'transcript' as const, label: 'Transcript', icon: <MessagesSquare size={14} /> },
  { key: 'notes' as const, label: 'Notes', icon: <NotebookPen size={14} /> },
  { key: 'document' as const, label: 'Document', icon: <FileText size={14} /> },
]

/** The format of pasted text. Captions carry their times on lines of their own, which the server takes out. */
export function endingOf(text: string): string {
  if (/^\uFEFF?WEBVTT/.test(text)) return '.vtt'
  return /^\uFEFF?\d+\r?\n[\d:,]+ -->/.test(text) ? '.srt' : '.txt'
}

export function AddMaterial({ product: given, onClose }: { product: string | null; onClose: () => void }) {
  const api = useAppApi()
  const notify = useNotify()
  const { open } = usePlace()
  const { retry } = useBacklog()
  const products = useRead<ProductSummary[]>('/products').data ?? []
  const [product, setProduct] = useState(given ?? '')
  const [text, setText] = useState('')
  const [file, setFile] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [occurredOn, setOccurredOn] = useState(today)
  const [kind, setKind] = useState<SourceKind>('transcript')
  const [wrongFile, setWrongFile] = useState<string | null>(null)
  const { busy, error, send } = useSend()
  const chooser = useRef<HTMLInputElement>(null)
  const ids = useId()
  const missing =
    !product ? 'Choose a product.'
    : !text.trim() ? 'Paste the text or choose a file.'
    : !title.trim() ? 'Give it a title.'
    : !occurredOn ? 'Say when it was.'
    : null

  const choose = async (chosen: File) => {
    const ending = ENDINGS.find((one) => chosen.name.toLowerCase().endsWith(one))
    setWrongFile(ending ? null : `${chosen.name} is not a text file this page can read. Use ${ENDINGS.join(', ')}.`)
    if (!ending) return
    setText(await chosen.text())
    setFile(chosen.name)
    setTitle((now) => now || chosen.name.slice(0, -ending.length).replaceAll('_', ' '))
    if (ending === '.md') setKind('notes')
  }

  const add = () => send(async () => {
    const ending = ENDINGS.find((one) => file?.toLowerCase().endsWith(one)) ?? endingOf(text)
    await api.post(`${API}/products/${encodeURIComponent(product)}/sources`, { kind, title: title.trim(), occurredOn, text, ending })
    notify(`Added “${title.trim()}”. Groom the product to take its items from it.`, { type: 'success' })
    retry()
    onClose()
    open({ product, tab: 'material' })
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Add material"
      maxWidth={640}
      guardAccidentalDismiss={Boolean(text || title)}
      dismissDisabled={busy}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-3">
          {missing && <Muted>{missing}</Muted>}
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn primary busy={busy} disabled={missing !== null} onClick={() => void add()}>{busy ? 'Adding…' : 'Add material'}</Btn>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {given === null && (
          <div className="flex flex-col gap-1.5">
            <Label>Product</Label>
            <Select
              options={products.map((entry) => entry.product.id)}
              optionLabels={products.map((entry) => entry.product.name)}
              value={product}
              clearLabel="Choose a product"
              onChange={setProduct}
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
              accept={ENDINGS.join(',')}
              aria-label="Choose a file"
              onChange={(event) => {
                const [chosen] = event.target.files ?? []
                if (chosen) void choose(chosen)
                event.target.value = '' // so that the same file can be chosen again
              }}
            />
          </div>
          <textarea
            id={`${ids}text`}
            rows={9}
            value={text}
            onChange={(event) => { setText(event.target.value); setFile(null) }}
            placeholder="Paste a Zoom transcript, captions or your notes"
            className="w-full bg-bg-elevated border border-border rounded-md px-3 py-2 text-text text-[13px] font-body outline-hidden transition-colors focus-ring resize-y min-h-[120px]"
          />
          {file && <Muted>From {file}</Muted>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}title`}>Title</Label>
          <Input id={`${ids}title`} className="flex-none" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Sprint review, 14 December" />
        </div>
        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}when`}>When it was</Label>
            <Input id={`${ids}when`} type="date" className="flex-none" value={occurredOn} max={today()} onChange={(event) => setOccurredOn(event.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>What it is</Label>
            <SegmentedControl segments={KINDS} value={kind} onChange={setKind} ariaLabel="What it is" collapse={false} layoutId="material-kind" />
          </div>
        </div>
        {wrongFile && <ErrorNotice message={wrongFile} impact="minor" />}
        {error && <ErrorNotice title="It was not added" message={error} />}
      </div>
    </Modal>
  )
}

function Label({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  if (!htmlFor) return <span className="text-[13px] font-medium text-text">{children}</span>
  return <label htmlFor={htmlFor} className="text-[13px] font-medium text-text">{children}</label>
}
