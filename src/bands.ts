// How an open card's band sets its words against each other: its name always reads above what it says beside and
// under it (its tally, new material, its goal, its dates) and above the names of the cards inside it, by NAME_OVER.
// Pure arithmetic in a band's own units, so the renderer's drawing and its tests agree on one layout.

/** A band's name is at least this many times its goal, its tally and new material, and its columns' names. */
export const NAME_OVER = 1.15

/** Room an icon takes before a name, in multiples of the name's size (render.ts ICON + ICON_GAP). */
const LEAD = 1.45

/**
 * The words of a product's open band: its name on the left, its tally (and new material, stacked under it where the
 * band holds both lines, else after it on one line) on the right. Widths are per unit of size (a word's width at size 1).
 * The name is as large as it can be, up to `nameMax`, never under `least`; the tally the largest that fits beside it, up
 * to `tallyMax` and never more than the name over NAME_OVER nor under `floor`; its long form ("3 of 51 items done")
 * where that fits at the tally's largest size, else its short one ("3 of 51 done"). Null where no name size from
 * `nameMax` down to `least` has room for a tally at its floor: the band then names the product alone.
 */
export function productBand(o: {
  /** The band's width and height in its units. */
  width: number; height: number
  nameMax: number; least: number; tallyMax: number; floor: number
  /** The name's width per unit (bold), the tally's forms' (longest first), new material's (bold, 0 for none), the separator's. */
  nameW: number; notes: number[]; alertW: number; dotW: number
}): { name: number; tally: number; note: number; stacked: boolean; tallyWidth: number; gap: number } | null {
  const room = o.height - 2.6, names: number[] = []
  for (let v = o.nameMax; v > o.least; v -= o.nameMax * 0.04) names.push(v)
  names.push(Math.min(o.nameMax, o.least))
  for (const name of names) {
    // The name keeps a gap of its own size before the tally; the band keeps 9 units in from each side, and the tally half
    // a unit of slack, so the name measured into exactly its room is never wrapped by rounding.
    const gap = name, avail = o.width - 18 - gap - o.nameW * name - LEAD * name - 0.5
    const cap = Math.min(o.tallyMax, name / NAME_OVER)
    const fits = o.notes.map((w, note) => {
      // Stacked (new material under the tally) where both lines fit the band at the floor or more; else on one line after it.
      const stacked = !o.alertW ? Math.min(cap, avail / w) : Math.min(cap, room / 2.4, avail / Math.max(w, o.alertW))
      const st = !o.alertW || stacked >= o.floor - 1e-9
      const s = st ? stacked : Math.min(cap, avail / (w + o.dotW + o.alertW))
      return { name, tally: s, note, stacked: st, tallyWidth: st ? Math.max(w, o.alertW) * s : (w + o.dotW + o.alertW) * s, gap }
    })
    // The longest form that reads as large as any: a shorter form only where it reads larger.
    const best = Math.max(...fits.map(f => f.tally))
    const pick = fits.find(f => f.tally >= best - 1e-6)
    if (pick && pick.tally >= o.floor - 1e-9) return pick
  }
  return null
}

/** A column band's goal on two lines starts this many units down its band, under its name (4 units down, 26 tall). */
export const GOAL_TWO_Y = 36

/**
 * The largest size a column's goal takes two lines at in a band `band` units tall, its second line's descenders `pad`
 * units clear of the band's foot (they touched it: "in a day designed." at 390, 200% and in the program).
 */
export const twoLineGoal = (band: number, pad: number) => (band - GOAL_TWO_Y - pad) / 2.4

/**
 * The size a column's goal draws at under a name `name` units: at most `top` and the name over NAME_OVER; null where that
 * is under the goal's floor (the name too small to stand over a goal: it is left to the column's details).
 */
export function goalUnder(name: number, top: number, floor: number): number | null {
  const s = Math.min(top, name / NAME_OVER)
  return s >= floor - 1e-9 ? s : null
}
