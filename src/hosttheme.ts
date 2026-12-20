// The map in another app's colours, where it is a part of that app's page (embed.ts). Adapted from zoom-in-architecture's
// spike/src/palette.ts (MIT): the app's theme as sent, and a colour moved only as far as it takes to read. A horizon and a
// quote keep the map's own hues, since each means something, made readable on the app's surfaces; scripts/contrast.ts
// lists every pair the map and its page draw, and test/hosttheme.test.ts holds each of the app's themes to them.
import { contrast, MIDNIGHT, mix, type Colors } from './palette.ts'
import { ACCENTS, css } from './symbols.ts'

/** The colours an app hands over: its ground, surfaces, words and signals. */
export const HOST_COLORS = ['bg', 'card', 'raised', 'hover', 'strong', 'text', 'muted', 'border', 'borderStrong', 'accent', 'accentInk', 'ok', 'warn', 'danger'] as const
export type HostColors = Record<(typeof HOST_COLORS)[number], number>
export interface HostTheme { mode: 'dark' | 'light'; colors: HostColors }

/** `c`, moved toward `ink` only as far as it takes to read at `ratio` on every one of `grounds`. */
export function readable(c: number, grounds: number[], ratio: number, ink: number): number {
  for (let t = 0; t < 1; t += 0.04) {
    const m = mix(c, ink, t)
    if (grounds.every(g => contrast(m, g) >= ratio)) return m
  }
  return ink
}

const OWN_ACCENTS = [...ACCENTS]

export interface HostLook { colors: Colors; accents: number[]; page: Record<string, string> }

/** The canvas's palette, the products' accents and the page's custom properties (src/style.css :root) in an app's theme. */
export function hostLook({ mode, colors: c }: HostTheme): HostLook {
  const dark = mode === 'dark', pole = dark ? 0xffffff : 0x000000
  const ink = readable(c.strong, [c.bg, c.card, c.raised], 12, pole)
  // An app's card may be a hair from its ground. Here cards lie in an open card's tray on the stage, so each is a step.
  const stage = c.bg
  const base = dark ? mix(c.card, ink, 0.04) : mix(c.bg, ink, 0.05)
  const raised = dark ? mix(c.card, ink, 0.1) : c.card
  const hot = mix(raised, ink, 0.06)
  const bar = c.raised, sel = c.hover
  // A card's surface carries a breath of its tone, its band a little more: two steps further than the plain surfaces.
  const cards = [stage, base, raised, hot], far = [mix(hot, ink, 0.04), mix(base, ink, 0.08)]
  const grounds = [...cards, ...far, bar, sel]
  const text = (v: number, ratio = 5) => readable(v, grounds, ratio, ink)
  const line = (v: number) => readable(v, grounds, 3.3, ink)
  const body = text(c.text, 7), dim = text(c.muted), warn = text(c.warn, 5.4), quote = text(MIDNIGHT.quote, 6.6)
  const tone = (v: number) => text(v, 5.2)
  const colors: Colors = {
    stage, base, raised, hot, title: ink, body, dim, grid: c.muted,
    week: tone(MIDNIGHT.week), month: tone(MIDNIGHT.month), quarter: tone(MIDNIGHT.quarter), later: tone(MIDNIGHT.later), done: tone(MIDNIGHT.done),
    product: tone(MIDNIGHT.product), root: tone(MIDNIGHT.root),
    edge: line(c.muted), in: warn, warn, out: readable(mix(warn, body, 0.5), grounds, 3.3, ink), focus: ink, quote, source: quote, fresh: ink,
  }
  // A button's words are the app's where they read on its accent; under the pointer the button steps away from them.
  const best = contrast(0xffffff, c.accent) > contrast(0, c.accent) ? 0xffffff : 0
  const actInk = contrast(c.accentInk, c.accent) >= 4.6 ? c.accentInk : best
  const actHover = mix(c.accent, contrast(0xffffff, actInk) > contrast(0, actInk) ? 0xffffff : 0, 0.12)
  const page: Record<string, number> = {
    stage, bar, panel: bar, solid: bar, raised, line: c.border, edge: readable(c.borderStrong, [bar, stage, raised], 3.2, ink), 'panel-ground': bar,
    text: body, title: ink, dim, sel, week: colors.week, month: colors.month, quarter: colors.quarter, later: colors.later, done: colors.done, product: colors.product,
    warn, in: warn, out: colors.out, quote, source: quote, bad: text(c.danger), link: colors.edge, fresh: ink,
    focus: ink, act: c.accent, 'act-hover': actHover, 'act-ink': actInk, off: dim, tint: c.muted,
    well: stage, shade: dark ? 0x000000 : mix(ink, stage, 0.5), deck: bar, live: bar,
  }
  return {
    colors, page: Object.fromEntries(Object.entries(page).map(([name, v]) => [name, css(v)])),
    accents: OWN_ACCENTS.map(v => readable(v, cards, 3.3, ink)),
  }
}
