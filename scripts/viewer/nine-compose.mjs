// Astra 6.3 review 3, the compose stream: specialised scenes never lie over what they explain (section 5 barriers 7 and
// 8). A four-line meeting's first plan reads as one page of sentences beside what each became, never quotations over
// the goals, cards and header (rank 7, flaw 7, proposal J), and comes back from Material at any time. Its pass's review
// names one product in its heading, crumbs and address with the sample beside it (flaw 8), and keeps the product framed
// in the room its bar and deck leave: a column beside a wide map, a page of its own on a phone and at 200% (rank 8, flaw
// 9), the week's rewind included. Measured rectangles, at 1440, 390 touch and 200%.
const LINES = ['Mira: This week show the next shuttle at Gate 4.', 'Li: I will wire up the departures feed.', 'Zoë: The platform survey is already finished.', 'Mira: By the end of the month cover all twelve gates.']
const TAUGHT = '["welcome","go-in","step-out","read-quote"]'

/** Rects and helpers inside the page: an element's or a card's rect in page px, and whether two rects overlap. */
const MEASURE = () => {
  window.__m = {
    el: s => { const e = typeof s === 'string' ? document.querySelector(s) : s; if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] },
    card: id => { const a = window.__zb.cardRect(id), c = document.getElementById('canvas').getBoundingClientRect(); return a ? [a[0] + c.left, a[1] + c.top, a[2], a[3]] : null },
    hit: (a, b) => !!a && !!b && a[0] < b[0] + b[2] - 1 && b[0] < a[0] + a[2] - 1 && a[1] < b[1] + b[3] - 1 && b[1] < a[1] + a[3] - 1,
    inside: (a, b) => !!a && !!b && a[0] >= b[0] - 1 && a[1] >= b[1] - 1 && a[0] + a[2] <= b[0] + b[2] + 1 && a[1] + a[3] <= b[1] + b[3] + 1,
  }
}

