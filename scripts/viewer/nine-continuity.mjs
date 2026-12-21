// Continuity of an investigation (Astra 6.3 review 3: rank 1 and 6, flaws 2, 3 and 4, barriers 1, 6 and 10), on the
// seeded Atlas program at 1440, 390 touch and 200%. A step that follows a reference (a link's chip, a citation's Open on
// map, a route's destination, a search pick) is an investigation step: one Back returns to the exact state it left (the
// item, the route or forecast, the reader's line, the view), named on Back while it is the way back, and one Forward
// returns to the destination. Astra's journeys, as it drove them:
//   chip: search Pilot token exchange, Enter (a phone's Show on map), its Payments chip, Back, Forward (flaw 2, phone);
//   cite: search Instrument login flow, Enter, its quote, line 7, Open on map, Back, Forward (flaw 2, desktop);
//   demo: the portfolio's Follow the dependency, the locked commitment, Design slotting's sentence, line 6, Open on map,
//         Back to the forecast, Forward, Exit (flaw 3, section 5 demonstration steps 1-7);
//   across: Pilot token exchange, Details, Follow blockers, What opens up across teams: the composition in front, never
//         under Details, and Exit back to the pane it was opened from (flaw 4, rank 6).
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const PILOT = 'i:atlas-identity:it-iden-2-1', LOGIN = 'i:atlas-identity:it-iden-1-1', DESIGN = 'i:atlas-warehouse-ops:it-ware-1-1', PICK = 'i:atlas-warehouse-ops:it-ware-1-2'

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })
  const { check } = t
  const press = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  const rest = async (p, ms = 700) => { await p.waitForTimeout(ms); await t.settle(p); await p.waitForTimeout(250); await t.settle(p) }
  /** Everything an investigation is, as the page shows it. */
  const state = p => p.evaluate(() => {
    const zb = window.__zb, sel = zb.selected(), s = document.getElementById('stage').getBoundingClientRect(), a = sel ? zb.cardRect(sel) : null
    const r = a ? [a[0] + s.left, a[1] + s.top, a[2], a[3]] : null
    const vis = r ? Math.max(0, Math.min(r[0] + r[2], s.right) - Math.max(r[0], s.left)) * Math.max(0, Math.min(r[1] + r[3], s.bottom) - Math.max(r[1], s.top)) / Math.max(1, Math.min(r[2] * r[3], s.width * s.height)) : 0
    const reader = document.getElementById('reader'), picked = reader.hidden ? null : reader.querySelector('li.picked')
    return {
      sel, here: zb.here().at(-1) ?? '', rect: r?.map(Math.round) ?? null, share: Math.round(vis * 100) / 100,
      scene: document.documentElement.dataset.scene ?? 'map', pane: document.documentElement.dataset.pane ?? 'map',
      opens: zb.opens(), follow: zb.follow(), line: picked ? Number(picked.id.replace('line-', '')) : null,
      back: document.getElementById('btn-back').getAttribute('aria-label') ?? document.getElementById('btn-back').textContent.trim(),
    }
  })
  const near = (a, b) => !!a && !!b && a.every((v, k) => Math.abs(v - b[k]) <= 4)
  const forward = async (p, size) => {
    // A phone's reader is a page of its own over the bars: it offers Forward itself, named for where it returns.
    if (size === 'p390' && await p.locator('#reader').isVisible()) {
      const f = p.locator('#reader [data-act="reader-forward"]')
      check('nine-continuity p390: the reader restored by Back offers Forward at its foot, named', await f.isVisible() && /^Forward to \S/.test((await f.textContent()) ?? ''), (await f.count()) ? await f.textContent() : 'none')
      await f.tap()
      return
    }
    // A phone and a 200% window keep Forward in More.
    if (await p.locator('#btn-more').isVisible()) await press(p, size, p.locator('#btn-more'))
    await press(p, size, p.locator('#btn-forward'))
  }
  const search = async (p, size, words) => {
    await press(p, size, p.locator('#btn-search')); await p.waitForTimeout(150)
    await p.keyboard.type(words); await p.waitForTimeout(450)
    await p.keyboard.press('Enter'); await rest(p, 900)
  }
  const shot = (p, size, name) => t.shot(p, `nine-continuity-${size}-${name}`)

  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390'

    // ---- chip (flaw 2, phone): the item you came from is where one Back returns, whole where it was.
    {
      const p = await t.open(size)
      await search(p, size, 'Pilot token exchange')
      if (phone && await p.locator('[data-act="plan-on-map"]:visible').count()) { await p.locator('[data-act="plan-on-map"]:visible').first().tap(); await rest(p) }
      await t.map(p)
      const from = await state(p)
      const chip = p.locator(`.cross-mark[data-node="${PILOT}"]`).first()
      check(`nine-continuity ${size} chip: Pilot token exchange is selected on the map with its link chip`, from.sel === PILOT && await chip.isVisible(), JSON.stringify(from))
      check(`nine-continuity ${size} chip: a search pick from the portfolio leaves Back plain (no investigation to name)`, from.back === 'Back', from.back)
      await press(p, size, chip); await rest(p, 1200)
      const dest = await state(p)
      check(`nine-continuity ${size} chip: the chip goes to the item in Payments it links`, !!dest.sel && dest.sel !== PILOT && dest.sel.startsWith('i:atlas-payments:'), JSON.stringify(dest))
      check(`nine-continuity ${size} chip: Back is named for the item it returns to`, /Pilot token exchange/.test(dest.back), dest.back)
      await shot(p, size, 'chip-dest')
      await press(p, size, p.locator('#btn-back')); await rest(p, 1200)
      const back = await state(p)
      check(`nine-continuity ${size} chip: one Back returns to Pilot token exchange, selected, whole where it was`, back.sel === PILOT && back.here === from.here && back.share > 0.9 && near(back.rect, from.rect), JSON.stringify({ from, back }))
      await shot(p, size, 'chip-back')
      await forward(p, size); await rest(p, 1200)
      const fwd = await state(p)
      check(`nine-continuity ${size} chip: one Forward returns to the Payments item where it was`, fwd.sel === dest.sel && fwd.here === dest.here && near(fwd.rect, dest.rect), JSON.stringify({ dest, fwd }))
      await p.context().close()
    }

    // ---- cite (flaw 2, desktop): Back from a citation's destination returns to the item with the reader at its line.
    {
      const p = await t.open(size)
      await search(p, size, 'Instrument login flow')
      if (phone && await p.locator('[data-act="plan-on-map"]:visible').count()) { await p.locator('[data-act="plan-on-map"]:visible').first().tap(); await rest(p) }
      await t.map(p)
      const item = await state(p)
      await t.details(p)
      await p.locator('#details button.quote').first().evaluate(el => el.scrollIntoView({ block: 'nearest' }))
      await press(p, size, p.locator('#details button.quote').first()); await p.waitForTimeout(900)
      await press(p, size, p.locator('#line-7 [data-act="refs"]')); await p.waitForTimeout(400)
      const reading = await state(p)
      const target = await p.locator('#line-7 [data-act="open-on-map"]').first().getAttribute('data-node')
      check(`nine-continuity ${size} cite: the reader is at line 7, which names another commitment`, reading.line === 7 && reading.sel === LOGIN && !!target && target !== LOGIN, JSON.stringify({ reading, target }))
      await press(p, size, p.locator('#line-7 [data-act="open-on-map"]').first()); await rest(p, 1400)
      const dest = await state(p)
      check(`nine-continuity ${size} cite: Open on map goes to that commitment, the reader put away`, dest.sel === target && dest.line === null, JSON.stringify(dest))
      check(`nine-continuity ${size} cite: Back is named for Instrument login flow`, /Instrument login flow/.test(dest.back), dest.back)
      await shot(p, size, 'cite-dest')
      await press(p, size, p.locator('#btn-back')); await rest(p, 1200)
      const back = await state(p)
      check(`nine-continuity ${size} cite: one Back returns to Instrument login flow with the reader at line 7`, back.sel === LOGIN && back.here === item.here && back.line === 7, JSON.stringify({ item, back }))
      await shot(p, size, 'cite-back')
      await forward(p, size); await rest(p, 1200)
      const fwd = await state(p)
      check(`nine-continuity ${size} cite: one Forward returns to the commitment, the reader put away`, fwd.sel === target && fwd.here === dest.here && fwd.line === null && near(fwd.rect, dest.rect), JSON.stringify({ dest, fwd }))
      await p.context().close()
    }

    // ---- demo (flaw 3; section 5 steps 1-7): Back from the second sentence's commitment returns to the forecast.
    {
      const p = await t.open(size)
      await t.details(p)
      const start = await state(p)
      // 1. Design slotting, from the opening portfolio.
      const go = p.locator('[data-act="follow-dependency"]:visible').first()
      check(`nine-continuity ${size} demo 1: the portfolio recommends following Design slotting`, (await go.getAttribute('data-node')) === DESIGN)
      await press(p, size, go); await rest(p)
      // 2-3. The three that could start, and why Harden cycle counts for APAC still waits.
      const locked = p.locator('.opens-card[data-fate="waiting"].commitment').first()
      await locked.scrollIntoViewIfNeeded(); await press(p, size, locked); await p.waitForTimeout(400)
      const why = await state(p)
      check(`nine-continuity ${size} demo 2-3: What opens up? on Design slotting, the locked commitment picked`, why.opens?.node === DESIGN && !!why.opens?.picked && why.scene === 'route', JSON.stringify(why))
      // 4. Zoë's sentence, in Sprint planning.
      await press(p, size, p.locator('[data-act="opens-back"]'))
      const quote = p.locator('#opens [data-act="opens-evidence"]')
      await quote.scrollIntoViewIfNeeded(); await press(p, size, quote); await p.waitForTimeout(900)
      // 5. Maya's commitment on the next line.
      const six = p.locator('#reader li.referenced', { hasText: 'This sprint I take automate pick lists.' })
      await six.scrollIntoViewIfNeeded(); await press(p, size, six.locator('.line-text')); await p.waitForTimeout(400)
      const reading = await state(p)
      check(`nine-continuity ${size} demo 4-5: the reader is at Maya's line over the forecast`, reading.line === 6 && reading.opens?.node === DESIGN, JSON.stringify(reading))
      await shot(p, size, 'demo-six')
      // 6. How that work entered the plan.
      await press(p, size, p.locator('#reader li.picked [data-act="open-on-map"]').first()); await rest(p, 1500)
      const maya = await state(p)
      check(`nine-continuity ${size} demo 6: Automate pick lists on the map, the forecast and the reader put away`, maya.sel === PICK && maya.opens === null && maya.line === null && maya.scene === 'map', JSON.stringify(maya))
      check(`nine-continuity ${size} demo 6: Back is named "Design slotting preview"`, /Design slotting preview/.test(maya.back), maya.back)
      await shot(p, size, 'demo-maya')
      // 7. One Back: the original forecast, as it was left, with the reader at line 6 over it.
      await press(p, size, p.locator('#btn-back')); await rest(p, 1200)
      const back = await state(p)
      check(`nine-continuity ${size} demo 7: one Back returns to the Design slotting forecast, the reader at line 6`, back.opens?.node === DESIGN && back.scene === 'route' && back.line === 6 && back.here === start.here, JSON.stringify({ start, back }))
      await shot(p, size, 'demo-back')
      if (back.line) { await press(p, size, p.locator('#reader [data-act="close-reader"]').first()); await p.waitForTimeout(500) }
      const forecast = await state(p)
      check(`nine-continuity ${size} demo 7: closing the reader shows the forecast whole`, forecast.opens?.node === DESIGN && forecast.line === null && await p.locator('[data-act="opens-verdict"]').isVisible(), JSON.stringify(forecast))
      await shot(p, size, 'demo-forecast')
      await forward(p, size); await rest(p, 1200)
      const fwd = await state(p)
      check(`nine-continuity ${size} demo: one Forward returns to Automate pick lists`, fwd.sel === PICK && fwd.opens === null && fwd.here === maya.here && near(fwd.rect, maya.rect), JSON.stringify({ maya, fwd }))
      await press(p, size, p.locator('#btn-back')); await rest(p, 1200)
      // Escape puts the reader away first, then the forecast.
      if ((await state(p)).line) { await p.keyboard.press('Escape'); await p.waitForTimeout(400) }
      await p.keyboard.press('Escape'); await rest(p)
      const out = await state(p)
      check(`nine-continuity ${size} demo: Exit from the restored forecast returns to the portfolio it was opened over`, out.opens === null && out.scene === 'map' && out.here === start.here && out.pane === start.pane, JSON.stringify({ start, out }))
      await p.context().close()
    }

    // ---- across (flaw 4, rank 6): one route replacing another keeps the surface; Exit returns to where the first began.
    {
      const p = await t.open(size, `?at=${PILOT}`)
      await t.details(p)
      const was = await state(p)
      await p.locator('#details [data-act="follow"]').evaluate(el => el.scrollIntoView({ block: 'nearest' }))
      await press(p, size, p.locator('#details [data-act="follow"]')); await rest(p, 900)
      await press(p, size, p.locator('[data-act="follow-across"]')); await rest(p, 1000)
      const across = await state(p)
      const front = await p.evaluate(() => {
        const b = document.querySelector('[data-act="opens-exit"]')?.getBoundingClientRect(), v = document.querySelector('#opens-title')?.getBoundingClientRect()
        const top = r => { if (!r || !r.width) return false; const el = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 10)); return !!el?.closest('#opens') }
        return { exit: top(b), heading: top(v) }
      })
      check(`nine-continuity ${size} across: the composition across teams is in front, its Exit and heading on top`, across.opens?.node === PILOT && across.scene === 'route' && across.pane === 'map' && front.exit && front.heading, JSON.stringify({ across, front }))
      await shot(p, size, 'across')
      await press(p, size, p.locator('[data-act="opens-exit"]')); await rest(p)
      const out = await state(p)
      check(`nine-continuity ${size} across: Exit returns to the pane and place Follow blockers was opened from`, out.scene === 'map' && out.pane === was.pane && out.here === was.here && out.sel === PILOT, JSON.stringify({ was, out }))
      await p.context().close()
    }

    // ---- route (barrier 1): opening What opens up? is an investigation of its own. Back from inside it returns to where it
    // was opened, named for it; Forward opens it again; its Exit is that same Back.
    {
      const p = await t.open(size, `?at=${PILOT}`)
      await t.details(p)
      const was = await state(p)
      const open = p.locator('#details [data-act="opens"]').first()
      await open.evaluate(el => el.scrollIntoView({ block: 'nearest' }))
      await press(p, size, open); await rest(p, 900)
      const up = await state(p)
      check(`nine-continuity ${size} route: What opens up? is up, Back named for Pilot token exchange`, up.opens?.node === PILOT && up.scene === 'route' && up.back === 'Back to Pilot token exchange', JSON.stringify(up))
      // A phone's route is a cover over the bottom bar: its own Exit is the Back there.
      await press(p, size, p.locator(phone ? '[data-act="opens-exit"]' : '#btn-back')); await rest(p)
      const back = await state(p)
      check(`nine-continuity ${size} route: one Back returns to Pilot token exchange as it was opened from, the route gone`, back.opens === null && back.scene === 'map' && back.sel === PILOT && back.here === was.here && back.pane === was.pane, JSON.stringify({ was, back }))
      await forward(p, size); await rest(p)
      const again = await state(p)
      check(`nine-continuity ${size} route: one Forward opens What opens up? again`, again.opens?.node === PILOT && again.scene === 'route', JSON.stringify(again))
      await press(p, size, p.locator('[data-act="opens-exit"]')); await rest(p)
      const out = await state(p)
      check(`nine-continuity ${size} route: its Exit returns there too, Back as it was before the route opened`, out.opens === null && out.sel === PILOT && out.here === was.here && out.back === was.back, JSON.stringify({ was, out }))
      await p.context().close()
    }

    // ---- native: the browser's own Back and Forward use the same investigation entries.
    {
      const p = await t.open(size)
      await search(p, size, 'Instrument login flow')
      if (phone && await p.locator('[data-act="plan-on-map"]:visible').count()) { await p.locator('[data-act="plan-on-map"]:visible').first().tap(); await rest(p) }
      await t.map(p)
      await t.details(p)
      await p.locator('#details button.quote').first().evaluate(el => el.scrollIntoView({ block: 'nearest' }))
      await press(p, size, p.locator('#details button.quote').first()); await p.waitForTimeout(900)
      await press(p, size, p.locator('#line-7 [data-act="refs"]')); await p.waitForTimeout(400)
      const target = await p.locator('#line-7 [data-act="open-on-map"]').first().getAttribute('data-node')
      await press(p, size, p.locator('#line-7 [data-act="open-on-map"]').first()); await rest(p, 1400)
      const dest = await state(p)
      await p.goBack(); await rest(p, 1200)
      const back = await state(p)
      check(`nine-continuity ${size} native: the browser's Back returns to Instrument login flow with the reader at line 7`, back.sel === LOGIN && back.line === 7, JSON.stringify(back))
      await p.goForward(); await rest(p, 1200)
      const fwd = await state(p)
      check(`nine-continuity ${size} native: the browser's Forward returns to the commitment, the reader put away`, fwd.sel === target && fwd.line === null && near(fwd.rect, dest.rect), JSON.stringify({ dest, fwd }))
      await p.goBack(); await rest(p, 1200)
      const again = await state(p)
      check(`nine-continuity ${size} native: the browser's Back again finds the reader at line 7`, again.sel === LOGIN && again.line === 7, JSON.stringify(again))
      await p.context().close()
    }

    // ---- population: the brief's blocked commitments are an investigation origin. A row followed from them is a step:
    // one Back reopens the list where it was, named for it; one Forward returns to the card.
    {
      const p = await t.open(size)
      const desk = size === 'd1440'
      if (!desk) await t.details(p)
      await press(p, size, p.locator(desk ? '.bb-row.k-risk' : '#details .brief-row.k-risk')); await p.waitForTimeout(400)
      const row = p.locator('.risk-item').first(), node = await row.getAttribute('data-node')
      const listed = async () => (await p.locator('.risk-list:visible').count()) === 1
      await row.evaluate(el => el.scrollIntoView({ block: 'nearest' }))
      await press(p, size, row); await rest(p, 1000)
      const dest = await state(p)
      check(`nine-continuity ${size} population: a listed commitment is a step, Back named for the list`, dest.sel === node && dest.back === 'Back to Blocked commitments', JSON.stringify(dest))
      await press(p, size, p.locator('#btn-back')); await rest(p, 1000)
      const back = await state(p)
      check(`nine-continuity ${size} population: one Back reopens the blocked commitments at the portfolio`, back.here === '' && back.sel === null && await listed(), JSON.stringify(back))
      await shot(p, size, 'population-back')
      await forward(p, size); await rest(p, 1000)
      const fwd = await state(p)
      check(`nine-continuity ${size} population: one Forward returns to the commitment`, fwd.sel === node && near(fwd.rect, dest.rect), JSON.stringify({ dest, fwd }))
      await p.context().close()
    }
  }
}
