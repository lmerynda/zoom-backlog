// How close two letters of one face stand, for the map's baked fonts. Pixi measures every pair of the characters it bakes,
// twice: 340 of them in four faces held the page, and any page around it, for four seconds, and for half of the pairs it
// kept the width of the two the wrong way round. Here only plain letters are measured: a face spaces é as it spaces e.

const PLAIN = /^[\x20-\x7e]$/
/** The plain letter an accented one is built on ("é" → "e"); null where it has none of its own ("ß", "…"). */
const base = (ch: string): string | null => [ch, ch.normalize('NFD')[0]].find(c => PLAIN.test(c)) ?? null

/** For each character, how much nearer (below 0) or further it stands after each other one; pairs that stand as wide as they are drawn are left out. */
export function kernings(chars: readonly string[], measure: (text: string) => number): Map<string, Record<string, number>> {
  const plain = [...new Set(chars.map(base).filter(c => c !== null))]
  const width = new Map(plain.map(c => [c, measure(c)]))
  const pairs = new Map<string, number>()
  for (const a of plain) for (const b of plain) {
    const k = measure(a + b) - width.get(a)! - width.get(b)!
    if (Math.abs(k) > 1e-3) pairs.set(a + b, k)
  }
  const bases = chars.map(base)
  return new Map(chars.map((ch, i) => {
    const after: Record<string, number> = {}
    chars.forEach((before, j) => {
      const k = pairs.get(`${bases[j]}${bases[i]}`)
      if (bases[i] !== null && bases[j] !== null && k !== undefined) after[before] = k
    })
    return [ch, after]
  }))
}
