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

/** A stylesheet with every `var(--name)` and every `color-mix(in srgb, …)` of plain colours worked out, as a browser does. */
export function worked(sheet: string, tokens: Record<string, string>): string {
  const part = '(#[0-9a-f]{6}|rgba\\([^)]*\\)|transparent)', mixes = new RegExp(`color-mix\\(in srgb, ${part} ([\\d.]+)%, ${part}\\)`, 'gi')
  let out = sheet.replace(/var\(--([\w-]+)\)/g, (whole, name: string) => tokens[name] ?? whole)
  for (let was = ''; was !== out;) { was = out; out = out.replace(mixes, (_, a: string, p: string, b: string) => mixed(a, Number(p) / 100, b)) }
  return out
}

/** `color-mix(in srgb, a p, b)`: premultiplied, as browsers mix translucent colours. */
function mixed(a: string, p: number, b: string): string {
  const read = (s: string): number[] => {
    const hex = s.match(/^#([0-9a-f]{6})$/i)
    if (hex) { const c = parseInt(hex[1], 16); return [c >> 16, (c >> 8) & 255, c & 255, 1] }
    return s === 'transparent' ? [0, 0, 0, 0] : s.match(/[\d.]+/g)!.map(Number)
  }
  const x = read(a), y = read(b), alpha = p * x[3] + (1 - p) * y[3]
  const ch = (k: number) => Math.round(alpha ? (p * x[3] * x[k] + (1 - p) * y[3] * y[k]) / alpha : 0)
  return `rgba(${ch(0)}, ${ch(1)}, ${ch(2)}, ${+alpha.toFixed(4)})`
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
  for (const [g, bg] of [['a quote card', quoteFill()], ['a hovered quote card', quoteHotFill()]] as const) {
    add(`quote words on ${g}`, COLORS.title, bg, 4.5)
    add(`citation on ${g}`, metaColor(COLORS.quote), bg, 4.5)
    add(`lilac rule on ${g}`, COLORS.quote, bg, 3)
  }
  add('quote card edge on an open item', quoteEdge(), cardFill(COLORS.week, { container: false, open: 0, hot: false }), 3)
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
export function pagePairs(css: string, v: Record<string, string>): Pair[] {
  const c = (name: string) => v[name], see = (name: string, p: number) => worked(`color-mix(in srgb, var(--${name}) ${p}%, transparent)`, v)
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
  add('a form field\'s edge on its own field', c('edge'), over(see('well', 50), solid), 3)
  add('a dashed link in Help', c('link'), solid, 3)
  // A horizon's chip: its words on its translucent fill over a panel.
  for (const t of ['week', 'month', 'quarter', 'later', 'done']) {
    const rule = css.match(new RegExp(`\\.tone-${t} \\{ color: ([^;]+); background: (rgba\\([^)]*\\))`))!
    const bg = over(rule[2], ground)
    add(`a ${t} chip`, rule[1], bg, 4.5)
    add(`Help's ${t} icon on a dialog`, c(t), solid, 3)
  }
  const unread = css.match(/\.chip\.unread \{ color: [^;]+; border-color: [^;]+; background: (rgba\([^)]*\))/)![1]
  add('a "not groomed" chip', c('source'), over(unread, ground), 4.5)
  add('a cited transcript line', c('title'), over(see('quote', 10), solid), 4.5)
  add('a transcript line', c('text'), solid, 4.5)
  add('a quote in Details', c('title'), over(see('quote', 10), ground), 4.5)
  add('words a change added', c('title'), over(see('tint', 22), ground), 4.5)
  add('a search hit in a quote', c('title'), over(see('quote', 26), solid), 4.5)
  add('the action button\'s words', c('act-ink'), over(c('act'), 0), 4.5)
  add('a lit log row\'s words', c('text'), over(see('title', 7), ground), 4.5)
  add('a lit log row\'s edge', c('fresh'), ground, 3)
  return out
}

/** The background a rule with exactly this selector sets in a stylesheet (the first one that sets it). */
export function backgroundOf(sheet: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = sheet.match(new RegExp(`(?:^|[}\\n,])\\s*${esc}\\s*\\{[^}]*?background: (rgba\\([^)]*\\)|#[0-9a-f]{6}|var\\(--[\\w-]+\\))`, 'i'))
  if (!m) throw new Error(`no background for ${selector}`)
  return m[1]
}

/** CSS `color-mix(in srgb, <tone> p, <rgba>)`: premultiplied, as browsers mix a translucent colour. */
export function colorMix(tone: number, p: number, rgba: string): { color: string } {
  const m = rgba.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/)
  if (!m) throw new Error(`not an rgba(): ${rgba}`)
  const a2 = Number(m[4]), alpha = p + (1 - p) * a2
  const ch = (shift: number, k: number) => Math.round((p * ((tone >> shift) & 255) + (1 - p) * a2 * Number(m[k])) / alpha)
  return { color: `rgba(${ch(16, 1)}, ${ch(8, 2)}, ${ch(0, 3)}, ${alpha})` }
}

/**
 * The panels the Astra 6.3 slices added, each in its own stylesheet: search, Plan, the pass cards and the replay deck,
 * the decision trail, first run and its story, and Compare. Their words on their own grounds, composited over what they lie on.
 */
export function panelPairs(sheets: Record<'search' | 'plan' | 'replay' | 'trail' | 'firstrun' | 'story' | 'compare' | 'follow', string>, v: Record<string, string>): Pair[] {
  const c = (name: string) => v[name]
  const stage = over(c('stage'), 0), solid = over(c('solid'), 0), ground = over(c('panel-ground'), 0), panel = over(c('panel'), stage)
  const out: Pair[] = []
  const add = (name: string, fg: string, bg: number, need: 3 | 4.5) => out.push({ name, fg: over(fg, bg), bg, need })
  const words = (where: string, bg: number, which = ['text', 'title', 'dim']) => { for (const t of which) add(`--${t} on ${where}`, c(t), bg, 4.5) }
  const { search, plan, replay, trail, firstrun, story, compare, follow } = sheets
  // Search: the panel is solid; a hovered result, a match marked in a result and a lit line in the preview
  words('search\'s results', solid)
  words('a hovered search result', over(backgroundOf(search, '.results li[role=option]:hover'), solid), ['title'])
  words('a matched word in a result', over(backgroundOf(search, '.results .r-snip mark, #search .preview mark'), solid), ['title'])
  words('a matched word in a quote or line', over(backgroundOf(search, '.results .r-snip.in-quote mark, .results .r-snip.in-line mark, #search .preview .pv-lines mark, #search .preview .pv-quote mark'), solid), ['title'])
  const pv = over(backgroundOf(search, '.pv-lines'), ground)
  words('the preview\'s lines', pv, ['text', 'dim'])
  words('the preview\'s matching line', over(backgroundOf(search, '.pv-lines li.hit'), pv), ['title'])
  add('the preview\'s lilac rule', c('quote'), pv, 3)
  words('a found source in Details', over(backgroundOf(search, '.sources button.found'), ground), ['text', 'title'])
  // Plan: a solid page; a neighbour's tile
  words('Plan\'s page', solid, ['text', 'title', 'dim', 'warn', 'quote'])
  words('a neighbour\'s tile in Plan', over(backgroundOf(plan, '.plan-tile'), solid), ['title'])
  // A groom pass: its card in the log, the changes under it, a word as it lands; the deck replaying it, and its page
  const pass = over(backgroundOf(replay, 'li.pass'), ground)
  words('a pass card', pass, ['text', 'title', 'dim', 'warn'])
  words('a change in a pass card', over(backgroundOf(replay, 'ol.pass-changes .change'), pass))
  add('a word as it lands in the log', c('title'), over(replay.match(/@keyframes word-land \{ 0%, 35% \{ background: (rgba\([^)]*\))/)![1], ground), 4.5)
  const deck = over(backgroundOf(replay, '#replay'), stage)
  words('the replay deck', deck, ['text', 'title', 'dim', 'month'])
  words('the replay deck\'s summary', over(backgroundOf(replay, '.replay-sum'), deck))
  words('the replay\'s explanation page', over(backgroundOf(replay, '#replay.full'), stage), ['text', 'title', 'dim', 'month'])
  for (const t of ['week', 'month', 'quarter', 'later', 'done']) {
    const ghost = over(colorMix(over(c(t), 0), 0.16, replay.match(/\.ghost \{[^}]*color-mix\(in srgb, var\(--to\) 16%, (rgba\([^)]*\))\)/)![1]).color, stage)
    add(`a moving card's name over the stage (going to ${t})`, c('title'), ghost, 4.5)
    add(`a moving card's edge (going to ${t})`, c(t), stage, 3)
    add(`a landed card's route (to ${t})`, c('title'), over(backgroundOf(replay, '.livemarks .ghost.landed .route, .livemarks .ghost.still .route'), stage), 4.5)
  }
  for (const t of TONES) add(`a word a pass marked on a ${t} card's name`, c('title'), over(backgroundOf(replay, '.wordmark span'), cardFill(COLORS[t], { container: false, open: 0, hot: false })), 4.5)
  words('the pass chip', panel, ['text', 'title', 'month'])
  // The decision trail: its card is solid, the map veiled behind it; a cited line someone refers to, hovered
  words('the Why trail', solid, ['text', 'title', 'dim', 'quote'])
  words('a hovered cited line', over(backgroundOf(trail, '.lines li.cited.referenced:hover'), solid), ['title'])
  // First run: its panel is solid; the drop field and its quiet buttons
  words('the first-run panel', solid, ['text', 'title', 'dim', 'quote'])
  words('the first-run drop field', over(backgroundOf(firstrun, '.fr-drop'), solid), ['text', 'dim'])
  words('a quiet first-run button', over(backgroundOf(firstrun, '#firstrun .quiet'), solid), ['text'])
  // The first plan's story: a page on the stage's own ground; each outcome a solid card in its horizon's colour
  words('the story page', stage, ['text', 'title', 'dim', 'quote'])
  words('a story outcome', solid, ['title', 'week', 'month', 'quarter', 'later', 'done', 'dim'])
  words('a quiet story button', over(backgroundOf(story, '.story-acts .quiet'), stage), ['title'])
  // Compare: a solid sheet; its quiet buttons
  words('Compare', solid, ['text', 'title', 'dim', 'warn'])
  words('a quiet Compare button', over(backgroundOf(compare, '#compare .quiet'), solid), ['title'])
  // Follow blockers: its route panel and stops are solid, the first stop filled saffron; a cross-product mark hovered
  words('the Follow panel', solid, ['text', 'title', 'dim', 'warn', 'done'])
  add('the first stop\'s number on saffron', c('stage'), over(c('warn'), 0), 4.5)
  add('a hovered Follow stop\'s number', c('warn'), over(backgroundOf(follow, '.follow-stop:hover'), solid), 4.5)
  add('a hovered cross-product mark', c('title'), over(backgroundOf(follow, '.cross-mark:hover'), solid), 4.5)
  return out
}

/** The page's own custom properties. */
export const ownTokens = () => cssTokens(readFileSync(join(import.meta.dirname, '..', 'src', 'style.css'), 'utf8'))

/** Every pair, the canvas's in the colours in use (palette.ts COLORS) and the page's in `tokens`. */
export function allPairs(tokens = ownTokens()): Pair[] {
  const src = join(import.meta.dirname, '..', 'src'), read = (f: string) => worked(readFileSync(join(src, f), 'utf8').replace(/:root\s*\{[^}]*\}/, ''), tokens)
  return [...canvasPairs(), ...pagePairs(read('style.css'), tokens), ...panelPairs({ search: read('ui/search.css'), plan: read('ui/plan.css'), replay: read('ui/replay.css'), trail: read('trail.css'), firstrun: read('ui/firstrun.css'), story: read('ui/story.css'), compare: read('ui/compare.css'), follow: read('ui/follow.css') }, tokens)]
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
