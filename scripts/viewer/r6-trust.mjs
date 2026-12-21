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

const IDN = 'atlas-identity', WH = 'atlas-warehouse-ops', PLATFORM = 'atlas-platform-core'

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

/** The smallest visible element on screen that says the items named are released now ("… ready now"; "… can start now" before round 6). */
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
    const page = await t.open(size, `?in=i:${c.pid}:${c.id}`)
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

  // ---- Barrier 3: every representation of Design slotting says a forecast as a forecast and a release as a release,
  // before completion, after it and after Undo, with twelve and thirteen products; the recommendation names the expired
  // downstream commitments and the expired focal plan, and so does its first investigation.
  const ACTUAL = /ready now|can start now|is ready\b|are ready\b|could start|can start\b|opened when/i
  const FORECAST = /would become ready/i
  /** What the screen says of Design slotting's release, surface by surface, as text. */
  const surfaces = async (page, size) => {
    const desk = size === 'd1440', out = {}
    // The recommendation's marks on the products' faces (render.ts productStatus): what the move frees, what would become ready.
    out.map = (await page.evaluate(() => window.__zbText().filter(x => x.role === 'frees' || x.role === 'could').map(x => x.text))).join(' | ')
    out.brief = await text(page, desk || size === 'z200' ? '#brief-band .bb-lead' : '#details .brief-lead')
    return out
  }
  for (const n of [12, 13]) {
    if (n === 13) await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Atlas Departures', vision: 'Every departure leaves on time with what it promised.' }) })
    for (const size of Object.keys(t.SIZES)) {
      const tag = `r6-trust ${size} ${n} products`
      // Before completion: the portfolio's recommendation and the map's marks.
      const home = await t.open(size)
      if (size === 'p390') await t.details(home)
      const s0 = await surfaces(home, size)
      t.check(`${tag} before: the recommendation says its release as a forecast`, FORECAST.test(s0.brief) && !ACTUAL.test(s0.brief.replace(/that are ready to start/, '')), s0.brief)
      // A 200% window's band says it in one line (its height is the map's); its first investigation names each, checked below.
      t.check(`${tag} before: it names the two expired downstream commitments and the expired focal plan`, size === 'z200' ? /Timing needs confirmation for three of these: plans that ended \d+ \w{3}\./.test(s0.brief) : /Timing needs confirmation/.test(s0.brief) && /Design slotting itself/.test(s0.brief) && /Automate pick lists/.test(s0.brief) && /Harden cycle counts for APAC/.test(s0.brief) && /ended \d+ \w{3}/.test(s0.brief) && !/Automate push permissions[^.]*ended|Pilot webhooks[^.]*ended/.test(s0.brief), s0.brief)
      // A desktop's and a 200% window's portfolio show every face; a phone's map is Plan's to check, its faces may be off screen.
      // Only a desktop's first view reaches Atlas Warehouse Ops among twelve products; elsewhere what is in sight must not say ready now.
      t.check(`${tag} before: the map says the recommendation's consequences as a forecast`, (size !== 'd1440' || /would (?:become|be) ready/.test(s0.map)) && !/could start|can start|ready now/i.test(s0.map), s0.map)
      // What finishing Design slotting would free is a forecast too: never "Design slotting frees 3" (review 6, flaw 1).
      t.check(`${tag} before: the map says what Design slotting would free, never that it frees`, (size !== 'd1440' || /Design slotting would free 3|Would free 3/.test(s0.map)) && !/\bfrees\b/i.test(s0.map), s0.map)
      await t.shot(home, `r6-trust-${size}-${n}-before-brief`)
      // Its first investigation: Follow the dependency opens the forecast, which marks the same ended plans.
      await home.locator(`${size === 'p390' ? '#details' : '#brief-band'} [data-act="follow-dependency"]`).first().click()
      await home.waitForSelector('[data-act="opens-tally"]', { timeout: 5000 }).catch(() => {})
      const ended = await home.evaluate(() => [...document.querySelectorAll('#opens [data-ended]')].map(e => e.closest('[data-key]')?.querySelector('.opens-card-title, .opens-focal-title')?.textContent).sort())
      t.check(`${tag} before: the first investigation marks the focal plan and the two downstream plans that ended`, ended.join('|') === 'Automate pick lists|Design slotting|Harden cycle counts for APAC', ended.join('|'))
      const f0 = await text(home, '#opens')
      t.check(`${tag} before: the forecast says would become ready, never ready now`, FORECAST.test(f0) && !/ready now|can start now|Ready if finished|ready at once/i.test(f0), f0.slice(0, 300))
      await t.shot(home, `r6-trust-${size}-${n}-before-forecast`)
      await home.context().close()

      // Details of Design slotting before, after Mark done, after Undo.
      const page = await t.open(size, `?in=i:${WH}:${designId}`)
      await t.details(page)
      const line = () => text(page, '#details [data-act="opens"]')
      const l0 = await line()
      t.check(`${tag} Details before: its line says a forecast`, FORECAST.test(l0) && !ACTUAL.test(l0), l0)
      await page.locator('#details [data-act="done"]').click()
      await page.waitForFunction(() => !!document.querySelector('#undo-note [data-act="undo-note"]'), null, { timeout: 6000 }).catch(() => {})
      await t.settle(page)
      await t.details(page)
      const l1 = await line(), note = await text(page, '#undo-note')
      t.check(`${tag} Details after: its line says what is ready now`, /ready now/i.test(l1) && !FORECAST.test(l1), l1)
      t.check(`${tag} after: the notice says ready now`, /are ready now/.test(note) && !FORECAST.test(note), note)
      await t.map(page)
      const m1 = (await page.evaluate(() => window.__zbText().map(x => x.text))).filter(s => /Design slotting|could start|can start/i.test(s))
      t.check(`${tag} after: the map no longer offers Design slotting's release as a forecast`, !m1.some(s => /Design slotting frees|could start|can start/.test(s)), m1.join(' | '))
      await t.shot(page, `r6-trust-${size}-${n}-after`)
      await page.locator('#undo-note [data-act="undo-note"]').click()
      await page.waitForTimeout(900); await t.settle(page)
      await t.details(page)
      const l2 = await line()
      t.check(`${tag} Details after Undo: its line is a forecast again`, l2 === l0, `${l2} | ${l0}`)
      const st = (await t.api(`/api/products/${WH}`)).items.find(i => i.id === designId)
      if (st.status !== 'open') await t.api(`/api/products/${WH}/changes/${(await t.api(`/api/products/${WH}`)).changes.at(-1).seq}/undo`, { method: 'POST' }).catch(() => {})
      await page.context().close()
      const back = await t.open(size)
      if (size === 'p390') await t.details(back)
      const s2 = await surfaces(back, size)
      t.check(`${tag} after Undo: the recommendation and the map say what they said before`, s2.brief === s0.brief && s2.map === s0.map, JSON.stringify([s2, s0]))
      await back.context().close()
    }
  }

  // ---- Review 6, flaw 1 and acceptance test 1: the release and the card Show opens agree. Pilot token exchange done
  // anyway releases Roll out job scheduler, whose recorded summary says "Waits on Identity.": after Show, Details and the
  // item page say that sentence as recorded, struck, by whom and when, then what is true now; after Undo, as written.
  /** A summary's words as they read now: its struck recorded sentences left out. */
  const current = (page, sel) => page.evaluate(s => {
    const el = [...document.querySelectorAll(s)].find(e => e.getClientRects().length)
    if (!el) return null
    const c = el.cloneNode(true)
    c.querySelectorAll('s').forEach(x => x.remove())
    return { now: c.textContent.replace(/\s+/g, ' ').trim(), all: el.textContent.replace(/\s+/g, ' ').trim(), struck: [...el.querySelectorAll('s')].map(x => x.textContent) }
  }, sel)
  for (const size of Object.keys(t.SIZES)) {
    const tag = `r6-trust ${size} review 6 flaw 1`
    const page = await t.open(size, `?in=i:${IDN}:${pilotId}`)
    await t.details(page)
    await page.locator('#details [data-act="done-anyway"]').click(); await page.locator('#details [data-act="done-anyway-confirm"]').click()
    await page.waitForSelector('#undo-note [data-act="release-show"]', { timeout: 6000 }).catch(() => {})
    await page.locator('#undo-note [data-act="release-show"]').click()
    await t.settle(page); await page.waitForTimeout(300)
    const sel = await page.evaluate(() => window.__zb.selected())
    const shown = (await t.api(`/api/products/${PLATFORM}`)).items.find(i => `i:${i.productId}:${i.id}` === sel)
    const said = /Waits on ([^.]+)\./.exec(shown?.summary ?? '')
    t.check(`${tag}: Show opens the released card, whose recorded summary says what it waited on`, shown?.title === 'Roll out job scheduler' && !!said, `${sel} ${shown?.title}: ${shown?.summary}`)
    await t.details(page)
    const d = await current(page, '#details .summary')
    t.check(`${tag}: Details says the recorded sentence struck, who recorded it and when, then that it waits on nothing open`,
      !!d && !!said && d.struck.join() === said[0] && !d.now.includes(said[0]) && /Recorded by (the groomer|you), \d+ \w{3}: Now it waits on nothing open\./.test(d.now), JSON.stringify(d))
    await t.shot(page, `r6-trust-${size}-flaw1-show`)
    // The item page, the definitive commitment: the same words.
    if (size === 'p390') await page.locator('#details [data-act="why-page"]').tap(); else await page.keyboard.press('w')
    await page.waitForTimeout(700)
    const ip = await current(page, '#item-page .ip-lede')
    t.check(`${tag}: the item page says it the same way`, !!ip && !!d && ip.all === d.all, JSON.stringify([ip, d?.all]))
    await t.shot(page, `r6-trust-${size}-flaw1-page`)
    await page.context().close()
    // Undo: the summary is as written again, the graph bearing it out.
    const log = (await t.api(`/api/products/${IDN}`)).changes
    await t.api(`/api/products/${IDN}/changes/${log.at(-1).seq}/undo`, { method: 'POST' })
    const again = await t.open(size, `?in=${sel}`)
    await t.details(again)
    const u = await current(again, '#details .summary')
    t.check(`${tag}: after Undo the summary reads as written, nothing struck`, !!u && !!shown && u.all === shown.summary && u.struck.length === 0, JSON.stringify(u))
    await again.context().close()
  }

  // ---- Review 6, flaw 2 and 5, acceptance test 2: "Give Undo a clearly enabled treatment on every layout. Selecting a
  // released card must preserve access to it. A result naming several releases must open the complete group."
  /** An element's text and fill as drawn, and their contrast. */
  const look = (page, sel) => page.evaluate(s => {
    const el = [...document.querySelectorAll(s)].find(e => e.getClientRects().length)
    if (!el) return null
    const rgb = c => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const cs = getComputedStyle(el), fg = rgb(cs.color), bg = rgb(cs.backgroundColor), [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x)
    return { fg: cs.color, bg: cs.backgroundColor, contrast: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100 }
  }, sel)
  const RELEASED = ['Automate pick lists', 'Automate push permissions', 'Pilot webhooks']
  for (const size of Object.keys(t.SIZES)) {
    const tag = `r6-trust ${size} review 6 flaw 2`
    // From Details: the notice's Undo is the reference look; its Show, naming three releases, opens all three.
    const page = await t.open(size, `?in=i:${WH}:${designId}`)
    await t.details(page)
    await page.locator('#details [data-act="done"]').click()
    await page.waitForSelector('#undo-note [data-act="release-show"]', { timeout: 6000 }).catch(() => {})
    await t.settle(page)
    const ref = await look(page, '#undo-note [data-act="undo-note"]')
    await page.locator('#undo-note [data-act="release-show"]').click()
    await page.waitForSelector('#opens [data-act="opens-undo"]', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(600)
    const group = await page.evaluate(() => ({ head: document.querySelector('#opens .opens-kicker')?.textContent, cards: [...document.querySelectorAll('#opens .opens-card[data-fate="ready"] .opens-card-title')].map(e => e.textContent).sort() }))
    t.check(`${tag}: Show on a result naming three releases opens the whole group, What opened up`, group.head === 'What opened up' && RELEASED.every(n => group.cards.includes(n)), JSON.stringify(group))
    const u0 = await look(page, '#opens [data-act="opens-undo"]')
    t.check(`${tag}: the forecast's Undo is filled like the notice's, its words 4.5:1 or more`, !!u0 && !!ref && u0.bg === ref.bg && u0.fg === ref.fg && u0.contrast >= 4.5, JSON.stringify([u0, ref]))
    t.check(`${tag}: its Undo is in sight and in front`, (await readable(page, `return [...document.querySelectorAll('#opens [data-act="opens-undo"]')].find(e => e.getClientRects().length) ?? null`)).ok)
    await t.shot(page, `r6-trust-${size}-flaw2-group`)
    // A released card picked: its reason opens, and Undo is still there, filled, in front.
    await page.locator('#opens .opens-card[data-fate="ready"]').first().click({ timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(500)
    const u1 = await readable(page, `return [...document.querySelectorAll('#opens [data-act="opens-undo"]')].find(e => e.getClientRects().length) ?? null`)
    const why = await page.locator('#opens [data-act="opens-why"]').count()
    t.check(`${tag}: with a released card picked, Undo stays in sight and in front`, why > 0 && u1.ok, JSON.stringify(u1))
    await t.shot(page, `r6-trust-${size}-flaw2-picked`)
    if (u1.ok) { const b = u1.at; await page.mouse.click((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) }
    await page.waitForTimeout(900)
    const st = (await t.api(`/api/products/${WH}`)).items.find(i => i.id === designId)
    t.check(`${tag}: that Undo reopens Design slotting`, st.status === 'open', st.status)
    if (st.status !== 'open') await t.api(`/api/products/${WH}/changes/${(await t.api(`/api/products/${WH}`)).changes.at(-1).seq}/undo`, { method: 'POST' }).catch(() => {})
    await page.context().close()

    // Mark done in the forecast itself: the same filled Undo, kept with a released card picked.
    const fp = await t.open(size, `?in=i:${WH}:${designId}`)
    await t.details(fp)
    await fp.locator('#details [data-act="opens"]').first().click()
    await fp.waitForSelector('#opens [data-act="opens-done"]', { timeout: 5000 }).catch(() => {})
    await fp.locator('#opens [data-act="opens-done"]').click()
    await fp.waitForSelector('#opens [data-act="opens-undo"]', { timeout: 5000 }).catch(() => {})
    await fp.waitForTimeout(600)
    const u2 = await look(fp, '#opens [data-act="opens-undo"]')
    t.check(`${tag}: done in the forecast, its Undo is filled like the notice's, its words 4.5:1 or more`, !!u2 && !!ref && u2.bg === ref.bg && u2.fg === ref.fg && u2.contrast >= 4.5, JSON.stringify([u2, ref]))
    await fp.locator('#opens .opens-card[data-fate="ready"]').first().click()
    await fp.waitForTimeout(500)
    const u3 = await readable(fp, `return [...document.querySelectorAll('#opens [data-act="opens-undo"]')].find(e => e.getClientRects().length) ?? null`)
    t.check(`${tag}: done in the forecast, with a released card picked, Undo stays in sight and in front`, u3.ok, JSON.stringify(u3))
    await t.shot(fp, `r6-trust-${size}-flaw2-forecast-picked`)
    if (u3.ok) { const b = u3.at; await fp.mouse.click((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) }
    await fp.waitForTimeout(900)
    const st2 = (await t.api(`/api/products/${WH}`)).items.find(i => i.id === designId)
    t.check(`${tag}: done in the forecast, that Undo reopens Design slotting`, st2.status === 'open', st2.status)
    if (st2.status !== 'open') await t.api(`/api/products/${WH}/changes/${(await t.api(`/api/products/${WH}`)).changes.at(-1).seq}/undo`, { method: 'POST' }).catch(() => {})
    await fp.context().close()
  }
}
