// The map as a part of another app's page (`?embed=1` in a frame): the page draws the bar and owns the address, the
// viewer draws the map in the page's colours and faces. Adapted from zoom-in-architecture's spike/src/embed.ts (MIT).
//
// The two talk by messages. The viewer speaks first, saying only that it is there; the page that answers must be its
// parent and served from this machine, and from then on the viewer talks to that origin alone. So a site that frames the
// viewer learns nothing about the backlog in it.
import { setColors } from './palette.ts'
import { FACES, setFaces } from './fonts.ts'
import { HOST_COLORS, hostLook, type HostColors, type HostTheme } from './hosttheme.ts'
import { setAccents } from './symbols.ts'
import { measureGlyphs } from './zoom/layout.ts'
import type { Shelf } from './zoom/visit.ts'

export const ACTS = ['search', 'help', 'crumb'] as const
export type Act = (typeof ACTS)[number]

/** What the page may ask for. `go`: a place in words (zoom/visit.ts queryOf), with the count of the page's own moves. */
export type Order =
  | { zoom: 'theme'; theme: FullTheme; link: string }
  | { zoom: 'go'; query: string; seq: number }
  | { zoom: 'do'; act: Act; arg: string }

/** What the page's own bar shows: the place, root first and what of it has a page of its own. */
export interface MapState {
  crumbs: { id: string; title: string }[]
  product: string | null
  item: string | null
}

export interface Face { family: string; weight: string; style: string; data: ArrayBuffer }
export interface FullTheme extends HostTheme { sans: string; mono: string; faces: Face[] }

/** Whether an origin is this machine's own: the only pages the viewer answers to. */
export function loopback(origin: string): boolean {
  let url: URL
  try { url = new URL(origin) } catch { return false }
  return /^https?:$/.test(url.protocol) && (/^127\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname === '[::1]')
}

const text = (v: unknown): v is string => typeof v === 'string'
const FAMILY = /^[\w\s"',.-]+$/

/** A theme as sent, checked: null when it is not one. Colours come as `#rrggbb`. */
export function readTheme(v: unknown): FullTheme | null {
  const t = v as Partial<Record<keyof FullTheme, unknown>> | null
  if (!t || typeof t !== 'object' || (t.mode !== 'dark' && t.mode !== 'light') || !text(t.sans) || !text(t.mono) || !FAMILY.test(t.sans) || !FAMILY.test(t.mono) || !Array.isArray(t.faces)) return null
  const sent = t.colors as Record<string, unknown> | undefined
  const colors = {} as HostColors
  for (const k of HOST_COLORS) {
    const c = sent?.[k]
    if (!text(c) || !/^#[0-9a-f]{6}$/i.test(c)) return null
    colors[k] = parseInt(c.slice(1), 16)
  }
  const faces = t.faces.filter((f): f is Face => !!f && text(f.family) && text(f.weight) && text(f.style) && f.data instanceof ArrayBuffer)
  return { mode: t.mode, colors, sans: t.sans, mono: t.mono, faces }
}

/** An order as sent, checked: null for anything else. */
export function readOrder(v: unknown): Order | null {
  const m = v as Record<string, unknown> | null
  if (!m || typeof m !== 'object') return null
  if (m.zoom === 'theme' && text(m.link)) { const theme = readTheme(m.theme); return theme && { zoom: 'theme', theme, link: m.link } }
  if (m.zoom === 'go' && text(m.query) && Number.isInteger(m.seq)) return { zoom: 'go', query: m.query, seq: m.seq as number }
  if (m.zoom === 'do' && ACTS.includes(m.act as Act) && text(m.arg)) return { zoom: 'do', act: m.act as Act, arg: m.arg }
  return null
}

/** Takes the page's colours and faces, before anything is drawn. Another theme is another frame: the page makes a new one. */
async function applyTheme(t: FullTheme) {
  const look = hostLook(t), root = document.documentElement
  setColors(look.colors)
  setAccents(look.accents)
  for (const [k, v] of Object.entries({ ...look.page, font: t.sans, serif: t.sans, mono: t.mono })) root.style.setProperty(`--${k}`, v)
  root.style.colorScheme = t.mode
  // Help names the ink the map draws the selection in: white, or black on a light ground.
  document.getElementById('help-ink')!.textContent = t.mode === 'dark' ? 'White' : 'Black'
  await Promise.all(t.faces.map(async f => {
    // A face that does not load leaves the next family in the list.
    try { document.fonts.add(await new FontFace(f.family, f.data, { weight: f.weight, style: f.style }).load()) } catch { /* not a font */ }
  }))
  setFaces(t.sans, t.mono)
  const g = document.createElement('canvas').getContext('2d')!
  g.font = `${FACES.bold.weight} 100px ${FACES.bold.family}`
  measureGlyphs(ch => g.measureText(ch).width / 100)
}

/** The page around the viewer. */
export class Host implements Shelf {
  /** The count of the page's moves the viewer has followed: sent back with every place, so the page can tell a place left behind from a new one. */
  private seq = 0
  private said = ''
  onOrder: (o: Order) => void = () => {}
  private page: Window
  private origin: string
  /** The address of the map's places on the page: a place's words go after it. */
  readonly link: string

  constructor(page: Window, origin: string, link: string) {
    this.page = page; this.origin = origin; this.link = link
    addEventListener('message', e => {
      if (e.source !== this.page || e.origin !== this.origin) return
      const o = readOrder(e.data)
      if (!o) return
      if (o.zoom === 'go') this.seq = o.seq
      this.onOrder(o)
    })
  }

  private send(m: Record<string, unknown>) { this.page.postMessage(m, this.origin) }
  place(query: string, push: boolean) { this.send({ zoom: 'place', query, push, seq: this.seq }) }
  travel(n: number) { this.send({ zoom: 'travel', n }) }
  /** What the page's bar shows; the first one says the map is drawn. */
  state(s: MapState) {
    const now = JSON.stringify(s)
    if (now === this.said) return
    this.said = now
    this.send({ zoom: 'state', state: s })
  }
  /** The backlog could not be read: the map has nothing to draw. */
  failed(reason: string) { this.send({ zoom: 'failed', reason }) }
}

/**
 * Says hello to the page around the viewer and waits for its theme. Null when the viewer stands on its own, or the page
 * around it does not answer as an app on this machine would: it is then the whole viewer, as in a tab.
 */
export function meetHost(patience = 4000): Promise<Host | null> {
  if (window.parent === window || !new URLSearchParams(location.search).has('embed')) return Promise.resolve(null)
  return new Promise(resolve => {
    const done = (h: Host | null) => { clearTimeout(timer); removeEventListener('message', hear); resolve(h) }
    const hear = (e: MessageEvent) => {
      if (e.source !== window.parent || !loopback(e.origin)) return
      const o = readOrder(e.data)
      if (o?.zoom !== 'theme') return
      removeEventListener('message', hear)
      document.documentElement.toggleAttribute('data-embed', true)
      const host = new Host(window.parent, e.origin, o.link)
      void applyTheme(o.theme).then(() => done(host))
    }
    const timer = setTimeout(() => done(null), patience)
    addEventListener('message', hear)
    window.parent.postMessage({ zoom: 'ready' }, '*')
  })
}
