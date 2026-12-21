// What opens up? (Astra 6.3 review 2: big idea I, proposal D, ranks 4 and 12), as the demonstration that would earn the 9
// plays it on the seeded Atlas program, at 1440, 390 touch and 200%:
//   2. preview finishing Design slotting (Warehouse Ops): three commitments in three teams become ready;
//   3. select the commitment still locked and see why it must still wait;
//   4. open the meeting sentence that justified the upstream work;
//   5. find another commitment that meeting shaped, and go to it on the map;
//   7. complete the blocker: the forecast becomes what is, in place; Undo turns it back.
// And rank 12: the brief's chain across teams is that composition, item by item, never numbered stops on products.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const WH = 'atlas-warehouse-ops', DESIGN = 'i:atlas-warehouse-ops:it-ware-1-1'
const READY = ['Automate pick lists', 'Automate push permissions', 'Pilot webhooks']
const LOCKED = 'Harden cycle counts for APAC'

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })
  const opens = page => page.evaluate(() => window.__zb.opens())
  const wait = (page, ms = 700) => page.waitForTimeout(ms).then(() => t.settle(page))
  const text = (page, css) => page.locator(css).innerText().then(s => s.replace(/\s+/g, ' ').trim())
  // Whether element `css` is whole inside the window and not under another layer: a person can see and press it.
  const seen = (page, css) => page.evaluate(sel => [...document.querySelectorAll(sel)].map(el => {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 14)
    const top = document.elementFromPoint(x, y)
    return r.width > 0 && r.top >= 0 && r.left >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && !!top && (el === top || el.contains(top))
  }), css)
  // In one step on the element found then: Details may draw itself again while the desktop's inspector settles beside the map.
  const scrollTo = (page, css) => page.locator(css).first().evaluate(el => el.scrollIntoView({ block: 'nearest' }))
  const shot = (page, size, step) => t.shot(page, `opens-${size}-${step}`)

  for (const size of Object.keys(t.SIZES)) {
    const phone = size === 'p390'
    // 2. Design slotting selected; Details says what finishing it releases, and opens the composition.
    const page = await t.open(size, `?in=h:${WH}:week&at=${DESIGN}`)
    const here = await t.here(page)
    await t.details(page); await t.settle(page)
    const line = await text(page, '#details [data-act="opens"]')
    t.check(`opens ${size} step 2: Details says what finishing Design slotting releases`, /^If it is finished, three would become ready · 8 downstream What opens up\? →$/.test(line), line)
    await scrollTo(page, '#details [data-act="opens"]')
    await page.locator('#details [data-act="opens"]').click()
    await wait(page)
    const on = await opens(page)
    const scene = await page.evaluate(() => document.documentElement.dataset.scene ?? 'map')
    t.check(`opens ${size} step 2: What opens up? opens on Design slotting, as the route scene`, on?.node === DESIGN && scene === 'route', JSON.stringify({ on, scene }))
    const ready = await page.evaluate(() => [...document.querySelectorAll('.opens-card[data-fate="ready"]')].map(c => ({ title: c.querySelector('.opens-card-title').textContent, team: c.querySelector('.opens-team-name').textContent, fate: c.querySelector('.opens-fate').textContent, filled: !!c.querySelector('.opens-tick.filled') })))
    t.check(`opens ${size} step 2: three commitments in three teams are ready if it is finished, hollow ticks`, ready.map(r => r.title).join() === READY.join() && new Set(ready.map(r => r.team)).size === 3
      && ready.every(r => r.fate === 'Would become ready' && !r.filled), JSON.stringify(ready))
    const verdict = await text(page, '[data-act="opens-verdict"]')
    t.check(`opens ${size} step 2: the verdict names the release by team and what still waits`, verdict.startsWith('If Design slotting is finished, three commitments would become ready, in Atlas Warehouse Ops, Atlas Mobile and Atlas Partner API.') && verdict.includes(`${LOCKED} still waits on Automate pick lists.`), verdict)
    const tally = await text(page, '[data-act="opens-tally"]')
    const counted = await page.evaluate(() => ({ cards: document.querySelectorAll('.opens-card[data-fate="ready"], .opens-card[data-fate="waiting"]').length, commitments: document.querySelectorAll('.opens-card.commitment:not(.up)').length }))
    t.check(`opens ${size} step 2: the tally states its populations and reconciles with the cards drawn (3 of 4 near-term commitments, 4 later roadmap items, 8 cards)`, tally === '3 of 4 near-term commitments would become ready 4 later roadmap items also wait on it' && counted.cards === 8 && counted.commitments === 4, `${tally} | ${JSON.stringify(counted)}`)
    t.check(`opens ${size} step 2: the map under it did not move`, (await t.here(page)).join() === here.join(), (await t.here(page)).join())
    // A short window reads the item and its sentence first (r5-continuity, Astra review 4 flaw 9): the release is under it.
    if (size === 'z200') await scrollTo(page, '.opens-tier[data-tier="1"]')
    const heroes = await seen(page, '.opens-card[data-fate="ready"]')
    t.check(`opens ${size} step 2: the three released commitments are in sight together, nothing over them`, heroes.length === 3 && heroes.every(Boolean), JSON.stringify(heroes))
    t.check(`opens ${size} step 2: Mark done is in sight`, (await seen(page, '[data-act="opens-done"]')).every(Boolean))
    await shot(page, size, '2-preview')

    // 3. The commitment still locked: why it must still wait, down to the work that releases it, and the link as recorded.
    const locked = page.locator('.opens-card[data-fate="waiting"].commitment')
    t.check(`opens ${size} step 3: one commitment stays locked: ${LOCKED}`, (await locked.count()) === 1 && (await locked.locator('.opens-card-title').innerText()) === LOCKED && (await locked.locator('.opens-fate').innerText()) === 'Still waits on Automate pick lists')
    await locked.scrollIntoViewIfNeeded()
    await locked.click()
    await page.waitForTimeout(400)
    // Its words as written (innerText would give the label in the capitals CSS draws it in).
    const why = (await page.locator('[data-act="opens-why"]').textContent()).replace(/\s+/g, ' ').trim()
    t.check(`opens ${size} step 3: selecting it says why it must still wait`, why.includes(`${LOCKED} still waits on Automate pick lists, which would become ready the moment Design slotting is finished.`) && /Linked by the groomer \d+ \w+ · “Q1 2027 from the roadmap offsite”/.test(why), why)
    const path = await page.evaluate(() => [...document.querySelectorAll('#opens .on-path .opens-card-title, #opens .opens-focal.on-path .opens-focal-title')].map(e => e.textContent))
    t.check(`opens ${size} step 3: its path back to Design slotting stands out, the rest recedes`, path.join() === ['Design slotting', 'Automate pick lists', LOCKED].join() || path.sort().join() === ['Automate pick lists', 'Design slotting', LOCKED].sort().join(), path.join())
    t.check(`opens ${size} step 3: the locked card and its reason are both in sight`, (await seen(page, '.opens-card.picked')).every(Boolean) && (await seen(page, '.opens-why-words')).every(Boolean))
    await shot(page, size, '3-why')

    // 4. The sentence that justified the upstream work, in its meeting.
    await page.locator('[data-act="opens-back"]').click()
    await page.waitForTimeout(300)
    const quote = page.locator('#opens [data-act="opens-evidence"]')
    await quote.scrollIntoViewIfNeeded()
    t.check(`opens ${size} step 4: Design slotting's own sentence is on its card`, (await quote.locator('.quote-text').innerText()) === 'This sprint I take design slotting.', await quote.innerText())
    await quote.click()
    await page.waitForTimeout(900)
    const cited = await page.evaluate(() => { const li = document.querySelector('#reader li.picked'); return li ? li.querySelector('.line-text').textContent : null })
    t.check(`opens ${size} step 4: the reader opens at that sentence, in Sprint planning`, (await page.locator('#reader').isVisible()) && /^\p{L}+: This sprint I take design slotting\.$/u.test(cited ?? '') && (await text(page, '#reader-title')).startsWith('Sprint planning'), cited)
    t.check(`opens ${size} step 4: the cited line is in sight`, (await seen(page, '#reader li.picked .line-text')).every(Boolean))
    await shot(page, size, '4-meeting')

    // 5. Another commitment the same meeting shaped: its line, what it supports, and to it on the map.
    const other = page.locator('#reader li.referenced', { hasText: 'This sprint I take automate pick lists.' })
    await other.scrollIntoViewIfNeeded()
    await other.locator('.line-text').click()
    await page.waitForTimeout(400)
    const refs = await text(page, '#reader li.picked .refs')
    t.check(`opens ${size} step 5: that meeting also shaped Automate pick lists, a This week commitment`, refs.includes('Automate pick lists') && refs.includes('Item · This week'), refs)
    await shot(page, size, '5-shaped')
    await page.locator('#reader li.picked [data-act="open-on-map"]').first().click()
    await wait(page, 1500)
    const after = await page.evaluate(() => ({ sel: window.__zb.selected(), opens: window.__zb.opens(), reader: !document.getElementById('reader').hidden }))
    const box = await page.evaluate(() => { const r = window.__zb.cardRect('i:atlas-warehouse-ops:it-ware-1-2'), s = document.getElementById('stage'); return r && { r, w: s.clientWidth, h: s.clientHeight } })
    t.check(`opens ${size} step 5: Open on map goes to Automate pick lists, the composition and the reader put away`, after.sel === 'i:atlas-warehouse-ops:it-ware-1-2' && after.opens === null && !after.reader, JSON.stringify(after))
    t.check(`opens ${size} step 5: the card is on the map`, !!box && box.r[0] >= -1 && box.r[1] >= -1 && box.r[0] + box.r[2] <= box.w + 1 && box.r[1] + Math.min(box.r[3], 40) <= box.h + 1, JSON.stringify(box))
    await t.map(page)
    await shot(page, size, '5-on-map')

    // Barrier 7: in the item, what was said, what was interpreted from it and what the log recorded stay apart, each in
    // its voice on one line of time, and how the timing moved is said plainly (Astra 6.3 review 4, proposal E).
    await t.details(page)
    const v = await page.evaluate(() => {
      const why = document.querySelector('#details .why')
      return {
        reads: [...why.querySelectorAll('.said-reads')].map(e => e.textContent),
        timing: why.querySelector('[data-act="timing"]')?.textContent ?? '',
        steps: [...why.querySelectorAll('.moment.step .step-label')].map(e => e.textContent),
        now: why.querySelector('.moment.now')?.textContent ?? '',
      }
    })
    t.check(`opens ${size} barrier 7: the offsite's words are said for Q1 2027, the sprint's marked as interpreted, under each quote`, v.reads.length === 2 && v.reads[0] === 'Said for Q1 2027' && v.reads[1] === 'Interpreted as This week, from “this sprint”', JSON.stringify(v.reads))
    t.check(`opens ${size} barrier 7: the timing change, the recorded period and the groomer's own reasoning, then where it is now`,
      v.timing.startsWith('The timing changed') && v.timing.includes('Recorded for This week') && v.steps.includes('Groomer’s reasoning') && v.now === 'NowIn This week', JSON.stringify(v))
    const ledger = page.locator('#details [data-act="timing"]')
    await ledger.scrollIntoViewIfNeeded()
    await shot(page, size, 'b7-voices')
    await page.context().close()

    // 7. Complete the blocker from the composition: the forecast becomes what is, attention stays on what it released.
    const p7 = await t.open(size, `?in=h:${WH}:week&at=${DESIGN}`)
    const here7 = await t.here(p7)
    await t.details(p7)
    await scrollTo(p7, '#details [data-act="opens"]')
    await p7.locator('#details [data-act="opens"]').click()
    await wait(p7)
    await p7.locator('[data-act="opens-done"]').click()
    await p7.waitForFunction(() => document.querySelector('#opens.finished'), null, { timeout: 5000 }).catch(() => null)
    await p7.waitForTimeout(phone ? 900 : 700)
    const real = await p7.evaluate(() => ({
      kicker: document.querySelector('.opens-kicker')?.textContent, title: document.getElementById('opens-title')?.textContent,
      ready: [...document.querySelectorAll('.opens-card[data-fate="ready"]')].map(c => [c.querySelector('.opens-card-title').textContent, c.querySelector('.opens-fate').textContent, !!c.querySelector('.opens-tick.filled')]),
      locked: [...document.querySelectorAll('.opens-card[data-fate="waiting"].commitment')].map(c => c.querySelector('.opens-fate').textContent),
      unlockNote: !!document.querySelector('.unlock-note'),
    }))
    const st = await t.api(`/api/products/${WH}`)
    t.check(`opens ${size} step 7: Mark done finishes Design slotting`, st.items.find(i => i.id === 'it-ware-1-1').status === 'done')
    t.check(`opens ${size} step 7: the forecast becomes what is, in place: three ticks filled, "Ready now"`, real.kicker === 'What opened up' && real.title === 'Design slotting is done'
      && real.ready.map(r => r[0]).join() === READY.join() && real.ready.every(r => r[1] === 'Ready now' && r[2]), JSON.stringify(real))
    t.check(`opens ${size} step 7: the locked commitment keeps its lock and its reason`, real.locked.join() === 'Still waits on Automate pick lists', JSON.stringify(real.locked))
    const v7 = await text(p7, '[data-act="opens-verdict"]')
    t.check(`opens ${size} step 7: the verdict says what is now, with the same numbers`, v7.startsWith('Design slotting is done. Three commitments are ready now, in Atlas Warehouse Ops, Atlas Mobile and Atlas Partner API.'), v7)
    const here7b = await t.here(p7), seen7 = await seen(p7, '.opens-card[data-fate="ready"]')
    t.check(`opens ${size} step 7: attention stays on the released work: the map did not fly to Done, no second notice over it`, here7b.join() === here7.join() && !real.unlockNote && seen7.length === 3 && seen7.every(Boolean), JSON.stringify({ was: here7, now: here7b, note: real.unlockNote, seen7 }))
    await shot(p7, size, '7-real')
    await p7.locator('[data-act="opens-undo"]').click()
    await p7.waitForFunction(() => !document.querySelector('#opens.finished'), null, { timeout: 5000 }).catch(() => null)
    await p7.waitForTimeout(400)
    const back = await t.api(`/api/products/${WH}`)
    const undone = { status: back.items.find(i => i.id === 'it-ware-1-1').status, kicker: await p7.locator('.opens-kicker').textContent().catch(() => null), filled: await p7.locator('.opens-tick.filled').count(), here: await t.here(p7) }
    t.check(`opens ${size} step 7: Undo turns it back into a forecast, in place`, undone.status === 'open' && undone.kicker === 'What opens up?' && undone.filled === 0 && undone.here.join() === here7.join(), JSON.stringify(undone))
    await p7.keyboard.press('Escape')
    await p7.waitForTimeout(300)
    const gone = { opens: await opens(p7), here: await t.here(p7), scene: await p7.evaluate(() => document.documentElement.dataset.scene ?? 'map') }
    t.check(`opens ${size}: Escape puts it away, the map as it was`, gone.opens === null && gone.scene === 'map' && gone.here.join() === here7.join(), JSON.stringify(gone))
    await p7.context().close()
  }

  // Rank 12: the brief's chain across teams is What opens up?, item by item; no numbered stop on any product card.
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, '')
    await t.details(page)
    const go = page.locator('[data-act="follow-dependency"]:visible')
    await go.scrollIntoViewIfNeeded()
    const target = await go.getAttribute('data-node')
    await go.click()
    await wait(page)
    const on = await opens(page)
    const stops = await page.locator('.follow-stop').count()
    const names = await page.evaluate(() => [...document.querySelectorAll('.opens-card .opens-card-title')].map(e => e.textContent))
    t.check(`opens ${size} rank 12: the brief's chain across teams opens What opens up? on its first item`, on?.node === target && stops === 0 && names.length >= 3, JSON.stringify({ on, target, stops, names }))
    await shot(page, size, 'r12-brief')
    await page.context().close()
  }
}
