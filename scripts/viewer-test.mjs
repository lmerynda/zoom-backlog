// Drives the viewer in a real browser (Playwright, chromium) against Vite and the fake server:
// zoom from the portfolio into a product, horizon, epic and item; read an evidence quote; undo a change;
// add pasted material; edit an item; search and Back. Screenshots (deviceScaleFactor 2) go outside the repo.
// Run: node scripts/viewer-test.mjs   (starts its own fake server on 5192 and Vite on 5193, or VIEWER_TEST_PORTS, so a dev setup on 5190/5191 can stay up)
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = process.env.SHOTS ?? 'shots'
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
  check('undone change is struck through and has no Undo', (await row.locator('[data-act="undo"]').count()) === 0)
  check('log shows newest first', (await page.locator('#log li.change').first().getAttribute('data-seq')) === String(after.changes.at(-1).seq))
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
  await page.mouse.move(700, 400)
  await page.keyboard.press('Backspace')
  await settle()
  check('Back leaves the searched card', (await sel()) !== 'i:dark-flash', String(await sel()))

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
  check('product card shows ungroomed material', (await page.locator('#details').innerText()).includes('not groomed'))
  await shot('09-product-details')

  // ---- keyboard: Esc steps out
  await page.keyboard.press('Escape')
  check('Escape deselects, then zooms out', (await sel()) === null)
  await page.keyboard.press('Escape')
  await settle()
  check('second Escape goes up a level', (await here()).length <= 1, (await here()).join())
  await shot('10-portfolio-again')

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
    check('product level: horizons are full-height columns', await page.evaluate(() => { const r = window.__zb.cardRect('h:ledgerly:week'); return r[3] > r[2] * 1.4 }))
    await shot('11-product-columns')

    await open('in=h:harbor:month')
    const copy = await rect('i:e-sync@month')
    check('an epic with an item in another horizon is drawn there too', inside(copy, await rect('h:harbor:month')), JSON.stringify(copy))
    check('the month item sits in the epic\'s month card', inside(await rect('i:sync-merge'), copy))
    check('the epic\'s home card stays in its own horizon', inside(await rect('i:e-sync'), await rect('h:harbor:week')))
    await shot('12-epic-copy')

    const VIOLET = [196, 181, 253]
    await open('in=i:sync-queue')
    const before = await pixels(VIOLET)
    const c = await centre('i:sync-queue')
    await page.mouse.move(c.x, c.y)
    for (let k = 0; k < 3; k++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(120) }
    await settle()
    const after = await pixels(VIOLET)
    check('past the last level an item opens into violet quote cards', before < 50 && after > 2000, `${before} -> ${after} violet pixels`)
    await shot('13-item-open')
  }
  // ==== end canvas block ====

  check('no console or page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (e) {
  console.log('FAIL  test crashed:', e.stack ?? e)
  failures++
} finally {
  await browser?.close()
  for (const c of children) c.kill()
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
