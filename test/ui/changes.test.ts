import { describe, expect, it } from 'vitest'
import type { Change, ProductState } from '../../src/core/types.ts'
import { cardsTouched, chainWords, describeOp, foldLog, headline, titleEnd, wordDiff, undoWords, type LogEntry, type Seg } from '../../src/ui/changes.ts'

/** A diff as text: removed words in [-…], added words in [+…], the "to" of a replacement as " → ". */
const show = (segs: Seg[]) => segs.map(g => (g.k === 'same' ? g.t : g.k === 'del' ? `[-${g.t}]` : g.k === 'to' ? ' → ' : `[+${g.t}]`)).join('')

describe('the words a text edit changed', () => {
  const head = 'The queue survives a restart or a crash. Done when airplane-mode edits are still there after killing the app.'
  it('marks a removed word in a short text, the rest kept whole', () => {
    expect(show(wordDiff('Persist the unsent edit queue', 'Persist the edit queue'))).toBe('Persist the [-unsent ]edit queue')
  })
  it('marks words added at the end, and a text from nothing or to nothing', () => {
    expect(show(wordDiff('Sync', 'Sync you can trust'))).toBe('Sync[+ you can trust]')
    expect(show(wordDiff('', 'x'))).toBe('[+x]')
    expect(show(wordDiff('x', ''))).toBe('[-x]')
    expect(show(wordDiff('same words', 'same words'))).toBe('same words')
  })
  it('shows only the end of a long text edited at its end, never the whole of either sentence', () => {
    const d = show(wordDiff(head, `${head} Now with a journal.`))
    expect(d).toBe('…killing the app.[+ Now with a journal.]')
  })
  it('shows a change in the middle with three words either side', () => {
    expect(show(wordDiff(head, head.replace('airplane-mode', 'offline')))).toBe('…crash. Done when [-airplane-mode] → [+offline] edits are still…')
  })
  it('reads words replaced side by side as one replacement', () => {
    expect(show(wordDiff('one two three four five six seven eight', 'one two three nine ten six seven eight'))).toBe('one two three [-four five] → [+nine ten] six seven eight')
  })
  it('cuts a long kept run between two changes to its ends', () => {
    expect(show(wordDiff('a b c d e f g h i j k l', 'X b c d e f g h i j k Y'))).toBe('[-a] → [+X] b c d … i j k [-l] → [+Y]')
    // Round sixteen N2: "…" stands for three words or more; a shorter run is shown whole ("…the white flash" hid "Stop").
    expect(show(wordDiff('a b c d e f g h i j', 'X b c d e f g h i Y'))).toBe('[-a] → [+X] b c d e f g h i [-j] → [+Y]')
    expect(show(wordDiff('Stop the white flash of the dark theme at launch', 'Stop the white flash at launch'))).toBe('Stop the white flash [-of the dark theme ]at launch')
    expect(show(wordDiff('a b c d e f g', 'a b c d e f g Ż'))).toBe('…e f g[+ Ż]')
    expect(show(wordDiff('a b c d e', 'a b c d e Ż'))).toBe('a b c d e[+ Ż]')
  })
  it('compares whole words, keeping non-ASCII and emoji intact', () => {
    expect(show(wordDiff('Café crème 🙂 ok', 'Café noir 🙃 ok'))).toBe('Café [-crème 🙂] → [+noir 🙃] ok')
  })
  it('puts a "to" between a removed word and the word that replaced it, so they never run together', () => {
    expect(show(wordDiff('open', 'done'))).toBe('[-open] → [+done]')
    expect(wordDiff('first', 'opening').map(g => g.k)).toEqual(['del', 'to', 'ins'])
    expect(show(wordDiff('Ship the first slice', 'Ship the opening slice'))).toBe('Ship the [-first] → [+opening] slice')
  })
  it('marks punctuation apart from the word it touches: a comma added after a word is the comma', () => {
    expect(show(wordDiff('note menu top row', 'note menu, top row'))).toBe('note menu[+,] top row')
    expect(show(wordDiff('Done (soon).', 'Done (today).'))).toBe('Done ([-soon] → [+today]).')
  })
  it('keeps a word whole with its inner hyphen or apostrophe, and counts only words as context', () => {
    expect(show(wordDiff("we don't sync", 'we do not sync'))).toBe("we [-don't] → [+do not] sync")
    expect(show(wordDiff('a, b, c, d, e, f, g', 'a, b, c, d, e, f, X'))).toBe('…d, e, f, [-g] → [+X]')
  })
  it('handles a rewrite too long to compare word by word as one removal and one addition', () => {
    const a = Array.from({ length: 300 }, (_, k) => `a${k}`).join(' '), b = Array.from({ length: 300 }, (_, k) => `b${k}`).join(' ')
    const d = wordDiff(a, b)
    expect(d.map(g => g.k)).toEqual(['del', 'to', 'ins'])
  })
})

