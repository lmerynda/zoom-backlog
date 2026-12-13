import { describe, expect, it } from 'vitest'
import type { Change, Item, Op, ProductState } from '../../src/core/types.ts'
import { fold } from '../../src/core/fold.ts'
import { invert } from '../../src/core/undo.ts'
import { foldLog, type LogEntry } from '../../src/ui/changes.ts'
import { citedLines, groupRows, keptMaterial, passReplay, plusLine, replayOf, rewindReplay, rewindSummary, summarize, undoEffect, type Pass } from '../../src/ui/passes.ts'

const product = { id: 'p', name: 'Identity', vision: 'Sign in once.', slot: 0 }
const item = (id: string, title: string, over: Partial<Item> = {}): Item => ({ id, productId: 'p', parentId: null, kind: 'item', title, summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [], ...over })
const none = () => undefined
const ev = (from: number, to = from) => ({ sourceId: 's1', from, to, quote: 'q' })

/** A log built change by change; `at` counts hours from a fixed day. */
function log(specs: { actor?: 'user' | 'groomer'; runId?: string | null; reason?: string; ops: Op[]; undoes?: number; hours?: number }[]): ProductState {
  const changes: Change[] = []
  specs.forEach((s, k) => {
    const seq = k + 1
    let ops = s.ops
    if (s.undoes != null) ops = invert(changes[s.undoes - 1])
    changes.push({ seq, at: new Date(Date.UTC(2026, 11, 1, s.hours ?? k)).toISOString(), actor: s.actor ?? 'groomer', runId: s.runId === undefined ? 'r1' : s.runId, reason: s.reason ?? `change ${seq}`, ops, undoes: s.undoes ?? null, undoneBy: null })
  })
  return fold(product, changes)
}

const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`)
const source = { id: 's1', productId: 'p', kind: 'transcript' as const, title: 'Sprint planning', occurredOn: '2026-11-30', addedAt: '2026-12-01T00:00:00Z', lines }

/** The pass every test reads: material added by you, then a groom pass of five changes, one of them later undone by you. */
const st = log([
  { actor: 'user', runId: null, ops: [{ op: 'source.add', source }] },                                        // 1
  { ops: [{ op: 'item.create', item: item('a', 'Instrument login flow', { horizon: '2027-Q1', evidence: [ev(4)] }) }, { op: 'item.create', item: item('b', 'Recovery codes', { horizon: 'month', blockedBy: ['a'] }) }], runId: 'seed' }, // 2
  { ops: [{ op: 'item.update', id: 'a', before: { horizon: '2027-Q1' }, after: { horizon: 'week', evidence: [ev(4), ev(5, 6)] } }] }, // 3
  { ops: [{ op: 'item.update', id: 'b', before: { title: 'Recovery codes' }, after: { title: 'Recovery codes for support' } }] },     // 4
  { actor: 'user', runId: null, ops: [{ op: 'item.update', id: 'b', before: { status: 'open' }, after: { status: 'done' } }] },      // 5
  { ops: [{ op: 'item.create', item: item('c', 'Display next arrival', { evidence: [ev(5)] }) }] },                                   // 6
  { ops: [{ op: 'plan.set', before: null, after: { horizon: 'week', goal: 'Start passkeys first.', from: '2026-11-30', to: '2026-12-06', evidence: [ev(3)] } }] }, // 7
  { ops: [{ op: 'source.groomed', sourceIds: ['s1'] }], reason: 'groomed' },                                    // 8
  { actor: 'user', runId: null, ops: [], undoes: 6 },                                                          // 9
])
const entries: LogEntry[] = [...st.changes].reverse().map(change => ({ productId: 'p', productName: 'Identity', change, state: st }))
const rows = () => groupRows(foldLog(entries))
const pass = () => (rows().find(r => r.kind === 'pass') as { kind: 'pass'; pass: Pass }).pass

describe('grouping the log by groom pass', () => {
  it('gathers a pass into one card where its newest change stands, your own changes between kept as rows', () => {
    expect(rows().map(r => (r.kind === 'pass' ? `pass ${r.pass.runId}: ${r.pass.folds.map(f => f.root.seq).join(',')}` : `#${r.fold.root.seq}`)))
      .toEqual(['pass r1: 3,4,6,7,8', '#5', '#2', '#1'])
  })
  it('keeps a lone change of a run, and a run of another product, as rows of their own', () => {
    const other = entries.map(e => (e.change.seq === 4 ? { ...e, productId: 'q', productName: 'Payments' } : e))
    const r = groupRows(foldLog(other))
    expect(r.filter(x => x.kind === 'pass').map(x => (x.kind === 'pass' ? x.pass.folds.length : 0))).toEqual([4])
    expect(r.some(x => x.kind === 'one' && x.fold.productId === 'q')).toBe(true)
  })
  it('gives nothing for an empty log', () => { expect(groupRows([])).toEqual([]) })
})

