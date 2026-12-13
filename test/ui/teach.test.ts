// Progressive teaching: what is kept as taught, and what each lesson says on each kind of screen.
import { describe, expect, it } from 'vitest'
import { lessonText, LESSONS, parseTaught } from '../../src/ui/teach.ts'
import { firstWords, kindOf, savedText, firstRunOf, originsOf } from '../../src/ui/firstrun.ts'
import { sampleState } from '../../src/sample.ts'
import type { ProductState } from '../../src/core/types.ts'

describe('lessons kept as taught', () => {
  it('reads only known lessons from a JSON list, and nothing from anything else', () => {
    expect([...parseTaught('["welcome","go-in"]')]).toEqual(['welcome', 'go-in'])
    expect([...parseTaught('["welcome","nonsense",3]')]).toEqual(['welcome'])
    for (const bad of [null, '', '{', '"welcome"', '{"welcome":1}', '1']) expect(parseTaught(bad).size).toBe(0)
    expect([...parseTaught(JSON.stringify(LESSONS))]).toEqual([...LESSONS])
  })
  it('says each gesture for the screen it is on, and names the card, cut where it is long', () => {
    expect(lessonText('go-in', false, false, 'Passkeys first')).toBe('Double-click “Passkeys first”, or press Enter, to go into it.')
    expect(lessonText('go-in', true, true, 'Passkeys first')).toBe('Double-tap “Passkeys first” to go into it.')
    expect(lessonText('go-in', false, false, 'Zażółć gęślą jaźń and a very long name that goes on')).toBe('Double-click “Zażółć gęślą jaźń and a very long n…”, or press Enter, to go into it.')
    expect(lessonText('go-in', false, false)).toContain('a card')
    expect(lessonText('step-out', false, false)).toMatch(/^Esc/)
    expect(lessonText('step-out', true, true)).toMatch(/^Pinch out/)
    expect(lessonText('welcome', true, true).length).toBeLessThan(60)
  })
})

const blank = (over: Partial<ProductState> = {}): ProductState => ({ product: { id: 'n', name: 'New', vision: '', slot: 0 }, items: [], plans: { week: null, month: null }, sources: [], changes: [], ...over })
const src = (id: string, lineCount: number, groomed = false) => ({ id, productId: 'n', kind: 'transcript' as const, title: 'Shuttle planning', occurredOn: '2026-12-13', addedAt: '', lineCount, groomed })

describe('first run', () => {
  it('is a new product until anything is planned in it, never the sample', () => {
    expect(firstRunOf(blank())).toEqual({ kind: 'empty' })
    expect(firstRunOf(blank({ sources: [src('s1', 2)] }))?.kind).toBe('waiting')
    expect(firstRunOf(blank({ items: sampleState(0, '2026-12-13').items.slice(0, 1) }))).toBeNull()
    expect(firstRunOf(blank({ plans: { week: sampleState(0, '2026-12-13').plans.week, month: null } }))).toBeNull()
    expect(firstRunOf(sampleState(0, '2026-12-13'))).toBeNull()
  })
  it('says what was saved, in lines, one and many', () => {
    expect(savedText(src('s', 2))).toBe('Shuttle planning saved · 2 lines')
    expect(savedText(src('s', 1))).toBe('Shuttle planning saved · 1 line')
    expect(savedText(src('s', 0))).toBe('Shuttle planning saved · 0 lines')
    expect(savedText(src('s', 1200))).toBe('Shuttle planning saved · 1200 lines')
  })
  it('reads a paste with speakers as a transcript, else as notes', () => {
    expect(kindOf('Mia: hello\nTom: this week Gate 4')).toBe('transcript')
    expect(kindOf('Zoë: bonjour\nŁukasz: tak')).toBe('transcript')
    expect(kindOf('- Gate 4 this week\n- every gate this month')).toBe('notes')
    expect(kindOf('')).toBe('notes')
  })
  it('titles a paste with none by its first words, without the speaker', () => {
    expect(firstWords('Mia: Gate 4 this week')).toBe('Gate 4 this week')
    expect(firstWords('\n\n  notes on the board  ')).toBe('notes on the board')
    expect(firstWords('Tom: This week we show the next shuttle at Gate 4, that is where the complaints come from.')).toMatch(/…$/)
    expect(firstWords('Tom: This week we show the next shuttle at Gate 4, that is where the complaints come from.').length).toBeLessThanOrEqual(41)
  })
  it('lays a first plan\'s sentences beside its goals first, then its cards in time order, at most three', () => {
    const o = originsOf(sampleState(0, '2026-12-13'))
    expect(o.map(x => x.node)).toEqual(['h:~sample:week', 'h:~sample:month', 'i:s-board'])
    expect(o[0].ev.quote).toContain('Gate 4')
    expect(originsOf(sampleState(0, '2026-12-13'), 10).map(x => x.node)).toEqual(['h:~sample:week', 'h:~sample:month', 'i:s-board', 'i:s-feed', 'i:s-sms'])
    expect(originsOf(blank())).toEqual([])
  })
})
