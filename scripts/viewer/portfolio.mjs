// The portfolio's opening screen (Astra 6.3 review: proposal A, flaws 1, 2, 9 and 10), at 1440, a 390 touch phone and
// 200%. Covers the weekly brief and its "Follow the dependency", ended plans, products keeping their slots through a
// move and its Undo, and the header's main action. The page's clock is fixed from the fixture's week plan (it runs from
// this Monday): on its last day it is current, the day after it has ended.
const HEADLINE = 'Finish "Persist the unsent edit queue to disk" in Harbor Notes. Both near-term commitments waiting on it would become ready, in Harbor Notes.'

export default async function (t) {
  /** Where the brief is read: a desktop's head band over the map (ui/briefband.ts), else Details (ui/brief.ts). */
  const B = size => size === 'd1440' ? { head: '.bb-head', kicker: '.bb-day', row: '.bb-row', brief: '#brief-band' } : { head: '.brief-head', kicker: '.brief-kicker', row: '.brief-row', brief: '.brief' }
  const to = (await t.api('/api/products/harbor')).plans.week.to
  const next = new Date(`${to}T12:00:00`); next.setDate(next.getDate() + 1)
  const RUNNING = `${to}T18:00:00`, ENDED = next
  const day = new Date(`${to}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  /** A page at a size, its clock fixed at `day` (a fresh context: no visit kept). */
  async function open(size, day) {
    const ctx = await t.browser.newContext(t.SIZES[size])
    // A phone opens on the map, as a returning visitor's does (harness.mjs open): a first visit's Plan is compose.mjs's.
    await ctx.addInitScript(() => { if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map') })
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`portfolio ${size}: ${e.message}`))
    await page.clock.setFixedTime(new Date(day))
    await page.goto(`${t.BASE}/`)
    await page.waitForFunction(() => window.__zb?.ready())
    await t.settle(page)
    return page
  }
  const slots = async () => Object.fromEntries((await t.api('/api/products')).map(s => [s.product.id, s.product.slot]))
  const xy = (page, id) => page.evaluate(i => window.__zb.cardRect(i).slice(0, 2).map(Math.round), id)

  for (const size of Object.keys(t.SIZES)) {
    const page = await open(size, RUNNING)
    const phone = size === 'p390'
    if (phone) {
      const grip = (await page.locator('#grip-name').innerText()).trim()
      t.check(`portfolio ${size}: the sheet's grip says the brief's own first figure`, grip === 'Portfolio · 1 blocked this week', grip)
    }
    if (size !== 'd1440') await t.details(page)
    const head = page.locator(B(size).head)
    t.check(`portfolio ${size}: the brief leads with the best move today`, (await head.innerText()).trim() === HEADLINE, await head.innerText())
    const follow = page.locator('[data-act="follow-dependency"]:visible')
    const fb = await follow.boundingBox()
    t.check(`portfolio ${size}: "Follow the dependency" is in view${phone ? ' and a finger wide' : ''}`, !!fb && fb.y + fb.height <= t.SIZES[size].viewport.height && (!phone || fb.height >= 44), JSON.stringify(fb))
    // Nothing in the brief runs past the panel's visible edge, at 200% or on a phone (rows reach into its padding, as
    // Inside's do).
    const over = await page.evaluate(sel => {
      const brief = document.querySelector(sel), panel = brief.id === 'brief-band' ? null : brief.closest('.panel, #dock') ?? document.getElementById('details')
      const edge = panel ? panel.getBoundingClientRect().right - (panel.offsetWidth - panel.clientWidth) : innerWidth
      return Math.max(...[...brief.querySelectorAll('*')].map(e => e.getBoundingClientRect().right)) - edge
    }, B(size).brief)
    t.check(`portfolio ${size}: the brief fits inside its panel`, over <= 0.5, `${Math.round(over)}px past its edge`)
    // The products' list stays one step away.
    // A desktop's Details, opened beside the map, list the products; elsewhere they fold under the brief.
    if (size === 'd1440') await t.details(page)
    else await page.click('.brief-inside > summary')
    t.check(`portfolio ${size}: Products lists every product under the brief`, (await page.locator(size === 'd1440' ? '#details [data-node^="p:"]' : '.brief-inside [data-node^="p:"]').count()) === 3)
    const faces = (await page.evaluate(() => window.__zbText().map(x => x.text))).join(' | ')
    t.check(`portfolio ${size}: a plan still running is never called ended`, faces.includes('Harbor Notes') && !faces.includes('Ended'), faces.slice(0, 160))
    await follow.click()
    await t.settle(page)
    t.check(`portfolio ${size}: Follow the dependency goes to the item the chain waits on`, (await page.evaluate(() => window.__zb.selected())) === 'i:harbor:sync-queue', await page.evaluate(() => window.__zb.selected()))
    await page.context().close()
  }

  for (const size of Object.keys(t.SIZES)) {
    const page = await open(size, ENDED)
    if (size !== 'd1440') await t.details(page)
    const row = page.locator(`${B(size).row}[data-kind="ended"]`)
    t.check(`portfolio ${size}: ended week plans are one line of the brief`, (await row.count()) === 1 && (await row.innerText()).includes(`This week plans in three products ended ${day}`), (await row.count()) ? await row.innerText() : 'none')
    const text = (await page.evaluate(() => window.__zbText().map(x => x.text))).join(' | ')
    // Every plan ran out on one day: the brief says it once, and no face repeats it (review 2, rank 20).
    t.check(`portfolio ${size}: plans that ended on one day are said once, not again on each face`, !text.includes(`Ended ${day}`), text.slice(0, 200))
    await page.context().close()
  }

  // Columns come from the map's width, each product in its slot: one row of three at 1440, two columns on a phone.
  {
    const wide = await open('d1440', RUNNING)
    const [h, l, tr] = await Promise.all(['p:harbor', 'p:ledgerly', 'p:trailhead'].map(id => xy(wide, id)))
    t.check('portfolio d1440: the three products sit in one row in slot order', h[1] === l[1] && l[1] === tr[1] && h[0] < l[0] && l[0] < tr[0], JSON.stringify([h, l, tr]))
    t.check('portfolio d1440: Add material is the main action once there are products', (await wide.locator('#btn-material').getAttribute('class')).includes('primary') && !(await wide.locator('#btn-product').getAttribute('class')).includes('primary'))
    // Move product: Trailhead to the first place swaps it with Harbor Notes; Undo puts both back.
    const before = await slots()
    const c = await t.centre(wide, 'p:trailhead')
    await wide.mouse.click(c.x, c.y - c.h / 3)
    await wide.waitForTimeout(400)
    // A desktop's Details open beside the map (ui/inspector.ts) and narrow it: the places compared are the ones on that map.
    await t.details(wide); await t.settle(wide)
    const [hD, trD] = await Promise.all([xy(wide, 'p:harbor'), xy(wide, 'p:trailhead')])
    await wide.click('[data-act="move-product"]')
    const options = await wide.locator('#dlg-move option').allInnerTexts()
    t.check('portfolio d1440: Move product offers each place by the product in it, and one free place', options.join('|') === '1: Harbor Notes (swap)|2: Ledgerly (swap)|3: Trailhead (here now)|4: Free', options.join('|'))
    await wide.selectOption('#dlg-move select', '0')
    await wide.click('[data-act="save-move"]')
    await wide.waitForFunction(() => { const r = i => window.__zb.cardRect(i)[0]; return r('p:trailhead') < r('p:harbor') }, null, { timeout: 15000 }).catch(() => {})
    await t.settle(wide)
    const moved = await slots()
    const [h2, tr2] = await Promise.all([xy(wide, 'p:harbor'), xy(wide, 'p:trailhead')])
    t.check('portfolio d1440: a move swaps the two products, on the server and on the map', moved.trailhead === 0 && moved.harbor === 2 && moved.ledgerly === 1 && tr2[0] === hD[0] && h2[0] === trD[0], JSON.stringify({ moved, h2, tr2 }))
    t.check('portfolio d1440: the move offers its Undo', (await wide.locator('#undo-note').innerText()).includes('Moved "Trailhead" to place 1'))
    await wide.click('#undo-note [data-act="undo-note"]')
    await wide.waitForFunction(() => { const r = i => window.__zb.cardRect(i)[0]; return r('p:harbor') < r('p:trailhead') }, null, { timeout: 15000 }).catch(() => {})
    t.check('portfolio d1440: Undo puts every product back in its slot', JSON.stringify(await slots()) === JSON.stringify(before), JSON.stringify(await slots()))
    await wide.context().close()
    const phone = await open('p390', RUNNING)
    const [ph, pl, pt] = await Promise.all(['p:harbor', 'p:ledgerly', 'p:trailhead'].map(id => xy(phone, id)))
    t.check('portfolio p390: two columns, the third product under the first', ph[1] === pl[1] && ph[0] < pl[0] && pt[0] === ph[0] && pt[1] > ph[1], JSON.stringify([ph, pl, pt]))
    await phone.context().close()
  }
}
