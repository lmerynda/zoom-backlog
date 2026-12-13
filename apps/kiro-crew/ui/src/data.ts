/**
 * Data access for the Zoom Backlog page.
 *
 * The shapes are Zoom Backlog's own (src/core/types.ts in the repository): the
 * app backend passes through what the Zoom Backlog server answers, so this page,
 * the viewer and the agent all read the same backlog.
 */
import { useAppApi } from '@kirocrew/app-sdk'
import { useCallback, useEffect, useState } from 'react'

export const API = '/apps/zoom-backlog/api'
export const AGENT = 'zoom-backlog-groomer'

export type Horizon = 'week' | 'month' | 'later' | `${number}-Q${1 | 2 | 3 | 4}`
export type Status = 'open' | 'done' | 'dropped'

export interface Product { id: string; name: string; vision: string }
export interface Evidence { sourceId: string; from: number; to: number; quote: string }
export interface Item {
  id: string; productId: string; parentId: string | null; kind: 'epic' | 'item'
  title: string; summary: string; horizon: Horizon; status: Status; rank: number
  blockedBy: string[]; evidence: Evidence[]
}
export interface HorizonPlan { horizon: 'week' | 'month'; goal: string; from: string; to: string; evidence: Evidence[] }
export interface SourceMeta {
  id: string; kind: 'transcript' | 'notes' | 'document'; title: string; occurredOn: string
  addedAt: string; lineCount: number; groomed: boolean
}
export interface Change {
  seq: number; at: string; actor: 'groomer' | 'user'; runId: string | null; reason: string
  undoes: number | null; undoneBy: number | null
}
export interface ProductState {
  product: Product; items: Item[]; plans: { week: HorizonPlan | null; month: HorizonPlan | null }
  sources: SourceMeta[]; changes: Change[]
}
export interface ProductSummary {
  product: Product; weekGoal: string | null; monthGoal: string | null
  openItems: number; ungroomedSources: number; lastChangeAt: string | null
}
export interface Config { backlog_url: string | null }

/** The reason in an API error: the backend answers `{code, error}`. */
export function errorText(error: unknown): string {
  const body = (error as { body?: string })?.body
  if (body) {
    try {
      return JSON.parse(body).error ?? body
    } catch {
      return body
    }
  }
  return error instanceof Error ? error.message : String(error)
}

export function errorCode(error: unknown): string | null {
  const body = (error as { body?: string })?.body
  try {
    return body ? (JSON.parse(body).code ?? null) : null
  } catch {
    return null
  }
}

/** GET `path` once per `generation`; null path loads nothing. */
export function useLoad<T>(path: string | null, generation: number) {
  const api = useAppApi()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<{ text: string; code: string | null } | null>(null)
  const [loading, setLoading] = useState(false)
  const [local, setLocal] = useState(0)

  useEffect(() => {
    if (path === null) return
    let cancelled = false
    setLoading(true)
    api
      .get<T>(path)
      .then((value) => {
        if (cancelled) return
        setData(value)
        setError(null)
      })
      .catch((reason) => {
        if (cancelled) return
        setData(null)
        setError({ text: errorText(reason), code: errorCode(reason) })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, generation, local])

  const reload = useCallback(() => setLocal((value) => value + 1), [])
  return { data, error, loading, reload }
}

/** The horizons in reading order: this week, this month, each quarter in turn, later. */
export function horizonOrder(horizons: Iterable<Horizon>): Horizon[] {
  const quarters = [...new Set(horizons)].filter((h) => /^\d+-Q[1-4]$/.test(h)).sort()
  return ['week', 'month', ...quarters, 'later'] as Horizon[]
}

export function horizonLabel(horizon: Horizon): string {
  if (horizon === 'week') return 'This week'
  if (horizon === 'month') return 'This month'
  if (horizon === 'later') return 'Later'
  return horizon.replace('-', ' ')
}

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'no changes yet'
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`
}
