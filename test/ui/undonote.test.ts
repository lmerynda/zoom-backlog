import { describe, expect, it } from 'vitest'
import type { Change, Op, ProductState } from '../../src/core/types.ts'
import { cutNames, liveWords, noticeText, noticeWords, say } from '../../src/ui/undonote.ts'

const ch = (seq: number, ops: Op[], undoes: number | null = null): Change => ({ seq, at: '2026-12-01T10:00:00Z', actor: 'user', runId: null, reason: `change ${seq}`, ops, undoes, undoneBy: null })
const status = (id: string, before: string, after: string): Op => ({ op: 'item.update', id, before: { status: before }, after: { status: after } }) as Op
const st = (title: string) => ({ items: [{ id: 'sync-queue', title }], changes: [] }) as unknown as ProductState

// Round ten L4: a redo says what it redid, as an undo says what it undid.
describe('the Undo notice', () => {
  it('speaks for Mark done, Drop, Reopen, a move and a rename, by the card\'s name, and for nothing else', () => {
    const s = st('Persist the unsent edit queue to disk')
    expect(noticeWords(ch(1, [status('sync-queue', 'open', 'done')]), s)).toEqual({ did: 'Marked done', title: 'Persist the unsent edit queue to disk', tail: '', next: null })
    expect(noticeWords(ch(2, [status('sync-queue', 'open', 'dropped')]), s)).toEqual({ did: 'Dropped', title: 'Persist the unsent edit queue to disk', tail: '', next: null })
    expect(noticeWords(ch(3, [status('sync-queue', 'done', 'open')]), s)).toEqual({ did: 'Reopened', title: 'Persist the unsent edit queue to disk', tail: '', next: null })
    // Round twelve P1: a move and a rename say their result (it had no notice at all).
    expect(noticeWords(ch(4, [{ op: 'item.update', id: 'sync-queue', before: { title: 'Café 🙂' }, after: { title: 'Persist the unsent edit queue to disk' } } as Op]), s)).toEqual({ did: 'Renamed', title: 'Café 🙂', tail: 'to', next: 'Persist the unsent edit queue to disk' })
    expect(noticeWords(ch(8, [{ op: 'item.update', id: 'sync-queue', before: { horizon: 'week', rank: 3 }, after: { horizon: 'month', rank: 12 } } as Op]), s)).toEqual({ did: 'Moved', title: 'Persist the unsent edit queue to disk', tail: 'to This month', next: null })
    expect(noticeWords(ch(9, [{ op: 'item.update', id: 'sync-queue', before: { horizon: 'month' }, after: { horizon: '2028-Q3' } } as Op]), s)?.tail).toBe('to Q3 2028')
    expect(noticeWords(ch(10, [{ op: 'item.update', id: 'sync-queue', before: { summary: 'a' }, after: { summary: 'b' } } as Op]), s)).toBeNull()
    expect(noticeWords(ch(5, [status('gone', 'open', 'done')]), s)).toBeNull()
    expect(noticeWords(ch(6, []), s)).toBeNull()
    expect(noticeWords(ch(7, [status('sync-queue', 'open', 'done'), status('sync-queue', 'done', 'dropped')]), s)).toBeNull()
  })
  it('says the change, then that it is undone with a Redo, then redone with an Undo', () => {
    const o = { did: 'Marked done', title: 'Café 🙂 queue' }
    expect(noticeText({ ...o, step: 'did' })).toMatchObject({ what: 'Marked done "Café 🙂 queue"', word: 'Undo' })
    expect(noticeText({ ...o, step: 'undone' })).toMatchObject({ what: 'Undone: marked done "Café 🙂 queue"', word: 'Redo' })
    expect(noticeText({ ...o, step: 'redone' })).toMatchObject({ what: 'Redone: marked done "Café 🙂 queue"', word: 'Undo' })
  })
  it('keeps where a moved card went apart from its name, the only part ever cut', () => {
    const m = noticeText({ did: 'Moved', title: 'Move Export into the note menu', tail: 'to This month', step: 'undone' })
    expect(m).toEqual({ what: 'Undone: moved "Move Export into the note menu" to This month', words: { lead: 'Undone: moved', title: 'Move Export into the note menu', tail: 'to This month', next: null, after: '' }, word: 'Redo' })
    expect(say({ lead: 'Groomer changed 2 cards', title: null, tail: '', next: null, after: '' })).toBe('Groomer changed 2 cards')
    expect(say({ lead: 'Groomer renamed', title: 'a', tail: 'to', next: 'b', after: 'in Harbor Notes' })).toBe('Groomer renamed "a" to "b" in Harbor Notes')
    // Round thirteen P5: a rename's new name is a name of its own after "to", quoted and cut on its own.
    expect(noticeText({ did: 'Renamed', title: 'Export', tail: 'to', next: 'Keep exported notes available offline', step: 'undone' })).toEqual({ what: 'Undone: renamed "Export" to "Keep exported notes available offline"', words: { lead: 'Undone: renamed', title: 'Export', tail: 'to', next: 'Keep exported notes available offline', after: '' }, word: 'Redo' })
    // Round fifteen N3: the words keep both names whole (the notice cuts them to its room, fitNote): a cut to 48 characters
    // first made two names sharing a 78-character start read the same.
    expect(noticeText({ did: 'Renamed', title: 'Export', tail: 'to', next: `${'ż'.repeat(60)}`, step: 'did' }).words.next).toBe('ż'.repeat(60))
  })
  // Round fourteen N5: a rename whose two names cut from the front read the same is cut where they differ (at 320 it said
  // 'Undone: renamed "Stop the white fl…" to "Stop the white fl…"').
  it('cuts a rename\'s two names from the word they first differ in where cuts from the front would read the same', () => {
    const long = 'Stop the white flash of the dark theme at launch', short = 'Stop the white flash at launch'
    expect(cutNames([long, short], 17)).toEqual(['…of the dark theme…', '…at launch'])
    // Round fifteen N3: the old name keeps its head where it fits with what differs.
    expect(cutNames([short, long], 17)).toEqual(['Stop … at launch', '…of the dark theme…'])
    // Cuts from the front that differ, or names whole, stay as they are; one name is cut from the front.
    expect(cutNames(['Export', 'Keep exported notes available offline'], 10)).toEqual(['Export', 'Keep expor…'])
    expect(cutNames([long, short], 60)).toEqual([long, short])
    expect(cutNames([long], 10)).toEqual(['Stop the w…'])
    // A rename's old name keeps 8 characters however small the room.
    // (Round fifteen N3: with no room the new name is a bare "…" and the old one what differs, never its shared start.)
    expect(cutNames(['Persist the queue', 'Persist the unsent edit queue'], 0)).toEqual(['…queue', '…'])
    expect(cutNames(['Persist the queue', 'Persist the unsent edit queue'], 8)).toEqual(['…queue', '…unsent e…'])
    // The new name only adds words: the old one is shown whole from the differing word, the new one with what it adds.
    expect(cutNames(['Sync queue', 'Sync queue for Żółć 日本語 notes'], 8)).toEqual(['…queue', '…queue fo…'])
    // A first difference inside a word longer than the room is entered halfway to it, never splitting a character.
    const a = `${'ż'.repeat(30)}a🙂 tail`, b = `${'ż'.repeat(30)}b🙂 tail`
    expect(cutNames([a, b], 10)).toEqual([`…${'ż'.repeat(5)}a🙂 ta…`, `…${'ż'.repeat(5)}b🙂 ta…`])
    expect(cutNames(['Same name', 'Same name'], 4)).toEqual(['Same name'.slice(0, 8) + '…', 'Same…'])
  })
  it('keeps a long name whole in its words; the cut to the room never splits a character', () => {
    const t = `${'é'.repeat(47)}🙂🙂`
    expect(noticeText({ did: 'Dropped', title: t, step: 'redone' }).what).toBe(`Redone: dropped "${t}"`)
    expect(cutNames([t], 48)).toEqual([`${'é'.repeat(47)}🙂…`])
  })
  // Round fifteen N3 (Astra 3, Fable 2): after a shared 78-character start, "airplane-mode sessions" to "low-battery
  // sessions" showed two identical names at 320 in Rename, Undo and Redo. The head of the old name and the words where
  // they differ are kept, the shared middle cut; the whole names stay in the words, for the accessible label.
  it('keeps the head of a rename\'s old name and the words where the two differ, cutting the shared middle', () => {
    const was = 'Keep the last confirmed offline export available after the device restarts in airplane-mode sessions'
    const now = 'Keep the last confirmed offline export available after the device restarts in low-battery sessions'
    expect(cutNames([was, now], 36)).toEqual(['Keep the … airplane-mode sessions', '…low-battery sessions'])
    expect(cutNames([was, now], 50)).toEqual(['Keep the last confirmed … airplane-mode sessions', '…low-battery sessions'])
    expect(cutNames([was, now], 22)).toEqual(['…airplane-mode sessions', '…low-battery sessions'])
    expect(cutNames([was, now], 12)).toEqual(['…airplane-mod…', '…low-battery…'])
    for (const n of [0, 1, 8, 12, 20, 30, 40, 60, 99]) { const [a, b] = cutNames([was, now], n); expect(a).not.toBe(b) }
    expect(cutNames([was, now], 100)).toEqual([was, now])
    const t = noticeText({ did: 'Renamed', title: was, tail: 'to', next: now, step: 'undone' })
    expect(t.what).toBe(`Undone: renamed "${was}" to "${now}"`)
    // Fable 2 at 1440: the card stays named by its head ('"…launch" to "…start"' named none).
    expect(cutNames(['Stop the white flash of the dark theme at launch', 'Stop the white flash of the dark theme at start'], 30)).toEqual(['Stop the white flash … launch', '…start'])
  })
})

