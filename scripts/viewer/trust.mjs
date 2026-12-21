// Trust (Astra 6.3 review 2, barrier 1): every view gives the same answer about blocked, ready and done, and no line
// outlives the reversal that makes it false. At 1440, a 390 touch phone and 200%, on the 12-team program: the brief's
// best move and its figures reconcile with the faces and the grip (demo step 1); Plan names a cross-product blocker
// (flaw 1); Mark done then Undo leaves no "can start now" behind (the trust half of step 7); the sample stays out of
// your search; a footprint counts the finished work folded into Done; New product says what it needs in plain words.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const MOVE = /^Finish "Design slotting" in Atlas Warehouse Ops\. Three of \w+ near-term commitments would become ready, in three products\. \w+ later roadmap items are also affected\.$/

export default async function (t) {
  /** Where the brief is read: a desktop's head band over the map (ui/briefband.ts), else Details (ui/brief.ts). */
  const B = size => size === 'd1440' ? { head: '.bb-head', kicker: '.bb-day', row: '.bb-row', brief: '#brief-band' } : { head: '.brief-head', kicker: '.brief-kicker', row: '.brief-row', brief: '.brief' }
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE } })
  const sum = page => page.evaluate(() => window.__zbText().filter(x => x.id.startsWith('p:') && /^\d+ blocked$/.test(x.text)).reduce((n, x) => n + Number(x.text.split(' ')[0]), 0))

  // The faces' own "N blocked", every face drawn at 1440 (a phone or 200% draws only those in view).
  const faces = await t.open('d1440').then(async p => { const n = await sum(p); await p.context().close(); return n })
  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390'
    const page = await t.open(size)
    // Demo step 1: the brief's best move, and one figure for blocked work in the brief, the grip and the faces.
    const grip = phone ? (await page.locator('#grip-name').innerText()).trim() : null
    if (size !== 'd1440') await t.details(page)
    const head = (await page.locator(B(size).head).innerText()).trim()
    t.check(`trust ${size}: the brief leads with the move that frees the most commitments`, MOVE.test(head), head)
    const kicker = await page.locator(B(size).kicker).innerText().catch(() => '')
    t.check(`trust ${size}: the move is labelled by what it is ranked by, never as the best move today (review 4, flaw 4)`, /frees the most near-term work/i.test(kicker) && !/best move/i.test(kicker), kicker)
    const risk = (await page.locator(`${B(size).row}.k-risk`).innerText().catch(() => '')).replace(/\s+/g, ' ')
    const said = Number(/(\d+) This week items are blocked/.exec(risk)?.[1] ?? NaN)
    t.check(`trust ${size}: the brief's blocked count is the sum of the faces' "N blocked"`, faces > 0 && said === faces, `brief ${said}, faces ${faces}: ${risk.slice(0, 120)}`)
    if (phone) t.check(`trust ${size}: the grip names the same figure, as blocked this week`, grip === `Portfolio · ${faces} blocked this week`, grip)
    await t.shot(page, `trust-${size}-brief`)

    // Flaw 1: Plan (a phone's pane) lists a blocker in another product; the map's Details does the same everywhere.
    await page.goto(`${t.BASE}/?in=i:atlas-identity:${(await t.api('/api/products/atlas-identity')).items.find(i => i.title === 'Pilot token exchange')?.id}`)
    await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    await t.details(page)
    const waits = (await page.locator('#details').innerText()).replace(/\s+/g, ' ')
    t.check(`trust ${size}: Details says Pilot token exchange waits on its blocker in Atlas Payments too`, /Atlas Payments/.test(waits) && /Document ledger/.test(waits) && /Document passkeys/.test(waits), waits.slice(0, 200))
    await page.context().close()
  }

  // The trust half of step 7: Mark done on Design slotting says what can start; Undo takes that line down at once.
  const wh = await t.api('/api/products/atlas-warehouse-ops')
  const design = wh.items.find(i => i.title === 'Design slotting')
  for (const size of ['d1440', 'p390']) {
    const page = await t.open(size, `?in=i:${design.productId}:${design.id}`)
    const done = await t.post('atlas-warehouse-ops', { actor: 'user', runId: null, reason: 'Marked done', ops: [{ op: 'item.update', id: design.id, before: { status: 'open' }, after: { status: 'done' } }] })
    const said = await page.waitForSelector('.unlock-note', { timeout: 5000 }).then(() => page.locator('.unlock-note-words').innerText()).catch(() => '')
    t.check(`trust ${size}: Mark done says what is ready now`, /are ready now/.test(said), said)
    await t.api(`/api/products/atlas-warehouse-ops/changes/${done.seq}/undo`, { method: 'POST' })
    const gone = await page.waitForFunction(() => !document.querySelector('.unlock-note'), null, { timeout: 2000 }).then(() => true).catch(() => false)
    t.check(`trust ${size}: Undo takes the "ready now" line down at once`, gone, await page.locator('.unlock-note-words').innerText().catch(() => ''))
    await t.shot(page, `trust-${size}-undone`)
    await page.context().close()
  }

  // Flaw 5: your own Gate 4 sentence wins a search over the sample's; the sample is one choice away.
  await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Atlas Departures', vision: 'Riders know when the next shuttle leaves.' }) })
  await t.api('/api/products/atlas-departures/sources', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'transcript', title: 'Departures call', occurredOn: '2026-12-10', text: 'Kai: This week we put the next departure on the Gate 4 screen.' }) })
  for (const size of Object.keys(t.SIZES)) {
    const ctx = await t.browser.newContext(t.SIZES[size])
    await ctx.addInitScript(() => localStorage.setItem('zb.sample', '1'))
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`trust ${size}: ${e.message}`))
    const asked = []
    page.on('request', r => { if (/\/api\/.*~sample/.test(decodeURIComponent(r.url()))) asked.push(r.url()) })
    await page.goto(`${t.BASE}/`); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    await page.locator('#btn-search').click()
    await page.locator('#search input').fill('Gate 4')
    await page.waitForFunction(() => document.querySelector('#search .sample-apart') && /Departures call/.test(document.querySelector('#search [role=option]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => {})
    const first = (await page.locator('#search [role="option"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ')
    const apart = (await page.locator('#search .sample-apart').innerText().catch(() => '')).trim()
    const listed = await page.locator('#search [role="option"]').allInnerTexts()
    t.check(`trust ${size}: your own Gate 4 sentence is the first result`, /Gate 4 screen/.test(first) && !/Sample/.test(first), first.slice(0, 120))
    t.check(`trust ${size}: the sample's matches are left out and counted`, /^\d+ more in the sample\. Include the sample$/.test(apart) && listed.every(r => !/Sample: Arrival board/.test(r)), apart)
    await t.shot(page, `trust-${size}-search`)
    await page.waitForTimeout(600)
    t.check(`trust ${size}: search never asks the server for the bundled sample's meeting`, asked.length === 0, asked.slice(0, 2).join())
    await page.locator('#search [data-act="include-sample"]').click()
    const now = await page.locator('#search [role="option"]').allInnerTexts()
    t.check(`trust ${size}: Include the sample lists them`, now.some(r => /Sample: Arrival board/.test(r)) && !(await page.locator('#search .sample-apart').count()), String(now.length))
    await ctx.close()
  }

  // Flaw 11: Retro's footprint counts what folded Done hides, and lights the shelf for it.
  const idn = await t.api('/api/products/atlas-identity')
  const retro = idn.sources.find(s => s.title.startsWith('Retro'))
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '?in=p:atlas-identity')
    await t.details(page)
    const pin = page.locator(`#details [data-act="footprint"][data-source="${retro.id}"]`)
    if (!(await pin.count())) { t.check(`trust ${size}: Retro has a Footprint button`, false); await page.context().close(); continue }
    await pin.click(); await t.map(page); await t.settle(page)
    const pill = (await page.locator('#lit-pill').innerText().catch(() => '')).replace(/\s+/g, ' ')
    // The shelf's ring is read where the shelf is drawn: a 390 phone shows This week and This month of the product, not Done.
    const rings = await page.evaluate(() => window.__zb.litRings().map(r => r.id))
    const finished = Number(/(\d+) in Done/.exec(pill)?.[1] ?? 0)
    t.check(`trust ${size}: the footprint says how many of its cards sit in Done`, finished > 0, pill)
    if (size !== 'p390') t.check(`trust ${size}: the folded Done shelf is lit for it`, rings.includes('d:atlas-identity'), rings.join())
    await t.shot(page, `trust-${size}-footprint`)
    await page.context().close()
  }

  // Flaw 12: New product marks both fields required and asks for the vision in plain words.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size)
    await page.evaluate(() => document.getElementById('btn-product')?.click())
    await page.waitForSelector('#dlg-product[open]')
    await page.locator('#dlg-product input[name="name"]').fill('Atlas Kiosks')
    await page.locator('#dlg-product [data-act="save-product"]').click()
    const err = (await page.locator('#dlg-product .form-error').innerText()).trim()
    const req = await page.locator('#dlg-product .req').count()
    t.check(`trust ${size}: New product asks for the vision in plain words, focus on it`, err === 'Say in a sentence what the product is for.' && (await page.evaluate(() => document.activeElement?.getAttribute('name'))) === 'vision', err)
    t.check(`trust ${size}: both fields say they are required`, req === 2, String(req))
    await t.shot(page, `trust-${size}-form`)
    await page.context().close()
  }
}
