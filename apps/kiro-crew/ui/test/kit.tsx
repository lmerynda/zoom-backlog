/** Stands in for the kit's components (`@kirocrew/app-sdk/ui`): the same props on plain elements. */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { chats } from './sdk'

type Box = { children?: ReactNode }
export const Badge = ({ children }: Box) => <span>{children}</span>
export const Card = ({ children }: Box) => <section>{children}</section>
export const Btn = ({ primary: _, busy, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; busy?: boolean }) => (
  <button aria-busy={busy} {...rest} />
)
export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />
export const SearchInput = Input
export const Skeleton = ({ className }: { className?: string }) => <div data-testid="skeleton" className={className} />
export const ContentSkeleton = () => <div data-testid="rows" />
export const EmptyState = ({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) => (
  <div data-testid="empty"><b>{title}</b><p>{subtitle}</p>{action}</div>
)
/** As the host's: its own button hands the draft to a chat. */
export const ErrorNotice = ({ title, message, actions, footer, askAgent, askAgentPrompt }: {
  title?: string; message?: string | null; actions?: ReactNode; footer?: ReactNode; askAgent?: boolean; askAgentPrompt?: string
}) => message ? (
  <div role="alert">
    <b>{title}</b> {message} {actions} {askAgent && <button onClick={() => chats.handed.push(askAgentPrompt)}>Ask the agent to fix it</button>}
    {footer}
  </div>
) : null
export const PageHeader = ({ title, subtitle, actions }: { title: ReactNode; subtitle?: string; actions?: ReactNode }) => (
  <header><h1>{title}</h1><p>{subtitle}</p>{actions}</header>
)
export const SegmentedControl = ({ segments, value, onChange, ariaLabel, compact }: { segments: { key: string; label: string; icon?: ReactNode }[]; value: string; onChange: (key: string) => void; ariaLabel: string; compact: boolean }) => (
  <nav aria-label={ariaLabel}>{segments.map(({ key, label, icon }) => <button key={key} aria-label={label} onClick={() => onChange(key)}>{icon}{(!compact || key === value) && label}</button>)}</nav>
)
export const Select = ({ options, optionLabels, value, onChange, clearLabel, ...rest }: {
  options: string[]; optionLabels?: string[]; value: string; onChange: (value: string) => void; clearLabel?: string; 'aria-label'?: string
}) => (
  <select value={value} onChange={(event) => onChange(event.target.value)} {...rest}>
    {clearLabel && <option value="">{clearLabel}</option>}
    {options.map((option, at) => <option key={option} value={option}>{optionLabels?.[at] ?? option}</option>)}
  </select>
)
export const Modal = ({ title, children, footer, onClose }: Box & { title: ReactNode; footer?: ReactNode; onClose: () => void }) => (
  <div role="dialog"><h2>{title}</h2><button onClick={onClose}>Close</button>{children}{footer}</div>
)
export const SettingsSection = ({ title, children }: Box & { title: string }) => <section><h3>{title}</h3>{children}</section>
export const SettingsCard = ({ children }: Box) => <div>{children}</div>
export const SettingsInput = ({ label, value, onChange, description: _, ...rest }: {
  label: string; value: string; onChange: (value: string) => void; description?: string
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'>) => (
  <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} {...rest} />
)
