// Dependencies (Astra 6.3 proposal D, ranks 7 and 8, the disappearing lock): Follow blockers from a card and from the
// brief, a link to another product's item named on its card and followed across products, and the lock that opens when
// its blocker is marked done. At 1440, 390 touch and 200%. The fixture's chain: Harbor's "Persist the unsent edit queue
// to disk" blocks "Retry sends with backoff" (This week) and "Merge edits from two devices" (This month).
const FIRST = 'Persist the unsent edit queue to disk'

export default async function (t) {
  const sel = page => page.evaluate(() => window.__zb.selected())
  const follow = page => page.evaluate(() => window.__zb.follow())
  const wait = (page, ms = 900) => page.waitForTimeout(ms).then(() => t.settle(page))
  // At 200% Details is a pane of its own (Astra 6.3 proposal I): its buttons are pressed from there.
  const press = async (page, phone, css) => { if (phone) await page.evaluate(s => document.querySelector(s).click(), css); else { if (css.startsWith('#details')) await t.details(page); await page.click(css) } }

  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390'
    const page = await t.open(size, '?in=p:harbor&at=i:harbor:sync-retry')
    const before = await t.here(page)
    const btn = page.locator('#details [data-act="follow"]')
    t.check(`deps ${size}: Details offers Follow blockers on a blocked item`, (await btn.count()) === 1)
    await press(page, phone, '#details [data-act="follow"]')
    await wait(page)
    const on = await follow(page)
    t.check(`deps ${size}: Follow blockers lays the route out from the item`, on?.node === 'i:harbor:sync-retry', JSON.stringify(on))
    const pane = await page.evaluate(() => document.documentElement.dataset.pane ?? 'map')
    t.check(`deps ${size}: the route shows on the map, a 200% Details pane giving way to it`, pane === 'map', pane)
    const panel = (await page.locator('.follow-panel').innerText()).replace(/\s+/g, ' ')
    t.check(`deps ${size}: the panel says what to unblock first, how each stop stands and what waits`,
      /first unblock this/i.test(panel) && panel.includes(FIRST) && panel.includes(`Waiting on ${FIRST}`) && panel.includes('2 downstream commitments affected') && /Exit route/.test(panel), panel.slice(0, 300))
    // The stops: one per item of the chain, numbered as the panel lists them, each a large target on its card.
    const stops = await page.evaluate(() => [...document.querySelectorAll('.follow-stop')].map(b => { const r = b.getBoundingClientRect(); return { node: b.dataset.node, n: b.dataset.stop, w: r.width, first: b.classList.contains('first') } }))
    t.check(`deps ${size}: three stops, the first item's filled`, stops.length === 3 && stops[0].node === 'i:harbor:sync-queue' && stops[0].first && stops.every(s => s.w >= 28), JSON.stringify(stops))
    // Every stop is on the map, clear of the panel: the camera fitted the chain beside it (on the card itself where its
    // items are readable at once, else on the card holding it).
    const clear = await page.evaluate(() => {
      const p = document.querySelector('.follow-panel').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect()
      return [...document.querySelectorAll('.follow-stop')].map(b => {
        const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
        return { node: b.dataset.node, inStage: x >= s.left && x <= s.right && y >= s.top && y <= s.bottom, underPanel: x >= p.left && x <= p.right && y >= p.top && y <= p.bottom }
      })
    })
    t.check(`deps ${size}: the camera fits the whole chain, every stop on the map clear of the panel`, clear.length === 3 && clear.every(c => c.inStage && !c.underPanel), JSON.stringify(clear))
    await t.shot(page, `deps-${size}-route`)
    // The first item's evidence is one click away: its quote opens the reader at its line.
    await press(page, phone, '[data-act="follow-evidence"]')
    await page.waitForTimeout(600)
    t.check(`deps ${size}: the first item's evidence opens in one click`, await page.locator('#reader').isVisible())
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    t.check(`deps ${size}: closing the reader keeps the route`, (await follow(page)) !== null)
    // A stop selects its card, the route staying.
    await press(page, phone, '.follow-stop[data-node="i:harbor:sync-merge"]')
    await page.waitForTimeout(300)
    t.check(`deps ${size}: a stop selects its item and keeps the route`, (await sel(page)) === 'i:harbor:sync-merge' && (await follow(page)) !== null, await sel(page))
    await page.keyboard.press('Escape')
    await wait(page)
    t.check(`deps ${size}: Escape exits the route and restores the view`, (await follow(page)) === null && (await t.here(page)).join() === before.join() && (await sel(page)) === 'i:harbor:sync-retry', JSON.stringify([await t.here(page), await sel(page)]))
    await page.context().close()
  }

  // The brief's headline follows the route on the map.
  {
    const page = await t.open('d1440')
    await page.click('[data-act="follow-dependency"]:visible')
    await wait(page)
    const on = await follow(page)
    t.check('deps d1440: the brief\'s Follow the dependency lays the route out from the first item', on?.node === 'i:harbor:sync-queue' && (await sel(page)) === 'i:harbor:sync-queue', JSON.stringify(on))
    await page.keyboard.press('Escape')
    await wait(page)
    t.check('deps d1440: Escape returns to the portfolio', (await t.here(page)).join() === '' && (await follow(page)) === null, (await t.here(page)).join())
    // B on a selected item opens the route, B again exits it.
    await page.goto(`${t.BASE}/?in=p:harbor&at=i:harbor:sync-merge`)
    await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    await page.locator('#canvas').focus()
    await page.keyboard.press('b'); await wait(page)
    t.check('deps d1440: B follows the selected item\'s blockers', (await follow(page))?.node === 'i:harbor:sync-merge')
    await page.keyboard.press('b'); await wait(page)
    t.check('deps d1440: B again exits the route', (await follow(page)) === null)
    await page.context().close()
  }

  // A link to another product's item: Ledgerly's templates wait on Harbor's queue.
  const linked = await t.post('ledgerly', { actor: 'groomer', runId: null, reason: 'Templates wait on the sync queue', ops: [{ op: 'item.update', id: 'tpl', before: { blockedBy: [] }, after: { blockedBy: ['harbor/sync-queue'] } }] })
  t.check('deps: the fake server takes a link to another product\'s item', linked.seq > 0, JSON.stringify(linked))
  const refused = await t.post('ledgerly', { actor: 'groomer', runId: null, reason: 'x', ops: [{ op: 'item.update', id: 'pdf-logo', before: { blockedBy: [] }, after: { blockedBy: ['harbor/no-such'] } }] }).then(() => '', e => e.message)
  t.check('deps: the fake server refuses a link to no item', /422 .*does not exist/.test(refused), refused)
  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390'
    const page = await t.open(size, '?in=h:ledgerly:week&at=i:ledgerly:tpl')
    const blocked = (await page.locator('#details .field', { hasText: 'Blocked by' }).innerText()).replace(/\s+/g, ' ')
    t.check(`deps ${size}: Details names the other product's item it waits on`, blocked.includes(`Harbor Notes: ${FIRST}`), blocked)
    const marks = await page.evaluate(() => [...document.querySelectorAll('.cross-mark')].map(m => ({ node: m.dataset.node, text: m.innerText.replace(/\s+/g, ' '), w: m.getBoundingClientRect().width })))
    const mark = marks.find(m => m.node === 'i:ledgerly:tpl')
    t.check(`deps ${size}: the card names its destination in another product`, !!mark && mark.text.startsWith('waits on') && mark.text.includes('Harbor Notes'), JSON.stringify(marks))
    t.check(`deps ${size}: never a web of arrows: no line is drawn to another product`, (await page.evaluate(() => window.__zbEdges().filter(e => e.t === 'i:harbor:sync-queue' || e.s === 'i:harbor:sync-queue').length)) === 0)
    await t.shot(page, `deps-${size}-mark`)
    await press(page, phone, '.cross-mark[data-node="i:ledgerly:tpl"]')
    await wait(page, 1200)
    t.check(`deps ${size}: the marker travels to the item it names`, (await sel(page)) === 'i:harbor:sync-queue', await sel(page))
    await page.context().close()
    // Followed from Ledgerly: the link leaving the product is a named destination; across teams What opens up? names
    // every item (ui/opens.ts), never numbered stops on product cards (Astra 6.3 review 2, rank 12).
    const p2 = await t.open(size, '?in=h:ledgerly:week&at=i:ledgerly:tpl')
    await press(p2, phone, '#details [data-act="follow"]')
    await wait(p2)
    const out = (await p2.locator('.follow-out').innerText()).replace(/\s+/g, ' ')
    t.check(`deps ${size}: within Ledgerly the route names where it leaves the product`, out.includes('Email templates for invoices waits on') && out.includes(`Harbor Notes: ${FIRST}`), out)
    await press(p2, phone, '[data-act="follow-across"]')
    await wait(p2, 1200)
    const across = await p2.evaluate(() => window.__zb.opens()), text = (await p2.locator('#opens').innerText()).replace(/\s+/g, ' ')
    t.check(`deps ${size}: across teams the chain is What opens up?, each item by its name, the route put away`, across?.node === 'i:ledgerly:tpl' && (await follow(p2)) === null
      && text.includes(FIRST) && text.includes('Harbor Notes') && (await p2.locator('.follow-stop').count()) === 0, JSON.stringify([across, text.slice(0, 200)]))
    await t.shot(p2, `deps-${size}-across`)
    await p2.context().close()
  }
  await t.api(`/api/products/ledgerly/changes/${linked.seq}/undo`, { method: 'POST' })

  // The disappearing lock: the groomer marks the queue done; Retry and Merge can start now.
  for (const reduced of [false, true]) {
    const ctx = await t.browser.newContext({ ...t.SIZES.d1440, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`unlock: ${e.message}`))
    await page.goto(`${t.BASE}/?in=h:harbor:week`)
    await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    const done = await t.post('harbor', { actor: 'groomer', runId: null, reason: 'The queue is persisted', ops: [{ op: 'item.update', id: 'sync-queue', before: { status: 'open' }, after: { status: 'done' } }] })
    await page.waitForSelector('.unlock-note', { timeout: 5000 }).catch(() => null)
    await page.waitForTimeout(reduced ? 200 : 900)
    const note = await page.evaluate(() => document.querySelector('.unlock-note-words')?.textContent ?? '')
    t.check(`deps unlock${reduced ? ' (reduced motion)' : ''}: a quiet line says what became actionable`, note === 'Retry sends with backoff and Merge edits from two devices are ready now.', note)
    const locks = await page.evaluate(() => document.querySelectorAll('.unlock-lock.opens').length)
    t.check(`deps unlock${reduced ? ' (reduced motion)' : ''}: ${reduced ? 'no lock is animated' : 'each waiting card\'s lock opens'}`, reduced ? locks === 0 : locks === 2, String(locks))
    if (!reduced) await t.shot(page, 'deps-d1440-unlock')
    const blockers = await page.evaluate(() => window.__zbText().filter(x => ['i:harbor:sync-retry', 'i:harbor:sync-merge'].includes(x.id) && x.text.startsWith('blocked by')).map(x => x.id + ' ' + x.text))
    t.check(`deps unlock${reduced ? ' (reduced motion)' : ''}: the cards no longer say they are blocked`, blockers.length === 0, blockers.join())
    await t.api(`/api/products/harbor/changes/${done.seq}/undo`, { method: 'POST' })
    await page.waitForTimeout(600)
    await ctx.close()
  }
}
