/** Stands in for the kit's components (`@kirocrew/app-sdk/ui`): the same props on plain elements. */
import type { InputHTMLAttributes, ReactNode } from 'react'

type Box = { children?: ReactNode }
export const Badge = ({ children }: Box) => <span>{children}</span>
export const Card = ({ children }: Box) => <section>{children}</section>
export const CardTitle = ({ children }: Box) => <h2>{children}</h2>
export const Btn = ({ children, onClick, disabled }: Box & { onClick?: () => void; disabled?: boolean }) => (
  <button onClick={onClick} disabled={disabled}>{children}</button>
)
export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />
export const ErrorNotice = ({ message }: { message?: string | null }) => (message ? <div role="alert">{message}</div> : null)
export const PageHeader = ({ title, subtitle, actions }: { title: string; subtitle: string; actions: ReactNode }) => (
  <header><h1>{title}</h1><p>{subtitle}</p>{actions}</header>
)
export const SegmentedControl = ({ segments, onChange }: { segments: { key: string; label: string }[]; onChange: (key: string) => void }) => (
  <nav>{segments.map(({ key, label }) => <button key={key} onClick={() => onChange(key)}>{label}</button>)}</nav>
)
