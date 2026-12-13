// Every colour pair the viewer draws text or a mark with, and its WCAG 2.1 contrast: the canvas's from src/palette.ts,
// the page's from src/style.css's custom properties, each translucent ground composited over what it lies on.
// `node scripts/contrast.ts` prints the table and exits 1 when any pair is under its floor; test/contrast.test.ts asserts
// the same list. Text needs 4.5:1 (1.4.3), an edge, a mark or a line 3:1 (1.4.11).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACCENTS, css } from '../src/symbols.ts'
import { bandFill, cardFill, COLORS, contrast, edgeColor, iconColor, metaColor, mix, quoteEdge, quoteFill, quoteHotFill, trackEdge, type Tone } from '../src/palette.ts'

export interface Pair { name: string; fg: number; bg: number; need: 3 | 4.5 }

const TONES: Tone[] = ['week', 'month', 'quarter', 'later', 'done', 'product']

/** The page's custom properties, as written in :root (src/style.css). */
export function cssTokens(css: string): Record<string, string> {
  const root = css.match(/:root\s*\{([^}]*)\}/)?.[1] ?? ''
  return Object.fromEntries([...root.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
}

/** A CSS colour (#rrggbb or rgba()) laid over an opaque ground, as one opaque colour. */
export function over(color: string, ground: number): number {
  const hex = color.match(/^#([0-9a-f]{6})$/i)
  if (hex) return parseInt(hex[1], 16)
  const m = color.match(/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)$/)
  if (!m) throw new Error(`not a colour: ${color}`)
  const c = (Number(m[1]) << 16) | (Number(m[2]) << 8) | Number(m[3])
  return mix(ground, c, m[4] == null ? 1 : Number(m[4]))
}

/** Every pair the canvas draws (render.ts with palette.ts), in every state a card's surface can be in. */
export function canvasPairs(): Pair[] {
  const out: Pair[] = []
  const add = (name: string, fg: number, bg: number, need: 3 | 4.5) => out.push({ name, fg, bg, need })
  // A product's own symbol, in its accent, on its closed card and on the tray it opens to.
  for (const a of ACCENTS) for (const open of [0, 1]) add(`product symbol ${css(a)} on ${open ? 'open' : 'closed'} product`, a, cardFill(COLORS.product, { container: true, open, hot: false }), 3)
  for (const t of TONES) {
    const tone = COLORS[t]
    const grounds: [string, number][] = []
    for (const hot of [false, true]) for (const open of [0, 0.5, 1]) for (const container of [false, true]) {
      if (!container && open) continue
      const f = cardFill(tone, { container, open, hot })
      grounds.push([`${container ? 'container' : 'leaf'} open=${open}${hot ? ' hovered' : ''}`, f], [`dimmed ${container ? 'container' : 'leaf'} open=${open}${hot ? ' hovered' : ''}`, mix(f, COLORS.stage, 0.5)])
    }
    grounds.push(['band', bandFill(tone)], ['dimmed band', mix(bandFill(tone), COLORS.stage, 0.5)])
    for (const [g, bg] of grounds) {
      add(`${t} title on ${g}`, COLORS.title, bg, 4.5)
      add(`${t} dimmed title, goal, summary on ${g}`, COLORS.body, bg, 4.5)
      add(`${t} foot, window, count on ${g}`, metaColor(tone), bg, 4.5)
      add(`${t} blocked (saffron) on ${g}`, COLORS.warn, bg, 4.5)
      add(`${t} new material (lilac) on ${g}`, COLORS.source, bg, 4.5)
      if (!g.startsWith('dimmed')) {
        add(`${t} icon on ${g}`, iconColor(tone), bg, 3)
        add(`${t} change marker on ${g}`, COLORS.fresh, bg, 3)
        add(`${t} progress track edge on ${g}`, trackEdge(tone), bg, 3)
        add(`${t} progress done (mint) on ${g}`, COLORS.done, bg, 3)
      }
    }
    // A card's edge against the tray it stands on (its parent open) and the night ground.
    for (const [g, bg] of [['the stage', COLORS.stage], ['an open tray', cardFill(COLORS.product, { container: true, open: 1, hot: false })], ['its own open tray', cardFill(tone, { container: true, open: 1, hot: false })]] as const) add(`${t} edge on ${g}`, edgeColor(tone), bg, 3)
  }
  for (const [g, bg] of [['a quote card', quoteFill], ['a hovered quote card', quoteHotFill]] as const) {
    add(`quote words on ${g}`, COLORS.title, bg, 4.5)
    add(`citation on ${g}`, metaColor(COLORS.quote), bg, 4.5)
    add(`lilac rule on ${g}`, COLORS.quote, bg, 3)
  }
  add('quote card edge on an open item', quoteEdge, cardFill(COLORS.week, { container: false, open: 0, hot: false }), 3)
  for (const [g, bg] of [['the stage', COLORS.stage], ['an open tray', COLORS.base], ['a card', COLORS.raised]] as const) {
    add(`route to a blocker (saffron) on ${g}`, COLORS.in, bg, 3)
    add(`route to what waits (pale saffron) on ${g}`, COLORS.out, bg, 3)
    add(`a link at rest on ${g}`, COLORS.edge, bg, 3)
    add(`selection ring on ${g}`, COLORS.focus, bg, 3)
    add(`chip words on ${g}`, COLORS.body, COLORS.base, 4.5)
  }
  return out
}

/** Every pair the page draws (src/style.css), translucent grounds composited over what they lie on. */
export function pagePairs(css: string): Pair[] {
  const v = cssTokens(css), c = (name: string) => v[name]
  const stage = over(c('stage'), 0), bar = over(c('bar'), 0), solid = over(c('solid'), 0), raised = over(c('raised'), 0)
  const panel = over(c('panel'), stage), ground = over(c('panel-ground'), 0)
  const out: Pair[] = []
  const add = (name: string, fg: string | number, bg: number, need: 3 | 4.5) => out.push({ name, fg: typeof fg === 'number' ? fg : over(fg, bg), bg, need })
  const grounds: [string, number][] = [['the bar', bar], ['a panel', panel], ['a panel\'s heading', ground], ['a dialog', solid], ['a raised surface', raised], ['the stage', stage]]
  for (const [g, bg] of grounds) {
    for (const t of ['text', 'title', 'dim']) add(`--${t} on ${g}`, c(t), bg, 4.5)
    add(`--warn on ${g}`, c('warn'), bg, 4.5)
    add(`--source on ${g}`, c('source'), bg, 4.5)
    add(`--quote on ${g}`, c('quote'), bg, 4.5)
    add(`--bad on ${g}`, c('bad'), bg, 4.5)
    add(`--focus ring on ${g}`, c('focus'), bg, 3)
  }
  add('a crumb separator on the bar', css.match(/\.sep \{ color: (#[0-9a-f]{6})/)![1], bar, 4.5)
  const off = css.match(/\.tool:disabled \{ color: (#[0-9a-f]{6})/)![1]
  add('a disabled tool on the bar', off, bar, 4.5)
  add('a disabled tool in More', off, solid, 4.5)
  add('a form field\'s edge in a dialog', c('edge'), solid, 3)
  add('a form field\'s edge on its own field', c('edge'), over('rgba(2, 4, 8, 0.5)', solid), 3)
  add('a dashed link in Help', c('link'), solid, 3)
  // A horizon's chip: its words on its translucent fill over a panel.
  for (const t of ['week', 'month', 'quarter', 'later', 'done']) {
    const rule = css.match(new RegExp(`\\.tone-${t} \\{ color: (#[0-9a-f]{6}); background: (rgba\\([^)]*\\))`))!
    const bg = over(rule[2], ground)
    add(`a ${t} chip`, rule[1], bg, 4.5)
    add(`Help's ${t} icon on a dialog`, c(t), solid, 3)
  }
  const unread = css.match(/\.chip\.unread \{ color: var\(--source\); border-color: [^;]+; background: (rgba\([^)]*\))/)![1]
  add('a "not groomed" chip', c('source'), over(unread, ground), 4.5)
  add('a cited transcript line', c('title'), over('rgba(201, 181, 255, 0.1)', solid), 4.5)
  add('a transcript line', c('text'), solid, 4.5)
  add('a quote in Details', c('title'), over('rgba(201, 181, 255, 0.1)', ground), 4.5)
  add('words a change added', c('title'), over('rgba(150, 170, 200, 0.22)', ground), 4.5)
  add('a search hit in a quote', c('title'), over('rgba(201, 181, 255, 0.26)', solid), 4.5)
  add('the action button\'s words', c('act-ink'), over(c('act'), 0), 4.5)
  add('a lit log row\'s words', c('text'), over('rgba(238, 243, 250, 0.07)', ground), 4.5)
  add('a lit log row\'s edge', c('fresh'), ground, 3)
  return out
}

export function allPairs(): Pair[] {
  return [...canvasPairs(), ...pagePairs(readFileSync(join(import.meta.dirname, '..', 'src', 'style.css'), 'utf8'))]
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
  let bad = 0
  for (const p of allPairs()) {
    const r = contrast(p.fg, p.bg), ok = r >= p.need
    if (!ok) bad++
    if (!ok || process.argv.includes('--all')) console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.toFixed(2).padStart(5)}:1 (needs ${p.need})  ${hex(p.fg)} on ${hex(p.bg)}  ${p.name}`)
  }
  const all = allPairs()
  const least = (need: number) => Math.min(...all.filter(p => p.need === need).map(p => contrast(p.fg, p.bg)))
  console.log(`${all.length} pairs, ${bad} under their floor; least text ${least(4.5).toFixed(2)}:1, least mark ${least(3).toFixed(2)}:1`)
  process.exit(bad ? 1 : 0)
}
