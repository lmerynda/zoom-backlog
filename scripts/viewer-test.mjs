// Drives the viewer in a real browser (Playwright, chromium) against Vite and the fake server:
// zoom from the portfolio into a product, horizon, epic and item; read an evidence quote; undo a change;
// add pasted material; edit an item; search and Back. Screenshots (deviceScaleFactor 2) go outside the repo.
// Run: node scripts/viewer-test.mjs   (starts its own fake server on 5192 and Vite on 5193, or VIEWER_TEST_PORTS, so a dev setup on 5190/5191 can stay up)
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = process.env.SHOTS ?? join(tmpdir(), 'zoom-backlog-shots')
// Ports from the environment so parallel worktrees can each run the suite: VIEWER_TEST_PORTS=5292,5293.
const [API, WEB] = (process.env.VIEWER_TEST_PORTS ?? '5192,5193').split(',').map(Number)
const BASE = `http://localhost:${WEB}`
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

let failures = 0
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); if (!ok) failures++ }

let browser
try {
  await start(['scripts/fake-server.mjs', String(API)], 'fake backlog server')
  await start(['node_modules/vite/bin/vite.js', '--port', String(WEB), '--strictPort', '--bypass-lock'], 'ready in', { BACKLOG_API: `http://127.0.0.1:${API}` })
  browser = await chromium.launch()
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  const api = async (path, init) => (await fetch(`http://127.0.0.1:${API}${path}`, init)).json()
  const shot = name => page.screenshot({ path: `${SHOTS}/${name}.png` })
  const settle = async () => { await page.waitForFunction(() => window.__zb.settled()); await page.waitForTimeout(250); await page.waitForFunction(() => window.__zb.settled()) }
  const here = () => page.evaluate(() => window.__zb.here())
  /** Centre of a card in page coordinates. */
  const centre = async id => {
    const r = await page.evaluate(i => window.__zb.cardRect(i), id)
    const box = await page.locator('#canvas').boundingBox()
    return { x: box.x + r[0] + r[2] / 2, y: box.y + r[1] + r[3] / 2, w: r[2], h: r[3], r }
  }
  const dive = async id => { const c = await centre(id); await page.mouse.dblclick(c.x, c.y); await settle() }
  /** An open container's header band: a product's horizon columns are open at the product's fit, so their centre is a card. */
  /** Whether a card is whole on the stage and clear of what floats over it (the minimap, the map buttons). */
  const wholeInClear = (p, id) => p.evaluate(i => {
    const r = window.__zb.cardRect(i), s = document.querySelector('#stage').getBoundingClientRect()
    if (!r || r[0] < -0.5 || r[1] < -0.5 || r[0] + r[2] > s.width + 0.5 || r[1] + r[3] > s.height + 0.5) return false
    return ['#minimap', '#zoomctl'].every(sel => {
      const o = document.querySelector(sel).getBoundingClientRect()
      if (!o.width || !o.height) return true
      const ox = o.left - s.left, oy = o.top - s.top
      return ox >= r[0] + r[2] || ox + o.width <= r[0] || oy >= r[1] + r[3] || oy + o.height <= r[1]
    })
  }, id)
  /** Whether a product is read by width: as wide as the map less its margins (0.85 of it or more), its top in the first 40 px. */
  const byWidthOf = (p, id) => p.evaluate(i => {
    const r = window.__zb.cardRect(i), s = document.getElementById('stage')
    return !!r && r[0] >= -0.5 && r[0] + r[2] <= s.clientWidth + 0.5 && r[2] >= 0.85 * s.clientWidth && r[1] >= -0.5 && r[1] <= 40
  }, id)
  const diveBand = async id => { const c = await centre(id); await page.mouse.dblclick(c.x, c.y - c.h / 2 + Math.min(12, c.h * 0.03)); await settle() }

  await page.goto(BASE)
  await page.waitForFunction(() => window.__zb?.ready())
  await settle()

  // ---- zoom
  check('portfolio level: here is the portfolio', (await here()).join() === '', await here().then(h => h.join()))
  await shot('01-portfolio')

  const harbor = await centre('h:harbor:week')
  await page.mouse.move(harbor.x, harbor.y)
  for (let k = 0; k < 40 && !(await here()).includes('p:harbor'); k++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(120) }
  await settle()
  check('wheel zoom enters Harbor Notes', (await here()).includes('p:harbor'), (await here()).join())
  await page.keyboard.press('/')
  await page.locator('#search input').fill('harbor notes')
  await page.keyboard.press('Enter')
  await settle()
  await page.keyboard.press('Escape')
  await settle()
  await shot('02-product')
  check('product level: three horizons open', (await page.evaluate(() => window.__zb.open('p:harbor'))) > 0.9)
  check('K1 the product lands whole, clear of the minimap and the map buttons', await wholeInClear(page, 'p:harbor'), JSON.stringify(await page.evaluate(() => window.__zb.cardRect('p:harbor'))))

  await diveBand('h:harbor:week')
  check('horizon level: This week is here', (await here()).includes('h:harbor:week'), (await here()).join())
  await shot('03-horizon')

  await dive('i:e-sync')
  check('epic level: the epic is here', (await here()).at(-1) === 'i:e-sync', (await here()).join())
  check('epic is open and its items drawn', (await page.evaluate(() => window.__zb.open('i:e-sync'))) > 0.9)
  await shot('04-epic')

  await dive('i:sync-queue')
  check('item selected by double-click', (await page.evaluate(() => window.__zb.selected())) === 'i:sync-queue')
  await shot('05-item')
  const detailsTitle = await page.locator('#details .title').innerText()
  check('details panel shows the item', detailsTitle.includes('Persist the unsent edit queue'), detailsTitle)

  // ======== Round four camera: landings on phones, the product as a place, the sheet, keys, chips
  // (Before the checks below change the seeded backlog: these read its first state.)
  {
    const open4 = async (viewport, q = '', touch = false) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const rest = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const find = async (p, q) => { await p.locator('#btn-search').click(); await p.locator('#search input').fill(q); await p.keyboard.press('Enter'); await rest(p) }
    const named = (p, title) => p.evaluate(n => window.__zbText().some(t => t.alpha > 0.5 && t.px >= t.floor - 0.01 && t.text.replace(/\n/g, ' ') === n), title)
    const stageW = p => p.evaluate(() => document.getElementById('stage').clientWidth)

    // K1: an epic never lands wider than the map's clear width; where its cards cannot be drawn across it, it lands on its first card.
    {
      // Selected in its column by a link, the epic is gone into with Enter.
      const p = await open4({ width: 390, height: 844 }, '?in=h:harbor:week&at=i:e-sync', true)
      await p.locator('#canvas').focus(); await p.keyboard.press('Enter'); await rest(p)
      const r = await p.evaluate(() => window.__zb.cardRect('i:e-sync')), w = await stageW(p)
      check('K1 390: the epic lands within the map\'s width, its cards drawn and its name shown', (await p.evaluate(() => window.__zb.selected())) === 'i:e-sync' && r[0] >= 0 && r[0] + r[2] <= w && (await p.evaluate(() => window.__zb.open('i:e-sync'))) >= 0.5 && await named(p, 'Sync you can trust'), `${r.map(Math.round)} in ${w}`)
      check('K1 390: the epic sits at the top of the map, not under wordless bands', r[1] <= 40, `${r.map(Math.round)}`)
      await p.context().close()
    }
    {
      const p = await open4({ width: 320, height: 568 }, '?in=h:harbor:week&at=i:e-sync', true)
      const first = (await p.evaluate(() => window.__zb.children('i:e-sync')))[0]
      await p.locator('#canvas').focus(); await p.keyboard.press('Enter'); await rest(p)
      // Its items stacked to the map's width (round nine K3), the epic itself is the place, its first card whole and named.
      const h = await p.evaluate(() => window.__zb.here()), s = await p.evaluate(() => window.__zb.selected())
      const r = await p.evaluate(() => window.__zb.cardRect('i:e-sync')), w = await stageW(p)
      check('K1 320: the epic lands on itself across the map, its first card whole and named', s === 'i:e-sync' && h.at(-1) === 'i:e-sync' && r[0] >= 0 && r[0] + r[2] <= w && await wholeInClear(p, first.id) && await named(p, first.title), `${h.join(' > ')} / ${s} ${r.map(Math.round)}`)
      check('K1 320: the epic sits at the top of the map', r[1] <= 40, r.map(Math.round).join())
      await p.context().close()
    }

    // K3: a column landed beside the minimap sits at the middle of the stage, not the middle of the band beside it.
    {
      const p = await open4({ width: 1440, height: 900 }, '?in=p:harbor&at=h:harbor:month')
      await p.locator('#canvas').focus(); await p.keyboard.press('Enter'); await rest(p)
      const c = await p.evaluate(() => { const r = window.__zb.cardRect('h:harbor:month'), s = document.getElementById('stage'); return { off: r[0] + r[2] / 2 - s.clientWidth / 2, r } })
      check('K3 1440: a column lands at the middle of the stage, whole and clear of the minimap', (await p.evaluate(() => window.__zb.here())).at(-1) === 'h:harbor:month' && Math.abs(c.off) < 2 && await wholeInClear(p, 'h:harbor:month'), `${Math.round(c.off)} px off, ${c.r.map(Math.round)}`)
      await p.context().close()
    }

    // K2: a double-click on an open container's header band goes into that container (an epic open in its column).
    {
      const p = await open4({ width: 1920, height: 1080 }, '?in=h:harbor:week')
      const box = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('i:e-sync'))
      const open = await p.evaluate(() => window.__zb.open('i:e-sync'))
      await p.mouse.dblclick(box.x + r[0] + r[2] / 2, box.y + r[1] + 10); await rest(p)
      check('K2 a double-click on an open epic\'s header band goes into the epic', open > 0.9 && (await p.evaluate(() => window.__zb.here())).at(-1) === 'i:e-sync', `open ${open.toFixed(2)}, here ${(await p.evaluate(() => window.__zb.here())).join(' > ')}`)
      await p.context().close()
    }

    // K5: the keyboard starts at a place's first card in reading order, and Enter on the place goes on to it.
    {
      const p = await open4({ width: 1440, height: 900 }, '?in=p:harbor')
      await p.locator('#canvas').focus(); await p.keyboard.press('ArrowRight'); await rest(p)
      check('K5 the first arrow in a product selects This week, not the short Done column', (await p.evaluate(() => window.__zb.selected())) === 'h:harbor:week', String(await p.evaluate(() => window.__zb.selected())))
      await p.goto(`${BASE}/?at=h:harbor:week`); await p.waitForFunction(() => window.__zb?.ready()); await rest(p)
      const first = (await p.evaluate(() => window.__zb.children('h:harbor:week')))[0].id
      await p.locator('#canvas').focus(); await p.keyboard.press('Enter'); await rest(p)
      const k = { sel: await p.evaluate(() => window.__zb.selected()), here: (await p.evaluate(() => window.__zb.here())).at(-1) }
      check('K5 Enter on the place itself selects its first card and stays', k.sel === first && k.here === 'h:harbor:week', JSON.stringify(k))
      await p.context().close()
    }

    // K9: a click on a link's chip at the map's edge goes to the card the chip names, not the card under it.
    {
      const p = await open4({ width: 1440, height: 900 }, '?at=i:sync-queue')
      const chips = await p.evaluate(() => window.__zb.chipRects())
      const c = chips[0], box = await p.locator('#canvas').boundingBox()
      await p.mouse.click(box.x + c.box[0] + c.box[2] / 2, box.y + c.box[1] + c.box[3] / 2); await rest(p)
      const k = await p.evaluate(id => { const r = window.__zb.cardRect(id), s = document.getElementById('stage'); return { sel: window.__zb.selected(), on: !!r && r[0] >= -1 && r[1] >= -1 && r[0] + r[2] <= s.clientWidth + 1 && r[1] + r[3] <= s.clientHeight + 1 } }, c.id)
      check('K9 a click on a chip selects the card it names and flies to it', chips.length >= 1 && k.sel === c.id && k.on, `${JSON.stringify(chips.map(x => x.id))} -> ${JSON.stringify(k)}`)
      await p.context().close()
    }

    // K7: on a map too narrow to read a product's columns whole, the product is still a place: search, its crumb, Fit and
    // Escape reach it, read by width (round eight: its columns stacked to the map's width).
    const atProduct = (p, id) => p.evaluate(i => {
      const r = window.__zb.cardRect(i), s = document.getElementById('stage').getBoundingClientRect(), d = document.getElementById('dock').getBoundingClientRect()
      // A phone's sheet lies over the stage's foot; a desktop dock stands beside it.
      const bottom = d.top > s.top && d.left < s.right - 1 ? Math.min(s.height, d.top - s.top) : s.height
      return { place: window.__zb.here().at(-1), sel: window.__zb.selected(), whole: r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= s.width + 0.5 && r[1] + r[3] <= bottom + 0.5, wide: r[0] >= -0.5 && r[0] + r[2] <= s.width + 0.5 && r[2] >= 0.85 * s.width && r[1] >= -0.5 && r[1] <= 40, inside: window.__zbInside(i), r: r.map(Math.round) }
    }, id)
    {
      const p = await open4({ width: 390, height: 844 }, '', true)
      await find(p, 'harbor notes')
      const a = await atProduct(p, 'p:harbor')
      check('K7 390: a product picked in Search lands as the place, open and read by width', a.place === 'p:harbor' && a.sel === 'p:harbor' && a.wide && a.inside === 1, JSON.stringify(a))
      await p.goto(`${BASE}/?in=h:harbor:week`); await p.waitForFunction(() => window.__zb?.ready()); await rest(p)
      await p.locator('#zoom-fit').tap(); await rest(p)
      const f1 = await atProduct(p, 'p:harbor')
      await p.locator('#zoom-fit').tap(); await rest(p)
      const f2 = await p.evaluate(() => window.__zb.here())
      check('K7 390: Fit from a column shows the product read by width, then the portfolio', f1.place === 'p:harbor' && f1.wide && f2.length === 1, `${JSON.stringify(f1)} then ${f2.join(' > ')}`)
      await p.goto(`${BASE}/?in=h:harbor:week`); await p.waitForFunction(() => window.__zb?.ready()); await rest(p)
      await p.locator('#crumbs .crumb', { hasText: 'Harbor Notes' }).tap(); await rest(p)
      const c = await atProduct(p, 'p:harbor')
      check('K7 390: the product\'s crumb lands on the product read by width', c.place === 'p:harbor' && c.wide && c.inside === 1, JSON.stringify(c))
      await p.context().close()
    }
    {
      // At 320 the sheet opening while the flight is on its way once made the crumbs' row come and go on every frame.
      const p = await open4({ width: 320, height: 568 }, '', true)
      await p.evaluate(() => { window.__resizes = 0; new ResizeObserver(() => { window.__resizes++ }).observe(document.getElementById('stage')) })
      await p.locator('#btn-search').click(); await p.locator('#search input').fill('harbor notes'); await p.keyboard.press('Enter')
      const landed = await p.waitForFunction(() => window.__zb.settled() && window.__zb.here().at(-1) === 'p:harbor', null, { timeout: 4000 }).then(() => true, () => false)
      const n = await p.evaluate(() => window.__resizes)
      check('K7 320: a product picked in Search lands read by width, the stage resized a few times, not on every frame', landed && n <= 6 && (await atProduct(p, 'p:harbor')).wide, `${landed} after ${n} resizes`)
      await p.context().close()
    }
    {
      const p = await open4({ width: 720, height: 450 }, '?in=h:harbor:week')
      await p.locator('#canvas').focus(); await p.keyboard.press('Escape'); await rest(p)
      const e = await atProduct(p, 'p:harbor')
      check('K7 200%: Escape from the first column steps up to the product, read by width', e.place === 'p:harbor' && e.wide, JSON.stringify(e))
      await p.context().close()
    }

    // K8: the phone's sheet opening or closing fits the open item again to what is left: whole, clear of Fit, still the place.
    {
      const p = await open4({ width: 320, height: 568 }, '', true)
      await find(p, 'persist the unsent')
      const r0 = await p.evaluate(() => window.__zb.cardRect('i:sync-queue'))
      await p.locator('#sheet-grip').tap(); await p.waitForTimeout(400); await rest(p)
      const open = { whole: await wholeInClear(p, 'i:sync-queue'), here: (await p.evaluate(() => window.__zb.here())).at(-1), r: (await p.evaluate(() => window.__zb.cardRect('i:sync-queue'))).map(Math.round) }
      check('K8 320: with the sheet open the item is whole in what is left, clear of Fit, and still the place', open.whole && open.here === 'i:sync-queue', JSON.stringify(open))
      await p.locator('#sheet-grip').tap(); await p.waitForTimeout(400); await rest(p)
      const r2 = await p.evaluate(() => window.__zb.cardRect('i:sync-queue'))
      check('K8 320: the sheet folded again, the item is back where it landed', r0.every((v, k) => Math.abs(v - r2[k]) < 2), `${r0.map(Math.round)} vs ${r2.map(Math.round)}`)
      await p.context().close()
    }
  }

  // ---- reader
  await page.locator('#details .quote').first().click()
  await page.waitForSelector('#reader:not([hidden]) li.cited')
  await page.waitForTimeout(400)
  const cited = await page.locator('#reader li.cited').allInnerTexts()
  check('reader highlights the cited line', cited.length === 1 && cited[0].includes('only in memory'), JSON.stringify(cited))
  const inView = await page.evaluate(() => {
    const li = document.querySelector('#reader li.cited').getBoundingClientRect(), box = document.querySelector('#reader .lines').getBoundingClientRect()
    return li.top >= box.top && li.bottom <= box.bottom
  })
  check('cited line is scrolled into view', inView)
  check('reader holds the whole source', (await page.locator('#reader .lines li').count()) === 24)
  await shot('06-reader')
  await page.keyboard.press('Escape')
  check('Escape closes the reader first', await page.locator('#reader').isHidden() && (await page.evaluate(() => window.__zb.selected())) === 'i:sync-queue')

  // ---- edit from the details panel
  await page.locator('#details [data-act="edit-title"]').click()
  await page.locator('#details .title-input').fill('Persist the unsent edit queue')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('#details .title')?.textContent === 'Persist the unsent edit queue')
  const st1 = await api('/api/products/harbor')
  const renamed = st1.items.find(i => i.id === 'sync-queue').title
  check('rename is sent as a user change', renamed === 'Persist the unsent edit queue' && st1.changes.at(-1).actor === 'user', renamed)
  await page.keyboard.press('Escape')
  await page.locator('#details').waitFor()

  // ---- undo
  const before = await api('/api/products/harbor')
  const seqRename = before.changes.at(-1).seq
  const row = page.locator(`#log li.change[data-seq="${seqRename}"]`)
  await row.locator('[data-act="undo"]').click()
  await page.waitForSelector(`#log li.change[data-seq="${seqRename}"].undone`)
  const after = await api('/api/products/harbor')
  check('undo restores the title', after.items.find(i => i.id === 'sync-queue').title === 'Persist the unsent edit queue to disk')
  const undoSeq = after.changes.at(-1).seq
  check('P4 the undone change is struck through, its undo folded into it: one row, one Redo, no row of its own', (await row.locator('[data-act="undo"]').allInnerTexts()).join() === 'Redo' && (await row.getAttribute('data-chain')) === `${seqRename} ${undoSeq}` && (await page.locator(`#log li.change[data-seq="${undoSeq}"]`).count()) === 0 && (await row.locator('.reason .state').innerText()) === 'undone', await row.innerText())
  check('log shows newest first: the row of the newest change on top', (await page.locator('#log li.change').first().getAttribute('data-chain')).split(' ').includes(String(undoSeq)))
  await shot('07-change-log')

  // ---- move to another horizon through the details panel (an item that is not in an epic)
  await page.keyboard.press('/')
  await page.locator('#search input').fill('dark theme')
  await page.keyboard.press('Enter')
  await settle()
  check('search finds and selects the card', (await page.evaluate(() => window.__zb.selected())) === 'i:dark-flash')
  await shot('08-search-result')
  await page.locator('#details [data-act="move"]').selectOption('month')
  await page.waitForFunction(() => document.querySelector('#details .chip')?.textContent === 'This month')
  const st2 = await api('/api/products/harbor')
  check('move sends the new horizon', st2.items.find(i => i.id === 'dark-flash').horizon === 'month')

  // ---- back
  const sel = () => page.evaluate(() => window.__zb.selected())
  // The move flew to the card in its new place (a step of its own); Back climbs from there, never sideways to where it was
  // before the move (round twenty N1: every Back press is a step up).
  await page.locator('#canvas').focus()
  const moved = await here()
  await page.keyboard.press('Backspace')
  await settle()
  const climbed = await here()
  check('Back from the moved card climbs a level or more, never sideways to where it was before the move', climbed.length < moved.length, `${moved.join('/')} > ${climbed.join('/')}`)
  await page.keyboard.press('Backspace')
  await settle()
  check('Back leaves the searched card', (await sel()) !== 'i:dark-flash' && (await here()).length < climbed.length, `${String(await sel())} ${(await here()).join('/')}`)

  // ---- conflict: a stale edit is refused and shown as a notice
  await page.keyboard.press('/')
  await page.locator('#search input').fill('export')
  await page.keyboard.press('Enter')
  await settle()
  await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r2', reason: 'Test: moved elsewhere', ops: [{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'later' } }] }) })
  await page.waitForFunction(() => document.querySelector('#log')?.textContent.includes('Test: moved elsewhere'))
  check('live update arrives without reload (SSE)', true)
  check('camera stays put through a live update', (await sel()) === 'i:export-menu')

  // ---- add pasted material
  await page.locator('#btn-material').click()
  await page.locator('#dlg-material input[name=title]').fill('Pasted standup notes')
  await page.locator('#dlg-material textarea').fill('Standup, 27 Nov\nThe widget crashes when the note is empty.\nWe should add an empty-note guard.')
  await page.locator('#dlg-material [data-act="save-material"]').click()
  await page.waitForFunction(() => !document.querySelector('#dlg-material'))
  const st3 = await api('/api/products/harbor')
  const added = st3.sources.find(s => s.title === 'Pasted standup notes')
  check('pasted source is added, not yet groomed', !!added && added.groomed === false && added.lineCount === 3, JSON.stringify(added))
  await page.keyboard.press('Escape')
  await page.keyboard.press('/')
  await page.locator('#search input').fill('harbor')
  await page.keyboard.press('Enter')
  await settle()
  // The source arrives by the live stream, so Details may list it a moment after the search lands.
  const ungroomed = await page.waitForFunction(() => document.querySelector('#details')?.innerText.includes('not groomed'), null, { timeout: 3000 }).then(() => true, () => false)
  check('product card shows ungroomed material', ungroomed, JSON.stringify(await page.evaluate(() => [window.__zb.selected(), window.__zb.here(), document.querySelector('#details .title')?.textContent])))
  await shot('09-product-details')

  // ---- keyboard: Esc steps out
  await page.keyboard.press('Escape')
  check('Escape deselects, then zooms out', (await sel()) === null)
  await page.keyboard.press('Escape')
  await settle()
  check('second Escape goes up a level', (await here()).length <= 1, (await here()).join())
  await shot('10-portfolio-again')

  // ======== interaction stream: keyboard, focus, history, live safety, touch (UX council B5-B9, E19-E25, A3, A4)
  const active = () => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ''}${a.dataset?.act ? `[${a.dataset.act}]` : ''}${a.classList?.contains('title') ? '.title' : ''}` : 'none' })
  const searchTo = async q => { await page.locator('#btn-search').click(); await page.locator('#search input').fill(q); await page.keyboard.press('Enter'); await settle() }

  // ---- B6: Enter works the focused control while a card is selected
  await searchTo('unsent edit queue')
  check('B6 setup: a card is selected', (await sel()) === 'i:sync-queue')
  await page.locator('#details [data-act="edit-title"]').focus()
  await page.keyboard.press('Enter')
  check('B6 Enter on Rename opens the title editor', (await page.locator('#details .title-input').count()) === 1)
  await page.keyboard.press('Escape')
  await page.locator('#details .quote').first().focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('#reader:not([hidden])', { timeout: 3000 }).catch(() => {})
  check('B6 Enter on a quote opens the reader', await page.locator('#reader').isVisible())
  await page.keyboard.press('Escape')

  // ---- K1: Fit inside a product shows the whole product, and says so; pressed again, the whole portfolio
  const nameHoldsLabel = await page.evaluate(() => [...document.querySelectorAll('button[aria-label]')].filter(b => b.offsetWidth && /\p{L}/u.test(b.textContent)).map(b => [b.textContent.replace(/\s+/g, ' ').trim(), b.getAttribute('aria-label')]).filter(([t, l]) => !l.toLowerCase().startsWith(t.toLowerCase())))
  check('P1 every labelled button with words is named starting with the words it shows (WCAG 2.5.3)', nameHoldsLabel.length === 0, JSON.stringify(nameHoldsLabel))
  check('K1 Fit inside a product says it shows the product',(await page.locator('#zoom-fit').getAttribute('aria-label')) === 'Fit: the whole product in view')
  await page.locator('#zoom-fit').click()
  await settle()
  check('K1 Fit inside a product shows the product whole', (await here()).join() === ',p:harbor' && await wholeInClear(page, 'p:harbor'), (await here()).join())
  check('K1 at the product\'s fit Fit says it shows everything', (await page.locator('#zoom-fit').getAttribute('aria-label')) === 'Fit: everything in view')
  // ---- B5: browse the map from the keyboard: the focusable canvas, arrows, Enter, the Inside list, the live line
  await page.locator('#zoom-fit').click()
  await settle()
  const canvasAttrs = await page.evaluate(() => { const c = document.querySelector('#canvas'); return { tab: c.tabIndex, role: c.getAttribute('role'), rd: c.getAttribute('aria-roledescription'), label: c.getAttribute('aria-label') } })
  check('B5 canvas is a focusable, named backlog map', canvasAttrs.tab === 0 && canvasAttrs.role === 'application' && canvasAttrs.rd === 'backlog map' && canvasAttrs.label.includes('Portfolio'), JSON.stringify(canvasAttrs))
  await page.locator('#canvas').focus()
  await page.keyboard.press('ArrowRight')
  const firstProduct = await sel()
  check('B5 an arrow on the map with nothing selected selects the first card', firstProduct?.startsWith('p:'), String(firstProduct))
  await page.keyboard.press('ArrowRight')
  const secondProduct = await sel()
  check('B5 ArrowRight moves to the next sibling', secondProduct?.startsWith('p:') && secondProduct !== firstProduct, String(secondProduct))
  await page.keyboard.press('ArrowLeft')
  check('B5 ArrowLeft moves back', (await sel()) === firstProduct, String(await sel()))
  await page.keyboard.press('Enter')
  await settle()
  check('B5 Enter goes into the selected card', (await here()).includes(firstProduct), (await here()).join())
  await page.keyboard.press('ArrowDown')
  const into = await sel()
  check('B5 an arrow inside a card selects its first child', into?.startsWith('h:') && into.includes(firstProduct.slice(2)), String(into))
  const status = await page.locator('#map-status').textContent()
  check('B5 the live line says the place and the selection', status.includes('This week') && status.includes('Selected') && (await page.locator('#map-status').getAttribute('aria-live')) === 'polite', status)
  check('B5 focus stays on the map while arrowing', (await active()) === 'canvas#canvas', await active())
  // The Inside list matches the map's children, in their order
  await page.keyboard.press('Enter')
  await settle()
  const insideNames = await page.locator('#details .inside .i-title').allInnerTexts()
  const kids = await page.evaluate(() => window.__zb.children(window.__zb.selected()))
  check('B5 Details lists what is inside, in the map\'s order', insideNames.length > 0 && insideNames.join('|') === kids.map(k => k.title).join('|'), `${insideNames.join('|')} vs ${kids.map(k => k.title).join('|')}`)
  const insideText = await page.locator('#details .inside li').first().innerText()
  check('B5 each Inside entry says its kind and where it sits', /Epic|Item/.test(insideText), insideText)
  await page.locator('#details .inside button').first().focus()
  await page.keyboard.press('Enter')
  await settle()
  check('B5 an Inside button selects and flies to the card', (await sel()) === kids[0].id, String(await sel()))
  check('B5 focus lands on the new heading, not the page', (await active()) === 'h2.title', await active())
  await shot('b5-inside')

  // ---- B7: focus never falls to the page
  await searchTo('unsent edit queue')
  check('B7 a search result puts focus on the Details heading', (await active()) === 'h2.title', await active())
  await page.locator('#details .quote').first().focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('#reader:not([hidden])')
  const readerRole = await page.evaluate(() => { const r = document.querySelector('#reader'); return `${r.getAttribute('role')} ${document.getElementById(r.getAttribute('aria-labelledby'))?.textContent}` })
  check('B7 the reader is a dialog named by its heading', readerRole.startsWith('dialog ') && readerRole.length > 8, readerRole)
  check('B7 the reader takes focus on open', await page.evaluate(() => document.querySelector('#reader').contains(document.activeElement)), await active())
  for (let k = 0; k < 4; k++) await page.keyboard.press('Tab')
  check('B7 Tab stays inside the open reader', await page.evaluate(() => document.querySelector('#reader').contains(document.activeElement)), await active())
  await page.keyboard.press('Escape')
  check('B7 closing the reader gives focus back to the quote', await page.evaluate(() => document.activeElement?.classList.contains('quote')), await active())
  await page.locator('#details [data-act="edit-title"]').click()
  await page.keyboard.press('Escape')
  check('B7 cancelling a rename puts focus back on Rename', (await active()) === 'button[edit-title]', await active())
  await page.locator('#details [data-act="edit-title"]').click()
  await page.locator('#details .title-input').fill('A draft Cancel drops')
  const acts = () => page.evaluate(() => [...document.querySelectorAll('#details [data-act]')].map(b => b.dataset.act).filter(a => /title/.test(a)).join())
  check('P5 while editing, Rename gives way to Save and Cancel', (await acts()) === 'title-input,save-title,cancel-title', await acts())
  await page.locator('#details [data-act="cancel-title"]').click()
  check('P5 Cancel keeps the title, brings Rename back and focuses it', (await page.locator('#details .title').innerText()) === 'Persist the unsent edit queue to disk' && (await acts()) === 'edit-title' && (await active()) === 'button[edit-title]', `${await acts()} ${await active()}`)
  await page.locator('#details [data-act="edit-title"]').click()
  await page.locator('#details .title-input').fill('Persist the unsent edit queue (save)')
  await page.locator('#details [data-act="save-title"]').click()
  await page.waitForFunction(() => document.querySelector('#details .title')?.textContent === 'Persist the unsent edit queue (save)')
  check('P5 Save sends the draft and the editor closes on Rename', (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue').title === 'Persist the unsent edit queue (save)' && (await acts()) === 'edit-title', await acts())
  const saveSeq = (await api('/api/products/harbor')).changes.at(-1).seq
  await page.locator(`#log li.change[data-seq="${saveSeq}"] [data-act="undo"]`).click()
  await page.waitForFunction(() => document.querySelector('#details .title')?.textContent === 'Persist the unsent edit queue to disk')
  await page.locator('#details [data-act="edit-title"]').click()
  await page.locator('#details .title-input').fill('Persist the unsent edit queue (b7)')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('#details .title')?.textContent === 'Persist the unsent edit queue (b7)')
  check('B7 after a rename focus is on the heading', (await active()) === 'h2.title', await active())
  const renameSeq = (await api('/api/products/harbor')).changes.at(-1).seq
  await page.locator(`#log li.change[data-seq="${renameSeq}"] [data-act="undo"]`).focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector(`#log li.change[data-seq="${renameSeq}"].undone`)
  await page.waitForTimeout(200)
  const focusedRow = await page.evaluate(() => [document.activeElement?.closest('li.change')?.dataset.seq, document.activeElement?.textContent])
  check('B7 after Undo focus stays on the row, on its button that now says Redo', focusedRow.join() === `${renameSeq},Redo`, `${focusedRow} ${await active()}`)
  await page.locator('#details [data-act="done"]').focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('#details [data-act="reopen"]')
  await page.waitForTimeout(200)
  check('B7 Mark done hands focus to the Reopen that replaces it', (await active()) === 'button[reopen]', await active())
  await page.keyboard.press('Enter')
  await page.waitForSelector('#details [data-act="done"]')
  await page.waitForTimeout(200)
  check('B7 Reopen hands focus to Mark done', (await active()) === 'button[done]', await active())

  // ---- B8: search is a combobox with an active option, closes on Tab and outside presses, gives focus back
  await page.locator('#btn-search').focus()
  await page.keyboard.press('Enter')
  await page.locator('#search input').fill('this week')
  await page.keyboard.press('ArrowDown')
  const combo = await page.evaluate(() => {
    const i = document.querySelector('#search input'), opts = [...document.querySelectorAll('#search [role=option]')]
    return { role: i.getAttribute('role'), controls: i.getAttribute('aria-controls'), listId: document.querySelector('#search [role=listbox]').id, expanded: i.getAttribute('aria-expanded'), active: i.getAttribute('aria-activedescendant'), sel: opts.map(o => `${o.id}=${o.getAttribute('aria-selected')}`), labels: opts.map(o => o.innerText.replace(/\s+/g, ' ')) }
  })
  check('B8 the search input is a combobox wired to its list', combo.role === 'combobox' && combo.controls === combo.listId && combo.expanded === 'true', JSON.stringify(combo))
  check('B8 the active option is the descendant and the only one selected="true"', combo.active === 'search-opt-1' && combo.sel.filter(s => s.endsWith('=true')).join() === 'search-opt-1=true' && combo.sel.filter(s => s.endsWith('=false')).length === combo.sel.length - 1, combo.sel.join(' '))
  const weeks = combo.labels.filter(l => l.startsWith('This week'))
  check('B8 same-named results say which product they are in', weeks.length >= 2 && new Set(weeks).size === weeks.length && weeks.some(l => l.includes('Harbor Notes')), weeks.join(' | '))
  // P6: the pointer over one result and the keys on another: the keyboard's row alone carries a leading bar of 3:1 or more.
  await page.locator('#search li[role=option]').nth(2).hover()
  const rows6 = await page.evaluate(() => {
    const rgb = s => (s.match(/rgba?\(([^)]+)\)/)?.[1] ?? '0,0,0,0').split(',').map(Number)
    const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ground = rgb(getComputedStyle(document.getElementById('search')).backgroundColor)
    const row = li => { const s = getComputedStyle(li); const bar = s.boxShadow === 'none' ? null : rgb(s.boxShadow); const L = bar && [lum(bar), lum(ground)].sort((a, b) => b - a); return { hover: li.matches(':hover'), on: li.classList.contains('on'), bg: s.backgroundColor, bar: !!bar, ratio: L ? +((L[0] + 0.05) / (L[1] + 0.05)).toFixed(2) : 0 } }
    const lis = [...document.querySelectorAll('#search li[role=option]')]
    return { on: row(lis.find(l => l.classList.contains('on'))), hover: row(lis.find(l => l.matches(':hover'))) }
  })
  check('P6 the keyboard row has a leading bar of 3:1 against the list; the hovered row has none and a different fill', !rows6.hover.on && rows6.on.bar && rows6.on.ratio >= 3 && !rows6.hover.bar && rows6.hover.bg !== rows6.on.bg, JSON.stringify(rows6))
  await shot('p6-search-key-vs-hover')
  await page.keyboard.press('Tab')
  check('B8 Tab closes the search and gives focus back to its opener', (await page.locator('#search').isHidden()) && (await active()) === 'button#btn-search', await active())
  await page.locator('#btn-search').click()
  await page.keyboard.press('Escape')
  check('B8 Escape gives focus back to the opener', (await page.locator('#search').isHidden()) && (await active()) === 'button#btn-search', await active())
  await page.locator('#btn-search').click()
  const selBefore = await sel()
  await page.mouse.click(300, 600)
  check('B8 a press outside closes the search', await page.locator('#search').isHidden())
  await page.waitForTimeout(150)
  check('B8 the press that closes the search does not also act on the map', await page.locator('#reader').isHidden() && (await sel()) === selBefore, `${selBefore} -> ${await sel()}`)
  await shot('b8-search')

  // ---- P2: search reaches the evidence: a quote's words find the item, a snippet marks the hit, Details lights the quote
  await page.locator('#btn-search').click()
  await page.locator('#search input').fill('restart drops')
  const p2row = await page.evaluate(() => { const li = document.querySelector('#search li[role=option]'); return li && { title: li.querySelector('.r-title').textContent, mark: li.querySelector('.r-snip mark')?.textContent, snip: li.querySelector('.r-snip')?.textContent, label: li.getAttribute('aria-label') } })
  check('P2 a quote\'s words find the item, its row shows the quote with the hit marked', p2row?.title.startsWith('Persist the unsent edit queue') && p2row.mark === 'restart drops' && /restart drops it/.test(p2row.snip) && /quote: /.test(p2row.label), JSON.stringify(p2row))
  await shot('p2-search-quote')
  await page.keyboard.press('Enter')
  await settle()
  const p2lit = await page.evaluate(() => { const q = document.querySelector('#details .quote.found'), b = document.querySelector('#panel-details').getBoundingClientRect(), r = q?.getBoundingClientRect(); return { sel: window.__zb.selected(), n: document.querySelectorAll('#details .found').length, text: q?.textContent, inPanel: !!r && r.top >= b.top && r.bottom <= b.bottom } })
  check('P2 picking it selects the item and lights that quote in Details, in sight', p2lit.sel === 'i:sync-queue' && p2lit.n === 1 && /restart drops it/.test(p2lit.text) && p2lit.inPanel, JSON.stringify(p2lit))
  await page.locator('#btn-search').click()
  await page.locator('#search input').fill('planning call')
  const p2src = await page.evaluate(() => [...document.querySelectorAll('#search li[role=option]')].map(l => l.getAttribute('aria-label')))
  check('P2 a source title is a result of its own, in its product\'s material', p2src.some(l => l.startsWith('Planning call, 24 Nov, Material, Harbor Notes')), p2src.join(' | '))
  await page.locator('#search li[role=option]', { hasText: 'Material, Harbor Notes' }).first().click()
  await settle()
  await page.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).catch(() => {})
  const p2mat = await page.evaluate(() => ({ sel: window.__zb.selected(), found: [...document.querySelectorAll('#details .found')].map(e => e.textContent), reader: document.getElementById('reader').hidden ? null : document.getElementById('reader-title')?.textContent }))
  check('P2 picking it goes to the product, lights the source in Material and opens it in the reader', p2mat.sel === 'p:harbor' && p2mat.found.join() === 'Planning call, 24 Nov' && p2mat.reader === 'Planning call, 24 Nov', JSON.stringify(p2mat))
  await page.keyboard.press('Escape')
  await page.locator('#search input').waitFor({ state: 'hidden' })

  // ---- B9: Undo buttons say what they undo, an undo's button says Redo; Back and Forward disabled with nowhere to go
  const undoLabels = await page.locator('#log [data-act="undo"]').evaluateAll(bs => bs.map(b => `${b.textContent}|${b.getAttribute('aria-label')}`))
  check('B9 every Undo is named by its change', undoLabels.length > 3 && undoLabels.every(l => /^(Undo|Redo)\|(Undo|Redo) #\d+: ./.test(l)) && new Set(undoLabels).size === undoLabels.length, undoLabels.slice(0, 3).join(' ; '))
  check('B9 undoing an undo is labelled Redo', undoLabels.some(l => l.startsWith('Redo|Redo #')), undoLabels.filter(l => l.startsWith('Redo')).join(' ; '))
  {
    const cold = await page.context().newPage()
    await cold.goto(BASE)
    await cold.waitForFunction(() => window.__zb?.ready())
    await cold.waitForFunction(() => window.__zb.settled())
    await cold.waitForTimeout(300)
    const dis = async () => cold.evaluate(() => [document.querySelector('#btn-back').disabled, document.querySelector('#btn-forward').disabled].join())
    check('B9 on a cold load Back and Forward are disabled', (await dis()) === 'true,true', await dis())
    const r = await cold.evaluate(() => window.__zb.cardRect('p:harbor')), box = await cold.locator('#canvas').boundingBox()
    await cold.mouse.dblclick(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2)
    await cold.waitForFunction(() => window.__zb.settled()); await cold.waitForTimeout(300)
    check('B9 after going somewhere Back is enabled, Forward not', (await dis()) === 'false,true', await dis())
    await cold.locator('#btn-back').click()
    await cold.waitForFunction(() => window.__zb.settled()); await cold.waitForTimeout(300)
    check('B9 after Back, Forward is enabled and Back is not', (await dis()) === 'true,false', await dis())
    await cold.locator('#btn-forward').click()
    await cold.waitForFunction(() => window.__zb.settled()); await cold.waitForTimeout(300)
    check('B9 Forward returns to Harbor, the place gone into with nothing selected (round ten K6), and is disabled again', (await dis()) === 'false,true' && (await cold.evaluate(() => window.__zb.here().at(-1))) === 'p:harbor' && (await cold.evaluate(() => window.__zb.selected())) === null, await dis())
    await cold.screenshot({ path: `${SHOTS}/b9-back-forward.png` })
    await cold.close()
  }

  // ---- E19: a live change never discards a rename in progress
  const groom = (reason, ops) => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r-e19', reason, ops }) })
  await searchTo('unsent edit queue')
  await page.locator('#details [data-act="edit-title"]').click()
  await page.locator('#details .title-input').fill('My unfinished merge title')
  await page.keyboard.press('ArrowLeft')
  const q = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue')
  await groom('E19: summary while typing', [{ op: 'item.update', id: 'sync-queue', before: { summary: q.summary }, after: { summary: `${q.summary} Now with a journal.` } }])
  await page.waitForFunction(() => document.querySelector('#log')?.textContent.includes('E19: summary while typing'))
  await page.waitForTimeout(200)
  const draft = await page.evaluate(() => { const i = document.querySelector('#details .title-input'); return i ? { v: i.value, focused: document.activeElement === i, caret: i.selectionStart } : null })
  check('E19 a live summary change keeps the editor, its draft, focus and caret', draft?.v === 'My unfinished merge title' && draft.focused && draft.caret === 'My unfinished merge title'.length - 1, JSON.stringify(draft))
  check('E19 the panel around the editor did refresh', (await page.locator('#details .summary').innerText()).includes('Now with a journal.'))
  await groom('E19: title while typing', [{ op: 'item.update', id: 'sync-queue', before: { title: q.title }, after: { title: 'Groomer title for the queue' } }])
  await page.waitForFunction(() => document.querySelector('#log')?.textContent.includes('E19: title while typing'))
  await page.waitForTimeout(200)
  const draft2 = await page.evaluate(() => ({ v: document.querySelector('#details .title-input')?.value, note: document.querySelector('#details [role=status]')?.textContent }))
  check('E19 a live rename of that title keeps the draft and says so', draft2.v === 'My unfinished merge title' && draft2.note.includes('Groomer title for the queue'), JSON.stringify(draft2))
  await shot('e19-draft-kept')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('#details .title')?.textContent === 'My unfinished merge title')
  check('E19 Enter then saves the draft over the new name', (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue').title === 'My unfinished merge title')
  await groom('E19: restore', [{ op: 'item.update', id: 'sync-queue', before: { title: 'My unfinished merge title' }, after: { title: q.title } }])
  await page.waitForFunction(t => document.querySelector('#details .title')?.textContent === t, q.title)
  check('E19 no editor is left open after saving', (await page.locator('#details .title-input').count()) === 0)

  // ---- E20: a summary-only change lights its card and its log row; the log shows the changed part of a long text
  await page.waitForTimeout(3300)
  const q2 = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue')
  const longer = `${q2.summary} Then the journal is compacted.`
  const e20 = await groom('E20: summary only', [{ op: 'item.update', id: 'sync-queue', before: { summary: q2.summary }, after: { summary: longer } }])
  await page.waitForFunction(() => document.querySelector('#log')?.textContent.includes('E20: summary only'))
  await page.waitForTimeout(150)
  const lit = await page.evaluate(() => window.__zb.lit())
  check('E20 a summary-only change lights the card it touched', lit.includes('i:sync-queue'), lit.join())
  const rowLit = await page.evaluate(s => { const r = document.querySelector(`#log li[data-seq="${s}"]`); return { fresh: r.classList.contains('fresh'), anims: r.getAnimations().length } }, e20.seq)
  check('E20 the new log row lights up', rowLit.fresh && rowLit.anims === 1, JSON.stringify(rowLit))
  // Held still for the capture: an element screenshot takes longer than the glow lasts.
  await page.evaluate(s => document.querySelector(`#log li[data-seq="${s}"]`).getAnimations().forEach(a => a.pause()), e20.seq)
  await page.locator(`#log li[data-seq="${e20.seq}"]`).screenshot({ path: `${SHOTS}/e20-row-glow.png` })
  await page.evaluate(s => document.querySelector(`#log li[data-seq="${s}"]`).getAnimations().forEach(a => a.play()), e20.seq)
  await shot('e20-summary-glow')
  const diffLine = await page.locator(`#log li[data-seq="${e20.seq}"] .diff li`).innerText()
  const addedWords = await page.locator(`#log li[data-seq="${e20.seq}"] .diff li ins`).evaluateAll(es => es.map(e => e.textContent))
  check('E20 the log diff shows only the words that changed: the added sentence after a few words, not the whole summary twice', addedWords.join() === ' Then the journal is compacted.' && diffLine.includes('summary …') && diffLine.length < q2.summary.length && (await page.locator(`#log li[data-seq="${e20.seq}"] .diff li del`).count()) === 0, diffLine)
  await page.waitForTimeout(3200)
  check('E20 the row stops glowing after a few seconds', !(await page.evaluate(s => document.querySelector(`#log li[data-seq="${s}"]`).classList.contains('fresh'), e20.seq)))

  // ---- An item keeps its own horizon (the owner, 2026-11-29): one in an epic has its own Horizon control
  await searchTo('merge edits')
  const merge0 = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-merge')
  check('an item in an epic has its own Horizon control', (await page.locator('#details [data-act="move"]').count()) === 1 && !(await page.locator('#details').innerText()).includes('move the epic'))
  await page.locator('#details [data-act="move"]').selectOption('week')
  await page.waitForFunction(() => document.querySelector('#details .chip')?.textContent === 'This week')
  const merge1 = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-merge')
  check('moving it sends its horizon alone and keeps its rank in the epic', merge1.horizon === 'week' && merge1.rank === merge0.rank && (await api('/api/products/harbor')).changes.at(-1).ops[0].after.rank === undefined, JSON.stringify(merge1.horizon))
  await page.locator('#details [data-act="move"]').selectOption(merge0.horizon)
  await page.waitForFunction(h => (document.querySelector('#details [data-act="move"]')?.value === h), merge0.horizon)
  // The map is rebuilt once the move lands: wait for Merge in its epic's card there, so the resize below meets a still view.
  await page.waitForFunction(h => window.__zb.children(`i:e-sync@${h}`).some(c => c.id === 'i:sync-merge'), merge0.horizon)
  await page.waitForFunction(() => window.__zb.settled())

  // ---- A height-only resize (a phone's sheet, a shorter window) fits the item the view went to again, whole in what is left (round four K8)
  // The move flies to the item once it is saved: wait for that flight to land.
  await page.waitForFunction(() => window.__zb.flying(), null, { timeout: 2000 }).catch(() => {}); await settle()
  const placed = (await here()).at(-1)
  await page.setViewportSize({ width: 1440, height: 560 })
  await page.waitForTimeout(300)
  check('a height-only resize fits the item gone to again, whole in what is left, still the place', placed === 'i:sync-merge' && await wholeInClear(page, 'i:sync-merge') && (await here()).at(-1) === 'i:sync-merge', `${placed} ${(await page.evaluate(() => window.__zb.cardRect('i:sync-merge'))).map(Math.round)}`)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(300)

  // ---- E21: with reduced motion, instant flights are still steps Back returns from (search, Fit, Up)
  {
    const rm = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage()
    rm.on('pageerror', e => errors.push(e.message))
    await rm.goto(BASE)
    await rm.waitForFunction(() => window.__zb?.ready())
    await rm.waitForTimeout(300)
    const v = () => rm.evaluate(() => window.__zb.view())
    const sameView = (a, b) => a.selected === b.selected && Math.abs(Math.log(a.z / b.z)) < 1e-6 && Math.hypot(a.x - b.x, a.y - b.y) * a.z < 1
    const step = async () => { await rm.waitForTimeout(250) }
    const r = await rm.evaluate(() => window.__zb.cardRect('p:harbor')), box = await rm.locator('#canvas').boundingBox()
    await rm.mouse.dblclick(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2)
    await step()
    const atHarbor = await v()
    await rm.keyboard.press('/'); await rm.locator('#search input').fill('export'); await rm.keyboard.press('Enter')
    await step()
    check('E21 setup: reduced motion, the search lands at once', (await v()).selected === 'i:export-menu', (await v()).selected)
    await rm.keyboard.press('Backspace')
    await step()
    check('E21 Back after a search returns to the prior view and selection', sameView(await v(), atHarbor), JSON.stringify([await v(), atHarbor]))
    await rm.locator('#zoom-fit').click()
    await step()
    // (Round nineteen N3: Back only climbs, so from the portfolio Fit showed it is spent; Forward comes down after a step up.)
    check('E21 Fit from Harbor shows the portfolio, where Back is spent', (await rm.evaluate(() => window.__zb.here())).length === 1 && (await rm.locator('#btn-back').isDisabled()), JSON.stringify(await v()))
    await rm.mouse.dblclick(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2)
    await step()
    await rm.locator('#canvas').focus()
    await rm.keyboard.press('Escape'); await step()
    await rm.keyboard.press('Escape'); await step()
    check('E21 setup: Up from the product goes home', (await rm.evaluate(() => window.__zb.here())).length === 1)
    await rm.keyboard.press('Alt+ArrowRight'); await step()
    const back = await v()
    check('E21 Forward after Up comes down to the product', back.here === 'p:harbor' && Math.abs(Math.log(back.z / atHarbor.z)) < 1e-6, JSON.stringify(back))
    await rm.context().close()
  }

  // ---- E23: no Undo on a change that only adds material; the fake server refuses it as the real one does
  {
    const st = await api('/api/products/harbor')
    const srcOnly = st.changes.find(c => c.ops.length && c.ops.every(o => o.op === 'source.add' || o.op === 'source.groomed'))
    await searchTo('harbor notes')
    const row = page.locator(`#log li.change[data-seq="${srcOnly.seq}"]`)
    check('E23 a source-only change offers no Undo and says the material is kept', (await row.locator('[data-act="undo"]').count()) === 0 && (await row.innerText()).includes('Material is kept'), await row.innerText())
    const res = await fetch(`http://127.0.0.1:${API}/api/products/harbor/changes/${srcOnly.seq}/undo`, { method: 'POST' })
    check('E23 the fake server refuses to undo it with 422, as server/app.ts does', res.status === 422, String(res.status))
  }

  // ---- E24: a moved item is flown to in its new place, where it glows
  await searchTo('dark theme')
  const dark0 = (await api('/api/products/harbor')).items.find(i => i.id === 'dark-flash').horizon
  const dest = dark0 === 'later' ? 'week' : 'later'
  await page.locator('#details [data-act="move"]').focus()
  await page.locator('#details [data-act="move"]').selectOption(dest)
  await page.waitForFunction(h => window.__zb.here().includes(`h:harbor:${h}`), dest, { timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(150)
  const litMove = await page.evaluate(() => window.__zb.lit())
  await settle()
  const dr = await page.evaluate(() => window.__zb.cardRect('i:dark-flash')), cv = await page.evaluate(() => [document.querySelector('#canvas').clientWidth, document.querySelector('#canvas').clientHeight])
  check('E24 the view flies to the moved item in its new horizon', (await here()).includes(`h:harbor:${dest}`) && dr[0] >= 0 && dr[1] >= 0 && dr[0] + dr[2] <= cv[0] && dr[1] + dr[3] <= cv[1], `${(await here()).join()} ${dr.map(Math.round)}`)
  check('E24 it glows there and stays selected', litMove.includes('i:dark-flash') && (await sel()) === 'i:dark-flash', litMove.join())
  check('E24 focus stays on the Horizon control', (await active()) === 'select[move]', await active())
  await shot('e24-moved')
  // ---- K3: undoing your own move flies back to the item in its old place; redoing it flies to the new one again
  const moveSeq = (await api('/api/products/harbor')).changes.at(-1).seq
  await page.locator(`#log li[data-product="harbor"][data-seq="${moveSeq}"] [data-act="undo"]`).click()
  await page.waitForFunction(h => window.__zb.here().includes(`h:harbor:${h}`), dark0, { timeout: 5000 }).catch(() => {})
  await settle()
  check('K3 undoing your move flies to the item where it is back', (await here()).includes(`h:harbor:${dark0}`) && (await sel()) === 'i:dark-flash' && await wholeInClear(page, 'i:dark-flash') && (await page.evaluate(() => window.__zb.drawn('i:dark-flash'))), `${(await here()).join()} ${await sel()}`)
  // The undo is folded into the move's row, whose one button now says Redo.
  await page.locator(`#log li[data-product="harbor"][data-seq="${moveSeq}"] [data-act="undo"]`).click()
  await page.waitForFunction(h => window.__zb.here().includes(`h:harbor:${h}`), dest, { timeout: 5000 }).catch(() => {})
  await settle()
  check('K3 redoing it flies to the item in its new place again', (await here()).includes(`h:harbor:${dest}`) && await wholeInClear(page, 'i:dark-flash'), `${(await here()).join()} ${await sel()}`)
  const redoRow = (await api('/api/products/harbor')).changes.find(c => c.seq === moveSeq + 2).reason
  const moveRow = page.locator(`#log li[data-product="harbor"][data-seq="${moveSeq}"]`)
  check('P4 the move, its undo and its redo are one row: "redone", its last step in its meta, one Undo', (await moveRow.getAttribute('data-chain')) === `${moveSeq} ${moveSeq + 1} ${moveSeq + 2}` && (await moveRow.locator('.reason .state').innerText()) === 'redone' && (await moveRow.locator('.change-head .chain').innerText()).startsWith(`redone #${moveSeq + 2}, `) && (await moveRow.locator('[data-act="undo"]').allInnerTexts()).join() === 'Undo' && !(await moveRow.getAttribute('class')).includes('undone'), await moveRow.innerText())
  check('P9 the fake server logs a redo by the first change, as the server does, not a nested chain', redoRow.startsWith(`Redo of change ${moveSeq}: Moved `) && !/(Undo|Redo|Undid).*(Undo|Redo|Undid)/.test(redoRow), redoRow)
  await page.locator('#details [data-act="move"]').selectOption(dark0)
  await settle()

  // ---- E25: the address follows the view; the browser's Back goes there; a link opens there
  {
    const ad = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    ad.on('pageerror', e => errors.push(e.message))
    await ad.goto(BASE)
    await ad.waitForFunction(() => window.__zb?.ready())
    const still = async () => { await ad.waitForFunction(() => window.__zb.settled()); await ad.waitForTimeout(300) }
    await still()
    const search = () => ad.evaluate(() => decodeURIComponent(location.search))
    const r = await ad.evaluate(() => window.__zb.cardRect('p:harbor')), box = await ad.locator('#canvas').boundingBox()
    await ad.mouse.move(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2)
    for (let k = 0; k < 40 && !(await ad.evaluate(() => window.__zb.here())).includes('p:harbor'); k++) { await ad.mouse.wheel(0, -200); await ad.waitForTimeout(100) }
    await ad.waitForFunction(() => window.__zb.settled()); await ad.waitForTimeout(600)
    check('E25 a wheel zoom alone updates the address once it settles', (await search()).includes('in=p:harbor'), await search())
    // Fit inside a product shows the product, then everything (K1).
    await ad.locator('#zoom-fit').click()
    await still()
    await ad.locator('#zoom-fit').click()
    await still()
    await ad.mouse.dblclick(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2)
    await still()
    check('E25 going into a product names it in the address as the place, nothing selected (round ten K6)', (await search()).includes('in=p:harbor') && !(await search()).includes('at='), await search())
    await ad.locator('#btn-search').click(); await ad.locator('#search input').fill('export'); await ad.keyboard.press('Enter')
    await still()
    check('E25 a search result names the card in the address', (await search()).includes('at=i:export-menu'), await search())
    await ad.mouse.move(box.x + 300, box.y + 300)
    await ad.mouse.wheel(0, 120)
    await ad.locator('#canvas').focus(); await ad.keyboard.press('Escape')
    await still()
    check('E25 a deselect by hand updates the address in place: no card, still in the product', !(await search()).includes('at=') && (await search()).includes('in='), await search())
    await ad.goBack()
    await still()
    check('E25 the browser Back button goes to the place before the search', (await ad.evaluate(() => window.__zb.here().at(-1))) === 'p:harbor' && (await ad.evaluate(() => window.__zb.selected())) === null, await search())
    const link = `${BASE}/?in=p:harbor&at=i:export-menu`
    const ln = await ad.context().newPage()
    await ln.goto(link)
    await ln.waitForFunction(() => window.__zb?.ready())
    await ln.waitForTimeout(500)
    check('E25 the address opens at its card', (await ln.evaluate(() => window.__zb.selected())) === 'i:export-menu', link)
    await ad.context().close()
  }

  // ---- A3: two fingers pinch about their midpoint and select nothing; a double tap dives
  {
    const tp = await (await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, deviceScaleFactor: 2 })).newPage()
    tp.on('pageerror', e => errors.push(e.message))
    await tp.goto(BASE)
    await tp.waitForFunction(() => window.__zb?.ready())
    const still = async () => { await tp.waitForFunction(() => window.__zb.settled()); await tp.waitForTimeout(300) }
    await still()
    const cdp = await tp.context().newCDPSession(tp)
    const box = await tp.locator('#canvas').boundingBox()
    const r0 = await tp.evaluate(() => window.__zb.cardRect('p:harbor'))
    const cx = box.x + r0[0] + r0[2] / 2, cy = box.y + r0[1] + r0[3] / 2
    const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - half, y: cy, id: 1 }, { x: cx + half, y: cy, id: 2 }] })
    await touch('touchStart', 10)
    for (let h = 15; h <= 40; h += 5) { await touch('touchMove', h); await tp.waitForTimeout(16) }
    // Measured with the fingers still down: lifted, the view eases on to the nearest landing (round nine K1).
    await tp.waitForTimeout(100)
    const r1 = await tp.evaluate(() => window.__zb.cardRect('p:harbor'))
    await touch('touchEnd', 40)
    await tp.waitForTimeout(200)
    const k = r1[2] / r0[2], mid = [box.x + r1[0] + r1[2] / 2, box.y + r1[1] + r1[3] / 2]
    check('A3 a pinch zooms by the fingers\' spread', Math.abs(k - 4) < 0.15, `x${k.toFixed(2)}`)
    check('A3 the point under the fingers stays under them', Math.hypot(mid[0] - cx, mid[1] - cy) < 3, `${mid.map(Math.round)} vs ${Math.round(cx)},${Math.round(cy)}`)
    check('A3 lifting the fingers selects nothing', (await tp.evaluate(() => window.__zb.selected())) === null)
    await tp.screenshot({ path: `${SHOTS}/a3-pinched.png` })
    // Back to everything (Fit would show the whole product first: round four K7).
    await tp.locator('#crumbs .crumb').first().click()
    await still()
    const r2 = await tp.evaluate(() => window.__zb.cardRect('p:ledgerly'))
    const lx = box.x + r2[0] + r2[2] / 2, ly = box.y + r2[1] + r2[3] / 2
    await tp.touchscreen.tap(lx, ly)
    await tp.waitForTimeout(120)
    await tp.touchscreen.tap(lx, ly)
    await still()
    // Gone into, the product is the place with nothing selected, as its link opens it (round ten K6).
    const tapped = await tp.evaluate(() => ({ here: window.__zb.here(), sel: window.__zb.selected() }))
    check('A3 a double tap dives into the card', tapped.here.at(-1) === 'p:ledgerly' && tapped.sel === null, JSON.stringify(tapped))
    await tp.screenshot({ path: `${SHOTS}/a3-double-tap.png` })
    await tp.context().close()
  }

  // ---- A4: the map follows a device-pixel-ratio change (browser zoom, another screen) and stays sharp
  {
    const dp = await (await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 })).newPage()
    dp.on('pageerror', e => errors.push(e.message))
    await dp.goto(BASE)
    await dp.waitForFunction(() => window.__zb?.ready())
    await dp.waitForTimeout(300)
    const backing = () => dp.evaluate(() => { const c = document.querySelector('#canvas'); return { k: c.width / c.clientWidth, kh: c.height / c.clientHeight, dpr: devicePixelRatio } })
    const b1 = await backing()
    const cdp = await dp.context().newCDPSession(dp)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 2, mobile: false })
    await dp.waitForTimeout(500)
    const b2 = await backing()
    check('A4 the backing store follows the new pixel ratio', b1.k === 1 && b2.dpr === 2 && b2.k === 2 && b2.kh === 2, JSON.stringify([b1, b2]))
    await dp.screenshot({ path: `${SHOTS}/a4-dpr2.png` })
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1.5, mobile: false })
    await dp.waitForTimeout(500)
    const b3 = await backing()
    check('A4 and follows it again on the next change', Math.abs(b3.k - 1.5) < 0.01, JSON.stringify(b3))
    await dp.context().close()
  }

  // ---- E22: the Portfolio crumb flies home like Fit, a step up: Back is spent there and Forward comes down again
  // (round nineteen N3: Back only climbs).
  await searchTo('merge edits')
  const deep = await page.evaluate(() => window.__zb.view())
  await page.locator('#crumbs .crumb').first().click()
  await settle()
  check('E22 the Portfolio crumb shows everything with nothing selected, Back spent', (await here()).length === 1 && (await sel()) === null && (await page.locator('#btn-back').isDisabled()), (await here()).join())
  await page.locator('#btn-forward').click()
  await settle()
  check('E22 Forward returns to where the crumb was pressed', (await sel()) === deep.selected, String(await sel()))

  // ==== canvas: horizons per item, product columns, the item's open face (council C10-D18) ====
  {
    const inside = (a, b) => !!a && !!b && a[0] >= b[0] - 1 && a[1] >= b[1] - 1 && a[0] + a[2] <= b[0] + b[2] + 1 && a[1] + a[3] <= b[1] + b[3] + 1
    const rect = id => page.evaluate(i => window.__zb.cardRect(i), id)
    /** Pixels of the map canvas (not the DOM panels) within a few steps of a colour, read from a screenshot. */
    const pixels = async rgb => {
      const png = (await page.locator('#canvas').screenshot()).toString('base64')
      return page.evaluate(async ([src, [r, g, b]]) => {
        const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
        const x = c.getContext('2d'); x.drawImage(img, 0, 0)
        const d = x.getImageData(0, 0, c.width, c.height).data
        let n = 0
        for (let k = 0; k < d.length; k += 4) if (Math.abs(d[k] - r) < 12 && Math.abs(d[k + 1] - g) < 12 && Math.abs(d[k + 2] - b) < 12) n++
        return n
      }, [png, rgb])
    }
    const open = async q => { await page.goto(`${BASE}/?${q}`); await page.waitForFunction(() => window.__zb?.ready()); await settle() }

    await open('in=p:ledgerly')
    check('product level: each horizon column is open at the product\'s fit', (await page.evaluate(() => ['week', 'month'].map(h => window.__zb.open(`h:ledgerly:${h}`)))).every(v => v > 0.6))
    // Round three (C1): the columns sit side by side, tops aligned, each as tall as its own cards.
    check('product level: horizons are columns side by side with their tops aligned', await page.evaluate(() => { const r = ['week', 'month', 'later'].map(h => window.__zb.cardRect(`h:ledgerly:${h}`)); return r.every((c, k) => Math.abs(c[1] - r[0][1]) < 0.5 && (k === 0 || c[0] > r[k - 1][0] + r[k - 1][2])) }))
    await shot('11-product-columns')

    await open('in=h:harbor:month')
    const copy = await rect('i:e-sync@month')
    check('an epic with an item in another horizon is drawn there too', inside(copy, await rect('h:harbor:month')), JSON.stringify(copy))
    check('the month item sits in the epic\'s month card', inside(await rect('i:sync-merge'), copy))
    check('the epic\'s home card stays in its own horizon', inside(await rect('i:e-sync'), await rect('h:harbor:week')))
    await shot('12-epic-copy')

    const VIOLET = [196, 181, 253]
    // Going into the item lands with its face open (round two R1); the wheel then gives the quotes more room.
    await open('in=i:sync-queue')
    const before = await pixels(VIOLET)
    const c = await centre('i:sync-queue')
    await page.mouse.move(c.x, c.y)
    for (let k = 0; k < 8; k++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(120) }
    await settle()
    const after = await pixels(VIOLET)
    // Round two (R1): the default dive already lands on the open face, and zooming further gives the quotes room.
    check('an item opens into violet quote cards at its default dive, and keeps them zooming further', before > 2000 && after >= before * 0.8, `${before} -> ${after} violet pixels`)
    await shot('13-item-open')
  }
  // ==== end canvas block ====

  // ==== round two canvas: the item's open face, here, tiny text, half-open names, epic links, the product view (council R1, R2, R5, R7, R11, R12) ====
  {
    const at = async (viewport, q, extra = {}) => {
      const p = await (await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra })).newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/?${q}`)
      await p.waitForFunction(() => window.__zb?.ready())
      await p.evaluate(() => { const w = document.getElementById('welcome'); if (w) w.hidden = true })
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(250); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const settled = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(250); await p.waitForFunction(() => window.__zb.settled()) }

    // R2: with the whole product in view at 1920 the product is here, not a column, and Escape reaches the portfolio.
    const wide = await at({ width: 1920, height: 1080 }, 'in=p:harbor')
    check('R2 1920: the whole product in view is here, not one of its columns', (await wide.evaluate(() => window.__zb.here())).at(-1) === 'p:harbor', (await wide.evaluate(() => window.__zb.here())).join())
    await wide.locator('#canvas').focus()
    await wide.keyboard.press('Escape')
    await settled(wide)
    check('R2 1920: Escape from the product reaches the portfolio', (await wide.evaluate(() => window.__zb.here())).join() === '', (await wide.evaluate(() => window.__zb.here())).join())
    await wide.context().close()

    // R5: at rest no card text is drawn below a legible size or at part strength, on a phone's cold portfolio or
    // anywhere on the way into an item.
    const faint = p => p.evaluate(() => window.__zbText().filter(t => t.px < t.floor || (t.alpha > 0.01 && t.alpha < 0.999)).map(t => `${t.text.slice(0, 20)} ${t.px.toFixed(1)}px a${t.alpha.toFixed(2)}`))
    const phone = await at({ width: 320, height: 568 }, '', { hasTouch: true, isMobile: true })
    check('R5 phone 320 at rest: no card text under its floor (9, 10 or 10.5 px) or faded', (await faint(phone)).length === 0 && (await phone.evaluate(() => window.__zbText().length)) > 0, (await faint(phone)).slice(0, 3).join(' | '))
    await phone.context().close()
    const desk = await at({ width: 1440, height: 900 }, 'in=p:harbor')
    const c = await desk.evaluate(() => window.__zb.cardRect('i:sync-queue'))
    const box = await desk.locator('#canvas').boundingBox()
    await desk.mouse.move(box.x + c[0] + c[2] / 2, box.y + c[1] + c[3] / 2)
    const seen = [], nameless = [], sizes = []
    for (let k = 0; k < 26; k++) {
      await desk.mouse.wheel(0, -100)
      await settled(desk)
      seen.push(...await faint(desk))
      // R7: every container and item on the way, on screen with room for a legible title, rests with its name drawn.
      nameless.push(...await desk.evaluate(() => [['h:harbor:week', 'This week'], ['i:e-sync', 'Sync you'], ['i:sync-queue', 'Persist the']].flatMap(([id, name]) => {
        const r = window.__zb.cardRect(id), W = document.getElementById('canvas').clientWidth, H = document.getElementById('canvas').clientHeight
        if (r[2] < 200 || r[0] < 0 || r[1] < 0 || r[0] > W - 150 || r[1] > H - 60) return []
        return window.__zbText().some(t => t.text.replace(/\n/g, ' ').startsWith(name) && t.alpha > 0.99) ? [] : [`${id} at ${Math.round(r[2])} px wide`]
      })))
      sizes.push(Math.round((await desk.evaluate(() => window.__zb.cardRect('i:sync-queue')))[2]))
    }
    check('R5 1440: zooming into an item in steps, every rest draws its words whole or not at all', seen.length === 0, seen.slice(0, 3).join(' | '))
    check('R7 1440: no horizon, epic or item rests without its name on the way in', nameless.length === 0 && sizes.at(-1) > 500, `${nameless.slice(0, 3).join(' | ')}; item widths ${sizes.join(',')}`)
    await desk.context().close()

    // R11: Retry and Merge wait on Queue; at the product's fit those links lift onto the epic's home card and its month
    // copy, drawn as one dashed "continues" line, never as an arrow of the epic blocking itself.
    const prod = await at({ width: 1440, height: 900 }, 'in=p:harbor')
    // R12: at 1440 with the dock every column, Later's four cards and Done included, is open at the product's fit,
    // its cards' titles read at 11 px or more (round one's were about 9), and Done says how many items it holds.
    const opens = await prod.evaluate(() => ['h:harbor:week', 'h:harbor:month', 'h:harbor:later', 'd:harbor'].map(id => window.__zb.open(id)))
    check('R12 1440: every column of the product is open at its fit, Later and Done included', opens.every(v => v > 0.99), opens.map(v => v.toFixed(2)).join())
    // Each card's title by the size its column draws it; a column of five (the stack's most) draws them at about 8.8 px.
    const titles = await prod.evaluate(() => ['h:harbor:week', 'h:harbor:month', 'h:harbor:later', 'd:harbor'].flatMap(col => {
      const kids = window.__zb.children(col), shown = window.__zbText()
      return kids.map(k => {
        const px = Math.max(0, ...shown.filter(s => s.text.replace(/\n/g, ' ').startsWith(k.title.slice(0, 12))).map(s => s.px))
        return { col, n: kids.length, title: k.title.slice(0, 16), px: Math.round(px * 10) / 10 }
      })
    }))
    check('R12 1440: card titles in the columns read at 11 px or more (8.5 in a column of five), Done\'s finished work too',
      titles.length >= 4 && titles.every(t => t.px >= (t.n <= 4 ? 11 : 8.5)), titles.map(t => `${t.title} ${t.px}`).join(', '))
    check('R12 1440: Done\'s band counts its finished work', await prod.evaluate(() => window.__zbText().some(t => t.text === '1 item finished')))
    // The product here holds a new source and a column of five; its band lines and a blocked card's foot still draw.
    const kept = await prod.evaluate(() => ['1 new source', 'Nobody loses a note offline.', 'blocked by 1'].filter(w => !window.__zbText().some(t => t.text === w && t.px >= t.floor)))
    check('R12 1440: at the product\'s whole fit its alert, goals and "blocked by" are drawn', kept.length === 0, kept.join(' | '))
    const edges = await prod.evaluate(() => window.__zbEdges())
    check('R11: the link from an epic to its own copy is a dashed "continues" line, not a blocker arrow',
      edges.some(e => e.kind === 'continues' && [e.s, e.t].sort().join() === 'i:e-sync,i:e-sync@month') && !edges.some(e => e.kind === 'blocks' && e.s.split('@')[0] === e.t.split('@')[0]), JSON.stringify(edges))
    await prod.context().close()
    // A product card's tally ends short of its new-source alert on the same foot line (Harbor has pasted material by now).
    const cold = await at({ width: 1440, height: 900 }, '')
    const clash = await cold.evaluate(() => {
      const t = window.__zbText(), hit = (a, b) => a.box[0] < b.box[0] + b.box[2] && b.box[0] < a.box[0] + a.box[2] && a.box[1] < b.box[1] + b.box[3] && b.box[1] < a.box[1] + a.box[3]
      return { alerts: t.filter(x => x.role === 'alert').length, clash: t.filter(a => a.role === 'foot' && t.some(b => b.role === 'alert' && hit(a, b))).map(a => a.text) }
    })
    check('portfolio 1440: a product\'s tally and its new-source alert do not run into each other', clash.alerts >= 1 && clash.clash.length === 0, JSON.stringify(clash))
    await cold.context().close()

    // R1: the item's open face shows a quote at the default dive on desktop, and at the zoom ceiling on a phone and at 200%.
    for (const [name, viewport, extra] of [['1440', { width: 1440, height: 900 }, {}], ['phone 390', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }], ['200% (720 x 450)', { width: 720, height: 450 }, {}]]) {
      const p = await at(viewport, 'at=i:sync-queue', extra)
      if (name !== '1440') {
        // Over the item: on a phone it lands at the top of the map, not at its middle.
        const b = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('i:sync-queue'))
        await p.mouse.move(b.x + r[0] + r[2] / 2, b.y + r[1] + r[3] / 2)
        for (let k = 0; k < 8; k++) { await p.mouse.wheel(0, -300); await p.waitForTimeout(120) }
        await settled(p)
      }
      const q = await p.evaluate(() => [window.__zb.quoteRects('i:sync-queue').length, Math.round(window.__zb.cardRect('i:sync-queue')[2])])
      check(`R1 ${name}: the open item shows at least one quote card`, q[0] >= 1, `${q[0]} quotes at ${q[1]} px wide`)
      if (name === '1440') {
        const words = await p.evaluate(() => window.__zbText().map(t => t.text.replace(/\n/g, ' ')))
        // Both quotes fit at the merged dive (840 px); a card too small for both counts the rest on its own line.
        check('R1 1440: every quote is shown, or the rest is counted on its own line, not in a quote\'s place', q[0] === 2 || words.some(w => w === '1 more quote in the details panel' || w === '1 more quote'), `${q[0]} quote cards; ${words.filter(w => w.includes('quote')).join(' | ')}`)
      }
      await p.context().close()
    }

    // An item landed on (no further zoom) lays its face out at the size that fits the most: a phone keeps a whole quote
    // at a reading size, 320 a quote or the line counting them, and 1440 grows its text into the room below.
    const faceText = p => p.evaluate(() => Object.fromEntries(window.__zbText().filter(t => /^(q|qc)\d|^o/.test(t.role) && t.alpha > 0.99).map(t => [t.role, { px: Math.round(t.px * 10) / 10, bottom: t.box[1] + t.box[3] }])))
    const ph = await at({ width: 390, height: 844 }, 'at=i:sync-queue', { hasTouch: true, isMobile: true })
    const f390 = await faceText(ph)
    check('K2 phone 390: the landed item shows a whole quote at 13 px or more and its citation at 12 or more', f390.q0?.px >= 13 && f390.qc0?.px >= 12, JSON.stringify(f390))
    await ph.context().close()
    const ph320 = await at({ width: 320, height: 568 }, 'at=i:sync-queue', { hasTouch: true, isMobile: true })
    const f320 = await faceText(ph320)
    check('K2 phone 320: the landed item shows a quote, or counts its quotes', !!f320.q0 || !!f320.omore, JSON.stringify(f320))
    await ph320.context().close()
    const dk = await at({ width: 1440, height: 900 }, 'at=i:sync-queue')
    const f1440 = await faceText(dk), card = await dk.evaluate(() => window.__zb.cardRect('i:sync-queue'))
    const last = Math.max(...Object.values(f1440).map(t => t.bottom)), room = (card[1] + card[3] - last) / card[3]
    check('1440: the landed item\'s face fills its card, quotes past 18 px and the last line in its lowest fifth', f1440.q0?.px > 18 && f1440.q1 && room < 0.2, `${JSON.stringify(f1440)} room ${room.toFixed(2)}`)
    await dk.context().close()
  }
  // ==== end round two canvas block ====

  check('no console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '))

  // ======== Page layout: phones, short screens, first visit and Help (style.css, src/ui/layout.ts, src/ui/help.ts)
  {
    check('desktop: the dock shows Details and Changes together, no tabs, the minimap is up', await page.evaluate(() =>
      getComputedStyle(document.getElementById('dock-tabs')).display === 'none' && !!document.getElementById('panel-log').offsetHeight && !!document.getElementById('minimap').offsetHeight))
    await page.keyboard.press('?')
    check('? opens Help with the keys and the colour key', await page.evaluate(() => {
      const d = document.getElementById('dlg-help')
      return d.open && d.textContent.includes('Backspace') && d.textContent.includes('Violet')
    }))
    // A single click or tap opens a quote's reader (K4): Help says so, and nowhere asks for a double one on a quote.
    check('Help says a click or a tap on a quote reads it', await page.evaluate(() => {
      const t = document.getElementById('dlg-help').textContent
      return t.includes('Click a quote') && t.includes('Tap a quote') && !/Double-(click|tap) a quote/.test(t)
    }))
    const undoRows = await page.evaluate(() => [...document.querySelectorAll('#dlg-help dt')].filter(e => e.offsetWidth).map(e => `${e.textContent.replace(/\s+/g, ' ').trim()} = ${e.nextElementSibling.textContent}`).filter(r => /\bZ\b/.test(r)))
    check('P4 Help lists Ctrl Z to undo and Ctrl Shift Z to redo your latest change', undoRows.length === 2 && /^Ctrl Z = Undo your latest change/.test(undoRows[0]) && /^Ctrl Shift Z = Redo/.test(undoRows[1]), undoRows.join(' | '))
    await page.screenshot({ path: `${SHOTS}/p4-help-1440.png` })
    await page.keyboard.press('Escape')
    check('Escape closes Help', !(await page.evaluate(() => document.getElementById('dlg-help').open)))

    const sized = async (viewport, touch) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(BASE)
      await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth && [...document.querySelectorAll('#bar button')].filter(b => b.offsetWidth).every(b => b.getBoundingClientRect().right <= innerWidth))
    const box = (p, sel) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }, sel)

    const phone = await sized({ width: 390, height: 844 }, true)
    check('first visit: the welcome line is over the stage', await phone.locator('#welcome').isVisible())
    const covered = await phone.evaluate(() => {
      const w = document.getElementById('welcome').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect()
      return window.__zb.children('').map(c => ({ id: c.id, r: window.__zb.cardRect(c.id) })).filter(({ r }) => r[1] < w.bottom - s.top && r[1] + r[3] > w.top - s.top && r[0] < w.right - s.left && r[0] + r[2] > w.left - s.left).map(c => c.id)
    })
    check('phone 390: the welcome line covers no product card', covered.length === 0, covered.join())
    check('phone 390: nothing runs off screen', await noOverflow(phone))
    const map = await box(phone, '#stage'), sheet = await box(phone, '#dock')
    check('phone 390: the map takes the whole width and the sheet is folded to its grip', map.w === 390 && sheet.h <= 56, `map ${map.w}, sheet ${sheet.h}`)
    check('phone: the grip names the place, and at the portfolio how many products it holds (P6)', (await phone.locator('#grip-name').innerText()) === 'Portfolio · 3 products')
    await phone.locator('#sheet-grip').tap()
    check('a tap ends the welcome', await phone.locator('#welcome').isHidden())
    check('the tapped grip opens the sheet to about half the screen', (await box(phone, '#dock')).h > 844 * 0.4)
    const zoom = await box(phone, '#zoomctl')
    // Round nine P1: Fit lives in the sheet's top row, beside its Map button, never on the map.
    const dockBox = await box(phone, '#dock')
    check('the zoom buttons sit in the open sheet\'s top row, off the map', zoom.y >= dockBox.y && zoom.y + zoom.h <= dockBox.y + 60, JSON.stringify(zoom))
    await phone.locator('#details .inside button', { hasText: 'Harbor Notes' }).tap()
    // A product named outright is the place (round four K7): on a phone it lands read by width (round eight), and the
    // sheet lists its horizons; This week from there lands on that column.
    await phone.waitForFunction(() => window.__zb.selected() === 'p:harbor' && window.__zb.here().at(-1) === 'p:harbor')
    await phone.waitForFunction(() => window.__zb.settled())
    check('K7 phone: a product named in the sheet lands read by width, the grip names it, its Inside lists its horizons', (await phone.locator('#grip-name').innerText()) === 'Harbor Notes' && await byWidthOf(phone, 'p:harbor') && (await phone.locator('#details .inside button', { hasText: 'This week' }).count()) === 1)
    await phone.locator('#details .inside button', { hasText: 'This week' }).tap()
    await phone.waitForFunction(() => window.__zb.selected() === 'h:harbor:week' && window.__zb.here().at(-1) === 'h:harbor:week')
    check('phone: a horizon opens from the sheet and the grip names it', (await phone.locator('#grip-name').innerText()) === 'This week')
    await phone.waitForFunction(() => window.__zb.settled())
    // With the sheet open the map is 325 px tall: the column lands as wide as it reads, its top first, to be read by panning down.
    const colR = await phone.evaluate(() => window.__zb.cardRect('h:harbor:week'))
    check('K1 phone: the column it lands on is across the map, top first, open', colR[0] >= 0 && colR[1] >= 0 && colR[0] + colR[2] <= 390 && (await phone.evaluate(() => window.__zb.open('h:harbor:week'))) >= 0.89, JSON.stringify(colR))
    await phone.locator('#btn-more').tap()
    check('More holds Back, Forward, Add material and New product', (await phone.locator('#more-menu button').evaluateAll(bs => bs.map(b => b.id))).join() === 'btn-back,btn-forward,btn-material,btn-product')
    await phone.locator('#btn-material').tap()
    check('Add material opens from More', await phone.locator('#dlg-material').isVisible())
    await phone.keyboard.press('Escape')
    await phone.locator('#tab-log').tap()
    check('the Changes tab shows the log in place of Details', await phone.locator('#panel-log').isVisible() && await phone.locator('#panel-details').isHidden())
    await phone.locator('#tab-details').tap()
    await phone.locator('#btn-search').tap()
    await phone.locator('#search input').fill('persist the unsent')
    await phone.keyboard.press('Enter')
    await phone.waitForFunction(() => window.__zb.selected() === 'i:sync-queue')
    await phone.waitForFunction(() => window.__zb.settled())
    // Its quotes need more room than a 390 px map gives the face (render.ts openFace); zooming on to the ceiling shows them (R1, C6).
    check('K2 phone: the item lands whole on the 390 px map, its open face named', await wholeInClear(phone, 'i:sync-queue') && await phone.evaluate(() => window.__zbText().some(t => t.alpha > 0.5 && t.text.replace(/\n/g, ' ').startsWith('Persist the unsent edit queue'))), JSON.stringify(await phone.evaluate(() => window.__zb.cardRect('i:sync-queue'))))
    await phone.locator('#details .quote').first().tap()
    await phone.waitForSelector('#reader:not([hidden]) li.cited')
    const reader = await box(phone, '#reader'), close = await box(phone, '[data-act="close-reader"]')
    check('phone: the reader fills the screen and its Close is on screen and 44 px tall', reader.w === 390 && reader.h === 844 && close.y >= 0 && close.h >= 44, JSON.stringify(close))
    await phone.locator('[data-act="close-reader"]').tap()
    await phone.reload()
    await phone.waitForFunction(() => window.__zb?.ready())
    check('the welcome does not come back', await phone.locator('#welcome').isHidden())
    await phone.context().close()

    const small = await sized({ width: 320, height: 568 }, true)
    check('phone 320: nothing runs off screen', await noOverflow(small))
    const targets = await small.evaluate(() => ['#btn-search', '#btn-help', '#btn-more', '#sheet-grip', '#zoom-fit'].map(s => document.querySelector(s).getBoundingClientRect().height))
    check('phone 320: bar, grip and zoom targets are at least 44 px', targets.every(h => h >= 44), targets.join())
    await small.context().close()

    const short = await sized({ width: 720, height: 450 }, false)
    await short.keyboard.press('/')
    await short.locator('#search input').fill('persist the unsent')
    await short.keyboard.press('Enter')
    await short.waitForFunction(() => window.__zb.selected() === 'i:sync-queue')
    await short.waitForFunction(() => window.__zb.settled())
    check('K2 200% zoom: the item lands whole, its open face clear of the stage\'s edge and the Fit button', await wholeInClear(short, 'i:sync-queue') && (await short.evaluate(() => window.__zb.quoteRects('i:sync-queue'))).length >= 1, JSON.stringify(await short.evaluate(() => window.__zb.cardRect('i:sync-queue'))))
    check('K6 200% zoom: only Fit stays on the map', await short.evaluate(() => ['zoom-in', 'zoom-out', 'zoom-fit'].map(i => document.getElementById(i).offsetWidth > 0).join()) === 'false,false,true')
    const crumbs =await short.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].filter(b => b.offsetWidth).map(b => [b.textContent, b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= innerWidth]))
    check('200% zoom: the last two crumbs are whole, the rest fold', crumbs.length === 2 && crumbs.every(c => c[1]), JSON.stringify(crumbs))
    check('200% zoom: no minimap; Details gets the dock, Changes behind its tab', await short.evaluate(() =>
      !document.getElementById('minimap').offsetHeight && !document.getElementById('panel-log').offsetHeight && document.getElementById('panel-details').offsetHeight > 250))
    check('200% zoom: nothing runs off screen', await noOverflow(short))
    // A link's chip at the map's edge keeps out from under the Fit button and off the open item's words
    // (test/zoom/chips.test.ts slides one along the bottom edge out from under Fit).
    const chipClash = () => short.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), f = document.getElementById('zoomctl').getBoundingClientRect()
      const fit = [f.left - s.left, f.top - s.top, f.width, f.height], t = window.__zbText(), hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
      const chips = t.filter(c => c.role === 'chip'), words = t.filter(w => /^(o|q)/.test(w.role)).map(w => w.box)
      return { chips: chips.length, clash: chips.filter(c => hit(c.box, fit) || words.some(w => hit(c.box, w))).map(c => c.text) }
    })
    const atItem = await chipClash()
    check('K6 200% zoom: link chips stay clear of the Fit button and the open item\'s words', atItem.chips >= 1 && atItem.clash.length === 0, JSON.stringify(atItem))
    // K1: Harbor's columns cannot be read whole on a 420 px map, yet a link naming it lands on it, as a search pick does
    // (round seven K3), read by width (round eight): the place, named in Details.
    await short.goto(`${BASE}/?in=p:harbor`)
    await short.waitForFunction(() => window.__zb?.ready() && window.__zb.settled())
    check('K1 200% zoom: a link to a product too large to read whole lands on it read by width, the place named in Details', (await short.evaluate(() => window.__zb.here().at(-1))) === 'p:harbor' && await byWidthOf(short, 'p:harbor') && (await short.locator('#details .title').innerText()) === 'Harbor Notes', JSON.stringify(await short.evaluate(() => [window.__zb.here(), window.__zb.cardRect('p:harbor')])))
    // K7: an explicit go-to (an Inside button on the portfolio) keeps its destination as the place: the last crumb and Details name the same card.
    await short.goto(BASE)
    await short.waitForFunction(() => window.__zb?.ready() && window.__zb.settled())
    await short.locator('#details .inside button', { hasText: 'Harbor Notes' }).click()
    await short.waitForFunction(() => window.__zb.settled()); await short.waitForTimeout(300)
    const k7 = await short.evaluate(() => ({ crumb: [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.textContent, details: document.querySelector('#details .title')?.textContent, here: window.__zb.here().at(-1), sel: window.__zb.selected() }))
    check('K7 200% zoom: going to a product from Inside, the last crumb and Details name the same card', k7.crumb === k7.details && k7.here === k7.sel, JSON.stringify(k7))
    await short.context().close()
  }

  // ======== Round two page: Help at 320, touch zoom controls, deep-link welcome, focused title, Rename column
  {
    const mk = async (viewport, touch, path = '/') => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}${path}`)
      await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const small = await mk({ width: 320, height: 568 }, true)
    await small.evaluate(() => document.getElementById('dlg-help').showModal())
    const help = await small.evaluate(() => {
      const d = document.getElementById('dlg-help'), vis = e => e.offsetWidth > 0
      return { clipped: d.scrollWidth > d.clientWidth, wide: [...d.querySelectorAll('dt, dd')].filter(vis).some(e => e.getBoundingClientRect().right > d.getBoundingClientRect().right),
        touch: [...d.querySelectorAll('dt.t')].every(vis), keys: [...d.querySelectorAll('dt.k')].some(vis), cols: getComputedStyle(d.querySelector('.keys')).gridTemplateColumns.split(' ').length }
    })
    check('Help at 320: one column, nothing clipped', !help.clipped && !help.wide && help.cols === 1, JSON.stringify(help))
    check('Help on a touch screen leads with touch gestures and drops the keyboard rows', help.touch && !help.keys)
    await small.screenshot({ path: `${SHOTS}/r2-help-320.png` })
    await small.evaluate(() => document.getElementById('dlg-help').close())
    const zc = await small.evaluate(() => ['zoom-in', 'zoom-out', 'zoom-fit'].map(i => { const e = document.getElementById(i); return [e.offsetWidth > 0, e.getBoundingClientRect().height] }))
    check('touch below 700: + and − are hidden, Fit stays and is 44 px tall', !zc[0][0] && !zc[1][0] && zc[2][0] && zc[2][1] >= 44, JSON.stringify(zc))
    await small.goto(`${BASE}/?at=i:sync-queue`)
    await small.waitForFunction(() => window.__zb?.ready() && window.__zb.selected() === 'i:sync-queue')
    await small.locator('#sheet-grip').tap()
    const sel = await small.evaluate(() => { const s = document.querySelector('#details select'); return s ? s.getBoundingClientRect().height : -1 })
    check('the horizon select in the sheet is 44 px tall', sel >= 44, String(sel))
    const col = await small.evaluate(() => {
      const t = document.querySelector('#details .title'), r = document.querySelector('#details [data-act="edit-title"]')
      const tr = document.createRange(); tr.selectNodeContents(t); const rr = document.createRange(); rr.selectNodeContents(r)
      return [tr.getBoundingClientRect().left, rr.getBoundingClientRect().left, r.getBoundingClientRect().height]
    })
    check('Rename starts on the text column of the title and is 44 px tall', Math.abs(col[0] - col[1]) <= 1 && col[2] >= 44, col.join())
    const renameAt = await small.locator('#details [data-act="edit-title"]').boundingBox()
    const titleWas = await small.locator('#details .title').innerText()
    await small.locator('#details [data-act="edit-title"]').tap()
    await small.locator('#details .title-input').fill('A draft a second tap keeps')
    const sc = await small.evaluate(() => ['save-title', 'cancel-title'].map(a => { const r = document.querySelector(`#details [data-act="${a}"]`)?.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : null }))
    check('P5 320: while editing, Save and Cancel stand in for Rename, each a 44 px target', sc.every(r => r && r[0] >= 44 && r[1] >= 44) && (await small.locator('#details [data-act="edit-title"]').count()) === 0, JSON.stringify(sc))
    await small.locator('#details [data-act="cancel-title"]').tap()
    check('P5 320: Cancel brings Rename back with the title unchanged', (await small.locator('#details [data-act="edit-title"]').count()) === 1 && (await small.locator('#details .title').innerText()) === titleWas, await small.locator('#details .title').innerText())
    await small.locator('#details [data-act="edit-title"]').tap()
    await small.locator('#details .title-input').fill('A draft a second tap keeps')
    // The old bug: a second tap on the spot Rename held threw the draft away. Now Save sits there and keeps it.
    await small.touchscreen.tap(renameAt.x + renameAt.width / 2, renameAt.y + renameAt.height / 2)
    await small.waitForFunction(() => document.querySelector('#details .title')?.textContent === 'A draft a second tap keeps', null, { timeout: 5000 }).catch(() => {})
    check('P5 320: a second tap where Rename was saves the draft, never drops it', (await small.locator('#details .title').innerText()) === 'A draft a second tap keeps', await small.locator('#details .title').innerText())
    await small.locator('#details [data-act="edit-title"]').tap()
    await small.locator('#details .title-input').fill(titleWas)
    await small.locator('#details [data-act="save-title"]').tap()
    await small.waitForFunction(t => document.querySelector('#details .title')?.textContent === t, titleWas)
    await small.keyboard.press('Shift')
    await small.evaluate(() => document.querySelector('#details .title').focus())
    const fo = await small.evaluate(() => { const s = getComputedStyle(document.querySelector('#details .title')); return { outline: s.outlineStyle, shadow: s.boxShadow } })
    check('the Details title focused while moving by keys shows a 2 px left bar, no outline box', fo.outline === 'none' && /inset/.test(fo.shadow), JSON.stringify(fo))
    check('a deep link (?at=) opens with no welcome line', await small.locator('#welcome').isHidden())
    await small.screenshot({ path: `${SHOTS}/r2-deep-320.png` })
    await small.context().close()

    const ph = await mk({ width: 390, height: 844 }, true, '/?in=p:ledgerly')
    check('a deep link (?in=) opens with no welcome line at 390', await ph.locator('#welcome').isHidden())
    await ph.screenshot({ path: `${SHOTS}/r2-deep-390.png` })
    await ph.context().close()
    const plain = await mk({ width: 390, height: 844 }, true)
    check('a plain first visit still shows the welcome', await plain.locator('#welcome').isVisible())
    await plain.context().close()

    const short = await mk({ width: 720, height: 450 }, false)
    await short.keyboard.press('?')
    check('720x450: Help shows keyboard rows, not touch rows', await short.evaluate(() => { const d = document.getElementById('dlg-help'); return d.scrollWidth <= d.clientWidth && [...d.querySelectorAll('dt.k')].every(e => e.offsetWidth) && ![...d.querySelectorAll('dt.t')].some(e => e.offsetWidth) }))
    await short.screenshot({ path: `${SHOTS}/r2-help-720.png` })
    await short.context().close()

    const big = await mk({ width: 1440, height: 900 }, false)
    check('1440: + − Fit all show', await big.evaluate(() => ['zoom-in', 'zoom-out', 'zoom-fit'].every(i => document.getElementById(i).offsetWidth > 0)))
    await big.keyboard.press('?')
    await big.screenshot({ path: `${SHOTS}/r2-help-1440.png` })
    await big.context().close()
  }
  // ======== end round two page

  // ======== Round three page (council P1-P9): focus rings, the dock's split, crumbs, legend, search, reader, dialog, live dot, Forward
  {
    const mk = async (viewport, touch, path = '/') => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}${path}`)
      await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled())
      await p.waitForTimeout(300)
      return p
    }
    const p = await mk({ width: 1440, height: 900 }, false, '/?at=i:sync-queue')

    // P2: Details takes its content up to two thirds of the dock, Changes keeps 240 px or more, a cut panel fades at its foot
    const split = await p.evaluate(() => {
      const d = document.getElementById('dock').getBoundingClientRect().height, a = document.getElementById('panel-details'), b = document.getElementById('panel-log')
      return { d, a: a.getBoundingClientRect().height, b: b.getBoundingClientRect().height, more: a.classList.contains('more-below'), cut: a.scrollHeight > a.clientHeight }
    })
    check('P2 1440: an item\'s Details is at most two thirds of the dock and taller than half', split.a <= split.d * 0.66 && split.a > split.d * 0.5, JSON.stringify(split))
    check('P2 1440: Changes keeps at least 240 px', split.b >= 240, JSON.stringify(split))
    check('P2 a Details cut at its fold is marked to fade there', split.cut && split.more, JSON.stringify(split))
    await p.locator('#panel-details').evaluate(e => { e.scrollTop = e.scrollHeight })
    await p.waitForTimeout(100)
    check('P2 scrolled to its end, Details no longer fades', !(await p.locator('#panel-details').evaluate(e => e.classList.contains('more-below'))))
    await p.locator('#panel-log').evaluate(e => { e.scrollTop = 300 })
    await p.waitForTimeout(100)
    const head = await p.evaluate(() => [document.getElementById('log-title').getBoundingClientRect().top, document.getElementById('panel-log').getBoundingClientRect().top])
    check('P2 the Changes heading stays at the top of its panel as the log scrolls', Math.abs(head[0] - head[1]) <= 2, head.join())
    await p.screenshot({ path: `${SHOTS}/r3-item-1440.png` })

    // P8: the live dot's name is what its title says (Live, Offline), not a fixed label
    const dot = await p.evaluate(() => document.getElementById('live').title)
    check('P8 the live dot is named by its state', !!dot && (await p.getByRole('img', { name: dot, exact: true }).count()) === 1, dot)

    // P9: a disabled Forward reads as disabled by its look and its text still reads 3:1 or more
    const fwd = await p.evaluate(() => {
      const b = document.getElementById('btn-forward'), s = getComputedStyle(b)
      const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number)
      const lum = ([r, g, bl]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl) }
      const x = lum(rgb(s.color)), y = lum(rgb(getComputedStyle(document.getElementById('bar')).backgroundColor))
      return { disabled: b.disabled, opacity: s.opacity, border: s.borderTopStyle, ratio: (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    })
    check('P9 disabled Forward: full opacity, dashed edge, text 3:1 or more', fwd.disabled && fwd.opacity === '1' && fwd.border === 'dashed' && fwd.ratio >= 3, JSON.stringify(fwd))

    // P6: the reader is a modal: aria-modal, Close a button like Help's, a click outside closes it
    await p.locator('#panel-details').evaluate(e => { e.scrollTop = e.scrollHeight })
    await p.locator('#details .quote').first().click()
    await p.waitForSelector('#reader:not([hidden]) li.cited')
    const rd = await p.evaluate(() => { const r = document.getElementById('reader'); return `${r.getAttribute('aria-modal')} ${r.querySelector('[data-act="close-reader"]').className}` })
    check('P6 the reader is modal and its Close is a quiet button', rd === 'true quiet', rd)
    await p.screenshot({ path: `${SHOTS}/r3-reader-1440.png` })
    // A click on the bar's Search behind the reader only closes the reader: the bar and the map do not act under it.
    const before = await p.evaluate(() => window.__zb.selected())
    const sb = await p.locator('#btn-search').boundingBox()
    await p.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2)
    const after = await p.evaluate(() => ({ sel: window.__zb.selected(), quote: document.activeElement?.classList.contains('quote') ?? false }))
    check('P6 a click outside the reader closes it, and nothing behind it acts', await p.locator('#reader').isHidden() && await p.locator('#search').isHidden() && after.sel === before, JSON.stringify({ before, ...after }))
    check('P6 closing it by a click outside gives focus back to the quote', after.quote, JSON.stringify(after))

    // P10: a row a live change lights keeps its muted words readable on the amber glow
    const sq = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue')
    await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r3-page', reason: 'P10: a live change', ops: [{ op: 'item.update', id: 'sync-queue', before: { summary: sq.summary }, after: { summary: `${sq.summary} ` } }] }) })
    // Read in the same turn the lit row is found: a live change rebuilds the log twice, and on a loaded run the second
    // rebuild could land between finding the row and reading it.
    const lit = await (await p.waitForFunction(() => { const e = [...document.querySelectorAll('#log li.change.fresh .diff, #log li.change.fresh .muted')]; return e.length ? e.map(x => getComputedStyle(x).color) : null })).jsonValue()
    check('P10 a freshly lit row\'s diff and meta are body text, not muted', lit.length > 0 && lit.every(c => c === 'rgb(203, 213, 225)'), lit.join())

    // P5: search counts what it found, lists whole rows, ends a long path in an ellipsis, and has a Close
    await p.keyboard.press('/')
    await p.locator('#search input').fill('e')
    const res = await p.evaluate(() => {
      const l = document.querySelector('#search .results'), rows = [...l.querySelectorAll('li')], w = rows.map(r => r.querySelector('.r-where'))
      return { n: rows.length, count: document.querySelector('#search .r-count').textContent, whole: l.clientHeight === rows[0].offsetHeight * 10 + 8,
        clip: w.every(e => getComputedStyle(e).textOverflow === 'ellipsis' && getComputedStyle(e).overflow === 'hidden'), cut: w.some(e => e.scrollWidth > e.clientWidth) }
    })
    check('P5 search says how many matched and how many it lists', /^30 of \d+ matches shown/.test(res.count) && res.n === 30, res.count)
    check('P5 the list holds ten whole rows', res.whole, JSON.stringify(res))
    check('P5 a long path ends in an ellipsis', res.clip && res.cut, JSON.stringify(res))
    await p.screenshot({ path: `${SHOTS}/r3-search-1440.png` })
    await p.locator('#search input').fill('harbor this week')
    const top = await p.locator('#search li[role=option]').first().getAttribute('aria-label')
    check('P5 query words match where a card sits and its name together', top === 'This week, Horizon, Harbor Notes', String(top))
    await p.locator('#search [data-act="close-search"]').click()
    check('P5 Close closes the search', await p.locator('#search').isHidden())

    // P4: Help's legend names the quarter's pink flag and the dashed "continues" line, with the map's icons
    await p.keyboard.press('?')
    const legend = await p.evaluate(() => { const l = document.querySelector('#dlg-help .legend'); return { text: l.textContent, icons: [...l.querySelectorAll('svg.gl')].map(s => s.getBoundingClientRect().width) } })
    check('P4 the legend names the quarter and the dashed line', legend.text.includes('Pink, a flag') && legend.text.includes('A dashed line'), legend.text.slice(0, 80))
    check('P4 the legend shows the map\'s icons', legend.icons.length >= 9 && legend.icons.every(w => w === 16), legend.icons.join())
    await p.screenshot({ path: `${SHOTS}/r3-help-1440.png` })
    await p.keyboard.press('Escape')

    // P1: the map's ring is drawn inside the stage that clips it; a dialog field keeps the white ring
    await p.locator('#canvas').focus()
    await p.keyboard.press('ArrowRight')
    const ring = await p.evaluate(() => { const s = getComputedStyle(document.querySelector('#canvas')); return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineOffset}` })
    check('P1 the focused map shows its ring inside the stage', ring === 'solid 2px -3px', ring)

    // P7 and P1: Add material's file button is the page's dark, and its fields keep the white focus ring
    await p.goto(`${BASE}/?at=p:harbor`)
    await p.waitForFunction(() => window.__zb?.ready())
    await p.locator('#details [data-act="add-material"]').click()
    await p.waitForSelector('#dlg-material[open]')
    const dlg = await p.evaluate(() => {
      const t = document.querySelector('#dlg-material input[name=title]'), s = getComputedStyle(t)
      const fb = getComputedStyle(document.querySelector('#dlg-material input[type=file]'), '::file-selector-button').backgroundColor
      return { focused: document.activeElement === t, ring: `${s.outlineStyle} ${s.outlineWidth}`, fb }
    })
    // The button's fill as it shows: its colour at its alpha over the dialog's near-black field.
    const [fr, fg, fbl, fa = 1] = dlg.fb.match(/[\d.]+/g).map(Number)
    const light = ((fr + fg + fbl) / 3) * fa + 10 * (1 - fa)
    check('P1 a focused dialog field shows the white ring', dlg.focused && dlg.ring === 'solid 2px', JSON.stringify(dlg))
    check('P7 the file button is dark, not the browser\'s light one', light < 80, dlg.fb)
    await p.screenshot({ path: `${SHOTS}/r3-material-1440.png` })
    await p.context().close()

    // P2: the portfolio's Inside list is full-width rows, a name with no underline over a muted line
    const pf = await mk({ width: 1440, height: 900 }, false, '/')
    const rows = await pf.evaluate(() => [...document.querySelectorAll('#details .inside .row-link')].map(b => {
      const t = b.querySelector('.i-title').getBoundingClientRect(), m = b.querySelector('.i-meta').getBoundingClientRect()
      return { full: Math.abs(b.getBoundingClientRect().width - b.closest('ul').getBoundingClientRect().width) <= 1, under: getComputedStyle(b).textDecorationLine, below: m.top >= t.bottom - 1 }
    }))
    check('P2 Inside rows are full width, no underline, the kind on a second line', rows.length === 3 && rows.every(r => r.full && r.under === 'none' && r.below), JSON.stringify(rows))
    check('P2 an Inside row is named by its card', (await pf.getByRole('button', { name: /^Harbor Notes Product/ }).count()) === 1)
    await pf.context().close()

    // P3: phone crumbs are one line, parents ellipsised; the open sheet names the card once, in Details
    for (const [w, h] of [[390, 844], [320, 568]]) {
      const ph = await mk({ width: w, height: h }, true, '/?at=i:sync-queue')
      const cr = await ph.evaluate(() => {
        const vis = [...document.querySelectorAll('#crumbs .crumb')].filter(b => b.offsetWidth).map(b => b.getBoundingClientRect())
        const nav = document.getElementById('crumbs').getBoundingClientRect()
        return { n: vis.length, oneLine: vis.every(r => Math.abs(r.top - vis[0].top) < 1), tall: nav.height, inside: vis.every(r => r.right <= innerWidth) }
      })
      check(`P3 ${w}: the crumbs are one line and stay on screen`, cr.n === 2 && cr.oneLine && cr.tall <= 48 && cr.inside, JSON.stringify(cr))
      await ph.locator('#sheet-grip').tap()
      await ph.waitForTimeout(200)
      const names = await ph.evaluate(() => [document.getElementById('grip-name').offsetWidth, document.querySelector('#details .title').offsetWidth, document.getElementById('sheet-grip').getBoundingClientRect().height])
      check(`P3 ${w}: the open sheet names the card once, its Map button 44 px tall`, names[0] === 0 && names[1] > 0 && names[2] >= 44, names.join())
      await ph.screenshot({ path: `${SHOTS}/r3-sheet-${w}.png` })
      await ph.locator('#sheet-grip').tap()
      await ph.locator('#btn-search').tap()
      await ph.locator('#search input').fill('e')
      const close = await ph.locator('#search [data-act="close-search"]').boundingBox()
      check(`P5 ${w}: the search's Close is a 44 px touch target`, close.height >= 44, JSON.stringify(close))
      await ph.locator('#search [data-act="close-search"]').tap()
      check(`P5 ${w}: a tap on Close closes the search`, await ph.locator('#search').isHidden())
      await ph.context().close()
    }
  }
  // ======== end round three page

  // ======== Round four page (council P1-P9): Help at 1440x900, short screens, crumbs, Elsewhere, search in the viewport, Add material at 320
  {
    const mk = async (viewport, touch, path = '/', welcomed = true) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch })
      if (welcomed) await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}${path}`)
      await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled())
      await p.waitForTimeout(300)
      return p
    }
    const R4 = (p, name) => p.screenshot({ path: `${SHOTS}/r4-${name}.png` })

    // P7: on a short or narrow screen the search ends inside the viewport, its input and count stay, the list holds whole
    // rows and scrolls; the active row is always in sight, and Enter goes to the row the eye sees.
    for (const [w, hgt, touch] of [[720, 450, false], [320, 568, true], [1440, 900, false]]) {
      const p = await mk({ width: w, height: hgt }, touch)
      await p.locator('#btn-search').click()
      await p.locator('#search input').fill('e')
      const seen = []
      for (let k = 0; k < 14; k++) {
        await p.keyboard.press('ArrowDown')
        seen.push(await p.evaluate(() => {
          const s = document.getElementById('search').getBoundingClientRect(), l = document.querySelector('#search .results'), lr = l.getBoundingClientRect()
          const on = l.querySelector('li.on').getBoundingClientRect(), c = document.querySelector('#search .r-count').getBoundingClientRect(), i = document.querySelector('#search input').getBoundingClientRect()
          const row = l.querySelector('li').offsetHeight
          return { bottom: Math.round(s.bottom), vh: innerHeight, input: i.top >= 0, count: c.bottom <= innerHeight, active: on.top >= lr.top - 0.5 && on.bottom <= lr.bottom + 0.5 && on.bottom <= innerHeight, rest: (l.clientHeight - 8) % row, rows: Math.round((l.clientHeight - 8) / row) }
        }))
      }
      // Phone rows may wrap to more than one height; the whole-row rule is for the one-line rows above 700 px.
      const bad = seen.filter(s => !(s.bottom <= s.vh && s.input && s.count && s.active && (touch || s.rest < 1)))
      check(`P7 ${w}x${hgt}: the search stays in the viewport, input and count pinned, whole rows, the active row always in sight`, bad.length === 0, JSON.stringify(bad[0] ?? seen.at(-1)))
      if (w === 720) check('P7 720x450: the list gives up rows to fit, not the panel its foot', seen[0].rows >= 4 && seen[0].rows < 10, JSON.stringify(seen[0]))
      if (w === 1440) check('P7 1440: a tall screen keeps ten rows', seen[0].rows === 10, JSON.stringify(seen[0]))
      await R4(p, `search-${w}`)
      const chosen = await p.locator('#search li.on .r-title').innerText()
      await p.keyboard.press('Enter')
      await p.waitForFunction(() => window.__zb.settled())
      await p.waitForTimeout(200)
      const title = await p.locator('#details .title').innerText()
      check(`P7 ${w}x${hgt}: Enter goes to the row in sight`, title === chosen, `${chosen} -> ${title}`)
      await p.context().close()
    }

    // P1: Help fits 1440x900 whole, the colour key in two columns; on a short screen it scrolls inside itself.
    for (const [w, hgt] of [[1440, 900], [720, 450]]) {
      const p = await mk({ width: w, height: hgt }, false)
      await p.keyboard.press('?')
      const hp = await p.evaluate(() => {
        const d = document.getElementById('dlg-help'), r = d.getBoundingClientRect(), last = [...d.querySelectorAll('.legend li')].at(-1).getBoundingClientRect()
        return { top: r.top, bottom: r.bottom, vh: innerHeight, scrolls: d.scrollHeight > d.clientHeight + 1, lastIn: last.bottom <= r.bottom, cols: getComputedStyle(d.querySelector('.legend')).columnCount, wide: d.scrollWidth > d.clientWidth }
      })
      if (w === 1440) check('P1 1440x900: Help shows every key and every colour row without scrolling, the key in two columns', hp.top >= 0 && hp.bottom <= hp.vh && !hp.scrolls && hp.lastIn && hp.cols === '2' && !hp.wide, JSON.stringify(hp))
      else {
        await p.locator('#dlg-help').evaluate(d => { d.scrollTop = d.scrollHeight })
        const end = await p.evaluate(() => { const d = document.getElementById('dlg-help'); return [...d.querySelectorAll('.legend li')].at(-1).getBoundingClientRect().bottom <= d.getBoundingClientRect().bottom })
        check('P1 720x450: Help stays inside the viewport and scrolls to its last row', hp.top >= 0 && hp.bottom <= hp.vh && hp.scrolls && end && !hp.wide, JSON.stringify(hp))
      }
      await R4(p, `help-${w}`)
      await p.context().close()
    }

    // P2: at 200% zoom the dock is 256 px; the map is under 600 px tall, so the first-visit line is not shown over it
    {
      const p = await mk({ width: 720, height: 450 }, false, '/', false)
      const s = await p.evaluate(() => {
        const w = document.getElementById('welcome'), wr = w.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect()
        const covered = window.__zb.children('').map(c => ({ id: c.id, r: window.__zb.cardRect(c.id) })).filter(({ r }) => r[1] < wr.bottom - st.top && r[1] + r[3] > wr.top - st.top && r[0] < wr.right - st.left && r[0] + r[2] > wr.left - st.left).map(c => c.id)
        return { dock: document.getElementById('dock').getBoundingClientRect().width, shown: w.getClientRects().length > 0, covered }
      })
      check('P2 720x450: the dock is 256 px wide', s.dock === 256, JSON.stringify(s))
      check('P2 720x450: the first-visit line is not shown over the 374 px map', !s.shown && s.covered.length === 0, JSON.stringify(s))
      await R4(p, 'welcome-720')
      await p.context().close()
    }

    // P3 and P4: the place you are in takes the bar's free room; the crumb separator and the live dot read
    {
      const p = await mk({ width: 1440, height: 900 }, false, '/?at=i:sync-queue')
      const cr = await p.evaluate(() => {
        const last = [...document.querySelectorAll('#crumbs .crumb')].at(-1), sep = document.querySelector('#crumbs .sep')
        const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number)
        const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
        const x = lum(rgb(getComputedStyle(sep).color)), y = lum(rgb(getComputedStyle(document.getElementById('bar')).backgroundColor))
        const dot = document.getElementById('live')
        return { text: last.textContent, whole: last.scrollWidth <= last.clientWidth, ratio: (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05), dot: [dot.title, dot.getAttribute('aria-label')] }
      })
      check('P3 1440: the last crumb shows a long name whole', cr.text === 'Persist the unsent edit queue to disk' && cr.whole, JSON.stringify(cr))
      check('P4 the crumb separator reads 4.5:1 or more on the bar', cr.ratio >= 4.5, cr.ratio.toFixed(2))
      check('P4 the live dot\'s name is its title', !!cr.dot[0] && cr.dot[0] === cr.dot[1] && cr.dot[0].startsWith('Live'), JSON.stringify(cr.dot))
      await R4(p, 'crumbs-1440')

      // P5: an epic's home lists its items in other horizons and goes to them; its part there links back home
      await p.goto(`${BASE}/?at=i:e-sync`)
      await p.waitForFunction(() => window.__zb?.ready() && window.__zb.selected() === 'i:e-sync')
      const away = p.locator('#details .field', { hasText: 'Elsewhere' })
      const label = await away.locator('.label').innerText().catch(() => '')
      check('P5 an epic\'s home lists its items elsewhere', label === 'Elsewhere · 1' && (await away.locator('.i-title').innerText()) === 'Merge edits from two devices', label)
      await R4(p, 'elsewhere-1440')
      await away.locator('button').click()
      await p.waitForFunction(() => window.__zb.selected() === 'i:sync-merge', null, { timeout: 5000 }).catch(() => {})
      check('P5 an Elsewhere row goes to the item where it sits', (await p.evaluate(() => window.__zb.selected())) === 'i:sync-merge', await p.evaluate(() => window.__zb.selected()))
      await p.goto(`${BASE}/?at=i:e-sync@month`)
      await p.waitForFunction(() => window.__zb?.ready() && window.__zb.selected() === 'i:e-sync@month')
      await p.locator('#details [data-act="epic-home"]').click()
      await p.waitForFunction(() => window.__zb.selected() === 'i:e-sync', null, { timeout: 5000 }).catch(() => {})
      check('P5 Epic home on an epic\'s part is a link that goes home', (await p.evaluate(() => window.__zb.selected())) === 'i:e-sync', await p.evaluate(() => window.__zb.selected()))
      await p.context().close()
    }

    // P8: Add material on a 320 phone does not scroll sideways; clearing a chosen file gives the paste box back
    {
      const p = await mk({ width: 320, height: 568 }, true, '/?at=p:harbor')
      await p.locator('#btn-more').tap()
      await p.locator('#btn-material').tap()
      await p.waitForSelector('#dlg-material[open]')
      const fit = await p.evaluate(() => {
        const d = document.getElementById('dlg-material'), r = d.getBoundingClientRect()
        return { side: d.scrollWidth - d.clientWidth, out: [...d.querySelectorAll('input, select, textarea')].filter(e => e.getBoundingClientRect().right > r.right - 1 || e.getBoundingClientRect().left < r.left + 1).map(e => e.name), page: document.documentElement.scrollWidth - innerWidth }
      })
      check('P8 320: Add material fits the phone, no sideways scroll, every field inside the dialog', fit.side === 0 && fit.out.length === 0 && fit.page <= 0, JSON.stringify(fit))
      await R4(p, 'material-320')
      const fileInput = p.locator('#dlg-material input[type=file]')
      await fileInput.setInputFiles({ name: 'standup.txt', mimeType: 'text/plain', buffer: Buffer.from('Standup\nłódź ✓\n') })
      const chosen = await p.evaluate(() => { const t = document.querySelector('#dlg-material textarea'); return [t.disabled, t.placeholder] })
      await fileInput.setInputFiles([])
      const cleared = await p.evaluate(() => { const t = document.querySelector('#dlg-material textarea'); return [t.disabled, t.placeholder] })
      check('P8 a chosen file stands in for the paste box', chosen[0] && chosen[1] === 'standup.txt will be uploaded.', JSON.stringify(chosen))
      check('P8 clearing the file gives the paste box and its prompt back', !cleared[0] && cleared[1] === 'Paste the text here, or choose a file below.', JSON.stringify(cleared))
      await R4(p, 'material-cleared-320')
      await p.context().close()
    }
  }
  // ======== end round four page

  // ======== Round two interaction: dives that open, going up, focus keys, dialogs hold the keys, phone search,
  // epic copies, moves that show, shared links, search scroll, turning a phone, the ceiling hint (council R1-R17)
  {
    const mk = async (viewport, { touch = false, reduce = false, path = '/' } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch, reducedMotion: reduce ? 'reduce' : 'no-preference' })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}${path}`)
      await p.waitForFunction(() => window.__zb?.ready())
      await still(p)
      return p
    }
    const still = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(250); await p.waitForFunction(() => window.__zb.settled()) }
    const at = async (p, id) => { const r = await p.evaluate(i => window.__zb.cardRect(i), id), b = await p.locator('#canvas').boundingBox(); return { x: b.x + r[0] + r[2] / 2, y: b.y + r[1] + r[3] / 2, r } }
    const zb = (p, fn, arg) => p.evaluate(([f, a]) => window.__zb[f](a), [fn, arg])
    const act = p => p.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ''}${a.className ? `.${String(a.className).split(' ')[0]}` : ''}` : '' })
    const groom = (pid, reason, ops) => api(`/api/products/${pid}/changes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r2-int', reason, ops }) })
    const item = async id => (await api('/api/products/harbor')).items.find(i => i.id === id)
    const SHOT = (p, name) => p.screenshot({ path: `${SHOTS}/r2i-${name}.png` })

    // R1: going into an item lands where its open face is whole; the wheel's ceiling lets it get there on any map.
    {
      const p = await mk({ width: 1440, height: 900 }, { path: '/?at=i:e-sync' })
      const c = await at(p, 'i:sync-queue')
      await p.mouse.dblclick(c.x, c.y)
      await still(p)
      const w = (await zb(p, 'cardRect', 'i:sync-queue'))[2], q = (await zb(p, 'quoteRects', 'i:sync-queue')).length
      check('R1 1440: a double-click on an item opens its face with its quote cards', w >= 520 && q >= 1, `width ${Math.round(w)}, ${q} quote cards`)
      await SHOT(p, 'r1-dblclick-1440')
      await p.context().close()
    }
    for (const [vw, vh, touch] of [[390, 844, true], [320, 568, true], [720, 450, false]]) {
      const p = await mk({ width: vw, height: vh }, { touch, path: '/?at=i:e-sync' })
      const c = await at(p, 'i:sync-queue')
      if (touch) { await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(120); await p.touchscreen.tap(c.x, c.y) } else { await p.locator('#canvas').focus(); await p.mouse.click(c.x, c.y); await p.keyboard.press('Enter') }
      await still(p)
      // An item opens fully at 500 px or 0.8 of a narrower map (render.ts itemOpenAt); on such a map it lands whole (K2).
      const sw = await p.evaluate(() => document.querySelector('#canvas').clientWidth), r = await zb(p, 'cardRect', 'i:sync-queue'), w = r[2], openAt = Math.min(500, 0.8 * sw)
      check(`R1 ${vw}x${vh}: ${touch ? 'a double tap' : 'Enter'} on an item lands past the open threshold, whole on the map`, (await zb(p, 'selected')) === 'i:sync-queue' && w >= openAt && r[0] >= 0 && r[0] + w <= sw, `rect ${r.map(Math.round)}`)
      await SHOT(p, `r1-dive-${vw}`)
      // The ceiling: zooming further stops once the face is whole, and says so once.
      // Over the item: on a phone it lands at the top of the map, not at its middle.
      const box = await p.locator('#canvas').boundingBox()
      await p.mouse.move(box.x + r[0] + w / 2, box.y + r[1] + r[3] / 2)
      for (let k = 0; k < 6; k++) { await p.mouse.wheel(0, -400); await p.waitForTimeout(60) }
      await still(p)
      const w2 = (await zb(p, 'cardRect', 'i:sync-queue'))[2]
      check(`R1 ${vw}x${vh}: the zoom ceiling is at least the open width, so the last level is reachable`, w2 >= openAt && w2 <= Math.max(sw * 0.95, 520) + 2, `width ${Math.round(w2)}`)
      if (vw === 720) {
        const n = await p.locator('#notice').innerText()
        check('R17 the zoom ceiling says once that there is nothing further, and how to step out', await p.locator('#notice').isVisible() && n === 'Nothing further in here; Escape steps out.', n)
        await p.evaluate(() => { document.getElementById('notice').hidden = true })
        for (let k = 0; k < 3; k++) { await p.mouse.wheel(0, -400); await p.waitForTimeout(60) }
        // (Round eighteen G3: while the wheel holds its notice stays, each turn that holds saying it again; it went after one.)
        const again = await p.locator('#notice').innerText()
        check('R17 + R18 G3 the hint stays while the wheel holds at the ceiling: more turns there show the one notice again', await p.locator('#notice').isVisible() && again === 'Nothing further in here; Escape steps out.', again)
        await SHOT(p, 'r17-ceiling-720')
      }
      await p.context().close()
    }

    // R2: Escape steps out of a product to the portfolio at 1920x1080, though its full-height columns fill the view.
    {
      const p = await mk({ width: 1920, height: 1080 })
      const c = await at(p, 'p:harbor')
      await p.mouse.dblclick(c.x, c.y)
      await still(p)
      await p.locator('#canvas').focus()
      await p.keyboard.press('Escape')
      await p.keyboard.press('Escape')
      await still(p)
      check('R2 1920: Escape, Escape from a product reaches the portfolio', (await zb(p, 'here')).length === 1 && (await zb(p, 'selected')) === null, (await zb(p, 'here')).join())
      await SHOT(p, 'r2-escape-1920')
      await p.context().close()
    }

    // R8: going into a product on a small map lands where its cards can be read; arrows select only drawn cards.
    for (const [vw, vh] of [[390, 844], [320, 568]]) {
      const p = await mk({ width: vw, height: vh }, { touch: true })
      const c = await at(p, 'p:harbor')
      await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(120); await p.touchscreen.tap(c.x, c.y)
      await still(p)
      const o = [await zb(p, 'open', 'p:harbor'), await zb(p, 'open', 'h:harbor:week')]
      const wk = await zb(p, 'cardRect', 'h:harbor:week')
      check(`R8 ${vw}: a double tap on a product opens it and its first horizon's cards`, o[0] > 0.9 && o[1] > 0.6 && wk[0] >= 0 && wk[0] < vw, `${o.map(v => v.toFixed(2))} week at x ${Math.round(wk[0])}`)
      await SHOT(p, `r8-product-${vw}`)
      await p.context().close()
    }
    {
      const p = await mk({ width: 1440, height: 900 }, { path: '/?at=i:sync-queue' })
      await p.locator('#canvas').focus()
      for (let k = 0; k < 7; k++) { await p.keyboard.press('-'); await p.waitForTimeout(40) }
      await still(p)
      const hid = !(await zb(p, 'drawn', 'i:sync-queue'))
      await p.keyboard.press('ArrowRight')
      await still(p)
      const s = await zb(p, 'selected')
      check('R8 with the selection zoomed out of sight, an arrow selects a card that is drawn', hid && !!s && (await zb(p, 'drawn', s)), `${hid} ${s}`)
      await p.locator('#zoom-fit').click()
      await still(p)
      await p.locator('#canvas').focus()
      await p.keyboard.press('ArrowRight')
      await p.keyboard.press('Enter')
      await still(p)
      await p.keyboard.press('ArrowDown')
      await still(p)
      const s2 = await zb(p, 'selected')
      check('R8 Enter then an arrow selects a drawn card inside', !!s2 && (await zb(p, 'drawn', s2)), String(s2))
      await p.context().close()
    }

    // R14: a link with both a place and a selection fits the place and selects the card (one inside the place: an `at` outside its `in` is not selected, round seventeen D1).
    {
      const p = await mk({ width: 1440, height: 900 }, { path: '/?in=h:harbor:week&at=i:e-sync' })
      const wk = await zb(p, 'cardRect', 'h:harbor:week'), cv = await p.evaluate(() => [document.querySelector('#canvas').clientWidth, document.querySelector('#canvas').clientHeight])
      check('R14 ?in=&at= fits the place and selects the card', (await zb(p, 'selected')) === 'i:e-sync' && (await zb(p, 'here')).at(-1) === 'h:harbor:week' && await wholeInClear(p, 'h:harbor:week') && Math.max(wk[2] / cv[0], wk[3] / cv[1]) >= 0.72, `${(await zb(p, 'here')).join()} ${wk.map(Math.round)}`)
      const q = new URLSearchParams(await p.evaluate(() => location.search))
      check('R14 the address keeps both words', q.get('in') === 'h:harbor:week' && q.get('at') === 'i:e-sync', q.toString())
      await SHOT(p, 'r14-link')
      await p.context().close()
    }

    // R15: the active search option stays in sight.
    {
      const p = await mk({ width: 320, height: 568 }, { touch: true })
      await p.locator('#btn-search').tap()
      await p.locator('#search input').fill('e')
      const n = await p.locator('#search li[role=option]').count()
      for (let k = 0; k < n - 1; k++) await p.keyboard.press('ArrowDown')
      const vis = await p.evaluate(() => { const l = document.querySelector('#search .results').getBoundingClientRect(), o = document.querySelector('#search li.on').getBoundingClientRect(); return o.top >= l.top - 1 && o.bottom <= l.bottom + 1 })
      check('R15 the last active search option is scrolled into view', n >= 8 && vis, `${n} results`)
      await SHOT(p, 'r15-search-320')
      await p.context().close()
    }

    // R4: with the reader open, the global keys do not act behind it.
    {
      const p = await mk({ width: 320, height: 568 }, { touch: true, path: '/?at=i:sync-queue' })
      await p.locator('#sheet-grip').tap()
      await p.locator('#details .quote').first().tap()
      await p.waitForSelector('#reader:not([hidden])')
      const v0 = await zb(p, 'view')
      for (const k of ['/', 'Control+k', 'Backspace', 'Alt+ArrowLeft', '+', '-']) await p.keyboard.press(k)
      await p.waitForTimeout(300)
      const v1 = await zb(p, 'view')
      check('R4 with the reader open, / Ctrl+K Backspace Alt+Left + - do nothing behind it', await p.locator('#search').isHidden() && v1.z === v0.z && v1.x === v0.x && v1.selected === v0.selected && await p.locator('#reader').isVisible(), JSON.stringify([v0.z, v1.z]))
      await p.keyboard.press('Escape')
      check('R4 Escape still closes the reader', await p.locator('#reader').isHidden())
      await p.context().close()
    }

    // R6: a search pick on a phone puts focus where it can be seen; Details starts at the top for a new card.
    {
      const p = await mk({ width: 390, height: 844 }, { touch: true })
      await p.locator('#btn-search').tap()
      await p.locator('#search input').fill('persist the unsent')
      await p.keyboard.press('Enter')
      await p.waitForFunction(() => window.__zb.selected() === 'i:sync-queue')
      check('R6 folded sheet: a search pick focuses the grip, not hidden Details', (await act(p)) === 'button#sheet-grip.grip', await act(p))
      await p.locator('#sheet-grip').tap()
      await p.locator('#tab-log').tap()
      await p.locator('#btn-search').tap()
      await p.locator('#search input').fill('stop the white')
      await p.keyboard.press('Enter')
      await p.waitForFunction(() => window.__zb.selected() === 'i:dark-flash')
      check('R6 sheet open on Changes: a search pick shows Details and focuses its heading', await p.locator('#panel-details').isVisible() && (await act(p)) === 'h2.title', await act(p))
      await p.evaluate(() => { document.getElementById('panel-details').scrollTop = 200 })
      const scrolled = await p.evaluate(() => document.getElementById('panel-details').scrollTop)
      await p.locator('#btn-search').tap()
      await p.locator('#search input').fill('persist the unsent')
      await p.keyboard.press('Enter')
      await p.waitForFunction(() => window.__zb.selected() === 'i:sync-queue')
      check('R6 Details starts at the top for another card', scrolled > 0 && (await p.evaluate(() => document.getElementById('panel-details').scrollTop)) === 0, String(scrolled))
      await p.evaluate(() => { document.getElementById('panel-details').scrollTop = 150 })
      const sq = await item('sync-queue')
      await groom('harbor', 'R6: a live re-render of the same card', [{ op: 'item.update', id: 'sync-queue', before: { summary: sq.summary }, after: { summary: `${sq.summary} ` } }])
      await p.waitForFunction(() => document.querySelector('#log')?.textContent.includes('R6: a live re-render'))
      check('R6 a live re-render of the same card keeps its scroll', (await p.evaluate(() => document.getElementById('panel-details').scrollTop)) > 100, String(await p.evaluate(() => document.getElementById('panel-details').scrollTop)))
      await SHOT(p, 'r6-details-390')
      await p.context().close()
    }

    // R3: a live refresh never moves focus to another product's row; a quote's return focus is its own line.
    {
      const p = await mk({ width: 1440, height: 900 })
      const led = (await api('/api/products/ledgerly')).changes.length
      const undoSel = `#log li[data-product="ledgerly"][data-seq="2"] [data-act="undo"]`
      await p.locator(undoSel).focus()
      const sq = await item('sync-queue')
      await groom('harbor', 'R3: a change in another product', [{ op: 'item.update', id: 'sync-queue', before: { summary: sq.summary }, after: { summary: sq.summary.trimEnd() } }])
      await p.waitForFunction(() => document.querySelector('#log')?.textContent.includes('R3: a change in another product'))
      const f = await p.evaluate(() => { const r = document.activeElement?.closest('li[data-seq]'); return r ? `${r.dataset.product}/${r.dataset.seq}/${document.activeElement.dataset.act}` : document.activeElement?.tagName })
      check('R3 a live refresh keeps focus on the same product\'s row', f === 'ledgerly/2/undo', `${f} (ledgerly has ${led} changes)`)
      await p.goto(`${BASE}/?at=i:sync-queue`)
      await p.waitForFunction(() => window.__zb?.ready())
      await still(p)
      await p.locator('#details .quote[data-lines="6-6"]').focus()
      await p.keyboard.press('Enter')
      await p.waitForSelector('#reader:not([hidden])')
      const sq2 = await item('sync-queue')
      await groom('harbor', 'R3: a refresh while reading', [{ op: 'item.update', id: 'sync-queue', before: { summary: sq2.summary }, after: { summary: `${sq2.summary}.` } }])
      await p.waitForFunction(() => document.querySelector('#log')?.textContent.includes('R3: a refresh while reading'))
      await p.keyboard.press('Escape')
      check('R3 closing the reader after a refresh gives focus back to the quote of the same line', await p.evaluate(() => document.activeElement?.dataset.lines === '6-6'), await p.evaluate(() => document.activeElement?.dataset.lines ?? document.activeElement?.tagName))
      await p.context().close()
    }

    // R10 and R17: an epic's copy says it is that horizon's part, and its control says it moves the epic's home; the live line says Done once.
    {
      const p = await mk({ width: 1440, height: 900 }, { path: '/?at=i:e-sync@month' })
      const sel = await zb(p, 'selected')
      const txt = await p.locator('#details').innerText()
      const label = await p.locator('#details [data-act="move"]').getAttribute('aria-label')
      check('R10 an epic copy\'s Details say it is that horizon\'s part and where its home is', /Epic in This week, \d+ of \d+ here in This month/.test(txt), `${sel}: ${txt.split('\n').slice(0, 6).join(' | ')}`)
      check('R10 its Horizon control is labelled as moving the epic\'s home', label === 'Move epic home to horizon' && txt.includes('Move epic home'), String(label))
      await SHOT(p, 'r10-copy')
      await p.goto(`${BASE}/?at=d:harbor`)
      await p.waitForFunction(() => window.__zb?.ready())
      await still(p)
      const live = await p.locator('#map-status').innerText()
      check('R17 the live line says the Done column once', /Selected: Done, \d+ (items?|epics?)( and \d+ epics?)? finished\./.test(live) && !live.includes('Done, Done'), live)
      await p.context().close()
    }

    // R13: a user's move flies to where the item went; a groomer's move holds the view.
    {
      const p = await mk({ width: 1440, height: 900 }, { path: '/?at=i:dark-flash' })
      const it = await item('dark-flash')
      const to = it.horizon === 'later' ? 'month' : 'later'
      const before = await zb(p, 'cardRect', 'i:dark-flash')
      const frames = []
      // Each frame: where the item is drawn, and whether the camera is in flight. Headless frames are slow (about
      // 300 ms), so the flight shows few frames; what tells it from a cut is a frame in flight with the item on its way.
      const watch = p.evaluate(() => new Promise(res => { const out = []; const t0 = performance.now(); const tick = () => { const r = window.__zb.cardRect('i:dark-flash'); out.push([Math.round(r[0] + r[2] / 2), Math.round(r[1] + r[3] / 2), window.__zb.flying()]); if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else res(out) }; tick() }))
      await p.locator('#details [data-act="move"]').selectOption(to)
      frames.push(...await watch)
      await still(p)
      const end = frames.at(-1), flew = frames.some(f => f[2] && Math.hypot(f[0] - end[0], f[1] - end[1]) > 20)
      const after = await zb(p, 'cardRect', 'i:dark-flash'), cv = await p.evaluate(() => [document.querySelector('#canvas').clientWidth, document.querySelector('#canvas').clientHeight])
      check('R13 a user move flies to the item, not a cut', flew, frames.map(f => f.join(':')).join(' '))
      check('R13 and lands on the item in its new place, selected', (await zb(p, 'here')).includes(`h:harbor:${to}`) && (await zb(p, 'selected')) === 'i:dark-flash' && after[0] >= 0 && after[0] + after[2] <= cv[0], `${(await zb(p, 'here')).join()} ${before.map(Math.round)} -> ${after.map(Math.round)}`)
      await SHOT(p, 'r13-user-move')
      // A groomer moves an item out of the column the view is in: the column stays where it was.
      await p.goto(`${BASE}/?in=h:harbor:week`)
      await p.waitForFunction(() => window.__zb?.ready())
      await still(p)
      const st = await api('/api/products/harbor')
      const mover = st.items.find(i => i.horizon === 'week' && i.status === 'open' && i.kind === 'item')
      const col0 = await zb(p, 'cardRect', 'h:harbor:week')
      await groom('harbor', 'R13: groomer moves an item', [{ op: 'item.update', id: mover.id, before: { horizon: 'week' }, after: { horizon: 'month' } }])
      await p.waitForFunction(() => document.querySelector('#log')?.textContent.includes('R13: groomer moves'))
      await still(p)
      const col1 = await zb(p, 'cardRect', 'h:harbor:week')
      check('R13 a groomer move holds the view', col0.every((v, k) => Math.abs(v - col1[k]) < 2), `${col0.map(Math.round)} -> ${col1.map(Math.round)} (${mover.id})`)
      await SHOT(p, 'r13-groomer-move')
      await p.context().close()
    }

    // R16: turning a phone refits the place, and turning it back returns to the same fit. Harbor's first column, linked
    // (a product linked lands whole, round seven K3), is fitted again as itself (K1).
    {
      const p = await mk({ width: 390, height: 844 }, { touch: true, path: '/?at=h:harbor:week' })
      const r0 = await zb(p, 'cardRect', 'h:harbor:week')
      await p.setViewportSize({ width: 844, height: 390 })
      await p.waitForTimeout(400); await still(p)
      const r1 = await zb(p, 'cardRect', 'h:harbor:week'), o1 = await zb(p, 'open', 'h:harbor:week')
      await SHOT(p, 'r16-landscape')
      check('R16 landscape: the product\'s first column is fitted again, open, its top left in view', o1 >= 0.89 && r1[0] >= 0 && r1[1] >= 0 && r1[0] + r1[2] <= 844, `${r1.map(Math.round)} open ${o1.toFixed(2)}`)
      await p.setViewportSize({ width: 390, height: 844 })
      await p.waitForTimeout(400); await still(p)
      const r2 = await zb(p, 'cardRect', 'h:harbor:week')
      check('R16 back to portrait: the same fit as before turning', r0.every((v, k) => Math.abs(v - r2[k]) < 2), `${r0.map(Math.round)} vs ${r2.map(Math.round)}`)
      await p.context().close()
    }
  }
  // ======== end round two interaction

  // ======== Stress program findings: Escape pressed faster than the flights still climbs a level per press
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
    const p = await ctx.newPage()
    await p.goto(`${BASE}/?at=i:sync-queue`); await p.waitForFunction(() => window.__zb?.ready()); await p.waitForFunction(() => window.__zb.settled())
    for (let k = 0; k < 6; k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(120) }
    await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 15000 }); await p.waitForTimeout(300)
    const h = await p.evaluate(() => window.__zb.here())
    check('Escape hammered every 120 ms from an item reaches the portfolio', h.length === 1, h.join(' > '))
    await ctx.close()
  }

  // ======== Roadmap quarters: a quarter is a column between This month and Later, and an item can move into one
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
    const p = await ctx.newPage()
    const d = new Date(), qi = d.getFullYear() * 4 + Math.floor(d.getMonth() / 3)
    const qid = n => `${Math.floor((qi + n) / 4)}-Q${((qi + n) % 4) + 1}`, qname = n => `Q${((qi + n) % 4) + 1} ${Math.floor((qi + n) / 4)}`
    await p.goto(`${BASE}/?in=p:trailhead`); await p.waitForFunction(() => window.__zb?.ready()); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300)
    const cols = await p.evaluate(() => window.__zb.children('p:trailhead').map(c => c.id))
    check('quarters: Trailhead\'s columns run week, month, next quarter, Later', cols.join(',') === `h:trailhead:week,h:trailhead:month,h:trailhead:${qid(1)},h:trailhead:later`, cols.join(','))
    check('quarters: the quarter column is named and its band readable at the product\'s fit', await p.evaluate(n => window.__zbText().some(t => t.text === n && t.px >= t.floor && t.alpha > 0.99), qname(1)), qname(1))
    const rects = await p.evaluate(ids => ids.map(id => window.__zb.cardRect(id)), cols)
    check('quarters: the columns read in time order, left to right and then the next row', rects.every((r, k) => k === 0 || r[0] > rects[k - 1][0] || r[1] > rects[k - 1][1] + rects[k - 1][3]))
    await p.goto(`${BASE}/?at=i:weather`); await p.waitForFunction(() => window.__zb?.ready()); await p.waitForFunction(() => window.__zb.settled())
    const options = await p.locator('#details select[data-act=move] option').allTextContents()
    check('quarters: Move offers week, month, eight quarters from this one, Later', options.length === 11 && options[2] === qname(0) && options[9] === qname(7) && options[10] === 'Later', options.join(' | '))
    await p.locator('#details select[data-act=move]').selectOption(qid(3))
    await p.waitForFunction(id => window.__zb.children('p:trailhead').some(c => c.id === id), `h:trailhead:${qid(3)}`, { timeout: 10000 }).catch(() => {})
    const after = await p.evaluate(() => window.__zb.children('p:trailhead').map(c => c.id))
    check('quarters: moving an item into a later quarter adds that column in its place', after.join(',') === `h:trailhead:week,h:trailhead:month,h:trailhead:${qid(1)},h:trailhead:${qid(3)},h:trailhead:later`, after.join(','))
    check('quarters: the change log says where it went', (await p.locator('#log li.change').first().textContent()).includes(qname(3)))
    await ctx.close()
  }

  // ======== Round three canvas: the product's layout, text floors, open faces, band text and arrows at depth
  {
    const open3 = async (viewport, q, extra = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, ...extra })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const words = p => p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5).map(t => ({ text: t.text.replace(/\n/g, ' '), px: t.px })))

    // C9: a product too large to read on a 200% map, linked, lands whole (round seven K3): the crumbs and Details agree.
    {
      const p = await open3({ width: 720, height: 450 }, '?in=p:harbor')
      const h = await p.evaluate(() => window.__zb.here()), s = await p.locator('#details .title').innerText(), c = await p.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.dataset.node)
      check('C9 200%: ?in=p:harbor is the place the crumbs and Details both name', h.at(-1) === 'p:harbor' && c === 'p:harbor' && s === 'Harbor Notes', `${h.join(' > ')} / ${c} / ${s}`)
      await p.context().close()
    }

    // C1, C8: one card size across the product's columns, cards close together, each column as tall as its cards, a
    // band sized to its columns; Later says how much it holds.
    {
      const p = await open3({ width: 1440, height: 900 }, '?in=p:harbor')
      const cols = await p.evaluate(() => window.__zb.children('p:harbor').map(c => c.id))
      const geo = await p.evaluate(ids => ids.map(id => ({ id, r: window.__zb.cardRect(id), cards: window.__zb.children(id).map(c => window.__zb.cardRect(c.id)) })), cols)
      const cards = geo.flatMap(g => g.cards)
      check('C1 every card in Harbor\'s columns is drawn at one size', cards.length >= 10 && cards.every(r => Math.abs(r[2] - cards[0][2]) < 0.5 && Math.abs(r[3] - cards[0][3]) < 0.5), cards.map(r => `${Math.round(r[2])}x${Math.round(r[3])}`).join(' '))
      // Earlier checks moved items about: measure against what each column holds now.
      const tallest = geo.reduce((a, g) => (g.cards.length > a.cards.length ? g : a))
      const lane = tallest.cards.filter(r => Math.abs(r[0] - tallest.cards[0][0]) < 1).sort((a, b) => a[1] - b[1])
      const gaps = lane.slice(1).map((r, k) => r[1] - (lane[k][1] + lane[k][3]))
      check('C1 a column\'s cards sit a fifth of a card apart, not a gutter', gaps.length >= 2 && gaps.every(g => g > 0 && g < 0.25 * lane[0][3]), `${tallest.id}: ${gaps.map(Math.round).join(',')}`)
      const rowsOf = g => new Set(g.cards.map(r => Math.round(r[1]))).size
      check('C1 each column is as tall as its own rows of cards', geo.every(g => geo.every(o => rowsOf(g) <= rowsOf(o) ? g.r[3] <= o.r[3] + 0.5 : g.r[3] > o.r[3])), geo.map(g => `${g.id} ${rowsOf(g)} rows ${Math.round(g.r[3])}`).join(', '))
      const w = await words(p)
      const name = w.find(t => t.text === 'Harbor Notes'), col = w.find(t => t.text === 'This week')
      check('C1 the product\'s name is at most 2.2 times a column\'s name', name && col && name.px <= 2.2 * col.px + 0.5, `${name?.px.toFixed(1)} vs ${col?.px.toFixed(1)}`)
      check('C1 the product band is about a tenth of the product', await p.evaluate(() => { const r = window.__zb.cardRect('p:harbor'), c = window.__zb.cardRect('h:harbor:week'); return (c[1] - r[1]) / r[3] < 0.2 }))
      const nLater = (await p.evaluate(() => window.__zb.children('h:harbor:later'))).length
      check('C8 Later says how much it holds', nLater > 0 && w.some(t => t.text === `${nLater} wanted, not scheduled`),w.filter(t => t.text.includes('wanted') || t.text.includes('planned')).map(t => t.text).join(' | '))
      // C2: at the product's fit every card's foot line is drawn, at 10 px or more, and band words at 10.5 or more.
      const all = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5))
      check('C2 Harbor at fit: no word under its floor (names 9, card lines 10, bands 10.5 px)', all.every(t => t.px >= t.floor - 0.01) && all.some(t => t.floor === 10.5), all.filter(t => t.px < t.floor).map(t => `${t.text}@${t.px.toFixed(1)}`).join(' | '))
      check('C2 Harbor at fit: the blocked card in a full Later still says "blocked by 1", every card its foot', all.some(t => t.text === 'blocked by 1' && t.px >= 10) && all.filter(t => /^\d+ quotes?$|done/.test(t.text)).length >= 8, all.filter(t => t.floor === 10).map(t => t.text).join(' | '))
      check('C10 the product counts items and says so; Done counts by kind', all.some(t => /^\d+ of \d+ items done$/.test(t.text)) && all.some(t => /^\d+ (items?|epics?)( and \d+ epics?)? finished$/.test(t.text)), all.filter(t => /done|finished/.test(t.text)).map(t => t.text).join(' | '))
      await p.context().close()
    }

    // C3, C4, C5: at an epic and an item, a quote card is drawn only with its words, a parent's band words are gone,
    // band words stay under 40 px and inside the map, and a link leaving the map ends in a chip naming its far card.
    for (const [q, name] of [['?in=i:e-sync&at=i:e-sync', 'epic'], ['?in=i:sync-queue&at=i:sync-queue', 'item']]) {
      const p = await open3({ width: 1440, height: 900 }, q)
      const w = await words(p), all = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5))
      // Earlier checks may have moved the queue item out of its epic: count its frames by id too.
      const ids = [...new Set([...(await p.evaluate(() => window.__zb.children('i:e-sync').map(c => c.id))), 'i:sync-queue', 'i:sync-retry'])]
      const frames = (await p.evaluate(ids => ids.map(id => window.__zb.quoteRects(id).length), ids)).reduce((a, b) => a + b, 0)
      check(`C3 ${name}: every quote card drawn carries its quote`, frames === w.filter(t => t.text.startsWith('“')).length, `${frames} frames, ${w.filter(t => t.text.startsWith('“')).length} quotes`)
      check(`C4 ${name}: This week's goal is not drawn behind a deeper place`, !w.some(t => t.text.includes('Nobody loses a note offline')), w.filter(t => t.px > 30).map(t => t.text).join(' | '))
      const band = all.filter(t => t.floor === 10.5)
      check(`C4 ${name}: band words are at most 40 px`, band.every(t => t.px <= 40.5), band.map(t => `${t.text}@${t.px.toFixed(0)}`).join(' | '))
      check(`C5 ${name}: a blocker arrow leaving the map ends in a chip naming its far card`, w.some(t => /^(blocks|waits on): /.test(t.text)), w.filter(t => t.text.includes(':')).map(t => t.text).join(' | '))
      await p.context().close()
    }

    // C6: on a 390 phone the deepest zoom lays the open face out at the width it has: quotes near 14 px, sources 12 or more.
    {
      const p = await open3({ width: 390, height: 844 }, '?at=i:sync-queue', { hasTouch: true, isMobile: true })
      // Over the item: on a phone it lands at the top of the map, not at its middle.
      const b = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('i:sync-queue'))
      await p.mouse.move(b.x + r[0] + r[2] / 2, b.y + r[1] + r[3] / 2)
      for (let k = 0; k < 8; k++) { await p.mouse.wheel(0, -300); await p.waitForTimeout(120) }
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400)
      const w = await words(p)
      const quote = w.find(t => t.text.startsWith('“')), cite = w.find(t => t.text.startsWith('Planning call'))
      check('C6 phone 390: an open quote reads at 13 px or more, its source at 11.5 or more', quote?.px >= 13 && cite?.px >= 11.5, `${quote?.px.toFixed(1)} / ${cite?.px.toFixed(1)}`)
      await p.context().close()
    }
  }

  // ======== Round four camera K4: Mark done takes the card to Done and the view goes with it, as a move does; Reopen brings both back
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
    const p = await ctx.newPage()
    p.on('pageerror', e => errors.push(e.message))
    const rest = async () => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const loose = (await api('/api/products/ledgerly')).items.find(i => i.kind === 'item' && i.status === 'open' && i.horizon === 'week' && !i.parentId)
    await p.goto(`${BASE}/?in=h:ledgerly:week&at=i:${loose.id}`); await p.waitForFunction(() => window.__zb?.ready()); await rest()
    const seen = () => p.evaluate(id => {
      const r = window.__zb.cardRect(id), s = document.getElementById('stage')
      return { sel: window.__zb.selected(), drawn: window.__zb.drawn(id), on: !!r && r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= s.clientWidth && r[1] + r[3] <= s.clientHeight, here: window.__zb.here().at(-1) }
    }, `i:${loose.id}`)
    await p.locator('#details [data-act="done"]').click()
    await p.waitForFunction(() => window.__zb.flying(), null, { timeout: 3000 }).catch(() => {}); await rest()
    const done = await seen()
    // The card is large enough to read at the column's zoom: the view pans to it in Done, not into it (round five K3).
    check('K4 Mark done: the view goes to the card in Done, still selected and whole on screen, without going into it', done.sel === `i:${loose.id}` && done.drawn && done.on && done.here !== `i:${loose.id}`, JSON.stringify(done))
    await p.locator('#details [data-act="reopen"]').click()
    await p.waitForFunction(() => window.__zb.flying(), null, { timeout: 3000 }).catch(() => {}); await rest()
    const back = await seen()
    check('K4 Reopen: the view flies back to it in This week', back.sel === `i:${loose.id}` && back.on && (await api('/api/products/ledgerly')).items.find(i => i.id === loose.id).status === 'open', JSON.stringify(back))
    await ctx.close()
  }

  // ======== Round four canvas: link chips, card words, the portfolio on small screens
  {
    const open4 = async (viewport, q, extra = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, ...extra })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const phone = { hasTouch: true, isMobile: true }
    const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
    /** The chips drawn and those lying on any word of the map. */
    const chipWords = p => p.evaluate(() => {
      // A stub's box in __zbChips is its 44 px hit area (round eight L6): what lies on words is its painted pill, its
      // label's box padded 5 by 2 (round nine: with Fit off a phone's map, an item fills it and its links end in stubs).
      const t = window.__zbText().filter(w => w.alpha > 0.5 && w.role !== 'chip'), chips = window.__zbChips().map(c => { const l = c.stub && window.__zbText().find(w => w.role === 'chip' && w.text === c.text); return l ? { ...c, x: l.box[0] - 5, y: l.box[1] - 2, w: l.box[2] + 10, h: l.box[3] + 4 } : c })
      const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
      return { chips, clash: chips.filter(c => t.some(w => hit([c.x, c.y, c.w, c.h], w.box))).map(c => c.text) }
    })

    // C1: a link's chip names the card the link ends at (not the column it is lifted to off the map), carries that card's
    // id for a click, and never lies on a word, on a phone, at 200% or at 1440.
    {
      const st = await api('/api/products/harbor')
      const byTitle = t => st.items.find(i => i.title === t.replace(/^(blocks|waits on): /, '').replace(/ \+\d+$/, ''))
      const p = await open4({ width: 1440, height: 900 }, '?in=i:sync-queue&at=i:sync-queue')
      const { chips, clash } = await chipWords(p)
      check('C1 1440 item: no chip names a column ("This month"): each names the card its link ends at', chips.length >= 1 && chips.every(c => !/This (week|month)|Later|Done/.test(c.text)) && chips.every(c => byTitle(c.text)), chips.map(c => c.text).join(' | '))
      check('C1 1440 item: each chip carries the id of the card it names', chips.length >= 1 && chips.every(c => c.id === `i:${byTitle(c.text)?.id}`), chips.map(c => `${c.text} -> ${c.id}`).join(' | '))
      check('C1 1440 item: no chip lies on a word', clash.length === 0, clash.join(' | '))
      await p.context().close()
    }
    for (const [vp, extra, q, name] of [
      [{ width: 390, height: 844 }, phone, '?in=p:harbor', 'phone 390 product'], [{ width: 320, height: 568 }, phone, '?in=p:harbor', 'phone 320 product'],
      [{ width: 390, height: 844 }, phone, '?in=h:harbor:week', 'phone 390 week'], [{ width: 720, height: 450 }, {}, '?in=i:e-sync&at=i:e-sync', '200% epic'],
      [{ width: 320, height: 568 }, phone, '?in=i:sync-queue&at=i:sync-queue', 'phone 320 item'],
    ]) {
      const p = await open4(vp, q, extra)
      const { chips, clash } = await chipWords(p)
      check(`C1 ${name}: no chip lies on a card's words`, clash.length === 0, `${chips.map(c => c.text).join(' | ')}; on words: ${clash.join(' | ')}`)
      await p.context().close()
    }
    // C2: a tally is never cut: beside new material a product says "3 of 48 done", and Done says how much it holds whole.
    {
      const p = await open4({ width: 1440, height: 900 }, '')
      const w = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5))
      const tallies = w.filter(t => t.role === 'foot')
      check('C2 1440 portfolio: every product\'s tally is whole beside its new material', tallies.length === 3 && tallies.every(t => /^\d+ of \d+ (items )?done$|^No items yet$/.test(t.text)) && w.some(t => t.role === 'alert'), tallies.map(t => t.text).join(' | '))
      await p.context().close()
    }
    // C3: a card's name takes more lines and a smaller size before it is cut: Harbor's columns cut no name.
    for (const [vp, extra, q, name] of [
      [{ width: 1440, height: 900 }, {}, '?in=p:harbor', '1440 Harbor'], [{ width: 1440, height: 900 }, {}, '?in=h:harbor:week', '1440 This week'],
      [{ width: 390, height: 844 }, phone, '?in=p:harbor', 'phone 390 Harbor'], [{ width: 320, height: 568 }, phone, '?in=p:harbor', 'phone 320 Harbor'],
    ]) {
      const p = await open4(vp, q, extra)
      const names = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'title'))
      check(`C3 ${name}: no card's name is cut short while the card has room`, names.length >= 1 && names.every(t => !t.text.includes('…')), names.map(t => `${t.text.replace(/\n/g, ' ')}@${t.px.toFixed(1)}`).join(' | '))
      await p.context().close()
    }
    // C7: no word is drawn under the minimap or the map buttons, on a phone, at 200% or at 1440.
    const underHud = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect()
      const huds = ['#minimap', '#zoomctl'].map(q => document.querySelector(q).getBoundingClientRect()).filter(r => r.width > 0).map(r => [r.left - s.left, r.top - s.top, r.width, r.height])
      const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
      return window.__zbText().filter(t => t.alpha > 0.5 && huds.some(h => hit(t.box, h))).map(t => t.text.replace(/\n/g, ' '))
    })
    for (const [vp, extra, q, name] of [
      [{ width: 320, height: 568 }, phone, '?at=i:sync-queue', 'phone 320 item'], [{ width: 390, height: 844 }, phone, '?in=p:harbor', 'phone 390 Harbor'],
      [{ width: 720, height: 450 }, {}, '?in=i:sync-queue&at=i:sync-queue', '200% item'], [{ width: 720, height: 450 }, {}, '?in=i:e-sync&at=i:e-sync', '200% epic'], [{ width: 1440, height: 900 }, {}, '?in=h:harbor:later', '1440 Later'],
    ]) {
      const p = await open4(vp, q, extra)
      const hidden = await underHud(p)
      check(`C7 ${name}: no word is drawn under the minimap or the map buttons`, hidden.length === 0, hidden.join(' | '))
      // An icon goes with its name: every icon drawn has words starting just right of it, on its line.
      const lone = await p.evaluate(() => {
        const words = window.__zbText().filter(t => t.alpha > 0.5).map(t => t.box)
        return window.__zbIcons().filter(([x, y, w, h]) => !words.some(([wx, wy, , wh]) => wx >= x + w - 1 && wx <= x + w + 1.2 * h && wy < y + h && y < wy + wh)).map(r => r.map(Math.round).join(','))
      })
      check(`C7 ${name}: no icon is drawn without its name`, lone.length === 0, lone.join(' | '))
      await p.context().close()
    }
    // C10: the quote under the pointer brightens, and goes back when the pointer leaves it.
    {
      const p = await open4({ width: 1440, height: 900 }, '?in=i:sync-queue&at=i:sync-queue')
      const [q] = await p.evaluate(() => window.__zb.quoteRects('i:sync-queue')), box = await p.locator('#canvas').boundingBox()
      const clip = { x: box.x + q[0] + q[2] / 2, y: box.y + q[1] + q[3] - 5, width: 24, height: 3 }
      const look = async () => { await p.waitForTimeout(150); return (await p.screenshot({ clip })).toString('base64') }
      await p.mouse.move(box.x + 5, box.y + box.height - 5)
      const before = await look()
      await p.mouse.move(box.x + q[0] + q[2] / 2, box.y + q[1] + q[3] / 2)
      const lit = await look()
      await p.mouse.move(box.x + 5, box.y + box.height - 5)
      const after = await look()
      check('C10 1440 item: a quote brightens under the pointer and settles back when it leaves', before !== lit && after === before, `lit differs ${before !== lit}, back ${after === before}, quote ${q.map(Math.round)}`)
      await p.context().close()
    }
    /** C4: a product's column goals read at one size, whole, on one line or two. */
    const goalsAgree = async (p, name) => {
      const goals = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'hgoal'))
      check(`C4 ${name}: every column's goal is whole, or one line ending in "…" where two do not fit its band (round nine C3), and at one size`, goals.length >= 2 && goals.every(t => (!t.text.includes('…') || (!t.text.includes('\n') && t.text.endsWith('…'))) && Math.abs(t.px - goals[0].px) < 0.05), goals.map(t => `${t.text.replace(/\n/g, ' / ')}@${t.px.toFixed(1)}`).join(' | '))
    }
    for (const vp of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
      const p = await open4(vp, '?in=p:harbor')
      await goalsAgree(p, `${vp.width} Harbor`)
      await p.context().close()
    }

    // ---- Round five canvas (council C1-C13): words whole or not at all, one rule per card, open faces, the ring on a
    // drawn card, chips off other cards, the band's tally, one name size per column, windows, the phone portfolio, the
    // handoff through nothing, neighbours closed until their cards can be named.
    const open5 = open4
    const rest5 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    /** Words a view draws at rest, with the map's size, its overlays and its drawn card bodies. */
    const look5 = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), W = s.width, H = s.height
      const huds = ['#minimap', '#zoomctl'].map(q => document.querySelector(q).getBoundingClientRect()).filter(r => r.width > 0).map(r => [r.left - s.left, r.top - s.top, r.width, r.height])
      return { W, H, huds, words: window.__zbText().filter(t => t.alpha > 0.5), icons: window.__zbIcons(), cards: window.__zbCards(), chips: window.__zbChips().map(c => { const l = c.stub && window.__zbText().find(w => w.role === 'chip' && w.text === c.text); return l ? { ...c, x: l.box[0] - 5, y: l.box[1] - 2, w: l.box[2] + 10, h: l.box[3] + 4 } : c }), sel: window.__zb.selected(), here: window.__zb.here() }
    })
    const hit5 = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
    const off5 = (b, W, H) => b[0] < -1 || b[1] < -1 || b[0] + b[2] > W + 1 || b[1] + b[3] > H + 1
    /** Words cut short ("Expl… payo…") on cards the map's edge or an overlay (`huds`) cuts: such a card shows its words whole or none. */
    const cutShort5 = async (p, v, huds) => {
      const ids = [...new Set(v.words.filter(t => t.role !== 'chip' && t.text.includes('…')).map(t => t.id))]
      const rects = await p.evaluate(ids => ids.map(id => [id, window.__zb.cardRect(id)]), ids)
      const cut = new Set(rects.filter(([, r]) => r && (off5(r, v.W, v.H) || huds.some(h => hit5(r, h)))).map(([id]) => id))
      // Round twelve F1: a part too narrow for its name whole on three lines is named by its pinned label ending in "…"
      // ("Cap the…"), never left blank.
      return v.words.filter(t => t.role !== 'chip' && !['tsticky', 'hsticky'].includes(t.role) && cut.has(t.id) && t.text.includes('…')).map(t => `${t.id}/${t.role}: ${t.text.replace(/\n/g, ' ')}`)
    }

    // C1: words are drawn whole or not at all, and by one rule per card: a card whose name is not drawn draws none of its
    // words; a name cut by the map's edge or lying under the map's buttons is not drawn, nor its icon.
    for (const [vp, extra, q, name] of [
      [{ width: 1440, height: 900 }, {}, '?in=h:harbor:month', '1440 This month'], [{ width: 1440, height: 900 }, {}, '?in=h:harbor:week', '1440 This week'],
      [{ width: 1920, height: 1080 }, {}, '?in=h:harbor:month', '1920 This month'], [{ width: 720, height: 450 }, {}, '?in=p:harbor', '200% Harbor'],
      [{ width: 390, height: 844 }, phone, '?in=h:harbor:month&at=i:sync-merge', 'phone 390 This month'], [{ width: 320, height: 568 }, phone, '?at=i:sync-queue', 'phone 320 item'],
    ]) {
      const p = await open5(vp, q, extra)
      const v = await look5(p)
      const cut = v.words.filter(t => t.role !== 'chip' && off5(t.box, v.W, v.H)).map(t => t.text.replace(/\n/g, ' '))
      check(`R5 C1 ${name}: no word is cut by the map's edge`, cut.length === 0, cut.join(' | '))
      const has = (id, role) => v.words.some(t => t.id === id && t.role === role)
      const orphan = v.words.filter(t => (['foot', 'block', 'alert', 'goal', 'sub'].includes(t.role) && !has(t.id, 'title')) || (['hfoot', 'halert', 'hsub', 'hgoal'].includes(t.role) && !has(t.id, 'htitle'))).map(t => `${t.id}: ${t.text}`)
      check(`R5 C1 ${name}: a card whose name is not drawn draws none of its words`, orphan.length === 0, orphan.join(' | '))
      const lost = v.icons.filter(b => off5(b, v.W, v.H) || v.huds.some(h => hit5(b, h))).map(b => b.map(Math.round).join(','))
      check(`R5 C1 ${name}: no icon is cut by the map's edge or lies under its buttons`, lost.length === 0, lost.join(' | '))
      await p.context().close()
    }

    // C1b: a card the map's edge or an overlay cuts sets its name in the part that shows, rather than stay a blank box;
    // no word it draws there crosses the edge, the dock, the minimap or the map buttons.
    for (const [vp, extra, q, name] of [
      [{ width: 1440, height: 900 }, {}, '?in=h:harbor:week', '1440 This week'], [{ width: 1920, height: 1080 }, {}, '?in=h:harbor:week', '1920 This week'],
      [{ width: 720, height: 450 }, {}, '?in=h:harbor:month', '200% This month'], [{ width: 390, height: 844 }, phone, '?in=h:harbor:week', 'phone 390 This week'], [{ width: 390, height: 844 }, phone, '?in=h:harbor:month', 'phone 390 This month'],
    ]) {
      const p = await open5(vp, q, extra)
      const v = await look5(p)
      const huds = [...v.huds, ...(await p.evaluate(() => {
        const s = document.querySelector('#stage').getBoundingClientRect(), r = document.querySelector('#dock').getBoundingClientRect()
        return r.width > 0 && r.height > 0 ? [[r.left - s.left, r.top - s.top, r.width, r.height]] : []
      }))]
      const cap = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]), Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])]
      const area = r => Math.max(0, r[2]) * Math.max(0, r[3])
      const crossed = v.words.filter(t => t.role !== 'chip' && (off5(t.box, v.W, v.H) || huds.some(h => hit5(t.box.map((n, j) => n + (j < 2 ? 1 : -2)), h)))).map(t => `${t.id}/${t.role}: ${t.text.replace(/\n/g, ' ')}`)
      check(`R5 C1b ${name}: no word crosses the map's edge, the dock or an overlay`, crossed.length === 0, crossed.join(' | '))
      const short = await cutShort5(p, v, huds)
      check(`R5 C1b ${name}: a card the edge or an overlay cuts draws no word cut short`, short.length === 0, short.join(' | '))
      const dot = v.words.filter(t => t.text.split('\n').some((l, j, a) => l.startsWith('·') || (/\d$/.test(l) && /^of /.test(a[j + 1] ?? '')))).map(t => t.text.replace(/\n/g, ' / '))
      check(`R5 C1b ${name}: no line opens on a separator dot or splits a count ("1 / of 3")`, dot.length === 0, dot.join(' | '))
      const blank = v.cards.filter(c => {
        const on = cap(c.box, [0, 0, v.W, v.H]), clear = area(on) - huds.reduce((s, h) => s + area(cap(on, h)), 0)
        // Its name on its closed face, or on its open one (an item a column landed by width draws open: round nine K2), or
        // pinned whole in the part that shows where the map's foot cuts it mid-name (round eleven).
        return clear >= 0.4 * area(c.box) && on[2] >= 120 && on[3] >= 80 && !v.words.some(t => t.id === c.id && (t.role === 'title' || t.role === 'otitle' || t.role === 'tsticky'))
      }).map(c => `${c.id} ${c.box.map(Math.round).join(',')}`)
      check(`R5 C1b ${name}: every card 40% or more on the clear map and 120 px wide there shows its name`, blank.length === 0, blank.join(' | '))
      await p.context().close()
    }

    // C13: a groomer's change lands with a clearly visible, soft halo: bright at the card's edge, wide, easing outward with
    // no rings, held through the first second and fading by the end. Read on a paused page clock, so frame times are exact.
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.clock.install()
      await p.goto(`${BASE}/?in=h:harbor:week`); await p.waitForFunction(() => window.__zb?.ready())
      await rest5(p)
      // The first Harbor item drawn whole on the map with room left of it (earlier steps may have moved sync-queue).
      const { id, r } = await p.evaluate(() => {
        const s = document.querySelector('#stage').getBoundingClientRect()
        const c = window.__zbCards().find(c => /^i:[^@]+$/.test(c.id) && c.box[0] >= 40 && c.box[1] >= 0 && c.box[0] + c.box[2] <= s.width && c.box[1] + c.box[3] <= s.height)
        return { id: c?.id.slice(2), r: c?.box }
      })
      check('R5 C13 1440 This week: an item is drawn whole to light', !!id, 'none')
      const box = await p.locator('#canvas').boundingBox()
      /** Luminance of the 24 px left of the card at its middle, nearest first. */
      const row = async () => {
        const png = (await p.screenshot({ clip: { x: box.x + r[0] - 24, y: box.y + r[1] + r[3] / 2, width: 24, height: 1 } })).toString('base64')
        return p.evaluate(async src => {
          const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode()
          const c = document.createElement('canvas'); c.width = img.width; c.height = 1
          const x = c.getContext('2d'); x.drawImage(img, 0, 0)
          const d = x.getImageData(0, 0, c.width, 1).data, out = []
          for (let k = c.width - 1; k >= 0; k--) out.push(0.2126 * d[k * 4] + 0.7152 * d[k * 4 + 1] + 0.0722 * d[k * 4 + 2])
          return out
        }, png)
      }
      const still = await row()
      const q = (await api('/api/products/harbor')).items.find(i => i.id === id)
      const change = (before, after) => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r5-glow', reason: 'R5 glow', ops: [{ op: 'item.update', id, before: { summary: before }, after: { summary: after } }] }) })
      await p.clock.pauseAt((await p.evaluate(() => Date.now())) + 1000)
      await change(q.summary, `${q.summary} Glow.`)
      for (let k = 0; k < 500 && !(await p.evaluate(id => window.__zb.lit().includes(`i:${id}`), id)); k++) await p.clock.runFor(4)
      const gain = {}
      let at = 0
      for (const t of [150, 1200, 3000]) { await p.clock.runFor(t - at); at = t; gain[t] = (await row()).map((v, k) => Math.round(v - still[k])) }
      // From 1 px out: the card's own edge stroke is at 0.
      const halo = gain[150].slice(1, 20), peak = t => Math.max(...gain[t].slice(1, 4))
      const wide = halo.filter(v => v >= 40).length, rises = halo.slice(1).filter((v, k) => v > halo[k] + 1 || halo[k] - v > 20).length
      check('R5 C13 1440: a live change lands with a bright halo at the card\'s edge (luminance +140 or more)', peak(150) >= 140, gain[150].join(' '))
      check('R5 C13 1440: the halo is wide, +40 or more for 12 px or more outward', wide >= 12, `${wide} px: ${halo.join(' ')}`)
      check('R5 C13 1440: the halo eases outward with no rings or steps', rises === 0, halo.join(' '))
      check('R5 C13 1440: it holds through the first second and fades by the end', peak(1200) >= 100 && peak(3000) < peak(150) * 0.5, `${peak(150)} / ${peak(1200)} / ${peak(3000)}`)
      await ctx.close()
      await change(`${q.summary} Glow.`, q.summary)
    }

    // C2: an open face never shows a heading with no quote under it, its "in the details panel" line sits inside the card,
    // and a neighbour less than half on the map keeps its closed face.
    for (const [vp, extra, q, name] of [
      [{ width: 1920, height: 1080 }, {}, '?in=h:harbor:month', '1920 This month'], [{ width: 1440, height: 900 }, {}, '?in=h:harbor:month', '1440 This month'],
      [{ width: 390, height: 844 }, phone, '?in=i:sync-queue&at=i:sync-queue', 'phone 390 item'], [{ width: 320, height: 568 }, phone, '?in=i:e-sync&at=i:e-sync', 'phone 320 epic'],
    ]) {
      const p = await open5(vp, q, extra)
      const v = await look5(p)
      const faces = [...new Set(v.words.filter(t => t.role === 'otitle').map(t => t.id))]
      const info = await p.evaluate(ids => ids.map(id => ({ id, r: window.__zb.cardRect(id), quotes: window.__zb.quoteRects(id) })), faces)
      const bare = v.words.filter(t => t.role === 'oquotes' && !info.find(f => f.id === t.id).quotes.some(q => q[1] >= t.box[1] + t.box[3] - 1)).map(t => t.id)
      check(`R5 C2 ${name}: every "Where this comes from" heading has a quote under it`, bare.length === 0, bare.join(' | '))
      const loose = v.words.filter(t => t.role === 'omore' && t.box[1] + t.box[3] > (() => { const r = info.find(f => f.id === t.id).r; return Math.min(r[1] + r[3], v.H) })() - 4).map(t => `${t.id}: ${t.text}`)
      check(`R5 C2 ${name}: the quotes-in-the-details-panel line sits inside its card`, loose.length === 0, loose.join(' | '))
      /** The share of a card on the map, of as much of it as the map could hold. */
      const share = r => (Math.max(0, Math.min(r[0] + r[2], v.W) - Math.max(r[0], 0)) * Math.max(0, Math.min(r[1] + r[3], v.H) - Math.max(r[1], 0))) / (Math.min(r[2], v.W) * Math.min(r[3], v.H))
      const peek = info.filter(f => f.id !== v.sel && !v.here.includes(f.id)).filter(({ r }) => share(r) < 0.5).map(f => f.id)
      check(`R5 C2 ${name}: no neighbour less than half on the map shows its open face`, peek.length === 0, peek.join(' | '))
      const mute = v.cards.filter(c => c.box[2] >= 300 && c.box[3] >= 200 && share(c.box) >= 0.5 && !v.words.some(t => t.id === c.id && /title$/.test(t.role))).map(c => `${c.id} ${c.box.map(Math.round).join(',')}`)
      check(`R5 C2 ${name}: a large card mostly on the map is named`, mute.length === 0, mute.join(' | '))
      await p.context().close()
    }

    // C3: the selection's ring is drawn only around a card the map draws: an item inside a closed epic is ringed, dashed,
    // where it is drawn. (This month's landing on a phone opens its epics, read by width: round nine K2; the product's does not.)
    {
      const p = await open5({ width: 390, height: 844 }, '?in=p:harbor&at=i:sync-merge', phone)
      const ring = await p.evaluate(() => window.__zbRing())
      const drawn = !!ring && await p.evaluate(id => window.__zbCards().some(c => c.id === id), ring.id)
      check('R5 C3 phone 390: an item drawn nowhere is ringed where it is drawn, dashed', !!ring && drawn && ring.dashed && ring.id !== 'i:sync-merge', JSON.stringify(ring))
      await p.context().close()
      const d = await open5({ width: 1440, height: 900 }, '?in=i:e-sync&at=i:sync-retry')
      const box = await d.locator('#canvas').boundingBox()
      await d.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      for (let k = 0; k < 14; k++) { await d.mouse.wheel(0, 200); await d.waitForTimeout(80) }
      await rest5(d)
      const r2 = await d.evaluate(() => window.__zbRing()), sel = await d.evaluate(() => window.__zb.selected())
      const drawn2 = !!r2 && await d.evaluate(id => window.__zbCards().some(c => c.id === id), r2.id)
      check('R5 C3 1440: wheeled out with an item selected, its ring is dashed on the drawn card that holds it', sel === 'i:sync-retry' && drawn2 && r2.dashed && r2.id !== sel, `${sel}: ${JSON.stringify(r2)}`)
      await d.context().close()
    }

    // C4: a link's chip never lies inside a card other than the one its line leaves, is joined to its line by a leader when
    // slid away from it, is never dropped where its edge has room, and a narrow map names a "continues" line only for its epic.
    for (const [vp, extra, q, name] of [
      [{ width: 720, height: 450 }, {}, '?in=i:e-sync&at=i:e-sync', '200% epic'], [{ width: 390, height: 844 }, phone, '?in=i:sync-queue&at=i:sync-queue', 'phone 390 item'],
      [{ width: 1440, height: 900 }, {}, '?in=i:sync-queue&at=i:sync-queue', '1440 item'], [{ width: 1920, height: 1080 }, {}, '?in=i:e-sync&at=i:e-sync', '1920 epic'],
      [{ width: 390, height: 844 }, phone, '?in=h:harbor:week&at=h:harbor:week', 'phone 390 This week'], [{ width: 320, height: 568 }, phone, '?in=i:sync-queue&at=i:sync-queue', 'phone 320 item'],
    ]) {
      const p = await open5(vp, q, extra)
      const v = await look5(p)
      const inside = v.chips.filter(c => v.cards.some(b => b.id !== c.near && hit5([c.x, c.y, c.w, c.h], b.box))).map(c => c.text)
      check(`R5 C4 ${name}: no chip lies inside a card its line does not leave`, inside.length === 0, inside.join(' | '))
      // (Round twelve L1, L2: on a narrow map a chip docks beside the card its line leaves, joined by a tick; a stub sits in
      // that card with no line at all.)
      const far = v.chips.filter(c => { const nx = Math.min(c.x + c.w, Math.max(c.x, c.exit[0])), ny = Math.min(c.y + c.h, Math.max(c.y, c.exit[1])); return !c.stub && Math.hypot(nx - c.exit[0], ny - c.exit[1]) > 24 && !c.leader && !c.tick }).map(c => c.text)
      check(`R5 C4 ${name}: a chip slid away from its line is joined to it by a leader, or to its card by a tick`, far.length === 0, far.join(' | '))
      await p.context().close()
    }
    {
      const p = await open5({ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync')
      const chips = await p.evaluate(() => ({ texts: window.__zbChips().map(c => c.text), stubs: window.__zbStubs() }))
      check('R5 C4 1920 epic: every link leaving the map keeps its chip, none left a bare stub', chips.texts.length >= 1 && chips.stubs === 0, `${chips.texts.join(' | ')}; ${chips.stubs} stubs`)
      await p.context().close()
      const w = await open5({ width: 390, height: 844 }, '?in=h:harbor:week&at=h:harbor:week', phone)
      const wc = await w.evaluate(() => window.__zbChips().map(c => c.text))
      check('R5 C4 phone 390 This week selected: no "continues" chip for an epic not selected', wc.every(t => !t.startsWith('continues')), wc.join(' | '))
      await w.context().close()
    }

    // C5: a product's tally and its new material stay inside its header band.
    {
      const p = await open5({ width: 1440, height: 900 }, '?in=p:trailhead')
      const v = await look5(p), band = await p.evaluate(() => window.__zbBand('p:trailhead'))
      const out = v.words.filter(t => t.id === 'p:trailhead' && ['hfoot', 'halert'].includes(t.role) && t.box[1] + t.box[3] > band[1] + band[3] + 0.5).map(t => t.text)
      check('R5 C5 1440 Trailhead: the tally and "1 new source" stay inside the product\'s band', v.words.some(t => t.role === 'halert' && t.id === 'p:trailhead') && out.length === 0, `${out.join(' | ')}; band ${band.map(Math.round)}`)
      await p.context().close()
    }

    // C6: the cards of one column name themselves at one size.
    for (const [vp, extra, q, col, name] of [
      [{ width: 390, height: 844 }, phone, '?in=p:harbor&at=i:sync-merge', 'h:harbor:month', 'phone 390 This month in Harbor'], [{ width: 1440, height: 900 }, {}, '?in=h:harbor:month', 'h:harbor:month', '1440 This month'],
    ]) {
      const p = await open5(vp, q, extra)
      const kids = await p.evaluate(c => window.__zb.children(c).map(k => k.id), col)
      const names = (await look5(p)).words.filter(t => t.role === 'title' && kids.includes(t.id))
      check(`R5 C6 ${name}: every card's name in the column at one size`, names.length >= 2 && names.every(t => Math.abs(t.px - names[0].px) < 0.05), names.map(t => `${t.text.replace(/\n/g, ' ')}@${t.px.toFixed(1)}`).join(' | '))
      await p.context().close()
    }

    // C7: a column's window ("30 Nov–6 Dec") is drawn beside its name where the band has room for it.
    for (const [vp, extra, name] of [[{ width: 1440, height: 900 }, {}, '1440'], [{ width: 390, height: 844 }, phone, 'phone 390']]) {
      const p = await open5(vp, '?in=h:harbor:week', extra)
      const v = await look5(p)
      check(`R5 C7 ${name} This week: its window is drawn beside its name`, v.words.some(t => t.id === 'h:harbor:week' && t.role === 'hsub' && t.px >= 11), v.words.filter(t => t.id === 'h:harbor:week').map(t => `${t.role}:${t.text}@${t.px.toFixed(1)}`).join(' | '))
      await p.context().close()
    }

    // C8: three products on a portrait phone take its width, one across, their goals drawn.
    {
      const p = await open5({ width: 320, height: 568 }, '', phone)
      const v = await look5(p)
      const cards = await p.evaluate(() => window.__zb.children('').map(c => window.__zb.cardRect(c.id)))
      const goals = v.words.filter(t => t.role === 'goal')
      check('R5 C8 phone 320 portfolio: three products one across, each seven tenths of the map wide or more', cards.length === 3 && new Set(cards.map(r => Math.round(r[0]))).size === 1 && cards.every(r => r[2] >= 0.7 * v.W), cards.map(r => r.map(Math.round).join(',')).join(' | '))
      check('R5 C8 phone 320 portfolio: the products on the map show their goals', goals.length >= 2 && goals.every(t => t.px >= 10), goals.map(t => `${t.text}@${t.px.toFixed(1)}`).join(' | '))
      await p.context().close()
    }

    // C10: in flight a card's closed and open faces cross-fade through nothing: never both names at once.
    {
      const p = await open5({ width: 1440, height: 900 }, '?in=p:harbor')
      const r = await p.evaluate(() => window.__zb.cardRect('i:sync-queue')), box = await p.locator('#canvas').boundingBox()
      const frames = p.evaluate(() => new Promise(done => {
        const out = [], t0 = performance.now()
        const tick = () => { const w = window.__zbText(); if (w.some(t => t.alpha > 0.02 && t.alpha < 0.98)) out.push(w.filter(t => t.alpha > 0.02).map(t => [t.id, t.role])); if (performance.now() - t0 < 6000) requestAnimationFrame(tick); else done(out) }
        requestAnimationFrame(tick)
      }))
      await p.mouse.move(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2)
      for (let k = 0; k < 30; k++) { await p.mouse.wheel(0, -200); await p.waitForTimeout(150) }
      const seen = await frames
      const both = seen.flatMap(f => f.filter(([id, role]) => role === 'title' && f.some(([j, r2]) => j === id && (r2 === 'otitle' || r2 === 'htitle'))).map(([id]) => id))
      check('R5 C10 1440 wheeling into an item, no frame shows a card\'s closed and open names at once', seen.length >= 1 && both.length === 0, `${seen.length} frames mid-fade; both in ${[...new Set(both)].join(', ')}`)
      await p.context().close()
    }

    // C12: a neighbour whose cards could not be named stays closed: every card on the map, clear of its buttons, is named.
    {
      const p = await open5({ width: 390, height: 844 }, '?in=h:harbor:week', phone)
      await p.locator('#canvas').focus(); await p.keyboard.press('Escape'); await rest5(p)
      const v = await look5(p)
      const bare = v.cards.filter(c => c.box[2] >= 60 && !off5(c.box, v.W, v.H) && !v.huds.some(h => hit5(c.box, h)) && !v.words.some(t => t.id === c.id && /title$/.test(t.role))).map(c => `${c.id} ${c.box.map(Math.round).join(',')}`)
      check('R5 C12 phone 390 after Escape to Harbor: every card wholly on the map is named, none a wordless box', v.here.at(-1) === 'p:harbor' && bare.length === 0, `${v.here.join(' > ')}; ${bare.join(' | ')}`)
      await p.context().close()
    }
    // The twelve-team program, seeded into this server beside the samples: fifteen products.
    {
      const { execFileSync } = await import('node:child_process')
      if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    }
    {
      const p = await open4({ width: 1440, height: 900 }, '')
      const w = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5))
      const tallies = w.filter(t => t.role === 'foot'), alerts = w.filter(t => t.role === 'alert')
      check('C2 program 1440 portfolio: all fifteen tallies whole, new material beside or above them', tallies.length === 15 && tallies.every(t => /^\d+ of \d+ (items )?done$|^No items yet$/.test(t.text)) && alerts.length >= 10 && alerts.every(t => !t.text.includes('…')), `${tallies.map(t => t.text).join(' | ')}; ${alerts.map(t => t.text).join(' | ')}`)
      await p.context().close()
    }
    {
      const p = await open4({ width: 1440, height: 900 }, '?in=p:atlas-payments')
      const w = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5))
      const done = w.filter(t => t.role === 'hfoot')
      check('C2 program 1440 Atlas Payments: the product\'s tally and Done\'s count are whole', done.length >= 2 && done.every(t => !t.text.includes('…')) && done.some(t => /finished$/.test(t.text)), done.map(t => `${t.text}@${t.px.toFixed(1)}`).join(' | '))
      // C5: the program's product uses its card: its columns run across nine tenths of it, hung from its band, their cards'
      // names at 10.5 px or more and every card's foot drawn.
      const cols = await p.evaluate(() => window.__zb.children('p:atlas-payments').map(c => window.__zb.cardRect(c.id)))
      const prod = await p.evaluate(() => window.__zb.cardRect('p:atlas-payments'))
      const span = Math.max(...cols.map(r => r[0] + r[2])) - Math.min(...cols.map(r => r[0]))
      check('C5 program 1440 Atlas Payments: its columns run across nine tenths of the product', span >= 0.9 * prod[2], `${Math.round(span)} of ${Math.round(prod[2])} px`)
      const kids = await p.evaluate(() => window.__zb.children('p:atlas-payments').flatMap(c => window.__zb.children(c.id)))
      const names = w.filter(t => t.role === 'title'), feet = w.filter(t => t.role === 'foot')
      // A name longer than two lines wraps into its foot's room rather than be cut (round six C2).
      check('C5 program 1440 Atlas Payments: every card\'s name whole at 10.5 px or more, and its foot drawn under a name of two lines or fewer', names.length === kids.length && names.every(t => t.px >= 10.5 && !t.text.includes('…')) && names.filter(t => t.text.split('\n').length <= 2).every(t => feet.some(f => f.id === t.id)) && feet.length >= kids.length - 2, `${kids.length} cards, ${names.length} names (least ${Math.min(...names.map(t => t.px)).toFixed(1)} px), ${feet.length} feet`)
      await goalsAgree(p, 'program 1440 Atlas Payments')
      await p.context().close()
    }
    // C8, C11: fifteen products on a phone or a 200% map land with their names readable, two or three across, the grid as
    // wide as the map, later rows below to pan to; at 1440 they all land whole.
    // C6: a card at rest shows its closed face or its inside, never its face over wordless children: in the program's
    // This week at 1440, each card with cards inside is closed, or open with every card in it named.
    {
      const p = await open4({ width: 1440, height: 900 }, '?in=h:atlas-payments:week')
      const cards = await p.evaluate(() => window.__zb.children('h:atlas-payments:week').map(c => ({ ...c, inside: window.__zbInside(c.id), kids: window.__zb.children(c.id).map(k => k.title) })))
      const names = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && /title$/.test(t.role)).map(t => t.text.replace(/\n/g, ' ')))
      const holders = cards.filter(c => c.kids.length)
      check('C6 program 1440 This week: a card holding cards is closed, or open with each card in it named', holders.length >= 1 && holders.every(c => c.inside === 0 || (c.inside === 1 && c.kids.every(k => names.some(n => n.startsWith(k.slice(0, 10)))))), holders.map(c => `${c.title}: inside ${c.inside}`).join(' | '))
      await p.context().close()
    }
    {
      // C9: what is not drawn is not hovered or picked: a click on a closed card picks it, not a card inside it. (In This week
      // the epic is wide enough now to open, round seven C1; at the product's fit its epics are closed.)
      const p = await open4({ width: 1440, height: 900 }, '?in=p:atlas-payments')
      const holders = await p.evaluate(() => window.__zb.children('h:atlas-payments:month').filter(c => window.__zb.children(c.id).length).map(c => ({ ...c, inside: window.__zbInside(c.id) })))
      const closed = holders.find(c => c.inside === 0)
      const r = await p.evaluate(id => window.__zb.cardRect(id), closed?.id), box = await p.locator('#canvas').boundingBox()
      await p.mouse.click(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] * 0.6)
      await p.waitForFunction(() => window.__zb.settled())
      check('C9 program 1440 Atlas Payments: a click on a closed card selects it, not a card drawn nowhere inside it', (await p.evaluate(() => window.__zb.selected())) === closed.id, `${await p.evaluate(() => window.__zb.selected())} for ${closed.id}`)
      await p.context().close()
    }
    for (const [vp, extra, name, across, share] of [
      [{ width: 320, height: 568 }, phone, 'phone 320', [2], 0.8], [{ width: 390, height: 844 }, phone, 'phone 390', [2], 0.8],
      [{ width: 720, height: 450 }, {}, '200%', [2, 3], 0.8], [{ width: 1440, height: 900 }, {}, '1440', [3, 4, 5], 0.5],
    ]) {
      const p = await open4(vp, '', extra)
      const names = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'title'))
      const cards = await p.evaluate(() => window.__zb.children('').map(c => window.__zb.cardRect(c.id)))
      const cols = new Set(cards.map(r => Math.round(r[0]))).size
      const stageW = await p.evaluate(() => document.querySelector('#stage').getBoundingClientRect().width)
      const row = cards.filter(r => Math.abs(r[1] - cards[0][1]) < 1), span = Math.max(...row.map(r => r[0] + r[2])) - Math.min(...row.map(r => r[0]))
      check(`C8 ${name}: the portfolio lands with at least six product names, none under 12 px (a long name shrinks to fit its card)`, names.length >= 6 && names.every(t => t.px >= 12), names.map(t => `${t.text.replace(/\n/g, ' ')}@${t.px.toFixed(1)}`).join(' | '))
      check(`C8 ${name}: ${across.join(' or ')} products across`, across.includes(cols), `${cols} across`)
      check(`C8 ${name}: the grid's first row takes ${share * 100}% of the map's width or more`, span >= share * stageW, `${Math.round(span)} of ${Math.round(stageW)} px`)
      await p.context().close()
    }
    // The twelve-team program: words whole or not at all, one rule per card, and no wordless card wholly on the map
    // (round five C1, C12), on a phone, at 200% and at 1440.
    for (const [vp, extra, q, name] of [
      [{ width: 320, height: 568 }, phone, '', 'phone 320 program portfolio'], [{ width: 390, height: 844 }, phone, '?in=p:atlas-payments', 'phone 390 Atlas Payments'],
      [{ width: 720, height: 450 }, {}, '?in=p:atlas-payments', '200% Atlas Payments'], [{ width: 1440, height: 900 }, {}, '?in=h:atlas-payments:week', '1440 Atlas Payments This week'],
    ]) {
      const p = await open5(vp, q, extra)
      const v = await look5(p)
      const cut = v.words.filter(t => t.role !== 'chip' && off5(t.box, v.W, v.H)).map(t => t.text.replace(/\n/g, ' '))
      const has = (id, role) => v.words.some(t => t.id === id && t.role === role)
      const orphan = v.words.filter(t => (['foot', 'block', 'alert', 'goal', 'sub'].includes(t.role) && !has(t.id, 'title')) || (['hfoot', 'halert', 'hsub', 'hgoal'].includes(t.role) && !has(t.id, 'htitle'))).map(t => `${t.id}: ${t.text}`)
      const bare = v.cards.filter(c => c.box[2] >= 60 && !off5(c.box, v.W, v.H) && !v.huds.some(h => hit5(c.box, h)) && !v.words.some(t => t.id === c.id && /title$/.test(t.role))).map(c => `${c.id} ${c.box.map(Math.round).join(',')}`)
      check(`R5 C1 ${name}: no word is cut by the map's edge`, cut.length === 0, cut.join(' | '))
      check(`R5 C1 ${name}: a card whose name is not drawn draws none of its words`, orphan.length === 0, orphan.slice(0, 4).join(' | '))
      check(`R5 C12 ${name}: every card wholly on the map and clear of its buttons is named`, bare.length === 0, bare.slice(0, 4).join(' | '))
      const short = await cutShort5(p, v, v.huds)
      check(`R5 C1b ${name}: a card the edge or an overlay cuts draws no word cut short`, short.length === 0, short.slice(0, 4).join(' | '))
      await p.context().close()
    }
  }
  // ======== end round four canvas

  // ======== Round five camera (council K1-K9): the place holds, moves keep the overview, the first visit, phones, links, keys, chips
  {
    const open5 = async (viewport, q = '', { touch = false, dpr = 1, welcomed = true } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      if (welcomed) await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest5(p)
      return p
    }
    const rest5 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const at5 = async (p, id) => {
      const r = await p.evaluate(i => window.__zb.cardRect(i), id), box = await p.locator('#canvas').boundingBox()
      return { x: box.x + r[0] + r[2] / 2, y: box.y + r[1] + r[3] / 2, r }
    }

    // K1: wheeling in on a card, the place only ever goes deeper (no flip out to the portfolio and back); a drag holds it.
    for (const [vp, target] of [[{ width: 1440, height: 900 }, 'i:sync-queue'], [{ width: 1920, height: 1080 }, 'i:sync-queue'], [{ width: 1440, height: 900 }, 'atlas-payments']]) {
      const p = await open5(vp)
      let t = target
      if (t === 'atlas-payments') { const cols = await p.evaluate(() => window.__zb.children('p:atlas-payments')); t = (await p.evaluate(i => window.__zb.children(i), cols[0].id))[0].id }
      const seq = []
      for (let k = 0; k < 36; k++) {
        const c = await at5(p, t)
        await p.mouse.move(c.x, c.y); await p.mouse.wheel(0, -100); await rest5(p)
        seq.push(await p.evaluate(() => window.__zb.here()))
      }
      const shallower = seq.findIndex((h, k) => k > 0 && h.length < seq[k - 1].length)
      check(`K1 ${vp.width} wheel sweep on ${t}: the place never goes shallower while zooming in`, shallower < 0 && seq.at(-1).length >= 4, seq.map(h => h.length).join('') + (shallower >= 0 ? ` (${seq[shallower - 1].join('>')} then ${seq[shallower].join('>')})` : ''))
      await p.context().close()
    }
    {
      // Harbor gone into, then dragged 283 px so its right part runs under the dock: Harbor is still the place.
      const p = await open5({ width: 1440, height: 900 }, '?in=p:harbor')
      const c = await at5(p, 'p:harbor')
      await p.mouse.move(c.x, c.y)
      const before = await p.evaluate(() => window.__zb.here())
      await p.mouse.down(); await p.mouse.move(c.x + 140, c.y, { steps: 5 }); await p.mouse.move(c.x + 283, c.y, { steps: 5 }); await p.waitForTimeout(120); await p.mouse.up()
      await rest5(p)
      const after = await p.evaluate(() => window.__zb.here()), r = await p.evaluate(() => window.__zb.cardRect('p:harbor'))
      check('K1 1440: a 283 px drag in Harbor keeps Harbor the place', before.includes('p:harbor') && after.includes('p:harbor'), `${before.join('>')} then ${after.join('>')} at ${r.map(Math.round)}`)
      await p.context().close()
    }

    // K3: a move, Mark done or Reopen from the product's overview keeps the overview: the card glows where it went, at this zoom.
    {
      const p = await open5({ width: 1440, height: 900 }, '?in=p:harbor&at=i:dark-flash')
      const card = 'i:dark-flash'
      const state = () => p.evaluate(id => ({ z: window.__zb.zoom(), sel: window.__zb.selected(), here: window.__zb.here().at(-1), w: Math.round(window.__zb.cardRect(id)[2]) }), card)
      const z0 = (await state()).z
      const act = async (name, run) => {
        await run(); await p.waitForFunction(() => window.__zb.lit().length > 0, null, { timeout: 5000 }).catch(() => {}); await rest5(p)
        const s = await state(), whole = await wholeInClear(p, card)
        check(`K3 1440 Harbor overview, ${name}: the zoom is kept, the card selected and whole in the clear area, Harbor still the place`, Math.abs(Math.log(s.z / z0)) < 0.01 && s.sel === card && whole && s.here === 'p:harbor', `${JSON.stringify(s)} from zoom ${z0.toFixed(2)}, whole ${whole}`)
      }
      await act('moved to Later', () => p.locator('#details [data-act="move"]').selectOption('later'))
      await act('marked done', () => p.locator('#details [data-act="done"]').click())
      await act('reopened', () => p.locator('#details [data-act="reopen"]').click())
      await act('moved back to This week', () => p.locator('#details [data-act="move"]').selectOption('week'))
      await shot('K3-1440-overview-move')
      await p.context().close()
    }

    // K2: the first visit at 200% names every product drawn whole; the first key takes the line away and nothing moves
    // (round six K1: the line floats over the map and is never part of the fit). At 200% the map is under 600 px tall:
    // the line is not shown there.
    for (const [vp, opts, name, line] of [[{ width: 720, height: 450 }, { dpr: 2 }, '200%', false], [{ width: 1440, height: 900 }, {}, '1440', true], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, 'phone 390', true]]) {
      const p = await open5(vp, '', { ...opts, welcomed: false })
      const look = () => p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect()
        const names = window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'title').map(t => t.text.replace(/\n/g, ' '))
        const cards = window.__zb.children('').map(c => ({ title: c.title, r: window.__zb.cardRect(c.id) })).filter(c => c.r[0] >= 0 && c.r[1] >= 0 && c.r[0] + c.r[2] <= s.width && c.r[1] + c.r[3] <= s.height)
        return { whole: cards.length, unnamed: cards.filter(c => !names.includes(c.title)).map(c => c.title), top: Math.min(...window.__zb.children('').map(c => window.__zb.cardRect(c.id)[1])), z: window.__zb.zoom(), welcome: document.getElementById('welcome').getClientRects().length > 0 }
      })
      const first = await look()
      check(`K2 ${name} first visit: the line shows where the map is 600 px tall or more, and every product drawn whole is named`, first.welcome === line && first.whole >= 3 && !first.unnamed.length, JSON.stringify(first))
      await p.keyboard.press('Shift'); await p.waitForTimeout(400); await rest5(p)
      const after = await look()
      check(`K2 ${name}: the first key takes the line away and the portfolio stays exactly where it was, every whole product named`, !after.welcome && Math.abs(after.top - first.top) < 0.5 && Math.abs(after.z / first.z - 1) < 1e-6 && after.whole === first.whole && !after.unnamed.length, `${JSON.stringify(after)} from ${JSON.stringify(first)}`)
      await p.screenshot({ path: `${SHOTS}/K2-${name.replace(/[ %]/g, '')}-dismissed.png` })
      await p.context().close()
    }

    // K8: a chip is drawn over everything, so a click anywhere on its pill goes to the card it names, even where it lies
    // over a quote card (1440: the left end of "blocks: Retry sends…" over the first quote opened the transcript).
    for (const [vp, touch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
      const ends = []
      for (const where of ['left', 'middle', 'right']) {
        const p = await open5(vp, '?in=i:sync-queue', { touch })
        const chip = (await p.evaluate(() => window.__zb.chipRects())).find(c => c.id === 'i:sync-retry')
        const box = await p.locator('#canvas').boundingBox(), [x, y, w, h] = chip.box
        const at = { x: box.x + (where === 'left' ? x + 4 : where === 'middle' ? x + w / 2 : x + w - 4), y: box.y + y + h / 2 }
        if (touch) await p.touchscreen.tap(at.x, at.y); else await p.mouse.click(at.x, at.y)
        await rest5(p)
        ends.push(`${where}: ${await p.evaluate(() => window.__zb.selected())}, reader ${await p.evaluate(() => !document.getElementById('reader').hidden)}`)
        await p.context().close()
      }
      check(`K8 ${vp.width}: a click on either end or the middle of a chip goes to the card it names, never a quote under it`, ends.every(e => e.endsWith('i:sync-retry, reader false')), ends.join(' | '))
    }

    // K5: an epic or item lands with no more than 48 px of the band of the card holding it above it (1440: a 150 px slab).
    for (const vp of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
      for (const [id, parent] of [['i:e-sync', 'h:harbor:week'], ['i:sync-queue', 'i:e-sync'], ['i:dark-flash', 'h:harbor:week']]) {
        const p = await open5(vp, `?in=${id}`)
        const [b, r] = await p.evaluate(([c, q]) => [window.__zb.bandRect(q), window.__zb.cardRect(c)], [id, parent])
        const shown = Math.min(b[1] + b[3], r[1]) - Math.max(0, b[1])
        check(`K5 ${vp.width} ${id}: at most 48 px of ${parent}'s band shows above it, the card whole`, shown <= 48.5 && await wholeInClear(p, id), `band ${Math.round(shown)} px, card ${r.map(Math.round)}`)
        if (id === 'i:e-sync') await p.screenshot({ path: `${SHOTS}/K5-${vp.width}-epic.png` })
        await p.context().close()
      }
    }

    // K6: a link's `at` card is in sight: where the `in` place's landing cannot show it, it lands on the `at` card; where
    // it can, the place is the epic (320 too, its items wrapped to the map: round nine K3). The grip names the last crumb.
    for (const [vp, places] of [[{ width: 320, height: 568 }, ['i:e-sync']], [{ width: 390, height: 844 }, ['i:e-sync', 'i:sync-retry']], [{ width: 1440, height: 900 }, ['i:e-sync']]]) {
      const p = await open5(vp, '?in=i:e-sync&at=i:sync-retry', { touch: vp.width < 600 })
      const s = await p.evaluate(() => ({ sel: window.__zb.selected(), here: window.__zb.here().at(-1) }))
      check(`K6 ${vp.width} ?in=i:e-sync&at=i:sync-retry: the selected card is whole in the clear area, the place ${places.join(' or ')}`, s.sel === 'i:sync-retry' && places.includes(s.here) && await wholeInClear(p, 'i:sync-retry'), JSON.stringify(s))
      if (vp.width === 320) await p.screenshot({ path: `${SHOTS}/K6-320-in-at.png` })
      await p.context().close()
    }
    // (With `at` a card the epic's landing shows, the epic stays the place and the grip names the selection, as at 390.)
    for (const q of ['?in=i:e-sync']) {
      const p = await open5({ width: 320, height: 568 }, q, { touch: true })
      const words = await p.evaluate(() => [document.getElementById('grip-name').textContent.trim(), [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.textContent.trim()])
      check(`K6 320 ${q}: the grip names the card the last crumb names`, !!words[0] && words[0] === words[1], words.join(' | '))
      await p.context().close()
    }

    // K7: Ctrl+Z undoes your latest change and Ctrl+Shift+Z redoes it, from the map; Help lists them. ArrowDown from This
    // month selects nothing below it rather than Later beside it.
    {
      const p = await open5({ width: 1440, height: 900 }, '?in=p:harbor&at=i:dark-flash')
      const horizon = async () => (await api('/api/products/harbor')).items.find(i => i.id === 'dark-flash').horizon
      const was = await horizon()
      await p.locator('#details [data-act="move"]').selectOption('later'); await p.waitForFunction(() => window.__zb.lit().length > 0, null, { timeout: 5000 }).catch(() => {}); await rest5(p)
      const moved = await horizon()
      // Each key's change is a round trip to the server: wait for the horizon it should give (up to 5 s; a fixed 600 ms
      // read the old one under load, and the card left in Later failed every check after this one), then read it.
      const key = async (combo, want) => {
        await p.locator('#canvas').focus(); await p.keyboard.press(combo)
        for (const t0 = Date.now(); Date.now() - t0 < 5000 && (await horizon()) !== want;) await p.waitForTimeout(100)
        await rest5(p); return horizon()
      }
      const undone = await key('Control+z', was), redone = await key('Control+Shift+z', 'later'), again = await key('Control+z', was)
      check('K7 Ctrl+Z undoes your latest change, Ctrl+Shift+Z redoes it, Ctrl+Z undoes it again', moved === 'later' && undone === was && redone === 'later' && again === was, `${was} > ${moved} > ${undone} > ${redone} > ${again}`)
      await p.locator('#btn-help').click()
      const help = await p.locator('#dlg-help').innerText()
      check('K7 Help lists Ctrl+Z and Ctrl+Shift+Z', /Ctrl\s*Z\s*Undo your latest change/.test(help) && /Ctrl\s*Shift\s*Z\s*Redo the change you undid/.test(help), help.split('\n').filter(l => /Ctrl/.test(l)).join(' | '))
      await p.context().close()
    }
    {
      const p = await open5({ width: 1440, height: 900 }, '?in=p:harbor&at=h:harbor:month')
      await p.locator('#canvas').focus(); await p.keyboard.press('ArrowDown'); await rest5(p)
      const sel = await p.evaluate(() => window.__zb.selected())
      check('K7 ArrowDown from This month does not select Later, which is beside it', sel !== 'h:harbor:later', sel)
      await p.context().close()
    }

    // K4: on a phone with the sheet folded, the open item takes the map's clear height and shows both its quotes (or, where
    // an earlier check grew its summary, one and the line counting the other).
    for (const vp of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
      const p = await open5(vp, '?in=i:sync-queue', { touch: true })
      const s = await p.evaluate(() => ({ r: window.__zb.cardRect('i:sync-queue').map(Math.round), quotes: window.__zb.quoteRects('i:sync-queue').length, more: window.__zb.moreRects().length, h: document.getElementById('stage').clientHeight }))
      // (Round fourteen L2: a chip's room is 12 + 22 + 8 + 9 = 51 px, the chip 8 px off the ring as painted; at 44 it was 1 px off.)
      check(`K4 ${vp.width}: the open item runs down to a chip's room above the map's foot (no empty half map; round nine: Fit is off the map) and shows its quotes, whole in the clear area`, (s.quotes === 2 || (s.quotes === 1 && s.more === 1)) && s.r[1] + s.r[3] >= s.h - 51 - 2 && await wholeInClear(p, 'i:sync-queue'), JSON.stringify(s))
      await p.screenshot({ path: `${SHOTS}/K4-${vp.width}-item.png` })
      // Its lower part, past the epic holding it, is still the item: a wheel there stops at the item's ceiling.
      const box = await p.locator('#canvas').boundingBox(), w0 = s.r[2]
      await p.mouse.move(box.x + s.r[0] + s.r[2] / 2, box.y + s.r[1] + s.r[3] * 0.8)
      for (let k = 0; k < 6; k++) { await p.mouse.wheel(0, -300); await p.waitForTimeout(100) }
      await rest5(p)
      const w1 = (await p.evaluate(() => window.__zb.cardRect('i:sync-queue')))[2]
      check(`K4 ${vp.width}: a wheel over the tall item's lower part stops at the item's ceiling`, w1 <= Math.max(w0, 520) * 1.05, `${Math.round(w0)} then ${Math.round(w1)} px wide`)
      await p.goto(`${BASE}/?in=i:sync-queue`); await p.waitForFunction(() => window.__zb?.ready()); await rest5(p)
      await p.locator('#sheet-grip').click(); await p.waitForTimeout(400); await rest5(p)
      const open = await p.evaluate(() => ({ r: window.__zb.cardRect('i:sync-queue').map(Math.round), h: document.getElementById('stage').clientHeight }))
      check(`K4 ${vp.width}: with the sheet open the item is fitted whole to the map left above it`, await wholeInClear(p, 'i:sync-queue') && open.r[1] + open.r[3] <= open.h, JSON.stringify(open))
      await p.context().close()
    }

    // K9: on a phone, a tap on the open face's "N quotes in the details panel" line (drawn while the sheet is open and
    // the map short) brings the sheet's Details forward with focus on its first quote.
    for (const vp of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
      const p = await open5(vp, '?in=i:sync-queue', { touch: true })
      // The sheet opened on Changes: the tap brings Details forward.
      await p.locator('#sheet-grip').click(); await p.locator('#tab-log').click(); await p.waitForTimeout(400); await rest5(p)
      const more = (await p.evaluate(() => window.__zb.moreRects())).find(m => m.id === 'i:sync-queue')
      const box = await p.locator('#canvas').boundingBox()
      if (more) await p.touchscreen.tap(box.x + more.box[0] + more.box[2] / 2, box.y + more.box[1] + more.box[3] / 2)
      await p.waitForTimeout(500)
      const s = await p.evaluate(() => ({ open: document.getElementById('sheet-grip').getAttribute('aria-expanded'), tab: document.getElementById('dock').dataset.tab, focus: document.activeElement?.className, inDetails: !!document.activeElement?.closest('#details'), sel: window.__zb.selected() }))
      check(`K9 ${vp.width}: a tap on the "quotes in the details panel" line opens Details with focus on its first quote`, !!more && s.open === 'true' && s.tab === 'details' && s.focus === 'quote' && s.inDetails && s.sel === 'i:sync-queue', `${JSON.stringify(more)} ${JSON.stringify(s)}`)
      await p.screenshot({ path: `${SHOTS}/K9-${vp.width}-quotes.png` })
      await p.context().close()
    }
  }
  // ======== end round five camera

  // ======== Round six page (council P1-P5): the crumbs' row, the first-visit line, material to the reader, the change log
  {
    const open6 = async (viewport, q = '', { touch = false, dpr = 1, welcomed = true } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(w => {
        if (w) try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ }
        // Every size the stage takes from the first paint on.
        window.__stageSizes = []
        addEventListener('DOMContentLoaded', () => new ResizeObserver(es => { for (const e of es) window.__stageSizes.push([Math.round(e.contentRect.width), Math.round(e.contentRect.height)]) }).observe(document.getElementById('stage')))
      }, welcomed)
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest6(p)
      return p
    }
    const rest6 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const stageBox = p => p.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return [r.top, r.width, r.height].map(Math.round) })

    // P2: on the phone and 200% layouts the crumbs' row is there from the first paint, "Portfolio" at the top, so going
    // into a product and out again never changes the stage's size (a wheel notch or a pinch mid-way once jumped).
    for (const [vp, opts] of [[{ width: 390, height: 844 }, { touch: true, dpr: 2 }], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }], [{ width: 720, height: 450 }, { dpr: 2 }]]) {
      const p = await open6(vp, '', opts)
      const s0 = await stageBox(p)
      const crumb0 = await p.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].filter(b => b.offsetWidth).map(b => b.textContent))
      const r = await p.evaluate(() => window.__zb.cardRect('p:harbor')), box = await p.locator('#canvas').boundingBox()
      await p.mouse.dblclick(box.x + r[0] + r[2] / 2, box.y + r[1] + 10); await rest6(p)
      const s1 = await stageBox(p), here = await p.evaluate(() => window.__zb.here())
      await p.screenshot({ path: `${SHOTS}/P2-${vp.width}-in-harbor.png` })
      await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await rest6(p)
      const s2 = await stageBox(p), sizes = await p.evaluate(() => window.__stageSizes)
      check(`P2 ${vp.width}x${vp.height}: the crumbs' row shows "Portfolio" at the top`, crumb0.length === 1 && crumb0[0] === 'Portfolio', JSON.stringify(crumb0))
      check(`P2 ${vp.width}x${vp.height}: going into Harbor and out again never resizes the stage`, here.includes('p:harbor') && s1.join() === s0.join() && s2.join() === s0.join() && sizes.length === 1, `${here.join('>')}: ${s0} then ${s1} then ${s2}; sizes ${JSON.stringify(sizes)}`)
      await p.context().close()
    }

    // P1: the first-visit line floats over the map's top margin and is not one of its overlays (.float); on a map under
    // 600 px tall it is not shown at all, and a key there does not count as having seen it.
    for (const [vp, opts, shown, most] of [[{ width: 1440, height: 900 }, {}, true, 60], [{ width: 1920, height: 1080 }, {}, true, 60], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, true, 34], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }, false, 0], [{ width: 720, height: 450 }, { dpr: 2 }, false, 0]]) {
      const p = await open6(vp, '', { ...opts, welcomed: false })
      const look = () => p.evaluate(() => {
        const w = document.getElementById('welcome'), s = document.getElementById('stage').getBoundingClientRect(), r = w.getBoundingClientRect()
        return { float: w.classList.contains('float'), shown: w.getClientRects().length > 0, top: Math.round(r.top - s.top), bottom: Math.round(r.bottom - s.top), lines: Math.round((w.clientHeight - parseFloat(getComputedStyle(w).paddingTop) - parseFloat(getComputedStyle(w).paddingBottom)) / parseFloat(getComputedStyle(w).lineHeight)), map: Math.round(s.height), seen: localStorage.getItem('zb.welcomed') }
      })
      const s = await look()
      await p.screenshot({ path: `${SHOTS}/P1-${vp.width}-first-visit.png` })
      check(`P1 ${vp.width}x${vp.height}: the line ${shown ? `floats in the top ${most} px of the ${s.map} px map${vp.width < 700 ? ', one line' : ''}` : `is not shown over the ${s.map} px map`}`, s.float && s.shown === shown && (shown ? s.top >= 0 && s.bottom <= most && (vp.width >= 700 || s.lines === 1) : s.map < 600), JSON.stringify(s))
      await p.keyboard.press('Shift'); await p.waitForTimeout(200)
      const t = await look()
      check(`P1 ${vp.width}x${vp.height}: the first key ${shown ? 'takes the line away for good' : 'leaves the unseen line for a taller map'}`, !t.shown && t.seen === (shown ? '1' : null), JSON.stringify(t))
      await p.context().close()
    }

    // P3: Enter on a material result ("Planning call, 24 Nov") opens it in the reader; Close gives focus to its button in
    // Details' Material list, the whole row (its kind, date and pill) in sight above the panel's foot fade.
    for (const [vp, opts] of [[{ width: 1440, height: 900 }, {}], [{ width: 720, height: 450 }, { dpr: 2 }], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }]]) {
      const p = await open6(vp, '', opts)
      await p.locator('#btn-search').click()
      await p.locator('#search input').fill('planning call')
      const active = await p.evaluate(() => document.querySelector('#search li.on')?.getAttribute('aria-label'))
      await p.keyboard.press('Enter')
      await p.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).catch(() => {})
      await rest6(p)
      const reader = await p.evaluate(() => document.getElementById('reader').hidden ? null : document.getElementById('reader-title').textContent)
      await p.screenshot({ path: `${SHOTS}/P3-${vp.width}-reader.png` })
      await p.locator('#reader [data-act="close-reader"]').click()
      await p.waitForTimeout(200)
      const back = await p.evaluate(() => {
        const a = document.activeElement, row = a?.closest('li')?.getBoundingClientRect(), panel = document.getElementById('panel-details').getBoundingClientRect()
        return { focus: a?.matches('#details .sources button[data-source]') ? a.textContent : a?.id || a?.className, row: row && [row.top, row.bottom].map(Math.round), panel: [panel.top, panel.bottom].map(Math.round), vh: innerHeight, sheet: document.getElementById('sheet-grip').getAttribute('aria-expanded') }
      })
      await p.screenshot({ path: `${SHOTS}/P3-${vp.width}-closed.png` })
      check(`P3 ${vp.width}x${vp.height}: Enter on the material result opens it in the reader`, active?.startsWith('Planning call, 24 Nov, Material') && reader === 'Planning call, 24 Nov', `${active} / ${reader}`)
      check(`P3 ${vp.width}x${vp.height}: Close gives focus to its button in Details, the whole row in sight`, back.focus === 'Planning call, 24 Nov' && !!back.row && back.row[0] >= back.panel[0] && back.row[1] <= back.panel[1] - 24 && back.panel[1] <= back.vh && (vp.width >= 700 || back.sheet === 'true'), JSON.stringify(back))
      await p.context().close()
    }
  }
  // ======== end round six page

  // ======== Round seven page (council P1-P6): word diffs that never run together, the notice after Drop and Mark done,
  // the undone row in sight, focus back to More, the folded sheet's grip, and nits. Holds for whatever state the suite's
  // earlier steps leave Harbor in: each check picks an open item and puts it back as it was.
  {
    const errors7 = errors.length
    const open7 = async (viewport, q = '', { touch = false, dpr = 1, welcomed = true } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      if (welcomed) await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest7(p)
      return p
    }
    const rest7 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    /** An open item in Harbor with no items of its own, in This week where there is one. */
    const looseItem = async () => {
      const st = await api('/api/products/harbor')
      const open = st.items.filter(i => i.status === 'open' && i.kind === 'item')
      return open.find(i => i.horizon === 'week') ?? open[0]
    }
    const lastSeq = async () => (await api('/api/products/harbor')).changes.at(-1)?.seq ?? 0
    /**
     * The log row of the change with these words made after change `since`, found by its number: the log may hold older
     * rows with the same words (the same item marked done and undone before).
     */
    const rowAfter = async (p, reason, since) => {
      let c
      for (let k = 0; k < 100 && !c; k++) { c = (await api('/api/products/harbor')).changes.find(x => x.seq > since && x.reason === reason); if (!c) await p.waitForTimeout(100) }
      const row = p.locator(`#log li.change[data-seq="${c?.seq}"]`)
      await row.waitFor({ state: 'attached' })
      return { row, seq: c.seq }
    }

    // P1: Mark done's row reads "status open → done": the removed word, a thin-spaced arrow (heard as "to"), the added
    // word, never "opendone". Undone, the row strikes its title only; its diff is quiet but not struck.
    {
      const it = await looseItem()
      const p = await open7({ width: 1440, height: 900 }, `?in=i:${it.id}&at=i:${it.id}`)
      const since = await lastSeq()
      await p.locator('#details [data-act="done"]').click()
      const { row, seq } = await rowAfter(p, `Marked "${it.title}" done`, since)
      await rest7(p)
      const d = await row.evaluate(r => {
        const li = [...r.querySelectorAll('.diff li')].find(l => l.querySelector('.to')), box = e => e.getBoundingClientRect()
        if (!li) return null
        const del = li.querySelector('del'), to = li.querySelector('.to'), ins = li.querySelector('ins')
        return { seen: li.innerText, arrow: to.querySelector('[aria-hidden="true"]')?.textContent, heard: getComputedStyle(to, '::before').content, line: Math.round(box(del).top) === Math.round(box(ins).top), order: [...li.children].map(e => e.localName), gaps: [box(to).left - box(del).right, box(ins).left - box(to).right].map(Math.round), arrowW: Math.round(box(to).width), delOpacity: getComputedStyle(del).opacity }
      })
      await p.screenshot({ path: `${SHOTS}/R7-P1-1440-done-row.png`, clip: await row.boundingBox() })
      check('R7 P1 Mark done\'s row reads "open → done": an arrow between the words, heard as "to", the removed word at 60%', !!d && /status open → done$/.test(d.seen) && d.arrow === ' → ' && d.heard === '" to "' && d.line && d.order.join() === 'del,span,ins' && d.gaps.every(g => g >= 0) && d.arrowW >= 10 && d.delOpacity === '0.6', JSON.stringify(d))
      await row.locator('[data-act="undo"]').click()
      const undone = p.locator(`#log li.change.undone[data-seq="${seq}"]`)
      await undone.waitFor(); await rest7(p)
      const u = await undone.evaluate(r => {
        const line = e => getComputedStyle(e).textDecorationLine
        return { title: line(r.querySelector('.reason > span:first-child')), reason: line(r.querySelector('.reason')), state: line(r.querySelector('.reason .state')), diff: line(r.querySelector('.diff')), lines: [...r.querySelectorAll('.diff li')].map(line) }
      })
      await p.screenshot({ path: `${SHOTS}/R7-P1-1440-undone-row.png`, clip: await undone.boundingBox() })
      check('R7 P1 an undone row strikes its title only; its diff is muted, not struck', u.title === 'line-through' && u.reason === 'none' && u.state === 'none' && u.diff === 'none' && u.lines.every(l => l === 'none'), JSON.stringify(u))
      await p.context().close()
    }

    // P3: Drop (8 px from Mark done) and Mark done each say what they did over the map for five seconds, with an Undo that
    // undoes that change; the notice floats over the map's foot, clear of the minimap, the map buttons and the dock.
    const status = async id => (await api('/api/products/harbor')).items.find(i => i.id === id).status
    const noteBox = p => p.evaluate(() => {
      const n = document.getElementById('undo-note'), box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }
      const shown = !n.hidden && n.getClientRects().length > 0, b = box(n), s = box(document.getElementById('stage'))
      const hit = ['minimap', 'zoomctl', 'dock'].filter(id => { const e = document.getElementById(id); if (!e.getClientRects().length) return false; const o = box(e); return o[2] > o[0] && o[0] < b[2] && b[0] < o[2] && o[1] < b[3] && b[1] < o[3] })
      return { shown, text: n.innerText.replace(/\s+/g, ' ').trim(), float: n.classList.contains('float'), inStage: b[0] >= s[0] && b[2] <= s[2] && b[1] >= s[1] && b[3] <= s[3], hit, button: Math.round(n.querySelector('button')?.getBoundingClientRect().height ?? 0), sheet: document.getElementById('dock').classList.contains('open'), home: n.parentElement.id }
    })
    for (const [vp, opts] of [[{ width: 1440, height: 900 }, {}], [{ width: 1920, height: 1080 }, {}], [{ width: 720, height: 450 }, { dpr: 2 }], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }]]) {
      const it = await looseItem()
      const p = await open7(vp, `?in=i:${it.id}&at=i:${it.id}`, opts)
      const tap = async sel => { if (vp.width < 700 && !(await p.locator(sel).isVisible())) { await p.locator('#sheet-grip').click(); await p.waitForTimeout(250) } await p.locator(sel).click() }
      await tap('#details [data-act="drop"]')
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden)
      // The keyboard on its Undo holds the notice while the landing settles and it is measured (a loaded run takes over 5 s).
      await p.locator('#undo-note [data-act="undo-note"]').focus()
      await rest7(p)
      const n = await noteBox(p)
      await p.screenshot({ path: `${SHOTS}/R7-P3-${vp.width}-dropped.png` })
      const want = `Dropped "${[...it.title].length > 48 ? '' : it.title}`
      // Round ten L5: on a phone whose sheet was opened to reach Drop, the notice sits in the sheet, off the map.
      const where = vp.width < 700 && n.sheet ? n.home === 'dock' && !n.inStage : n.inStage && n.hit.length === 0
      check(`R7 P3 ${vp.width}x${vp.height}: Drop says 'Dropped "…" Undo' (no "·" before its button: round fifteen N5) over the map (in an open phone sheet), clear of the minimap, map buttons and dock`, n.shown && n.text.startsWith(want) && n.text.endsWith('" Undo') && n.float && where && n.button >= (vp.width < 700 ? 44 : 32) && (await status(it.id)) === 'dropped', JSON.stringify(n))
      await p.locator('#undo-note [data-act="undo-note"]').click()
      // Round nine P2: the notice then offers the Redo, never the Undo again.
      await p.waitForFunction(() => document.getElementById('undo-note').innerText.trim().endsWith('Redo'))
      await rest7(p)
      const after = await noteBox(p)
      check(`R7 P3 + R9 P2 ${vp.width}x${vp.height}: the notice's Undo undoes the drop and the notice says 'Undone: dropped "…" Redo' (no "·": round fifteen N5)`, (await status(it.id)) === 'open' && after.shown && after.text.startsWith('Undone: dropped "') && after.text.endsWith('" Redo'), `${await status(it.id)} ${JSON.stringify(after)}`)
      await p.context().close()
    }
    {
      const it = await looseItem()
      const p = await open7({ width: 1440, height: 900 }, `?in=i:${it.id}&at=i:${it.id}`)
      await p.locator('#details [data-act="done"]').click()
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden)
      const t0 = Date.now()
      const n = await noteBox(p)
      await p.screenshot({ path: `${SHOTS}/R7-P3-1440-marked-done.png` })
      await p.waitForTimeout(Math.max(0, 4200 - (Date.now() - t0)))
      const at4 = (await noteBox(p)).shown
      await p.waitForTimeout(Math.max(0, 5600 - (Date.now() - t0)))
      const at6 = (await noteBox(p)).shown
      check('R7 P3 Mark done says \'Marked done "…" Undo\' for five seconds, then goes', n.text === `Marked done "${it.title}" Undo` && at4 && !at6 && n.hit.length === 0, `${JSON.stringify(n)} at 4.2 s ${at4}, at 5.6 s ${at6}`)
      // A notice under the pointer waits for it to leave.
      await p.locator('#canvas').focus(); await p.keyboard.press('Control+z')
      await p.waitForFunction(() => document.querySelector('#details [data-act="done"]'))
      await rest7(p)
      await p.locator('#details [data-act="drop"]').click()
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden)
      await p.locator('#undo-note .what').hover()
      await p.waitForTimeout(6000)
      const held = (await noteBox(p)).shown
      await p.locator('#undo-note [data-act="undo-note"]').click()
      await p.waitForFunction(() => document.querySelector('#details [data-act="done"]'))
      check('R7 P3 the notice waits while the pointer is on it, and its Undo still undoes', held && (await status(it.id)) === 'open', `held ${held}, ${await status(it.id)}`)
      await p.context().close()
    }

    // P2: Undo from a row whose head the log has scrolled under its sticky "Changes in" heading brings the whole row
    // into view below the heading.
    for (const [vp, opts] of [[{ width: 1440, height: 900 }, {}], [{ width: 720, height: 450 }, { dpr: 2 }], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }]]) {
      const it = await looseItem()
      const p = await open7(vp, `?in=i:${it.id}&at=i:${it.id}`, opts)
      if (vp.width < 700) { await p.locator('#sheet-grip').click(); await p.waitForTimeout(250) }
      const since = await lastSeq()
      await p.locator('#details [data-act="done"]').click()
      const { row, seq } = await rowAfter(p, `Marked "${it.title}" done`, since)
      await rest7(p)
      if (vp.width < 700 || vp.height < 600) { await p.locator('#tab-log').click(); await p.waitForTimeout(200) }
      // The row's head under the heading: the log scrolled to the row's reason line.
      await row.evaluate(r => { const panel = document.getElementById('panel-log'); panel.scrollTop += r.querySelector('.reason').getBoundingClientRect().top - document.getElementById('log-title').getBoundingClientRect().top })
      await p.waitForTimeout(100)
      await row.locator('[data-act="undo"]').click()
      await p.locator(`#log li.change.undone[data-seq="${seq}"]`).waitFor(); await rest7(p)
      const s = await row.evaluate(r => {
        const b = r.getBoundingClientRect(), head = document.getElementById('log-title').getBoundingClientRect(), panel = document.getElementById('panel-log').getBoundingClientRect()
        const moved = [document.scrollingElement, document.querySelector('main'), document.getElementById('dock')].filter(e => e.scrollTop !== 0).map(e => e.localName)
        return { row: [b.top, b.bottom].map(Math.round), head: Math.round(head.bottom), panel: [panel.top, panel.bottom].map(Math.round), moved, focus: document.activeElement?.textContent }
      })
      await p.screenshot({ path: `${SHOTS}/R7-P2-${vp.width}-after-undo.png` })
      check(`R7 P2 ${vp.width}x${vp.height}: after Undo from a row the whole row is in view below the "Changes in" heading, only the log scrolled`, s.row[0] >= s.head && s.row[1] <= s.panel[1] && s.panel[0] > 0 && s.moved.length === 0, JSON.stringify(s))
      await p.context().close()
    }

    // P4: closing Add material or New product gives focus back to the button that opened it, or on a phone, where that
    // button sat in the More menu now closed, to More.
    for (const [vp, opts] of [[{ width: 1440, height: 900 }, {}], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }]]) {
      const p = await open7(vp, '?in=p:harbor', opts)
      const phone = vp.width < 700, got = []
      for (const [button, dlg, close] of [['#btn-material', '#dlg-material', 'Escape'], ['#btn-product', '#dlg-product', 'Cancel']]) {
        if (phone) await p.locator('#btn-more').click()
        await p.locator(button).click()
        await p.locator(dlg).waitFor()
        if (close === 'Escape') await p.keyboard.press('Escape')
        else await p.locator(`${dlg} button.quiet`).click()
        await p.locator(dlg).waitFor({ state: 'detached' })
        got.push(await p.evaluate(() => { const a = document.activeElement; return `${a?.id || a?.localName}${a?.checkVisibility() ? '' : ' (hidden)'}` }))
      }
      check(`R7 P4 ${vp.width}x${vp.height}: closing Add material (Escape) and New product (Cancel) gives focus to ${phone ? 'the visible More button' : 'the button that opened each'}`, got.join() === (phone ? 'btn-more,btn-more' : 'btn-material,btn-product'), got.join())
      await p.context().close()
    }

    // P5: a pinch that starts on the folded sheet's grip never zooms the page (it is the map's to take, K8): the folded
    // grip takes no browser gesture; open, the sheet scrolls as before.
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const p = await open7(vp, '?in=p:harbor', { touch: true, dpr: 2 })
      const cdp = await p.context().newCDPSession(p)
      const g = await p.locator('#sheet-grip').boundingBox(), cx = g.x + g.width / 2, cy = g.y + g.height / 2
      const folded = await p.evaluate(() => getComputedStyle(document.getElementById('sheet-grip')).touchAction)
      const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - half, y: cy, id: 1 }, { x: cx + half, y: cy, id: 2 }] })
      await touch('touchStart', 20)
      for (let h = 30; h <= 150; h += 10) { await touch('touchMove', h); await p.waitForTimeout(16) }
      await touch('touchEnd', 150); await p.waitForTimeout(300)
      const scale = await p.evaluate(() => visualViewport.scale)
      await p.touchscreen.tap(cx, cy); await p.waitForTimeout(250)
      const open = await p.evaluate(() => [document.getElementById('sheet-grip').getAttribute('aria-expanded'), getComputedStyle(document.getElementById('sheet-grip')).touchAction])
      check(`R7 P5 phone ${vp.width}: a pinch on the folded sheet's grip leaves the page unzoomed; the grip takes no browser gesture while folded`, folded === 'none' && scale === 1 && open.join() === 'true,auto', `folded ${folded}, page scale ${scale}, open ${open}`)
      await p.context().close()
    }

    // P6 nits. The first-visit line on a phone's portfolio sits clear of the cards under it, the twelve-team
    // program included; Help's Enter row says it opens an item's first quote; an epic's part names its home first.
    {
      const { execFileSync } = await import('node:child_process')
      if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
      const p = await open7({ width: 390, height: 844 }, '', { touch: true, dpr: 2, welcomed: false })
      const w = await p.evaluate(() => {
        const el = document.getElementById('welcome'), s = document.getElementById('stage').getBoundingClientRect(), r = el.getBoundingClientRect(), cs = getComputedStyle(el)
        const x0 = r.left - s.left, x1 = r.right - s.left, bottom = r.bottom - s.top
        const under = window.__zb.children('').map(c => window.__zb.cardRect(c.id)).filter(c => c && c[0] < x1 && c[0] + c[2] > x0 && c[1] + c[3] > bottom - 40)
        return { shown: el.getClientRects().length > 0, top: Math.round(r.top - s.top), gap: Math.round(Math.min(...under.map(c => c[1])) - bottom), n: under.length, font: cs.fontSize, pad: cs.padding }
      })
      await p.screenshot({ path: `${SHOTS}/R7-P6-390-first-visit-program.png` })
      // (Round sixteen F4: docked at the map's top under the crumb, 12 px or more clear of them; it was 4 px down and 4 clear.)
      check("R7 P6 phone 390 first visit: the line is docked at the map's top, 12 px or more clear of the cards under it, at 12 px", w.shown && w.top === 0 && w.gap >= 12 && w.n > 0 && w.font === '12px' && w.pad === '2px 12px', JSON.stringify(w))
      await p.context().close()
    }
    {
      const p = await open7({ width: 1440, height: 900 }, '?at=i:e-sync@month')
      const copy = await p.locator('#details .copy-part').innerText()
      await p.keyboard.press('?')
      const enter = await p.locator('#dlg-help dt.k', { hasText: /^Enter$/ }).evaluate(dt => dt.nextElementSibling.textContent)
      check('R7 P6 Help\'s Enter row says it opens a card\'s first quote too', enter === 'Go into the selected card, or open its first quote', enter)
      check('R7 P6 an epic\'s part reads "Epic in <home>, n of m here in <this horizon>"', /^Epic in This week, \d+ of \d+ here in This month$/.test(copy), copy)
      await p.context().close()
    }
    // P6: a Details heading that a search pick gave focus to shows no focus bar, as one a click did; one reached by keys
    // (Enter on a crumb) does. The reader's heading shows no ring as it opens.
    {
      const p = await open7({ width: 1440, height: 900 }, '?in=p:harbor')
      const look = () => p.evaluate(() => { const a = document.activeElement, s = getComputedStyle(a); return { on: a.matches('#details .title, #reader-title') ? a.id || 'details-title' : a.id || a.localName, outline: s.outlineStyle, bar: s.boxShadow !== 'none' } })
      await p.keyboard.press('Control+k'); await p.keyboard.type('sync you can trust'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await rest7(p)
      const searched = await look()
      await p.screenshot({ path: `${SHOTS}/R7-P6-1440-search-landed.png` })
      await p.locator('#details .quote').first().focus(); await p.keyboard.press('Enter'); await p.locator('#reader').waitFor(); await p.waitForTimeout(200)
      const reader = await look()
      await p.screenshot({ path: `${SHOTS}/R7-P6-1440-reader-open.png` })
      await p.locator('#reader [data-act="close-reader"]').click(); await p.waitForTimeout(200)
      await p.locator('#crumbs .crumb', { hasText: 'Harbor Notes' }).focus(); await p.keyboard.press('Enter'); await rest7(p)
      const keyed = await look()
      check('R7 P6 after a search lands the Details heading has focus and no focus bar; after Enter on a crumb it shows the bar', searched.on === 'details-title' && !searched.bar && searched.outline === 'none' && keyed.on === 'details-title' && keyed.bar && keyed.outline === 'none', `${JSON.stringify(searched)} ${JSON.stringify(keyed)}`)
      check('R7 P6 the reader opens with focus on its heading and no ring round it', reader.on === 'reader-title' && reader.outline === 'none' && !reader.bar, JSON.stringify(reader))
      await p.context().close()
    }
    check('R7 page: no page errors in these steps', errors.length === errors7, errors.slice(errors7, errors7 + 3).join(' | '))
  }
  // ======== end round seven page

  // ======== Round six camera (council K1-K8): the welcome line never changes the fit, no refit mid-gesture, the place
  // follows the zoom's anchor, landings, undo, Fit's name, links and keys. (The program is seeded above: fifteen products.)
  {
    const open6 = async (viewport, q = '', { touch = false, dpr = 1, welcomed = true } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      if (welcomed) await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest6(p)
      return p
    }
    const rest6 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const at6 = async (p, id) => {
      const r = await p.evaluate(i => window.__zb.cardRect(i), id), box = await p.locator('#canvas').boundingBox()
      return { x: box.x + r[0] + r[2] / 2, y: box.y + r[1] + r[3] / 2, r }
    }
    /** The portfolio as drawn: its zoom, its top row's top, the products drawn whole, those without a name or named under 12 px. */
    const portfolio6 = p => p.evaluate(() => {
      const s = document.getElementById('stage').getBoundingClientRect()
      const names = window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'title')
      const px = title => names.find(n => n.text.replace(/\n/g, ' ') === title)?.px ?? 0
      const cards = window.__zb.children('').map(c => ({ title: c.title, r: window.__zb.cardRect(c.id) })).filter(c => c.r[0] >= 0 && c.r[1] >= 0 && c.r[0] + c.r[2] <= s.width && c.r[1] + c.r[3] <= s.height)
      return { z: window.__zb.zoom(), top: Math.min(...window.__zb.children('').map(c => window.__zb.cardRect(c.id)[1])), whole: cards.length, unnamed: cards.filter(c => !px(c.title)).map(c => c.title), small: cards.filter(c => px(c.title) && px(c.title) < 12).map(c => `${c.title}@${px(c.title).toFixed(1)}`), welcome: document.getElementById('welcome').getClientRects().length > 0 }
    })

    // K1: a first visit is fitted exactly as a return visit (the line is no part of the fit); at 200% (fifteen products, three
    // rows whole under the reserved crumbs row) every product drawn whole is named, every name 12 px or more.
    for (const [vp, opts, name, least] of [[{ width: 720, height: 450 }, { dpr: 2 }, '200%', 9], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, 'phone 390', 12], [{ width: 320, height: 568 }, { touch: true }, 'phone 320', 8], [{ width: 1440, height: 900 }, {}, '1440', 15]]) {
      const back = await open6(vp, '', opts), again = await portfolio6(back)
      await back.context().close()
      const p = await open6(vp, '', { ...opts, welcomed: false }), first = await portfolio6(p)
      check(`R6 K1 program ${name}: the first visit is fitted as a return visit is, the line over it or not`, Math.abs(first.z / again.z - 1) < 1e-6 && Math.abs(first.top - again.top) < 0.5, `first ${JSON.stringify(first)}, again ${JSON.stringify(again)}`)
      check(`R6 K1 program ${name} first visit: ${least} or more products drawn whole, every one named at 12 px or more`, first.whole >= least && !first.unnamed.length && !first.small.length, JSON.stringify(first))
      await p.screenshot({ path: `${SHOTS}/R6-K1-${name.replace(/[ %]/g, '')}-first.png` })
      await p.context().close()
    }

    // K1: the first tap of a first visit selects the product under the finger (the line going at touch-down moves nothing).
    for (const [vp, id] of [[{ width: 390, height: 844 }, 'p:atlas-platform-core'], [{ width: 320, height: 568 }, 'p:atlas-platform-core'], [{ width: 320, height: 568 }, 'p:harbor']]) {
      const p = await open6(vp, '', { touch: true, dpr: 2, welcomed: false })
      const c = await at6(p, id)
      await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(400); await rest6(p)
      const s = await p.evaluate(() => ({ sel: window.__zb.selected(), welcome: document.getElementById('welcome').getClientRects().length > 0 }))
      check(`R6 K1 phone ${vp.width} first visit: the first tap on ${id} selects it`, s.sel === id && !s.welcome, JSON.stringify(s))
      await p.context().close()
    }

    // K1, K3: the stage shoved down 60 px while a finger is down (a row appearing above it) refits nothing: the card stays
    // under the finger at the same zoom, and the tap selects it.
    {
      const p = await open6({ width: 390, height: 844 }, '')
      const id = 'p:atlas-platform-core', c = await at6(p, id), z0 = await p.evaluate(() => window.__zb.zoom())
      await p.mouse.move(c.x, c.y); await p.mouse.down()
      await p.evaluate(() => { document.getElementById('stage').style.marginTop = '60px' })
      await p.waitForTimeout(200)
      const mid = await at6(p, id), z1 = await p.evaluate(() => window.__zb.zoom())
      await p.mouse.up(); await p.waitForTimeout(300); await rest6(p)
      const sel = await p.evaluate(() => window.__zb.selected())
      check('R6 K1 phone 390: the map shoved 60 px mid-press keeps the zoom and the card under the finger, and the tap selects it', Math.abs(z1 / z0 - 1) < 1e-9 && Math.abs(mid.y - c.y) < 1 && Math.abs(mid.x - c.x) < 1 && sel === id, `zoom ${z0} then ${z1}, card centre ${Math.round(c.y)} then ${Math.round(mid.y)}, selected ${sel}`)
      await p.context().close()
    }

    /** Shoves the map down by `px` on the page (a row appearing above it), or back up with 0. */
    const shove6 = (p, px) => p.evaluate(h => { document.getElementById('stage').style.marginTop = `${h}px` }, px)

    // K3: wheeling into Harbor at 200% while the map is shoved 24 px down between notches (the crumbs row appearing as
    // Harbor becomes the place): every notch zooms by the same step, the world point under the pointer stays under it.
    {
      const p = await open6({ width: 720, height: 450 }, '', { dpr: 2 })
      const c = await at6(p, 'p:harbor')
      await p.mouse.move(c.x, c.y)
      const point = () => p.evaluate(([x, y]) => { const b = document.getElementById('canvas').getBoundingClientRect(), r = window.__zb.cardRect('p:harbor'); return [(x - b.left - r[0]) / r[2], (y - b.top - r[1]) / r[3]] }, [c.x, c.y])
      // One burst of six notches, read 200 ms after the last: a narrow map rests on a landing only once the wheel has
      // stopped (round ten K1), so the steps are measured within the burst.
      const p0 = await point(), z0 = await p.evaluate(() => window.__zb.zoom())
      for (let k = 0; k < 6; k++) {
        await p.mouse.wheel(0, -100); await p.waitForTimeout(40)
        if (k === 2) await shove6(p, 24)
        if (k === 4) await shove6(p, 0)
      }
      await p.waitForTimeout(200)
      const p1 = await point(), step = Math.pow((await p.evaluate(() => window.__zb.zoom())) / z0, 1 / 6)
      check('R6 K3 200%: a map shoved mid-wheel leaves every notch the same step and the pointer on the same spot of Harbor', Math.abs(step / Math.exp(0.12) - 1) < 0.01 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 0.01, `step ${step.toFixed(4)}, spot ${p0.map(v => v.toFixed(3))} then ${p1.map(v => v.toFixed(3))}`)
      await p.context().close()
    }

    // K3: a phone pinch on Harbor while the map is shoved 44 px down: the point under the fingers stays under them, and
    // no frame of the pinch names another product.
    {
      const p = await open6({ width: 390, height: 844 }, '', { touch: true, dpr: 2 })
      const cdp = await p.context().newCDPSession(p)
      const c = await at6(p, 'p:harbor')
      const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c.x - half, y: c.y, id: 1 }, { x: c.x + half, y: c.y, id: 2 }] })
      const spot = () => p.evaluate(([x, y]) => { const b = document.getElementById('canvas').getBoundingClientRect(), r = window.__zb.cardRect('p:harbor'); return [(x - b.left - r[0]) / r[2], (y - b.top - r[1]) / r[3]] }, [c.x, c.y])
      const s0 = await spot(), places = new Set()
      await touch('touchStart', 20)
      for (let h = 25; h <= 90; h += 5) {
        await touch('touchMove', h); await p.waitForTimeout(16)
        if (h === 50) { await shove6(p, 44); await p.waitForTimeout(50) }
        for (const id of await p.evaluate(() => window.__zb.here())) if (id.startsWith('p:')) places.add(id)
      }
      const s1 = await spot()
      await touch('touchEnd', 90); await p.waitForTimeout(200)
      check('R6 K3 phone 390: a map shoved mid-pinch keeps the point under the fingers', Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) < 0.01, `spot ${s0.map(v => v.toFixed(3))} then ${s1.map(v => v.toFixed(3))}`)
      check('R6 K2 phone 390: no frame of a pinch on Harbor names another product the place', [...places].every(id => id === 'p:harbor'), [...places].join())
      await p.context().close()
    }

    // K2: the place follows the branch under the pointer, and a column is the place only once it spans half the clear width.
    /** The pointer's spot holds the place: the place's card contains it, and the place is half the clear width or more on screen. */
    const placeAt = (p, x, y) => p.evaluate(([x, y]) => {
      const b = document.getElementById('canvas').getBoundingClientRect(), here = window.__zb.here(), id = here.at(-1)
      if (!id) return { here, under: true, w: 0 }
      const r = window.__zb.cardRect(id), sx = x - b.left, sy = y - b.top
      return { here, under: sx >= r[0] && sy >= r[1] && sx <= r[0] + r[2] && sy <= r[1] + r[3], w: Math.min(r[0] + r[2], b.width) - Math.max(r[0], 0), stage: b.width, short: Math.min(b.width, b.height) }
    }, [x, y])
    {
      // Harbor whole at 1440, one notch with the pointer on This week: Harbor is still the place, not This month.
      const p = await open6({ width: 1440, height: 900 }, '?in=p:harbor')
      const c = await at6(p, 'h:harbor:week')
      await p.mouse.move(c.x, c.y); await p.mouse.wheel(0, -100); await rest6(p)
      const one = await placeAt(p, c.x, c.y)
      check('R6 K2 1440: Harbor whole, one notch on This week: Harbor is the place, not a column', one.here.at(-1) === 'p:harbor', JSON.stringify(one))
      await p.context().close()
    }
    for (const [vp, target, q] of [[{ width: 1440, height: 900 }, 'p:harbor', '?in=p:harbor'], [{ width: 1440, height: 900 }, 'i:sync-queue', '?in=p:harbor'], [{ width: 720, height: 450 }, 'p:harbor', ''], [{ width: 1920, height: 1080 }, 'i:sync-queue', '?in=p:harbor']]) {
      // Wheeling in with the pointer still: every place on the way holds the pointer, and none is a sliver of the map: it
      // spans 0.3 of the map's short side or more (round eleven K5: on a desktop a column is the place from 0.38 of it, or
      // from its landing's zoom, and holds to 0.3). (Into an item from Harbor's landing: from the portfolio the wheel goes
      // into Harbor and eases to its landing, round ten K8.)
      const p = await open6(vp, q, { dpr: vp.width === 720 ? 2 : 1 })
      const c = await at6(p, target)
      await p.mouse.move(c.x, c.y)
      const bad = []
      for (let k = 0; k < 24; k++) {
        await p.mouse.wheel(0, -100); await rest6(p)
        const s = await placeAt(p, c.x, c.y)
        if (!s.under || (s.here.length > 1 && s.w < 0.3 * s.short)) bad.push(`${k}:${s.here.at(-1)} ${Math.round(s.w)}px${s.under ? '' : ' not under the pointer'}`)
      }
      check(`R6 K2 ${vp.width} wheel on ${target} with the pointer still: every place holds the pointer and spans 0.3 of the map's short side or more`, !bad.length, bad.slice(0, 4).join(' | '))
      await p.context().close()
    }

    // K4: a link whose `at` is its `in` place agrees with itself: the place, the selection, the grip and the last crumb
    // name one card: the epic, which a link names outright at every size (round eight K2), never its first item.
    for (const [vp, q, want] of [[{ width: 320, height: 568 }, '?in=i:e-sync&at=i:e-sync', 'epic'], [{ width: 390, height: 844 }, '?in=i:e-sync&at=i:e-sync', 'epic'], [{ width: 320, height: 568 }, '?at=i:e-sync', 'epic']]) {
      const p = await open6(vp, q, { touch: true })
      const s = await p.evaluate(() => { const c = [...document.querySelectorAll('#crumbs .crumb')].at(-1); return { here: window.__zb.here().at(-1), sel: window.__zb.selected(), grip: document.getElementById('grip-name').innerText, crumb: c?.dataset.node, crumbText: c?.textContent } })
      const ok = 'i:e-sync'
      check(`R6 K4 ${vp.width} ${q}: place, selection, grip and crumb all name the ${want}`, s.here === ok && s.sel === ok && s.crumb === ok && s.grip === s.crumbText, JSON.stringify(s))
      await p.context().close()
    }

    // K5: going into This week (the first column) lands it at the clear area's left margin, not in the middle with the
    // map's left empty, and This month beside it shows (whole where zooming out a fifth fits it). A map that reads
    // products by width (200%) lands a column across it instead (round nine K2).
    for (const [vp, dpr] of [[{ width: 1440, height: 900 }, 1], [{ width: 1920, height: 1080 }, 1]]) {
      const p = await open6(vp, '?in=h:harbor:week', { dpr })
      const s = await p.evaluate(() => {
        const st = document.getElementById('stage').getBoundingClientRect(), m = document.getElementById('minimap').getBoundingClientRect()
        const left = m.width && m.left - st.left < st.width / 2 && m.bottom - st.top > 0 ? m.right - st.left + 8 : 0
        return { here: window.__zb.here().at(-1), week: window.__zb.cardRect('h:harbor:week').map(Math.round), left: Math.round(left) }
      })
      const month = await p.evaluate(() => { const r = window.__zb.cardRect('h:harbor:month'), w = document.getElementById('stage').clientWidth; return (Math.min(r[0] + r[2], w) - Math.max(r[0], 0)) / r[2] })
      await p.screenshot({ path: `${SHOTS}/R6-K5-${vp.width}-week.png` })
      check(`R6 K5 ${vp.width} ?in=h:harbor:week: This week at the clear area's left margin, This month begun beside it (whole where a fifth's zoom-out fits it: test/zoom/lead.test.ts)`, s.here === 'h:harbor:week' && s.week[0] >= s.left && s.week[0] <= s.left + 30 && month > 0.25 && await wholeInClear(p, 'h:harbor:week'), `${JSON.stringify(s)}, month shown ${month.toFixed(2)}`)
      await p.context().close()
    }

    // K6: an undo or redo of Mark done (Ctrl+Z, Ctrl+Shift+Z) follows the card as the Mark done itself did: from Harbor's
    // overview it stays there, and from This week it pans at that zoom; it never dives into the item.
    for (const [q, from] of [['?in=p:harbor&at=i:dark-flash', 'Harbor overview'], ['?in=h:harbor:week&at=i:dark-flash', 'This week']]) {
      const p = await open6({ width: 1440, height: 900 }, q)
      const card = 'i:dark-flash', z0 = await p.evaluate(() => window.__zb.zoom())
      const state = () => p.evaluate(id => ({ z: window.__zb.zoom(), sel: window.__zb.selected(), here: window.__zb.here().at(-1), done: window.__zb.children('d:harbor').some(c => c.id === id) }), card)
      const step = async (name, run, done) => {
        await run(); await p.waitForFunction(([id, d]) => window.__zb.children('d:harbor').some(c => c.id === id) === d, [card, done], { timeout: 5000 }).catch(() => {}); await rest6(p)
        const s = await state(), whole = await wholeInClear(p, card)
        check(`R6 K6 1440 ${from}, ${name}: the zoom is kept, the card selected and whole, the place not the item`, s.done === done && Math.abs(Math.log(s.z / z0)) < 0.01 && s.sel === card && whole && s.here !== card, `${JSON.stringify(s)} from zoom ${z0.toFixed(2)}, whole ${whole}`)
      }
      await step('Mark done', () => p.locator('#details [data-act="done"]').click(), true)
      await step('Ctrl+Z', async () => { await p.focus('#canvas'); await p.keyboard.press('Control+z') }, false)
      await step('Ctrl+Shift+Z', async () => { await p.focus('#canvas'); await p.keyboard.press('Control+Shift+z') }, true)
      await step('Ctrl+Z again', async () => { await p.focus('#canvas'); await p.keyboard.press('Control+z') }, false)
      await p.context().close()
    }

    // K8: a link naming a card that is not here says so; Enter on an open item opens its first quote in the reader.
    {
      const p = await open6({ width: 1440, height: 900 }, '?in=i:no-such-card')
      const s = await p.evaluate(() => ({ here: window.__zb.here(), notice: document.getElementById('notice').hidden ? null : document.getElementById('notice').textContent }))
      check('R6 K8 ?in=i:no-such-card: a notice says the link\'s card is not here, and the portfolio shows', s.here.join() === '' && /not here/.test(s.notice ?? ''), JSON.stringify(s))
      await p.context().close()
    }
    for (const [vp, touch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
      const p = await open6(vp, '?in=i:sync-queue&at=i:sync-queue', { touch })
      const quotes = (await p.evaluate(() => window.__zb.quoteRects('i:sync-queue'))).length
      await p.focus('#canvas'); await p.keyboard.press('Enter')
      await p.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).catch(() => {})
      const r = await p.evaluate(() => ({ open: !document.getElementById('reader').hidden, title: document.getElementById('reader-title')?.textContent, mark: document.querySelector('#reader mark, #reader .cited')?.textContent?.slice(0, 40) ?? null }))
      check(`R6 K8 ${vp.width}: Enter on the open item opens its first quote in the reader`, quotes > 0 && r.open && !!r.title, `${quotes} quotes drawn; ${JSON.stringify(r)}`)
      await p.context().close()
    }

    // K7: Fit is named for what it does: inside a product "Fit: the whole product in view", which lands on the product, whose
    // Fit then says "Fit: everything in view" (on a touch phone, "Fit product: ..." and "Fit all: ...": round seven K10).
    for (const [vp, q, touch, product, all] of [[{ width: 1440, height: 900 }, '?in=i:sync-queue', false, 'Fit', 'Fit'], [{ width: 390, height: 844 }, '?in=i:e-sync', true, 'Fit product', 'Fit all']]) {
      const p = await open6(vp, q, { touch })
      const label = () => p.locator('#zoom-fit').getAttribute('aria-label')
      const a = await label()
      await p.locator('#zoom-fit').click(); await rest6(p)
      const here = await p.evaluate(() => window.__zb.here().at(-1)), b = await label()
      check(`R6 K7 ${vp.width} ${q}: Fit says "the whole product in view", shows Harbor, then says "everything in view"`, a === `${product}: the whole product in view` && here === 'p:harbor' && b === `${all}: everything in view`, `${a} -> ${here}, ${b}`)
      await p.context().close()
    }
  }
  // ======== end round six camera

  // ======== Round seven camera (council K1-K10): a zoom ceiling everywhere, the item at its limit is the place, a
  // product link reopens the product, Enter on the current item, one wheel step, arrows across columns, undo framing,
  // a pinch on the grip, Fit's words. (The program is seeded above.)
  {
    const open7 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest7(p)
      return p
    }
    const rest7 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const at7 = async (p, id) => {
      const r = await p.evaluate(i => window.__zb.cardRect(i), id), box = await p.locator('#canvas').boundingBox()
      return { x: box.x + r[0] + r[2] / 2, y: box.y + r[1] + r[3] / 2, r, box }
    }
    /** Card names drawn on the stage at full strength. */
    const named7 = p => p.evaluate(() => {
      const s = document.getElementById('stage')
      return window.__zbText().filter(t => t.alpha > 0.5 && (t.role === 'title' || t.role === 'otitle') && t.box[0] + t.box[2] > 0 && t.box[1] + t.box[3] > 0 && t.box[0] < s.clientWidth && t.box[1] < s.clientHeight).length
    })
    /** Two fingers on the page `half` px either side of (x, y), spread to `to` and lifted. */
    const pinch7 = async (p, cdp, x, y, from, to) => {
      const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - half, y, id: 1 }, { x: x + half, y, id: 2 }] })
      await touch('touchStart', from)
      for (let k = 1; k <= 30; k++) { await touch('touchMove', from + ((to - from) * k) / 30); await p.waitForTimeout(8) }
      await touch('touchEnd', to); await p.waitForTimeout(300)
    }

    // K1: wheeling on in the gutter between This week and This month stops once the nearer column fills the stage, with
    // cards named on it; a phone's pinches stop at the ceiling too, and a pinch out past the portfolio eases back to its fit.
    {
      const p = await open7({ width: 1440, height: 900 }, '?in=p:harbor')
      const w = await at7(p, 'h:harbor:week'), m = await at7(p, 'h:harbor:month'), z0 = await p.evaluate(() => window.__zb.zoom())
      await p.mouse.move((w.box.x + w.r[0] + w.r[2] + m.box.x + m.r[0]) / 2, w.y)
      for (let k = 0; k < 60; k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(10) }
      await rest7(p)
      const s = await p.evaluate(() => ({ z: window.__zb.zoom(), stage: document.getElementById('stage').clientWidth, week: window.__zb.cardRect('h:harbor:week')[2], month: window.__zb.cardRect('h:harbor:month')[2] }))
      const names = await named7(p)
      await p.screenshot({ path: `${SHOTS}/R7-K1-gutter-1440.png` })
      check('R7 K1 1440: 60 notches in the gutter between This week and This month stop with a column 0.95 of the stage wide, cards named on it', s.z / z0 < 30 && Math.abs(Math.max(s.week, s.month) / (0.95 * s.stage) - 1) < 0.02 && names >= 2, `zoom x${(s.z / z0).toFixed(1)}, ${JSON.stringify(s)}, ${names} names`)
      await p.context().close()
    }
    {
      const p = await open7({ width: 390, height: 844 }, '', { touch: true, dpr: 2 })
      const cdp = await p.context().newCDPSession(p), fit = await p.evaluate(() => window.__zb.zoom())
      for (let k = 0; k < 4; k++) await pinch7(p, cdp, 195, 420, 20, 180)
      await rest7(p)
      const deep = await p.evaluate(() => window.__zb.zoom()), names = await named7(p)
      await p.screenshot({ path: `${SHOTS}/R7-K1-pinch-390.png` })
      check('R7 K1 phone 390: four pinches in stop at the ceiling with cards named on the stage', deep / fit < 40 && names >= 1, `zoom ${fit.toFixed(2)} to ${deep.toFixed(2)}, ${names} names`)
      for (let k = 0; k < 6; k++) await pinch7(p, cdp, 195, 420, 180, 20)
      await p.waitForTimeout(900); await rest7(p)
      const out = await p.evaluate(() => ({ z: window.__zb.zoom(), here: window.__zb.here().join() }))
      check('R7 K1 phone 390: a pinch out past the portfolio eases back to the portfolio\'s fit', Math.abs(out.z / fit - 1) < 0.01 && out.here === '', `fit ${fit.toFixed(3)}, rests at ${JSON.stringify(out)}`)
      await p.context().close()
    }

    // K2: wheeling into an item to its limit with the pointer near its far corner (the item cropped on two sides, half the
    // map's width shown) makes it the place: the crumbs, Details and Mark done are its own; a selection made first (the
    // epic, by its band) is kept. The item is the epic's first, whichever the suite's earlier steps leave there.
    // At 720 (a narrow map) the run from the epic rests on the item's landing, as its link frames it (round ten K2).
    for (const [vp, dpr, selectFirst, cropped] of [[{ width: 1440, height: 900 }, 1, false, true], [{ width: 720, height: 450 }, 2, false, false], [{ width: 1440, height: 900 }, 1, true, true]]) {
      const p = await open7(vp, '?in=i:e-sync', { dpr })
      const id = (await p.evaluate(() => window.__zb.children('i:e-sync')))[0].id, other = 'i:e-sync'
      // Deterministic selection first: the epic by its band, or the item clicked and let go with Escape (nothing selected).
      if (selectFirst) { const o = await at7(p, other); await p.mouse.click(o.box.x + o.r[0] + 40, o.box.y + o.r[1] + 12); await rest7(p) }
      else { const o = await at7(p, id); await p.mouse.click(o.x, o.y); await p.keyboard.press('Escape'); await rest7(p) }
      const sel0 = await p.evaluate(() => window.__zb.selected())
      const c = await at7(p, id)
      await p.mouse.move(c.box.x + c.r[0] + c.r[2] * 0.9, c.box.y + c.r[1] + c.r[3] * 0.9)
      for (let k = 0; k < 40; k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(10) }
      await rest7(p)
      const s = await p.evaluate(i => ({ here: window.__zb.here().at(-1), sel: window.__zb.selected(), crumb: [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.dataset.node, details: document.querySelector('#details .title')?.textContent, r: window.__zb.cardRect(i).map(Math.round), title: window.__zb.children('i:e-sync').find(c => c.id === i)?.title }), id)
      await p.screenshot({ path: `${SHOTS}/R7-K2-${vp.width}${selectFirst ? '-selected' : ''}.png` })
      if (selectFirst) check(`R7 K2 ${vp.width}: wheeled into ${id} to its limit with ${other} selected: the item is the place and the selection is kept`, s.here === id && s.crumb === id && sel0 === other && s.sel === other, JSON.stringify(s))
      else check(`R7 K2 ${vp.width}: wheeled into ${id} to its limit, ${cropped ? 'cropped' : 'resting on its landing'}: the item is the place, named by the crumbs and Details`, s.here === id && s.crumb === id && sel0 === null && s.sel === null && s.details === s.title && (s.r[0] < 0) === cropped, `${JSON.stringify(s)}, selected first ${sel0}`)
      await p.context().close()
    }

    // K3: a product found by search, and the address that writes, reopen the product whole: the address stays the
    // product's, and the view is the search's (on a phone the search opens the sheet, so the link is checked on its own).
    for (const [vp, opts] of [[{ width: 720, height: 450 }, { dpr: 2 }], [{ width: 1440, height: 900 }, {}]]) {
      const p = await open7(vp, '', opts)
      await p.locator('#btn-search').click(); await p.locator('#search input').fill('harbor notes'); await p.keyboard.press('Enter'); await rest7(p)
      const state = () => p.evaluate(() => ({ z: window.__zb.zoom(), here: window.__zb.here().at(-1), sel: window.__zb.selected(), url: decodeURIComponent(location.search) }))
      const found = await state()
      await p.reload(); await p.waitForFunction(() => window.__zb?.ready()); await rest7(p)
      const again = await state()
      await p.screenshot({ path: `${SHOTS}/R7-K3-${vp.width}-reloaded.png` })
      check(`R7 K3 ${vp.width}: Harbor found by search and reloaded from its address is Harbor whole, at the search's zoom, the address still ?at=p:harbor`, found.url === '?at=p:harbor' && again.url === found.url && again.here === 'p:harbor' && again.sel === 'p:harbor' && Math.abs(again.z / found.z - 1) < 0.01, `${JSON.stringify(found)} then ${JSON.stringify(again)}`)
      await p.context().close()
    }
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const p = await open7(vp, '?at=p:harbor', { touch: true, dpr: 2 })
      const s = await p.evaluate(() => ({ here: window.__zb.here().at(-1), sel: window.__zb.selected(), url: decodeURIComponent(location.search), harbor: window.__zb.cardRect('p:harbor').map(Math.round), w: document.getElementById('stage').clientWidth }))
      await p.screenshot({ path: `${SHOTS}/R7-K3-${vp.width}.png` })
      check(`R7 K3 phone ${vp.width}: ?at=p:harbor opens Harbor whole across the map, selected, and the address stays ?at=p:harbor`, s.here === 'p:harbor' && s.sel === 'p:harbor' && s.url === '?at=p:harbor' && s.harbor[0] >= 0 && s.harbor[0] + s.harbor[2] <= s.w, JSON.stringify(s))
      await p.context().close()
    }

    // K4: with nothing selected, Enter on the map works the place: on an open item, its first quote opens in the reader.
    for (const [vp, opts] of [[{ width: 1440, height: 900 }, {}], [{ width: 720, height: 450 }, { dpr: 2 }], [{ width: 390, height: 844 }, { touch: true }], [{ width: 320, height: 568 }, { touch: true }]]) {
      const p = await open7(vp, '?in=i:sync-queue', opts)
      const before = await p.evaluate(() => ({ sel: window.__zb.selected(), here: window.__zb.here().at(-1), quotes: window.__zb.quoteRects('i:sync-queue').length }))
      await p.focus('#canvas'); await p.keyboard.press('Enter')
      await p.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).catch(() => {})
      const r = await p.evaluate(() => ({ open: !document.getElementById('reader').hidden, title: document.getElementById('reader-title')?.textContent }))
      await p.screenshot({ path: `${SHOTS}/R7-K4-${vp.width}.png` })
      check(`R7 K4 ${vp.width} ?in=i:sync-queue, nothing selected: Enter opens the item's first quote in the reader`, before.sel === null && before.here === 'i:sync-queue' && before.quotes > 0 && r.open && !!r.title, `${JSON.stringify(before)} ${JSON.stringify(r)}`)
      await p.context().close()
    }

    // K9: Ctrl+Z and Ctrl+Shift+Z of a Mark done fold into the change's own log row, and focus goes to that row's button
    // (Redo after an undo, Undo after a redo), scrolled into view.
    {
      const p = await open7({ width: 1440, height: 900 }, '?in=h:harbor:week&at=i:dark-flash')
      const done = d => p.waitForFunction(dd => window.__zb.children('d:harbor').some(c => c.id === 'i:dark-flash') === dd, d, { timeout: 5000 })
      await p.locator('#details [data-act="done"]').click(); await done(true); await rest7(p)
      const focus = () => p.evaluate(() => {
        const a = document.activeElement, row = a?.closest('li[data-chain]'), log = document.getElementById('log').getBoundingClientRect(), r = a?.getBoundingClientRect()
        const latest = Math.max(...[...document.querySelectorAll('#log li[data-chain]')].flatMap(li => li.dataset.chain.split(' ').map(Number)))
        return { act: a?.dataset.act ?? a?.tagName, text: a?.textContent, chain: row?.dataset.chain ?? null, latest, inView: !!r && r.top >= log.top - 1 && r.bottom <= log.bottom + 1 }
      })
      await p.focus('#canvas'); await p.keyboard.press('Control+z'); await done(false); await rest7(p)
      const undone = await focus()
      check('R7 K9 Ctrl+Z of Mark done: focus on the folded row holding the undo, on its Redo, in view', undone.act === 'undo' && /redo/i.test(undone.text ?? '') && undone.chain?.split(' ').includes(String(undone.latest)) && undone.chain.split(' ').length >= 2 && undone.inView, JSON.stringify(undone))
      await p.focus('#canvas'); await p.keyboard.press('Control+Shift+z'); await done(true); await rest7(p)
      const redone = await focus()
      check('R7 K9 Ctrl+Shift+Z: focus on the same row, now on its Undo, in view', redone.act === 'undo' && /undo/i.test(redone.text ?? '') && redone.chain?.split(' ').includes(String(redone.latest)) && redone.chain.split(' ')[0] === undone.chain?.split(' ')[0] && redone.inView, JSON.stringify(redone))
      await p.screenshot({ path: `${SHOTS}/R7-K9-redone.png` })
      await p.keyboard.press('Control+z'); await done(false); await rest7(p)
      await p.context().close()
    }

    // K7: one wheel notch zooms the same step at 1440, 1920 and 200% (where the browser halves a notch's delta).
    {
      const steps = {}
      for (const [vp, dpr] of [[{ width: 1440, height: 900 }, 1], [{ width: 1920, height: 1080 }, 1], [{ width: 720, height: 450 }, 2]]) {
        const p = await open7(vp, '', { dpr })
        const c = await at7(p, 'p:harbor')
        await p.mouse.move(c.x, c.y)
        const z0 = await p.evaluate(() => window.__zb.zoom())
        // Read once the notches' zoom has eased in, before the rest: at 200% it then eases on to the nearest landing (round nine K1).
        for (let k = 0; k < 3; k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(40) }
        const eased = await p.evaluate(() => new Promise(done => { let last = 0; const f = () => { const z = window.__zb.zoom(); if (Math.abs(z / last - 1) < 1e-9) done(z); else { last = z; requestAnimationFrame(f) } }; requestAnimationFrame(f) }))
        steps[vp.width] = Math.pow(eased / z0, 1 / 3)
        await p.context().close()
      }
      const all = Object.values(steps)
      check('R7 K7: one wheel notch is the same step (about 1.13) at 1440, 1920 and 200%', all.every(s => Math.abs(s - 1.1275) < 0.005), JSON.stringify(steps))
    }

    // K6: Right from the last card of This week goes to This month's card at that height; Left comes back to This week;
    // Down from the last card stays in the column.
    {
      const p = await open7({ width: 1440, height: 900 }, '?in=p:harbor')
      const week = await p.evaluate(() => window.__zb.children('h:harbor:week').map(c => ({ id: c.id, r: window.__zb.cardRect(c.id) })).sort((a, b) => a.r[1] - b.r[1]))
      const last = week.at(-1), c = await at7(p, last.id)
      await p.mouse.click(c.x, c.y); await rest7(p); await p.focus('#canvas')
      const col = id => p.evaluate(i => { let a = i; while (a && !['h', 'd'].includes(a.split(':')[0])) a = window.__zbParent(a); return a }, id)
      const sel = () => p.evaluate(() => window.__zb.selected())
      await p.keyboard.press('ArrowDown'); await rest7(p)
      const down = await sel()
      await p.keyboard.press('ArrowRight'); await rest7(p)
      const right = await sel(), rightCol = await col(right)
      const rr = await p.evaluate(i => window.__zb.cardRect(i), right)
      await p.screenshot({ path: `${SHOTS}/R7-K6-right.png` })
      await p.keyboard.press('ArrowLeft'); await rest7(p)
      const left = await sel(), leftCol = await col(left)
      const overlap = rr[1] <= c.r[1] + c.r[3] && rr[1] + rr[3] >= c.r[1] || Math.abs(rr[1] + rr[3] / 2 - (c.r[1] + c.r[3] / 2)) < c.r[3] * 2
      check('R7 K6 1440 Harbor: Down from the last card of This week stays; Right goes to This month at that height; Left comes back to This week', down === last.id && rightCol === 'h:harbor:month' && overlap && leftCol === 'h:harbor:week', `last ${last.id}, down ${down}, right ${right} in ${rightCol} at y ${Math.round(rr[1])}, left ${left} in ${leftCol}`)
      await p.context().close()
    }

    // K5: Ctrl+Z of a Mark done made from the ?in=h:harbor:week landing comes back to that very framing, This week the place.
    for (const vp of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
      const p = await open7(vp, '?in=h:harbor:week&at=i:dark-flash')
      const view = () => p.evaluate(() => ({ ...window.__zb.view(), week: window.__zb.cardRect('h:harbor:week').map(Math.round), here: window.__zb.here().at(-1) }))
      const done = d => p.waitForFunction(dd => window.__zb.children('d:harbor').some(c => c.id === 'i:dark-flash') === dd, d, { timeout: 5000 })
      const v0 = await view()
      await p.locator('#details [data-act="done"]').click(); await done(true); await rest7(p)
      await p.focus('#canvas'); await p.keyboard.press('Control+z'); await done(false); await rest7(p)
      const v1 = await view()
      await p.screenshot({ path: `${SHOTS}/R7-K5-${vp.width}-undone.png` })
      check(`R7 K5 ${vp.width}: Ctrl+Z of Mark done from This week's landing comes back to that framing, This week the place`, v1.here === 'h:harbor:week' && v1.selected === 'i:dark-flash' && Math.abs(v1.z / v0.z - 1) < 0.001 && v1.week.every((x, k) => Math.abs(x - v0.week[k]) <= 1), `week ${v0.week} then ${v1.week}, here ${v1.here}`)
      await p.context().close()
    }

    // K8: two fingers spread on the folded sheet's grip zoom the map, not the page, and leave the sheet folded; a tap
    // on the grip still opens it.
    {
      const p = await open7({ width: 390, height: 844 }, '', { touch: true, dpr: 2 })
      const cdp = await p.context().newCDPSession(p), g = await p.locator('#sheet-grip').boundingBox(), z0 = await p.evaluate(() => window.__zb.zoom())
      await pinch7(p, cdp, 195, g.y + g.height / 2, 20, 150); await rest7(p)
      const s = await p.evaluate(() => ({ z: window.__zb.zoom(), scale: visualViewport.scale, open: document.getElementById('dock').classList.contains('open') }))
      await p.screenshot({ path: `${SHOTS}/R7-K8-grip-pinch-390.png` })
      check('R7 K8 phone 390: a pinch on the folded grip zooms the map, not the page, and the sheet stays folded', s.z / z0 > 1.5 && s.scale === 1 && !s.open, `zoom ${z0.toFixed(3)} -> ${JSON.stringify(s)}`)
      await p.locator('#sheet-grip').tap(); await p.waitForTimeout(300)
      check('R7 K8 phone 390: a tap on the grip still opens the sheet', await p.evaluate(() => document.getElementById('dock').classList.contains('open')))
      await p.context().close()
    }

    // K10: on a touch phone Fit's visible words say where it goes: "Fit product" from This week, then "Fit all" on the
    // product, and its accessible name begins with them; on a desktop it stays "Fit", its title saying where.
    for (const [vp, touch, product, all] of [[{ width: 390, height: 844 }, true, 'Fit product', 'Fit all'], [{ width: 320, height: 568 }, true, 'Fit product', 'Fit all'], [{ width: 1440, height: 900 }, false, 'Fit', 'Fit']]) {
      const p = await open7(vp, '?in=h:harbor:week', { touch, dpr: 2 })
      const fit = () => p.evaluate(() => { const b = document.getElementById('zoom-fit'), r = b.getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(); return { text: b.textContent, name: b.getAttribute('aria-label'), whole: b.scrollWidth <= b.clientWidth + 1 && r.left >= s.left && r.right <= s.right } })
      const a = await fit()
      await p.screenshot({ path: `${SHOTS}/R7-K10-${vp.width}-week.png` })
      await p.locator('#zoom-fit').click(); await rest7(p)
      const here = await p.evaluate(() => window.__zb.here().at(-1)), b = await fit()
      await p.screenshot({ path: `${SHOTS}/R7-K10-${vp.width}-product.png` })
      check(`R7 K10 ${vp.width}: Fit reads "${product}" in This week and "${all}" on Harbor, its name beginning with its words, the words whole on the button`, a.text === product && a.name.startsWith(`${product}:`) && here === 'p:harbor' && b.text === all && b.name.startsWith(`${all}:`) && a.whole && b.whole, `${JSON.stringify(a)} -> ${here} ${JSON.stringify(b)}`)
      if (touch) {
        // With the sheet open the map is short and Details names the card: Fit keeps to its 44 px corner.
        await p.locator('#sheet-grip').tap(); await p.waitForTimeout(400); await rest7(p)
        const c = await fit(), w = await p.evaluate(() => document.getElementById('zoom-fit').getBoundingClientRect().width)
        check(`R7 K10 ${vp.width}: with the sheet open Fit reads "Fit", 44 px wide`, c.text === 'Fit' && c.name.startsWith('Fit:') && Math.abs(w - 44) < 1, `${JSON.stringify(c)} ${w}px`)
      }
      await p.context().close()
    }
  }
  // ======== end round seven camera

  // ======== Round six canvas (council C1-C11): cut cards as one stack, one name size per column, windows, epic feet, the
  // ring over children, chips in gutters, phone neighbours, the program's phone portfolio, parent bands, open faces, glow
  {
    const open6 = async (viewport, q = '', { touch = false, dpr = 1, welcomed = true } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      if (welcomed) await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest6(p)
      return p
    }
    const rest6 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    const look6 = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect()
      return { W: s.width, H: s.height, words: window.__zbText().filter(t => t.alpha > 0.5), bars: window.__zbBars(), cards: window.__zbCards(), chips: window.__zbChips(), stubs: window.__zbStubs(), ring: window.__zbRing(), here: window.__zb.here(), sel: window.__zb.selected() }
    })
    const hit6 = (a, b, m = 0) => a[0] < b[0] + b[2] + m && b[0] < a[0] + a[2] + m && a[1] < b[1] + b[3] + m && b[1] < a[1] + a[3] + m
    const one = t => t.text.replace(/\n/g, ' / ')
    // These checks read the samples as they ship, with the program beside them: a fresh fake server on the same port, after
    // every block that changes the backlog has run.
    const server = children.find(c => c.spawnargs.includes('scripts/fake-server.mjs'))
    await new Promise(resolve => { server.removeAllListeners('exit'); server.once('exit', resolve); server.kill() })
    await start(['scripts/fake-server.mjs', String(API)], 'fake backlog server')
    const { execFileSync } = await import('node:child_process')
    execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // C1: a card is one stack, the map's edge or an overlay cutting it or not: its name first; its foot (and bar) only under
    // the name's last line, never larger than the name; a bar never without its name; a name never one word per line.
    /** What breaks the stack on a view: a foot over or larger than its name, a bar without a name or over a word. */
    const stack6 = v => {
      const bad = []
      for (const t of v.words.filter(w => ['foot', 'block', 'alert'].includes(w.role))) {
        const name = v.words.find(w => w.id === t.id && w.role === 'title')
        if (!name) bad.push(`${t.id}: ${one(t)} with no name`)
        else if (t.px > name.px + 0.05) bad.push(`${t.id}: ${one(t)} ${t.px.toFixed(1)} px under a ${name.px.toFixed(1)} px name`)
        else if (t.box[1] < name.box[1] + name.box[3] + 1) bad.push(`${t.id}: ${one(t)} at y ${Math.round(t.box[1])} over its name to ${Math.round(name.box[1] + name.box[3])}`)
      }
      for (const b of v.bars) {
        const name = v.words.find(w => w.id === b.id && w.role === 'title')
        if (!name) bad.push(`${b.id}: a bar with no name`)
        else if (v.words.some(w => w.id === b.id && hit6(w.box, b.box))) bad.push(`${b.id}: its bar crosses its words`)
      }
      for (const t of v.words.filter(w => w.role === 'title')) {
        const lines = t.text.split('\n')
        if (lines.length >= 3 && lines.every(l => !l.trim().includes(' '))) bad.push(`${t.id}: one word per line: ${one(t)}`)
      }
      return bad
    }
    for (const [vp, q, opt, name, sheet] of [
      [{ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync', {}, '1920 epic'],
      [{ width: 1440, height: 900 }, '?in=i:e-sync&at=i:e-sync', {}, '1440 epic'],
      [{ width: 720, height: 450 }, '?in=i:e-sync&at=i:e-sync', { dpr: 2 }, '200% epic'],
      [{ width: 720, height: 450 }, '?in=p:harbor', { dpr: 2 }, '200% Harbor'],
      [{ width: 390, height: 844 }, '?in=i:e-sync', { touch: true }, 'phone 390 epic, sheet open', true],
      [{ width: 320, height: 568 }, '', { touch: true }, 'phone 320 portfolio'], [{ width: 390, height: 844 }, '', { touch: true, dpr: 2, welcomed: false }, 'phone 390 program first visit'],
      [{ width: 1440, height: 900 }, '?in=p:atlas-payments', {}, '1440 Atlas Payments'], [{ width: 720, height: 450 }, '?in=p:atlas-payments', { dpr: 2 }, '200% Atlas Payments'],
    ]) {
      const p = await open6(vp, q, opt)
      if (sheet) { await p.locator('#sheet-grip').click(); await rest6(p) }
      const v = await look6(p)
      const bad = stack6(v)
      check(`R6 C1 ${name}: every card is one stack, its foot and bar under its name and never larger, no bar without a name`, bad.length === 0 && v.words.some(w => w.role === 'title' || w.role === 'otitle'), bad.slice(0, 4).join(' | '))
      await p.screenshot({ path: `${SHOTS}/R6-C1-${name.replace(/\W+/g, '-')}.png` })
      await p.context().close()
    }
    {
      // This week's landing on a desktop cuts This month at the dock: its middle card names itself in the part that shows.
      // (At 200% This week now lands across the map, This month below it: round nine K2.)
      const p = await open6({ width: 1440, height: 900 }, '?in=h:harbor:week', { dpr: 1 })
      const v = await look6(p)
      const t = v.words.find(w => w.id === 'i:tablet-crash' && w.role === 'title')
      check('R6 C1 1440 This week: the cut card "Cap the image cache on older tablets" shows its whole name',!!t && one(t).replace(/ \/ /g, ' ') === 'Cap the image cache on older tablets' && t.px >= 9.5, t ? `${one(t)}@${t.px.toFixed(1)}` : 'not drawn')
      await p.context().close()
    }

    // C6: a chip sits only in a gutter or the map's edge strip: never on a card (the one its line leaves included), an open
    // card's band or its edge; its whole name with a leader before a cut one; a stub still names its card under a tap. Round nine C6: on
    // a narrow map the epic landings select the queue: with nothing selected its link into This month's copy is the epic
    // continuing, with no chip.
    for (const [vp, q, opt, name] of [
      [{ width: 720, height: 450 }, '?in=i:sync-queue', { dpr: 2 }, '200% item'], [{ width: 720, height: 450 }, '?in=i:e-sync&at=i:sync-queue', { dpr: 2 }, '200% epic, the queue selected'],
      [{ width: 390, height: 844 }, '?in=i:sync-queue', { touch: true }, 'phone 390 item'], [{ width: 390, height: 844 }, '?in=i:e-sync&at=i:sync-queue', { touch: true }, 'phone 390 epic, the queue selected'],
      [{ width: 320, height: 568 }, '?in=i:sync-queue', { touch: true }, 'phone 320 item'], [{ width: 1440, height: 900 }, '?in=i:sync-queue', {}, '1440 item'],
      // (1440 This month had a chip only while This week's epic beside it was open with 12 px items: round ten F6 folds it,
      // and its link to This month's copy is the epic continuing, both ends on the map.)
      [{ width: 1440, height: 900 }, '?in=i:e-sync', {}, '1440 epic'], [{ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync', {}, '1920 epic'],
    ]) {
      const p = await open6(vp, q, opt)
      const v = await look6(p), frames = await p.evaluate(() => window.__zbFrames())
      // (Round eleven L1: on a narrow map a chip 12 px in docks on the card its line leaves, never on its words.)
      const narrow6 = v.W < 600
      const on = v.chips.filter(c => !c.stub).flatMap(c => [...v.cards.filter(b => !(narrow6 && b.id === c.near) && hit6([c.x, c.y, c.w, c.h], b.box)).map(b => `${c.text} on ${b.id}`), ...frames.filter(f => hit6([c.x, c.y, c.w, c.h], f)).map(f => `${c.text} on a band or edge at ${f.map(Math.round)}`), ...v.words.filter(w => w.role !== 'chip' && hit6([c.x, c.y, c.w, c.h], w.box)).map(w => `${c.text} on "${w.text}"`)])
      check(`R6 C6 ${name}: no chip lies on words, a card (but, on a narrow map, the one its line leaves), an open card's band or its edge`, on.length === 0 && v.chips.length >= 1, on.join(' | '))
      await p.screenshot({ path: `${SHOTS}/R6-C6-${name.replace(/\W+/g, '-')}.png` })
      if (name === 'phone 390 item') {
        const retry = v.chips.find(c => c.id === 'i:sync-retry')
        check('R6 C6 phone 390 item: the chip names "Retry sends with backoff" whole, joined to its line, not "Retry sen…"', !!retry && retry.text.replace(/\n/g, ' ') === 'blocks: Retry sends with backoff', retry?.text)
      }
      for (const s of v.chips.filter(c => c.stub).slice(0, 1)) {
        const box = await p.locator('#canvas').boundingBox(), at = [box.x + Math.max(2, s.x + s.w / 2), box.y + Math.max(2, s.y + s.h / 2)]
        await (opt.touch ? p.touchscreen.tap(...at) : p.mouse.click(...at)); await rest6(p)
        // (Round eleven L4: it goes to the link in Details, the card its line leaves selected, the named card the next tap.)
        const lit = await p.evaluate(() => [...document.querySelectorAll('#details ul.links button.found')].map(b => b.dataset.node))
        check(`R6 C6 ${name}: a tap on a link's stub selects the card its line leaves and lights the link to the card it names in Details`, (await p.evaluate(() => window.__zb.selected())) === s.near && lit.join() === s.id, `${s.near}/${s.id} -> ${await p.evaluate(() => window.__zb.selected())}, lit ${lit}`)
      }
      await p.context().close()
    }

    // C2: one name size per column or epic, open faces and closed ones alike: the largest every card in it fits whole at;
    // a name wraps (its foot left out) before it is cut short.
    for (const [vp, q, opt, name] of [
      [{ width: 1440, height: 900 }, '?in=p:harbor', {}, '1440 Harbor'], [{ width: 1920, height: 1080 }, '?in=p:harbor', {}, '1920 Harbor'],
      [{ width: 1440, height: 900 }, '?in=h:harbor:month', {}, '1440 This month'], [{ width: 1920, height: 1080 }, '?in=h:harbor:month', {}, '1920 This month'],
      [{ width: 720, height: 450 }, '?in=h:harbor:week', { dpr: 2 }, '200% This week'], [{ width: 1440, height: 900 }, '?in=p:atlas-payments', {}, '1440 Atlas Payments'],
      [{ width: 1920, height: 1080 }, '?in=p:atlas-payments', {}, '1920 Atlas Payments'],
    ]) {
      const p = await open6(vp, q, opt)
      const v = await look6(p)
      const names = v.words.filter(t => t.role === 'title' || t.role === 'otitle')
      const parents = await p.evaluate(ids => ids.map(id => window.__zbParent(id)), names.map(t => t.id))
      const groups = new Map()
      names.forEach((t, j) => { if (!t.id.startsWith('p:') && !t.id.startsWith('h:')) groups.set(parents[j], [...(groups.get(parents[j]) ?? []), t]) })
      const mixed = [...groups].filter(([, ts]) => ts.some(t => Math.abs(t.px - ts[0].px) > 0.1)).map(([g, ts]) => `${g}: ${ts.map(t => `${t.text.split('\n')[0]}@${t.px.toFixed(1)}`).join(', ')}`)
      check(`R6 C2 ${name}: every column's names are one size, open faces and closed alike`, mixed.length === 0 && groups.size >= 1, mixed.join(' | '))
      const cut = names.filter(t => t.text.includes('…')).map(one)
      check(`R6 C2 ${name}: no name is cut short with "…"`, cut.length === 0, cut.join(' | '))
      await p.context().close()
    }

    // C3: a column's date window shows beside its name wherever it fits at 11 px with 6 px clear of its name, at most 0.6 of
    // the name's size and 16 px in from the band's edge (round eight L7): beside a name under 18.4 px it is left to Details.
    // In a band too narrow for 16 px it sits as far in as the name does from the other edge.
    for (const [vp, name] of [[{ width: 1440, height: 900 }, '1440'], [{ width: 1920, height: 1080 }, '1920']]) {
      const p = await open6(vp, '?in=p:harbor')
      const v = await look6(p), band = await p.evaluate(() => window.__zbBand('h:harbor:week'))
      const t = v.words.find(w => w.id === 'h:harbor:week' && w.role === 'htitle'), s = v.words.find(w => w.id === 'h:harbor:week' && w.role === 'hsub')
      const shown = !!s && /^\d{1,2}( [A-Z][a-z]{2})?–\d{1,2} [A-Z][a-z]{2}$/.test(s.text) && s.px >= 11 && s.px <= 0.6 * t.px + 0.05 && s.box[0] - (t.box[0] + t.box[2]) >= 5.5 && band[0] + band[2] - (s.box[0] + s.box[2]) >= 6.5
      check(`R6 C3 ${name} Harbor: This week's band shows its window ("30 Nov–6 Dec") where 0.6 of its name is 11 px or more, clear of its name, 16 px from its edge where the band has room, else as far in as its name`, !!t && (0.6 * t.px < 11 - 0.05 ? !s : shown), s ? `${s.text}@${s.px.toFixed(1)} at ${s.box.map(Math.round)}, name ${t.px.toFixed(1)} to ${Math.round(t.box[0] + t.box[2])}, band to ${Math.round(band[0] + band[2])}` : `no window beside a ${t?.px.toFixed(1)} px name`)
      await p.context().close()
    }

    // C4: an epic's foot keeps its count on a short line; round nine C2: always "N of M done", only "· 3 elsewhere" drops.
    {
      const p = await open6({ width: 1440, height: 900 }, '?in=p:atlas-payments')
      const v = await look6(p)
      const feet = ['i:it-paym-e1', 'i:it-paym-e2'].map(id => v.words.find(t => t.id === id && t.role === 'foot')?.text ?? '')
      check('R6 C4 1440 Atlas Payments: the epics with items elsewhere count them as "N of M done", "· K elsewhere" where it fits', feet.every(t => /^\d+ of \d+ done( · \d+ elsewhere)?$/.test(t)), feet.join(' | '))
      await p.context().close()
    }

    // C9: an epic or item landing never opens under a wordless band: the strip of a parent's band on the map names it.
    for (const [vp, q, opt, name] of [
      [{ width: 1440, height: 900 }, '?in=i:sync-queue', {}, '1440 item'], [{ width: 1440, height: 900 }, '?in=i:e-sync', {}, '1440 epic'],
      [{ width: 1920, height: 1080 }, '?in=i:e-sync', {}, '1920 epic'], [{ width: 720, height: 450 }, '?in=i:e-sync', { dpr: 2 }, '200% epic'],
    ]) {
      const p = await open6(vp, q, opt)
      const v = await look6(p)
      const strips = await p.evaluate(ids => ids.map(id => [id, window.__zbBand(id)]), v.here.slice(1, -1))
      const shown = strips.filter(([, b]) => Math.min(b[1] + b[3], v.H) - Math.max(b[1], 0) >= 22)
      const bare = shown.filter(([id]) => !v.words.some(t => t.id === id && t.role === 'hparent' && t.px >= 12)).map(([id]) => id)
      check(`R6 C9 ${name}: every parent band strip on the map names its card`, shown.length >= 1 && bare.length === 0, `strips ${shown.map(([id, b]) => `${id} ${b.map(Math.round)}`).join(', ')}; bare ${bare.join(', ')}`)
      await p.screenshot({ path: `${SHOTS}/R6-C9-${name.replace(/\W+/g, '-')}.png` })
      await p.context().close()
    }

    // C10: an open face uses its room: where everything fits its words grow past the old 1.45 cap (name 35 px, quotes 21),
    // a phone's quotes read near 19 px, and a face with no quotes keeps its card's shape rather than stand two thirds empty.
    for (const [vp, q, opt, name, id, least] of [
      [{ width: 1920, height: 1080 }, '?in=i:sync-queue', {}, '1920 item', 'i:sync-queue', 24], [{ width: 1440, height: 900 }, '?in=i:sync-queue', {}, '1440 item', 'i:sync-queue', 23],
      [{ width: 390, height: 844 }, '?in=i:sync-queue', { touch: true }, 'phone 390 item', 'i:sync-queue', 18], [{ width: 320, height: 568 }, '?in=i:sync-retry', { touch: true }, 'phone 320 quote-less item', 'i:sync-retry', 15],
    ]) {
      const p = await open6(vp, q, opt)
      const v = await look6(p), card = await p.evaluate(i => window.__zb.cardRect(i), id)
      const mine = v.words.filter(t => t.id === id), body = mine.filter(t => /^(q\d+|osummary)$/.test(t.role))
      const low = Math.max(...mine.map(t => t.box[1] + t.box[3])), used = (low - card[1]) / card[3]
      check(`R6 C10 ${name}: its quotes or summary read at ${least} px or more and its words fill half its face or more`, body.length >= 1 && body.every(t => t.px >= least) && used >= 0.5, `${body.map(t => `${t.role}@${t.px.toFixed(1)}`).join(', ')}; words to ${Math.round(used * 100)}% of ${card.map(Math.round)}`)
      await p.screenshot({ path: `${SHOTS}/R6-C10-${name.replace(/\W+/g, '-')}.png` })
      await p.context().close()
    }

    // C11: Mark done glows the card it changed, not the whole product round it; the product's tally lights instead.
    {
      const p = await open6({ width: 1440, height: 900 }, '?in=p:harbor&at=i:export-menu')
      await p.locator('#details [data-act="done"]').click()
      await p.waitForFunction(() => window.__zb.lit().length > 0, null, { timeout: 5000 })
      await p.waitForTimeout(400)
      const g = await p.evaluate(() => ({ halos: window.__zbHalos(), lit: window.__zb.lit(), inside: window.__zbInside('p:harbor') }))
      check('R6 C11 1440 Mark done: the changed card glows, the open product round it does not', g.inside === 1 && g.halos.length >= 1 && !g.halos.includes('p:harbor'), JSON.stringify(g))
      await p.screenshot({ path: `${SHOTS}/R6-C11-mark-done.png` })
      await p.locator('#canvas').focus(); await p.keyboard.press('Control+z'); await rest6(p)
      await p.waitForFunction(() => window.__zb.settled())
      await p.context().close()
    }

    // C5: the selection's ring around a card drawn open runs under the cards inside it: at 320 the link lands on the epic
    // (round eight K2), selected and open, its first item wholly inside it, so no ring line can cross the item; where the
    // item reaches past the epic's foot, no white ring line crosses it between its quotes.
    {
      const p = await open6({ width: 320, height: 568 }, '?in=i:e-sync&at=i:e-sync', { touch: true })
      const box = await p.locator('#canvas').boundingBox()
      const [epic, item] = await p.evaluate(() => [window.__zb.cardRect('i:e-sync'), window.__zbCards().find(c => c.id === 'i:sync-queue')?.box])
      const y = epic[1] + epic[3] + 3
      const png = await p.screenshot({ clip: { x: box.x + item[0] + 40, y: box.y + y - 4, width: Math.max(1, item[2] - 80), height: 8 } })
      const white = await p.evaluate(async b64 => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
        const g = c.getContext('2d'); g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        let n = 0
        for (let k = 0; k < d.length; k += 4) if (d[k] > 215 && d[k + 1] > 215 && d[k + 2] > 215) n++
        return n
      }, png.toString('base64'))
      const ring = await p.evaluate(() => window.__zbRing())
      const across = item[1] < y && item[1] + item[3] > y
      check('R6 C5 320 epic link: the ring is the epic\'s, under its cards, never a white line across its first item', ring?.id === 'i:e-sync' && ring.under && (across ? white === 0 : item[1] >= epic[1] && item[1] + item[3] <= epic[1] + epic[3]), `ring ${JSON.stringify(ring)}, line at y ${Math.round(y)}, item ${item?.map(Math.round)}, ${white} white px`)
      await p.screenshot({ path: `${SHOTS}/R6-C5-320-ring.png` })
      await p.context().close()
    }

    // C8: the program's portfolio on a 390 phone fills the width, two across at about 153 px with every goal; at 200% every
    // product name on the map reads at 12 px or more.
    {
      const p = await open6({ width: 390, height: 844 }, '', { touch: true })
      const v = await look6(p)
      const prods = v.cards.filter(c => c.id.startsWith('p:'))
      // A card the sheet or Fit cuts may leave its goal to Details; every card whole above them shows it.
      const foot = await p.evaluate(() => { const s = document.getElementById('stage').getBoundingClientRect(), d = document.getElementById('dock').getBoundingClientRect(), f = document.getElementById('zoomctl').getBoundingClientRect(); return Math.min(d.top, f.top) - s.top })
      const whole = new Set(prods.filter(c => c.box[1] >= 0 && c.box[1] + c.box[3] <= foot).map(c => c.id))
      const named = v.words.filter(t => whole.has(t.id) && t.role === 'title'), goals = new Set(v.words.filter(t => t.role === 'goal').map(t => t.id))
      check('R6 C8 phone 390 program portfolio: products two across fill the width at 150 px or more, each whole one named with its goal', prods.length >= 12 && prods.every(c => c.box[2] >= 150) && named.length >= 8 && named.length === whole.size && named.every(t => goals.has(t.id)), `${prods.length} cards, least ${Math.round(Math.min(...prods.map(c => c.box[2])))} px wide; ${named.length} named, ${named.filter(t => !goals.has(t.id)).map(t => t.id).join(', ')} without a goal`)
      // A card Fit lies over at its corner keeps its layout and its name; only the words under Fit hide.
      const sheetTop = await p.evaluate(() => document.getElementById('dock').getBoundingClientRect().top - document.getElementById('stage').getBoundingClientRect().top)
      const bare = prods.filter(c => c.box[1] >= 0 && c.box[1] + 80 <= sheetTop && !v.words.some(t => t.id === c.id && t.role === 'title')).map(c => c.id)
      check('R6 C1 phone 390 program portfolio: every card with 80 px above the sheet is named, one under the corner of Fit too', bare.length === 0, bare.join(', '))
      await p.screenshot({ path: `${SHOTS}/R6-C8-390-portfolio.png` })
      await p.context().close()
    }
    {
      const p = await open6({ width: 720, height: 450 }, '', { dpr: 2 })
      const v = await look6(p)
      const named = v.words.filter(t => t.id.startsWith('p:') && t.role === 'title')
      check('R6 C8 200% program portfolio: every product name on the map is 12 px or more', named.length >= 9 && named.every(t => t.px >= 12), named.map(t => `${t.text.replace(/\n/g, ' ')}@${t.px.toFixed(1)}`).join(', '))
      await p.screenshot({ path: `${SHOTS}/R6-C8-200-portfolio.png` })
      await p.context().close()
    }

    // C7: on a phone, Escape from Harbor's week leaves every product on the map identifiable: a card opens only where its band
    // and the bands inside it carry their names, so no named item sits under a blank product or column band. (Harbor is
    // read by width there since round eight: its neighbours are below it, off the map.)
    {
      const p = await open6({ width: 390, height: 844 }, '?in=h:harbor:week', { touch: true })
      await p.locator('#canvas').focus(); await p.keyboard.press('Escape'); await rest6(p)
      const v = await look6(p)
      // The cards holding a drawn card are drawn open; each but the frames around the place carries its name on its band.
      const holders = await p.evaluate(ids => [...new Set(ids.map(id => window.__zbParent(id)).filter(Boolean))], v.cards.map(c => c.id))
      const open = holders.filter(id => !v.here.slice(0, -1).includes(id))
      const blank = open.filter(id => !v.words.some(t => t.id === id && t.role === 'htitle'))
      // A product holds columns, not cards: its id is a holder's holder (Harbor read by width shows only its columns' cards).
      const outer = await p.evaluate(ids => ids.map(id => window.__zbParent(id)).filter(Boolean), holders)
      const products = [...new Set(v.cards.map(c => c.id).concat(holders, outer))].filter(id => id.startsWith('p:'))
      const unnamed = products.filter(id => !v.words.some(t => t.id === id && (t.role === 'title' || t.role === 'htitle')))
      check('R6 C7 phone 390 Escape from Harbor\'s week: every neighbour product is named and no open band is blank', blank.length === 0 && unnamed.length === 0 && products.includes('p:harbor'), `open ${open.join(', ')}; blank ${blank.join(', ')}; unnamed ${unnamed.join(', ')}`)
      await p.screenshot({ path: `${SHOTS}/R6-C7-390-escape.png` })
      await p.context().close()
    }

    // A card cut to a sliver by the map's edge keeps its words in the part that shows: at 200% a search landing on Atlas
    // Platform Core drew Harbor Notes' name and goal, from the strip of Harbor left at the top, over Platform Core.
    for (const [vp, q, opt, name, find] of [
      [{ width: 720, height: 450 }, '', { dpr: 2 }, '200% program search', 'Atlas Platform Core'],
      [{ width: 390, height: 844 }, '', { touch: true }, 'phone 390 program search', 'Atlas Search'],
      [{ width: 320, height: 568 }, '', { touch: true }, 'phone 320 program search', 'Atlas Payments'],
    ]) {
      const p = await open6(vp, q, opt)
      await p.keyboard.press('/'); await p.locator('#search input').fill(find); await p.keyboard.press('Enter'); await rest6(p)
      await p.keyboard.press('Escape'); await rest6(p)
      const v = await look6(p)
      const faceWords = v.words.filter(t => ['title', 'goal', 'sub', 'foot', 'block', 'alert'].includes(t.role))
      const rects = await p.evaluate(ids => Object.fromEntries(ids.map(id => [id, window.__zb.cardRect(id)])), [...new Set(faceWords.map(t => t.id))])
      const out = faceWords.filter(t => { const r = rects[t.id]; return !r || t.box[0] < r[0] - 1 || t.box[1] < r[1] - 1 || t.box[0] + t.box[2] > r[0] + r[2] + 1 || t.box[1] + t.box[3] > r[1] + r[3] + 1 }).map(t => `${t.id}/${t.role}: ${one(t)}`)
      check(`R6 ${name}: every card's words lie inside the card`, out.length === 0 && faceWords.length >= 3, out.slice(0, 4).join(' | '))
      await p.screenshot({ path: `${SHOTS}/R6-sliver-${name.replace(/\W+/g, '-')}.png` })
      await p.context().close()
    }
  }
  // ======== end round six canvas

  // ======== Round seven canvas (council C1-C8): the place outshines its neighbours, closed names capped, open faces scaled
  // by one factor, chips never a bare dot, no stray rules at item landings, one count form, the portfolio grid, band rows
  // (Reads the samples and the program as round six canvas left them.)
  {
    const rest7 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    const open7 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest7(p)
      return p
    }
    const shot7 = (p, name) => p.screenshot({ path: `${SHOTS}/R7-${name.replace(/\W+/g, '-')}.png` })
    /**
     * The hierarchy on a view: every name outside the place (a card that neither is it, holds it nor lies inside it) no
     * larger than the place's own name and the names inside it; every closed face's name at most 40 px and no larger than
     * the name on the band of the open card holding it.
     */
    const hier7 = p => p.evaluate(() => {
      const P = window.__zb.here().at(-1) || ''
      const words = window.__zbText().filter(t => t.alpha > 0.5), parent = id => window.__zbParent(id)
      const up = id => { const out = []; for (let a = parent(id); a; a = parent(a)) out.push(a); return out }
      const names = words.filter(t => ['title', 'otitle', 'htitle'].includes(t.role)), f = t => `${t.id} ${t.role} ${t.px.toFixed(1)}`
      const bad = []
      if (P) {
        const own = names.filter(t => t.id === P).map(t => t.px), kids = names.filter(t => parent(t.id) === P).map(t => t.px)
        const cap = Math.min(...own, ...(kids.length ? [Math.max(...kids)] : [])), ownCap = Math.min(...own, ...(own.length ? [] : [cap]))
        const outside = id => id !== P && !up(id).includes(P) && !up(P).includes(id)
        // A peer of the place (a column beside the column that is the place, a product beside the product) is held to the
        // place's own name, so a row of columns reads at one size; any other neighbour to the names inside the place too.
        // Done is a column beside the horizons, named with their row (round nine C1).
        const kind = id => (id.startsWith('d:') ? 'h:' : id.slice(0, 2))
        const peer = id => parent(id) === parent(P) && /^[phd]:/.test(id) && kind(id) === kind(P)
        for (const t of names) { const c = peer(t.id) ? ownCap : cap; if (outside(t.id) && t.px > c + 0.1) bad.push(`${f(t)} over the place's ${c.toFixed(1)}`) }
      }
      for (const t of words.filter(w => w.role === 'title')) {
        const band = words.find(w => w.id === parent(t.id) && w.role === 'htitle')
        if (t.px > 40.05) bad.push(`${f(t)} over 40`)
        else if (band && t.px > band.px + 0.1) bad.push(`${f(t)} over its band's ${band.px.toFixed(1)}`)
      }
      return { P, bad, n: names.length }
    })

    // First the samples alone, on a fresh fake server: a face cut by the map's edge (Later wheeled into from the portfolio and
    // dragged 200 px) keeps its name over its body. Then the program is seeded beside them again for the rest.
    {
      // The live one: round six canvas already put a second one in place of the first.
      const server = children.findLast(c => c.spawnargs.includes('scripts/fake-server.mjs') && c.exitCode === null && !c.killed)
      await new Promise(resolve => { server.removeAllListeners('exit'); server.once('exit', resolve); server.kill() })
      children.splice(children.indexOf(server), 1)
      await start(['scripts/fake-server.mjs', String(API)], 'fake backlog server')
      const p = await open7({ width: 1440, height: 900 })
      const b = await p.locator('#canvas').boundingBox(), at = async id => { const r = await p.evaluate(i => window.__zb.cardRect(i), id); await p.mouse.move(b.x + r[0] + r[2] / 2, b.y + r[1] + r[3] / 2) }
      await at('p:harbor'); for (let k = 0; k < 6; k++) { await p.mouse.wheel(0, -200); await p.waitForTimeout(60) }
      await rest7(p)
      await at('h:harbor:later'); for (let k = 0; k < 4; k++) { await p.mouse.wheel(0, -200); await p.waitForTimeout(40) }
      await rest7(p)
      await p.mouse.move(b.x + 500, b.y + 500); await p.mouse.down(); await p.mouse.move(b.x + 300, b.y + 450, { steps: 10 }); await p.mouse.up(); await rest7(p)
      await faces7(p, '1440 Later wheeled into and dragged')
      await p.context().close()
      const { execFileSync } = await import('node:child_process')
      execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    }

    // C1: on epic landings the cut neighbour below never outshines the epic (1920: 45.4 px over a 40 px band and 25.9 px
    // children; 390: 22.6 over 16.5 and 13.3); a program quarter's epic is no poster over its column's name.
    for (const [vp, q, opt, name] of [
      [{ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync', {}, '1920 epic'], [{ width: 1440, height: 900 }, '?in=i:e-search&at=i:e-search', {}, '1440 three-up epic'],
      [{ width: 720, height: 450 }, '?in=i:e-sync&at=i:e-sync', { dpr: 2 }, '200% epic'], [{ width: 390, height: 844 }, '?in=i:e-sync&at=i:e-sync', { touch: true }, 'phone 390 epic'],
      [{ width: 320, height: 568 }, '?in=i:e-sync&at=i:e-sync', { touch: true }, 'phone 320 epic'], [{ width: 1440, height: 900 }, '?in=h:atlas-payments:2027-Q3', {}, '1440 program quarter'],
      [{ width: 1920, height: 1080 }, '', {}, '1920 program portfolio'], [{ width: 390, height: 844 }, '?in=i:tablet-crash', { touch: true }, 'phone 390 item'],
    ]) {
      const p = await open7(vp, q, opt)
      const h = await hier7(p)
      check(`R7 C1 ${name}: nothing outside the place is named larger than it, no closed name over 40 px or its band's`, h.bad.length === 0 && h.n >= 1, `${h.P}: ${h.bad.slice(0, 4).join(' | ')}`)
      await shot7(p, `C1-${name}`)
      await p.context().close()
    }
    {
      // Wheeling into Harbor at 200%: from the notch Harbor is the place, no neighbour is named larger than it, and no closed
      // name passes 40 px (Harbor stayed closed to notch 17 with a 38 px name while Trailhead the same size went to 49 px).
      // A rest after a few notches eases back to the portfolio's fit or on to Harbor's landing (round nine K1): each burst
      // of notches is wheeled from the fit, and the view checked where it rests.
      const p = await open7({ width: 720, height: 450 }, '', { dpr: 2 })
      const bad = [], places = new Set()
      for (let k = 1; k <= 22; k += 3) {
        await p.goto(`${BASE}/`); await p.waitForFunction(() => window.__zb?.ready()); await rest7(p)
        const r = await p.evaluate(() => window.__zb.cardRect('p:harbor')), box = await p.locator('#canvas').boundingBox()
        await p.mouse.move(box.x + r[0] + r[2] * 0.3, box.y + r[1] + r[3] * 0.3)
        for (let n = 0; n < k; n++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(40) }
        await rest7(p)
        const h = await hier7(p)
        places.add(h.P)
        if (h.bad.length) bad.push(`${k} notches (${h.P}): ${h.bad.slice(0, 2).join(' | ')}`)
      }
      check('R7 C1 200% wheel into Harbor: wherever the wheel rests no neighbour outshines the place and no closed name passes 40 px', bad.length === 0 && places.has('p:harbor'), `${[...places].join(', ')}; ${bad.slice(0, 3).join(' || ')}`)
      await shot7(p, 'C1-200-wheel-harbor')
      await p.context().close()
    }

    // C2: an open face never cuts its name with room (390: "Cap the image / cache on older…" with 330 px empty); a face cut
    // by the map's edge keeps its name 1.2 times its body or more (1440 Later dragged 200 px: a 21.8 px name over a 22.1 px
    // summary); open faces side by side share one body size and one top (1920 epic: 17.3 against 20.8 px, Retry 36 px lower);
    // a closed card's foot sits on its base (an epic's three items floated "1 quote" mid-card).
    for (const [vp, q, opt, name] of [
      [{ width: 390, height: 844 }, '?in=i:tablet-crash', { touch: true }, 'phone 390 item'], [{ width: 320, height: 568 }, '?in=i:tablet-crash', { touch: true }, 'phone 320 item'],
      [{ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync', {}, '1920 epic'], [{ width: 1440, height: 900 }, '?in=i:e-sync&at=i:e-sync', {}, '1440 epic'],
      [{ width: 1440, height: 900 }, '?in=i:e-search&at=i:e-search', {}, '1440 three-up epic'], [{ width: 1920, height: 1080 }, '?in=i:e-search&at=i:e-search', {}, '1920 three-up epic'],
    ]) {
      const p = await open7(vp, q, opt)
      await faces7(p, name)
      await p.context().close()
    }
    async function faces7(p, name) {
      const v = await p.evaluate(() => ({ H: document.getElementById('stage').clientHeight, words: window.__zbText().filter(t => t.alpha > 0.5), cards: window.__zbCards() }))
      const faces = [...new Set(v.words.filter(t => t.role === 'otitle').map(t => t.id))]
      const bad = []
      for (const id of faces) {
        const mine = v.words.filter(t => t.id === id), title = mine.find(t => t.role === 'otitle'), body = mine.filter(t => /^(osummary|q\d+)$/.test(t.role))
        if (title.text.endsWith('…')) bad.push(`${id}: its name cut "${title.text.replace(/\n/g, ' / ')}"`)
        for (const t of body) if (title.px < 1.2 * t.px - 0.05) bad.push(`${id}: name ${title.px.toFixed(1)} under 1.2 x ${t.role} ${t.px.toFixed(1)}`)
      }
      const opens = faces.map(id => ({ id, title: v.words.find(t => t.id === id && t.role === 'otitle'), sum: v.words.find(t => t.id === id && t.role === 'osummary') }))
      const rows = opens.filter(a => opens.some(b => b !== a && Math.abs(b.title.box[1] - a.title.box[1]) < 60))
      if (rows.length >= 2) {
        const sizes = new Set(rows.map(a => a.sum?.px.toFixed(1)).filter(Boolean)), tops = rows.map(a => a.title.box[1])
        if (sizes.size > 1) bad.push(`side by side, summaries at ${[...sizes].join(' and ')} px`)
        if (Math.max(...tops) - Math.min(...tops) > 1) bad.push(`side by side, names at y ${tops.map(Math.round).join(' and ')}`)
      }
      for (const c of v.cards) {
        const foot = v.words.find(t => t.id === c.id && t.role === 'foot')
        if (foot && c.box[1] + c.box[3] <= v.H && c.box[1] + c.box[3] - (foot.box[1] + foot.box[3]) > Math.max(16, 0.12 * c.box[3])) bad.push(`${c.id}: its foot ends ${Math.round(c.box[1] + c.box[3] - foot.box[1] - foot.box[3])} px over its base`)
      }
      check(`R7 C2 ${name}: open faces whole, their names 1.2 x their body or more, side by side at one size and top, feet on the base`, bad.length === 0 && (faces.length >= 1 || v.cards.length >= 1), bad.slice(0, 4).join(' | '))
      await shot7(p, `C2-${name}`)
    }

    // C3: a link's chip is never a bare dot: a chip with no room on its own edge turns onto the edge beside it from the corner
    // (200% item: "blocks: Retry sends with backoff" whole in the bottom gutter, not a 7 px dot on the right edge); a phone's
    // item leaves room over it for "blocks: Merge edits from two devices" whole (it was a dot on the selection ring); a stub
    // that is left names its card and takes a 44 px tap inside the map.
    // Round ten F2: at 320 the epic's items lie one across, its card spanning the map, with no edge room for a whole chip:
    // the queue's link to "Merge edits…" ends in a "+1 link" stub on the epic's edge (`stub`), never a bare line.
    // Round eighteen FACES F3: one link's stub names its card ("blocks: Merge edits from two…"), and at 390 the chip docks
    // whole in the gutter under the epic.
    for (const [vp, q, opt, name, whole, stub = []] of [
      [{ width: 720, height: 450 }, '?in=i:sync-queue', { dpr: 2 }, '200% item', ['i:sync-retry', 'i:sync-merge']],
      [{ width: 390, height: 844 }, '?in=i:sync-queue', { touch: true }, 'phone 390 item', ['i:sync-retry', 'i:sync-merge']],
      [{ width: 320, height: 568 }, '?in=i:sync-queue', { touch: true }, 'phone 320 item', ['i:sync-retry', 'i:sync-merge']],
      [{ width: 1440, height: 900 }, '?in=i:sync-queue', {}, '1440 item', ['i:sync-retry', 'i:sync-merge']],
      // Round ten L2: the queue's link to "Merge edits…" in This month's copy reads as at 1440 on a narrow map too, its chip whole.
      [{ width: 720, height: 450 }, '?in=i:e-sync', { dpr: 2 }, '200% epic', ['i:sync-merge']], [{ width: 390, height: 844 }, '?in=i:e-sync', { touch: true }, 'phone 390 epic', ['i:sync-merge']],
      [{ width: 320, height: 568 }, '?in=i:e-sync&at=i:e-sync', { touch: true }, 'phone 320 epic', [], ['i:sync-merge']], [{ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync', {}, '1920 epic', ['i:sync-merge']],
    ]) {
      const p = await open7(vp, q, opt)
      const v = await p.evaluate(() => ({ W: document.getElementById('stage').clientWidth, H: document.getElementById('stage').clientHeight, chips: window.__zbChips() }))
      const bad = []
      for (const c of v.chips) {
        if (c.x < -0.5 || c.y < -0.5 || c.x + c.w > v.W + 0.5 || c.y + c.h > v.H + 0.5) bad.push(`${c.id} ${c.stub ? 'stub' : 'chip'} at ${[c.x, c.y, c.w, c.h].map(Math.round)} leaves the map`)
        if (c.stub && (!c.text || c.w < 44 - 0.01 || c.h < 44 - 0.01)) bad.push(`${c.id}: a stub "${c.text}" with a ${Math.round(c.w)} x ${Math.round(c.h)} hit area`)
      }
      for (const id of whole) {
        const c = v.chips.find(k => k.id === id)
        if (!c || c.stub || c.text.includes('…')) bad.push(`${id}: ${c ? `"${c.text}"${c.stub ? ' (a stub)' : ''}` : 'no chip'}`)
      }
      for (const id of stub) if (!v.chips.some(k => k.id === id && k.stub && /^blocks: Merge edits/.test(k.text))) bad.push(`${id}: no stub naming it`)
      check(`R7 C3 ${name}: every link chip names its card whole inside the map, none a bare dot`, bad.length === 0 && v.chips.length >= whole.length, bad.slice(0, 4).join(' | '))
      await shot7(p, `C3-${name}`)
      await p.context().close()
    }
    // No stray piece of a link at the left edge above the minimap in an epic view (a link with both ends off the map).
    for (const [vp, q, name] of [[{ width: 1440, height: 900 }, '?in=i:e-search&at=i:e-search', '1440 three-up epic'], [{ width: 1920, height: 1080 }, '?in=i:e-search&at=i:e-search', '1920 three-up epic']]) {
      const p = await open7(vp, q)
      const box = await p.locator('#canvas').boundingBox(), mm = await p.evaluate(() => { const m = document.getElementById('minimap').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(); return m.top - s.top })
      const png = await p.screenshot({ clip: { x: box.x, y: box.y + mm - 160, width: 10, height: 156 } })
      const lit = await p.evaluate(async b64 => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
        const g = c.getContext('2d'); g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        // Pixels standing out from the strip's ground (its median): a line, even a dimmed one.
        const sums = []
        for (let k = 0; k < d.length; k += 4) sums.push(d[k] + d[k + 1] + d[k + 2])
        const ground = [...sums].sort((a, b) => a - b)[sums.length >> 1]
        return sums.filter(v => Math.abs(v - ground) > 30).length
      }, png.toString('base64'))
      check(`R7 C3 ${name}: no stray piece of a link at the left edge above the minimap`, lit === 0, `${lit} px off the ground in the strip`)
      await p.context().close()
    }

    // C4: at a phone's item landing no bright rule of the epic or column holding the item runs past it to the map's edge
    // (390: a 1 px teal line at the quote heading's height; 320: the epic's edge across the width): the strips beside the
    // item show no line brighter than their ground.
    for (const [vp, q, name] of [
      [{ width: 390, height: 844 }, '?in=i:sync-queue', 'phone 390 item'], [{ width: 320, height: 568 }, '?in=i:sync-queue', 'phone 320 item'],
      [{ width: 320, height: 568 }, '?in=i:sync-retry', 'phone 320 quote-less item'], [{ width: 390, height: 844 }, '?in=i:tablet-crash', 'phone 390 month item'],
    ]) {
      const p = await open7(vp, q, { touch: true })
      const box = await p.locator('#canvas').boundingBox(), id = q.slice(4)
      const [r, H] = await p.evaluate(i => [window.__zb.cardRect(i), document.getElementById('stage').clientHeight], id)
      // A rule crosses the view: it lights the strips on both sides of the item at one height (a link leaving the item
      // lights only its own side).
      const sides = []
      for (const [x0, x1] of [[1, r[0] - 4], [r[0] + r[2] + 4, box.width - 1]]) {
        if (x1 - x0 < 3) continue
        const png = await p.screenshot({ clip: { x: box.x + x0, y: box.y + Math.max(0, r[1]), width: x1 - x0, height: Math.min(H, r[1] + r[3]) - Math.max(0, r[1]) } })
        sides.push(await p.evaluate(async b64 => {
          const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode()
          const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
          const g = c.getContext('2d'); g.drawImage(img, 0, 0)
          const d = g.getImageData(0, 0, c.width, c.height).data, sums = []
          for (let k = 0; k < d.length; k += 4) sums.push(d[k] + d[k + 1] + d[k + 2])
          // A rule lights most of a row across the strip; a leader down the edge lights a px or two of each.
          const ground = [...sums].sort((a, b) => a - b)[sums.length >> 1], lit = new Map()
          sums.forEach((v, k) => { if (v > ground + 200) { const y = Math.floor(k / c.width); lit.set(y, (lit.get(y) ?? 0) + 1) } })
          return [...lit].filter(([, n]) => n >= 0.6 * c.width).map(([y]) => y)
        }, png.toString('base64')))
      }
      const rows = sides.length === 2 ? sides[0].filter(y => sides[1].some(z => Math.abs(z - y) <= 1)) : sides.flat()
      check(`R7 C4 ${name}: no bright rule beside the open item`, sides.length === 2 && rows.length === 0, `${rows.length} bright rows beside ${r.map(Math.round)}`)
      await shot7(p, `C4-${name}`)
      await p.context().close()
    }

    // C5: one count form per view: never "0/5 · 3 elsewhere"; the portfolio's products all say "3 of 52 done" or all "3 of 52
    // items done", never both (200%: "3 of 52 done" beside "3 of 53 items done").
    for (const [vp, q, opt, name] of [
      [{ width: 720, height: 450 }, '', { dpr: 2 }, '200% program portfolio'], [{ width: 1920, height: 1080 }, '', {}, '1920 program portfolio'],
      [{ width: 1440, height: 900 }, '', {}, '1440 program portfolio'], [{ width: 390, height: 844 }, '', { touch: true }, 'phone 390 program portfolio'],
      [{ width: 1440, height: 900 }, '?in=p:atlas-payments', {}, '1440 Atlas Payments'], [{ width: 720, height: 450 }, '?in=p:atlas-payments', { dpr: 2 }, '200% Atlas Payments'],
    ]) {
      const p = await open7(vp, q, opt)
      const feet = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && (t.role === 'foot' || t.role === 'hfoot')).map(t => ({ id: t.id, text: t.text.replace(/\n/g, ' ') })))
      const slash = feet.filter(f => /\d\/\d/.test(f.text)).map(f => `${f.id}: ${f.text}`)
      const forms = new Set(feet.filter(f => f.id.startsWith('p:') && / done$/.test(f.text)).map(f => (/items done$/.test(f.text) ? 'items done' : 'done')))
      check(`R7 C5 ${name}: tallies in one form, never a slash`, slash.length === 0 && forms.size <= 1 && feet.length >= 3, `${slash.slice(0, 3).join(' | ')}; product forms ${[...forms].join(' and ')}`)
      await p.context().close()
    }

    // C6: one name size per portfolio grid (the program at 1440 drew 22 px beside 17 px); a compact card (320, 200%: about
    // 125 px wide) keeps its week goal at 11 px, before its counts.
    for (const [vp, opt, name, goals] of [
      [{ width: 1440, height: 900 }, {}, '1440', false], [{ width: 1920, height: 1080 }, {}, '1920', false], [{ width: 390, height: 844 }, { touch: true }, 'phone 390', true],
      [{ width: 320, height: 568 }, { touch: true }, 'phone 320', true], [{ width: 720, height: 450 }, { dpr: 2 }, '200%', true],
    ]) {
      const p = await open7(vp, '', opt)
      const v = await p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect(), over = ['#minimap', '#zoomctl', '#dock'].map(q => document.querySelector(q)?.getBoundingClientRect()).filter(r => r && r.width && r.height).map(r => [r.left - s.left, r.top - s.top, r.width, r.height])
        const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
        const whole = window.__zbCards().filter(c => c.id.startsWith('p:') && c.box[0] >= 0 && c.box[1] >= 0 && c.box[0] + c.box[2] <= s.width && c.box[1] + c.box[3] <= s.height && !over.some(o => hit(c.box, o))).map(c => c.id)
        const words = window.__zbText().filter(t => t.alpha > 0.5)
        return { whole, names: words.filter(t => t.role === 'title' && whole.includes(t.id)).map(t => [t.id, t.px]), goals: words.filter(t => t.role === 'goal' && whole.includes(t.id)).map(t => [t.id, t.px]) }
      })
      const sizes = [...new Set(v.names.map(([, px]) => px.toFixed(1)))]
      // Round eight L4: a goal comes after the count and new material, so every whole card shows its goal at 11 px or more,
      // or, where one card has no line left for it, none does.
      const bare = goals && v.goals.length ? v.whole.filter(id => !v.goals.some(([g, px]) => g === id && px >= 11 - 0.05)) : []
      check(`R7 C6 ${name} program portfolio: one name size across the grid${goals ? ', every whole card with its goal at 11 px or more, or none' : ''}`, v.names.length >= 3 && sizes.length === 1 && bare.length === 0, `sizes ${sizes.join(', ')}; ${v.whole.length} whole, without a goal: ${bare.join(', ')}`)
      await shot7(p, `C6-${name}`)
      await p.context().close()
    }

    // C7: a product's row of columns names them at one size (200%: Later cut by the dock at 11 px beside 16 px); a column the
    // map cuts keeps that size or leaves its name out (pinned as round eight's 13 px label).
    for (const [vp, q, opt, name] of [
      [{ width: 720, height: 450 }, '?in=p:harbor', { dpr: 2 }, '200% Harbor'], [{ width: 1440, height: 900 }, '?in=p:harbor', {}, '1440 Harbor'],
      [{ width: 1440, height: 900 }, '?in=p:atlas-payments', {}, '1440 Atlas Payments'], [{ width: 720, height: 450 }, '?in=p:atlas-payments', { dpr: 2 }, '200% Atlas Payments'],
    ]) {
      const p = await open7(vp, q, opt)
      const bands = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'htitle' && /^[hd]:/.test(t.id)).map(t => [t.id, t.px]))
      const pinned = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.role === 'hsticky' && /^[hd]:/.test(t.id)).length)
      const sizes = [...new Set(bands.map(([, px]) => px.toFixed(1)))]
      check(`R7 C7 ${name}: its columns' names share one size`, bands.length >= 1 && bands.length + pinned >= 2 && sizes.length === 1, `${bands.map(([id, px]) => `${id}@${px.toFixed(1)}`).join(', ')}; ${pinned} pinned`)
      await shot7(p, `C7-${name}`)
      await p.context().close()
    }

    // C8: a quote card says it opens its source: a quiet "Read ›" on its citation's line where it fits.
    {
      const p = await open7({ width: 320, height: 568 }, '?in=i:sync-queue', { touch: true })
      const w = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && /^q[cr]0$/.test(t.role)).map(t => ({ role: t.role, text: t.text, box: t.box })))
      const cite = w.find(t => t.role === 'qc0'), cue = w.find(t => t.role === 'qr0')
      check('R7 C8 phone 320 item: the first quote card shows "Read ›" on its citation line, clear of the citation', !!cite && !!cue && cue.text === 'Read ›' && Math.abs(cue.box[1] - cite.box[1]) < 2 && cue.box[0] >= cite.box[0] + cite.box[2] + 4, JSON.stringify(w))
      await shot7(p, 'C8-320-read')
      await p.context().close()
    }
  }
  // ======== end round seven canvas

  // ======== Round eight shape: a product read by width on a phone and at 200%, the opening rule, epic links, whole rows
  // (The samples and the program, as round seven canvas left them.)
  {
    const open8 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest8(p)
      return p
    }
    const rest8 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(350) } await p.waitForFunction(() => window.__zb.settled()) }
    const shot8 = (p, name) => p.screenshot({ path: `${SHOTS}/R8-S-${name.replace(/[^\w-]+/g, '-')}.png` })
    /** How a product lands: the place, its rect on the stage, whether it is open, its first two columns' names and their cards' names, and the other products on the stage. */
    const landed8 = (p, id) => p.evaluate(i => {
      const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight, t = window.__zbText()
      const on = b => b[0] + b[2] > 0 && b[1] + b[3] > 0 && b[0] < W && b[1] < H
      const r = window.__zb.cardRect(i), [week, month] = window.__zb.children(i).map(c => c.id)
      const band = c => t.filter(x => x.id === c && x.role === 'htitle' && x.alpha > 0.5 && on(x.box)).map(x => x.px)
      // A column's cards as drawn: an epic open at the landing (one lane of items at 320) by its items.
      const cards = c => window.__zb.children(c).flatMap(k => [k, ...(window.__zbInside(k.id) > 0.02 ? window.__zb.children(k.id) : [])]).flatMap(k => t.filter(x => x.id === k.id && x.role === 'title' && x.alpha > 0.5 && on(x.box)).map(x => x.px))
      const others = window.__zb.children('').filter(c => c.id !== i).map(c => ({ id: c.id, r: window.__zb.cardRect(c.id), inside: window.__zbInside(c.id) })).filter(o => on(o.r))
      return { W, H, here: window.__zb.here().at(-1), r, inside: window.__zbInside(i), week: band(week), month: band(month), weekCards: cards(week), monthCards: cards(month), others: others.map(o => ({ id: o.id, inside: o.inside, above: o.r[1] < r[1] + r[3] - 1 })) }
    }, id)
    /**
     * A product landed as the place, open, fitted by its width, top first; This week's (and This month's, where it shows)
     * name 14 px or more, its cards' names 10.5 px or more (round ten F3: the product's columns share one name size, the
     * least of theirs, 11 px at 390, and a card keeps its foot a step under it); no other product beside or above it.
     */
    const byWidth8 = (s, id) => {
      const ok = s.here === id && s.inside === 1 && s.r[0] >= -0.5 && s.r[0] + s.r[2] <= s.W + 0.5 && s.r[2] >= 0.85 * s.W && s.r[1] >= -0.5 && s.r[1] <= 40
        && s.week.length > 0 && [...s.week, ...s.month].every(px => px >= 14 - 0.05) && s.weekCards.length >= 1 && [...s.weekCards, ...s.monthCards].every(px => px >= 10.5 - 0.05)
        && s.others.every(o => !o.above)
      return { ok, detail: `${s.here} ${s.r.map(Math.round)} in ${s.W}x${s.H}, inside ${s.inside}; This week ${s.week.map(v => v.toFixed(1))}, This month ${s.month.map(v => v.toFixed(1))}; week cards least ${Math.min(...s.weekCards).toFixed(1)}, month cards least ${Math.min(...s.monthCards).toFixed(1)}; others ${s.others.map(o => `${o.id}${o.above ? ' above' : ''}`).join(',')}` }
    }
    const sizes8 = [[{ width: 390, height: 844 }, { touch: true }, 'phone 390'], [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], [{ width: 720, height: 450 }, { dpr: 2 }, '200%']]

    // S1 (L1, K1): a product link, its address reloaded, a search pick, its crumb and Fit product all land on the product
    // open and fitted by width, top first, This week and This month readable, nothing of another product above or beside.
    for (const [vp, opt, name] of sizes8) {
      for (const [id, title] of [['p:harbor', 'Harbor Notes'], ['p:atlas-payments', 'Atlas Payments']]) {
        const p = await open8(vp, `?in=${id}`, opt)
        let s = byWidth8(await landed8(p, id), id)
        check(`R8 S1 ${name} ?in=${id}: the product lands open, fitted by width, top first, its first columns readable`, s.ok, s.detail)
        await shot8(p, `S1-${name}-${id}-in`)
        await p.goto(`${BASE}/?at=${id}`); await p.waitForFunction(() => window.__zb?.ready()); await rest8(p)
        await p.reload(); await p.waitForFunction(() => window.__zb?.ready()); await rest8(p)
        s = byWidth8(await landed8(p, id), id)
        check(`R8 S1 ${name} ?at=${id} reloaded: the product lands open, fitted by width`, s.ok && (await p.evaluate(() => window.__zb.selected())) === id, s.detail)
        await p.goto(BASE); await p.waitForFunction(() => window.__zb?.ready()); await rest8(p)
        await p.locator('#btn-search').click(); await p.locator('#search input').fill(title); await p.keyboard.press('Enter'); await rest8(p)
        s = byWidth8(await landed8(p, id), id)
        check(`R8 S1 ${name} search to ${title}: the product lands open, fitted by width`, s.ok, s.detail)
        const week = (await p.evaluate(i => window.__zb.children(i), id))[0].id, item = (await p.evaluate(w => window.__zb.children(w), week))[0].id
        await p.goto(`${BASE}/?in=${week}`); await p.waitForFunction(() => window.__zb?.ready()); await rest8(p)
        await p.locator(`#crumbs .crumb[data-node="${id}"]`).click(); await rest8(p)
        s = byWidth8(await landed8(p, id), id)
        check(`R8 S1 ${name} ${title}'s crumb: the product lands open, fitted by width`, s.ok, s.detail)
        await p.goto(`${BASE}/?in=${item}`); await p.waitForFunction(() => window.__zb?.ready()); await rest8(p)
        await p.locator('#zoom-fit').click(); await rest8(p)
        s = byWidth8(await landed8(p, id), id)
        check(`R8 S1 ${name} Fit from a card in ${title}: Fit product lands on it open, fitted by width`, s.ok, s.detail)
        await p.context().close()
      }
    }

    // S2 (L2): the place is never less open than a product beside it, and products the same size on the map open alike, as
    // the view wheels from the portfolio into a product (200%: Trailhead was drawn open beside a closed Harbor of its size).
    for (const [vp, opt, name, id] of [[{ width: 720, height: 450 }, { dpr: 2 }, '200%', 'p:harbor'], [{ width: 390, height: 844 }, {}, '390', 'p:atlas-payments'], [{ width: 1440, height: 900 }, {}, '1440', 'p:atlas-payments']]) {
      const p = await open8(vp, '', opt)
      const bad = [], closedPlace = []
      for (let n = 1; n <= 16; n++) {
        const r = await p.evaluate(i => window.__zb.cardRect(i), id), box = await p.locator('#canvas').boundingBox()
        await p.mouse.move(box.x + Math.min(Math.max(r[0] + r[2] / 2, 10), box.width - 10), box.y + Math.min(Math.max(r[1] + Math.min(r[3] / 2, 60), 10), box.height - 10))
        await p.mouse.wheel(0, -100); await rest8(p)
        const v = await p.evaluate(() => {
          const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight, here = window.__zb.here()
          const shown = window.__zb.children('').map(c => ({ id: c.id, r: window.__zb.cardRect(c.id), inside: window.__zbInside(c.id) })).filter(o => o.r[0] + o.r[2] > 0 && o.r[1] + o.r[3] > 0 && o.r[0] < W && o.r[1] < H)
          return { here, shown }
        })
        const place = v.here[1], P = v.shown.find(o => o.id === place)
        if (P && v.here.length === 2 && P.inside < 1) closedPlace.push(`${n}: ${place}`)
        for (const o of v.shown) {
          if (P && o.id !== place && o.inside > P.inside) bad.push(`${n}: ${o.id} ${o.inside} over the place ${place} ${P.inside}`)
          const twin = v.shown.find(q => q.id !== o.id && Math.abs(q.r[2] - o.r[2]) <= 1 && Math.abs(q.r[3] - o.r[3]) <= 1 && q.inside !== o.inside && q.id !== place && o.id !== place)
          if (twin) bad.push(`${n}: ${o.id} ${o.inside} and ${twin.id} ${twin.inside} the same size`)
        }
      }
      check(`R8 S2 ${name} wheeling into ${id}: the place is never less open than a product beside it; products the same size open alike`, bad.length === 0, bad.slice(0, 4).join(' | '))
      check(`R8 S3 ${name} wheeling into ${id}: a product the view rests in is never a closed card`, closedPlace.length === 0, closedPlace.join(', '))
      await shot8(p, `S2-${name}-wheel`)
      await p.context().close()
    }

    // S4 (K2): an epic's link lands on the epic, nothing selected, its band and its first cards named, at every size.
    for (const [vp, opt, name] of [...sizes8, [{ width: 1440, height: 900 }, {}, '1440']]) {
      for (const id of ['i:e-search', 'i:e-sync']) {
        const p = await open8(vp, `?in=${id}`, opt)
        const v = await p.evaluate(i => {
          const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight, t = window.__zbText()
          const on = b => b[0] + b[2] > 0 && b[1] + b[3] > 0 && b[0] < W && b[1] < H
          const kids = window.__zb.children(i).map(c => c.id)
          return { here: window.__zb.here().at(-1), sel: window.__zb.selected(), inside: window.__zbInside(i), band: t.some(x => x.id === i && x.role[0] === 'h' && x.alpha > 0.5 && on(x.box)), first: t.filter(x => x.id === kids[0] && x.role === 'title' && x.alpha > 0.5 && on(x.box)).map(x => +x.px.toFixed(1)) }
        }, id)
        check(`R8 S4 ${name} ?in=${id}: the epic is the place, nothing selected, its band and its first card named`, v.here === id && v.sel == null && v.inside === 1 && v.band && v.first.length > 0 && v.first.every(px => px >= 11), JSON.stringify(v))
        await shot8(p, `S4-${name}-${id}`)
        await p.context().close()
      }
    }

  }
  // ======== end round eight shape

  // ======== Round eight interaction (council K4-K9, P1-P3): a spreading pinch never zooms out, undo and edits keep the
  // place, arrows stay in the product, a crumb only moves the map, ceilings and wheel-out ease, undo focus, the notice
  {
    const rest8 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300); await p.waitForFunction(() => window.__zb.settled()) }
    const open8 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest8(p)
      return p
    }
    const shot8 = (p, name) => p.screenshot({ path: `${SHOTS}/R8-${name.replace(/\W+/g, '-')}.png` })

    // K4: two fingers spreading on the folded sheet's grip from 100 to 220 px apart never zoom out at any step: the pinch is
    // anchored on the place (the item), not on the blank strip below it, and ends zoomed in on the same item.
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const p = await open8(vp, '?in=i:sync-queue', { touch: true, dpr: 2 })
      const cdp = await p.context().newCDPSession(p), g = await p.locator('#sheet-grip').boundingBox(), z0 = await p.evaluate(() => window.__zb.zoom())
      const x = vp.width / 2, y = g.y + g.height / 2
      const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - half, y, id: 1 }, { x: x + half, y, id: 2 }] })
      const zs = []
      await touch('touchStart', 50)
      for (const half of [51, 53, 56, 60, 65, 75, 90, 110]) { await touch('touchMove', half); await p.waitForTimeout(20); zs.push(await p.evaluate(() => window.__zb.zoom())) }
      await touch('touchEnd', 110); await rest8(p)
      const s = await p.evaluate(() => ({ here: window.__zb.here().at(-1), open: document.getElementById('dock').classList.contains('open') }))
      await shot8(p, `K4-grip-spread-${vp.width}`)
      check(`R8 K4 phone ${vp.width}: a spread on the folded grip never zooms out, and zooms in on the item it began on`, zs.every(z => z >= z0 * 0.999) && zs.at(-1) > z0 * 1.2 && s.here === 'i:sync-queue' && !s.open, `z0 ${z0.toFixed(2)}, steps ${zs.map(z => z.toFixed(2)).join(' ')}, ${JSON.stringify(s)}`)
      await p.context().close()
    }

    const harbor = () => api('/api/products/harbor')
    // The server has the change and the page has laid it out: the item is drawn where its status puts it (Done, its own
    // column, or nowhere once dropped). A page under load can take a second or more after the server to lay a change out.
    const status = (id, s) => async p => {
      for (let k = 0; k < 50 && (await harbor()).items.find(i => i.id === id).status !== s; k++) await p.waitForTimeout(100)
      await p.waitForFunction(([i, st]) => { const t = window.__zb.children; const inDone = t('d:harbor').some(c => c.id === `i:${i}`), drawn = window.__zb.cardRect(`i:${i}`) != null; return st === 'done' ? inDone : st === 'dropped' ? !drawn : drawn && !inDone }, [id, s], { timeout: 10000 })
      await p.waitForTimeout(300); await rest8(p)
    }
    const where8 = p => p.evaluate(() => ({ here: window.__zb.here(), sel: window.__zb.selected(), crumbs: [...document.querySelectorAll('#crumbs .crumb')].map(c => c.dataset.node ?? '') }))

    // K5: Mark done from an item's landing lands on the item in Done with no more than 48 px of Done's band over it, and
    // Ctrl+Z brings back the item's own landing: the item the place, the crumbs naming its column (?in=i:… alike).
    {
      const it = (await harbor()).items.filter(i => i.status === 'open' && i.kind === 'item' && i.horizon === 'week' && !i.parentId).at(-1)
      const p = await open8({ width: 1440, height: 900 }, `?in=i:${it.id}`)
      const id = `i:${it.id}`, z0 = await p.evaluate(() => window.__zb.zoom())
      await p.locator('#details [data-act="done"]').click(); await status(it.id, 'done')(p)
      const d = { ...await where8(p), item: await p.evaluate(i => window.__zb.cardRect(i), id), band: await p.evaluate(() => window.__zb.bandRect('d:harbor')), z: await p.evaluate(() => window.__zb.zoom()) }
      await shot8(p, 'K5-done-1440')
      check('R8 K5 1440: after Mark done from an item\'s landing the item is the place in Done, at most 48 px of Done\'s band above it', d.here.at(-1) === id && d.here.includes('d:harbor') && d.item[1] >= 0 && Math.min(d.band[1] + d.band[3], d.item[1]) - Math.max(0, d.band[1]) <= 48 + 1, `${JSON.stringify(d)}`)
      await p.focus('#canvas'); await p.keyboard.press('Control+z'); await status(it.id, 'open')(p)
      const u = { ...await where8(p), z: await p.evaluate(() => window.__zb.zoom()) }
      await shot8(p, 'K5-undo-1440')
      check('R8 K5 1440: Ctrl+Z of that Mark done comes back to the item\'s landing, the item the place, the crumbs naming This week', u.here.at(-1) === id && u.crumbs.join() === `,p:harbor,h:harbor:week,${id}` && Math.abs(u.z / z0 - 1) < 0.01, JSON.stringify(u))
      await p.context().close()
    }

    // K5: Drop of an epic's item eases to the epic's landing, the epic the place, nothing selected; never left at the
    // dropped item's zoom over the room it took. Undo puts it back.
    {
      const it = (await harbor()).items.find(i => i.status === 'open' && i.kind === 'item' && i.horizon === 'week' && i.parentId)
      const p = await open8({ width: 1440, height: 900 }, `?in=i:${it.id}`)
      await p.locator('#details [data-act="drop"]').click(); await status(it.id, 'dropped')(p)
      const d = { ...await where8(p), whole: await p.evaluate(e => { const r = window.__zb.cardRect(e), s = document.getElementById('stage').getBoundingClientRect(); return r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= s.width && r[1] + r[3] <= s.height }, `i:${it.parentId}`) }
      await shot8(p, 'K5-drop-1440')
      check('R8 K5 1440: Drop of an epic\'s item eases to the epic\'s landing, the epic whole and the place, nothing selected', d.here.at(-1) === `i:${it.parentId}` && d.sel === null && d.whole, JSON.stringify(d))
      await p.locator('#undo-note [data-act="undo-note"]').click(); await status(it.id, 'open')(p)
      await p.context().close()
    }

    // K6: the arrow keys stay in the product: Down on a column (This month, Later) selects its first card, Right from the
    // last column and Down from a column's last card stay in Harbor. Help says so.
    {
      const p = await open8({ width: 1440, height: 900 }, '?in=p:harbor')
      const sel = () => p.evaluate(() => window.__zb.selected())
      const inHarbor = id => p.evaluate(i => { for (const c of window.__zb.children('p:harbor')) if (c.id === i || window.__zb.children(c.id).some(k => k.id === i)) return true; return false }, id)
      await p.focus('#canvas'); await p.keyboard.press('ArrowRight')
      const got = {}
      for (const col of ['h:harbor:month', 'h:harbor:later']) {
        for (let k = 0; k < 8 && (await sel()) !== col; k++) await p.keyboard.press('ArrowRight')
        await p.keyboard.press('ArrowDown'); await rest8(p)
        const first = (await p.evaluate(c => window.__zb.children(c), col))[0]?.id
        got[col] = { sel: await sel(), first, here: (await p.evaluate(() => window.__zb.here()))[1] }
        await p.keyboard.press('Escape'); await rest8(p)
        await p.evaluate(() => document.getElementById('canvas').focus())
        if (col === 'h:harbor:month') { await p.keyboard.press('ArrowRight') }
      }
      check('R8 K6 1440: Down on This month and on Later selects the column\'s first card, never another product', Object.values(got).every(g => g.sel === g.first && !!g.first && g.here === 'p:harbor'), JSON.stringify(got))
      // From the last column, Right and Down stay in Harbor.
      const cols = await p.evaluate(() => window.__zb.children('p:harbor').map(c => c.id))
      await p.goto(`${BASE}/?in=p:harbor`); await p.waitForFunction(() => window.__zb?.ready()); await rest8(p)
      await p.focus('#canvas'); await p.keyboard.press('ArrowRight')
      for (let k = 0; k < 8 && (await sel()) !== cols.at(-1); k++) await p.keyboard.press('ArrowRight')
      const last = await sel()
      await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowDown'); for (let k = 0; k < 12; k++) await p.keyboard.press('ArrowDown')
      await rest8(p)
      const end = await sel()
      check('R8 K6 1440: Right from the last column and Down to the foot of it stay in Harbor', last === cols.at(-1) && await inHarbor(end) && (await p.evaluate(() => window.__zb.here()))[1] === 'p:harbor', `${last} -> ${end}`)
      await p.locator('#btn-help').click()
      const help = await p.locator('#dlg-help .keys dd.k').first().evaluate(d => d.parentElement.innerText)
      check('P3 Help says the arrows stay in the product and Down on a column selects its first card', /inside the product/.test(help) && /column selects its first card/.test(help), help.slice(0, 200))
      await p.context().close()
    }

    // K7: a tap on a breadcrumb on a phone moves the map and nothing else: the sheet stays folded.
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const p = await open8(vp, '?in=h:harbor:week', { touch: true, dpr: 2 })
      await p.locator('#crumbs .crumb[data-node="p:harbor"]').tap(); await p.waitForTimeout(300); await rest8(p)
      const s = await p.evaluate(() => ({ open: document.getElementById('dock').classList.contains('open'), dock: Math.round(document.getElementById('dock').getBoundingClientRect().height), here: window.__zb.here().at(-1) }))
      await shot8(p, `K7-crumb-${vp.width}`)
      check(`R8 K7 phone ${vp.width}: a tap on the Harbor Notes crumb goes to Harbor and leaves the sheet folded`, !s.open && s.dock <= 56 && s.here === 'p:harbor', JSON.stringify(s))
      await p.context().close()
    }

    // K9: Enter on the notice's Undo where the log is out of sight (200%, a phone's open sheet, its folded sheet) keeps
    // focus on the notice's button, which now offers Redo (round thirteen P5), never on the page.
    for (const [vp, opt, fold, want] of [
      [{ width: 720, height: 450 }, { dpr: 2 }, false, 'title'], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, false, 'title'], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, true, 'grip'],
    ]) {
      const it = (await harbor()).items.filter(i => i.status === 'open' && i.kind === 'item' && i.horizon === 'week' && !i.parentId).at(-1)
      const p = await open8(vp, `?in=i:${it.id}`, opt)
      if (vp.width < 700) { await p.locator('#sheet-grip').tap(); await p.waitForTimeout(300) }
      await p.locator('#details [data-act="done"]').click(); await status(it.id, 'done')(p)
      if (fold) { await p.locator('#sheet-grip').tap(); await p.waitForTimeout(300); await rest8(p) }
      await p.locator('#undo-note [data-act="undo-note"]').focus(); await p.keyboard.press('Enter'); await status(it.id, 'open')(p)
      const a = await p.evaluate(() => { const e = document.activeElement; return { tag: e?.tagName, note: !!e?.closest('#undo-note'), text: e?.textContent, open: document.getElementById('dock').classList.contains('open') } })
      await shot8(p, `K9-undo-focus-${vp.width}${fold ? '-folded' : ''}`)
      check(`R8 K9 ${vp.width}${fold ? ' folded' : ''}: Enter on the notice's Undo keeps focus on the notice's button, now Redo, the sheet ${want === 'grip' ? 'folded' : 'as it was'}, not the page`, a.note && a.text === 'Redo' && a.open === (vp.width < 700 && want !== 'grip'), JSON.stringify(a))
      await p.context().close()
    }

    // P1: with the phone's sheet open, the notice after Mark done docks at the map's foot, 8 px above the sheet, beside Fit
    // and clear of it, never across the middle of the half-height map.
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const it = (await harbor()).items.filter(i => i.status === 'open' && i.kind === 'item' && i.horizon === 'week' && !i.parentId).at(-1)
      const p = await open8(vp, `?in=i:${it.id}`, { touch: true, dpr: 2 })
      const before = (await harbor()).changes.at(-1).seq
      await p.locator('#sheet-grip').tap(); await p.waitForTimeout(600)
      // The tap that opens the sheet sends no click on to what the open sheet puts under the finger (it dropped the item).
      const ghost = { open: await p.evaluate(() => document.getElementById('dock').classList.contains('open')), changes: (await harbor()).changes.at(-1).seq - before, note: await p.locator('#undo-note').isVisible() }
      check(`R8 phone ${vp.width}: a tap on the folded grip opens the sheet and nothing under the finger once it is open`, ghost.open && ghost.changes === 0 && !ghost.note, JSON.stringify(ghost))
      await p.locator('#details [data-act="done"]').click(); await status(it.id, 'done')(p)
      await p.locator('#undo-note [data-act="undo-note"]').focus()
      // Round ten L5: it now sits in the open sheet, under its tabs, off the map and clear of Fit.
      const r = await p.evaluate(() => { const b = id => document.getElementById(id).getBoundingClientRect(); const n = b('undo-note'), d = b('dock'), f = b('zoom-fit'), s = b('stage'), t = b('dock-tabs'); return { underTabs: Math.round(n.top - t.bottom), inSheet: n.top >= d.top && n.bottom <= d.bottom, offMap: n.top >= s.bottom, clearOfFit: n.top >= f.bottom + 4 || n.left >= f.right + 4, right: Math.round(d.right - n.right) } })
      await shot8(p, `P1-notice-${vp.width}`)
      check(`R8 P1 phone ${vp.width}: with the sheet open the Undo notice sits in the sheet under its tabs, off the map, clear of Fit`, r.underTabs >= 0 && r.underTabs <= 12 && r.inSheet && r.offMap && r.clearOfFit && r.right >= 8, JSON.stringify(r))
      await p.locator('#undo-note [data-act="undo-note"]').press('Enter'); await status(it.id, 'open')(p)
      await p.context().close()
    }

    // P2: an undone change's "undone" is a pill ending its title, beside its last word, however the title wraps; never a
    // line of its own beginning with a dot. Round nine P3: the struck title runs the row's whole width (it wrapped at the
    // row less the pill, two lines beside the pill on a phone), so it is one line wherever it and the pill fit.
    for (const [vp, opt] of [[{ width: 1440, height: 900 }, {}], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }]]) {
      const it = (await harbor()).items.filter(i => i.status === 'open' && i.kind === 'item' && i.horizon === 'week' && !i.parentId).sort((a, b) => b.title.length - a.title.length)[0]
      const p = await open8(vp, `?in=i:${it.id}`, opt)
      if (vp.width < 700) { await p.locator('#sheet-grip').tap(); await p.waitForTimeout(300) }
      const since = (await harbor()).changes.at(-1).seq
      await p.locator('#details [data-act="done"]').click(); await status(it.id, 'done')(p)
      await p.locator('#undo-note [data-act="undo-note"]').click(); await status(it.id, 'open')(p)
      const seq = (await harbor()).changes.find(c => c.seq > since && c.reason.startsWith('Marked')).seq
      if (vp.width < 700 || vp.height < 600) { await p.locator('#tab-log').click(); await p.waitForTimeout(200) }
      const r = await p.locator(`#log li.change[data-seq="${seq}"]`).evaluate(li => {
        const p = li.querySelector('.reason'), t = p.querySelector(':scope > span:first-child'), s = p.querySelector('.state'), sr = s.getBoundingClientRect(), pr = p.getBoundingClientRect()
        // The title's words line by line (the pill's left out), from the text's own boxes.
        const range = document.createRange(), boxes = []
        for (const n of [...t.childNodes, ...(t.querySelector('.end')?.childNodes ?? [])].filter(n => n.nodeType === 3)) { range.selectNodeContents(n); boxes.push(...range.getClientRects()) }
        const rows = [...new Set(boxes.map(b => Math.round(b.top)))].sort((a, b) => a - b), line = top => boxes.filter(b => Math.round(b.top) === top)
        const first = line(rows[0]), last = line(rows.at(-1)), lastRight = Math.max(...last.map(b => b.right))
        return { text: s.textContent, lines: rows.length, firstShare: +((Math.max(...first.map(b => b.right)) - pr.left) / pr.width).toFixed(2), onLast: Math.abs((sr.top + sr.bottom) / 2 - (last[0].top + last[0].bottom) / 2) <= 4, after: sr.left >= lastRight + 4 && sr.left - lastRight <= 14 }
      })
      await p.locator(`#log li.change[data-seq="${seq}"]`).screenshot({ path: `${SHOTS}/R8-P2-undone-${vp.width}.png` })
      check(`R8 P2 + R9 P3 ${vp.width}: "undone" is a pill beside the title's last word (the title on ${r.lines} lines), and a wrapped title's first line runs the row's width`, r.text === 'undone' && r.onLast && r.after && (r.lines === 1 || r.firstShare >= 0.85), JSON.stringify(r))
      await p.context().close()
    }

    // K8: a pinch stopped at the 320 ceiling in the gutter right of This week eases onto This week, which then covers
    // the map edge to edge (it rested at zoom 9.7 with the gutter and slivers of two columns); eight wheel notches out from
    // the portfolio's fit ease back to that fit (it rested at 0.97 for a fit of 1.39), as a pinch out does.
    {
      const p = await open8({ width: 320, height: 568 }, '?in=h:harbor:week', { touch: true, dpr: 2 })
      const cdp = await p.context().newCDPSession(p), box = await p.locator('#canvas').boundingBox(), w = await p.evaluate(() => window.__zb.cardRect('h:harbor:week'))
      // This week lands across the map (round nine K2): the gutter is the one under it, above This month. A pinch at rest
      // eases to the nearest landing (round nine K1), or, stopped past an item's landing, onto that item at its ceiling.
      const x = box.x + w[0] + w[2] / 2, y = box.y + Math.min(w[1] + w[3] + 12, 400)
      const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - half, y, id: 1 }, { x: x + half, y, id: 2 }] })
      await touch('touchStart', 10)
      for (let k = 1; k <= 40; k++) { await touch('touchMove', 10 + k * 3.5); await p.waitForTimeout(8) }
      await touch('touchEnd', 150); await p.waitForTimeout(300); await rest8(p)
      const s = await p.evaluate(() => { const here = window.__zb.here().at(-1); return { here, r: window.__zb.cardRect(here).map(Math.round), W: document.getElementById('stage').clientWidth, H: document.getElementById('stage').clientHeight, z: window.__zb.zoom() } })
      await shot8(p, 'K8-ceiling-320')
      check('R8 K8 phone 320: a pinch stopped at the ceiling in a gutter eases onto the nearest card, the place, across the map or covering its width', s.here !== 'p:harbor' && ((s.r[0] >= 0 && s.r[0] + s.r[2] <= s.W && s.r[2] >= 0.85 * s.W) || (s.r[0] <= 0 && s.r[0] + s.r[2] >= s.W)) && s.r[1] < s.H && s.r[1] + s.r[3] > 0, JSON.stringify(s))
      await p.context().close()
    }
    {
      const p = await open8({ width: 1440, height: 900 })
      const z0 = await p.evaluate(() => window.__zb.zoom())
      await p.mouse.move(700, 450)
      for (let k = 0; k < 8; k++) { await p.mouse.wheel(0, 100); await p.waitForTimeout(30) }
      await p.waitForTimeout(900); await rest8(p)
      const z = await p.evaluate(() => window.__zb.zoom())
      check('R8 K8 1440: eight wheel notches out past the portfolio\'s fit ease back to the fit', Math.abs(z / z0 - 1) < 0.01, `fit ${z0.toFixed(3)}, rests at ${z.toFixed(3)}`)
      await p.context().close()
    }
  }
  // ======== end round eight interaction

  // ======== Round eight canvas (council L3-L9): no card laid out round Fit, names sized by their cards and never by where
  // the map's edge is, chips for the place's own links, one card layout per portfolio grid, band dates and sticky names,
  // counts, phone epics. (Reads the samples and the program as round seven canvas left them.)
  {
    const rest8 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    const open8 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest8(p)
      return p
    }
    const shot8 = (p, name) => p.screenshot({ path: `${SHOTS}/R8-${name.replace(/\W+/g, '-')}.png` })
    // Fit counts only where it is on the map (round nine: on a phone or at 200% it is in the page's chrome).
    const look8 = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), f = document.querySelector('#zoomctl').getBoundingClientRect()
      return { W: s.width, H: s.height, fit: document.querySelector('#stage #zoomctl') ? [f.left - s.left, f.top - s.top, f.width, f.height] : [-1e4, -1e4, 0, 0], z: window.__zb.zoom(), here: window.__zb.here(), words: window.__zbText().filter(t => t.alpha > 0.5), cards: window.__zbCards(), chips: window.__zbChips(), bars: window.__zbBars() }
    })
    const one8 = t => `${t.id} ${t.role} ${t.text.replace(/\n/g, ' / ')}@${t.px.toFixed(1)}`

    // L3: no card's content is laid out round the Fit button (390: Atlas Analytics indented beside "Fit all", Warehouse Ops
    // shrunk): every product's name sits the same distance in from its card's left edge, at one size; words under Fit hide.
    // A card the map's edge cuts keeps its name as a 13 px label instead (round eight), so only whole cards are compared.
    for (const [vp, opt, name] of [[{ width: 390, height: 844 }, { touch: true }, 'phone 390'], [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], [{ width: 720, height: 450 }, { dpr: 2 }, '200%']]) {
      const p = await open8(vp, '', opt)
      for (const drag of [0, -110]) {
        if (drag) { const b = await p.locator('#canvas').boundingBox(); await p.mouse.move(b.x + vp.width / 2, b.y + 200); await p.mouse.down(); await p.mouse.move(b.x + vp.width / 2, b.y + 200 + drag, { steps: 8 }); await p.mouse.up(); await rest8(p) }
        const v = await look8(p)
        const names = v.words.filter(t => t.role === 'title' && t.id.startsWith('p:')).map(t => ({ t, card: v.cards.find(c => c.id === t.id)?.box })).filter(n => n.card && n.card[0] >= 0 && n.card[0] + n.card[2] <= v.W && n.card[1] >= 0 && n.card[1] + n.card[3] <= v.H)
        const inset = names.map(n => n.t.box[0] - n.card[0])
        check(`R8 L3 ${name} program portfolio${drag ? ' dragged up' : ''}: every product's name sits one distance in from its card's edge, at one size, Fit or not`, names.length >= 4 && inset.every(x => Math.abs(x - inset[0]) < 1) && names.every(n => Math.abs(n.t.px - names[0].t.px) < 0.05), names.map(n => `${n.t.id} +${Math.round(n.t.box[0] - n.card[0])} @${n.t.px.toFixed(1)}`).join(' | '))
        const under = v.words.filter(t => t.box[0] < v.fit[0] + v.fit[2] && t.box[0] + t.box[2] > v.fit[0] && t.box[1] < v.fit[1] + v.fit[3] && t.box[1] + t.box[3] > v.fit[1])
        check(`R8 L3 ${name} program portfolio${drag ? ' dragged up' : ''}: no word is drawn under Fit`, under.length === 0, under.map(one8).join(' | '))
        await shot8(p, `L3-${name}-${drag}`)
      }
      await p.context().close()
    }

    // L4: one card layout per portfolio grid, in one priority order (name, count with bar, new material, goal): every card
    // whole on the map draws its name, its count and its bar, says "N new sources" where it has them, and a goal on every
    // card or on none (200%: Platform Core lost its count and bar, Payments its "1 new source", Warehouse Ops its goal;
    // 390: Notifications its bar, count and new material). New material read off the 1920 portfolio, where every card has room.
    {
      const p = await open8({ width: 1920, height: 1080 })
      const alerts = new Set((await look8(p)).words.filter(t => t.role === 'alert' && t.id.startsWith('p:')).map(t => t.id))
      await p.context().close()
      for (const [vp, opt, name] of [[{ width: 390, height: 844 }, { touch: true }, 'phone 390'], [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], [{ width: 720, height: 450 }, { dpr: 2 }, '200%'], [{ width: 1440, height: 900 }, {}, '1440']]) {
        const p = await open8(vp, '', opt)
        const v = await look8(p)
        const hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
        const whole = v.cards.filter(c => c.id.startsWith('p:') && c.box[0] >= 0 && c.box[1] >= 0 && c.box[0] + c.box[2] <= v.W && c.box[1] + c.box[3] <= v.H && !hit(c.box, v.fit))
        const has = (id, role) => v.words.some(t => t.id === id && t.role === role)
        const bad = whole.flatMap(c => [
          ...['title', 'foot'].filter(r => !has(c.id, r)).map(r => `${c.id} no ${r}`),
          ...(v.bars.some(b => b.id === c.id) ? [] : [`${c.id} no bar`]),
          ...(alerts.has(c.id) && !has(c.id, 'alert') ? [`${c.id} no new material`] : []),
        ])
        const goals = whole.filter(c => has(c.id, 'goal')).length
        check(`R8 L4 ${name} program portfolio: every whole card has its name, count, bar and new material, and a goal on all or none`, whole.length >= 6 && bad.length === 0 && (goals === 0 || goals === whole.length), `${whole.length} whole, ${goals} with a goal; ${bad.slice(0, 5).join(' | ')}`)
        await shot8(p, `L4-${name}`)
        await p.context().close()
      }
    }

    // L5: counts say what they count: finished work always says "done" ("0 of 5 done · 3 elsewhere", or "0 done · 3
    // elsewhere" on a short line, never "0 of 5 · 3 elsewhere"); an epic's copy is named plainly with "0 of 5 done · 3 here"
    // in its foot (round ten F4: never a bare "3 of 5 here" that reads like progress), never "· 3 of 5" in its name; one
    // form per view.
    for (const [vp, q, opt, name] of [
      [{ width: 1440, height: 900 }, '?in=p:atlas-payments', {}, '1440 Atlas Payments'], [{ width: 1920, height: 1080 }, '?in=p:atlas-payments', {}, '1920 Atlas Payments'],
      [{ width: 1440, height: 900 }, '?in=h:harbor:month', {}, '1440 Harbor This month'], [{ width: 390, height: 844 }, '?in=h:atlas-payments:week', { touch: true }, 'phone 390 Atlas Payments This week'],
    ]) {
      const p = await open8(vp, q, opt)
      const v = await look8(p), bad = []
      for (const t of v.words.filter(w => w.id.startsWith('i:'))) {
        const text = t.text.replace(/\n/g, ' ')
        if (['title', 'htitle', 'otitle'].includes(t.role) && /· \d+ of \d+$/.test(text)) bad.push(`name "${text}"`)
        if (['foot', 'hfoot'].includes(t.role) && /^\d+ of \d+ · /.test(text)) bad.push(`foot "${text}"`)
        // Round twelve F5: a copy's foot says its home ("epic in This week", then "in This week"), never "K here".
        if (['foot', 'hfoot'].includes(t.role) && t.id.includes('@') && !/^\d+ of \d+ done( · (epic )?in .+)?$/.test(text)) bad.push(`copy's foot "${text}"`)
      }
      const away = new Set(v.words.filter(t => ['foot', 'hfoot'].includes(t.role) && / elsewhere$/.test(t.text)).map(t => (/^\d+ of \d+ done/.test(t.text) ? 'long' : 'short')))
      const copies = v.words.filter(t => t.role === 'foot' && t.id.includes('@')).length
      check(`R8 L5 ${name}: every count says what it counts, a copy named plainly with "N of M done · K here" in its foot, one form per view`, bad.length === 0 && away.size <= 1 && copies + away.size >= 1, `${bad.slice(0, 4).join(' | ')}; elsewhere forms ${[...away].join(' and ')}; ${copies} copies`)
      await shot8(p, `L5-${name}`)
      await p.context().close()
    }

    // L9: every quote card drawn says "Read ›" at the end of its citation's line, clear of it (390: absent at the queue's
    // landing, present after a pinch); no foot is cut short ("blocked by 1 · 2…").
    for (const [vp, q, opt, name] of [
      [{ width: 390, height: 844 }, '?in=i:sync-queue', { touch: true }, 'phone 390 item'], [{ width: 320, height: 568 }, '?in=i:sync-queue', { touch: true }, 'phone 320 item'],
      [{ width: 720, height: 450 }, '?in=i:sync-queue', { dpr: 2 }, '200% item'], [{ width: 1440, height: 900 }, '?in=i:sync-queue', {}, '1440 item'],
      [{ width: 1920, height: 1080 }, '?in=i:e-sync&at=i:e-sync', {}, '1920 epic'], [{ width: 390, height: 844 }, '?in=i:tablet-crash', { touch: true }, 'phone 390 cache item'],
    ]) {
      const p = await open8(vp, q, opt)
      const v = await look8(p), bad = []
      for (const t of v.words.filter(w => /^q\d+$/.test(w.role))) {
        const k = t.role.slice(1), cite = v.words.find(w => w.id === t.id && w.role === `qc${k}`), cue = v.words.find(w => w.id === t.id && w.role === `qr${k}`)
        if (!cite || !cue) { bad.push(`${t.id} quote ${k}: ${cite ? 'no "Read ›"' : 'no citation'}`); continue }
        // On its own row just under the citation (round seventeen F2: a citation too long to share its line with the cue).
        const last = cite.box[1] + cite.box[3] - cue.box[3], row = Math.abs(cue.box[1] - (cite.box[1] + cite.box[3])) <= 2
        if (!row && (Math.abs(cue.box[1] - last) > 2 || (!cite.text.includes('\n') && cue.box[0] < cite.box[0] + cite.box[2] + 4))) bad.push(`${t.id} quote ${k}: cue at ${cue.box.map(Math.round)} beside citation ${cite.box.map(Math.round)}`)
      }
      const cut = v.words.filter(t => ['foot', 'hfoot', 'block'].includes(t.role) && t.text.includes('…')).map(one8)
      check(`R8 L9 ${name}: every quote card says "Read ›" on its citation's last line or the row under it, and no foot is cut short`, v.words.some(w => /^q\d+$/.test(w.role)) && bad.length === 0 && cut.length === 0, `${bad.slice(0, 3).join(' | ')}; ${cut.slice(0, 3).join(' | ')}`)
      await shot8(p, `L9-${name}`)
      await p.context().close()
    }

    // L7: a column's window is at most 0.6 of its name, 16 px or more in from its band's right edge ("Jul to Sep" was 34 px
    // beside a 40 px "Q3 2027", "30 Nov–6 Dec" 6 px from the edge).
    for (const [vp, q, opt, name] of [
      [{ width: 1440, height: 900 }, '?in=h:atlas-payments:2027-Q3', {}, '1440 program quarter'], [{ width: 1440, height: 900 }, '?in=h:harbor:week', {}, '1440 This week'],
      [{ width: 1920, height: 1080 }, '?in=h:atlas-payments:week', {}, '1920 program This week'], [{ width: 390, height: 844 }, '?in=h:harbor:week', { touch: true }, 'phone 390 This week'],
    ]) {
      const p = await open8(vp, q, opt)
      const v = await look8(p), subs = v.words.filter(t => t.role === 'hsub'), bad = []
      for (const s of subs) {
        const t = v.words.find(w => w.id === s.id && w.role === 'htitle'), band = await p.evaluate(i => window.__zbBand(i), s.id)
        // At most 0.6 of the name, or its 11 px floor where that is at most 0.7 of it (round nine C4).
        if (!t || (s.px > 0.6 * t.px + 0.05 && !(s.px <= 11.05 && 11 <= 0.7 * t.px + 0.05))) bad.push(`${s.id} "${s.text}" ${s.px.toFixed(1)} beside ${t?.px.toFixed(1)}`)
        const right = Math.min(band[0] + band[2], v.W) - (s.box[0] + s.box[2])
        if (right < 16 - 0.5) bad.push(`${s.id} "${s.text}" ${right.toFixed(1)} px from the band's edge`)
      }
      check(`R8 L7 ${name}: every window is at most 0.6 of its column's name, 16 px in from the band's edge`, subs.length >= 1 && bad.length === 0, `${subs.length} windows; ${bad.slice(0, 4).join(' | ')}`)
      await shot8(p, `L7-window-${name}`)
      await p.context().close()
    }

    // L7: a band the map's top edge cuts keeps its name, pinned as a 13 px label at the top of the part that shows (wheeled
    // into a column, its band and its neighbours' were nameless colour blocks).
    for (const [vp, opt, name] of [[{ width: 1440, height: 900 }, {}, '1440'], [{ width: 720, height: 450 }, { dpr: 2 }, '200%']]) {
      // At 200% Harbor is read by width (round eight shape), its Later column below the map's foot: the wheel starts on Later's landing.
      const p = await open8(vp, name === '1440' ? '?in=p:harbor' : '?in=h:harbor:later', opt)
      const b = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('h:harbor:later'))
      await p.mouse.move(b.x + r[0] + r[2] / 2, b.y + r[1] + r[3] * 0.6)
      const bad = []
      let cut = 0
      for (let k = 0; k < 8; k++) {
        // At 200% a wheel's rest eases back to Later's landing (round nine K1): the map is dragged up 40 px a step instead,
        // so Later's band runs under the map's top.
        if (name === '200%') { const at = [b.x + b.width / 2, b.y + b.height / 2]; await p.mouse.move(...at); await p.mouse.down(); await p.mouse.move(at[0], at[1] - 40, { steps: 6 }); await p.mouse.up() }
        else await p.mouse.wheel(0, -100)
        await rest8(p)
        const v = await look8(p)
        for (const id of ['h:harbor:week', 'h:harbor:month', 'h:harbor:later', 'd:harbor']) {
          const band = await p.evaluate(i => window.__zbBand(i), id), inside = await p.evaluate(i => window.__zbInside(i), id)
          if (!band || inside < 0.5 || band[1] >= 0 || band[1] + band[3] < 24 || band[0] + band[2] < 40 || band[0] > v.W - 40) continue
          cut++
          const named = v.words.filter(t => t.id === id && (t.role === 'htitle' || t.role === 'hsticky'))
          if (!named.length) bad.push(`notch ${k + 1}: ${id} band ${band.map(Math.round)} nameless`)
          else if (named[0].role === 'hsticky' && (named[0].px < 12.9 || named[0].box[1] > 8)) bad.push(`notch ${k + 1}: ${id} label ${one8(named[0])} at y ${named[0].box[1]}`)
        }
      }
      check(`R8 L7 ${name} wheeled into Later: every band the map's top cuts is named, pinned at the top`, cut >= 1 && bad.length === 0, `${cut} cut bands; ${bad.slice(0, 3).join(' | ')}`)
      await shot8(p, `L7-sticky-${name}`)
      await p.context().close()
    }

    // L8: a name's size follows its card's size and the zoom, never where the map's edge is: wheeled into Harbor's Later from
    // the portfolio and dragged at the same zoom (1440: 200 px), every name drawn before and after keeps its size (it was 29.1 -> 24.6 px,
    // and a cut column's names shrank to 10.6 px over four lines); a cut card too small for its name at that size is bare.
    for (const [vp, opt, name, notches, drags] of [
      [{ width: 1440, height: 900 }, {}, '1440', 7, [[-200, 0], [0, -150], [260, 0]]], [{ width: 1920, height: 1080 }, {}, '1920', 7, [[-300, 0], [0, -200]]],
      [{ width: 720, height: 450 }, { dpr: 2 }, '200%', 7, [[-150, 0], [0, -100]]],
    ]) {
      const p = await open8(vp, '', opt)
      const b = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('h:harbor:later'))
      await p.mouse.move(b.x + r[0] + r[2] / 2, b.y + r[1] + r[3] / 2)
      for (let k = 0; k < notches; k++) { await p.mouse.wheel(0, -200); await p.waitForTimeout(60) }
      await rest8(p)
      const sizes = async () => new Map((await look8(p)).words.filter(t => t.role === 'title' || t.role === 'htitle').map(t => [`${t.id} ${t.role}`, t.px]))
      const bad = []
      let before = await sizes(), z0 = await p.evaluate(() => window.__zb.zoom()), seen = 0
      for (const [dx, dy] of drags) {
        await p.mouse.move(b.x + vp.width / 3, b.y + vp.height / 2); await p.mouse.down(); await p.mouse.move(b.x + vp.width / 3 + dx, b.y + vp.height / 2 + dy, { steps: 10 }); await p.mouse.up(); await rest8(p)
        const after = await sizes(), z = await p.evaluate(() => window.__zb.zoom())
        if (Math.abs(z - z0) > 1e-6) bad.push(`zoom ${z0} -> ${z}`)
        for (const [key, px] of after) if (before.has(key)) { seen++; if (Math.abs(before.get(key) - px) > 0.05) bad.push(`${key} ${before.get(key).toFixed(1)} -> ${px.toFixed(1)} after (${dx}, ${dy})`) }
        before = after
      }
      check(`R8 L8 ${name} Later wheeled into and dragged: every name keeps its size at the same zoom`, bad.length === 0 && seen >= 3, `${seen} compared; ${bad.slice(0, 4).join(' | ')}`)
      await shot8(p, `L8-${name}-dragged`)
      await p.context().close()
    }

    // L8: while wheeling, a neighbour's name never passes the place's (Fable: a band at 21.2 beside the place's 18.8; Opus:
    // the frame the place changes was drawn with the place before it, and so was the last one at rest): sampled on every
    // frame of each notch, a name outside the place is no larger than the place's own and, past its peers (cards of its
    // kind beside it), than the names inside it. The place is the one the last frame was drawn for (__zbPlace): the page's
    // place moves at once when a rest starts a flight, a frame before the map draws it (1440: Ledgerly's week band at 21.4
    // read against Harbor's names, on a frame drawn for the portfolio).
    /** In the page: the names the last frame drew larger than its place allows. */
    const overPlace8 = () => {
      const P = window.__zbPlace()
      const words = window.__zbText().filter(t => t.alpha > 0.5), parent = i => window.__zbParent(i)
      const up = i => { const out = []; for (let a = parent(i); a; a = parent(a)) out.push(a); return out }
      const names = words.filter(t => ['title', 'otitle', 'htitle'].includes(t.role)), out = []
      if (!P) return out
      const own = names.filter(t => t.id === P).map(t => t.px), kids = names.filter(t => parent(t.id) === P).map(t => t.px)
      const cap = Math.min(...own, ...(kids.length ? [Math.max(...kids)] : [])), ownCap = own.length ? Math.min(...own) : cap
      for (const t of names) {
        if (t.id === P || up(t.id).includes(P) || up(P).includes(t.id)) continue
        // Done is a column beside the horizons, named with their row (round nine C1).
        const kind = i => (i.startsWith('d:') ? 'h:' : i.slice(0, 2))
        const c = parent(t.id) === parent(P) && kind(t.id) === kind(P) ? ownCap : cap
        if (t.px > c + 0.1) out.push(`${P}: ${t.id} ${t.role} ${t.px.toFixed(1)} over ${c.toFixed(1)}`)
      }
      return out
    }
    for (const [vp, opt, name, id] of [
      [{ width: 1440, height: 900 }, {}, '1440', 'p:harbor'], [{ width: 1920, height: 1080 }, {}, '1920', 'p:harbor'],
      [{ width: 390, height: 844 }, {}, 'phone 390', 'p:harbor'], [{ width: 1440, height: 900 }, {}, '1440 program', 'p:atlas-payments'],
    ]) {
      const p = await open8(vp, '', opt)
      const b = await p.locator('#canvas').boundingBox(), r = await p.evaluate(i => window.__zb.cardRect(i), id)
      await p.mouse.move(b.x + r[0] + r[2] * 0.3, b.y + r[1] + r[3] * 0.3)
      const bad = []
      let frames = 0
      for (let k = 0; k < 22; k++) {
        await p.mouse.wheel(0, -100)
        for (let f = 0; f < 10; f++) {
          const v = await p.evaluate(overPlace8)
          frames++
          if (v.length) bad.push(`notch ${k + 1} frame ${f}: ${v[0]}`)
          await p.waitForTimeout(16)
        }
      }
      check(`R8 L8 ${name} wheeling into ${id}: on every frame no neighbour is named larger than the place`, bad.length === 0, `${frames} frames; ${bad.slice(0, 3).join(' | ')}`)
      await p.context().close()
    }

    // R11: a go-to's flight names no neighbour larger than its place on any frame, read after every frame the map draws.
    // The place's cap was read from what its names would be, not what they were drawn at: a double click on Atlas
    // Payments' week flew to an item named at 11 px with the columns beside it at 12, from the flight's first frame.
    for (const [vp, name] of [[{ width: 1440, height: 900 }, '1440'], [{ width: 1920, height: 1080 }, '1920']]) {
      for (const [q, id, how] of [
        ['?in=p:atlas-payments', 'h:atlas-payments:week', 'double click'], ['?in=p:harbor', 'h:harbor:week', 'double click'],
        ['?in=p:harbor', 'h:harbor:month', 'double click'], ['?in=p:harbor', 'h:harbor:week', '+'], ['?in=h:harbor:week', 'p:harbor', 'Escape'], ['', 'p:harbor', 'double click'],
      ]) {
        const p = await open8(vp, q)
        const b = await p.locator('#canvas').boundingBox(), r = await p.evaluate(i => window.__zb.cardRect(i), id)
        await p.evaluate(src => {
          const look = new Function(`return ${src}`)(), log = (window.__over = { frames: 0, bad: [] })
          const tick = () => { if (window.__over !== log) return; log.frames++; const v = look(); if (v.length) log.bad.push(`frame ${log.frames}: ${v[0]}`); requestAnimationFrame(tick) }
          requestAnimationFrame(tick)
        }, overPlace8.toString())
        const x = b.x + r[0] + r[2] / 2, y = b.y + r[1] + r[3] / 2
        if (how === 'double click') await p.mouse.dblclick(x, y)
        else if (how === '+') { await p.mouse.move(x, y); await p.keyboard.press('+') }
        else await p.keyboard.press('Escape')
        await p.waitForTimeout(150); await rest8(p)
        const log = await p.evaluate(() => { const l = window.__over; window.__over = null; return l })
        check(`R11 ${name} ${how} on ${id} from ${q || 'the portfolio'}: on every frame drawn no neighbour is named larger than the place`, log.frames >= 10 && log.bad.length === 0, `${log.frames} frames; ${log.bad.slice(0, 3).join(' | ')}`)
        await p.context().close()
      }
    }

    // L6: an item that is the place draws only its own links (the cache item has no blockers, yet showed "waits on:
    // Persist…", the sync epic's link, whose chip flew to the queue).
    for (const [vp, opt, name] of [[{ width: 390, height: 844 }, { touch: true }, 'phone 390'], [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], [{ width: 720, height: 450 }, { dpr: 2 }, '200%']]) {
      const p = await open8(vp, '?in=i:tablet-crash', opt)
      const v = await look8(p), edges = await p.evaluate(() => window.__zbEdges())
      check(`R8 L6 ${name} cache item landing: no link but its own is drawn, no chip`, v.here.at(-1) === 'i:tablet-crash' && edges.every(e => e.s === 'i:tablet-crash' || e.t === 'i:tablet-crash') && v.chips.length === 0, `${v.here.at(-1)}; ${edges.map(e => `${e.s} -> ${e.t}`).join(' | ')}; ${v.chips.map(c => c.text).join(' | ')}`)
      await shot8(p, `L6-cache-${name}`)
      await p.context().close()
    }

    // L6: a chip is never drawn over words, keeps 12 px clear of Fit, and the whole painted pill takes a tap (320 with Details
    // open: "Retry send…" lay over the summary, and taps at either end of the pill selected the card under it).
    for (const [vp, q, opt, name, sheet] of [
      [{ width: 320, height: 568 }, '?in=i:sync-queue', { touch: true }, 'phone 320 item, Details open', true], [{ width: 390, height: 844 }, '?in=i:sync-queue', { touch: true }, 'phone 390 item', false],
      [{ width: 720, height: 450 }, '?in=i:sync-queue', { dpr: 2 }, '200% item', false], [{ width: 1440, height: 900 }, '?in=i:sync-queue', {}, '1440 item', false],
    ]) {
      const p = await open8(vp, q, opt)
      if (sheet) { await p.locator('#dock .grip').click(); await rest8(p) }
      const v = await look8(p)
      const labels = v.words.filter(t => t.role === 'chip'), others = v.words.filter(t => t.role !== 'chip')
      const hit = (a, b, m = 0) => a[0] < b[0] + b[2] + m && b[0] < a[0] + a[2] + m && a[1] < b[1] + b[3] + m && b[1] < a[1] + a[3] + m
      const over = labels.flatMap(l => others.filter(o => hit([l.box[0] - 7, l.box[1] - 4, l.box[2] + 14, l.box[3] + 8], o.box)).map(o => `"${l.text}" over ${one8(o)}`))
      const nearFit = labels.filter(l => hit([l.box[0] - 7, l.box[1] - 4, l.box[2] + 14, l.box[3] + 8], v.fit, 12 - 0.5)).map(l => l.text)
      check(`R8 L6 ${name}: no chip lies over a word or within 12 px of Fit`, labels.length >= 1 && over.length === 0 && nearFit.length === 0, `${labels.map(l => l.text).join(' | ')}; ${over.slice(0, 3).join(' | ')}; near Fit: ${nearFit.join(' | ')}`)
      await shot8(p, `L6-${name}`)
      await p.context().close()
      // Each end of each painted pill (5 px past its words) goes to the card it names, tapped on a fresh landing.
      const miss = []
      for (const l of labels) {
        // By where its words lie: two stubs may both say "+1 link" (round ten L1).
        const c = v.chips.find(k => k.text.replace(/\n/g, ' ') === l.text.replace(/\n/g, ' ') && l.box[0] >= k.x - 1 && l.box[0] + l.box[2] <= k.x + k.w + 1 && l.box[1] >= k.y - 1 && l.box[1] + l.box[3] <= k.y + k.h + 1)
        for (const x of [l.box[0] - 5, l.box[0] + l.box[2] + 5]) {
          const t = await open8(vp, q, opt)
          if (sheet) { await t.locator('#dock .grip').click(); await rest8(t) }
          const b = await t.locator('#canvas').boundingBox(), y = l.box[1] + l.box[3] / 2
          if (opt.touch) await t.touchscreen.tap(b.x + x, b.y + y); else await t.mouse.click(b.x + x, b.y + y)
          await rest8(t)
          const sel = await t.evaluate(() => window.__zb.selected())
          if (!c || sel !== (c.stub ? c.src : c.id)) miss.push(`"${l.text}" at x ${Math.round(x)}: ${sel}`)
          await t.context().close()
        }
      }
      check(`R8 L6 ${name}: a tap anywhere on a chip's pill goes to the card it names`, miss.length === 0 && labels.length >= 1, miss.join(' | '))
    }
  }
  // ======== end round eight canvas

  // ======== Round nine camera (council K1-K6): on a narrow map (a phone, 200%) a pan never changes the zoom, the place or
  // the layout; a zoom gesture rests on the nearest landing; every landing inside a product is in its read-by-width layout,
  // fitted by width, top first, never smaller than the one above it; edits rest framed; a keyboard selection survives reload.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest9 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const open9 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest9(p)
      p.cdp = await ctx.newCDPSession(p)
      p.box = await p.locator('#canvas').boundingBox()
      return p
    }
    const at9 = ([vp, opt], q = "") => open9(vp, q, opt)
    const shot9 = (p, name) => p.screenshot({ path: `${SHOTS}/R9-${name.replace(/\W+/g, '-')}.png` })
    const PHONE = [{ width: 390, height: 844 }, { touch: true }], SMALL = [{ width: 320, height: 568 }, { touch: true }], Z200 = [{ width: 720, height: 450 }, { dpr: 2 }]
    const look9 = (p, ids = []) => p.evaluate(ids => {
      const s = document.getElementById('stage'), r = {}
      for (const id of ids) r[id] = window.__zb.cardRect(id)?.map(v => Math.round(v * 10) / 10) ?? null
      return { here: window.__zb.here(), sel: window.__zb.selected(), z: window.__zb.zoom(), W: s.clientWidth, H: s.clientHeight, read: window.__zb.read(), url: location.search, r }
    }, ids)
    const fingers = (p, pts) => p.cdp.send('Input.dispatchTouchEvent', { type: pts ? 'touchMove' : 'touchEnd', touchPoints: pts ? pts.map(([x, y], id) => ({ x, y, id })) : [] })
    /** Two fingers `from` px apart about (x, y), spread to `to` and lifted. */
    const pinch9 = async (p, x, y, from, to) => {
      await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - from / 2, y, id: 0 }, { x: x + from / 2, y, id: 1 }] })
      for (let k = 1; k <= 30; k++) { const d = from + ((to - from) * k) / 30; await fingers(p, [[x - d / 2, y], [x + d / 2, y]]); await p.waitForTimeout(8) }
      await fingers(p, null); await p.waitForTimeout(300); await rest9(p)
    }
    /** One finger dragged (dx, dy) from (x, y) and lifted. */
    const drag9 = async (p, x, y, dx, dy) => {
      await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] })
      for (let k = 1; k <= 12; k++) { await fingers(p, [[x + (dx * k) / 12, y + (dy * k) / 12]]); await p.waitForTimeout(16) }
      await p.waitForTimeout(150); await fingers(p, null); await rest9(p)
    }
    /** A card across the map's width (0.85 of it or more, within it), its top in the first 40 px. */
    const across = (v, id) => { const r = v.r[id]; return !!r && r[0] >= -0.5 && r[0] + r[2] <= v.W + 0.5 && r[2] >= 0.85 * v.W && r[1] >= -0.5 && r[1] <= 40 }
    const fitZ = async (vp, opt, q = "") => { const p = await open9(vp, q, opt); const z = (await look9(p)).z; await p.context().close(); return z }

    // K1: a one-finger drag on the 390 portfolio is a pan: the place, the zoom and the layout stay (it made Trailhead the
    // place and unfolded every product, Harbor 291x182 -> 291x585).
    {
      const p = await at9(PHONE)
      const a = await look9(p, ['p:harbor'])
      await drag9(p, 195, 500, 0, -250)
      const b = await look9(p, ['p:harbor'])
      // As far as the finger went, or (round twenty's one touch model) to the portfolio's foot where that is nearer.
      const foot = await p.evaluate(() => { const v = window.__zb.view(), pg = window.__zb.page(); return Math.abs(v.y - pg.hi) * v.z < 1 })
      const moved = a.r['p:harbor'][1] - b.r['p:harbor'][1]
      check('R9 K1 390 portfolio: a 250 px drag up keeps the portfolio the place, the zoom and Harbor\'s card, moved up as far as the finger went or to the portfolio\'s foot', b.here.join() === '' && b.z === a.z && !b.read && b.r['p:harbor'][2] === a.r['p:harbor'][2] && b.r['p:harbor'][3] === a.r['p:harbor'][3] && (Math.abs(moved - 250) < 3 || (moved > 0 && moved < 250 && foot)), `moved ${Math.round(moved)} px, at the foot ${foot}: ${JSON.stringify(a.r)} -> ${JSON.stringify(b)}`)
      await shot9(p, 'K1-drag-390')
      await p.context().close()
    }
    // A drag down a product read by width keeps the product the place (320: the crumbs moved to an item).
    {
      const p = await at9(SMALL, "?in=p:harbor")
      const a = await look9(p)
      await drag9(p, 160, 400, 0, -300)
      const b = await look9(p)
      check('R9 K1 320 Harbor read by width: a 300 px drag keeps Harbor the place and the zoom', a.here.at(-1) === 'p:harbor' && b.here.at(-1) === 'p:harbor' && b.z === a.z && b.read, `${a.here.join('>')} -> ${b.here.join('>')} z ${a.z.toFixed(3)} -> ${b.z.toFixed(3)}`)
      await p.context().close()
    }
    // A pinch from the 390 program's portfolio onto Payments rests on Payments read by width, top first, in one go (it
    // rested a closed 458 px card, then a landscape 1374 px one, then by width).
    {
      const p = await at9(PHONE)
      const [, , w0] = (await look9(p, ['p:atlas-payments'])).r['p:atlas-payments']
      const c = (await look9(p, ['p:atlas-payments'])).r['p:atlas-payments']
      await pinch9(p, p.box.x + c[0] + c[2] / 2, p.box.y + Math.min(c[1] + c[3] / 2, 600), 40, 110)
      const v = await look9(p, ['p:atlas-payments'])
      check('R9 K1 390 program: one pinch over Payments rests on it read by width, top first, the place', v.read && v.here.at(-1) === 'p:atlas-payments' && across(v, 'p:atlas-payments'), `from ${Math.round(w0)} px: ${JSON.stringify(v)}`)
      await shot9(p, 'K1-pinch-390-program')
      // A pinch further in rests on a landing inside it (never half-way), and a pinch out from there rests on Payments again.
      await pinch9(p, p.box.x + 195, p.box.y + 300, 40, 80)
      const d = await look9(p, ['p:atlas-payments'])
      const deeper = d.here.length > 2 && d.read
      await pinch9(p, p.box.x + 195, p.box.y + 300, 80, 40)
      const o = await look9(p, ['p:atlas-payments'])
      check('R9 K1 390 program: pinched in, it rests on a landing inside Payments; pinched out again, on Payments by width', deeper && o.here.at(-1) === 'p:atlas-payments' && o.read && Math.abs(o.r['p:atlas-payments'][2] / (0.94 * o.W) - 1) < 0.03, `in: ${d.here.join('>')} z ${d.z.toFixed(2)}; out: ${o.here.join('>')} ${JSON.stringify(o.r)}`)
      await p.context().close()
    }
    // A pinch out of Payments read by width at 320 rests on the portfolio's fit, folded back (it rested on a 163x1963 closed strip).
    for (const [vp, opt, name] of [[...SMALL, '320'], [...PHONE, '390']]) {
      const fit = await fitZ(vp, opt)
      const p = await open9(vp, '?in=p:atlas-payments', opt)
      await pinch9(p, p.box.x + vp.width / 2, p.box.y + 300, 120, 60)
      const v = await look9(p)
      check(`R9 K1 ${name} program: a pinch out of Payments rests on the portfolio's fit, its layout`, v.here.join() === '' && !v.read && Math.abs(v.z / fit - 1) < 0.01, `z ${v.z.toFixed(3)} fit ${fit.toFixed(3)} ${v.here.join('>')}`)
      await shot9(p, `K1-pinch-out-${name}`)
      await p.context().close()
    }
    // The wheel at 200%: two notches over Payments, or six, land it read by width (it stayed a closed card for twelve
    // notches at 88% of the map; round ten K1: past 8% the rest goes on to the next landing, never back).
    {
      const fit = await fitZ(...Z200)
      for (const n of [2, 6]) {
        const p = await at9(Z200)
        const c = (await look9(p, ['p:atlas-payments'])).r['p:atlas-payments']
        await p.mouse.move(p.box.x + c[0] + c[2] / 2, p.box.y + c[1] + c[3] / 2)
        for (let k = 0; k < n; k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(60) }
        await p.waitForTimeout(400); await rest9(p)
        const v = await look9(p, ['p:atlas-payments'])
        check(`R9 K1 200% program: ${n} wheel notches over Payments rest on the product read by width, off the fit`, v.read && v.here.at(-1) === 'p:atlas-payments' && across(v, 'p:atlas-payments') && v.z > fit * 1.5, JSON.stringify(v))
        await p.context().close()
      }
    }
    // K2: a column of a product read by width lands across the map, top first, never smaller than its product's landing
    // (320: This week a 181 px strip with 11.2 px names at zoom 0.845 under the product's 1.253; 200%: 1.673 under 1.817),
    // its product drawn open round it (Later drew Harbor's closed face); a double tap on its band lands the same. (Round
    // fourteen C5: at 200%, where across the map its head and one card filled the 374 px stage, it lands from the clear
    // area's top left corner with two cards under its head, still never smaller than its product's landing.)
    const corner9 = (v, id) => { const r = v.r[id]; return !!r && r[0] >= -0.5 && r[0] <= 30 && r[1] >= -0.5 && r[1] <= 40 }
    for (const [vp, opt, name] of [[...SMALL, '320'], [...PHONE, '390'], [...Z200, '200%']]) {
      const pz = (await (async () => { const p = await open9(vp, '?in=p:harbor', opt); const v = await look9(p); await p.context().close(); return v })()).z
      for (const col of ['h:harbor:week', 'h:harbor:later', 'd:harbor']) {
        const p = await open9(vp, `?in=${col}`, opt)
        const v = await look9(p, [col]), open = await p.evaluate(() => window.__zbInside('p:harbor'))
        check(`R9 K2 ${name}: ${col} lands ${name === '200%' ? 'from the top left corner' : 'across the map, top first'}, at its product's zoom or more, Harbor open round it`, v.here.at(-1) === col && (name === '200%' ? corner9(v, col) : across(v, col)) && v.z >= pz * 0.999 && open === 1, `z ${v.z.toFixed(3)} (product ${pz.toFixed(3)}) ${JSON.stringify(v.r)} inside ${open}`)
        await shot9(p, `K2-${name}-${col}`)
        await p.context().close()
      }
    }
    {
      const p = await at9(SMALL, "?in=p:harbor")
      const b = (await look9(p, ['h:harbor:week'])).r['h:harbor:week']
      const at = [p.box.x + b[0] + b[2] / 2, p.box.y + b[1] + 12]
      await p.touchscreen.tap(...at); await p.waitForTimeout(120); await p.touchscreen.tap(...at); await rest9(p)
      const v = await look9(p, ['h:harbor:week'])
      check('R9 K2 320: a double tap on This week\'s band lands on it as its link does', v.here.at(-1) === 'h:harbor:week' && across(v, 'h:harbor:week'), JSON.stringify(v))
      await p.context().close()
    }
    // K3: an epic's link lands on the epic read by width, never wider than the map, nothing selected, its items wrapped to
    // the map's width (two across on a phone and at 200%) and whole across it (320: e-sync 372 px on a 320 map; 390 and 200%: e-search
    // 551 px, its third item cut); a double tap on the epic lands on the epic, not its first item (320 went to i:sync-queue).
    /** A card within the map's width, across 0.85 of it or more, its top in the first 40 px or the card whole on the map. */
    const spans = (v, id) => { const r = v.r[id]; return !!r && r[0] >= -0.5 && r[0] + r[2] <= v.W + 0.5 && r[2] >= 0.85 * v.W && r[1] >= -0.5 && (r[1] <= 40 || r[1] + r[3] <= v.H + 0.5) }
    for (const [vp, opt, name] of [[...SMALL, '320'], [...PHONE, '390'], [...Z200, '200%']]) {
      for (const epic of ['i:e-sync', 'i:e-search']) {
        const p = await open9(vp, `?in=${epic}`, opt)
        const kids = (await p.evaluate(e => window.__zb.children(e), epic)).map(k => k.id)
        const v = await look9(p, [epic, ...kids])
        const inside = kids.every(k => v.r[k] && v.r[k][0] >= v.r[epic][0] && v.r[k][0] + v.r[k][2] <= v.r[epic][0] + v.r[epic][2] && v.r[k][2] >= 0.3 * v.r[epic][2])
        check(`R9 K3 ${name}: ${epic}'s link lands on it read by width, nothing selected, its items within it`, v.here.at(-1) === epic && v.sel === null && spans(v, epic) && inside, JSON.stringify(v.r))
        await shot9(p, `K3-${name}-${epic}`)
        await p.context().close()
      }
    }
    {
      const p = await at9(SMALL, '?in=h:harbor:week')
      const b = (await look9(p, ['i:e-sync'])).r['i:e-sync']
      const at = [p.box.x + b[0] + b[2] / 2, p.box.y + b[1] + 10]
      await p.touchscreen.tap(...at); await p.waitForTimeout(120); await p.touchscreen.tap(...at); await rest9(p)
      const v = await look9(p, ['i:e-sync'])
      check('R9 K3 320: a double tap on the epic lands on the epic as its link does', v.here.at(-1) === 'i:e-sync' && spans(v, 'i:e-sync'), JSON.stringify(v))
      await p.context().close()
    }
    // K4: Mark done and its undo rest on the item, the place, whole in the map clear of the dock, the sheet, Fit and the
    // minimap at every size (1440: the epic 91 px under the dock; 320: undo left the map in Done); from Harbor's overview,
    // Harbor stays framed whole.
    const clearOf = (p, id) => p.evaluate(i => {
      const r = window.__zb.cardRect(i), s = document.querySelector('#stage').getBoundingClientRect()
      if (!r || r[0] < -0.5 || r[1] < -0.5 || r[0] + r[2] > s.width + 0.5 || r[1] + r[3] > s.height + 0.5) return false
      return ['#minimap', '#zoomctl', '#dock'].every(sel => {
        const o = document.querySelector(sel).getBoundingClientRect()
        if (!o.width || !o.height) return true
        const ox = o.left - s.left, oy = o.top - s.top
        return ox >= r[0] + r[2] || ox + o.width <= r[0] || oy >= r[1] + r[3] || oy + o.height <= r[1]
      })
    }, id)
    for (const [vp, opt, name] of [[{ width: 1440, height: 900 }, {}, '1440'], [...PHONE, '390'], [...SMALL, '320'], [...Z200, '200%']]) {
      const p = await open9(vp, '?in=i:sync-queue', opt)
      if (opt.touch) { await p.locator('#sheet-grip').click(); await rest9(p) }
      await p.locator('#details [data-act="done"]').click(); await p.waitForTimeout(1500); await rest9(p)
      const done = await look9(p), whole = await clearOf(p, 'i:sync-queue')
      await shot9(p, `K4-${name}-done`)
      if (opt.touch) await p.locator('#undo-note button', { hasText: 'Undo' }).click(); else await p.keyboard.press('Control+z')
      await p.waitForTimeout(2000); await rest9(p)
      const back = await look9(p), whole2 = await clearOf(p, 'i:sync-queue')
      await shot9(p, `K4-${name}-undo`)
      check(`R9 K4 ${name}: Mark done and its undo each rest on the item, the place, whole in the clear map`, done.here.join() === ',p:harbor,d:harbor,i:sync-queue' && whole && back.here.at(-1) === 'i:sync-queue' && back.here.includes('i:e-sync') && whole2, `${done.here.join('>')} ${whole}; ${back.here.join('>')} ${whole2}`)
      await p.context().close()
    }
    {
      const p = await open9({ width: 1440, height: 900 }, '?in=p:harbor')
      const r = (await look9(p, ['i:dark-flash'])).r['i:dark-flash']
      await p.mouse.click(p.box.x + r[0] + r[2] / 2, p.box.y + r[1] + r[3] / 2); await rest9(p)
      await p.locator('#details [data-act="done"]').click(); await p.waitForTimeout(1500); await rest9(p)
      const v = await look9(p), whole = await clearOf(p, 'p:harbor')
      await p.keyboard.press('Control+z'); await p.waitForTimeout(1500); await rest9(p)
      const w = await look9(p), whole2 = await clearOf(p, 'p:harbor')
      check('R9 K4 1440: Mark done from Harbor\'s overview, and its undo, keep Harbor the place, framed whole', v.here.at(-1) === 'p:harbor' && whole && w.here.at(-1) === 'p:harbor' && whole2, `${v.here.join('>')} ${whole}; ${w.here.join('>')} ${whole2}`)
      await p.context().close()
    }
    // K5: one Right arrow from Harbor at 320 selects This week, its header in view, Harbor still the place; the address
    // reopens the same place and selection (it said in=i:dark-flash and reopened on that item).
    for (const [vp, opt, name] of [[...SMALL, '320'], [...Z200, '200%']]) {
      const p = await open9(vp, '?in=p:harbor', opt)
      await p.locator('#canvas').focus(); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200); await rest9(p)
      const a = await look9(p, ['h:harbor:week'])
      await p.goto(p.url()); await p.waitForFunction(() => window.__zb?.ready()); await rest9(p)
      const b = await look9(p, ['h:harbor:week'])
      check(`R9 K5 ${name}: Right from Harbor selects This week, its header in view, Harbor the place; a reload restores both`, a.sel === 'h:harbor:week' && a.here.at(-1) === 'p:harbor' && a.r['h:harbor:week'][1] >= 0 && a.r['h:harbor:week'][1] + 40 <= a.H && b.sel === 'h:harbor:week' && b.here.at(-1) === 'p:harbor' && b.r['h:harbor:week'][1] >= 0, `${a.here.join('>')} ${a.sel} ${a.url} ${JSON.stringify(a.r)} -> ${b.here.join('>')} ${b.sel} ${JSON.stringify(b.r)}`)
      await p.context().close()
    }
    // K6: the ceiling's notice goes at the next gesture (it stayed up two pinches later).
    {
      const p = await open9({ width: 1440, height: 900 }, '?in=i:sync-queue')
      const r = (await look9(p, ['i:sync-queue'])).r['i:sync-queue']
      await p.mouse.move(p.box.x + r[0] + r[2] / 2, p.box.y + r[1] + r[3] / 2)
      for (let k = 0; k < 6; k++) { await p.mouse.wheel(0, -400); await p.waitForTimeout(60) }
      await rest9(p)
      const said = await p.locator('#notice').isVisible() && (await p.locator('#notice').innerText()).startsWith('Nothing further')
      await p.mouse.move(p.box.x + 300, p.box.y + 300); await p.mouse.down(); await p.mouse.move(p.box.x + 340, p.box.y + 320, { steps: 4 }); await p.mouse.up(); await rest9(p)
      check('R9 K6 1440: the ceiling\'s notice goes at the next gesture', said && await p.locator('#notice').isHidden(), `said ${said}`)
      await p.context().close()
    }
  }
  // ======== end round nine camera

  // ======== Round ten camera (council K1-K8): every route to a landing ends on the link's frame for it; a zoom gesture
  // at rest goes on to the next landing the way it moved (past 8%), else eases back, so + / - and a lone notch step one
  // landing; the address and Undo reopen the place they recorded; an arrow pans only the axis it needs; desktop's wheel
  // goes into a product by how large its card has grown.
  {
    const rest10 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const open10 = async ([viewport, opt], q = '') => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest10(p)
      p.cdp = await ctx.newCDPSession(p)
      p.box = await p.locator('#canvas').boundingBox()
      p.touch = !!opt.touch
      return p
    }
    const look10 = (p, ids = []) => p.evaluate(ids => {
      const s = document.getElementById('stage'), r = {}
      for (const id of ids) r[id] = window.__zb.cardRect(id)?.map(v => Math.round(v * 10) / 10) ?? null
      return { here: window.__zb.here(), sel: window.__zb.selected(), z: window.__zb.zoom(), W: s.clientWidth, H: s.clientHeight, url: location.search, r, details: document.querySelector('#details .title')?.textContent ?? '' }
    }, ids)
    const shot10 = (p, name) => p.screenshot({ path: `${SHOTS}/R10-${name.replace(/\W+/g, '-')}.png` })
    const fingers10 = (p, pts) => p.cdp.send('Input.dispatchTouchEvent', { type: pts ? 'touchMove' : 'touchEnd', touchPoints: pts ? pts.map(([x, y], id) => ({ x, y, id })) : [] })
    const pinch10 = async (p, x, y, from, to) => {
      await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - from / 2, y, id: 0 }, { x: x + from / 2, y, id: 1 }] })
      for (let k = 1; k <= 20; k++) { const d = from + ((to - from) * k) / 20; await fingers10(p, [[x - d / 2, y], [x + d / 2, y]]); await p.waitForTimeout(8) }
      await fingers10(p, null); await p.waitForTimeout(300); await rest10(p)
    }
    const notches10 = async (p, x, y, n, gap = 60) => {
      await p.mouse.move(x, y)
      for (let k = 0; k < Math.abs(n); k++) { await p.mouse.wheel(0, n > 0 ? -100 : 100); await p.waitForTimeout(gap) }
      await p.waitForTimeout(400); await rest10(p)
    }
    /** One zoom step at a card's spot (fy down it, kept on the map), in for k > 1: a 1.1x or 0.9x pinch on a touch screen, else a lone wheel notch. */
    const step10 = async (p, id, k, fy = 0.5) => {
      const r = (await look10(p, [id])).r[id], H = await p.evaluate(() => document.getElementById('stage').clientHeight)
      const x = p.box.x + Math.min(Math.max(r[0] + r[2] / 2, 30), p.box.width - 30), y = p.box.y + Math.min(Math.max(r[1] + r[3] * fy, 30), H - 30)
      if (p.touch) await pinch10(p, x, y, k > 1 ? 60 : 90, k > 1 ? 66 : 81); else await notches10(p, x, y, k > 1 ? 1 : -1)
    }
    const dbl10 = async (p, id, fy = 0.5) => {
      const r = (await look10(p, [id])).r[id], x = p.box.x + r[0] + r[2] / 2, y = p.box.y + r[1] + Math.min(r[3] * fy, 200)
      if (p.touch) { await p.touchscreen.tap(x, y); await p.waitForTimeout(100); await p.touchscreen.tap(x, y) } else await p.mouse.dblclick(x, y)
      await p.waitForTimeout(300); await rest10(p)
    }
    const key10 = async (p, ...keys) => { await p.locator('#canvas').focus(); for (const k of keys) { await p.keyboard.press(k); await p.waitForTimeout(700); await rest10(p) } }
    const SIZES10 = [['390', [{ width: 390, height: 844 }, { touch: true }]], ['320', [{ width: 320, height: 568 }, { touch: true }]], ['200%', [{ width: 720, height: 450 }, { dpr: 2 }]]]
    /** Each landing as its link opens it, by size: its card's rect, the zoom and what is selected. */
    const links10 = new Map()
    const link10 = async (size, vp, id) => {
      const key = `${size} ${id}`
      if (!links10.has(key)) { const p = await open10(vp, `?in=${id}`); const v = await look10(p, [id]); links10.set(key, { r: v.r[id], z: v.z, sel: v.sel }); await p.context().close() }
      return links10.get(key)
    }
    const near10 = (a, b) => !!a && !!b && a.every((v, k) => Math.abs(v - b[k]) <= 1)
    /** The view rests on `id` as the place, its card where its link puts it (within 1 px). */
    const onLink = async (size, vp, p, id) => { const v = await look10(p, [id]), l = await link10(size, vp, id); return { ok: v.here.at(-1) === id && near10(v.r[id], l.r), got: `${v.here.join('>')} ${JSON.stringify(v.r[id])} z ${v.z.toFixed(3)}; link ${JSON.stringify(l.r)} z ${l.z.toFixed(3)}`, v } }

    // K1/K2: by every route, each landing rests on its link's frame; one step in or out (a 1.5x or 0.67x pinch, one
    // notch, + or -) moves exactly one landing. (390 pinch to This month rested at y = -128, the band off the map; 200%
    // five notches cut This week at the left and top; a 1.3x pinch or one notch sprang back.)
    for (const [size, vp] of SIZES10) {
      const routes = [
        ['', 'p:harbor', 'a step in over Harbor on the portfolio', p => step10(p, 'p:harbor', 1.5)],
        ['?in=p:harbor', 'h:harbor:week', 'a step in over This week', p => step10(p, 'h:harbor:week', 1.5, 0.2)],
        ['?in=p:harbor', 'h:harbor:week', 'a double tap on This week\'s band', p => dbl10(p, 'h:harbor:week', 0.02)],
        ['?in=h:harbor:week', 'i:e-sync', 'a step in over the epic', p => step10(p, 'i:e-sync', 1.5)],
        ['?in=h:harbor:week', 'i:e-sync', 'a double tap on the epic', p => dbl10(p, 'i:e-sync', 0.1)],
        ['?in=i:e-sync', 'i:sync-queue', 'a step in over the queue item', p => step10(p, 'i:sync-queue', 1.5)],
        ['?in=i:e-sync', 'i:sync-queue', 'a double tap on the queue item', p => dbl10(p, 'i:sync-queue')],
        ['?in=i:sync-queue', 'i:e-sync', 'a step out from the item', p => step10(p, 'i:sync-queue', 0.67)],
        ['?in=i:sync-queue', 'i:e-sync', '- from the item', p => key10(p, '-')],
        ['?in=i:e-sync', 'h:harbor:week', 'a step out from the epic', p => step10(p, 'i:e-sync', 0.67)],
        ['?in=h:harbor:week', 'p:harbor', '- from This week', p => key10(p, '-')],
        ['?in=i:sync-queue', 'i:e-sync', 'its crumb from the item', async p => { await p.locator('#crumbs .crumb[data-node="i:e-sync"]').click(); await rest10(p) }],
        ['', 'i:e-sync', 'a search pick', async p => { await p.locator('#btn-search').click(); await p.locator('#search input').fill('sync you can trust'); await p.keyboard.press('Enter'); await rest10(p) }],
      ]
      for (const [q, id, how, go] of routes) {
        const p = await open10(vp, q)
        await go(p)
        const { ok, got } = await onLink(size, vp, p, id)
        check(`R10 K2 ${size}: ${how} rests on ${id} framed as its link frames it`, ok, got)
        if (!ok) await shot10(p, `K2-${size}-${id}-${how}`)
        await p.context().close()
      }
      // + from the portfolio lands the product under the map's centre in one press; - takes it back to the fit in one.
      for (const [base, name] of [['', 'samples'], ['', 'program']]) {
        if (name === 'program' && !(await api('/api/products')).some(s => s.product.id === 'atlas-payments')) continue
        const p = await open10(vp, base)
        const fit = await look10(p)
        await key10(p, '+')
        const a = await look10(p), P = a.here.at(-1)
        const l = P ? await link10(size, vp, P) : null, r = P ? (await look10(p, [P])).r[P] : null
        await key10(p, '-')
        const b = await look10(p)
        check(`R10 K1 ${size}: + from the portfolio lands the product under the centre in one press, framed as its link; - returns to the fit in one`, a.here.length === 2 && near10(r, l?.r) && b.here.length === 1 && Math.abs(b.z / fit.z - 1) < 0.01, `${a.here.join('>')} ${JSON.stringify(r)} link ${JSON.stringify(l?.r)}; back z ${b.z.toFixed(3)} fit ${fit.z.toFixed(3)}`)
        await p.context().close()
      }
      // + from the epic reaches an item, its own link's frame.
      {
        const p = await open10(vp, '?in=i:e-sync')
        await key10(p, '+')
        const v = await look10(p), id = v.here.at(-1), r = (await look10(p, [id])).r[id], l = await link10(size, vp, id)
        check(`R10 K1 ${size}: + from the epic lands on the item under the centre, framed as its link`, v.here.length === 5 && near10(r, l.r), `${v.here.join('>')} ${JSON.stringify(r)} link ${JSON.stringify(l.r)}`)
        await p.context().close()
      }
    }
    // The program on a 390 phone: a 1.3x pinch over Payments opens it as its link does; a 0.7x pinch out of its week
    // steps out one landing, to Payments.
    if ((await api('/api/products')).some(s => s.product.id === 'atlas-payments')) {
      const vp = SIZES10[0][1]
      {
        const p = await open10(vp)
        const r = (await look10(p, ['p:atlas-payments'])).r['p:atlas-payments']
        await pinch10(p, p.box.x + r[0] + r[2] / 2, p.box.y + r[1] + r[3] / 2, 60, 78)
        const { ok, got } = await onLink('390', vp, p, 'p:atlas-payments')
        check('R10 K1 390 program: a 1.3x pinch over Payments opens it, framed as its link', ok, got)
        await p.context().close()
      }
      {
        const p = await open10(vp, '?in=h:atlas-payments:week')
        await pinch10(p, p.box.x + 195, p.box.y + 300, 90, 63)
        const { ok, got } = await onLink('390', vp, p, 'p:atlas-payments')
        check('R10 K1 390 program: a 0.7x pinch out of Payments\' week steps out to Payments, framed as its link', ok, got)
        await p.context().close()
      }
    }
    // 200%: a lone notch every 700 ms steps one landing each; a burst of eight from the epic rests on an item, the place
    // (it rested at 11.9 with the epic still the place).
    {
      const vp = SIZES10[2][1], p = await open10(vp, '?in=p:harbor')
      const path = []
      for (const [id, fy] of [['i:e-sync', 0.1], ['i:e-sync', 0.1], ['i:sync-queue', 0.5]]) { await step10(p, id, 1.5, fy); path.push((await look10(p)).here.at(-1)) }
      check('R10 K1 200%: three lone notches over the epic step product -> This week -> epic -> item, one landing each', path.join() === 'h:harbor:week,i:e-sync,i:sync-queue', path.join())
      await p.context().close()
      const q = await open10(vp, '?in=i:e-sync')
      const e = (await look10(q, ['i:sync-queue'])).r['i:sync-queue']
      await notches10(q, q.box.x + e[0] + e[2] / 2, q.box.y + e[1] + e[3] / 2, 8)
      const v = await look10(q, ['i:sync-queue'])
      check('R10 K1 200%: a burst of eight notches from the epic rests on the item as the place, framed as its link', v.here.at(-1) === 'i:sync-queue' && near10(v.r['i:sync-queue'], (await link10('200%', vp, 'i:sync-queue')).r), `${v.here.join('>')} z ${v.z.toFixed(3)} ${JSON.stringify(v.r)}`)
      await q.context().close()
    }

    // K3: the address reopens the place and the selection it recorded: Harbor at its own zoom, the item revealed by a
    // pan (320: Right, Down, Down, Right said in=p:harbor&at=i:export-menu and the reload zoomed into the item).
    const reload10 = async p => { await p.goto(p.url()); await p.waitForFunction(() => window.__zb?.ready()); await rest10(p) }
    const inMap10 = (v, id) => { const r = v.r[id]; return !!r && r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= v.W + 0.5 && r[1] + Math.min(r[3], 60) <= v.H + 0.5 }
    for (const [size, vp, place] of [[...SIZES10[1], 'p:harbor'], [...SIZES10[0], 'p:atlas-payments'], [...SIZES10[2], 'p:atlas-payments']]) {
      if (place === 'p:atlas-payments' && !(await api('/api/products')).some(s => s.product.id === 'atlas-payments')) continue
      const p = await open10(vp, `?in=${place}`)
      await key10(p, 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowRight')
      const a = await look10(p)
      await reload10(p)
      const b = await look10(p, [a.sel]), l = await link10(size, vp, place)
      await shot10(p, `K3-${size}-${place}-reload`)
      check(`R10 K3 ${size}: after Right, Down, Down, Right in ${place}, a reload reopens ${place} at its own zoom with ${a.sel} selected and in view`, a.here.at(-1) === place && b.here.at(-1) === place && b.sel === a.sel && a.sel !== place && Math.abs(b.z / l.z - 1) < 0.005 && inMap10(b, a.sel) && b.url === a.url, `${a.url} ${a.here.join('>')} -> ${b.url} ${b.here.join('>')} sel ${b.sel} z ${b.z.toFixed(3)} (link ${l.z.toFixed(3)}) ${JSON.stringify(b.r)}`)
      await p.context().close()
    }

    // K4: at 200% one Right from Harbor selects This week without moving Harbor sideways (its left edge went 14 -> 120,
    // pushing This month off the map).
    {
      const p = await open10(SIZES10[2][1], '?in=p:harbor')
      const a = await look10(p, ['p:harbor', 'h:harbor:month'])
      await key10(p, 'ArrowRight')
      const b = await look10(p, ['p:harbor', 'h:harbor:month', 'h:harbor:week'])
      check('R10 K4 200%: Right selects This week and moves the view only on the axis it needs (none here): Harbor\'s left edge and This month stay', b.sel === 'h:harbor:week' && Math.abs(b.r['p:harbor'][0] - a.r['p:harbor'][0]) <= 1 && b.r['h:harbor:month'][0] + b.r['h:harbor:month'][2] <= b.W + 0.5 && b.r['h:harbor:week'][1] >= -0.5, `${JSON.stringify(a.r)} -> ${JSON.stringify(b.r)}`)
      await p.context().close()
    }

    // K5: a gesture landing on a column with the product selected shows the column in Details, as its link does (200%
    // Details stayed on Harbor Notes after wheeling into This week).
    for (const [size, vp] of [SIZES10[0], SIZES10[2]]) {
      const p = await open10(vp, '?at=p:harbor')
      await step10(p, 'h:harbor:week', 1.5, 0.2)
      const v = await look10(p)
      check(`R10 K5 ${size}: a step into This week with Harbor selected leaves nothing selected and Details on This week`, v.here.at(-1) === 'h:harbor:week' && v.sel === null && v.details.includes('This week'), `${v.here.join('>')} sel ${v.sel} details ${v.details}`)
      await p.context().close()
    }

    // K6: a double tap on the epic leaves nothing selected, as its link (a ring and dimmed neighbours before).
    for (const [size, vp] of SIZES10) {
      const p = await open10(vp, '?in=h:harbor:week')
      await dbl10(p, 'i:e-sync', 0.1)
      const v = await look10(p), l = await link10(size, vp, 'i:e-sync')
      check(`R10 K6 ${size}: a double tap on the epic lands on it with nothing selected, as its link`, v.here.at(-1) === 'i:e-sync' && v.sel === null && l.sel === null, `${v.here.join('>')} sel ${v.sel} (link ${l.sel})`)
      await p.context().close()
    }

    // K7: Mark done from the epic's landing with the item selected, then Undo: back on the epic's landing at its zoom,
    // the item selected and clear of the notice and the sheet (390 and 200% went to the item's own landing).
    for (const [size, vp] of [SIZES10[0], SIZES10[2], SIZES10[1]]) {
      const p = await open10(vp, '?in=i:e-sync&at=i:sync-queue')
      const a = await look10(p)
      if (p.touch) { await p.locator('#sheet-grip').click(); await rest10(p) }
      await p.locator('#details [data-act="done"]').click(); await p.waitForTimeout(1500); await rest10(p)
      await p.locator('#undo-note [data-act="undo-note"]').click(); await p.waitForTimeout(1500); await rest10(p)
      const b = await look10(p, ['i:sync-queue'])
      const clear = await p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect(), r = window.__zb.cardRect('i:sync-queue')
        return ['#undo-note', '#dock'].every(sel => {
          const o = document.querySelector(sel).getBoundingClientRect()
          if (!o.width || !o.height || document.querySelector(sel).hidden) return true
          const ox = o.left - s.left, oy = o.top - s.top
          return ox >= r[0] + r[2] || ox + o.width <= r[0] || oy >= r[1] + r[3] || oy + o.height <= r[1]
        }) && r[1] >= -0.5 && r[1] + r[3] <= s.height + 0.5
      })
      await shot10(p, `K7-${size}-undone`)
      check(`R10 K7 ${size}: Undo after Mark done returns to the epic's landing at its zoom, the item selected and clear of the notice and the sheet`, b.here.at(-1) === 'i:e-sync' && Math.abs(b.z / a.z - 1) < 0.005 && b.sel === 'i:sync-queue' && clear, `${a.here.join('>')} z ${a.z.toFixed(3)} -> ${b.here.join('>')} z ${b.z.toFixed(3)} sel ${b.sel} clear ${clear} ${JSON.stringify(b.r)}`)
      await p.context().close()
    }

    // K8: on a desktop the wheel goes into a product once its card has grown enough, in four or five lone notches for
    // Harbor among three products and Payments among a dozen (Payments took ten; Harbor in the program never opened).
    for (const id of ['p:harbor', 'p:atlas-payments']) {
      if (id === 'p:atlas-payments' && !(await api('/api/products')).some(s => s.product.id === 'atlas-payments')) continue
      const p = await open10([{ width: 1440, height: 900 }, {}])
      const r = (await look10(p, [id])).r[id]
      let n = 0
      for (; n < 8 && (await look10(p)).here.at(-1) !== id; n++) await notches10(p, p.box.x + r[0] + r[2] / 2, p.box.y + r[1] + r[3] / 2, 1, 0)
      const v = await look10(p, [id]), l = await link10('1440', [{ width: 1440, height: 900 }, {}], id)
      check(`R10 K8 1440: ${id} is gone into by lone wheel notches in four or five, resting on its link's frame`, n >= 4 && n <= 5 && near10(v.r[id], l.r), `${n} notches, ${JSON.stringify(v.r[id])} link ${JSON.stringify(l.r)}`)
      await p.context().close()
    }
  }
  // ======== end round ten camera

  // ======== Round nine canvas (council C1-C9): a band's name over what it says and over its columns, counts that keep
  // "of N", goals inside their bands, windows, chips sized to the place, quote footers, phone epics.
  // (Reads the samples and the program as round eight canvas left them.)
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest9 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    const open9 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest9(p)
      return p
    }
    const shot9 = (p, name) => p.screenshot({ path: `${SHOTS}/R9-${name.replace(/\W+/g, '-')}.png` })
    const look9 = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), f = document.querySelector('#zoomctl').getBoundingClientRect()
      return { W: s.width, H: s.height, fit: [f.left - s.left, f.top - s.top, f.width, f.height], here: window.__zb.here(), words: window.__zbText().filter(t => t.alpha > 0.5), chips: window.__zbChips(), parents: Object.fromEntries(window.__zbText().map(t => [t.id, window.__zbParent(t.id)])) }
    })
    const one9 = t => `${t.id} ${t.role} "${t.text.replace(/\n/g, ' / ')}" @${t.px.toFixed(1)}`
    const phone320 = [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], phone390 = [{ width: 390, height: 844 }, { touch: true }, 'phone 390']
    const z200 = [{ width: 720, height: 450 }, { dpr: 2 }, '200%'], d1440 = [{ width: 1440, height: 900 }, {}, '1440'], d1920 = [{ width: 1920, height: 1080 }, {}, '1920']
    /**
     * A view's band hierarchy (bands.ts NAME_OVER): every band's name at least 1.15 times what its band says beside and under
     * it (tally, new material, goal) and an open product's name 1.15 times its columns' names; no goal anywhere larger than
     * the place's own name.
     */
    const bands9 = v => {
      const bad = [], by = (id, role) => v.words.find(w => w.id === id && w.role === role)
      for (const t of v.words.filter(w => w.role === 'htitle')) {
        for (const role of ['hfoot', 'halert', 'hgoal']) { const o = by(t.id, role); if (o && t.px < 1.15 * o.px - 0.05) bad.push(`${one9(t)} over ${role} @${o.px.toFixed(1)}`) }
        if (t.id.startsWith('p:')) for (const c of v.words.filter(w => w.role === 'htitle' && v.parents[w.id] === t.id)) if (t.px < 1.15 * c.px - 0.05) bad.push(`${one9(t)} over its column ${one9(c)}`)
        // An open epic's name over its cards' names (C8: a phone's epic read by width draws its cards large).
        if (t.id.startsWith('i:')) for (const c of v.words.filter(w => w.role === 'title' && v.parents[w.id] === t.id)) if (t.px < 1.15 * c.px - 0.05) bad.push(`${one9(t)} over its card ${one9(c)}`)
      }
      const place = v.here.at(-1), own = v.words.find(w => w.id === place && w.role === 'htitle')
      if (own) for (const g of v.words.filter(w => w.role === 'hgoal' && w.px > own.px + 0.05)) bad.push(`${one9(g)} over the place's name @${own.px.toFixed(1)}`)
      return bad
    }

    // C1: a band's name reads over its tally, new material, goal and its columns' names (320: Harbor Notes 16 px beside
    // "1 of 13 done" at 22 and This week at 26; 1920's week landing: a neighbour's goal 31.7 px over the place's 23.5).
    for (const [[vp, opt, name], q] of [
      [phone320, '?in=p:harbor'], [phone320, '?in=p:trailhead'], [phone390, '?in=p:harbor'], [z200, '?in=p:harbor'], [z200, '?in=p:atlas-payments'],
      [d1440, '?in=p:trailhead'], [d1440, '?in=h:harbor:week'], [d1920, '?in=h:harbor:week'], [d1920, '?in=p:harbor'], [d1440, '?in=p:atlas-payments'],
      [d1440, '?in=i:e-sync'], [z200, '?in=i:e-sync'], [phone390, '?in=i:e-sync'], [phone320, '?in=i:e-search'],
    ]) {
      const p = await open9(vp, q, opt)
      const v = await look9(p), bad = bands9(v), product = q.startsWith('?in=p:') ? q.slice(4) : null
      const own = product ? ['htitle', 'hfoot'].every(r => v.words.some(w => w.id === product && w.role === r)) : true
      check(`R9 C1 ${name} ${q}: every band's name 1.15 times its tally, new material, goal and columns' names${product ? ', the product named with its count' : ''}`, own && bad.length === 0, `${own ? '' : 'product band without its name and count; '}${bad.slice(0, 4).join(' | ')}`)
      await shot9(p, `C1-${name}-${q}`)
      await p.context().close()
    }
    // C1: at 320 every program product lands named in a band with its count and new material (eight of twelve kept only a
    // 13 px name).
    {
      const list = (await api('/api/products')).filter(x => x.product.id.startsWith('atlas-')), ids = list.map(x => x.product.id)
      const bad = []
      const p = await open9(phone320[0], '', phone320[1])
      for (const id of ids) {
        await p.goto(`${BASE}/?in=p:${id}`); await p.waitForFunction(() => window.__zb?.ready()); await rest9(p)
        const v = await look9(p), pid = `p:${id}`, alert = list.find(x => x.product.id === id).ungroomedSources > 0
        const roles = ['htitle', 'hfoot', ...(alert ? ['halert'] : [])].filter(r => !v.words.some(w => w.id === pid && w.role === r))
        if (roles.length) bad.push(`${id} without ${roles.join(', ')}`)
        bad.push(...bands9(v).map(b => `${id}: ${b}`))
      }
      check('R9 C1 phone 320: every program product lands with its name, count and new material in its band, the name over them', ids.length >= 12 && bad.length === 0, `${ids.length} products; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }

    // C2: an epic's count always says how many of how many ("0 of 3 done", a copy "0 of 5 done · 3 here"); only "· 1
    // elsewhere" and "· epic in This month" drop, and nothing is cut (390 said "0 done · 1 elsewhere" for a sliver of a card;
    // 1440's epic band "3 of 5 here · epic in This…").
    for (const [[vp, opt, name], q] of [
      [phone390, '?in=p:harbor'], [phone390, '?in=h:harbor:week'], [phone390, '?in=p:atlas-payments'], [z200, '?in=p:atlas-payments'],
      [d1440, '?in=p:atlas-payments'], [d1440, '?in=h:atlas-payments:week'], [d1920, '?in=h:harbor:week'], [d1920, '?in=h:atlas-payments:week'],
    ]) {
      const p = await open9(vp, q, opt)
      const v = await look9(p)
      const counts = v.words.filter(w => w.id.startsWith('i:') && ['foot', 'hfoot'].includes(w.role) && /\d+ (done|here|elsewhere)/.test(w.text))
      // Round twelve F5: a copy's foot says its home, in a shorter form before none.
      const bad = counts.filter(w => !/^(·  )?\d+ of \d+ done( · \d+ elsewhere| · (epic )?in .+)?$/.test(w.text.replace(/\n/g, ' ')) || w.text.includes('…')).map(one9)
      check(`R9 C2 ${name} ${q}: every epic's count says "N of M done", a copy's with its home, whole`, counts.length >= 1 && bad.length === 0, `${counts.length} counts; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }

    // C3: a column's goal never runs past its band: its last line ends 3 px or more above the band's foot, on two lines
    // only where they fit, else one ending in "…" (Trailhead's "…still there / tomorrow." over the band's edge; "in a day
    // designed." touching it at 390, 200% and in the program at 1440).
    for (const [[vp, opt, name], q] of [
      [phone390, '?in=p:harbor'], [phone390, '?in=p:atlas-payments'], [phone320, '?in=p:trailhead'], [z200, '?in=p:harbor'], [z200, '?in=p:atlas-payments'],
      [d1440, '?in=p:atlas-payments'], [d1440, '?in=p:trailhead'], [d1440, '?in=p:harbor'], [d1920, '?in=p:harbor'], [d1920, '?in=p:atlas-payments'],
    ]) {
      const p = await open9(vp, q, opt)
      const v = await look9(p), goals = v.words.filter(w => w.role === 'hgoal'), bad = []
      for (const g of goals) {
        const b = await p.evaluate(i => window.__zbBand(i), g.id)
        if (g.box[1] + g.box[3] > b[1] + b[3] - 3 + 0.01) bad.push(`${one9(g)} ends ${(b[1] + b[3] - g.box[1] - g.box[3]).toFixed(1)} px above its band's foot`)
        if (g.text.split('\n').length > 2) bad.push(`${one9(g)} on ${g.text.split('\n').length} lines`)
      }
      check(`R9 C3 ${name} ${q}: every column's goal ends 3 px or more inside its band`, goals.length >= 1 && bad.length === 0, `${goals.length} goals; ${bad.slice(0, 4).join(' | ')}`)
      await shot9(p, `C3-${name}-${q}`)
      await p.context().close()
    }

    // C4: a window is shown wherever its band has room for it at 0.6 of the name, or at its 11 px floor where that is at
    // most 0.7 of the name (390's quarters, at 15.8 px, had room and no dates: 0.6 of their name was under the floor). On a
    // phone's product landing that floor is 12 px, up to 0.78 of the name (round fifteen F2).
    for (const [[vp, opt, name], q] of [[phone390, '?in=p:atlas-payments'], [phone390, '?in=p:trailhead']]) {
      const p = await open9(vp, q, opt)
      const v = await look9(p), quarters = v.words.filter(w => w.role === 'htitle' && /^Q\d \d{4}$/.test(w.text)), bad = []
      for (const t of quarters) {
        const s = v.words.find(w => w.id === t.id && w.role === 'hsub'), b = await p.evaluate(i => window.__zbBand(i), t.id)
        if (b[0] < 0 || b[0] + b[2] > v.W) continue
        if (!s) bad.push(`${one9(t)} without its window`)
        else if (s.px < 12 - 0.05 || s.px > Math.max(0.6 * t.px, 12) + 0.05 || s.px > 0.78 * t.px + 0.05) bad.push(`${one9(s)} beside ${one9(t)}`)
      }
      check(`R9 C4 ${name} ${q}: every whole quarter's band shows its window, 12 px to 0.78 of its name`, quarters.length >= 1 && bad.length === 0, `${quarters.length} quarters; ${bad.slice(0, 4).join(' | ')}`)
      await shot9(p, `C4-${name}-${q}`)
      await p.context().close()
    }

    // C5: only the selected card's quotes are "in the details panel"; a card not selected says how many it holds ("1 more
    // quote"), as the panel shows another card (1440 after a pan, after Mark done). Read with the sheet open, where the
    // short map holds one quote and counts the other.
    for (const [[vp, opt, name], sel] of [[phone320, false], [phone320, true]]) {
      const p = await open9(vp, `?in=i:sync-queue${sel ? '&at=i:sync-queue' : ''}`, opt)
      await p.locator('#dock .grip').click(); await rest9(p)
      const v = await look9(p), more = v.words.filter(w => w.role === 'omore')
      const ok = more.length >= 1 && more.every(w => (sel ? / in the details panel$/ : /^\d+ (more )?quotes?$/).test(w.text.replace(/\n/g, ' ')))
      check(`R9 C5 ${name} the queue's open face, ${sel ? 'selected' : 'not selected'}: its count of quotes ${sel ? 'points to the details panel' : 'says "1 more quote"'}`, ok, more.map(one9).join(' | '))
      await p.context().close()
    }

    // C6: chips' words are 12 px at least and grow with the place's (1440's epic landing: 10 px chips beside 34 px names);
    // a pill's insets are even round its letters; no leader runs within 12 px of Fit; a link inside one epic whose far end
    // is off the map stays a dashed "continues" line with no stub on a narrow map (320: "Merge edit…" over a card border).
    for (const [[vp, opt, name], q, least] of [[d1440, '?in=i:e-sync', 15], [d1920, '?in=i:sync-queue&at=i:sync-queue', 15], [z200, '?in=i:sync-queue&at=i:sync-queue', 12], [phone390, '?in=i:sync-queue', 12], [phone320, '?in=i:sync-queue', 12]]) {
      const p = await open9(vp, q, opt)
      const v = await look9(p), bad = []
      const pills = v.chips.filter(c => !c.stub)
      for (const c of pills) {
        const w = v.words.find(t => t.role === 'chip' && t.text.replace(/\n/g, ' ') === c.text.replace(/\n/g, ' '))
        if (!w) { bad.push(`"${c.text}" without its words`); continue }
        if (w.px < least - 0.05) bad.push(`${one9(w)} under ${least} px`)
        const l = w.box[0] - c.x, r = c.x + c.w - (w.box[0] + w.box[2])
        if (!c.text.includes('\n') && Math.abs(l - r) > 1.5) bad.push(`"${c.text}" insets ${l.toFixed(1)} and ${r.toFixed(1)}`)
        // Fit over the map, where it floats there (round nine page puts it in the sheet's grip row on a phone).
        const f = v.fit, m = 12 - 0.5, onMap = f[2] > 0 && f[0] < v.W && f[0] + f[2] > 0 && f[1] < v.H && f[1] + f[3] > 0
        if (c.path && onMap) for (let k = 0; k + 3 < c.path.length; k += 2) {
          const [x0, y0, x1, y1] = c.path.slice(k, k + 4)
          if (Math.max(x0, x1) > f[0] - m && Math.min(x0, x1) < f[0] + f[2] + m && Math.max(y0, y1) > f[1] - m && Math.min(y0, y1) < f[1] + f[3] + m && f[2] > 0) bad.push(`"${c.text}" leader within 12 px of Fit`)
        }
      }
      check(`R9 C6 ${name} ${q}: chips at ${least} px or more, even insets, no leader round Fit`, pills.length >= 1 && bad.length === 0, `${pills.length} chips; ${bad.slice(0, 4).join(' | ')}`)
      await shot9(p, `C6-${name}-${q}`)
      await p.context().close()
    }
    {
      // Round eleven F6: Harbor's landing at 320 keeps its epics folded, so the queue is read at its epic's landing.
      const p = await open9(phone320[0], '?in=i:e-sync', phone320[1])
      const edges = await p.evaluate(() => window.__zbEdges()), chips = await p.evaluate(() => window.__zbChips())
      // Round ten F2: at 320 the sync epic lands open, its items one across, so its queue's link to "Merge edits…" below the
      // map is the queue's own link (round ten L2: the same at every size): it ends in a chip or a "+1 link" stub naming its
      // card, never a bare line out of the map.
      const sync = edges.filter(e => e.s === 'i:sync-queue' && e.t !== 'i:sync-retry')
      check('R9 C6 phone 320 Sync\'s landing: the queue\'s link to its item off the map ends in a chip or a "+1 link" stub', sync.length >= 1 && chips.some(c => c.id === 'i:sync-merge' && c.near === 'i:sync-queue'), `${JSON.stringify(sync.map(e => [e.s, e.t, e.kind]))}; ${chips.map(c => `${c.text} ${c.id}`).join(' | ')}`)
      await p.context().close()
    }
    // C6: at the queue's landing at 320 its "blocks:" link to Retry has a whole chip. (Selected, its ring leaves no gutter
    // 1 px clear of it there, and the queue says "+2 links": round thirteen L4.) (200%'s epic landing with nothing
    // selected: round ten L2, in the Round ten links block.)
    {
      const s = await open9(phone320[0], '?in=i:sync-queue', phone320[1])
      const v = await look9(s), retry = v.chips.find(c => c.id === 'i:sync-retry')
      check('R9 C6 phone 320 item: "blocks: Retry sends with backoff" whole in the room the item leaves under it, not a stub over its words', !!retry && !retry.stub && !retry.text.includes('…') && retry.y >= (await s.evaluate(() => { const r = window.__zb.cardRect('i:sync-queue'); return r[1] + r[3] })) - 0.5, JSON.stringify(retry))
      await shot9(s, 'C6-phone-320-item')
      await s.context().close()
    }

    // C7: a quote's citation never wraps on its separator ("Planning call, 24 Nov · / line 5" at 200%): no line of any
    // text opens or ends on "·", and "line 5" stays together.
    for (const [[vp, opt, name], q] of [[z200, '?in=i:sync-queue&at=i:sync-queue'], [phone320, '?in=i:sync-queue&at=i:sync-queue'], [phone390, '?in=i:sync-queue&at=i:sync-queue'], [d1440, '?in=i:sync-queue&at=i:sync-queue']]) {
      const p = await open9(vp, q, opt)
      const v = await look9(p), cites = v.words.filter(w => /^qc\d+$/.test(w.role))
      const bad = v.words.filter(w => w.text.split('\n').some((l, k, all) => /^· |^·$/.test(l) || (k < all.length - 1 && (/ ·$/.test(l) || /(^| )lines?$/.test(l))))).map(one9)
      check(`R9 C7 ${name} item: no line opens or ends on "·" and "line N" stays together`, cites.length >= 1 && bad.length === 0, `${cites.map(c => c.text.replace(/\n/g, ' / ')).join(' | ')}; ${bad.slice(0, 3).join(' | ')}`)
      await shot9(p, `C7-${name}`)
      await p.context().close()
    }
  }
  // ======== end round nine canvas

  // ======== Round nine page (council P1-P4): Fit off a narrow map, the Undo notice ends with the undo, the log's pill
  // ends its title, chips clear of the notice
  {
    const rest9 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(350) } await p.waitForFunction(() => window.__zb.settled()) }
    const open9 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest9(p)
      return p
    }
    const shot9 = (p, name) => p.screenshot({ path: `${SHOTS}/R9-P-${name.replace(/[^\w-]+/g, '-')}.png` })
    const sizes9 = [[{ width: 1440, height: 900 }, {}, '1440'], [{ width: 1920, height: 1080 }, {}, '1920'], [{ width: 720, height: 450 }, { dpr: 2 }, '200%'], [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, 'phone 390'], [{ width: 320, height: 568 }, { touch: true, dpr: 2 }, 'phone 320']]
    /** Where Fit is and what it says, and every product card whole on the map that draws no "N of M done". */
    const fit9 = p => p.evaluate(() => {
      const box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] }, hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
      const f = document.getElementById('zoom-fit'), ctl = document.getElementById('zoomctl'), s = box(document.getElementById('stage')), fb = box(f), g = box(document.getElementById('sheet-grip'))
      const home = ctl.closest('#stage') ? 'map' : ctl.closest('#dock') ? 'sheet' : ctl.closest('#bar') ? 'bar' : 'none'
      const text = window.__zbText(), W = s[2], H = s[3]
      const noCount = window.__zbCards().filter(c => c.id.startsWith('p:') && c.box[0] >= 0 && c.box[1] >= 0 && c.box[0] + c.box[2] <= W && c.box[1] + c.box[3] <= H)
        .filter(c => !text.some(t => /^\d+ of \d+ (items )?done/.test(t.text) && t.box[0] >= c.box[0] - 1 && t.box[0] + t.box[2] <= c.box[0] + c.box[2] + 1 && t.box[1] >= c.box[1] - 1 && t.box[1] + t.box[3] <= c.box[1] + c.box[3] + 1)).map(c => c.id)
      return { home, words: f.textContent, name: f.getAttribute('aria-label'), onMap: hit(fb, s), h: Math.round(fb[3]), gripRow: Math.abs(fb[1] + fb[3] / 2 - (g[1] + g[3] / 2)) <= 4 && fb[0] >= g[0] + g[2], inBar: hit(fb, box(document.getElementById('bar'))) && fb[1] + fb[3] <= s[1], plusMinus: ['zoom-in', 'zoom-out'].map(i => document.getElementById(i).offsetWidth > 0), noCount, x: window.scrollX + document.documentElement.scrollWidth - innerWidth }
    })

    // P1: on a narrow map (a phone, or a map under 800 px wide at 200%) Fit leaves the map for the page's chrome (the sheet's
    // grip row beside Details, the toolbar), so the portfolio fits whole with every product's count; a wide map keeps it.
    const server = children.findLast(c => c.spawnargs.includes('scripts/fake-server.mjs') && c.exitCode === null && !c.killed)
    await new Promise(resolve => { server.removeAllListeners('exit'); server.once('exit', resolve); server.kill() })
    children.splice(children.indexOf(server), 1)
    await start(['scripts/fake-server.mjs', String(API)], 'fake backlog server')
    const { execFileSync } = await import('node:child_process')
    for (const set of ['samples', 'program']) {
      if (set === 'program') execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
      for (const [vp, opt, name] of sizes9) {
        const p = await open9(vp, '', opt)
        const f = await fit9(p)
        await shot9(p, `P1-${set}-${name}-portfolio`)
        if (vp.width >= 1440) check(`R9 P1 ${set} ${name}: the map buttons stay on the map's foot, + − Fit`, f.home === 'map' && f.words === 'Fit' && f.plusMinus.every(Boolean) && f.noCount.length === 0, JSON.stringify(f))
        else if (vp.width >= 700) check(`R9 P1 ${set} ${name}: Fit is in the toolbar, off the map, saying "Fit all", and every whole product shows its count`, f.home === 'bar' && f.inBar && !f.onMap && f.words === 'Fit all' && f.name === 'Fit all: everything in view' && f.noCount.length === 0 && f.x <= 0, JSON.stringify(f))
        else check(`R9 P1 ${set} ${name}: Fit is in the sheet's grip row beside Details, 44 px, saying "Fit all", and every whole product shows its count`, f.home === 'sheet' && f.gripRow && !f.onMap && f.h >= 44 && f.words === 'Fit all' && f.name === 'Fit all: everything in view' && f.noCount.length === 0 && f.x <= 0, JSON.stringify(f))
        // Inside a product Fit says it shows the product, and takes the view back out to the portfolio from there.
        if (set === 'samples') {
          await p.goto(`${BASE}/?in=h:harbor:week`); await p.waitForFunction(() => window.__zb?.ready()); await rest9(p)
          const inside = await fit9(p)
          await p.locator('#zoom-fit').click(); await rest9(p)
          const at = await p.evaluate(() => window.__zb.here().at(-1))
          check(`R9 P1 ${name}: in a column Fit says "${vp.width < 1440 ? 'Fit product' : 'Fit'}" and goes to Harbor Notes`, inside.words === (vp.width < 1440 ? 'Fit product' : 'Fit') && inside.name === `${vp.width < 1440 ? 'Fit product' : 'Fit'}: the whole product in view` && at === 'p:harbor', `${JSON.stringify(inside)} then ${at}`)
        }
        await p.context().close()
      }
    }
    // With the phone's sheet open Fit keeps the row's right end, beside Map, as "Fit"; Tab goes grip, Fit, then the tabs.
    for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
      const p = await open9(vp, '?in=h:harbor:week', { touch: true, dpr: 2 })
      await p.locator('#sheet-grip').tap(); await rest9(p)
      const o = await p.evaluate(() => {
        const b = id => document.getElementById(id).getBoundingClientRect(), f = b('zoom-fit'), g = b('sheet-grip'), t = b('dock-tabs'), d = b('dock')
        return { words: document.getElementById('zoom-fit').textContent, h: Math.round(f.height), right: Math.round(d.right - f.right), besideMap: f.left >= g.right && Math.abs(f.top - g.top) <= 2, clearOfTabs: t.right <= g.left, order: [...document.querySelectorAll('#dock button')].filter(e => e.offsetWidth).slice(0, 4).map(e => e.id) }
      })
      await shot9(p, `P1-sheet-open-${vp.width}`)
      check(`R9 P1 phone ${vp.width} sheet open: Fit sits at the row's right end beside Map, 44 px, and the tabs keep clear`, o.words === 'Fit' && o.h >= 44 && o.right >= 8 && o.right <= 12 && o.besideMap && o.clearOfTabs && o.order.join() === 'sheet-grip,zoom-fit,tab-details,tab-log', JSON.stringify(o))
      await p.context().close()
    }

    // P2: the Undo notice ends with the undo: after Ctrl+Z, its own Undo or the log's, it says 'Undone: … Redo' (never
    // still Undo); round ten L4: a redo says 'Redone: … Undo'. (Round fifteen N5: no "·" before the button.)
    const harbor9 = () => api('/api/products/harbor')
    const status9 = async id => (await harbor9()).items.find(i => i.id === id).status
    const note9 = p => p.evaluate(() => { const n = document.getElementById('undo-note'); return n.hidden ? null : n.innerText.replace(/\s+/g, ' ').trim() })
    const until9 = async (p, f, what) => { for (let k = 0; k < 40; k++) { const v = await f(); if (v) return v; await p.waitForTimeout(100) } return `not ${what}` }
    // The log holds the latest change (Ctrl+Z picks its change from the log the page shows) and the view is at rest.
    const synced9 = async p => { const seq = (await harbor9()).changes.at(-1).seq; await p.waitForFunction(s => document.querySelector(`#log li.change[data-chain~="${s}"]`), seq); await rest9(p) }
    {
      const it = (await harbor9()).items.find(i => i.id === 'dark-flash')
      const p = await open9({ width: 1440, height: 900 }, `?in=i:${it.id}&at=i:${it.id}`)
      // By Ctrl+Z, then Ctrl+Shift+Z.
      await p.locator('#details [data-act="done"]').click()
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden)
      await p.locator('#canvas').focus(); await p.keyboard.press('Control+z')
      const byKey = await until9(p, async () => (await status9(it.id)) === 'open' && (await note9(p))?.endsWith('Redo') && note9(p), 'undone')
      await shot9(p, 'P2-1440-ctrl-z')
      check('R9 P2 1440: after Mark done and Ctrl+Z the notice says \'Undone: marked done "…" Redo\', never Undo', byKey === `Undone: marked done "${it.title}" Redo`, `${byKey}; ${await status9(it.id)}`)
      await p.keyboard.press('Control+Shift+z')
      const redone = await until9(p, async () => (await status9(it.id)) === 'done' && (await note9(p))?.startsWith('Redone') && note9(p), 'redone')
      await shot9(p, 'P2-1440-ctrl-shift-z')
      check('R10 L4 1440: Ctrl+Shift+Z redoes it and the notice says \'Redone: marked done "…" Undo\'', redone === `Redone: marked done "${it.title}" Undo`, `${redone}; ${await status9(it.id)}`)
      await synced9(p); await p.keyboard.press('Control+z'); await until9(p, async () => (await status9(it.id)) === 'open', 'open')
      await rest9(p)
      // By the notice's own Undo, then its Redo.
      await p.locator('#details [data-act="drop"]').click()
      // The notice still says the last undo's step until Drop's own replaces it.
      await p.waitForFunction(() => { const n = document.getElementById('undo-note'); return !n.hidden && n.innerText.startsWith('Dropped') })
      await p.locator('#undo-note [data-act="undo-note"]').click()
      const byNote = await until9(p, async () => (await status9(it.id)) === 'open' && (await note9(p))?.endsWith('Redo') && note9(p), 'undone')
      check('R9 P2 1440: the notice\'s own Undo turns it into \'Undone: dropped "…" Redo\'', byNote === `Undone: dropped "${it.title}" Redo`, `${byNote}; ${await status9(it.id)}`)
      await p.locator('#undo-note [data-act="undo-note"]').click()
      const byRedo = await until9(p, async () => (await status9(it.id)) === 'dropped' && (await note9(p))?.startsWith('Redone') && note9(p), 'redone')
      check('R10 L4 1440: its Redo drops the item again and the notice says \'Redone: dropped "…" Undo\'', byRedo === `Redone: dropped "${it.title}" Undo`, String(byRedo))
      await synced9(p); await p.locator('#canvas').focus(); await p.keyboard.press('Control+z'); await until9(p, async () => (await status9(it.id)) === 'open', 'open')
      await rest9(p)
      // By the log's Undo.
      await p.locator('#details [data-act="done"]').click()
      await p.waitForFunction(() => { const n = document.getElementById('undo-note'); return !n.hidden && n.innerText.startsWith('Marked done') })
      await p.locator('#log li.change').first().locator('[data-act="undo"]').click()
      const byLog = await until9(p, async () => (await status9(it.id)) === 'open' && (await note9(p))?.endsWith('Redo') && note9(p), 'undone')
      check('R9 P2 1440: an Undo from the change log turns the notice into its Redo too', byLog === `Undone: marked done "${it.title}" Redo`, `${byLog}; ${await status9(it.id)}`)
      await p.context().close()
    }

    // P4: the Undo notice never covers a link's chip (1440 Drop of the export item in This week: the "blocks: Merge
    // edits…" chip lay half under it at the map's foot).
    {
      const p = await open9({ width: 1440, height: 900 }, '?in=h:harbor:week&at=i:export-menu')
      await p.locator('#details [data-act="drop"]').click()
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden)
      await p.locator('#undo-note [data-act="undo-note"]').focus()
      await rest9(p)
      const c = await p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect(), n = document.getElementById('undo-note').getBoundingClientRect()
        const note = [n.left - s.left, n.top - s.top, n.width, n.height], chips = window.__zb.chipRects().map(k => k.box)
        return { note: note.map(Math.round), chips: chips.map(k => k.map(Math.round)), under: chips.filter(k => k[0] < note[0] + note[2] && note[0] < k[0] + k[2] && k[1] < note[1] + note[3] && note[1] < k[1] + k[3]).length }
      })
      await shot9(p, 'P4-1440-drop')
      check('R9 P4 1440 after Drop: no link chip lies under the Undo notice', c.chips.length >= 1 && c.under === 0 && (await status9('export-menu')) === 'dropped', JSON.stringify(c))
      await p.keyboard.press('Enter'); await until9(p, async () => (await status9('export-menu')) === 'open', 'open')
      await p.context().close()
    }
  }
  // ======== end round nine page

  // ======== Round ten links (council L1-L6): a chip names its card with its verb and 14 letters or more, or is a "+1 link"
  // stub; a link reads the same at every size; chips and leaders keep 12 px inside a wide map; Redo has its notice; the
  // notice sits in an open phone sheet; the 320 grip says the whole portfolio. (The server holds the samples and the
  // 12-team program from round nine page.)
  {
    const rest10 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(350) } await p.waitForFunction(() => window.__zb.settled()) }
    const open10 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest10(p)
      return p
    }
    const shot10 = (p, name) => p.screenshot({ path: `${SHOTS}/R10-L-${name.replace(/[^\w-]+/g, '-')}.png` })
    const hit10 = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
    const p1440 = [{ width: 1440, height: 900 }, {}, '1440'], p1920 = [{ width: 1920, height: 1080 }, {}, '1920'], p200 = [{ width: 720, height: 450 }, { dpr: 2 }, '200%']
    const p390 = [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, 'phone 390'], p320 = [{ width: 320, height: 568 }, { touch: true, dpr: 2 }, 'phone 320']
    /** Every chip and stub on the map: its words, its painted pill (a stub's hit area is 44 px), and the frames and cards about it. */
    const links10 = p => p.evaluate(() => {
      const s = document.getElementById('stage'), text = window.__zbText()
      const chips = window.__zbChips().map(c => { const l = c.stub && text.find(w => w.role === 'chip' && w.text === c.text && w.box[0] >= c.x - 1 && w.box[0] + w.box[2] <= c.x + c.w + 1); return { ...c, pill: l ? [l.box[0] - 6, l.box[1] - 2, l.box[2] + 12, l.box[3] + 4] : [c.x, c.y, c.w, c.h] } })
      return { W: s.clientWidth, H: s.clientHeight, chips, frames: window.__zbFrames(), cards: window.__zbCards(), edges: window.__zbEdges() }
    })
    /**
     * What is wrong with a chip's words: a chip says its verb and the card's whole name, or 10 letters of its whole words and
     * "…" (round eighteen: cut on a word); a stub "+N link(s)", or for one link its verb and name as a chip does.
     */
    const says10 = c => {
      if (c.stub && /^\+\d+ links?$/.test(c.text)) return null
      if (/^continues (from|in) /.test(c.text)) return null
      const m = c.text.replace(/\n/g, ' ').match(/^(blocks|waits on): (.+?)( \+\d+)?$/)
      if (!m) return `${c.stub ? 'stub ' : ''}"${c.text}" has no verb`
      return m[2].endsWith('…') && [...m[2]].length - 1 < 10 ? `"${c.text}" keeps under 10 letters of the name` : null
    }

    // L1: on the 390, 320 and 200% Payments roadmap and every landing of the sync work, no chip is cut to its verb and a few
    // letters ("Automate r…") and no stub lies on an open column's band or edge, or on a card its line does not leave.
    for (const [[vp, opt, name], q] of [
      [p390, '?in=p:atlas-payments'], [p320, '?in=p:atlas-payments'], [p200, '?in=p:atlas-payments'], [p1440, '?in=p:atlas-payments'],
      [p390, '?in=i:e-sync'], [p320, '?in=i:e-sync'], [p200, '?in=i:e-sync'], [p390, '?in=i:sync-queue'], [p320, '?in=i:sync-queue'], [p200, '?in=i:sync-queue'],
      [p390, '?in=h:harbor:week'], [p320, '?in=p:harbor'], [p1440, '?in=i:sync-queue'], [p1920, '?in=i:e-sync&at=i:e-sync'],
    ]) {
      const p = await open10(vp, q, opt)
      const v = await links10(p), bad = []
      for (const c of v.chips) {
        const w = says10(c)
        if (w) bad.push(w)
        if (c.stub) {
          for (const f of v.frames) if (hit10(c.pill, f)) bad.push(`stub "${c.text}" on a band or edge at ${f.map(Math.round)}`)
          for (const b of v.cards) if (b.id !== c.near && hit10(c.pill, b.box)) bad.push(`stub "${c.text}" on ${b.id}`)
        }
      }
      await shot10(p, `L1-${name}-${q}`)
      check(`R10 L1 ${name} ${q}: every chip says its verb and 10 letters of whole words or more, every stub "+N link" or one link named, none on a band, edge or other card`, bad.length === 0, `${v.chips.map(c => c.text).join(' | ')}; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }
    // L1 and L5: 390 and 320 with Details open on the queue, after Mark done and Undo: the notice sits in the sheet under its
    // tabs (a 44 px Redo), never over the map; the queue's two chips both name their card (they squeezed to "Retry sen…").
    for (const [vp, opt, name] of [p390, p320]) {
      const p = await open10(vp, '?in=i:sync-queue&at=i:sync-queue', opt)
      await p.locator('#sheet-grip').tap(); await rest10(p)
      await p.locator('#details [data-act="done"]').click()
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden)
      await p.locator('#undo-note [data-act="undo-note"]').click()
      // The notice turns at once; the map and Details follow once the product is refreshed (Mark done is offered again).
      await p.waitForFunction(() => document.getElementById('undo-note').innerText.includes('Redo') && !!document.querySelector('#details [data-act="done"]')); await rest10(p)
      const n = await p.evaluate(() => {
        const r = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height] }, note = document.getElementById('undo-note'), tabs = r(document.getElementById('dock-tabs'))
        return { text: note.innerText.replace(/\s+/g, ' ').trim(), note: r(note), stage: r(document.getElementById('stage')), dock: r(document.getElementById('dock')), inSheet: note.parentElement.id, belowTabs: r(note)[1] >= tabs[1] + tabs[3] - 0.5, button: r(note.querySelector('button'))[3] }
      })
      const v = await links10(p), bad = v.chips.map(says10).filter(Boolean)
      await shot10(p, `L5-${name}-undone-in-sheet`)
      check(`R10 L5 ${name} sheet open: after Undo the notice says "Undone … · Redo" in the sheet under its tabs, 44 px, off the map`, n.text.startsWith('Undone: marked done "Persist the unsent edit queue') && n.text.endsWith('Redo') && n.inSheet === 'dock' && n.belowTabs && n.button >= 44 && !hit10(n.note, n.stage) && hit10(n.note, n.dock), JSON.stringify(n))
      // (Round twelve L1: where no spot near the queue is free, one "+2 links" in its corner says both.)
      check(`R10 L1 ${name} sheet open after Undo: the queue's chips say their verb and enough of each name, or "+2 links"`, (v.chips.length >= 2 || v.chips.some(c => c.stub && c.text === '+2 links')) && bad.length === 0, `${v.chips.map(c => `${c.stub ? 'stub ' : ''}${c.text}`).join(' | ')}; ${bad.join(' | ')}`)
      // Folded, the sheet gives the notice back to the map's foot.
      await p.locator('#sheet-grip').tap(); await rest10(p)
      const back = await p.evaluate(() => document.getElementById('undo-note').parentElement.id)
      check(`R10 L5 ${name}: with the sheet folded the notice is the map's again`, back === 'stage', back)
      await p.locator('#undo-note [data-act="undo-note"]').click()
      await p.waitForFunction(() => document.getElementById('undo-note').innerText.startsWith('Redone'))
      await p.locator('#undo-note [data-act="undo-note"]').click()
      for (let k = 0; k < 40 && (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue').status !== 'open'; k++) await p.waitForTimeout(100)
      check(`R10 L4 ${name}: the queue is open again after Redo and its Undo`, (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue').status === 'open')
      await p.context().close()
    }

    // L2: at the epic landing on a narrow map the queue's link to "Merge edits…" in This month is its "blocks:" link with its
    // chip, as at 1440, never a grey dashed line out of the map; and its line runs 8 px or more clear of the items' edges.
    for (const [[vp, opt, name], q] of [[p390, '?in=i:e-sync'], [p320, '?in=i:e-sync'], [p200, '?in=i:e-sync'], [p1440, '?in=i:e-sync']]) {
      const p = await open10(vp, q, opt)
      const v = await links10(p)
      const link = v.edges.find(e => e.s === 'i:sync-queue' && e.t !== 'i:sync-retry'), chip = v.chips.find(c => c.id === 'i:sync-merge')
      const items = await p.evaluate(() => ['i:sync-queue', 'i:sync-retry'].map(i => window.__zb.cardRect(i)))
      // Each straight piece of its line beside an item, along its edge, keeps 8 px from it.
      const near = []
      for (const sp of link?.parts ?? []) for (let k = 0; k + 3 < sp.length; k += 2) {
        const [x0, y0, x1, y1] = sp.slice(k, k + 4)
        for (const [x, y, w, h] of items) {
          if (Math.abs(y0 - y1) < 0.5 && Math.min(x0, x1) < x + w - 1 && Math.max(x0, x1) > x + 1) { const d = Math.min(Math.abs(y0 - y), Math.abs(y0 - y - h)); if (d < 8 && !(y0 > y && y0 < y + h)) near.push(`across ${d.toFixed(1)} px from an edge`) }
          if (Math.abs(x0 - x1) < 0.5 && Math.min(y0, y1) < y + h - 1 && Math.max(y0, y1) > y + 1) { const d = Math.min(Math.abs(x0 - x), Math.abs(x0 - x - w)); if (d < 8 && !(x0 > x && x0 < x + w)) near.push(`down ${d.toFixed(1)} px from an edge`) }
        }
      }
      await shot10(p, `L2-${name}-epic`)
      check(`R10 L2 ${name} epic landing: the queue's link to "Merge edits…" is its "blocks:" arrow ending in its chip (or, with no room for one, its "+1 link" stub), 8 px or more off the items`, link?.kind === 'blocks' && !!chip && (chip.stub ? chip.text === '+1 link' || chip.text.startsWith('blocks: Merge edits') : chip.text.startsWith('blocks: Merge edits')) && near.length === 0, `${JSON.stringify(link && { kind: link.kind, parts: (link.parts ?? []).map(sp => sp.map(Math.round)) })}; ${chip?.text}; ${near.join(' | ')}`)
      await p.context().close()
    }

    // L3: on a wide map every chip and every leader keeps 12 px inside the map's edge (1440's epic chip ended 7 px from it,
    // its leader 3 px in, down the edge beside the dock).
    for (const [[vp, opt, name], q] of [[p1440, '?in=i:e-sync'], [p1440, '?in=i:sync-queue'], [p1920, '?in=i:e-sync&at=i:e-sync'], [p1920, '?in=i:sync-queue&at=i:sync-queue'], [p1440, '?in=i:e-sync&at=i:sync-queue']]) {
      const p = await open10(vp, q, opt)
      const v = await links10(p), bad = [], m = 12 - 0.5
      for (const c of v.chips) {
        const [x, y, w, h] = c.pill
        if (x < m || y < m || x + w > v.W - m || y + h > v.H - m) bad.push(`"${c.text}" at ${c.pill.map(Math.round)}`)
        // A leader starts where its line leaves the map; past that first point it runs 12 px in.
        for (let k = 2; c.path && k + 1 < c.path.length; k += 2) if (c.path[k] < m || c.path[k] > v.W - m || c.path[k + 1] < m || c.path[k + 1] > v.H - m) { bad.push(`"${c.text}" leader at ${c.path.slice(k, k + 2).map(Math.round)}`); break }
      }
      await shot10(p, `L3-${name}-${q}`)
      check(`R10 L3 ${name} ${q}: chips and leaders 12 px or more inside the ${v.W} x ${v.H} map`, v.chips.length >= 1 && bad.length === 0, `${v.chips.map(c => `${c.text} ${c.pill.map(Math.round)}`).join(' | ')}; ${bad.join(' | ')}`)
      await p.context().close()
    }

    // L4: the log's Undo and Redo are 24 px tall or more; a disabled Forward reads 4.5:1 on the bar and in a phone's More.
    {
      const contrast = p => p.evaluate(() => {
        const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), lum = c => { const [r, g, b] = c.map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
        const f = document.getElementById('btn-forward'), ground = e => { for (let a = e; a; a = a.parentElement) { const c = getComputedStyle(a).backgroundColor; if (!/rgba\(.*, 0\)$/.test(c) && c !== 'transparent') return c } return 'rgb(0, 0, 0)' }
        const a = lum(rgb(getComputedStyle(f).color)), b = lum(rgb(ground(f)))
        return { disabled: f.disabled, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }
      })
      const p = await open10(p1440[0], '?in=p:harbor')
      const c = await contrast(p)
      const sizes = await p.evaluate(() => [...document.querySelectorAll('#log [data-act="undo"]')].map(b => b.getBoundingClientRect().height))
      check('R10 L4 1440: disabled Forward reads 4.5:1 or more on the bar', c.disabled && c.ratio >= 4.5, JSON.stringify(c))
      check('R10 L4 1440: the log\'s Undo and Redo buttons are 24 px tall or more', sizes.length >= 1 && sizes.every(h => h >= 24), sizes.map(Math.round).join())
      await p.context().close()
      const s = await open10(p390[0], '', p390[1])
      await s.locator('#btn-more').tap()
      const m = await contrast(s)
      check('R10 L4 phone 390: disabled Forward reads 4.5:1 or more in More', m.disabled && m.ratio >= 4.5, JSON.stringify(m))
      await s.context().close()
    }

    // L6: at 320 the folded grip says "Portfolio · N products" whole beside Details and Fit all, on the samples and the program.
    for (const [vp, opt, name] of [p320, p390]) {
      const p = await open10(vp, '', opt)
      const g = await p.evaluate(() => { const n = document.getElementById('grip-name'); return { text: n.textContent, scroll: n.scrollWidth, client: n.clientWidth } })
      await shot10(p, `L6-${name}-grip`)
      check(`R10 L6 ${name}: the grip says "${g.text}" whole`, /^Portfolio · \d+ products$/.test(g.text) && g.scroll <= g.client, JSON.stringify(g))
      await p.context().close()
    }
  }
  // ======== end round ten links

  // ======== Round eleven links (council L1-L6): chips keep 12 px inside a narrow map too, docked on the card their line
  // leaves, their lines and leaders in the middle of its 12 px gutter and never along a card; a stub in its own card has no
  // leader and a tap on it opens the link in Details; a chip naming an item says how they are tied, "continues" names the
  // epic's horizon; a groomer's change is said on a phone; Details says a quarter once and its links are 24 px targets.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest11 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(350) } await p.waitForFunction(() => window.__zb.settled()) }
    const open11 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest11(p)
      return p
    }
    const shot11 = (p, name) => p.screenshot({ path: `${SHOTS}/R11-L-${name.replace(/[^\w-]+/g, '-')}.png` })
    const p1440 = [{ width: 1440, height: 900 }, {}, '1440'], p200 = [{ width: 720, height: 450 }, { dpr: 2 }, '200%']
    const p390 = [{ width: 390, height: 844 }, { touch: true, dpr: 2 }, 'phone 390'], p320 = [{ width: 320, height: 568 }, { touch: true, dpr: 2 }, 'phone 320']
    /** Every chip and stub (its painted pill: a stub's hit area is 44 px), the links' drawn lines, cards and open cards' bands and edges. */
    const look11 = p => p.evaluate(() => {
      const s = document.getElementById('stage'), text = window.__zbText()
      const chips = window.__zbChips().map(c => { const l = c.stub && text.find(w => w.role === 'chip' && w.text === c.text && w.box[0] >= c.x - 1 && w.box[0] + w.box[2] <= c.x + c.w + 1); return { ...c, pill: l ? [l.box[0] - 6, l.box[1] - 2, l.box[2] + 12, l.box[3] + 4] : [c.x, c.y, c.w, c.h] } })
      return { W: s.clientWidth, H: s.clientHeight, chips, edges: window.__zbEdges(), cards: window.__zbCards(), frames: window.__zbFrames() }
    })
    /** Whether a polyline (x, y pairs) runs through or along any rect (x, y, w, h), its edge included. */
    const crosses11 = (pts, rects) => {
      for (let k = 0; k + 3 < pts.length; k += 2) {
        const [x0, y0, x1, y1] = pts.slice(k, k + 4)
        for (const [rx, ry, rw, rh] of rects) {
          let t0 = 0, t1 = 1
          const dx = x1 - x0, dy = y1 - y0
          const clip = (pp, q) => { if (pp === 0) return q >= 0; const r = q / pp; if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r } return true }
          if (clip(-dx, x0 - rx) && clip(dx, rx + rw - x0) && clip(-dy, y0 - ry) && clip(dy, ry + rh - y0) && t0 <= t1) return true
        }
      }
      return false
    }
    const box11 = c => c.pill.map(Math.round).join(',')

    // L1 and L2: on a narrow map every chip and stub sits 12 px or more inside it (390's queue chips were 2 px from its top
    // and side, 200%'s 6); a link's line stops, and a leader runs, 6 px or more in, never along or across a card or an open
    // card's edge (they ran 1 and 3 px in, down the epic's border; 320 Harbor's stub leader crossed Retry's border); a stub
    // inside the card its line leaves has no leader.
    let seen11 = 0
    for (const [[vp, opt, name], q] of [
      [p390, '?in=i:sync-queue'], [p390, '?in=i:e-sync'], [p390, '?in=i:e-sync&at=i:sync-queue'], [p390, '?in=h:harbor:week'], [p390, '?in=p:atlas-payments'],
      [p320, '?in=i:sync-queue'], [p320, '?in=i:e-sync'], [p320, '?in=p:harbor'], [p320, '?in=p:atlas-payments'],
      [p200, '?in=i:sync-queue'], [p200, '?in=i:e-sync'], [p200, '?in=p:harbor'], [p200, '?in=p:atlas-payments'],
    ]) {
      const p = await open11(vp, q, opt)
      const v = await look11(p), bad = [], m = 12 - 0.5, g = 6 - 0.5
      const blocks = [...v.cards.map(c => c.box), ...v.frames]
      for (const c of v.chips) {
        const [x, y, w, h] = c.pill
        if (x < m || y < m || x + w > v.W - m || y + h > v.H - m) bad.push(`"${c.text}" at ${box11(c)}`)
        if (c.path) {
          for (let k = 2; k + 1 < c.path.length; k += 2) if (c.path[k] < g || c.path[k] > v.W - g || c.path[k + 1] < g || c.path[k + 1] > v.H - g) { bad.push(`"${c.text}" leader at ${c.path.slice(k, k + 2).map(Math.round)}`); break }
          if (crosses11(c.path, blocks)) bad.push(`"${c.text}" leader ${c.path.map(Math.round)} along or across a card`)
        }
        const own = v.cards.find(b => b.id === c.near)?.box
        if (c.stub && own && x >= own[0] && y >= own[1] && x + w <= own[0] + own[2] && y + h <= own[1] + own[3] && c.path) bad.push(`"${c.text}" in its own card with a leader`)
      }
      for (const e of v.edges) for (const sp of e.parts) for (let k = 0; k + 1 < sp.length; k += 2) if (sp[k] < g || sp[k] > v.W - g || sp[k + 1] < g || sp[k + 1] > v.H - g) { bad.push(`${e.s}->${e.t} line at ${sp.slice(k, k + 2).map(Math.round)}`); break }
      seen11 += v.chips.length
      await shot11(p, `L1-${name}-${q}`)
      check(`R11 L1 ${name} ${q}: chips and stubs 12 px or more inside the ${v.W} x ${v.H} map, lines and leaders 6 px in and off every card, no leader from a stub in its own card`, bad.length === 0, `${v.chips.map(c => `${c.stub ? 'stub ' : ''}${c.text} ${box11(c)}`).join(' | ')}; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }
    check('R11 L1: the narrow maps above drew chips to check', seen11 >= 10, String(seen11))

    // L3: a chip naming an item says how the two are tied; "continues" names the epic going on in another horizon by that
    // horizon (1440's Later landing said "continues: Persist the unsent edit queue to disk", a link between two items).
    {
      const said = []
      for (const [[vp, opt, name], q] of [[p1440, '?in=h:harbor:later'], [p1440, '?in=h:harbor:month'], [p1440, '?in=p:harbor'], [p390, '?in=h:harbor:month'], [p200, '?in=h:harbor:later']]) {
        const p = await open11(vp, q, opt)
        said.push(...(await look11(p)).chips.filter(c => !c.stub).map(c => ({ at: `${name} ${q}`, text: c.text.replace(/\n/g, ' ') })))
        if (q === '?in=h:harbor:later' && name === '1440') await shot11(p, 'L3-1440-later')
        await p.context().close()
      }
      const later = said.find(s => s.at === '1440 ?in=h:harbor:later')
      const wrong = said.filter(s => !/^(blocks|waits on): .|^continues (from|in) (This week|This month|Later|Q\d \d{4})$/.test(s.text))
      check('R11 L3: the 1440 Later landing\'s link to This week says "continues from This week", and no chip says "continues:" with a card\'s name', later?.text === 'continues from This week' && wrong.length === 0, `${said.map(s => `${s.at}: ${s.text}`).join(' | ')}`)
    }

    // L4: at 320 a tap on a "+1 link" stub goes to the link: the card its line leaves selected, the sheet open on Details
    // with that link's row lit and focused; the named card is the next tap (it jumped to "Merge edits…" with Details folded).
    for (const q of ['?in=i:e-sync']) {
      const p = await open11(p320[0], q, p320[1])
      const stub = (await look11(p)).chips.find(c => c.stub)
      if (!stub) { check(`R11 L4 phone 320 ${q}: a "+1 link" stub to tap`, false, 'no stub'); await p.context().close(); continue }
      const box = await p.locator('#canvas').boundingBox()
      await p.touchscreen.tap(box.x + stub.pill[0] + stub.pill[2] / 2, box.y + stub.pill[1] + stub.pill[3] / 2); await rest11(p)
      const st = await p.evaluate(() => ({ sel: window.__zb.selected(), open: document.getElementById('dock').classList.contains('open'), focus: document.activeElement?.dataset?.node ?? null, lit: [...document.querySelectorAll('#details ul.links button.found')].map(b => b.dataset.node) }))
      await shot11(p, `L4-320-${q}`)
      check(`R11 L4 phone 320 ${q}: a tap on the stub selects ${stub.near}, opens Details and lights and focuses its link to ${stub.id}`, st.sel === stub.near && st.open && st.focus === stub.id && st.lit.join() === stub.id, JSON.stringify(st))
      const row = p.locator('#details ul.links button.found')
      const rows = await row.count()
      if (rows === 1) { await row.click(); await rest11(p) }
      const next = await p.evaluate(() => window.__zb.selected())
      check(`R11 L4 phone 320 ${q}: the lit link's tap goes on to ${stub.id}`, rows === 1 && next === stub.id, `${rows} lit rows; ${next}`)
      await p.context().close()
    }

    // L5 and L6: on a phone a groomer's change is said over the map's foot, above the dock, for six seconds: 'Groomer moved
    // "…" to This month' and Show, with no stray "·" before its button; Show goes to the card, where it glows (the item
    // vanished from This week without a word).
    {
      const p = await open11(p390[0], '?in=h:harbor:week', p390[1])
      const c = await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r11-links', reason: 'Moved Export to This month', ops: [{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'month' } }] }) })
      await p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).catch(() => {})
      const t0 = Date.now()
      const n = await p.evaluate(() => { const e = document.getElementById('undo-note'), r = e.getBoundingClientRect(), d = document.getElementById('dock').getBoundingClientRect(); return { hidden: e.hidden, text: e.innerText.replace(/\s+/g, ' ').trim(), bottom: r.bottom, dock: d.top } })
      await shot11(p, 'L5-390-groomer-notice')
      check('R11 L5 phone 390: a groomer\'s move says \'Groomer moved "Move Export into the note menu" to This month\' with Show, above the dock, no lone "·"', !n.hidden && n.text === 'Groomer moved "Move Export into the note menu" to This month Show' && n.bottom <= n.dock + 0.5, JSON.stringify(n))
      await p.waitForTimeout(Math.max(0, 5000 - (Date.now() - t0)))
      const still = await p.evaluate(() => !document.getElementById('undo-note').hidden)
      await p.waitForTimeout(2000)
      const gone = await p.evaluate(() => document.getElementById('undo-note').hidden)
      check('R11 L5 phone 390: the notice stays five seconds and more, and is gone by seven', still && gone, `${still} ${gone}`)
      await api(`/api/products/harbor/changes/${c.seq}/undo`, { method: 'POST' }); await rest11(p)
      const c2 = await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r11-links', reason: 'Moved Export to This month', ops: [{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'month' } }] }) })
      await p.waitForFunction(() => !!document.querySelector('#undo-note:not([hidden]) [data-act="live-show"]'), null, { timeout: 5000 }).catch(() => {})
      const show = p.locator('#undo-note [data-act="live-show"]'), shows = await show.count()
      if (shows === 1) { await show.tap(); await p.waitForTimeout(400) }
      const glow = await p.evaluate(() => window.__zbHalos().includes('i:export-menu'))
      await rest11(p)
      const at = await p.evaluate(() => ({ sel: window.__zb.selected(), place: window.__zb.here().at(-1) }))
      await shot11(p, 'L5-390-groomer-shown')
      check('R11 L5 phone 390: Show goes to the moved card in This month, where it glows', shows === 1 && glow && at.sel === 'i:export-menu' && (at.place === 'i:export-menu' || at.place === 'h:harbor:month'), JSON.stringify({ shows, glow, ...at }))
      await api(`/api/products/harbor/changes/${c2.seq}/undo`, { method: 'POST' })
      await p.context().close()
      // At 1440 the log shows it: no notice.
      const d = await open11(p1440[0], '?in=h:harbor:week', p1440[1])
      const c3 = await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r11-links', reason: 'Moved Export to This month', ops: [{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'month' } }] }) })
      await d.waitForTimeout(1500)
      check('R11 L5 1440: a groomer\'s change lights its log row, with no notice over the map', await d.evaluate(() => document.getElementById('undo-note').hidden))
      await api(`/api/products/harbor/changes/${c3.seq}/undo`, { method: 'POST' })
      await d.context().close()
    }

    // L6: Details says a quarter once, by what it holds ("Quarter, 1 epic, 3 items", never "Horizon, 1 epic or item" over
    // "1 epic, 3 items"); Rename and its links (Epic, Blocks) are 24 px targets at 1440 (they were 20).
    {
      const p = await open11(p1440[0], '?in=p:atlas-payments&at=p:atlas-payments', p1440[1])
      const rows = await p.evaluate(() => [...document.querySelectorAll('#details .inside li')].map(li => li.innerText.replace(/\s+/g, ' ').trim()))
      const quarters = rows.filter(r => /^Q\d \d{4}/.test(r))
      check('R11 L6 1440 Atlas Payments: every quarter in Details\' Inside list says "Quarter, N epics, M items" once', quarters.length >= 4 && quarters.every(r => /^Q\d \d{4} Quarter, \d+ epics?(, \d+ items?)?$/.test(r)), quarters.slice(0, 3).join(' | '))
      await p.goto(`${BASE}/?in=h:atlas-payments:2028-Q3&at=h:atlas-payments:2028-Q3`); await p.waitForFunction(() => window.__zb?.ready()); await rest11(p)
      const q = await p.evaluate(() => document.getElementById('details').innerText)
      check('R11 L6 1440 Q3 2028 selected: Details says Quarter and what it holds, never "epic or item"', q.startsWith('Quarter\n') && !q.includes('epic or item') && /\d+ epics?, \d+ items?/.test(q), q.slice(0, 160).replace(/\n/g, ' / '))
      await p.goto(`${BASE}/?in=i:sync-queue&at=i:sync-queue`); await p.waitForFunction(() => window.__zb?.ready()); await rest11(p)
      const sizes = await p.evaluate(() => [...document.querySelectorAll('#details button.ghost, #details .field button.link')].map(b => ({ t: b.textContent, h: b.getBoundingClientRect().height })))
      await shot11(p, 'L6-1440-details')
      check('R11 L6 1440 the queue selected: Rename, Epic and Blocks links are 24 px tall or more', sizes.length >= 3 && sizes.every(s => s.h >= 24 - 0.01), sizes.map(s => `${s.t} ${s.h.toFixed(1)}`).join(' | '))
      await p.context().close()
    }
  }
  // ======== end round eleven links
  // ======== Round twelve links (council L1-L3): on a narrow map a link's chip docks beside the card its line leaves, within
  // 20 px of it, off every face (its own too), band and edge, 8 px off the selected card's ring and 12 px inside the map,
  // or that card says "+1 link" itself with no line; desktop chips keep 8 px off the ring; a stub's first tap shows the
  // link in Details on the card that really leaves it, its heading in view, and the second goes on.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest12 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300) } await p.waitForFunction(() => window.__zb.settled()) }
    const ctx12 = async (viewport, { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      return p
    }
    const go12 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest12(p) }
    const shot12 = (p, name) => p.screenshot({ path: `${SHOTS}/R12-L-${name.replace(/[^\w-]+/g, '-')}.png` })
    const sizes12 = [['390', { width: 390, height: 844 }, { touch: true, dpr: 2 }], ['320', { width: 320, height: 568 }, { touch: true, dpr: 2 }], ['200%', { width: 720, height: 450 }, { dpr: 2 }]]
    /** Every chip and stub on the map, measured against the card its line leaves, every face, band and edge, and the ring. */
    const measure12 = () => {
      const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight, text = window.__zbText()
      const cards = window.__zbCards(), frames = window.__zbFrames(), sel = window.__zb.selected()
      const gap = (a, b) => Math.hypot(Math.max(0, b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2])), Math.max(0, b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3])))
      const ov = (a, b) => a[0] < b[0] + b[2] - 0.5 && b[0] < a[0] + a[2] - 0.5 && a[1] < b[1] + b[3] - 0.5 && b[1] < a[1] + a[3] - 0.5
      const ring = sel && window.__zbRing() ? window.__zb.cardRect(window.__zbRing().id) : null
      return window.__zbChips().map(c => {
        const l = c.stub && text.find(w => w.role === 'chip' && w.text === c.text && w.box[0] >= c.x - 1 && w.box[0] + w.box[2] <= c.x + c.w + 1 && w.box[1] >= c.y - 1 && w.box[1] + w.box[3] <= c.y + c.h + 1)
        const pill = l ? [l.box[0] - 6, l.box[1] - 2, l.box[2] + 12, l.box[3] + 4] : [c.x, c.y, c.w, c.h]
        const own = window.__zb.cardRect(c.near)
        const inOwn = pill[0] >= own[0] && pill[1] >= own[1] && pill[0] + pill[2] <= own[0] + own[2] && pill[1] + pill[3] <= own[1] + own[3]
        return {
          text: c.text.replace(/\n/g, ' '), stub: c.stub, near: c.near, pill: pill.map(Math.round), leader: !!c.path, gap: Math.round(gap(pill, own) * 10) / 10, inOwn,
          faces: cards.filter(b => ov(pill, b.box) && !(c.stub && inOwn && b.id === c.near)).map(b => b.id), frame: frames.some(f => ov(pill, f)),
          ring: !!ring && !(c.stub && inOwn) && ov(pill, [ring[0] - 8, ring[1] - 8, ring[2] + 16, ring[3] + 16]),
          edge: Math.min(pill[0], pill[1], W - pill[0] - pill[2], H - pill[1] - pill[3]),
        }
      })
    }
    // (Round fourteen L2: a docked chip goes 8 px inside the map where 12 leaves it no spot 8 px off the ring: 200%'s item
    // landing leaves 49 px over the card, 2 short; a stub stays 12 px in.)
    const wrong12 = r => [r.stub ? !r.inOwn && 'a stub outside its card' : r.gap > 56 && `${r.gap} px from its card`, r.leader && 'a leader', r.faces.length && `on ${r.faces.join(',')}`, r.frame && 'on a band or edge', r.ring && 'on the ring', r.edge < (r.stub ? 12 : 8) - 0.5 && `${Math.round(r.edge)} px from the map's edge`].filter(Boolean)

    // L1: every narrow landing of a place a link touches (the sample products and Atlas Payments; an item also selected),
    // at 390, 320 and 200%: no chip far from its card (390 Payments Q3: 355 px below its epic, 2 px from the edge; Harbor's
    // sync epic: 209 px, below the dark-theme card), none inside a face (390 and 200%: "blocks: Retry…" in the queue's open
    // face), on a band or on the ring.
    const places12 = []
    for (const id of ['harbor', 'ledgerly', 'trailhead', 'atlas-payments']) {
      const b = await api(`/api/products/${id}`), by = new Map(b.items.map(i => [i.id, i])), tied = new Set()
      for (const i of b.items) for (const o of i.blockedBy ?? []) { tied.add(i.id); tied.add(o) }
      for (const t of tied) {
        const i = by.get(t); if (!i) continue
        places12.push(`?in=i:${t}`, `?in=i:${t}&at=i:${t}`, `?in=h:${id}:${i.horizon}`, `?in=p:${id}`)
        if (i.parentId) places12.push(`?in=i:${i.parentId}`)
      }
    }
    const landings12 = [...new Set(places12)], rows12 = []
    await Promise.all(sizes12.flatMap(([name, vp, opt]) => [0, 1, 2].map(async k => {
      const p = await ctx12(vp, opt)
      for (const q of landings12.filter((_, j) => j % 3 === k)) { await go12(p, q); for (const r of await p.evaluate(measure12)) rows12.push({ at: `${name} ${q}`, ...r }) }
      await p.context().close()
    })))
    const bad12 = rows12.filter(r => wrong12(r).length)
    const chips12 = rows12.filter(r => !r.stub), gaps12 = chips12.map(r => r.gap).sort((a, b) => a - b)
    check(`R12 L1 ${landings12.length} narrow landings x 3 sizes: every chip within 20 px of the card its line leaves (56 in the gutter past its epic), off every face, band and edge, 8 px off the ring, 8 px or more inside the map; every stub inside its own card, with no leader`, rows12.length >= 40 && chips12.length >= 10 && bad12.length === 0, `${chips12.length} chips (gap to their card ${gaps12[0]}-${gaps12.at(-1)} px), ${rows12.length - chips12.length} stubs; ${bad12.slice(0, 5).map(r => `${r.at} "${r.text}" ${r.pill}: ${wrong12(r).join(', ')}`).join(' | ')}`)

    // L1 on desktop: the selected queue's chips keep 8 px off its ring at 1440 and 1920 (they touched its outer glow).
    for (const [name, vp] of [['1440', { width: 1440, height: 900 }], ['1920', { width: 1920, height: 1080 }]]) {
      const p = await ctx12(vp)
      await go12(p, '?in=i:sync-queue&at=i:sync-queue')
      const v = await p.evaluate(measure12)
      await shot12(p, `L1-${name}-queue`)
      check(`R12 L1 ${name} the queue selected: its chips keep 8 px off its ring`, v.length >= 2 && v.every(r => !r.ring), v.map(r => `${r.text} ${r.pill}${r.ring ? ' ON THE RING' : ''}`).join(' | '))
      await p.context().close()
    }

    // L2: a stub has no line: at 320 the sync epic's "+1 link" in Persist's corner, and no line leaves Persist for the map's
    // edge beside it (a grey line stepped down out of the map; lit, a yellow hook).
    {
      const p = await ctx12({ width: 320, height: 568 }, { touch: true, dpr: 2 })
      for (const q of ['?in=i:e-sync', '?in=i:e-sync&at=i:sync-queue']) {
        await go12(p, q)
        const v = await p.evaluate(() => { const s = window.__zbChips().find(c => c.stub); return { stub: s && { text: s.text, near: s.near, exit: s.exit, path: s.path }, edges: window.__zbEdges() } })
        const ends = v.stub ? v.edges.flatMap(e => (e.drawn ?? [null]).map(sp => sp == null ? 'not reported' : [[sp[0], sp[1]], [sp[sp.length - 2], sp[sp.length - 1]]].some(([x, y]) => Math.hypot(x - v.stub.exit[0], y - v.stub.exit[1]) < 1) && `${e.s}->${e.t}`).filter(Boolean)) : []
        await shot12(p, `L2-320-${q}`)
        check(`R12 L2 phone 320 ${q}: Persist says "+1 link" with no line to the map's edge and no leader`, !!v.stub && v.stub.near === 'i:sync-queue' && !v.stub.path && ends.length === 0, `${JSON.stringify(v.stub)}; drawn lines out: ${ends.join(', ')}`)
      }
      await p.context().close()
    }

    // L3: a stub's first tap shows the link in Details on the card that really leaves it, its heading in view; the second
    // tap goes on. 200% Payments Q3: the folded "Refunds without tickets" -> "Design fraud rules" blocks "Automate refund
    // flow" (it flew straight to Q4); 320 sync epic: "Blocks" was 47 px up under the tab row.
    for (const [name, vp, opt, q, src, far] of [['200%', { width: 720, height: 450 }, { dpr: 2 }, '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'i:it-paym-4-1'], ['320', { width: 320, height: 568 }, { touch: true, dpr: 2 }, '?in=i:e-sync', 'i:sync-queue', 'i:sync-merge']]) {
      const p = await ctx12(vp, opt)
      await go12(p, q)
      const stub = (await p.evaluate(measure12)).find(r => r.stub)
      if (!stub) { check(`R12 L3 ${name} ${q}: a stub to tap`, false, 'none'); await p.context().close(); continue }
      const box = await p.locator('#canvas').boundingBox(), at = [box.x + stub.pill[0] + stub.pill[2] / 2, box.y + stub.pill[1] + stub.pill[3] / 2]
      const tap = async () => { if (opt.touch) await p.touchscreen.tap(at[0], at[1]); else await p.mouse.click(at[0], at[1]); await rest12(p) }
      await tap()
      const st = await p.evaluate(() => {
        const b = document.querySelector('#details ul.links button.found'), panel = b?.closest('.panel')?.getBoundingClientRect(), head = b?.closest('.field')?.querySelector('.label'), r = b?.getBoundingClientRect()
        return { sel: window.__zb.selected(), title: document.querySelector('#details .title')?.textContent, lit: b?.dataset.node ?? null, focus: document.activeElement?.dataset?.node ?? null, head: head?.textContent, headTop: head && Math.round(head.getBoundingClientRect().top - panel.top), rowBottom: r && Math.round(panel.bottom - r.bottom) }
      })
      await shot12(p, `L3-${name}-first-tap`)
      check(`R12 L3 ${name} ${q}: the stub's first tap selects ${src} and lights and focuses its link to ${far}, the heading "${st.head}" in view above it`, st.sel === src && st.lit === far && st.focus === far && st.headTop >= 0 && st.rowBottom >= 0, JSON.stringify(st))
      // The second tap is on the link where it is now drawn: the first's dive into the folded epic draws it as a chip off
      // the selected card, no longer where the stub sat (round twenty P3 moved that stub off the epic's foot row).
      if (await p.evaluate(() => document.getElementById('dock').classList.contains('open'))) { await p.locator('#details ul.links button.found').click(); await rest12(p) } else {
        const now = await p.evaluate(src => window.__zbChips().find(c => c.near === src)?.pill ?? null, src)
        if (now) { at[0] = box.x + now[0] + now[2] / 2; at[1] = box.y + now[1] + now[3] / 2 }
        await tap()
      }
      const next = await p.evaluate(() => window.__zb.selected())
      await shot12(p, `L3-${name}-second-tap`)
      check(`R12 L3 ${name} ${q}: the first tap stays on the link, the second goes on to ${far}`, st.sel === src && next === far, `${st.sel} then ${next}`)
      await p.context().close()
    }
  }
  // ======== end round twelve links

  // ======== Round ten faces (council F1-F7): every visible card named and sized as its siblings, closed epics and
  // continuations sized to their content with their bar and count at the foot, a phone's epic landing reading its items
  // as its column landing does, counts that never read like progress, no blank card at a map's edge.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest10 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    const open10 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest10(p)
      return p
    }
    const shot10 = (p, name) => p.screenshot({ path: `${SHOTS}/R10F-${name.replace(/\W+/g, '-')}.png` })
    /** The closed cards on the map with what they say: their name, foot words and bar, and how many cards they hold. */
    const faces10 = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), words = window.__zbText().filter(t => t.alpha > 0.5), bars = window.__zbBars()
      return { W: s.width, H: s.height, here: window.__zb.here(), words, cards: window.__zbCards().map(c => {
        const own = words.filter(w => w.id === c.id), r = c.box
        return { id: c.id, box: r, peek: c.peek, whole: r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= s.width + 0.5 && r[1] + r[3] <= s.height + 0.5, seen: [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(s.width, r[0] + r[2]) - Math.max(0, r[0]), Math.min(s.height, r[1] + r[3]) - Math.max(0, r[1])],
          title: own.find(w => w.role === 'title') ?? null, otitle: own.find(w => w.role === 'otitle') ?? null, sticky: own.find(w => w.role === 'tsticky') ?? null, feet: own.filter(w => ['foot', 'block'].includes(w.role)),
          low: Math.max(r[1], ...own.map(w => w.box[1] + w.box[3])), bar: bars.find(b => b.id === c.id)?.box ?? null, kids: window.__zb.children(c.id).length }
      }) }
    })
    const one10 = c => `${c.id} ${c.box.map(Math.round).join(',')}${c.title ? ` "${c.title.text.replace(/\n/g, ' / ')}"@${c.title.px.toFixed(1)}` : ' unnamed'}`
    const phone320 = [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], phone390 = [{ width: 390, height: 844 }, { touch: true }, 'phone 390']
    const z200 = [{ width: 720, height: 450 }, { dpr: 2 }, '200%'], d1440 = [{ width: 1440, height: 900 }, {}, '1440'], d1920 = [{ width: 1920, height: 1080 }, {}, '1920']

    // F1: a closed epic or continuation read by width ends in its bar and count: its foot's last line within 10 px of its
    // card's bottom and its bar under every other word (Neon: bars floated half-way with 35-80 px empty under them); an epic
    // of one item is never taller than one of two (202.8 units to 128.5).
    for (const [[vp, opt, name], q, least] of [[phone390, '?in=p:atlas-payments', 5], [phone390, '?in=p:harbor', 3], [z200, '?in=p:atlas-payments', 1], [z200, '?in=p:harbor', 2]]) {
      const p = await open10(vp, q, opt)
      const v = await faces10(p), epics = v.cards.filter(c => c.whole && c.kids > 0), bad = []
      for (const c of epics) {
        const foot = c.feet.at(-1), bottom = c.box[1] + c.box[3]
        if (!foot || bottom - (foot.box[1] + foot.box[3]) > 10) bad.push(`${one10(c)} foot ${foot ? `ends ${Math.round(bottom - foot.box[1] - foot.box[3])} px above its bottom` : 'missing'}`)
        if (c.bar && c.title && c.bar[1] < c.title.box[1] + c.title.box[3]) bad.push(`${one10(c)} bar over its name`)
        if (bottom - c.low > 10) bad.push(`${one10(c)} ${Math.round(bottom - c.low)} px empty under its words`)
      }
      const h = n => epics.filter(c => c.kids === n).map(c => c.box[3]), one = h(1), two = h(2)
      const tall = one.filter(a => two.some(b => a > b + 0.5))
      check(`R10 F1 ${name} ${q}: every closed epic ends in its bar and count, none taller for one item than for two`, epics.length >= least && bad.length === 0 && tall.length === 0, `${epics.length} epics; ${bad.slice(0, 4).join(' | ')}${tall.length ? `; one-item ${one.map(Math.round)} over two-item ${two.map(Math.round)}` : ''}`)
      await shot10(p, `F1-${name}-${q}`)
      await p.context().close()
    }

    // F2: a phone's epic landing reads its items as large as its column landing does, 16 px or more (13.6 at 390 and 11.2 at
    // 320 before), keeps the epic's count whole in its band ("0 of 3 done · 1 elsewhere" was gone at 320) and every item's
    // foot ("2 quotes", "blocked by 1"); a side item beside it shows its open face, never a large box with one small line.
    for (const [[vp, opt, name], q, items] of [
      [phone390, '?in=i:e-sync', ['i:sync-queue', 'i:sync-retry']], [phone320, '?in=i:e-sync', ['i:sync-queue', 'i:sync-retry']],
      [phone390, '?in=i:e-search', ['i:search-prefix', 'i:search-recent', 'i:search-highlight']], [phone320, '?in=i:e-search', ['i:search-prefix', 'i:search-recent']],
    ]) {
      const p = await open10(vp, q, opt)
      const v = await faces10(p), epic = q.slice(4), bad = []
      for (const id of items) {
        const c = v.cards.find(k => k.id === id)
        if (!c?.title || c.title.px < 16 - 0.05) bad.push(`${c ? one10(c) : id} under 16 px`)
        const foot = c?.feet.map(f => f.text.replace(/^·\s+/, '')).join(' · ') ?? ''
        if (!/\d+ quotes?|blocked by \d+/.test(foot)) bad.push(`${id} without its foot`)
        if (id === 'i:sync-retry' && !c.feet.some(f => f.text === 'blocked by 1')) bad.push('Retry without "blocked by 1"')
      }
      const count = v.words.find(w => w.id === epic && w.role === 'hfoot'), title = v.words.find(w => w.id === epic && w.role === 'htitle')
      if (!count || !/^0 of 3 done( · 1 elsewhere)?$/.test(count.text) || (epic === 'i:e-sync' && count.text !== '0 of 3 done · 1 elsewhere')) bad.push(`band count "${count?.text}"`)
      const names = v.cards.filter(c => c.title && items.includes(c.id)).map(c => c.title.px)
      if (title && names.some(px => title.px < 1.15 * px - 0.05)) bad.push(`band name ${title.px.toFixed(1)} not over its items' ${Math.max(...names).toFixed(1)}`)
      const sides = v.cards.filter(c => c.seen[2] > 0 && c.seen[3] > 0 && !items.includes(c.id) && c.box[2] > 0.8 * v.W && c.box[3] > 120 && c.title && !c.otitle)
      bad.push(...sides.map(c => `${one10(c)} a large closed box`))
      check(`R10 F2 ${name} ${q}: the epic's items named at 16 px or more with their feet, its count whole, side items open`, bad.length === 0, bad.slice(0, 5).join(' | '))
      await shot10(p, `F2-${name}-${q}`)
      await p.context().close()
    }

    // F3: in a product read by width one name size for every card at one depth (390 Harbor: 14, 11 and 11.9 px side by
    // side), a card kept a little smaller only to keep its foot; and every card on the map that has a foot shows it
    // ("Stop the white flash" had none).
    for (const [[vp, opt, name], q, least] of [[phone390, '?in=p:harbor', 8], [phone390, '?in=p:atlas-payments', 6], [z200, '?in=p:harbor', 3], [z200, '?in=p:atlas-payments', 3]]) {
      const p = await open10(vp, q, opt)
      const v = await faces10(p), named = v.cards.filter(c => c.whole && c.title), top = Math.max(...named.map(c => c.title.px))
      const small = named.filter(c => c.title.px < top - 0.05 && (c.title.px < top * 0.9 || !c.feet.length)), bare = v.cards.filter(c => c.whole && !c.feet.length)
      check(`R10 F3 ${name} ${q}: one name size across the product's columns, every whole card with its foot`, named.length >= least && small.length === 0 && bare.length === 0, `${named.length} named at ${[...new Set(named.map(c => c.title.px.toFixed(1)))].join(', ')} px; ${[...small, ...bare].slice(0, 4).map(one10).join(' | ')}`)
      await p.context().close()
    }

    // F4: a continuation says the epic's progress, then its home where it fits ("0 of 3 done · epic in This week", round
    // twelve F5), never a bare "1 of 3 here" beside "0 of 3 done", and carries the same bar as its home.
    for (const [[vp, opt, name], q] of [[d1440, '?in=p:harbor'], [phone390, '?in=p:atlas-payments'], [d1920, '?in=p:atlas-payments']]) {
      const p = await open10(vp, q, opt)
      const v = await faces10(p), copies = v.cards.filter(c => c.id.includes('@') && c.whole), bad = []
      for (const c of copies) {
        // (Round thirteen F2: a phone's count may break at its dot onto a second line.)
        const foot = c.feet.map(f => f.text.replace(/\n/g, ' ')).join(' ')
        if (!/^\d+ of \d+ done( · (epic )?in .+)?$/.test(foot)) bad.push(`${c.id} says "${foot}"`)
        if (!c.bar) bad.push(`${c.id} without its bar`)
      }
      check(`R10 F4 ${name} ${q}: every continuation says "N of M done" and its home over its home's bar`, copies.length >= 1 && bad.length === 0, `${copies.length} copies; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }

    // F5: no visible card is blank: at a deep desktop landing a neighbour column's cards cut by the map's side keep their
    // names (1440 Payments This week, zoom 16: This month's cards were empty boxes); a card the map's foot cuts above its
    // name fades, reading as more below (200% Harbor's third This week card was a blank teal box).
    for (const [[vp, opt, name], q, least] of [[d1440, '?in=h:atlas-payments:week', 2], [d1440, '?in=h:harbor:week', 0], [d1920, '?in=h:atlas-payments:week', 0], [z200, '?in=p:harbor', 0], [phone390, '?in=p:harbor', 0]]) {
      const p = await open10(vp, q, opt)
      const v = await faces10(p), bad = []
      bad.push(...v.cards.filter(k => k.seen[2] >= 1 && k.seen[3] >= 1 && !k.title && !k.otitle && !k.sticky && !k.peek).map(k => `${one10(k)} blank`))
      const cut = v.cards.filter(k => !k.whole && (k.title || k.sticky) && (k.box[0] < 0 || k.box[0] + k.box[2] > v.W))
      check(`R10 F5 ${name} ${q}: no visible card is blank, a cut one named or faded`, bad.length === 0 && cut.length >= least, `${cut.length} cut cards named; ${bad.slice(0, 4).join(' | ')}`)
      await shot10(p, `F5-${name}-${q}`)
      await p.context().close()
    }

    // F6: at a desktop column landing an epic whose items would be named under 14 px stays folded with its name, bar and
    // count (1440 Payments This week: three 130 px items named at 12.4 px, feet at 10.1), in the place's column and beside it.
    for (const [[vp, opt, name], q] of [[d1440, '?in=h:atlas-payments:week'], [d1920, '?in=h:atlas-payments:week']]) {
      const p = await open10(vp, q, opt)
      const v = await faces10(p), epic = v.cards.find(c => c.id === 'i:it-paym-e1@week'), bad = []
      if (!epic?.title || !epic.bar || !epic.feet.some(f => /^0 of 5 done/.test(f.text))) bad.push(`the week's epic ${epic ? one10(epic) : 'open'} without its name, bar and count`)
      const whole = new Set(v.cards.filter(c => c.whole).map(c => c.id)), small = v.words.filter(w => w.role === 'title' && w.px < 14 - 0.05 && whole.has(w.id))
      const inOpen = await p.evaluate(ids => ids.filter(id => { const par = window.__zbParent(id); return par && par.startsWith('i:') && window.__zbInside(par) > 0.02 }), small.map(w => w.id))
      bad.push(...inOpen.map(id => `${id} named under 14 px inside an open epic`))
      check(`R10 F6 ${name} ${q}: an epic whose items would read under 14 px stays folded with its bar and count`, bad.length === 0, bad.slice(0, 4).join(' | '))
      await shot10(p, `F6-${name}-${q}`)
      await p.context().close()
    }

    // F7: on a map 1200 px or wider feet and column dates read at 12 px or more (1920 Payments: feet 10.1-11, quarter dates
    // 11), a foot never larger than its name; a desktop portfolio of many products takes the stage, half a gutter apart
    // (fifteen at 1440: 178 px cards before).
    {
      const p = await open10(d1920[0], '?in=p:atlas-payments', d1920[1])
      const v = await faces10(p), bad = []
      for (const c of v.cards.filter(k => k.whole && k.title)) for (const f of c.feet) if (f.px < Math.min(12, c.title.px) - 0.05) bad.push(`${one10(c)} foot "${f.text}"@${f.px.toFixed(1)}`)
      const dates = v.words.filter(w => w.role === 'hsub')
      bad.push(...dates.filter(w => w.px < 12 - 0.05).map(w => `${w.id} "${w.text}"@${w.px.toFixed(1)}`))
      check('R10 F7 1920 Atlas Payments: feet and column dates at 12 px or more', dates.length >= 6 && bad.length === 0, `${dates.length} dates; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
      const q = await open10(d1440[0], '', d1440[1])
      const w = await faces10(q), products = w.cards.filter(c => c.id.startsWith('p:'))
      check('R10 F7 1440: a portfolio of fifteen products takes the stage, its cards 195 px wide or more', products.length >= 12 && products.every(c => c.whole && c.box[2] >= 195), products.slice(0, 3).map(one10).join(' | '))
      await shot10(q, 'F7-1440-portfolio')
      await q.context().close()
    }
  }
  // ======== end round ten faces

  // ======== Round eleven faces (council F1-F8): a closed epic sized to its name, bar and count at a product's and a
  // column's landing and opened at its own, the items beside it sized to their faces, 12 px text on phones and feet on
  // desktops, one name size per product, a named part on every visible card, a wide program's columns in rows on a small
  // desktop, a continuation that drops "here" first, and a desktop column's neighbours dimmed.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest11 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled()) }
    const open11 = async (viewport, q = '', { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest11(p)
      return p
    }
    const shot11 = (p, name) => p.screenshot({ path: `${SHOTS}/R11F-${name.replace(/\W+/g, '-')}.png` })
    /** The cards on the map with their words (name, open name, pinned label, feet, every word), bar and how many cards they hold. */
    const faces11 = p => p.evaluate(() => {
      const s = document.querySelector('#stage').getBoundingClientRect(), words = window.__zbText().filter(t => t.alpha > 0.5), bars = window.__zbBars()
      return { W: s.width, H: s.height, here: window.__zb.here(), words, cards: window.__zbCards().map(c => {
        const own = words.filter(w => w.id === c.id), r = c.box
        return { id: c.id, box: r, peek: c.peek, whole: r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= s.width + 0.5 && r[1] + r[3] <= s.height + 0.5, seen: [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(s.width, r[0] + r[2]) - Math.max(0, r[0]), Math.min(s.height, r[1] + r[3]) - Math.max(0, r[1])],
          own, title: own.find(w => w.role === 'title') ?? null, otitle: own.find(w => w.role === 'otitle') ?? null, sticky: own.find(w => w.role === 'tsticky') ?? null, feet: own.filter(w => ['foot', 'block'].includes(w.role)),
          low: Math.max(r[1], ...own.map(w => w.box[1] + w.box[3])), bar: bars.find(b => b.id === c.id)?.box ?? null, kids: window.__zb.children(c.id).length, parent: window.__zbParent(c.id), inside: window.__zbInside(c.id) }
      }) }
    })
    const one11 = c => `${c.id} ${c.box.map(Math.round).join(',')}${c.title ? ` "${c.title.text.replace(/\n/g, ' / ')}"@${c.title.px.toFixed(1)}` : ' unnamed'}`
    const p320 = [{ width: 320, height: 568 }, { touch: true }, 'phone 320'], p390 = [{ width: 390, height: 844 }, { touch: true }, 'phone 390']
    const z200 = [{ width: 720, height: 450 }, { dpr: 2 }, '200%'], d1440 = [{ width: 1440, height: 900 }, {}, '1440'], d1920 = [{ width: 1920, height: 1080 }, {}, '1920']

    // F1: at a product's and a column's landing on a phone and at 200% every closed epic is its name, bar and count: its bar
    // within 30 px under its name's last line, or its summary's where it has room for one (390 Q3 "Refunds without tickets" 328x371 had 240 px between them, "Search
    // that finds things" 80-130 px); its epic landing still opens it, items and all.
    for (const [[vp, opt, name], q, least] of [[p390, '?in=p:harbor', 3], [p390, '?in=p:atlas-payments', 6], [p390, '?in=h:atlas-payments:2027-Q3', 1], [p390, '?in=h:harbor:month', 1],
      [p320, '?in=p:harbor', 1], [p320, '?in=h:harbor:week', 1], [z200, '?in=p:harbor', 2], [z200, '?in=p:atlas-payments', 2], [z200, '?in=h:harbor:month', 1]]) {
      const p = await open11(vp, q, opt)
      const v = await faces11(p), epics = v.cards.filter(c => c.whole && c.kids > 0 && c.inside <= 0.02 && c.title), bad = []
      for (const c of epics) {
        const end = Math.max(...c.own.filter(w => w.role === 'title' || w.role === 'summary').map(w => w.box[1] + w.box[3]))
        if (!c.bar || !c.feet.length) bad.push(`${one11(c)} without its bar and count`)
        // (Round thirteen: 42 px. A card is sized for its product landing's 14 px name over a 12 px count; at 390's month
        // landing "Search that finds things" keeps 40 px under its name where its summary, too long to read whole, is left out;
        // its cards are taller there, so one closed epic, not two, is whole on that landing.)
        else if (c.bar[1] - end > 42) bad.push(`${one11(c)} ${Math.round(c.bar[1] - end)} px between its words and its bar`)
      }
      check(`R11 F1 ${name} ${q}: every closed epic is its name, bar and count, the bar within 30 px under its words`, epics.length >= least && bad.length === 0, `${epics.length} epics; ${bad.slice(0, 4).join(' | ')}`)
      await shot11(p, `F1-${name}-${q}`)
      await p.context().close()
    }
    // Its epic's landing opens it, its items named, and the items beside it end close under their last line (390: 168 px
    // slabs with 88 px empty under a name and a line).
    {
      const p = await open11(p390[0], '?in=i:e-sync', p390[1])
      const v = await faces11(p), items = v.cards.filter(c => c.parent === 'i:e-sync' && c.title)
      const beside = v.cards.filter(c => c.whole && c.otitle && c.parent === 'h:harbor:week'), slack = beside.map(c => c.box[1] + c.box[3] - c.low)
      check('R11 F1 phone 390 ?in=i:e-sync: the epic\'s landing opens it, the items beside it ending within 36 px under their last line', v.here.at(-1) === 'i:e-sync' && items.length >= 2 && beside.length >= 2 && slack.every(s => s <= 36),
        `${v.here.join('>')}; ${items.length} items; ${beside.map((c, k) => `${c.id} ${Math.round(c.box[3])} px tall, ${Math.round(slack[k])} px under its words`).join(' | ')}`)
      await shot11(p, 'F1-390-epic')
      await p.context().close()
    }

    // F6: at 320 a product's landing is the product: its epics folded, no epic's items drawn (This week with Sync open and
    // its items before).
    {
      const p = await open11(p320[0], '?in=p:harbor', p320[1])
      const v = await faces11(p), inner = v.cards.filter(c => c.seen[2] > 0 && c.seen[3] > 0 && c.parent?.startsWith('i:'))
      check('R11 F6 phone 320 ?in=p:harbor: the product\'s landing draws no epic\'s items', v.here.at(-1) === 'p:harbor' && inner.length === 0, inner.slice(0, 3).map(one11).join(' | '))
      await shot11(p, 'F6-320-harbor')
      await p.context().close()
    }

    // F2: on a map under 500 px every word of a card named at 14 px or more reads at 12 px or more: its feet (390 epic landing
    // 10.1 under 16.2 px names), its summary (10.6), its quotes, citations and "Read ›" (390 week: 11.9 and 10.7).
    for (const [[vp, opt, name], q] of [[p390, '?in=i:e-sync'], [p390, '?in=h:harbor:week'], [p320, '?in=h:harbor:week'], [p320, '?in=i:sync-queue'], [z200, '?in=i:e-sync']]) {
      const p = await open11(vp, q, opt)
      const v = await faces11(p), named = v.cards.filter(c => (c.title ?? c.otitle)?.px >= 14), bad = []
      for (const c of named) for (const w of c.own) if (w.role !== 'title' && w.role !== 'otitle' && w.px < 12 - 0.05) bad.push(`${c.id} ${w.role} "${w.text.slice(0, 24)}"@${w.px.toFixed(1)}`)
      check(`R11 F2 ${name} ${q || 'portfolio'}: every word of a card named at 14 px or more reads at 12 px or more`, named.length >= 1 && bad.length === 0, `${named.length} cards; ${bad.slice(0, 4).join(' | ')}`)
      await shot11(p, `F2-${name}-${q || 'portfolio'}`)
      await p.context().close()
    }

    // F3: a desktop product's landing names every card of its columns at one size (1920 Atlas Payments: 16.3, 13.8 and 11.7
    // px; 1920 Harbor ~16 beside ~20; 1440 Atlas Payments one 12.0 among 11.0), and on a map 1200 px wide or more no name or
    // foot under 12 px (Done's feet 11.72).
    for (const [[vp, opt, name], q, least] of [[d1920, '?in=p:atlas-payments', 12], [d1920, '?in=p:harbor', 8], [d1440, '?in=p:atlas-payments', 12], [d1440, '?in=p:harbor', 8]]) {
      const p = await open11(vp, q, opt)
      const v = await faces11(p), named = v.cards.filter(c => c.whole && c.title), sizes = named.map(c => c.title.px), wide = v.W >= 1200, bad = []
      if (Math.max(...sizes) - Math.min(...sizes) > 0.1) bad.push(`names at ${[...new Set(sizes.map(s => s.toFixed(1)))].join(', ')} px`)
      if (wide) for (const c of named) for (const w of [c.title, ...c.feet]) if (w.px < 12 - 0.01) bad.push(`${one11(c)} "${w.text}"@${w.px.toFixed(2)}`)
      check(`R11 F3 ${name} ${q}: one name size across the product's columns${wide ? ', names and feet 12 px or more' : ''}`, named.length >= least && bad.length === 0, `${named.length} named; ${bad.slice(0, 4).join(' | ')}`)
      await shot11(p, `F3-${name}-${q}`)
      await p.context().close()
    }

    // F4: every card showing 40 x 24 px or more is named (its name, open name or a pinned label), unless it fades as more
    // beyond the map's foot: 1440 This month's Move Export showed 253 x 174 px with no name, its name under the minimap; 1920
    // Sync's landing a 1377 x 142 px strip.
    for (const [[vp, opt, name], q] of [[d1440, '?in=h:harbor:month'], [d1920, '?in=i:e-sync']]) {
      const p = await open11(vp, q, opt)
      const v = await faces11(p), blank = v.cards.filter(c => c.seen[2] >= 40 && c.seen[3] >= 24 && !c.peek && !c.title && !c.otitle && !c.sticky)
      check(`R11 F4 ${name} ${q}: every card showing 40 x 24 px or more is named`, blank.length === 0, blank.slice(0, 4).map(c => `${one11(c)} shows ${c.seen.slice(2).map(Math.round).join('x')}`).join(' | '))
      await shot11(p, `F4-${name}-${q}`)
      await p.context().close()
    }

    // F7: a continuation whose whole foot does not fit keeps its home: "0 of 3 done · epic in This week" at 1440, then "0 of
    // 3 done · in This week" (round twelve F5); never "· N here".
    for (const [[vp, opt, name], q, home] of [[d1440, '?in=p:harbor', true], [p390, '?in=p:harbor', false], [p390, '?in=p:atlas-payments', false]]) {
      const p = await open11(vp, q, opt)
      const v = await faces11(p), copies = v.cards.filter(c => c.id.includes('@') && c.whole), bad = []
      for (const c of copies) {
        const foot = c.feet.map(f => f.text.replace(/\n/g, ' ')).join(' ')
        if (!/^\d+ of \d+ done( · (epic )?in .+)?$/.test(foot) || (home && !foot.includes('epic in'))) bad.push(`${c.id} says "${foot}"`)
      }
      check(`R11 F7 ${name} ${q}: a continuation keeps its home, never "N here"`, copies.length >= 1 && bad.length === 0, `${copies.length} copies; ${bad.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }

    // F8: at a desktop's column landing the cards of the columns beside the place recede a tenth, the place's own do not
    // (1440 Later and its neighbours were one brightness); a phone's column landing, one column wide, dims none.
    for (const [[vp, opt, name], q, place, desk] of [[d1440, '?in=h:harbor:later', 'h:harbor:later', true], [d1920, '?in=h:atlas-payments:week', 'h:atlas-payments:week', true], [p390, '?in=h:harbor:week', 'h:harbor:week', false]]) {
      const p = await open11(vp, q, opt)
      const v = await p.evaluate(() => window.__zbCards().map(c => ({ id: c.id, aside: c.aside, parent: window.__zbParent(c.id) })))
      const mine = v.filter(c => c.parent === place), others = v.filter(c => c.parent !== place && /^[hd]:/.test(c.parent ?? ''))
      const ok = mine.length > 0 && mine.every(c => c.aside === false) && (desk ? others.length >= 1 && others.every(c => c.aside === true) : v.every(c => c.aside === false))
      check(`R11 F8 ${name} ${q}: ${desk ? 'the neighbouring columns\' cards recede, the place\'s do not' : 'nothing recedes'}`, ok, `${mine.length} in the place, ${others.length} beside; ${v.filter(c => c.aside !== (c.parent !== place && desk)).slice(0, 4).map(c => `${c.id} ${c.aside}`).join(' | ')}`)
      await shot11(p, `F8-${name}-${q}`)
      await p.context().close()
    }
  }
  // ======== end round eleven faces

  // ======== Round eleven camera (council K1-K8): every rest is a landing, after a change too. Mark done, Drop, Undo and
  // Redo rest on the landing the change was made from where it still holds the card, else on the card's column, as its
  // link frames it; every Undo and Redo of a change (after a reload too) returns to where it was made; reduced motion
  // repaints at once; a lone notch steps at once; the desktop place follows the picture; + goes into the card pointed at;
  // - returns to the frame left; close landings count a pinch as one.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest11 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V11 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open11 = async (size, q = '', extra = {}) => {
      const [viewport, opt] = V11[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch, ...extra })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest11(p)
      p.cdp = await ctx.newCDPSession(p)
      p.box = await p.locator('#canvas').boundingBox()
      return p
    }
    const look11 = (p, ids = []) => p.evaluate(ids => {
      const s = document.getElementById('stage'), r = {}
      for (const id of ids) r[id] = window.__zb.cardRect(id)?.map(v => Math.round(v * 10) / 10) ?? null
      return { here: window.__zb.here().at(-1) ?? null, sel: window.__zb.selected(), z: window.__zb.zoom(), W: s.clientWidth, H: s.clientHeight, url: decodeURIComponent(location.search), r, details: document.querySelector('#details .title')?.textContent ?? '', crumbs: [...document.querySelectorAll('#crumbs .crumb')].map(c => c.textContent) }
    }, ids)
    const say11 = v => `${v.here} sel ${v.sel} z ${v.z.toFixed(3)} ${JSON.stringify(v.r)}`
    const shot11 = (p, name) => p.screenshot({ path: `${SHOTS}/R11K-${name.replace(/\W+/g, '-')}.png` })
    const near11 = (a, b, d = 1) => !!a && !!b && a.every((v, k) => Math.abs(v - b[k]) <= d)
    /** How link ?<q> frames card `id` now, on a fresh page of this size: its rect, the place and the zoom. */
    const link11 = async (size, q, id) => { const p = await open11(size, `?${q}`); const v = await look11(p, [id]); await p.context().close(); return v }
    /** The latest change in Harbor on the server. */
    const seq11 = async () => (await api('/api/products/harbor')).changes.at(-1)?.seq ?? 0
    /** Waits for a round trip (the layout, the flight) and the rest after it. */
    const after11 = async p => { await p.waitForTimeout(700); await rest11(p); await p.waitForTimeout(300); await rest11(p) }
    /** Does `act` (a click, a key) that changes Harbor, waits till the server has the change, then for the rest after it. */
    const change11 = async (p, act) => { const was = await seq11(); await act(); for (let k = 0; k < 50 && (await seq11()) <= was; k++) await p.waitForTimeout(100); await after11(p) }
    const sheet11 = async p => { await p.locator('#sheet-grip').click(); await rest11(p) }
    const press11 = async (p, ...keys) => { for (const k of keys) await change11(p, () => p.keyboard.press(k)) }
    const pinch11 = async (p, x, y, from, to) => {
      const touch = (type, d) => p.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - d / 2, y, id: 0 }, { x: x + d / 2, y, id: 1 }] })
      await touch('touchStart', from)
      for (let k = 1; k <= 20; k++) { await touch('touchMove', from + ((to - from) * k) / 20); await p.waitForTimeout(8) }
      await touch('touchEnd', 0); await p.waitForTimeout(300); await rest11(p)
    }
    const at11 = async (p, id, fy = 0.4) => { const r = (await look11(p, [id])).r[id]; return [p.box.x + r[0] + r[2] / 2, p.box.y + r[1] + Math.min(r[3] * fy, 300)] }
    const harbor11 = async () => (await api('/api/products/harbor')).items

    // K1: Mark done from a column lands on the card's new column, framed as ?in=d:harbor&at=<card> frames it (1440 rested
    // on Harbor with the product at x = -1122); from the product (200%) it stays the product's link frame, the card revealed,
    // never panned so stage shows past the product's edge (product at x = -92 with void to its right, a blank card).
    {
      const p = await open11('d1440', '?in=h:harbor:month&at=i:tablet-crash')
      await change11(p, () => p.locator('#details [data-act="done"]').click())
      const v = await look11(p, ['i:tablet-crash']), l = await link11('d1440', 'in=d:harbor&at=i:tablet-crash', 'i:tablet-crash')
      check('R11 K1 1440: Mark done from This month rests on Done framed as its link frames it, the card selected', v.here === 'd:harbor' && v.sel === 'i:tablet-crash' && near11(v.r['i:tablet-crash'], l.r['i:tablet-crash']) && v.url === '?in=d:harbor&at=i:tablet-crash', `${say11(v)} url ${v.url}; link ${say11(l)}`)
      await shot11(p, 'K1-1440-marked-done')
      await press11(p, 'Control+z')
      await p.context().close()
    }
    {
      const p = await open11('z200', '?in=p:harbor&at=i:tablet-crash')
      await change11(p, () => p.locator('#details [data-act="done"]').click())
      const v = await look11(p, ['p:harbor', 'i:tablet-crash']), l = await link11('z200', 'in=p:harbor&at=i:tablet-crash', 'p:harbor'), pr = v.r['p:harbor']
      check('R11 K1 200%: Mark done from the product rests on the product\'s link frame, the card revealed, no stage past its edges', v.here === 'p:harbor' && v.sel === 'i:tablet-crash' && near11(pr, l.r['p:harbor']) && pr[0] + pr[2] >= v.W - 14.5 && pr[1] + pr[3] >= v.H - 0.5, `${say11(v)}; link ${JSON.stringify(l.r['p:harbor'])} on ${v.W}x${v.H}`)
      await shot11(p, 'K1-200-marked-done')
      await press11(p, 'Control+z')
      await p.context().close()
    }
    // 390, the sheet open: Mark done in This month, then from the product with the sheet on Changes, Ctrl+Z and Redo each
    // rest on a landing across the map (they panned the product to [-56..290], void to 390, a blank card).
    {
      const p = await open11('p390', '?in=h:harbor:month&at=i:tablet-crash')
      await sheet11(p)
      await change11(p, () => p.locator('#details [data-act="done"]').click())
      await p.goto(`${BASE}/?in=p:harbor`); await p.waitForFunction(() => window.__zb?.ready()); await rest11(p)
      await sheet11(p); await p.getByRole('tab', { name: 'Changes' }).click(); await rest11(p)
      const bad = []
      for (const [k, want] of [['Control+z', 'h:harbor:month'], ['Control+Shift+z', 'd:harbor'], ['Control+z', 'h:harbor:month']]) {
        await press11(p, k)
        const v = await look11(p, ['p:harbor', want]), pr = v.r['p:harbor'], c = v.r[want]
        if (v.here !== want || v.sel !== 'i:tablet-crash' || pr[0] > 0.5 || pr[0] + pr[2] < v.W - 0.5 || c[0] < -0.5 || c[0] + c[2] > v.W + 0.5) bad.push(`${k}: ${say11(v)}`)
      }
      check('R11 K1 390, sheet on Changes: Undo, Redo, Undo rest on This month, Done, This month across the map', bad.length === 0, bad.join(' | '))
      await shot11(p, 'K1-390-undo-redo-undo')
      await p.context().close()
    }

    // K2: a change keeps where it was made through every Undo and Redo, and after a reload (390 from the epic: Undo 3.832 on
    // the epic, Redo, Undo 9.564 on the item; 200%: 4.559 then 11.498; Undo after moving to the product rested on Harbor).
    for (const size of ['p390', 'z200']) {
      const p = await open11(size, '?in=i:e-sync&at=i:sync-queue')
      if (size === 'p390') await sheet11(p)
      await change11(p, () => p.locator('#details [data-act="done"]').click())
      await press11(p, 'Control+z')
      const first = await look11(p, ['i:e-sync'])
      await press11(p, 'Control+Shift+z', 'Control+z')
      const again = await look11(p, ['i:e-sync'])
      check(`R11 K2 ${size}: Undo, Redo, Undo of Mark done from the epic all rest on the epic at one zoom`, first.here === 'i:e-sync' && again.here === 'i:e-sync' && again.sel === 'i:sync-queue' && Math.abs(Math.log(again.z / first.z)) < 0.005 && near11(again.r['i:e-sync'], first.r['i:e-sync']), `first ${say11(first)}; again ${say11(again)}`)
      // Redo, then reload elsewhere and undo it from the log: back on the epic where it was made.
      await press11(p, 'Control+Shift+z')
      await p.goto(`${BASE}/?in=p:harbor`); await p.waitForFunction(() => window.__zb?.ready()); await rest11(p)
      if (size === 'p390') await sheet11(p)
      await p.getByRole('tab', { name: 'Changes' }).click(); await rest11(p)
      await change11(p, () => p.locator('#log li[data-product="harbor"] [data-act="undo"]').first().click())
      const log = await look11(p, ['i:e-sync'])
      check(`R11 K2 ${size}: after a reload, Undo from the log rests on the epic it was made from`, log.here === 'i:e-sync' && log.sel === 'i:sync-queue' && Math.abs(Math.log(log.z / first.z)) < 0.005, `${say11(log)}; first undo ${say11(first)}`)
      await shot11(p, `K2-${size}-log-undo-after-reload`)
      await p.context().close()
    }
    {
      const p = await open11('d1440', '?in=h:harbor:month&at=i:tablet-crash')
      await change11(p, () => p.locator('#details [data-act="done"]').click())
      await p.goto(`${BASE}/?in=p:harbor`); await p.waitForFunction(() => window.__zb?.ready()); await rest11(p)
      await press11(p, 'Control+z')
      const v = await look11(p, ['i:tablet-crash']), l = await link11('d1440', 'in=h:harbor:month&at=i:tablet-crash', 'i:tablet-crash')
      check('R11 K2 1440: Undo after moving to the product rests on This month, where Mark done was made, as its link frames it', v.here === 'h:harbor:month' && v.sel === 'i:tablet-crash' && near11(v.r['i:tablet-crash'], l.r['i:tablet-crash']), `${say11(v)}; link ${say11(l)}`)
      await p.context().close()
    }

    // K3: under reduced motion one notch over This week at 200% lands at once and is drawn so: the map, Details, the crumbs
    // and the address all name This week with the pointer still (they stayed on Harbor until the pointer moved).
    {
      const p = await open11('z200', '?in=p:harbor', { reducedMotion: 'reduce' })
      const [x, y] = await at11(p, 'h:harbor:week', 0.3)
      await p.mouse.move(x, y); await p.mouse.wheel(0, -100); await p.waitForTimeout(900)
      const v = await look11(p, ['h:harbor:week'])
      const month = await p.evaluate(() => window.__zbText().some(t => t.alpha > 0.5 && t.role === 'htitle' && t.text === 'This month'))
      check('R11 K3 200% reduced motion: a notch over This week lands and paints at once, Details, crumbs and address with it', v.here === 'h:harbor:week' && v.url === '?in=h:harbor:week' && v.details === 'This week' && v.crumbs.at(-1) === 'This week' && !month, `${say11(v)} url ${v.url} details "${v.details}" crumbs ${v.crumbs.join(' > ')}; This month still drawn: ${month}`)
      await shot11(p, 'K3-200-reduced-notch')
      await p.context().close()
    }

    // K4: a lone notch at 200% starts for its landing at once and is there in ~300 ms (it drifted 900 ms, then flew till 1.5 s).
    // The headless browser draws a frame every ~55 ms and runs the lone-notch timer late, so the same step measures 550-600
    // ms here (~0.4 s at 60 fps); 700 ms holds it while the old drift-then-fly (landing at 1.0-1.5 s) still fails.
    {
      const p = await open11('z200', '?in=p:harbor')
      const [x, y] = await at11(p, 'h:harbor:month', 0.3)
      await p.mouse.move(x, y)
      await p.evaluate(() => { window.__tl11 = []; const t0 = performance.now(); const f = () => { window.__tl11.push([performance.now() - t0, window.__zb.zoom()]); if (performance.now() - t0 < 2000) requestAnimationFrame(f) }; requestAnimationFrame(f) })
      await p.mouse.wheel(0, -100); await p.waitForTimeout(2100)
      // From its first moved frame (the wheel event reaches the page when it does) to its last.
      const tl = await p.evaluate(() => window.__tl11), z0 = tl[0][1], end = tl.at(-1)[1]
      const first = tl.find(e => Math.abs(Math.log(e[1] / z0)) > 1e-4)?.[0] ?? 0, last = tl.findLast(e => Math.abs(Math.log(e[1] / end)) > 0.002)?.[0] ?? 0
      const v = await look11(p), l = await link11('z200', 'in=h:harbor:month', 'h:harbor:month')
      check('R11 K4 200%: a lone notch moves at once and is on This month\'s landing within 700 ms of its first move', v.here === 'h:harbor:month' && Math.abs(Math.log(v.z / l.z)) < 0.002 && last - first < 700, `${say11(v)}; moving from ${Math.round(first)} to ${Math.round(last)} ms; link z ${l.z.toFixed(3)}`)
      await p.context().close()
    }

    // K5: on a desktop the column under the pointer is the place once it covers 0.4 of the map's short side across and
    // down (1440 Harbor: Harbor till 11.6, This week then 698 px wide); + from the product goes into This week by its
    // second press (5.9, 8.9 and 13.3 were all Harbor, This month filling 59% of the map).
    {
      const p = await open11('d1440', '?in=p:harbor')
      const [x, y] = await at11(p, 'h:harbor:week', 0.5)
      await p.mouse.move(x, y)
      const shown = async () => { const v = await look11(p, ['h:harbor:week']), r = v.r['h:harbor:week']; return { v, w: Math.min(r[0] + r[2], v.W) - Math.max(r[0], 0), h: Math.min(r[1] + r[3], v.H) - Math.max(r[1], 0) } }
      let s = await shown()
      for (let k = 0; k < 16 && Math.min(s.w, s.h) < 0.42 * Math.min(s.v.W, s.v.H); k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(250); await rest11(p); s = await shown() }
      const v = s.v
      check('R11 K5 1440: wheeling in over This week, it is the place once it covers 0.4 of the map\'s short side', v.here === 'h:harbor:week' && v.crumbs.at(-1) === 'This week' && v.details === 'This week', `${say11(v)} shown ${Math.round(s.w)}x${Math.round(s.h)} crumbs ${v.crumbs.join(' > ')}`)
      await p.context().close()
      const q = await open11('d1440', '?in=p:harbor')
      await q.locator('#canvas').focus(); await q.keyboard.press('+'); await after11(q)
      const w = await look11(q)
      check('R11 K5 1440: + from the product, nothing pointed at or selected, is in This week in one press (round thirteen P4)', w.here === 'h:harbor:week' && w.crumbs.at(-1) === 'This week', say11(w))
      await q.context().close()
    }

    // K6: + goes into the card under the pointer (200% with nothing selected went to This month and to "Retry sends").
    for (const [q, over] of [['p:harbor', 'h:harbor:week'], ['i:e-sync', 'i:sync-queue']]) {
      const p = await open11('z200', `?in=${q}`)
      const [x, y] = await at11(p, over, 0.4)
      await p.mouse.move(x, y); await p.locator('#canvas').focus(); await p.keyboard.press('+'); await after11(p)
      const v = await look11(p)
      check(`R11 K6 200%: + from ${q} with the pointer over ${over} goes into it`, v.here === over, say11(v))
      await p.context().close()
    }

    // K7: + into a product and - back returns the portfolio to the frame it left (320 program: the first row's top went
    // from 27 to -57).
    {
      const p = await open11('p320')
      const before = await look11(p), first = (await p.evaluate(() => window.__zb.children(''))).map(c => c.id)
      const r0 = (await look11(p, first)).r
      await p.locator('#canvas').focus(); await press11(p, '+')
      const mid = await look11(p)
      await press11(p, '-')
      const v = await look11(p, first), moved = first.filter(id => !near11(v.r[id], r0[id]))
      check('R11 K7 320 program: + into a product and - back, the portfolio returns to the frame it left', !before.here && mid.here?.startsWith('p:') && !v.here && moved.length === 0, `in ${mid.here}; moved ${moved.slice(0, 3).map(id => `${id} ${JSON.stringify(r0[id])} -> ${JSON.stringify(v.r[id])}`).join(' | ')}`)
      await shot11(p, 'K7-320-program-minus')
      await p.context().close()
    }

    // K8: on a 320 phone, whose landings lie 12% apart, a 2x pinch from the product steps into This week (it went on to an
    // item) and 0.5x out of the epic to This week (it went to the portfolio); past the item a pinch eases back to the item's
    // frame (it rested at 3.534, the item overflowing).
    {
      const bad = []
      for (const [q, over, k, want] of [['p:harbor', 'h:harbor:week', 2, 'h:harbor:week'], ['i:e-sync', 'i:e-sync', 0.5, 'h:harbor:week'], ['i:sync-queue', 'i:sync-queue', 1.6, 'i:sync-queue']]) {
        const p = await open11('p320', `?in=${q}`)
        const [x, y] = await at11(p, over)
        await pinch11(p, x, y, 80, 80 * k)
        const v = await look11(p, [want]), l = await link11('p320', `in=${want}`, want)
        if (v.here !== want || !near11(v.r[want], l.r[want])) bad.push(`${k}x from ${q}: ${say11(v)}; link ${say11(l)}`)
        await p.context().close()
      }
      check('R11 K8 320: a 2x pinch steps one landing, 0.5x one out, and past the item it eases back to its link frame', bad.length === 0, bad.join(' | '))
    }

    // A groomer's change that moves the place the view rests on re-rests it as its link frames it: an item landed on follows
    // itself to This month (it was left 1127 px off to the right at 1440, half off the map at 390). (A place the change
    // leaves where it stood keeps the view as it is: round twelve P4 below.)
    {
      const groom = to => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r11-camera', reason: `Moved Export to ${to}`, ops: [{ op: 'item.update', id: 'export-menu', before: { horizon: to === 'month' ? 'week' : 'month' }, after: { horizon: to } }] }) })
      const bad = []
      for (const [size, id] of [['d1440', 'i:export-menu'], ['p390', 'i:export-menu'], ['z200', 'i:export-menu']]) {
        const p = await open11(size, `?in=${id}`)
        await groom('month'); await after11(p)
        const v = await look11(p, [id]), l = await link11(size, `in=${id}`, id)
        if (v.here !== id || !near11(v.r[id], l.r[id])) bad.push(`${size} ${id}: ${say11(v)}; link ${say11(l)}`)
        await groom('week'); await after11(p)
        await p.context().close()
      }
      check('R11 K1 a groomer moving Export to This month leaves the view on its landing, framed as its link frames it', bad.length === 0, bad.join(' | '))
    }
  }
  // ======== end round eleven camera

  // ======== Round twelve faces (council F1-F6): every visible thing says what it is. One rule over every landing at five
  // sizes: a card or band with 40 x 22 px or more of it clear on the map (the minimap and map buttons hide what they span)
  // shows its name, cut at its top, a side or its foot; an item's or epic's foot keeps pace with its name (11 px under 13, 12 under
  // 14); a product's and a column's card keep their 10 px feet, which leave room for new material and a goal.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes12 = { 'phone 320': [{ width: 320, height: 568 }, { touch: true }], 'phone 390': [{ width: 390, height: 844 }, { touch: true }], '200%': [{ width: 720, height: 450 }, { dpr: 2 }], 1440: [{ width: 1440, height: 900 }, {}], 1920: [{ width: 1920, height: 1080 }, {}] }
    const ctx12 = async (viewport, { touch = false, dpr = 1 } = {}) => {
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      return p
    }
    const go12 = async (p, q) => {
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
    }
    /** In the page: the cards and bands showing 40 x 22 px clear with no name, and the feet smaller than their names allow. */
    const faces12 = () => {
      const s = document.querySelector('#stage').getBoundingClientRect(), W = s.width, H = s.height
      const words = window.__zbText().filter(t => t.alpha > 0.5)
      const over = ['#minimap', '#zoomctl'].map(q => document.querySelector(q)?.getBoundingClientRect()).filter(o => o && o.width && o.height).map(o => [o.left - s.left, o.top - s.top, o.width, o.height])
      // A thing is seen where its part on the map less what floats over it holds a clear 40 x 22 px rect.
      const seen = ([x, y, w, h], wide = 40) => {
        let parts = [[Math.max(x, 0), Math.max(y, 0), Math.min(x + w, W), Math.min(y + h, H)]]
        for (const [ox, oy, ow, oh] of over) parts = parts.flatMap(([a, b, c, d]) => ox >= c || ox + ow <= a || oy >= d || oy + oh <= b ? [[a, b, c, d]]
          : [[a, b, c, oy], [a, oy + oh, c, d], [a, b, ox, d], [ox + ow, b, c, d]].filter(([p, q, r, t]) => r > p && t > q))
        return parts.find(([a, b, c, d]) => c - a >= wide && d - b >= 22)
      }
      const blank = [], feet = []
      // (Round thirteen F3: a card the map's edge leaves too narrow for eight letters of a label is a faded peek, named nowhere.)
      for (const c of window.__zbCards()) if (!c.peek && seen(c.box) && !words.some(t => t.id === c.id && ['title', 'otitle', 'tsticky'].includes(t.role))) blank.push(`card ${c.id} ${c.box.map(Math.round)}`)
      // A band's sliver too narrow for eight letters of its label (76 px) may stay unnamed as well (round thirteen F3).
      for (const c of window.__zbBands()) if (seen(c.box, 76) && !words.some(t => t.id === c.id && ['htitle', 'hsticky', 'hparent'].includes(t.role))) blank.push(`band ${c.id} ${c.box.map(Math.round)}`)
      for (const c of window.__zbCards().filter(c => c.id.startsWith('i:'))) {
        const name = words.find(t => t.id === c.id && t.role === 'title'), need = !name ? 0 : name.px >= 13.95 ? 12 : name.px >= 12.95 ? 11 : 0
        for (const f of words.filter(t => t.id === c.id && ['foot', 'block'].includes(t.role))) if (f.px < need - 0.05) feet.push(`${c.id} ${f.role} ${f.px.toFixed(1)} under a ${name.px.toFixed(1)} px name`)
      }
      return { blank, feet }
    }
    // Every landing: the portfolio, each product, and inside the sample products and Atlas Payments each column and epic.
    const p0 = await ctx12({ width: 1440, height: 900 })
    await go12(p0, '')
    const landings12 = await p0.evaluate(() => {
      const out = [''], walk = id => { for (const c of window.__zb.children(id)) { const kids = window.__zb.children(c.id).length; if (!c.id.startsWith('i:') || kids) out.push(c.id); if (kids) walk(c.id) } }
      for (const p of window.__zb.children('')) { out.push(p.id); if (!p.id.startsWith('p:atlas') || p.id === 'p:atlas-payments') walk(p.id) }
      return out
    })
    await p0.context().close()
    for (const [name, [vp, opt]] of Object.entries(sizes12)) {
      const p = await ctx12(vp, opt), blank = [], feet = []
      for (const id of landings12) {
        await go12(p, id ? `?in=${id}` : '')
        const v = await p.evaluate(faces12)
        blank.push(...v.blank.map(b => `${id || 'portfolio'}: ${b}`)); feet.push(...v.feet.map(b => `${id || 'portfolio'}: ${b}`))
      }
      check(`R12 F1 ${name}: at all ${landings12.length} landings every card and band showing 40 x 22 px or more names itself`, landings12.length >= 40 && blank.length === 0, `${blank.length} nameless; ${blank.slice(0, 4).join(' | ')}`)
      check(`R12 F2 ${name}: at every landing a foot reads 11 px under a 13 px name, 12 under 14 or more`, feet.length === 0, `${feet.length} small; ${feet.slice(0, 4).join(' | ')}`)
      await p.context().close()
    }

    // F4: a desktop's closed epic with room under its name says what it is for there, whole (1920's week landing: "Search that
    // finds things" was its name, its bar and 130 px of nothing).
    {
      const p = await ctx12(...sizes12[1920])
      await go12(p, '?in=h:harbor:week')
      const v = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.id === 'i:e-search').map(t => ({ role: t.role, text: t.text })))
      const summary = v.find(t => t.role === 'summary')
      check('R12 F4 1920 ?in=h:harbor:week: the closed epic "Search that finds things" says its summary whole under its name', !!summary && !summary.text.includes('…'), JSON.stringify(v))
      await p.screenshot({ path: `${SHOTS}/R12F-F4-1920-week.png` })
      await p.context().close()
    }
  }
  // ======== end round twelve faces

  // ======== Round twelve page (council P1-P5): every change you make has a notice with Undo that says where the card
  // went, and so does a groomer's wherever the log is out of sight; Ctrl+Z works from the Horizon select; the phone
  // sheet keeps the selection in the strip it leaves and closes onto the link's frame; reduced motion zooms in one frame;
  // a groomer's change keeps the view where the place stays; + at the portfolio enters its first product; Redo of a Drop
  // rests where the Drop did.
  {
    const rest12 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V12 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open12 = async (size, q = '', extra = {}) => {
      const [viewport, opt] = V12[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch, ...extra })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest12(p)
      return p
    }
    const look12 = (p, ids = []) => p.evaluate(ids => {
      const s = document.getElementById('stage'), r = {}
      for (const id of ids) r[id] = window.__zb.cardRect(id)?.map(v => Math.round(v * 10) / 10) ?? null
      return { here: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), z: window.__zb.zoom(), W: s.clientWidth, H: s.clientHeight, url: decodeURIComponent(location.search), r }
    }, ids)
    const say12 = v => `${v.here} sel ${v.sel} z ${v.z.toFixed(3)} ${JSON.stringify(v.r)}`
    const near12 = (a, b, d = 1) => !!a && !!b && a.every((v, k) => Math.abs(v - b[k]) <= d)
    const shot12 = (p, name) => p.screenshot({ path: `${SHOTS}/R12P-${name.replace(/\W+/g, '-')}.png` })
    const seq12 = async () => (await api('/api/products/harbor')).changes.at(-1)?.seq ?? 0
    const after12 = async p => { await p.waitForTimeout(700); await rest12(p); await p.waitForTimeout(300); await rest12(p) }
    const change12 = async (p, act) => { const was = await seq12(); await act(); for (let k = 0; k < 50 && (await seq12()) <= was; k++) await p.waitForTimeout(100); await after12(p) }
    const item12 = async id => (await api('/api/products/harbor')).items.find(i => i.id === id)
    const groom12 = (id, from, to) => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r12-page', reason: `Moved ${id} to ${to}`, ops: [{ op: 'item.update', id, before: { horizon: from }, after: { horizon: to } }] }) })
    /** The Undo notice: its words, whether they read whole in their room (one line, or two on a phone), and its button. */
    const note12 = p => p.evaluate(() => {
      const n = document.getElementById('undo-note'), w = n.querySelector('.what'), b = n.querySelector('button')
      if (n.hidden || !w) return null
      return { text: w.textContent, whole: w.scrollWidth <= w.clientWidth + 1 && w.scrollHeight <= w.clientHeight + 1, button: b.textContent, buttonH: b.getBoundingClientRect().height, parent: n.parentElement.id, bg: getComputedStyle(n).backgroundColor }
    })
    const shown12 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).catch(() => {})

    // P1: a move by the Horizon select says where the card went with an Undo (it said nothing), and Ctrl+Z with focus still
    // on the select undoes it (it counted the select as typing); a rename says its new name with an Undo that restores it.
    {
      const p = await open12('d1440', '?in=h:harbor:week&at=i:export-menu')
      await change12(p, () => p.locator('#details select[data-act="move"]').selectOption('month'))
      const moved = await note12(p), focus = await p.evaluate(() => document.activeElement?.tagName)
      check('R12 P1 1440: a move by the Horizon select says \'Moved "…" to This month · Undo\'', moved?.text === 'Moved "Move Export into the note menu" to This month' && moved.whole && moved.button === 'Undo', JSON.stringify(moved))
      await p.locator('#details select[data-act="move"]').focus()
      await change12(p, () => p.keyboard.press('Control+z'))
      const back = await item12('export-menu'), undone = await note12(p)
      check('R12 P1 1440: Ctrl+Z with focus on the Horizon select undoes the move and says so', back.horizon === 'week' && undone?.text === 'Undone: moved "Move Export into the note menu" to This month' && undone.button === 'Redo', `focus ${focus}; horizon ${back.horizon}; ${JSON.stringify(undone)}`)
      await shot12(p, 'P1-1440-move-undone')
      const was = (await item12('export-menu')).title, to = 'Export lives in the note menü 🙂'
      await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(to)
      await change12(p, () => p.keyboard.press('Enter'))
      const renamed = await note12(p)
      check('R12 P1 1440: a rename says \'Renamed "…" to "…" · Undo\'', renamed?.text === `Renamed "${was}" to "${to}"` && renamed.whole && renamed.button === 'Undo', JSON.stringify(renamed))
      await shot12(p, 'P1-1440-renamed')
      // (With no notice, Ctrl+Z puts the old name back for the checks after this one; the check fails all the same.)
      await change12(p, () => (renamed ? p.locator('#undo-note [data-act="undo-note"]').click() : p.keyboard.press('Control+z')))
      check('R12 P1 1440: the rename notice\'s Undo restores the old name', !!renamed && (await item12('export-menu')).title === was, (await item12('export-menu')).title)
      await p.context().close()
    }
    // P1: a groomer's change keeps where the card went in view on a phone (it cut "to This month" at 390 and 320: two
    // lines, the name cut only), Show 44 px; and at 200% with Details on, where the log is out of sight, it is said too.
    for (const size of ['p390', 'p320', 'z200']) {
      const p = await open12(size, '?in=h:harbor:week')
      await groom12('export-menu', 'week', 'month'); await shown12(p)
      const n = await note12(p)
      check(`R12 P1 ${size}: the groomer's notice says where the card went, whole, its Show ${size === 'z200' ? '' : '44 px '}beside it`, !!n && n.text.startsWith('Groomer moved "Move Export') && n.text.endsWith('to This month') && n.whole && n.button === 'Show' && (size === 'z200' || n.buttonH >= 44), JSON.stringify(n))
      await shot12(p, `P1-${size}-groomer`)
      await groom12('export-menu', 'month', 'week'); await after12(p)
      await p.context().close()
    }

    // P2: 390 and 320, Export selected in This week: the sheet opening pans it into the strip left (it stayed at y 464 under
    // the sheet); moved to This month and the sheet closed, the view is the link's frame (column top -474 where the link has 16).
    for (const size of ['p390', 'p320']) {
      const p = await open12(size, '?in=h:harbor:week')
      const r0 = (await look12(p, ['i:export-menu'])).r['i:export-menu'], box = await p.locator('#canvas').boundingBox()
      await p.touchscreen.tap(box.x + r0[0] + r0[2] / 2, box.y + r0[1] + r0[3] * 0.3); await rest12(p)
      await p.locator('#sheet-grip').click(); await after12(p)
      const open = await look12(p, ['i:export-menu']), c = open.r['i:export-menu']
      check(`R12 P2 ${size}: the sheet opening brings the selected card into the map's strip above it`, open.sel === 'i:export-menu' && c[1] >= -0.5 && c[1] + c[3] <= open.H + 0.5, `${say12(open)} in ${open.W}x${open.H}`)
      await shot12(p, `P2-${size}-sheet-open`)
      await change12(p, () => p.locator('#details select[data-act="move"]').selectOption('month'))
      await p.locator('#sheet-grip').click(); await after12(p)
      const closed = await look12(p, ['i:export-menu', 'h:harbor:month'])
      const q = await open12(size, '?in=h:harbor:month&at=i:export-menu'), link = await look12(q, ['i:export-menu', 'h:harbor:month']); await q.context().close()
      check(`R12 P2 ${size}: moved to This month and the sheet closed, the view is the link's frame`, closed.url === '?in=h:harbor:month&at=i:export-menu' && near12(closed.r['i:export-menu'], link.r['i:export-menu']) && near12(closed.r['h:harbor:month'], link.r['h:harbor:month']) && Math.abs(closed.z / link.z - 1) < 0.002, `${say12(closed)}; link ${say12(link)}`)
      await shot12(p, `P2-${size}-moved-closed`)
      await change12(p, () => p.keyboard.press('Control+z'))
      await p.context().close()
    }
    // P2: 320, Details scrolled, Mark done: the notice docks under the tabs opaque, Details at its top under it (the pills
    // showed through a translucent notice over Details scrolled 27 px).
    {
      const p = await open12('p320', '?in=h:harbor:week&at=i:dark-flash')
      await p.locator('#sheet-grip').click(); await rest12(p)
      await p.evaluate(() => { document.getElementById('panel-details').scrollTop = 27 })
      await change12(p, () => p.locator('#details [data-act="done"]').click())
      const n = await note12(p), top = await p.evaluate(() => document.getElementById('panel-details').scrollTop)
      const alpha = n ? (/rgba\([^)]*,\s*([\d.]+)\)/.exec(n.bg)?.[1] ?? '1') : 'none'
      check('R12 P2 320: after Mark done the notice docks in the sheet opaque, Details scrolled to its top under it', n?.parent === 'dock' && Number(alpha) === 1 && top === 0 && n.text.endsWith('"') && n.whole, `${JSON.stringify(n)} scrollTop ${top}`)
      await shot12(p, 'P2-320-done-docked')
      await change12(p, () => p.keyboard.press('Control+z'))
      await p.context().close()
    }

    // P3: under reduced motion + on a desktop sets the zoom in one frame (1440 eased 3.94 to 5.90 over ~470 ms).
    {
      const p = await open12('d1440', '?in=p:harbor', { reducedMotion: 'reduce' })
      await p.locator('#canvas').focus()
      await p.evaluate(() => { window.__tl12 = []; const t0 = performance.now(); const f = () => { window.__tl12.push(window.__zb.zoom()); if (performance.now() - t0 < 1200) requestAnimationFrame(f) }; requestAnimationFrame(f) })
      await p.waitForTimeout(100); await p.keyboard.press('+'); await p.waitForTimeout(1300)
      const tl = await p.evaluate(() => window.__tl12), steps = tl.filter((z, k) => k > 0 && Math.abs(Math.log(z / tl[k - 1])) > 1e-6).length
      check('R12 P3 1440 reduced motion: + sets the zoom in one frame', steps === 1 && tl.at(-1) > tl[0] * 1.2, `${steps} frames moved, ${tl[0].toFixed(3)} -> ${tl.at(-1).toFixed(3)}`)
      await p.context().close()
    }

    // P4: 1440 This week, the groomer moves one card out: the view stays as it was, the card glowing (it jumped 6.486 to 10.94).
    {
      const p = await open12('d1440', '?in=h:harbor:week')
      const a = await look12(p, ['h:harbor:week'])
      await groom12('export-menu', 'week', 'month')
      await p.waitForFunction(() => window.__zb.lit().includes('i:export-menu'), null, { timeout: 4000 }).catch(() => {})
      const lit = await p.evaluate(() => window.__zb.lit()); await after12(p)
      const b = await look12(p, ['h:harbor:week']), wa = a.r['h:harbor:week'], wb = b.r['h:harbor:week']
      check('R12 P4 1440: a groomer moving a card out of This week keeps the view, This week where it stood, the change glowing', b.here === 'h:harbor:week' && Math.abs(Math.log(b.z / a.z)) < 1e-3 && near12(wa.slice(0, 3), wb.slice(0, 3)) && lit.includes('i:export-menu'), `${say12(a)} -> ${say12(b)}; lit ${lit.join(',')}`)
      await shot12(p, 'P4-1440-groomer-kept')
      await groom12('export-menu', 'month', 'week'); await after12(p)
      await p.context().close()
    }

    // P5: + at the portfolio, nothing selected and the pointer off the map, enters its first product in reading order (it
    // entered the one under the map's centre: Ledgerly at 320, Atlas Search on the program); Help says what + does.
    for (const size of ['p320', 'z200']) {
      const p = await open12(size)
      const first = (await p.evaluate(() => window.__zb.children('')))[0].id
      await p.locator('#canvas').focus(); await p.keyboard.press('+'); await after12(p)
      const v = await look12(p)
      check(`R12 P5 ${size}: + at the portfolio enters its first product`, v.here === first, `${say12(v)}; first ${first}`)
      await p.context().close()
    }
    {
      const p = await open12('d1440')
      const help = await p.evaluate(() => document.getElementById('dlg-help').textContent.replace(/\s+/g, ' '))
      check('R12 P5 Help says what + and − do now', help.includes('Go into the card you point at or have selected (else the first one), or step back out') && !help.includes('at the centre'), help.slice(help.indexOf('Redo the change'), help.indexOf('This list')))
      await p.context().close()
    }

    // Redo of a Drop made on the item's own landing rests where the Drop did, on its column (it fell back to the portfolio).
    {
      const p = await open12('d1440', '?in=i:shortcuts')
      await change12(p, () => p.locator('#details [data-act="drop"]').click())
      const dropped = await look12(p)
      await change12(p, () => p.keyboard.press('Control+z'))
      await change12(p, () => p.keyboard.press('Control+Shift+z'))
      const redone = await look12(p)
      check('R12 Redo of a Drop from the item\'s landing rests where the Drop did, on its column', dropped.here === 'h:harbor:later' && redone.here === dropped.here && Math.abs(Math.log(redone.z / dropped.z)) < 1e-3, `drop ${say12(dropped)}; redo ${say12(redone)}`)
      await change12(p, () => p.keyboard.press('Control+z'))
      await p.context().close()
    }
  }
  // ======== end round twelve page

  // ======== Round thirteen links (council L1-L6): a link's two ends are named together, and every line drawn ends in a
  // chip or a card. A stub's first tap lights its link in Details as one sentence ("Design fraud rules blocks Automate
  // refund flow"), its second goes there whatever the stub now counts; a narrow map draws no piece of a link that ends on
  // nothing; chips keep 8 px off the painted ring, ticks meet flat edges, desktop chips dock beside their card.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest13 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300) } await p.waitForFunction(() => window.__zb.settled()) }
    const sizes13 = { 390: [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], 320: [{ width: 320, height: 568 }, { touch: true, dpr: 2 }], '200%': [{ width: 720, height: 450 }, { dpr: 2 }], 1440: [{ width: 1440, height: 900 }, {}], 1920: [{ width: 1920, height: 1080 }, {}] }
    const open13 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes13[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      p.touch = touch
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest13(p)
      return p
    }
    const shot13 = (p, name) => p.screenshot({ path: `${SHOTS}/R13-L-${name.replace(/[^\w-]+/g, '-')}.png` })
    const tap13 = async (p, c) => { const b = await p.locator('#canvas').boundingBox(), x = b.x + c.x + c.w / 2, y = b.y + c.y + c.h / 2; if (p.touch) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await rest13(p) }
    const stub13 = (p, src) => p.evaluate(s => window.__zbChips().find(c => c.stub && (!s || c.src === s)) ?? null, src)
    /** The row Details lit, read as a whole, and where it and its button's words sit in the panel. */
    const lit13 = p => p.evaluate(() => {
      const b = document.querySelector('#details ul.links button.found'), li = b?.closest('li'), panel = b?.closest('.panel')?.getBoundingClientRect()
      if (!b || !li) return { sel: window.__zb.selected(), row: null }
      const r = li.getBoundingClientRect(), bb = b.getBoundingClientRect(), rg = document.createRange(); rg.selectNodeContents(b)
      const t = rg.getBoundingClientRect()
      return { sel: window.__zb.selected(), row: li.innerText.replace(/\s+/g, ' ').trim(), node: b.dataset.node, focus: document.activeElement === b, top: Math.round(r.top - panel.top), bottom: Math.round(panel.bottom - 44 - r.bottom), wordsTop: Math.round(t.top - bb.top), wordsBottom: Math.round(bb.bottom - t.bottom), outline: getComputedStyle(b).outlineStyle, box: getComputedStyle(li).boxShadow }
    })
    const says13 = (lit, sentence) => lit.row === sentence

    // L1: the stub's first tap lights its link as one sentence, both ends together, whole in the panel above its fade,
    // the far card's button focused: 390, 320, 200% Payments Q3 (the row said only "Automate refund flow", "Design fraud
    // rules" 242 px up out of sight) and a neighbour's stub at the 390 Search epic landing.
    for (const [size, q, src, sentence] of [['390', '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'Design fraud rules blocks Automate refund flow'], ['320', '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'Design fraud rules blocks Automate refund flow'], ['200%', '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'Design fraud rules blocks Automate refund flow'], ['390', '?in=i:e-search', 'i:sync-merge', 'Merge edits from two devices is blocked by Persist the unsent edit queue to disk']]) {
      const p = await open13(size, q)
      const s = await stub13(p, src)
      if (s) await tap13(p, s)
      const lit = await lit13(p)
      await shot13(p, `L1-${size}-${q}`)
      check(`R13 L1 ${size} ${q}: the stub's first tap lights "${sentence}", whole above the panel's fade, its far card's button focused`, !!s && lit.sel === src && says13(lit, sentence) && lit.focus && lit.top >= 0 && lit.bottom >= 0, JSON.stringify(lit))
      await p.context().close()
    }

    // L2 and L5: 320 Sync epic: the sheet opening turns the queue's "+1 link" into "+2 links"; the second tap on it still
    // goes to the link the first lit (it lit the other link instead); the lit row's name sits in the middle of its target
    // (it was pinned to the top over a blank strip).
    {
      const p = await open13('320', '?in=i:e-sync')
      const s1 = await stub13(p, 'i:sync-queue')
      if (s1) await tap13(p, s1)
      const lit = await lit13(p), s2 = await stub13(p, 'i:sync-queue')
      await shot13(p, 'L2-320-first-tap')
      if (s2) await tap13(p, s2)
      const next = await p.evaluate(() => window.__zb.selected())
      check(`R13 L2 320 ?in=i:e-sync: the second tap on the queue's stub ("${s1?.text}" then "${s2?.text}") goes to the link the first lit`, !!s1 && !!s2 && lit.node === 'i:sync-merge' && next === 'i:sync-merge', `lit ${lit.node}, then ${next}`)
      check('R13 L5 320: the lit relation is one box of one tone, its row\'s edge the focus ring with no outline inside it, the name in the middle of its 44 px target', lit.row != null && lit.focus && lit.outline === 'none' && lit.box !== 'none' && Math.abs(lit.wordsTop - lit.wordsBottom) <= 1, `button outline ${lit.outline}, row box ${lit.box}; words ${lit.wordsTop} px from its top, ${lit.wordsBottom} from its foot`)
      await p.context().close()
    }

    // L3: every line drawn on a narrow map ends at a card or at a chip: 320 Payments Q3 (a piece of the stubbed link ran
    // from the epic to 6 px inside the map), 390, 320 and 200% This week and This month (a dashed "continues" line ran down
    // the edge and stopped on nothing), 390 Reminders (two links to one card off the map: one chip, a 6 px piece).
    const ends13 = () => {
      const near = (x, y, r, by) => !!r && x >= r[0] - by && x <= r[0] + r[2] + by && y >= r[1] - by && y <= r[1] + r[3] + by
      const chips = window.__zbChips()
      return window.__zbEdges().flatMap(e => e.drawn.flatMap(sp => [[sp[0], sp[1]], [sp[sp.length - 2], sp[sp.length - 1]]].filter(([x, y]) => !near(x, y, window.__zb.cardRect(e.s), 3) && !near(x, y, window.__zb.cardRect(e.t), 3) && !chips.some(c => near(x, y, [c.x, c.y, c.w, c.h], 3))).map(([x, y]) => `${e.s}->${e.t} ends at ${Math.round(x)},${Math.round(y)}`)))
    }
    const loose13 = []
    for (const [size, q] of [['320', '?in=h:atlas-payments:2027-Q3'], ['390', '?in=h:harbor:week'], ['390', '?in=h:harbor:month'], ['320', '?in=h:harbor:week'], ['320', '?in=h:harbor:month'], ['200%', '?in=h:harbor:week'], ['200%', '?in=h:harbor:month'], ['390', '?in=i:e-remind'], ['390', '?in=i:e-sync'], ['320', '?in=i:e-sync&at=i:sync-queue'], ['390', '?in=h:atlas-payments:2027-Q3']]) {
      const p = await open13(size, q)
      for (const l of await p.evaluate(ends13)) loose13.push(`${size} ${q}: ${l}`)
      await shot13(p, `L3-${size}-${q}`)
      await p.context().close()
    }
    check('R13 L3 11 narrow landings: every line drawn ends at a card or a chip', loose13.length === 0, loose13.slice(0, 6).join(' | '))
    {
      const p = await open13('390', '?in=i:e-remind')
      const named = await p.evaluate(() => window.__zbChips().filter(c => c.id === 'i:tpl').map(c => c.near).sort())
      check('R13 L3 390 ?in=i:e-remind: both links to Email templates, the epic\'s and its item\'s, are named on the map', named.join(',') === 'i:e-remind,i:remind-send', named.join(','))
      await p.context().close()
    }

    // L4: chips keep 8 px off the ring as painted (its faint outer ring 9 px past the card; they sat 1 px from it at 390,
    // 320 and 200%, 5.4 at 1440); a stub in a ringed card keeps 8 px inside its border (200% Payments Q3: on the epic's
    // inner line beside the dashed ring); a tick meets the card and the pill past their rounded corners.
    const ring13 = () => {
      const ring = window.__zbRing(), sel = window.__zb.selected(), text = window.__zbText()
      const r = ring && window.__zb.cardRect(ring.id), out = ring && (ring.id === sel ? 9 : 4)
      const gap = (a, b) => Math.max(b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2]), b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3]))
      return window.__zbChips().map(c => {
        const l = c.stub && text.find(w => w.role === 'chip' && w.text === c.text && w.box[0] >= c.x - 1 && w.box[0] + w.box[2] <= c.x + c.w + 1 && w.box[1] >= c.y - 1 && w.box[1] + w.box[3] <= c.y + c.h + 1)
        const pill = l ? [l.box[0] - 6, l.box[1] - 2, l.box[2] + 12, l.box[3] + 4] : [c.x, c.y, c.w, c.h]
        const own = window.__zb.cardRect(c.near), inOwn = pill[0] >= own[0] && pill[1] >= own[1] && pill[0] + pill[2] <= own[0] + own[2] && pill[1] + pill[3] <= own[1] + own[3]
        const ringed = !!ring && (ring.id === c.near)
        const tick = c.tick && (() => {
          // The pill's caps are round to about half its height (render.ts: the smaller of that and 0.92 of its words' size).
          // A build that cannot say its cards' corner radius (__zbCorner) cannot show its ticks clear of them.
          const cr = window.__zb.cardRect(c.near), rr = window.__zbCorner?.(c.near) ?? null, pr = pill[3] / 2 - 0.25
          if (rr == null) return { at: NaN, card: [NaN, NaN], pill: [NaN, NaN], known: false }
          return c.tick[0] === c.tick[2]
            ? { at: c.tick[0], card: [cr[0] + rr, cr[0] + cr[2] - rr], pill: [pill[0] + pr, pill[0] + pill[2] - pr], known: true }
            : { at: c.tick[1], card: [cr[1] + rr, cr[1] + cr[3] - rr], pill: [pill[1] + pill[3] / 2 - 1, pill[1] + pill[3] / 2 + 1], known: true }
        })()
        return { text: c.text.replace(/\n/g, ' '), stub: c.stub, inOwn, ring: r && !(c.stub && inOwn) ? Math.round(gap(pill, [r[0] - out, r[1] - out, r[2] + 2 * out, r[3] + 2 * out]) * 10) / 10 : null, inset: c.stub && inOwn && ringed ? Math.round(Math.min(pill[0] - own[0], pill[1] - own[1], own[0] + own[2] - pill[0] - pill[2], own[1] + own[3] - pill[1] - pill[3]) * 10) / 10 : null, tick }
      })
    }
    const offRing13 = [], ticks13 = [], insets13 = []
    for (const [size, q] of [['390', '?in=i:sync-queue&at=i:sync-queue'], ['320', '?in=i:sync-queue&at=i:sync-queue'], ['200%', '?in=i:sync-queue&at=i:sync-queue'], ['390', '?in=i:e-sync&at=i:sync-queue'], ['200%', '?in=i:e-sync&at=i:sync-queue'], ['1440', '?in=i:sync-queue&at=i:sync-queue'], ['1920', '?in=i:sync-queue&at=i:sync-queue'], ['390', '?in=h:harbor:week'], ['320', '?in=i:e-sync'], ['390', '?in=i:e-remind'], ['200%', '?in=i:e-sync']]) {
      const p = await open13(size, q)
      for (const r of await p.evaluate(ring13)) {
        if (r.ring != null) offRing13.push({ at: `${size} ${q}`, ...r })
        if (r.tick) ticks13.push({ at: `${size} ${q}`, ...r })
      }
      await shot13(p, `L4-${size}-${q}`)
      await p.context().close()
    }
    for (const size of ['390', '200%']) {
      const p = await open13(size, '?in=h:atlas-payments:2027-Q3')
      const s = await stub13(p, 'i:it-paym-3-5')
      if (s) await tap13(p, s)
      // (Round fifteen C5: the tap rests on the epic's landing, where the item it selects is drawn and ringed and its link
      // is a chip naming the far card, no longer a stub inside the ringed epic.)
      const sel = await p.evaluate(() => ({ sel: window.__zb.selected(), ringed: window.__zbRing()?.id ?? null }))
      for (const r of await p.evaluate(ring13)) insets13.push({ at: size, ...sel, ...r })
      await shot13(p, `L4-${size}-stub-ringed`)
      await p.context().close()
    }
    // On a desktop 8 px; on a narrow map 8 where its gutter has room, never less than 1 (render.ts RING_TIERS).
    const near13 = offRing13.filter(r => r.ring < (/^19|^14/.test(r.at) ? 8 : 1) - 0.5)
    check(`R13 L4 ${offRing13.length} chips beside a ring: none on the ring as painted, desktop ones 8 px or more off it`, offRing13.length >= 3 && near13.length === 0, `${Math.min(...offRing13.map(r => r.ring))} px least; ${near13.slice(0, 4).map(r => `${r.at} "${r.text}" ${r.ring} px`).join(' | ')}`)
    const curved13 = ticks13.filter(r => !r.tick.known || r.tick.at < Math.max(r.tick.card[0], r.tick.pill[0]) - 0.5 || r.tick.at > Math.min(r.tick.card[1], r.tick.pill[1]) + 0.5)
    check(`R13 L4 ${ticks13.length} ticks: each meets its card and its pill on their flat edges, past their rounded corners`, ticks13.length >= 4 && curved13.length === 0, curved13.slice(0, 4).map(r => `${r.at} "${r.text}" at ${Math.round(r.tick.at)} card ${r.tick.card.map(Math.round)} pill ${r.tick.pill.map(Math.round)}`).join(' | '))
    check('R13 L4 390 and 200% Payments Q3, its stub tapped: the item is selected and ringed, its link a chip naming the far card off the ring', insets13.length === 2 && insets13.every(r => r.sel === 'i:it-paym-3-5' && r.ringed === r.sel && !r.stub && r.text.startsWith('blocks: Automate refund') && r.ring != null && r.ring >= 1 - 0.5), JSON.stringify(insets13.map(r => ({ at: r.at, sel: r.sel, ringed: r.ringed, text: r.text, ring: r.ring }))))

    // L6: 1440 and 1920 Sync epic, the queue selected: "blocks: Merge edits…" docks within 40 px of the queue, a short
    // tick to it (a line ran over the epic and down the map's edge to a chip 290 px away).
    for (const size of ['1440', '1920']) {
      const p = await open13(size, '?in=i:e-sync&at=i:sync-queue')
      const v = await p.evaluate(() => {
        const c = window.__zbChips().find(k => k.id === 'i:sync-merge'), q = window.__zb.cardRect('i:sync-queue')
        if (!c) return null
        return { gap: Math.round(Math.hypot(Math.max(0, q[0] - (c.x + c.w), c.x - (q[0] + q[2])), Math.max(0, q[1] - (c.y + c.h), c.y - (q[1] + q[3])))), path: !!c.path, tick: c.tick && Math.round(Math.hypot(c.tick[2] - c.tick[0], c.tick[3] - c.tick[1])), lines: window.__zbEdges().filter(e => e.s === 'i:sync-queue' && e.t !== 'i:sync-retry').map(e => e.drawn.length) }
      })
      await shot13(p, `L6-${size}`)
      check(`R13 L6 ${size} ?in=i:e-sync&at=i:sync-queue: "blocks: Merge edits…" docks within 40 px of the queue with a short tick, no line round the map`, !!v && v.gap <= 40 && !v.path && v.tick != null && v.tick <= 40 && v.lines.every(n => n === 0), JSON.stringify(v))
      await p.context().close()
    }
  }
  // ======== end round thirteen links

  // ======== Round thirteen page (council P1-P6): wherever a gesture leaves the map, cards and words are on the stage and
  // the place named is one you see; a notice's Show always goes somewhere, and a change made elsewhere that moves the
  // selection says so.
  {
    const rest13 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V13 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open13 = async (size, q = '', extra = {}) => {
      const [viewport, opt] = V13[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch, ...extra })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      p.touch13 = !!opt.touch
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest13(p)
      return p
    }
    const shot13 = (p, name) => p.screenshot({ path: `${SHOTS}/R13P-${name.replace(/\W+/g, '-')}.png` })
    const look13 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), z: window.__zb.zoom(), url: decodeURIComponent(location.search) }))
    /** A strong flick (a finger on a phone, the mouse elsewhere): (dx, dy) CSS px in about 160 ms, let go moving. */
    const flick13 = async (p, dx, dy) => {
      const box = await p.locator('#canvas').boundingBox(), x0 = box.x + box.width / 2, y0 = box.y + box.height * 0.45
      if (p.touch13) {
        p.cdp13 ??= await p.context().newCDPSession(p)
        const t = (type, x, y) => p.cdp13.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
        await t('touchStart', x0, y0)
        for (let k = 1; k <= 8; k++) { await t('touchMove', x0 + (dx * k) / 8, y0 + (dy * k) / 8); await p.waitForTimeout(20) }
        await t('touchEnd')
      } else {
        await p.mouse.move(x0, y0); await p.mouse.down()
        for (let k = 1; k <= 8; k++) { await p.mouse.move(x0 + (dx * k) / 8, y0 + (dy * k) / 8); await p.waitForTimeout(20) }
        await p.mouse.up()
      }
    }
    /** What is on the stage: names drawn, cards and bands with 40 x 22 px or more on it, and the share of it the place covers. */
    const stage13 = p => p.evaluate(() => {
      const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight
      const vw = b => Math.max(0, Math.min(W, b[0] + b[2]) - Math.max(0, b[0])), vh = b => Math.max(0, Math.min(H, b[1] + b[3]) - Math.max(0, b[1]))
      const words = window.__zbText().filter(t => t.alpha > 0.5 && vw(t.box) > 0 && vh(t.box) > 0).length
      const cards = [...window.__zbCards(), ...window.__zbBands()].filter(c => vw(c.box) >= 40 && vh(c.box) >= 22).length
      const here = window.__zb.here().at(-1) ?? '', r = here ? window.__zb.cardRect(here) : null
      return { words, cards, here, share: r ? (vw(r) * vh(r)) / (W * H) : 1 }
    })
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // P1: five strong flicks or drags each way from every kind of landing leave cards and words on the stage (two upward
    // flicks on a phone's portfolio, or two drags from Harbor at 1440, left none), and the place named covers 15% of the
    // stage or more (Trailhead was named with 40 px of it showing).
    for (const [size, q] of [['p390', ''], ['p390', '?in=i:export-menu'], ['p320', ''], ['p320', '?in=h:harbor:week'], ['z200', '?in=h:harbor:week'], ['d1440', ''], ['d1440', '?in=p:harbor'], ['d1920', '?in=i:sync-queue'], ['d1440', '?in=p:atlas-payments']]) {
      const p = await open13(size, q), [{ width: W, height: H }] = V13[size], bad = []
      for (const [dx, dy, way] of [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']]) {
        for (let k = 0; k < 5; k++) { await flick13(p, dx * W * 0.45, dy * H * 0.35); await p.waitForTimeout(80) }
        await rest13(p)
        const s = await stage13(p)
        if (!s.words || !s.cards || (s.here && s.share < 0.15)) bad.push(`${way}: ${JSON.stringify(s)}`)
        if (!s.words || !s.cards) await shot13(p, `P1-${size}-${q}-${way}`)
        // Each way from the landing itself.
        await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest13(p)
      }
      check(`R13 P1 ${size} ${q || 'portfolio'}: five strong flicks or drags each way leave cards and words on the stage, the place named on it`, !bad.length, bad.join(' | '))
      await p.context().close()
    }

    // P2: 1440 and 1920, the wheel turned over a column's band or the gap above its first card stops at that column's
    // landing, the column still the place (five notches reached z 20.85 on "Sync you can trust", 43% of the map blank band).
    for (const [size, col] of [['d1440', 'h:harbor:week'], ['d1440', 'h:harbor:later'], ['d1920', 'h:harbor:week']]) {
      for (const over of ['band', 'gap']) {
        const p = await open13(size, `?in=${col}`), a = await look13(p)
        const box = await p.locator('#canvas').boundingBox(), band = await p.evaluate(c => window.__zb.bandRect(c), col)
        const first = await p.evaluate(c => window.__zb.children(c).map(k => window.__zb.cardRect(k.id)).reduce((a, r) => (r[1] < a[1] ? r : a)), col)
        await p.mouse.move(box.x + first[0] + 30, box.y + (over === 'band' ? band[1] + band[3] / 2 : (band[1] + band[3] + first[1]) / 2))
        await p.evaluate(() => { window.__said13 = ''; const n = document.getElementById('notice'); new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said13 = n.textContent }).observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
        for (let k = 0; k < 5; k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(120) }
        await rest13(p)
        const b = await look13(p), said = await p.evaluate(() => window.__said13)
        check(`R13 P2 ${size}: the wheel over ${col}'s ${over} stops at its landing, the column the place`, b.here === col && b.z <= a.z * 1.01 && said.startsWith('Point at a card'), `${a.z.toFixed(3)} -> ${b.z.toFixed(3)} ${b.here}; "${said}"`)
        if (over === 'band') await shot13(p, `P2-${size}-${col}-wheel`)
        await p.context().close()
      }
    }

    // P3: a groomer's change where the log is out of sight: a card dropped off the map is shown in Changes, its row in view
    // and focus on its Undo (Show closed the notice and left another card selected); a goal changed says its horizon and
    // Show opens that horizon's plan (it said nothing).
    const seq13 = async () => (await api('/api/products/harbor')).changes.at(-1).seq
    const post13 = (ops, actor = 'groomer') => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor, runId: 'r13-page', reason: 'Round thirteen page check', ops }) })
    const undo13 = async () => fetch(`http://127.0.0.1:${API}/api/products/harbor/changes/${await seq13()}/undo`, { method: 'POST' })
    const note13 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).then(() => p.evaluate(() => document.querySelector('#undo-note .what').textContent)).catch(() => null)
    const focus13 = p => p.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(); return { act: a.dataset.act ?? a.className, row: a.closest('li[data-seq]')?.dataset.chain ?? null, seen: r.top >= 0 && r.bottom <= innerHeight && r.height > 0, text: a.textContent.trim().slice(0, 40) } })
    for (const size of ['p390', 'p320', 'z200']) {
      const p = await open13(size, '?in=h:harbor:week')
      await post13([{ op: 'item.update', id: 'export-menu', before: { status: 'open' }, after: { status: 'dropped' } }])
      const said = await note13(p), seq = await seq13()
      if (said) await p.locator('#undo-note button').click()
      await rest13(p)
      const f = await focus13(p)
      check(`R13 P3 ${size}: the groomer dropping a card says so, and Show opens Changes on that change, its Undo in view and focused`, said === 'Groomer dropped "Move Export into the note menu"' && f.act === 'undo' && (f.row ?? '').split(' ').includes(String(seq)) && f.seen, `"${said}"; ${JSON.stringify(f)}`)
      await shot13(p, `P3-${size}-dropped-show`)
      await undo13(); await p.context().close()
    }
    for (const size of ['p390', 'z200']) {
      const p = await open13(size, '?in=h:harbor:month'), plan = (await api('/api/products/harbor')).plans.week
      await post13([{ op: 'plan.set', before: plan, after: { ...plan, goal: 'Nobody loses a note offline, ever.' } }])
      const said = await note13(p)
      if (said) await p.locator('#undo-note button').click()
      await rest13(p)
      const v = await look13(p), f = await focus13(p)
      check(`R13 P3 ${size}: the groomer changing a goal names its horizon, and Show opens that horizon's plan`, said === 'Groomer changed This week\'s goal' && v.here === 'h:harbor:week' && v.sel === 'h:harbor:week' && f.text === 'This week', `"${said}"; ${JSON.stringify(v)} ${JSON.stringify(f)}`)
      await undo13(); await p.context().close()
    }
    // P3: a change made elsewhere (the groomer, an undo by the API) that takes the selected card out of the place says so
    // wherever you are, the selection goes so the address is the view's, and Show goes to the card (an API undo left
    // ?in=h:harbor:month&at=i:export-menu naming a card back in This week, and said nothing).
    for (const size of ['d1440', 'p390']) {
      const p = await open13(size, '?in=h:harbor:week&at=i:export-menu')
      await post13([{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'month' } }])
      const moved = await note13(p); await rest13(p)
      const a = await look13(p)
      if (moved) { await p.locator('#undo-note button').click(); await rest13(p) }
      const shown = await look13(p)
      await undo13()
      const back = await note13(p); await rest13(p)
      const b = await look13(p)
      check(`R13 P3 ${size}: the groomer moving the selected card out of the place says so, the address the view's, Show goes to it`, moved === 'Groomer moved "Move Export into the note menu" to This month' && a.sel === null && a.url === '?in=h:harbor:week' && shown.here === 'h:harbor:month' && shown.sel === 'i:export-menu', `"${moved}"; ${JSON.stringify(a)}; Show ${JSON.stringify(shown)}`)
      check(`R13 P3 ${size}: an undo by the API moving it back says "moved back to This week", the address the view's`, back === '"Move Export into the note menu" moved back to This week' && b.sel === null && b.here === 'h:harbor:month' && b.url === '?in=h:harbor:month', `"${back}"; ${JSON.stringify(b)}`)
      await shot13(p, `P3-${size}-api-undo`)
      await p.context().close()
    }

    // P2: 390, a "+1 link" stub tapped on the Search epic's landing selects "Merge edits…" at the map's foot: the sheet
    // opening eases that card into the strip it leaves (it sat at y 587 under a 325 px map).
    {
      const p = await open13('p390', '?in=i:e-search'), chip = (await p.evaluate(() => window.__zb.chipRects()))[0]
      const box = await p.locator('#canvas').boundingBox()
      if (chip) await p.touchscreen.tap(box.x + chip.box[0] + chip.box[2] / 2, box.y + chip.box[1] + chip.box[3] / 2)
      await p.waitForTimeout(600); await rest13(p)
      const v = await look13(p), r = v.sel ? await p.evaluate(id => window.__zb.cardRect(id), v.sel) : null, H = await p.evaluate(() => document.getElementById('stage').clientHeight)
      // (Round nineteen N1: the card selected lies outside the Search epic, in Sync's part in This month, which is then the place.)
      check('R13 P2 390: the sheet opening on a card selected at the map\'s foot eases it into the strip above the sheet', !!chip && !!r && v.sel !== 'i:e-search' && r[1] >= -0.5 && r[1] + r[3] <= H + 0.5 && v.here === 'i:e-sync@month', `${JSON.stringify(v)} ${JSON.stringify(r)} in ${H}`)
      await shot13(p, 'P2-390-stub-sheet')
      await p.context().close()
    }

    // P4: on a desktop, + at the portfolio with the pointer off the map and nothing selected enters its first product in
    // one press (it zoomed 1.5x and entered on the second), and - from inside it returns to the portfolio's frame in one
    // press (it stayed inside); under reduced motion each press paints one zoom change (1.320 -> 1.980 -> 3.938).
    for (const size of ['d1440', 'd1920']) {
      const p = await open13(size), a = await look13(p), first = (await p.evaluate(() => window.__zb.children('')))[0].id
      await p.locator('#canvas').focus(); await p.mouse.move(4, 4)
      await p.keyboard.press('+'); await p.waitForTimeout(150); await rest13(p)
      const b = await look13(p)
      await p.keyboard.press('-'); await p.waitForTimeout(150); await rest13(p)
      const c = await look13(p)
      check(`R13 P4 ${size}: + at the portfolio enters its first product in one press, and - returns to the portfolio's frame in one`, b.here === first && c.here === '' && Math.abs(c.z / a.z - 1) < 0.005, `${a.z.toFixed(3)} -> + ${b.here} ${b.z.toFixed(3)} -> - "${c.here}" ${c.z.toFixed(3)}; first ${first}`)
      await p.context().close()
    }
    {
      const p = await open13('d1440', '', { reducedMotion: 'reduce' })
      await p.locator('#canvas').focus(); await p.mouse.move(4, 4)
      const press = async key => {
        await p.evaluate(() => { window.__tl13 = [window.__zb.zoom()]; const t0 = performance.now(); const f = () => { window.__tl13.push(window.__zb.zoom()); if (performance.now() - t0 < 1100) requestAnimationFrame(f) }; requestAnimationFrame(f) })
        await p.keyboard.press(key); await p.waitForTimeout(1200)
        const tl = await p.evaluate(() => window.__tl13)
        return { moves: tl.filter((z, k) => k > 0 && Math.abs(Math.log(z / tl[k - 1])) > 1e-6).length, from: tl[0], to: tl.at(-1), here: (await look13(p)).here }
      }
      const steps = [await press('+'), await press('+'), await press('-')]
      check('R13 P4 1440 reduced motion: each + and - paints one zoom change, into the product, This week, and back out', steps.every(s => s.moves === 1) && steps[0].here === 'p:harbor' && steps[1].here === 'h:harbor:week' && steps[2].here === 'p:harbor', steps.map(s => `${s.here} ${s.from.toFixed(3)}->${s.to.toFixed(3)} in ${s.moves}`).join(' | '))
      await p.context().close()
    }

    // P5: a rename notice gives each name its own quotes and "…", the old name 8 characters or more, in its room (320:
    // three lines in a two-line box; 390 and 200%: cut off with no "…" and no closing quote).
    const longName13 = 'Keep exported notes available when the device goes offline — Żółć 日本語 with a long tail of words'
    const noteFit13 = p => p.evaluate(() => {
      const n = document.getElementById('undo-note'), w = n.querySelector('.what'), names = [...w.querySelectorAll('.t')]
      const line = parseFloat(getComputedStyle(w).lineHeight) || 20, wraps = getComputedStyle(w).whiteSpace !== 'nowrap'
      return { text: w.textContent, names: names.map(t => ({ shown: t.textContent, full: t.dataset.full })), lines: Math.round(w.scrollHeight / line), fits: wraps ? w.scrollHeight <= w.clientHeight + 1 && w.scrollHeight <= line * (innerWidth < 700 ? 3 : 2) + 1 : w.scrollWidth <= w.clientWidth + 0.5 }
    })
    for (const size of ['p320', 'p390', 'z200']) {
      const p = await open13(size, '?in=h:harbor:week&at=i:export-menu'), was = (await api('/api/products/harbor')).items.find(i => i.id === 'export-menu').title
      if (size !== 'z200') { await p.locator('#sheet-grip').click(); await rest13(p) }
      await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(longName13)
      await p.keyboard.press('Enter'); await note13(p); await rest13(p)
      const n = await noteFit13(p), whole = (t, k) => t.shown === t.full || (t.shown.endsWith('…') && t.full.startsWith(t.shown.slice(0, -1)) && (k > 0 || [...t.shown].length - 1 >= 8))
      check(`R13 P5 ${size}: a rename notice names both names, each in its quotes, cut with its own "…", the old one 8 characters or more, in two lines`, n.names.length === 2 && n.names.every(whole) && n.names[0].full === was && n.names[1].full.startsWith('Keep exported') && n.fits && n.text.endsWith('"') && (n.text.match(/"/g) ?? []).length === 4, JSON.stringify(n))
      await shot13(p, `P5-${size}-rename`)
      await undo13(); await p.context().close()
    }
    // P5: at 200% the groomer's notice takes two lines as at 320, its name whole (cut to 17 characters on one line).
    {
      const p = await open13('z200', '?in=h:harbor:week')
      await post13([{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'month' } }]); await note13(p)
      const n = await noteFit13(p)
      check('R13 P5 200%: the groomer\'s notice takes two lines, the card\'s name whole', n.names.length === 1 && n.names[0].shown === n.names[0].full && n.fits && n.lines === 2 && n.text === 'Groomer moved "Move Export into the note menu" to This month', JSON.stringify(n))
      await shot13(p, 'P5-200-groomer')
      await undo13(); await p.context().close()
    }
    // P5: after a move by the Horizon select focus is on the rebuilt select, in view (it fell to BODY at 1440 and 390; at
    // 390 the sheet scrolled it away); Undo and Redo taken in the notice keep focus on the notice's button.
    for (const size of ['d1440', 'p390']) {
      const p = await open13(size, '?in=h:harbor:week&at=i:export-menu')
      if (size === 'p390') { await p.locator('#sheet-grip').click(); await rest13(p) }
      await p.locator('#details select[data-act="move"]').selectOption('month'); await note13(p); await rest13(p)
      await p.waitForFunction(() => document.activeElement?.dataset.act === 'move', null, { timeout: 3000 }).catch(() => {})
      const f = await p.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(), panel = a.closest('.panel')?.getBoundingClientRect(); return { tag: a.tagName, act: a.dataset.act ?? '', value: a.value ?? '', seen: !!panel && r.top >= panel.top - 0.5 && r.bottom <= panel.bottom - 40 && r.top >= 0 && r.bottom <= innerHeight, at: [r.top, r.bottom, panel?.bottom] } })
      check(`R13 P5 ${size}: after a move by the Horizon select, focus is on the select, in view`, f.tag === 'SELECT' && f.act === 'move' && f.value === 'month' && f.seen, JSON.stringify(f))
      const steps = []
      for (let k = 0; k < 2; k++) {
        await p.locator('#undo-note button').click(); await p.waitForTimeout(400); await note13(p); await rest13(p)
        steps.push(await p.evaluate(() => { const a = document.activeElement; return `${a.closest('#undo-note') ? 'notice' : a.tagName} ${a.textContent.trim().slice(0, 12)}` }))
      }
      check(`R13 P5 ${size}: Undo, then Redo, taken in the notice keep focus on the notice's button`, steps[0] === 'notice Redo' && steps[1] === 'notice Undo', steps.join(' | '))
      await undo13(); await p.context().close()
    }

    // P6: 320, the sheet opened on an item: Mark done and Drop at its foot are drawn over the fade, not faded (they read as disabled).
    {
      const p = await open13('p320', '?in=h:harbor:week&at=i:export-menu')
      await p.locator('#sheet-grip').click(); await rest13(p); await p.waitForTimeout(300)
      const at = await p.evaluate(() => { const panel = document.getElementById('panel-details'), pr = panel.getBoundingClientRect(), b = [...panel.querySelectorAll('[data-act="done"], [data-act="drop"]')].map(e => e.getBoundingClientRect()); return { faded: panel.classList.contains('more-below'), under: b.length === 2 && b.every(r => r.bottom > pr.bottom - 44 && r.top < pr.bottom), clips: b.map(r => ({ x: Math.round(r.left + 9), y: Math.round(r.top + 4), width: Math.round(r.width - 18), height: Math.round(Math.min(r.bottom, pr.bottom) - r.top - 8) })) } })
      const lit = await Promise.all(at.clips.map(clip => p.screenshot({ clip })))
      await p.evaluate(() => document.getElementById('panel-details').classList.remove('more-below')); await p.waitForTimeout(300)
      const clear = await Promise.all(at.clips.map(clip => p.screenshot({ clip })))
      check('R13 P6 320: Mark done and Drop at the sheet\'s foot, where it fades, are drawn as without the fade', at.faded && at.under && lit.length === 2 && lit.every((s, k) => s.equals(clear[k])), JSON.stringify(at))
      await shot13(p, 'P6-320-sheet')
      await p.context().close()
    }
  }
  // ======== end round thirteen page

  // ======== Round thirteen faces (council F2-F5): what a closed card says reads on narrow product landings, a place
  // never shows less than its neighbour, pinned labels only where they help, and the glow costs no frames.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes13 = { p320: [{ width: 320, height: 568 }, { touch: true }], p390: [{ width: 390, height: 844 }, { touch: true }], z200: [{ width: 720, height: 450 }, { dpr: 2 }], d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}] }
    const open13 = async (size, q = '') => {
      const [viewport, { touch = false, dpr = 1 }] = sizes13[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const shot13 = (p, name) => p.screenshot({ path: `${SHOTS}/R13-${name}.png` })
    /** In the page: each card on the map with its box and the words drawn on it, by role. */
    const cards13 = () => {
      const words = window.__zbText().filter(t => t.alpha > 0.5)
      return window.__zbCards().map(c => ({ id: c.id, box: c.box, words: Object.fromEntries(words.filter(t => t.id === c.id).map(t => [t.role, { px: t.px, text: t.text.replace(/\n/g, ' ') }])) }))
    }

    // F2: a product's landing on a narrow map names its cards at 14 px and their feet at 12 (390 Harbor: 11 and 10; 200%: 12
    // and 10.1), each card as tall as its face needs; a continuation's foot still says where its epic lives, on two lines.
    for (const [size, q, least, copy] of [['p390', '?in=p:harbor', 12, true], ['p390', '?in=p:atlas-payments', 12, true], ['z200', '?in=p:harbor', 13, false], ['z200', '?in=p:atlas-payments', 13, true]]) {
      const p = await open13(size, q)
      const v = await p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect()
        const words = window.__zbText().filter(t => t.alpha > 0.5)
        return window.__zbCards().filter(c => c.id.startsWith('i:') && c.box[1] >= 0 && c.box[1] + c.box[3] <= s.height).map(c => {
          const of = role => words.find(t => t.id === c.id && t.role === role)
          return { id: c.id, name: of('title')?.px ?? 0, feet: words.filter(t => t.id === c.id && ['foot', 'foot2', 'block'].includes(t.role)).map(t => t.px), foot: [of('foot'), of('foot2')].filter(Boolean).map(t => t.text).join(' ') }
        })
      })
      const bad = v.filter(c => c.name < least - 0.05 || c.feet.some(f => f < 12 - 0.05)).map(c => `${c.id} name ${c.name.toFixed(1)} feet ${c.feet.map(f => f.toFixed(1)).join('/')}`)
      const copies = v.filter(c => c.id.includes('@')), homeless = copies.filter(c => !/in (This|Q\d|Later)/.test(c.foot)).map(c => `${c.id} "${c.foot}"`)
      check(`R13 F2 ${size} ${q}: every whole card named at ${least} px or more over feet of 12 px or more, and every continuation names its home`, v.length >= 2 && bad.length === 0 && copies.length >= (copy ? 1 : 0) && homeless.length === 0, `${v.length} cards; ${bad.slice(0, 4).join(' | ')}; ${homeless.join(' | ')}`)
      await shot13(p, `F2-${size}-${q.replace(/[?=&:]/g, '_')}`)
      await p.context().close()
    }

    // F3: a pinned label helps or is not drawn: one cut short keeps eight letters ("Sea…", "Keybo…" in 47 px slivers said
    // nothing; such a sliver is a peek), and a row of cards cut at the map's foot names them one way, at one size (390
    // Payments: one card's own 11 px name beside its neighbour's 13 px label). Free drags and wheels as the council made them.
    {
      const stubs = []
      // A drag (dx, dy) or a wheel (0, 0, delta) from the map's middle left, as the council's free-gesture runs made them.
      const runs = [['d1440', '?in=p:harbor', [[-300, -200], [-200, -250], [0, 0, -400], [300, 100], [0, 0, 300], [250, 300]]], ['p390', '?in=p:harbor', [[0, -250], [0, -250], [-120, 0], [100, 300]]], ['p390', '?in=p:atlas-payments', [[0, -300], [0, -300], [-150, -100], [0, -300]]]]
      for (const [size, q, moves] of runs) {
        const p = await open13(size, q), touch = size.startsWith('p'), cdp = touch ? await p.context().newCDPSession(p) : null
        // A pinned label ending in "…" with fewer than eight characters before it.
        const look = async at => stubs.push(...(await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && /sticky/.test(t.role) && t.text.endsWith('…') && t.text.replace(/\n/g, ' ').replace('…', '').trimEnd().length < 8).map(t => `${t.id} "${t.text.replace(/\n/g, ' ')}"`))).map(s => `${size} ${q} ${at}: ${s}`))
        await look('landing')
        for (const [k, [dx, dy, wheel]] of moves.entries()) {
          const vp = p.viewportSize(), sx = Math.min(vp.width - 30, vp.width * 0.4), sy = touch ? 380 : vp.height * 0.5
          if (wheel) { await p.mouse.move(sx, sy); await p.mouse.wheel(0, wheel) }
          else if (touch) {
            const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
            await t('touchStart', sx, sy); for (let n = 1; n <= 8; n++) { await t('touchMove', sx + (dx * n) / 8, sy + (dy * n) / 8); await p.waitForTimeout(20) } await t('touchEnd')
          } else { await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(sx + dx, sy + dy, { steps: 8 }); await p.mouse.up() }
          await p.waitForTimeout(900); await p.waitForFunction(() => window.__zb.settled())
          await look(`move ${k}`)
        }
        await shot13(p, `F3-${size}-${q.replace(/[?=&:]/g, '_')}-moved`)
        await p.context().close()
      }
      check('R13 F3 free drags and wheels at 1440 and 390: no pinned label cut short under eight letters', stubs.length === 0, stubs.slice(0, 6).join(' | '))
    }
    {
      const rows = [], mixed = []
      for (const size of ['p390', 'p320', 'z200']) {
        for (const q of ['?in=p:harbor', '?in=p:atlas-payments', '?in=p:trailhead', '?in=p:atlas-identity', '?in=h:atlas-payments:month']) {
          const p = await open13(size, q)
          const v = await p.evaluate(() => {
            const H = document.getElementById('stage').clientHeight, words = window.__zbText().filter(x => x.alpha > 0.5), by = new Map()
            for (const c of window.__zbCards().filter(c => c.id.startsWith('i:') && !c.peek && c.box[1] < H - 22 && c.box[1] + c.box[3] > H + 0.5)) {
              const w = words.find(x => x.id === c.id && (x.role === 'title' || x.role === 'tsticky')), k = Math.round(c.box[1])
              if (w) (by.get(k) ?? by.set(k, []).get(k)).push(`${w.role}@${w.px.toFixed(1)}`)
            }
            return [...by.values()].filter(r => r.length > 1)
          })
          rows.push(...v); mixed.push(...v.filter(r => new Set(r).size > 1).map(r => `${size} ${q}: ${r.join(' beside ')}`))
          await p.context().close()
        }
      }
      check('R13 F3 narrow landings: a row of cards cut at the map\'s foot names them one way, at one size', rows.length >= 1 && mixed.length === 0, `${rows.length} rows; ${mixed.join(' | ')}`)
    }

    // F4: a closed epic's summary is whole or absent, and the place never shows less than a neighbour: 1440 This week's "Sync
    // you can trust" dropped its summary while This month's dimmed copy showed it whole; 200% Harbor drew "Searching finds
    // notes from the…" and 390 "A note can be shared with…".
    for (const [size, q] of [['d1440', '?in=h:harbor:week'], ['z200', '?in=p:harbor'], ['p390', '?in=p:harbor']]) {
      const p = await open13(size, q)
      const cs = await p.evaluate(cards13), epics = cs.filter(c => c.id.startsWith('i:') && c.words.title)
      const cut = epics.filter(c => c.words.summary?.text.includes('…')).map(c => `${c.id} "${c.words.summary.text}"`)
      // A copy of the same epic (i:<epic>@<horizon>) showing its summary whole where the place's own card shows none.
      const less = epics.filter(c => !c.id.includes('@') && !c.words.summary && epics.some(o => o.id.startsWith(`${c.id}@`) && o.words.summary)).map(c => c.id)
      check(`R13 F4 ${size} ${q}: every closed epic's summary is whole or absent, and none less than its copy beside it`, epics.length >= 2 && cut.length === 0 && less.length === 0, `${epics.length} cards; cut ${cut.join(' | ')}; less than a copy: ${less.join(', ')}`)
      await shot13(p, `F4-${size}-${q.replace(/[?=&:]/g, '_')}`)
      await p.context().close()
    }
    // F5: a glow keeps the page free. Headless Chromium draws in software GL, where a resting frame of 1440 This week costs
    // about 80 ms: drawn on every frame for the glow's three seconds it ran 117-183 ms a frame and a click waited 1.2 s.
    {
      const p = await open13('d1440', '?in=h:harbor:week&at=i:export-menu')
      await p.locator('#details [data-act=done]').click(); await p.waitForTimeout(300)
      const gaps = await p.evaluate(() => new Promise(res => { const ts = []; const f = t => { ts.push(t); if (t - ts[0] < 2000) requestAnimationFrame(f); else res(ts.slice(1).map((v, k) => v - ts[k]).sort((a, b) => a - b)) }; requestAnimationFrame(f) }))
      const glowing = await p.evaluate(() => window.__zb.lit().includes('i:export-menu'))
      const btn = await p.locator('#details [data-act=reopen]').boundingBox(), req = p.waitForRequest(q => q.method() === 'POST' && /\/api\//.test(q.url()))
      const t0 = Date.now(); await p.mouse.click(btn.x + btn.width / 2, btn.y + btn.height / 2); await req
      const wait = Date.now() - t0, mean = gaps.reduce((s, g) => s + g, 0) / gaps.length
      // The glow of Reopen's change ends too, drawn out: a frame after its end leaves nothing glowing (lit at any age).
      const after = await p.waitForFunction(() => !window.__zb.lit(1e9).length, null, { timeout: 6000 }).then(() => [], async () => p.evaluate(() => window.__zb.lit(1e9)))
      check('R13 F5 1440: while a change glows the page keeps its frame rate and a click goes out at once; the glow still ends', glowing && gaps.length >= 45 && wait < 60 && after.length === 0, `${gaps.length} frames in 2 s, ${mean.toFixed(1)} ms each; click to request ${wait} ms; lit after ${after.join(',')}`)
      await p.context().close()
    }
  }
  // ======== end round thirteen faces

  // ======== Round fourteen camera (council C1-C6): wherever a gesture or a change leaves the view, it shows a name you can
  // read, the place it names is the one you see, and it is the frame a fresh load of the address gives.
  {
    const rest14 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V14 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open14 = async (size, q = '', extra = {}) => {
      const [viewport, opt] = V14[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch, ...extra })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      p.touch14 = !!opt.touch
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest14(p)
      return p
    }
    const shot14 = (p, name) => p.screenshot({ path: `${SHOTS}/R14C-${name.replace(/\W+/g, '-')}.png` })
    const look14 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), z: window.__zb.zoom(), url: decodeURIComponent(location.search) }))
    /** The names (a card's, an open item's, a band's, or the pinned label of one the stage's edge cuts) drawn readable and whole on the stage, clear of the minimap, the map buttons and the dock. */
    const names14 = p => p.evaluate(() => {
      const s = document.getElementById('stage').getBoundingClientRect(), W = s.width, H = s.height
      const over = ['minimap', 'zoomctl', 'dock'].map(id => document.getElementById(id).getBoundingClientRect()).filter(r => r.width && r.height).map(r => [r.left - s.left, r.top - s.top, r.width, r.height])
      const hits = ([x, y, w, h], [a, b, c, d]) => x < a + c && a < x + w && y < b + d && b < y + h
      return window.__zbText().filter(t => /^(title|otitle|htitle|tsticky|hsticky)$/.test(t.role) && t.alpha > 0.5 && t.px >= t.floor - 0.01 && t.box[0] >= -0.5 && t.box[1] >= -0.5 && t.box[0] + t.box[2] <= W + 0.5 && t.box[1] + t.box[3] <= H + 0.5 && !over.some(o => hits(t.box, o))).map(t => t.text.replace(/\n/g, ' '))
    })
    /** A slow drag of (dx, dy) CSS px, held still before it is let go (no fling): a finger on a touch map, else the mouse. */
    const drag14 = async (p, x0, y0, dx, dy) => {
      if (p.touch14) {
        p.cdp14 ??= await p.context().newCDPSession(p)
        const t = (type, x, y) => p.cdp14.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
        await t('touchStart', x0, y0)
        for (let k = 1; k <= 10; k++) { await t('touchMove', x0 + (dx * k) / 10, y0 + (dy * k) / 10); await p.waitForTimeout(16) }
        await p.waitForTimeout(190); await t('touchEnd')
      } else {
        await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x0 + dx, y0 + dy, { steps: 10 }); await p.waitForTimeout(190); await p.mouse.up()
      }
    }
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // C1: from every kind of landing at every size, five slow drags up and left, then five down and right; and from the
    // queue's landing, drags until the stage's centre sits deep inside This month, 0.9 across and 0.89 down it (1920: the
    // view settled over a gap there, 73% of the stage, with not one name on it). Each time the view comes to rest a name
    // is whole on the clear stage.
    {
      const bad = []
      for (const size of ['d1440', 'd1920', 'z200', 'p390', 'p320']) {
        for (const q of ['', '?in=p:harbor', '?in=h:harbor:month', '?in=i:e-sync', '?in=i:sync-queue', '?in=p:atlas-payments']) {
          const p = await open14(size, q), [{ height: H }] = V14[size], box = await p.locator('#canvas').boundingBox(), seen = Math.min(box.height, H)
          const ways = [[-1, -1, 'up-left'], [1, 1, 'down-right']]
          for (const [sx, sy, way] of ways) {
            const dx = sx * box.width * 0.4, dy = sy * seen * 0.3, x0 = box.x + box.width / 2 - dx / 2, y0 = box.y + seen * 0.45 - dy / 2
            for (let k = 0; k < 5; k++) await drag14(p, x0, y0, dx, dy)
            await rest14(p); await p.waitForTimeout(300); await rest14(p)
            if (!(await names14(p)).length) { bad.push(`${size} ${q || 'portfolio'} ${way} ${JSON.stringify(await look14(p))}`); await shot14(p, `C1-${size}-${q}-${way}`) }
          }
          if (q === '?in=i:sync-queue') {
            await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest14(p)
            for (let n = 0; n < 14; n++) {
              const r = await p.evaluate(() => window.__zb.cardRect('h:harbor:month'))
              const mx = Math.max(-0.75 * box.width, Math.min(0.75 * box.width, box.width / 2 - 0.9 * r[2] - r[0])), my = Math.max(-0.75 * seen, Math.min(0.75 * seen, seen / 2 - 0.89 * r[3] - r[1]))
              if (Math.abs(mx) + Math.abs(my) < 2) break
              await drag14(p, box.x + (mx < 0 ? 0.88 : 0.12) * box.width, box.y + (my < 0 ? 0.88 : 0.12) * seen, mx, my)
            }
            await rest14(p); await p.waitForTimeout(300); await rest14(p)
            if (!(await names14(p)).length) bad.push(`${size} into This month's gap ${JSON.stringify(await look14(p))}`)
            await shot14(p, `C1-${size}-month-gap`)
          }
          await p.context().close()
        }
      }
      check('R14 C1: drags from the portfolio, a product, a column, an epic, an item and a program product, and into a gap inside This month, rest with a name whole on the stage at 1440, 1920, 200%, 390 and 320', !bad.length, bad.join(' | '))
    }

    // C2: a groomer moves the selected card out of the place the view is in: the view rests on the place's own frame, the
    // one a fresh load of the address it now shows gives (200%: This week's top at y -429, 200 of 374 px empty below).
    const seq14 = async () => (await api('/api/products/harbor')).changes.at(-1).seq
    const post14 = (ops, actor = 'groomer') => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor, runId: 'r14-camera', reason: 'Round fourteen camera check', ops }) })
    const undo14 = async () => fetch(`http://127.0.0.1:${API}/api/products/harbor/changes/${await seq14()}/undo`, { method: 'POST' })
    const note14 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).then(() => p.evaluate(() => document.querySelector('#undo-note .what').textContent)).catch(() => null)
    for (const size of ['z200', 'p390', 'p320', 'd1440', 'd1920']) {
      const p = await open14(size, '?in=h:harbor:week&at=i:export-menu')
      await post14([{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'later' } }])
      const said = await note14(p); await rest14(p); await p.waitForTimeout(300); await rest14(p)
      const a = await look14(p), at = await p.evaluate(() => window.__zb.cardRect('h:harbor:week'))
      const fresh = await open14(size, a.url), b = await look14(fresh), to = await fresh.evaluate(() => window.__zb.cardRect('h:harbor:week'))
      await fresh.context().close()
      check(`R14 C2 ${size}: the groomer moving the selected card out of This week leaves the view on This week's own frame, as a fresh load of ${a.url} gives`, !!said && a.sel === null && a.url === '?in=h:harbor:week' && a.here === b.here && Math.abs(a.z / b.z - 1) < 0.005 && Math.abs(at[0] - to[0]) <= 2 && Math.abs(at[1] - to[1]) <= 2, `"${said}"; ${JSON.stringify(a)} week ${at.map(Math.round)}; fresh ${JSON.stringify(b)} week ${to.map(Math.round)}`)
      await shot14(p, `C2-${size}-moved-out`)
      await undo14(); await note14(p); await p.context().close()
    }

    // C3: a long drag off Later's landing that leaves a product over a quarter of the map names a product the picture shows:
    // the only one over a quarter of it, else the one holding its centre; never the portfolio (390: Ledgerly over 41% of
    // the map, no other product on it, and the place "Portfolio · 3 products").
    for (const [size, dx, dy] of [['p390', -40, -30], ['d1440', -40, -20]]) {
      const p = await open14(size, '?in=h:harbor:later'), box = await p.locator('#canvas').boundingBox()
      const cx = box.x + box.width / 2, cy = box.y + Math.min(box.height, V14[size][0].height) * 0.4
      await p.mouse.move(cx, cy); await p.mouse.down()
      for (let k = 1; k <= 30; k++) { await p.mouse.move(cx + k * dx, cy + k * dy); await p.waitForTimeout(16) }
      await p.waitForTimeout(190); await p.mouse.up()
      await rest14(p); await p.waitForTimeout(300); await rest14(p)
      const v = await look14(p), cover = await p.evaluate(() => {
        const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight
        return window.__zb.children('').map(({ id }) => { const r = window.__zb.cardRect(id); return { id, k: (Math.max(0, Math.min(W, r[0] + r[2]) - Math.max(0, r[0])) * Math.max(0, Math.min(H, r[1] + r[3]) - Math.max(0, r[1]))) / (W * H), mid: W / 2 >= r[0] && W / 2 <= r[0] + r[2] && H / 2 >= r[1] && H / 2 <= r[1] + r[3] } }).filter(c => c.k > 0.02).sort((a, b) => b.k - a.k)
      })
      const product = v.here ? await p.evaluate(h => { let a = h; while (window.__zbParent(a)) a = window.__zbParent(a); return a }, v.here) : ''
      const it = cover.find(c => c.id === product)
      check(`R14 C3 ${size}: a long drag that leaves ${cover.map(c => `${c.id} ${Math.round(c.k * 100)}%`).join(', ')} of the map names a product the picture shows, not the portfolio`, cover.some(c => c.k >= 0.25) && !!it && (it.k >= 0.25 || (it.mid && it.k >= 0.15)), `${JSON.stringify(v)} in "${product}"`)
      await shot14(p, `C3-${size}-long-drag`)
      await p.context().close()
    }

    // C4: 1440 Atlas Payments, the wheel turned over the empty body under its short Q2 2027 column, 15 px above the row
    // below: it stops at the product's landing and says "Point at a card to go further in" (five notches went from z 3.94
    // to 13.07 on nothing, and said nothing).
    {
      const p = await open14('d1440', '?in=p:atlas-payments'), a = await look14(p), box = await p.locator('#canvas').boundingBox()
      const [q2, below] = await p.evaluate(() => ['h:atlas-payments:2027-Q2', 'h:atlas-payments:2028-Q4'].map(id => window.__zb.cardRect(id)))
      const at = [q2[0] + q2[2] / 2, below[1] - 15]
      const on = await p.evaluate(([x, y]) => window.__zbCards().filter(c => x >= c.box[0] && y >= c.box[1] && x <= c.box[0] + c.box[2] && y <= c.box[1] + c.box[3]).map(c => c.id), at)
      await p.mouse.move(box.x + at[0], box.y + at[1])
      await p.evaluate(() => { window.__said14 = ''; const n = document.getElementById('notice'); new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said14 = n.textContent }).observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
      for (let k = 0; k < 5; k++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(120) }
      await rest14(p)
      const b = await look14(p), said = await p.evaluate(() => window.__said14)
      check('R14 C4 1440: the wheel over Atlas Payments\' empty body stops at its landing and says to point at a card', on.every(id => id === 'p:atlas-payments') && b.here === 'p:atlas-payments' && b.z <= a.z * 1.01 && said.startsWith('Point at a card'), `under the pointer ${on.join(',')}; ${a.z.toFixed(2)} -> ${b.z.toFixed(2)} ${b.here}; "${said}"`)
      await shot14(p, 'C4-1440-body-wheel')
      await p.context().close()
    }

    // C5: 200% (720 x 450), a column's landing shows at least two of its cards whole under its head, their names at most
    // about 22 px (This week gave 130 of 374 px to its head and showed one card with a 37 px name).
    for (const col of ['h:harbor:week', 'h:harbor:later', 'h:atlas-payments:week']) {
      const p = await open14('z200', `?in=${col}`), v = await look14(p)
      const s = await p.evaluate(c => {
        const st = document.getElementById('stage'), W = st.clientWidth, H = st.clientHeight
        const kids = window.__zb.children(c).map(k => k.id), whole = kids.filter(id => { const r = window.__zb.cardRect(id); return r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= W + 0.5 && r[1] + r[3] <= H + 0.5 })
        return { whole: whole.length, names: window.__zbText().filter(t => t.role === 'title' && kids.includes(t.id) && t.alpha > 0.5).map(t => +t.px.toFixed(1)) }
      }, col)
      check(`R14 C5 200%: ${col}'s landing shows two or more of its cards whole, names at most 22.5 px`, v.here === col && s.whole >= 2 && s.names.length >= 2 && Math.max(...s.names) <= 22.5, `${JSON.stringify(v)}; ${s.whole} whole, names ${s.names.join(', ')}`)
      await shot14(p, `C5-200-${col}`)
      await p.context().close()
    }

    // C6: on a desktop, + from an epic's landing (pointer off the map, nothing selected) lands on its first item selected,
    // as a dive does: its ring, ?at= in the address (it landed unselected, ?in=). A second + there says "Nothing further
    // in here" and moves nothing (it zoomed on to the ceiling, reflowing the face, first).
    for (const size of ['d1440', 'd1920']) {
      const p = await open14(size, '?in=i:e-sync')
      await p.locator('#canvas').focus(); await p.mouse.move(4, 4)
      await p.evaluate(() => { window.__said14 = []; const n = document.getElementById('notice'); new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said14.push(n.textContent) }).observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
      await p.keyboard.press('+'); await p.waitForTimeout(150); await rest14(p)
      const a = await look14(p), ring = await p.evaluate(() => window.__zbRing()?.id ?? null)
      await p.evaluate(() => { window.__zs14 = []; const t0 = performance.now(); const f = () => { window.__zs14.push(window.__zb.zoom()); if (performance.now() - t0 < 1000) requestAnimationFrame(f) }; requestAnimationFrame(f) })
      await p.keyboard.press('+'); await p.waitForTimeout(1100); await rest14(p)
      const b = await look14(p), zs = await p.evaluate(() => window.__zs14), said = await p.evaluate(() => window.__said14)
      check(`R14 C6 ${size}: + from the epic's landing lands on its first item selected, ringed, ?at= in the address`, a.here === 'i:sync-queue' && a.sel === 'i:sync-queue' && ring === 'i:sync-queue' && a.url === '?at=i:sync-queue', `${JSON.stringify(a)} ring ${ring}`)
      check(`R14 C6 ${size}: + on the item says "Nothing further in here" and moves nothing`, said.at(-1)?.startsWith('Nothing further in here') && zs.every(z => Math.abs(z / a.z - 1) < 1e-6) && b.z === a.z, `${a.z.toFixed(2)} -> ${Math.max(...zs).toFixed(2)}; "${said.join(' | ')}"`)
      await p.context().close()
    }
  }
  // ======== end Round fourteen camera

  // ======== Round fifteen camera (council C1-C5): a request to go somewhere never goes backwards, and ends with the thing
  // asked for drawn on the map.
  {
    const rest15 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V15 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open15 = async (size, q = '') => {
      const [viewport, opt] = V15[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go15(p, q)
      return p
    }
    const go15 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest15(p) }
    const shot15 = (p, name) => p.screenshot({ path: `${SHOTS}/R15C-${name.replace(/\W+/g, '-')}.png` })
    const look15 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), z: window.__zb.zoom(), url: decodeURIComponent(location.search) }))
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // C1: from every kind of landing at 1440, 1920 and 200%, two wheel notches in with the pointer over each of a grid of
    // points on the map and its strips, margins and edges (an ancestor's strip, a product's body, a gap, the margin
    // beside an open face): the zoom never goes down, the place never goes up to a card holding it, and from an item's
    // landing a second notch, the pointer unmoved, stays on that item (1440 This week's product strip went 6.49 to
    // Harbor's 3.94; the queue's left margin 46.26 to its epic's 19.76 then This week's 6.49; 200% went on sideways to
    // the next item at the same zoom).
    for (const size of ['d1440', 'd1920', 'z200']) {
      const bad = [], p = await open15(size)
      for (const q of ['', '?in=p:harbor', '?in=h:harbor:week', '?in=i:e-sync', '?in=i:sync-queue', '?in=p:atlas-payments', '?in=h:atlas-payments:2027-Q3']) {
        await go15(p, q)
        const box = await p.locator('#canvas').boundingBox(), seen = Math.min(box.height, V15[size][0].height - box.y)
        const pts = [[0.5, 0.03], [0.5, 0.97], [0.03, 0.5], [0.97, 0.5], [0.02, 0.02]]
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) pts.push([(i + 0.5) / 4, (j + 0.5) / 3])
        let a = await look15(p)
        for (const [fx, fy] of pts) {
          await p.mouse.move(box.x + box.width * fx, box.y + seen * fy)
          const zs = [a]
          for (let k = 0; k < 2; k++) { await p.mouse.wheel(0, -240); await p.waitForTimeout(200); await rest15(p); zs.push(await look15(p)) }
          const why = await p.evaluate(zs => {
            const up = (from, to) => { if (from === to) return false; if (!to) return true; for (let k = window.__zbParent(from); k; k = window.__zbParent(k)) if (k === to) return true; return false }
            const item = id => id.startsWith('i:') && !window.__zb.children(id).length
            const out = []
            for (let k = 1; k < zs.length; k++) {
              if (zs[k].z < zs[k - 1].z * 0.995) out.push(`notch ${k} zoomed out`)
              if (up(zs[k - 1].here, zs[k].here)) out.push(`notch ${k} went up`)
            }
            if (item(zs[1].here) && zs[2].here !== zs[1].here) out.push('notch 2 left the item')
            return out
          }, zs)
          if (why.length) { bad.push(`${q || 'portfolio'} at ${fx},${fy}: ${why.join(', ')} (${zs.map(v => `${v.z.toFixed(2)} ${v.here}`).join(' -> ')})`); if (bad.length <= 2) await shot15(p, `C1-${size}-${q}-${fx}-${fy}`) }
          // Back to the landing only where the notches moved the view: a hold leaves it as it was.
          if (zs.some(v => Math.abs(v.z / a.z - 1) > 1e-6 || v.here !== a.here)) { await go15(p, q); a = await look15(p) }
        }
      }
      check(`R15 C1 ${size}: a wheel notch in never zooms out, never moves the place up to a card holding it, and stays on an item it lands on, from every landing with the pointer anywhere on the map`, !bad.length, bad.slice(0, 6).join(' | ') + (bad.length > 6 ? ` | and ${bad.length - 6} more` : ''))
      await p.context().close()
    }

    // C1: a notch held at a landing that holds cards says to point at one, at every size (200% said "Nothing further in
    // here" over Harbor's strip at This week's landing, where its cards go further in).
    for (const size of ['d1440', 'z200']) {
      const p = await open15(size, '?in=h:harbor:week'), box = await p.locator('#canvas').boundingBox()
      await p.evaluate(() => { window.__said15 = ''; const n = document.getElementById('notice'); new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said15 = n.textContent }).observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
      await p.mouse.move(box.x + box.width / 2, box.y + 8); await p.mouse.wheel(0, -240); await p.waitForTimeout(250); await rest15(p)
      const v = await look15(p), said = await p.evaluate(() => window.__said15)
      check(`R15 C1 ${size}: a notch over Harbor's strip at This week's landing holds and says to point at a card`, v.here === 'h:harbor:week' && said.startsWith('Point at a card'), `${JSON.stringify(v)} "${said}"`)
      await p.context().close()
    }

    const seq15 = async () => (await api('/api/products/harbor')).changes.at(-1).seq
    const post15 = ops => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r15-camera', reason: 'Round fifteen camera check', ops }) })
    const undo15 = async () => fetch(`http://127.0.0.1:${API}/api/products/harbor/changes/${await seq15()}/undo`, { method: 'POST' })
    const note15 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).then(() => p.evaluate(() => document.querySelector('#undo-note .what').textContent)).catch(() => null)
    /** Card id as drawn: its name's words on the stage (readable, inside the stage), its box, and the ring's card. */
    const drawn15 = (p, id) => p.evaluate(id => {
      const s = document.getElementById('stage').getBoundingClientRect(), r = window.__zb.cardRect(id)
      const words = window.__zbText().filter(t => t.id === id && /^(title|otitle)$/.test(t.role) && t.alpha > 0.5 && t.px >= t.floor - 0.01 && t.box[1] >= -0.5 && t.box[1] + t.box[3] <= s.height + 0.5 && t.box[0] >= -0.5 && t.box[0] + t.box[2] <= s.width + 0.5).map(t => t.text.replace(/\n/g, ' '))
      return { drawn: window.__zb.drawn(id), words, box: r && r.map(Math.round), ring: window.__zbRing()?.id ?? null }
    }, id)

    // C2: seen from Ledgerly, a groomer renames Harbor's queue, an item inside the Sync epic: Show selects it and lands where
    // it is drawn, its name on the stage and the ring on it (it framed This week, the epic folded: none of the queue's
    // words drawn and the ring on "Sync you can trust").
    {
      const pages = []
      for (const size of ['d1440', 'd1920', 'z200', 'p390', 'p320']) pages.push([size, await open15(size, '?in=p:ledgerly')])
      const old = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-queue').title
      await post15([{ op: 'item.update', id: 'sync-queue', before: { title: old }, after: { title: 'Save the unsent edit queue before closing a note' } }])
      // Every page's Show at once: the notice is up six seconds.
      const saids = await Promise.all(pages.map(async ([, p]) => { const said = await note15(p); await p.locator('#undo-note [data-act="live-show"]').click(); return said }))
      for (const [k, [size, p]] of pages.entries()) {
        const said = saids[k]
        await p.waitForTimeout(200); await rest15(p)
        const v = await look15(p), d = await drawn15(p, 'i:sync-queue')
        check(`R15 C2 ${size}: Show on a groomer's rename of the queue, seen from Ledgerly, selects it and lands where its name is drawn, ringed`, !!said && v.sel === 'i:sync-queue' && d.drawn && d.words.join(' ').startsWith('Save the unsent') && d.ring === 'i:sync-queue', `"${said}" ${JSON.stringify(v)} ${JSON.stringify(d)}`)
        await shot15(p, `C2-${size}-show-nested`)
      }
      await undo15()
      for (const [, p] of pages) await p.context().close()
    }

    // C3: the groomer drops, or marks done, the card selected in This week: the view rests on This week's own frame, as a
    // fresh load of the address it now shows gives (1440 stayed at z 6.49, cards 310 x 142, where a fresh load gives 10.94).
    for (const [what, after] of [['drops', 'dropped'], ['marks done', 'done']]) {
      for (const size of ['d1440', 'd1920', 'z200', 'p390', 'p320']) {
        const p = await open15(size, '?in=h:harbor:week&at=i:dark-flash')
        await post15([{ op: 'item.update', id: 'dark-flash', before: { status: 'open' }, after: { status: after } }])
        await p.waitForFunction(() => window.__zb.selected() !== 'i:dark-flash', null, { timeout: 5000 }).catch(() => {})
        await p.waitForTimeout(300); await rest15(p); await p.waitForTimeout(300); await rest15(p)
        const a = await look15(p), at = await p.evaluate(() => window.__zb.cardRect('h:harbor:week'))
        const fresh = await open15(size, a.url), b = await look15(fresh), to = await fresh.evaluate(() => window.__zb.cardRect('h:harbor:week'))
        await fresh.context().close()
        check(`R15 C3 ${size}: the groomer ${what} the card selected in This week: the view rests on This week's own frame, as a fresh load of ${a.url} gives`, a.sel === null && a.url === '?in=h:harbor:week' && a.here === b.here && Math.abs(a.z / b.z - 1) < 0.005 && Math.abs(at[0] - to[0]) <= 2 && Math.abs(at[1] - to[1]) <= 2, `${JSON.stringify(a)} week ${at.map(Math.round)}; fresh ${JSON.stringify(b)} week ${to.map(Math.round)}`)
        await shot15(p, `C3-${size}-${after}`)
        await undo15(); await p.context().close()
      }
    }

    // C4: wherever a drag or a fling comes to rest, cards fill the map: card faces and open cards' bands cover 15% of the
    // stage or more on a desktop; on a phone cards (open ones whole, products not) cover half of it (1440 Q3 2027 dragged about rested with 5% covered: one row of cut
    // cards over a blank stage, the whole-name rule met by a 13 px label in a corner). Seeded drags, as a council seat made them.
    {
      // Cover is read every 2 px: a 32 x 20 sample read three products covering 52% of a 390 phone as 48% to 54%, by where its points fell.
      const cover15 = (p, phone) => p.evaluate(phone => {
        const c = document.getElementById('canvas').getBoundingClientRect(), W = c.width, H = Math.min(c.height, innerHeight - c.top)
        const boxes = [...window.__zbCards().map(k => k.box), ...window.__zbBands().map(k => (phone ? (k.id.startsWith('p:') ? [0, 0, 0, 0] : window.__zb.cardRect(k.id)) : k.box))]
        let hit = 0
        const nx = Math.ceil(W / 2), ny = Math.ceil(H / 2); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = ((i + 0.5) * W) / nx, y = ((j + 0.5) * H) / ny; if (boxes.some(r => x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3])) hit++ }
        return hit / (nx * ny)
      }, phone)
      let seed = 7
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      for (const size of ['d1440', 'd1920', 'p390', 'p320']) {
        const bad = [], p = await open15(size), touch = size.startsWith('p'), least = touch ? 0.5 : 0.15
        const cdp = touch ? await p.context().newCDPSession(p) : null
        const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
        for (const q of ['?in=h:atlas-payments:2027-Q3', '?in=p:atlas-payments', '?in=h:harbor:later']) {
          await go15(p, q)
          const box = await p.locator('#canvas').boundingBox(), seen = Math.min(box.height, V15[size][0].height - box.y), cx = box.x + box.width / 2, cy = box.y + seen / 2
          for (let k = 0; k < 8; k++) {
            const dx = Math.round((rnd() - 0.5) * box.width * 1.6), dy = Math.round((rnd() - 0.5) * seen * 1.6)
            if (touch) { await t('touchStart', cx, cy); for (let s = 1; s <= 8; s++) { await t('touchMove', cx + (dx * s) / 8, cy + (dy * s) / 8); await p.waitForTimeout(16) } await t('touchEnd') }
            else { await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 5 }); await p.mouse.move(cx + dx, cy + dy, { steps: 5 }); await p.mouse.up() }
            await p.waitForTimeout(300); await rest15(p); await p.waitForTimeout(600); await rest15(p)
            const k15 = await cover15(p, touch)
            // A rest on a place's own landing (a phone's carousel page: the short Done column whole) covers what that landing
            // covers loaded fresh, never less: the floor is the lower of the two.
            // So does a phone's rest scrolled to within a map of its page's foot (round twenty: a product scrolls down to its foot,
            // where Done may stand alone in its row): what the product holds there is what it covers (round twenty-one: a flick
            // on from Atlas Identity's foot led a later 94 px scroll to rest 134 px above it, 47% covered, as the base does there).
            const at = await look15(p), foot = touch && await p.evaluate(() => { const v = window.__zb.view(), pg = window.__zb.page(); return !!pg && pg.hi > pg.lo && v.y <= pg.hi + 1 / v.z && (pg.hi - v.y) * v.z < pg.h })
            const floor = k15 >= least || foot ? Math.min(least, k15) : await (async () => { const f = await open15(size, at.url), l = await look15(f), c = Math.abs(l.z / at.z - 1) < 0.01 && l.here === at.here ? await cover15(f, touch) : least; await f.context().close(); return Math.min(least, c - 0.01) })()
            if (k15 < floor) { bad.push(`${q} drag ${k} (${dx},${dy}): ${Math.round(k15 * 100)}% covered, ${JSON.stringify(at)}`); if (bad.length <= 2) await shot15(p, `C4-${size}-${q}-${k}`) }
          }
        }
        check(`R15 C4 ${size}: every drag or fling rests with cards over ${least * 100}% of the stage or more, or as much as the landing it rests on`, !bad.length, bad.slice(0, 5).join(' | '))
        await p.context().close()
      }
    }

    // C4: a long drag off Later's landing at 1440 that leaves Ledgerly and Harbor about as much of the stage names the one
    // whose cards the stage shows (Ledgerly 34% with its cards, Harbor 33% with its empty body, and the place Harbor).
    {
      const p = await open15('d1440', '?in=h:harbor:later'), s = await p.locator('#canvas').boundingBox(), cx = s.x + s.width / 2, cy = s.y + 350
      await p.mouse.move(cx, cy); await p.mouse.down(); for (let i = 1; i <= 30; i++) { await p.mouse.move(cx + i * -25, cy); await p.waitForTimeout(16) } await p.waitForTimeout(190); await p.mouse.up()
      await p.waitForTimeout(300); await rest15(p); await p.waitForTimeout(600); await rest15(p)
      const r = await p.evaluate(() => {
        const c = document.getElementById('canvas').getBoundingClientRect(), W = c.width, H = c.height
        const seen = id => { const r = window.__zb.cardRect(id); return (Math.max(0, Math.min(W, r[0] + r[2]) - Math.max(0, r[0])) * Math.max(0, Math.min(H, r[1] + r[3]) - Math.max(0, r[1]))) / (W * H) }
        const products = window.__zb.children('').map(({ id }) => ({ id, k: seen(id), cards: window.__zb.children(id).reduce((t, c) => t + seen(c.id), 0) })).filter(x => x.k > 0.02)
        let a = window.__zb.here().at(-1) ?? ''; while (window.__zbParent(a)) a = window.__zbParent(a)
        return { products, product: a }
      })
      const most = r.products.reduce((b, x) => (!b || x.cards > b.cards ? x : b), null)
      check('R15 C4 1440: a long drag off Later names the product whose cards the stage shows the most of', !!most && r.product === most.id, JSON.stringify(r))
      await shot15(p, 'C4-1440-long-drag')
      await p.context().close()
    }

    // C5: on Atlas Payments' Q3 2027, a tap on a link's "+N link" stub selects the card the link leaves, an item inside a
    // folded epic: the view rests where that card is drawn whole, its name on the stage, ringed (320: a 50 x 29 px box at
    // the sheet's edge, the epic ringed).
    for (const size of ['p320', 'p390', 'z200']) {
      const p = await open15(size, '?in=h:atlas-payments:2027-Q3'), box = await p.locator('#canvas').boundingBox()
      const s = (await p.evaluate(() => window.__zbChips().filter(c => c.stub).map(c => ({ src: c.src, box: [c.x, c.y, c.w, c.h] }))))[0]
      if (s) {
        const x = box.x + s.box[0] + s.box[2] / 2, y = box.y + s.box[1] + s.box[3] / 2
        if (size.startsWith('p')) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y)
        await p.waitForTimeout(500); await rest15(p); await p.waitForTimeout(300); await rest15(p)
      }
      const v = await look15(p), d = v.sel ? await drawn15(p, v.sel) : null
      const whole = d?.box && await p.evaluate(r => { const c = document.getElementById('canvas').getBoundingClientRect(); return r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= c.width + 0.5 && r[1] + r[3] <= c.height + 0.5 }, d.box)
      check(`R15 C5 ${size}: a tap on Q3 2027's link stub selects the card the link leaves and rests where it is drawn whole and named, ringed`, !!s && !!d && d.drawn && whole && d.words.length > 0 && d.ring === v.sel, `stub ${JSON.stringify(s?.box)} ${JSON.stringify(v)} ${JSON.stringify(d)}`)
      await shot15(p, `C5-${size}-stub-tap`)
      await p.context().close()
    }
  }
  // ======== end Round fifteen camera

  // ======== Round fourteen links (council L1-L3): a card reached by a link's chip names its links as a fresh load of its
  // address does, never a line from the map's edge with no chip; chips keep 8 px off the painted ring (else "+2 links"),
  // line up with their card 8 px inside its container, their ticks a few px into flat edges; a stub sits off the ring as
  // far as its card's words allow; a lit relation is one sentence, every other relation a sentence too, one row lit at a
  // time, and no field is left cut under the sheet's tabs.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest14 = async p => { for (let k = 0; k < 2; k++) { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(300) } await p.waitForFunction(() => window.__zb.settled()) }
    const sizes14 = { 1440: [{ width: 1440, height: 900 }, {}], 1920: [{ width: 1920, height: 1080 }, {}], '200%': [{ width: 720, height: 450 }, { dpr: 2 }], 390: [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], 320: [{ width: 320, height: 568 }, { touch: true, dpr: 2 }] }
    const open14 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes14[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      p.touch = touch
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest14(p)
      return p
    }
    const shot14 = (p, name) => p.screenshot({ path: `${SHOTS}/R14-L-${name.replace(/[^\w-]+/g, '-')}.png` })
    const tap14 = async (p, c) => { const b = await p.locator('#canvas').boundingBox(), x = b.x + c.x + c.w / 2, y = b.y + c.y + c.h / 2; if (p.touch) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await rest14(p) }
    /** Each drawn line's ends that are at no card of its and no chip (a line from the map's edge naming nothing). */
    const loose14 = () => {
      const near = (x, y, r, by) => !!r && x >= r[0] - by && x <= r[0] + r[2] + by && y >= r[1] - by && y <= r[1] + r[3] + by
      const chips = window.__zbChips()
      return window.__zbEdges().flatMap(e => e.drawn.flatMap(sp => [[sp[0], sp[1]], [sp[sp.length - 2], sp[sp.length - 1]]].filter(([x, y]) => !near(x, y, window.__zb.cardRect(e.s), 3) && !near(x, y, window.__zb.cardRect(e.t), 3) && !chips.some(c => near(x, y, [c.x, c.y, c.w, c.h], 3))).map(([x, y]) => `${e.s}->${e.t} ends at ${Math.round(x)},${Math.round(y)}`)))
    }
    const named14 = p => p.evaluate(() => window.__zbChips().map(c => `${c.stub ? 'stub' : 'chip'} ${c.text.replace(/\n/g, ' ')} -> ${c.id}`).sort().join(' | '))

    // L1: every chip (and every stub's second tap) from the queue's landings and Merge edits' own, at five sizes: where it
    // lands names its links as a fresh load of the address it lands on, and no line ends on nothing (1440: from the queue,
    // "blocks: Merge edits…" landed on a cyan line from the map's left edge with no chip, and it stayed).
    const arrivals14 = [], unlike14 = [], loose = []
    for (const size of Object.keys(sizes14)) {
      for (const q of ['?in=i:sync-queue', '?in=i:e-sync&at=i:sync-queue', '?at=i:sync-merge']) {
        const first = await open14(size, q)
        const list = await first.evaluate(() => window.__zbChips().map(c => ({ text: c.text, stub: c.stub })))
        await first.context().close()
        for (const { text, stub } of list) {
          const p = await open14(size, q)
          const find = () => p.evaluate(t => window.__zbChips().find(c => c.text === t) ?? window.__zbChips().find(c => c.stub) ?? null, text)
          const c = await find()
          if (c) await tap14(p, c)
          if (c && stub) { const again = await p.evaluate(() => window.__zbChips().find(k => k.stub) ?? null); if (again) await tap14(p, again) }
          await p.waitForTimeout(400)
          const at = await p.evaluate(() => location.search), sheet = await p.evaluate(() => !!document.querySelector('#dock.open')), got = await named14(p), ends = await p.evaluate(loose14)
          await shot14(p, `L1-${size}-${q}-${text.slice(0, 16)}`)
          await p.context().close()
          const fresh = await open14(size, decodeURIComponent(at))
          // With the phone's sheet as the arrival left it: a map 187 px tall names a link where a whole one would not.
          if (sheet) { await fresh.evaluate(async () => (await import('/src/ui/layout.ts')).openSheet('details')); await rest14(fresh) }
          const want = await named14(fresh)
          await fresh.context().close()
          arrivals14.push(`${size} ${q} "${text}" -> ${at}`)
          if (got !== want) unlike14.push(`${size} ${q} "${text}" -> ${at}: [${got}] fresh [${want}]`)
          for (const l of ends) loose.push(`${size} ${q} "${text}" -> ${at}: ${l}`)
        }
      }
    }
    check(`R14 L1 ${arrivals14.length} arrivals by a link's chip or stub at five sizes: each names its links as a fresh load of its address does (the sheet open as it was)`, arrivals14.length >= 20 && unlike14.length === 0, unlike14.slice(0, 3).join(' || '))
    check(`R14 L1 the same ${arrivals14.length} arrivals: every line drawn ends at a card or a chip`, arrivals14.length >= 20 && loose.length === 0, loose.slice(0, 4).join(' | '))

    // L2: chip geometry on the queue's landings, the Sync epic's and Merge edits' own, at five sizes.
    const geo14 = () => {
      const ring = window.__zbRing(), sel = window.__zb.selected(), text = window.__zbText()
      const r = ring && window.__zb.cardRect(ring.id), out = ring && (ring.id === sel ? 9 : 4)
      const gap = (a, b) => Math.max(b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2]), b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3]))
      const rd = v => Math.round(v * 10) / 10
      return window.__zbChips().map(c => {
        const l = c.stub && text.find(w => w.role === 'chip' && w.text === c.text && w.box[0] >= c.x - 1 && w.box[0] + w.box[2] <= c.x + c.w + 1 && w.box[1] >= c.y - 1 && w.box[1] + w.box[3] <= c.y + c.h + 1)
        const pill = l ? [l.box[0] - 6, l.box[1] - 2, l.box[2] + 12, l.box[3] + 4] : [c.x, c.y, c.w, c.h]
        const card = window.__zb.cardRect(c.near), cr = window.__zbCorner(c.near), par = window.__zbParent(c.near), box = par && window.__zb.cardRect(par)
        const inside = !!box && pill[0] >= box[0] && pill[1] >= box[1] && pill[0] + pill[2] <= box[0] + box[2] && pill[1] + pill[3] <= box[1] + box[3]
        // The words of its own card it sits beside on a stub: the lowest bottom of those over its columns, its foot's aside.
        const above = text.filter(w => w.id === c.near && w.role !== 'chip' && w.role !== 'foot' && w.box[0] < pill[0] + pill[2] && w.box[0] + w.box[2] > pill[0] && w.box[1] < pill[1]).map(w => w.box[1] + w.box[3])
        return {
          text: c.text.replace(/\n/g, ' '), stub: c.stub, near: c.near, docked: !!c.tick,
          ring: r && !c.stub ? rd(gap(pill, [r[0] - out, r[1] - out, r[2] + 2 * out, r[3] + 2 * out])) : null,
          // In line with its card along the side it docks on: within the card's span, or across all of it when wider.
          lined: !c.tick ? null : c.tick[0] === c.tick[2] ? (pill[2] <= card[2] + 0.5 ? pill[0] >= card[0] - 0.5 && pill[0] + pill[2] <= card[0] + card[2] + 0.5 : pill[0] <= card[0] + 0.5 && pill[0] + pill[2] >= card[0] + card[2] - 0.5) : (pill[3] <= card[3] + 0.5 ? pill[1] >= card[1] - 0.5 && pill[1] + pill[3] <= card[1] + card[3] + 0.5 : pill[1] <= card[1] + 0.5 && pill[1] + pill[3] >= card[1] + card[3] - 0.5),
          border: c.tick && inside ? rd(Math.min(pill[0] - box[0], pill[1] - box[1], box[0] + box[2] - pill[0] - pill[2], box[1] + box[3] - pill[1] - pill[3])) : null,
          // Where the tick meets the card, from the end of its flat edge's span; the span's length.
          tick: !c.tick ? null : c.tick[0] === c.tick[2] ? { in: rd(Math.min(c.tick[0] - (card[0] + cr), card[0] + card[2] - cr - c.tick[0])), span: rd(card[2] - 2 * cr) } : { in: rd(Math.min(c.tick[1] - (card[1] + cr), card[1] + card[3] - cr - c.tick[1])), span: rd(card[3] - 2 * cr) },
          stubIn: c.stub && ring && ring.id === c.near ? { inset: rd(card[1] + card[3] - pill[1] - pill[3]), most: rd(Math.min(8, card[1] + card[3] - Math.max(-Infinity, ...above.map(b => b + 2)) - pill[3])) } : null,
        }
      })
    }
    const all14 = []
    for (const size of Object.keys(sizes14)) {
      for (const q of ['?in=i:sync-queue&at=i:sync-queue', '?in=i:e-sync&at=i:sync-queue', '?at=i:sync-merge', '?in=i:e-sync']) {
        const p = await open14(size, q)
        for (const g of await p.evaluate(geo14)) all14.push({ at: `${size} ${q}`, ...g })
        await shot14(p, `L2-${size}-${q}`)
        await p.context().close()
      }
    }
    const ringed14 = all14.filter(g => g.ring != null), offRing14 = ringed14.filter(g => g.ring < 8 - 0.5)
    check(`R14 L2 ${ringed14.length} chips beside a selected card at five sizes: each 8 px or more off its ring as painted`, ringed14.length >= 10 && offRing14.length === 0, offRing14.slice(0, 4).map(g => `${g.at} "${g.text}" ${g.ring} px`).join(' | '))
    const q200 = all14.filter(g => g.at === '200% ?in=i:sync-queue&at=i:sync-queue')
    check('R14 L2 200% the queue\'s own landing: both its links named in chips, not a stub', q200.length === 2 && q200.every(g => !g.stub), q200.map(g => g.text).join(' | '))
    const docked14 = all14.filter(g => g.docked), hung14 = docked14.filter(g => !g.lined)
    check(`R14 L2 ${docked14.length} docked chips: each in line with its card (within its span, or across all of it), none hanging past it`, docked14.length >= 10 && hung14.length === 0, hung14.slice(0, 4).map(g => `${g.at} "${g.text}"`).join(' | '))
    const framed14 = docked14.filter(g => g.border != null), close14 = framed14.filter(g => g.border < 8 - 0.5)
    check(`R14 L2 ${framed14.length} docked chips inside an open container: each 8 px or more inside its border`, framed14.length >= 4 && close14.length === 0, close14.slice(0, 4).map(g => `${g.at} "${g.text}" ${g.border} px`).join(' | '))
    const ticks14 = docked14.filter(g => g.tick.span >= 40), perched14 = ticks14.filter(g => g.tick.in < 6 - 0.5)
    check(`R14 L2 ${ticks14.length} ticks on a flat edge 40 px or longer: each 6 px or more past the corner's curve`, ticks14.length >= 10 && perched14.length === 0, perched14.slice(0, 4).map(g => `${g.at} "${g.text}" ${g.tick.in} px in`).join(' | '))
    const stubs14 = all14.filter(g => g.stubIn), low14 = stubs14.filter(g => g.stubIn.inset < g.stubIn.most - 0.5)
    check(`R14 L2 ${stubs14.length} stubs in a selected card: each off its ring by 8 px, or as far as the card's words above it allow (390 Sync epic: a three-line name leaves 4 px; since round eighteen F3 a one-link card docks a named chip outside where it can)`, stubs14.length >= 1 && low14.length === 0, low14.map(g => `${g.at} "${g.text}" ${g.stubIn.inset} of ${g.stubIn.most} px`).join(' | '))

    // L3: a lit relation is one sentence, its subject the size and colour of the far card's name's line, run on with no
    // blank band; every other relation reads the same way without the box; one row is lit at a time; no field is cut
    // under the sheet's tabs.
    const sentence14 = p => p.evaluate(() => {
      const rows = [...document.querySelectorAll('#details ul.links li')]
      const lit = rows.find(li => li.classList.contains('found')), says = lit?.querySelector('.says'), btn = lit?.querySelector('button.link')
      if (!says || !btn) return { rows: rows.length, lit: !!lit }
      const rg = document.createRange(); rg.selectNodeContents(says); const sr = [...rg.getClientRects()]
      rg.selectNodeContents(btn); const br = [...rg.getClientRects()]
      const panel = lit.closest('.panel').getBoundingClientRect()
      // (Round fifteen N4: the card's heading is pinned at the panel's top over a lit link: what shows starts under it.)
      const head = document.querySelector('#details.pin-title h2.title'), top = head ? head.getBoundingClientRect().bottom : panel.top
      // A field is cut where a strip of it shows with its first line (its label) out of sight; its margin under the heading is not.
      const cut = [...document.querySelector('#details').children].filter(e => e !== head).map(e => [e.getBoundingClientRect(), (e.firstElementChild ?? e).getBoundingClientRect()]).filter(([c, f]) => c.top < top - 0.5 && c.bottom > top + 0.5 && f.top < top - 0.5).map(([c]) => `${Math.round(c.top - top)}..${Math.round(c.bottom - top)}`)
      return {
        rows: rows.length, lit: true, text: lit.innerText.replace(/\s+/g, ' ').trim(),
        band: Math.round(br[0].top - sr[sr.length - 1].bottom), lead: Math.round(parseFloat(getComputedStyle(lit).lineHeight) - sr[sr.length - 1].height), size: [getComputedStyle(says).fontSize, getComputedStyle(btn).fontSize], color: getComputedStyle(says).color === getComputedStyle(document.querySelector('#details .summary')).color,
        bare: rows.filter(li => li !== lit && !li.querySelector('.says')).map(li => li.innerText.trim()), boxed: rows.filter(li => li !== lit && getComputedStyle(li).boxShadow !== 'none').length, cut,
      }
    })
    // (390 and 200% Sync epic with the queue selected: since round eighteen F3 the queue's one link is a named chip docked
    // in the gutter, which goes to Merge edits like any chip; R18 F3 covers it. 320 keeps the stub.)
    for (const [size, q, src, sentence] of [['320', '?in=i:e-sync&at=i:sync-queue', 'i:sync-queue', 'Persist the unsent edit queue to disk blocks Merge edits from two devices'], ['390', '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'Design fraud rules blocks Automate refund flow'], ['320', '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'Design fraud rules blocks Automate refund flow'], ['200%', '?in=h:atlas-payments:2027-Q3', 'i:it-paym-3-5', 'Design fraud rules blocks Automate refund flow']]) {
      const p = await open14(size, q)
      const s = await p.evaluate(src => window.__zbChips().find(c => c.stub && c.src === src) ?? null, src)
      if (s) await tap14(p, s)
      const v = await sentence14(p)
      await shot14(p, `L3-${size}-${q}`)
      check(`R14 L3 ${size} ${q}: the stub lights "${sentence}" as one run-on sentence (subject in the body's size and colour, the name on its line or the next, no blank band), the other relations sentences without the box, no field cut under the tabs`, !!s && v.lit && v.text === sentence && v.band <= v.lead + 1 && v.size[0] === v.size[1] && v.color && v.bare.length === 0 && v.boxed === 0 && v.cut.length === 0, JSON.stringify(v))
      await p.context().close()
    }
    {
      // Two relations of one card lit in turn (two stubs of one card on a wide map): one row lit, one #link-says.
      const p = await open14('1440', '?at=i:sync-queue')
      const v = await p.evaluate(async () => {
        const m = await import('/src/ui/details.ts'), root = document.querySelector('#details')
        const a = m.focusLink(root, 'i:sync-queue', 'i:sync-retry'), b = m.focusLink(root, 'i:sync-queue', 'i:sync-merge')
        const lit = [...root.querySelectorAll('ul.links li.found')]
        return { a, b, lit: lit.map(li => li.innerText.replace(/\s+/g, ' ').trim()), ids: root.querySelectorAll('#link-says').length, buttons: root.querySelectorAll('ul.links button.found').length, described: [...root.querySelectorAll('[aria-describedby="link-says"]')].map(e => e.textContent) }
      })
      check('R14 L3 1440 the queue\'s two relations lit in turn: one row lit, the last, and one element with the id link-says', v.a && v.b && v.lit.length === 1 && v.lit[0].endsWith('Merge edits from two devices') && v.ids === 1 && v.buttons === 1 && v.described.length === 1, JSON.stringify(v))
      await p.context().close()
    }
  }
  // ======== end round fourteen links

  // ======== Round fourteen faces (council F1-F3): a long name never shrinks its siblings or the product's shared size,
  // the program's names read, and a card the map's edge cuts keeps what it says.
  {
    const sizes14 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open14 = async (size, q = '') => {
      const [viewport, { touch = false, dpr = 1 }] = sizes14[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const shot14 = (p, name) => p.screenshot({ path: `${SHOTS}/R14-${name}.png` })
    const post14 = ops => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r14-faces', reason: 'Round fourteen faces check', ops }) })

    // F1: renamed to 70 and 110 letters, or to one long hyphenated word, a card keeps the name size its siblings share and
    // the product's (1440 This week drew it at 10.7 px beside 21.4; 390 Harbor drew every name at 11.9 for it, under its
    // 12 px feet), in three lines (four on a narrow product's landing) cut with "…", its foot kept.
    {
      const it = (await api('/api/products/harbor')).items.find(x => x.id === 'export-menu'), T0 = it.title
      const views = [['harbor', '?in=p:harbor'], ['column', `?in=h:harbor:${it.horizon}`]]
      /** In the page: the export card's name and foot, and every other whole item card's name and foot sizes. */
      const read = () => {
        const H = document.getElementById('stage').clientHeight, W = document.getElementById('stage').clientWidth, words = window.__zbText().filter(t => t.alpha > 0.5)
        const whole = window.__zbCards().filter(c => c.id.startsWith('i:') && !c.peek && c.box[0] >= 0 && c.box[1] >= 0 && c.box[0] + c.box[2] <= W && c.box[1] + c.box[3] <= H)
        const of = (id, role) => words.find(t => t.id === id && t.role === role)
        const others = whole.filter(c => c.id !== 'i:export-menu').map(c => ({ name: of(c.id, 'title')?.px, foot: of(c.id, 'foot')?.px })).filter(c => c.name)
        const e = of('i:export-menu', 'title')
        return { others, e: e && { px: e.px, whole: whole.some(c => c.id === 'i:export-menu'), lines: e.text.split('\n').length, text: e.text.replace(/\n/g, '/'), foot: of('i:export-menu', 'foot')?.px } }
      }
      const base = {}
      for (const size of Object.keys(sizes14)) for (const [v, q] of views) { const p = await open14(size, q); base[`${size} ${v}`] = await p.evaluate(read); await p.context().close() }
      const names = { 70: 'Move Export and Share into the note menu for every note type and the reader', 110: 'Move Export and Share into the note menu so that people on older tablets can reach it with one thumb, Żółć 日本語', hyphen: 'Internationalization-and-localization-pipeline rework' }
      for (const [tag, title] of Object.entries(names)) {
        await post14([{ op: 'item.update', id: 'export-menu', before: { title: T0 }, after: { title } }])
        const bad = [], drawn = []
        for (const size of Object.keys(sizes14)) for (const [v, q] of views) {
          const p = await open14(size, q), r = await p.evaluate(read), b = base[`${size} ${v}`], at = `${size} ${v}`
          const least = xs => Math.min(...xs.filter(x => x != null))
          const was = least(b.others.map(c => c.name)), now = least(r.others.map(c => c.name)), feet = least(r.others.map(c => c.foot))
          // Never down. A column's open faces share the scale of every card that opens there (round twenty P6), so a card
          // its longer name makes taller can lift the share its shorter card held down (390 column: 22.1 → 23.5).
          if (now < was - 0.05) bad.push(`${at}: siblings ${was.toFixed(1)} → ${now.toFixed(1)}`)
          // Cut by the map's edge it is named at its siblings' size too; whole, in its lines over its foot.
          // A name whole over its foot at nine tenths of theirs takes that size rather than leave a line blank under "…" (round
          // twenty-one P3), on its card whole or cut by the map's foot (that card's lines are its whole card's, round twenty-one
          // P2, the last the map shows ending "…"); never smaller, and at their size wherever its own room cuts it.
          const shrunk = !!r.e && (!r.e.whole || !r.e.text.includes('…')) && r.e.px >= now * 0.9 - 0.05
          if (r.e && r.e.px < now - 0.05 && !shrunk) bad.push(`${at}: the long name ${r.e.px.toFixed(1)} beside ${now.toFixed(1)}`)
          if (r.e?.whole) {
            drawn.push(at)
            const most = size.startsWith('p') && v === 'harbor' ? 4 : 3
            if (r.e.lines > most) bad.push(`${at}: ${r.e.lines} lines "${r.e.text}"`)
            // Its foot keeps pace with its name: under a name shrunk to nine tenths, as much under its siblings' feet.
            if (r.e.foot == null || (feet < Infinity && r.e.foot < feet * (shrunk ? r.e.px / now : 1) - (shrunk ? 0.1 : 0.05))) bad.push(`${at}: its foot ${r.e.foot?.toFixed(1) ?? 'gone'} beside ${feet.toFixed(1)}`)
          }
          await shot14(p, `F1-${tag}-${size}-${v}`)
          await p.context().close()
        }
        await post14([{ op: 'item.update', id: 'export-menu', before: { title }, after: { title: T0 } }])
        check(`R14 F1 a ${tag} name: never under its siblings, never pulls their size down, at most 3 lines (4 on a narrow product), its foot kept`, drawn.length >= 4 && bad.length === 0, `${drawn.length} views draw it; ${bad.slice(0, 5).join(' | ')}`)
      }
    }

    // F2: a desktop roadmap's row cards grow into the room its card leaves under its rows, so 1920 Atlas Payments names its
    // cards at 13 px or more (12 over 12, ~110 px empty under its rows) and 1440 no smaller than before (11 over 10.1).
    {
      const { execFileSync } = await import('node:child_process')
      if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
      const sizesOf = () => {
        const S = document.getElementById('stage').getBoundingClientRect(), words = window.__zbText().filter(t => t.alpha > 0.5)
        const ids = new Set(window.__zbCards().filter(c => c.id.startsWith('i:') && c.box[0] >= 0 && c.box[1] >= 0 && c.box[0] + c.box[2] <= S.width && c.box[1] + c.box[3] <= S.height).map(c => c.id))
        const of = role => words.filter(t => ids.has(t.id) && t.role === role).map(t => t.px)
        return { names: of('title'), feet: of('foot') }
      }
      const said = [], bad = []
      for (const [size, name, foot] of [['d1920', 13, 12], ['d1440', 11, 10]]) {
        const p = await open14(size, '?in=p:atlas-payments'), v = await p.evaluate(sizesOf)
        said.push(`${size} ${v.names.length} names ${Math.min(...v.names).toFixed(1)}-${Math.max(...v.names).toFixed(1)} feet ${Math.min(...v.feet).toFixed(1)}`)
        if (v.names.length < 12 || Math.min(...v.names) < name - 0.05 || Math.min(...v.feet) < foot - 0.05) bad.push(`${size} under ${name} over ${foot}`)
        await shot14(p, `F2-${size}-atlas-payments`)
        await p.context().close()
      }
      check('R14 F2 Atlas Payments: 1920 names its cards at 13 px or more over 12 px feet, 1440 at 11 or more over 10', bad.length === 0, `${said.join('; ')}; ${bad.join(' | ')}`)
    }
    // F2: a phone's or 200% portfolio draws its products' feet at 12 px where that costs no goal line (320 and 200% drew
    // 10 px feet on cards with no goal); where 12 px would leave no goal line, every card keeps its goal.
    const port = []
    for (const size of ['p320', 'z200', 'p390']) {
      const p = await open14(size, '')
      const v = await p.evaluate(() => {
        const S = document.getElementById('stage').getBoundingClientRect(), words = window.__zbText().filter(t => t.alpha > 0.5)
        const cards = window.__zbCards().filter(c => c.id.startsWith('p:') && c.box[0] >= 0 && c.box[1] >= 0 && c.box[0] + c.box[2] <= S.width && c.box[1] + c.box[3] <= S.height)
        const of = (id, role) => words.find(t => t.id === id && t.role === role)
        return cards.map(c => ({ id: c.id, foot: of(c.id, 'foot')?.px, goal: !!of(c.id, 'goal') }))
      })
      const low = v.filter(c => c.foot == null || (c.foot < 12 - 0.05 && !c.goal)).map(c => `${c.id} ${c.foot?.toFixed(1) ?? 'no foot'}`)
      const goals = v.filter(c => c.goal).length
      port.push({ size, ok: v.length >= 3 && low.length === 0 && (goals === 0 || goals === v.length), said: `${size} ${v.length} cards, ${goals} with goals, feet ${[...new Set(v.map(c => c.foot?.toFixed(1)))].join('/')} ${low.slice(0, 3).join(' ')}` })
      await shot14(p, `F2-${size}-portfolio`)
      await p.context().close()
    }
    check('R14 F2 phone and 200% portfolios: every product\'s foot 12 px or more, or every card keeps its goal', port.every(r => r.ok), port.map(r => r.said).join('; '))

    // F3: a product card the map's edge cuts to its pinned name keeps its bar and foot with 120 px or more of it in view
    // both ways (390: a 174 x 172 px part of Trailhead after flicks said only "Trailhead"). Two drags at 1440 cut the
    // portfolio's left column to 127 px.
    {
      const p = await open14('d1440', ''), seen = []
      for (const [dx, dy] of [[-90, 0], [-60, 0]]) {
        await p.mouse.move(720, 450); await p.mouse.down(); await p.mouse.move(720 + dx, 450 + dy, { steps: 10 }); await p.waitForTimeout(200); await p.mouse.up()
        await p.waitForTimeout(900); await p.waitForFunction(() => window.__zb.settled())
        seen.push(...await p.evaluate(() => {
          const S = document.getElementById('stage').getBoundingClientRect(), T = window.__zbText().filter(t => t.alpha > 0.5)
          return window.__zbCards().filter(c => c.id.startsWith('p:')).map(c => {
            const w = Math.min(S.width, c.box[0] + c.box[2]) - Math.max(0, c.box[0]), h = Math.min(S.height, c.box[1] + c.box[3]) - Math.max(0, c.box[1])
            return { id: c.id, w, h, roles: T.filter(t => t.id === c.id).map(t => t.role), cut: w < c.box[2] - 1 || h < c.box[3] - 1 }
          }).filter(c => c.cut && c.w >= 120 && c.h >= 120 && c.roles.includes('tsticky'))
        }))
      }
      const bare = seen.filter(c => !c.roles.includes('foot')).map(c => `${c.id} ${Math.round(c.w)}x${Math.round(c.h)} ${c.roles.join(',')}`)
      check('R14 F3 1440 portfolio dragged: a product card cut to its pinned name with 120 px or more in view keeps its foot', seen.length >= 1 && bare.length === 0, `${seen.length} cut to a label; ${bare.join(' | ')}`)
      await shot14(p, 'F3-d1440-portfolio-cut')
      await p.context().close()
    }
    // F3: a 320 column landing's open item face that only counts its quotes puts the count at its foot, as a closed card
    // does, not under its name over ~50 px of empty card ("Stop the white flash…" in This week).
    {
      const p = await open14('p320', '?in=h:harbor:week')
      const v = await p.evaluate(() => {
        const S = document.getElementById('stage').getBoundingClientRect(), T = window.__zbText().filter(t => t.alpha > 0.5)
        return window.__zbCards().filter(c => c.id.startsWith('i:') && c.box[1] >= 0 && c.box[1] + c.box[3] <= S.height && T.some(t => t.id === c.id && t.role === 'omore') && !T.some(t => t.id === c.id && /^q\d/.test(t.role))).map(c => {
          const own = T.filter(t => t.id === c.id)
          return { id: c.id, empty: c.box[1] + c.box[3] - Math.max(...own.map(t => t.box[1] + t.box[3])) }
        })
      })
      check('R14 F3 320 This week: an open face that counts its quotes ends at that count, 24 px or less over its border', v.length >= 1 && v.every(c => c.empty <= 24), v.map(c => `${c.id} ${Math.round(c.empty)} px under`).join(', '))
      await shot14(p, 'F3-p320-week')
      await p.context().close()
    }
  }
  // ======== end round fourteen faces

  // ======== Round fourteen notices (council N1-N7): a notice says which product it is about and its Show goes there,
  // to the very change, with focus on it; a batch names the selected card; the words fit; forms answer the user.
  {
    const rest14 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V14 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open14 = async (size, q = '') => {
      const [viewport, opt] = V14[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go14(p, q)
      return p
    }
    const go14 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest14(p) }
    const shot14 = (p, name) => p.screenshot({ path: `${SHOTS}/R14N-${name.replace(/\W+/g, '-')}.png` })
    const look14 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), log: document.getElementById('log-title').textContent }))
    const harbor14 = () => api('/api/products/harbor')
    const post14 = async ops => (await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r14-notices', reason: 'Round fourteen notices check', ops }) })).seq
    const undo14 = seq => api(`/api/products/harbor/changes/${seq}/undo`, { method: 'POST' })
    const note14 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden && document.querySelector('#undo-note button')?.dataset.act === 'live-show', null, { timeout: 5000 }).then(() => p.evaluate(() => document.querySelector('#undo-note .what').textContent)).catch(() => null)
    const focus14 = p => p.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(); return { tag: a.tagName, id: a.id, act: a.dataset.act ?? a.className, row: a.closest('li[data-seq]')?.dataset.chain ?? null, seen: r.top >= 0 && r.bottom <= innerHeight && r.width > 0 && r.height > 0, text: a.textContent.trim().slice(0, 60) } })
    const upd14 = (id, before, after) => ({ op: 'item.update', id, before, after })
    const EXPORT14 = 'Move Export into the note menu'
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // N1: a groomer's change to Harbor seen while you are in another product names Harbor, and Show goes to Harbor first,
    // then to the very change: the card where it now is, the goal's plan, or a dropped card's row in Harbor's Changes with
    // focus on its Undo (it opened Ledgerly's Changes on an unrelated row at 320, and Trailhead's at 200%; at 1440 nothing
    // was said, Ledgerly's log in view).
    for (const [size, from] of [['d1440', 'p:ledgerly'], ['d1920', 'p:ledgerly'], ['z200', 'p:trailhead'], ['p390', 'p:ledgerly'], ['p320', 'p:ledgerly'], ['d1440', 'p:atlas-payments'], ['p390', 'p:atlas-payments']]) {
      const p = await open14(size, `?in=${from}`), week = (await harbor14()).plans.week
      for (const [kind, ops, expect] of [
        ['drop', [upd14('export-menu', { status: 'open' }, { status: 'dropped' })], (v, f, seq) => v.log === 'Changes in Harbor Notes' && f.act === 'undo' && (f.row ?? '').split(' ').includes(String(seq)) && f.seen],
        ['move', [upd14('export-menu', { horizon: 'week' }, { horizon: 'month' })], v => v.here === 'h:harbor:month' && v.sel === 'i:export-menu'],
        ['done', [upd14('export-menu', { status: 'open' }, { status: 'done' })], v => v.sel === 'i:export-menu' && v.here === 'd:harbor'],
        ['goal', [{ op: 'plan.set', before: week, after: { ...week, goal: 'Nobody loses a note offline, ever.' } }], v => v.here === 'h:harbor:week' && v.sel === 'h:harbor:week'],
        ['rename', [upd14('export-menu', { title: EXPORT14 }, { title: 'Export from the note menu' })], v => v.sel === 'i:export-menu' && v.here.startsWith('h:harbor:')],
      ]) {
        const seq = await post14(ops), said = await note14(p)
        if (kind === 'drop') await shot14(p, `N1-${size}-${from}-${kind}-notice`)
        if (said) { await p.locator('#undo-note button').click(); await rest14(p) }
        const v = await look14(p), f = await focus14(p)
        check(`R14 N1 ${size} from ${from}: the groomer's ${kind} in Harbor names Harbor Notes, and Show goes there, to the change`, !!said && said.startsWith('Groomer ') && said.endsWith(' in Harbor Notes') && expect(v, f, seq), `"${said}"; ${JSON.stringify(v)} ${JSON.stringify(f)}`)
        if (kind === 'drop' || kind === 'move') await shot14(p, `N1-${size}-${from}-${kind}-show`)
        await undo14(seq); await p.waitForTimeout(300)
        await go14(p, `?in=${from}`)
      }
      await p.context().close()
    }

    // N2: after Show on a move, a Mark done, a rename or a "moved back", focus is on what names the card shown: the Details
    // heading, or on a phone with the sheet folded the grip naming it (it fell to BODY at every size).
    const named14 = async (p, title) => {
      const f = await focus14(p), sheet = await p.evaluate(() => document.getElementById('sheet-grip')?.getAttribute('aria-expanded'))
      const ok = f.seen && ((f.tag === 'H2' && f.act.includes('title') && f.text === title) || (f.id === 'sheet-grip' && sheet === 'false' && f.text.includes(title.slice(0, 12))))
      return { ok, f }
    }
    for (const size of ['z200', 'p390', 'p320']) {
      const p = await open14(size, '?in=h:harbor:week')
      for (const [kind, ops, title] of [
        ['move', [upd14('export-menu', { horizon: 'week' }, { horizon: 'month' })], EXPORT14],
        ['done', [upd14('export-menu', { status: 'open' }, { status: 'done' })], EXPORT14],
        ['rename', [upd14('export-menu', { title: EXPORT14 }, { title: 'Export from the note menu' })], 'Export from the note menu'],
      ]) {
        const seq = await post14(ops), said = await note14(p)
        if (said) { await p.locator('#undo-note button').click(); await rest14(p) }
        const { ok, f } = await named14(p, title)
        check(`R14 N2 ${size}: after Show on the groomer's ${kind}, focus names the card shown`, !!said && ok, `"${said}"; ${JSON.stringify(f)}`)
        if (kind === 'move') await shot14(p, `N2-${size}-${kind}-focus`)
        await undo14(seq); await p.waitForTimeout(300)
        await go14(p, '?in=h:harbor:week')
      }
      await p.context().close()
    }
    for (const size of ['d1440', 'z200', 'p390', 'p320']) {
      const p = await open14(size, '?in=h:harbor:week&at=i:export-menu')
      const seq = await post14([upd14('export-menu', { horizon: 'week' }, { horizon: 'month' })]), moved = await note14(p)
      if (moved) { await p.locator('#undo-note button').click(); await rest14(p) }
      const a = await named14(p, EXPORT14)
      await undo14(seq)
      const back = await note14(p)
      if (back) { await p.locator('#undo-note button').click(); await rest14(p) }
      const b = await named14(p, EXPORT14)
      check(`R14 N2 ${size}: after Show on the selected card moved away, and on its "moved back", focus names the card`, !!moved && !!back && a.ok && b.ok, `"${moved}" ${JSON.stringify(a.f)}; "${back}" ${JSON.stringify(b.f)}`)
      await p.context().close()
    }

    // N3: one groomer change moves the selected dark-theme fix to Later and Export to This month: the notice names the
    // selected card and where it went, the other counted, and Show goes to it (it said "Groomer changed 2 cards").
    for (const size of ['d1440', 'z200', 'p390', 'p320']) {
      const p = await open14(size, '?in=h:harbor:week&at=i:dark-flash')
      const seq = await post14([upd14('export-menu', { horizon: 'week' }, { horizon: 'month' }), upd14('dark-flash', { horizon: 'week' }, { horizon: 'later' })]), said = await note14(p)
      const n = await p.evaluate(() => ({ name: document.querySelector('#undo-note .t')?.dataset.full ?? '', shown: document.querySelector('#undo-note .t')?.textContent ?? '' }))
      await shot14(p, `N3-${size}-batch-notice`)
      if (said) { await p.locator('#undo-note button').click(); await rest14(p) }
      const v = await look14(p)
      check(`R14 N3 ${size}: a groomer batch holding the selected card names it and its destination, the rest counted, and Show goes to it`, !!said && said.startsWith('Groomer moved "') && said.endsWith('" to Later and 1 more') && n.name.startsWith('Stop the white flash') && v.sel === 'i:dark-flash' && v.here === 'h:harbor:later', `"${said}" ${JSON.stringify(n)}; ${JSON.stringify(v)}`)
      await undo14(seq); await p.context().close()
    }

    // N4: the notice's "·" is drawn only on one line beside its button (1440); where the words take two lines (200%, a
    // phone) it is not drawn (at 200% it stood alone: "…to / This month · Show").
    const sep14 = p => p.evaluate(() => { const s = document.querySelector('#undo-note .sep'); return !!s && s.getClientRects().length > 0 })
    for (const size of ['z200', 'p390', 'p320', 'd1440']) {
      const p = await open14(size, '?in=h:harbor:week&at=i:export-menu')
      if (size !== 'd1440') { const seq = await post14([upd14('export-menu', { horizon: 'week' }, { horizon: 'month' })]); await note14(p); const drawn = await sep14(p); await shot14(p, `N4-${size}-notice`); check(`R14 N4 ${size}: the groomer's notice in two lines draws no lone "·"`, !drawn); await undo14(seq) }
      else { await p.locator('#details select[data-act="move"]').selectOption('month'); await p.waitForFunction(() => !document.getElementById('undo-note').hidden); const drawn = await sep14(p); check('R14 N4 1440: the one-line notice draws no "·" before Undo either (round fifteen N5: it read as a lone dot)', !drawn); await undo14((await harbor14()).changes.at(-1).seq) }
      await p.context().close()
    }

    // N5: a rename that keeps the name's start ("Stop the white flash of the dark theme at launch" to "Stop the white flash
    // at launch"), then undone and redone: the two names never read the same (320 said 'Undone: renamed "Stop the white
    // fl…" to "Stop the white fl…"').
    for (const size of ['p320', 'p390', 'z200']) {
      const p = await open14(size, '?in=h:harbor:week&at=i:dark-flash'), before = (await harbor14()).changes.at(-1).seq
      if (size !== 'z200') { await p.locator('#sheet-grip').click(); await rest14(p) }
      await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill('Stop the white flash at launch')
      await p.keyboard.press('Enter'); await p.waitForFunction(() => !document.getElementById('undo-note').hidden); await rest14(p)
      const said = []
      for (const step of ['did', 'Undo', 'Redo']) {
        if (step !== 'did') { await p.locator('#undo-note button').click(); await p.waitForTimeout(400); await p.waitForFunction(w => document.querySelector('#undo-note .what')?.textContent.startsWith(w), step === 'Undo' ? 'Undone' : 'Redone'); await rest14(p) }
        said.push(await p.evaluate(() => { const w = document.querySelector('#undo-note .what'), line = parseFloat(getComputedStyle(w).lineHeight) || 20, wraps = getComputedStyle(w).whiteSpace !== 'nowrap'; return { text: w.textContent, names: [...w.querySelectorAll('.t')].map(t => t.textContent), fits: wraps ? w.scrollHeight <= w.clientHeight + 1 && w.scrollHeight <= line * (innerWidth < 700 ? 3 : 2) + 1 : w.scrollWidth <= w.clientWidth + 0.5 } }))
        if (step === 'Undo') await shot14(p, `N5-${size}-undone-rename`)
      }
      check(`R14 N5 ${size}: a rename's notice, undone and redone, never shows its two names the same`, said.every(s => s.names.length === 2 && s.names[0] !== s.names[1] && s.fits), said.map(s => s.text).join(' | '))
      const now = (await harbor14()).changes.at(-1).seq
      if ((now - before) % 2) await undo14(now)
      await p.context().close()
    }

    // N6: Add material's "Paste some text or choose a file" and its title error, and New product's name error, go as soon
    // as the field is answered (they stayed under a filled box); at 390 and 320 every field and button of both is 44 px
    // tall or more (32-36 px). Nothing is saved: each dialog is cancelled.
    for (const size of ['p390', 'p320', 'z200', 'd1440']) {
      const p = await open14(size, '?in=p:harbor'), phone = size.startsWith('p'), out = []
      const err = id => p.evaluate(d => document.querySelector(`${d} .form-error`).textContent, id)
      const small = id => p.evaluate(d => [...document.querySelectorAll(`${d} .form input, ${d} .form select, ${d} .form button`)].map(e => [e.name || e.textContent.trim(), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44), id)
      if (phone) await p.locator('#btn-more').click()
      await p.locator('#btn-material').click(); await p.locator('#dlg-material').waitFor()
      const m = await small('#dlg-material')
      // A title of spaces passes the browser's own "required" check and gets the form's error.
      await p.locator('#dlg-material input[name="title"]').pressSequentially(' ')
      await p.locator('#dlg-material [data-act="save-material"]').click(); const e1 = await err('#dlg-material')
      await p.locator('#dlg-material input[name="title"]').pressSequentially('P'); const e2 = await err('#dlg-material')
      await p.locator('#dlg-material [data-act="save-material"]').click(); const e3 = await err('#dlg-material')
      await p.locator('#dlg-material textarea').pressSequentially('  '); const e4 = await err('#dlg-material')
      await p.locator('#dlg-material textarea').pressSequentially('x'); const e5 = await err('#dlg-material')
      await p.locator('#dlg-material textarea').fill(''); await p.locator('#dlg-material [data-act="save-material"]').click(); const e6 = await err('#dlg-material')
      await p.locator('#dlg-material input[type="file"]').setInputFiles({ name: 'call.txt', mimeType: 'text/plain', buffer: Buffer.from('Maya: hello') }); const e7 = await err('#dlg-material')
      if (size === 'p320') await shot14(p, 'N6-320-material')
      await p.locator('#dlg-material button.quiet').click()
      out.push(`material ${JSON.stringify([e1, e2, e3, e4, e5, e6, e7])}`)
      if (phone) await p.locator('#btn-more').click()
      await p.locator('#btn-product').click(); await p.locator('#dlg-product').waitFor()
      const n = await small('#dlg-product')
      await p.locator('#dlg-product input[name="name"]').pressSequentially(' ')
      await p.locator('#dlg-product [data-act="save-product"]').click(); const n1 = await err('#dlg-product')
      await p.locator('#dlg-product input[name="name"]').pressSequentially(' '); const n2 = await err('#dlg-product')
      await p.locator('#dlg-product input[name="name"]').pressSequentially('Ż'); const n3 = await err('#dlg-product')
      if (size === 'p320') await shot14(p, 'N6-320-product')
      await p.locator('#dlg-product button.quiet').click()
      check(`R14 N6 ${size}: a form's error goes as its field is answered (a character that is not a space, or a file)`, e1 === 'Give the material a title.' && e2 === '' && e3 === 'Paste some text or choose a file.' && e4 === e3 && e5 === '' && e6 === e3 && e7 === '' && n1 === 'Give the product a name.' && n2 === n1 && n3 === '', `${out.join(' ')} product ${JSON.stringify([n1, n2, n3])}`)
      if (phone) check(`R14 N6 ${size}: Add material's and New product's fields and buttons are 44 px tall or more`, !m.length && !n.length, JSON.stringify({ m, n }))
      await p.context().close()
    }

    // N7: Fit's name never says "Show" (voice control and a role query took it for the notice's Show): with a groomer's
    // notice up, one button is named Show.
    for (const [size, q, name] of [['d1440', '?in=h:harbor:week', 'Fit: the whole product in view'], ['d1440', '?in=p:harbor', 'Fit: everything in view'], ['z200', '?in=h:harbor:week', 'Fit product: the whole product in view'], ['p390', '', 'Fit all: everything in view']]) {
      const p = await open14(size, q), label = await p.locator('#zoom-fit').getAttribute('aria-label')
      let shows = -1
      if (size === 'z200') { const seq = await post14([upd14('export-menu', { horizon: 'week' }, { horizon: 'month' })]); await note14(p); shows = await p.getByRole('button', { name: /show/i }).count(); await undo14(seq) }
      check(`R14 N7 ${size} ${q || 'portfolio'}: Fit is named "${name}", with no "show" in it`, label === name && (shows === -1 || shows === 1), `${label}; ${shows} named show`)
      await p.context().close()
    }
    // N7: a groom pass's log row headed "groomed" reads "Groomer read 3 sources"; search's horizon hit found by its goal
    // shows the goal line ("This month" for "sync" said nothing of why).
    {
      const p = await open14('d1440', '?in=p:atlas-payments')
      const heads = await p.evaluate(() => [...document.querySelectorAll('#log li.change .reason')].map(r => r.textContent))
      check('R14 N7 1440 program: no change-log headline is the bare word "groomed"; a groom pass reads "Groomer read N sources"', heads.length > 0 && !heads.some(t => /^\s*\S+\s*$/.test(t)) && heads.some(t => /^Groomer read \d+ sources?$/.test(t)), JSON.stringify(heads.slice(0, 6)))
      await shot14(p, 'N7-1440-program-log')
      await go14(p, '?in=p:harbor')
      await p.keyboard.press('/'); await p.locator('#search input').fill('sync'); await p.waitForTimeout(200)
      const rows = await p.evaluate(() => [...document.querySelectorAll('#search .results li[role="option"]')].map(li => ({ label: li.getAttribute('aria-label'), snip: li.querySelector('.r-snip')?.textContent ?? null })))
      const month = rows.find(r => r.label.startsWith('This month, Horizon, Harbor Notes'))
      check('R14 N7 1440: search "sync" lists This month with the goal line that matched', !!month && month.label.includes(', goal: Sync you can trust') && (month.snip ?? '').startsWith('Sync you can trust'), JSON.stringify(month ?? rows.slice(0, 4)))
      await shot14(p, 'N7-1440-search-goal')
      await p.context().close()
    }
  }
  // ======== end round fourteen notices

  // ======== Round fifteen notices (council N1-N5): a request to go somewhere ends with the thing asked for in sight and in
  // focus: Show's heading, a log Undo's Redo, a searched quote, whole in the visible panel; a rename's names tell apart.
  {
    const rest15 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V15 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const go15 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest15(p) }
    const open15 = async (size, q = '') => {
      const [viewport, opt] = V15[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go15(p, q)
      return p
    }
    const shot15 = (p, name) => p.screenshot({ path: `${SHOTS}/R15N-${name.replace(/\W+/g, '-')}.png` })
    const harbor15 = () => api('/api/products/harbor')
    const post15 = async ops => (await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r15-notices', reason: 'Round fifteen notices check', ops }) })).seq
    const undo15 = seq => api(`/api/products/harbor/changes/${seq}/undo`, { method: 'POST' })
    const upd15 = (id, before, after) => ({ op: 'item.update', id, before, after })
    const show15 = async p => { const b = p.locator('#undo-note [data-act="live-show"]'); await b.waitFor({ timeout: 5000 }); await b.click(); await rest15(p) }
    // The focused control against the part of its panel on screen: under the panel's top and sticky heading, above its
    // fade (drawn while more is below) and the viewport's foot.
    const seen15 = p => p.evaluate(() => {
      const a = document.activeElement, r = a.getBoundingClientRect(), panel = a.closest('.panel')
      const pr = panel?.getBoundingClientRect()
      const top = Math.max(0, pr ? pr.top + (parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0) : 0)
      const bottom = Math.min(innerHeight, pr ? pr.bottom : innerHeight) - (panel?.classList.contains('more-below') ? 44 : 0)
      return { tag: a.tagName, act: a.dataset.act ?? a.className, lines: a.dataset.lines ?? null, text: a.textContent.trim().slice(0, 80), y: [Math.round(r.top), Math.round(r.bottom)], room: [Math.round(top), Math.round(bottom)], whole: !!panel && r.height > 0 && r.top >= top - 0.5 && r.bottom <= bottom + 0.5 }
    })
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const QUEUE15 = (await harbor15()).items.find(i => i.id === 'sync-queue').title, SLEEP15 = 'Persist the unsent edit queue before sleeping'

    // N1: a groomer renames the queue (inside the Sync epic) while Details is open on its citations (the last quote read
    // and closed): Show focuses its heading whole in the visible panel (320: y -199 under a sheet starting at 347; 200%:
    // y -285). From Ledgerly with Details scrolled to its foot, the same.
    {
      const out = []
      for (const size of ['p320', 'p390', 'z200']) {
        const p = await open15(size, '?at=i:sync-queue')
        if (size.startsWith('p')) { await p.locator('#sheet-grip').click(); await rest15(p) }
        const last = p.locator('#details .quote').last(); await last.scrollIntoViewIfNeeded(); await last.click()
        await p.locator('#reader-title').waitFor(); await p.keyboard.press('Escape'); await rest15(p)
        const seq = await post15([upd15('sync-queue', { title: QUEUE15 }, { title: SLEEP15 })])
        await show15(p)
        const f = await seen15(p)
        out.push({ size, from: 'citations', ok: f.tag === 'H2' && f.text === SLEEP15 && f.whole, f })
        await shot15(p, `N1-${size}-show-while-reading`)
        await undo15(seq); await p.context().close()
      }
      for (const size of ['d1440', 'd1920', 'z200', 'p390', 'p320']) {
        const p = await open15(size, '?in=p:ledgerly')
        if (size.startsWith('p')) { await p.locator('#sheet-grip').click(); await rest15(p) }
        await p.evaluate(() => { const s = document.getElementById('panel-details'); s.scrollTop = s.scrollHeight })
        const seq = await post15([upd15('sync-queue', { title: QUEUE15 }, { title: SLEEP15 })])
        await show15(p)
        const f = await seen15(p), sel = await p.evaluate(() => window.__zb.selected())
        out.push({ size, from: 'ledgerly', ok: sel === 'i:sync-queue' && f.tag === 'H2' && f.text === SLEEP15 && f.whole, f })
        await shot15(p, `N1-${size}-show-from-ledgerly`)
        await undo15(seq); await p.context().close()
      }
      check('R15 N1: Show on a groomer\'s rename of the queue focuses its heading whole in the visible panel, from its open citations (320, 390, 200%) and from Ledgerly (all five sizes)', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }

    // N1 (Astra 4): from Ledgerly, Show on a groomer's drop focuses its Undo in Harbor's log, and Enter's Redo there is whole
    // above the panel's fade and the screen's foot (320: Undo at 507-551 in the fade, Redo at 596-640 under a 568 px screen).
    {
      const out = []
      for (const size of ['p320', 'p390', 'z200', 'd1440']) {
        const p = await open15(size, '?in=p:ledgerly')
        const seq = await post15([upd15('export-menu', { status: 'open' }, { status: 'dropped' })])
        await show15(p)
        const u = await seen15(p)
        await p.keyboard.press('Enter')
        // The undo is made once the log holds it: focus moves to the row's Redo (a slow refresh took 4 s on a loaded machine).
        await p.waitForFunction(() => document.activeElement?.textContent === 'Redo', null, { timeout: 10000 }).catch(() => {})
        await rest15(p)
        const r = await seen15(p)
        out.push({ size, ok: u.act === 'undo' && u.whole && r.act === 'undo' && r.text === 'Redo' && r.whole, u, r })
        await shot15(p, `N1-${size}-log-redo`)
        const st = await harbor15()
        if (st.items.find(i => i.id === 'export-menu').status === 'dropped') await undo15(st.changes.at(-1).seq)
        await p.context().close()
      }
      check('R15 N1: after Show on a drop from Ledgerly, the focused Undo and then the row\'s Redo are whole above the fade and the screen\'s foot (320, 390, 200%, 1440)', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }

    // N2: a search for a quote ("Before anything else touches sync", line 6 of the queue's planning call) goes to the quote:
    // its button whole in sight in Details and focused, so Enter opens the reader on line 6 (320 showed line 5 with the
    // quote at y 1041, twelve Tabs away; 200% focused the heading at y -285).
    for (const size of ['d1440', 'z200', 'p390', 'p320']) {
      const p = await open15(size, '')
      await p.locator('#btn-search').click(); await p.locator('#search input').fill('before anything else touches sync'); await p.waitForTimeout(200)
      await p.keyboard.press('Enter'); await rest15(p)
      const f = await seen15(p), sel = await p.evaluate(() => window.__zb.selected())
      await shot15(p, `N2-${size}-quote-found`)
      await p.keyboard.press('Enter')
      const cited = await p.locator('#reader li.cited').first().waitFor({ timeout: 3000 }).then(() => p.waitForTimeout(300)).then(() => p.evaluate(() => { const c = document.querySelector('#reader li.cited'), r = c.getBoundingClientRect(), l = document.querySelector('#reader .lines').getBoundingClientRect(); return { text: c.textContent.toLowerCase(), whole: r.top >= l.top - 0.5 && r.bottom <= l.bottom + 0.5 } })).catch(() => null)
      await shot15(p, `N2-${size}-quote-read`)
      check(`R15 N2 ${size}: a quote search's Enter selects the queue and focuses the quote on line 6 whole in sight; Enter then opens it there`, sel === 'i:sync-queue' && f.tag === 'BUTTON' && f.lines === '6-6' && f.whole && !!cited && cited.whole && cited.text.includes('before anything else touches sync'), `${sel} ${JSON.stringify(f)} ${JSON.stringify(cited)}`)
      await p.context().close()
    }

    // N3: a rename after a long shared start ("…in airplane-mode sessions" to "…in low-battery sessions") never shows two
    // names the same, in Rename, Undo and Redo at 320, nor in the groomer's notice at 200%, whose Show is named with both
    // whole; and at 1440 and 1920 a groomer's rename keeps the card's head ('"…launch" to "…start"' named no card).
    {
      const AIR = 'Keep the last confirmed offline export available after the device restarts in airplane-mode sessions', LOW = 'Keep the last confirmed offline export available after the device restarts in low-battery sessions'
      const EXPORT = (await harbor15()).items.find(i => i.id === 'export-menu').title
      const names = p => p.evaluate(() => { const w = document.querySelector('#undo-note .what'), line = parseFloat(getComputedStyle(w).lineHeight) || 20, wraps = getComputedStyle(w).whiteSpace !== 'nowrap'; return { text: w.textContent, names: [...w.querySelectorAll('.t')].map(t => t.textContent), label: document.querySelector('#undo-note button').getAttribute('aria-label'), fits: wraps ? w.scrollHeight <= w.clientHeight + 1 && w.scrollHeight <= line * (innerWidth < 700 ? 3 : 2) + 1 : w.scrollWidth <= w.clientWidth + 0.5 } })
      const setup = await post15([upd15('export-menu', { title: EXPORT }, { title: AIR })])
      {
        const p = await open15('p320', '?in=h:harbor:week&at=i:export-menu'), before = (await harbor15()).changes.at(-1).seq
        await p.locator('#sheet-grip').click(); await rest15(p)
        await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(LOW)
        await p.keyboard.press('Enter'); await p.waitForFunction(() => !document.getElementById('undo-note').hidden); await rest15(p)
        const said = []
        for (const step of ['did', 'Undo', 'Redo']) {
          if (step !== 'did') { await p.locator('#undo-note button').click(); await p.waitForTimeout(400); await p.waitForFunction(w => document.querySelector('#undo-note .what')?.textContent.startsWith(w), step === 'Undo' ? 'Undone' : 'Redone'); await rest15(p) }
          said.push(await names(p))
          await shot15(p, `N3-320-${step}`)
        }
        check('R15 N3 320: a rename after a 78-character shared start shows two different names in Rename, Undo and Redo, the words where they differ kept', said.every(s => s.names.length >= 2 && new Set(s.names).size === s.names.length && s.names.some(n => n.includes('airplane')) && s.names.some(n => n.includes('low-battery')) && s.label.includes(AIR) && s.label.includes(LOW) && s.fits), said.map(s => s.text).join(' | '))
        const now = (await harbor15()).changes.at(-1).seq
        if ((now - before) % 2) await undo15(now)
        await p.context().close()
      }
      {
        const p = await open15('z200', '?in=h:harbor:week')
        const seq = await post15([upd15('export-menu', { title: AIR }, { title: LOW })])
        await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 })
        const s = await names(p)
        await shot15(p, 'N3-200-groomer-rename')
        check('R15 N3 200%: the groomer\'s rename notice shows two different names and its Show is named with both whole', s.names.length === 2 && s.names[0] !== s.names[1] && s.label === `Show: Groomer renamed "${AIR}" to "${LOW}"` && s.fits, `${s.text} | ${s.label}`)
        await undo15(seq); await p.context().close()
      }
      await undo15(setup)
      const DARK = 'Stop the white flash of the dark theme at launch', START = 'Stop the white flash of the dark theme at start'
      const said = []
      for (const size of ['d1440', 'd1920']) {
        const p = await open15(size, '?in=p:ledgerly')
        const seq = await post15([upd15('dark-flash', { title: DARK }, { title: START })])
        await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 })
        const s = await names(p)
        said.push({ size, ok: s.names.length === 2 && s.names[0].startsWith('Stop the') && s.names[0] !== s.names[1] && s.names[0].endsWith('launch') && s.names[1].endsWith('start') && s.fits, text: s.text })
        await shot15(p, `N3-${size}-groomer-rename`)
        await undo15(seq); await p.context().close()
      }
      // (1920 fits the two names whole; 1440 cuts the old one. Round sixteen N1: the new name whole goes first, the old one
      // keeping its first two words and the word where it differs, "Stop the … launch".)
      check('R15 N3 1440, 1920: a groomer\'s rename seen from Ledgerly keeps the card\'s first words ("Stop the") and tells the names apart', said.every(s => s.ok), said.map(s => `${s.size}: ${s.text}`).join(' | '))
    }

    // N4: on a phone with the sheet folded, Show's focus on the grip says what the card is and where ("Item, This month"),
    // not a bare "button"; and at 320 a "+1 link" stub's tap keeps the selected card's heading in view over its lit
    // relation (it was scrolled to y -52).
    for (const size of ['p390', 'p320']) {
      const p = await open15(size, '?in=h:harbor:week')
      const seq = await post15([upd15('export-menu', { horizon: 'week' }, { horizon: 'month' })])
      await show15(p)
      const g = await p.evaluate(() => { const a = document.activeElement, d = a.getAttribute('aria-describedby'); return { id: a.id, says: d ? d.split(' ').map(i => document.getElementById(i)?.textContent ?? '').join(' ') : null } })
      check(`R15 N4 ${size}: after Show with the sheet folded, the focused grip is described by the card's kind and place`, g.id === 'sheet-grip' && g.says === 'Item, This month', JSON.stringify(g))
      await undo15(seq); await p.context().close()
    }
    {
      const p = await open15('p320', '?in=h:atlas-payments:2027-Q3')
      const chips = await p.evaluate(() => window.__zb.chipRects()), box = await p.locator('#canvas').boundingBox()
      const stub = chips.find(c => /link/.test(c.text ?? c.label ?? '')) ?? chips[0]
      await p.touchscreen.tap(box.x + stub.box[0] + stub.box[2] / 2, box.y + stub.box[1] + stub.box[3] / 2); await rest15(p)
      const v = await p.evaluate(() => {
        const panel = document.getElementById('panel-details'), b = panel.getBoundingClientRect(), t = document.querySelector('#details h2.title').getBoundingClientRect(), lit = document.querySelector('#details ul.links li.found')?.getBoundingClientRect()
        return { sel: window.__zb.selected(), scroll: panel.scrollTop, title: [Math.round(t.top), Math.round(t.bottom)], lit: lit ? [Math.round(lit.top), Math.round(lit.bottom)] : null, panel: [Math.round(b.top), Math.round(b.bottom)], focus: document.activeElement.textContent.trim().slice(0, 40), over: [0.1, 0.5, 0.9].every(f => document.elementFromPoint(t.left + 40, t.top + f * t.height)?.closest('h2.title') != null) }
      })
      await shot15(p, 'N4-320-stub-tap')
      check('R15 N4 320: a "+1 link" stub tap keeps the selected card\'s heading in view above its lit relation, flush with the panel\'s top once scrolled, nothing drawn over it', !!v.sel && !!v.lit && v.title[0] >= v.panel[0] - 0.5 && (v.scroll === 0 || v.title[0] <= v.panel[0] + 1.5) && v.over && v.title[1] <= v.lit[0] + 0.5 && v.lit[1] <= v.panel[1] - 44 + 0.5, JSON.stringify(v))
      await p.context().close()
    }

    // N5: the desktop notice draws no lone "·" before its button; New product's name reads "e.g. Harbor Notes" and an empty
    // Create says so in the form, not in the browser's bubble; Changes' "undone" pill is 12 px or more on a phone (11).
    {
      const p = await open15('d1440', '?in=p:ledgerly')
      const seq = await post15([upd15('export-menu', { horizon: 'week' }, { horizon: 'month' })])
      await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 })
      const text = await p.evaluate(() => document.getElementById('undo-note').textContent)
      await shot15(p, 'N5-1440-notice')
      check('R15 N5 1440: the notice draws no "·" between its words and Show', !text.includes('·'), text)
      await undo15(seq)
      await p.locator('#btn-product').click(); await p.locator('#dlg-product').waitFor()
      const ph = await p.locator('#dlg-product input[name="name"]').getAttribute('placeholder')
      await p.locator('#dlg-product [data-act="save-product"]').click(); await p.waitForTimeout(150)
      const e = await p.evaluate(() => ({ err: document.querySelector('#dlg-product .form-error').textContent, focus: document.activeElement.name ?? '', bubble: !document.querySelector('#dlg-product form').noValidate }))
      await shot15(p, 'N5-1440-empty-product')
      await p.locator('#dlg-product button.quiet').click()
      check('R15 N5 1440: New product\'s name reads "e.g. Harbor Notes", and an empty Create says "Give the product a name." in the form, focus on the name', ph === 'e.g. Harbor Notes' && e.err === 'Give the product a name.' && e.focus === 'name' && !e.bubble, `${ph} ${JSON.stringify(e)}`)
      await p.context().close()
    }
    {
      const seq = await post15([upd15('export-menu', { horizon: 'week' }, { horizon: 'month' })]); await undo15(seq)
      const p = await open15('p390', '?in=p:harbor')
      await p.locator('#sheet-grip').click(); await p.locator('#tab-log').click(); await rest15(p)
      const px = await p.evaluate(() => [...document.querySelectorAll('#log .reason .state')].map(s => parseFloat(getComputedStyle(s).fontSize)))
      await shot15(p, 'N5-390-undone-pill')
      check('R15 N5 390: Changes\' "undone" pills are 12 px or more', px.length > 0 && px.every(x => x >= 12), JSON.stringify(px.slice(0, 4)))
      await p.context().close()
    }
  }
  // ======== end round fifteen notices

  // ======== Round fifteen faces (council F1-F3): a column the map's side cuts reads in one style, a phone's product landing
  // sets its columns' goals and dates at 12 px, and a card's "+1 link" keeps 8 px off its border where its foot line has room.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes15 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open15 = async (size, q = '') => {
      const [viewport, { touch = false, dpr = 1 }] = sizes15[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const shot15 = (p, name) => p.screenshot({ path: `${SHOTS}/R15-${name}.png` })

    // F1: in a column the map's side cuts, the cut cards are all full faces or all pinned labels (200% This week's neighbour
    // drew "Search that finds things" at 22 px, three lines cut by the Details edge, over "Cap the image cache…" as a 13 px label).
    const f1 = [['z200', '?in=h:harbor:week'], ['z200', '?in=h:harbor:month'], ['z200', '?in=h:atlas-payments:month'], ['d1440', '?in=h:harbor:week'], ['d1920', '?in=h:harbor:week'], ['d1440', '?in=h:atlas-payments:month'], ['p390', '?in=h:harbor:week'], ['p320', '?in=h:harbor:week']]
    for (const [size, q] of f1) {
      const p = await open15(size, q)
      const cols = await p.evaluate(() => {
        const W = document.getElementById('stage').clientWidth, words = window.__zbText().filter(t => t.alpha > 0.5)
        const cut = window.__zbCards().filter(c => c.id.startsWith('i:') && !c.peek && (c.box[0] < -0.5 || c.box[0] + c.box[2] > W + 0.5))
        const by = {}
        for (const c of cut) {
          const style = words.some(t => t.id === c.id && t.role === 'tsticky') ? 'label' : words.some(t => t.id === c.id && t.role === 'title') ? 'face' : 'blank'
          ;(by[window.__zbParent(c.id)] ??= []).push(`${c.id} ${style}`)
        }
        return by
      })
      const mixed = Object.entries(cols).filter(([, cs]) => new Set(cs.map(c => c.split(' ')[1])).size > 1 || cs.some(c => c.endsWith('blank')))
      check(`R15 F1 ${size} ${q}: every column the map's side cuts names its cut cards in one style (all faces or all pinned labels), none blank`, mixed.length === 0, JSON.stringify(cols))
      if (size === 'z200' && q === '?in=h:harbor:week') await shot15(p, 'F1-z200-week')
      await p.context().close()
    }

    // F2: a narrow map's product landing sets its columns' goals, dates and Done's count at 12 px or more (390 Atlas Payments
    // drew 10.5 px goals and 11 px quarter dates), and keeps the quarters' dates ("Apr to Jun"); save where 12 px would cut
    // a goal it draws whole on two lines (200%: This month's goal whole at 11.4 px).
    for (const [size, q] of [['p390', '?in=p:atlas-payments'], ['p390', '?in=p:harbor'], ['p320', '?in=p:atlas-payments'], ['p320', '?in=p:harbor'], ['z200', '?in=p:atlas-payments'], ['z200', '?in=p:harbor']]) {
      const p = await open15(size, q)
      const band = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && /^(h|d):/.test(t.id) && ['hgoal', 'hsub', 'hfoot'].includes(t.role)).map(t => ({ id: t.id, role: t.role, px: +t.px.toFixed(2), text: t.text })))
      const small = band.filter(t => t.px < 12 - 0.05), cut = band.filter(t => t.role === 'hgoal' && t.text.endsWith('…'))
      if (size === 'z200') check(`R15 F2 200% ${q}: its columns' goals stay whole (two lines where they need them), at 11 px or more`, band.length > 0 && cut.length === 0 && band.every(t => t.px >= 11 - 0.05), JSON.stringify(band))
      else check(`R15 F2 ${size} ${q}: every column goal, date and Done count on the product's landing is 12 px or more`, band.length > 0 && small.length === 0, JSON.stringify(small.length ? small : band.slice(0, 3)))
      if (size === 'p390' && q === '?in=p:atlas-payments') {
        const dates = band.filter(t => t.role === 'hsub' && /^h:atlas-payments:20\d\d-Q\d$/.test(t.id))
        check('R15 F2 390 Atlas Payments: its four quarter columns keep their dates ("Apr to Jun") at 12 px', dates.length === 4 && dates.every(t => / to /.test(t.text) && t.px >= 12 - 0.05), JSON.stringify(dates))
        await shot15(p, 'F2-390-payments')
      }
      await p.context().close()
    }

    // F3: a "+1 link" stub on its card's foot line keeps 8 px off the card's border wherever that line has room, selected or
    // not (390 Sync epic: 4 px from the queue's corner until the queue was selected, then 8). Since round eighteen F3 the
    // queue's one link docks as a named chip in the gutter outside the card when there is room; that is off its border too.
    for (const q of ['?in=i:e-sync', '?in=i:e-sync&at=i:sync-queue']) {
      const p = await open15('p390', q)
      const r = await p.evaluate(() => {
        const chip = window.__zbChips().find(c => c.near === 'i:sync-queue'), label = chip && window.__zbText().find(t => t.role === 'chip' && t.text === chip.text)
        return { label: label?.box, near: chip?.near, stub: chip?.stub, pill: chip && [chip.x, chip.y, chip.w, chip.h], card: chip && window.__zb.cardRect(chip.near) }
      })
      // A stub's pill runs 6 px past its label's ink on the right and 2 below it; a docked chip lies wholly outside the card.
      const right = r.card && r.label ? r.card[0] + r.card[2] - (r.label[0] + r.label[2] + 6) : -1, below = r.card && r.label ? r.card[1] + r.card[3] - (r.label[1] + r.label[3] + 2) : -1
      const outside = !!r.pill && !!r.card && (r.pill[0] >= r.card[0] + r.card[2] || r.pill[0] + r.pill[2] <= r.card[0] || r.pill[1] >= r.card[1] + r.card[3] || r.pill[1] + r.pill[3] <= r.card[1])
      check(`R15 F3 390 ${q}: the queue's link keeps 8 px off its card's border, right and below, as a stub, or docks outside the card`, r.near === 'i:sync-queue' && (r.stub ? right >= 7.5 && below >= 7.5 : outside), `${r.near} ${r.stub ? 'stub' : 'docked'}; ${right.toFixed(1)} px right, ${below.toFixed(1)} px below`)
      if (q === '?in=i:e-sync') await shot15(p, 'F3-390-sync')
      await p.context().close()
    }
  }
  // ======== end round fifteen faces

  // ======== Round sixteen camera (council C1-C5): every way of moving (the minimap, the wheel, a drag) ends somewhere
  // true: a place with something readable on it, a selection that belongs to it, and a hint that tells the truth.
  {
    const rest16 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V16 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const go16 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest16(p) }
    const open16 = async (size, q = '') => {
      const [viewport, opt] = V16[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go16(p, q)
      return p
    }
    const shot16 = (p, name) => p.screenshot({ path: `${SHOTS}/R16C-${name.replace(/\W+/g, '-')}.png` })
    const look16 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', depth: window.__zb.here().length, sel: window.__zb.selected(), z: window.__zb.zoom(), url: decodeURIComponent(location.search), log: document.getElementById('log-title').textContent, title: document.querySelector('#details .title')?.textContent ?? '', back: !document.getElementById('btn-back').disabled }))
    /**
     * Page point on the minimap of a card's centre (an id), of a share of the minimap ([fx, fy]), or ('black') of the
     * black between products nearest its lower right corner, 6 px or more from every product, as the minimap draws the world.
     */
    const mini16 = (p, at) => p.evaluate(at => {
      const m = document.getElementById('minimap').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(), v = window.__zb.view()
      if (Array.isArray(at)) return [m.left + m.width * at[0], m.top + m.height * at[1]]
      const toW = r => [v.x + (r[0] - s.width / 2) / v.z, v.y + (r[1] - s.height / 2) / v.z, r[2] / v.z, r[3] / v.z]
      const w = toW(window.__zb.cardRect('')), k = Math.min((m.width - 12) / w[2], (m.height - 12) / w[3])
      const ox = (m.width - w[2] * k) / 2, oy = (m.height - w[3] * k) / 2
      const onMini = c => [m.left + ox + (c[0] - w[0]) * k, m.top + oy + (c[1] - w[1]) * k, c[2] * k, c[3] * k]
      if (at === 'black') {
        const products = window.__zb.children('').map(c => onMini(toW(window.__zb.cardRect(c.id))))
        const pts = []
        for (let x = m.left + ox + 2; x <= m.left + m.width - ox - 2; x += 2) for (let y = m.top + oy + 2; y <= m.top + m.height - oy - 2; y += 2) pts.push([x, y])
        return pts.filter(([x, y]) => products.every(r => x < r[0] - 6 || y < r[1] - 6 || x > r[0] + r[2] + 6 || y > r[1] + r[3] + 6)).sort((a, b) => b[0] + b[1] - a[0] - a[1])[0] ?? null
      }
      const c = onMini(toW(window.__zb.cardRect(at)))
      return [c[0] + c[2] / 2, c[1] + c[3] / 2]
    }, at)
    /** The share of the stage card faces and open cards' bands cover, and the names drawn whole and readable on it (round fifteen C4's measure). */
    const rested16 = p => p.evaluate(() => {
      const c = document.getElementById('canvas').getBoundingClientRect(), W = c.width, H = Math.min(c.height, innerHeight - c.top)
      const boxes = [...window.__zbCards().map(k => k.box), ...window.__zbBands().map(k => k.box)]
      let hit = 0
      const nx = Math.ceil(W / 2), ny = Math.ceil(H / 2); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = ((i + 0.5) * W) / nx, y = ((j + 0.5) * H) / ny; if (boxes.some(r => x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3])) hit++ }
      const names = window.__zbText().filter(l => /^(title|otitle|htitle|tsticky|hsticky)$/.test(l.role) && l.alpha > 0.5 && l.px >= l.floor - 0.01 && l.box[0] >= -0.5 && l.box[1] >= -0.5 && l.box[0] + l.box[2] <= W + 0.5 && l.box[1] + l.box[3] <= H + 0.5).length
      return { cover: hit / (nx * ny), names }
    })
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // C1: with Harbor's queue selected, a click on Ledgerly's This month in the minimap, or a drag of the view there let
    // go, lands in Ledgerly with nothing of Harbor's selected: Details, Changes and the address are Ledgerly's, a reload
    // of the address opens the same, and Back climbs out of Ledgerly, never back down into the queue (round twenty N1: a
    // minimap move drops the visits at or below where it lands) (1440 and 1920: Changes said Harbor Notes and Rename
    // edited the queue while the map showed Ledgerly).
    for (const size of ['d1440', 'd1920']) {
      for (const how of ['click', 'drag']) {
        const p = await open16(size, '?in=i:e-sync&at=i:sync-queue')
        const to = await mini16(p, 'h:ledgerly:month')
        if (how === 'click') await p.mouse.click(...to)
        else { const from = await mini16(p, 'i:sync-queue'); await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps: 12 }); await p.mouse.up() }
        await p.waitForTimeout(300); await rest16(p); await p.waitForTimeout(700); await rest16(p)
        const a = await look16(p)
        const inLedgerly = await p.evaluate(a => { let k = a.here; while (window.__zbParent(k)) k = window.__zbParent(k); return k === 'p:ledgerly' }, a)
        const owns = !a.sel || await p.evaluate(a => { for (let k = a.sel; k; k = window.__zbParent(k)) if (k === a.here) return true; return false }, a)
        await shot16(p, `C1-${size}-${how}`)
        const fresh = await open16(size, a.url), b = await look16(fresh)
        await fresh.context().close()
        await p.locator('#btn-back').click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(300); await rest16(p)
        const back = await look16(p)
        check(`R16 C1 ${size}: a minimap ${how} from Harbor's queue to Ledgerly's This month leaves nothing of Harbor's selected; Details, Changes, the address and a reload are Ledgerly's, and Back climbs within Ledgerly, never back to the queue`, inLedgerly && owns && a.sel !== 'i:sync-queue' && a.log === 'Changes in Ledgerly' && !a.url.includes('sync-queue') && b.here === a.here && b.sel === a.sel && back.depth < a.depth && /ledgerly/.test(back.here) && back.sel !== 'i:sync-queue', `${JSON.stringify(a)} reload ${JSON.stringify(b)} back ${JSON.stringify(back)}`)
        await p.context().close()
      }
    }

    // C2: from Harbor's This week, a click on the minimap's black (its empty lower right) moves nothing; a drag of the
    // view into it, or off the minimap, let go, rests with cards over 15% of the stage or more, a name whole, a place
    // inside a product, and Back to This week (1440 and 1920: no card, band or name, the crumb Portfolio, Back disabled).
    for (const size of ['d1440', 'd1920']) {
      const p = await open16(size, '?in=h:harbor:week')
      const was = await look16(p)
      const found = await mini16(p, 'black'), black = found ?? await mini16(p, [0.74, 0.72])
      await p.mouse.click(...black); await p.waitForTimeout(300); await rest16(p)
      const a = await look16(p)
      check(`R16 C2 ${size}: a click on the minimap's black between products moves nothing`, !!found && a.here === was.here && Math.abs(a.z / was.z - 1) < 1e-3 && a.url === was.url, `${JSON.stringify(was)} -> ${JSON.stringify(a)}`)
      for (const [name, end] of [['into its black', black], ['off the minimap', await mini16(p, [1.22, 0.65])]]) {
        await go16(p, '?in=h:harbor:week')
        await p.mouse.move(...(await mini16(p, [0.32, 0.3]))); await p.mouse.down(); await p.mouse.move(...end, { steps: 18 }); await p.mouse.up()
        await p.waitForTimeout(300); await rest16(p); await p.waitForTimeout(700); await rest16(p)
        const v = await look16(p), r = await rested16(p)
        await shot16(p, `C2-${size}-drag-${name}`)
        await p.locator('#btn-back').click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(300); await rest16(p)
        const back = await look16(p)
        check(`R16 C2 ${size}: a minimap drag ${name} let go rests on cards (15% of the stage or more), a whole name and a place in a product; Back climbs from there, never back to This week`, r.cover >= 0.15 && r.names > 0 && v.here !== '' && v.back && back.depth < v.depth && back.here !== 'h:harbor:week', `${JSON.stringify(v)} ${JSON.stringify(r)} back ${JSON.stringify(back)}`)
      }
      await p.context().close()
    }

    // C3: a wheel notch that holds says why truly and moves nothing first. At a column's or a product's landing, over the
    // black margin or above the band, it holds at the very zoom and says to point at a card (1440 This week's margin said
    // "Nothing further in here"; Harbor's landing went 3.938 to 4.156 first, 1920 5.33 to 6.06); at an item's landing the
    // margin says there is nothing further. Page points as the council measured them.
    const notch16 = async (p, x, y) => {
      await p.evaluate(() => { window.__said16 = []; const n = document.getElementById('notice'); n.hidden = true; new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said16.push(n.textContent) }).observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
      await p.mouse.move(x, y)
      const z0 = await p.evaluate(() => window.__zb.zoom()), here0 = (await look16(p)).here
      await p.mouse.wheel(0, -240)
      let most = z0
      for (let i = 0; i < 14; i++) { most = Math.max(most, await p.evaluate(() => window.__zb.zoom())); await p.waitForTimeout(40) }
      await rest16(p)
      const a = await look16(p)
      return { z0, most, z: a.z, here0, here: a.here, said: await p.evaluate(() => window.__said16.join(' | ')) }
    }
    for (const [size, q, pts, words] of [
      ['d1440', '?in=h:harbor:week', [[53, 476], [3, 476]], 'Point at a card'], ['d1920', '?in=h:harbor:week', [[77, 566]], 'Point at a card'],
      ['d1440', '?in=p:harbor', [[315, 94], [21, 476]], 'Point at a card'], ['d1920', '?in=p:harbor', [[21, 566], [400, 100]], 'Point at a card'],
      ['d1440', '?in=i:sync-queue', [[3, 476]], 'Nothing further'],
      ['z200', '?in=p:harbor', [[0.5, 0.03], [0.03, 0.5]], 'Point at a card'], ['z200', '?in=i:sync-queue', [[0.5, 0.03], [0.375, 0.5]], 'Nothing further'],
    ]) {
      const p = await open16(size, q), bad = []
      for (const [x, y] of pts) {
        await go16(p, q)
        // Shares of the map where under 1 (200%: its toolbar's height varies), else page points.
        const box = await p.locator('#canvas').boundingBox(), seen = Math.min(box.height, V16[size][0].height - box.y)
        const n = await notch16(p, x < 1 ? box.x + box.width * x : x, y < 1 ? box.y + seen * y : y)
        if (n.most > n.z0 * 1.001 || Math.abs(n.z / n.z0 - 1) > 1e-3 || n.here !== n.here0 || !n.said.startsWith(words)) bad.push(`(${x},${y}): ${JSON.stringify(n)}`)
      }
      check(`R16 C3 ${size} ${q}: a notch in over the margin holds at its zoom, never zooming first, and says "${words}…"`, !bad.length, bad.join(' | '))
      await shot16(p, `C3-${size}-${q}`)
      await p.context().close()
    }

    // C3: a notch over a card's padding, 3 px outside its edge inside its column, is a notch over the card: it goes in as
    // over the card's middle (1440 This week's landing held silently 1 px off "Sync you can trust").
    for (const size of ['d1440', 'd1920']) {
      const p = await open16(size, '?in=h:harbor:week'), box = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('i:e-sync'))
      const n = await notch16(p, box.x + r[0] - 3, box.y + r[1] + r[3] / 2)
      check(`R16 C3 ${size}: a notch 3 px off "Sync you can trust", in This week's padding, zooms in as over the card`, n.z > n.z0 * 1.1 && !n.said, JSON.stringify(n))
      await p.context().close()
    }

    // C4: a drag never names a card it does not show whole: after each seeded flick the place is a product or a column, an
    // epic or an item only where its face covers half the stage, never two levels deeper than before (320 Harbor: a flick
    // named "Stop the white flash…" at z 1.25 with three equal week cards on the map). The seed is where 1920's drags left
    // it: those passed on the base build in one run of two, so they proved nothing and are gone.
    {
      const placed16 = p => p.evaluate(() => {
        const c = document.querySelector('#canvas').getBoundingClientRect(), W = c.width, Hh = Math.min(c.height, innerHeight - c.top)
        const here = window.__zb.here(), last = here.at(-1) ?? ''
        const cover = id => { const r = window.__zb.cardRect(id); return r ? (Math.max(0, Math.min(W, r[0] + r[2]) - Math.max(0, r[0])) * Math.max(0, Math.min(Hh, r[1] + r[3]) - Math.max(0, r[1]))) / (W * Hh) : 0 }
        return { z: window.__zb.zoom(), here: last, depth: here.length, kind: last.startsWith('i:') ? 'card' : last.startsWith('h:') ? 'column' : last ? 'product' : 'portfolio', cover: cover(last) }
      })
      let seed = 1366096640
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      for (const [size, qs] of [['p320', ['?in=p:harbor', '?in=h:harbor:week']]]) {
        const p = await open16(size), bad = []
        const cdp = await p.context().newCDPSession(p)
        const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
        for (const q of qs) {
          await go16(p, q)
          let prev = await placed16(p)
          for (let k = 0; k < 8; k++) {
            const dx = Math.round((rnd() - 0.5) * 290), dy = Math.round((rnd() - 0.5) * 430), ms = 60 + rnd() * 200
            await t('touchStart', 160, 250); for (let s = 1; s <= 8; s++) { await t('touchMove', 160 + (dx * s) / 8, 250 + (dy * s) / 8); await p.waitForTimeout(ms / 8) } await t('touchEnd')
            await p.waitForTimeout(300); await rest16(p); await p.waitForTimeout(800); await rest16(p)
            const s = await placed16(p), why = []
            if (s.depth > prev.depth + 1) why.push('two levels deeper')
            const up = await p.evaluate(([from, to]) => { for (let k = from; k; k = window.__zbParent(k)) if (k === to) return true; return false }, [prev.here, s.here])
            if (s.kind === 'card' && s.here !== prev.here && !up && s.cover < 0.5) why.push(`a card covering ${Math.round(s.cover * 100)}%`)
            if (why.length) { bad.push(`${q} drag ${k}: ${prev.here} -> ${s.here} (${why.join(', ')})`); if (bad.length <= 2) await shot16(p, `C4-${size}-${q}-${k}`) }
            prev = s
          }
        }
        check(`R16 C4 ${size}: after every seeded drag the place is a product or a column, a card only over half the stage, never two levels deeper`, !bad.length, bad.slice(0, 5).join(' | '))
        await p.context().close()
      }
    }

    // C5: on a phone's portfolio a drag or a flick comes to rest with product cards over half the map, as before it
    // (390: a drag of -200,-200 rested 70% black; the fill counted the products as no cards).
    for (const size of ['p390', 'p320']) {
      const bad = []
      for (const [dx, dy] of [[-200, -200], [200, 200], [-150, 250]]) {
        const p = await open16(size), cdp = await p.context().newCDPSession(p)
        const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
        const cover = () => p.evaluate(() => {
          const c = document.getElementById('canvas').getBoundingClientRect(), W = c.width, H = Math.min(c.height, innerHeight - c.top)
          const boxes = window.__zb.children('').map(k => window.__zb.cardRect(k.id))
          let hit = 0
          const nx = Math.ceil(W / 2), ny = Math.ceil(H / 2); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = ((i + 0.5) * W) / nx, y = ((j + 0.5) * H) / ny; if (boxes.some(r => x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3])) hit++ }
          return hit / (nx * ny)
        })
        const before = await cover()
        await t('touchStart', 160, 400); for (let k = 1; k <= 10; k++) { await t('touchMove', 160 + (dx * k) / 10, 400 + (dy * k) / 10); await p.waitForTimeout(30) } await p.waitForTimeout(200); await t('touchEnd')
        await p.waitForTimeout(300); await rest16(p); await p.waitForTimeout(900); await rest16(p)
        const after = await cover(), here = (await look16(p)).here
        if (after < 0.5 || here !== '') bad.push(`${dx},${dy}: ${Math.round(before * 100)}% -> ${Math.round(after * 100)}% in "${here}"`)
        await shot16(p, `C5-${size}-${dx}-${dy}`)
        await p.context().close()
      }
      check(`R16 C5 ${size}: a drag on the portfolio rests with product cards over half the map`, !bad.length, bad.join(' | '))
    }
  }
  // ======== end Round sixteen camera

  // ======== Round sixteen faces (council F1-F4): nothing on the map is an empty outline, a cut band names itself at a
  // size its slab warrants, only what is painted keeps chips off, and lines and the first-visit line keep clear.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes16 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open16 = async (size, q = '', welcomed = true) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes16[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      if (welcomed) await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const rest16 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(1200); await p.waitForFunction(() => window.__zb.settled()) }
    const shot16 = (p, name) => p.screenshot({ path: `${SHOTS}/R16-${name}.png` })

    // F1: a card the map's edge leaves too little of to name (a peek) carries its type's icon in the part that shows, or where
    // that has no room is only a faint tint with no edge: never an empty outline (1440 week: Later's 33 px sliver drew four
    // blank rounded boxes, read as loading).
    for (const [size, q] of [['d1440', '?in=h:harbor:week'], ['d1440', '?in=h:atlas-payments:2027-Q3'], ['d1920', '?in=h:atlas-payments:2027-Q3']]) {
      const p = await open16(size, q)
      const r = await p.evaluate(() => {
        const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight, icons = window.__zbIcons()
        return window.__zbCards().filter(c => c.peek).map(c => {
          const [x, y, w, h] = c.box, v = [Math.max(0, x), Math.max(0, y), Math.min(W, x + w), Math.min(H, y + h)]
          const icon = icons.find(([ix, iy, iw, ih]) => ix >= v[0] - 0.5 && iy >= v[1] - 0.5 && ix + iw <= v[2] + 0.5 && iy + ih <= v[3] + 0.5 && iw >= 11.5)
          return `${c.id} ${c.peek === 'icon' && icon ? 'icon' : c.peek === 'tint' && !icon ? 'tint' : 'bare'}`
        })
      })
      const later = q === '?in=h:harbor:week' ? r.filter(c => /^i:(e-share|accounts|shortcuts) icon$/.test(c)).length : 3
      check(`R16 F1 ${size} ${q}: every peek at the map's edge carries its 12 px type icon in the part that shows, or is a tint with no edge: none an empty outline`, r.some(c => c.endsWith(' icon')) && r.every(c => !c.endsWith(' bare')) && later === 3, JSON.stringify(r))
      if (q === '?in=h:harbor:week') await shot16(p, 'F1-1440-week')
      await p.context().close()
    }
    // F1: a cut card named by its pinned label leads it with its type's icon, as its face's name does (1440's cut This month
    // after a re-rest: large boxes with a 12 px word in the corner).
    {
      const p = await open16('z200', '?in=h:harbor:week')
      const r = await p.evaluate(() => {
        const icons = window.__zbIcons()
        return window.__zbText().filter(t => t.role === 'tsticky' && t.alpha > 0.5).map(t => {
          const led = icons.some(([ix, iy, iw, ih]) => ix + iw <= t.box[0] + 0.5 && ix + iw >= t.box[0] - 12 && iy < t.box[1] + t.box[3] && iy + ih > t.box[1])
          return `${t.id} ${led ? 'led' : 'bare'}`
        })
      })
      check('R16 F1 200% This week: each cut neighbour card\'s pinned label leads with its type icon', r.length >= 2 && r.every(c => c.endsWith(' led')), JSON.stringify(r))
      await shot16(p, 'F1-200-week')
      await p.context().close()
    }

    // F2: a band the map cuts, or a frame strip, taller than a landing's 48 px strip after a drag names itself in step with
    // it, up to its name's size and 22 px (1920 Done: a 398 px slab said "Done" at 13 px); a landing's strip stays at 13.
    // Where the drag leaves the item under half the stage, the band's card is the place (round seventeen D2) and its band
    // names it as the place's own title.
    for (const [size, q, id, dy] of [['d1920', '?in=i:it-paym-e0-0', 'd:atlas-payments', 350], ['d1440', '?in=i:sync-queue', 'i:e-sync', 300]]) {
      const p = await open16(size, q)
      const label = () => p.evaluate(i => {
        const H = document.getElementById('stage').clientHeight, b = window.__zbBands().find(x => x.id === i), t = window.__zbText().find(x => x.id === i && ['hparent', 'hsticky', 'htitle'].includes(x.role) && x.alpha > 0.5)
        return { shown: b ? Math.round(Math.min(H, b.box[1] + b.box[3]) - Math.max(0, b.box[1])) : 0, px: t ? +t.px.toFixed(1) : 0 }
      }, id)
      const at = await label(), box = await p.locator('#canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2
      // Read while the drag holds there: let go, a drag from an open item rests on an item's or its epic's landing (round
      // twenty M3), where no band is cut.
      await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy + dy / 2, { steps: 5 }); await p.mouse.move(cx, cy + dy, { steps: 5 })
      await p.waitForTimeout(600)
      const after = await label()
      await p.mouse.up(); await rest16(p)
      check(`R16 F2 ${size} ${q}: ${id}'s strip says its name at 13 px on the landing and at 22 px once a drag shows 150 px or more of it`, at.px === 13 && after.shown >= 150 && after.px >= 21.9, JSON.stringify({ landing: at, dragged: after }))
      if (size === 'd1920') await shot16(p, 'F2-1920-done')
      await p.context().close()
    }

    // F3: only painted bands and borders keep chips off: a 320 item whose epic's strip is too thin to draw docks both its
    // chips whole ("blocks: Merge edits…" fell back to a "+1 link" stub under the unpainted strip).
    {
      const p = await open16('p320', '?in=i:sync-queue&at=i:sync-queue')
      const chips = await p.evaluate(() => window.__zbChips().map(c => ({ id: c.id, stub: c.stub, text: c.text })))
      check('R16 F3 320 selected queue: both its links are named in whole chips, no "+1 link" stub', chips.length === 2 && chips.every(c => !c.stub && c.text.startsWith('blocks: ')), JSON.stringify(chips))
      await shot16(p, 'F3-320-item')
      await p.context().close()
    }

    // F4: a wide map's link keeps its runs along the map's side 24 px off it (1440 epic landing: the queue's amber line ran 9
    // px from the Details panel); the phone's first-visit line keeps 12 px over the first row of cards (390: 4 px).
    for (const size of ['d1440', 'd1920']) {
      const p = await open16(size, '?in=i:e-sync&at=i:e-sync')
      const near = await p.evaluate(() => {
        const W = document.getElementById('stage').clientWidth, out = []
        for (const e of window.__zbEdges()) for (const part of e.drawn) for (let k = 0; k + 3 < part.length; k += 2) {
          const x = part[k]
          if (x === part[k + 2] && ((x > 0.5 && x < 24 - 0.5) || (x < W - 0.5 && x > W - 24 + 0.5))) out.push(`${e.s}>${e.t} x ${Math.round(x)} of ${W}`)
        }
        return { out, n: window.__zbEdges().filter(e => e.drawn.length).length }
      })
      if (size === 'd1440') await shot16(p, 'F4-1440-epic')
      // Dragged down, the run would meet the map buttons in that margin: it stays where it was, never moved under them (at
      // 1920 it ran on under them, round seventeen F3).
      const box = await p.locator('#canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2
      await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy + 170, { steps: 5 }); await p.mouse.move(cx, cy + 340, { steps: 5 }); await p.mouse.up()
      await rest16(p)
      const under = await p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect(), o = document.getElementById('zoomctl').getBoundingClientRect()
        const [ox, oy, ow, oh] = [o.left - s.left, o.top - s.top, o.width, o.height], out = []
        for (const e of window.__zbEdges()) for (const part of e.drawn) for (let k = 0; k + 3 < part.length; k += 2) {
          const [x0, y0, x1, y1] = part.slice(k, k + 4)
          if (Math.max(x0, x1) >= ox && Math.min(x0, x1) <= ox + ow && Math.max(y0, y1) >= oy && Math.min(y0, y1) <= oy + oh) out.push(`${e.s}>${e.t} ${[x0, y0, x1, y1].map(Math.round)}`)
        }
        return out
      })
      check(`R16 F4 ${size} Sync epic landing: no link runs along the map's side within 24 px of it, nor runs under the map buttons once dragged`, near.n >= 2 && near.out.length === 0 && under.length === 0, JSON.stringify({ ...near, under }))
      await p.context().close()
    }
    {
      const p = await open16('p390', '', false)
      const r = await p.evaluate(() => {
        const w = document.getElementById('welcome'), s = document.getElementById('stage').getBoundingClientRect(), b = w.getBoundingClientRect()
        const under = window.__zbCards().filter(c => c.id.startsWith('p:') && c.box[0] < b.right - s.left && c.box[0] + c.box[2] > b.left - s.left)
        return { shown: !w.hidden && b.height > 0, gap: +(Math.min(...under.map(c => c.box[1])) - (b.bottom - s.top)).toFixed(1), px: parseFloat(getComputedStyle(w).fontSize) }
      })
      check('R16 F4 390 first visit: the gesture line keeps 12 px or more over the first row of products, at 12 px', r.shown && r.gap >= 12 && r.px >= 12, JSON.stringify(r))
      await shot16(p, 'F4-390-welcome')
      await p.context().close()
    }
  }
  // ======== end round sixteen faces

  // ======== Round sixteen notices (council N1-N4): a name cut for its room is cut at whole words, "…" standing for three
  // words or more, the new name of a rename whole where it fits; every route that focuses a row of Details keeps the card's
  // heading pinned over it; a phone's crumbs keep the place's name whole before any parent's.
  {
    const rest16 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V16 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open16 = async (size, q = '') => {
      const [viewport, opt] = V16[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest16(p)
      return p
    }
    const shot16 = (p, name) => p.screenshot({ path: `${SHOTS}/R16N-${name.replace(/\W+/g, '-')}.png` })
    const harbor16 = () => api('/api/products/harbor')
    const post16 = async ops => (await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r16-notices', reason: 'Round sixteen notices check', ops }) })).seq
    const undo16 = seq => api(`/api/products/harbor/changes/${seq}/undo`, { method: 'POST' })
    const upd16 = (id, before, after) => ({ op: 'item.update', id, before, after })
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const DARK16 = 'Stop the white flash of the dark theme at launch', START16 = 'Stop the white flash of the dark theme at start', TABLETS16 = `${DARK16} on older Android tablets`, SHORT16 = 'Stop the white flash at launch'
    const AIR16 = 'Keep the last confirmed offline export available after the device restarts in airplane-mode sessions', LOW16 = 'Keep the last confirmed offline export available after the device restarts in low-battery sessions'
    const words16 = s => s.trim().split(/\s+/u).filter(Boolean)
    // A name as shown says its whole name honestly: whole words of it in order, each "…" for three of its words or more,
    // none left out where no "…" stands; or, with no "…", a run of its whole words (the words a rename changed).
    const honest16 = (shown, full) => {
      const W = words16(full), frags = shown.split('…').map(words16)
      if (!shown.includes('…')) { const f = words16(shown); return f.length > 0 && W.some((_, s) => s + f.length <= W.length && f.every((w, k) => W[s + k] === w)) }
      let at = 0
      for (let i = 0; i < frags.length; i++) {
        const f = frags[i]
        if (!f.length) continue
        let j = -1
        for (let s = at; s + f.length <= W.length && j < 0; s++) if (f.every((w, k) => W[s + k] === w)) j = s
        if (j < 0 || (i === 0 && j !== 0) || (i > 0 && j - at < 3)) return false
        at = j + f.length
      }
      return shown.endsWith('…') ? W.length - at >= 3 : at === W.length
    }
    const note16 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).then(() => p.evaluate(() => {
      const w = document.querySelector('#undo-note .what'), line = parseFloat(getComputedStyle(w).lineHeight) || 20, wraps = getComputedStyle(w).whiteSpace !== 'nowrap'
      return { text: w.textContent, names: [...w.querySelectorAll('.t')].map(t => ({ shown: t.textContent, full: t.dataset.full })), label: document.querySelector('#undo-note button').getAttribute('aria-label'), fits: wraps ? w.scrollHeight <= w.clientHeight + 1 && w.scrollHeight <= line * (innerWidth < 700 ? 3 : 2) + 1 : w.scrollWidth <= w.clientWidth + 0.5 }
    })).catch(() => null)
    /** Every name the notice shows is honest, the old name (its first) keeps the first two words of its whole name. */
    const named16 = n => !!n && n.fits && n.names.length > 0 && n.names.every(t => honest16(t.shown, t.full)) && n.names[0].shown.startsWith(words16(n.names[0].full).slice(0, 2).join(' '))

    // N1: a rename after a 78-character shared start, made at 320 and undone and redone: the notice keeps the name's first
    // words and both words that changed, whole ('Renamed "…airplane-mode sess…" to "…low-battery sessio…"').
    {
      const EXPORT = (await harbor16()).items.find(i => i.id === 'export-menu').title
      const setup = await post16([upd16('export-menu', { title: EXPORT }, { title: AIR16 })])
      const p = await open16('p320', '?in=h:harbor:week&at=i:export-menu'), before = (await harbor16()).changes.at(-1).seq
      await p.locator('#sheet-grip').click(); await rest16(p)
      await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(LOW16)
      await p.keyboard.press('Enter'); await rest16(p)
      const said = []
      for (const step of ['did', 'Undo', 'Redo']) {
        if (step !== 'did') { await p.locator('#undo-note button').click(); await p.waitForTimeout(400); await p.waitForFunction(w => document.querySelector('#undo-note .what')?.textContent.startsWith(w), step === 'Undo' ? 'Undone' : 'Redone'); await rest16(p) }
        said.push(await note16(p))
        await shot16(p, `N1-320-air-${step}`)
      }
      check('R16 N1 320: a rename after a long shared start keeps the name\'s first words ("Keep the") and both changed words whole, in Rename, Undo and Redo, each cut at whole words', said.every(n => named16(n) && /(^|[\s"])airplane-mode([\s"…]|$)/u.test(n.text) && /(^|[\s"])low-battery([\s"…]|$)/u.test(n.text) && n.label.includes(AIR16) && n.label.includes(LOW16)), said.map(n => n?.text).join(' | '))
      const now = (await harbor16()).changes.at(-1).seq
      if ((now - before) % 2) await undo16(now)
      await p.context().close(); await undo16(setup)
    }
    // N1: your own rename at 390 to a shorter name that fits: the new name is shown whole, the old one cut first ('…to
    // "…at launch"'); at 320, 200% and 1440 too wherever it fits beside a cut of the old one.
    {
      const out = []
      for (const size of ['p390', 'p320', 'z200', 'd1440']) {
        const p = await open16(size, '?in=h:harbor:week&at=i:dark-flash')
        if (size.startsWith('p')) { await p.locator('#sheet-grip').click(); await rest16(p) }
        await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(SHORT16)
        await p.keyboard.press('Enter'); const n = await note16(p); await rest16(p)
        out.push({ size, ok: named16(n) && n.names.length === 2 && n.names[1].shown === SHORT16, text: n?.text })
        await shot16(p, `N1-${size}-own-rename`)
        await undo16((await harbor16()).changes.at(-1).seq); await p.context().close()
      }
      check('R16 N1 390, 320, 200%, 1440: your rename to a name that fits shows the new name whole, the old one cut at whole words keeping its first words', out.every(o => o.ok), out.map(o => `${o.size}: ${o.text}`).join(' | '))
    }
    // N1: a groomer's renames seen at 320 and 390 (words added; one word changed) and from Ledgerly at 1440 and 1920: every
    // name cut at whole words, its first words kept ('"…launch" to "…launch on o…"'; 1440 '"… dark theme … launch"').
    {
      const out = []
      for (const [size, q, to] of [['p320', '?in=h:harbor:week', TABLETS16], ['p320', '?in=h:harbor:week', START16], ['p390', '?in=h:harbor:week', TABLETS16], ['p390', '?in=p:ledgerly', START16], ['d1440', '?in=p:ledgerly', START16], ['d1920', '?in=p:ledgerly', START16], ['z200', '?in=p:ledgerly', TABLETS16]]) {
        const p = await open16(size, q)
        const seq = await post16([upd16('dark-flash', { title: DARK16 }, { title: to })])
        await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 }).catch(() => {})
        const n = await note16(p)
        out.push({ size, ok: named16(n) && n.label.includes(`"${DARK16}" to "${to}"`), text: n?.text })
        await shot16(p, `N1-${size}-groomer-${to === START16 ? 'start' : 'tablets'}`)
        await undo16(seq); await p.context().close()
      }
      check('R16 N1 320, 390, 200%, 1440, 1920: a groomer\'s rename notice cuts its names only at whole words, "…" for three words or more, the card\'s first words kept', out.every(o => o.ok), out.map(o => `${o.size}: ${o.text}`).join(' | '))
    }
    // N1: a move's notice at 320 and 390 cuts the card's name at whole words ('…dark theme at lau…" to Later').
    {
      const out = []
      for (const size of ['p320', 'p390']) {
        const p = await open16(size, '?in=h:harbor:week&at=i:dark-flash')
        await p.locator('#sheet-grip').click(); await rest16(p)
        await p.locator('#details select[data-act="move"]').selectOption('later'); const n = await note16(p); await rest16(p)
        out.push({ size, ok: named16(n) && n.text.endsWith('" to Later'), text: n?.text })
        await shot16(p, `N1-${size}-move`)
        await undo16((await harbor16()).changes.at(-1).seq); await p.context().close()
      }
      check('R16 N1 320, 390: a move\'s notice cuts the card\'s name at whole words and says where it went', out.every(o => o.ok), out.map(o => `${o.size}: ${o.text}`).join(' | '))
    }

    // N2: the change log says a rename as 'renamed to "…"', the card named by its old name cut at whole words, the added
    // words marked ("Stop the white flash of the dark th…: title …theme at launch [on older Android tablets]").
    {
      const p = await open16('d1440', '?in=p:harbor')
      const seq = await post16([upd16('dark-flash', { title: DARK16 }, { title: TABLETS16 })])
      await p.locator(`#log li[data-seq="${seq}"]`).waitFor({ timeout: 5000 }).catch(() => {})
      const r = await p.evaluate(s => { const li = document.querySelector(`#log li[data-seq="${s}"] .diff li`); return li ? { text: li.textContent, ins: [...li.querySelectorAll('ins')].map(e => e.textContent) } : null }, seq)
      const m = r?.text.match(/^(.*): renamed to "(.*)"$/u)
      await shot16(p, 'N2-1440-log-rename')
      check('R16 N2 1440: a rename\'s log row reads \'<old name cut at whole words>: renamed to "…"\' with the added words marked', !!m && honest16(m[1], DARK16) && m[2].endsWith('at launch on older Android tablets') && r.ins.join('').trim() === 'on older Android tablets', JSON.stringify(r))
      await undo16(seq); await p.context().close()
    }

    // N3: a quote search focuses the quote under the card's heading pinned whole at the panel's top, no field cut under it,
    // the quote whole above the fade (1440: the heading cut 5 px under the panel's top; 200% and 390: scrolled away, "Epic"
    // or a link 4 px under the tabs); at 320 the pinned heading takes two lines, "Persist the unsent edit queue to disk" whole.
    {
      const out = []
      for (const size of ['d1440', 'd1920', 'z200', 'p390', 'p320']) for (const q of ['only in memory', 'hidden three menus', 'fraud rules before']) {
        const p = await open16(size, '')
        if (size.startsWith('p')) await p.locator('#btn-search').tap(); else await p.keyboard.press('Control+k')
        await p.locator('#search input').fill(q); await p.waitForTimeout(300)
        if (size.startsWith('p')) await p.locator('[role=option]').first().tap(); else await p.keyboard.press('Enter')
        await rest16(p)
        const v = await p.evaluate(() => {
          const panel = document.getElementById('panel-details'), b = panel.getBoundingClientRect(), top = b.top + panel.clientTop
          const title = document.querySelector('#details h2.title'), t = title.getBoundingClientRect(), a = document.activeElement, f = a.getBoundingClientRect()
          const cut = [...document.querySelectorAll('#details > *')].filter(e => e !== title).map(e => e.getBoundingClientRect()).filter(r => r.top < t.bottom - 0.5 && r.bottom > t.bottom + 0.5).length
          const over = [0.2, 0.5, 0.8].every(k => document.elementFromPoint(t.left + 30, t.top + k * t.height)?.closest('h2.title') === title)
          return { focus: a.className, title: [Math.round(t.top), Math.round(t.bottom)], top: Math.round(top), clamped: title.scrollHeight > title.clientHeight + 1 || title.scrollWidth > title.clientWidth + 1, cut, over, quote: [Math.round(f.top), Math.round(f.bottom)], foot: Math.round(Math.min(innerHeight, b.bottom) - (panel.classList.contains('more-below') ? 44 : 0)) }
        })
        const ok = v.focus.includes('quote') && v.title[0] >= v.top - 0.5 && v.title[1] <= v.quote[0] + 0.5 && v.over && v.cut === 0 && v.quote[1] <= v.foot + 0.5 && !(size === 'p320' && q === 'only in memory' && v.clamped)
        out.push({ size, q, ok, v })
        if (q === 'only in memory') await shot16(p, `N3-${size}-quote-pinned`)
        await p.context().close()
      }
      check('R16 N3 1440, 1920, 200%, 390, 320: a quote search keeps the card\'s heading whole at the panel\'s top over the focused quote, no field cut under it, the quote above the fade; at 320 the queue\'s heading whole on two lines', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }

    // N4: a phone's crumbs give the place's name the room first: its parent folds to "…" before either name is cut (320 read
    // "… / Sync you c… / Merge edits from two devi…").
    {
      const out = []
      for (const [size, q] of [['p320', '?in=i:sync-merge'], ['p320', '?in=i:sync-queue'], ['p390', '?in=i:sync-queue'], ['p320', '?in=h:harbor:week'], ['p390', '?in=i:sync-merge']]) {
        const p = await open16(size, q)
        const c = await p.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].filter(e => e.getBoundingClientRect().width > 0).map(e => ({ name: e.textContent, folded: e.classList.contains('folded'), shown: e.classList.contains('folded') ? getComputedStyle(e, '::before').content : e.textContent, cut: e.scrollWidth > e.clientWidth + 0.5 })))
        out.push({ size, q, ok: c.length >= 1 && c.every(e => !e.cut) && !c.at(-1).folded, c })
        if (q === '?in=i:sync-merge') await shot16(p, `N4-${size}-crumbs`)
        await p.context().close()
      }
      check('R16 N4 320, 390: the crumbs show the place\'s name whole, its parent whole or folded to "…", never two cut names', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }
  }
  // ======== end round sixteen notices

  // ======== Round seventeen notices (council N1-N4): a notice never shows a form of its words that does not fit, a rename
  // reads 'renamed "…" to "…"' everywhere, using the room the stage has; the second citation keeps the card's heading on two
  // lines; a phone's map notices sit under the crumbs, off the map's cards, and the grip cuts a name at a word.
  {
    const rest17 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V17 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open17 = async (size, q = '') => {
      const [viewport, opt] = V17[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest17(p)
      return p
    }
    const shot17 = (p, name) => p.screenshot({ path: `${SHOTS}/R17N-${name.replace(/\W+/g, '-')}.png` })
    const harbor17 = () => api('/api/products/harbor')
    const post17 = async ops => (await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r17-notices', reason: 'renamed', ops }) })).seq
    const undo17 = seq => api(`/api/products/harbor/changes/${seq}/undo`, { method: 'POST' })
    const upd17 = (id, before, after) => ({ op: 'item.update', id, before, after })
    const DARK17 = (await harbor17()).items.find(i => i.id === 'dark-flash').title
    const TABLETS17 = `${DARK17} on older Android tablets`, STARTUP17 = DARK17.replace(/ launch$/u, ' startup')
    const words17 = s => s.trim().split(/\s+/u).filter(Boolean)
    // A name as shown says its whole name honestly: whole words of it in order, each "…" for three of its words or more.
    const honest17 = (shown, full) => {
      if (shown === full) return true
      const W = words17(full), frags = shown.split('…').map(words17)
      let at = 0
      for (let i = 0; i < frags.length; i++) {
        const f = frags[i]
        if (!f.length) { if (i === 0) at = -1; continue }
        let j = -1
        for (let s = Math.max(0, at); s + f.length <= W.length && j < 0; s++) if (f.every((w, k) => W[s + k] === w)) j = s
        if (j < 0 || (i === 0 && j !== 0) || (at < 0 ? j < 3 : i > 0 && j - at < 3)) return false
        at = j + f.length
      }
      return shown.endsWith('…') ? W.length - at >= 3 : at === W.length
    }
    /** The notice as shown: its words, its names, whether its box clips them, its lines, and where it sits on the stage. */
    const note17 = p => p.waitForFunction(() => !document.getElementById('undo-note').hidden, null, { timeout: 5000 }).then(() => p.evaluate(() => {
      const n = document.getElementById('undo-note'), w = n.querySelector('.what'), line = parseFloat(getComputedStyle(w).lineHeight) || 20
      const s = document.getElementById('stage').getBoundingClientRect(), b = n.getBoundingClientRect()
      const clear = ['#minimap', '#zoomctl'].every(sel => { const o = document.querySelector(sel).getBoundingClientRect(); return !o.width || o.left >= b.right || o.right <= b.left || o.top >= b.bottom || o.bottom <= b.top })
      return { text: w.textContent, names: [...w.querySelectorAll('.t')].map(t => ({ shown: t.textContent, full: t.dataset.full })), clipped: w.scrollHeight > w.clientHeight + 1 || w.scrollWidth > w.clientWidth + 0.5, lines: Math.round(w.scrollHeight / line), inStage: n.parentElement.id !== 'stage' || (b.left >= s.left - 0.5 && b.right <= s.right + 0.5 && b.bottom <= s.bottom + 0.5), wide: b.width / s.width, clear }
    })).catch(() => null)
    const sentence17 = /^Groomer renamed "[^"]+" to "[^"]+"( in Harbor Notes)?$/u

    // N1: a groomer's rename at 320 (seen from Ledgerly, "in Harbor Notes" after it), 390 and 200% shows a form of its words
    // its box holds whole: never two of four lines ('Groomer renamed "S…" to "Stop the white flash of the dark'); three
    // lines on a phone, two at 200% (round eighteen T2: 390 took two). N2: every one reads 'renamed "…" to "…"' (320 said '"Stop the…": + on older Android
    // tablets', 390 '"Stop the…": launch → start'), each name cut at whole words.
    {
      const out = []
      for (const [size, q, to] of [['p320', '?in=p:ledgerly', TABLETS17], ['p320', '?in=p:ledgerly', STARTUP17], ['p320', '?in=h:harbor:week', TABLETS17], ['p390', '?in=p:ledgerly', TABLETS17], ['p390', '?in=h:harbor:week', STARTUP17], ['z200', '?in=p:ledgerly', TABLETS17]]) {
        const p = await open17(size, q)
        const seq = await post17([upd17('dark-flash', { title: DARK17 }, { title: to })])
        await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 }).catch(() => {})
        const n = await note17(p)
        out.push({ size, q, ok: !!n && !n.clipped && n.lines <= (size.startsWith('p') ? 3 : 2) && sentence17.test(n.text) && n.names.length === 2 && n.names.every(t => honest17(t.shown, t.full)) && n.names[1].full === to, n })
        await shot17(p, `N1-${size}-${q}-${to === TABLETS17 ? 'tablets' : 'startup'}`)
        await undo17(seq); await p.context().close()
      }
      check('R17 N1 320, 390, 200%: a groomer\'s rename notice is never clipped (three lines on a phone, two at 200%) and reads \'Groomer renamed "…" to "…"\', its names cut at whole words', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok).map(o => [o.size, o.q, o.n])))
    }
    // N2: on a desktop a rename takes two lines between the minimap and the map buttons before a name is cut (round eighteen
    // T1, T3; 1440 said '"Stop the white flash of the dark…": + on older Android tablets' on a 1050 px stage): both names
    // whole where they fit so, else the new one whole; inside the stage, clear of the minimap and the map buttons.
    {
      const out = []
      // A groomer's rename seen from Ledgerly; your own rename (the log beside it, no groomer's notice) in Harbor.
      for (const [size, q, to, whole] of [['d1440', '?in=h:harbor:week&at=i:dark-flash', STARTUP17, 2], ['d1440', '?in=p:ledgerly', TABLETS17, 1], ['d1920', '?in=p:ledgerly', TABLETS17, 2], ['d1920', '?in=h:harbor:week&at=i:dark-flash', TABLETS17, 2]]) {
        const p = await open17(size, q), own = q.includes('&at=')
        let seq
        if (own) {
          await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(to)
          await p.keyboard.press('Enter'); await p.waitForFunction(() => document.querySelector('#undo-note [data-act="undo-note"]'), null, { timeout: 5000 }).catch(() => {})
          seq = (await harbor17()).changes.at(-1).seq
        } else {
          seq = await post17([upd17('dark-flash', { title: DARK17 }, { title: to })])
          await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 }).catch(() => {})
        }
        const n = await note17(p)
        const ok = !!n && !n.clipped && (own ? /^Renamed "[^"]+" to "[^"]+"$/u : sentence17).test(n.text) && n.names.length === 2 && n.names[1].shown === to && (whole === 1 || n.names[0].shown === DARK17) && honest17(n.names[0].shown, DARK17) && n.inStage && n.clear && n.wide <= 0.9 + 0.005
        out.push({ size, q, ok, n })
        await shot17(p, `N2-${size}-${q}-${to === TABLETS17 ? 'tablets' : 'startup'}`)
        await undo17(seq); await p.context().close()
      }
      check('R17 N2 1440, 1920: a groomer\'s rename notice says \'renamed "…" to "…"\' with the new name whole (both names where two lines hold them), clear of the minimap and the map buttons', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok).map(o => [o.size, o.q, o.n])))
    }
    // N2: the change log puts a rename's whole new name on a line of its own under '…: renamed to', the changed word marked
    // (1440 cut a 49-character name to '"…dark theme at launch → startup"' in a row it fitted).
    {
      const p = await open17('d1440', '?in=p:harbor')
      const seq = await post17([upd17('dark-flash', { title: DARK17 }, { title: STARTUP17 })])
      await p.locator(`#log li[data-seq="${seq}"]`).waitFor({ timeout: 5000 }).catch(() => {})
      const r = await p.evaluate(s => {
        const li = document.querySelector(`#log li[data-seq="${s}"] .diff li`), w = li?.querySelector('.whole')
        if (!w) return { text: li?.textContent ?? null }
        const lb = li.getBoundingClientRect(), wb = w.getBoundingClientRect(), line = parseFloat(getComputedStyle(w).lineHeight) || 16
        return { text: li.textContent, whole: w.textContent, ins: [...w.querySelectorAll('ins')].map(e => e.textContent.trim()), own: wb.top >= lb.top + line * 0.8, lines: Math.round(wb.height / line) }
      }, seq)
      await shot17(p, 'N2-1440-log-rename-whole')
      check('R17 N2 1440: a rename\'s log row says \'…: renamed to\' and the whole new name on a line of its own, the changed word marked', r.whole === `"${STARTUP17}"` && r.own && r.lines === 1 && r.ins.join() === 'startup' && /: renamed to "/u.test(r.text), JSON.stringify(r))
      await undo17(seq); await p.context().close()
    }

    // N3: the second of a card's two quotes, found by search, sits under the card's heading on two lines, whole, the quote
    // before it wholly out of sight above it (320: the heading fell to one line cut mid-word over half the first quote; 200%
    // cut it to one line for both quotes).
    {
      const out = []
      for (const size of ['p320', 'z200', 'p390']) for (const q of ['only in memory', 'before anything else touches sync']) {
        const p = await open17(size, '')
        if (size.startsWith('p')) await p.locator('#btn-search').tap(); else await p.keyboard.press('Control+k')
        await p.locator('#search input').fill(q); await p.waitForTimeout(300)
        if (size.startsWith('p')) await p.locator('[role=option]').first().tap(); else await p.keyboard.press('Enter')
        await rest17(p)
        const v = await p.evaluate(() => {
          const title = document.querySelector('#details h2.title'), t = title.getBoundingClientRect(), a = document.activeElement, f = a.getBoundingClientRect()
          const line = parseFloat(getComputedStyle(title).lineHeight), prev = a.closest('li')?.previousElementSibling?.getBoundingClientRect()
          return { focus: a.className, lines: Math.round((title.clientHeight - parseFloat(getComputedStyle(title).paddingTop) - parseFloat(getComputedStyle(title).paddingBottom)) / line), clamped: title.scrollHeight > title.clientHeight + 1 || title.scrollWidth > title.clientWidth + 1, title: Math.round(t.bottom), quote: Math.round(f.top), prev: prev ? [Math.round(prev.top), Math.round(prev.bottom)] : null }
        })
        out.push({ size, q, ok: v.focus.includes('quote') && v.lines === (size === 'p390' ? 1 : 2) && !v.clamped && v.quote >= v.title && (v.prev == null || v.prev[1] <= v.title + 0.5 || v.prev[0] >= v.title - 0.5), v })
        if (q.startsWith('before')) await shot17(p, `N3-${size}-second-quote`)
        await p.context().close()
      }
      check('R17 N3 320, 200%, 390: a quote search, first or second quote, keeps the card\'s heading whole (two lines at 320 and 200%, one at 390) over the quote, the quote before it wholly out of sight or wholly in it', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }

    // N4: a phone's or 200%'s map notice (a pinch, + or a notch that holds, a link's card gone) sits at the map's top under the crumbs,
    // over no card's name and no relation chip (320: a pinch's notice covered the third card's name at the map's foot;
    // 390 a "waits on" chip).
    {
      const out = []
      const pinch17 = async (p, from, to) => {
        const cdp = await p.context().newCDPSession(p), s = await p.locator('#stage').boundingBox(), x = s.x + s.width / 2, y = s.y + s.height / 2
        const touch = (type, half) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - half, y, id: 1 }, { x: x + half, y, id: 2 }] })
        await touch('touchStart', from)
        for (let k = 1; k <= 30; k++) { await touch('touchMove', from + ((to - from) * k) / 30); await p.waitForTimeout(8) }
        await touch('touchEnd', to); await p.waitForTimeout(300)
      }
      for (const [size, q, how] of [['p320', '?in=p:harbor', 'pinch'], ['p390', '?in=p:harbor', 'pinch'], ['p390', '?in=h:harbor:week', 'pinch'], ['p320', '?in=i:sync-queue', 'plus'], ['p390', '?in=i:sync-queue', 'plus'], ['p320', '?in=i:not-here', 'link'], ['z200', '?in=i:sync-queue', 'plus'], ['z200', '?in=h:harbor:week', 'gap'], ['z200', '?in=i:not-here', 'link']]) {
        const p = await open17(size, q)
        if (how === 'pinch') for (let k = 0; k < 3 && await p.locator('#notice').isHidden(); k++) { await pinch17(p, 30, 111); await rest17(p) }
        if (how === 'plus') { await p.locator('#canvas').focus(); await p.keyboard.press('+'); await rest17(p) }
        if (how === 'gap') { await p.mouse.move(147, 301); await p.mouse.wheel(0, -100); await rest17(p) }
        const v = await p.evaluate(() => {
          const n = document.getElementById('notice'), s = document.getElementById('stage').getBoundingClientRect(), b = n.getBoundingClientRect(), crumbs = document.getElementById('crumbs').getBoundingClientRect()
          const x0 = b.left - s.left, y0 = b.top - s.top, x1 = b.right - s.left, y1 = b.bottom - s.top
          const hit = r => r[0] < x1 && r[0] + r[2] > x0 && r[1] < y1 && r[1] + r[3] > y0
          const names = window.__zbText().filter(t => t.alpha > 0.5 && (t.role === 'title' || t.role === 'otitle') && hit(t.box)).map(t => t.text)
          const chips = window.__zbChips().filter(c => hit([c.x, c.y, c.w, c.h])).map(c => `${c.text}@${Math.round(c.y)} under ${Math.round(y1)}`)
          return { text: n.hidden ? null : n.textContent, top: Math.round(b.top - s.top), under: Math.round(b.top - crumbs.bottom), inside: b.left >= s.left - 0.5 && b.right <= s.right + 0.5, names, chips }
        })
        out.push({ size, q, how, ok: !!v.text && v.top === 0 && v.under >= 0 && v.inside && v.names.length === 0 && v.chips.length === 0, v })
        await shot17(p, `N4-${size}-${q}-${how}`)
        await p.context().close()
      }
      check('R17 N4 320, 390, 200%: a map notice (pinch, + at an item, a wheel notch on a gap, a gone link) sits at the map\'s top under the crumbs, off Details, over no card\'s name and no chip', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }
    // N4: the grip cuts a name too long for it at a word ("Persist the unsent…", not "Persist the unse…"), and is still
    // named by the whole name.
    {
      const out = []
      for (const [size, q] of [['p390', '?in=i:sync-queue'], ['p390', '?in=i:sync-merge'], ['p320', '?at=i:dark-flash']]) {
        const p = await open17(size, q)
        const g = await p.evaluate(() => {
          const b = document.getElementById('grip-name'), shown = b.dataset.cut ?? b.textContent
          return { full: b.textContent, shown, fits: b.scrollWidth <= b.clientWidth + 0.5 }
        })
        const W = g.full.split(' '), named = await p.getByRole('button', { name: new RegExp(`^${g.full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).and(p.locator('#sheet-grip')).count()
        const atWord = g.shown === g.full || (g.shown.endsWith('…') && W.slice(0, g.shown.slice(0, -1).split(' ').length).join(' ') === g.shown.slice(0, -1))
        out.push({ size, q, ok: g.fits && atWord && g.shown !== g.full && named === 1, g, named })
        await shot17(p, `N4-${size}-${q}-grip`)
        await p.context().close()
      }
      check('R17 N4 320, 390: the grip cuts a long name at a word ("Persist the…", never "Persist the unse…"), drawn whole in its room, and is named by the whole name', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }
  }
  // ======== end round seventeen notices

  // ======== Round eighteen notices (council T1-T4): a desktop notice says itself at the map's foot between the minimap and
  // the map buttons on up to two lines, over no card's words (1440 rose over "1 quote" of "Move Export into the note menu")
  // and with both of a rename's names whole where two lines hold them (1440 cut the old name in a 1050 px stage); a phone
  // notice takes three lines before a name is cut (390 cut the new name to "…at start" with a line free); under 360 px
  // the grip names the card on two lines ("Persist the…").
  {
    const rest18 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(100); await p.waitForFunction(() => window.__zb.settled()) }
    const V18 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open18 = async (size, q = '') => {
      const [viewport, opt] = V18[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest18(p)
      return p
    }
    const shot18 = (p, name) => p.screenshot({ path: `${SHOTS}/R18N-${name.replace(/\W+/g, '-')}.png` })
    const harbor18 = () => api('/api/products/harbor')
    const post18 = async ops => (await api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r18-notices', reason: 'renamed', ops }) })).seq
    const undo18 = seq => api(`/api/products/harbor/changes/${seq}/undo`, { method: 'POST' })
    const upd18 = (id, before, after) => ({ op: 'item.update', id, before, after })
    const DARK18 = (await harbor18()).items.find(i => i.id === 'dark-flash').title
    const START18 = DARK18.replace(/ launch$/u, ' start'), ANDROID18 = `${DARK18} on Android`
    /** Renames dark-flash: your own rename from Details (the card selected), else a groomer's; returns the change's seq. */
    const rename18 = async (p, own, to) => {
      if (own) {
        await p.locator('#details [data-act="edit-title"]').click(); await p.locator('#details input.title-input').fill(to)
        await p.keyboard.press('Enter'); await p.locator('#undo-note [data-act="undo-note"]').waitFor({ timeout: 5000 }).catch(() => {})
        return (await harbor18()).changes.at(-1).seq
      }
      const seq = await post18([upd18('dark-flash', { title: DARK18 }, { title: to })])
      await p.locator('#undo-note [data-act="live-show"]').waitFor({ timeout: 5000 }).catch(() => {})
      return seq
    }
    /** The notice as shown: its words and names, whether its box clips them, its lines, and the card words and chips under it. */
    const note18 = p => p.evaluate(() => {
      const n = document.getElementById('undo-note')
      if (n.hidden) return null
      const w = n.querySelector('.what'), line = parseFloat(getComputedStyle(w).lineHeight) || 20
      const s = document.getElementById('stage').getBoundingClientRect(), b = n.getBoundingClientRect()
      const x0 = b.left - s.left, y0 = b.top - s.top, x1 = b.right - s.left, y1 = b.bottom - s.top
      const hit = r => r[0] < x1 && r[0] + r[2] > x0 && r[1] < y1 && r[1] + r[3] > y0
      // The place's own words: a neighbour's name peeking in at the map's foot (the next product) is not the place's.
      const place = window.__zbPlace(), inPlace = id => { for (let i = id; i; i = window.__zbParent(i)) if (i === place) return true; return !place }
      const under = window.__zbText().filter(t => t.alpha > 0.5 && hit(t.box) && inPlace(t.id)).map(t => `${t.role} "${t.text.slice(0, 30)}"@${Math.round(t.box[1])}`)
      const chips = window.__zbChips().filter(c => hit([c.x, c.y, c.w, c.h])).map(c => c.text)
      const clear = ['#minimap', '#zoomctl'].every(sel => { const o = document.querySelector(sel).getBoundingClientRect(); return !o.width || o.left >= b.right || o.right <= b.left || o.top >= b.bottom || o.bottom <= b.top })
      return { text: w.textContent, names: [...w.querySelectorAll('.t')].map(t => ({ shown: t.textContent, full: t.dataset.full })), clipped: w.scrollHeight > w.clientHeight + 1 || w.scrollWidth > w.clientWidth + 0.5, lines: Math.round(w.scrollHeight / line), box: [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)], under, chips, clear }
    })

    // T1: on a desktop, your own rename and a groomer's say themselves over no words of the place's cards and no chip, clear of the minimap
    // and the map buttons, at This week's landing with its third card's "1 quote" at the map's foot (1440 covered it) and
    // at Ledgerly's.
    {
      const out = []
      for (const [size, q, own, to] of [['d1440', '?in=h:harbor:week&at=i:dark-flash', true, ANDROID18], ['d1440', '?in=p:trailhead', false, ANDROID18], ['d1440', '?in=p:ledgerly', false, START18], ['d1920', '?in=h:harbor:week&at=i:dark-flash', true, ANDROID18], ['d1920', '?in=p:ledgerly', false, START18]]) {
        const p = await open18(size, q)
        const seq = await rename18(p, own, to), n = await note18(p)
        out.push({ size, q, own, ok: !!n && !n.clipped && n.clear && n.lines <= 2 && !n.under.length && !n.chips.length, n })
        await shot18(p, `T1-${size}-${q}-${own ? 'own' : 'groomer'}`)
        await undo18(seq); await p.context().close()
      }
      check('R18 T1 1440, 1920: a rename notice, yours or the groomer\'s, sits over no words of the place\'s cards and no chip, clear of the minimap and the map buttons, on two lines or fewer', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok).map(o => [o.size, o.q, o.own, o.n])))
    }
    // T3: a desktop notice holds a rename's two names whole where two lines between the minimap and the map buttons hold
    // them (1440 said '"Stop the white flash of the … launch" to "…at start"' on one line of a 1050 px stage).
    {
      const out = []
      for (const [size, q, own, to] of [['d1440', '?in=p:ledgerly', false, START18], ['d1440', '?in=h:harbor:week&at=i:dark-flash', true, ANDROID18], ['d1440', '?in=p:trailhead', false, ANDROID18]]) {
        const p = await open18(size, q)
        const seq = await rename18(p, own, to), n = await note18(p)
        out.push({ size, q, own, ok: !!n && !n.clipped && n.names.length === 2 && n.names[0].shown === DARK18 && n.names[1].shown === to, n })
        await shot18(p, `T3-${size}-${q}-${own ? 'own' : 'groomer'}`)
        await undo18(seq); await p.context().close()
      }
      check('R18 T3 1440: a rename notice says both names whole, never clipped', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok).map(o => [o.size, o.q, o.n])))
    }
    // T2: a phone's notice takes three lines before a name is cut, and cuts the old name before the new one: 390 said
    // 'Groomer renamed "Stop the white flash of the … launch" to "…at start" in Harbor Notes' on two lines.
    {
      const out = []
      for (const [size, q, to] of [['p390', '?in=p:ledgerly', START18], ['p390', '?in=h:harbor:week', START18], ['p390', '?in=p:ledgerly', ANDROID18]]) {
        const p = await open18(size, q)
        const seq = await rename18(p, false, to), n = await note18(p)
        out.push({ size, q, ok: !!n && !n.clipped && n.lines <= 3 && n.names.length === 2 && n.names[1].shown === to, n })
        await shot18(p, `T2-${size}-${q}-${to === START18 ? 'start' : 'android'}`)
        await undo18(seq); await p.context().close()
      }
      check('R18 T2 390: a groomer\'s rename notice keeps the new name whole on three lines or fewer, never clipped', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok).map(o => [o.size, o.q, o.n])))
    }
    // T2: where the new name is cut too, the old one is cut first: 200% said 'Groomer renamed "Stop the white flash of the
    // dark theme at launch" to "…on Android" in Harbor Notes'.
    {
      const out = []
      for (const [size, q] of [['z200', '?in=p:ledgerly'], ['p320', '?in=p:ledgerly']]) {
        const p = await open18(size, q)
        const seq = await rename18(p, false, ANDROID18), n = await note18(p)
        out.push({ size, q, ok: !!n && !n.clipped && n.names.length === 2 && (n.names[1].shown === ANDROID18 || n.names[0].shown !== DARK18), n })
        await shot18(p, `T2-${size}-${q}-android-old-cut-first`)
        await undo18(seq); await p.context().close()
      }
      check('R18 T2 200%, 320: a rename notice that cuts the new name has cut the old one first', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok).map(o => [o.size, o.q, o.n])))
    }
    // T4: under 360 px the grip names the card on up to two lines, cut at a word only where two do not hold it: 320 read
    // "Persist the…" for "Persist the unsent edit queue to disk".
    {
      const out = []
      for (const [size, q, least] of [['p320', '?in=i:sync-queue', 4], ['p320', '?at=i:dark-flash', 4], ['p320', '?in=i:sync-merge', 3]]) {
        const p = await open18(size, q)
        const g = await p.evaluate(() => {
          const b = document.getElementById('grip-name'), shown = b.dataset.cut ?? b.textContent, grip = document.getElementById('sheet-grip').getBoundingClientRect(), r = b.getBoundingClientRect()
          const line = parseFloat(getComputedStyle(b, '::before').lineHeight) || parseFloat(getComputedStyle(b).lineHeight) || 18
          return { full: b.textContent, shown, fits: b.scrollWidth <= b.clientWidth + 0.5 && b.scrollHeight <= b.clientHeight + 0.5, lines: Math.round(r.height / line), inGrip: r.top >= grip.top - 0.5 && r.bottom <= grip.bottom + 0.5 }
        })
        const W = g.full.split(' '), said = g.shown.replace(/…$/u, '').split(' ')
        const atWord = g.shown === g.full || (g.shown.endsWith('…') && W.slice(0, said.length).join(' ') === said.join(' '))
        out.push({ size, q, ok: g.fits && g.inGrip && atWord && g.lines <= 2 && (g.shown === g.full || said.length >= least), g })
        await shot18(p, `T4-${size}-${q}-grip`)
        await p.context().close()
      }
      check('R18 T4 320: the grip names the card on two lines, whole or cut at a word after its first words ("Persist the unsent edit…", never "Persist the…")', out.every(o => o.ok), JSON.stringify(out.filter(o => !o.ok)))
    }
  }
  // ======== end Round eighteen notices

  // ======== Round seventeen faces (council F1-F3): a text cut for its room ends on a whole word, a quote's citation keeps
  // its line number with its source, and a link leaving the map ends at its chip, clear of the map buttons.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes17 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open17 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes17[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const rest17 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(1200); await p.waitForFunction(() => window.__zb.settled()) }
    const shot17 = (p, name) => p.screenshot({ path: `${SHOTS}/R17-${name}.png` })

    // F1: a text its lines cannot hold ends "…" after a whole word: 320 item summary "after killing…", never "after killing
    // th…"; only a single word wider than its line is cut inside it. Every word on the map is a word of the backlog.
    const words17 = new Set()
    for (const s of await api('/api/products')) for (const w of JSON.stringify(await api(`/api/products/${s.product.id}`)).split(/[^\p{L}\p{N}'’-]+/u)) if (w) words17.add(w)
    {
      const cuts = [], bad = []
      for (const [size, q] of [['p320', '?in=i:sync-queue&at=i:sync-queue'], ['p390', '?in=h:harbor:week'], ['p390', '?in=p:harbor'], ['p390', '?in=p:atlas-payments'], ['z200', '?in=h:harbor:week'], ['d1440', '?in=h:atlas-payments:2027-Q3']]) {
        const p = await open17(size, q)
        const cut = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5 && t.role !== 'chip').flatMap(t => t.text.split('\n').filter(l => l.endsWith('…') && /\s/.test(l.trim())).map(l => ({ id: t.id, role: t.role, line: l }))))
        cuts.push(...cut.map(c => `${size} ${c.id} ${c.role}`))
        bad.push(...cut.filter(c => !words17.has(c.line.slice(0, -1).trim().split(/\s+/).pop().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))).map(c => `${size} ${c.id} ${c.role} "${c.line}"`))
        if (size === 'p320') await shot17(p, 'F1-320-item')
        await p.context().close()
      }
      check('R17 F1 320 item, 390 week/Harbor/Atlas Payments, 200% week, 1440 Payments Q3: every text cut for its room ends "…" after a whole word (320 summary "after killing…")', cuts.includes('p320 i:sync-queue osummary') && bad.length === 0, `${cuts.length} cut; ${bad.slice(0, 4).join(' | ')}`)
    }
    // A 60-letter title in 390's This week: "Move Export and Share into…", never "Move Export and Shar…".
    {
      const post17 = ops => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r17-faces', reason: 'Round seventeen faces check', ops }) })
      const was = (await api('/api/products/harbor')).items.find(i => i.id === 'export-menu').title, long = 'Move Export and Share into the note menu for every note type'
      await post17([{ op: 'item.update', id: 'export-menu', before: { title: was }, after: { title: long } }])
      const p = await open17('p390', '?in=h:harbor:week')
      const t = await p.evaluate(() => window.__zbText().find(x => x.alpha > 0.5 && x.id === 'i:export-menu' && /^(title|otitle|tsticky)$/.test(x.role))?.text ?? '')
      const last = t.split('\n').at(-1) ?? ''
      // Its card at the map's foot shows the lines of its whole card the map holds (round twenty-one P2), the name there whole
      // at nine tenths (P3): those lines are its first words, the last a whole one, with "…" where they stop short of its end.
      const said = t.replace(/…$/, '').split(/\s+/).filter(Boolean), all = long.split(' ')
      const prefix = said.length >= 3 && said.every((w, k) => w === all[k])
      check('R17 F1 390 This week: a 60-letter title shows its first words, cut after a whole word, never mid-word', prefix && last.length > 0, JSON.stringify(t))
      await shot17(p, 'F1-390-long-title')
      await p.context().close()
      await post17([{ op: 'item.update', id: 'export-menu', before: { title: long }, after: { title: was } }])
    }

    // F2: a quote card's citation keeps "· line N" with its source, and "Read ›" sits at the end of its line or on its own row
    // under it: never "line 5" alone under "Planning call, 24 Nov" with the cue beside it (1440 item open face; 200%).
    const cites17 = {}
    for (const size of ['d1440', 'd1920', 'z200', 'p390', 'p320']) {
      const p = await open17(size, '?in=i:sync-queue&at=i:sync-queue')
      const r = await p.evaluate(() => {
        const ws = window.__zbText().filter(t => t.alpha > 0.5 && /^q[cr]\d+$/.test(t.role))
        return ws.filter(t => t.role.startsWith('qc')).map(c => {
          const cue = ws.find(t => t.role === `qr${c.role.slice(2)}`), lines = c.text.split('\n'), lh = c.box[3] / lines.length
          const alone = lines.some(l => /^lines? \d+( to \d+)?$/.test(l))
          const placed = !!cue && (cue.box[1] >= c.box[1] + c.box[3] - 1 || (cue.box[1] >= c.box[1] + c.box[3] - lh - 1 && cue.box[0] >= c.box[0] + c.box[2] + 4))
          return { cite: c.text.replace('\n', ' / '), alone, placed }
        })
      })
      cites17[size] = r
      if (size === 'd1440') await shot17(p, 'F2-1440-item')
      await p.context().close()
    }
    check('R17 F2 queue item at 1440, 1920, 200%, 390, 320: each citation keeps "line N" with its source, its "Read ›" at its line\'s end or on its own row', Object.values(cites17).every(r => r.length >= 1 && r.every(c => !c.alone && c.placed)), JSON.stringify(cites17))

    // F3: the Sync epic dragged down 340 px: the queue's link to This month stops 24 px or more short of + − Fit and its chip
    // names it there (1920: it ran through "+1 link", behind the buttons and off the map; 1440: 3 px beside them to the foot).
    // At 1440 that drag now leaves the epic and rests on This week's landing (R21 M1), checked after this loop.
    for (const size of ['d1920']) {
      const p = await open17(size, '?in=i:e-sync&at=i:e-sync')
      const box = await p.locator('#canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2
      await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy + 170, { steps: 5 }); await p.mouse.move(cx, cy + 340, { steps: 5 }); await p.mouse.up()
      await rest17(p)
      const r = await p.evaluate(() => {
        const st = document.getElementById('stage'), s = st.getBoundingClientRect(), o = document.getElementById('zoomctl').getBoundingClientRect(), W = st.clientWidth, H = st.clientHeight
        const [ox, oy, ow, oh] = [o.left - s.left - 24, o.top - s.top - 24, o.width + 48, o.height + 48], near = []
        for (const e of window.__zbEdges()) for (const part of e.drawn) for (let k = 0; k + 3 < part.length; k += 2) {
          const [x0, y0, x1, y1] = part.slice(k, k + 4)
          if (Math.max(x0, x1) > ox && Math.min(x0, x1) < ox + ow && Math.max(y0, y1) > oy && Math.min(y0, y1) < oy + oh) near.push(`${e.s}>${e.t} ${[x0, y0, x1, y1].map(Math.round)}`)
        }
        const e = window.__zbEdges().find(x => x.s === 'i:sync-queue' && x.t === 'h:harbor:month'), part = e?.drawn.at(-1) ?? [], end = part.slice(-2)
        const chip = window.__zbChips().find(c => c.src === 'i:sync-queue' && Math.hypot(c.exit[0] - end[0], c.exit[1] - end[1]) < 1)
        const joined = !!chip && (chip.path ? Math.hypot(chip.path[0] - end[0], chip.path[1] - end[1]) < 1 : Math.hypot(Math.min(chip.x + chip.w, Math.max(chip.x, end[0])) - end[0], Math.min(chip.y + chip.h, Math.max(chip.y, end[1])) - end[1]) < 2)
        return { near, end: end.map(Math.round), inside: end.length === 2 && end[0] > 2 && end[1] > 2 && end[0] < W - 2 && end[1] < H - 2, chip: chip && chip.text, joined }
      })
      check(`R17 F3 ${size} Sync epic dragged down: no link within 24 px of the map buttons; the queue's link ends inside the map at its chip`, r.near.length === 0 && r.inside && r.joined, JSON.stringify(r))
      await shot17(p, `F3-${size}-dragged`)
      await p.context().close()
    }
    {
      const p = await open17('d1440', '?in=i:e-sync&at=i:e-sync')
      const box = await p.locator('#canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2
      await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx, cy + 170, { steps: 5 }); await p.mouse.move(cx, cy + 340, { steps: 5 }); await p.mouse.up()
      await rest17(p)
      const r = await p.evaluate(() => {
        const st = document.getElementById('stage'), s = st.getBoundingClientRect(), o = document.getElementById('zoomctl').getBoundingClientRect()
        const [ox, oy, ow, oh] = [o.left - s.left - 24, o.top - s.top - 24, o.width + 48, o.height + 48], near = []
        for (const e of window.__zbEdges()) for (const part of e.drawn) for (let k = 0; k + 3 < part.length; k += 2) {
          const [x0, y0, x1, y1] = part.slice(k, k + 4)
          if (Math.max(x0, x1) > ox && Math.min(x0, x1) < ox + ow && Math.max(y0, y1) > oy && Math.min(y0, y1) < oy + oh) near.push(`${e.s}>${e.t}`)
        }
        return { near, place: window.__zb.here().at(-1), url: decodeURIComponent(location.search), week: window.__zb.cardRect('h:harbor:week').map(Math.round) }
      })
      const f = await open17('d1440', r.url), week = await f.evaluate(() => window.__zb.cardRect('h:harbor:week').map(Math.round))
      await f.context().close()
      check('R17 F3 d1440 Sync epic dragged down 340 px: it leaves the epic and rests on This week\'s landing as its address reopens, no link within 24 px of the map buttons', r.place === 'h:harbor:week' && r.near.length === 0 && r.week.every((v, j) => Math.abs(v - week[j]) <= 1.5), `${JSON.stringify(r)} reopened week ${week}`)
      await shot17(p, 'F3-d1440-dragged')
      await p.context().close()
    }
  }
  // ======== end round seventeen faces

  // ======== Round seventeen wheel (council W1-W4): a zoom in resolves what it goes into once, before it moves, at every
  // size: a card inside the place, or nothing, where it holds at its zoom and says so. A notch never pages to a
  // neighbour at the same zoom, a gap or band at 200% holds as at 1440, a pinch says only what is true where it rests,
  // and the ceiling's notice goes at the next key.
  {
    const rest17 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V17 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const go17 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest17(p) }
    const open17 = async (size, q = '') => {
      const [viewport, opt] = V17[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go17(p, q)
      return p
    }
    const shot17 = (p, name) => p.screenshot({ path: `${SHOTS}/R17W-${name.replace(/\W+/g, '-')}.png` })
    /** Everything the notice said from now on (it may come and go between reads). */
    const listen17 = p => p.evaluate(() => { window.__said17 = []; const n = document.getElementById('notice'); n.hidden = true; if (window.__obs17) window.__obs17.disconnect(); window.__obs17 = new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said17.push(n.textContent) }); window.__obs17.observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
    const look17 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', z: window.__zb.zoom(), said: (window.__said17 ?? []).join(' | '), shown: !document.getElementById('notice').hidden ? document.getElementById('notice').textContent : '' }))
    /** Whether card `a` is card `b` or inside it ('' the portfolio holds every card). */
    const within17 = (p, a, b) => p.evaluate(([a, b]) => { for (let k = a; k != null; k = window.__zbParent(k)) if (k === b) return true; return b === '' }, [a, b])
    /** One notch in at page point (x, y), the most zoom seen while it moved, and where it rests. */
    const notch17 = async (p, x, y) => {
      await listen17(p)
      await p.mouse.move(x, y)
      const a = await look17(p)
      await p.mouse.wheel(0, -240)
      let most = a.z
      for (let i = 0; i < 10; i++) { most = Math.max(most, await p.evaluate(() => window.__zb.zoom())); await p.waitForTimeout(40) }
      await p.waitForTimeout(300); await rest17(p)
      return { a, b: await look17(p), most }
    }
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // W1: a notch in at a product's landing with the pointer on the next product's sliver, at the stage's foot, holds at
    // its zoom in the product with "Point at a card…", notch after notch (1440 Harbor paged to Trailhead at z 3.94; the
    // program's Payments paged through three products in three notches, 1920 too). Shares of the map, as Fable measured.
    for (const [size, q, fx, fy] of [['d1440', '?in=p:harbor', 0.5, 0.99], ['d1440', '?in=p:atlas-payments', 0.5, 0.985], ['d1920', '?in=p:atlas-payments', 0.24, 0.94]]) {
      const p = await open17(size, q), box = await p.locator('#canvas').boundingBox(), bad = []
      for (let k = 1; k <= 3; k++) {
        const n = await notch17(p, box.x + box.width * fx, box.y + box.height * fy)
        if (n.b.here !== q.slice(4) || Math.abs(n.b.z / n.a.z - 1) > 1e-3 || n.most > n.a.z * 1.001 || (k === 1 && !n.b.said.startsWith('Point at a card'))) bad.push(`notch ${k}: ${JSON.stringify(n)}`)
      }
      await shot17(p, `W1-${size}-${q}`)
      check(`R17 W1 ${size} ${q}: notches in on the next product's sliver at (${fx}, ${fy}) hold in the product at its zoom and say "Point at a card…"`, !bad.length, bad.join(' | '))
      await p.context().close()
    }

    // W1 + W2 fuzz: seeded lone notches in from every kind of landing, at the stage's edges and anywhere on it. A notch in
    // never zooms out, never leaves for a card outside the place (at equal zoom: a sideways page, 5 of 1296 notches),
    // and never says "Point at a card" or "Nothing further" where it moved; at 200% one that moves goes into the card
    // under the pointer (6 px or less off it) inside the place, as at 1440 (a notch mid-gap or on a band dove into
    // "Sync you can trust").
    {
      let seed = 177
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      for (const size of ['d1440', 'd1920', 'z200']) {
        const p = await open17(size), bad = []
        let n = 0
        for (const q of ['?in=p:harbor', '?in=h:harbor:week', '?in=h:harbor:month', '?in=i:e-sync', '?in=p:atlas-payments', '?in=h:atlas-payments:month']) {
          for (const at of [[0.5, 0.99], [0.24, 0.94], [0.99, 0.5], null, null]) {
            await go17(p, q)
            const box = await p.locator('#canvas').boundingBox(), seen = Math.min(box.height, V17[size][0].height - box.y)
            const [fx, fy] = at ?? [rnd(), rnd()], x = box.x + box.width * fx, y = box.y + seen * fy
            for (let k = 1; k <= 2; k++) {
              const under = await p.evaluate(([x, y]) => { const out = [], walk = id => { for (const c of window.__zb.children(id)) { const r = window.__zb.cardRect(c.id); if (r && x >= r[0] - 6 && y >= r[1] - 6 && x <= r[0] + r[2] + 6 && y <= r[1] + r[3] + 6) { out.push(c.id); walk(c.id) } } }; walk(window.__zb.here().at(-1) ?? ''); return out }, [x - box.x, y - box.y])
              const s = await notch17(p, x, y), why = []
              n++
              const same = Math.abs(s.b.z / s.a.z - 1) < 1e-3
              if (s.b.z < s.a.z * 0.999) why.push('zoomed out')
              if (s.b.here !== s.a.here && !(await within17(p, s.b.here, s.a.here))) why.push(same ? 'place changed at equal zoom' : 'left the place')
              if (/^(Point at a card|Nothing further)/.test(s.b.said) && (!same || s.b.here !== s.a.here || s.most > s.a.z * 1.001)) why.push('a hold notice where it moved')
              if (size === 'z200' && s.b.here !== s.a.here && !under.includes(s.b.here)) why.push(`went into ${s.b.here}, off the cards under the pointer (${under.join(',')})`)
              if (why.length) { bad.push(`${q} (${fx.toFixed(2)},${fy.toFixed(2)}) notch ${k}: ${s.a.here} z${s.a.z.toFixed(2)} -> ${s.b.here} z${s.b.z.toFixed(2)} "${s.b.said}" (${why.join(', ')})`); if (bad.length <= 2) await shot17(p, `fuzz-${size}-${bad.length}`) }
            }
          }
        }
        check(`R17 W1 fuzz ${size}: ${n} notches in never zoom out, never change the place at equal zoom or leave it, say a hold only where they hold${size === 'z200' ? ', and go only into a card under the pointer' : ''}`, !bad.length, `${bad.length} bad: ${bad.slice(0, 4).join(' | ')}`)
        await p.context().close()
      }
    }

    // W2: at 200% (720x450 DPR 2) the target is resolved before the zoom, as at 1440: a notch mid-gap between This
    // week's cards, on its band, or in the gutter between Harbor's columns holds at the very zoom and says "Point at a
    // card…" (2.40 went to 4.56 on "Sync you can trust"; 1.82 to This month, then an item). Page points as measured.
    for (const [q, x, y] of [['?in=h:harbor:week', 147, 301], ['?in=h:harbor:week', 116, 102], ['?in=p:harbor', 232, 393]]) {
      const p = await open17('z200', q), n = await notch17(p, x, y)
      check(`R17 W2 200% ${q}: a notch at (${x}, ${y}) holds at its zoom, never zooming first, and says "Point at a card…"`, n.b.here === n.a.here && Math.abs(n.b.z / n.a.z - 1) < 1e-3 && n.most <= n.a.z * 1.001 && n.b.said.startsWith('Point at a card'), JSON.stringify(n))
      await p.context().close()
    }
    // A notch on the epic's centre, its border or its padding goes in, and says nothing: the hint shows only where the
    // camera holds (it entered and said "Point at a card…").
    {
      const p = await open17('z200', '?in=h:harbor:week'), bad = []
      for (const [name, fx, fy, dx] of [['centre', 0.5, 0.5, 0], ['border', 0, 0.5, 1], ['padding', 0, 0.8, 6]]) {
        await go17(p, '?in=h:harbor:week')
        const box = await p.locator('#canvas').boundingBox(), r = await p.evaluate(() => window.__zb.cardRect('i:e-sync'))
        const n = await notch17(p, box.x + r[0] + r[2] * fx + dx, box.y + r[1] + r[3] * fy)
        if (n.b.here !== 'i:e-sync' || n.b.said) bad.push(`${name}: ${JSON.stringify(n)}`)
      }
      check('R17 W2 200%: a notch on "Sync you can trust" (centre, border, padding) goes into it and says nothing', !bad.length, bad.join(' | '))
      await p.context().close()
    }

    // W3: a pinch says only what is true where it rests (320 Harbor, a 3.7x spread over its foot met the nearest item's
    // ceiling, rested one landing in on This week and said "Nothing further in here"). At an item it still says so.
    {
      const p = await open17('p320', '?in=p:harbor'), cdp = await p.context().newCDPSession(p)
      const pinch17 = async (x, y, d0, d1) => {
        const t = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }] })
        await t('touchStart', d0); for (let i = 1; i <= 14; i++) { await t('touchMove', d0 + ((d1 - d0) * i) / 14); await p.waitForTimeout(16) } await t('touchEnd')
        await p.waitForTimeout(300); await rest17(p); await p.waitForTimeout(600); await rest17(p)
      }
      const box = await p.locator('#canvas').boundingBox()
      await listen17(p); await pinch17(box.x + box.width / 2, box.y + box.height * 0.97, 30, 110)
      const a = await look17(p), leaf = !(await p.evaluate(h => window.__zb.children(h).length, a.here))
      await shot17(p, 'W3-p320-foot')
      await go17(p, '?in=i:sync-queue'); await listen17(p); await pinch17(box.x + box.width / 2, box.y + box.height / 2, 30, 110)
      const b = await look17(p)
      check('R17 W3 320: a pinch over Harbor\'s foot that rests on a column says nothing about "Nothing further"; one at an item\'s ceiling says it', a.here !== 'p:harbor' && !leaf && !/Nothing further/.test(a.said) && b.here === 'i:sync-queue' && b.said.startsWith('Nothing further in here'), `${JSON.stringify(a)} item ${JSON.stringify(b)}`)
      await p.context().close()
    }

    // W4: the ceiling's notice goes at the next key: after + at an item says "Nothing further in here", the first -
    // hides it, as does Escape (1440: it stayed through three - presses to the portfolio).
    {
      const p = await open17('d1440', '?in=i:sync-queue')
      await p.locator('#canvas').focus()
      const steps = []
      for (const keys of [['+', '-'], ['+', 'Escape']]) {
        await go17(p, '?in=i:sync-queue'); await p.locator('#canvas').focus()
        await p.keyboard.press(keys[0]); await p.waitForTimeout(300); await rest17(p)
        const said = (await look17(p)).shown
        await p.keyboard.press(keys[1]); await p.waitForTimeout(300); await rest17(p)
        steps.push({ keys: keys.join(' '), said, after: (await look17(p)).shown })
      }
      check('R17 W4 1440: the "Nothing further" notice + says at an item goes at the next - or Escape', steps.every(s => s.said.startsWith('Nothing further') && !s.after), JSON.stringify(steps))
      await p.context().close()
    }
  }
  // ======== end round seventeen wheel

  // ======== Round seventeen drag (council D1-D5): every move ends in one settle step. Wherever the view comes to rest, by
  // whatever moved it (a drag, a flick, the minimap clicked or dragged, the wheel, a pinch, a key), the place is read off
  // the stage, the crumb names it, the address carries it, and a selection outside it is let go.
  {
    const rest17 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V17 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const go17 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest17(p) }
    const open17 = async (size, q = '') => {
      const [viewport, opt] = V17[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go17(p, q)
      return p
    }
    const after17 = async p => { await p.waitForTimeout(300); await rest17(p); await p.waitForTimeout(700); await rest17(p) }
    const shot17 = (p, name) => p.screenshot({ path: `${SHOTS}/R17D-${name.replace(/\W+/g, '-')}.png` })
    /**
     * Where the view rests, and what disagrees with it: the crumb names another card, the address another place or
     * selection, the selection lies outside the place's column (or its product, where the place is no deeper), Details
     * names another card. Empty `why` is the truth.
     */
    const truth17 = p => p.evaluate(() => {
      const here = window.__zb.here(), place = here.at(-1) ?? '', sel = window.__zb.selected()
      const crumb = [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.dataset.node ?? '?'
      const q = new URLSearchParams(location.search)
      const chain = id => { const c = []; for (let k = id; k; k = window.__zbParent(k)) c.unshift(k); return c }
      const pc = chain(place), scope = [...pc].reverse().find(k => k.startsWith('h:') || k.startsWith('d:')) ?? pc[0]
      const title = id => window.__zb.children(window.__zbParent(id) ?? '').find(c => c.id === id)?.title
      const why = []
      if (crumb !== place) why.push(`crumb ${crumb}`)
      if ((q.get('in') ?? null) !== (place && place !== sel ? place : null) || (q.get('at') ?? null) !== sel) why.push(`address ${decodeURIComponent(location.search)}`)
      if (sel && place && !(chain(sel).includes(scope) || pc.includes(sel))) why.push(`selection ${sel} outside ${scope}`)
      const shown = document.querySelector('#details .title')?.textContent ?? ''
      if (place && shown !== title(sel ?? place)) why.push(`Details "${shown}"`)
      return { place, depth: here.length, sel, z: +window.__zb.zoom().toFixed(3), url: decodeURIComponent(location.search), why }
    })
    const cover17 = (p, id) => p.evaluate(id => {
      const s = document.querySelector('#canvas').getBoundingClientRect(), H = Math.min(s.height, innerHeight - s.top), r = window.__zb.cardRect(id)
      return r ? (Math.max(0, Math.min(s.width, r[0] + r[2]) - Math.max(0, r[0])) * Math.max(0, Math.min(H, r[1] + r[3]) - Math.max(0, r[1]))) / (s.width * H) : 0
    }, id)
    const touch17 = async p => {
      const cdp = await p.context().newCDPSession(p)
      return (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) })
    }
    /** A drag on the map by (dx, dy) from (x, y): the mouse on a desktop, a finger on a phone, `ms` from first move to last. */
    const drag17 = async (p, size, x, y, dx, dy, steps = 12, ms = 240) => {
      if (V17[size][1].touch) {
        const t = await touch17(p)
        await t('touchStart', [[x, y]]); for (let s = 1; s <= steps; s++) { await t('touchMove', [[x + (dx * s) / steps, y + (dy * s) / steps]]); await p.waitForTimeout(ms / steps) } await t('touchEnd', [])
      } else { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps }); await p.waitForTimeout(150); await p.mouse.up() }
    }
    /** Page point on the minimap of a card's centre, as the minimap draws the world. */
    const mini17 = (p, id) => p.evaluate(id => {
      const m = document.getElementById('minimap').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(), v = window.__zb.view()
      const toW = r => [v.x + (r[0] - s.width / 2) / v.z, v.y + (r[1] - s.height / 2) / v.z, r[2] / v.z, r[3] / v.z]
      const w = toW(window.__zb.cardRect('')), k = Math.min((m.width - 12) / w[2], (m.height - 12) / w[3])
      const ox = (m.width - w[2] * k) / 2, oy = (m.height - w[3] * k) / 2, c = toW(window.__zb.cardRect(id))
      return [m.left + ox + (c[0] - w[0] + c[2] / 2) * k, m.top + oy + (c[1] - w[1] + c[3] / 2) * k]
    }, id)
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })

    // D1: the invariant over every kind of move at every size. Each move starts with "Stop the white flash" (This week)
    // selected, so a move that leaves This week must let it go. (1440: from This week a drag to Later kept it selected,
    // Rename edited it and the address carried both; a minimap drag left the address on the place it began.)
    const SEL = 'in=h:harbor:week&at=i:dark-flash'
    const moves17 = {
      'map drag left': async (p, size, b) => { await go17(p, `?${SEL}`); await drag17(p, size, b.x + b.width * 0.75, b.y + b.height * 0.45, -b.width * 0.47, 0) },
      'map drag up': async (p, size, b) => { await go17(p, `?${SEL}`); await drag17(p, size, b.x + b.width * 0.5, b.y + b.height * 0.85, 0, -b.height * 0.75, 12, 400) },
      'map flick up and left': async (p, size, b) => { await go17(p, '?in=p:harbor&at=i:dark-flash'); await drag17(p, size, b.x + b.width * 0.8, b.y + b.height * 0.73, -b.width * 0.63, -b.height * 0.54, 12, 192) },
      'wheel notch over This month': async (p, size, b) => {
        await go17(p, '?in=p:harbor&at=i:dark-flash')
        const r = await p.evaluate(() => window.__zb.cardRect(window.__zb.children('h:harbor:month')[0].id))
        await p.mouse.move(b.x + r[0] + r[2] / 2, b.y + r[1] + r[3] / 2); await p.mouse.wheel(0, -240)
      },
      'keys: arrow right, plus, minus': async p => { await go17(p, `?${SEL}`); await p.locator('#canvas').focus(); for (const k of ['ArrowRight', '+', '-', 'ArrowDown']) { await p.keyboard.press(k); await rest17(p) } },
      'minimap click on Ledgerly': async p => { await go17(p, `?${SEL}`); await p.mouse.click(...(await mini17(p, 'h:ledgerly:month'))) },
      'minimap drag to Trailhead': async p => { await go17(p, `?${SEL}`); const a = await mini17(p, 'h:harbor:week'), z = await mini17(p, 'p:trailhead'); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...z, { steps: 12 }); await p.mouse.up() },
      'pinch out over This month': async (p, size, b) => {
        await go17(p, '?in=p:harbor&at=i:dark-flash')
        const r = await p.evaluate(() => window.__zb.cardRect('h:harbor:month')), x = b.x + r[0] + r[2] / 2, y = b.y + Math.min(r[1] + r[3] / 2, b.height * 0.6)
        const t = await touch17(p)
        await t('touchStart', [[x - 20, y], [x + 20, y]]); for (let s = 1; s <= 10; s++) { await t('touchMove', [[x - 20 - 6 * s, y], [x + 20 + 6 * s, y]]); await p.waitForTimeout(25) } await t('touchEnd', [])
      },
    }
    const kinds17 = { d1440: ['map drag left', 'wheel notch over This month', 'keys: arrow right, plus, minus', 'minimap click on Ledgerly', 'minimap drag to Trailhead'], d1920: ['map drag left', 'wheel notch over This month', 'keys: arrow right, plus, minus', 'minimap click on Ledgerly', 'minimap drag to Trailhead'], z200: ['map drag left', 'wheel notch over This month', 'keys: arrow right, plus, minus'], p390: ['map drag left', 'map drag up', 'map flick up and left', 'pinch out over This month', 'keys: arrow right, plus, minus'], p320: ['map drag left', 'map drag up', 'map flick up and left', 'pinch out over This month', 'keys: arrow right, plus, minus'] }
    for (const [size, list] of Object.entries(kinds17)) {
      const p = await open17(size), b = await p.locator('#canvas').boundingBox(), bad = [], seen = []
      for (const how of list) {
        await moves17[how](p, size, b)
        await after17(p)
        const a = await truth17(p)
        seen.push(`${how}: ${a.place}${a.sel ? ` +${a.sel}` : ''}`)
        if (a.why.length) { bad.push(`${how}: ${a.place} ${a.url} (${a.why.join('; ')})`); await shot17(p, `D1-${size}-${how}`) }
        // A fresh tab on the address opens the same place and selection.
        const f = await open17(size, a.url.replace(/^\?/, '?')), b2 = await truth17(f)
        if (b2.place !== a.place || b2.sel !== a.sel) bad.push(`${how}: reload ${b2.place} +${b2.sel} where it rested on ${a.place} +${a.sel}`)
        await f.context().close()
      }
      check(`R17 D1 ${size}: after every kind of move (${list.join(', ')}) the place, the crumb, the address, Details and the selection agree, and a reload of the address opens the same`, !bad.length, bad.join(' | ') || seen.join(' | '))
      await p.context().close()
    }

    // D1: a link whose `at` lies outside its `in` opens one place and selection the address then says (a fresh tab of
    // ?in=h:harbor:later&at=i:dark-flash reproduced the mismatch at both desktop sizes). Round nineteen N1/N5: it opens as
    // the app writes that selection, in the card holding both, Harbor.
    for (const size of ['d1440', 'p390']) {
      const p = await open17(size, '?in=h:harbor:later&at=i:dark-flash'), a = await truth17(p)
      check(`R17 D1 ${size}: a link with its \`at\` outside its \`in\` opens Harbor with "Stop the white flash…" selected and says so in the address`, a.place === 'p:harbor' && a.sel === 'i:dark-flash' && a.url === '?in=p:harbor&at=i:dark-flash' && !a.why.length, JSON.stringify(a))
      await p.context().close()
    }

    // D2: the place comes from where the view rests, never from the way it got there. 390 from Harbor's landing, the same
    // flick up and left at three speeds rests with Harbor over 90% of the map: Harbor every time (a 16 ms-a-step flick
    // named Portfolio). 1440/1920 from "Retire the old payout batches", a drag down 350 px leaves its face under half the
    // stage: the place is no longer that item (37.8% of it shown and still named).
    {
      const out = []
      for (const ms of [16, 30, 50]) {
        const p = await open17('p390', '?in=p:harbor'), b = await p.locator('#canvas').boundingBox()
        await drag17(p, 'p390', b.x + b.width * 0.8, b.y + b.height * 0.73, -b.width * 0.63, -b.height * 0.54, 12, ms * 12)
        await after17(p)
        out.push({ ms, ...(await truth17(p)), cover: +(await cover17(p, 'p:harbor')).toFixed(3) })
        await p.context().close()
      }
      check('R17 D2 390: a flick up and left from Harbor, at 16, 30 and 50 ms a step, rests in Harbor Notes each time (Harbor over 90% of the map)', out.every(o => o.place === 'p:harbor' && o.cover > 0.9 && !o.why.length), JSON.stringify(out))
      for (const size of ['d1440', 'd1920']) {
        const p = await open17(size, '?in=i:it-paym-e0-0'), b = await p.locator('#canvas').boundingBox()
        await drag17(p, size, b.x + b.width * 0.5, b.y + b.height * 0.4, 0, 350, 15)
        await after17(p)
        const a = await truth17(p), c = await cover17(p, a.place)
        await shot17(p, `D2-${size}-done-drag`)
        check(`R17 D2 ${size}: a drag that leaves "Retire the old payout batches" under half the stage names the column it rests in, not the item`, a.place !== 'i:it-paym-e0-0' && !a.why.length && (!a.place.startsWith('i:') || c >= 0.5), `${JSON.stringify(a)} cover ${c.toFixed(3)}`)
        await p.context().close()
      }
    }

    // D3: a drag names the column it shows whole. 1440 and 1920 from This week, a drag 400 px left (533 at 1920) leaves This
    // month whole at the centre and Later cut at its foot: the place is This month (Later was named).
    for (const [size, dx] of [['d1440', -400], ['d1920', -533]]) {
      const p = await open17(size, '?in=h:harbor:week'), b = await p.locator('#canvas').boundingBox()
      await drag17(p, size, b.x + b.width * 0.6, b.y + b.height * 0.5, dx, 0)
      await after17(p)
      const a = await truth17(p)
      const cols = await p.evaluate(() => ['h:harbor:month', 'h:harbor:later'].map(id => window.__zb.cardRect(id).map(Math.round)))
      const H = b.height, whole = r => r[0] >= -1 && r[1] >= -1 && r[0] + r[2] <= b.width + 1 && r[1] + r[3] <= H + 1
      await shot17(p, `D3-${size}`)
      check(`R17 D3 ${size}: from This week a drag ${dx} px leaves This month whole and Later cut, and names This month`, whole(cols[0]) && !whole(cols[1]) && a.place === 'h:harbor:month' && !a.why.length, `${JSON.stringify(a)} month ${cols[0]} later ${cols[1]}`)
      await p.context().close()
    }

    // D4: a minimap drag from deep inside (an item's zoom) let go more than a stage away lands as a click there does: the
    // column or product under the release framed whole, cards over a third of the map, 24 px clear of Details, and Back
    // climbs from there, never down to the item (round twenty N1) (1920 from the queue at z 64.9 to Ledgerly rested on 85% blank epic ground).
    for (const size of ['d1440', 'd1920']) {
      const p = await open17(size, '?in=i:sync-queue&at=i:sync-queue')
      const a0 = await mini17(p, 'i:sync-queue'), z0 = await mini17(p, 'p:ledgerly')
      await p.mouse.move(...a0); await p.mouse.down(); await p.mouse.move(...z0, { steps: 14 }); await p.mouse.up()
      await after17(p)
      const a = await truth17(p)
      const r = await p.evaluate(id => {
        const c = document.querySelector('#canvas').getBoundingClientRect(), d = document.querySelector('#dock')?.getBoundingClientRect(), card = window.__zb.cardRect(id)
        const boxes = window.__zbCards().map(k => k.box)
        let hit = 0; const nx = 96, ny = 60
        for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = ((i + 0.5) * c.width) / nx, y = ((j + 0.5) * c.height) / ny; if (boxes.some(b => x >= b[0] && y >= b[1] && x <= b[0] + b[2] && y <= b[1] + b[3])) hit++ }
        return { cover: hit / (nx * ny), right: card[0] + card[2] + c.left, dock: d && d.width ? d.left : Infinity, card: card.map(Math.round) }
      }, a.place)
      await shot17(p, `D4-${size}`)
      await p.locator('#btn-back').click(); await after17(p)
      const back = await truth17(p)
      check(`R17 D4 ${size}: a minimap drag from the queue's zoom to Ledgerly lands framed on a Ledgerly column or product, cards over a third of the map, 24 px clear of Details, and Back climbs from there, never back down to the queue`, /ledgerly/.test(a.place) && !a.why.length && a.z < 20 && r.cover >= 0.33 && r.right <= r.dock - 24 && back.depth < a.depth && back.place !== 'i:sync-queue', `${JSON.stringify(a)} ${JSON.stringify(r)} back ${back.place}`)
      await p.context().close()
    }

    // D5: a desktop drag comes to rest with cards over 30% of the stage where a pan at its zoom reaches that: the council's
    // seeded drags (1440, from This week and from the Sync epic) rested with cards and bands over 21% to 25% of it; each
    // rest now has 30% or more, the place, crumb and address agreeing.
    {
      const p = await open17('d1440'), b = await p.locator('#canvas').boundingBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2
      let seed = 11
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      const low = []
      for (const q of ['?in=h:harbor:week', '?in=i:sync-queue', '?in=i:e-sync']) {
        await go17(p, q)
        for (let k = 0; k < 12; k++) {
          const dx = Math.round((rnd() - 0.5) * b.width * 1.7), dy = Math.round((rnd() - 0.5) * b.height * 1.7)
          await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + dx / 2, cy + dy / 2, { steps: 5 }); await p.mouse.move(cx + dx, cy + dy, { steps: 5 }); await p.mouse.up()
          await after17(p)
          const c = await p.evaluate(() => {
            const s = document.querySelector('#canvas').getBoundingClientRect(), R = [...window.__zbCards().map(k => k.box), ...window.__zbBands().map(k => k.box)]
            let hit = 0; for (let i = 0; i < 48; i++) for (let j = 0; j < 30; j++) { const x = ((i + 0.5) / 48) * s.width, y = ((j + 0.5) / 30) * s.height; if (R.some(r => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3])) hit++ }
            return hit / 1440
          })
          const a = await truth17(p)
          if (c < 0.3 || a.why.length) { low.push(`${q} ${dx},${dy}: ${Math.round(c * 100)}% in ${a.place || 'Portfolio'} ${a.why.join('; ')}`); await shot17(p, `D5-${q}-${k}`) }
        }
      }
      check('R17 D5 1440: 36 seeded drags from This week, the queue and the Sync epic each rest with cards over 30% of the stage, the place, crumb and address agreeing', !low.length, low.join(' | '))
      await p.context().close()
    }
  }
  // ======== end Round seventeen drag

  // ======== Round eighteen FACES (council F1-F4): a cut card names itself in its first whole words before it is an icon
  // alone; a link ends at a card that says its name, else at a chip naming it; one link's chip names its card, cut on a
  // word, never on a card's foot row; an epic whose items would be named small stays folded at its product's landing.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes18 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open18 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes18[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    const rest18 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(500); await p.waitForFunction(() => window.__zb.settled()) }
    const shot18 = (p, name) => p.screenshot({ path: `${SHOTS}/R18-${name}.png` })
    /** Each closed card the map's edge cuts: its part on the map, whether it is a peek, and the name it draws there. */
    const cut18 = p => p.evaluate(() => {
      const st = document.getElementById('stage'), W = st.clientWidth, H = st.clientHeight, said = window.__zbText().filter(t => t.alpha > 0.5 && /^(title|tsticky|otitle)$/.test(t.role))
      return window.__zbCards().flatMap(c => {
        const [x, y, w, h] = c.box, x0 = Math.max(0, x), y0 = Math.max(0, y), pw = Math.min(W, x + w) - x0, ph = Math.min(H, y + h) - y0
        if (pw <= 0 || ph <= 0 || (pw >= w - 0.5 && ph >= h - 0.5)) return []
        return [{ id: c.id, peek: c.peek, part: [Math.round(pw), Math.round(ph)], name: said.filter(t => t.id === c.id).map(t => t.text.replace(/\n/g, ' / ')).join(' | ') }]
      })
    })
    const words18 = new Set()
    for (const s of await api('/api/products')) for (const w of JSON.stringify(await api(`/api/products/${s.product.id}`)).split(/[^\p{L}\p{N}'’-]+/u)) if (w) words18.add(w)
    const wordCut18 = line => !line.endsWith('…') || words18.has(line.slice(0, -1).trim().split(/\s+/).pop().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))

    // F1: 390 and 320, This week swiped sideways 20-50% of the width: a cut card 64 px or more wide and 40 tall names itself
    // there, its first whole words and "…" where it must ("Cap the / image / cache…"), never its icon alone (390 30%: "Cap the
    // image cache on older tablets" in the cut This month drew only ◇).
    {
      const bad = [], named = []
      for (const size of ['p390', 'p320']) for (const share of [0.2, 0.3, 0.4, 0.5]) {
        const p = await open18(size, '?in=h:harbor:week'), W = sizes18[size][0].width
        await p.evaluate(dx => window.__zbPan(dx), -W * share); await rest18(p)
        for (const c of await cut18(p)) {
          if (c.peek === 'icon' && c.part[0] >= 64 && c.part[1] >= 40) bad.push(`${size} ${share} ${c.id} icon alone in ${c.part}`)
          for (const l of c.name.split(' / ')) if (!wordCut18(l)) bad.push(`${size} ${share} ${c.id} "${l}"`)
          if (c.id === 'i:tablet-crash' && c.name) named.push(`${size} ${share} ${c.name}`)
        }
        if (size === 'p390' && share === 0.3) await shot18(p, 'F1-390-swiped-30')
        await p.context().close()
      }
      check('R18 F1 390/320 This week panned 20-50%: no cut card 64 x 40 px or more on the map is its icon alone; each names itself in whole words ("Cap the / image / cache…")', bad.length === 0 && named.some(n => n.startsWith('p390 0.3 Cap the')), `${bad.slice(0, 4).join(' | ')} ; named ${named.slice(0, 3).join(' | ')}`)
    }

    // F2: 1440 Payments Q3 with the refunds epic selected: its amber link to Five new currencies ends at that card. Where the
    // sliver is too narrow for eight letters of whole words (65 px: "Five / new…" is seven; 40 px: none), the card says no
    // name, so the line stops at its edge and a chip names where it goes (it ended on a sliver showing only an icon).
    {
      const r = {}
      for (const dx of [0, 25]) {
        const p = await open18('d1440', '?in=h:atlas-payments:2027-Q3&at=i:it-paym-e3')
        await p.evaluate(d => window.__zbPan(d), dx); await rest18(p)
        r[dx] = await p.evaluate(() => {
          const e = window.__zbEdges().find(x => x.s === 'i:it-paym-e3' && x.t === 'i:it-paym-e4'), end = e?.drawn.at(-1)?.slice(-2) ?? []
          const box = window.__zb.cardRect('i:it-paym-e4'), on = end.length === 2 && end[0] >= box[0] - 2 && end[0] <= box[0] + box[2] + 2 && end[1] >= box[1] - 2 && end[1] <= box[1] + box[3] + 2
          const name = window.__zbText().filter(t => t.alpha > 0.5 && t.id === 'i:it-paym-e4' && /^(title|tsticky)$/.test(t.role)).map(t => t.text.replace(/\n/g, ' / ')).join('')
          const chip = window.__zbChips().find(c => c.src === 'i:it-paym-e3' || c.near === 'i:it-paym-e3')
          return { end: end.map(Math.round), on, name, chip: chip?.text ?? null }
        })
        if (dx === 25) await shot18(p, 'F2-1440-q3-sliver')
        await p.context().close()
      }
      check('R18 F2 1440 Payments Q3: the epic\'s link ends on Five new currencies at 65 px and 40 px of it; where the card draws no name, a chip names where it goes', [0, 25].every(d => r[d].on && (!!r[d].name || /^blocks: \S+ \S+/.test(r[d].chip ?? ''))) && !r[25].name, JSON.stringify(r))
    }

    // F3: one link behind a chip names its card, cut on a word ("blocks: Merge edits…"), and no chip lies on a card's foot
    // row: 200% the queue selected in its epic drew "+1 link" over its foot row beside "2 quotes"; 1440 the epic selected
    // behind the open queue drew two "+1 link" at the map's edge.
    {
      const r = {}
      for (const [size, q, click] of [['z200', '?in=i:e-sync&at=i:sync-queue', null], ['p390', '?in=i:e-sync&at=i:sync-queue', null], ['d1440', '?in=i:sync-queue', [25, 474]]]) {
        const p = await open18(size, q)
        if (click) { await p.mouse.click(...click); await rest18(p) }
        r[size] = await p.evaluate(() => {
          const feet = window.__zbText().filter(t => t.alpha > 0.5 && /^(foot|block)$/.test(t.role)).map(t => ({ id: t.id, box: t.box, card: window.__zb.cardRect(t.id) }))
          const chips = window.__zbChips().map(c => ({ text: c.text, box: [c.x, c.y, c.w, c.h] }))
          const onRow = chips.filter(c => feet.some(f => f.card && c.box[1] < f.box[1] + f.box[3] && f.box[1] < c.box[1] + c.box[3] && c.box[0] < f.card[0] + f.card[2] && f.card[0] < c.box[0] + c.box[2])).map(c => c.text)
          return { sel: window.__zb.selected(), chips: chips.map(c => c.text), onRow }
        })
        await shot18(p, `F3-${size}`)
        await p.context().close()
      }
      const named = v => v.chips.length > 0 && v.chips.every(t => !/^\+\d+ links?$/.test(t) && wordCut18(t.split('\n').join(' '))) && v.onRow.length === 0
      check('R18 F3 200% and 390 queue selected, 1440 epic selected behind the queue: each one-link chip names its card on a whole word, none on a card\'s foot row, no "+1 link"', ['z200', 'p390'].every(s => named(r[s]) && r[s].chips.some(t => t.startsWith('blocks: Merge edits'))) && r.d1440.sel === 'i:e-sync' && named(r.d1440) && r.d1440.chips.length >= 2, JSON.stringify(r))
    }
    // A chip short of room cuts its name after a whole word: "blocks: Merge edits…", never "blocks: Merge edits fr…" (the
    // merge item renamed to 70 letters, so every chip naming it is cut).
    {
      const cuts = [], bad = []
      const post18 = ops => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r18-faces', reason: 'Round eighteen faces check', ops }) })
      const was = (await api('/api/products/harbor')).items.find(i => i.id === 'sync-merge').title, long = 'Merge edits from two devices without losing either version of a note'
      await post18([{ op: 'item.update', id: 'sync-merge', before: { title: was }, after: { title: long } }])
      for (const w of long.split(' ')) words18.add(w)
      for (const [size, q] of [['d1440', '?in=i:sync-queue&at=i:sync-queue'], ['d1440', '?in=h:harbor:week&at=i:sync-queue'],['p390', '?in=i:sync-queue&at=i:sync-queue'], ['p320', '?in=i:sync-queue&at=i:sync-queue'], ['p320', '?in=i:e-sync&at=i:sync-queue'], ['p390', '?in=h:harbor:week&at=i:sync-queue'], ['z200', '?in=i:sync-queue&at=i:sync-queue'], ['d1440', '?in=h:atlas-payments:2027-Q3&at=i:it-paym-e3']]) {
        const p = await open18(size, q)
        for (const t of await p.evaluate(() => window.__zbChips().map(c => c.text))) {
          const line = t.split('\n').join(' ').replace(/ \+\d+$/, '')
          if (line.endsWith('…')) cuts.push(`${size} ${line}`)
          if (!wordCut18(line)) bad.push(`${size} ${q} "${t}"`)
        }
        await p.context().close()
      }
      await post18([{ op: 'item.update', id: 'sync-merge', before: { title: long }, after: { title: was } }])
      check('R18 chips naming a 70-letter merge item at 1440, 390, 320 and 200%: every chip cut for its room ends "…" after a whole word', cuts.length >= 3 && bad.length === 0, `${cuts.length} cut: ${cuts.slice(0, 4).join(' | ')}; bad: ${bad.slice(0, 4).join(' | ')}`)
    }

    // F4: 1440 Ledgerly's landing: the reminders epic, whose two items would be named at 11 px one word a line ("Send a /
    // reminder / three days / after due") beside 24 px names, stays folded with its name at its siblings' size and its tally.
    {
      const p = await open18('d1440', '?in=p:ledgerly')
      const r = await p.evaluate(() => {
        const ws = window.__zbText().filter(t => t.alpha > 0.5)
        const px = id => ws.find(t => t.id === id && t.role === 'title')?.px ?? 0
        return { folded: window.__zbCards().some(c => c.id === 'i:e-remind'), epic: px('i:e-remind'), sibling: px('i:tax2'), small: ws.filter(t => /^(title|tsticky|foot|block)$/.test(t.role) && t.px < 12 && t.id.startsWith('i:')).map(t => `${t.id} ${t.role} ${t.px.toFixed(1)}`) }
      })
      check('R18 F4 1440 Ledgerly landing: the reminders epic is folded, named at its siblings\' size, and no card\'s words are under 12 px', r.folded && r.epic > 0 && Math.abs(r.epic - r.sibling) < 0.5 && r.small.length === 0, JSON.stringify(r))
      await shot18(p, 'F4-1440-ledgerly')
      await p.context().close()
    }
  }
  // ======== end Round eighteen FACES

  // ======== Round eighteen GESTURE (council G1-G5): a phone swipe rests like a carousel on one whole column; a pinch
  // holds and speaks as the wheel does; a held notice stays while the wheel holds; a minimap drag follows the pointer 1:1
  // and lands the same at any speed; a desktop drag rests on cards, not on bare ground.
  {
    const rest18 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V18 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const go18 = async (p, q) => { await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest18(p) }
    const open18 = async (size, q = '') => {
      const [viewport, opt] = V18[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await go18(p, q)
      return p
    }
    const after18 = async p => { await p.waitForTimeout(300); await rest18(p); await p.waitForTimeout(700); await rest18(p) }
    const shot18 = (p, name) => p.screenshot({ path: `${SHOTS}/R18G-${name.replace(/\W+/g, '-')}.png` })
    /**
     * Real touches through the browser (CDP), each stamped `ms` after the last, so a swipe's speed is the one asked for
     * whatever the machine's pace: a finger from (x, y) by (dx, dy) in `steps` moves, held `hold` ms before it lifts.
     */
    const finger18 = async p => {
      const cdp = await p.context().newCDPSession(p)
      return async (x, y, dx, dy, steps, ms, hold = 0) => {
        let T = Date.now() / 1000
        const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: pts.map(([px, py], id) => ({ x: px, y: py, id })) })
        await t('touchStart', [[x, y]])
        for (let s = 1; s <= steps; s++) { T += ms / 1000; await t('touchMove', [[x + (dx * s) / steps, y + (dy * s) / steps]]) }
        T += hold / 1000; await t('touchEnd', [])
      }
    }
    const rects18 = (p, ids) => p.evaluate(ids => Object.fromEntries(ids.map(id => [id, window.__zb.cardRect(id)?.map(Math.round)])), ids)

    // G1: a sideways swipe on a phone rests on one whole column, as a carousel does (390: a 30% swipe from This week rested
    // with This week cut 105 px off the left and This month cut on the right; 60% left both cut; 320: a 30% swipe rested
    // the column at x -86, 40% of the map black, while 60% and 90% snapped back to x -4). Past a quarter of the width, or
    // let go faster than 0.3 px/ms, it goes on to the next column; short of that it goes back; a scroll down stays free.
    for (const size of ['p390', 'p320']) {
      const p = await open18(size, '?in=h:harbor:week'), b = await p.locator('#canvas').boundingBox(), W = b.width, bad = [], seen = []
      const swipe = await finger18(p)
      const whole = r => r && r[0] >= 0 && r[0] + r[2] <= W
      // [what, from, finger dx as a share of the width, dy share, steps, ms a step, hold, column it must rest on whole]
      const two = size === 'p390'
      const cases = [
        ['30% slow', 'h:harbor:week', -0.3, 0, 20, 16, 120, two ? 'h:harbor:month' : 'h:harbor:week'],
        ['60% slow', 'h:harbor:week', -0.6, 0, 20, 16, 120, two ? 'h:harbor:month' : 'h:harbor:week'],
        ['90% slow', 'h:harbor:week', -0.9, 0, 20, 16, 120, two ? 'h:harbor:month' : 'h:harbor:week'],
        ['15% slow', 'h:harbor:week', -0.15, 0, 10, 30, 150, 'h:harbor:week'],
        ['15% flick', 'h:harbor:week', -0.15, 0, 4, 12, 0, two ? 'h:harbor:month' : 'h:harbor:week'],
        ['60% back', 'h:harbor:month', 0.6, 0, 20, 16, 120, two ? 'h:harbor:week' : 'h:harbor:month'],
        // More down than across is a scroll, never a page turn (390 Later: 504 px up and 99 px left turned to Done).
        ['scroll 27% across', 'h:harbor:week', -0.27, -0.5, 20, 16, 120, 'h:harbor:week'],
      ]
      for (const [what, from, sx, sy, steps, ms, hold, want] of cases) {
        await go18(p, `?in=${from}`)
        await swipe(b.x + W * 0.5, b.y + b.height * 0.5, W * sx, b.height * sy, steps, ms, hold)
        await after18(p)
        const r = (await rects18(p, [want]))[want], place = (await p.evaluate(() => window.__zb.here().at(-1)))
        seen.push(`${what}: ${place} ${JSON.stringify(r)}`)
        if (!whole(r) || place !== want) { bad.push(`${what}: ${place} ${want} at ${JSON.stringify(r)}`); await shot18(p, `G1-${size}-${what}`) }
      }
      await shot18(p, `G1-${size}-last`)
      // A scroll down the column stays where the finger leaves it (as far as the column goes), the column still whole across.
      await go18(p, '?in=h:harbor:week')
      const top0 = (await rects18(p, ['h:harbor:week']))['h:harbor:week'][1]
      await swipe(b.x + W * 0.5, b.y + b.height * 0.7, -W * 0.04, -b.height * 0.3, 15, 20, 150)
      await after18(p)
      const down = (await rects18(p, ['h:harbor:week']))['h:harbor:week']
      if (!whole(down) || down[1] > top0 - 80) bad.push(`scroll down: This week at ${JSON.stringify(down)} from top ${top0}`)
      check(`R18 G1 ${size}: a sideways swipe from This week (30%, 60%, 90%, 15% slow and flicked, back from This month) rests on one whole column like a carousel, a scroll 27% across turns no page, and a scroll down the column stays free`, !bad.length, bad.join(' | ') || seen.join(' | '))
      await p.context().close()
    }

    /** Everything the notice says from now on, and where the view is. */
    const listen18 = p => p.evaluate(() => { window.__said18 = []; const n = document.getElementById('notice'); n.hidden = true; if (window.__obs18) window.__obs18.disconnect(); window.__obs18 = new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said18.push(n.textContent) }); window.__obs18.observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
    const look18 = p => p.evaluate(() => ({ here: window.__zb.here().at(-1) ?? '', z: +window.__zb.zoom().toFixed(3), said: (window.__said18 ?? []).join(' | '), shown: !document.getElementById('notice').hidden ? document.getElementById('notice').textContent : '' }))
    /** Two fingers spread about (x, y) from `d0` to `d1` px apart each side, in 12 moves 16 ms apart; the most zoom seen while they moved. */
    const pinch18 = async (p, x, y, d0, d1) => {
      const cdp = await p.context().newCDPSession(p)
      let T = Date.now() / 1000, most = 0
      const t = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: type === 'touchEnd' ? [] : [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }] })
      await t('touchStart', d0)
      for (let s = 1; s <= 12; s++) { T += 0.016; await t('touchMove', d0 + ((d1 - d0) * s) / 12); most = Math.max(most, await p.evaluate(() => window.__zb.zoom())) }
      T += 0.05; await t('touchEnd'); await after18(p)
      return most
    }

    // G2: a pinch holds and speaks as the wheel does. Spread on "Stop the white flash…" from This week (x2.3), it goes into
    // the item and says nothing (390 and 320 said "Point at a card to go further in"); spread over Harbor's band at its
    // landing, where there is nothing to go into, it holds at its zoom and says to point at a card (it zoomed in).
    for (const size of ['p390', 'p320']) {
      const p = await open18(size, '?in=h:harbor:week'), b = await p.locator('#canvas').boundingBox(), out = {}
      const r = (await rects18(p, ['i:dark-flash']))['i:dark-flash'], cx = b.x + r[0] + r[2] / 2, cy = b.y + Math.min(r[1] + r[3] / 2, b.height * 0.6)
      await listen18(p); await pinch18(p, cx, cy, 30, 69)
      out.into = await look18(p)
      await shot18(p, `G2-${size}-into-dark-flash`)
      await go18(p, '?in=p:harbor')
      const band = await p.evaluate(() => window.__zb.bandRect('p:harbor')), z0 = await p.evaluate(() => window.__zb.zoom())
      await listen18(p); const most = await pinch18(p, b.x + band[0] + band[2] / 2, b.y + band[1] + band[3] / 2, 30, 90)
      out.band = { ...(await look18(p)), z0: +z0.toFixed(3), most: +most.toFixed(3) }
      await shot18(p, `G2-${size}-band-hold`)
      const ok = out.into.here !== 'h:harbor:week' && !out.into.said && out.band.here === 'p:harbor' && Math.abs(out.band.z / out.band.z0 - 1) < 1e-3 && out.band.most <= out.band.z0 * 1.001 && /^Point at a card.*pinch out/.test(out.band.said)
      check(`R18 G2 ${size}: a spread on "Stop the white flash…" from This week goes in and says nothing; a spread over Harbor's band holds at its zoom and says to point at a card`, ok, JSON.stringify(out))
      await p.context().close()
    }

    // G3: while the wheel holds, its notice stays: three notches on This week's band, each let rest, each leave "Point at a
    // card…" showing (1440 and 200%: the first said it, the second and third hid it). At an item's landing a notch on its
    // band holds at its zoom and says "Nothing further" (1440: it zoomed 46 to 55 first).
    for (const size of ['d1440', 'z200']) {
      const p = await open18(size, '?in=h:harbor:week'), b = await p.locator('#canvas').boundingBox(), seen = []
      const band = await p.evaluate(() => window.__zb.bandRect('h:harbor:week'))
      await p.mouse.move(b.x + band[0] + band[2] / 2, b.y + band[1] + band[3] / 2)
      for (let k = 1; k <= 3; k++) { await p.mouse.wheel(0, -240); await p.waitForTimeout(300); await rest18(p); seen.push((await look18(p)).shown.slice(0, 16) || '(none)') }
      let item = null
      if (size === 'd1440') {
        await go18(p, '?in=i:sync-queue')
        const ib = await p.evaluate(() => window.__zb.bandRect('i:sync-queue')), z0 = await p.evaluate(() => window.__zb.zoom())
        await listen18(p); await p.mouse.move(b.x + ib[0] + ib[2] / 2, b.y + ib[1] + Math.min(14, ib[3] / 2))
        await p.mouse.wheel(0, -240)
        let most = z0
        for (let i = 0; i < 10; i++) { most = Math.max(most, await p.evaluate(() => window.__zb.zoom())); await p.waitForTimeout(40) }
        await p.waitForTimeout(300); await rest18(p)
        item = { ...(await look18(p)), z0: +z0.toFixed(3), most: +most.toFixed(3) }
      }
      const ok = seen.every(s => s.startsWith('Point at a card')) && (!item || (item.here === 'i:sync-queue' && item.most <= item.z0 * 1.001 && item.said.startsWith('Nothing further')))
      check(`R18 G3 ${size}: three notches held on This week's band each leave "Point at a card…" showing${size === 'd1440' ? '; a notch on the queue\'s band holds at its landing and says "Nothing further"' : ''}`, ok, `${seen.join(' / ')}${item ? ` item ${JSON.stringify(item)}` : ''}`)
      await p.context().close()
    }

    // G4: a drag on the minimap moves the view 1:1 with the pointer and lands the same at any speed. 1440 from the queue
    // (z 46), the same drag into the minimap's black in 20 steps and in 3: the view marker under the pointer while it is
    // held (it lagged 67 px), and let go both land on the same product, as a click there does (Ledgerly in 20, Harbor's
    // Done in 3).
    {
      const p = await open18('d1440', '?at=i:sync-queue'), runs = []
      /** The minimap's page point for world point (wx, wy), and a black point on it 8 px or more from every product. */
      const map18 = () => p.evaluate(() => {
        const m = document.getElementById('minimap').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(), v = window.__zb.view()
        const toW = r => [v.x + (r[0] - s.width / 2) / v.z, v.y + (r[1] - s.height / 2) / v.z, r[2] / v.z, r[3] / v.z]
        const w = toW(window.__zb.cardRect('')), k = Math.min((m.width - 12) / w[2], (m.height - 12) / w[3])
        const ox = m.left + (m.width - w[2] * k) / 2, oy = m.top + (m.height - w[3] * k) / 2
        const prods = window.__zb.children('').map(c => toW(window.__zb.cardRect(c.id)))
        const marker = [ox + (v.x - w[0]) * k, oy + (v.y - w[1]) * k]
        let black = null, far = 0
        for (let i = 1; i < 40; i++) for (let j = 1; j < 30; j++) {
          const px = m.left + (m.width * i) / 40, py = m.top + (m.height * j) / 30, wx = w[0] + (px - ox) / k, wy = w[1] + (py - oy) / k
          const gap = Math.min(...prods.map(r => Math.hypot(Math.max(r[0] - wx, 0, wx - r[0] - r[2]), Math.max(r[1] - wy, 0, wy - r[1] - r[3])) * k))
          const d = Math.hypot(px - marker[0], py - marker[1])
          if (gap >= 8 && px > m.left + 4 && py > m.top + 4 && d > far) { far = d; black = [px, py] }
        }
        return { marker, black }
      })
      for (const steps of [20, 3]) {
        await go18(p, '?at=i:sync-queue')
        const { marker, black } = await map18()
        await p.mouse.move(...marker); await p.mouse.down(); await p.mouse.move(...black, { steps }); await p.waitForTimeout(120)
        const held = (await map18()).marker, lag = Math.round(Math.hypot(held[0] - black[0], held[1] - black[1]))
        await p.mouse.up(); await after18(p)
        runs.push({ steps, lag, ...(await look18(p)) })
        await shot18(p, `G4-d1440-minimap-drag-${steps}`)
      }
      check('R18 G4 1440: a minimap drag from the queue into the black holds the view marker under the pointer (1:1) and lands on the same product, in 20 steps or in 3', runs.every(r => r.lag <= 3 && r.here && r.here === runs[0].here), JSON.stringify(runs))
      await p.context().close()
    }

    // G5: a desktop drag rests on cards, not on bare ground. Fable's seeded drags (round eighteen g3: one seed run on
    // through 1440, 1920 and 200%, each drag from where the last rested) left epics and items under 15% of the stage at
    // 1920 from This week (8%, 7%, 0%) and the program's Q3 2027 at z 29 (0%: 70% black, 30% bare Atlas Data Pipeline
    // ground), and at 200% from the queue (0%: an empty This month, its band alone). Each now rests with them over 15%.
    {
      const { execFileSync } = await import('node:child_process')
      if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
      const ids = []
      for (const pr of await api('/api/products')) ids.push(...(await api(`/api/products/${pr.product.id}`)).items.map(i => `i:${i.id}`))
      const low = []
      // [size, link, how many of the seed's drags came before it]
      for (const [size, q, before] of [['d1920', '?in=h:harbor:week', 112], ['d1920', '?in=h:atlas-payments:2027-Q3', 126], ['z200', '?in=i:sync-queue', 154]]) {
        let seed = 23
        const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
        for (let k = 0; k < before * 3; k++) rnd()
        const p = await open18(size, q), b = await p.locator('#canvas').boundingBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2
        for (let k = 0; k < 14; k++) {
          const dx = Math.round((rnd() - 0.5) * b.width * 1.7), dy = Math.round((rnd() - 0.5) * b.height * 1.7), fast = rnd() < 0.4
          await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + dx, cy + dy, { steps: fast ? 3 : 10 }); await p.mouse.up()
          await after18(p)
          const cover = await p.evaluate(ids => {
            const c = document.querySelector('#canvas').getBoundingClientRect(), R = ids.map(id => window.__zb.cardRect(id)).filter(r => r && r[0] < c.width && r[1] < c.height && r[0] + r[2] > 0 && r[1] + r[3] > 0)
            let hit = 0; for (let i = 0; i < 48; i++) for (let j = 0; j < 30; j++) { const x = ((i + 0.5) / 48) * c.width, y = ((j + 0.5) / 30) * c.height; if (R.some(r => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3])) hit++ }
            return hit / 1440
          }, ids)
          if (cover < 0.15) { low.push(`${size} ${q} drag ${k + 1} (${dx},${dy}${fast ? ' fast' : ''}): ${Math.round(cover * 100)}% in ${(await look18(p)).here || 'Portfolio'}`); await shot18(p, `G5-${size}-${q}-${k + 1}`) }
        }
        await p.context().close()
      }
      check('R18 G5: 42 seeded desktop drags (1920 This week, 1920 the program\'s Q3 2027, 200% the queue) each rest with epics and items over 15% of the stage', !low.length, low.join(' | '))
    }
  }
  // ======== end Round eighteen GESTURE

  // ======== Round eighteen NAV (council N1-N4): Back climbs and is spent at the portfolio, whatever moved the view; every
  // address the app writes after a click or an arrow reopens the same place and selection; an empty link word is no word.
  {
    const rest18 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V18 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }] }
    const open18 = async (size, q = '') => {
      const [viewport, opt] = V18[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest18(p)
      return p
    }
    const shot18 = (p, name) => p.screenshot({ path: `${SHOTS}/R18N-${name.replace(/\W+/g, '-')}.png` })
    const st18 = p => p.evaluate(() => ({ place: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), url: decodeURIComponent(location.search), off: document.getElementById('btn-back').disabled }))
    const touch18 = async p => { const cdp = await p.context().newCDPSession(p); return (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) }) }
    const at18 = (p, id) => p.evaluate(id => { const c = document.querySelector('#canvas').getBoundingClientRect(), r = window.__zb.cardRect(id), y0 = Math.max(r[1], 0); return [c.x + Math.max(r[0], 0) + Math.min(r[2], c.width - Math.max(r[0], 0)) / 2, c.y + y0 + Math.min(r[3], c.height - y0) / 2] }, id)
    const wheelInto18 = async (p, ids) => { for (const id of ids) for (let k = 0; k < 6 && !(await p.evaluate(() => window.__zb.here())).includes(id); k++) { await p.mouse.move(...(await at18(p, id))); await p.mouse.wheel(0, -240); await rest18(p) } }
    const pinch18 = async (p, x, y, d0, d1) => { const t = await touch18(p); await t('touchStart', [[x - d0, y], [x + d0, y]]); for (let s = 1; s <= 14; s++) { const d = d0 + ((d1 - d0) * s) / 14; await t('touchMove', [[x - d, y], [x + d, y]]); await p.waitForTimeout(16) } await t('touchEnd', []); await rest18(p) }
    const drag18 = async (p, touch, x, y, dx, dy) => {
      if (touch) { const t = await touch18(p); await t('touchStart', [[x, y]]); for (let s = 1; s <= 12; s++) { await t('touchMove', [[x + (dx * s) / 12, y + (dy * s) / 12]]); await p.waitForTimeout(20) } await t('touchEnd', []) }
      else { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 12 }); await p.mouse.up() }
      await rest18(p)
    }
    /** Back pressed (`button`: the toolbar's, or More's on a phone; `key`: Backspace) until it is spent; the places passed. */
    const backAll18 = async (p, how = 'button') => {
      const seen = [(await st18(p)).place]
      for (let k = 0; k < 10 && !(await st18(p)).off; k++) {
        if (how === 'key') { await p.locator('#canvas').focus(); await p.keyboard.press('Backspace') }
        else { if (!(await p.locator('#btn-back').isVisible())) await p.locator('#btn-more').click(); await p.locator('#btn-back').click() }
        await rest18(p)
        seen.push((await st18(p)).place)
      }
      const end = await st18(p)
      return { seen, end, ok: end.off && end.place === '' && new Set(seen).size === seen.length }
    }
    const say18 = r => `${r.seen.map(s => s || 'Portfolio').join(' > ')}; Back ${r.end.off ? 'off' : 'on'}`

    // N1: Back flipped between two places for ever after wheel, drag or pinch travel, or a fresh deep link (Fable t8, t9, t11).
    for (const size of ['d1440', 'z200']) {
      const p = await open18(size)
      await wheelInto18(p, ['p:harbor', 'h:harbor:week', 'i:e-sync'])
      const r = await backAll18(p)
      await shot18(p, `N1-${size}-wheel-back`)
      check(`R18 N1 ${size}: wheeled from the portfolio into Sync you can trust, Back climbs Sync > This week > Harbor > Portfolio and is then spent`, r.ok && r.seen.join() === 'i:e-sync,h:harbor:week,p:harbor,', say18(r))
      await p.context().close()
    }
    {
      const p = await open18('d1440')
      await wheelInto18(p, ['p:harbor', 'h:harbor:week'])
      const r = await backAll18(p, 'key')
      check('R18 N1 d1440: wheeled into This week, Backspace climbs to the portfolio and is then spent', r.ok && r.seen.join() === 'h:harbor:week,p:harbor,', say18(r))
      await p.context().close()
    }
    {
      const p = await open18('d1440', '?in=p:harbor'), b = await p.locator('#canvas').boundingBox()
      for (const [dx, dy] of [[-900, 0], [0, -700]]) await drag18(p, false, b.x + 600, b.y + 450, dx, dy)
      const r = await backAll18(p)
      check('R18 N1 d1440: two map drags from Harbor, Back climbs to the portfolio without returning to any place passed, and is then spent', r.ok && r.seen.length >= 2, say18(r))
      await p.context().close()
    }
    for (const size of ['d1440', 'p390']) {
      const p = await open18(size, '?in=p:harbor'), r = await backAll18(p)
      check(`R18 N1 ${size}: a fresh ?in=p:harbor, Back goes to the portfolio once and is then spent`, r.ok && r.seen.join() === 'p:harbor,', say18(r))
      await p.context().close()
    }
    {
      const p = await open18('p390'), b = await p.locator('#canvas').boundingBox()
      for (const id of ['p:harbor', 'h:harbor:week']) { const r = await p.evaluate(id => window.__zb.cardRect(id), id); await pinch18(p, b.x + r[0] + r[2] / 2, b.y + r[1] + Math.min(60, r[3] / 2), 30, 60) }
      const r = await backAll18(p)
      await shot18(p, 'N1-p390-pinch-back')
      check('R18 N1 p390: two pinches into This week, More > Back climbs to the portfolio and is then spent', r.ok && r.seen[0] !== '' && r.seen.length >= 2, say18(r))
      await p.context().close()
    }
    // N1 fuzz: wheel, drag and pinch travel from a deep link or the portfolio, then Back until it is spent: it never returns
    // to a place it passed, and it ends at the portfolio.
    {
      let seed = 18
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      const starts = ['', '?in=p:harbor', '?in=h:harbor:week', '?in=i:e-sync', '?at=i:sync-queue', '?in=h:trailhead:month', '?in=p:ledgerly']
      const bad = [], runs = []
      for (const size of ['d1440', 'p390']) {
        const touch = size === 'p390'
        for (const q of starts) {
          const p = await open18(size, q), b = await p.locator('#canvas').boundingBox(), moves = []
          for (let m = 0; m < 4; m++) {
            if (rnd() < 0.6) {
              const cards = await p.evaluate(() => window.__zbCards().filter(c => c.box[2] > 40 && c.box[3] > 30).map(c => c.id))
              const id = cards[Math.floor(rnd() * cards.length)] ?? 'p:harbor', inward = rnd() < 0.7, [cx, cy] = await at18(p, id)
              if (touch) await pinch18(p, cx, cy, inward ? 30 : 60, inward ? 60 : 30)
              else { await p.mouse.move(cx, cy); await p.mouse.wheel(0, inward ? -240 : 240); await rest18(p) }
              moves.push(`${touch ? 'pinch' : 'wheel'} ${inward ? 'in' : 'out'} at ${id}`)
            } else {
              const x = b.x + b.width * (0.25 + rnd() * 0.5), y = b.y + b.height * (0.25 + rnd() * 0.5), dx = Math.round((rnd() - 0.5) * b.width), dy = Math.round((rnd() - 0.5) * b.height)
              await drag18(p, touch, x, y, dx, dy)
              moves.push(`drag ${dx},${dy}`)
            }
          }
          const r = await backAll18(p)
          runs.push(`${size} ${q || '/'}: ${say18(r)}`)
          if (!r.ok) { bad.push(`${size} ${q || '/'} [${moves.join('; ')}]: ${say18(r)}`); await shot18(p, `N1-fuzz-${size}-${q}`) }
          await p.context().close()
        }
      }
      check('R18 N1 fuzz d1440 and p390: after 4 seeded wheel, pinch and drag moves from each of 7 starts, Back never returns to a place it passed and is spent at the portfolio', !bad.length, bad.join(' | ') || runs.join(' | '))
    }

    // N2: a click on a card outside the place wrote an address the app would not reopen (Fable t2: at This week, This month
    // clicked: ?in=h:harbor:week&at=h:harbor:month, reloaded with nothing selected).
    const reopen18 = async (size, a) => { const f = await open18(size, a.url); const b = await st18(f); await f.context().close(); return b }
    const clickIn18 = async (p, id, fx, fy) => {
      const r = await p.evaluate(id => window.__zb.cardRect(id), id), box = await p.locator('#canvas').boundingBox()
      const x0 = Math.max(4, r[0]), x1 = Math.min(box.width - 4, r[0] + r[2]), y0 = Math.max(4, r[1]), y1 = Math.min(box.height - 4, r[1] + r[3])
      await p.mouse.click(box.x + x0 + (x1 - x0) * fx, box.y + y0 + (y1 - y0) * fy); await rest18(p)
    }
    const crumb18 = p => p.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.dataset.node ?? '')
    for (const [size, q, id, fx, fy, place] of [['d1440', '?in=h:harbor:week', 'h:harbor:month', 0.15, 0.08, 'p:harbor'], ['d1440', '?in=h:trailhead:week', 'h:trailhead:later', 0.1, 0.1, 'p:trailhead'], ['z200', '?in=i:e-sync', 'h:harbor:week', 0.5, 0.02, 'i:e-sync'], ['d1440', '?in=i:sync-queue', 'i:e-sync', 0.02, 0.5, 'i:sync-queue']]) {
      const p = await open18(size, q)
      await clickIn18(p, id, fx, fy)
      const a = await st18(p), crumb = await crumb18(p)
      await shot18(p, `N2-${size}-${q}-${id}`)
      const b = await reopen18(size, a)
      check(`R18 N2 ${size}: at ${q} a click on ${id} selects it in ${place}, and its address reopens the same`, a.sel === id && a.place === place && crumb === place && b.place === a.place && b.sel === a.sel, `${JSON.stringify(a)} crumb ${crumb} reload ${JSON.stringify(b)}`)
      await p.context().close()
    }

    // N3: an arrow into the next column kept the crumbs on This week, dimmed the new column and wrote an `at` outside `in`.
    {
      const p = await open18('d1440', '?in=h:harbor:week')
      await p.locator('#canvas').focus()
      const inMonth = () => p.evaluate(() => { for (let k = window.__zb.selected(); k; k = window.__zbParent(k)) if (k === 'h:harbor:month') return true; return false })
      for (let k = 0; k < 6 && !(await inMonth()); k++) { await p.keyboard.press('ArrowRight'); await rest18(p) }
      const a = await st18(p)
      const look = await p.evaluate(sel => ({ crumb: [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.dataset.node, aside: window.__zbCards().find(c => c.id === sel)?.aside }), a.sel)
      await shot18(p, 'N3-d1440-arrow-into-month')
      const b = await reopen18('d1440', a)
      check('R18 N3 d1440: arrows from This week into This month make This month the place: crumb, address and an undimmed card agree, and the address reopens the same', (await inMonth()) && a.place === 'h:harbor:month' && look.crumb === 'h:harbor:month' && !look.aside && a.url.includes('in=h:harbor:month') && b.place === a.place && b.sel === a.sel, `${JSON.stringify(a)} ${JSON.stringify(look)} reload ${JSON.stringify(b)}`)
      await p.context().close()
    }

    // N2/N3 fuzz: after every seeded click or arrow, the address reopens the same place and selection.
    {
      let seed = 1802
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      const bad = []
      let n = 0
      for (const [size, q, product] of [['d1440', '?in=h:harbor:week', 'p:harbor'], ['d1440', '?in=i:e-sync', 'p:harbor'], ['d1440', '?in=h:trailhead:week', 'p:trailhead'], ['z200', '?in=i:e-sync', 'p:harbor'], ['z200', '?in=h:harbor:week', 'p:harbor']]) {
        const p = await open18(size, q)
        for (let m = 0; m < 8; m++) {
          let how
          if (rnd() < 0.5) {
            // A card of this product whole on the map, clicked on its title line (a click outside the product names another product).
            const cards = await p.evaluate(product => {
              const c = document.querySelector('#canvas').getBoundingClientRect(), up = id => { for (let k = id; k; k = window.__zbParent(k)) if (k === product) return true; return false }
              return window.__zbCards().filter(k => up(k.id) && k.box[2] > 24 && k.box[3] > 24 && k.box[0] > 0 && k.box[1] > 0 && k.box[0] + k.box[2] < c.width && k.box[1] + k.box[3] < c.height * 0.8).map(k => ({ id: k.id, box: k.box }))
            }, product)
            const k = cards[Math.floor(rnd() * cards.length)] ?? { id: 'none', box: [0, 0, 0, 0] }
            const box = await p.locator('#canvas').boundingBox()
            await p.mouse.click(box.x + k.box[0] + k.box[2] * 0.5, box.y + k.box[1] + Math.min(14, k.box[3] * 0.3)); how = `click ${k.id}`
          } else { await p.locator('#canvas').focus(); const key = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'][Math.floor(rnd() * 4)]; await p.keyboard.press(key); how = key }
          await rest18(p)
          const a = await st18(p), b = await reopen18(size, a)
          n++
          if (b.place !== a.place || b.sel !== a.sel) { bad.push(`${size} ${q} ${how}: ${a.place} +${a.sel} ${a.url} reloads as ${b.place} +${b.sel}`); await shot18(p, `N2-fuzz-${size}-${n}`) }
        }
        await p.context().close()
      }
      check(`R18 N2/N3 fuzz d1440 and z200: after each of ${n} seeded clicks and arrows the address reopens the same place and selection`, !bad.length && n === 40, bad.join(' | ') || `${n} moves`)
    }

    // N4: an empty link word is no word: ?in= and ?at= open the portfolio with no "not here any more" notice.
    for (const size of ['d1440', 'p390']) for (const q of ['?in=', '?at=', '?in=&at=']) {
      const p = await open18(size, q)
      const said = await p.evaluate(() => { const n = document.getElementById('notice'); return n.hidden ? '' : n.textContent })
      const a = await st18(p)
      check(`R18 N4 ${size}: ${q} opens the portfolio and says nothing about a missing card`, !/not here/.test(said) && a.place === '', `notice "${said}" ${JSON.stringify(a)}`)
      await p.context().close()
    }

    // N5: a card selected on the portfolio itself has an address of its own. It wrote ?at=p:harbor, which reopened Harbor
    // as the place; so too a click from inside Harbor on another product, which makes the portfolio the place (N2).
    // Harbor's short Done column lands with Ledgerly and Trailhead whole beside it at 1440.
    for (const [size, q, id] of [['d1440', '', 'p:harbor'], ['d1440', '?in=h:harbor:done', 'p:ledgerly'], ['p390', '', 'p:harbor']]) {
      const p = await open18(size, q)
      await clickIn18(p, id, 0.5, 0.06)
      const a = await st18(p)
      const b = await reopen18(size, a)
      check(`R18 N5 ${size}: at ${q || 'the portfolio'} a click on ${id} selects it on the portfolio, and its address reopens the same`, a.sel === id && a.place === '' && b.place === '' && b.sel === id, `${JSON.stringify(a)} reload ${JSON.stringify(b)}`)
      await p.context().close()
    }
  }
  // ======== end Round eighteen NAV

  // ======== Round nineteen MOVE (council M1-M5): a small touch on a phone keeps you where you are. Every small drag from
  // every column, item and portfolio landing at 390 and 320 keeps the place and rests at the landing's x; a swipe that
  // rests on one item makes it the place; a desktop drag rests with a card whole in the clear map; a second pinch over the
  // same band says its notice again.
  {
    const rest19 = async p => { for (const ms of [450, 150, 0]) { await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 90000 }); await p.waitForTimeout(ms) } }
    const V19 = { d1440: [{ width: 1440, height: 900 }, {}], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const go19 = async (p, q) => { await p.goto(`${BASE}/${q}`, { timeout: 90000 }); await p.waitForFunction(() => window.__zb?.ready(), null, { timeout: 90000 }); await rest19(p) }
    const open19 = async size => {
      const [viewport, opt] = V19[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      return p
    }
    const after19 = async p => { await p.waitForTimeout(300); await rest19(p); await p.waitForTimeout(700); await rest19(p) }
    const shot19 = (p, name) => p.screenshot({ path: `${SHOTS}/R19M-${name.replace(/\W+/g, '-')}.png` })
    /** Real touches (CDP), each stamped `ms` after the last: a finger from (x, y) by (dx, dy) in `steps` moves, held `hold` ms before it lifts. */
    const finger19 = async p => {
      const cdp = await p.context().newCDPSession(p)
      return async (x, y, dx, dy, steps, ms, hold = 0) => {
        let T = Date.now() / 1000
        const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: pts.map(([px, py], id) => ({ x: px, y: py, id })) })
        await t('touchStart', [[x, y]])
        for (let s = 1; s <= steps; s++) { T += ms / 1000; await t('touchMove', [[x + (dx * s) / steps, y + (dy * s) / steps]]) }
        T += hold / 1000; await t('touchEnd', [])
      }
    }
    const look19 = p => p.evaluate(() => ({ ...window.__zb.view(), place: window.__zb.here().at(-1) ?? '' }))
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    /** Every column of the products and every epic and item in them, as their ids. */
    const landings19 = async products => {
      const p = await open19('d1440'), out = []
      await go19(p, '')
      const walk = async id => { out.push(id); for (const c of await p.evaluate(i => window.__zb.children(i), id)) if (!c.id.startsWith('q:')) await walk(c.id) }
      for (const pr of products) for (const c of await p.evaluate(i => window.__zb.children(i), `p:${pr}`)) await walk(c.id)
      await p.context().close()
      return out
    }
    /**
     * Each drag on each landing (a link ?in=<id>, the portfolio as "all"), on `n` pages at once: what changed the place,
     * the zoom, or the view's x from the landing's.
     */
    const fuzz19 = async (size, landings, drags, n = 4) => {
      const queue = landings.flatMap(id => drags.map(d => [id, ...d])), bad = []
      let done = 0
      await Promise.all(Array.from({ length: n }, async () => {
        const p = await open19(size), swipe = await finger19(p)
        for (let job = queue.shift(); job; job = queue.shift()) {
          const [id, what, fx, fy, steps, ms, hold] = job
          await go19(p, `?in=${id}`)
          const b = await p.locator('#canvas').boundingBox(), v0 = await look19(p), fdx = Math.abs(fx) < 1 ? fx * b.width : fx
          await swipe(b.x + b.width / 2, b.y + b.height * 0.55, fdx, fy, steps, ms, hold)
          await after19(p)
          const v1 = await look19(p), dx = Math.round((v1.x - v0.x) * v0.z), dy = Math.round((v1.y - v0.y) * v0.z)
          done++
          const across = Math.abs(fdx) > Math.abs(fy)
          if (v1.place !== v0.place || Math.abs(dx) > 1 || Math.abs(v1.z / v0.z - 1) > 0.002 || (across && Math.abs(dy) > 1)) {
            bad.push(`${id} ${what}: ${v0.place || 'Portfolio'} to ${v1.place || 'Portfolio'}, x ${dx} px${across ? `, y ${dy} px` : ''}`)
            if (bad.length <= 3) await shot19(p, `fuzz-${size}-${id}-${what}`)
          }
        }
        await p.context().close()
      }))
      return { done, bad }
    }
    // [what, dx (px, or a share of the width under 1), dy px, steps, ms a step, hold before the lift]
    const small19 = [['left 40', -40, 0, 12, 25, 100], ['right 40', 40, 0, 12, 25, 100], ['up 30', 0, -30, 12, 25, 100], ['up 100', 0, -100, 12, 25, 100]]

    // M1, M3: small drags from every landing keep the place and the landing's x (390: 59 of 150 small drags from a column's
    // landing changed the column, a 40 px nudge on the program's Q3 2027 resting on Q3 2028 under it; 320: a nudge on an
    // item framed in its column made the column the place, 100 px up on the queue made its epic the place).
    const sets19 = [['the samples', await landings19(['harbor', 'trailhead', 'ledgerly'])], ['the 12-team program (Atlas Payments)', await landings19(['atlas-payments'])]]
    for (const size of ['p390', 'p320']) {
      for (const [name, landings] of sets19) {
        const { done, bad } = await fuzz19(size, landings, small19)
        check(`R19 M1 ${size} ${name}: small drags (40 px left and right, 30 and 100 px up) from every column, epic and item landing (${done}) keep the place and rest at the landing x`, done === landings.length * small19.length && !bad.length, `${bad.length} moved: ${bad.slice(0, 8).join(' | ')}`)
      }
    }

    // M2: the phone's portfolio, one column wide, springs back to its landing x, and a sideways swipe leaves its height
    // (390: a 40% swipe left rested the products at x -1, right at 103, a flick at 12, the landing 58; 320: a sideways
    // swipe moved the portfolio up 106 px).
    for (const size of ['p390', 'p320']) {
      const wide = [['left 40%', -0.4, 0, 20, 16, 120], ['right 40%', 0.4, 0, 20, 16, 120], ['flick left 15%', -0.15, 0, 4, 12, 0], ['left 40% with 25 px up', -0.4, -25, 20, 16, 120]]
      const { done, bad } = await fuzz19(size, ['all'], [...small19, ...wide], 4)
      check(`R19 M2 ${size}: on the portfolio small drags, 40% swipes either way and a flick rest at its landing x, a sideways one at its height, the portfolio still the place`, done === 8 && !bad.length, `${bad.length} moved: ${bad.join(' | ')}`)
    }

    // M3: a swipe that rests on one whole item makes it the place (390, from the queue a 50% swipe showed only "Retry
    // sends with backoff" while the crumb and the address said "Sync you can trust").
    {
      const p = await open19('p390'), swipe = await finger19(p)
      await go19(p, '?in=i:sync-queue')
      const b = await p.locator('#canvas').boundingBox()
      await swipe(b.x + b.width / 2, b.y + b.height * 0.55, -0.5 * b.width, 0, 20, 16, 120)
      await after19(p)
      const v = await look19(p), r = (await p.evaluate(() => window.__zb.cardRect('i:sync-retry'))).map(Math.round)
      const crumb = (await p.locator('#crumbs .crumb').allInnerTexts()).at(-1) ?? '', address = await p.evaluate(() => decodeURIComponent(location.search))
      await shot19(p, 'M3-p390-queue-to-retry')
      check('R19 M3 p390: a 50% swipe from the queue rests on "Retry sends with backoff" whole, and it is the place: crumb, address', v.place === 'i:sync-retry' && r[0] >= 0 && r[0] + r[2] <= b.width && crumb.startsWith('Retry') && address.includes('in=i:sync-retry'), `${v.place} ${JSON.stringify(r)} crumb "${crumb}" ${address}`)
      await p.context().close()
    }

    // M4: a desktop drag rests with one card whole in the clear map, clear of the minimap, or a map mostly covered (1440
    // from the program's quarters at z 20: two folded epics cut off the left edge over a bare gutter and a quarter's header
    // under the minimap; one epic cut by the dock beside 40% black outside Atlas Payments).
    {
      const p = await open19('d1440'), low = []
      for (const [q, fx, fy] of [['2027-Q3', -0.8, 0.3], ['2027-Q3', 0.2, 0.3], ['2028-Q2', 0.2, 0.1], ['2028-Q2', 0.35, 0.1], ['2028-Q2', 0.2, 0.3], ['2028-Q2', -0.2, 0.5], ['2028-Q2', -0.2, 0.7], ['2028-Q2', 0.35, -0.1]]) {
        await go19(p, `?in=h:atlas-payments:${q}`)
        const b = await p.locator('#canvas').boundingBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2
        await p.mouse.move(cx, cy); await p.mouse.down(); await p.mouse.move(cx + fx * b.width, cy + fy * b.height, { steps: 10 }); await p.mouse.up()
        await after19(p)
        const m = await p.evaluate(() => {
          const c = document.querySelector('#canvas').getBoundingClientRect(), W = c.width, H = c.height
          const over = ['#minimap', '#zoomctl'].map(s => document.querySelector(s).getBoundingClientRect()).filter(o => o.width && o.height).map(o => [o.left - c.left, o.top - c.top, o.width, o.height])
          const R = [...window.__zbCards(), ...window.__zbBands()].filter(k => k.id.startsWith('i:')).map(k => k.box).filter(r => r[0] < W && r[1] < H && r[0] + r[2] > 0 && r[1] + r[3] > 0)
          const seen = (a, s, span) => (s >= span ? a <= 0.5 && a + s >= span - 0.5 : a >= -0.5 && a + s <= span + 0.5)
          const hits = (r, o) => r[0] < o[0] + o[2] && o[0] < r[0] + r[2] && r[1] < o[1] + o[3] && o[1] < r[1] + r[3]
          let hit = 0
          for (let i = 0; i < 48; i++) for (let j = 0; j < 30; j++) { const x = ((i + 0.5) / 48) * W, y = ((j + 0.5) / 30) * H; if (R.some(r => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3])) hit++ }
          return { whole: R.some(r => seen(r[0], r[2], W) && seen(r[1], r[3], H) && over.every(o => !hits(r, o))), cover: Math.round((hit / 1440) * 100) }
        })
        if (!m.whole && m.cover < 30) { low.push(`${q} drag (${fx}, ${fy}): ${m.cover}% covered, no card whole`); await shot19(p, `M4-${q}-${fx}-${fy}`) }
      }
      check('R19 M4 1440: eight drags from the program\'s Q3 2027 and Q2 2028 at z 20 each rest with a card whole in the clear map, clear of the minimap, or the map 30% covered', !low.length, low.join(' | '))
      await p.context().close()
    }

    // M5: a second spread over the same band says its notice again (390: spread over Harbor's band at its landing, the
    // first said "Point at a card…", the second, over the same band, said nothing).
    {
      const p = await open19('p390'), said = []
      await go19(p, '?in=p:harbor')
      const cdp = await p.context().newCDPSession(p), b = await p.locator('#canvas').boundingBox()
      const band = await p.evaluate(() => window.__zb.bandRect('p:harbor')), x = b.x + band[0] + band[2] / 2, y = b.y + band[1] + band[3] / 2
      for (let k = 0; k < 2; k++) {
        await p.evaluate(() => { const n = document.getElementById('notice'); n.hidden = true; window.__said19 = []; window.__obs19?.disconnect(); window.__obs19 = new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said19.push(n.textContent) }); window.__obs19.observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
        let T = Date.now() / 1000
        const t = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: type === 'touchEnd' ? [] : [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }] })
        await t('touchStart', 30)
        for (let s = 1; s <= 12; s++) { T += 0.016; await t('touchMove', 30 + (60 * s) / 12) }
        T += 0.05; await t('touchEnd'); await after19(p)
        said.push(await p.evaluate(() => (window.__said19 ?? []).at(-1) ?? ''))
      }
      check('R19 M5 p390: two spreads over Harbor\'s band each say "Point at a card…" when the fingers lift', said.every(s => s.startsWith('Point at a card')), said.map(s => s || '(nothing)').join(' / '))
      await p.context().close()
    }
  }
  // ======== end Round nineteen MOVE

  // ======== Round nineteen PAINT (council P1-P6): a notice never leaves the map's foot unpainted; chips keep 6 px off every
  // card's edge; a lone folded epic names its items; a narrow map's peeking neighbour band is a tint, not a slab; an empty
  // column says "Nothing here yet"; an epic selected round the whole map is ringed where it shows.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes19 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], p320: [{ width: 320, height: 568 }, { touch: true, dpr: 2 }] }
    const open19 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes19[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(400); await p.waitForFunction(() => window.__zb.settled())
      return p
    }
    /** Pixels of a whole-page capture at CSS points (x, y): [r, g, b, a] each. */
    const pixels19 = async (p, pts) => {
      const png = (await p.screenshot()).toString('base64')
      return p.evaluate(async ([src, pts]) => {
        const img = new Image(); img.src = `data:image/png;base64,${src}`; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
        const x = c.getContext('2d'); x.drawImage(img, 0, 0)
        const k = img.width / innerWidth
        return pts.map(([px, py]) => [...x.getImageData(Math.round(px * k), Math.round(py * k), 1, 1).data])
      }, [png, pts])
    }
    /** How many CSS px rows at the stage's foot are not the map's paint (see-through or white) across most of its width. */
    const bareFoot19 = async p => {
      const s = await p.locator('#stage').boundingBox(), rows = 60, cols = 24
      const pts = []
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) pts.push([s.x + 4 + ((s.width - 8) * c) / (cols - 1), s.y + s.height - 0.5 - r])
      const px = await pixels19(p, pts)
      let n = 0
      for (let r = 0; r < rows; r++) {
        const bare = px.slice(r * cols, (r + 1) * cols).filter(([R, G, B, A]) => A < 250 || (R > 225 && G > 225 && B > 225)).length
        if (bare < 0.8 * cols) break
        n++
      }
      return n
    }
    const said19 = p => p.evaluate(() => { const n = document.getElementById('notice'); return n.hidden || !n.getClientRects().length ? '' : n.textContent })

    // P1: a notice docked at the map's top left the map's foot unpainted by its height under Chromium's software
    // compositor: 200% a held wheel's notice 19 px, 390 the two-line link notice 34 px.
    for (const [size, q, wheel] of [['z200', '?in=i:sync-queue', true], ['p390', '?in=nope', false], ['p320', '?in=nope', false]]) {
      const p = await open19(size, q)
      if (wheel) {
        const s = await p.locator('#stage').boundingBox()
        await p.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
        for (let k = 0; k < 2; k++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(300) }
      }
      const note = await said19(p), bare = await bareFoot19(p)
      check(`R19 P1 ${size} ${q}: with a notice showing the map is painted to its foot`, note !== '' && bare === 0, `notice "${note}", ${bare} px unpainted at the foot`)
      await p.context().close()
    }

    // P2: every named chip keeps 6 px off every card's edge, inside or out, and off every open card's border (200%: "blocks:
    // Merge edits…" 4 px under Persist's foot; an item face's top chip 4 px over its border).
    for (const [size, q] of [['z200', '?in=i:e-sync'], ['z200', '?in=i:sync-queue'], ['d1440', '?in=i:sync-queue'], ['d1440', '?in=i:e-sync'], ['p390', '?in=i:sync-queue'], ['p320', '?in=i:sync-queue']]) {
      const p = await open19(size, q)
      const near = await p.evaluate(() => {
        const edges = window.__zbCards().map(c => c.box)
        // An open card's border runs down the middle of its 6 px edge strips.
        const lines = window.__zbFrames().filter(([, , w, h]) => Math.min(w, h) <= 6.5).map(([x, y, w, h]) => (w <= 6.5 ? [x + w / 2, y, 0, h] : [x, y + h / 2, w, 0]))
        const gap = (c, [x, y, w, h]) => {
          if (c.x >= x && c.y >= y && c.x + c.w <= x + w && c.y + c.h <= y + h && w > 0 && h > 0) return Math.min(c.x - x, c.y - y, x + w - c.x - c.w, y + h - c.y - c.h)
          const dx = Math.max(x - c.x - c.w, c.x - x - w, 0), dy = Math.max(y - c.y - c.h, c.y - y - h, 0)
          return dx > 0 || dy > 0 ? Math.hypot(dx, dy) : -1
        }
        return window.__zbChips().filter(c => !c.stub).map(c => ({ text: c.text, gap: Math.min(...[...edges, ...lines].map(r => gap(c, r))) }))
      })
      const close = near.filter(c => c.gap < 5.99)
      check(`R19 P2 ${size} ${q}: every link chip keeps 6 px off every card's edge`, near.length > 0 && close.length === 0, JSON.stringify(near.map(c => `${c.text.slice(0, 24)} ${c.gap.toFixed(1)}`)))
      await p.context().close()
    }

    // P3: 1440 Payments Q3's landing showed one folded epic with ~80 px blank between its goal and its bar: a lone folded
    // epic names its items there, 12 px or more.
    {
      const p = await open19('d1440', '?in=h:atlas-payments:2027-Q3')
      const kids = (await api('/api/products/atlas-payments')).items.filter(i => i.parentId === 'it-paym-e3' && i.status === 'open' && i.horizon === '2027-Q3').map(i => i.title)
      const list = await p.evaluate(() => window.__zbText().filter(t => t.id === 'i:it-paym-e3' && t.role === 'list' && t.alpha > 0.5).map(t => ({ text: t.text, px: t.px })))
      const named = kids.filter(k => list.some(l => l.text.split('\n').some(line => line === `· ${k}`)))
      check('R19 P3 1440 Payments Q3: the lone folded epic names each of its items at 12 px or more', kids.length >= 3 && named.length === kids.length && list.every(l => l.px >= 11.99), `${named.length}/${kids.length} named; ${JSON.stringify(list.map(l => l.px.toFixed(1)))}`)
      await p.context().close()
    }

    // P4: 390 Refunds' landing: the next column peeked as a 122 px band round 12 px words, a slab of its own colour; it is a
    // faint tint over the column's body (band and body luminance 26.5 apart before).
    {
      const p = await open19('p390', '?in=i:it-paym-e3')
      const band = await p.evaluate(() => window.__zbBands().find(b => b.id === 'h:atlas-payments:2028-Q1')?.box ?? null)
      const s = await p.locator('#stage').boundingBox()
      let dl = Infinity
      if (band) {
        const [x, y, w, h] = band, cx = s.x + x + w / 2
        const [a, c] = await pixels19(p, [[cx, s.y + y + h - 10], [cx, s.y + y + h + 10]])
        const L = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
        dl = Math.abs(L(a) - L(c))
      }
      check('R19 P4 390 Refunds without tickets: the peeking Q1 2028 band is a tint over its column, not a slab', band != null && band[3] > 80 && dl < 12, `band ${JSON.stringify(band?.map(Math.round))}, luminance apart ${dl.toFixed(1)}`)
      await p.context().close()
    }

    // P5: an empty column said "0 epics and items" (Ledgerly's Later at 1440).
    {
      const p = await open19('d1440', '?in=p:ledgerly')
      const words = await p.evaluate(() => window.__zbText().filter(t => t.alpha > 0.5).map(t => ({ id: t.id, text: t.text })))
      const later = words.filter(t => t.id === 'h:ledgerly:later').map(t => t.text)
      check('R19 P5 1440 Ledgerly: the empty Later column says "Nothing here yet", never "0 epics and items"', later.includes('Nothing here yet') && !words.some(t => /\b0 epics and items\b/.test(t.text)), JSON.stringify(later))
      await p.context().close()
    }

    // P6: the epic selected behind its open item was ringed round its own edge, all of it off the map: it is ringed where it
    // shows (its band's strip at 1440), or not at all.
    for (const size of ['d1440', 'z200', 'p390']) {
      const p = await open19(size, '?in=i:sync-queue&at=i:e-sync')
      const r = await p.evaluate(() => ({ ring: window.__zbRing(), sel: window.__zb.selected(), W: document.getElementById('stage').clientWidth, H: document.getElementById('stage').clientHeight }))
      const box = r.ring?.box
      const seen = !!box && box[0] < r.W && box[1] < r.H && box[0] + box[2] > 0 && box[1] + box[3] > 0 && (box[0] >= 0 || box[1] >= 0 || box[0] + box[2] <= r.W || box[1] + box[3] <= r.H)
      check(`R19 P6 ${size}: the epic selected behind its open item is ringed where the ring shows, or not at all`, r.sel === 'i:e-sync' && (r.ring === null || seen), JSON.stringify(r))
      if (size === 'd1440') check('R19 P6 1440: there its ring runs round the strip that names it', seen && box[1] >= 0 && box[3] < 80, JSON.stringify(box))
      await p.context().close()
    }
  }
  // ======== end Round nineteen PAINT

  // ======== Round nineteen NAV (council N1-N5): every place the user can reach has one place, one picture and one
  // address. The place holds its selection at every depth; a double-click on the place you are in records nothing; Back
  // only climbs and is spent at the portfolio, Forward comes down again; the view a click or an arrow leaves is the view
  // its address reopens; a portfolio address reveals its product.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest19 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V19 = { d1440: [{ width: 1440, height: 900 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }], p320: [{ width: 320, height: 568 }, { touch: true }] }
    const open19 = async (size, q = '', reducedMotion = 'no-preference') => {
      const [viewport, opt] = V19[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch, reducedMotion })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest19(p)
      return p
    }
    const shot19 = (p, name) => p.screenshot({ path: `${SHOTS}/R19N-${name.replace(/\W+/g, '-')}.png` })
    const st19 = p => p.evaluate(() => ({ place: window.__zb.here().at(-1) ?? '', sel: window.__zb.selected(), url: decodeURIComponent(location.search), z: +window.__zb.zoom().toFixed(3), off: document.getElementById('btn-back').disabled, fwd: !document.getElementById('btn-forward').disabled }))
    const crumb19 = p => p.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].at(-1)?.dataset.node ?? '')
    const reopen19 = async (size, url) => { const f = await open19(size, url); const b = await st19(f); await f.context().close(); return b }
    /** Whether a reopened address shows what the live view showed: the same place, selection and zoom (within 1%). */
    const same19 = (a, b) => a.place === b.place && a.sel === b.sel && Math.abs(Math.log(a.z / b.z)) < 0.01
    const say19 = s => `${s.place || 'Portfolio'}${s.sel ? ` +${s.sel}` : ''} z ${s.z} ${s.url}`
    const box19 = (p, id) => p.evaluate(id => window.__zb.cardRect(id), id)
    const pointIn19 = async (p, id, fx, fy) => {
      const r = await box19(p, id), box = await p.locator('#canvas').boundingBox()
      const x0 = Math.max(4, r[0]), x1 = Math.min(box.width - 4, r[0] + r[2]), y0 = Math.max(4, r[1]), y1 = Math.min(box.height - 4, r[1] + r[3])
      return [box.x + x0 + (x1 - x0) * fx, box.y + y0 + (y1 - y0) * fy]
    }
    const touch19 = async p => { const cdp = await p.context().newCDPSession(p); return (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) }) }
    const tap19 = async (p, x, y, twice = false) => { const t = await touch19(p); for (let k = 0; k < (twice ? 2 : 1); k++) { await t('touchStart', [[x, y]]); await t('touchEnd', []); if (twice && !k) await p.waitForTimeout(90) } }
    const click19 = async (p, touch, x, y) => { if (touch) await tap19(p, x, y); else await p.mouse.click(x, y); await rest19(p) }
    const dbl19 = async (p, touch, x, y) => { if (touch) await tap19(p, x, y, true); else await p.mouse.dblclick(x, y); await rest19(p) }
    const pinch19 = async (p, x, y, d0, d1) => { const t = await touch19(p); await t('touchStart', [[x - d0, y], [x + d0, y]]); for (let s = 1; s <= 14; s++) { const d = d0 + ((d1 - d0) * s) / 14; await t('touchMove', [[x - d, y], [x + d, y]]); await p.waitForTimeout(16) } await t('touchEnd', []); await rest19(p) }
    const drag19 = async (p, touch, x, y, dx, dy) => {
      if (touch) { const t = await touch19(p); await t('touchStart', [[x, y]]); for (let s = 1; s <= 12; s++) { await t('touchMove', [[x + (dx * s) / 12, y + (dy * s) / 12]]); await p.waitForTimeout(20) } await t('touchEnd', []) }
      else { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 12 }); await p.mouse.up() }
      await rest19(p)
    }
    const key19 = async (p, key) => { await p.locator('#canvas').focus(); await p.keyboard.press(key); await rest19(p) }
    const back19 = async p => { if (!(await p.locator('#btn-back').isVisible())) await p.locator('#btn-more').click(); await p.locator('#btn-back').click(); await rest19(p) }
    const forward19 = async p => { if (!(await p.locator('#btn-forward').isVisible())) await p.locator('#btn-more').click(); if (await p.locator('#btn-forward').isEnabled()) await p.locator('#btn-forward').click(); else await p.keyboard.press('Escape'); await rest19(p) }
    /** Back pressed until it is spent: every press changes the place, and it is spent at the portfolio. */
    const backAll19 = async p => {
      const seen = [(await st19(p)).place]
      let stuck = 0
      for (let k = 0; k < 14 && !(await st19(p)).off; k++) { await back19(p); const s = (await st19(p)).place; if (s === seen.at(-1)) stuck++; seen.push(s) }
      const end = await st19(p)
      return { seen, end, ok: !stuck && end.off && end.place === '' }
    }
    const trail19 = r => `${r.seen.map(s => s || 'Portfolio').join(' > ')}; Back ${r.end.off ? 'off' : 'on'}`

    // N1: the place holds the selection at every depth. At the Sync epic's landing a click or an arrow onto "Stop the white
    // flash…" (beside the epic in This week) kept the epic the place and wrote ?in=i:e-sync&at=i:dark-flash (Neon 1, Opus 3).
    for (const [size, how] of [['d1440', 'click'], ['z200', 'click'], ['p390', 'tap'], ['d1440', 'ArrowDown'], ['p390', 'ArrowDown']]) {
      const p = await open19(size, how === 'ArrowDown' ? '?in=i:e-sync&at=i:sync-queue' : '?in=i:e-sync')
      if (how === 'ArrowDown') await key19(p, 'ArrowDown')
      else await click19(p, how === 'tap', ...(await pointIn19(p, 'i:dark-flash', 0.5, 0.2)))
      const a = await st19(p), crumb = await crumb19(p)
      await shot19(p, `N1-${size}-${how}-dark-flash`)
      const b = await reopen19(size, a.url)
      check(`R19 N1 ${size}: at the Sync epic a ${how} onto "Stop the white flash…" makes This week the place, writes ?in=h:harbor:week&at=i:dark-flash, and reopens the same`, a.url === '?in=h:harbor:week&at=i:dark-flash' && a.place === 'h:harbor:week' && crumb === 'h:harbor:week' && same19(a, b), `${say19(a)} crumb ${crumb}; reopened ${say19(b)}`)
      await p.context().close()
    }
    for (const size of ['d1440', 'p390']) {
      const p = await open19(size, '?in=i:sync-queue')
      await key19(p, 'ArrowRight')
      const a = await st19(p), crumb = await crumb19(p)
      await shot19(p, `N1-${size}-queue-arrow-right`)
      const b = await reopen19(size, a.url)
      check(`R19 N1 ${size}: on the queue's open face ArrowRight makes "Retry sends with backoff" the place: crumb, address and reopened view agree`, a.place === 'i:sync-retry' && a.sel === 'i:sync-retry' && crumb === 'i:sync-retry' && a.url === '?at=i:sync-retry' && same19(a, b), `${say19(a)} crumb ${crumb}; reopened ${say19(b)}`)
      await p.context().close()
    }
    for (const [size, q, url, place, sel] of [['d1440', '?in=i:e-sync&at=i:dark-flash', '?in=h:harbor:week&at=i:dark-flash', 'h:harbor:week', 'i:dark-flash'], ['p390', '?in=i:e-sync&at=i:dark-flash', '?in=h:harbor:week&at=i:dark-flash', 'h:harbor:week', 'i:dark-flash'], ['d1440', '?in=h:harbor:week&at=h:harbor:month', '?in=p:harbor&at=h:harbor:month', 'p:harbor', 'h:harbor:month'], ['d1440', '?in=p:harbor&at=p:ledgerly', '?in=all&at=p:ledgerly', '', 'p:ledgerly']]) {
      const p = await open19(size, q), a = await st19(p)
      check(`R19 N1/N5 ${size}: the hand-made ${q} opens as the app writes it, ${url}`, a.url === url && a.place === place && a.sel === sel, say19(a))
      await p.context().close()
    }

    // N2: a double-click on the place you are in wrote ?at=<place> with nothing selected and left dead Back presses (Fable 2).
    for (const [size, q, id, fy, up] of [['d1440', '?in=i:e-sync', 'i:e-sync', 0.03, 'h:harbor:week'], ['d1440', '?in=p:harbor', 'p:harbor', 0.03, ''], ['d1920', '?in=p:atlas-payments', 'p:atlas-payments', 0.02, '']]) {
      const p = await open19(size, q)
      await dbl19(p, false, ...(await pointIn19(p, id, 0.5, fy)))
      const a = await st19(p)
      await back19(p)
      const b = await st19(p)
      check(`R19 N2 ${size}: a double-click on ${id}, the place, keeps ${q} with nothing selected, and the next Back climbs out of it`, a.url === q && a.place === id && a.sel === null && b.place === up, `${say19(a)}; after Back ${say19(b)}`)
      await p.context().close()
    }

    // N3: Back only climbs. Escape's step out of Search's epic, then Backspace, went back down into the epic (Opus 7); after
    // double-click and wheel travel out to the portfolio Back left the portfolio again (Fable 4).
    {
      const p = await open19('d1440', '?in=h:harbor:month')
      await dbl19(p, false, ...(await pointIn19(p, 'i:e-search', 0.5, 0.1)))
      const dived = await st19(p)
      await key19(p, 'Escape')
      const out = await st19(p)
      await key19(p, 'Backspace')
      const r = await backAll19(p)
      check('R19 N3 d1440: into Search\'s epic, Escape steps out to This month, and Backspace climbs to Harbor, never back into the epic, then to the portfolio', dived.place === 'i:e-search' && out.place === 'h:harbor:month' && r.seen[0] === 'p:harbor' && !r.seen.includes('i:e-search') && r.ok, `${say19(dived)} > Esc ${say19(out)} > ${trail19(r)}`)
      await p.context().close()
    }
    for (const size of ['d1440', 'z200']) {
      const p = await open19(size, '?in=h:harbor:week')
      await dbl19(p, false, ...(await pointIn19(p, 'i:e-sync', 0.5, 0.1)))
      for (let k = 0; k < 16 && (await st19(p)).place !== ''; k++) { const b = await p.locator('#canvas').boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.wheel(0, 240); await rest19(p) }
      const out = await st19(p)
      await dbl19(p, false, ...(await pointIn19(p, 'p:ledgerly', 0.5, 0.1)))
      const r = await backAll19(p)
      check(`R19 N3 ${size}: into Sync from This week, wheeled out to the portfolio, into Ledgerly: Back climbs to the portfolio and is spent there, never below it`, out.place === '' && r.ok && r.seen.indexOf('') === r.seen.length - 1, `wheeled to ${say19(out)}; ${trail19(r)}`)
      await p.context().close()
    }
    for (const size of ['d1440', 'p390']) {
      const p = await open19(size, '?in=i:e-sync')
      await back19(p)
      const up = await st19(p)
      await forward19(p)
      const down = await st19(p)
      check(`R19 N3 ${size}: Back from a fresh ?in=i:e-sync steps up to This week, and Forward comes down again to the epic`, up.place === 'h:harbor:week' && up.fwd && down.place === 'i:e-sync', `${say19(up)} > Forward ${say19(down)}`)
      await p.context().close()
    }
    {
      const p = await open19('d1440')
      await p.locator('#canvas').focus(); await p.keyboard.press('?')
      const line = await p.evaluate(() => [...document.querySelectorAll('dialog[open] dd')].map(d => d.textContent).find(t => /^Back/.test(t)) ?? '')
      check('R19 N3 d1440: Help says what Back does: it climbs, never into a place stepped out of, to the portfolio', /never into a place you stepped out of/.test(line) && /portfolio/.test(line), line)
      await p.context().close()
    }

    // N4: the view a click or an arrow leaves is the view its address reopens. A click on This month at This week's
    // landing left Harbor the place at z 6.49, reopened at 3.94; an arrow into This month z 6.49, reopened 7.94 (Opus 5).
    for (const [size, how, motion] of [['d1440', 'click', 'no-preference'], ['d1440', 'arrow', 'no-preference'], ['z200', 'click', 'no-preference'], ['d1440', 'click', 'reduce']]) {
      const p = await open19(size, '?in=h:harbor:week', motion)
      if (how === 'click') await click19(p, false, ...(await pointIn19(p, 'h:harbor:month', 0.15, 0.04)))
      else { await p.locator('#canvas').focus(); for (let k = 0; k < 6 && (await st19(p)).place !== 'h:harbor:month'; k++) await key19(p, 'ArrowRight') }
      const a = await st19(p)
      await shot19(p, `N4-${size}-${how}-${motion}`)
      const b = await reopen19(size, a.url)
      check(`R19 N4 ${size}${motion === 'reduce' ? ' reduced motion' : ''}: a ${how} from This week into This month rests where its address reopens: the same place, selection and zoom`, a.place !== 'h:harbor:week' && same19(a, b), `live ${say19(a)}; reopened ${say19(b)}`)
      await p.context().close()
    }

    // N4: an item clicked inside an epic beside the place rests on the epic's landing, drawn as itself: from Payments' Q3
    // a click on "Pilot currency conversion" in Q2's epic flew to Payments, the item folded out of sight in its epic.
    {
      const p = await open19('d1440', '?in=h:atlas-payments:2027-Q3')
      await click19(p, false, ...(await pointIn19(p, 'i:it-paym-2-4', 0.5, 0.2)))
      const a = await st19(p), drawn = await p.evaluate(() => window.__zbCards().some(c => c.id === 'i:it-paym-2-4' && c.box[2] > 120))
      await shot19(p, 'N4-d1440-payments-q2-item')
      const b = await reopen19('d1440', a.url)
      check('R19 N4 d1440: from Payments\' Q3 a click on "Pilot currency conversion" in Q2\'s epic rests on the epic\'s landing with the item drawn and selected, as its address reopens', a.place === 'i:it-paym-e2' && a.sel === 'i:it-paym-2-4' && drawn && same19(a, b), `live ${say19(a)} drawn ${drawn}; reopened ${say19(b)}`)
      await p.context().close()
    }

    // N5: a portfolio address reveals its product where the portfolio is read by panning (Neon 2); one naming a card the
    // portfolio does not draw selects its product (Fable 8).
    for (const size of ['p320', 'z200', 'p390']) {
      const p = await open19(size, '?in=all&at=p:atlas-design-system')
      const a = await st19(p)
      const whole = await p.evaluate(() => { const r = window.__zb.cardRect('p:atlas-design-system'), s = document.getElementById('stage'); return !!r && r[1] >= -0.5 && r[1] + r[3] <= s.clientHeight + 0.5 && r[0] >= -0.5 && r[0] + r[2] <= s.clientWidth + 0.5 })
      await shot19(p, `N5-${size}-design-system`)
      check(`R19 N5 ${size}: ?in=all&at=p:atlas-design-system opens the portfolio with Design System selected and whole on the map`, a.place === '' && a.sel === 'p:atlas-design-system' && whole, `${say19(a)} rect ${JSON.stringify(await box19(p, 'p:atlas-design-system'))}`)
      await p.context().close()
    }
    {
      const p = await open19('d1440', '?in=all&at=i:sync-queue'), a = await st19(p)
      check('R19 N5 d1440: ?in=all&at=i:sync-queue, an item the portfolio does not draw, selects Harbor there', a.place === '' && a.sel === 'p:harbor' && a.url === '?in=all&at=p:harbor', say19(a))
      await p.context().close()
    }

    // Fuzz: seeded clicks, double-clicks, keys, wheel or pinch, drags and minimap clicks from five starts at 1440, 390 and
    // 200%. After every move the address reopens the same place, selection and zoom; then Back, pressed until it is spent,
    // changes the place every press and is spent at the portfolio.
    {
      let seed = 1901
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      const badBack = [], badReload = [], runs = []
      let n = 0, navs = 0
      for (const size of ['d1440', 'p390', 'z200']) {
        const touch = size === 'p390'
        for (const q of ['', '?in=h:harbor:week', '?in=i:e-sync&at=i:sync-queue', '?in=p:harbor', '?in=h:atlas-payments:2027-Q3']) {
          const p = await open19(size, q), moves = []
          let pictured = true
          for (let m = 0; m < 6; m++) {
            const b = await p.locator('#canvas').boundingBox(), r = rnd()
            const cards = await p.evaluate(() => { const s = document.getElementById('stage'); return window.__zbCards().filter(c => c.box[2] > 30 && c.box[3] > 24 && c.box[0] > 0 && c.box[1] > 0 && c.box[0] + c.box[2] < s.clientWidth && c.box[1] + 20 < s.clientHeight * 0.8).map(c => c.id) })
            const id = cards[Math.floor(rnd() * cards.length)] ?? null, pt = id ? await pointIn19(p, id, 0.5, 0.15) : [b.x + b.width / 2, b.y + b.height / 2]
            let how
            if (r < 0.25) { await click19(p, touch, ...pt); how = `click ${id}` }
            else if (r < 0.4) { await dbl19(p, touch, ...pt); how = `double ${id}` }
            else if (r < 0.65) { const key = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Enter', 'Escape'][Math.floor(rnd() * 6)]; await key19(p, key); how = key }
            else if (r < 0.8) {
              const inward = rnd() < 0.6
              if (touch) await pinch19(p, pt[0], pt[1], inward ? 30 : 60, inward ? 60 : 30)
              else { await p.mouse.move(...pt); await p.mouse.wheel(0, inward ? -240 : 240); await rest19(p) }
              how = `${touch ? 'pinch' : 'wheel'} ${inward ? 'in' : 'out'} at ${id}`
            } else if (r < 0.9 || touch) {
              const dx = Math.round((rnd() - 0.5) * b.width), dy = Math.round((rnd() - 0.5) * b.height)
              await drag19(p, touch, b.x + b.width / 2, b.y + b.height / 2, dx, dy); how = `drag ${dx},${dy}`
            } else {
              const mm = await p.locator('#minimap').boundingBox()
              await p.mouse.click(mm.x + 12 + rnd() * (mm.width - 24), mm.y + 10 + rnd() * (mm.height - 20)); await rest19(p); how = 'minimap'
            }
            // A quote clicked or entered opens the reader over the map: Escape closes it, the map as it was.
            if (await p.evaluate(() => !document.getElementById('reader').hidden)) { await p.keyboard.press('Escape'); await rest19(p); how += ', reader closed' }
            const a = await st19(p), back = await reopen19(size, a.url)
            n++
            moves.push(`${how} > ${a.place || 'Portfolio'}${a.sel ? ` +${a.sel}` : ''}`)
            // The zoom is the address's own after a click, a key or a minimap click from a view that reopened the same; a
            // wheel or pinch turn or a drag rests at the zoom it is let go at, which an address cannot say: there, and after
            // one, the place and the selection.
            const nav = !/^(wheel|pinch|drag)/.test(how) && pictured
            if (nav ? !same19(a, back) : a.place !== back.place || a.sel !== back.sel) { badReload.push(`${size} ${q || '/'} ${how}${nav ? '' : ' (place, selection)'}: ${say19(a)} reopens ${say19(back)}`); await shot19(p, `fuzz-reload-${size}-${n}`) }
            if (nav) navs++
            pictured = same19(a, back)
          }
          const res = await backAll19(p)
          runs.push(`${size} ${q || '/'}: ${trail19(res)}`)
          if (!res.ok) { badBack.push(`${size} ${q || '/'} [${moves.join('; ')}]: ${trail19(res)}`); await shot19(p, `fuzz-back-${size}-${q}`) }
          await p.context().close()
        }
      }
      check(`R19 fuzz d1440, p390 and z200: after each of ${n} seeded clicks, double-clicks, keys, wheel or pinch turns, drags and minimap clicks, reload restores the same place and selection, and the same zoom after each of ${navs} clicks and keys from a view that reopened the same`, !badReload.length && n === 90 && navs >= 30, badReload.join(' | ') || `${n} moves, ${navs} with the zoom`)
      check('R19 fuzz d1440, p390 and z200: after those moves from each of 5 starts, every Back press changes the place and Back ends disabled at the portfolio', !badBack.length && runs.length === 15, badBack.join(' | ') || runs.join(' | '))
    }
  }
  // ======== end Round nineteen NAV

  // ======== Round twenty PAINT (council P1-P6): a notice never covers the place's name; a desktop "+1 link" keeps 6 px off
  // every card; a folded epic's link chip is off its foot row; a phone names the epic selected behind its open item under
  // the crumbs, or draws nothing; an empty Later says so once; a column keeps one text size from rest to rest.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes20 = { d1440: [{ width: 1440, height: 900 }, {}], w1000: [{ width: 1000, height: 640 }, {}], d1920: [{ width: 1920, height: 1080 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], p320: [{ width: 320, height: 568 }, { touch: true, dpr: 2 }] }
    const rest20 = async p => { for (const ms of [400, 150, 0]) { await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 90000 }); await p.waitForTimeout(ms) } }
    const open20 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes20[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest20(p)
      return p
    }

    // P1: 320 ?in=i:e-sync&at=i:nope: the two-line notice "Part of that link names a card…" (34 px, docked over the map's top)
    // covered "Sync you can trust" for seven seconds. While it shows the place's name is wholly under it; once it goes the
    // view is the place's own landing again, as its address opens it.
    {
      const runs = []
      for (const [size, q] of [['p320', '?in=i:e-sync'], ['p320', '?in=h:harbor:week'], ['p390', '?in=i:e-sync']]) {
        const look = p => p.evaluate(() => {
          const n = document.getElementById('notice'), s = document.getElementById('stage').getBoundingClientRect(), place = window.__zb.here().at(-1)
          const names = window.__zbText().filter(t => t.alpha > 0.5 && t.id === place && /^(title|htitle|hsticky)$/.test(t.role)).map(t => t.box[1])
          return { place, notice: n.hidden || !n.getClientRects().length ? 0 : n.getBoundingClientRect().bottom - s.top, name: names.length ? Math.min(...names) : null, view: window.__zb.view() }
        })
        const own = await open20(size, q), landing = await look(own)
        await own.context().close()
        const p = await open20(size, `${q}&at=i:nope`), on = await look(p)
        await p.waitForFunction(() => document.getElementById('notice').hidden, null, { timeout: 15000 }); await rest20(p)
        const off = await look(p)
        await p.context().close()
        runs.push({ size, q, ok: on.notice > 0 && on.name != null && on.name >= on.notice && Math.abs(off.view.y - landing.view.y) * landing.view.z < 1 && Math.abs(off.view.z / landing.view.z - 1) < 0.001, on: [Math.round(on.notice), on.name && Math.round(on.name)], off: Math.round((off.view.y - landing.view.y) * landing.view.z) })
      }
      check("R20 P1 320 and 390: a link's notice docked over the map's top never covers the place's name, and once it goes the view is the place's landing", runs.every(r => r.ok), JSON.stringify(runs))
    }

    // P5: an empty Later read "Not planned yet." over "Nothing here yet" (1440 Ledgerly): one line says it.
    {
      const said = {}
      for (const size of ['d1440', 'p390']) {
        const p = await open20(size, '?in=p:ledgerly')
        said[size] = await p.evaluate(() => window.__zbText().filter(t => t.id === 'h:ledgerly:later' && t.alpha > 0.5 && t.role !== 'title' && t.role !== 'htitle').map(t => t.text))
        await p.context().close()
      }
      check('R20 P5 1440 and 390 Ledgerly: the empty Later column says "Nothing here yet" and nothing else under its name', Object.values(said).every(l => l.length === 1 && l[0] === 'Nothing here yet'), JSON.stringify(said))
    }

    // P2: a wide map's "+1 link" stub kept only chipSpot's 1 px off a card its line does not leave (1000 x 640 Harbor's This
    // week panned: 1.1 px over Move Export's top, 3.4 px beside Share a note): 6 px, as every chip keeps. Two such views,
    // then seeded pans from twelve landings.
    {
      const gaps = p => p.evaluate(() => {
        const cards = window.__zbCards()
        const gap = (a, c) => { const dx = Math.max(c[0] - a[0] - a[2], a[0] - c[0] - c[2], 0), dy = Math.max(c[1] - a[1] - a[3], a[1] - c[1] - c[3], 0); return dx > 0 || dy > 0 ? Math.hypot(dx, dy) : -1 }
        return window.__zbChips().filter(c => c.stub).map(c => ({ text: c.text, near: c.near, gap: Math.min(...cards.filter(k => k.id !== c.near).map(k => gap(c.pill, k.box))) }))
      })
      const panTo = async (p, x, y) => { const v = await p.evaluate(() => window.__zb.view()); await p.evaluate(([dx, dy]) => window.__zbPan(dx, dy), [(v.x - x) * v.z, (v.y - y) * v.z]); await p.waitForTimeout(150) }
      const stubs = [], close = []
      for (const [x, y] of [[121.486, 202.145], [192.214, 292.747]]) {
        const p = await open20('w1000', '?in=h:harbor:week')
        await panTo(p, x, y)
        for (const s of await gaps(p)) { stubs.push(s); if (s.gap < 5.99) close.push(`(${x}, ${y}) ${s.text} near ${s.near} ${s.gap.toFixed(1)} px`) }
        await p.context().close()
      }
      let seed = 7
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      for (const q of ['?in=i:sync-queue', '?in=i:e-sync', '?in=h:harbor:week', '?in=h:harbor:month', '?in=i:dark-flash', '?in=i:e-share', '?in=p:harbor', '?in=i:sync-merge', '?in=h:atlas-payments:2027-Q3', '?in=i:it-paym-e3', '?in=p:atlas-payments', '?in=h:harbor:later']) {
        const p = await open20('w1000', q)
        for (let k = 0; k < 12; k++) {
          if (k) { await p.evaluate(([dx, dy]) => window.__zbPan(dx, dy), [(rnd() - 0.5) * 900, (rnd() - 0.5) * 700]); await p.waitForTimeout(120) }
          for (const s of await gaps(p)) { stubs.push(s); if (s.gap < 5.99) close.push(`${q} pan ${k}: ${s.text} near ${s.near} ${s.gap.toFixed(1)} px`) }
        }
        await p.context().close()
      }
      check('R20 P2 1000 x 640: every wide map "+N link" stub keeps 6 px off every card its line does not leave', stubs.length >= 1 && !close.length, close.join(' | ') || `${stubs.length} stubs`)
    }

    // P3: 200% Payments Q3: the folded refunds epic's "blocks: Automate refund flow" sat inside its foot row beside "0 of 5
    // done" (390 and 320 too, there as "+1 link"): off that row, a tappable stub in its own card beside its name's last line
    // (the room it has), 2 px off every word and 4 off its bar; at 1440 a chip off the card.
    {
    const bad = [], seen = []
    for (const size of ['z200', 'p390', 'p320', 'd1440']) {
      const p = await open20(size, '?in=h:atlas-payments:2027-Q3')
      const r = await p.evaluate(() => {
        const id = 'i:it-paym-e3', words = window.__zbText().filter(t => t.alpha > 0.5 && t.role !== 'chip')
        const card = window.__zb.cardRect(id), foot = words.find(t => t.id === id && t.role === 'foot')?.box, title = words.find(t => t.id === id && t.role === 'title')
        // The name's last line's own box: its share of the block's width as the widest line's (one font, any size).
        const g = document.createElement('canvas').getContext('2d'); g.font = 'bold 40px sans-serif'
        const lines = title ? title.text.split('\n') : [], wide = Math.max(...lines.map(s => g.measureText(s).width)), lh = title ? title.box[3] / lines.length : 0
        const last = title && [title.box[0] + (title.box[2] * g.measureText(lines.at(-1)).width) / wide, title.box[1] + lh * (lines.length - 1), 0, lh]
        const others = words.filter(t => t !== title).map(t => t.box), bars = window.__zbBars().map(b => b.box).filter(Boolean)
        return { card, foot, title: title?.box, last, others, bars, chips: window.__zbChips().filter(c => c.near === id).map(c => ({ text: c.text, stub: c.stub, pill: c.pill })) }
      })
      const ov = (a, b, e) => a[0] < b[0] + b[2] + e && b[0] < a[0] + a[2] + e && a[1] < b[1] + b[3] + e && b[1] < a[1] + a[3] + e
      const [x, y, w, h] = r.card, why = []
      if (r.chips.length !== 1) why.push(`${r.chips.length} chips`)
      for (const c of r.chips) {
        const [px, py, pw, ph] = c.pill
        if (r.foot && px < x + w && x < px + pw && py < r.foot[1] + r.foot[3] + 2 && r.foot[1] - 2 < py + ph) why.push('on its foot row')
        if (c.stub) {
          if (px < x || py < y || px + pw > x + w || py + ph > y + h) why.push('a stub outside its card')
          if (r.others.some(b => ov(c.pill, b, 1.99))) why.push('on a word')
          if (r.bars.some(b => ov(c.pill, b, 3.99))) why.push('on its bar')
          // Beside its name's last line, never over the lines above it.
          if (r.title && ov(c.pill, r.title, 1.99) && (py < r.last[1] - 0.5 || px < r.last[0] + 1.99)) why.push('on its name')
        } else if (!(py + ph <= y - 5.99 || py >= y + h + 5.99)) why.push('a chip on its card')
        if (!/Automate refund flow|\+1 link/.test(c.text)) why.push(`says "${c.text}"`)
      }
      const say = `${size} ${why.join(',') || 'ok'} ${JSON.stringify({ card: r.card.map(Math.round), foot: r.foot?.map(Math.round), last: r.last?.map(Math.round), chips: r.chips.map(c => ({ ...c, pill: c.pill.map(Math.round) })) })}`
      seen.push(say); if (why.length) bad.push(say)
      await p.context().close()
    }
    check("R20 P3 200%, 390, 320 and 1440 Payments Q3: the folded epic's link is off its foot row: a stub in its card beside its name's last line, off its words and bar, or at 1440 a chip off the card", !bad.length, bad.join(' | ') || seen.join(' | '))
    }

    // P4: 390 the queue's landing with its epic selected drew the epic's ring under the tall open item: its foot showed as two
    // 10 px line ends at the map's edges, mid-map, and nothing named the epic. A ring is drawn where more than its foot shows
    // (round the strip that names it at 1440), else not at all.
    {
      const rings = {}
      for (const size of ['p390', 'p320', 'z200', 'd1440']) {
        const p = await open20(size, '?in=i:sync-queue&at=i:e-sync')
        rings[size] = await p.evaluate(() => ({ ring: window.__zbRing(), sel: window.__zb.selected() }))
        await p.context().close()
      }
      const strip = rings.d1440.ring?.box
      check('R20 P4 390, 320, 200% and 1440: the epic selected behind its open item is ringed with its top on the map (round the strip that names it at 1440), or not at all', Object.values(rings).every(r => r.sel === 'i:e-sync' && (r.ring === null || r.ring.box[1] >= 0)) && !!strip && strip[3] < 80, JSON.stringify(rings))
    }

    // P6: 390 Harbor's Later scrolled by a finger drew its open faces' names at 21.1, then 18.2, then 23.5 px at its rests (the
    // faces side by side shared the smallest scale of those on the map, each fitted to the part the map's edge left): one
    // size at every rest while Later is the place. Real touches, a fifth of the map up each (170 px at 390, as Fable's).
    {
    const runs = {}
    for (const size of ['p390', 'p320']) {
      const p = await open20(size, '?in=h:harbor:later'), cdp = await p.context().newCDPSession(p)
      const { width: W, height: H } = p.viewportSize()
      const names = () => p.evaluate(() => ({ place: window.__zb.here().at(-1), px: window.__zbText().filter(t => t.role === 'otitle' && t.alpha > 0.5).map(t => +t.px.toFixed(1)) }))
      const seen = [await names()]
      for (let k = 0; k < 4; k++) {
        let T = Date.now() / 1000
        const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: y == null ? [] : [{ x: W / 2, y, id: 1 }] })
        await t('touchStart', H * 0.7)
        for (let s = 1; s <= 22; s++) { T += 0.016; await t('touchMove', H * 0.7 - (H * 0.2 * s) / 22) }
        T += 0.016; await t('touchEnd')
        await p.waitForTimeout(300); await rest20(p)
        seen.push(await names())
      }
      runs[size] = seen
      await p.context().close()
    }
    const one = seen => { const later = seen.filter(s => s.place === 'h:harbor:later'); return later.length >= 3 && later.every(s => s.px.length > 0) && new Set(later.flatMap(s => s.px)).size === 1 }
    check("R20 P6 390 and 320 Harbor Later: at its landing and each rest of four finger scrolls in it the open faces' names are one size", Object.values(runs).every(one), JSON.stringify(runs))
    }
  }
  // ======== end Round twenty PAINT

  // ======== Round twenty NAV (council N1-N3): every Back press is a step up. An ancestor's crumb steps up in place as
  // Escape and Fit do, so Back never dives back into the place left and Forward comes down to it; a minimap move drops
  // the visits at or below where it lands; a jump across (a double-click into the next column, a chip) is never undone
  // sideways; Forward after a step up restores how far the entry had climbed; an arrow at a place's own zoom rests where
  // its address reopens.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const rest20 = async p => { await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(450); await p.waitForFunction(() => window.__zb.settled()); await p.waitForTimeout(150); await p.waitForFunction(() => window.__zb.settled()) }
    const V20 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true }] }
    const open20 = async (size, q = '') => {
      const [viewport, opt] = V20[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: opt.dpr ?? 1, hasTouch: !!opt.touch, isMobile: !!opt.touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await rest20(p)
      return p
    }
    const shot20 = (p, name) => p.screenshot({ path: `${SHOTS}/R20N-${name.replace(/\W+/g, '-')}.png` })
    // The place's depth: 1 the portfolio, 2 a product, one more for each card further in.
    const st20 = p => p.evaluate(() => ({ place: window.__zb.here().at(-1) ?? '', depth: window.__zb.here().length, sel: window.__zb.selected(), url: decodeURIComponent(location.search), off: document.getElementById('btn-back').disabled, fwd: !document.getElementById('btn-forward').disabled }))
    const box20 = (p, id) => p.evaluate(id => window.__zb.cardRect(id), id)
    const pointIn20 = async (p, id, fx, fy) => {
      const r = await box20(p, id), box = await p.locator('#canvas').boundingBox()
      const x0 = Math.max(4, r[0]), x1 = Math.min(box.width - 4, r[0] + r[2]), y0 = Math.max(4, r[1]), y1 = Math.min(box.height - 4, r[1] + r[3])
      return [box.x + x0 + (x1 - x0) * fx, box.y + y0 + (y1 - y0) * fy]
    }
    const touch20 = async p => { const cdp = await p.context().newCDPSession(p); return (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) }) }
    const tap20 = async (p, x, y, twice = false) => { const t = await touch20(p); for (let k = 0; k < (twice ? 2 : 1); k++) { await t('touchStart', [[x, y]]); await t('touchEnd', []); if (twice && !k) await p.waitForTimeout(90) } }
    const key20 = async (p, key) => { await p.locator('#canvas').focus(); await p.keyboard.press(key); await rest20(p) }
    // The crumbs shown: a phone or 200% shows the place's and its parent's.
    const crumbs20 = p => p.evaluate(() => [...document.querySelectorAll('#crumbs .crumb')].filter(c => c.getBoundingClientRect().width > 0).map(c => c.dataset.node))
    const crumb20 = async (p, id) => { await p.locator(`#crumbs .crumb[data-node="${id}"]`).click(); await rest20(p) }
    const back20 = async p => { if (!(await p.locator('#btn-back').isVisible())) await p.locator('#btn-more').click(); await p.locator('#btn-back').click(); await rest20(p) }
    const forward20 = async p => { if (!(await p.locator('#btn-forward').isVisible())) await p.locator('#btn-more').click(); if (await p.locator('#btn-forward').isEnabled()) await p.locator('#btn-forward').click(); await rest20(p) }
    /** Back pressed until it is spent: whether every press went strictly shallower and it is spent at the portfolio. */
    const backAll20 = async p => {
      const seen = [await st20(p)]
      let deeper = 0
      for (let k = 0; k < 14 && !(await st20(p)).off; k++) { await back20(p); const s = await st20(p); if (s.depth >= seen.at(-1).depth) deeper++; seen.push(s) }
      const end = seen.at(-1)
      return { seen: seen.map(s => s.place), ok: !deeper && end.off && end.place === '' }
    }
    const trail20 = r => `${r.seen.map(s => s || 'Portfolio').join(' > ')}${r.ok ? '' : ' (not each a step up to the portfolio)'}`
    const mini20 = (p, id, fy = 0.5) => p.evaluate(([id, fy]) => {
      const m = document.getElementById('minimap').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(), v = window.__zb.view()
      const toW = r => [v.x + (r[0] - s.width / 2) / v.z, v.y + (r[1] - s.height / 2) / v.z, r[2] / v.z, r[3] / v.z]
      const w = toW(window.__zb.cardRect('')), k = Math.min((m.width - 12) / w[2], (m.height - 12) / w[3])
      const ox = (m.width - w[2] * k) / 2, oy = (m.height - w[3] * k) / 2, c = toW(window.__zb.cardRect(id))
      return [m.left + ox + (c[0] - w[0] + c[2] / 2) * k, m.top + oy + (c[1] - w[1] + c[3] * fy) * k]
    }, [id, fy])

    // N1: every ancestor crumb shown steps up in place: Back climbs a level a press to the portfolio, never back into the
    // place left, and Forward right after the crumb comes down to it again (Neon 1: from Persist the Harbor Notes crumb
    // recorded a step, so Back dived back into Persist and Forward stayed off). A desktop shows every ancestor's crumb; a
    // phone and 200% show the parent's, so there each level is left in turn.
    for (const size of ['d1440', 'p390', 'z200']) {
      const bad = [], seen = []
      const cases = size === 'd1440' ? [['i:sync-queue', 'p:harbor'], ['i:sync-queue', 'h:harbor:week'], ['i:sync-queue', 'i:e-sync']] : [['i:sync-queue', 'i:e-sync'], ['i:e-sync', 'h:harbor:week'], ['h:harbor:week', 'p:harbor']]
      for (const [from, id] of cases) {
        const p = await open20(size, `?in=${from}`)
        const shown = (await crumbs20(p)).includes(id)
        await crumb20(p, id)
        const a = await st20(p)
        await shot20(p, `N1-${size}-crumb-${id}`)
        const r = await backAll20(p)
        await p.goto(`${BASE}/?in=${from}`); await p.waitForFunction(() => window.__zb?.ready()); await rest20(p)
        await crumb20(p, id); await forward20(p)
        const down = await st20(p)
        const line = `from ${from} the ${id} crumb${shown ? '' : ' (not shown)'}: ${trail20(r)}; Forward ${down.place}`
        seen.push(line)
        if (!shown || a.place !== id || !r.ok || r.seen.includes(from) || down.place !== from) bad.push(line)
        await p.context().close()
      }
      check(`R20 N1 ${size}: each ancestor crumb shown (Harbor Notes, This week, Sync) steps up in place: Back climbs a level a press to the portfolio, never into the place left, and Forward comes down to it`, !bad.length, bad.join(' | ') || seen.join(' | '))
    }

    // N1: Fable's sequences from ?in=h:harbor:week: the Harbor Notes crumb, or minimap clicks on This month and Harbor,
    // then ArrowLeft, Enter, ArrowRight. Back gave Harbor, This week, Harbor, portfolio (crumb) and Harbor, This month, This
    // week, Harbor, portfolio (minimap).
    {
      const bad = [], seen = []
      for (const how of ['crumb', 'minimap']) {
        const p = await open20('d1440', '?in=h:harbor:week')
        if (how === 'crumb') await crumb20(p, 'p:harbor')
        else {
          // This month's column on the minimap, then Harbor's top edge (a click there may land on the column under it).
          await p.mouse.click(...(await mini20(p, 'h:harbor:month'))); await rest20(p)
          await p.mouse.click(...(await mini20(p, 'p:harbor', 0.01))); await rest20(p)
        }
        const at = await st20(p)
        for (const k of ['ArrowLeft', 'Enter', 'ArrowRight']) await key20(p, k)
        const r = await backAll20(p)
        seen.push(`${how}: at ${at.place}, then ${trail20(r)}`)
        if ((how === 'crumb' ? at.place !== 'p:harbor' : !/harbor/.test(at.place)) || !r.ok) bad.push(`${how}: at ${at.place}, then ${trail20(r)}`)
        await p.context().close()
      }
      check('R20 N1 d1440: from This week the Harbor Notes crumb, or minimap clicks into Harbor, then ArrowLeft, Enter, ArrowRight: Back climbs a level a press to the portfolio', !bad.length, bad.join(' | ') || seen.join(' | '))
    }

    // N1: a minimap click from the queue to Ledgerly's This month drops the visits at or below it: Back climbs out of
    // Ledgerly, never sideways or down into Harbor's This week or the queue (it returned to the queue).
    {
      const p = await open20('d1440', '?in=h:harbor:week')
      await p.mouse.dblclick(...(await pointIn20(p, 'i:e-sync', 0.5, 0.05))); await rest20(p)
      await p.mouse.dblclick(...(await pointIn20(p, 'i:sync-queue', 0.5, 0.2))); await rest20(p)
      const deep = await st20(p)
      await p.mouse.click(...(await mini20(p, 'h:ledgerly:month'))); await rest20(p)
      const a = await st20(p)
      await shot20(p, 'N1-d1440-minimap-ledgerly')
      const r = await backAll20(p)
      check('R20 N1 d1440: from the queue a minimap click into Ledgerly\'s This month, then Back climbs a level a press to the portfolio, never to This week or the queue', deep.place === 'i:sync-queue' && /ledgerly/.test(a.place) && r.ok && !r.seen.some(s => /harbor:week|sync-queue/.test(s)), `${deep.place} > minimap ${a.place} > ${trail20(r)}`)
      await p.context().close()
    }

    // N2: Forward after a step up restores how far the entry had climbed. Into This week and Sync from Harbor, then Fit (or
    // the Portfolio crumb) and Forward: Back skipped This week (Fit) or Harbor (the crumb).
    {
      const bad = [], seen = []
      for (const how of ['Fit', 'Portfolio crumb']) {
        const p = await open20('d1440', '?in=p:harbor')
        await p.mouse.dblclick(...(await pointIn20(p, 'h:harbor:week', 0.5, 0.02))); await rest20(p)
        await p.mouse.dblclick(...(await pointIn20(p, 'i:e-sync', 0.5, 0.05))); await rest20(p)
        const deep = await st20(p)
        if (how === 'Fit') { await p.locator('#zoom-fit').click(); await rest20(p) } else await crumb20(p, (await crumbs20(p))[0])
        const up = await st20(p)
        await forward20(p)
        const down = await st20(p)
        const r = await backAll20(p)
        const line = `${deep.place} > ${how} ${up.place || 'Portfolio'} > Forward ${down.place} > ${trail20(r)}`
        seen.push(line)
        if (deep.place !== 'i:e-sync' || down.place !== 'i:e-sync' || r.seen.join() !== 'i:e-sync,h:harbor:week,p:harbor,' || !r.ok) bad.push(line)
        await p.context().close()
      }
      check('R20 N2 d1440: into This week and Sync, then Fit or the Portfolio crumb, then Forward: Back climbs Sync > This week > Harbor > Portfolio, skipping no level', !bad.length, bad.join(' | ') || seen.join(' | '))
    }

    // N3: at 200% an arrow up a tall column rested 142 px below where its address reopens (Fable 6: from the queue
    // ArrowDown twice, ArrowRight into This month, ArrowUp). After every arrow at the place's own zoom the picture is the
    // reopened one, within 1.5 px; the same up and down Payments' Q3 2027.
    {
      const bad = [], seen = []
      for (const [q, keys, ids] of [['?in=i:sync-queue', ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown'], ['p:harbor', 'h:harbor:month']], ['?in=h:atlas-payments:2027-Q3', ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp'], ['p:atlas-payments', 'h:atlas-payments:2027-Q3']]]) {
        const p = await open20('z200', q)
        for (const k of keys) {
          await key20(p, k)
          const a = await st20(p), live = await p.evaluate(ids => ids.map(id => window.__zb.cardRect(id)), ids)
          const f = await open20('z200', a.url), again = await f.evaluate(ids => ids.map(id => window.__zb.cardRect(id)), ids)
          await f.context().close()
          const off = Math.max(...live.flatMap((r, i) => r.map((v, j) => Math.abs(v - again[i][j]))))
          seen.push(`${k} ${a.url} ${off.toFixed(1)}`)
          if (off > 1.5) { bad.push(`${q} ${k} ${a.url}: ${off.toFixed(0)} px off the reopened picture`); await shot20(p, `N3-z200-${a.url}`) }
        }
        await p.context().close()
      }
      check('R20 N3 z200: after each arrow in a column taller than the map (This month, Payments Q3 2027) the view is the one its address reopens, within 1.5 px', !bad.length, bad.join(' | ') || seen.join(' | '))
    }

    // Fuzz: seeded clicks, double-clicks, keys, ancestor crumbs, minimap clicks, wheel or pinch turns and drags from six
    // starts at 1440, 390 and 200%; then Back, pressed until spent, goes strictly shallower every press and ends disabled
    // at the portfolio.
    {
      let seed = 2003
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
      const bad = [], runs = []
      let crumbsClicked = 0, minis = 0
      for (const size of ['d1440', 'p390', 'z200']) {
        const touch = size === 'p390'
        for (const q of ['', '?in=h:harbor:week', '?in=i:e-sync&at=i:sync-queue', '?in=i:sync-queue', '?in=p:harbor', '?in=h:atlas-payments:2027-Q3']) {
          const p = await open20(size, q), moves = []
          for (let m = 0; m < 7; m++) {
            const b = await p.locator('#canvas').boundingBox(), r = rnd()
            const cards = await p.evaluate(() => { const s = document.getElementById('stage'); return window.__zbCards().filter(c => c.box[2] > 30 && c.box[3] > 24 && c.box[0] > 0 && c.box[1] > 0 && c.box[0] + c.box[2] < s.clientWidth && c.box[1] + 20 < s.clientHeight * 0.8).map(c => c.id) })
            const id = cards[Math.floor(rnd() * cards.length)] ?? null, pt = id ? await pointIn20(p, id, 0.5, 0.15) : [b.x + b.width / 2, b.y + b.height / 2]
            const ups = (await crumbs20(p)).slice(0, -1)
            let how
            if (r < 0.28 && ups.length) { const c = ups[Math.floor(rnd() * ups.length)]; await crumb20(p, c); how = `crumb ${c || 'Portfolio'}`; crumbsClicked++ }
            else if (r < 0.4 && size === 'd1440') { const mm = await p.locator('#minimap').boundingBox(); await p.mouse.click(mm.x + 12 + rnd() * (mm.width - 24), mm.y + 10 + rnd() * (mm.height - 20)); await rest20(p); how = 'minimap'; minis++ }
            else if (r < 0.55) { if (touch) await tap20(p, ...pt); else await p.mouse.click(...pt); await rest20(p); how = `click ${id}` }
            else if (r < 0.72) { if (touch) await tap20(p, ...pt, true); else await p.mouse.dblclick(...pt); await rest20(p); how = `double ${id}` }
            else if (r < 0.88) { const key = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Enter', 'Escape'][Math.floor(rnd() * 6)]; await key20(p, key); how = key }
            else if (r < 0.95 && !touch) { const inward = rnd() < 0.6; await p.mouse.move(...pt); await p.mouse.wheel(0, inward ? -240 : 240); await rest20(p); how = `wheel ${inward ? 'in' : 'out'} at ${id}` }
            else {
              const dx = Math.round((rnd() - 0.5) * b.width), dy = Math.round((rnd() - 0.5) * b.height), x = b.x + b.width / 2, y = b.y + b.height / 2
              if (touch) { const t = await touch20(p); await t('touchStart', [[x, y]]); for (let s = 1; s <= 12; s++) { await t('touchMove', [[x + (dx * s) / 12, y + (dy * s) / 12]]); await p.waitForTimeout(20) } await t('touchEnd', []) }
              else { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 12 }); await p.mouse.up() }
              await rest20(p); how = `drag ${dx},${dy}`
            }
            if (await p.evaluate(() => !document.getElementById('reader').hidden)) { await p.keyboard.press('Escape'); await rest20(p); how += ', reader closed' }
            const a = await st20(p)
            moves.push(`${how} > ${a.place || 'Portfolio'}`)
          }
          const res = await backAll20(p)
          runs.push(`${size} ${q || '/'}: ${trail20(res)}`)
          if (!res.ok) { bad.push(`${size} ${q || '/'} [${moves.join('; ')}]: ${trail20(res)}`); await shot20(p, `fuzz-back-${size}-${q}`) }
          await p.context().close()
        }
      }
      check(`R20 fuzz d1440, p390 and z200: after 7 seeded clicks, double-clicks, keys, ancestor crumbs (${crumbsClicked}), minimap clicks (${minis}), wheel turns and drags from each of 6 starts, each Back press is strictly shallower and Back ends disabled at the portfolio`, !bad.length && runs.length === 18 && crumbsClicked >= 18 && minis >= 6, bad.join(' | ') || runs.join(' | '))
    }
  }
  // ======== end Round twenty NAV

  // ======== Round twenty MOVE (council M1-M4): one phone touch model (camera.ts TOUCH), a row per kind of place. From every
  // landing of every kind, on the samples and on every product of the 12-team program, at 390 and 320: small drags keep the
  // place and its landing x, upward swipes go down a product to its foot and never throw it back up, and random drags from
  // wherever the last one rested never rest further back than where they began nor past their page's top or foot. A flick
  // needs 48 px; a desktop drag from an open item rests on an item's face or the epic's landing; a spread over a band holds.
  {
    const rest20 = async p => { for (const ms of [250, 100, 0]) { await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 90000 }); await p.waitForTimeout(ms) } }
    const V20 = { d1440: [{ width: 1440, height: 900 }, 1, false], z200: [{ width: 720, height: 450 }, 2, false], p390: [{ width: 390, height: 844 }, 1, true], p320: [{ width: 320, height: 568 }, 1, true] }
    const open20 = async size => {
      const [viewport, deviceScaleFactor, touch] = V20[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      return p
    }
    const go20 = async (p, q) => { await p.goto(`${BASE}/${q}`, { timeout: 90000 }); await p.waitForFunction(() => window.__zb?.ready(), null, { timeout: 90000 }); await rest20(p) }
    const shot20 = (p, name) => p.screenshot({ path: `${SHOTS}/R20M-${name.replace(/\W+/g, '-')}.png` })
    /** Real touches (CDP) stamped `ms` apart: a finger from (x, y) by (dx, dy) in `steps` moves, held `hold` ms before it lifts. */
    const finger20 = async p => {
      const cdp = await p.context().newCDPSession(p)
      return async (x, y, dx, dy, steps, ms, hold = 0) => {
        let T = Date.now() / 1000
        const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: pts.map(([px, py], id) => ({ x: px, y: py, id })) })
        await t('touchStart', [[x, y]])
        for (let s = 1; s <= steps; s++) { T += ms / 1000; await t('touchMove', [[x + (dx * s) / steps, y + (dy * s) / steps]]) }
        T += hold / 1000; await t('touchEnd', [])
      }
    }
    /** The view, the place, the page a drag begins on from here (null off a phone's pages) and the place's card on screen. */
    const look20 = p => p.evaluate(() => {
      const v = window.__zb.view(), place = window.__zb.here().at(-1) ?? ''
      return { x: v.x, y: v.y, z: v.z, place, page: window.__zb.page?.() ?? null, rect: place ? window.__zb.cardRect(place) : null }
    })
    /**
     * What is wrong with a rest `b` after a drag by (dx, dy) screen px from `a`: it lies further back than where the drag
     * began on the drag's axis (the view moves against the finger), it is not on a page at its landing x, or it is past the
     * page's top or foot.
     */
    const wrong20 = (a, b, dx, dy) => {
      const out = [], z = a.z, across = Math.abs(dx) > Math.abs(dy), d = across ? (b.x - a.x) * z * -Math.sign(dx) : (b.y - a.y) * z * -Math.sign(dy)
      if (d < -1) out.push(`thrown back ${Math.round(-d)} px`)
      const pg = b.page
      if (!pg) out.push('rests off any page')
      else {
        if (Math.abs(b.x - pg.x) * b.z > 1) out.push(`x ${Math.round((b.x - pg.x) * b.z)} px off ${pg.id || 'Portfolio'}'s landing`)
        if (b.y < pg.lo - 1 / b.z || b.y > pg.hi + 1 / b.z) out.push(`y ${Math.round((b.y < pg.lo ? b.y - pg.lo : b.y - pg.hi) * b.z)} px past ${pg.id || 'Portfolio'}'s ${b.y < pg.lo ? 'top' : 'foot'}`)
      }
      return out
    }
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const program20 = (await api('/api/products')).map(p => p.product.id).filter(id => id.startsWith('atlas-'))
    /** Each product's landing, and its columns', epics' and items' (`deep`), as ids. */
    const landings20 = async (products, deep) => {
      const p = await open20('d1440'), out = []
      await go20(p, '')
      const kids = async id => (await p.evaluate(i => window.__zb.children(i), id)).map(c => c.id).filter(id => !id.startsWith('q:'))
      const walk = async id => { out.push(id); for (const c of await kids(id)) await walk(c) }
      for (const pr of products) { out.push(`p:${pr}`); for (const c of await kids(`p:${pr}`)) { if (deep) await walk(c); else out.push(c) } }
      await p.context().close()
      return out
    }
    const sets20 = [['the samples', ['harbor', 'trailhead', 'ledgerly'], await landings20(['harbor', 'trailhead', 'ledgerly'], true)], ['the 12-team program', program20, await landings20(program20, false)]]
    /** Runs `job(page, finger, item)` for every item on `n` pages at once. */
    const pool20 = async (size, items, job, n = 6) => {
      const queue = [...items]
      await Promise.all(Array.from({ length: n }, async () => {
        // A fresh page for each item: one page loading two dozen landings in a row crashed its renderer late in the run.
        for (let it = queue.shift(); it; it = queue.shift()) {
          const p = await open20(size), swipe = await finger20(p)
          await job(p, swipe, it)
          await p.context().close()
        }
      }))
    }
    // [dx, dy] screen px: 5, 23 and 40 px each way.
    const small20 = [[0, -5], [0, 5], [-5, 0], [5, 0], [0, -23], [0, 23], [-23, 0], [23, 0], [0, -40], [0, 40], [-40, 0], [40, 0]]

    for (const size of ['p390', 'p320']) {
      for (const [name, products, landings] of sets20) {
        // M1: small drags from every landing of every kind, one after another from wherever the last rested, keep the place and
        // the landing x and rest on their page (390: a 5 px touch on Trailhead slid the view 230 px; 23 px on Ledgerly went to
        // Harbor; 30 px across Harbor rested at x 128 or 168, the landing 148; the program's products drifted 16-35 world).
        {
          const bad = []
          let done = 0
          await pool20(size, ['all', ...landings], async (p, swipe, id) => {
            await go20(p, `?in=${id}`)
            const b = await p.locator('#canvas').boundingBox(), start = await look20(p)
            for (const [dx, dy] of small20) {
              const a = await look20(p)
              await swipe(b.x + b.width / 2, b.y + b.height * 0.55, dx, dy, 6, 16, 60)
              await rest20(p)
              const r = await look20(p), w = wrong20(a, r, dx, dy)
              if (r.place !== start.place) w.push(`place ${start.place || 'Portfolio'} to ${r.place || 'Portfolio'}`)
              if (Math.abs(r.x - start.x) * start.z > 1) w.push(`x ${Math.round((r.x - start.x) * start.z)} px off the landing`)
              done++
              if (w.length) { bad.push(`${id} ${dx},${dy}: ${w.join(', ')}`); if (bad.length <= 3) await shot20(p, `small-${size}-${id}-${dx}-${dy}`); break }
            }
          })
          check(`R20 M1 ${size} ${name}: 5, 23 and 40 px drags each way from every landing of every kind (${landings.length + 1}), each from where the last rested, keep the place, its landing x and its page`, !bad.length && done === (landings.length + 1) * small20.length, `${bad.length} moved, ${done} drags: ${bad.slice(0, 6).join(' | ')}`)
        }
        // M1: upward swipes of 60-450 px from every product's landing go down it to its foot and never move its card down
        // (390 Atlas Payments: 260 px swipes looped 16, -244, -504, -371, -631, -371 and never reached Done's foot; Harbor's
        // 170 px swipes alternated -42 and -212); once past its foot the next product is the place, at its top.
        {
          const bad = []
          await pool20(size, products, async (p, swipe, pr) => {
            await go20(p, `?in=p:${pr}`)
            const b = await p.locator('#canvas').boundingBox(), id = `p:${pr}`, trail = []
            let a = await look20(p), foot = false
            // A swipe as long as the map allows (320's map is 423 px tall), from near its foot.
            for (const [k, d] of [60, 170, 260, 450, 120, 300, 60, 260, 170, 450, 260, 450].map((d, k) => [k, Math.min(d, 0.85 * b.height)])) {
              await swipe(b.x + b.width / 2, b.y + b.height * 0.92, 0, -d, 20, 16, 0)
              await rest20(p)
              const r = await look20(p), w = wrong20(a, r, 0, -d)
              if (r.place === id && r.rect && a.rect && r.rect[1] > a.rect[1] + 1) w.push(`its card moved ${Math.round(r.rect[1] - a.rect[1])} px down`)
              if (r.place === id && r.page && Math.abs(r.y - r.page.hi) * r.z <= 1) foot = true
              trail.push(r.place === id ? Math.round(r.rect?.[1] ?? NaN) : `to ${r.place}`)
              if (w.length) { bad.push(`${pr} swipe ${k + 1} (${d} px): ${w.join(', ')}`); await shot20(p, `up-${size}-${pr}-${k}`); return }
              if (r.place !== id) {
                // It may go on only once the finger has taken its foot past mid-map: a swipe longer than the way left to its
                // foot and half the map; or, from the foot of a product taller than the map, a flick (faster than 0.3 px/ms) of 48 px or more (R21 M4).
                const way = a.page ? (a.page.hi - a.y) * a.z : Infinity, top = r.page && Math.abs(r.y - r.page.lo) * r.z <= 1, past = d > way + 0.5 * (a.page?.h ?? 0) - 2 || (way <= 1 && a.page.hi > a.page.lo && d / (20 * 16) > 0.3 && d >= 48 - 2)
                if (!(foot || past) || !top) bad.push(`${pr}: swipe ${k + 1} (${Math.round(d)} px) went to ${r.place} ${foot || past ? '' : 'before its foot passed mid-map '}${top ? '' : 'not at its top'}(${trail.join(' ')})`)
                return
              }
              a = r
            }
            if (!foot) bad.push(`${pr}: foot never reached (${trail.join(' ')})`)
          })
          check(`R20 M1 ${size} ${name}: upward swipes of 60-450 px from every product's landing (${products.length}) reach its foot, never move its card down, and go on only once a swipe takes its foot past mid-map or flicks 48 px on from it, to the next product's top`, !bad.length, bad.slice(0, 6).join(' | '))
        }
        // M1: 12 random drags (5-450 px, slow or fast, any way) from wherever each rested, from a landing of every kind, never
        // rest further back than where they began, always on a page at its landing x, never past its top or foot.
        {
          let seed = size === 'p390' ? 11 : 23
          const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
          const pick = kind => landings.filter(id => kind(id))
          const kinds = [['all'], pick(id => id.startsWith('p:')), pick(id => /^[hd]:/.test(id)), pick(id => id.startsWith('i:e-')), pick(id => id.startsWith('i:') && !id.startsWith('i:e-'))].filter(k => k.length)
          const starts = kinds.flatMap(k => [k[Math.floor(rnd() * k.length)], k[Math.floor(rnd() * k.length)]])
          const runs = starts.map(id => ({ id, drags: Array.from({ length: 12 }, () => { const m = rnd() < 0.4 ? 5 + rnd() * 40 : 60 + rnd() * 390, s = rnd() < 0.5 ? -1 : 1, across = rnd() < 0.35; return [across ? s * m : 0, across ? 0 : s * m, rnd() < 0.5 ? 16 : 6] }) }))
          const bad = []
          let done = 0
          await pool20(size, runs, async (p, swipe, run) => {
            await go20(p, `?in=${run.id}`)
            const b = await p.locator('#canvas').boundingBox()
            for (const [k, [fx, fy, ms]] of run.drags.entries()) {
              const dx = Math.sign(fx) * Math.min(Math.abs(fx), 0.85 * b.width), dy = Math.sign(fy) * Math.min(Math.abs(fy), 0.85 * b.height), a = await look20(p)
              await swipe(b.x + b.width / 2 - dx / 2, b.y + b.height * 0.5 - dy / 2, dx, dy, 12, ms, 0)
              await rest20(p)
              const r = await look20(p), w = wrong20(a, r, dx, dy)
              done++
              if (w.length) { bad.push(`${run.id} drag ${k + 1} (${Math.round(dx)}, ${Math.round(dy)}) from ${a.place || 'Portfolio'}: ${w.join(', ')}`); if (bad.length <= 3) await shot20(p, `seq-${size}-${run.id}-${k}`); return }
            }
          })
          check(`R20 M1 ${size} ${name}: 12-drag random sequences from a landing of every kind (${runs.length}), each from where the last rested, never throw back, stay on a page at its landing x within its top and foot`, !bad.length && done === runs.length * 12, `${done} drags: ${bad.slice(0, 6).join(' | ')}`)
        }
      }
    }

    // M2: a flick needs 48 px across and a fast finger (390 Later: one 25 px move counted as a flick and went to Done;
    // 47-95 px flicks never went on), its speed read from the last two distinct moments.
    {
      const p = await open20('p390'), swipe = await finger20(p), got = []
      for (const [what, dx, dy, steps, ms, hold, want] of [['one 25 px move', -25, 19, 1, 0, 0, 'h:harbor:later'], ['47 px fast', -47, 0, 4, 12, 0, 'h:harbor:later'], ['60 px at 1 px/ms', -60, 0, 4, 15, 0, 'd:harbor'], ['95 px at 0.24 px/ms', -95, 0, 20, 20, 0, 'h:harbor:later'], ['80 px fast, held 150 ms', -80, 0, 4, 10, 150, 'h:harbor:later']]) {
        await go20(p, '?in=h:harbor:later')
        const b = await p.locator('#canvas').boundingBox()
        await swipe(b.x + b.width * 0.7, b.y + b.height * 0.5, dx, dy, steps, ms, hold)
        await rest20(p)
        const r = await look20(p)
        got.push(`${what}: ${r.place}${r.place === want ? '' : ` (want ${want})`}`)
      }
      check('R20 M2 p390 Later: one 25 px move, 47 px fast, 95 px slow and a held 80 px stay on Later; a 60 px flick at 1 px/ms goes on to Done', got.every(g => !g.includes('want')), got.join(' | '))
      await p.context().close()
    }

    // M3: a desktop drag from an open item rests on an item's open face or on the landing of the epic or column it rests in, a card whole in the map
    // (1440 and 200%: 8 of 8 random drags from the queue rested with no card whole, 200% on Sync's empty band).
    for (const size of ['d1440', 'z200']) {
      const p = await open20(size), bad = []
      let seed = 3
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      for (let k = 0; k < 8; k++) {
        await go20(p, '?in=i:sync-queue')
        const { width: W, height: H } = V20[size][0], dx = (rnd() - 0.5) * W * 1.6, dy = (rnd() - 0.5) * H * 1.6
        await p.mouse.move(W * 0.35, H * 0.5); await p.mouse.down()
        for (let i = 1; i <= 15; i++) { await p.mouse.move(W * 0.35 + (dx * i) / 15, H * 0.5 + (dy * i) / 15); await p.waitForTimeout(16) }
        await p.mouse.up()
        await p.waitForTimeout(300); await rest20(p); await p.waitForTimeout(500); await rest20(p)
        const r = await p.evaluate(() => {
          const c = document.getElementById('canvas').getBoundingClientRect(), place = window.__zb.here().at(-1)
          const whole = r => !!r && r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= c.width + 0.5 && r[1] + r[3] <= c.height + 0.5
          const ids = [], walk = id => { ids.push(id); for (const k of window.__zb.children(id)) walk(k.id) }
          walk('p:harbor')
          const cards = ids.filter(id => (id.startsWith('i:') || id.startsWith('d:')) && window.__zb.drawn(id) && whole(window.__zb.cardRect(id)))
          return { place, cards: cards.length, own: whole(window.__zb.cardRect(place)) }
        })
        // The place is an item (then whole itself), or the epic or column the drag rested in, with an item or epic whole on the map.
        const ok = r.place.startsWith('i:') ? r.own : (r.place.startsWith('d:') || r.place.startsWith('h:')) && r.cards > 0
        if (!ok) { bad.push(`drag (${Math.round(dx)}, ${Math.round(dy)}): ${r.place} ${r.own ? 'whole' : 'cut'}, ${r.cards} cards whole`); if (bad.length <= 2) await shot20(p, `M3-${size}-${k}`) }
      }
      check(`R20 M3 ${size}: 8 random drags from the queue's open face each rest on an item's open face, or on the landing of the epic or column it rests in, with a card whole on the map`, !bad.length, bad.join(' | '))
      await p.context().close()
    }

    // M4: a spread over the place's band holds there and says so, at 390 as at 320 (390 ?in=i:e-sync: a spread on Sync's
    // band opened "Stop the white flash…").
    const said20 = []
    for (const size of ['p390', 'p320']) {
      const p = await open20(size)
      await go20(p, '?in=i:e-sync')
      const cdp = await p.context().newCDPSession(p), b = await p.locator('#canvas').boundingBox()
      const band = await p.evaluate(() => window.__zb.bandRect('i:e-sync')), x = b.x + band[0] + band[2] / 2, y = b.y + band[1] + band[3] / 2, v0 = await look20(p)
      await p.evaluate(() => { const n = document.getElementById('notice'); window.__said20 = []; new MutationObserver(() => { if (!n.hidden && n.textContent) window.__said20.push(n.textContent) }).observe(n, { attributes: true, childList: true, characterData: true, subtree: true }) })
      let T = Date.now() / 1000
      const t = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: type === 'touchEnd' ? [] : [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }] })
      await t('touchStart', 30)
      for (let s = 1; s <= 12; s++) { T += 0.016; await t('touchMove', 30 + (60 * s) / 12) }
      T += 0.05; await t('touchEnd'); await p.waitForTimeout(300); await rest20(p)
      const v1 = await look20(p), note = await p.evaluate(() => (window.__said20 ?? []).at(-1) ?? '')
      // Where the notice still shows over the map's top, the landing makes room under it (R20 P1): the epic's top 6 px below it.
      const room = await p.evaluate(() => {
        const n = document.getElementById('notice'), c = document.getElementById('canvas').getBoundingClientRect(), r = window.__zb.cardRect('i:e-sync')
        return { shows: !n.hidden && n.getBoundingClientRect().height > 0, gap: r[1] - (n.getBoundingClientRect().bottom - c.top) }
      })
      const down = (v0.y - v1.y) * v0.z, across = Math.abs(v1.x - v0.x) * v0.z
      const held = across < 1 && (Math.abs(down) < 1 || (room.shows && down > 0 && Math.abs(room.gap - 6) <= 1))
      said20.push({ ok: v1.place === 'i:e-sync' && held && Math.abs(v1.z / v0.z - 1) < 1e-3 && note.startsWith('Point at a card'), text: `${size}: ${v1.place}, moved ${Math.round(across)} px across and ${Math.round(down)} px down, ${room.shows ? `its top ${Math.round(room.gap)} px under the notice` : 'no notice'}, "${note.slice(0, 40)}"` })
      await p.context().close()
    }
    check(`R20 M4 p390 and p320: a spread over Sync's band holds the epic as the place at its zoom and says "Point at a card…", the view moved only to make the notice's room, the same at both sizes`, said20.every(s => s.ok), said20.map(s => s.text).join(' | '))
  }
  // ======== end Round twenty MOVE

  // ======== Round twenty-one MOVE (council M1-M6): a desktop or 200% drag that leaves the place it began in, or its zoom,
  // rests on a landing, a card whole and the address reopening what is seen; a phone flick from a product's foot goes on;
  // a sideways phone swipe never glides down; a live change under a finger moves nothing.
  {
    const rest21 = async p => { for (const ms of [250, 100, 0]) { await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 90000 }); await p.waitForTimeout(ms) } }
    const V21 = { d1440: [{ width: 1440, height: 900 }, 1, false], d1920: [{ width: 1920, height: 1080 }, 1, false], z200: [{ width: 720, height: 450 }, 2, false], p390: [{ width: 390, height: 844 }, 2, true] }
    const open21 = async (size, q) => {
      const [viewport, deviceScaleFactor, touch] = V21[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`, { timeout: 90000 }); await p.waitForFunction(() => window.__zb?.ready(), null, { timeout: 90000 }); await rest21(p)
      return p
    }
    const shot21 = (p, name) => p.screenshot({ path: `${SHOTS}/R21M-${name.replace(/\W+/g, '-')}.png` })
    /** The place, the view, the address, how many cards are whole in the clear map (clear of the minimap, the map buttons and a dock), and the place's card on screen. */
    const look21 = p => p.evaluate(() => {
      const c = document.getElementById('canvas').getBoundingClientRect(), place = window.__zb.here().at(-1) ?? ''
      const over = ['#minimap', '#zoomctl', '#dock'].map(s => document.querySelector(s)?.getBoundingClientRect()).filter(o => o && o.width && o.height).map(o => [o.left - c.left, o.top - c.top, o.width, o.height])
      const clear = r => !!r && r[0] >= -0.5 && r[1] >= -0.5 && r[0] + r[2] <= c.width + 0.5 && r[1] + r[3] <= c.height + 0.5 && over.every(o => o[0] >= r[0] + r[2] || o[0] + o[2] <= r[0] || o[1] >= r[1] + r[3] || o[1] + o[3] <= r[1])
      const ids = [], walk = id => { for (const k of window.__zb.children(id)) { ids.push(k.id); walk(k.id) } }
      walk('')
      const whole = ids.filter(id => (place ? id.startsWith('i:') : id.startsWith('p:')) && window.__zb.drawn(id) && clear(window.__zb.cardRect(id))).length
      const v = window.__zb.view(), key = place || ids.find(id => id.startsWith('p:'))
      return { place, x: v.x, y: v.y, z: v.z, url: location.search, whole, key, rect: window.__zb.cardRect(key) }
    })
    const mouse21 = async (p, size, dx, dy) => {
      const { width: W, height: H } = V21[size][0], x0 = W * 0.4, y0 = H * 0.5
      await p.mouse.move(x0, y0); await p.mouse.down()
      for (let i = 1; i <= 15; i++) { await p.mouse.move(x0 + (dx * i) / 15, y0 + (dy * i) / 15); await p.waitForTimeout(16) }
      await p.mouse.up(); await p.waitForTimeout(300); await rest21(p); await p.waitForTimeout(400); await rest21(p)
    }
    /** What a fresh load of the rest's address shows, and how far its key card is from where the live view drew it (px). */
    const reopen21 = async (size, a) => {
      const q = await open21(size, a.url), b = await look21(q)
      await q.context().close()
      return { ...b, off: a.rect && b.rect && a.key === b.key ? Math.max(...a.rect.map((v, j) => Math.abs(v - b.rect[j]))) : Infinity }
    }
    /**
     * What is wrong with rest `r` after a drag from `a`: no card whole in the clear map; or an address that reopens
     * elsewhere. A drag within the place it began in at that place's own zoom is a scroll, which rests where let go: its
     * address reopens the same place at the same zoom.
     */
    const wrong21 = (a, r, o) => {
      const out = []
      if (!r.whole) out.push('no card whole')
      const scroll = r.place === a.place && Math.abs(Math.log(o.z / r.z)) < 0.005
      if (o.place !== r.place || (!scroll && !(o.off <= 1.5))) out.push(`reopens ${o.place || 'Portfolio'} ${o.off.toFixed(1)} px off, z ${r.z.toFixed(2)} vs ${o.z.toFixed(2)}`)
      return out
    }
    const payEpic21 = await (async () => { const p = await open21('d1440', '?in=h:atlas-payments:2027-Q3'); const id = await p.evaluate(() => window.__zb.children('h:atlas-payments:2027-Q3').map(c => c.id).find(id => window.__zb.children(id).length)); await p.context().close(); return id })()

    {
      // M1/M2 fuzz: random 2-4 drag sequences from the queue, an epic, a column, a product and the program's Payments epic and
      // Q3 column, each from where the last rested, at 1440, 1920 and 200% (12 of 72 rested with no card whole on the base,
      // all after a drag left the view at item zoom; This week at z 19.76 reopened at 6.49).
      let seed = 21
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      const starts = ['i:sync-queue', 'i:e-sync', 'h:harbor:week', 'p:harbor', payEpic21, 'h:atlas-payments:2027-Q3']
      const runs = Object.keys(V21).filter(s => !V21[s][2]).flatMap(size => starts.map(id => ({ size, id, drags: Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => [Math.round((rnd() - 0.5) * V21[size][0].width * 1.1), Math.round((rnd() - 0.5) * V21[size][0].height * 1.1)]) })))
      const bad = []
      let n = 0, scrolls = 0
      const queue = [...runs]
      await Promise.all(Array.from({ length: 3 }, async () => {
        for (let run = queue.shift(); run; run = queue.shift()) {
          const p = await open21(run.size, `?in=${run.id}`)
          for (const [k, [dx, dy]] of run.drags.entries()) {
            const a = await look21(p)
            await mouse21(p, run.size, dx, dy)
            const r = await look21(p), o = await reopen21(run.size, r), w = wrong21(a, r, o)
            n++
            if (r.place === a.place && Math.abs(Math.log(o.z / r.z)) < 0.005 && o.off > 1.5) scrolls++
            if (w.length) { bad.push(`${run.size} ${run.id} drag ${k + 1} (${dx}, ${dy}) from ${a.place} z ${a.z.toFixed(2)}: ${r.place} ${w.join(', ')}`); if (bad.length <= 3) await shot21(p, `fuzz-${run.size}-${run.id}-${k}`) }
          }
          await p.context().close()
        }
      }))
      check(`R21 M1/M2 d1440, d1920 and z200: ${n} rests of random 2-4 drag sequences from the queue, an epic, a column, a product and the program's Payments epic and Q3 column each have a card whole in the clear map, and a rest that left its place or its zoom is the frame its address reopens within 1.5 px (${scrolls} scrolls within the place at its zoom rest where let go)`, !bad.length && n === runs.reduce((s, r) => s + r.drags.length, 0), `${bad.length} bad: ${bad.slice(0, 5).join(' | ')}`)

      // M1, Opus's repros: 1440 from the queue (-400,0) then (-325,-491); 1920 (-400,0) then (870,-20).
      for (const [size, drags] of [['d1440', [[-400, 0], [-325, -491], [30, -35]]], ['d1920', [[-400, 0], [870, -20]]]]) {
        const p = await open21(size, '?in=i:sync-queue'), got = []
        let ok = true
        for (const [dx, dy] of drags) {
          const a = await look21(p)
          await mouse21(p, size, dx, dy)
          const r = await look21(p), o = await reopen21(size, r), w = wrong21(a, r, o)
          got.push(`(${dx},${dy}) ${r.place} z ${r.z.toFixed(2)} ${r.whole} whole, reopened z ${o.z.toFixed(2)} ${o.off.toFixed(1)} px off`)
          if (w.length) { ok = false; await shot21(p, `repro-${size}-${dx}-${dy}`) }
        }
        check(`R21 M1 ${size}: from the queue, drags ${drags.map(d => `(${d})`).join(' then ')} each rest with a card whole and reopen as seen`, ok, got.join(' | '))
        await p.context().close()
      }
    }

    {
      // M2: at 200% a column-depth drag rested between This week and This month at z 2.4, cards cut on both sides.
      const p = await open21('z200', '?in=h:harbor:week'), a = await look21(p)
      await mouse21(p, 'z200', -128, 202)
      const r = await look21(p), o = await reopen21('z200', r)
      check('R21 M2 z200: at This week a (-128,202) drag rests on a landing with a card whole, as its address reopens', !wrong21(a, r, o).length && r.place !== '', `${r.place} z ${r.z.toFixed(2)} ${r.whole} whole; reopened ${o.place} z ${o.z.toFixed(2)} ${o.off.toFixed(1)} px off`)
      if (wrong21(a, r, o).length) await shot21(p, 'M2-z200')
      await p.context().close()
    }

    {
      // M3: at 200% a drag off an open item that rests in its column lands in the column's own layout, its epics folded as
      // ?in=h:harbor:week draws them (the epic was left open, tall, at coordinates the address never opens).
      const bad = []
      for (const [dx, dy] of [[300, -200], [350, -100], [400, 0]]) {
        const p = await open21('z200', '?in=i:sync-queue')
        await mouse21(p, 'z200', dx, dy)
        const r = await look21(p)
        if (r.place === 'h:harbor:week') {
          const q = await open21('z200', r.url), cut = await Promise.all([p, q].map(x => x.evaluate(() => ({ open: window.__zb.open('i:e-sync'), rect: window.__zb.cardRect('i:e-sync') }))))
          await q.context().close()
          const off = Math.max(...cut[0].rect.map((v, j) => Math.abs(v - cut[1].rect[j])))
          if (!(off <= 1.5) || Math.abs(cut[0].open - cut[1].open) > 0.01) bad.push(`(${dx},${dy}) Sync ${cut[0].rect.map(Math.round)} open ${cut[0].open.toFixed(2)}, reopened ${cut[1].rect.map(Math.round)} open ${cut[1].open.toFixed(2)}`)
        } else bad.push(`(${dx},${dy}) rested in ${r.place}, not This week`)
        await p.context().close()
      }
      check('R21 M3 z200: drags off the queue that rest in This week draw Sync as ?in=h:harbor:week does, folded and in the same spot within 1.5 px', !bad.length, bad.join(' | '))
    }

    /** Real touches (CDP) stamped `ms` apart through `pts` [dx, dy] offsets from (x, y), held `hold` ms before lifting. */
    const touch21 = async p => {
      const cdp = await p.context().newCDPSession(p)
      return async (x, y, pts, ms, hold = 0, mid = null) => {
        let T = Date.now() / 1000
        const t = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: at ? [{ x: x + at[0], y: y + at[1], id: 1 }] : [] })
        await t('touchStart', [0, 0])
        for (const [k, at] of pts.entries()) { if (mid && k === Math.floor(pts.length / 2)) { await mid(); T += 1 } T += ms / 1000; await t('touchMove', at); await p.waitForTimeout(16) }
        T += hold / 1000; await t('touchEnd', null)
      }
    }
    const line21 = (dx, dy, n) => Array.from({ length: n }, (_, k) => [(dx * (k + 1)) / n, (dy * (k + 1)) / n])

    {
      // M4: at 390, from Harbor's foot a quick flick (48 px or more, as a column's across) goes on to the next product; 300 px
      // slow still stays (it needs the foot past mid-map), and 5, 23 and 40 px touches never move (a quick 200 px flick at
      // the foot stayed).
      const foot = async () => {
        const p = await open21('p390', '?in=p:harbor'), swipe = await touch21(p), b = await p.locator('#canvas').boundingBox()
        for (let k = 0; k < 8; k++) {
          const pg = await p.evaluate(() => window.__zb.page()), v = await p.evaluate(() => window.__zb.view())
          if (Math.abs(pg.hi - v.y) * v.z <= 1) break
          await swipe(b.x + b.width / 2, b.y + b.height * 0.8, line21(0, -Math.min(200, (pg.hi - v.y) * v.z), 20), 30); await rest21(p)
        }
        return { p, swipe, b, at: await look21(p) }
      }
      const got = []
      for (const [what, dy, n, ms, want] of [['a 200 px flick', -200, 6, 16, 'next'], ['a 60 px flick', -60, 4, 12, 'next'], ['300 px slow', -300, 30, 40, 'stay'], ['5 px', -5, 2, 16, 'stay'], ['23 px', -23, 3, 16, 'stay'], ['40 px', -40, 4, 16, 'stay'], ['40 px fast', -40, 2, 8, 'stay']]) {
        const { p, swipe, b, at } = await foot()
        await swipe(b.x + b.width / 2, b.y + b.height * 0.8, line21(0, dy, n), ms)
        await rest21(p)
        const r = await look21(p), moved = Math.abs(r.y - at.y) * r.z
        const ok = at.place === 'p:harbor' && (want === 'next' ? r.place !== 'p:harbor' && r.place.startsWith('p:') && r.rect[1] >= 0 && r.rect[1] <= 40 : r.place === 'p:harbor' && moved < 1)
        got.push(`${what}: ${r.place}${want === 'stay' ? ` moved ${moved.toFixed(1)} px` : ` top ${Math.round(r.rect?.[1])}`}${ok ? '' : ' (wrong)'}`)
        if (!ok) await shot21(p, `M4-${what}`)
        await p.context().close()
      }
      check('R21 M4 p390: at Harbor\'s foot a quick 200 or 60 px flick goes on to the next product at its top; 300 px slow and 5, 23 and 40 px touches stay at the foot', got.every(g => !g.includes('wrong')), got.join(' | '))
    }

    {
      // M5: a sideways swipe whose last moment dips down glides nowhere down on release: the view's height only ever moves
      // from where the finger lifted back towards where the swipe began (it glided on down, then sprang back).
      const p = await open21('p390', '?in=h:harbor:week'), swipe = await touch21(p), b = await p.locator('#canvas').boundingBox()
      const y0 = (await look21(p)).y
      const pts = [...line21(-150, 0, 8), [-150, 20], [-150, 40], [-150, 60], [-150, 80]]
      await swipe(b.x + b.width * 0.7, b.y + b.height * 0.5, pts, 12)
      const lift = (await look21(p)).y, ys = []
      for (let k = 0; k < 40; k++) { ys.push(await p.evaluate(() => window.__zb.view().y)); await p.waitForTimeout(16) }
      await rest21(p)
      const r = await look21(p), lo = Math.min(y0, lift), hi = Math.max(y0, lift), past = Math.max(0, ...ys.map(y => Math.max(lo - y, y - hi))) * r.z
      check('R21 M5 p390: a sideways swipe across This week whose last four samples dip 80 px down never glides down on release: the view only eases back to the height it began at', past <= 1 && Math.abs(r.y - y0) * r.z <= 1, `went ${past.toFixed(1)} px past where it was let go; rested ${((r.y - y0) * r.z).toFixed(1)} px from its start, on ${r.place}`)
      await p.context().close()
    }

    {
      // M6: a groomer's change laid out mid-touch (Harbor's This week loses a card to This month, so Harbor grows and every
      // product under it moves) leaves a touch on Trailhead or Ledgerly resting exactly where it would with no change (it
      // rested 152 px off: the pages the finger came down on were read off the old layout).
      const groom = ops => api('/api/products/harbor/changes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actor: 'groomer', runId: 'r21-m6', reason: 'R21 M6: a change mid-touch', ops }) })
      const away = [{ op: 'item.update', id: 'export-menu', before: { horizon: 'week' }, after: { horizon: 'month' } }], back = [{ op: 'item.update', id: 'export-menu', before: { horizon: 'month' }, after: { horizon: 'week' } }]
      const touchRest = async (q, dx, dy, live) => {
        const p = await open21('p390', q), swipe = await touch21(p), b = await p.locator('#canvas').boundingBox()
        await swipe(b.x + b.width / 2, b.y + b.height * 0.55, line21(dx, dy, 12), 16, 0, live ? async () => { await groom(away); await p.waitForTimeout(900) } : async () => { await p.waitForTimeout(900) })
        await p.waitForTimeout(300); await rest21(p)
        const r = await look21(p)
        await p.context().close()
        if (live) await groom(back)
        return r
      }
      const bad = [], got = []
      for (const [q, dx, dy] of [['?in=p:trailhead', 0, -100], ['?in=h:trailhead:week', -150, 0], ['?in=h:trailhead:week', 0, -30], ['?in=p:ledgerly', 0, -200]]) {
        const a = await touchRest(q, dx, dy, false), r = await touchRest(q, dx, dy, true)
        const off = a.rect && r.rect ? Math.max(...a.rect.map((v, j) => Math.abs(v - r.rect[j]))) : Infinity
        got.push(`${q} (${dx},${dy}): ${r.place} ${off.toFixed(1)} px`)
        if (a.place !== r.place || !(off <= 1)) bad.push(`${q} (${dx},${dy}): without ${a.place} ${a.rect?.map(Math.round)}, with ${r.place} ${r.rect?.map(Math.round)}`)
      }
      check('R21 M6 p390: a groomer change laid out mid-touch, moving the products under Harbor, leaves four touches on Trailhead and Ledgerly resting on the place and spot they rest on with no change', !bad.length, bad.join(' | ') || got.join(' | '))
    }
  }
  // ======== end Round twenty-one MOVE

  // ======== Round twenty-one PAINT (council P1-P4): a phone column scrolled a little keeps its icon and name at its band size
  // on one line, its band shrunk to that line; a card the map's foot cuts keeps its whole card's name size, icon and lines; a
  // long name steps down to four fifths before it leaves a line blank under "…"; a column's names keep one size at every rest
  // of a scroll down it.
  {
    const { execFileSync } = await import('node:child_process')
    if (!(await api('/api/products')).some(p => p.product.id === 'atlas-payments')) execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: `http://127.0.0.1:${API}` } })
    const sizes21 = { d1440: [{ width: 1440, height: 900 }, {}], z200: [{ width: 720, height: 450 }, { dpr: 2 }], p390: [{ width: 390, height: 844 }, { touch: true, dpr: 2 }], p320: [{ width: 320, height: 568 }, { touch: true, dpr: 2 }] }
    const rest21 = async p => { for (const ms of [400, 150, 0]) { await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 90000 }); await p.waitForTimeout(ms) } }
    const open21 = async (size, q) => {
      const [viewport, { touch = false, dpr = 1 }] = sizes21[size]
      const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready())
      await rest21(p)
      return p
    }
    /** A finger's drag of (dx, dy) from the map's middle, a move every 16 ms, then the rest it comes to. */
    const drag21 = async (p, cdp, dx, dy) => {
      const { width: W, height: H } = p.viewportSize()
      let T = Date.now() / 1000
      const t = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: at ? [{ x: at[0], y: at[1], id: 1 }] : [] })
      await t('touchStart', [W / 2, H * 0.45])
      for (let s = 1; s <= 22; s++) { T += 0.016; await t('touchMove', [W / 2 + (dx * s) / 22, H * 0.45 + (dy * s) / 22]) }
      T += 0.016; await t('touchEnd')
      await p.waitForTimeout(300); await rest21(p)
    }
    const bandWords = p => p.evaluate(() => {
      const place = window.__zb.here().at(-1), name = window.__zbText().find(t => t.alpha > 0.5 && t.id === place && (t.role === 'htitle' || t.role === 'hsticky'))
      const band = window.__zbBand(place)
      const painted = window.__zbFrames().filter(f => Math.abs(f[0] - band[0]) < 1 && Math.abs(f[2] - band[2]) < 1 && f[1] <= Math.max(0, band[1]) + 0.5).map(f => f[1] + f[3])
      const icon = name && window.__zbIcons().find(b => b[0] + b[2] <= name.box[0] + 0.5 && b[0] >= name.box[0] - name.px * 2 && b[1] + b[3] / 2 > name.box[1] && b[1] + b[3] / 2 < name.box[1] + name.px * 1.2)
      return { place, role: name?.role, px: name ? +name.px.toFixed(2) : null, x: name ? Math.round(name.box[0]) : null, foot: name ? name.box[1] + name.box[3] : null, icon: !!icon, top: band[1], painted: painted.length ? Math.max(...painted) : null }
    })

    // P1: 390 This month after a (30, -30) drag drew a 95 px empty band round a 22 px "This month" with no icon (its name
    // was past the map's top): its name at its landing's size and place across, its icon before it, and the band painted
    // to that one line.
    {
      const runs = []
      for (const [size, q] of [['p390', '?in=h:harbor:month'], ['p390', '?in=h:harbor:week'], ['p320', '?in=h:harbor:week'], ['p320', '?in=h:harbor:month']]) {
        const p = await open21(size, q), cdp = await p.context().newCDPSession(p)
        const land = await bandWords(p)
        await drag21(p, cdp, 30, -30)
        const after = await bandWords(p)
        const ok = after.place === land.place && after.top < -1 && after.role === 'htitle' && Math.abs(after.px - land.px) < 0.05 && Math.abs(after.x - land.x) <= 1 && after.icon && after.painted != null && after.painted <= after.foot + after.px * 0.5
        runs.push({ size, q, ok, land: [land.px, land.x], after: { ...after, top: Math.round(after.top), foot: after.foot && Math.round(after.foot), painted: after.painted && Math.round(after.painted) } })
        await p.context().close()
      }
      check('R21 P1 390 and 320: a column dragged so its name passes under the map\'s top names itself on one line with its icon at its landing\'s size, its band painted only to that line', runs.every(r => r.ok), JSON.stringify(runs))
    }

    // P2: a card the map's foot cut was named in a 13 px label (320 Harbor "Move Export into the note menu", its siblings 19 px)
    // or lost its icon and moved left (390 "Keyboard shortcuts in the desktop build"): the same name size, place across and
    // icon as the whole card above it in its column, wherever its part on the map holds one line of it.
    {
      const cut = p => p.evaluate(() => {
        const s = document.getElementById('stage'), W = s.clientWidth, H = s.clientHeight
        const words = window.__zbText().filter(t => t.alpha > 0.5), icons = window.__zbIcons(), cards = window.__zbCards()
        const named = id => words.find(t => t.id === id && (t.role === 'title' || t.role === 'tsticky'))
        const iconOf = (box, line) => icons.find(b => b[0] >= box[0] && b[0] + b[2] <= box[0] + box[2] && b[1] + b[3] / 2 > line[1] && b[1] + b[3] / 2 < line[1] + line[3])
        const out = []
        for (const c of cards) {
          const [x, y, w, h] = c.box
          // A closed face only (an open one, its name 'otitle', lays out in what shows of it).
          if (c.peek || x < -0.5 || y < -0.5 || x + w > W + 0.5 || y + h <= H + 0.5 || words.some(t => t.id === c.id && t.role === 'otitle')) continue
          const parent = window.__zbParent(c.id)
          const sib = cards.filter(o => o.id !== c.id && window.__zbParent(o.id) === parent && Math.abs(o.box[0] - x) < 1 && o.box[1] >= -0.5 && o.box[1] + o.box[3] <= H + 0.5 && named(o.id)?.role === 'title').at(-1)
          if (!sib) continue
          const st = named(sib.id), t = named(c.id), si = iconOf(sib.box, [0, st.box[1], 0, st.px * 1.2])
          // Its part on the map holds a line of its name at its sibling's size.
          if (H - y < st.px * 1.2 + 1) continue
          const ti = t && iconOf(c.box, [0, t.box[1], 0, t.px * 1.2])
          out.push({ id: c.id, sib: sib.id, ok: t?.role === 'title' && Math.abs(t.px - st.px) < 0.05 && Math.abs(t.box[0] - st.box[0]) <= 1 && !!ti && !!si && Math.abs(ti[0] - si[0]) <= 1, role: t?.role, px: t && +t.px.toFixed(1), sibPx: +st.px.toFixed(1), x: t && Math.round(t.box[0]), sibX: Math.round(st.box[0]), icon: !!ti, shown: Math.round(H - y) })
        }
        return out
      })
      const seen = []
      for (const [size, q] of [['p320', '?in=p:harbor'], ['p390', '?in=p:harbor'], ['p390', '?in=h:harbor:week'], ['p320', '?in=h:harbor:week']]) {
        const p = await open21(size, q)
        for (let k = 0; k < 5; k++) {
          if (k) { await p.evaluate(() => window.__zbPan(0, -10)); await p.waitForTimeout(150) }
          for (const r of await cut(p)) seen.push({ size, q, k, ...r })
        }
        await p.context().close()
      }
      const bad = seen.filter(r => !r.ok)
      check('R21 P2 320 and 390 Harbor and This week, moved 10 px at a time: every card the map\'s foot cuts with room for a line of its name draws it at its whole sibling\'s size, place across and icon', seen.length >= 6 && !bad.length, `${seen.length} cut cards; ${JSON.stringify(bad.slice(0, 4))}`)
    }

    // P3: 390 Sync drew "Persist the / unsent edit…" over a blank line above "2 quotes" at its sibling's 18 px: a name its room
    // would cut steps down, to nine tenths at most, to be whole over its foot.
    {
      const p = await open21('p390', '?in=i:e-sync')
      const r = await p.evaluate(() => {
        const words = window.__zbText().filter(t => t.alpha > 0.5), kids = window.__zb.children('i:e-sync').map(c => c.id)
        return kids.map(id => ({ id, title: words.find(t => t.id === id && t.role === 'title'), foot: words.find(t => t.id === id && (t.role === 'foot' || t.role === 'block')) })).filter(c => c.title).map(c => ({ id: c.id, text: c.title.text.replace(/\n/g, ' / '), px: +c.title.px.toFixed(1), bottom: Math.round(c.title.box[1] + c.title.box[3]), foot: c.foot && Math.round(c.foot.box[1]) }))
      })
      await p.context().close()
      const top = Math.max(...r.map(c => c.px))
      check('R21 P3 390 Sync: every item\'s name is whole over its foot, none cut with "…", at nine tenths of the largest or more', r.length >= 2 && r.every(c => !c.text.includes('…') && c.px >= top * 0.9 - 0.05 && c.foot != null && c.bottom <= c.foot), JSON.stringify(r))
    }
  }
  // ======== end Round twenty-one PAINT

  // ======== Round twenty-one PAINT P4 guard (passes on the round-twenty tree too: the seeded columns never showed the change):
  // a phone column scrolled by a finger 20 px at a time keeps every name of its cards, open faces and closed, at one size at
  // every rest (render.ts closedNames and columnName read items that open by size as open wherever the map's edge is).
  {
    const sizesP4 = { p390: { width: 390, height: 844 }, p320: { width: 320, height: 568 } }
    const restP4 = async p => { for (const ms of [400, 150, 0]) { await p.waitForFunction(() => window.__zb.settled(), null, { timeout: 90000 }); await p.waitForTimeout(ms) } }
    const runs = []
    for (const [size, q] of [['p390', '?in=h:harbor:week'], ['p390', '?in=h:harbor:later'], ['p320', '?in=h:harbor:week'], ['p320', '?in=h:harbor:month']]) {
      const ctx = await browser.newContext({ viewport: sizesP4[size], deviceScaleFactor: 2, hasTouch: true, isMobile: true })
      await ctx.addInitScript(() => { try { localStorage.setItem('zb.welcomed', '1') } catch { /* none */ } })
      const p = await ctx.newPage()
      p.on('pageerror', e => errors.push(e.message))
      await p.goto(`${BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await restP4(p)
      const cdp = await ctx.newCDPSession(p), { width: W, height: H } = sizesP4[size]
      const sizes = new Map(), places = new Set(), ys = new Set()
      for (let k = 0; k <= 8; k++) {
        if (k) {
          let T = Date.now() / 1000
          const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: T, touchPoints: y == null ? [] : [{ x: W / 2, y, id: 1 }] })
          await t('touchStart', H * 0.6)
          for (let s = 1; s <= 10; s++) { T += 0.016; await t('touchMove', H * 0.6 - 2 * s) }
          T += 0.016; await t('touchEnd'); await p.waitForTimeout(300); await restP4(p)
        }
        const r = await p.evaluate(() => ({ place: window.__zb.here().at(-1), y: Math.round(window.__zb.view().y * window.__zb.view().z), t: window.__zbText().filter(t => t.alpha > 0.5 && (t.role === 'title' || t.role === 'otitle')).map(t => [t.id, +t.px.toFixed(2)]) }))
        places.add(r.place); ys.add(r.y)
        for (const [id, px] of r.t) sizes.set(id, (sizes.get(id) ?? new Set()).add(px))
      }
      await ctx.close()
      const varying = [...sizes].filter(([, s]) => s.size > 1).map(([id, s]) => `${id} ${[...s]}`)
      runs.push({ size, q, ok: places.size === 1 && ys.size >= 2 && sizes.size >= 2 && !varying.length, rests: ys.size, names: sizes.size, varying })
    }
    check('R21 P4 390 and 320: a column scrolled by a finger 20 px at a time keeps each card\'s name at one size at every rest', runs.every(r => r.ok), JSON.stringify(runs))
  }
  // ======== end Round twenty-one PAINT P4 guard

  // The check above covers the suite's first steps; every later page reports its errors into the same list.
  check('no page errors in any later step', errors.length === 0, errors.slice(0, 3).join(' | '))

} catch (e) {
  console.log('FAIL  test crashed:', e.stack ?? e)
  failures++
} finally {
  await browser?.close()
  for (const c of children) c.kill()
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
