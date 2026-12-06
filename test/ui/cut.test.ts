import { describe, expect, it } from 'vitest'
import { cutsOf, cutWords, len, renameCuts, RUN, wordsOf } from '../../src/ui/cut.ts'

/**
 * Whether `shown` says `full` honestly: whole words of it in order, each "…" standing for RUN or more of its words, and no
 * word left out where no "…" stands.
 */
export function honest(shown: string, full: string): boolean {
  const W = wordsOf(full), frags = shown.split('…').map(f => wordsOf(f))
  let at = 0
  for (let i = 0; i < frags.length; i++) {
    const f = frags[i]
    if (!f.length) continue
    let j = -1
    for (let s = at; s + f.length <= W.length && j < 0; s++) if (f.every((w, k) => W[s + k] === w)) j = s
    if (j < 0 || (i === 0 && j !== 0) || (i > 0 && j - at < RUN)) return false
    at = j + f.length
  }
  return shown.endsWith('…') ? W.length - at >= RUN : at === W.length
}

const DARK = 'Stop the white flash of the dark theme at launch'
const AIR = 'Keep the last confirmed offline export available after the device restarts in airplane-mode sessions'
const LOW = 'Keep the last confirmed offline export available after the device restarts in low-battery sessions'
const said = ([was, now]: ReturnType<typeof renameCuts>[number]) => `"${was}" to "${now}"`

// Round sixteen N1 (Astra 4, Opus 5, Fable 2): notices cut names mid-word ("…at lau…") and hid single words behind "…"
// ('"… dark theme … launch"' for "at").
describe('a name cut for its room', () => {
  it('is cut at a word boundary, "…" standing for three words or more', () => {
    expect(cutWords(DARK, 60)).toBe(DARK)
    expect(cutWords(DARK, 36)).toBe('Stop the white flash of the dark…')
    expect(cutWords(DARK, 20)).toBe('Stop the white…')
    for (let n = 0; n <= 60; n++) { const c = cutWords(DARK, n); expect(c === DARK || honest(c, DARK) || wordsOf(c).length === 1, `${n}: ${c}`).toBe(true) }
  })
  it('keeps a name too short to cut so whole, and cuts inside only a first word longer than the room', () => {
    expect(cutWords('Image cache cap', 10)).toBe('Image cache cap')
    expect(cutWords('Cap the image cache', 10)).toBe('Cap…')
    expect(cutWords('', 5)).toBe('')
    expect(cutWords('ż'.repeat(60), 10)).toBe(`${'ż'.repeat(9)}…`)
    expect(cutWords('🙂'.repeat(4), 3)).toBe('🙂🙂…')
    expect(cutWords('Żółć 日本語 notes with a long tail', 16)).toBe('Żółć 日本語 notes…')
    expect(cutWords('ab', 0)).toBe('a…')
  })
  it('offers its ways in less room longest first, two words or more kept before any lone word', () => {
    const c = cutsOf(DARK)
    expect(c.slice(0, 7)).toEqual([DARK, 'Stop the white flash of the dark…', 'Stop the white flash of the…', 'Stop the white flash of…', 'Stop the white flash…', 'Stop the white…', 'Stop the…'])
    for (const x of c.slice(1, 7)) expect(honest(x, DARK), x).toBe(true)
    expect(c.slice(7)).toEqual(['Stop…', 'Sto…', 'St…', 'S…'])
    for (let k = 1; k < c.length; k++) expect(len(c[k])).toBeLessThan(len(c[k - 1]))
    expect(cutsOf('')).toEqual([''])
    expect(cutsOf('Żółć')).toEqual(['Żółć', 'Żół…', 'Żó…', 'Ż…'])
    expect(cutsOf('Persist the queue')).toEqual(['Persist the queue', 'Persist…', 'Persis…', 'Persi…', 'Pers…', 'Per…', 'Pe…', 'P…'])
  })
})

