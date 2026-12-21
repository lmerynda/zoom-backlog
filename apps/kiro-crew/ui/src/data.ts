/**
 * What the page reads, and how it stays current.
 *
 * The shapes are Zoom Backlog's own (src/core/types.ts in the repository): the app
 * backend passes through what the server answers. The page asks `/status` every few
 * seconds and reads its data again only when that says something changed. A read
 * that fails leaves the last good one on screen, is said to be old, and is made again
 * until it works.
 */
import { useAppApi, useAppInfo } from '@kirocrew/app-sdk'
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react'

export const API = '/apps/zoom-backlog/api'
const FOLLOW_MS = 4_000

export type Horizon = 'week' | 'month' | 'later' | `${number}-Q${1 | 2 | 3 | 4}`
export type ItemStatus = 'open' | 'done' | 'dropped'
export type SourceKind = 'transcript' | 'notes' | 'document'

export interface Product { id: string; name: string; vision: string }
export interface Evidence { sourceId: string; from: number; to: number; quote: string }
export interface ItemHead {
  id: string; productId: string; parentId: string | null; kind: 'epic' | 'item'
  title: string; summary: string; horizon: Horizon; status: ItemStatus; rank: number
  /** Item ids; from `/items`, and in a product's state for another product's item, `<product>/<item>`. */
  blockedBy: string[]
}
export interface Item extends ItemHead { evidence: Evidence[] }
export interface Plan { horizon: 'week' | 'month'; goal: string; from: string; to: string; evidence: Evidence[] }
export interface SourceMeta {
  id: string; kind: SourceKind; title: string; occurredOn: string
  addedAt: string; lineCount: number; groomed: boolean
}
export interface Source { id: string; kind: SourceKind; title: string; occurredOn: string; lines: string[] }
export type Op =
  | { op: 'product.update'; after: Partial<Product> }
  | { op: 'source.add'; source: { id: string; title: string } }
  | { op: 'item.create'; item: Item }
  | { op: 'item.update'; id: string; before: Partial<Item>; after: Partial<Item> }
  | { op: 'plan.set'; before: Plan | null; after: Plan | null }
  | { op: 'source.groomed'; sourceIds: string[] }
export interface Change {
  seq: number; at: string; actor: 'groomer' | 'user'; runId: string | null; reason: string
  ops: Op[]; undoes: number | null; undoneBy: number | null
}
export interface ProductState {
  /** The server it was read from: what is done to it is meant for that one. `server_id`: as links name it. */
  server: string; server_id: string
  product: Product; items: Item[]; plans: { week: Plan | null; month: Plan | null }
  sources: SourceMeta[]; changes: Change[]
}
export interface ProductSummary {
  product: Product; weekGoal: string | null; monthGoal: string | null
  openItems: number; ungroomedSources: number; lastChangeAt: string | null
}
export interface Status {
  backlog_url: string | null; server_id: string | null; online: boolean; error: string | null; detail: string | null; stack: string | null
  version: string; read_at: string | null; products: number
}

// ── Following the server ────────────────────────────────────────────────────

export interface Backlog {
  status: Status | null
  /** The dashboard itself did not answer the last question. */
  lost: boolean
  /** Asks again now; every open read is made again as well. */
  retry: () => void
  stamp: string
  read: Map<string, unknown>
  /** The reads on screen that could not be made again, by server and path, and when each was last made. */
  old: ReadonlyMap<string, string>
  /** Says that the read `key` on screen is from `at`, or is current again (null). */
  setOld: (key: string, at: string | null) => void
}

export const BacklogContext = createContext<Backlog | null>(null)
export const useBacklog = () => useContext(BacklogContext) as Backlog

