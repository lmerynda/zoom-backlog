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
export const FACES = {
  regular: { family: SANS, weight: 500 },
  bold: { family: SANS, weight: 600 },
  serif: { family: SERIF, weight: 400 },
  mono: { family: MONO, weight: 500 },
} as const
export type FaceName = keyof typeof FACES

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
