// Two products may hold an item of the same id: each card, link and step back is its own product's.
export default async function (t) {
  const TWIN = 'sync-queue', TITLE = 'The same id in another product', HERS = 'i:harbor:sync-queue', OURS = `i:trailhead:${TWIN}`
  await t.post('trailhead', { actor: 'groomer', runId: 'twin', reason: 'Another product counts its ids on its own', ops: [{ op: 'item.create', item: {
    id: TWIN, productId: 'trailhead', parentId: null, kind: 'item', title: TITLE, summary: 'Not the queue.', horizon: 'week', status: 'open', rank: 1, blockedBy: [], evidence: [] } }] })
  const title = (await t.api('/api/products/harbor')).items.find(i => i.id === TWIN).title
  const look = page => page.evaluate(() => ({ here: window.__zb.here(), sel: window.__zb.selected(), at: new URLSearchParams(location.search).get('at'), in: new URLSearchParams(location.search).get('in'), notice: [...document.querySelectorAll('[role=status], [role=alert], .notice')].map(e => e.textContent).join(' ') }))
  for (const size of Object.keys(t.SIZES)) {
    for (const [node, product, name, other] of [[HERS, 'harbor', title, OURS], [OURS, 'trailhead', TITLE, HERS]]) {
      const page = await t.open(size, `?in=p:${product}&at=${node}`), on = await look(page)
      await t.details(page)
      const said = await page.locator('#details').innerText()
      t.check(`samename ${size}: a link to ${node} selects that product's item, and Details shows it`, on.sel === node && on.here.includes(`p:${product}`) && said.includes(name) && !said.includes(name === TITLE ? title : TITLE), JSON.stringify(on))
      t.check(`samename ${size}: the address keeps saying ${product}`, [on.in, on.at].includes(node), JSON.stringify(on))
      await page.reload(); await page.waitForFunction(() => window.__zb?.ready()); await t.settle(page)
      const again = await look(page)
      t.check(`samename ${size}: and opens the same card again`, again.sel === node && !again.here.includes(other), JSON.stringify(again))
      await page.context().close()
    }
    for (const q of [`?in=i:${TWIN}`, `?in=p:harbor&at=i:${TWIN}`, `?in=all&at=i:${TWIN}`]) {
      const page = await t.open(size, q), on = await look(page)
      t.check(`samename ${size}: ${q} does not say whose card it means, and is refused with that reason`, on.sel !== HERS && on.sel !== OURS && on.notice.includes('That link does not say which product its card is in'), JSON.stringify(on))
      await page.context().close()
    }
  }
}
