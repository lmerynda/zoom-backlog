/**
 * Captions, such as Zoom's: what was said, between lines of times and cue numbers. Zoom Backlog keeps only what was
 * said (`captionLines` in src/core/sources.ts). This reads them the same way to say beforehand what would be left
 * out besides the times, so that no line goes without a word.
 */
const TIMES = /^\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s+-->\s+/
const BLOCK = /^(WEBVTT|NOTE|STYLE|REGION)(?=\s|$)\s*/
const HEADER = /^(Kind|Language|X-TIMESTAMP-MAP)\s*[:=]/
/** A cue's own name: a number or a code, never words. */
const CUE_NAME = /^\S*\d\S*$/
const MARKUP = /^<\/?(v|c|b|i|u|ruby|rt|lang|font|\d{2}:\d{2}[\d:.]*)(?=[\s.>])[^>]*>$/i

export interface Captions {
  /** How many stretches of speech with a time there are: none, and the text is no captions. */
  cues: number
  /** The words that would be lost. */
  lost: string[]
}

export function readCaptions(text: string): Captions {
  const lost: string[] = []
  let cues = 0
  let block: 'start' | 'cue' | 'WEBVTT' | 'NOTE' | 'STYLE' | 'REGION' | 'other' = 'start'
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).map((line) => line.trim())
  lines.forEach((line, at) => {
    const opens = block === 'start' ? (BLOCK.exec(line) as [string, 'WEBVTT' | 'NOTE' | 'STYLE' | 'REGION'] | null) : null
    if (line === '') block = 'start'
    else if (block === 'WEBVTT' || block === 'NOTE') { if (!(block === 'WEBVTT' && HEADER.test(line))) lost.push(line) }
    else if (block === 'STYLE' || block === 'REGION') return
    else if (TIMES.test(line)) { block = 'cue'; cues += 1 }
    else if (block === 'cue') lost.push(...(line.match(/<[^>]+>/g) ?? []).filter((tag) => !MARKUP.test(tag)))
    else if (opens) {
      block = opens[1]
      const rest = line.slice(opens[0].length)
      if (rest && block !== 'STYLE' && block !== 'REGION') lost.push(rest)
    } else {
      block = 'other'
      if (!(CUE_NAME.test(line) && TIMES.test(lines[at + 1] ?? ''))) lost.push(line)
    }
  })
  return { cues, lost }
}
