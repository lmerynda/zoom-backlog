// Astra 6.3 review 4, acceptance test 4 (flaw 5, proposal B), at 1440, a 390 touch phone and 200%: present Identity and
// Payments from the portfolio through the product and its epics, with twelve and thirteen products. Every visible epic
// occurrence identifies its local contribution: an epic card's foot names its own column's count before any other
// column's. Ordinary zoom positions (every wheel step between the product's landing and an epic) keep readable labels:
// no word under its floor. No large vacant band replaces planning information: a band painted more than VACANT_PX past
// its last word fails. And the two lines that join cards read apart: an epic's trajectory is beads, a dependency a line.
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

const VACANT_PX = 60, SLIVER_PX = 120
const PRODUCTS = ['atlas-identity', 'atlas-payments']

/** A horizon key as the map names it: "week" This week, "2027-Q2" Q2 2027. */
const horizonName = h => h === 'week' ? 'This week' : h === 'month' ? 'This month' : h === 'later' ? 'Later' : /^\d{4}-Q\d$/.test(h) ? `${h.slice(5)} ${h.slice(0, 4)}` : h
const HORIZON = /(This week|This month|Later|Q\d \d{4}) \d+/

export default async function (t) {
  execFileSync(process.execPath, ['scripts/seed-program.mjs', '--teams', '9'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })

  /** What the map shows now: words at rest, epic cards with their horizon, painted bands. */
  const look = page => page.evaluate(() => {
    const canvas = document.getElementById('canvas'), ws = window.__zbText().filter(l => l.alpha > 0.5), { left, top, width: w, height: h } = canvas.getBoundingClientRect()
    // An epic card that has a card of it in another column: a continuation ("i:p:x@month") or its home ("i:p:x").
    const ids = new Set(window.__zbCards().filter(c => !c.peek).map(c => c.id))
    const spreadIds = [...ids].filter(id => id.includes('@')).flatMap(id => [id, id.split('@')[0]])
    const epics = [...new Set(spreadIds)].filter(id => ids.has(id)).map(id => {
      // Whole on the map: its four corners are the map's, not past the screen's edge or under a pane or the minimap.
      const r = window.__zb.cardRect(id), at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && document.elementFromPoint(left + x, top + y) === canvas
      const whole = !!r && at(r[0] + 1, r[1] + 1) && at(r[0] + r[2] - 1, r[1] + 1) && at(r[0] + 1, r[1] + r[3] - 1) && at(r[0] + r[2] - 1, r[1] + r[3] - 1)
      return { id, parent: window.__zbParent(id), whole }
    })
    const bands = window.__zbBands().filter(b => b.fill != null && (b.id.startsWith('p:') || b.id.startsWith('h:'))).map(b => {
      // How much of it is the map's to see across, its middle sampled every 8 px: a pane or the screen's edge hides the rest.
      const y = top + Math.min(h - 1, Math.max(0, b.box[1] + b.box[3] / 2))
      let seen = 0
      for (let x = Math.max(0, b.box[0]); x < Math.min(w, b.box[0] + b.box[2]); x += 8) if (document.elementFromPoint(left + x, y) === canvas) seen += 8
      return { ...b, seen }
    })
    return { ws, h, epics, bands }
  })

  /** Epic occurrences whole on the map (one the screen's edge, a pane or the minimap cuts keeps its foot out of sight) whose
   * title is drawn and whose foot does not lead with their own column's count. */
  const unlocal = ({ ws, epics }) => epics.flatMap(({ id, parent, whole }) => {
    if (!whole) return []
    const own = horizonName(id.includes('@') ? id.split('@')[1] : (parent ?? '').split(':').pop())
    if (!ws.some(w => w.id === id && w.role === 'title')) return []
    const foot = ws.find(w => w.id === id && w.role === 'foot')?.text.replace(/\n/g, ' · ') ?? ''
    const first = HORIZON.exec(foot)?.[1]
    return first === own ? [] : [`${id} in ${own}: "${foot}"`]
  })
  const underFloor = ({ ws }) => ws.filter(w => w.px < w.floor - 0.05 || w.px < 10 - 0.05).map(w => `${w.role} "${w.text.slice(0, 24)}" ${w.px.toFixed(1)}`)
  /** The presented product's bands (its own and its columns') painted more than VACANT_PX past their last word, of those the map shows at
   * least SLIVER_PX across (a neighbour's sliver at the screen's edge, or a band under a pane, keeps its words out of sight). */
  const vacant = ({ ws, bands, h }, pid) => bands.filter(b => b.id === `p:${pid}` || b.id.startsWith(`h:${pid}:`)).flatMap(b => {
    const top = Math.max(0, b.box[1]), bottom = Math.min(h, b.box[1] + b.fill)
    if (bottom - top <= VACANT_PX || b.seen < SLIVER_PX) return []
    const own = ws.filter(w => w.id === b.id && w.box[1] >= top - 1 && w.box[1] < bottom)
    const end = own.length ? Math.max(...own.map(w => w.box[1] + w.box[3])) : top
    return bottom - end > VACANT_PX ? [`${b.id} ${Math.round(bottom - end)} px under ${own.length ? `"${own.at(-1).text.slice(0, 20)}"` : 'no words'}`] : []
  })
  const checkAll = async (page, label, pid) => {
    const l = await look(page)
    const a = unlocal(l), b = underFloor(l), c = vacant(l, pid)
    t.check(`r5-visual ${label}: every visible epic occurrence leads with its own column's count`, a.length === 0, a.slice(0, 3).join(' | '))
    t.check(`r5-visual ${label}: no word under its floor`, b.length === 0, b.slice(0, 3).join(' | '))
    t.check(`r5-visual ${label}: no band painted more than ${VACANT_PX} px past its words`, c.length === 0, c.slice(0, 3).join(' | '))
    return l
  }

  for (const n of [12, 13]) {
    if (n === 13) await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Atlas Departures', vision: 'Every departure leaves on time with what it promised.' }) })
    for (const size of Object.keys(t.SIZES)) {
      for (const pid of PRODUCTS) {
        const page = await t.open(size, `?in=p:${pid}`)
        const land = await checkAll(page, `${size} ${n} products ${pid} landing`, pid)
        if (n === 12) t.check(`r5-visual ${size} ${pid}: its landing draws an epic with a card in another column`, land.epics.length > 0, JSON.stringify(land.epics))
        // Every wheel step in over each continuation, from the landing to the epic.
        const copies = land.epics.filter(e => e.id.includes('@')).map(e => e.id)
        for (const id of copies.slice(0, 2)) {
          const back = await t.open(size, `?in=p:${pid}`)
          for (let step = 1; step <= 4; step++) {
            const r = await back.evaluate(i => window.__zb.cardRect(i), id), c = await back.locator('#canvas').boundingBox()
            if (!r) break
            await back.mouse.move(c.x + r[0] + r[2] / 2, c.y + r[1] + Math.min(r[3] / 2, 40))
            for (let k = 0; k < 2; k++) { await back.mouse.wheel(0, -120); await back.waitForTimeout(50) }
            await t.settle(back)
            await checkAll(back, `${size} ${n} products ${pid} wheel ${step} over ${id}`, pid)
            if (n === 12 && step === 1 && id === copies[0]) await t.shot(back, `r5-visual-${size}-${pid}-wheel`)
          }
          await back.context().close()
          // The epic gone into from its continuation.
          const epic = await t.open(size, `?in=${id}`)
          await checkAll(epic, `${size} ${n} products ${pid} epic ${id}`, pid)
          await epic.context().close()
        }
        if (n === 12) await t.shot(page, `r5-visual-${size}-${pid}`)
        await page.context().close()
      }
    }
  }

  // The two lines read apart (proposal B): Passkeys first's continuation is a row of beads, never the dependency's line;
  // hovering a card of the epic brightens its whole trajectory, and moving off returns it.
  for (const size of ['d1440', 'z200']) {
    const page = await t.open(size, '?in=p:atlas-identity')
    const trail = () => page.evaluate(() => window.__zbTrails().filter(x => x.item === 'i:atlas-identity:it-iden-e1'))
    const rest = await trail()
    t.check(`r5-visual ${size}: Passkeys first's trajectory is drawn as beads, at rest`, rest.length > 0 && rest.every(x => x.beads >= 2 && !x.hot), JSON.stringify(rest))
    const edges = await page.evaluate(() => window.__zbEdges().filter(e => e.s.startsWith('i:atlas-identity:it-iden-e1') && e.t.startsWith('i:atlas-identity:it-iden-e1')))
    t.check(`r5-visual ${size}: no dependency line joins two cards of the same epic`, edges.length === 0, JSON.stringify(edges))
    const c = await t.centre(page, 'i:atlas-identity:it-iden-e1@week')
    await page.mouse.move(c.x, c.y); await page.waitForTimeout(300)
    const hot = await trail()
    t.check(`r5-visual ${size}: hovering a card of the epic brightens its trajectory`, hot.length > 0 && hot.every(x => x.hot), JSON.stringify(hot))
    await page.mouse.move(2, 2); await page.waitForTimeout(300)
    const off = await trail()
    t.check(`r5-visual ${size}: moving off returns it`, off.length > 0 && off.every(x => !x.hot), JSON.stringify(off))
    await page.context().close()
  }
}
