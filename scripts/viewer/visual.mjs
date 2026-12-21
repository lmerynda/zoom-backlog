// Precision cartography: the bundled faces, the palette's meanings, and a live change's restrained light and marker.
import { inflateSync } from 'node:zlib'
const SAFFRON = 'rgb(255, 189, 89)'

export default async function (t) {
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size)
    const look = await page.evaluate(async () => {
      await document.fonts.ready
      const css = (el, p) => el && getComputedStyle(el)[p]
      return {
        faces: ['500 40px "IBM Plex Sans"', '600 40px "IBM Plex Sans"', '400 40px "Source Serif 4"', '500 40px "IBM Plex Mono"'].map(f => document.fonts.check(f, 'Aa Ëë Łł')),
        body: css(document.body, 'fontFamily'), ground: css(document.body, 'backgroundColor'),
        fontFiles: performance.getEntriesByType('resource').filter(r => /\.woff2?($|\?)/.test(r.name)).map(r => new URL(r.name).host),
        legend: document.querySelector('#dlg-help .legend').textContent,
      }
    })
    t.check(`visual ${size}: the map's four faces are loaded before it draws`, look.faces.every(Boolean), JSON.stringify(look.faces))
    t.check(`visual ${size}: the page is set in IBM Plex Sans on the midnight ground`, look.body.startsWith('"IBM Plex Sans"') && look.ground === 'rgb(9, 14, 24)', `${look.body} on ${look.ground}`)
    t.check(`visual ${size}: every font file comes from the app itself, none from elsewhere`, look.fontFiles.length > 0 && look.fontFiles.every(h => h === new URL(t.BASE).host), look.fontFiles.join())
    t.check(`visual ${size}: Help names saffron, lilac and the change marker, and no amber, cyan or violet`, /Saffron, a padlock/.test(look.legend) && /Lilac/.test(look.legend) && /A dot on a corner/.test(look.legend) && !/Amber|Cyan|Violet|Pink|Teal/.test(look.legend), look.legend.slice(0, 80))

    // A map name with a letter past ASCII is drawn whole (the bitmap faces carry Latin-1 and Latin Extended-A).
    // An item's open face: its quotes in the serif on the map, in Details too.
    await page.goto(`${t.BASE}/?in=i:harbor:sync-queue`)
    await page.waitForFunction(() => window.__zb?.ready())
    await t.settle(page)
    const face = await page.evaluate(() => ({
      quotes: window.__zbText().filter(l => /^q\d/.test(l.role)).length,
      serif: [...document.querySelectorAll('#details .quote-text')].map(e => getComputedStyle(e).fontFamily),
      rename: getComputedStyle(document.querySelector('#details [data-act="edit-title"]')).boxShadow,
    }))
    t.check(`visual ${size}: Rename is words, without the shadow of a moved card`, face.rename === 'none', face.rename)
    t.check(`visual ${size}: an open item draws its quotes on the map`, face.quotes > 0, `${face.quotes} quote labels`)
    t.check(`visual ${size}: Details sets what people said in Source Serif 4`, face.serif.length > 0 && face.serif.every(f => f.startsWith('"Source Serif 4"')), face.serif.join(' | '))
    await page.context().close()
  }

  // The reader: the transcript in the serif, its line numbers in the mono.
  {
    const page = await t.open('d1440', '?in=i:harbor:sync-queue')
    const q = await page.evaluate(() => window.__zb.quoteRects('i:harbor:sync-queue'))
    const box = await page.locator('#canvas').boundingBox(), [x, y, w, h] = q[0].box ?? q[0]
    await page.mouse.click(box.x + x + w / 2, box.y + y + h / 2)
    await page.waitForSelector('#reader:not([hidden]) .lines li')
    const r = await page.evaluate(() => {
      const li = document.querySelector('#reader .lines li'), cited = document.querySelector('#reader .lines li.cited')
      return { font: getComputedStyle(li).fontFamily, marker: getComputedStyle(li, '::marker').fontFamily, measure: li.getBoundingClientRect().width / parseFloat(getComputedStyle(li).fontSize), rule: cited && getComputedStyle(cited).borderLeftColor }
    })
    t.check('visual d1440: the reader sets the transcript in Source Serif 4, its line numbers in IBM Plex Mono', r.font.startsWith('"Source Serif 4"') && r.marker.startsWith('"IBM Plex Mono"'), `${r.font} / ${r.marker}`)
    t.check('visual d1440: a transcript line keeps a reading measure (at most 70 characters, about 36 em)', r.measure <= 36.5, `${r.measure.toFixed(1)} em`)
    t.check('visual d1440: the cited line is ruled in lilac', r.rule === 'rgb(201, 181, 255)', r.rule)
    await page.context().close()
  }

  // A groomer's change: the card's edge lights, with no glow outside it, then a marker stays till the card is looked at.
  for (const size of ['d1440', 'p390']) {
    const page = await t.open(size, '?in=i:harbor:e-sync')
    const st = await t.api('/api/products/harbor'), it = st.items.find(x => x.id === 'sync-retry')
    const target = 'i:harbor:sync-retry'
    const before = await page.evaluate(id => window.__zb.cardRect(id), target)
    const ground = await page.screenshot({ clip: { x: Math.max(0, before[0] - 14), y: before[1] + before[3] / 2, width: 8, height: 1 } })
    // A summary edit lights the card (a rename only marks its new words, ui/livemark.ts).
    await t.post('harbor', { actor: 'groomer', runId: `visual-${size}`, reason: 'Visual: a groomer edit', ops: [{ op: 'item.update', id: 'sync-retry', before: { summary: it.summary }, after: { summary: `${it.summary} Soon.` } }] })
    await page.waitForFunction(id => window.__zb.lit().includes(id) && window.__zbHalos().includes(id), target, { timeout: 5000 })
    const r = await page.evaluate(id => window.__zb.cardRect(id), target)
    const lit = await page.screenshot({ clip: { x: Math.max(0, r[0] - 14), y: r[1] + r[3] / 2, width: 8, height: 1 } })
    t.check(`visual ${size}: a live change lights the card's edge, no glow spills past it`, noBrighter(ground, lit), `ground ${pixels(ground).slice(0, 6)} lit ${pixels(lit).slice(0, 6)}`)
    const row = await page.evaluate(() => {
      const li = document.querySelector('#log li.change.fresh'); if (!li) return null
      const k = li.getAnimations()[0]?.effect.getKeyframes()[0]
      return k ? `${k.boxShadow} ${k.backgroundColor}` : 'no animation'
    })
    t.check(`visual ${size}: the log row lights with a bright edge, not amber`, row == null || (!/251|189/.test(row) && /238/.test(row)), String(row))
    await page.waitForFunction(id => window.__zbMarks().drawn.includes(id), target, { timeout: 6000 })
    t.check(`visual ${size}: once the light fades the card keeps a change marker`, (await page.evaluate(() => window.__zbMarks())).unseen.includes(target))
    await t.shot(page, `visual-${size}-marker`)
    // Selecting it is looking at it: the marker goes.
    const c = await t.centre(page, target)
    if (size === 'p390') await page.touchscreen.tap(c.x, c.y); else await page.mouse.click(c.x, c.y)
    await t.settle(page)
    const after = await page.evaluate(() => window.__zbMarks())
    t.check(`visual ${size}: selecting the card clears its marker`, !after.unseen.includes(target) && !after.drawn.includes(target), JSON.stringify(after))
    await page.context().close()
  }

  // A new product's empty columns arrive quietly: nothing lights them.
  {
    const page = await t.open('d1440')
    const p = await t.api('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Visual quiet', vision: 'A product with nothing in it yet.' }) })
    await page.waitForFunction(id => window.__zb.children('').some(c => c.id === `p:${id}`), p.id, { timeout: 5000 })
    await page.waitForTimeout(200)
    const lit = await page.evaluate(() => window.__zb.lit())
    t.check('visual d1440: a new product\'s empty horizons are not lit as signs', !lit.some(id => id.startsWith(`h:${p.id}:`)), lit.join())
    await page.context().close()
  }

  // Saffron is for obstacles only: the "new source" note and the "not groomed" chip are lilac.
  {
    const page = await t.open('d1440', '?in=p:harbor')
    const css = await page.evaluate(() => {
      const probe = document.createElement('span'); probe.className = 'chip unread'; document.body.append(probe)
      const c = getComputedStyle(probe).color; probe.remove()
      return { unread: c, warn: getComputedStyle(document.documentElement).getPropertyValue('--warn').trim() }
    })
    t.check('visual d1440: material not read yet is lilac, not saffron', css.unread === 'rgb(201, 181, 255)' && css.unread !== SAFFRON && css.warn === '#ffbd59', JSON.stringify(css))
    await page.context().close()
  }
}

