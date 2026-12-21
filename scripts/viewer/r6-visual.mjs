// Astra 6.3 review 5, barrier 5 (flaws 6, 8, 9 and 11; ranked changes 7 and 13), word for word: "At 200%, make the
// recommended team and the existence of additional portfolio rows unmistakable. Provide a real complete overview. At
// 390 px, keep the initial replay return control fully visible. At ordinary product-to-epic zoom positions, preserve
// meaningful content without large empty intermediate regions." Plus: every commitment of an epic is named at its
// landing (flaw 9), and a neighbour cut to a sliver is a sign at the map's edge, not its band and columns (rank 13).
// At 1440, a 390 touch phone and 720 x 450 at device scale 2.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

/** The most a stretch of the map may run down with no word on it, at an ordinary zoom position inside a product, CSS px. */
const EMPTY_PX = 110

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })

  /** The map's clear room under the brief: its top (under the band, where it shows), its foot, its width. */
  const room = page => page.evaluate(() => {
    const c = document.getElementById('canvas').getBoundingClientRect(), band = document.getElementById('brief-band')
    const top = band && !band.hidden && !band.classList.contains('away') ? band.getBoundingClientRect().bottom - c.top : 0
    const over = ['modebar', 'minimap', 'zoomctl'].map(id => document.getElementById(id)).filter(e => e && e.offsetWidth && e.getBoundingClientRect().top < c.bottom && e.getBoundingClientRect().top > c.top + c.height / 2)
    const foot = Math.min(c.height, ...over.map(e => e.getBoundingClientRect().top - c.top))
    return { top, foot, w: c.width }
  })
  const products = page => page.evaluate(() => window.__zb.children('').map(p => ({ id: p.id, title: p.title, r: window.__zb.cardRect(p.id) })))
  const lead = page => page.evaluate(() => {
    const id = document.querySelector('#brief-band .bb-follow')?.getAttribute('data-node')
    if (!id) return null
    // The card under the portfolio holding it: its product.
    let p = id
    for (let q = window.__zbParent(p); q; q = window.__zbParent(p)) p = q
    return p
  })
  const fit = page => page.evaluate(() => { const b = document.getElementById('zoom-fit'); return { words: b.textContent, off: b.disabled, label: b.getAttribute('aria-label') } })
  const marker = page => page.evaluate(() => { const m = document.getElementById('more-below'); return !m || m.hidden ? null : { text: m.textContent, lead: m.classList.contains('lead'), r: m.getBoundingClientRect().toJSON() } })

  // ---- 200%: the recommended team and the rows below are unmistakable; Overview shows every team; Read teams comes back.
  {
    const page = await t.open('z200')
    const { top, foot, w } = await room(page), ps = await products(page), leadId = await lead(page)
    const below = ps.filter(p => p.r[1] + p.r[3] / 2 > foot)
    t.check('r6-visual z200: the portfolio reads by width, so some teams lie below the map at home', below.length > 0, `${below.length} of ${ps.length}`)
    const m = await marker(page)
    t.check('r6-visual z200: a marker at the map\'s foot says teams lie below, and how many', !!m && m.r.bottom <= 450 && m.r.right <= w + 1 && m.r.left >= -1 && (m.text.includes(String(below.length - 1)) || m.text.includes(String(below.length))), JSON.stringify(m))
    const leadP = ps.find(p => p.id === leadId)
    const leadSeen = !!leadP && leadP.r[1] >= top - 1 && leadP.r[1] + leadP.r[3] / 2 <= foot
    const leadName = leadP ? leadP.title.replace(/^Atlas /, '') : '?'
    t.check('r6-visual z200: the brief\'s recommended team is on the map, or named first and lit in the marker', !!leadP && (leadSeen || (!!m && m.lead && [leadName, leadP.title].some(n => m.text.replace(/^[^A-Za-z]+/, '').startsWith(n)))), JSON.stringify({ leadId, leadSeen, m }))
    if (m) {
      await page.locator('#more-below').click()
      await t.settle(page)
      const after = (await products(page)).find(p => p.id === (leadSeen ? below[0]?.id : leadId))
      t.check('r6-visual z200: the marker frames that team\'s row whole on the map, at the same zoom', !!after && after.r[1] >= top - 1 && after.r[1] + after.r[3] <= foot + 1, JSON.stringify(after?.r))
      t.check('r6-visual z200: the place is still the portfolio', (await t.here(page)).length === 1)
      await t.shot(page, 'r6-visual-z200-below')
      await page.locator('#crumbs button').first().click().catch(() => {})
      await page.goto(`${t.BASE}/`); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
    }
    const f = await fit(page)
    t.check('r6-visual z200: Fit is on at home and offers the Overview', !f.off && f.words === 'Overview', JSON.stringify(f))
    const z0 = await page.evaluate(() => window.__zb.zoom())
    await page.locator('#zoom-fit').click()
    await t.settle(page)
    const all = await products(page), r2 = await room(page)
    const out = all.filter(p => p.r[0] < -1 || p.r[0] + p.r[2] > r2.w + 1 || p.r[1] < r2.top - 1 || p.r[1] + p.r[3] > r2.foot + 1)
    t.check('r6-visual z200: the Overview shows every team whole under the brief', out.length === 0, out.map(p => `${p.id} ${p.r.map(Math.round)}`).join(' | '))
    const named = await page.evaluate(() => window.__zbText().filter(w => w.alpha > 0.5 && w.id.startsWith('p:') && ['title', 'tsticky'].includes(w.role)).map(w => w.id))
    const unnamed = all.filter(p => !named.includes(p.id))
    t.check('r6-visual z200: every team is named on the Overview', unnamed.length === 0, unnamed.map(p => p.id).join(', '))
    t.check('r6-visual z200: no marker on the Overview (nothing lies below)', !(await marker(page)))
    const f2 = await fit(page)
    t.check('r6-visual z200: on the Overview, Fit offers Read teams', !f2.off && f2.words === 'Read teams', JSON.stringify(f2))
    await t.shot(page, 'r6-visual-z200-overview')
    await page.locator('#zoom-fit').click()
    await t.settle(page)
    t.check('r6-visual z200: Read teams returns to the cards at reading size', Math.abs((await page.evaluate(() => window.__zb.zoom())) / z0 - 1) < 0.01 && (await fit(page)).words === 'Overview')
    await page.context().close()
  }
  // A desktop's portfolio is whole at home: Fit all stays off there and no marker shows.
  {
    const page = await t.open('d1440')
    const f = await fit(page)
    t.check('r6-visual d1440: at home Fit all is off, the portfolio whole', f.off && !/Overview|Read teams/.test(f.words), JSON.stringify(f))
    t.check('r6-visual d1440: no marker at home', !(await marker(page)))
    await page.context().close()
  }
  // A phone's portfolio reads by width too: its Fit offers the Overview, which shows every team whole.
  {
    const page = await t.open('p390')
    const f = await fit(page)
    t.check('r6-visual p390: Fit offers the Overview at home', !f.off && f.words === 'Overview', JSON.stringify(f))
    await page.locator('#zoom-fit').click()
    await t.settle(page)
    const all = await products(page), r = await room(page)
    const out = all.filter(p => p.r[0] < -1 || p.r[0] + p.r[2] > r.w + 1 || p.r[1] < -1 || p.r[1] + p.r[3] > r.foot + 1)
    t.check('r6-visual p390: the Overview shows every team whole', out.length === 0, out.map(p => p.id).join(', '))
    await t.shot(page, 'r6-visual-p390-overview')
    await page.context().close()
  }

  // ---- Replay's way out, whole from its first state (390), and at the other sizes too.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '?in=p:atlas-identity')
    if (size === 'd1440' && !(await page.locator('#log').isVisible())) await page.keyboard.press('i')
    if (size !== 'd1440') await page.locator('#modebar [data-pane="log"]').click()
    await page.waitForTimeout(300)
    await page.locator('#log li.pass button:has-text("Review on map")').first().click()
    await page.waitForFunction(() => document.querySelector('.replay-count')?.textContent?.startsWith('Before'))
    await page.waitForTimeout(400)
    const whole = () => page.evaluate(() => {
      const b = document.querySelector('#replay-bar .live-return').getBoundingClientRect(), bar = document.getElementById('replay-bar').getBoundingClientRect()
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      return { b: [b.left, b.right, b.top, b.bottom].map(Math.round), w: innerWidth, bar: [bar.left, bar.right].map(Math.round), top: !!hit?.closest('.live-return'), count: document.querySelector('.replay-count').textContent, shown: document.querySelector('.replay-count').innerText }
    })
    const s = await whole()
    t.check(`r6-visual ${size}: replay's opening Return to live is whole on screen and on top`, s.b[0] >= 0 && s.b[1] <= s.w && s.b[1] <= s.bar[1] && s.top, JSON.stringify(s))
    t.check(`r6-visual ${size}: replay's opening still says how many changes there are to play`, /\d+ (changes )?to play/.test(s.shown), s.shown)
    if (size === 'p390') await t.shot(page, 'r6-visual-p390-replay')
    await page.locator('#replay [data-act="last"]').click({ force: true }).catch(() => {})
    await page.waitForTimeout(600)
    const e = await whole()
    t.check(`r6-visual ${size}: at the last change Return to live is whole too`, e.b[0] >= 0 && e.b[1] <= e.w, JSON.stringify(e))
    await page.context().close()
  }

  // ---- Ordinary product-to-epic zoom positions: no large stretch of the map without a word.
  /** The tallest run down the map's room (under the crumbs, over its foot) crossing the product's part on the map with no word. */
  const emptiest = async (page, pid) => page.evaluate(([pid, top, foot]) => {
    const r = window.__zb.cardRect(`p:${pid}`), c = document.getElementById('canvas').getBoundingClientRect()
    const x0 = Math.max(0, r[0]), x1 = Math.min(c.width, r[0] + r[2])
    const lo = Math.max(top, r[1]), hi = Math.min(foot, r[1] + r[3])
    const ys = window.__zbText().filter(w => w.alpha > 0.5 && w.box[0] < x1 && w.box[0] + w.box[2] > x0 && w.box[1] + w.box[3] > lo && w.box[1] < hi).map(w => [Math.max(lo, w.box[1]), Math.min(hi, w.box[1] + w.box[3])]).sort((a, b) => a[0] - b[0])
    let at = lo, most = 0, where = lo
    for (const [a, b] of ys) { if (a - at > most) { most = a - at; where = at } at = Math.max(at, b) }
    if (hi - at > most) { most = hi - at; where = at }
    return { most: Math.round(most), where: Math.round(where), lo: Math.round(lo), hi: Math.round(hi) }
  }, [pid, 0, (await room(page)).foot])
  for (const size of Object.keys(t.SIZES)) {
    for (const pid of ['atlas-identity', 'atlas-payments']) {
      const ep = `i:${pid}:it-${pid.slice(6, 10)}-e1@week`
      const page = await t.open(size, `?in=p:${pid}`)
      for (let step = 1; step <= 3; step++) {
        const r = await page.evaluate(i => window.__zb.cardRect(i), ep), c = await page.locator('#canvas').boundingBox()
        if (!r || (await t.here(page)).at(-1) === ep) break
        const x = c.x + r[0] + r[2] * 0.45, y = c.y + r[1] + Math.min(r[3] * 0.4, 40)
        if (size === 'p390') {
          const cdp = await page.context().newCDPSession(page)
          for (let i = 0; i <= 10; i++) { const f = i / 10, d = 30 * f; await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: x - d, y: y - d, id: 1 }, { x: x + 20 + d, y: y + 20 + d, id: 2 }] }); await page.waitForTimeout(16) }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        } else { await page.mouse.move(x, y); await page.mouse.wheel(0, -240) }
        await page.waitForTimeout(500); await t.settle(page)
        const e = await emptiest(page, pid)
        t.check(`r6-visual ${size} ${pid} zoom step ${step} in (${(await t.here(page)).at(-1)}): no stretch of the product over ${EMPTY_PX} px without a word`, e.most <= EMPTY_PX, JSON.stringify(e))
        if (step === 1 && pid === 'atlas-identity') await t.shot(page, `r6-visual-${size}-mid`)
      }
      await page.context().close()
    }
  }

  // ---- A pinch out of a product a phone reads by width leaves it: it went back into the product, or a level deeper (This week).
  for (const [w, h] of [[390, 844], [320, 568]]) {
    for (const id of ['p:atlas-payments', 'p:harbor']) {
      const page = await t.open('p390', `?in=${id}`)
      await page.setViewportSize({ width: w, height: h })
      await t.settle(page)
      const cdp = await page.context().newCDPSession(page), from = (await t.here(page)).at(-1)
      const apart = d => [{ x: w / 2 - d / 2, y: 260, id: 1 }, { x: w / 2 + d / 2, y: 260, id: 2 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: apart(120) })
      for (let i = 1; i <= 30; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: apart(120 - 2 * i) }); await page.waitForTimeout(8) }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await page.waitForTimeout(500); await t.settle(page)
      const to = (await t.here(page)).at(-1)
      t.check(`r6-visual ${w} ${id}: a pinch to half its size goes out to the portfolio`, from === id && to === '', `${from} -> ${to || 'the portfolio'}`)
      await page.context().close()
    }
  }

  // ---- The whole epic at its landing: every open commitment of Passkeys first is named, its fourth too (flaw 9).
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '?in=i:atlas-identity:it-iden-e1@week')
    const names = await page.evaluate(() => {
      const c = document.getElementById('canvas').getBoundingClientRect(), shown = window.__zbText().filter(w => w.alpha > 0.5 && w.box[1] >= 0 && w.box[1] + w.box[3] <= c.height && w.box[0] >= 0 && w.box[0] + w.box[2] <= c.width).map(w => w.text.replace(/\n/g, ' ')).join(' | ')
      const all = ['', '@month', '@week'].flatMap(s => window.__zb.children(`i:atlas-identity:it-iden-e1${s}`)).map(k => k.title)
      return { all: [...new Set(all)], missing: [...new Set(all)].filter(n => !shown.includes(n) && !shown.includes(n.split(' ').slice(0, 2).join(' '))) }
    })
    t.check(`r6-visual ${size}: Passkeys first's landing names every one of its open commitments`, names.all.length >= 4 && names.missing.length === 0, JSON.stringify(names))
    if (size === 'd1440') {
      // The fourth, in This month, is named at its three siblings' size, with its summary under it (review 5, flaw 9).
      const w = await page.evaluate(() => {
        const ws = window.__zbText().filter(w => w.alpha > 0.5), kids = window.__zb.children('i:atlas-identity:it-iden-e1@week').map(k => k.id)
        return { three: ws.filter(w => ['title', 'otitle'].includes(w.role) && kids.includes(w.id)).map(w => Math.round(w.px)), fourth: ws.filter(w => w.role === 'ename').map(w => Math.round(w.px)), summary: ws.filter(w => w.role === 'esummary').map(w => w.text) }
      })
      t.check('r6-visual d1440: Passkeys first\'s fourth commitment is named as large as the other three, its summary under it', w.three.length >= 3 && w.fourth.length === 1 && Math.abs(w.fourth[0] - Math.min(...w.three)) <= 1 && w.summary.length === 1, JSON.stringify(w))
    }
    await t.shot(page, `r6-visual-${size}-epic`)
    await page.context().close()
  }
  // On a phone too: the card keeps the room its list needs at the size its own items are named at (18 px, listed at 15).
  for (const ep of ['i:atlas-identity:it-iden-e1', 'i:atlas-payments:it-paym-e1', 'i:atlas-partner-api:it-part-e1']) {
    const page = await t.open('p390', `?in=${ep}`)
    const w = await page.evaluate(() => {
      const ws = window.__zbText().filter(w => w.alpha > 0.5), kids = window.__zb.children(window.__zb.here().at(-1)).map(k => k.id)
      return { own: ws.filter(w => ['title', 'otitle'].includes(w.role) && kids.includes(w.id)).map(w => w.px), listed: ws.filter(w => w.role === 'ename').map(w => w.px) }
    })
    t.check(`r6-visual p390 ${ep}: its commitments in other horizons are named as large as its own`, w.own.length > 0 && w.listed.length > 0 && Math.min(...w.listed) >= Math.min(...w.own) - 0.1, JSON.stringify(w))
    await page.context().close()
  }

  // ---- An epic's landing draws no words over one another: its list of commitments in other horizons stays clear of the
  // next horizon's heading (Astra 6.3 review 6: 390 Payments drew Later over "Build currency conversion", 23 x 14 px).
  for (const size of Object.keys(t.SIZES)) {
    for (const ep of ['i:atlas-payments:it-paym-e1@week', 'i:atlas-payments:it-paym-e1', 'i:atlas-identity:it-iden-e1@week', 'i:atlas-identity:it-iden-e1']) {
      const page = await t.open(size, `?in=${ep}`)
      const s = await page.evaluate(() => {
        const c = document.getElementById('canvas').getBoundingClientRect()
        const ws = window.__zbText().filter(w => w.alpha > 0.1 && /^[ih]:/.test(w.id) && w.box[2] > 0 && w.box[0] < c.width && w.box[0] + w.box[2] > 0 && w.box[1] < c.height && w.box[1] + w.box[3] > 0)
        const hit = []
        for (let a = 0; a < ws.length; a++) for (let b = a + 1; b < ws.length; b++) {
          const [p, q] = [ws[a].box, ws[b].box], ox = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]), oy = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1])
          if (ox > 1 && oy > 1) hit.push(`${ws[a].role} "${ws[a].text}" x ${ws[b].role} "${ws[b].text}" ${Math.round(ox)}x${Math.round(oy)}`)
        }
        return { place: window.__zbPlace(), words: ws.length, elsewhere: ws.filter(w => w.role === 'ename').map(w => w.text), hit }
      })
      t.check(`r6-visual ${size} ${ep}: the place is the epic`, s.place.startsWith(ep.split('@')[0]), s.place)
      if (size === 'p390' && ep === 'i:atlas-payments:it-paym-e1@week') t.check('r6-visual p390 Payments epic: its body lists both commitments in This month', ['Roll out refund flow', 'Build currency conversion'].every(n => s.elsewhere.some(e => e.replace(/\n/g, ' ').startsWith(n.split(' ').slice(0, 2).join(' ')))), JSON.stringify(s.elsewhere))
      t.check(`r6-visual ${size} ${ep}: no two words of the epic, its commitments elsewhere and the horizons' headings overlap`, s.words > 0 && s.hit.length === 0, JSON.stringify(s))
      if (size === 'p390' && ep === 'i:atlas-payments:it-paym-e1@week') await t.shot(page, 'r6-visual-p390-paym-epic')
      await page.context().close()
    }
  }

  // ---- A neighbour cut to a sliver at the map's side is its sign, not its band and columns (rank 13).
  {
    const page = await t.open('d1440', '?in=p:atlas-payments')
    const s = await page.evaluate(() => {
      const c = document.getElementById('canvas').getBoundingClientRect()
      return window.__zb.children('').map(p => ({ id: p.id, r: window.__zb.cardRect(p.id) })).filter(p => p.id !== 'p:atlas-payments' && p.r[0] < c.width && p.r[0] + p.r[2] > 0 && p.r[1] < c.height && p.r[1] + p.r[3] > 0)
        .map(p => { const seen = Math.min(p.r[0] + p.r[2], c.width) - Math.max(p.r[0], 0); return { id: p.id, seen: Math.round(seen), w: Math.round(p.r[2]), inside: window.__zbInside(p.id), bands: window.__zbBands().filter(b => b.id === p.id || b.id.startsWith(`h:${p.id.slice(2)}:`)).length, named: window.__zbText().some(w => w.id === p.id && w.alpha > 0.5 && ['title', 'tsticky', 'htitle'].includes(w.role) && w.box[0] >= -1 && w.box[0] + w.box[2] <= c.width + 1) } })
    })
    const slivers = s.filter(p => p.seen < p.w * 0.35)
    t.check('r6-visual d1440 Payments: its landing has neighbours at the map\'s sides', slivers.length > 0, JSON.stringify(s))
    const bad = slivers.filter(p => p.inside > 0.02 || p.bands > 0 || !p.named)
    t.check('r6-visual d1440 Payments: each sliver neighbour is closed, named in the part that shows, no band or column drawn', bad.length === 0, JSON.stringify(bad))
    await t.shot(page, 'r6-visual-d1440-neighbours')
    await page.context().close()
  }
}
