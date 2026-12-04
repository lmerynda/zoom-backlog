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
 * How a rename's two names are said in less room: both names, each cut on its own ('"Keep the … airplane-mode sessions"
 * to "…low-battery sessions"'), or, where they share their first words, those words once and the words that changed
 * ('"Keep the last…": airplane-mode → low-battery'; `from` or `to` is '' where words were only added or only removed).
 */
export type RenameCut = { names: [string, string] } | { head: string; from: string; to: string }

/**
 * A rename's ways to say its old name `a` and new name `b`, most said first. The new name whole goes before any cut of it,
 * the old name cut first: '"Stop the white flash of the dark…" to "Stop the white flash at launch"' (390 cut the new one
 * to "…at launch" though it fit). The old name keeps its first two words or more, and where the two share a long start it
 * keeps the words where it differs ('Keep the last … airplane-mode sessions'). Where the new name must be cut too, it says
 * its words from where it differs ('…low-battery sessions'); then the shared words once and the change as words; and
 * only then cuts that lose what the old name said or cut what the new one says.
 */
export function renameCuts(a: string, b: string): RenameCut[] {
  const A = wordsOf(a), B = wordsOf(b)
  let P = 0
  while (P < A.length && P < B.length && A[P] === B[P]) P++
  let S = 0
  while (S < A.length - P && S < B.length - P && A[A.length - 1 - S] === B[B.length - 1 - S]) S++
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
  // The new name: from where it differs, after "…" for its shared start, whole or cut at its end; or its own head cut at
  // its end (only one that reaches past the shared words tells it from the old name).
  const newWhole = P >= RUN && P < B.length ? [`…${join(B.slice(P))}`] : [], news: string[] = []
  if (newWhole.length) for (let q = B.length - RUN; q >= P + 2; q--) news.push(`…${join(B.slice(P, q))}…`)
  for (let k = B.length - RUN; k >= 2; k--) if (k > P) news.push(`${join(B.slice(0, k))}…`)
  const newPart = byLength(news)
  const out: RenameCut[] = [{ names: [a, b] }]
  const both = (x: string, y: string) => { if (x !== y) out.push({ names: [x, y] }) }
  for (const x of [...olds.slice(1), ...lost]) both(x, b)
  for (const y of newWhole) for (const x of olds) both(x, y)
  // The shared start once, "…" for RUN or more words it stands for (the rest of that start and the shared end), and the
  // words that changed whole: before any cut that loses what the old name said or cuts what the new one says.
  const from = join(A.slice(P, A.length - S)), to = join(B.slice(P, B.length - S))
  if (P >= 2 && (from || to)) for (let h = P; h >= 2; h--) if (P - h + S >= RUN || (h === P && S === 0)) out.push({ head: P - h + S >= RUN ? `${join(A.slice(0, h))}…` : join(A.slice(0, h)), from, to })
  for (const y of newWhole) for (const x of lost) both(x, y)
  for (const y of newPart) for (const x of [...olds, ...lost]) both(x, y)
  // A room too small for any of those: the old name's first word, cut inside if need be, and the new one's least cut.
  const least = newPart.at(-1) ?? newWhole.at(-1) ?? cutsOf(b).at(-1)!
  for (const x of cutsOf(a).filter(x => wordsOf(x).length < 2)) both(x, least)
  both(cutsOf(a).at(-1)!, cutsOf(b).at(-1)!)
  return out
}
