// Trust, round 4 (Astra 6.3 review 3: flaws 1, 10 and 11, ranks 2 and 12, barrier 2): the application never contradicts
// its own planning advice. At 1440, a 390 touch phone and 200%, on the 12-team program, each action checked against the
// server's state: an item that waits on open work has no Mark done anywhere, only Mark done anyway, which names its
// prerequisites first and is recorded in the log; the notices after it agree with the state; a recorded change and its
// history name one day in the reader's time zone; the brief's blocked aggregate opens its population; the sample is
// never counted as one of your products.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const IDN = 'atlas-identity'
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** A count as the brief writes it: a word up to ten, then figures. */
const num = w => (w == null ? NaN : WORDS.includes(w.toLowerCase()) ? WORDS.indexOf(w.toLowerCase()) : Number(w))

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE } })
  const pilotId = (await t.api(`/api/products/${IDN}`)).items.find(i => i.title === 'Pilot token exchange').id
  const state = async () => (await t.api(`/api/products/${IDN}`))
  const pilot = async () => (await state()).items.find(i => i.id === pilotId)
  const text = (page, sel) => page.locator(sel).first().innerText().then(s => s.replace(/\s+/g, ' ').trim()).catch(() => '')
  const PREREQS = /Document passkeys and Document ledger \(Atlas Payments\) normally come first/

  for (const size of Object.keys(t.SIZES)) {
    // Flaw 1 in Details: no ordinary Mark done; the override names both open prerequisites before it acts.
    const page = await t.open(size, `?in=i:${IDN}:${pilotId}`)
    await t.details(page)
    t.check(`nine-trust ${size}: Details offers no ordinary Mark done for Pilot token exchange`, await page.locator('#details [data-act="done"]').count() === 0)
    const anyway = page.locator('#details [data-act="done-anyway"]')
    t.check(`nine-trust ${size}: Details offers Mark done anyway… instead`, await anyway.count() === 1 && /^Mark done anyway…$/.test(await anyway.innerText()))
    await anyway.scrollIntoViewIfNeeded(); await anyway.click()
    const ask = await text(page, '#details [data-act="override-ask"]')
    t.check(`nine-trust ${size}: it names the open prerequisites, both teams, before it acts`, PREREQS.test(ask) && /[Tt]he change log keeps it as an exception/.test(ask), ask)
    t.check(`nine-trust ${size}: asking changed nothing on the server`, (await pilot()).status === 'open')
    await t.shot(page, `nine-trust-${size}-ask`)
    await page.locator('#details [data-act="done-anyway-cancel"]').click()
    t.check(`nine-trust ${size}: Keep waiting puts the question away, the item still open`, await page.locator('#details [data-act="override-ask"]').count() === 0 && (await pilot()).status === 'open')
    await page.locator('#details [data-act="done-anyway"]').click()
    await page.locator('#details [data-act="done-anyway-confirm"]').click()
    await page.waitForFunction(() => !!document.querySelector('#undo-note [data-act="release"]'), null, { timeout: 5000 }).catch(() => {})
    const s = await state(), last = s.changes.at(-1)
    t.check(`nine-trust ${size}: the override is done on the server`, s.items.find(i => i.id === pilotId).status === 'done')
    t.check(`nine-trust ${size}: the log records the override by its prerequisites`, /^Recorded "Pilot token exchange" complete with open prerequisites: Document passkeys and Atlas Payments: Document ledger$/.test(last.reason), last.reason)
    // Round 6 (review 5, barrier 1): your own completion says its release in its Undo notice, one result surface.
    const line = await text(page, '#undo-note [data-act="release"]')
    t.check(`nine-trust ${size}: the notice says what is ready now and what the item went past`, /is ready now\./.test(line) && /Document passkeys and Atlas Payments: Document ledger are still open\./.test(line), line)
    const note = await text(page, '#undo-note')
    t.check(`nine-trust ${size}: the Undo notice says it was recorded complete with open prerequisites, no second line over the map`, /Recorded "Pilot token exchange" complete with open prerequisites/.test(note) && await page.locator('.unlock-note').count() === 0, note)
    await t.shot(page, `nine-trust-${size}-override`)
    await t.api(`/api/products/${IDN}/changes/${last.seq}/undo`, { method: 'POST' })
    const gone = await page.waitForFunction(() => !document.querySelector('#undo-note [data-act="release"]'), null, { timeout: 3000 }).then(() => true).catch(() => false)
    t.check(`nine-trust ${size}: Undo reopens it and takes the release line down`, (await pilot()).status === 'open' && gone)
    await page.context().close()
  }

  // Flaw 1 in What opens up?: its verdict names the open prerequisites (never "cannot be finished" above a way to finish it anyway, review 4), and its foot offers only the override.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, `?in=i:${IDN}:${pilotId}`)
    await page.keyboard.press('o')
    await page.waitForSelector('[data-act="opens-verdict"]', { timeout: 5000 }).catch(() => {})
    const verdict = await text(page, '[data-act="opens-verdict"]')
    t.check(`nine-trust ${size}: What opens up? names the open prerequisites first`, /^Two prerequisites are still open./.test(verdict), verdict)
    t.check(`nine-trust ${size}: and offers no ordinary Mark done`, await page.locator('[data-act="opens-done"]').count() === 0 && await page.locator('[data-act="opens-done-anyway"]').count() === 1)
    await page.locator('[data-act="opens-done-anyway"]').click()
    const ask = await text(page, '[data-act="override-ask"]')
    t.check(`nine-trust ${size}: its override names the same prerequisites`, PREREQS.test(ask), ask)
    await t.shot(page, `nine-trust-${size}-opens-ask`)
    await page.locator('[data-act="opens-done-anyway-confirm"]').click()
    await page.waitForFunction(() => /recorded complete with open prerequisites/.test(document.querySelector('[data-act="opens-verdict"]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
    const after = await text(page, '[data-act="opens-verdict"]')
    t.check(`nine-trust ${size}: the forecast becomes what is, the override named`, /^Pilot token exchange is recorded complete with open prerequisites: Document passkeys and Document ledger \(Atlas Payments\) are still open\./.test(after), after)
    t.check(`nine-trust ${size}: the server agrees`, (await pilot()).status === 'done')
    await t.shot(page, `nine-trust-${size}-opens-done`)
    await page.locator('[data-act="opens-undo"]').click()
    await page.waitForFunction(() => /prerequisites are still open/.test(document.querySelector('[data-act="opens-verdict"]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
    t.check(`nine-trust ${size}: its Undo reopens it on the server and the forecast returns`, (await pilot()).status === 'open' && /prerequisites are still open/.test(await text(page, '[data-act="opens-verdict"]')))
    await page.context().close()
  }

  // A free item keeps its ordinary Mark done (Design slotting waits on nothing open).
  const wh = await t.api('/api/products/atlas-warehouse-ops')
  const design = wh.items.find(i => i.title === 'Design slotting')
  {
    const page = await t.open('d1440', `?in=i:${design.productId}:${design.id}`)
    await t.details(page)
    t.check('nine-trust d1440: an item that waits on nothing open has Mark done, no override', await page.locator('#details [data-act="done"]').count() === 1 && await page.locator('#details [data-act="done-anyway"]').count() === 0)
    await page.context().close()
  }

  // Flaw 10: one change, one day. A zone where the change's local date is not its UTC date, so a UTC cut would show.
  const zone = new Date().getUTCHours() < 10 ? 'Pacific/Honolulu' : 'Pacific/Kiritimati'
  const idn = await state()
  const moved = idn.items.find(i => i.status === 'open' && i.kind === 'item' && i.horizon === 'month' && i.evidence.length)
  const ch = await t.post(IDN, { actor: 'groomer', runId: null, reason: 'Pulled into the week after the standup', ops: [{ op: 'item.update', id: moved.id, before: { horizon: 'month' }, after: { horizon: 'week' } }] })
  for (const size of Object.keys(t.SIZES)) {
    const ctx = await t.browser.newContext({ ...t.SIZES[size], timezoneId: zone })
    await ctx.addInitScript(() => { if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map') })
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`nine-trust ${size}: ${e.message}`))
    await page.goto(`${t.BASE}/?in=i:${moved.productId}:${moved.id}`); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    await t.details(page)
    const local = await page.evaluate(at => { const d = new Date(at); return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}` }, ch.at)
    const hist = await text(page, `#details .timeline li[data-seq="${ch.seq}"] time`)
    const rows = await page.locator(`#details .timeline li[data-seq="${ch.seq}"]`).count()
    t.check(`nine-trust ${size}: the history dates the change in the reader's zone (${zone})`, hist.toLowerCase() === local.toLowerCase(), `${hist} vs ${local}, at ${ch.at}`)
    // Review 4, proposal E: the trail is one line of time, so the change is dated in one row only, never twice.
    t.check(`nine-trust ${size}: the change is one dated row of the trail`, rows === 1, `${rows}`)
    await page.screenshot({ path: `${t.SHOTS}/nine-trust-${size}-dates.png` })
    await ctx.close()
  }
  await t.api(`/api/products/${IDN}/changes/${ch.seq}/undo`, { method: 'POST' })

  // Flaw 11: the blocked aggregate opens its population, never its first item.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size)
    const desk = size === 'd1440'
    if (!desk) await t.details(page)
    const row = desk ? '.bb-row.k-risk' : '#details .brief-row.k-risk'
    const said = await text(page, row)
    const week = num(/(\w+) This week items? (?:is|are) blocked/i.exec(said)?.[1]), month = num(/(?:and|;) (\w+) This month items?/.exec(said)?.[1] ?? 'no')
    const before = await t.here(page)
    await page.locator(row).click()
    await page.waitForSelector('.risk-list', { timeout: 3000 }).catch(() => {})
    const items = await page.locator('.risk-item').count()
    t.check(`nine-trust ${size}: the risk row opens a list, the view where it was`, items > 0 && JSON.stringify(await t.here(page)) === JSON.stringify(before), `${items} rows`)
    t.check(`nine-trust ${size}: the list holds every commitment the row counts`, items === week + month, `${items} listed, row says ${week} + ${month}: ${said.slice(0, 120)}`)
    const heads = await page.locator('.risk-group-n').allInnerTexts()
    const sum = heads.reduce((n, h) => n + [...h.matchAll(/(\d+) this (?:week|month)/g)].reduce((k, m) => k + Number(m[1]), 0), 0)
    t.check(`nine-trust ${size}: the teams' counts add up to the row's`, sum === week + month, heads.join(' | '))
    const first = await page.locator('.risk-item').first().getAttribute('data-node')
    t.check(`nine-trust ${size}: each listed commitment says what it waits on`, /^Waits on \S/.test(await text(page, '.risk-item .risk-waits')))
    await t.shot(page, `nine-trust-${size}-risk`)
    await page.locator('.risk-item').first().click()
    await t.settle(page)
    const sel = await page.evaluate(() => [window.__zb.here(), window.__zb.selected()])
    t.check(`nine-trust ${size}: a listed commitment goes to its own card`, JSON.stringify(sel).includes(first), `${first} → ${JSON.stringify(sel).slice(0, 120)}`)
    await page.context().close()
  }
  {
    const page = await t.open('d1440')
    await page.locator('.bb-row.k-risk').click()
    t.check('nine-trust d1440: on a desktop the population opens in the inspector beside the map, never over it', await page.locator('#details .risk-list').count() === 1 && await page.evaluate(() => !document.documentElement.hasAttribute('data-inspector-off')) && await page.locator('#brief-band .risk-list').count() === 0)
    await page.locator('#details [data-act="population-close"]').click()
    t.check('nine-trust d1440: Back to the products puts it away', await page.locator('#details .risk-list').count() === 0 && await page.locator('.bb-row.k-risk').getAttribute('aria-expanded') === 'false')
    await page.context().close()
  }

  // Rank 12: the sample is never counted as one of your products.
  const yours = (await t.api('/api/products')).length
  for (const size of ['p390', 'z200']) {
    const ctx = await t.browser.newContext(t.SIZES[size])
    await ctx.addInitScript(() => { localStorage.setItem('zb.sample', '1'); if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map') })
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`nine-trust ${size}: ${e.message}`))
    await page.goto(`${t.BASE}/`); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    await t.details(page)
    const label = await text(page, '#details .brief-inside summary')
    t.check(`nine-trust ${size}: the products count leaves the sample out and names it apart`, label === `Products · ${yours}, and the sample`, `${label} (${yours} on the server)`)
    await ctx.close()
  }
}