describe('cards a change touches', () => {
  const c = (ops: Change['ops']): Change => ({ seq: 1, at: '', actor: 'groomer', runId: 'r', reason: '', ops, undoes: null, undoneBy: null })
  it('names each op\'s card once, a summary-only edit included', () => {
    expect(cardsTouched('harbor', [c([
      { op: 'item.update', id: 'sync-queue', before: { summary: 'a' }, after: { summary: 'b' } },
      { op: 'item.update', id: 'sync-queue', before: { title: 'a' }, after: { title: 'b' } },
      { op: 'plan.set', before: null, after: { horizon: 'month', from: '2026-12-01', to: '2026-12-31', goal: 'g', evidence: [] } },
      { op: 'source.groomed', sourceIds: ['s1'] },
    ])])).toEqual(['i:harbor:sync-queue', 'h:harbor:month', 'p:harbor'])
  })
  it('is empty for no changes', () => { expect(cardsTouched('harbor', [])).toEqual([]) })
})

const ch = (seq: number, reason: string, undoes: number | null = null): Change => ({ seq, at: '2026-11-29T10:00:00Z', actor: 'user', runId: null, reason, ops: [], undoes, undoneBy: null })

describe('undo button words', () => {
  const log = [ch(9, 'Moved "Ünïcode ✓" to This month'), ch(10, 'Undo of change 9: Moved', 9), ch(11, 'Redo of change 9: Moved', 10), ch(12, 'Undo of change 9: Moved', 11)]
  it('names the change it undoes', () => {
    expect(undoWords(log[0], log)).toEqual({ word: 'Undo', label: 'Undo #9: Moved "Ünïcode ✓" to This month' })
  })
  it('says Redo on an undo, naming the first change', () => {
    expect(undoWords(log[1], log)).toEqual({ word: 'Redo', label: 'Redo #9: Moved "Ünïcode ✓" to This month' })
  })
  it('alternates down a longer chain', () => {
    expect(undoWords(log[2], log).word).toBe('Undo')
    expect(undoWords(log[3], log)).toEqual({ word: 'Redo', label: 'Redo #9: Moved "Ünïcode ✓" to This month' })
  })
  it('stops at a change no longer in the log', () => {
    expect(undoWords(ch(30, 'Undo of change 2: Moved', 2), log)).toEqual({ word: 'Undo', label: 'Undo #30: Undo of change 2: Moved' })
  })
})

