// Evidence, round 5 (Astra 6.3 review 4: acceptance tests 3, 5 and 8; flaws 3, 6, 11 and 12; proposal E), at 1440, a
// 390 touch phone and 200%, on the 12-team program:
//  3. A quotation stays open while the groomer renames, moves and reverses the item it references, live through the API
//     and the event channel: the original words never change, the reference names the item as it is now, and the
//     reader keeps its line and its scroll.
//  5. Automate pick lists explains itself on one reading surface: its origin, the later timing change, the recorded
//     reason and where it is now, each human quotation once.
//  8. The last line of the largest story (Identity, Roadmap offsite) reads at once, and the last step of Identity's
//     18-change pass shows the commitment it changed and the relationship it added, the rest of the map receding.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const WH = 'atlas-warehouse-ops', IDN = 'atlas-identity'
const clean = s => (s ?? '').replace(/\s+/g, ' ').trim()

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE } })
  const state = pid => t.api(`/api/products/${pid}`)
  const wh = await state(WH)
  const picks = wh.items.find(i => i.title === 'Automate pick lists')
  const sprintEv = picks.evidence.find(e => /This sprint/.test(e.quote))
  const tap = (page, size, loc) => (size === 'p390' ? loc.tap() : loc.click())

  // ---- Test 5: Automate pick lists explains itself from one reading surface, each human quotation once ----
  const offsiteEv = picks.evidence.find(e => /Q1 2027/.test(e.quote))
  const words = ev => ev.quote.replace(/^[^:]+:\s*/, '')
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, `?in=i:${picks.productId}:${picks.id}`)
    // W on a keyboard; on the phone, Read as a page in Details' "Why this exists".
    if (size === 'p390') {
      await t.details(page)
      const read = page.locator('#details [data-act="why-page"]')
      await read.scrollIntoViewIfNeeded(); await read.tap()
    } else {
      await page.locator('#canvas').focus()
      await page.keyboard.press('w')
    }
    await page.waitForSelector('#item-page:not([hidden])', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(400)
    const v = await page.evaluate(([a, b]) => {
      const pg = document.getElementById('item-page'), main = document.querySelector('main').getBoundingClientRect(), r = pg.getBoundingClientRect()
      const text = s => (s?.textContent ?? '').replace(/\s+/g, ' ').trim()
      // Every place on screen a quotation's words are shown, page or not, that is not under the page.
      const shown = w => [...document.querySelectorAll('body *')].filter(e => e.children.length === 0 && e.textContent.includes(w) && e.getClientRects().length).filter(e => {
        const q = e.getBoundingClientRect(), at = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, q.left + 4)), Math.min(innerHeight - 1, Math.max(0, q.top + q.height / 2)))
        return pg.contains(e) || !pg.contains(at)
      }).length
      const dock = document.getElementById('dock').getBoundingClientRect()
      const under = (x, y) => pg.contains(document.elementFromPoint(x, y))
      return {
        covers: Math.abs(r.left - main.left) < 1 && Math.abs(r.right - main.right) < 1 && Math.abs(r.top - main.top) < 1 && Math.abs(r.bottom - main.bottom) < 1,
        dockUnder: dock.width < 1 || under(dock.left + dock.width / 2, dock.top + Math.min(dock.height / 2, 200)),
        title: text(pg.querySelector('#item-page-title')), state: text(pg.querySelector('[data-act="item-page-state"]')),
        timing: text(pg.querySelector('[data-act="timing"]')),
        moments: [...pg.querySelectorAll('ol.timeline > li')].map(l => l.classList.contains('said') ? `said ${l.querySelector('.said-line')?.textContent?.replace(/\D+/g, '')} ${text(l.querySelector('.said-reads'))}` : l.classList.contains('step') ? `step ${text(l.querySelector('.step-what'))}` : `now ${text(l.querySelector('.step-what'))}`),
        needs: text(pg.querySelector('[data-act="item-page-needs"]')), releases: text(pg.querySelector('[data-act="item-page-releases"]')),
        origin: shown(a), later: shown(b), disagree: document.body.innerText.includes('They disagree'),
        focus: document.activeElement?.id,
      }
    }, [words(offsiteEv).slice(0, 30), words(sprintEv).slice(0, 30)])
    t.check(`r5-evidence ${size} test 5: the item's page covers the map and the inspector, one surface`, v.covers && v.dockUnder && v.focus === 'item-page-title', JSON.stringify({ covers: v.covers, dock: v.dockUnder, focus: v.focus }))
    t.check(`r5-evidence ${size} test 5: it says what the item is and its present state`, v.title === 'Automate pick lists' && v.state === 'Waiting on 1' && /Design slotting/.test(v.needs) && /Harden cycle counts for APAC/.test(v.releases) && v.moments.at(-1) === 'now In This week', JSON.stringify(v))
    t.check(`r5-evidence ${size} test 5: origin, later timing change and recorded action read as one line of time`,
      v.moments.length === 4 && v.moments[0] === `said ${offsiteEv.from} Said for Q1 2027` && v.moments[1] === `said ${sprintEv.from} Interpreted as This week, from “this sprint”` && v.moments[2] === 'step Created in This week', JSON.stringify(v.moments))
    t.check(`r5-evidence ${size} test 5: the timing change and the recorded reason are said plainly, not as a disagreement`,
      v.timing === 'The timing changed from Q1 2027 at Roadmap offsite (20 Nov) to This week at Sprint planning (30 Nov). Recorded for This week. The groomer’s explanation refers to Q1 2027.' && !v.disagree, v.timing)
    t.check(`r5-evidence ${size} test 5: each human quotation is on screen once`, v.origin === 1 && v.later === 1, `origin ${v.origin}, later ${v.later}`)
    await t.shot(page, `r5-evidence-${size}-item-page`)
    if (size !== 'p390') {
      await page.locator('#item-page').evaluate(e => { e.scrollTop = e.scrollHeight })
      await t.shot(page, `r5-evidence-${size}-item-page-end`)
    }
    // A quote opens the reader over the page; Escape closes the reader first, then the page, back to the item selected.
    await tap(page, size, page.locator(`#item-page button.quote[data-lines="${sprintEv.from}-${sprintEv.to}"]`))
    await page.waitForSelector('#reader:not([hidden])', { timeout: 5000 }).catch(() => {})
    const reading = await page.evaluate(() => !document.getElementById('reader').hidden && !document.getElementById('item-page').hidden && window.__zb.selected())
    await page.keyboard.press('Escape'); await page.waitForTimeout(250)
    const back = await page.evaluate(() => document.getElementById('reader').hidden && !document.getElementById('item-page').hidden && window.__zb.selected())
    await page.keyboard.press('Escape'); await page.waitForTimeout(250)
    const gone = await page.evaluate(() => ({ page: document.getElementById('item-page').hidden, sel: window.__zb.selected() }))
    t.check(`r5-evidence ${size} test 5: a quote reads over the page; Escape closes the reader, then the page, the item still selected`, reading && back && gone.page && gone.sel === `i:${picks.productId}:${picks.id}`, JSON.stringify({ reading, back, gone }))
    await page.context().close()
  }

  // ---- Test 3: an open quotation follows the item it references, live ----
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, `?in=i:${picks.productId}:${picks.id}`)
    await t.details(page)
    const quote = page.locator(`#details button.quote[data-lines="${sprintEv.from}-${sprintEv.to}"]`).first()
    await quote.scrollIntoViewIfNeeded()
    await tap(page, size, quote)
    await page.waitForSelector('#reader:not([hidden]) .refs', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(400)
    const read = () => page.evaluate(n => {
      const lines = document.querySelector('#reader .lines'), li = document.getElementById(`line-${n}`)
      const refs = [...(li?.querySelectorAll('.ref') ?? [])].map(r => ({ title: r.querySelector('.ref-title')?.textContent, where: r.querySelector('.ref-where')?.textContent }))
      return { open: !document.getElementById('reader').hidden, text: li?.querySelector('.line-text')?.textContent, picked: document.querySelector('#reader li.picked')?.id ?? null, scroll: lines?.scrollTop ?? -1, top: Math.round(li?.getBoundingClientRect().top ?? -1), refs }
    }, sprintEv.from)
    const before = await read()
    t.check(`r5-evidence ${size} test 3: the quotation opens at line ${sprintEv.from}, picked, naming the item`, before.open && before.picked === `line-${sprintEv.from}` && before.refs.some(r => r.title === 'Automate pick lists'), JSON.stringify(before))
    // Scrolled a little by the reader, as a person reading on would: the position must survive the live changes.
    await page.evaluate(() => { const l = document.querySelector('#reader .lines'); l.scrollTop = Math.max(0, l.scrollTop - 12) })
    const held = await read()
    const renamed = `Automate pick lists by zone ${size}`
    const c1 = await t.post(WH, { actor: 'groomer', runId: `r5-live-${size}`, reason: 'The sprint names the zones', ops: [{ op: 'item.update', id: picks.id, before: { title: 'Automate pick lists' }, after: { title: renamed } }] })
    await page.waitForFunction(n => [...document.querySelectorAll(`#line-${n} .ref-title`)].some(e => e.textContent?.includes(' by zone ')), sprintEv.from, { timeout: 5000 }).catch(() => {})
    const r1 = await read()
    t.check(`r5-evidence ${size} test 3: a live rename shows in the open reader's reference, which glows once`, r1.refs.some(r => r.title === renamed) && await page.locator(`#line-${sprintEv.from} .ref.renewed`).count() === 1, JSON.stringify(r1.refs))
    t.check(`r5-evidence ${size} test 3: the original words are untouched`, r1.text === before.text && /This sprint I take automate pick lists/.test(r1.text ?? ''), r1.text)
    t.check(`r5-evidence ${size} test 3: after the rename the reader keeps its line and scroll`, r1.open && r1.picked === held.picked && Math.abs(r1.scroll - held.scroll) <= 1 && Math.abs(r1.top - held.top) <= 1, `${JSON.stringify(held)} → ${JSON.stringify(r1)}`)
    const now = (await state(WH)).items.find(i => i.id === picks.id)
    const c2 = await t.post(WH, { actor: 'groomer', runId: `r5-live-${size}`, reason: 'Pushed out a month', ops: [{ op: 'item.update', id: picks.id, before: { horizon: now.horizon, rank: now.rank }, after: { horizon: 'month', rank: now.rank } }] })
    await page.waitForFunction(n => [...document.querySelectorAll(`#line-${n} .ref-where`)].some(e => /This month/.test(e.textContent ?? '')), sprintEv.from, { timeout: 5000 }).catch(() => {})
    const r2 = await read()
    t.check(`r5-evidence ${size} test 3: a live move shows where the item is now`, r2.refs.some(r => r.title === renamed && /This month/.test(r.where ?? '')), JSON.stringify(r2.refs))
    t.check(`r5-evidence ${size} test 3: after the move the reader keeps its line and scroll`, r2.open && r2.picked === held.picked && Math.abs(r2.scroll - held.scroll) <= 1 && Math.abs(r2.top - held.top) <= 1, JSON.stringify(r2))
    await t.shot(page, `r5-evidence-${size}-live-moved`)
    await t.api(`/api/products/${WH}/changes/${c2.seq}/undo`, { method: 'POST' })
    await t.api(`/api/products/${WH}/changes/${c1.seq}/undo`, { method: 'POST' })
    await page.waitForFunction(n => [...document.querySelectorAll(`#line-${n} .ref-title`)].some(e => e.textContent === 'Automate pick lists'), sprintEv.from, { timeout: 5000 }).catch(() => {})
    const r3 = await read()
    t.check(`r5-evidence ${size} test 3: reversed, the reference reads as it was`, r3.refs.some(r => r.title === 'Automate pick lists' && /This week/.test(r.where ?? '')), JSON.stringify(r3.refs))
    t.check(`r5-evidence ${size} test 3: reversed, the reader still keeps its line, scroll and words`, r3.open && r3.picked === held.picked && Math.abs(r3.scroll - held.scroll) <= 1 && r3.text === before.text, JSON.stringify(r3))
    await page.context().close()
  }

  // ---- Test 8, first half: jump straight to the last line of the largest story and read it ----
  const idn = await state(IDN)
  const offsite = idn.sources.find(s => s.title === 'Roadmap offsite, 20 Nov')
  for (const size of Object.keys(t.SIZES)) {
    for (const still of [false, true]) {
      const page = await t.open(size, `?in=p:${IDN}`)
      if (still) await page.emulateMedia({ reducedMotion: 'reduce' })
      await t.details(page)
      const open = page.locator(`#details [data-act="story"][data-source="${offsite.id}"]`)
      await page.waitForTimeout(400)
      await tap(page, size, open)
      await page.waitForSelector('#story:not([hidden]) .story-line', { timeout: 5000 })
      const arrival = await page.evaluate(() => [...document.querySelectorAll('#story .story-line')].map(l => getComputedStyle(l).animationName))
      // At once, as Astra did: the last row scrolled into view the moment the story is up, then read 120 ms later.
      await page.evaluate(() => [...document.querySelectorAll('#story .story-line')].at(-1).scrollIntoView({ block: 'end' }))
      await page.waitForTimeout(120)
      const seen = await page.evaluate(() => {
        const story = document.getElementById('story'), box = story.getBoundingClientRect()
        const shown = [...story.querySelectorAll('.story-line')].filter(l => { const r = l.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom })
        const op = e => Number(getComputedStyle(e).opacity)
        return { rows: story.querySelectorAll('.story-line').length, shown: shown.length, faint: (op(story) < 0.99 ? 1 : 0) + shown.filter(l => op(l) < 0.99 || op(l.querySelector('.story-became')) < 0.99).length, last: shown.at(-1)?.querySelector('.story-words')?.textContent }
      })
      const label = still ? 'with reduced motion' : 'with motion'
      t.check(`r5-evidence ${size} test 8: Identity's offsite story is the largest, 48 rows`, seen.rows === 48, `${seen.rows}`)
      t.check(`r5-evidence ${size} test 8 ${label}: jumped to its end, every row in sight reads at once`, seen.shown > 0 && seen.faint === 0 && !!seen.last, JSON.stringify(seen))
      t.check(`r5-evidence ${size} test 8 ${label}: ${still ? 'nothing moves' : 'only the first screenful arrives in turn'}`,
        still ? arrival.every(a => a === 'none') : arrival.slice(0, 6).every(a => a === 'story-line-in') && arrival.slice(6).every(a => a === 'none'), arrival.slice(0, 8).join())
      if (!still) {
        await t.shot(page, `r5-evidence-${size}-story-end`)
        // Test 8, flaw 12: the pass's last step (a dependency made) read from the map itself: the changed item drawn as
        // itself and selected inside the map's room, not only the epic, quarter or product that holds it.
        await tap(page, size, page.locator('#story [data-act="story-review"]'))
        await page.waitForSelector('#replay:not([hidden])', { timeout: 8000 })
        await page.waitForTimeout(800)
        // To its last step, as Astra did (the playhead to its end: the deck's own |> is folded away on a phone).
        await page.locator('#replay [data-act="playhead"]').evaluate(r => { r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })) })
        const last = idn.changes.filter(c => c.runId === 'seed').at(-1), item = `i:${IDN}:${last.ops[0].id}`
        await page.waitForFunction(id => window.__zb.drawn(id) && window.__zb.settled(), item, { timeout: 8000 }).catch(() => {})
        await page.waitForTimeout(300)
        const f = await page.evaluate(id => {
          const r = window.__zb.cardRect(id), stage = document.getElementById('stage').getBoundingClientRect()
          const deck = document.getElementById('replay').getBoundingClientRect(), bar = document.getElementById('replay-bar')?.getBoundingClientRect()
          const room = { l: stage.left, t: bar ? bar.bottom : stage.top, r: deck.left > stage.left + 100 ? deck.left : stage.right, b: deck.left > stage.left + 100 ? stage.bottom : deck.top }
          const inRoom = !!r && r[0] >= room.l - 1 && r[1] >= room.t - 1 && r[0] + r[2] <= room.r + 1 && r[1] + r[3] <= room.b + 1
          return { sel: window.__zb.selected(), drawn: window.__zb.drawn(id), inRoom, w: r ? Math.round(r[2]) : 0 }
        }, item)
        t.check(`r5-evidence ${size} test 8: the last step's changed item is the map's selection, drawn as itself in the room`, f.sel === item && f.drawn && f.inRoom && f.w >= 60, JSON.stringify(f))
        await t.shot(page, `r5-evidence-${size}-replay-last`)
      }
      await page.context().close()
    }
  }
}
