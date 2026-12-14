// Continuity (Astra 6.3 review 2, rank 2 and barriers 2, 4 and 9): one stage owns the screen. Forward lands on the item
// it names (flaw 2); a route takes the map, the phone's sheet giving way and coming back (flaw 3); history is a scene of
// its own, read only, with Return to live (rank 8, flaw 8); a first plan is told once whole, alone (rank 7, flaw 4); Why
// is the item's one trail in Details, not a copy over the map (rank 5, flaw 7); the global action recedes at depth
// (rank 19). At 1440, 390 touch and 200%.
const P = 'harbor', ITEM = 'i:sync-queue'

export default async function (t) {
  const { check } = t
  const tap = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  const stageBox = p => p.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(); return [r.left, r.top, r.width, r.height] })
  /** Card `id` on screen: its rect in page px and how much of it the stage shows. */
  const seen = (p, id) => p.evaluate(i => {
    const a = window.__zb.cardRect(i), s = document.getElementById('stage').getBoundingClientRect()
    if (!a) return null
    const r = [a[0] + s.left, a[1] + s.top, a[2], a[3]]
    const vis = Math.max(0, Math.min(r[0] + r[2], s.right) - Math.max(r[0], s.left)) * Math.max(0, Math.min(r[1] + r[3], s.bottom) - Math.max(r[1], s.top))
    return { r: r.map(Math.round), share: vis / Math.max(1, Math.min(r[2] * r[3], s.width * s.height)) }
  }, id)

  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390'

    // ---- Flaw 2: Forward lands where Back left, the item on screen (the phone's path is Astra's: Plan, the item, its
    // quote in the reader and back, Map, Back, Forward).
    {
      const p = await t.open(size, `?in=p:${P}`)
      if (phone) {
        await p.locator('#modebar [data-pane="plan"]').tap(); await t.settle(p)
        await p.locator(`#plan .plan-row[data-node="${ITEM}"]`).first().tap(); await t.settle(p)
        await p.locator('#plan .plan-evidence button.quote').first().tap(); await p.waitForTimeout(500)
        await p.locator('#reader [data-act="return-to-item"]').tap(); await p.waitForTimeout(300)
        await p.locator('#modebar [data-pane="map"]').tap(); await t.settle(p)
      } else {
        // Search goes to the item as a visit step, as the phone's Plan does.
        await p.locator('#canvas').focus()
        await p.keyboard.press('/'); await p.locator('#search input').fill('Persist the unsent edit queue'); await p.waitForTimeout(500)
        await p.keyboard.press('Enter'); await p.waitForTimeout(600); await t.settle(p)
      }
      const before = await seen(p, ITEM)
      await tap(p, size, p.locator('#btn-back')); await t.settle(p)
      const back = await t.here(p)
      if (await p.locator('#btn-forward').isVisible()) await tap(p, size, p.locator('#btn-forward'))
      else { await tap(p, size, p.locator('#btn-more')); await tap(p, size, p.locator('#btn-forward')) }
      await t.settle(p); await p.waitForTimeout(400); await t.settle(p)
      const after = await seen(p, ITEM), here = await t.here(p)
      check(`continuity ${size}: Back leaves the item, and Forward lands on it again, whole on screen where it was`, back.at(-1) !== ITEM && here.at(-1) === ITEM && !!after && after.share > 0.9 && Math.abs(after.r[1] - before.r[1]) <= 4 && Math.abs(after.r[2] - before.r[2]) <= 4,
        `before ${JSON.stringify(before)} back ${back.at(-1)} after ${JSON.stringify(after)} ${here.at(-1)}`)
      await t.shot(p, `continuity-${size}-forward`)
      await p.context().close()
    }

    // ---- Flaw 3: the route takes the map. On a phone the open sheet folds before it is drawn; Exit route brings it back.
    {
      const p = await t.open(size, `?in=p:${P}&at=i:sync-retry`)
      await t.details(p)
      const was = await p.evaluate(() => ({ sheet: document.getElementById('sheet-grip').getAttribute('aria-expanded'), pane: document.documentElement.dataset.pane ?? 'map', view: window.__zb.here() }))
      await p.evaluate(() => document.querySelector('#details [data-act="follow"]').click())
      await p.waitForTimeout(900); await t.settle(p)
      const r = await p.evaluate(() => {
        const s = document.getElementById('stage').getBoundingClientRect(), panel = document.querySelector('.follow-panel')?.getBoundingClientRect(), dock = document.getElementById('dock')
        const stops = [...document.querySelectorAll('.follow-stop')].map(b => { const q = b.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2] })
        const inStage = stops.every(([x, y]) => x >= s.left && x <= s.right && y >= s.top && y <= s.bottom)
        const underPanel = panel && !document.getElementById('follow').classList.contains('docked') ? stops.filter(([x, y]) => x >= panel.left && x <= panel.right && y >= panel.top && y <= panel.bottom).length : 0
        return { scene: document.documentElement.dataset.scene, sheetOpen: dock.classList.contains('open'), stops: stops.length, inStage, underPanel }
      })
      check(`continuity ${size}: Follow blockers is the route scene, every stop on the map and none under its panel`, r.scene === 'route' && r.stops === 3 && r.inStage && r.underPanel === 0, JSON.stringify(r))
      if (phone) check(`continuity ${size}: the open sheet folded before the route was drawn (no line over the inspector)`, was.sheet === 'true' && !r.sheetOpen, JSON.stringify({ was, r }))
      await t.shot(p, `continuity-${size}-route`)
      await p.keyboard.press('Escape'); await p.waitForTimeout(700); await t.settle(p)
      const out = await p.evaluate(() => ({ scene: document.documentElement.dataset.scene ?? 'map', sheet: document.getElementById('sheet-grip').getAttribute('aria-expanded'), pane: document.documentElement.dataset.pane ?? 'map', view: window.__zb.here() }))
      check(`continuity ${size}: Exit route returns to the place, the sheet and the pane it was opened from`, out.scene === 'map' && JSON.stringify(out.view) === JSON.stringify(was.view) && out.pane === was.pane && (!phone || out.sheet === 'true'), JSON.stringify({ was, out }))
      await p.context().close()
    }

    // ---- Rank 5, flaw 7: Why is the item's one trail in Details; no copy of its quotes is laid over the map.
    {
      const p = await t.open(size, `?in=${ITEM}`)
      const v0 = await p.evaluate(() => window.__zb.zoom())
      await p.locator('#canvas').focus()
      await p.keyboard.press('w'); await p.waitForTimeout(700)
      const w = await p.evaluate(() => {
        const trail = document.querySelector('#details .field.why'), panel = document.getElementById('panel-details')
        const r = trail?.getBoundingClientRect(), q = panel.getBoundingClientRect()
        return { overlay: !!document.getElementById('why'), asked: !!trail?.classList.contains('asked'), inView: !!r && r.height > 0 && r.top >= q.top - 1 && r.top < q.bottom - 40, quotes: document.querySelectorAll('#details .field.why button.quote').length }
      })
      check(`continuity ${size}: W brings the item's decision trail forward in Details, marked, and lays nothing over the map`, !w.overlay && w.asked && w.inView && w.quotes >= 1, JSON.stringify(w))
      check(`continuity ${size}: Why leaves the map's view exactly as it was`, Math.abs((await p.evaluate(() => window.__zb.zoom())) - v0) < 1e-6)
      await t.shot(p, `continuity-${size}-why`)
      // Rank 19: deep in the work the global action recedes; at the portfolio it is the header's main action again.
      const deep = await p.evaluate(() => document.getElementById('btn-material').classList.contains('primary'))
      await p.goto(`${t.BASE}/`); await p.waitForFunction(() => window.__zb?.ready()); await t.settle(p)
      const top = await p.evaluate(() => document.getElementById('btn-material').classList.contains('primary'))
      check(`continuity ${size}: Add material recedes inside an item and leads at the portfolio`, !deep && top, JSON.stringify({ deep, top }))
      await p.context().close()
    }

    // ---- Rank 7, flaw 4: a first plan is told once the whole pass has landed, alone, and history ends it.
    {
      const made = await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: `Gate ${size}`, vision: 'Riders see the next shuttle' }) })
      const pid = made.id
      const lines = ['Mira: This week show the next shuttle at Gate 4.', 'Li: I will wire up the departures feed.', 'Mira: This month cover all twelve gates.', 'Li: The platform survey is done.']
      const src = (await t.api(`/api/products/${pid}/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'transcript', title: 'Shuttle planning', occurredOn: '2026-12-12', text: lines.join('\n') }) })).ops[0].source.id
      const p = await t.open(size, `?in=p:${pid}`)
      const ev = n => [{ productId: pid, sourceId: src, from: n, to: n, quote: lines[n - 1] }]
      const day = new Date().toISOString().slice(0, 10), plus = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)
      const run = `story-${size}`, g = (reason, ops) => t.post(pid, { actor: 'groomer', runId: run, reason, ops })
      await g('The meeting sets this week', [{ op: 'plan.set', before: null, after: { horizon: 'week', goal: 'Show the next shuttle at Gate 4', from: day, to: plus(6), evidence: ev(1) } }])
      await p.waitForTimeout(1200)
      const early = await p.evaluate(() => ({ story: document.getElementById('story')?.hidden === false, chip: document.getElementById('pass-chip')?.className ?? '' }))
      check(`continuity ${size}: after the pass's first change no story is told yet`, !early.story, JSON.stringify(early))
      await g('Li takes the feed', [{ op: 'item.create', item: { id: `feed-${size}`, productId: pid, parentId: null, kind: 'item', title: 'Connect the departures feed', summary: '', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: ev(2) } }])
      await g('The meeting sets this month', [{ op: 'plan.set', before: null, after: { horizon: 'month', goal: 'Cover all twelve gates', from: day, to: plus(30), evidence: ev(3) } }])
      await g('Recorded as done in the meeting', [{ op: 'item.create', item: { id: `survey-${size}`, productId: pid, parentId: null, kind: 'item', title: 'Survey the platform', summary: '', horizon: 'week', status: 'done', rank: 2, blockedBy: [], evidence: ev(4) } }, { op: 'source.groomed', sourceIds: [src] }])
      await p.waitForSelector('#story:not([hidden])', { timeout: 8000 }).catch(() => {})
      await t.settle(p)
      const s = await p.evaluate(() => {
        const head = document.getElementById('story')?.hidden === false ? document.getElementById('story') : null, what = head?.querySelector('.story-what'), r = head?.getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect()
        const note = document.getElementById('undo-note')
        return { head: head?.textContent ?? '', whatW: what?.getBoundingClientRect().width ?? 0, whatLines: what ? Math.round(what.getBoundingClientRect().height / parseFloat(getComputedStyle(what).lineHeight)) : 0,
          whole: !!r && r.left >= s.left - 0.5 && r.right <= s.right + 0.5 && r.top >= s.top - 0.5 && r.bottom <= s.bottom + 0.5,
          chip: !document.getElementById('pass-chip').hidden, notice: !note.hidden && !!note.querySelector('[data-act="live-show"]') }
      })
      check(`continuity ${size}: once the whole pass is in, the story counts all of it: 2 goals, 1 open item and 1 recorded done`, /Your first plan is ready/.test(s.head) && /2 goals, 1 open item and 1 recorded done/.test(s.head), s.head)
      check(`continuity ${size}: the story speaks alone: no pass chip, no live notice beside it`, !s.chip && !s.notice, JSON.stringify(s))
      check(`continuity ${size}: the story reads as lines, never a column one word wide, whole on the map`, s.whole && s.whatW >= 200 && s.whatLines <= 3, JSON.stringify(s))
      await t.shot(p, `continuity-${size}-story`)

      // ---- Rank 8, flaw 8: history is a scene of its own, read only, with Return to live.
      await tap(p, size, p.locator('#story [data-act="story-review"]'))
      await p.waitForSelector('#replay:not([hidden])', { timeout: 8000 }).catch(() => {})
      await t.settle(p)
      await tap(p, size, p.locator('#replay [data-act="step"]'))
      await p.waitForFunction(() => document.querySelector('.replay-count')?.textContent === 'Change 1 of 4', null, { timeout: 8000 }).catch(() => {})
      await t.settle(p)
      const h = await p.evaluate(() => {
        const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
        const live = [...document.querySelectorAll('#dock button, #bar .tools button, #modebar button, #plan button, #details button')].filter(vis)
        const s = document.getElementById('stage').getBoundingClientRect(), bar = document.getElementById('replay-bar').getBoundingClientRect(), deck = document.getElementById('replay').getBoundingClientRect()
        return { scene: document.documentElement.dataset.scene, story: document.getElementById('story')?.hidden === false, live: live.map(b => b.id || b.dataset.act || b.textContent.trim()).slice(0, 5),
          inert: ['dock', 'modebar'].every(id => document.getElementById(id).inert), ret: document.querySelector('#replay-bar [data-act="exit"]')?.textContent ?? '',
          mapShare: (deck.left > s.left + s.width / 2 ? (deck.left - s.left) * (s.bottom - bar.bottom) : (deck.top - bar.bottom) * s.width) / (s.width * s.height), deckShare: (deck.width * deck.height) / (s.width * s.height) }
      })
      check(`continuity ${size}: Review on map is history: the story ends and no live editing control is on screen or reachable`, h.scene === 'review' && !h.story && h.live.length === 0 && h.inert, JSON.stringify(h))
      check(`continuity ${size}: history says Return to live in its bar, and the map keeps most of the stage beside or above the deck`, /Return to live/.test(h.ret) && h.mapShare >= (size === 'd1440' ? 0.55 : 0.45) && h.deckShare <= 0.4, JSON.stringify(h))
      const before = await p.evaluate(() => window.__zb.here())
      await p.keyboard.press('Control+z'); await p.waitForTimeout(400)
      const undone = (await t.api(`/api/products/${pid}`)).changes.some(c => c.undoes != null)
      check(`continuity ${size}: Ctrl+Z does nothing in history`, !undone)
      await t.shot(p, `continuity-${size}-history`)
      await tap(p, size, p.locator('#replay-bar [data-act="exit"]'))
      await p.waitForSelector('#replay', { state: 'hidden' }).catch(() => {})
      await t.settle(p)
      const back = await p.evaluate(() => ({ scene: document.documentElement.dataset.scene ?? 'map', dock: document.getElementById('dock').inert, here: window.__zb.here() }))
      check(`continuity ${size}: Return to live leaves history for the live map where it was opened`, back.scene === 'map' && !back.dock && back.here.includes(`p:${pid}`), JSON.stringify({ before, back }))
      await p.context().close()
    }
  }
}
