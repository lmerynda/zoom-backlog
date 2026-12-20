// The faces, bundled with the app from npm (src/style.css imports them; no font is fetched from anywhere else): IBM Plex
// Sans for the interface, IBM Plex Mono for dates, sequence numbers and line numbers, Source Serif 4 for what a person
// said (a quote, a transcript). The map bakes them into bitmap fonts once they have loaded (render.ts), so every
// measurement the map makes is of the face it draws.

export const SANS = '"IBM Plex Sans", system-ui, sans-serif'
export const MONO = '"IBM Plex Mono", ui-monospace, monospace'
export const SERIF = '"Source Serif 4", Georgia, serif'

/**
 * The map's four voices, each a face and a weight: names and labels in Plex Sans (a regular a little heavier than the
 * page's, since the map's words sit light on a dark ground, and a semibold for names), quotes in the serif, dates in the mono.
 */
/** The families can be another app's (setFaces), before the map bakes them. */
export const FACES = {
  regular: { family: SANS, weight: 500 },
  bold: { family: SANS, weight: 600 },
  serif: { family: SERIF, weight: 400 },
  mono: { family: MONO, weight: 500 },
}
export function setFaces(sans: string, mono: string) { for (const [name, face] of Object.entries(FACES)) face.family = name === 'mono' ? mono : sans }
export type FaceName = keyof typeof FACES

/**
 * The map's screen type scale (Astra 6.3 review 3, rank 4 and flaw 12): the most each role is ever drawn at on screen, in
 * CSS px, whatever the zoom. The camera decides how much is shown, never how large a heading is: past these sizes a card
 * grows its room, not its words, and fills that room with more of what it holds (render.ts face). `place` is the name of
 * the product the view is in, `band` a column's or an open epic's heading, `name` a closed card's name, `goal` a plan's
 * goal, `meta` dates, counts and tallies.
 */
export const TYPE = { place: 30, band: 24, name: 20, goal: 20, meta: 15 } as const

/** A CSS font shorthand for one of the map's faces at `px`. */
export const faceFont = (f: FaceName, px: number) => `${FACES[f].weight} ${px}px ${FACES[f].family}`

/** Text in each subset the map bakes (Latin, Latin-1, Latin Extended-A): asking for it loads those files of a face. */
const SAMPLE = 'Aa Ëë Łł'

/**
 * Resolves once every face the map draws with has loaded, so the first layout measures real glyphs; a face that fails to
 * load (a blocked request) leaves its fallback, never the map unstarted.
 */
export async function fontsReady(): Promise<void> {
  const page = ['400 14px', '600 14px'].map(w => `${w} ${SANS}`).concat([`400 14px ${MONO}`, `400 14px ${SERIF}`, `italic 400 14px ${SERIF}`])
  await Promise.all([...Object.keys(FACES).map(f => faceFont(f as FaceName, 40)), ...page].map(font => document.fonts.load(font, SAMPLE).catch(() => [])))
}
