// What an investigation remembers (Astra 6.3 review 4: section 5 acceptance tests 1 and 7; flaws 1, 7 and 9), on the
// seeded Atlas program at 1440, 390 touch and 200%, as the review wrote them:
//   1. "investigate Design slotting, select Maya's line, open its commitment, inspect its recorded action and return.
//      Application and native Back restore the forecast with line 6 selected. Forward restores the previous reading
//      surface. Repeat with the final row of the blocked population and a selected route card."
//   7. "At 390 pixels and 200%, the recommendation, its originating quotation, outstanding prerequisites and return action
//      are discoverable without knowing the pane structure. A visitor can complete all nine demonstration steps."
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const PILOT = 'i:atlas-identity:it-iden-2-1', DESIGN = 'i:atlas-warehouse-ops:it-ware-1-1', PICK = 'i:atlas-warehouse-ops:it-ware-1-2'
/** Maya's line in the address: #cite=atlas-warehouse-ops/s2/6-6. */
const LINE6 = /^#cite=atlas-warehouse-ops\/s2\/6-6$/

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })
  const { check } = t
  const press = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  const rest = async (p, ms = 700) => { await p.waitForTimeout(ms); await t.settle(p); await p.waitForTimeout(250); await t.settle(p) }
  /** A first visit, as Astra's fresh contexts were: a phone opens on Plan, nothing preset. */
  const visit = async (size, hash = '') => {
    const ctx = await t.browser.newContext(t.SIZES[size])
    const p = await ctx.newPage()
    p.on('pageerror', e => t.errors.push(`${size}: ${e.message}`))
    await p.goto(`${t.BASE}/${hash}`)
    await p.waitForFunction(() => window.__zb?.ready())
    await t.settle(p)
    return p
  }
  /** What is being read, as the page shows it: the route, the reader's line, the address, the sheet and Details' scroll. */
  const state = p => p.evaluate(() => {
    const zb = window.__zb, reader = document.getElementById('reader'), picked = reader.hidden ? null : reader.querySelector('li.picked')
    const dock = document.getElementById('dock'), panel = document.getElementById('panel-details')
    const hist = document.querySelector('#details .timeline .moment.step'), pr = panel.getBoundingClientRect(), hr = hist?.getBoundingClientRect()
    const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
    return {
      sel: zb.selected(), here: zb.here().at(-1) ?? '', scene: document.documentElement.dataset.scene ?? 'map',
      pane: document.documentElement.dataset.pane ?? 'map', opens: zb.opens(), follow: zb.follow(),
      line: picked ? Number(picked.id.replace('line-', '')) : null, readerShown: shown(reader) && !reader.hidden,
      hash: decodeURIComponent(location.hash), sheet: dock.classList.contains('open') ? dock.dataset.snap : 'peek',
      // The recorded action is in sight in Details: its history list overlaps the panel's visible height.
      history: !!hr && shown(panel) && hr.height > 0 && hr.top < pr.bottom - 20 && hr.bottom > pr.top + 20,
      back: document.getElementById('btn-back').getAttribute('aria-label') ?? document.getElementById('btn-back').textContent.trim(),
    }
  })
  const forward = async (p, size) => {
    if (size === 'p390' && await p.locator('#reader [data-act="reader-forward"]').isVisible()) { await p.locator('#reader [data-act="reader-forward"]').tap(); return }
    if (await p.locator('#btn-more').isVisible()) await press(p, size, p.locator('#btn-more'))
    await press(p, size, p.locator('#btn-forward'))
  }
  const shot = (p, size, name) => t.shot(p, `r5-continuity-${size}-${name}`)
  /** Details in sight, as a visitor brings it: the phone sheet's grip, 200%'s Details tab, the desktop inspector. */
  const details = async (p, size) => {
    if (size === 'p390') { if (!(await state(p)).sheet || (await state(p)).sheet === 'peek') await p.locator('#sheet-grip').tap() }
    else if (size === 'z200') await p.locator('#modebar [data-pane="details"]').click()
    else if (!(await p.locator('#dock').isVisible())) await p.keyboard.press('i')
    await p.waitForTimeout(500)
  }

  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390', small = size !== 'd1440'

    // ---- test 1 and test 7: review 3's demonstration, by a first visitor who does not know the panes; Maya's line, her
    // commitment's recorded action, and the return.
    {
      const p = await visit(size)
      // Step 1: the recommendation is on the opening screen, with its way in (a phone's Plan, the map's band elsewhere).
      const go = p.locator('[data-act="follow-dependency"]:visible').first()
      const rec = await p.evaluate(() => { const g = [...document.querySelectorAll('[data-act="follow-dependency"]')].find(b => b.getClientRects().length); const r = g?.getBoundingClientRect(); return r ? { node: g.dataset.node, inView: r.top >= 0 && r.bottom <= innerHeight, top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === g } : null })
      check(`r5-continuity ${size} 7 step 1: the opening screen states the recommendation, Design slotting, its Follow in view and on top`, rec?.node === DESIGN && rec.inView && rec.top, JSON.stringify(rec))
      await shot(p, size, 'opening')
      await press(p, size, go); await rest(p)
      // Step 2: the three that could start, by name. Test 7: under the heading, the item and its originating sentence.
      const first = await p.evaluate(() => {
        const sc = document.querySelector('#opens .opens-scroll').getBoundingClientRect(), foot = document.querySelector('#opens .opens-foot')
        const q = document.querySelector('#opens [data-act="opens-evidence"]').getBoundingClientRect(), h2 = document.getElementById('opens-title').getBoundingClientRect()
        const ready = [...document.querySelectorAll('#opens .opens-card[data-fate="ready"] .opens-card-title')].map(e => e.textContent)
        return { quote: q.top >= sc.top && q.bottom <= Math.min(sc.bottom, foot.getBoundingClientRect().top) + 1, below: q.top > h2.bottom, ready, verdictInFoot: !!foot.querySelector('.opens-verdict'), foot: Math.round(foot.getBoundingClientRect().height), exit: !!foot.querySelector('[data-act="opens-exit"]') }
      })
      check(`r5-continuity ${size} 7 step 2: the three that could start are named`, ['Automate pick lists', 'Automate push permissions', 'Pilot webhooks'].every(n => first.ready.includes(n)), first.ready.join(', '))
      check(`r5-continuity ${size} 7 step 4: the originating sentence is under the forecast heading, in the first screen`, first.quote && first.below, JSON.stringify(first))
      if (small) check(`r5-continuity ${size} 7: the foot is the actions (Exit among them), the release explained on the page, not over it`, !first.verdictInFoot && first.exit && first.foot <= 80, JSON.stringify(first))
      await shot(p, size, 'forecast')
      // Step 3: Harden cycle counts for APAC still waits on Automate pick lists; its reason travels with it.
      const locked = p.locator('.opens-card[data-fate="waiting"].commitment').first()
      await locked.scrollIntoViewIfNeeded(); await press(p, size, locked); await p.waitForTimeout(500)
      const why = await p.evaluate(() => {
        const card = document.querySelector('#opens .opens-card.picked'), why = document.querySelector('#opens [data-act="opens-why"]'), sc = document.querySelector('#opens .opens-scroll').getBoundingClientRect()
        const c = card.getBoundingClientRect(), w = why.getBoundingClientRect(), row = card.closest('.opens-row').getBoundingClientRect()
        return { words: why.textContent, inPage: !!why.closest('.opens-content'), gap: Math.round(w.top - Math.max(c.bottom, getComputedStyle(card.closest('.opens-row')).flexDirection === 'column' ? c.bottom : row.bottom)), seen: w.top >= sc.top - 1 && w.bottom <= sc.bottom + 1 && c.top >= sc.top - 1, exit: !!document.querySelector('#opens .opens-foot [data-act="opens-exit"]') }
      })
      check(`r5-continuity ${size} 7 step 3: the picked commitment says it still waits on Automate pick lists`, /Harden cycle counts for APAC still waits on Automate pick lists/.test(why.words), why.words)
      if (small) check(`r5-continuity ${size} 7 step 3: its reason opens under it, both in sight, the way out still in the foot`, why.inPage && why.gap >= 0 && why.gap <= 30 && why.seen && why.exit, JSON.stringify(why))
      else check(`r5-continuity ${size} 7 step 3: its reason in the foot, beside Exit`, !why.inPage && why.exit, JSON.stringify(why))
      await shot(p, size, 'picked')
      await press(p, size, p.locator('[data-act="opens-back"]:visible').first()); await p.waitForTimeout(300)
      const quote = p.locator('#opens [data-act="opens-evidence"]')
      await quote.scrollIntoViewIfNeeded(); await press(p, size, quote); await p.waitForTimeout(900)
      const six = p.locator('#line-6')
      await six.scrollIntoViewIfNeeded(); await press(p, size, six.locator('.line-text')); await p.waitForTimeout(500)
      const reading = await state(p)
      check(`r5-continuity ${size} 1: line 6 selected over the Design slotting forecast, its citation in the address`, reading.line === 6 && reading.opens?.node === DESIGN && LINE6.test(reading.hash), JSON.stringify(reading))
      await press(p, size, p.locator('#line-6 [data-act="open-on-map"]').first()); await rest(p, 1500)
      // Inspect its recorded action: Details in sight, scrolled to the history that records it.
      await details(p, size)
      await p.locator('#details .timeline .moment.step').first().evaluate(el => el.scrollIntoView({ block: 'center' }))
      await p.waitForTimeout(400)
      const inspect = await state(p)
      check(`r5-continuity ${size} 1: Automate pick lists, its recorded action in sight in Details`, inspect.sel === PICK && inspect.history && inspect.back === 'Back to Design slotting preview', JSON.stringify(inspect))
      await shot(p, size, 'inspect')
      const returned = async (how, s) => check(`r5-continuity ${size} 1: ${how} Back restores the forecast with line 6 selected, the reader open and its citation in the address`,
        s.opens?.node === DESIGN && s.scene === 'route' && s.line === 6 && s.readerShown && LINE6.test(s.hash), JSON.stringify(s))
      const surface = async (how, s) => check(`r5-continuity ${size} 1: ${how} Forward restores the reading surface: Automate pick lists, Details at its recorded action${phone ? `, the sheet ${inspect.sheet}` : ''}`,
        s.sel === PICK && s.opens === null && s.line === null && s.history && s.sheet === inspect.sheet && s.pane === inspect.pane, JSON.stringify({ inspect, s }))
      await press(p, size, p.locator('#btn-back')); await rest(p, 1300)
      const back = await state(p)
      await returned('application', back)
      await shot(p, size, 'back')
      await forward(p, size); await rest(p, 1300)
      await surface('application', await state(p))
      await shot(p, size, 'forward')
      await p.goBack(); await rest(p, 1300)
      await returned('native', await state(p))
      await p.goForward(); await rest(p, 1300)
      await surface('native', await state(p))
      // Step 8: back at the forecast, Mark done makes the three releases real; Undo turns them back into a forecast.
      await press(p, size, p.locator('#btn-back')); await rest(p, 1300)
      await press(p, size, p.locator('#reader [data-act="close-reader"]').first()); await p.waitForTimeout(400)
      await press(p, size, p.locator('[data-act="opens-done"]:visible').first()); await p.waitForTimeout(1600)
      const now = await p.locator('#opens .opens-card[data-fate="ready"] .opens-fate').allTextContents()
      check(`r5-continuity ${size} 7 step 8: Mark done makes the three ready now`, now.length === 3 && now.every(w => w === 'Ready now'), now.join(' | '))
      await shot(p, size, 'done')
      await press(p, size, p.locator('[data-act="opens-undo"]:visible').first()); await p.waitForTimeout(1600)
      const undone = await p.locator('#opens .opens-card[data-fate="ready"] .opens-fate').allTextContents()
      check(`r5-continuity ${size} 7 step 8: Undo turns them back into a forecast`, undone.length === 3 && undone.every(w => w === 'Would become ready'), undone.join(' | '))
      await p.context().close()
    }

    // ---- test 7: a forecast over open prerequisites names them under its heading, in the first screen.
    if (small) {
      const p = await visit(size, `?at=${PILOT}`)
      if (phone) await p.locator('#modebar [data-pane="map"]').tap()
      await details(p, size)
      const open = p.locator('#details [data-act="opens"]').first()
      await open.evaluate(el => el.scrollIntoView({ block: 'nearest' })); await press(p, size, open); await rest(p, 900)
      const pre = await p.evaluate(() => {
        const sc = document.querySelector('#opens .opens-scroll').getBoundingClientRect(), fate = document.querySelector('#opens .opens-focal .opens-fate'), r = fate.getBoundingClientRect()
        const up = [...document.querySelectorAll('#opens .opens-card[data-fate^="up"] .opens-card-title')].map(e => ({ t: e.textContent, top: Math.round(e.getBoundingClientRect().top) }))
        return { words: fate.textContent, seen: r.top >= sc.top && r.bottom <= sc.bottom, up }
      })
      check(`r5-continuity ${size} 7: Pilot token exchange's forecast names its open prerequisites under the heading, in the first screen`, /Waits on Document passkeys and Document ledger/.test(pre.words) && pre.seen, JSON.stringify(pre))
      await shot(p, size, 'prerequisites')
      await p.context().close()
    }

    // ---- test 1, the blocked population: Back restores the list at the row followed, not its top (a reading anchor).
    {
      const p = await visit(size)
      if (phone) await p.locator('#modebar [data-pane="map"]').tap()
      if (small) await details(p, size)
      await press(p, size, p.locator(small ? '#details .brief-row.k-risk' : '.bb-row.k-risk').first()); await p.waitForTimeout(500); await t.settle(p)
      const last = p.locator('.risk-item:visible').last(), node = await last.getAttribute('data-node')
      await last.scrollIntoViewIfNeeded(); await p.waitForTimeout(300)
      const rowAt = () => p.evaluate(n => {
        const b = document.querySelector(`.risk-item[data-node="${n}"]`), panel = document.getElementById('panel-details')
        if (!b || !b.getClientRects().length) return null
        const r = b.getBoundingClientRect(), pr = panel.getBoundingClientRect()
        return { top: Math.round(r.top), seen: r.top >= pr.top - 1 && r.bottom <= Math.min(pr.bottom, innerHeight) + 1 }
      }, node)
      const before = await rowAt()
      check(`r5-continuity ${size} 1 population: the final row is in sight`, !!before?.seen, JSON.stringify(before))
      await shot(p, size, 'population-bottom')
      await press(p, size, last); await rest(p, 1200)
      check(`r5-continuity ${size} 1 population: the final row opens its commitment`, (await state(p)).sel === node)
      const listedAt = async how => {
        const at = await rowAt()
        check(`r5-continuity ${size} 1 population: ${how} Back restores the list at the final row, not its top`, !!at?.seen && Math.abs(at.top - before.top) <= 24, JSON.stringify({ before, at }))
      }
      await press(p, size, p.locator('#btn-back')); await rest(p, 1200)
      await listedAt('application')
      await shot(p, size, 'population-back')
      await forward(p, size); await rest(p, 1200)
      check(`r5-continuity ${size} 1 population: Forward returns to the commitment`, (await state(p)).sel === node)
      await p.goBack(); await rest(p, 1200)
      await listedAt('native')
      await p.context().close()
    }

    // ---- test 1, a selected route card: Exit, then Forward, keeps the card picked; so do Back and Forward.
    {
      const p = await visit(size)
      await press(p, size, p.locator('[data-act="follow-dependency"]:visible').first()); await rest(p)
      const far = p.locator('.opens-card.far').first(), node = await far.getAttribute('data-node')
      await far.scrollIntoViewIfNeeded(); await press(p, size, far); await p.waitForTimeout(400)
      check(`r5-continuity ${size} 1 card: a card further on is picked in the forecast`, (await state(p)).opens?.picked === node, JSON.stringify(await state(p)))
      await p.goBack(); await rest(p, 1200); await p.goForward(); await rest(p, 1200)
      check(`r5-continuity ${size} 1 card: native Back and Forward keep the picked card`, (await state(p)).opens?.picked === node, JSON.stringify(await state(p)))
      await press(p, size, p.locator('[data-act="opens-exit"]:visible').first()); await rest(p)
      check(`r5-continuity ${size} 1 card: Exit leaves the forecast`, (await state(p)).opens === null)
      await forward(p, size); await rest(p, 1200)
      const again = await state(p)
      check(`r5-continuity ${size} 1 card: Exit then Forward reopens the forecast with the card still picked`, again.opens?.node === DESIGN && again.opens?.picked === node, JSON.stringify(again))
      await shot(p, size, 'card-forward')
      await p.context().close()
    }

    // ---- test 1, a selected stop of Follow blockers: Exit, then Forward, keeps the stop.
    {
      const p = await visit(size, `?at=${PILOT}`)
      if (phone) await p.locator('#modebar [data-pane="map"]').tap()
      await details(p, size)
      const open = p.locator('#details [data-act="follow"]').first()
      await open.evaluate(el => el.scrollIntoView({ block: 'nearest' })); await press(p, size, open); await rest(p, 1000)
      await press(p, size, p.locator('.follow-go[data-stop="1"]').first()); await rest(p, 900)
      const at = await state(p)
      check(`r5-continuity ${size} 1 stop: a stop of Follow blockers is chosen`, at.follow?.node === PILOT && at.sel !== PILOT, JSON.stringify(at))
      await press(p, size, p.locator('[data-act="follow-exit"]:visible').first()); await rest(p)
      await forward(p, size); await rest(p, 1200)
      const again = await state(p)
      check(`r5-continuity ${size} 1 stop: Exit then Forward reopens Follow blockers at the chosen stop`, again.follow?.node === PILOT && again.sel === at.sel, JSON.stringify({ at, again }))
      await p.context().close()
    }
  }
}
