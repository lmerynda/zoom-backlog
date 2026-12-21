// Phones and 200% designed for themselves (Astra 6.3: proposals H and I, ranks 9, 12 and 17, flaws 6 and 7). On a 390
// touch phone: the bottom bar (Back and Add material under the thumb), Plan read in step with the map both ways, a swipe
// between columns, the sheet's three heights (full over an open item leaves it exactly as it was), and the reader's way
// back. At 200%: one pane at a time from the bottom bar, the map the whole width, Escape back to it. At 1440: unchanged.
export default async function (t) {
  const { check } = t
  const rect = (p, sel) => p.locator(sel).first().boundingBox()
  const pane = p => p.evaluate(() => document.documentElement.dataset.pane)
  const vis = (p, sel) => p.locator(sel).first().isVisible()

  // ---------- 390 touch phone ----------
  {
    const p = await t.open('p390', '')
    const bar = await p.evaluate(() => [...document.querySelectorAll('#modebar > button')].filter(b => b.offsetParent).map(b => ({ id: b.id || b.dataset.pane, h: b.getBoundingClientRect().height, bottom: b.getBoundingClientRect().bottom })))
    check('small p390: the bottom bar is Back, Map, Plan, Changes and Add material, at the screen\'s foot', bar.map(b => b.id).join() === 'btn-back,map,plan,log,btn-material' && bar.every(b => b.bottom > 790), JSON.stringify(bar))
    check('small p390: every bottom bar button is a finger tall (44 px or more)', bar.every(b => b.h >= 44), bar.map(b => Math.round(b.h)).join())
    check('small p390: More holds Forward and New product', (await p.locator('#more-menu button').evaluateAll(bs => bs.map(b => b.id))).join() === 'btn-forward,btn-product')
    const plus = await p.evaluate(() => { const b = document.getElementById('btn-material'); return { name: b.textContent.trim(), size: parseFloat(getComputedStyle(b).fontSize), mark: getComputedStyle(b, '::before').content } })
    check('small p390: Add material shows a + and keeps its name', plus.name === 'Add material' && plus.size === 0 && plus.mark === '"+"', JSON.stringify(plus))

    // Plan at the portfolio: the brief and the products, and the strip of products under it.
    await p.locator('#modebar [data-pane="plan"]').tap()
    await p.waitForTimeout(300)
    check('small p390: Plan shows the portfolio\'s page over the map', (await pane(p)) === 'plan' && (await vis(p, '#plan .plan-title')) && (await p.locator('#plan .plan-title').innerText()) === 'Portfolio' && (await vis(p, '#plan .brief-head')))
    check('small p390: Plan lists every product, each row a finger tall', (await p.locator('#plan .plan-row.product').count()) === 3 && (await rect(p, '#plan .plan-row.product')).height >= 52)
    await t.shot(p, 'small-p390-plan-portfolio')
    const view0 = await p.evaluate(() => window.__zb.view())

    // A product: its This week with goal and window, items under their epics, quotes counted, "View month →".
    await p.locator('#plan [data-node="p:harbor"].plan-row').tap()
    await t.settle(p)
    const prod = await p.evaluate(() => ({ title: document.querySelector('#plan .plan-title')?.textContent, kicker: document.querySelector('#plan .plan-kicker')?.textContent, goal: document.querySelector('#plan .plan-goal')?.textContent, epics: [...document.querySelectorAll('#plan .plan-epic-name')].map(e => e.textContent), quotes: document.querySelectorAll('#plan .plan-quotes').length, next: document.querySelector('#plan [data-act="plan-next"]')?.textContent, here: window.__zb.here() }))
    check('small p390: a product\'s Plan leads with This week, its goal, its items under their epics, quotes counted', prod.title === 'Harbor Notes' && /^This week/.test(prod.kicker) && !!prod.goal && prod.epics[0]?.startsWith('Sync you can trust') && prod.quotes >= 2 && prod.next === 'View month →', JSON.stringify(prod))
    check('small p390: going to a product in Plan moves the map there behind it', prod.here.includes('p:harbor'), prod.here.join())
    await t.shot(p, 'small-p390-plan-product')

    // A swipe across the page goes to the next column, and back.
    const swipe = async dx => {
      const b = await rect(p, '#plan .plan-page')
      const y = b.y + 200, x0 = b.x + b.width / 2 - dx / 2
      await p.evaluate(([x0, y, dx]) => {
        const el = document.querySelector('#plan .plan-page'), ev = (type, x) => el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true }))
        ev('pointerdown', x0); ev('pointermove', x0 + dx / 2); ev('pointerup', x0 + dx)
      }, [x0, y, dx])
      await t.settle(p)
    }
    await swipe(-160)
    const month = await p.evaluate(() => document.querySelector('#plan .plan-title')?.textContent)
    check('small p390: a swipe left in Plan goes to the next column (This month)', month === 'This month', month)
    await swipe(160); await swipe(160)
    check('small p390: swipes right come back to This week, then the product', (await p.evaluate(() => document.querySelector('#plan .plan-title')?.textContent)) === 'Harbor Notes')

    // An item: one tap opens it, selected on the map; its evidence whole in Plan.
    await p.locator('#plan .plan-row[data-node="i:harbor:sync-queue"]').first().tap()
    await t.settle(p)
    const item = await p.evaluate(() => ({ sel: window.__zb.selected(), title: document.querySelector('#plan .plan-title')?.textContent, quotes: document.querySelectorAll('#plan .plan-evidence button.quote').length }))
    check('small p390: one tap in Plan opens the item, selected on the map', item.sel === 'i:harbor:sync-queue' && item.title === 'Persist the unsent edit queue to disk' && item.quotes === 2, JSON.stringify(item))
    const segs = await p.evaluate(() => [...document.querySelectorAll('#plan .plan-seg')].map(s => ({ name: s.textContent, here: s.classList.contains('here'), h: s.getBoundingClientRect().height })))
    check('small p390: the overview strip names the product\'s columns, the item\'s lit, each a finger tall', segs.length >= 4 && segs.filter(s => s.here).length === 1 && segs.find(s => s.here).name.startsWith('Week') && segs.every(s => s.h >= 44), JSON.stringify(segs))
    await t.shot(p, 'small-p390-plan-item')

    // The reader from Plan: generous text and a way back at its foot.
    await p.locator('#plan .plan-evidence button.quote').first().tap()
    await p.waitForTimeout(600)
    const rd = await p.evaluate(() => { const b = document.querySelector('#reader [data-act="return-to-item"]'), r = b?.getBoundingClientRect(); return { open: !document.getElementById('reader').hidden, text: b?.textContent, bottom: r?.bottom, h: r?.height, size: parseFloat(getComputedStyle(document.querySelector('#reader .lines')).fontSize) } })
    check('small p390: the reader keeps "Back to" the item at its foot, under the thumb, and reads at 17 px', rd.open && rd.text?.includes('Back to Persist the unsent edit queue to disk') && rd.bottom > 790 && rd.h >= 44 && rd.size >= 17, JSON.stringify(rd))
    await t.shot(p, 'small-p390-reader')
    await p.locator('#reader [data-act="return-to-item"]').tap()
    await p.waitForTimeout(300)
    check('small p390: Back to the item closes the reader on Plan\'s item', (await p.evaluate(() => document.getElementById('reader').hidden)) && (await pane(p)) === 'plan')

    // Map: the map shows the item Plan opened, selected, the sheet folded.
    await p.locator('#modebar [data-pane="map"]').tap()
    await t.settle(p)
    const onMap = await p.evaluate(() => ({ sel: window.__zb.selected(), r: window.__zb.cardRect('i:harbor:sync-queue'), h: document.getElementById('stage').clientHeight, w: document.getElementById('stage').clientWidth }))
    check('small p390: Map shows the item Plan opened, selected and on screen', onMap.sel === 'i:harbor:sync-queue' && onMap.r && onMap.r[0] >= -1 && onMap.r[1] >= -1 && onMap.r[0] + onMap.r[2] <= onMap.w + 1 && onMap.r[1] < onMap.h, JSON.stringify(onMap))
    // And Plan again reads what the map holds: Back in the bar steps back on the map, and Plan follows.
    await p.locator('#btn-back').tap()
    await t.settle(p)
    await p.locator('#modebar [data-pane="plan"]').tap()
    await p.waitForTimeout(300)
    const after = await p.evaluate(() => ({ title: document.querySelector('#plan .plan-title')?.textContent, sel: window.__zb.selected(), here: window.__zb.here().at(-1) }))
    check('small p390: after Back on the map, Plan reads the place Back returned to', after.title !== 'Persist the unsent edit queue to disk' && after.sel !== 'i:harbor:sync-queue', JSON.stringify(after))
    check('small p390: the portfolio view the visit began at is not where Plan left the map', JSON.stringify(view0) !== JSON.stringify(await p.evaluate(() => window.__zb.view())))
    await p.context().close()
  }

  // ---------- 390: an open item and its Details (flaw 6), the sheet's heights ----------
  {
    const p = await t.open('p390', '?in=i:harbor:sync-queue')
    const before = await p.evaluate(() => ({ r: window.__zb.cardRect('i:harbor:sync-queue'), q: window.__zb.quoteRects('i:harbor:sync-queue').length, h: document.getElementById('stage').clientHeight, v: window.__zb.view() }))
    await p.locator('#sheet-grip').tap()
    await p.waitForTimeout(600)
    const open = await p.evaluate(() => {
      const why = document.querySelector('#details .why button.quote'), rename = document.querySelector('#details [data-act="edit-title"]')
      return { snap: document.getElementById('dock').dataset.snap, h: document.getElementById('stage').clientHeight, v: window.__zb.view(), q: window.__zb.quoteRects('i:harbor:sync-queue').length,
        first: !!why && !!rename && !!(why.compareDocumentPosition(rename) & Node.DOCUMENT_POSITION_FOLLOWING), quoteTop: why?.getBoundingClientRect().top, screen: innerHeight }
    })
    check('small p390: Details over an open item opens the sheet full, laid over the map without resizing it', open.snap === 'full' && open.h === before.h && JSON.stringify(open.v) === JSON.stringify(before.v), JSON.stringify({ before, open }))
    check('small p390: the open item keeps every quote it drew (no "in Details" swap)', open.q === before.q && before.q === 2, `${before.q} → ${open.q}`)
    check('small p390: in the sheet the quotes come before Rename, and the first is on screen', open.first && open.quoteTop < open.screen - 120, JSON.stringify(open))
    await t.shot(p, 'small-p390-item-details')
    await p.locator('#sheet-grip').tap()
    await p.waitForTimeout(600)
    const folded = await p.evaluate(() => ({ snap: document.getElementById('dock').dataset.snap, r: window.__zb.cardRect('i:harbor:sync-queue'), v: window.__zb.view() }))
    check('small p390: folding the sheet shows the item exactly as it was', folded.snap === 'peek' && JSON.stringify(folded.v) === JSON.stringify(before.v) && JSON.stringify(folded.r) === JSON.stringify(before.r), JSON.stringify({ before: before.r, folded: folded.r }))

    // Dragging the folded grip up rests at half; the handle dragged up rests full; down again, folded.
    const drag = async (sel, dy) => {
      const b = await rect(p, sel), x = b.x + b.width / 2, y = b.y + b.height / 2
      // A slow, deliberate drag (20 moves a frame and a half apart): where it is let go decides, not a flick.
      await p.evaluate(async ([sel, x, y, dy]) => {
        const el = document.querySelector(sel), ev = (type, yy) => el.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: yy, bubbles: true }))
        const frame = () => new Promise(r => setTimeout(r, 24))
        ev('pointerdown', y); for (let k = 1; k <= 20; k++) { ev('pointermove', y + (dy * k) / 20); await frame() }
        await frame(); ev('pointermove', y + dy); ev('pointerup', y + dy)
      }, [sel, x, y, dy])
      await p.waitForTimeout(500)
      return p.evaluate(() => document.getElementById('dock').dataset.snap)
    }
    await p.evaluate(() => window.__zb.cardRect('i:harbor:sync-queue'))
    check('small p390: the folded grip dragged up a third of the screen rests at half', (await drag('#sheet-grip', -300)) === 'half')
    check('small p390: the handle dragged to the top rests full', (await drag('#sheet-handle', -500)) === 'full')
    check('small p390: the handle dragged down to the foot folds the sheet', (await drag('#sheet-handle', 760)) === 'peek')
    const hb = await p.evaluate(() => { document.getElementById('sheet-grip').click(); const r = document.getElementById('sheet-handle').getBoundingClientRect(); return { w: r.width, h: r.height } })
    check('small p390: the sheet\'s handle is a 24 px target at least', hb.w >= 44 && hb.h >= 24, JSON.stringify(hb))
    await p.context().close()
  }

  // ---------- 200%: one pane at a time ----------
  {
    const p = await t.open('z200', '?in=i:harbor:sync-queue')
    const m = await p.evaluate(() => ({ pane: document.documentElement.dataset.pane, stage: document.getElementById('stage').clientWidth, dock: getComputedStyle(document.getElementById('dock')).display, bar: [...document.querySelectorAll('#modebar > button')].filter(b => b.offsetParent).map(b => b.textContent.trim()) }))
    check('small z200: Map has the whole width, no inspector beside it', m.pane === 'map' && m.stage === 720 && m.dock === 'none', JSON.stringify(m))
    check('small z200: the bottom bar is Map, Details, Evidence, Edit and Changes', m.bar.join() === 'Map,Details,Evidence,Edit,Changes', m.bar.join())
    await t.shot(p, 'small-z200-map')
    await p.waitForTimeout(800); await t.settle(p)
    const v0 = await p.evaluate(() => window.__zb.view())
    await p.locator('#modebar [data-pane="details"]').click()
    const d = await p.evaluate(() => ({ dock: document.getElementById('dock').getBoundingClientRect().width, title: document.querySelector('#details .title')?.textContent, focus: document.activeElement?.matches('#details .title'), summary: !!document.querySelector('#details .summary')?.offsetParent, quotes: !!document.querySelector('#details button.quote')?.offsetParent, done: !!document.querySelector('#details [data-act="done"]')?.offsetParent }))
    check('small z200: Details is a full-width pane, the whole card once (its quotes and actions too), focus on its heading', d.dock === 720 && d.title === 'Persist the unsent edit queue to disk' && d.focus && d.summary && d.quotes && d.done, JSON.stringify(d))
    await t.shot(p, 'small-z200-details')
    await p.locator('#modebar [data-pane="evidence"]').click()
    const e = await p.evaluate(() => ({ quotes: [...document.querySelectorAll('#details button.quote')].filter(q => q.offsetParent).length, done: !!document.querySelector('#details [data-act="done"]')?.offsetParent, summary: !!document.querySelector('#details .summary')?.offsetParent }))
    check('small z200: Evidence shows the item\'s quotes and its trail alone', e.quotes === 2 && !e.done && !e.summary, JSON.stringify(e))
    await t.shot(p, 'small-z200-evidence')
    await p.locator('#modebar [data-pane="edit"]').click()
    const ed = await p.evaluate(() => ({ quotes: [...document.querySelectorAll('#details button.quote')].filter(q => q.offsetParent).length, done: !!document.querySelector('#details [data-act="done"]')?.offsetParent, move: !!document.querySelector('#details [data-act="move"]')?.offsetParent, rename: !!document.querySelector('#details [data-act="edit-title"]')?.offsetParent }))
    check('small z200: Edit shows Rename, Mark done and the horizon, no quotes', ed.quotes === 0 && ed.done && ed.move && ed.rename, JSON.stringify(ed))
    await p.locator('#details [data-act="edit-title"]').focus()
    await p.keyboard.press('Escape')
    const back = await p.evaluate(() => ({ pane: document.documentElement.dataset.pane, focus: document.activeElement?.id, v: window.__zb.view(), sel: window.__zb.selected() }))
    check('small z200: Escape in a pane goes back to the map, focus on it, the view and selection as they were', back.pane === 'map' && back.focus === 'canvas' && JSON.stringify(back.v) === JSON.stringify(v0) && back.sel === v0.selected, JSON.stringify({ v0, back }))
    await p.keyboard.press('Escape')
    await t.settle(p)
    await p.keyboard.press('ArrowDown')
    await t.settle(p)
    check('small z200: the map\'s keys still work from the map pane', (await p.evaluate(() => window.__zb.selected())) !== null)
    await p.context().close()

    // Show in the notice of an agent's change: Details is out of sight there, so focus is on the map, never on the page itself.
    for (const [kind, before, after] of [['move', { horizon: 'week' }, { horizon: 'month' }], ['done', { status: 'open' }, { status: 'done' }]]) {
      const q = await t.open('z200', '?in=h:harbor:week')
      const seq = (await t.post('harbor', { actor: 'groomer', runId: null, reason: 'A note', ops: [{ op: 'item.update', id: 'export-menu', before, after }] })).seq
      await q.locator('#undo-note [data-act="live-show"]').click(); await t.settle(q)
      const at = await q.evaluate(() => ({ focus: document.activeElement.id || document.activeElement.tagName, sel: window.__zb.selected() }))
      check(`small z200: Show on the agent's ${kind} shows the card and leaves focus on the map`, at.focus === 'canvas' && at.sel === 'i:harbor:export-menu', JSON.stringify(at))
      await t.api(`/api/products/harbor/changes/${seq}/undo`, { method: 'POST' })
      await q.context().close()
    }

    const home = await t.open('z200', '')
    const cards = await home.evaluate(() => { const h = document.getElementById('stage').clientHeight; return ['p:harbor', 'p:ledgerly', 'p:trailhead'].map(id => { const r = window.__zb.cardRect(id); return r[1] + r[3] <= h + 1 }) })
    check('small z200: the portfolio\'s cards are whole on the map at the overview', cards.every(Boolean), cards.join())
    await home.context().close()
  }

  // ---------- 1440: unchanged ----------
  {
    const p = await t.open('d1440', '?in=i:harbor:sync-queue')
    const d = await p.evaluate(() => ({ bar: getComputedStyle(document.getElementById('modebar')).display, dock: document.getElementById('dock').getBoundingClientRect().width, plan: document.getElementById('plan').hidden, back: document.getElementById('btn-back').closest('#bar') !== null, quotes: [...document.querySelectorAll('#details button.quote')].filter(q => q.offsetParent).length }))
    check('small d1440: no bottom bar or Plan; the dock beside the map with the whole of Details; Back in the bar', d.bar === 'none' && d.dock === 390 && d.plan && d.back && d.quotes === 2, JSON.stringify(d))
    await p.context().close()
  }
}