export function useFollowing(): Backlog {
  const api = useAppApi()
  const { active } = useAppInfo()
  const [status, setStatus] = useState<Status | null>(null)
  const [lost, setLost] = useState(false)
  const [tries, retry] = useReducer((count: number) => count + 1, 0)
  const read = useRef(new Map<string, unknown>()).current
  const [old, changeOld] = useState<ReadonlyMap<string, string>>(new Map())
  const setOld = useCallback((key: string, at: string | null) => changeOld((now) => {
    if ((now.get(key) ?? null) === at) return now
    const next = new Map(now)
    if (at) next.set(key, at)
    else next.delete(key)
    return next
  }), [])

  useEffect(() => {
    if (active === false) return
    let current = true
    let asked = 0, heard = 0
    const ask = () => {
      const turn = ++asked
      /** Takes what the answer says, unless that of a later question was heard already. */
      const hear = (take: () => void) => {
        if (!current || turn < heard) return
        heard = turn
        take()
      }
      api.get<Status>(`${API}/status`).then(
        (answer) => hear(() => { setStatus(answer); setLost(false) }),
        () => hear(() => setLost(true)),
      )
    }
    ask()
    const timer = setInterval(ask, FOLLOW_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [api, active, tries])

  const stamp = `${status?.online} ${status?.version} ${lost} ${tries}`
  return useMemo(() => ({ status, lost, retry, stamp, read, old, setOld }), [status, lost, retry, stamp, read, old, setOld])
}

/** What did not work, in words for the person, and the raw reason, which a notice keeps under "Details". */
export interface Failure { text: string; detail: string | null }

export interface Read<T> { data: T | null; error: (Failure & { missing: boolean }) | null }

interface Kept { data: unknown; at: string }

/**
 * GET `path` now and whenever the backlog changes. The last good answer stays until the next one; a read that
 * fails is made again every few seconds. An answer that was overtaken by a later question is not used, nor is what
 * another server answered before the address was changed.
 */
export function useRead<T>(path: string): Read<T> {
  const api = useAppApi()
  const { status, stamp, read, setOld } = useBacklog()
  const key = `${status?.backlog_url} ${path}`
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const [tries, again] = useReducer((count: number) => count + 1, 0)
  const [error, setError] = useState<(Failure & { key: string; missing: boolean }) | null>(null)
  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    api.get<T>(`${API}${path}`).then(
      (data) => {
        if (!current) return
        read.set(key, { data, at: new Date().toISOString() } satisfies Kept)
        setError(null)
        setOld(key, null)
        redraw()
      },
      (reason) => {
        if (!current) return
        const missing = isGone(reason)
        setError({ key, missing, ...failureOf(reason) })
        if (missing) return
        setOld(key, (read.get(key) as Kept | undefined)?.at ?? null)
        timer = setTimeout(again, FOLLOW_MS)
      },
    )
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [api, path, key, stamp, read, setOld, tries])
  useEffect(() => () => setOld(key, null), [key, setOld])
  return { data: ((read.get(key) as Kept | undefined)?.data as T | undefined) ?? null, error: error?.key === key ? error : null }
}

/** One write at a time: its failure, and whether it is still on its way. */
export function useSend() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Failure | null>(null)
  const send = useCallback(async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (reason) {
      setError(failureOf(reason))
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, send, clear: () => setError(null) }
}

/** The app's own backend answers `{code, error, detail}`: `error` is in words. Whatever else comes back is a raw reason. */
export function failureOf(reason: unknown): Failure {
  const { status, body, message } = reason as { status?: number; body?: string; message: string }
  if (status === undefined) return { text: 'The dashboard is not answering. Try again in a moment.', detail: message }
  try {
    const { error, detail } = JSON.parse(body as string) as { error: string; detail?: string | null }
    if (detail !== undefined) return { text: error, detail }
    return { text: STRANGE, detail: `${status}: ${error ?? body}` }
  } catch {
    return { text: STRANGE, detail: `${status}: ${body || message}` }
  }
}
const STRANGE = 'The dashboard did not pass this on to Zoom Backlog. Try again in a moment.'

/** Whether the server said that there is no such thing; a page of another program, or the dashboard's own 404, does not say that. */
function isGone(reason: unknown): boolean {
  const { status, body } = reason as { status?: number; body?: string }
  try {
    return status === 404 && (JSON.parse(body as string) as { code?: string }).code === 'not_found'
  } catch {
    return false
  }
}

/** Whether a call failed because the server, or the dashboard itself, could not be reached: it says nothing of what was sent. */
export function isUnreachable(error: unknown): boolean {
  const { status, body } = error as { status?: number; body?: string }
  return status === undefined || (status === 502 && (body ?? '').includes('"upstream_unreachable"'))
}

// ── Words ───────────────────────────────────────────────────────────────────

/** The horizons in reading order: this week, this month, each quarter in turn, later. */
export function horizonOrder(horizons: Iterable<Horizon>): Horizon[] {
  const quarters = [...new Set(horizons)].filter((h) => /^\d+-Q[1-4]$/.test(h)).sort()
  return ['week', 'month', ...quarters, 'later'] as Horizon[]
}

/** Inside a sentence: "for this week", "for Q3 2027". */
export const horizonWords = (horizon: Horizon) => horizonLabel(horizon).replace(/^[TL]/, (letter) => letter.toLowerCase())

export function horizonLabel(horizon: Horizon): string {
  if (horizon === 'week') return 'This week'
  if (horizon === 'month') return 'This month'
  if (horizon === 'later') return 'Later'
  return horizon.replace(/^(\d+)-(Q\d)$/, '$2 $1')
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`
}

/** Today as the plans write their days; a plan has ended on the day after its last one. */
export const today = () => new Date().toLocaleDateString('sv')

export const byRank = (a: ItemHead, b: ItemHead) => a.rank - b.rank || a.title.localeCompare(b.title)

/** Whether every word of `query` is in one of the texts. */
export function matches(query: string, ...texts: string[]): boolean {
  const text = texts.join('\n').toLocaleLowerCase()
  return query.toLocaleLowerCase().split(/\s+/).every((word) => text.includes(word))
}

// ── Changes ─────────────────────────────────────────────────────────────────

/** What a run of changes did to the items, each item counted once: "5 added, 2 moved". As in backend/grooming.py. */
export function tally(changes: Change[]): string {
  const kinds = ['added', 'finished', 'dropped', 'moved', 'changed'] as const
  const best = new Map<string, number>()
  const note = (item: string, kind: (typeof kinds)[number]) =>
    best.set(item, Math.min(best.get(item) ?? kinds.length, kinds.indexOf(kind)))
  for (const op of changes.flatMap((change) => change.ops)) {
    if (op.op === 'item.create') note(op.item.id, 'added')
    if (op.op === 'item.update') {
      const status = op.after.status
      note(op.id, status === 'done' ? 'finished' : status === 'dropped' ? 'dropped' : op.after.horizon ? 'moved' : 'changed')
    }
  }
  const found = [...best.values()]
  return kinds
    .map((kind, index) => [found.filter((value) => value === index).length, kind] as const)
    .filter(([count]) => count)
    .map(([count, kind]) => `${count} ${kind}`)
    .join(', ')
}

/** What one step did, and the item or source it did it to. */
export interface Step { text: string; item?: string; source?: string }

export function steps(change: Change): Step[] {
  return change.ops.flatMap((op): Step[] => {
    switch (op.op) {
      case 'item.create': return [{ text: op.item.kind === 'epic' ? 'added as an epic' : 'added', item: op.item.id }]
      case 'item.update': return [{ text: updateWords(op.before, op.after), item: op.id }]
      case 'plan.set': {
        const which = (op.after ?? op.before as Plan).horizon === 'week' ? 'Week goal' : 'Month goal'
        return [{ text: op.after ? `${which}: ${op.after.goal}` : `${which} removed` }]
      }
      case 'source.add': return [{ text: 'added', source: op.source.id }]
      case 'source.groomed': return op.sourceIds.map((source) => ({ text: 'groomed', source }))
      case 'product.update': return [{ text: op.after.name ? `Product renamed to ${op.after.name}` : 'Vision rewritten' }]
    }
  })
}

function updateWords(before: Partial<Item>, after: Partial<Item>): string {
  const words: string[] = []
  if (after.status) words.push({ open: 'reopened', done: 'finished', dropped: 'dropped' }[after.status])
  if (after.horizon && before.horizon) words.push(`${horizonLabel(before.horizon)} → ${horizonLabel(after.horizon)}`)
  if (after.title !== undefined) words.push('renamed')
  if (after.summary !== undefined) words.push('summary rewritten')
  if (after.parentId !== undefined) words.push(after.parentId ? 'moved to another epic' : 'taken out of its epic')
  if (after.blockedBy) words.push(after.blockedBy.length > (before.blockedBy ?? []).length ? 'got a blocker' : 'lost a blocker')
  if (after.rank !== undefined && !after.horizon) words.push('reordered')
  if (after.evidence && words.length === 0) words.push('new evidence')
  return words.join(', ') || 'changed'
}

/**
 * Whether what a change did still holds. An undone change holds again once its undo was undone, so the whole chain
 * counts, not the change's own mark: as `undoRoot` in src/core/undo.ts counts it, and `in_force` in backend/grooming.py.
 */
export function inForce(change: Change, changes: Change[]): boolean {
  const undo = changes.find((one) => one.seq === change.undoneBy)
  return !undo || !inForce(undo, changes)
}

/** What taking `change` back does to the change its chain of undos started from. */
export function takingBack(change: Change, changes: Change[]): 'Undo' | 'Redo' {
  const before = changes.find((one) => one.seq === change.undoes)
  if (before) return takingBack(before, changes)
  return inForce(change, changes) ? 'Undo' : 'Redo'
}

/** Whether a change can be taken back: material, and the note that it was groomed, stay. */
export const undoable = (change: Change) =>
  change.undoneBy === null && change.ops.some((op) => op.op !== 'source.add' && op.op !== 'source.groomed')

export interface Pass { key: string; actor: Change['actor']; run: string | null; changes: Change[] }

/** The log, newest first, cut into passes: one groomer run each, or the edits people made in between. */
export function passes(changes: Change[]): Pass[] {
  const found: Pass[] = []
  for (const change of [...changes].reverse()) {
    const same = change.runId === null
      ? found.at(-1)?.run === null && found.at(-1)
      : found.find((pass) => pass.run === change.runId)
    if (same) same.changes.push(change)
    else found.push({ key: change.runId ?? `by-hand-${change.seq}`, actor: change.actor, run: change.runId, changes: [change] })
  }
  return found
}
