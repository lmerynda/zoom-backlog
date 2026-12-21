/** Where the Zoom Backlog server runs: the app's one setting. */
import { useAppApi } from '@kirocrew/app-sdk'
import { Badge, Btn, SettingsCard, SettingsInput, SettingsSection } from '@kirocrew/app-sdk/ui'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { API, type Status, plural, useBacklog, useSend } from './data'
import { clean } from './mask'
import { Failed, Muted, Raw } from './parts'
import { usePlace } from './place'

export function Settings() {
  const api = useAppApi()
  const { open } = usePlace()
  const { status, lost, retry } = useBacklog()
  const saved = status?.backlog_url ?? ''
  // What the person typed, null until they edit: the page's refreshes move the saved address, never this.
  const [draft, setDraft] = useState<string | null>(null)
  const address = draft ?? saved
  const { busy, error, send } = useSend()

  const save = () => send(async () => {
    const first = !saved
    const answer = await api.put<Status>(`${API}/config`, { backlog_url: address })
    setDraft(null)
    retry()
    if (first && answer.online) open({})
  })

  return (
    <SettingsSection title="Server">
      <SettingsCard>
        <SettingsInput
          label="Address"
          description="Where your Zoom Backlog server runs, such as http://127.0.0.1:5190. This page and the agent both use it."
          placeholder="http://127.0.0.1:5190"
          value={address}
          onChange={setDraft}
          onKeyDown={(event) => { if (event.key === 'Enter' && address.trim() && address !== saved) void save() }}
        />
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <Btn primary busy={busy} disabled={!address.trim() || address === saved} onClick={() => void save()}><Check size={14} /> Save</Btn>
          {lost && <Badge variant="err">The dashboard is not answering</Badge>}
          {!lost && status?.online && <><Badge variant="ok">Connected</Badge><Muted>{plural(status.products, 'product')}</Muted></>}
          {!lost && status?.error && <><Badge variant="err">Not answering</Badge><Muted>{clean(status.error)}</Muted></>}
          {!lost && status?.detail && <div className="basis-full"><Raw>{status.detail}</Raw></div>}
        </div>
        {error && <div className="px-4 pb-3"><Failed className="" title="The address was not saved" failure={error} /></div>}
      </SettingsCard>
    </SettingsSection>
  )
}
