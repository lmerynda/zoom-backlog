/** Small pieces shared by the page's views. */

export function ErrorLine({ text }: { text: string }) {
  return (
    <div role="alert" className="text-sm mb-4" style={{ color: 'var(--danger-fg, #c0392b)' }}>
      {text}
    </div>
  )
}

export function Muted({ children }: { children: React.ReactNode }) {
  return <span className="text-sm text-muted">{children}</span>
}

export function Goal({ label, goal, window }: { label: string; goal: string | null; window?: string }) {
  return (
    <div className="text-sm mb-2">
      <div className="text-muted" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {label}
        {window ? ` · ${window}` : ''}
      </div>
      <div>{goal ?? <span className="text-muted">No plan yet</span>}</div>
    </div>
  )
}
