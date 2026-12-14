// Shared harness for the per-feature browser suites in scripts/viewer/: starts the fake server and Vite on the ports
// VIEWER_TEST_PORTS names (default 5192,5193), opens Chromium, and gives each suite the same helpers as viewer-test.mjs.
// A suite is `export default async function (t) { ... }`; run one with `node scripts/viewer/run.mjs <name>` or all with
// `node scripts/viewer/run.mjs`.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { holdChromeLock } from '../chrome-lock.mjs'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const SHOTS = process.env.SHOTS ?? join(tmpdir(), 'zoom-backlog-shots')
const [API, WEB] = (process.env.VIEWER_TEST_PORTS ?? '5192,5193').split(',').map(Number)
export const BASE = `http://localhost:${WEB}`
export const API_BASE = `http://127.0.0.1:${API}`

/** Sizes every suite checks: desktop, a touch phone, and a 200% window. */
export const SIZES = {
  d1440: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  p390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
  z200: { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 },
}

export async function harness() {
  await holdChromeLock()
  mkdirSync(SHOTS, { recursive: true })
  const children = []
  const start = (args, ready, env = {}) => new Promise((resolve, reject) => {
    const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    children.push(c)
    let out = ''
    const on = d => { out += d; if (out.includes(ready)) resolve() }
    c.stdout.on('data', on); c.stderr.on('data', on)
    c.on('exit', code => reject(new Error(`${args[0]} exited ${code}: ${out}`)))
    setTimeout(() => reject(new Error(`${args[0]} did not start: ${out}`)), 30000)
  })
  await start(['scripts/fake-server.mjs', String(API)], 'fake backlog server')
  await start(['node_modules/vite/bin/vite.js', '--port', String(WEB), '--strictPort', '--bypass-lock'], 'ready in', { BACKLOG_API: API_BASE })
  const browser = await chromium.launch()
  let failures = 0
  const errors = []
  const t = {
    BASE, API_BASE, SHOTS, SIZES, browser, errors,
    check(name, ok, detail = '') { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); if (!ok) failures++ },
    async api(path, init) {
      const r = await fetch(`${API_BASE}${path}`, init)
      if (!r.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${r.status} ${await r.text()}`)
      return r.json()
    },
    /** A change through the fake server's API, as the groomer sends one. */
    async post(product, change) {
      return t.api(`/api/products/${product}/changes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) })
    },
    /**
     * A fresh page at a size from SIZES, at a hash, ready and settled. A phone's opens on the map, as a returning visitor's
     * who left it there does (ui/front.ts): a first visit's Plan is compose.mjs's to check, in a context of its own.
     */
    async open(size = 'd1440', hash = '') {
      const ctx = await browser.newContext(SIZES[size])
      await ctx.addInitScript(() => { if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map') })
      const page = await ctx.newPage()
      page.on('pageerror', e => errors.push(`${size}: ${e.message}`))
      page.on('console', m => { if (m.type() === 'error') errors.push(`${size}: ${m.text()}`) })
      await page.goto(`${BASE}/${hash}`)
      await page.waitForFunction(() => window.__zb?.ready())
      await t.settle(page)
      return page
    },
    /**
     * Brings Details into sight: on a phone the sheet opened from its grip, at 200% the bottom bar's Details pane (over the
     * map, which then is out of sight until Map), on a desktop the inspector beside the map, opened with its panel button where
     * it is put away (ui/inspector.ts: off by default at the portfolio and at a product).
     */
    async details(page) {
      const s = await page.evaluate(() => ({ phone: matchMedia('(max-width: 699px)').matches, zoomed: matchMedia('(min-width: 700px) and (max-height: 599px)').matches, open: document.getElementById('sheet-grip').getAttribute('aria-expanded') === 'true', pane: document.documentElement.dataset.pane, off: document.documentElement.hasAttribute('data-inspector-off') }))
      if (s.phone && !s.open) { await page.locator('#sheet-grip').click(); await page.waitForTimeout(500) }
      if (!s.phone && !s.zoomed && s.off) { await page.locator('#btn-panel').click(); await page.waitForTimeout(300) }
      if (s.zoomed && s.pane !== 'details') { await page.locator('#modebar [data-pane="details"]').click(); await page.waitForTimeout(200) }
    },
    /** Back to the map from a 200% pane or a phone's Plan (the bottom bar's Map). */
    async map(page) {
      if (await page.evaluate(() => (document.documentElement.dataset.pane ?? 'map') !== 'map')) { await page.locator('#modebar [data-pane="map"]').click(); await page.waitForTimeout(200) }
    },
    async settle(page) { await page.waitForFunction(() => window.__zb.settled()); await page.waitForTimeout(250); await page.waitForFunction(() => window.__zb.settled()) },
    here: page => page.evaluate(() => window.__zb.here()),
    /** Centre of a card in page coordinates. */
    async centre(page, id) {
      const r = await page.evaluate(i => window.__zb.cardRect(i), id)
      const box = await page.locator('#canvas').boundingBox()
      return { x: box.x + r[0] + r[2] / 2, y: box.y + r[1] + r[3] / 2, w: r[2], h: r[3], r }
    },
    async dive(page, id) { const c = await t.centre(page, id); await page.mouse.dblclick(c.x, c.y); await t.settle(page) },
    shot: (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` }),
  }
  return { t, async close() { await browser.close(); for (const c of children) c.kill(); return failures } }
}
