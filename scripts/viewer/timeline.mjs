// A product's roadmap as a timeline (docs/design.md, Zoom levels, Product): time runs left to right, the Now group first,
// the quarter axis with its years and gaps, the shelf under it; every epic card names where its items are, and a tap on
// another horizon there goes to the epic's card in it.

/** The quarter `n` after `q` ("2027-Q1"). */
const after = (q, n) => { const i = Number(q.slice(0, 4)) * 4 + Number(q.slice(6)) - 1 + n; return `${Math.floor(i / 4)}-Q${(i % 4) + 1}` }

export default async function (t) {
  // Trailhead has one epic of work next quarter; one more three quarters on leaves two empty quarters between them.
  const state = await t.api('/api/products/trailhead')
  const next = state.items.find(i => i.id === 'offline-maps').horizon, far = after(next, 3)
  await t.post('trailhead', { actor: 'groomer', runId: 'tl', reason: 'Timeline test: a quarter further out', ops: [{ op: 'item.create', item: { id: 'tl-far', productId: 'trailhead', parentId: null, kind: 'item', title: 'Share a route with a friend', summary: '', horizon: far, status: 'open', rank: 1, blockedBy: [], evidence: [] } }] })

  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '?in=p:trailhead')
    // Columns in time order on the map: week, month, then each quarter left of the next, later under the axis.
    const qs = [next, after(next, 1), after(next, 2), far].map(q => `h:trailhead:${q}`)
    const rects = {}
    for (const id of ['h:trailhead:week', 'h:trailhead:month', ...qs, 'h:trailhead:later']) rects[id] = await page.evaluate(i => window.__zb.cardRect(i), id)
    const xs = qs.map(id => rects[id]?.[0])
    t.check(`timeline ${size}: the quarters run left to right in time, the empty ones kept as gaps`, xs.every((x, k) => x != null && (k === 0 || x > xs[k - 1])), JSON.stringify(xs))
    const gapW = rects[qs[1]][2], fullW = rects[qs[0]][2]
    t.check(`timeline ${size}: a gap quarter is narrower than a quarter with work`, gapW < fullW, `${gapW} vs ${fullW}`)
    const later = rects['h:trailhead:later']
    if (size === 'd1440') t.check(`timeline ${size}: Later hangs under the axis, never in its row`, later[1] > rects[qs[0]][1] + rects[qs[0]][3] - 1)
    else {
      // Read by width each column stacks in its own lane: Later hangs right under what lies over it (This week), below
      // the axis row's top, never beside it nor under the axis's tallest column.
      const over = Object.entries(rects).filter(([id, r]) => id !== 'h:trailhead:later' && r && r[0] < later[0] + later[2] && r[0] + r[2] > later[0])
      t.check(`timeline ${size}: Later hangs under the columns over it, never in the axis's row`, over.length > 0 && over.every(([, r]) => later[1] > r[1] + r[3] - 1) && later[1] > rects[qs[0]][1], JSON.stringify({ later, over }))
    }
    if (size === 'd1440') {
      t.check('timeline d1440: the Now group stacks This week over This month, left of the axis', rects['h:trailhead:month'][1] > rects['h:trailhead:week'][1] && rects[qs[0]][0] > rects['h:trailhead:week'][0] + rects['h:trailhead:week'][2])
    } else {
      t.check(`timeline ${size}: read by width, This month is beside This week, and the landing reads the leading columns`, rects['h:trailhead:month'][0] > rects['h:trailhead:week'][0] && Math.abs(rects['h:trailhead:month'][1] - rects['h:trailhead:week'][1]) < 1)
    }
    // The axis strip names the years over the quarters, wherever they are on the map; a desktop shows the whole product.
    const words = await page.evaluate(() => window.__zbText().filter(w => w.alpha > 0.5))
    const years = words.filter(w => w.role === 'axisyear').map(w => w.text)
    if (size === 'd1440') t.check('timeline d1440: the axis names its years', years.includes(next.slice(0, 4)), years.join(','))
    const nameless = words.filter(w => w.role === 'title' && w.text.includes('…') && w.id.startsWith('h:'))
    t.check(`timeline ${size}: no column name cut short at the product's landing`, nameless.length === 0, nameless.map(w => w.text).join(' | '))
    // A gap says "Nothing planned" once: in its band's goal where that is drawn, else in its body.
    const twice = qs.slice(1, 3).filter(id => words.filter(w => w.id === id && w.text.replace(/\s+/g, ' ') === 'Nothing planned').length > 1)
    t.check(`timeline ${size}: a gap says "Nothing planned" once at most`, twice.length === 0, twice.join(','))
    await t.shot(page, `timeline-trailhead-${size}`)
    await page.context().close()
  }

  // Harbor's sync epic is at home in This week with one item in This month: both its cards say where its items are.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '?in=h:harbor:week')
    const foot = (await page.evaluate(() => window.__zbText().filter(w => w.alpha > 0.5 && w.id === 'i:harbor:e-sync' && w.role === 'foot').map(w => w.text.replace(/\n/g, ' · '))))[0] ?? ''
    t.check(`spread ${size}: the epic's foot names where its open items are, never "elsewhere"`, /^\d+ of \d+ done · This week \d+ · This month \d+$/.test(foot), foot)
    const bright = await page.evaluate(() => window.__zbText().filter(w => w.alpha > 0.5 && w.id === 'i:harbor:e-sync' && w.role === 'spreadnow').map(w => w.text))
    t.check(`spread ${size}: the horizon in view is drawn bright`, bright.length === 1 && bright[0].startsWith('This week'), bright.join(','))
    const all = await page.evaluate(() => window.__zbText().filter(w => w.alpha > 0.5 && (w.role === 'foot' || w.role === 'hfoot') && w.id.startsWith('i:')).map(w => w.text))
    t.check(`spread ${size}: no card says "elsewhere" or "epic in"`, all.every(s => !/elsewhere|epic in/.test(s)), all.filter(s => /elsewhere|epic in/.test(s)).join(' | '))
    // A tap on "This month 1" goes to the epic's card in This month.
    const box = await page.evaluate(() => { const w = window.__zbText().find(x => x.id === 'i:harbor:e-sync' && x.role === 'foot'); return w?.box ?? null })
    if (box) {
      const words = await page.evaluate(() => window.__zbText().find(x => x.id === 'i:harbor:e-sync' && x.role === 'foot').text)
      const line = words.split('\n').find(l => l.includes('This month')) ?? '', j = words.split('\n').indexOf(line)
      const canvas = await page.locator('#canvas').boundingBox(), lineH = box[3] / words.split('\n').length
      const frac = (line.indexOf('This month') + 5) / Math.max(1, line.length)
      const x = canvas.x + box[0] + box[2] * Math.min(0.97, frac + 0.04), y = canvas.y + box[1] + lineH * (j + 0.5)
      if (t.SIZES[size].hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y)
      await page.waitForTimeout(400); await t.settle(page)
      const where = await page.evaluate(() => window.__zb.view?.() ?? null)
      const sel = await page.evaluate(() => new URL(location.href).search)
      t.check(`spread ${size}: a tap on "This month" goes to the epic's card in This month`, sel.includes('e-sync%40month') || sel.includes('e-sync@month'), `${sel} ${JSON.stringify(where)}`)
      await t.shot(page, `timeline-spread-${size}`)
    } else t.check(`spread ${size}: the epic's foot is drawn`, false)
    await page.context().close()
  }
}