describe('the log folds a chain of undos and redos into the change it starts from', () => {
  const st = (changes: Change[]) => ({ changes }) as unknown as ProductState
  const entry = (c: Change, s: ProductState): LogEntry => ({ productId: 'harbor', productName: 'Harbor Notes', change: c, state: s })
  const chained = () => {
    const log = [ch(9, 'Moved "Ünïcode ✓" to This month'), ch(10, 'Undo of change 9: Moved', 9), ch(11, 'Redo of change 9: Moved', 10), ch(12, 'Undo of change 9: Moved', 11), ch(13, 'Renamed')]
    for (const c of log) c.undoneBy = log.find(x => x.undoes === c.seq)?.seq ?? null
    return log
  }
  it('gives one row per chain, where its newest step stands, newest first', () => {
    const log = chained(), s = st(log)
    const rows = foldLog([...log].reverse().map(c => entry(c, s)))
    expect(rows.map(r => [r.root.seq, r.chain.map(c => c.seq)])).toEqual([[13, []], [9, [10, 11, 12]]])
  })
  it('starts a chain from its oldest step still in the log', () => {
    const log = chained().slice(2), s = st(log)
    expect(foldLog([...log].reverse().map(c => entry(c, s))).map(r => [r.root.seq, r.chain.map(c => c.seq)])).toEqual([[13, []], [11, [12]]])
  })
  it("keeps two products' changes with the same number apart", () => {
    const a = ch(5, 'A'), b = ch(5, 'B')
    expect(foldLog([entry(a, st([a])), { ...entry(b, st([b])), productId: 'ledgerly' }]).length).toBe(2)
  })
  it('is empty for no entries', () => { expect(foldLog([])).toEqual([]) })
  // Round ten L4: the meta says where the chain stands, not every step ("undone #31, redone #32, undone #33" grew without end).
  it('words the last step only, naming the groomer when it took it', () => {
    const log = chained()
    expect(chainWords(log[0], log.slice(1, 4))).toBe('undone #12')
    expect(chainWords(log[0], log.slice(1, 3))).toBe('redone #11')
    expect(chainWords(log[0], log.slice(1, 2))).toBe('undone #10')
    expect(chainWords(log[0], [{ ...log[1], actor: 'groomer' }])).toBe('undone by the groomer #10')
    expect(chainWords(log[0], [log[1], { ...log[2], actor: 'groomer' }])).toBe('redone by the groomer #11')
    expect(chainWords(log[0], [])).toBe('')
  })
})

describe('the end of a log title that holds its pill', () => {
  it('splits before the last word, the space kept with the head', () => {
    expect(titleEnd('Marked "Persist the unsent edit queue to disk" done')).toEqual(['Marked "Persist the unsent edit queue to disk" ', 'done'])
  })
  it('keeps a one-word title whole as the end, and an empty or blank title empty', () => {
    expect(titleEnd('Renamed')).toEqual(['', 'Renamed'])
    expect(titleEnd('')).toEqual(['', ''])
    expect(titleEnd('   ')).toEqual(['', ''])
  })
  it('drops trailing spaces, keeps runs of spaces in the head, and keeps a non-ASCII last word whole', () => {
    expect(titleEnd('Moved "Café crème 🙂"  ')).toEqual(['Moved "Café crème ', '🙂"'])
    expect(titleEnd('Dropped "Zoë’s café"')).toEqual(['Dropped "Zoë’s ', 'café"'])
    expect(titleEnd('a  b')).toEqual(['a  ', 'b'])
  })
})

// Round fourteen N7: a groom pass's "groomed" headline said nothing; it reads as who did what.
describe('a log headline', () => {
  const st = { product: { id: 'harbor', name: 'Harbor Notes' }, items: [{ id: 'q', title: 'Persist the queue' }], changes: [] } as unknown as ProductState
  const c = (reason: string, ops: Change['ops'], actor: Change['actor'] = 'groomer'): Change => ({ seq: 1, at: '2026-12-01T10:00:00Z', actor, runId: null, reason, ops, undoes: null, undoneBy: null })
  it('is the reason where that is a sentence', () => {
    expect(headline(c('Read both sources', [{ op: 'source.groomed', sourceIds: ['a', 'b'] }]), st)).toBe('Read both sources')
  })
  it('reads a one-word reason as who did what, the rest counted', () => {
    expect(headline(c('groomed', [{ op: 'source.groomed', sourceIds: ['a', 'b', 'c'] }]), st)).toBe('Groomer read 3 sources')
    expect(headline(c('groomed', [{ op: 'source.groomed', sourceIds: ['a'] }]), st)).toBe('Groomer read 1 source')
    expect(headline(c(' Żółć ', [{ op: 'item.update', id: 'q', before: { status: 'open' }, after: { status: 'done' } }, { op: 'source.groomed', sourceIds: ['a'] }], 'user'), st)).toBe('You Persist the queue: status open → done, and 1 more')
    expect(headline(c('', [{ op: 'source.groomed', sourceIds: ['a', 'b'] }]), st)).toBe('Groomer read 2 sources')
    expect(headline(c('groomed', []), st)).toBe('groomed')
  })
})

