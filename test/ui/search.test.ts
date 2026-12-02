// The search's count line: how many cards matched, and how many of them the list holds.
import { describe, expect, it } from 'vitest'
import { countWords, SHOWN } from '../../src/ui/search.ts'

describe('countWords', () => {
  it('says one match in the singular', () => expect(countWords(1)).toBe('1 match'))
  it('counts what fits the list whole', () => {
    expect(countWords(2)).toBe('2 matches')
    expect(countWords(SHOWN)).toBe(`${SHOWN} matches`)
  })
  it('says how many of the matches the list shows once there are more', () => {
    expect(countWords(SHOWN + 1)).toBe(`${SHOWN} of ${SHOWN + 1} matches shown. Type more to narrow.`)
    expect(countWords(1000, 10)).toBe('10 of 1000 matches shown. Type more to narrow.')
  })
})
