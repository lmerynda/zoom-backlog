// The roadmap's composition (Astra 6.3 review 2: proposals A, B, C and H; flaw 6), at 1440, a 390 touch phone and 200%.
// Covers the portfolio's brief as the head of the desktop map, a double-click landing on the product overview, the
// desktop product stating its vision and both plans whole over its timeline, the optional inspector beside the map, an
// epic's Details as one body of work, a folded Done that names what was finished, and Plan as a phone's front door.
export default async function (t) {
  const text = page => page.evaluate(() => window.__zbText())
  const dockShown = page => page.evaluate(() => getComputedStyle(document.getElementById('dock')).display !== 'none')

  // ----- desktop -----
  {
    const page = await t.open('d1440')
    const band = await page.evaluate(() => { const b = document.getElementById('brief-band'); return b.hidden ? null : { bottom: b.getBoundingClientRect().bottom, head: b.querySelector('.bb-head')?.textContent ?? '' } })
    t.check('compose d1440: the portfolio opens under its brief, stated once at the head of the map', !!band && band.head.length > 10, JSON.stringify(band))
    t.check('compose d1440: the inspector is closed at the portfolio, the map has the width', !(await dockShown(page)))
    const stage = await page.locator('#stage').boundingBox()
    const tops = await Promise.all(['p:harbor', 'p:ledgerly', 'p:trailhead'].map(id => page.evaluate(i => window.__zb.cardRect(i), id)))
    t.check('compose d1440: no product lies under the brief', tops.every(r => r && stage.y + r[1] >= band.bottom - 1), JSON.stringify({ band: band?.bottom, tops: tops.map(r => r && Math.round(stage.y + r[1])) }))
    await t.shot(page, 'compose-d1440-portfolio')

    // A double-click on a product lands on its overview, as a phone's and 200%'s do (flaw 6).
    await t.dive(page, 'p:harbor')
    t.check('compose d1440: a double-click on a product lands on the product', (await t.here(page)).at(-1) === 'p:harbor', (await t.here(page)).join(' > '))
    t.check('compose d1440: the brief steps aside in a product', await page.evaluate(() => document.getElementById('brief-band').classList.contains('away')))
    const words = await text(page)
    const role = r => words.filter(w => w.id === 'p:harbor' && w.role === r).map(w => w.text.replace(/\s+/g, ' '))
    t.check('compose d1440: the product states its vision over its timeline', role('hvision').join() === 'A calm note app for people who write on the move: fast, offline, and never loses a thought.', role('hvision').join())
    t.check('compose d1440: both plans stated whole, week and month', role('hgoal0').join() === 'Nobody loses a note offline.' && role('hgoal1').join() === 'Sync you can trust, and search that finds things.', `${role('hgoal0')} | ${role('hgoal1')}`)
    t.check('compose d1440: the plans are not said again in their columns', !words.some(w => w.role === 'hgoal' && (w.id === 'h:harbor:week' || w.id === 'h:harbor:month')))
    const small = words.filter(w => w.id === 'p:harbor' && /^h(vision|plan|when|goal|foot)/.test(w.role) && w.px < 12)
    t.check("compose d1440: the product band's words read at 12 px or more", small.length === 0, small.slice(0, 4).map(w => `${w.text.slice(0, 20)} ${w.px.toFixed(1)}`).join(' | '))
    const done = words.filter(w => w.role === 'donenote' && w.id === 'd:harbor').map(w => w.text.replace(/\s+/g, ' '))
    t.check('compose d1440: a folded Done names what was finished', done.some(s => s.includes('Ship the Tuesday release')), done.join(' | '))
    t.check('compose d1440: the inspector stays closed at a product', !(await dockShown(page)))
    await t.shot(page, 'compose-d1440-product')

    // The inspector: I opens it beside the map, I closes it; a card deeper than a product opens it by itself.
    await page.keyboard.press('i'); await page.waitForTimeout(300)
    t.check('compose d1440: I opens the inspector', await dockShown(page))
    await page.keyboard.press('i'); await page.waitForTimeout(300)
    t.check('compose d1440: I closes it again', !(await dockShown(page)))
    const e = await t.centre(page, 'i:harbor:e-sync')
    await page.mouse.click(e.x, Math.min(e.y, e.r[1] + 30 + (await page.locator('#canvas').boundingBox()).y))
    await page.waitForTimeout(900); await t.settle(page)
    t.check('compose d1440: selecting an epic opens the inspector', await dockShown(page))
    const r = await page.evaluate(() => window.__zb.cardRect('i:harbor:e-sync'))
    const canvas = await page.locator('#canvas').boundingBox()
    t.check('compose d1440: the selected epic stays in sight beside the inspector', !!r && r[0] >= 0 && r[0] + r[2] <= canvas.width + 1, JSON.stringify(r?.map(Math.round)))
    await epicWork(page, 'd1440')
    await t.shot(page, 'compose-d1440-epic')
    await page.context().close()
  }

  // ----- an epic as one body of work, from Details, at each size -----
  async function epicWork(page, size) {
    const groups = await page.evaluate(() => [...document.querySelectorAll('#details .work-group')].map(g => ({ head: g.querySelector('.work-head').firstChild.textContent, here: g.classList.contains('here'), items: [...g.querySelectorAll('[data-node]')].map(b => b.dataset.node) })))
    const all = groups.flatMap(g => g.items)
    t.check(`compose ${size}: an epic's Details lists its work by where it is, this week's marked here`, groups.map(g => g.head).join() === 'This week, here,This month' && groups[0].here, JSON.stringify(groups))
    t.check(`compose ${size}: every item of the epic once, none missing`, all.length === 3 && new Set(all).size === 3 && ['i:harbor:sync-queue', 'i:harbor:sync-retry', 'i:harbor:sync-merge'].every(i => all.includes(i)), all.join())
  }

  // ----- a phone -----
  {
    // A first visit opens on Plan (proposal H); its crumbs row does not say the place's name a second time.
    const ctx = await t.browser.newContext(t.SIZES.p390)
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`p390: ${e.message}`))
    await page.goto(`${t.BASE}/`)
    await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    t.check('compose p390: a first visit opens on Plan', await page.evaluate(() => document.documentElement.dataset.pane === 'plan'))
    t.check('compose p390: Plan has no crumbs row over its title', await page.evaluate(() => getComputedStyle(document.getElementById('crumbs')).display === 'none'))
    t.check('compose p390: the desktop brief band is not on a phone', await page.evaluate(() => document.getElementById('brief-band').hidden))
    await t.shot(page, 'compose-p390-plan')
    await t.map(page)
    t.check('compose p390: the map keeps its crumbs', await page.evaluate(() => getComputedStyle(document.getElementById('crumbs')).display !== 'none'))
    await page.reload(); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    t.check('compose p390: a phone left on the map opens on the map next time', await page.evaluate(() => (document.documentElement.dataset.pane ?? 'map') === 'map'))
    await ctx.close()
  }
  {
    const page = await t.open('p390', '?in=p:harbor&at=i:harbor:e-sync')
    await t.details(page)
    await epicWork(page, 'p390')
    await page.context().close()
  }

  // ----- 200% -----
  {
    const page = await t.open('z200')
    // The recommendation is on the opening map with its invitation; the brief's other rows stay in Details (r5-continuity).
    t.check('compose z200: the brief band over a 200% map states the recommendation alone', await page.evaluate(() => { const b = document.getElementById('brief-band'); return !b.hidden && b.classList.contains('compact') && !b.querySelector('.bb-rows') && !!b.querySelector('.bb-head')?.textContent }))
    await t.dive(page, 'p:harbor')
    t.check('compose z200: a double-click on a product lands on the product', (await t.here(page)).at(-1) === 'p:harbor', (await t.here(page)).join(' > '))
    await t.shot(page, 'compose-z200-product')
    await page.context().close()
    const ep = await t.open('z200', '?in=p:harbor&at=i:harbor:e-sync')
    await t.details(ep)
    await epicWork(ep, 'z200')
    await ep.context().close()
  }
}