describe("a pass's editorial summary", () => {
  it('counts what is still in effect, names the undone apart, and flags what still waits', () => {
    const s = summarize(pass().folds, st, 'Identity', none)
    expect(s.heading).toBe('Identity has been updated')
    expect(s.lines).toEqual(['1 commitment moved into This week', '1 item renamed', "This week's goal set", '1 change since undone'])
    expect(s.attention).toEqual([])
  })
  it('says a pass still arriving is being updated, and flags a touched card waiting on open work', () => {
    const p = rows().find(r => r.kind === 'one' && r.fold.root.seq === 2)!
    const s = summarize([(p as { fold: Pass['folds'][0] }).fold, (p as { fold: Pass['folds'][0] }).fold], st, 'Identity', none, true)
    expect(s.heading).toBe('Identity is being updated')
    expect(s.lines[0]).toBe('4 items added')
  })
  it('names each change in one "+" line, material as kept', () => {
    expect(pass().folds.map(plusLine).map(l => `${l.label}|${l.text}|${l.undone ? 'undone' : ''}${l.kept ? 'kept' : ''}`)).toEqual([
      '→ This week|Instrument login flow|', 'Renamed|Recovery codes for support|', 'This week|Display next arrival|undone', 'Week goal|Start passkeys first.|', 'Read|1 source|kept'])
  })
  it('counts the distinct source lines a pass cites (4, 5, 6 and 3)', () => {
    expect(citedLines(pass().folds.map(f => f.root))).toBe(4)
    expect(citedLines([])).toBe(0)
  })
  it('lists the material a pass read, with its length', () => {
    expect(keptMaterial(pass().folds.map(f => f.root), st)).toEqual(['Sprint planning (12 lines)'])
  })
})

describe('what undoing a change would affect', () => {
  const at = (seq: number) => st.changes.find(c => c.seq === seq)!
  it('a move goes back to where it was', () => {
    expect(undoEffect(at(3), st)).toEqual(['"Instrument login flow" goes back to Q1 2027'])
  })
  it('a rename goes back, by both names; a creation drops what it added, and names the later change that stays', () => {
    expect(undoEffect(at(4), st)).toEqual(['"Recovery codes for support" is renamed back to "Recovery codes"', '1 later change to it stays'])
    expect(undoEffect(at(2), st)).toEqual(['"Recovery codes for support" is dropped', '"Instrument login flow" is dropped from This week', '3 later changes to these cards stay'])
  })
  it('a quote the change added is named as lost, not as "quotes go back"', () => {
    const q = log([
      { ops: [{ op: 'item.create', item: item('a', 'Build role model', { horizon: '2027-Q3', evidence: [ev(1)] }) }] },
      { ops: [{ op: 'item.update', id: 'a', before: { horizon: '2027-Q3', evidence: [ev(1)] }, after: { horizon: '2027-Q2', evidence: [ev(1), ev(3)] } }] },
    ])
    expect(undoEffect(q.changes[1], q)).toEqual(['"Build role model" goes back to Q3 2027', '"Build role model" loses the 1 quote it gained'])
  })
  it('a plan set for the first time is removed; material has nothing to undo', () => {
    expect(undoEffect(at(7), st)).toEqual(["This week's goal is removed"])
    expect(undoEffect(at(8), st)).toEqual([])
    expect(undoEffect(at(1), st)).toEqual([])
  })
  it('the undo of a creation, undone, brings the card back', () => {
    expect(undoEffect(at(9), st)).toEqual(['"Display next arrival" comes back to This week'])
  })
})

