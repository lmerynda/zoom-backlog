import { describe, expect, it } from 'vitest'
import { citedNote } from '../../src/ui/reader.ts'

describe("the reader's note names the citation and the line inspected, never one for the other", () => {
  it('says the citation alone while a cited line, or none, is picked', () => {
    expect(citedNote([{ from: 5, to: 5 }], 'Cited', null)).toBe('Cited: line 5')
    expect(citedNote([{ from: 5, to: 5 }], 'Cited', 5)).toBe('Cited: line 5')
    expect(citedNote([{ from: 4, to: 12 }], 'Cited', 12)).toBe('Cited: lines 4 to 12')
  })

  it('says both once another line is inspected', () => {
    expect(citedNote([{ from: 5, to: 5 }], 'Cited', 6)).toBe('Opened from line 5 · Inspecting line 6')
    expect(citedNote([{ from: 4, to: 12 }], 'Cited', 13)).toBe('Opened from lines 4 to 12 · Inspecting line 13')
    expect(citedNote([{ from: 2, to: 2 }, { from: 9, to: 9 }], 'Cited', 100)).toBe('Opened from 2 passages · Inspecting line 100')
    expect(citedNote([{ from: 5, to: 5 }], 'Found', 6)).toBe('Found at line 5 · Inspecting line 6')
  })

  it('says nothing where nothing is cited', () => {
    expect(citedNote([], 'Cited', 3)).toBeNull()
  })
})