// Round eleven L5: on a phone a groomer's change is said, with the card its Show goes to.
describe('the groomer\'s notice', () => {
  const g = (ops: Op[]): Change => ({ ...ch(9, ops), actor: 'groomer' })
  const s = { product: { id: 'harbor', name: 'Harbor Notes' }, items: [{ id: 'export-menu', title: 'Move Export into the note menu' }, { id: 'sync-queue', title: 'Persist the unsent edit queue to disk' }], changes: [] } as unknown as ProductState
  const upd = (id: string, before: object, after: object) => ({ op: 'item.update', id, before, after }) as Op
  it('says a move, a status and a rename by the card\'s name and goes to that card', () => {
    expect(liveWords(g([upd('export-menu', { horizon: 'week' }, { horizon: 'month' })]), s, { product: 'harbor', selected: null })).toEqual({ what: 'Groomer moved "Move Export into the note menu" to This month', words: { lead: 'Groomer moved', title: 'Move Export into the note menu', tail: 'to This month', next: null, after: '' }, node: 'i:export-menu' })
    expect(liveWords(g([upd('export-menu', { horizon: 'month' }, { horizon: '2028-Q3' })]), s, { product: 'harbor', selected: null })?.what).toBe('Groomer moved "Move Export into the note menu" to Q3 2028')
    expect(liveWords(g([upd('sync-queue', { status: 'open' }, { status: 'done' })]), s, { product: 'harbor', selected: null })?.what).toBe('Groomer marked "Persist the unsent edit queue to disk" done')
    expect(liveWords(g([upd('sync-queue', { status: 'open' }, { status: 'dropped' })]), s, { product: 'harbor', selected: null })?.what).toBe('Groomer dropped "Persist the unsent edit queue to disk"')
    expect(liveWords(g([upd('sync-queue', { title: 'Café 🙂' }, { title: 'Persist the unsent edit queue to disk' })]), s, { product: 'harbor', selected: null })?.what).toBe('Groomer renamed "Café 🙂" to "Persist the unsent edit queue to disk"')
    expect(liveWords(g([upd('sync-queue', { summary: 'a' }, { summary: 'b' })]), s, { product: 'harbor', selected: null })?.what).toBe('Groomer changed "Persist the unsent edit queue to disk"')
  })
  // Round fourteen N1: seen from another product (Ledgerly) or the portfolio, a notice names the product it is about
  // (its Show opened Ledgerly's Changes on an unrelated row).
  it('names the product of a change seen from another product or the portfolio, after the names, never cut', () => {
    const drop = g([upd('export-menu', { status: 'open' }, { status: 'dropped' })])
    expect(liveWords(drop, s, { product: 'ledgerly', selected: null })).toEqual({ what: 'Groomer dropped "Move Export into the note menu" in Harbor Notes', words: { lead: 'Groomer dropped', title: 'Move Export into the note menu', tail: '', next: null, after: 'in Harbor Notes' }, node: 'i:export-menu' })
    expect(liveWords(drop, s, { product: null, selected: null })?.what).toBe('Groomer dropped "Move Export into the note menu" in Harbor Notes')
    expect(liveWords(g([upd('sync-queue', { title: 'Café 🙂' }, { title: 'Queue' })]), s, { product: 'trailhead', selected: null })?.what).toBe('Groomer renamed "Café 🙂" to "Queue" in Harbor Notes')
    expect(liveWords(g([upd('export-menu', { horizon: 'week' }, { horizon: 'month' })]), s, { product: 'trailhead', selected: null })?.what).toBe('Groomer moved "Move Export into the note menu" to This month in Harbor Notes')
    expect(liveWords(g([upd('sync-queue', { rank: 1 }, { rank: 2 }), upd('export-menu', { rank: 2 }, { rank: 1 })]), s, { product: 'ledgerly', selected: null })?.what).toBe('Groomer changed 2 cards in Harbor Notes')
    const plan = { horizon: 'week', goal: 'Nobody loses a note offline.', from: '2026-11-30', to: '2026-12-06', evidence: [] }
    expect(liveWords(g([{ op: 'plan.set', before: plan, after: { ...plan, goal: 'Ever.' } } as Op]), s, { product: 'ledgerly', selected: null })?.what).toBe("Groomer changed This week's goal in Harbor Notes")
  })
  it('counts the cards of a change of several, and goes to the first', () => {
    expect(liveWords(g([upd('sync-queue', { rank: 1 }, { rank: 2 }), upd('export-menu', { rank: 2 }, { rank: 1 })]), s, { product: 'harbor', selected: null })).toMatchObject({ what: 'Groomer changed 2 cards', node: 'i:sync-queue' })
    expect(liveWords(g([upd('sync-queue', { rank: 1 }, { rank: 2 }), upd('sync-queue', { summary: 'a' }, { summary: 'b' })]), s, { product: 'harbor', selected: null })?.what).toBe('Groomer changed "Persist the unsent edit queue to disk"')
  })
  // Round fourteen N3: a change of several cards that holds the selected one names it and where it went, the rest counted,
  // and goes to it (it said "Groomer changed 2 cards" and the selection cleared).
  it('names the selected card and its result in a change of several, the others counted, and goes to it', () => {
    const batch = g([upd('export-menu', { horizon: 'week' }, { horizon: 'month' }), upd('sync-queue', { horizon: 'week' }, { horizon: 'later' })])
    expect(liveWords(batch, s, { product: 'harbor', selected: 'i:sync-queue' })).toEqual({ what: 'Groomer moved "Persist the unsent edit queue to disk" to Later and 1 more', words: { lead: 'Groomer moved', title: 'Persist the unsent edit queue to disk', tail: 'to Later', next: null, after: 'and 1 more' }, node: 'i:sync-queue' })
    expect(liveWords(batch, s, { product: 'ledgerly', selected: 'i:sync-queue' })?.what).toBe('Groomer moved "Persist the unsent edit queue to disk" to Later and 1 more in Harbor Notes')
    expect(liveWords(g([upd('export-menu', { status: 'open' }, { status: 'done' }), upd('sync-queue', { title: 'Café 🙂' }, { title: 'Queue' }), upd('x', { rank: 1 }, { rank: 2 })]), s, { product: 'harbor', selected: 'i:sync-queue' })?.what).toBe('Groomer renamed "Café 🙂" to "Queue" and 2 more')
    expect(liveWords(batch, s, { product: 'harbor', selected: 'i:other' })).toMatchObject({ what: 'Groomer changed 2 cards', node: 'i:export-menu' })
    expect(liveWords(batch, s, { product: 'harbor', selected: 'h:harbor:week' })?.what).toBe('Groomer changed 2 cards')
    // Two ops on the selected card in one batch: no one result to name.
    expect(liveWords(g([upd('sync-queue', { horizon: 'week' }, { horizon: 'later' }), upd('sync-queue', { status: 'open' }, { status: 'done' }), upd('export-menu', { rank: 1 }, { rank: 2 })]), s, { product: 'harbor', selected: 'i:sync-queue' })?.what).toBe('Groomer changed 2 cards')
  })
  // Round thirteen P3: a goal changed names its horizon, and its Show goes to that horizon's column (it said nothing).
  it('says a goal changed by its horizon and goes to that column', () => {
    const plan = { horizon: 'week', goal: 'Nobody loses a note offline.', from: '2026-11-30', to: '2026-12-06', evidence: [] }
    expect(liveWords(g([{ op: 'plan.set', before: plan, after: { ...plan, goal: 'Nobody loses a note, ever.' } } as Op]), s, { product: 'harbor', selected: null })).toEqual({ what: "Groomer changed This week's goal", words: { lead: "Groomer changed This week's goal", title: null, tail: '', next: null, after: '' }, node: 'h:harbor:week' })
    expect(liveWords(g([{ op: 'plan.set', before: null, after: { ...plan, horizon: 'month' } } as Op]), s, { product: 'harbor', selected: null })?.node).toBe('h:harbor:month')
  })
  it('says nothing of the user\'s own changes, nor of a change of no card', () => {
    expect(liveWords({ ...g([upd('export-menu', { horizon: 'week' }, { horizon: 'month' })]), actor: 'user' }, s, { product: 'harbor', selected: null })).toBeNull()
    expect(liveWords(g([{ op: 'source.groomed', sourceIds: ['s1'] } as Op]), s, { product: 'harbor', selected: null })).toBeNull()
    expect(liveWords(g([]), s, { product: 'harbor', selected: null })).toBeNull()
  })
})
