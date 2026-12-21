// Trust, round 5 (Astra 6.3 review 4: acceptance tests 2 and 6, flaws 2, 4 and 8), at 1440, a 390 touch phone and 200%.
// Test 2: open Pilot token exchange's override from Details and from What opens up?. Both prerequisites, the consequence
// of overriding, confirm, cancel and Exit stay readable and reachable; in the forecast one bounded reading column takes
// the verdict's place; both entry points say the same words. Confirm, inspect the logged exception, undo it.
// Test 6: a first-time visitor can tell the immediate releases, the near-term commitments and the later roadmap items
// apart, in the brief and in the forecast it leads to, with the same figures; the recommendation says what it is ranked
// by and that its plans' windows ended; every aggregate of the brief opens its population, never a representative.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const IDN = 'atlas-identity'
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const num = w => (w == null ? NaN : WORDS.includes(w.toLowerCase()) ? WORDS.indexOf(w.toLowerCase()) : Number(w))
const ASTRA = /^Two prerequisites are still open\. Document passkeys and Document ledger \(Atlas Payments\) normally come first\. If the work is already complete, you can record it now\./

/** Whether the element `sel` is whole in the viewport and in front: nothing covers its corners or its centre. */
const readable = (page, sel) => page.evaluate(sel => {
  const el = [...document.querySelectorAll(sel)].find(e => e.getClientRects().length)
  if (!el) return { ok: false, why: 'missing' }
  const r = el.getBoundingClientRect()
  const inView = r.width > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5
  const pts = [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]
  const front = pts.every(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && (e === el || el.contains(e)) })
  return { ok: inView && front, inView, front, w: Math.round(r.width), h: Math.round(r.height), at: [r.left, r.top, r.right, r.bottom].map(Math.round) }
}, sel)

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE } })
  const pilotId = (await t.api(`/api/products/${IDN}`)).items.find(i => i.title === 'Pilot token exchange').id
  const pilot = async () => (await t.api(`/api/products/${IDN}`)).items.find(i => i.id === pilotId)
  const text = (page, sel) => page.locator(sel).first().innerText().then(s => s.replace(/\s+/g, ' ').trim()).catch(() => '')
  const seen = async (page, size, sel, what) => {
    const r = await readable(page, sel)
    t.check(`r5-trust ${size}: ${what} is readable and reachable`, r.ok, JSON.stringify(r))
    return r
  }

  // ---- Test 2: exceptional completion, from Details and from the forecast.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, `?in=i:${IDN}:${pilotId}`)
    await t.details(page)
    await page.locator('#details [data-act="done-anyway"]').click()
    await page.waitForTimeout(400)
    const ask = '#details [data-act="override-ask"]'
    const words = await text(page, ask)
    t.check(`r5-trust ${size} details: the override says Astra's words, both prerequisites by name`, ASTRA.test(words), words)
    t.check(`r5-trust ${size} details: and the consequence of overriding: what it releases, the log keeps the exception, Undo`, /would become ready/.test(words) && /change log keeps it as an exception/.test(words) && /Undo/.test(words), words)
    await seen(page, size, ask, 'Details: the question')
    await seen(page, size, '#details [data-act="done-anyway-confirm"]', 'Details: Mark done anyway')
    await seen(page, size, '#details [data-act="done-anyway-cancel"]', 'Details: Keep waiting')
    await t.shot(page, `r5-trust-${size}-details-ask`)
    await page.locator('#details [data-act="done-anyway-cancel"]').click()
    t.check(`r5-trust ${size} details: Keep waiting puts the question away, the item open`, await page.locator(ask).count() === 0 && (await pilot()).status === 'open')
    await page.locator('#details [data-act="done-anyway"]').click()
    await page.locator('#details [data-act="done-anyway-confirm"]').click()
    await page.waitForFunction(() => !!document.querySelector('#undo-note:not([hidden])'), null, { timeout: 5000 }).catch(() => {})
    await t.settle(page)
    const s = await t.api(`/api/products/${IDN}`), last = s.changes.at(-1)
    t.check(`r5-trust ${size} details: confirmed, the server has it done, the exception in its log`, s.items.find(i => i.id === pilotId).status === 'done' && /complete with open prerequisites: Document passkeys and Atlas Payments: Document ledger$/.test(last.reason), last.reason)
    await t.details(page)
    const entry = `#details .timeline li[data-seq="${last.seq}"]`
    await page.locator(entry).scrollIntoViewIfNeeded().catch(() => {})
    t.check(`r5-trust ${size} details: Details' history shows the logged exception`, /complete with open prerequisites/.test(await text(page, entry)), await text(page, entry))
    await t.shot(page, `r5-trust-${size}-details-logged`)
    await page.locator('#undo-note button').first().click()
    await page.waitForFunction(id => true, null).catch(() => {})
    await page.waitForTimeout(600)
    t.check(`r5-trust ${size} details: Undo reopens it on the server`, (await pilot()).status === 'open')
    await page.context().close()

    // From the forecast: Details' line into What opens up?, then the override.
    const fp = await t.open(size, `?in=i:${IDN}:${pilotId}`)
    await t.details(fp)
    await fp.locator('#details [data-act="opens"]').first().click()
    await fp.waitForSelector('[data-act="opens-verdict"]', { timeout: 5000 }).catch(() => {})
    const verdict = await text(fp, '[data-act="opens-verdict"]')
    t.check(`r5-trust ${size} forecast: the verdict never says it cannot be finished above a way to finish it`, !/cannot be finished/.test(verdict) && /Two prerequisites are still open/.test(verdict), verdict)
    const ptally = await text(fp, '[data-act="opens-tally"]')
    t.check(`r5-trust ${size} forecast: with no near-term commitment downstream the tally says so plainly, no release tick`, /^No near-term commitment waits on it 1 later roadmap item also waits on it, 1 would become ready$/.test(ptally) && await fp.locator('.opens-tally-ready').count() === 0, ptally)
    await fp.locator('[data-act="opens-done-anyway"]').click()
    await fp.waitForTimeout(400)
    const col = '#opens [data-act="override-ask"]'
    t.check(`r5-trust ${size} forecast: while confirming, the question takes the verdict's place`, await fp.locator('[data-act="opens-verdict"]').count() === 0 && await fp.locator(col).count() === 1)
    const fwords = await text(fp, col)
    t.check(`r5-trust ${size} forecast: the same words as Details, one shared question`, fwords.startsWith(words), `${fwords}\n vs ${words}`)
    const c = await seen(fp, size, col, 'forecast: the question')
    t.check(`r5-trust ${size} forecast: one bounded reading column, never a sliver or the whole width`, c.w >= 280 && c.w <= 680, `${c.w} px wide`)
    await seen(fp, size, '#opens [data-act="opens-done-anyway-confirm"]', 'forecast: Mark done anyway')
    await seen(fp, size, '#opens [data-act="opens-done-anyway-cancel"]', 'forecast: Keep waiting')
    await seen(fp, size, '#opens [data-act="opens-exit"]', 'forecast: Exit')
    for (const card of await fp.locator('#opens .opens-card[data-fate^="up-"]').all()) await card.scrollIntoViewIfNeeded()
    const ups = await fp.locator('#opens .opens-card[data-fate^="up-"] .opens-card-title').allInnerTexts()
    t.check(`r5-trust ${size} forecast: both prerequisites stand in the composition above it`, ups.join('|') === 'Document passkeys|Document ledger', ups.join('|'))
    await t.shot(fp, `r5-trust-${size}-forecast-ask`)
    await fp.keyboard.press('Escape')
    await fp.waitForTimeout(300)
    t.check(`r5-trust ${size} forecast: Escape takes the question away first, the forecast still up`, await fp.locator(col).count() === 0 && await fp.locator('[data-act="opens-verdict"]').count() === 1)
    await fp.locator('[data-act="opens-done-anyway"]').click()
    await fp.locator('[data-act="opens-done-anyway-cancel"]').click()
    t.check(`r5-trust ${size} forecast: Keep waiting gives the verdict back, nothing sent`, await fp.locator('[data-act="opens-verdict"]').count() === 1 && (await pilot()).status === 'open')
    await fp.locator('[data-act="opens-done-anyway"]').click()
    await fp.locator('[data-act="opens-done-anyway-confirm"]').click()
    await fp.waitForFunction(() => /recorded complete with open prerequisites/.test(document.querySelector('[data-act="opens-verdict"]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
    const after = await text(fp, '[data-act="opens-verdict"]')
    const log = (await t.api(`/api/products/${IDN}`)).changes.at(-1)
    t.check(`r5-trust ${size} forecast: confirmed, the verdict names the exception the log keeps`, /is recorded complete with open prerequisites/.test(after) && /change log keeps it as an exception/.test(after) && /complete with open prerequisites/.test(log.reason) && (await pilot()).status === 'done', `${after} | ${log.reason}`)
    await seen(fp, size, '[data-act="opens-undo"]', 'forecast: Undo')
    await t.shot(fp, `r5-trust-${size}-forecast-done`)
    await fp.locator('[data-act="opens-undo"]').click()
    await fp.waitForFunction(() => /Two prerequisites are still open/.test(document.querySelector('[data-act="opens-verdict"]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
    t.check(`r5-trust ${size} forecast: Undo reopens it and the forecast returns`, (await pilot()).status === 'open' && /Two prerequisites are still open/.test(await text(fp, '[data-act="opens-verdict"]')))
    await fp.context().close()
  }

  // ---- Test 6: populations stated, the ranking honest, every aggregate opens its population.
  for (const size of Object.keys(t.SIZES)) {
    const desk = size === 'd1440'
    const page = await t.open(size)
    if (!desk) await t.details(page)
    const lead = desk ? '#brief-band .bb-lead' : '#details .brief-lead'
    const said = await text(page, lead)
    const m = /(\w+) of (\w+) near-term commitments would become ready/i.exec(said), l = /(\w+) later roadmap items? (?:is|are) also affected/i.exec(said)
    t.check(`r5-trust ${size} brief: the headline states its populations, the release out of the near-term commitments and the later items`, !!m && !!l, said)
    t.check(`r5-trust ${size} brief: no "Best move today"; it says what it ranks by`, !/Best move/i.test(said) && /Frees the most near-term work/.test(said) && /not by value or urgency/.test(said), said)
    t.check(`r5-trust ${size} brief: it acknowledges that the plans it releases into have ended`, /plans? that ended \d+ \w{3}/.test(said), said)
    await seen(page, size, lead, 'the brief\'s lead')
    await t.shot(page, `r5-trust-${size}-brief`)
    await page.locator(`${desk ? '#brief-band' : '#details'} [data-act="follow-dependency"]`).click()
    await page.waitForSelector('[data-act="opens-tally"]', { timeout: 5000 }).catch(() => {})
    const tally = await text(page, '[data-act="opens-tally"]')
    const fm = /(\d+) of (\d+) near-term commitments would become ready/.exec(tally), fl = /(\d+) later roadmap items? also wait/.exec(tally)
    t.check(`r5-trust ${size} forecast: its tally states the same populations in the same figures`, !!fm && !!fl && !!m && !!l && num(m[1]) === Number(fm[1]) && num(m[2]) === Number(fm[2]) && num(l[1]) === Number(fl[1]), `${tally} | ${said}`)
    await t.shot(page, `r5-trust-${size}-forecast-tally`)
    await page.context().close()
  }

  // Every aggregate opens its population (the groomer's changes count after a visit 31 minutes ago: a returning one).
  for (const size of Object.keys(t.SIZES)) {
    const desk = size === 'd1440'
    const ctx = await t.browser.newContext(t.SIZES[size])
    await ctx.addInitScript(at => {
      if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map')
      if (!sessionStorage.getItem('r5')) { sessionStorage.setItem('r5', '1'); localStorage.setItem('zb.visit', JSON.stringify({ before: null, last: at })) }
    }, new Date(Date.now() - 31 * 60 * 1000).toISOString())
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`r5-trust ${size}: ${e.message}`))
    await page.goto(`${t.BASE}/`); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    if (!desk) await t.details(page)
    const rows = desk ? '#brief-band .bb-row' : '#details .brief-row'
    const kinds = await page.locator(rows).evaluateAll(els => els.map(e => e.dataset.kind))
    t.check(`r5-trust ${size}: the brief has every aggregate: blocked, ended plans, the groomer's changes, new material`, ['risk', 'ended', 'changes', 'material'].every(k => kinds.includes(k)), kinds.join(','))
    for (const kind of ['ended', 'changes', 'material', 'risk']) {
      const row = `${rows}.k-${kind}`
      const words = await text(page, row)
      const before = JSON.stringify([await t.here(page), await page.evaluate(() => window.__zb.selected())])
      await page.locator(row).scrollIntoViewIfNeeded()
      await page.locator(row).click()
      await page.waitForTimeout(400)
      const list = `.population-list[data-kind="${kind}"]`
      const n = await page.locator(`${list} .population-item`).count()
      const after = JSON.stringify([await t.here(page), await page.evaluate(() => window.__zb.selected())])
      t.check(`r5-trust ${size} ${kind}: the row opens its population, the map where it was, no representative chosen`, n > 0 && after === before, `${n} listed; ${before} → ${after}`)
      const want = kind === 'risk' ? num(/(\w+) This week items? (?:is|are) blocked/i.exec(words)?.[1]) + num(/, and (\w+) This month items?/.exec(words)?.[1] ?? 'no')
        : kind === 'ended' ? num(/in (\w+) products/.exec(words)?.[1] ?? '1')
        : kind === 'changes' ? num(/in (\w+) products/.exec(words)?.[1] ?? '1')
        : num(/^New material (\w+) sources?/i.exec(words)?.[1])
      t.check(`r5-trust ${size} ${kind}: it lists as many as the row counts`, n === want, `${n} listed; row: ${words}`)
      await t.shot(page, `r5-trust-${size}-population-${kind}`)
      if (kind === 'ended') {
        const first = page.locator(`${list} .population-item`).first(), node = await first.getAttribute('data-node')
        await first.scrollIntoViewIfNeeded(); await first.click(); await t.settle(page)
        const sel = await page.evaluate(() => [window.__zb.here(), window.__zb.selected()])
        const back = await page.locator('#btn-back').getAttribute('aria-label')
        t.check(`r5-trust ${size} ended: a listed plan goes to its own horizon, Back named for the list`, JSON.stringify(sel).includes(node) && back === 'Back to Ended plans', `${node} → ${JSON.stringify(sel)}; ${back}`)
        await page.locator('#btn-back').click(); await t.settle(page); await page.waitForTimeout(300)
        t.check(`r5-trust ${size} ended: one Back reopens the ended plans at the portfolio`, await page.locator(`${list}:visible`).count() === 1, await t.here(page))
      }
      // Put the list away for the next row: the desktop's way back, or the row again.
      if (desk) await page.locator('#details [data-act="population-close"]').click()
      else { await t.details(page); await page.locator(row).click() }
      await page.waitForTimeout(300)
    }
    await ctx.close()
  }
}
