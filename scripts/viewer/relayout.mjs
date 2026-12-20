// A layout made in the background never takes back where you went. Details opening beside the map narrows it, so the map
// is laid out again off the main thread and swapped in when done: a card gone to meanwhile stays the place (the swap put
// the view back where it stood when Details opened, the portfolio, and Details closed). The layout is held back here so
// the go-to always lands first.
const HELD_MS = 2500

export default async function (t) {
  const p = await t.open('d1440')
  await p.evaluate(ms => {
    const post = Worker.prototype.postMessage
    window.__held = 0
    Worker.prototype.postMessage = function (...a) { window.__held++; setTimeout(() => post.apply(this, a), ms) }
  }, HELD_MS)
  await p.locator('.bb-row.k-risk').click()
  await p.waitForSelector('.risk-list')
  const item = p.locator('.risk-item').first(), id = await item.getAttribute('data-node')
  await item.click()
  await p.waitForFunction(() => !window.__zb.flying() && window.__zb.selected())
  const landed = await p.evaluate(() => ({ here: window.__zb.here(), selected: window.__zb.selected(), held: window.__held, settled: window.__zb.settled() }))
  t.check('relayout d1440: the card gone to is the place while the new layout is made', landed.held > 0 && landed.here.at(-1) === landed.selected && !landed.settled, `${id} → ${JSON.stringify(landed)}`)
  await t.settle(p)
  const after = await p.evaluate(() => ({ here: window.__zb.here(), selected: window.__zb.selected(), details: document.getElementById('details').getBoundingClientRect().width > 0 }))
  t.check('relayout d1440: it stays the place, selected and in Details, once the new layout is in', after.here.join() === landed.here.join() && after.selected === landed.selected && after.details, JSON.stringify(after))
  await t.shot(p, 'relayout-d1440')
  await p.context().close()
}
