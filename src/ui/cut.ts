// Cutting a name short for its room, on word boundaries: a notice's names (ui/undonote.ts) and the change log's card
// names (ui/changes.ts). "…" always stands for a run of RUN words or more: a shorter run is shown, never hidden behind it
// (1440 read '"… dark theme … launch"', an ellipsis for the one word "at"; 320 '"…at lau…"', cut inside a word).

/** The fewest words "…" may stand for. */
export const RUN = 3

/** A name's words, split at its spaces. */
export const wordsOf = (s: string): string[] => s.trim().split(/\s+/u).filter(Boolean)

/** Its length in characters (code points: an emoji or "ż" is one). */
export const len = (s: string) => [...s].length

/**
 * `s` in `n` characters or fewer, "…" included: whole where it fits, else its first words and "…" for the RUN or more it
 * drops. A name whose words cannot be cut so (four words, or a first word longer than the room) is whole if it is a few
 * words, else its first word cut inside, the only cut that is not at a word boundary.
 */
export function cutWords(s: string, n: number): string {
  const t = s.trim(), w = wordsOf(t)
  if (len(t) <= n) return t
  for (let k = w.length - RUN; k >= 1; k--) { const head = w.slice(0, k).join(' '); if (len(head) + 1 <= n) return `${head}…` }
  if (len(w[0] ?? '') + 1 <= n) return t
  return `${[...(w[0] ?? '')].slice(0, Math.max(1, n - 1)).join('')}…`
}

/**
 * The ways to show one name in less room, longest first: whole; its first words and "…" (two words or more kept, RUN or
 * more dropped); then, for a room too small for those, its first word and "…", and its first word cut inside.
 */
export function cutsOf(name: string): string[] {
  const t = name.trim(), w = wordsOf(t), out = [t]
  for (let k = w.length - RUN; k >= 2; k--) out.push(`${w.slice(0, k).join(' ')}…`)
  if (w.length > 1) out.push(`${w[0]}…`)
  const first = [...(w[0] ?? '')]
  for (let k = first.length - 1; k >= 1; k--) out.push(`${first.slice(0, k).join('')}…`)
  return [...new Set(out)]
}

/**
 * A rename's two names as said in less room, the old one and the new one, each cut on its own: '"Keep the … airplane-mode
 * sessions" to "…low-battery sessions"'. Always the two names: never the shared words once and the change as a diff
 * ('"Stop the…": launch → start', '"…dark…": + on older Android tablets' read as a patch, not a sentence).
 */
export type RenameCut = [old: string, now: string]

/**
 * A rename's ways to say its old name `a` and new name `b`, most said first. The new name whole goes before any cut of it,
 * the old name cut first: '"Stop the white flash of the dark…" to "Stop the white flash at launch"' (390 cut the new one
 * to "…at launch" though it fit). The old name keeps its first two words or more, and where the two share a long start it
 * keeps the words where it differs ('Keep the last … airplane-mode sessions'). Where the new name must be cut too, it says
 * its words from two before where it differs ('"Stop the white flash…" to "…at launch on older Android tablets"'), the
 * pair that says the most first; and only then cuts that cut what the new one says at its end. The old name is never whole
 * beside a cut of the new one where it can be cut itself (200% said '"Stop the white flash of the dark theme at launch" to
 * "…on Android"').
 */
export function renameCuts(a: string, b: string): RenameCut[] {
  const A = wordsOf(a), B = wordsOf(b)
  let P = 0
  while (P < A.length && P < B.length && A[P] === B[P]) P++
  const join = (w: string[]) => w.join(' ')
  const byLength = (xs: string[]) => [...new Set(xs)].sort((x, y) => len(y) - len(x))
  // The old name: its head, "…" for RUN or more shared words, and the words where it differs, whole or cut at their end.
  const keeps: string[] = [], partly: string[] = [], loses: string[] = []
  for (let h = P - RUN; h >= 2; h--) {
    const head = `${join(A.slice(0, h))} … `
    if (P < A.length) keeps.push(head + join(A.slice(P)))
    // Cut at their end, the words where it differs keep two or more (a lone "…on…" said nothing).
    for (let q = A.length - RUN; q >= P + 2; q--) partly.push(`${head}${join(A.slice(P, q))}…`)
  }
  for (let k = A.length - RUN; k >= 2; k--) (k > P ? partly : loses).push(`${join(A.slice(0, k))}…`)
  const olds = [a, ...byLength(keeps), ...byLength(partly)], lost = byLength(loses)
  // The new name: its end from two words before where it differs (one, none), after "…" for RUN or more words of its
  // shared start; else its words from where it differs cut at their end, or its own head cut at its end (only one that
  // reaches past the shared words tells it from the old name).
  const tails: string[] = [], news: string[] = []
  if (P < B.length) for (let k = Math.max(RUN, P - 2); k <= P; k++) tails.push(`…${join(B.slice(k))}`)
  if (P >= RUN && P < B.length) for (let q = B.length - RUN; q >= P + 2; q--) news.push(`…${join(B.slice(P, q))}…`)
  for (let k = B.length - RUN; k >= 2; k--) if (k > P) news.push(`${join(B.slice(0, k))}…`)
  const newPart = byLength(news)
  const out: RenameCut[] = [[a, b]]
  const both = (x: string, y: string) => { if (x !== y && !out.some(([p, q]) => p === x && q === y)) out.push([x, y]) }
  for (const x of [...olds.slice(1), ...lost]) both(x, b)
  const cutOlds = olds.length > 1 || lost.length ? olds.slice(1) : olds
  // The new name's end, from where it differs, with each cut of the old name: the pair that says the most first, those
  // keeping the words where the old name differs before those that lose them (320 Undo lost "airplane-mode").
  const most = (xs: string[]) => xs.flatMap(x => tails.map(y => [x, y] as RenameCut)).sort((p, q) => len(q[0]) + len(q[1]) - len(p[0]) - len(p[1]) || len(q[1]) - len(p[1]))
  for (const [x, y] of [...most(cutOlds), ...most(lost)]) both(x, y)
  for (const y of newPart) for (const x of [...cutOlds, ...lost]) both(x, y)
  // A room too small for any of those: the old name's first word, cut inside if need be, and the new one's least cut.
  const least = newPart.at(-1) ?? tails.at(-1) ?? cutsOf(b).at(-1)!
  for (const x of cutsOf(a).filter(x => wordsOf(x).length < 2)) both(x, least)
  both(cutsOf(a).at(-1)!, cutsOf(b).at(-1)!)
  return out
}
