/**
 * The meeting material being added, one draft per product. It lives outside the page's components, so it survives
 * Back, another page of the dashboard and a closed dialog, and goes only when it was added or discarded. It belongs to
 * the server it was begun for: when the page follows another one, it waits, and goes there only when the person says so.
 *
 * What the person set is kept apart from what the file suggests: another file brings its own title and kind,
 * and never changes what they wrote.
 */
import { useSyncExternalStore } from 'react'
import type { Captions } from '../../../../src/core/sources.ts'
import { type Failure, type SourceKind, type Status, today } from './data'

const ENDINGS = ['.txt', '.md', '.vtt', '.srt']
export const ACCEPT = ENDINGS.join(',')

/** The file chosen last. Until it is `ready`, the text on screen is still the one before it, from the file `before` or typed. */
export type ChosenFile =
  | { state: 'ready'; name: string }
  | { state: 'reading'; name: string; before: string | null }
  | { state: 'refused'; name: string; before: string | null; why: string }

/** What becomes of captions: only the times go, nothing goes, or everything goes that no one says. */
export type Keep = 'lines' | 'all' | 'speech'

export interface Draft {
  server: string
  /** Where it goes. The dialog opened over all products asks for it; its draft is kept under ''. */
  product: string
  text: string
  file: ChosenFile | null
  own: { title?: string; kind?: SourceKind; occurredOn?: string; keep?: Keep }
  saving: boolean
  /** What was not added, and why the last try failed. `heard`: what was known of the server then; a later word of it makes a lost connection old news. */
  failed: (Failure & { title: string; unreachable: boolean; heard: Status | null }) | null
}

const drafts = new Map<string, Draft>()
const watchers = new Set<() => void>()
/** The products whose draft was sent and not taken, with what it was called. */
let refused: { product: string; title: string; failure: Failure }[] = []
const changed = () => {
  refused = [...drafts].flatMap(([product, { failed }]) => (failed ? [{ product, title: failed.title, failure: failed }] : []))
  watchers.forEach((watcher) => watcher())
}
const watch = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher) } }
export const useRefused = () => useSyncExternalStore(watch, () => refused)
const blank = (server: string, product: string): Draft => ({ server, product, text: '', file: null, own: {}, saving: false, failed: null })
/** The dialog that shows a draft has made it. */
const draftOf = (key: string) => drafts.get(key) as Draft
const put = (key: string, change: Partial<Draft>) => {
  drafts.set(key, { ...draftOf(key), ...change })
  changed()
}

/** The draft of a product, a new one for `server` when none was begun; the same object until it changes. */
export function useDraft(key: string, server: string): Draft {
  return useSyncExternalStore(
    watch,
    () => {
      const draft = drafts.get(key)
      if (!draft || (draft.server !== server && !begun(draft))) drafts.set(key, blank(server, key))
      return draftOf(key)
    },
  )
}

export const begun = (draft: Draft) => draft.text !== '' || draft.file !== null || Object.keys(draft.own).length > 0

/** The file the text on screen came from. */
export const textFile = ({ file }: Draft): string | null => (file?.state === 'ready' ? file.name : file?.before ?? null)

/** What would be added: what the person set, else what the file or the text says. */
export function valuesOf(draft: Draft, captions: Captions) {
  const file = textFile(draft)
  const ending = ENDINGS.find((one) => file?.toLowerCase().endsWith(one)) ?? ''
  const kind = draft.own.kind ?? (ending === '.md' ? 'notes' : 'transcript')
  // Only a transcript is read as captions, and by itself only the times go.
  const keep = kind === 'transcript' && captions.cues > 0 ? (draft.own.keep === 'speech' && captions.unspoken.length === 0 ? 'lines' : draft.own.keep ?? 'lines') : 'all'
  return {
    title: draft.own.title ?? (file ? file.slice(0, -ending.length).replaceAll('_', ' ') : ''),
    kind,
    occurredOn: draft.own.occurredOn ?? today(),
    keep,
    text: keep === 'all' ? draft.text : captions[keep].join('\n'),
  }
}

// ── What the person does ────────────────────────────────────────────────────

/** The person wants it on the server the page follows now. Of several products they choose again: these are others. */
export const moveTo = (key: string, server: string) => put(key, { server, product: key })
export const setProduct = (key: string, product: string) => put(key, { product })
export const setOwn = (key: string, change: Draft['own']) => put(key, { own: { ...draftOf(key).own, ...change } })

/** The text typed or pasted over. It settles a refused file and overtakes one still being read. */
export function setText(key: string, text: string): void {
  const draft = draftOf(key)
  const file = textFile(draft)
  if (rewritten(draft.text, text)) {
    const { keep: _, ...own } = draft.own
    put(key, { text, file: null, own })
  } else put(key, { text, file: file === null ? null : { state: 'ready', name: file } })
}

/** Whether most of `now` is not from `before`: pasted over it, not corrected. Such a text is no longer the file's. */
function rewritten(before: string, now: string): boolean {
  const most = Math.min(before.length, now.length)
  let head = 0
  while (head < most && before[head] === now[head]) head += 1
  let tail = 0
  while (tail < most - head && before[before.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1
  return (head + tail) * 2 < now.length || now === ''
}

/** Reads a file into the draft, unless something newer was chosen or typed by the time it is read. */
export async function chooseFile(key: string, chosen: File): Promise<void> {
  const before = textFile(draftOf(key))
  const { name } = chosen
  const refuse = (why: string) => put(key, { file: { state: 'refused', name, before, why } })
  if (!ENDINGS.some((one) => name.toLowerCase().endsWith(one))) {
    refuse(`${name} is not a text file this page can read. Use ${ENDINGS.join(', ')}.`)
    return
  }
  const reading: ChosenFile = { state: 'reading', name, before }
  put(key, { file: reading })
  const text = await chosen.text().catch(() => null)
  const draft = drafts.get(key)
  if (draft?.file !== reading) return
  if (text === null) refuse(`${name} could not be read. Choose it again.`)
  else {
    const { keep: _, title, ...own } = draft.own
    put(key, { text, file: { state: 'ready', name }, own: title?.trim() ? { ...own, title } : own })
  }
}

/** Goes on with what was there before a file that was refused. */
export function keepBefore(key: string): void {
  const file = textFile(draftOf(key))
  put(key, { file: file === null ? null : { state: 'ready', name: file } })
}

export function discard(key: string): void {
  drafts.delete(key)
  changed()
}

/** Adds the draft with `post`. It is frozen on the way, gone once added, and whole again when that failed. */
export async function save(key: string, post: () => Promise<unknown>, failure: (reason: unknown) => Draft['failed']): Promise<boolean> {
  put(key, { saving: true, failed: null })
  try {
    await post()
  } catch (reason) {
    put(key, { saving: false, failed: failure(reason) })
    return false
  }
  discard(key)
  return true
}
