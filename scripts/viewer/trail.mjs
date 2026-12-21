// The decision trail (Astra 6.3, idea II, E, ranks 3 and 18): Details' "Why this exists", Why? on the map, the reader's
// Referenced by and its Open on map, the meeting footprint, and a citation's own address. At 1440, 390 touch and 200%.
export default async function (t) {
  const { check } = t
  const tap = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  const openDetails = p => t.details(p)

  for (const size of Object.keys(t.SIZES)) {
    // ---- Why this exists, in Details
    let p = await t.open(size, '?in=i:harbor:sync-queue')
    await openDetails(p, size)
    const d = await p.evaluate(() => {
      const why = document.querySelector('#details .why'), stops = [...document.querySelectorAll('#details .why ol.timeline > li.said')]
      return {
        label: why?.querySelector('.label')?.textContent, stops: stops.length,
        by: stops.map(s => s.querySelector('.said-by')?.textContent ?? null), words: stops.map(s => s.querySelector('.quote-text')?.textContent ?? ''),
        lines: stops.map(s => s.querySelector('button.quote')?.dataset.lines), serif: getComputedStyle(stops[0]?.querySelector('.quote-text') ?? document.body).fontFamily,
        hist: [...document.querySelectorAll('#details .why ol.timeline > li.step')].map(l => l.querySelector('.step-label')?.textContent),
        before: !!why && !!document.querySelector('#details [data-act="done"]') && !!(why.compareDocumentPosition(document.querySelector('#details [data-act="done"]')) & Node.DOCUMENT_POSITION_FOLLOWING),
      }
    })
    check(`trail ${size}: Details says "Why this exists" with one stop per quote, in line order, each naming its speaker apart from the words`, d.label === 'Why this exists' && d.stops === 2 && d.by.every(b => b === 'Dev') && d.words.every(w => !w.startsWith('Dev:')) && d.lines.join() === '5-5,6-6', JSON.stringify(d))
    check(`trail ${size}: quoted words are set in a serif, the groomer's reasoning labelled as its own`, /serif/i.test(d.serif) && d.hist.length >= 1 && d.hist.every(l => l === 'Groomer’s reasoning'), `${d.serif} ${JSON.stringify(d.hist)}`)
    check(`trail ${size}: the evidence comes before Mark done`, d.before)
    await t.shot(p, `trail-${size}-details`)

    // ---- Why (W): the item's page (Astra 6.3 review 4, proposal E): the trail above as one page over the map and the
    // inspector, the camera left as it was under it; W again puts it away.
    const view0 = await p.evaluate(() => window.__zb.view())
    await p.locator('#canvas').focus()
    await p.keyboard.press('w'); await p.waitForTimeout(700)
    const w = await p.evaluate(() => ({ page: !document.getElementById('item-page').hidden, quotes: document.querySelectorAll('#item-page button.quote').length, overlay: !!document.getElementById('why'), focus: document.activeElement?.id === 'item-page-title' }))
    const view1 = await p.evaluate(() => window.__zb.view())
    check(`trail ${size}: W opens the item's page with its quotes, focus on its name, the camera as it was under it, the item it explains selected`, w.page && w.quotes === 2 && !w.overlay && w.focus && view1.selected === 'i:harbor:sync-queue' && ['x', 'y', 'z', 'here'].every(k => view0[k] === view1[k]), JSON.stringify({ w, view0, view1 }))
    await t.shot(p, `trail-${size}-why`)
    await p.keyboard.press('w'); await p.waitForTimeout(300)
    check(`trail ${size}: W again puts the page away`, await p.evaluate(() => document.getElementById('item-page').hidden))

    // ---- the reader: the cited line where the quote was, what it is referenced by, the map lit, the address naming it
    await openDetails(p, size)
    const q = p.locator('#details .why button.quote').first()
    await q.scrollIntoViewIfNeeded()
    const qTop = await q.evaluate(e => e.getBoundingClientRect().top)
    await tap(p, size, q)
    await p.locator('#reader:not([hidden]) li.cited').first().waitFor()
    await p.waitForTimeout(500)
    const r = await p.evaluate(qTop => {
      const li = document.querySelector('#line-5'), lines = document.querySelector('#reader .lines').getBoundingClientRect(), picked = document.querySelector('#reader li.picked')
      // Where the quote was, or high enough that the line and the references it opens with show whole.
      const want = Math.max(lines.top + 8, Math.min(qTop, lines.bottom - Math.max(96, li.offsetHeight + 8)))
      return { top: Math.round(li.getBoundingClientRect().top), want: Math.round(want), whole: li.getBoundingClientRect().bottom <= lines.bottom + 0.5, atTop: document.querySelector('#reader .lines').scrollTop === 0, picked: picked?.dataset.line, refs: [...document.querySelectorAll('#reader .refs [data-act="open-on-map"]')].map(b => b.dataset.node), hash: location.hash, lit: window.__zb.litRings().map(x => x.id), items: document.querySelectorAll('#reader .lines li').length }
    }, qTop)
    check(`trail ${size}: the cited line opens where the quote was, or as near as the text scrolls, its references whole`, (Math.abs(r.top - r.want) <= 2 || (r.atTop && r.top < r.want)) && r.whole, JSON.stringify(r))
    check(`trail ${size}: the cited line shows what it is referenced by, with Open on map, and the address names the citation`, r.picked === '5' && r.refs.join() === 'i:harbor:sync-queue' && r.hash === '#cite=harbor/s1/5-5' && r.items === 24, JSON.stringify(r))
    await t.shot(p, `trail-${size}-reader`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    const shut = await p.evaluate(() => ({ hash: location.hash, lit: window.__zb.litRings().length, reader: document.getElementById('reader').hidden }))
    check(`trail ${size}: closing the reader takes the citation out of the address and the light off the map`, shut.reader && shut.hash === '' && shut.lit === 0, JSON.stringify(shut))
    await p.context().close()

    // ---- a citation's address opens its product, item and the reader at that line
    p = await t.open(size, '?in=i:harbor:sync-queue#cite=harbor/s1/6-6')
    await p.locator('#reader:not([hidden]) li.picked').waitFor({ timeout: 5000 }).catch(() => null)
    const c = await p.evaluate(() => ({ here: window.__zb.here().at(-1), picked: document.querySelector('#reader li.picked')?.dataset.line, title: document.getElementById('reader-title')?.textContent, hash: location.hash }))
    check(`trail ${size}: a citation's link restores the item and opens the reader at its line`, c.here === 'i:harbor:sync-queue' && c.picked === '6' && c.title === 'Planning call, 24 Nov' && c.hash === '#cite=harbor/s1/6-6', JSON.stringify(c))
    await p.context().close()

    // ---- the meeting footprint, and a line's references opened on the map
    p = await t.open(size, '?in=p:trailhead')
    await openDetails(p, size)
    const row = p.locator('#details .sources li.source-row').first()
    if (size !== 'p390') {
      await row.hover(); await p.waitForTimeout(300)
      const hov = await p.evaluate(() => ({ lit: window.__zb.litRings().map(r => r.id), pill: document.getElementById('lit-pill')?.hidden ?? true }))
      check(`trail ${size}: pointing at a source lights every card citing it, its goal too, and no pill`, hov.lit.includes('i:trailhead:save-route') && hov.lit.includes('h:trailhead:week') && hov.pill, JSON.stringify(hov))
      await p.mouse.move(5, 5); await p.waitForTimeout(200)
      check(`trail ${size}: moving away puts the footprint out`, (await p.evaluate(() => window.__zb.litRings().length)) === 0)
    }
    await tap(p, size, row.locator('[data-act="footprint"]'))
    await p.waitForTimeout(400)
    const pin = await p.evaluate(() => ({ lit: window.__zb.litRings().map(r => r.id), pill: document.getElementById('lit-pill')?.textContent, pressed: document.querySelector('#details [data-act="footprint"]')?.getAttribute('aria-pressed') }))
    check(`trail ${size}: its Footprint button keeps it lit, a pill naming what it lights`, pin.lit.includes('i:trailhead:save-route') && pin.pressed === 'true' && /4 items and 1 goal cite it/.test(pin.pill ?? ''), JSON.stringify(pin))
    await t.shot(p, `trail-${size}-footprint`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    check(`trail ${size}: Escape clears the footprint`, (await p.evaluate(() => [window.__zb.litRings().length, document.getElementById('lit-pill').hidden, document.querySelector('#details [data-act="footprint"]')?.getAttribute('aria-pressed')].join())) === '0,true,false')
    await openDetails(p, size)
    await tap(p, size, p.locator('#details .sources button.link[data-source="s1"]'))
    await p.locator('#reader:not([hidden]) .ref-mark').first().waitFor()
    await tap(p, size, p.locator('#line-3 .ref-mark'))
    await p.waitForTimeout(300)
    const refs = await p.evaluate(() => [...document.querySelectorAll('#line-3 .refs [data-act="open-on-map"]')].map(b => b.dataset.node))
    check(`trail ${size}: a line several cards cite is referenced by each, items and the week's goal`, refs.includes('i:trailhead:save-route') && refs.includes('i:trailhead:offline-maps') && refs.includes('h:trailhead:week') && refs.length === 3, JSON.stringify(refs))
    await tap(p, size, p.locator('#line-3 .refs [data-node="i:trailhead:offline-maps"]'))
    await t.settle(p)
    const om = await p.evaluate(() => ({ reader: document.getElementById('reader').hidden, sel: window.__zb.selected(), here: window.__zb.here().at(-1), lit: window.__zb.litRings().map(r => r.id), pill: document.getElementById('lit-pill')?.textContent }))
    check(`trail ${size}: Open on map goes to the card, everything the line influenced still lit`, om.reader && (om.sel === 'i:trailhead:offline-maps' || om.here === 'i:trailhead:offline-maps') && om.lit.length >= 1 && /line 3: 2 items and 1 goal/.test(om.pill ?? ''), JSON.stringify(om))
    await t.shot(p, `trail-${size}-onmap`)
    await p.context().close()
  }

  // ---- reduced motion: the trail is marked without motion
  const ctx = await t.browser.newContext({ ...t.SIZES.d1440, reducedMotion: 'reduce' })
  const p = await ctx.newPage()
  await p.goto(`${t.BASE}/?in=i:harbor:sync-queue`); await p.waitForFunction(() => window.__zb?.ready()); await t.settle(p)
  await p.locator('#canvas').focus()
  await p.keyboard.press('w'); await p.waitForTimeout(100)
  const anim = await p.evaluate(() => [...document.querySelectorAll('#item-page:not([hidden])')].map(e => getComputedStyle(e).animationName))
  check('trail reduced motion: Why opens the item\'s page without motion', anim.length === 1 && anim.every(a => a === 'none'), JSON.stringify(anim))
  await ctx.close()
}
