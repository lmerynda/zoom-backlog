// Astra 6.3 rank 13 and proposals J, K, B: first run (a new product's "Start with a conversation", its material's real
// state, the sentences beside the cards they made after the first pass), the sample meeting, teaching each gesture once,
// the motion vocabulary (travel, reduced motion), Compare, and Done as a folded history layer. At 1440, 390 touch, 200%.
const TAUGHT = '["welcome","go-in","step-out","read-quote"]'
const LINES = ['Maya: We keep missing the shuttle at gate four, the board shows it late.', 'Dev: The feed from the operator lags by two minutes.', 'Maya: This week, get the live feed onto the board.', 'Dev: This month, every gate shows its next shuttle.']

export default async function (t) {
  const { check } = t
  const tap = (p, size, loc) => (size === 'p390' ? loc.tap() : loc.click())
  // Details in sight: a phone's sheet open, at 200% the bottom bar's Details pane (one pane at a time).
  const sheet = p => t.details(p)
  const fresh = async (size, q, taught = TAUGHT) => {
    const ctx = await t.browser.newContext(t.SIZES[size])
    await ctx.addInitScript(v => { try { if (v) localStorage.setItem('zb.taught', v) } catch { /* none */ } }, taught)
    const p = await ctx.newPage()
    p.on('pageerror', e => t.errors.push(`${size}: ${e.message}`))
    await p.goto(`${t.BASE}/${q}`); await p.waitForFunction(() => window.__zb?.ready()); await t.settle(p)
    return p
  }

  for (const size of Object.keys(t.SIZES)) {
    // ---- First run: a new product opens on "Start with a conversation"
    const made = await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: `Shuttle ${size}`, vision: 'Riders see their next shuttle before they reach the gate.' }) })
    const pid = made.id
    let p = await fresh(size, `?in=p:${pid}`)
    await p.waitForSelector('#firstrun[data-kind="empty"]:not([hidden])', { timeout: 8000 }).catch(() => {})
    const e = await p.evaluate(() => {
      const fr = document.getElementById('firstrun'), r = fr?.getBoundingClientRect()
      return { kind: fr?.dataset.kind, title: fr?.querySelector('.fr-title')?.textContent, promises: fr?.querySelectorAll('.fr-promises li').length, paste: !!fr?.querySelector('[data-act="paste"]'), sample: fr?.querySelector('[data-act="sample"]')?.textContent,
        whole: !!r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, scrolls: !!fr && fr.scrollHeight > fr.clientHeight + 1 }
    })
    check(`firstrun ${size}: a new product opens on "Start with a conversation": paste area, Add material, the sample link, three promises`, e.kind === 'empty' && e.title === 'Start with a conversation.' && e.promises === 3 && e.paste && e.sample === 'Explore a sample meeting →', JSON.stringify(e))
    check(`firstrun ${size}: the panel is on screen (scrolling inside itself where it is taller)`, e.whole, JSON.stringify(e))
    await t.shot(p, `firstrun-${size}-1-empty`)

    // ---- Add material: its real state, saved and waiting for a groom pass
    await p.locator('#firstrun [data-act="paste"]').fill(LINES.join('\n'))
    await p.locator('#firstrun [data-act="title"]').fill('Shuttle planning')
    await tap(p, size, p.locator('#firstrun [data-act="add"]'))
    await p.waitForSelector('#firstrun[data-kind="waiting"]', { timeout: 8000 }).catch(() => {})
    const w = await p.evaluate(() => ({ kind: document.getElementById('firstrun')?.dataset.kind, saved: [...document.querySelectorAll('#firstrun .fr-saved')].map(l => l.textContent), wait: document.querySelector('#firstrun .fr-wait')?.textContent, view: document.querySelector('#firstrun [data-act="view-source"]')?.textContent, another: !!document.querySelector('#firstrun [data-act="add-another"]') }))
    check(`firstrun ${size}: once added it says what it holds now: saved with its lines, waiting for the next grooming pass`, w.kind === 'waiting' && w.saved.length === 1 && w.saved[0] === '✓Shuttle planning saved · 4 lines' && w.wait === 'Waiting for the next grooming pass' && w.view === 'View original transcript' && w.another, JSON.stringify(w))
    await t.shot(p, `firstrun-${size}-2-waiting`)
    await tap(p, size, p.locator('#firstrun [data-act="view-source"]'))
    await p.waitForSelector('#reader:not([hidden])', { timeout: 5000 }).catch(() => {})
    check(`firstrun ${size}: View original transcript opens it in the reader`, await p.locator('#reader').isVisible())
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)

    // ---- The first groom pass: the sentences stand beside the cards they made
    const st = await t.api(`/api/products/${pid}`), src = st.sources[0].id
    const ev = (n, quote) => [{ productId: pid, sourceId: src, from: n, to: n, quote }]
    const today = new Date().toISOString().slice(0, 10), plus = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)
    const pass = await t.post(pid, { actor: 'groomer', runId: `firstrun-${size}`, reason: 'First pass over Shuttle planning', ops: [
      { op: 'plan.set', before: null, after: { horizon: 'week', goal: 'The live feed is on the board', from: today, to: plus(6), evidence: ev(3, LINES[2]) } },
      { op: 'plan.set', before: null, after: { horizon: 'month', goal: 'Every gate shows its next shuttle', from: today, to: plus(30), evidence: ev(4, LINES[3]) } },
      { op: 'item.create', item: { id: `feed-${size}`, productId: pid, parentId: null, kind: 'item', title: 'Put the operator feed on the board', summary: 'The feed lags two minutes.', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: ev(2, LINES[1]) } },
      { op: 'source.groomed', sourceIds: [src] },
    ] })
    check(`firstrun ${size}: the simulated groom pass is accepted with its runId`, pass.runId === `firstrun-${size}`, JSON.stringify(pass).slice(0, 200))
    await p.waitForSelector('.origin', { timeout: 8000 }).catch(() => {})
    await t.settle(p)
    const o = await p.evaluate(() => ({ panel: !document.getElementById('firstrun') || document.getElementById('firstrun').hidden, head: document.querySelector('.origin-head')?.textContent, n: document.querySelectorAll('.origin').length,
      whole: [...document.querySelectorAll('.origin, .origin-head')].every(b => { const r = b.getBoundingClientRect(); return r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 }),
      apart: (() => { const rs = [...document.querySelectorAll('.origin')].map(b => b.getBoundingClientRect()); return rs.every((a, i) => rs.every((b, j) => i >= j || a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)) })() }))
    check(`firstrun ${size}: after the first pass the panel goes, and each sentence stands beside the card it made, whole and apart`, o.panel && /Your first plan is ready/.test(o.head ?? '') && o.n >= 2 && o.whole && o.apart, JSON.stringify(o))
    await t.shot(p, `firstrun-${size}-3-origins`)
    await tap(p, size, p.locator('.origin').first())
    await p.waitForSelector('#reader:not([hidden]) li.cited', { timeout: 5000 }).catch(() => {})
    check(`firstrun ${size}: a sentence opens its evidence, its line marked in the reader`, await p.locator('#reader li.cited').count() >= 1)
    await p.context().close()

    // ---- The sample meeting: precomputed, labelled, removable, never saved
    const made2 = await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: `Empty ${size}`, vision: 'A product with nothing planned yet.' }) })
    p = await fresh(size, `?in=p:${made2.id}`)
    await p.waitForSelector('#firstrun [data-act="sample"]', { timeout: 8000 }).catch(() => {})
    await tap(p, size, p.locator('#firstrun [data-act="sample"]'))
    await p.waitForFunction(() => window.__zb.here().includes('p:~sample'), null, { timeout: 8000 }).catch(() => {})
    await t.settle(p)
    const s = await p.evaluate(() => ({ here: window.__zb.here(), head: document.querySelector('.origin-head')?.textContent, n: document.querySelectorAll('.origin').length }))
    check(`sample ${size}: Explore a sample meeting goes into it and lays its sentences beside its cards, saying it was made ahead of time`, s.here.includes('p:~sample') && /ahead of time/.test(s.head ?? '') && s.n >= 2, JSON.stringify(s))
    await t.shot(p, `sample-${size}-1-origins`)
    await p.locator('[data-act="origins-done"]').click().catch(() => {})
    await sheet(p, size)
    const note = await p.locator('#details .sample-note').innerText().catch(() => '')
    check(`sample ${size}: its Details say it is a sample and that nothing in it is saved`, /sample/i.test(note) && /saved/i.test(note), note)
    const server = await t.api('/api/products')
    check(`sample ${size}: the server never holds it`, !server.some(x => (x.product?.id ?? x.id) === '~sample'))
    await tap(p, size, p.locator('#details [data-act="remove-sample"]'))
    await p.waitForFunction(() => !window.__zb.children('').some(c => c.id === 'p:~sample'), null, { timeout: 5000 }).catch(() => {})
    check(`sample ${size}: Remove sample takes it off the map`, !(await p.evaluate(() => window.__zb.children('').some(c => c.id === 'p:~sample'))))
    await p.context().close()

    // ---- Done is folded to its count; going in unfolds it in place
    p = await fresh(size, '?in=p:harbor')
    const f0 = await p.evaluate(() => ({ kids: window.__zb.children('d:harbor').length }))
    check(`done ${size}: Done is folded, no cards in it`, f0.kids === 0, JSON.stringify(f0))
    // Going in by Details' Inside list, which every size has (at 200% Done is below the map's fold).
    await sheet(p, size)
    await tap(p, size, p.locator('#details .inside button', { hasText: /^Done/ }))
    await p.waitForFunction(() => window.__zb.children('d:harbor').length > 0, null, { timeout: 5000 }).catch(() => {})
    await t.settle(p)
    const f1 = await p.evaluate(() => ({ kids: window.__zb.children('d:harbor').map(c => c.id), here: window.__zb.here().at(-1), said: window.__zbText().some(x => x.text.includes('1 item finished')) }))
    check(`done ${size}: going into Done unfolds its finished cards in place, its band still counting them`, f1.kids.includes('i:release-tues') && f1.here === 'd:harbor' && f1.said, JSON.stringify(f1))
    await t.shot(p, `done-${size}-unfolded`)
    await p.context().close()

    // ---- Compare: a second product pinned beneath, one calendar; Exit returns to the same view
    p = await fresh(size, '?in=p:harbor')
    await sheet(p, size)
    const before = await p.evaluate(() => window.__zb.view())
    await tap(p, size, p.locator('#details [data-act="compare"]'))
    await p.waitForSelector('#compare', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(400)
    const c = await p.evaluate(() => ({ rows: [...document.querySelectorAll('#compare .cmp-product b')].map(b => b.textContent), cols: [...document.querySelectorAll('#compare .cmp-col')].map(x => x.textContent), cards: document.querySelectorAll('#compare .cmp-card').length,
      fits: (() => { const r = document.getElementById('compare')?.getBoundingClientRect(); return !!r && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 })() }))
    check(`compare ${size}: Compare pins a second product beneath, both under one calendar of columns`, c.rows.length === 2 && c.rows[0] === 'Harbor Notes' && c.cols[0] === 'This week' && c.cols.at(-1) === 'Later' && c.cards >= 4 && c.fits, JSON.stringify(c))
    await t.shot(p, `compare-${size}`)
    await p.keyboard.press('Escape'); await p.waitForTimeout(300)
    const after = await p.evaluate(() => window.__zb.view())
    check(`compare ${size}: Escape puts it away, the map exactly where it was`, !(await p.locator('#compare').count()) && JSON.stringify(after) === JSON.stringify(before), `${JSON.stringify(before)} then ${JSON.stringify(after)}`)
    await p.context().close()
  }

  // ---- Teaching: the first-visit line stays through unrelated keys; a lesson shows once, when its gesture is useful
  {
    const p = await fresh('d1440', '', null)
    const shown = () => p.evaluate(() => { const w = document.getElementById('welcome'); return { on: !!w && w.getClientRects().length > 0, text: w?.textContent ?? '', hint: !!w?.classList.contains('hint'), taught: localStorage.getItem('zb.taught') } })
    const a = await shown()
    await p.keyboard.press('Shift'); await p.mouse.click(5, 5); await p.waitForTimeout(200)
    const b = await shown()
    check('teach 1440: the first-visit line stays through an unrelated key and click', a.on && b.on && !b.hint, `${JSON.stringify(a)} ${JSON.stringify(b)}`)
    await p.locator('#welcome .teach-close').click(); await p.waitForTimeout(200)
    const c = await t.centre(p, 'p:harbor'); await p.mouse.click(c.x, c.y); await p.waitForTimeout(400)
    const d = await shown()
    check('teach 1440: selecting a card that can be gone into teaches how, once', d.on && d.hint && /Double-click/.test(d.text) && /Harbor Notes/.test(d.text), JSON.stringify(d))
    await t.shot(p, 'teach-d1440-go-in')
    await p.mouse.dblclick(c.x, c.y); await t.settle(p)
    const e = await shown()
    check('teach 1440: going in puts the lesson away for good', !e.on && JSON.parse(e.taught ?? '[]').includes('go-in'), JSON.stringify(e))
    await p.context().close()
  }

  // ---- Motion: travel to another product rises to show both, then descends
  {
    const p = await fresh('d1440', '?in=i:sync-queue')
    const z0 = await p.evaluate(() => window.__zb.zoom())
    await p.evaluate(() => { window.__zs = []; const tick = () => { window.__zs.push(window.__zb.zoom()); if (window.__zs.length < 120) requestAnimationFrame(tick) }; requestAnimationFrame(tick) })
    await p.keyboard.press('/'); await p.locator('#search input').fill('Elevation profile under'); await p.keyboard.press('Enter')
    await t.settle(p)
    const zs = await p.evaluate(() => window.__zs), z1 = await p.evaluate(() => window.__zb.zoom())
    const low = Math.min(...zs)
    check('motion 1440: travel to another product pulls back past both ends to show the geography, then descends', low < Math.min(z0, z1) * 0.7, `from ${z0.toFixed(3)} to ${z1.toFixed(3)}, lowest ${low.toFixed(3)}`)
    await p.context().close()
  }
  // ---- Reduced motion: an immediate jump, a short fade and the destination named
  {
    const ctx = await t.browser.newContext({ ...t.SIZES.d1440, reducedMotion: 'reduce' })
    await ctx.addInitScript(v => localStorage.setItem('zb.taught', v), TAUGHT)
    const p = await ctx.newPage(); await p.goto(`${t.BASE}/`); await p.waitForFunction(() => window.__zb?.ready()); await t.settle(p)
    await t.dive(p, 'p:harbor')
    const l = await p.evaluate(() => ({ label: document.getElementById('jump-label')?.textContent, on: !document.getElementById('jump-label')?.hidden }))
    check('motion 1440 reduced: going in is immediate and names where it went', l.on && l.label === 'Now in Harbor Notes', JSON.stringify(l))
    await t.shot(p, 'motion-d1440-reduced-label')
    await ctx.close()
  }
}