describe('a rename\'s two names cut for their room', () => {
  const cases: [string, string][] = [
    [AIR, LOW], [DARK, 'Stop the white flash at launch'], [DARK, `${DARK} on older Android tablets`],
    [DARK, 'Stop the white flash of the dark theme at start'], ['Move Export into the note menu', 'Keep exported notes available when the device goes offline — Żółć 日本語 with a long tail of words'],
    ['Persist the queue', 'Persist the unsent edit queue'], ['Café 🙂', 'Persist the unsent edit queue to disk'],
  ]
  it('says both whole first, then keeps the new name whole while the old one is cut, the old one keeping its first two words', () => {
    for (const [a, b] of cases) {
      const r = renameCuts(a, b)
      expect(r[0]).toEqual([a, b])
      const firstCut = r.findIndex(c => c[1] !== b)
      expect(r.slice(0, firstCut).every(c => c[1] === b), a).toBe(true)
      // Every way but the last-ditch ones (a lone word, cut inside where no room is left) keeps the old name's first two words.
      const two = wordsOf(a).slice(0, 2).join(' ')
      for (const c of r.filter(c => wordsOf(c[0]).length >= 2)) expect(c[0].startsWith(two), said(c)).toBe(true)
    }
  })
  it('cuts only at word boundaries, "…" for three words or more, never shows the two names the same nor a pair twice', () => {
    for (const [a, b] of cases) {
      const r = renameCuts(a, b)
      for (const c of r.filter(c => wordsOf(c[0]).length >= 2)) {
        expect(honest(c[0], a), `old ${said(c)}`).toBe(true)
        expect(c[1] === b || honest(c[1], b), `new ${said(c)}`).toBe(true)
      }
      for (const c of r) expect(c[0]).not.toBe(c[1])
      expect(new Set(r.map(said)).size).toBe(r.length)
    }
  })
  // Round seventeen N2 (Opus 4, Fable 9, Astra 6): one wording everywhere, 'renamed "…" to "…"'; the shared words once and
  // a diff ('"Stop the…": launch → start', '"…dark…": + on older Android tablets') read as a patch.
  it('always says the two names, the new one cut from two words before where it differs before any cut at its end', () => {
    for (const [a, b] of cases) for (const c of renameCuts(a, b)) expect(c).toHaveLength(2)
    const added = renameCuts(DARK, `${DARK} on older Android tablets`).map(said)
    expect(added).toContain('"Stop the white flash…" to "…at launch on older Android tablets"')
    expect(added.indexOf('"Stop the white flash…" to "…at launch on older Android tablets"')).toBeLessThan(added.indexOf('"Stop the white flash…" to "…on older Android tablets"'))
    expect(added.indexOf(`"Stop the…" to "${DARK} on older Android tablets"`)).toBeLessThan(added.indexOf('"Stop the white flash…" to "…at launch on older Android tablets"'))
    expect(added.some(s => s.includes('"…on…"'))).toBe(false)
    const start = renameCuts(DARK, 'Stop the white flash of the dark theme at start').map(said)
    expect(start).toContain('"Stop the white flash…" to "…theme at start"')
    // Fable 2 at 1440: the one word "at" is shown, never hidden behind "…".
    expect(start).not.toContain('"Stop the white flash … dark theme … launch" to "…start"')
    const r = renameCuts(AIR, LOW).map(said), at = (s: string) => r.indexOf(s)
    expect(at('"Keep the last … airplane-mode sessions" to "…restarts in low-battery sessions"')).toBeGreaterThan(0)
    expect(at('"Keep the last … airplane-mode sessions" to "…restarts in low-battery sessions"')).toBeLessThan(at('"Keep the…" to "…low-battery sessions"'))
    // Every old name that keeps "airplane-mode" goes before any that loses it (320's Undo said '"Keep the last confirmed
    // offline export…" to "…restarts in low-battery sessions"').
    const keeps = r.filter(s => s.includes('airplane-mode') && s.includes('low-battery')), loses = r.filter(s => !s.includes('airplane-mode') && s.includes('low-battery'))
    expect(Math.max(...keeps.map(at))).toBeLessThan(Math.min(...loses.filter(s => !s.includes(`"${LOW}"`)).map(at)))
    // Fable 2 at 390: the new name fits whole, so it is whole and the old one is cut ('"…" to "…at launch"' said no name).
    expect(renameCuts(DARK, 'Stop the white flash at launch').map(said).slice(0, 3)).toEqual([
      `"${DARK}" to "Stop the white flash at launch"`, '"Stop the white flash of the dark…" to "Stop the white flash at launch"', '"Stop the white flash of the…" to "Stop the white flash at launch"'])
  })
  // Round eighteen T2 (Fable 5): the old name is cut before the new one: 200% said '"Stop the white flash of the dark theme
  // at launch" to "…on Android"', the old name whole and the new one down to the words it adds.
  it('never says the old name whole beside a cut of the new one where the old one can be cut', () => {
    for (const [a, b] of [...cases, [DARK, `${DARK} on Android`] as [string, string]]) {
      const r = renameCuts(a, b), oldCuts = r.some(c => c[0] !== a && wordsOf(c[0]).length >= 2)
      for (const c of r.filter(c => c[1] !== b)) expect(oldCuts && c[0] === a, `${said(c)}`).toBe(false)
    }
    const android = renameCuts(DARK, `${DARK} on Android`).map(said)
    expect(android).toContain('"Stop the white flash of the dark…" to "…at launch on Android"')
    expect(android).not.toContain(`"${DARK}" to "…on Android"`)
  })
  it('survives names of one word, empty names and long names of one word', () => {
    expect(renameCuts('', 'Queue')[0]).toEqual(['', 'Queue'])
    expect(renameCuts('Export', 'Export')[0]).toEqual(['Export', 'Export'])
    const z = 'ż'.repeat(60), r = renameCuts(z, `${z} tail`)
    expect(r[0]).toEqual([z, `${z} tail`])
    expect(len(r.at(-1)![0])).toBeLessThanOrEqual(3)
    for (const c of r) expect(c[0]).not.toBe(c[1])
  })
})
