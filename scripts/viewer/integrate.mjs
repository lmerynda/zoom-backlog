// The seams between the Astra 6.3 slices, checked on the merged whole: one Escape order across search, the reader,
// Follow blockers, a lit footprint, the panes and the selection; the phone's bottom bar against the replay
// deck and the pass chip; the type on every panel a slice added. At 1440, 390 touch and 200%.
const ITEM = 'i:harbor:sync-queue'

export default async function (t) {
  const { check } = t
  const layers = p => p.evaluate(() => ({
    search: !!document.querySelector('#search:not([hidden])') && document.getElementById('search').getClientRects().length > 0,
    reader: !document.getElementById('reader').hidden, page: !document.getElementById('item-page').hidden,
    follow: window.__zb.follow()?.node ?? null, sel: window.__zb.selected(), pane: document.documentElement.dataset.pane ?? 'map',
  }))
  const esc = async p => { await p.keyboard.press('Escape'); await p.waitForTimeout(450) }

  // ---- 1440: each Escape puts away the one layer on top, in one order: search, reader, route, selection
  {
    const p = await t.open('d1440', `?at=${ITEM}`)
    await p.locator('#canvas').focus()
    await p.keyboard.press('w'); await p.waitForTimeout(400)
    await p.locator('#item-page button.quote').first().click()
    await p.locator('#reader:not([hidden]) li.cited').first().waitFor()
    const s0 = await layers(p)
    await esc(p); const s1 = await layers(p)
    await esc(p); const s2 = await layers(p)
    await esc(p); const s3 = await layers(p)
    check('seams d1440: with the item\'s page (W) and the reader open from it, Escape closes the reader, then the page, the item still selected, then the selection', s0.reader && s0.page && !s1.reader && s1.page && !s2.page && s2.sel === ITEM && s3.sel === null, JSON.stringify([s0, s1, s2, s3]))
    await p.goto(t.BASE + '/?at=' + ITEM); await p.waitForFunction(() => window.__zb?.ready()); await t.settle(p)
    await p.locator('#canvas').focus()
    await p.keyboard.press('b'); await p.waitForTimeout(700)
    await p.keyboard.press('/'); await p.waitForTimeout(300)
    const f0 = await layers(p)
    await esc(p); const f1 = await layers(p)
    await esc(p); const f2 = await layers(p)
    await esc(p); const f3 = await layers(p)
    check('seams d1440: over a followed route, Escape closes the search, then the route, then the selection', f0.search && f0.follow === ITEM && !f1.search && f1.follow === ITEM && !f2.follow && f2.sel === ITEM && f3.sel === null, JSON.stringify([f0, f1, f2, f3]))
    // The type on every panel the slices added: Plex for the interface, the serif for what people said
    const fonts = await p.evaluate(() => [...document.querySelectorAll('#search, #details, #log, .follow-panel, #compare, #firstrun, #replay, #replay-bar, #pass-chip, #story')].map(e => [e.id || e.className, getComputedStyle(e).fontFamily]))
    check('seams d1440: every panel is set in IBM Plex Sans', fonts.length >= 3 && fonts.every(([, f]) => f.startsWith('"IBM Plex Sans"')), JSON.stringify(fonts))
    await p.keyboard.press('/'); await p.waitForTimeout(200)
    await p.locator('#search input').fill('persist'); await p.waitForTimeout(500)
    const sf = await p.evaluate(() => ({ input: getComputedStyle(document.querySelector('#search input')).fontFamily, quote: [...document.querySelectorAll('#search .preview .pv-quote, #search .preview .pv-lines li')].map(e => getComputedStyle(e).fontFamily)[0] ?? null }))
    check('seams d1440: search is set in Plex, its preview of what was said in Source Serif 4', sf.input.startsWith('"IBM Plex Sans"') && (sf.quote == null || sf.quote.startsWith('"Source Serif 4"')), JSON.stringify(sf))
    await esc(p)
    await p.context().close()
  }

  // ---- 200%: in a pane over the map, a followed route goes before the pane, then the pane returns to the map
  {
    const p = await t.open('z200', `?at=${ITEM}`)
    await p.locator('#canvas').focus()
    await p.keyboard.press('b'); await p.waitForTimeout(700)
    await p.locator('#modebar [data-pane="details"]').click(); await p.waitForTimeout(300)
    await p.locator('#details .title').focus()
    const z0 = await layers(p)
    await esc(p); const z1 = await layers(p)
    await esc(p); const z2 = await layers(p)
    check('seams z200: Escape in the Details pane puts the route away first, then goes back to the map', z0.follow === ITEM && z0.pane === 'details' && !z1.follow && z1.pane === 'details' && z2.pane === 'map', JSON.stringify([z0, z1, z2]))
    await p.context().close()
  }

  // ---- 390 touch: the replay deck and the pass chip stand clear of the bottom bar and the top bar
  {
    const p = await t.open('p390', '?in=p:harbor')
    const run = 'seams-p390', g = (reason, ops) => t.post('harbor', { actor: 'groomer', runId: run, reason, ops })
    const sh = (await t.api('/api/products/harbor')).items.find(i => i.id === 'shortcuts')
    // Two changes: the chip speaks for a pass from its second (a first is its own notice, ui/stage.ts).
    await g('Shortcuts move', [{ op: 'item.update', id: 'shortcuts', before: { horizon: sh.horizon }, after: { horizon: sh.horizon === 'later' ? 'month' : 'later' } }])
    await g('Shortcuts renamed', [{ op: 'item.update', id: 'shortcuts', before: { title: sh.title }, after: { title: `${sh.title} (seams)` } }])
    await p.waitForSelector('#pass-chip:not([hidden])', { timeout: 8000 }).catch(() => {})
    const box = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right } }, sel)
    const chip = await box('#pass-chip'), bar = await box('#bar'), modebar = await box('#modebar'), stage = await box('#stage')
    check('seams p390: the pass chip sits on the map, under the top bar and over the bottom bar', !!chip && chip.top >= bar.bottom - 0.5 && chip.bottom <= modebar.top + 0.5 && chip.left >= 0 && chip.right <= 390.5, JSON.stringify({ chip, bar: bar.bottom, modebar: modebar.top }))
    await p.waitForFunction(() => document.querySelector('#pass-chip.ready'), null, { timeout: 15000 }).catch(() => {})
    await p.locator('#pass-chip [data-act="review-pass"]').tap()
    await p.waitForSelector('#replay:not([hidden])', { timeout: 8000 }).catch(() => {})
    await p.waitForTimeout(600)
    const deck = await box('#replay'), mb = await box('#modebar'), map = await box('#stage')
    const hit = await p.evaluate(() => { const r = document.querySelector('#replay [data-act="step"]')?.getBoundingClientRect(); if (!r) return null; const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!at?.closest('#replay') })
    // History is a scene of its own (ui/stage.ts): the bottom bar is gone and the deck stands at the map's foot.
    check('seams p390: in history the bottom bar gives way and the replay deck stands whole at the foot of the map, its Step under the thumb', !!deck && mb === null && deck.bottom <= map.bottom + 0.5 && deck.top >= map.top - 0.5 && hit === true, JSON.stringify({ deck, modebar: mb, map, hit }))
    await t.shot(p, 'seams-p390-replay')
    await p.locator('#replay-bar [data-act="exit"]').tap().catch(() => {})
    await p.context().close()
  }
}
