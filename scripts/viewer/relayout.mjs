// A layout made in the background never takes back where you went. Details opening beside the map narrows it, so the map
// is laid out again off the main thread and swapped in when done: a card gone to meanwhile stays the place (the swap put
// the view back where it stood when Details opened, the portfolio, and Details closed), and a place not left is fitted to
// the narrower map, even where the layout lands while the map eases the selected card out from under Details (Harbor was
// left half off the map at the old zoom). The layout is held back here, so what the page does meanwhile always comes first.

export default async function (t) {
  /** The portfolio, each layout asked for from now on held until `release()`, or with `onFlight` until the map next flies. */
  const open = async (onFlight = false) => {
    const p = await t.open('d1440')
    await p.evaluate(onFlight => {
      const post = Worker.prototype.postMessage, held = []
      window.__held = 0
      window.__release = () => { Worker.prototype.postMessage = post; for (const go of held.splice(0)) go() }
      Worker.prototype.postMessage = function (...a) { window.__held++; held.push(() => post.apply(this, a)) }
      const watch = () => { if (window.__held && window.__zb.flying()) window.__release(); else requestAnimationFrame(watch) }
      if (onFlight) watch()
    }, onFlight)
    return p
  }

  // ---- A card gone to while the layout is made.
  {
    const p = await open()
    await p.locator('.bb-row.k-risk').click()
    await p.waitForSelector('.risk-list')
    const item = p.locator('.risk-item').first(), id = await item.getAttribute('data-node')
    await item.click()
    await p.waitForFunction(() => !window.__zb.flying() && window.__zb.selected())
    const landed = await p.evaluate(() => ({ here: window.__zb.here(), selected: window.__zb.selected(), held: window.__held, settled: window.__zb.settled() }))
    t.check('relayout d1440: the card gone to is the place while the new layout is made', landed.held > 0 && landed.here.at(-1) === landed.selected && !landed.settled, `${id} → ${JSON.stringify(landed)}`)
    await p.evaluate(() => window.__release())
    await t.settle(p)
    const after = await p.evaluate(() => ({ here: window.__zb.here(), selected: window.__zb.selected(), details: document.getElementById('details').getBoundingClientRect().width > 0 }))
    t.check('relayout d1440: it stays the place, selected and in Details, once the new layout is in', after.here.join() === landed.here.join() && after.selected === landed.selected && after.details, JSON.stringify(after))
    await t.shot(p, 'relayout-d1440')
    await p.context().close()
  }

  // ---- The portfolio not left: the new layout lands while the map eases the selected card out from under Details.
  {
    const p = await open(true)
    const c = await t.centre(p, 'p:trailhead')
    await p.mouse.click(c.x, c.y - c.h / 3); await p.waitForTimeout(400)
    await t.details(p)
    await p.waitForFunction(() => window.__zb.flying(), null, { timeout: 5000 })
    await t.settle(p)
    const after = await p.evaluate(() => ({ held: window.__held, w: document.getElementById('stage').clientWidth, x: ['p:harbor', 'p:ledgerly', 'p:trailhead'].map(i => { const r = window.__zb.cardRect(i); return [Math.round(r[0]), Math.round(r[0] + r[2])] }) }))
    t.check('relayout d1440: the portfolio is fitted to the map Details leaves, every product whole, its layout landing mid-ease', after.held > 0 && after.x.every(([l, r]) => l >= 0 && r <= after.w), JSON.stringify(after))
    await t.shot(p, 'relayout-portfolio-d1440')
    await p.context().close()
  }
}