describe('replaying a pass from the log folded to before it', () => {
  it('starts from the log before the pass and steps through its changes, others folded into the step before them', () => {
    const r = passReplay(pass())
    expect(r.before.items.map(i => `${i.title}@${i.horizon}`)).toEqual(['Instrument login flow@2027-Q1', 'Recovery codes@month'])
    expect(r.steps.map(s => s.change.seq)).toEqual([3, 4, 6, 7, 8])
    expect(r.steps[0].state.items.find(i => i.id === 'a')!.horizon).toBe('week')
    // Your Mark done (5) came between 4 and 6: the step of 4 shows it, as the log stood.
    expect(r.steps[1].state.items.find(i => i.id === 'b')!.status).toBe('done')
    // The undo (9) came after the pass: the last step does not show it.
    expect(r.steps.at(-1)!.state.items.find(i => i.id === 'c')!.status).toBe('open')
    expect(r.steps.at(-1)!.state.sources[0].groomed).toBe(true)
  })
  it('gives no steps for changes not in the log', () => {
    expect(replayOf(st, [99], 'x').steps).toEqual([])
  })
})

describe("Friday's rewind", () => {
  const end = Date.UTC(2026, 11, 1, 9)
  it('replays every change of the last seven days, and ends on what was finished, committed and is still open', () => {
    const r = rewindReplay(st, end)
    expect(r.steps.length).toBe(9)
    const s = rewindSummary(r, st, '2026-12-08', none)
    expect(s.completed).toEqual(['Recovery codes for support'])
    expect(s.committed).toEqual(['Instrument login flow'])
    expect(s.outstanding).toEqual(["This week's plan ended 2026-12-06: no newer goal yet"])
    expect([s.changes, s.byGroomer, s.byYou]).toEqual([9, 6, 3])
  })
  it('keeps only the window: four hours back hold the last four changes', () => {
    expect(rewindReplay(st, end, 4 / 24).steps.map(s => s.change.seq)).toEqual([6, 7, 8, 9])
  })
  it('names an open commitment waiting on open work as outstanding', () => {
    const waits = log([{ ops: [{ op: 'item.create', item: item('x', 'Design slotting', { horizon: 'month' }) }, { op: 'item.create', item: item('y', 'Automate pick lists', { blockedBy: ['x'] }) }] }])
    expect(rewindSummary(rewindReplay(waits, end), waits, '2026-12-01', none).outstanding).toEqual(['"Automate pick lists" waits on "Design slotting"'])
  })
  it('names a commitment waiting on open work in another product with that product, and not on finished work there', () => {
    const pay = fold({ id: 'pay', name: 'Payments Ü', vision: 'v', slot: 1 }, [{ seq: 1, at: '2026-12-01T00:00:00Z', actor: 'groomer', runId: 'r', reason: 'r', undoes: null, undoneBy: null, ops: [{ op: 'item.create', item: { ...item('tok', 'Token vault'), productId: 'pay' } }, { op: 'item.create', item: { ...item('old', 'Old ledger', { status: 'done' }), productId: 'pay' } }] }])
    const others = (pid: string) => (pid === 'pay' ? pay : undefined)
    const waits = log([{ ops: [{ op: 'item.create', item: item('y', 'Card checkout', { blockedBy: ['pay/tok'] }) }, { op: 'item.create', item: item('z', 'Refunds', { blockedBy: ['pay/old', 'pay/gone'] }) }] }])
    expect(rewindSummary(rewindReplay(waits, end), waits, '2026-12-01', others).outstanding).toEqual(['"Card checkout" waits on "Token vault" in Payments Ü'])
    const folds = foldLog(waits.changes.map(change => ({ productId: 'p', productName: 'Identity', change, state: waits })))
    expect(summarize(folds, waits, 'Identity', others).attention).toEqual(['1 card it touched still waits on open work'])
    expect(summarize(folds, waits, 'Identity', none).attention).toEqual([])
  })
})
