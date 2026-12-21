/** What the backlog was taken from: the meetings' transcripts, notes and documents, newest first. */
import { Badge, Btn, Card, EmptyState } from '@kirocrew/app-sdk/ui'
import { FilePlus2, FileText, MessagesSquare, NotebookPen } from 'lucide-react'
import { type ProductState, type SourceKind, plural } from './data'
import { Muted, Row, day } from './parts'
import { usePlace } from './place'
import { placeAt } from './thing'

const ICONS: Record<SourceKind, React.ReactNode> = {
  transcript: <MessagesSquare size={14} className="shrink-0 text-muted" />,
  notes: <NotebookPen size={14} className="shrink-0 text-muted" />,
  document: <FileText size={14} className="shrink-0 text-muted" />,
}

/** What a product begins with. */
export const NoMaterial = ({ onAdd }: { onAdd: () => void }) => (
  <EmptyState
    icon={<FileText size={40} />}
    title="No material yet"
    subtitle="Add a meeting's transcript or notes. The agent takes the items from it, each with the words it came from."
    action={<Btn primary onClick={onAdd}><FilePlus2 size={14} /> Add material</Btn>}
  />
)

export function MaterialTab({ state, onAdd }: { state: ProductState; onAdd: () => void }) {
  const { params } = usePlace()
  const { sources, items } = state
  if (sources.length === 0) return <NoMaterial onAdd={onAdd} />
  const newest = [...sources].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.addedAt.localeCompare(a.addedAt))
  return (
    <Card className="p-0 mb-0 overflow-hidden">
      <ul className="list-none p-0 m-0">
        {newest.map((source) => {
          const cited = items.filter((item) => item.evidence.some((one) => one.sourceId === source.id)).length
          return (
            <Row key={source.id} label={source.title} to={{ ...placeAt(params), source: source.id }}>
              {ICONS[source.kind]}
              <div className="min-w-0 flex-1">
                <div className="text-[13px] text-text-strong [overflow-wrap:anywhere]">{source.title}</div>
                <Muted>{day(source.occurredOn)} · {plural(source.lineCount, 'line')}{cited ? ` · ${plural(cited, 'item')} came from it` : ''}</Muted>
              </div>
              {!source.groomed && <Badge variant="warn">Not groomed</Badge>}
            </Row>
          )
        })}
      </ul>
    </Card>
  )
}
