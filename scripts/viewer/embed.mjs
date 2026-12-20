// The map as a part of another app's page (src/embed.ts): the page has the bar, the address and the history, and gives
// the map its colours; a page from elsewhere gets nothing but a frame with the whole viewer in it.

const PAGE = 'http://127.0.0.1:5999', ELSEWHERE = 'https://page.example'
const colors = { bg: '#f4ecd8', card: '#fffaf0', raised: '#fff6e4', hover: '#eadfc4', strong: '#20180a', text: '#41361f', muted: '#6f6144', border: '#d9cba8', borderStrong: '#b7a67c', accent: '#0b6e4f', accentInk: '#ffffff', ok: '#1c7c3a', warn: '#8a5a00', danger: '#b3261e' }

/** A page around the map, as an app's is: its address has the map's words, and its Back is the browser's. */
const host = base => `<!doctype html><title>page</title><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe src="${base}/?embed=1"></iframe><script>
const frame = document.querySelector('iframe').contentWindow, base = ${JSON.stringify(base)}
window.heard = []; window.state = null; let seq = 0
window.tell = m => frame.postMessage(m, base)
addEventListener('message', e => {
  if (e.source !== frame) return
  const m = e.data; heard.push(m)
  if (m.zoom === 'ready') tell({ zoom: 'theme', link: location.origin + '/app?view=map', theme: { mode: 'light', colors: ${JSON.stringify(colors)}, sans: 'Georgia, serif', mono: 'monospace', faces: [] } })
  if (m.zoom === 'place' && m.seq === seq) history[m.push ? 'pushState' : 'replaceState'](null, '', '/app?' + m.query)
  if (m.zoom === 'travel') history.go(m.n)
  if (m.zoom === 'state') state = m.state
})
addEventListener('popstate', () => tell({ zoom: 'go', query: location.search.slice(1), seq: ++seq }))
</script>`

export default async function (t) {
  const open = async (origin, size) => {
    const ctx = await t.browser.newContext({ ...t.SIZES[size], permissions: ['local-network-access'] }) // the page comes from this script, not from this machine
    await ctx.addInitScript(() => { try { localStorage.setItem('zb.pane', 'map') } catch { /* the page's own */ } })
    await ctx.route(`${origin}/**`, r => r.fulfill({ contentType: 'text/html', body: host(t.BASE) }))
    const page = await ctx.newPage()
    page.on('pageerror', e => t.errors.push(`embed ${size}: ${e.message}`))
    await page.goto(`${origin}/app`)
    const map = page.frames().find(f => f.url().startsWith(t.BASE)) ?? await page.waitForEvent('framenavigated', f => f.url().startsWith(t.BASE))
    await map.waitForFunction(() => window.__zb?.ready())
    return { page, map, rest: async () => { await map.waitForFunction(() => window.__zb.settled()); await page.waitForTimeout(300); await map.waitForFunction(() => window.__zb.settled()) } }
  }
  const words = page => page.evaluate(() => decodeURIComponent(location.search)), crumbs = page => page.evaluate(() => state?.crumbs.map(c => c.title).join(' > '))

  {
    const { page, map, rest } = await open(PAGE, 'd1440')
    await rest()
    const look = await map.evaluate(() => ({ bar: getComputedStyle(document.getElementById('bar')).display, face: getComputedStyle(document.body).fontFamily, scheme: document.documentElement.style.colorScheme, steps: history.state }))
    t.check('embed: the page has the bar, and its faces and light are the map’s', look.bar === 'none' && look.face.startsWith('Georgia') && look.scheme === 'light', JSON.stringify(look))
    await t.shot(page, 'embed-portfolio')
    const go = async id => { const [x, y, w, h] = await map.evaluate(i => window.__zb.cardRect(i), id); const top = await map.evaluate(() => { const r = document.getElementById('canvas').getBoundingClientRect(); return [r.x, r.y] }); await page.mouse.dblclick(top[0] + x + w / 2, top[1] + y + h / 2); await rest() }
    const products = await map.evaluate(() => fetch('/api/products').then(r => r.json()).then(all => all.map(p => p.product.id)))
    const start = await words(page), steps = await page.evaluate(() => history.length)
    await go(`p:${products[0]}`)
    const inside = await crumbs(page), at = await words(page)
    t.check('embed: a product gone into is a step of the page, named in its address', at.includes(`p:${products[0]}`) && await page.evaluate(() => history.length) === steps + 1, at)
    await page.evaluate(() => history.back()); await page.waitForTimeout(100); await rest()
    t.check('embed: Back of the page is Back of the map', (await t.here(map)).join() === '' && await crumbs(page) === 'Portfolio', `${start} | ${await crumbs(page)}`)
    await page.evaluate(() => history.forward()); await page.waitForTimeout(100); await rest()
    t.check('embed: and Forward returns into the product', await crumbs(page) === inside, await crumbs(page))
    await page.evaluate(() => tell({ zoom: 'do', act: 'crumb', arg: state.crumbs[0].id })); await page.waitForTimeout(100); await rest()
    t.check('embed: a crumb is a step too', await crumbs(page) === 'Portfolio' && await page.evaluate(() => history.length) === steps + 2, await words(page))
    await page.evaluate(() => history.back()); await page.waitForTimeout(100); await rest()
    t.check('embed: whose Back returns to the place left', await crumbs(page) === inside, await crumbs(page))
    await page.locator('iframe').focus(); await map.evaluate(() => document.getElementById('canvas').focus())
    await page.keyboard.press('Backspace'); await page.waitForTimeout(200); await rest()
    t.check('embed: the map’s own Back walks the page’s history', await crumbs(page) === 'Portfolio' && await page.evaluate(() => history.length) === steps + 2, await words(page))
    await page.evaluate(() => tell({ zoom: 'do', act: 'search', arg: '' })); await page.waitForTimeout(300)
    t.check('embed: the page opens the map’s search', await map.locator('#search input').first().isVisible())
    await page.context().close()
  }
  {
    const { page, map, rest } = await open(PAGE, 'p390')
    await rest()
    t.check('embed p390: the bottom bar leaves Back and Add material to the page', await map.evaluate(() => [...document.querySelectorAll('#modebar > button')].filter(b => b.getClientRects().length).map(b => b.id || b.dataset.pane).every(b => b !== 'btn-back' && b !== 'btn-material')))
    await t.shot(page, 'embed-phone')
    await page.context().close()
  }
  {
    const { page, map } = await open(ELSEWHERE, 'd1440')
    const bar = await map.evaluate(() => getComputedStyle(document.getElementById('bar')).display), heard = await page.evaluate(() => heard.map(m => m.zoom).join())
    t.check('embed: a page from elsewhere is told nothing, and frames the whole viewer', bar !== 'none' && heard === 'ready', `${bar}, heard ${heard}`)
    await page.context().close()
  }
}
