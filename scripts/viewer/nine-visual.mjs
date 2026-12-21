// One semantic visual system (Astra 6.3 review 3: rank 4, rank 5's map, rank 9, flaws 5, 6 and 12, barriers 3 to 5), at
// 1440, a 390 touch phone and 200%, on the fixture's three products and the Atlas program's first nine teams (twelve
// products), then a thirteenth. What is measured: no two words of a product's face share a place at 12 and 13 products;
// the first-visit line never lies over a product's name; every word on the map at every wheel step into a product is
// within the screen type scale (fonts.ts TYPE) and over its floor; no word under BREAK_LETTERS letters is broken over two
// lines; the best move is drawn into the portfolio; and going into an epic shows the rest of it from its other horizons.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const BREAK_LETTERS = 12
const overlap = (a, b) => a[0] < b[0] + b[2] - 0.5 && b[0] < a[0] + a[2] - 0.5 && a[1] < b[1] + b[3] - 0.5 && b[1] < a[1] + a[3] - 0.5

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs', '--teams', '9'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })
  const count = async () => (await t.api('/api/products')).length
  t.check('nine-visual: the fixture and nine teams make twelve products', (await count()) === 12, String(await count()))

  /** Every word on the map now, at rest, as the renderer drew it. */
  const words = page => page.evaluate(() => window.__zbText().filter(l => l.alpha > 0.5))
  /** Pairs of words of one product's closed face that share a place. */
  const faceClashes = ws => {
    const out = []
    const mine = ws.filter(w => w.id.startsWith('p:'))
    for (let a = 0; a < mine.length; a++) for (let b = a + 1; b < mine.length; b++) if (mine[a].id === mine[b].id && overlap(mine[a].box, mine[b].box)) out.push(`${mine[a].id}: "${mine[a].text}" x "${mine[b].text}"`)
    return out
  }
  /** Words broken over two lines with a hyphen whose whole word is shorter than BREAK_LETTERS letters. */
  const shortBreaks = ws => ws.flatMap(w => {
    const lines = w.text.split('\n'), out = []
    for (let k = 0; k + 1 < lines.length; k++) {
      const m = /(\p{L}+)-$/u.exec(lines[k]), n = /^(\p{L}+)/u.exec(lines[k + 1])
      if (m && n && [...(m[1] + n[1])].length < BREAK_LETTERS) out.push(`${m[1]}-${n[1]}`)
    }
    return out
  })
  /**
   * Words past the screen type scale: a band heading over 30.5 px, a closed item's or epic's name over 20.5, a closed
   * column's ("Q1 2027") over 24.5, a year or "Now" over 24.5.
   */
  const oversize = ws => ws.filter(w => (w.role === 'htitle' && w.px > 30.5) || (w.role === 'title' && w.px > (w.id.startsWith('i:') ? 20.5 : 24.5) && !w.id.startsWith('p:')) || (w.role.startsWith('axis') && w.px > 24.5) || w.px > 36).map(w => `${w.role} "${w.text.slice(0, 24)}" ${w.px.toFixed(1)}`)
  const underFloor = ws => ws.filter(w => w.px < w.floor - 0.05).map(w => `${w.role} "${w.text.slice(0, 24)}" ${w.px.toFixed(1)} < ${w.floor}`)

  for (const n of [12, 13]) {
    if (n === 13) await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Atlas Departures', vision: 'Every departure leaves on time with what it promised.' }) })
    for (const size of Object.keys(t.SIZES)) {
      const page = await t.open(size)
      const ws = await words(page)
      const names = ws.filter(w => w.role === 'title' && w.id.startsWith('p:'))
      const onMap = await page.evaluate(() => window.__zb.children('').filter(c => { const r = window.__zb.cardRect(c.id); return r[1] >= 0 && r[1] + r[3] <= document.getElementById('canvas').getBoundingClientRect().height }).length)
      t.check(`nine-visual ${size} ${n} products: every product wholly on the map is named`, names.length >= onMap && onMap > 0, `${names.length} names, ${onMap} on the map`)
      const clash = faceClashes(ws)
      t.check(`nine-visual ${size} ${n} products: no two words of a product's face share a place`, clash.length === 0, clash.slice(0, 3).join(' | '))
      const small = ws.filter(w => w.id.startsWith('p:') && w.px < 10 - 0.05)
      t.check(`nine-visual ${size} ${n} products: every word of a product's face is 10 px or more`, small.length === 0, small.slice(0, 3).map(w => `${w.text}@${w.px.toFixed(1)}`).join())
      const bars = await page.evaluate(() => window.__zbBars().filter(b => b.id.startsWith('p:')).length)
      t.check(`nine-visual ${size} ${n} products: the portfolio draws no lifetime progress bars`, bars === 0, String(bars))
      if (n === 12) {
        // The best move in the geography: its product says what it frees, each product it frees work in says how much.
        const frees = ws.filter(w => w.role === 'frees'), could = ws.filter(w => w.role === 'could')
        const head = await page.evaluate(() => document.querySelector('.bb-head, .brief-head')?.textContent ?? '')
        t.check(`nine-visual ${size}: the best move's product says what finishing it frees`, frees.length === 1 && /would free \d|Would free \d/.test(frees[0].text), frees.map(f => `${f.id} ${f.text}`).join())
        // By name where one commitment could start and the line holds it (Astra 6.3 review 4, proposal A), else how many.
        t.check(`nine-visual ${size}: the products it frees work in say what would become ready, as a forecast (review 5, flaw 4)`, could.length >= 1 && could.every(c => / would (?:become|be) ready$/.test(c.text)), could.map(c => `${c.id} ${c.text}`).join())
        // The same move: the brief names the product that says it frees work and each product that says some could start;
        // where the card has room for the move's title it is the brief's (on a narrow card the phrase is "Would free 2").
        const nameOf = id => ws.find(w => w.id === id && w.role === 'title')?.text.replace(/\n/g, ' ') ?? id
        const unnamed = [...frees, ...could].map(w => nameOf(w.id)).filter(nm => !head.includes(nm))
        const title = frees[0]?.text.replace(/ would free \d+$/, '').replace(/…$/, '')
        if (head) t.check(`nine-visual ${size}: the map and the brief name the same move`, frees.length === 1 && unnamed.length === 0 && (/^Would free \d+$/.test(frees[0].text) || head.includes(title)), `${head} / ${frees[0]?.text} / not in the brief: ${unnamed.join()}`)
      }
      await t.shot(page, `nine-visual-${size}-${n}`)
      await page.context().close()

      // A first visit: the first-visit line lies over no product's name (flaw 6).
      const ctx = await t.browser.newContext(t.SIZES[size])
      await ctx.addInitScript(() => { if (!localStorage.getItem('zb.pane')) localStorage.setItem('zb.pane', 'map') })
      const fresh = await ctx.newPage()
      fresh.on('pageerror', e => t.errors.push(`${size}: ${e.message}`))
      await fresh.goto(`${t.BASE}/`)
      await fresh.waitForFunction(() => window.__zb?.ready())
      await t.settle(fresh)
      const lesson = await fresh.evaluate(() => {
        const w = document.getElementById('welcome'), c = document.getElementById('canvas').getBoundingClientRect(), r = w.getBoundingClientRect()
        return { shown: w.getClientRects().length > 0, box: [r.left - c.left, r.top - c.top, r.width, r.height] }
      })
      const fw = await words(fresh), hit = fw.filter(w => w.id.startsWith('p:') && w.role === 'title' && overlap(w.box, lesson.box)).map(w => w.text)
      t.check(`nine-visual ${size} ${n} products: the first-visit line lies over no product's name`, !lesson.shown || hit.length === 0, `${JSON.stringify(lesson)} over ${hit.join()}`)
      if (size === 'd1440') t.check(`nine-visual ${size} ${n} products: the first-visit line shows at 1440`, lesson.shown)
      await t.shot(fresh, `nine-visual-${size}-${n}-first`)
      await ctx.close()
    }
  }

  // A wheel into a product: at every step at rest, every word within the type scale and over its floor (flaw 12).
  for (const size of ['d1440', 'z200']) {
    const page = await t.open(size, '?in=p:atlas-identity')
    const ws0 = await words(page)
    for (let step = 0; step <= 6; step++) {
      if (step) {
        const c = await t.centre(page, 'i:atlas-identity:it-iden-e1')
        await page.mouse.move(c.x, c.y)
        for (let k = 0; k < 2; k++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(50) }
        await t.settle(page)
      }
      const ws = step ? await words(page) : ws0
      const big = oversize(ws), low = underFloor(ws), br = shortBreaks(ws)
      t.check(`nine-visual ${size} wheel step ${step}: no word past the screen type scale`, big.length === 0, big.slice(0, 3).join(' | '))
      t.check(`nine-visual ${size} wheel step ${step}: no word under its floor`, low.length === 0, low.slice(0, 3).join(' | '))
      t.check(`nine-visual ${size} wheel step ${step}: no word under ${BREAK_LETTERS} letters broken over two lines`, br.length === 0, br.join())
      if (step === 3) await t.shot(page, `nine-visual-${size}-wheel`)
    }
    await page.context().close()
  }

  // Every product's landing at every size: no short word broken, nothing past the scale (flaw 12's "everyw-here").
  for (const size of Object.keys(t.SIZES)) {
    for (const id of ['p:atlas-identity', 'p:atlas-payments', 'p:harbor']) {
      const page = await t.open(size, `?in=${id}`)
      const ws = await words(page), br = shortBreaks(ws), big = oversize(ws)
      t.check(`nine-visual ${size} ${id}: no word under ${BREAK_LETTERS} letters broken over two lines`, br.length === 0, br.join())
      t.check(`nine-visual ${size} ${id}: no word past the screen type scale`, big.length === 0, big.slice(0, 3).join(' | '))
      await page.context().close()
    }
  }

  // A folded epic past its name and summary names its items, set on its bar: no blank of more than 42 px between its words
  // and its bar (legacy R11 F1: 390 Harbor This month "Search that finds things" 67 px, Payments Q3 52 px over a list).
  for (const size of Object.keys(t.SIZES)) {
    for (const q of ['?in=p:harbor', '?in=h:harbor:month', '?in=p:atlas-payments']) {
      const page = await t.open(size, q)
      const gaps = await page.evaluate(() => {
        const s = document.querySelector('#stage').getBoundingClientRect(), words = window.__zbText().filter(l => l.alpha > 0.5), bars = window.__zbBars()
        return window.__zbCards().filter(c => c.id.startsWith('i:') && window.__zb.children(c.id).length > 0 && window.__zbInside(c.id) <= 0.02 && c.box[1] >= 0 && c.box[1] + c.box[3] <= s.height).flatMap(c => {
          const own = words.filter(w => w.id === c.id && ['title', 'summary', 'list'].includes(w.role)), bar = bars.find(b => b.id === c.id)?.box
          if (!own.length || !bar) return []
          const gap = bar[1] - Math.max(...own.map(w => w.box[1] + w.box[3]))
          return gap > 42 ? [`${c.id} ${Math.round(gap)} px`] : []
        })
      })
      t.check(`nine-visual ${size} ${q}: every folded epic's words end within 42 px over its bar`, gaps.length === 0, gaps.join(' | '))
      await page.context().close()
    }
  }
  // A link's "+1 link" in its card's corner keeps off its card's name, on the foot row where that has room (legacy C1: 200%
  // Sync epic, "+1 link" inside "Persist the unsent edit queue to disk"'s name once its summary was drawn).
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '?in=i:harbor:e-sync&at=i:harbor:e-sync')
    const on = await page.evaluate(() => {
      const ws = window.__zbText().filter(l => l.alpha > 0.5), hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
      return ws.filter(w => w.role === 'chip').flatMap(c => ws.filter(w => w.role !== 'chip' && hit(c.box, w.box)).map(w => `"${c.text}" on ${w.id} ${w.role}`))
    })
    t.check(`nine-visual ${size} Sync epic: no link chip lies on a card's words`, on.length === 0, on.join(' | '))
    await page.context().close()
  }

  // The whole epic on entry (rank 9): Passkeys first in This week lists its This month item in its body.
  for (const size of Object.keys(t.SIZES)) {
    const kids = await (async () => { const p = await t.open(size, '?in=i:atlas-identity:it-iden-e1'); const k = await p.evaluate(() => window.__zb.children('i:atlas-identity:it-iden-e1').map(c => c.id)); await p.context().close(); return k })()
    const page = await t.open(size, '?in=i:atlas-identity:it-iden-e1@week')
    const spread = await page.evaluate(() => window.__zb.children('i:atlas-identity:it-iden-e1@week').map(c => c.id))
    const ws = await words(page), heads = ws.filter(w => w.role === 'ehead').map(w => w.text), rows = ws.filter(w => w.role === 'ename')
    if (size === 'd1440') {
      t.check(`nine-visual ${size}: going into an epic in This week heads the rest of it with its horizon`, heads.some(h => /^This month · \d+$/.test(h)), heads.join())
      t.check(`nine-visual ${size}: and lists every item it holds there by name`, kids.length > 0 && kids.every(k => rows.some(r => r.id === k)), `${rows.map(r => r.id).join()} of ${kids.join()} (here ${spread.join()})`)
      const hit = rows.find(r => kids.includes(r.id))
      if (hit) {
        const box = await page.locator('#canvas').boundingBox()
        await page.mouse.click(box.x + hit.box[0] + 4, box.y + hit.box[1] + hit.box[3] / 2)
        await t.settle(page)
        t.check(`nine-visual ${size}: a row there selects that item on its own card`, (await page.evaluate(() => window.__zb.selected())) === hit.id, await page.evaluate(() => window.__zb.selected()))
      }
    } else {
      // A phone's or 200% epic has no body to spare: its foot names the other horizon, and nothing is drawn over its cards.
      const cards = await page.evaluate(ids => ids.map(i => window.__zb.cardRect(i)), spread)
      const over = rows.filter(r => cards.some(c => c && overlap(c, r.box)))
      t.check(`nine-visual ${size}: the rest of the epic is never drawn over its cards`, over.length === 0, over.map(r => r.text).join())
    }
    await t.shot(page, `nine-visual-${size}-epic`)
    await page.context().close()
  }
}