export default async function (t) {
  const { check } = t
  const tap = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  const fresh = async (size, q) => {
    const ctx = await t.browser.newContext(t.SIZES[size])
    // The sample is on the map beside the new product (flaw 8 was the sample's crumbs on the product's review).
    await ctx.addInitScript(v => { localStorage.setItem('zb.taught', v); localStorage.setItem('zb.sample', '1'); if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map') }, TAUGHT)
    await ctx.addInitScript(MEASURE)
    const p = await ctx.newPage()
    p.on('pageerror', e => t.errors.push(`${size}: ${e.message}`))
    await p.goto(`${t.BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await t.settle(p)
    return p
  }

  for (const size of Object.keys(t.SIZES).filter(s => !process.env.NINE_SIZE || s === process.env.NINE_SIZE)) {
    const made = await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: `Departures ${size}`, vision: 'Give every rider a reliable shuttle time.' }) })
    const pid = made.id, name = `Departures ${size}`
    const src = (await t.api(`/api/products/${pid}/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'transcript', title: 'Shuttle planning', occurredOn: '2026-12-13', text: LINES.join('\n') }) })).ops[0].source.id
    const p = await fresh(size, `?in=p:${pid}`)

    // ---- The four-line pass, as the groomer sends it: one run, four changes.
    const ev = n => [{ sourceId: src, from: n, to: n, quote: LINES[n - 1] }]
    const day = new Date().toISOString().slice(0, 10), plus = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)
    const g = (reason, ops) => t.post(pid, { actor: 'groomer', runId: `departures-${size}`, reason, ops })
    const make = (i, title, status) => ({ op: 'item.create', item: { id: `dep-${size}-${i}`, productId: pid, parentId: null, kind: 'item', title, summary: '', horizon: 'week', status, rank: i, blockedBy: [], evidence: ev(i) } })
    await g('Begin at Gate 4', [{ op: 'plan.set', before: null, after: { horizon: 'week', goal: 'Show the next shuttle at Gate 4', from: day, to: plus(6), evidence: ev(1) } }])
    await g('Extend service by month end', [{ op: 'plan.set', before: null, after: { horizon: 'month', goal: 'Cover all twelve gates', from: day, to: plus(30), evidence: ev(4) } }])
    await g('Use the departures feed for the board', [make(2, 'Connect the departures feed', 'open')])
    await g('Record the completed survey', [make(3, 'Survey the platform', 'done'), { op: 'source.groomed', sourceIds: [src] }])
    await p.waitForSelector('#story:not([hidden]) .story-line', { timeout: 15000 }).catch(() => {})
    await p.waitForTimeout(1500)

    // ---- The first plan: one page, whole over the map, sentence beside (or over) what it became.
    const s = await p.evaluate(() => {
      const m = window.__m, story = document.getElementById('story'), stage = m.el('#stage')
      const rows = [...document.querySelectorAll('#story .story-line')].map(l => ({ said: m.el(l.querySelector('.story-said')), became: m.el(l.querySelector('.story-became')), words: l.querySelector('.story-words')?.textContent, kinds: [...l.querySelectorAll('.story-kind')].map(k => k.textContent) }))
      return { on: !!story && !story.hidden, covers: m.inside(stage, m.el(story)) && m.inside(m.el(story), stage), origins: document.querySelectorAll('.origin, .origin-head').length,
        title: document.getElementById('story-title')?.textContent, what: story?.querySelector('.story-what')?.textContent, rest: story?.querySelector('.story-rest')?.textContent,
        words: rows.map(r => r.words), kinds: rows.map(r => r.kinds.join('+')),
        apart: rows.every(r => !m.hit(r.said, r.became)) && rows.every((a, i) => rows.every((b, j) => i >= j || (!m.hit(a.said, b.said) && !m.hit(a.became, b.became) && !m.hit(a.said, b.became) && !m.hit(a.became, b.said)))),
        inStage: rows.every(r => r.became && r.became[0] >= stage[0] - 1 && r.became[0] + r.became[2] <= stage[0] + stage[2] + 1), side: rows[0] && rows[0].became && rows[0].said ? rows[0].became[0] > rows[0].said[0] + rows[0].said[2] - 1 : null }
    })
    check(`nine-compose ${size}: the first plan is one page over the whole map, no quotation floating over a card`, s.on && s.covers && s.origins === 0, JSON.stringify({ on: s.on, covers: s.covers, origins: s.origins }))
    check(`nine-compose ${size}: it says what the pass made, counted from all of it`, s.title === 'Your first plan is ready' && /^2 goals, 1 open item and 1 recorded done/.test(s.what ?? '') && s.rest === 'All 4 lines became the plan.', `${s.title} | ${s.what} | ${s.rest}`)
    check(`nine-compose ${size}: each of the four sentences, in order, stands with what it became`, JSON.stringify(s.words) === JSON.stringify(LINES.map(l => l.replace(/^[^:]+: /, ''))) && JSON.stringify(s.kinds) === JSON.stringify(['This week’s goal', 'Commitment · This week', 'Recorded complete', 'This month’s goal']), `${JSON.stringify(s.words)} ${JSON.stringify(s.kinds)}`)
    check(`nine-compose ${size}: no sentence or outcome overlaps another, all within the map's width`, s.apart && s.inStage, JSON.stringify({ apart: s.apart, inStage: s.inStage }))
    check(`nine-compose ${size}: ${size === 'd1440' ? 'a wide map reads each sentence left of what it became' : 'a narrow map reads each outcome under its sentence'}`, size === 'd1440' ? s.side === true : s.side === false, String(s.side))
    await t.shot(p, `nine-compose-${size}-1-story`)
    await p.evaluate(() => { const st = document.getElementById('story'); st.scrollTop = st.scrollHeight })
    await p.waitForTimeout(200)
    const acts = await p.evaluate(() => { const m = window.__m, stage = m.el('#stage'); return ['story-explore', 'story-review'].map(a => m.inside(m.el(`[data-act="${a}"]`), stage)) })
    check(`nine-compose ${size}: Explore my roadmap and Review changes are reachable at its end`, acts.every(Boolean), JSON.stringify(acts))
    await t.shot(p, `nine-compose-${size}-2-story-end`)

    // A sentence reads in the transcript at its line; the reader closes back onto the story.
    await tap(p, size, p.locator('#story [data-act="story-line"]').nth(1))
    await p.waitForSelector('#reader:not([hidden]) li.cited', { timeout: 5000 }).catch(() => {})
    const cited = await p.locator('#reader li.cited').innerText().catch(() => '')
    check(`nine-compose ${size}: a sentence opens the transcript at its own line`, cited.includes('wire up the departures feed'), cited)
    await p.keyboard.press('Escape'); await p.waitForTimeout(400)
    check(`nine-compose ${size}: closing the reader returns to the story`, await p.locator('#story').isVisible())

    // ---- Explore my roadmap: the page goes, the product is the place, its four cards lit where they stand.
    await tap(p, size, p.locator('#story [data-act="story-explore"]'))
    await t.settle(p)
    const x = await p.evaluate(() => ({ story: !document.getElementById('story') || document.getElementById('story').hidden, here: window.__zb.here(), pill: document.getElementById('lit-pill')?.textContent ?? '', floating: document.querySelectorAll('.origin, .origin-head').length }))
    check(`nine-compose ${size}: Explore my roadmap puts the page away onto the product, its cards lit and named`, x.story && x.here.includes(`p:${pid}`) && /Shuttle planning: 2 items and 2 goals cite it/.test(x.pill) && x.floating === 0, JSON.stringify(x))
    await t.shot(p, `nine-compose-${size}-3-explored`)
    await p.locator('[data-act="clear-lit"]').click().catch(() => {})

    // ---- Revisitable: Material's What it became opens the same page again, any time.
    await t.details(p)
    await tap(p, size, p.locator('#details [data-act="story"]').first())
    await p.waitForSelector('#story:not([hidden])', { timeout: 5000 }).catch(() => {})
    await t.settle(p)
    const again = await p.evaluate(() => { const m = window.__m; return { title: document.getElementById('story-title')?.textContent, covers: m.inside(m.el('#stage'), m.el('#story')), lines: document.querySelectorAll('#story .story-line').length, pane: document.documentElement.dataset.pane ?? 'map' } })
    check(`nine-compose ${size}: Material's What it became tells the story again, whole over the map`, again.title === 'What Shuttle planning became' && again.covers && again.lines === 4 && again.pane === 'map', JSON.stringify(again))
    await t.shot(p, `nine-compose-${size}-4-again`)

    // ---- Review changes: history of this pass names this product, with the sample on the map beside it.
    await tap(p, size, p.locator('#story [data-act="story-review"]'))
    await p.waitForSelector('#replay:not([hidden])', { timeout: 8000 }).catch(() => {})
    await t.settle(p)
    // A wide map draws the product replayed open, at every step (it was drawn closed at 1:1 beside a neighbour drawn open).
    const drawnOpen = async what => {
      const o = await p.evaluate(pid => ({ inside: window.__zbInside(`p:${pid}`), open: window.__zb.children('').map(c => c.id).filter(id => window.__zbInside(id) > 0.02), count: document.querySelector('.replay-count')?.textContent, place: window.__zbPlace(), here: window.__zb.here(), z: window.__zb.zoom(),
        name: window.__zbText().filter(w => w.id === `p:${pid}` && w.role === 'htitle').map(w => w.px), words: window.__zbText().filter(w => w.id === `p:${pid}`).map(w => `${w.role}@${w.px.toFixed(1)}`), band: window.__zbBand(`p:${pid}`) }), pid)
      // Only it: a neighbour as large on screen keeps its portfolio face (it was a second timeline of cards beside it).
      check(`nine-compose ${size}: ${what}: the product replayed is the only one drawn open, its band named at 20 px or more`, o.inside > 0.5 && o.open.length === 1 && o.open[0] === `p:${pid}` && o.name.some(px => px >= 20), JSON.stringify(o))
    }
    if (size === 'd1440') await drawnOpen('before the pass')
    for (let k = 1; k <= 3; k++) {
      await tap(p, size, p.locator('#replay [data-act="step"]'))
      await p.waitForFunction(n => document.querySelector('.replay-count')?.textContent === `Change ${n} of 4`, k, { timeout: 8000 }).catch(() => {})
      await t.settle(p)
      if (size === 'd1440') await drawnOpen(`change ${k}`)
    }
    await p.waitForTimeout(300)
    const feed = `i:${pid}:dep-${size}-2`
    const look = () => p.evaluate(([pid, feed]) => {
      const m = window.__m, stage = m.el('#stage'), bar = m.el('#replay-bar'), deck = m.el('#replay'), crumbs = [...document.querySelectorAll('#crumbs .crumb')].map(c => c.textContent)
      const product = m.card(`p:${pid}`), card = m.card(feed)
      const clip = r => r && [Math.max(r[0], stage[0]), Math.max(r[1], stage[1]), Math.min(r[0] + r[2], stage[0] + stage[2]) - Math.max(r[0], stage[0]), Math.min(r[1] + r[3], stage[1] + stage[3]) - Math.max(r[1], stage[1])]
      return { title: document.querySelector('.replay-title')?.textContent ?? '', crumb: crumbs.at(-1), crumbs, here: window.__zb.here(), address: decodeURIComponent(location.search),
        cls: document.getElementById('replay').className, z: window.__zb.zoom(), inside: window.__zbInside(`p:${pid}`), open: window.__zb.children('').map(c => c.id).filter(id => window.__zbInside(id) > 0.5), count: document.querySelector('.replay-count')?.textContent,
        product, card, deck, bar, stage,
        productClear: !m.hit(product, deck) && !m.hit(product, bar), productWhole: m.inside(product, stage),
        cardClear: !!card && !m.hit(card, deck) && !m.hit(card, bar) && m.inside(card, stage), cardShown: !!card && card[2] > 20 && m.inside(card, stage),
        mapShown: clip(product) ? clip(product)[2] * clip(product)[3] : 0,
        page: !!deck && Math.abs(deck[0] - stage[0]) < 2 && Math.abs(deck[0] + deck[2] - stage[0] - stage[2]) < 2 && Math.abs(deck[1] + deck[3] - stage[1] - stage[3]) < 2 && deck[1] <= bar[1] + bar[3] + 12,
        text: document.getElementById('replay').innerText }
    }, [pid, feed])
    const one = (h, what) => {
      check(`nine-compose ${size}: ${what}: the heading, the crumbs and the address name one product, never the sample`,
        h.title.startsWith(`${name}:`) && h.crumb === name && h.here.includes(`p:${pid}`) && !h.here.some(x => x.includes('~sample')) && !/~sample/.test(h.address) && (h.address.includes(`p:${pid}`) || h.address.includes(`dep-${size}`) || h.address.includes(`:${pid}:`)),
        JSON.stringify({ title: h.title, crumbs: h.crumbs, here: h.here, address: h.address }))
    }
    let h = await look()
    one(h, 'review at change 3')
    if (size === 'd1440') {
      check(`nine-compose ${size}: a wide map reads the explanation in a column beside the product, framed whole and open at its landing's scale, clear of the bar and the column`, /\bside\b/.test(h.cls) && h.productWhole && h.productClear && h.cardClear && h.z >= 0.99 && h.card[2] >= 90, JSON.stringify({ cls: h.cls, z: h.z, product: h.product, deck: h.deck, bar: h.bar, card: h.card }))
    } else {
      check(`nine-compose ${size}: the step's card is on the map, clear of the bar and the folded deck`, !/\bfull\b/.test(h.cls) && h.cardClear, JSON.stringify({ cls: h.cls, card: h.card, deck: h.deck, bar: h.bar }))
    }
    await t.shot(p, `nine-compose-${size}-5-review`)

    // Why: a wide map has it already, beside the map; elsewhere it is a page of its own, and Map goes back to the card.
    if (size !== 'd1440') {
      await tap(p, size, p.locator('#replay [data-act="replay-why"]'))
      await p.waitForTimeout(400)
      h = await look()
      check(`nine-compose ${size}: Why opens the explanation as a page of its own under the bar, the reasoning and the words it cites in it`, /\bfull\b/.test(h.cls) && h.page && h.text.includes('Use the departures feed for the board') && h.text.includes('I will wire up the departures feed'), JSON.stringify({ cls: h.cls, deck: h.deck, stage: h.stage, bar: h.bar }))
      one(h, 'the explanation page')
      await t.shot(p, `nine-compose-${size}-6-why`)
      await tap(p, size, p.locator('#replay [data-act="replay-why"]'))
      await t.settle(p); await p.waitForTimeout(300)
      h = await look()
      check(`nine-compose ${size}: Map folds it back to its line, the step's card in sight and clear again`, !/\bfull\b/.test(h.cls) && h.cardClear, JSON.stringify({ cls: h.cls, card: h.card, deck: h.deck }))
    } else {
      await p.locator('#replay [data-act="replay-why"]').click()
      await t.settle(p); await p.waitForTimeout(300)
      h = await look()
      check(`nine-compose ${size}: Less folds the column to the deck's line, the product framed again whole above it`, !/\bside\b/.test(h.cls) && h.productWhole && h.productClear, JSON.stringify({ cls: h.cls, product: h.product, deck: h.deck }))
      await p.locator('#replay [data-act="replay-why"]').click()
      await t.settle(p); await p.waitForTimeout(300)
    }

    // The last step: the pass's summary, never over the product.
    await tap(p, size, p.locator('#replay [data-act="step"]'))
    await p.waitForFunction(() => document.querySelector('.replay-count')?.textContent === 'Change 4 of 4', null, { timeout: 8000 }).catch(() => {})
    await t.settle(p); await p.waitForTimeout(300)
    h = await look()
    one(h, 'the last change')
    if (size === 'd1440') await drawnOpen('the last change')
    if (size === 'd1440') check(`nine-compose ${size}: the last step's summary stands in the column, the product whole and clear beside it`, /has been updated/.test(h.text) && h.productWhole && h.productClear, JSON.stringify({ product: h.product, deck: h.deck }))
    else check(`nine-compose ${size}: the last step keeps the deck to its line, the map shown above it`, !/\bfull\b/.test(h.cls) && h.mapShown > 0.3 * h.stage[2] * h.stage[3] && !h.text.includes('has been updated'), JSON.stringify({ cls: h.cls, shown: h.mapShown, stage: h.stage }))
    await t.shot(p, `nine-compose-${size}-7-end`)
    await p.locator('#replay-bar [data-act="exit"]').click()
    await p.waitForSelector('#replay', { state: 'hidden' }).catch(() => {})
    await t.settle(p)

    // ---- Friday's rewind on a wide map: its summary in the column, never over the roadmap.
    if (size === 'd1440') {
      await t.details(p)
      if (!(await p.locator('#btn-rewind').isVisible())) await p.locator('#dock [data-tab="log"], #tab-log').first().click().catch(() => {})
      await p.locator('#btn-rewind').click()
      await p.waitForSelector('#replay:not([hidden])')
      await p.locator('#replay [data-act="last"]').click()
      await p.waitForFunction(() => /^Change (\d+) of \1$/.test(document.querySelector('.replay-count')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => {})
      await t.settle(p); await p.waitForTimeout(400)
      h = await look()
      check(`nine-compose ${size}: the week's rewind ends with its summary in the column, the product whole and clear`, /the last 7 days/.test(h.text) && /\bside\b/.test(h.cls) && h.productWhole && h.productClear, JSON.stringify({ count: h.count, cls: h.cls, product: h.product, deck: h.deck, text: h.text.slice(-300) }))
      one(h, 'the rewind')
      await drawnOpen('the rewind\'s end')
      await t.shot(p, `nine-compose-${size}-8-rewind`)
      await p.locator('#replay-bar [data-act="exit"]').click()
    }
    await p.context().close()
  }
}
