import { describe, expect, it } from 'vitest'
import type { Change, Op, ProductState } from '../../src/core/types.ts'
import { liveWords, noticeText, noticeWords } from '../../src/ui/undonote.ts'

const ch = (seq: number, ops: Op[], undoes: number | null = null): Change => ({ seq, at: '2026-12-01T10:00:00Z', actor: 'user', runId: null, reason: `change ${seq}`, ops, undoes, undoneBy: null })
const status = (id: string, before: string, after: string): Op => ({ op: 'item.update', id, before: { status: before }, after: { status: after } }) as Op
const st = (title: string) => ({ items: [{ id: 'sync-queue', title }], changes: [] }) as unknown as ProductState

// Round ten L4: a redo says what it redid, as an undo says what it undid.
describe('the Undo notice', () => {
  it('speaks for Mark done and Drop, by the card\'s name, and for nothing else', () => {
    const s = st('Persist the unsent edit queue to disk')
    expect(noticeWords(ch(1, [status('sync-queue', 'open', 'done')]), s)).toEqual({ did: 'Marked done', title: 'Persist the unsent edit queue to disk' })
    expect(noticeWords(ch(2, [status('sync-queue', 'open', 'dropped')]), s)).toEqual({ did: 'Dropped', title: 'Persist the unsent edit queue to disk' })
    expect(noticeWords(ch(3, [status('sync-queue', 'done', 'open')]), s)).toBeNull()
    expect(noticeWords(ch(4, [{ op: 'item.update', id: 'sync-queue', before: { title: 'a' }, after: { title: 'b' } } as Op]), s)).toBeNull()
    expect(noticeWords(ch(5, [status('gone', 'open', 'done')]), s)).toBeNull()
    expect(noticeWords(ch(6, []), s)).toBeNull()
    expect(noticeWords(ch(7, [status('sync-queue', 'open', 'done'), status('sync-queue', 'done', 'dropped')]), s)).toBeNull()
  })
  it('says the change, then that it is undone with a Redo, then redone with an Undo', () => {
    const o = { did: 'Marked done', title: 'Café 🙂 queue' }
    expect(noticeText({ ...o, step: 'did' })).toEqual({ what: 'Marked done "Café 🙂 queue"', word: 'Undo' })
    expect(noticeText({ ...o, step: 'undone' })).toEqual({ what: 'Undone: marked done "Café 🙂 queue"', word: 'Redo' })
    expect(noticeText({ ...o, step: 'redone' })).toEqual({ what: 'Redone: marked done "Café 🙂 queue"', word: 'Undo' })
  })
  it('cuts a long name to 48 characters, never splitting a character', () => {
    const t = `${'é'.repeat(47)}🙂🙂`
    expect(noticeText({ did: 'Dropped', title: t, step: 'redone' }).what).toBe(`Redone: dropped "${'é'.repeat(47)}…"`)
  })
})

// Round eleven L5: on a phone a groomer's change is said, with the card its Show goes to.
describe('the groomer\'s notice', () => {
  const g = (ops: Op[]): Change => ({ ...ch(9, ops), actor: 'groomer' })
  const s = { items: [{ id: 'export-menu', title: 'Move Export into the note menu' }, { id: 'sync-queue', title: 'Persist the unsent edit queue to disk' }], changes: [] } as unknown as ProductState
  const upd = (id: string, before: object, after: object) => ({ op: 'item.update', id, before, after }) as Op
  it('says a move, a status and a rename by the card\'s name and goes to that card', () => {
    expect(liveWords(g([upd('export-menu', { horizon: 'week' }, { horizon: 'month' })]), s)).toEqual({ what: 'Groomer moved "Move Export into the note menu" to This month', node: 'i:export-menu' })
    expect(liveWords(g([upd('export-menu', { horizon: 'month' }, { horizon: '2028-Q3' })]), s)?.what).toBe('Groomer moved "Move Export into the note menu" to Q3 2028')
    expect(liveWords(g([upd('sync-queue', { status: 'open' }, { status: 'done' })]), s)?.what).toBe('Groomer marked "Persist the unsent edit queue to disk" done')
    expect(liveWords(g([upd('sync-queue', { status: 'open' }, { status: 'dropped' })]), s)?.what).toBe('Groomer dropped "Persist the unsent edit queue to disk"')
    expect(liveWords(g([upd('sync-queue', { title: 'Café 🙂' }, { title: 'Persist the unsent edit queue to disk' })]), s)?.what).toBe('Groomer renamed "Café 🙂" to "Persist the unsent edit queue to disk"')
    expect(liveWords(g([upd('sync-queue', { summary: 'a' }, { summary: 'b' })]), s)?.what).toBe('Groomer changed "Persist the unsent edit queue to disk"')
  })
  it('counts the cards of a change of several, and goes to the first', () => {
    expect(liveWords(g([upd('sync-queue', { rank: 1 }, { rank: 2 }), upd('export-menu', { rank: 2 }, { rank: 1 })]), s)).toEqual({ what: 'Groomer changed 2 cards', node: 'i:sync-queue' })
    expect(liveWords(g([upd('sync-queue', { rank: 1 }, { rank: 2 }), upd('sync-queue', { summary: 'a' }, { summary: 'b' })]), s)?.what).toBe('Groomer changed "Persist the unsent edit queue to disk"')
  })
  it('says nothing of the user\'s own changes, nor of a change of no card', () => {
    expect(liveWords({ ...g([upd('export-menu', { horizon: 'week' }, { horizon: 'month' })]), actor: 'user' }, s)).toBeNull()
    expect(liveWords(g([{ op: 'source.groomed', sourceIds: ['s1'] } as Op]), s)).toBeNull()
    expect(liveWords(g([]), s)).toBeNull()
  })
})
