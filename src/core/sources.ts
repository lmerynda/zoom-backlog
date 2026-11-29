export type Caption = 'vtt' | 'srt'

export function captionKind(filename: string): Caption | null {
  const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  return ext === 'vtt' || ext === 'srt' ? ext : null
}

const TIMESTAMP = /^\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s+-->\s+/

function stripCaptionMarkup(line: string): string {
  return line
    .replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, '$1: ')
    .replace(/<[^>]+>/g, '')
    .trim()
}

function captionLines(lines: string[]): string[] {
  const out: string[] = []
  let atBlockStart = true
  let inCue = false
  let skipping = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '') { atBlockStart = true; inCue = false; skipping = false; continue }
    if (skipping) continue
    if (TIMESTAMP.test(line)) { inCue = true; atBlockStart = false; continue }
    if (inCue) {
      const text = stripCaptionMarkup(line)
      if (text !== '') out.push(text)
      continue
    }
    if (atBlockStart && /^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(line.trim())) { skipping = true; continue }
    atBlockStart = false
    // Before the timestamp: a cue identifier (a number or any label). Drop it.
  }
  return out
}

// Pasted text or an uploaded .txt/.md/.vtt/.srt to the lines a Source stores.
export function textToLines(text: string, filename?: string): string[] {
  const clean = text.replace(/^﻿/, '')
  const lines = clean.split(/\r\n|\r|\n/)
  const lined = filename && captionKind(filename) ? captionLines(lines) : lines
  while (lined.length > 0 && lined[lined.length - 1].trim() === '') lined.pop()
  return lined
}
