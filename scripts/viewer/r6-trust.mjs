// Trust, round 6 (Astra 6.3 review 5, section 5 barriers 1 and 3; section 3 ranks 1, 4, 5 and 14; section 4 flaws 1,
// 4, 5 and 12), at 1440, a 390 touch phone and 200%, on the 12-team program and again with a thirteenth.
// Barrier 1, word for word: "complete Pilot token exchange through Details and the forecast. From the first settled
// result, the release explanation and Undo must be simultaneously visible and independently clickable. No dismissal,
// waiting or route change. Verify the reversal and durable log. Repeat with an ordinary completion that releases
// several items." (Design slotting, which releases three.)
// Barrier 3, word for word: "At twelve and thirteen products, inspect every representation of Design slotting before
// completion, after completion and following Undo. Conditional and actual language must agree across all surfaces.
// Identify the two expired downstream commitments and the expired focal plan directly from the recommendation or its
// first investigation."
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const IDN = 'atlas-identity', WH = 'atlas-warehouse-ops'

/**
 * Whether the element is whole in the viewport and in front, so a click lands on it: nothing covers its corners or its
 * centre. `el` is found by `find` in the page (a function body returning the element).
 */
const readable = (page, find) => page.evaluate(src => {
  const el = new Function(src)()
  if (!el) return { ok: false, why: 'missing' }
  const r = el.getBoundingClientRect()
  const inView = r.width > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5
  const k = Math.min(8, r.width / 4, r.height / 4), pts = [[r.left + k, r.top + k], [r.right - k, r.top + k], [r.left + r.width / 2, r.top + r.height / 2], [r.left + k, r.bottom - k], [r.right - k, r.bottom - k]]
  const hit = pts.map(([x, y]) => document.elementFromPoint(x, y))
  const front = hit.every(e => !!e && (e === el || el.contains(e)))
  return { ok: inView && front, inView, front, at: [r.left, r.top, r.right, r.bottom].map(Math.round), over: hit.filter(e => e && e !== el && !el.contains(e)).map(e => e.className || e.id || e.tagName).slice(0, 2), text: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 240) }
}, find)

/** The smallest visible element on screen that says the items named are released now ("… ready now", or before round 6 "… can start now"). */
const RELEASE = names => `const all = [...document.querySelectorAll('body *')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && /ready now|can start now/i.test(e.textContent) && ${JSON.stringify(names)}.every(n => e.textContent.includes(n)))
  return all.filter(e => !all.some(x => x !== e && e.contains(x)))[0] ?? null`
/** The Undo that takes the completion back: the notice's, or the forecast's own. */
const UNDO = `return [...document.querySelectorAll('#undo-note [data-act="undo-note"], [data-act="opens-undo"]')].find(e => e.getClientRects().length) ?? null`

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE } })
  const idOf = async (pid, title) => (await t.api(`/api/products/${pid}`)).items.find(i => i.title === title).id
  const pilotId = await idOf(IDN, 'Pilot token exchange'), designId = await idOf(WH, 'Design slotting')
  const text = (page, sel) => page.locator(sel).first().innerText().then(s => s.replace(/\s+/g, ' ').trim()).catch(() => '')

  // ---- Barrier 1: the release and its Undo on one result surface, both in sight and clickable from the first result.
  const cases = [
    { name: 'Pilot token exchange', pid: IDN, id: pilotId, anyway: true, released: ['Roll out job scheduler'] },
    { name: 'Design slotting', pid: WH, id: designId, anyway: false, released: ['Automate pick lists', 'Automate push permissions', 'Pilot webhooks'] },
  ]
  for (const size of Object.keys(t.SIZES)) for (const c of cases) for (const via of ['details', 'forecast']) {
    const tag = `r6-trust ${size} ${c.name} via ${via}`
    const page = await t.open(size, `?in=i:${c.id}`)
    await t.details(page)
    const before = (await t.api(`/api/products/${c.pid}`)).changes.length
    const at = via === 'details' ? '#details' : '#opens'
    if (via === 'forecast') { await page.locator('#details [data-act="opens"]').first().click(); await page.waitForSelector('[data-act="opens-verdict"]', { timeout: 5000 }).catch(() => {}) }
    const pre = via === 'details' ? '' : 'opens-'
    if (c.anyway) { await page.locator(`${at} [data-act="${pre}done-anyway"]`).click(); await page.locator(`${at} [data-act="${pre}done-anyway-confirm"]`).click() }
    else await page.locator(`${at} [data-act="${pre}done"]`).click()
    // The first settled result: the server has the change and its Undo is up. Nothing dismissed, no route changed.
    await page.waitForFunction(new Function(UNDO), null, { timeout: 6000 }).catch(() => {})
    await t.settle(page)
    const log = (await t.api(`/api/products/${c.pid}`)).changes, done = log.at(-1)
    t.check(`${tag}: the server has it done`, log.length === before + 1 && done.ops[0].after.status === 'done', done?.reason)
    const r = await readable(page, RELEASE(c.released)), u = await readable(page, UNDO)
    t.check(`${tag}: the release explanation, naming what was released, is in sight and in front`, r.ok, JSON.stringify(r))
    t.check(`${tag}: Undo is in sight and in front at the same moment`, u.ok, JSON.stringify(u))
    await t.shot(page, `r6-trust-${size}-${c.pid === IDN ? 'pilot' : 'design'}-${via}-result`)
    // Independently clickable: Undo takes it back as it is, no dismissal first.
    if (u.ok) { const b = u.at; await page.mouse.click((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) }
    await page.waitForTimeout(900)
    const after = await t.api(`/api/products/${c.pid}`), undo = after.changes.at(-1)
    t.check(`${tag}: Undo reverses it on the server`, after.items.find(i => i.id === c.id).status === 'open' && undo.undoes === done.seq, `${undo.seq} undoes ${undo.undoes}`)
    // The durable log: both the completion and its reversal, in the page's change log as on the server.
    await page.waitForFunction(seq => !!document.querySelector(`#log li[data-seq="${seq}"]`) || /Undid|Undone/.test(document.getElementById('log')?.textContent ?? ''), undo.seq, { timeout: 3000 }).catch(() => {})
    const logText = await page.evaluate(() => document.getElementById('log')?.textContent ?? '')
    t.check(`${tag}: the change log keeps the completion and its reversal`, logText.includes(c.name) && after.changes.some(x => x.undoes === done.seq), logText.slice(0, 160))
    await t.shot(page, `r6-trust-${size}-${c.pid === IDN ? 'pilot' : 'design'}-${via}-undone`)
    await page.context().close()
    // A failed Undo leaves the item done: reopened through the API, so the next case starts where this one did.
    if (after.items.find(i => i.id === c.id).status !== 'open') await t.api(`/api/products/${c.pid}/changes/${done.seq}/undo`, { method: 'POST' }).catch(() => {})
  }
}
