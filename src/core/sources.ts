export type Caption = 'vtt' | 'srt'

export function captionKind(filename: string): Caption | null {
  const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  return ext === 'vtt' || ext === 'srt' ? ext : null
}

const TIME = String.raw`(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}`
const TIMES = new RegExp(`^\\s*${TIME}\\s+-->\\s+${TIME}(?=\\s|$)`)
/** Where a cue stands on the picture. */
const PLACING = /(?:^|\s)(?:(?:vertical|line|position|size|align|region):\S+|[XY][12]:\d+)(?=\s|$)/g
/** The lines under WEBVTT that only describe the file. */
const HEADER = /^(?:Kind:\s*\S+|Language:\s*[\w-]+|X-TIMESTAMP-MAP=\S+)$/
const CSS = /^STYLE(?:\s*::cue[^{}]*\{[^{}]*\})+$/
const REGION = /^REGION(?:\s+(?:id|width|lines|regionanchor|viewportanchor|scroll)[:=]\S+)+$/i

/** The tags of WebVTT and SubRip. Anything else between angle brackets is what someone wrote. */
const TAGS = /<\/?(?:c|b|i|u|ruby|rt)(?:\.[^\s<>]+)*>|<\/(?:v|lang|font)>|<lang(?:\.[^\s<>]+)*\s+[\w-]+>|<font(?:\s+\w+=(?:"[^"]*"|[^\s<>]+))+>|<(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}>/gi

const withoutTags = (line: string): string => line.replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, '$1: ').replace(TAGS, '').trim()

export interface Captions {
  /** How many stretches of speech with a time there are: none, and the text is no captions. */
  cues: number
  /** What is left without the times: `speech` and `unspoken`, in their order. */
  lines: string[]
  speech: string[]
  /** The lines no cue says, such as a cue's name or a note. */
  unspoken: string[]
}

/**
 * Captions without what carries no meaning: the times and where they stand on the picture, cue numbers made of digits,
 * WEBVTT with its own headers, style and region blocks, tags and empty lines. Every other line stays, also one that
 * stands where a cue's name or a note does: it may be a speaker or a decision.
 */
export function readCaptions(text: string): Captions {
  const found: Captions = { cues: 0, lines: [], speech: [], unspoken: [] }
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[^\S\n]*(?=\n|$)/)
    .map((block) => block.split('\n').map((line) => line.trim()).filter((line) => line !== '')).filter((block) => block.length > 0)
  blocks.forEach((block, first) => {
    let lines = block
    if (first === 0 && lines[0] === 'WEBVTT') {
      lines = lines.slice(1)
      while (lines.length > 0 && HEADER.test(lines[0])) lines = lines.slice(1)
    }
    if (CSS.test(lines.join(' ')) || REGION.test(lines.join(' '))) return
    if (/^\d+$/.test(lines[0] ?? '') && TIMES.test(lines[1] ?? '')) lines = lines.slice(1)
    let said = false
    for (const line of lines) {
      const times = TIMES.exec(line)
      if (times) { found.cues += 1; said = true }
      const rest = times ? line.slice(times[0].length).replace(PLACING, '').trim() : line
      const words = said ? withoutTags(rest) : rest
      if (words === '') continue
      found.lines.push(words)
      found[said ? 'speech' : 'unspoken'].push(words)
    }
  })
  return found
}

// Pasted text or an uploaded .txt/.md/.vtt/.srt to the lines a Source stores.
export function textToLines(text: string, filename?: string): string[] {
  const clean = text.replace(/^﻿/, '')
  const lines = clean.split(/\r\n|\r|\n/)
  const lined = filename && captionKind(filename) ? readCaptions(text).lines : lines
  while (lined.length > 0 && lined[lined.length - 1].trim() === '') lined.pop()
  return lined
}
