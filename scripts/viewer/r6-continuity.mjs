// An investigation's place, for the person on every surface they read it on (Astra 6.3 review 5, section 5 barriers 2
// and 4; section 3 ranks 2 and 6; section 4 flaws 2, 3 and 7), on the seeded Atlas program, as the review wrote them:
//   2. "At 390 px, begin in the default Plan view. Open the last blocked commitment, return and go forward using both
//      history mechanisms. Preserve the same row at the same reading position. Repeat from the Details sheet. On all three
//      sizes, open Automate pick lists as a page, follow Design slotting and return to the same page and scroll position."
//   4. "With multiple groomer changes across multiple products since a previous visit, open the aggregate. Reach every
//      counted change through the resulting collection, with the relevant time range preserved. Inspect a change and
//      return to its exact group and position."
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const DESIGN = 'i:atlas-warehouse-ops:it-ware-1-1', PICK = 'i:atlas-warehouse-ops:it-ware-1-2'

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })
  const { check } = t
  const press = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  const rest = async (p, ms = 900) => { await p.waitForTimeout(ms); await t.settle(p); await p.waitForTimeout(250); await t.settle(p) }
  /** A fresh visit: a phone opens on its default Plan unless `pane` says where it was left; `since` a previous visit. */
  const visit = async (size, { pane = null, since = null, hash = '' } = {}) => {
    const ctx = await t.browser.newContext(t.SIZES[size])
    await ctx.addInitScript(([pane, since]) => {
      if (sessionStorage.getItem('r6')) return
      sessionStorage.setItem('r6', '1')
      if (pane) localStorage.setItem('zb.pane', pane)
      if (since) localStorage.setItem('zb.visit', JSON.stringify({ before: null, last: since }))
    }, [pane, since])
    const p = await ctx.newPage()
    p.on('pageerror', e => t.errors.push(`r6-continuity ${size}: ${e.message}`))
    await p.goto(`${t.BASE}/${hash}`)
    await p.waitForFunction(() => window.__zb?.ready())
    await t.settle(p)
    return p
  }
  const forward = async (p, size) => {
    if (await p.locator('#btn-more').isVisible()) await press(p, size, p.locator('#btn-more'))
    await press(p, size, p.locator('#btn-forward'))
  }
  /** Where a row stands on screen (its top, px), null where it is not shown. */
  const topOf = (p, sel) => p.evaluate(s => { const el = [...document.querySelectorAll(s)].find(e => e.getClientRects().length); return el ? Math.round(el.getBoundingClientRect().top) : null }, sel)
  const where = p => p.evaluate(() => ({ sel: window.__zb.selected(), pane: document.documentElement.dataset.pane ?? 'map', page: document.getElementById('item-page')?.hidden === false ? document.getElementById('item-page-title')?.textContent : null }))
  const shot = (p, size, name) => t.shot(p, `r6-continuity-${size}-${name}`)
  const near = (a, b) => a != null && b != null && Math.abs(a - b) <= 3

  // ---- barrier 2, the phone: the last blocked commitment, from the default Plan and from the Details sheet.
  for (const from of ['plan', 'sheet']) {
    const size = 'p390', p = await visit(size, { pane: from === 'plan' ? null : 'map' })
    const start = await where(p)
    if (from === 'plan') check(`r6-continuity p390 plan: a first visit opens on Plan`, start.pane === 'plan', JSON.stringify(start))
    else await p.locator('#sheet-grip').tap()
    await p.waitForTimeout(400)
    const surface = from === 'plan' ? '#plan' : '#details'
    await p.locator(`${surface} .brief-row.k-risk`).first().tap(); await p.waitForTimeout(500)
    const last = p.locator(`${surface} .risk-item:visible`).last(), node = await last.getAttribute('data-node')
    await last.scrollIntoViewIfNeeded(); await p.waitForTimeout(600)
    const row = `${surface} .risk-item[data-node="${node}"]`, before = await topOf(p, row)
    await shot(p, size, `${from}-bottom`)
    await last.tap(); await rest(p)
    const at = await where(p)
    check(`r6-continuity p390 ${from}: the last blocked commitment opens`, at.sel === node, JSON.stringify(at))
    const back = async how => {
      const s = await where(p), top = await topOf(p, row)
      check(`r6-continuity p390 ${from}: ${how} Back returns to the list, the last blocked commitment where it was read (${before} px)`, s.sel === null && s.pane === start.pane && near(top, before), `${JSON.stringify(s)} at ${top} px`)
    }
    const fwd = async how => {
      const s = await where(p)
      check(`r6-continuity p390 ${from}: ${how} Forward returns to the commitment`, s.sel === node, JSON.stringify(s))
    }
    await p.locator('#btn-back').tap(); await rest(p, 1300)
    await back('application'); await shot(p, size, `${from}-back`)
    await forward(p, size); await rest(p, 1300)
    await fwd('application')
    await p.goBack(); await rest(p, 1300)
    await back('native'); await shot(p, size, `${from}-native-back`)
    await p.goForward(); await rest(p, 1300)
    await fwd('native')
    await p.context().close()
  }

  // ---- barrier 2, every size: Automate pick lists as a page, Design slotting from its Needs, and back to the page.
  for (const size of Object.keys(t.SIZES)) {
    const p = await visit(size, { pane: 'map', hash: `?in=${PICK}` })
    if (size === 'p390') { await p.locator('#sheet-grip').tap(); await p.waitForTimeout(400); await p.locator('#details [data-act="why-page"]').tap() }
    else await p.keyboard.press('w')
    await p.waitForTimeout(700)
    const opened = await where(p)
    check(`r6-continuity ${size} page: Automate pick lists opens as a page`, opened.page === 'Automate pick lists', JSON.stringify(opened))
    // Read down the page to its Needs, then on a little: a reading position of its own, not the page's top.
    const link = p.locator(`#item-page .ip-rel.blockers [data-node="${DESIGN}"]`)
    const scroll = await p.evaluate(() => {
      const pg = document.getElementById('item-page'), at = pg.querySelector('.ip-rel.blockers').getBoundingClientRect().top - pg.getBoundingClientRect().top
      // The Needs near the top of the page, or 60 px down where they are already in the first screen.
      pg.scrollTop = Math.min(pg.scrollHeight - pg.clientHeight, at > 160 ? at - 100 : 60)
      return pg.scrollTop
    })
    await p.waitForTimeout(300)
    const before = await p.evaluate(() => document.getElementById('item-page').scrollTop)
    await shot(p, size, 'page')
    await press(p, size, link); await rest(p)
    const there = await where(p)
    check(`r6-continuity ${size} page: Design slotting from its Needs, the page put away`, there.sel === DESIGN && there.page === null, JSON.stringify(there))
    const back = await p.locator('#btn-back').getAttribute('aria-label')
    check(`r6-continuity ${size} page: Back is named for the page`, back === 'Back to Automate pick lists', back)
    const returned = async how => {
      const s = await where(p), top = await p.evaluate(() => document.getElementById('item-page').scrollTop)
      check(`r6-continuity ${size} page: ${how} Back returns to Automate pick lists' page at the same scroll (${before} px)`, s.sel === PICK && s.page === 'Automate pick lists' && near(top, before), `${JSON.stringify(s)} at ${top} px (scrolled ${scroll})`)
    }
    await press(p, size, p.locator('#btn-back')); await rest(p, 1300)
    await returned('application'); await shot(p, size, 'page-back')
    await forward(p, size); await rest(p, 1300)
    const fw = await where(p)
    check(`r6-continuity ${size} page: Forward returns to Design slotting`, fw.sel === DESIGN && fw.page === null, JSON.stringify(fw))
    await p.goBack(); await rest(p, 1300)
    await returned('native')
    await p.context().close()
  }

  // ---- flaw 10: the reader names the line it was opened from and the line inspected, before leaving and after returning.
  for (const size of Object.keys(t.SIZES)) {
    const p = await visit(size)
    await press(p, size, p.locator('[data-act="follow-dependency"]:visible').first()); await rest(p)
    const quote = p.locator('#opens [data-act="opens-evidence"]')
    await quote.scrollIntoViewIfNeeded(); await press(p, size, quote); await p.waitForTimeout(900)
    const note = () => p.locator('#reader [data-act="reader-cited"]').innerText()
    const opened = await note()
    const six = p.locator('#line-6')
    await six.scrollIntoViewIfNeeded(); await press(p, size, six.locator('.line-text')); await p.waitForTimeout(500)
    const inspecting = await note()
    check(`r6-continuity ${size} 10: line 6 picked, the reader says it was opened from line 5 and inspects line 6`, opened === 'Cited: line 5' && inspecting === 'Opened from line 5 · Inspecting line 6', `${opened} → ${inspecting}`)
    await shot(p, size, 'reader-line6')
    await press(p, size, p.locator('#line-6 [data-act="open-on-map"]').first()); await rest(p, 1500)
    await press(p, size, p.locator('#btn-back')); await rest(p, 1300)
    const back = await p.evaluate(() => ({ note: document.querySelector('#reader:not([hidden]) [data-act="reader-cited"]')?.textContent ?? null, line: document.querySelector('#reader:not([hidden]) li.picked')?.id ?? null }))
    check(`r6-continuity ${size} 10: Back returns to line 6 with both notions kept`, back.note === 'Opened from line 5 · Inspecting line 6' && back.line === 'line-6', JSON.stringify(back))
    await shot(p, size, 'reader-back')
    await p.context().close()
  }

  // ---- barrier 4: the groomer's changes since a previous visit, every one reachable, and back to its group and place.
  // Review 6, flaw 6 and acceptance test 4, word for word: "Make a groomer move, reverse it, open the returning-visitor
  // collection, inspect the move and its reversal, and return. The original operation, current state and preserved scroll
  // position must all be understandable." The groomer moves Automate pick lists to This month; you undo it.
  const WH = 'atlas-warehouse-ops', pickId = PICK.split(':')[2]
  const moved = await t.post(WH, { actor: 'groomer', runId: null, reason: 'Schedule for the month', ops: [{ op: 'item.update', id: pickId, before: { horizon: 'week' }, after: { horizon: 'month' } }] })
  await t.api(`/api/products/${WH}/changes/${moved.seq}/undo`, { method: 'POST' })
  for (const size of Object.keys(t.SIZES)) {
    const since = new Date(Date.now() - 31 * 60 * 1000).toISOString()
    const p = await visit(size, { pane: size === 'p390' ? null : 'map', since })
    const desk = size === 'd1440', rows = desk ? '#brief-band .bb-row' : size === 'p390' ? '#plan .brief-row' : '#details .brief-row'
    if (size === 'z200') await t.details(p)
    const words = await p.locator(`${rows}.k-changes`).first().innerText()
    const m = /made (\d+|\w+) changes? since your last visit, in (\d+|\w+) products/.exec(words)
    const num = w => (/^\d+$/.test(w) ? Number(w) : ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(w))
    const total = m ? num(m[1]) : 0, products = m ? num(m[2]) : 0
    check(`r6-continuity ${size} changes: the brief counts the groomer's changes in several products`, total > products && products > 1, words)
    await p.locator(`${rows}.k-changes`).first().scrollIntoViewIfNeeded()
    await press(p, size, p.locator(`${rows}.k-changes`).first()); await p.waitForTimeout(500)
    const list = '.population-list[data-kind="changes"]'
    const head = await p.locator(`${list}:visible .risk-list-head`).innerText()
    check(`r6-continuity ${size} changes: the collection says the time range it counts`, /since your last visit/.test(head) && /\d{1,2}:\d\d/.test(head), head)
    // Every group opened to its changes: as many listed as the brief counts, each after the last visit.
    const groups = p.locator(`${list}:visible .population-item`)
    const n = await groups.count()
    for (let k = 0; k < n; k++) {
      const g = groups.nth(k)
      // A live update can redraw the list mid-press (the groomer's move and its Undo arriving): the press is taken again.
      for (let tries = 0; tries < 3 && await g.getAttribute('aria-expanded') !== 'true'; tries++) {
        try { await g.scrollIntoViewIfNeeded({ timeout: 3000 }); await press(p, size, g) } catch (e) { if (!/not attached|not stable|Timeout/.test(e.message)) throw e }
        await p.waitForTimeout(150)
      }
    }
    const listed = await p.evaluate(([l, since]) => {
      const rows = [...document.querySelectorAll(`${l} .population-change`)].filter(e => e.getClientRects().length)
      const per = [...document.querySelectorAll(`${l} .population-group`)].filter(e => e.getClientRects().length).map(g => ({ said: Number(g.dataset.n), shown: g.querySelectorAll('.population-change').length }))
      return { n: rows.length, after: rows.every(r => r.dataset.at > since), per, nodes: rows.every(r => !!r.dataset.node) }
    }, [list, since])
    check(`r6-continuity ${size} changes: every counted change is listed in its product's group (${total})`, listed.n === total && listed.per.length === products && listed.per.every(g => g.said === g.shown), JSON.stringify(listed))
    check(`r6-continuity ${size} changes: each listed change was made after the last visit, and goes to a card`, listed.after && listed.nodes, JSON.stringify(listed))
    await shot(p, size, 'changes-open')
    // The reversed move: its row says so; opened, it says the operation, its reversal and what stands now, in place.
    const mrow = `${list} .population-change[data-change="${WH}/${moved.seq}"]`
    const said = await p.evaluate(s => [...document.querySelectorAll(s)].find(e => e.getClientRects().length)?.textContent ?? null, mrow)
    check(`r6-continuity ${size} changes: the groomer's move, since reversed, is listed and says Reversed`, !!said && /Schedule for the month/.test(said) && /Reversed/.test(said), said)
    await p.locator(`${mrow}:visible`).scrollIntoViewIfNeeded(); await p.waitForTimeout(300)
    await press(p, size, p.locator(`${mrow}:visible`)); await p.waitForTimeout(400)
    const detail = await p.evaluate(s => { const b = [...document.querySelectorAll(s)].find(e => e.getClientRects().length), d = b?.closest('li')?.querySelector('[data-act="change-story"]'); return d ? { text: d.textContent.replace(/\s+/g, ' ').trim(), expanded: b.getAttribute('aria-expanded'), sel: null } : null }, mrow)
    check(`r6-continuity ${size} changes: opened, the move says what it did, that you reversed it and when, and that the card is in This week now`,
      !!detail && detail.expanded === 'true' && /Automate pick lists: horizon This week to This month/.test(detail.text) && /Reversed by you, \d{1,2} \w{3}, \d{1,2}:\d\d/.test(detail.text) && /Now\s*Automate pick lists · This week/.test(detail.text), JSON.stringify(detail))
    check(`r6-continuity ${size} changes: opening it keeps the map where it was (an inspection in place)`, (await where(p)).sel === null, JSON.stringify(await where(p)))
    await shot(p, size, 'changes-reversed')
    // Its current item, and back to the move, still open, where it was read (once its button is in sight to press).
    const mopen = p.locator(`${mrow}:visible`).locator('xpath=..').locator('[data-act="change-open-current"]')
    await mopen.scrollIntoViewIfNeeded(); await p.waitForTimeout(300)
    const mbefore = await topOf(p, mrow)
    await press(p, size, mopen); await rest(p)
    check(`r6-continuity ${size} changes: Open current item goes to Automate pick lists`, (await where(p)).sel === PICK, JSON.stringify(await where(p)))
    await press(p, size, p.locator('#btn-back')); await rest(p, 1300)
    const mback = await p.evaluate(s => { const b = [...document.querySelectorAll(s)].find(e => e.getClientRects().length); return b ? { top: Math.round(b.getBoundingClientRect().top), expanded: b.getAttribute('aria-expanded'), story: !!b.closest('li')?.querySelector('[data-act="change-story"]') } : null }, mrow)
    check(`r6-continuity ${size} changes: Back returns to the move, its story still open, where it was read (${mbefore} px)`, !!mback && mback.expanded === 'true' && mback.story && near(mback.top, mbefore), JSON.stringify(mback))
    await shot(p, size, 'changes-reversed-back')
    // Folded again, so the change below is read as the collection lists it.
    await press(p, size, p.locator(`${mrow}:visible`)); await p.waitForTimeout(300)
    // Inspect one change deep in the list and come back to it.
    const pick = p.locator(`${list}:visible .population-change`).nth(Math.max(0, total - 3))
    await pick.scrollIntoViewIfNeeded(); await p.waitForTimeout(400)
    const key = await pick.getAttribute('data-change'), node = await pick.getAttribute('data-node')
    const row = `${list} .population-change[data-change="${key}"]`
    await press(p, size, pick); await p.waitForTimeout(400)
    const open = p.locator(`${row}:visible`).locator('xpath=..').locator('[data-act="change-open-current"]')
    await open.scrollIntoViewIfNeeded(); await p.waitForTimeout(300)
    const before = await topOf(p, row)
    await press(p, size, open); await rest(p)
    const at = await where(p), backName = await p.locator('#btn-back').getAttribute('aria-label')
    check(`r6-continuity ${size} changes: a change opens to its story, and from there to the card it changed, Back named for Recent changes`, at.sel === node && backName === 'Back to Recent changes', `${node}: ${JSON.stringify(at)}; ${backName}`)
    await shot(p, size, 'changes-inspect')
    const back = async how => {
      const top = await topOf(p, row), open = await p.evaluate(l => [...document.querySelectorAll(`${l} .population-item`)].filter(e => e.getClientRects().length).map(e => e.getAttribute('aria-expanded')), list)
      check(`r6-continuity ${size} changes: ${how} Back returns to the change's group, opened, the change where it was read (${before} px)`, open.length === products && open.every(o => o === 'true') && near(top, before), `${top} px; ${open.join(',')}`)
    }
    await press(p, size, p.locator('#btn-back')); await rest(p, 1300)
    await back('application'); await shot(p, size, 'changes-back')
    await forward(p, size); await rest(p, 1300)
    check(`r6-continuity ${size} changes: Forward returns to the change's card`, (await where(p)).sel === node, JSON.stringify(await where(p)))
    await p.goBack(); await rest(p, 1300)
    await back('native')
    await p.context().close()
  }
}