// Round sixteen N2 (Opus 6): a rename's row read "Stop the white flash of the dark th…: title …theme at launch [on older
// Android tablets]", cut inside a word and with no verb.
describe('a rename in the change log', () => {
  const DARK = 'Stop the white flash of the dark theme at launch'
  const st = { items: [{ id: 'dark', title: `${DARK} on older Android tablets` }] } as unknown as ProductState
  const seg = (x: Seg) => (x.k === 'same' ? x.t : x.k === 'to' ? ' → ' : x.k === 'ins' ? `[+${x.t}]` : `[-${x.t}]`)
  const line = (l: ReturnType<typeof describeOp>[number]) => l.map(x => (typeof x === 'string' ? x : 'whole' in x ? `/ "${x.whole.map(seg).join('')}"` : seg(x))).join('')
  // Round seventeen N2 (Astra 6): the new name whole on a line of its own (" / ") where it fits, its added words marked.
  it('says "renamed to" and the new name whole under it, its added words marked, by the old name cut at a word boundary', () => {
    const [l] = describeOp({ op: 'item.update', id: 'dark', before: { title: DARK }, after: { title: `${DARK} on older Android tablets` } }, st)
    expect(line(l)).toBe('Stop the white flash of the dark…: renamed to / "Stop the white flash of the dark theme at launch[+ on older Android tablets]"')
    const [r] = describeOp({ op: 'item.update', id: 'dark', before: { title: DARK }, after: { title: 'Stop the white flash at launch' } }, st)
    expect(line(r)).toBe('Stop the white flash of the dark…: renamed to / "Stop the white flash at launch"')
  })
  it('marks a changed word in the whole new name, and a name over 80 characters shows the words it changed', () => {
    const [w] = describeOp({ op: 'item.update', id: 'dark', before: { title: DARK }, after: { title: 'Stop the white flash of the dark theme at startup' } }, st)
    expect(line(w)).toBe('Stop the white flash of the dark…: renamed to / "Stop the white flash of the dark theme at [+startup]"')
    const long = `${DARK} on older Android tablets and phones with little memory`
    const [l] = describeOp({ op: 'item.update', id: 'dark', before: { title: DARK }, after: { title: long } }, st)
    expect(long.length).toBeGreaterThan(80)
    expect(line(l)).toBe('Stop the white flash of the dark…: renamed to "…theme at launch[+ on older Android tablets and phones with little memory]"')
    const c = { seq: 3, at: '2026-12-01T10:00:00Z', actor: 'groomer', runId: null, reason: 'groomed', ops: [{ op: 'item.update', id: 'dark', before: { title: DARK }, after: { title: 'Stop the white flash of the dark theme at startup' } }] } as unknown as Change
    expect(headline(c, st)).toBe('Groomer Stop the white flash of the dark…: renamed to "Stop the white flash of the dark theme at startup"')
  })
  it('cuts other names and values at word boundaries too, a short or one-word name whole', () => {
    const [s] = describeOp({ op: 'item.update', id: 'dark', before: { status: 'open' }, after: { status: 'done' } }, st)
    expect(line(s)).toBe('Stop the white flash of the dark…: status [-open] → [+done]')
    const one = { items: [{ id: 'z', title: 'ż'.repeat(50) }] } as unknown as ProductState
    expect(line(describeOp({ op: 'item.update', id: 'z', before: { status: 'open' }, after: { status: 'done' } }, one)[0])).toBe(`${'ż'.repeat(35)}…: status [-open] → [+done]`)
    const short = { items: [{ id: 'q', title: 'Café 🙂' }] } as unknown as ProductState
    expect(line(describeOp({ op: 'item.update', id: 'q', before: { title: 'Café 🙂' }, after: { title: 'Café 🙂 queue' } }, short)[0])).toBe('Café 🙂: renamed to / "Café 🙂[+ queue]"')
    expect(line(describeOp({ op: 'item.update', id: 'q', before: { title: '' }, after: { title: 'Queue' } }, short)[0])).toBe(': renamed to / "[+Queue]"')
  })
})