/**
 * The strip of ground beside a card is no brighter than before the change, to within a small step per channel: no halo
 * landed on it. (It may be darker: a groom pass's footprint dims the cards it did not touch.)
 */
function noBrighter(before, after) {
  const x = pixels(before), y = pixels(after)
  return x.length === y.length && x.length > 0 && y.every((v, k) => v - x[k] <= 12)
}

/** A screenshot PNG's channels, row by row, filters undone (8-bit RGB or RGBA, as Chromium writes them). */
function pixels(png) {
  let o = 8, w = 0, h = 0, bpp = 4
  const idat = []
  while (o < png.length) {
    const len = png.readUInt32BE(o), type = png.toString('ascii', o + 4, o + 8), data = png.subarray(o + 8, o + 8 + len)
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bpp = data[9] === 6 ? 4 : 3 }
    if (type === 'IDAT') idat.push(data)
    o += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, out = []
  let prev = new Uint8Array(stride)
  for (let r = 0; r < h; r++) {
    const f = raw[r * (stride + 1)], line = raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1)), cur = new Uint8Array(stride)
    for (let k = 0; k < stride; k++) {
      const a = k >= bpp ? cur[k - bpp] : 0, b = prev[k], c = k >= bpp ? prev[k - bpp] : 0
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
      cur[k] = (line[k] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255
    }
    for (let k = 0; k < stride; k++) if (bpp === 3 || k % 4 !== 3) out.push(cur[k])
    prev = cur
  }
  return out
}
