/**
 * Starts a product: its name and what it is for. What was typed outlives Back, a closed dialog and another page, until
 * it is created or discarded. It belongs to the server it was begun for, and goes to another one only when the person says so.
 */
import { useAppApi, useNotify } from '@kirocrew/app-sdk'
import { Btn, ErrorNotice, Input, Modal } from '@kirocrew/app-sdk/ui'
import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import { API, type Failure, failureOf, useBacklog } from './data'
import { Failed, Label, Muted } from './parts'
import { usePlace } from './place'

/** `server`: the one the first word was written for; null until there is a word. */
interface Draft { server: string | null; name: string; vision: string; saving: boolean; failed: Failure | null }
const BLANK: Draft = { server: null, name: '', vision: '', saving: false, failed: null }
let draft = BLANK
const watchers = new Set<() => void>()
const put = (change: Partial<Draft>) => {
  draft = { ...draft, ...change }
  watchers.forEach((watcher) => watcher())
}
const useDraft = () => useSyncExternalStore((watcher) => { watchers.add(watcher); return () => { watchers.delete(watcher) } }, () => draft)
export const discardProduct = () => put(BLANK)
const write = (change: { name: string } | { vision: string }, server: string) => {
  const { name, vision } = { ...draft, ...change }
  put({ name, vision, server: name || vision ? draft.server ?? server : null })
}

/** `server`: where the page reads from now. */
export function NewProduct({ server, onClose }: { server: string; onClose: () => void }) {
  const api = useAppApi()
  const notify = useNotify()
  const { open } = usePlace()
  const { status, lost, retry } = useBacklog()
  const { server: begunFor, name, vision, saving, failed } = useDraft()
  const meant = begunFor ?? server
  const ids = useId()
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => { shown.current = false }
  }, [])
  const missing =
    lost ? 'The dashboard is not answering. Your text is kept.'
    : !status?.online ? 'The Zoom Backlog server is not answering. Your text is kept.'
    : meant !== server ? 'It was written for another server.'
    : !name.trim() ? 'Give it a name.'
    : !vision.trim() ? 'Say what it is for.'
    : null

  const create = async () => {
    put({ saving: true, failed: null })
    try {
      const { id } = await api.post<{ id: string }>(`${API}/products`, { server: meant, name: name.trim(), vision: vision.trim() })
      discardProduct()
      retry()
      if (!shown.current) return void notify(`Created “${name.trim()}”.`, { type: 'success' })
      onClose()
      open({ product: id })
    } catch (reason) {
      put({ saving: false, failed: failureOf(reason) })
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="New product"
      maxWidth={520}
      dismissDisabled={saving}
      deferInitialFocus // to the name, not to Close
      footer={
        <div className="flex flex-wrap items-center justify-end gap-3">
          {missing && !saving && <span className="basis-full sm:basis-auto text-right text-[12px] text-muted">{missing}</span>}
          <Btn onClick={() => { discardProduct(); onClose() }} disabled={saving}>{name || vision ? 'Discard' : 'Cancel'}</Btn>
          <Btn primary type="submit" form={`${ids}form`} busy={saving} disabled={missing !== null}>{saving ? 'Creating…' : 'Create product'}</Btn>
        </div>
      }
    >
      <form id={`${ids}form`} onSubmit={(event) => { event.preventDefault(); if (!missing && !saving) void create() }}>
        <fieldset disabled={saving} className="border-none p-0 m-0 min-w-0 flex flex-col gap-4">
          {meant !== server && !saving && (
            <ErrorNotice
              impact="partial"
              title="This was written for another server"
              message={`It is meant for ${meant}. The page now follows ${server}. Your text is kept: go back to the first address in Settings, or create it on this one.`}
              actions={<button type="button" onClick={() => put({ server, failed: null })}>Use it for {server}</button>}
            />
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}name`}>Name</Label>
            <Input id={`${ids}name`} className="flex-none" autoFocus value={name} onChange={(event) => write({ name: event.target.value }, server)} placeholder="Atlas Search" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}vision`}>What it is for</Label>
            <Input id={`${ids}vision`} className="flex-none" value={vision} onChange={(event) => write({ vision: event.target.value }, server)} placeholder="People find a shipment by typing what they know." />
            <Muted>One sentence. The agent weighs new material against it.</Muted>
          </div>
          {failed && <Failed className="" title="It was not created" failure={failed} ask="A new product could not be created in Zoom Backlog. Find out why. Its text is kept there, under New product." />}
        </fieldset>
      </form>
    </Modal>
  )
}

/** What was not created after its dialog was left: the dialog says it itself. */
export function NotCreated() {
  const { name, failed } = useDraft()
  return failed && <Failed title={`“${name.trim()}” was not created`} failure={{ ...failed, text: `${failed.text} Your text is kept under New product.` }} />
}
