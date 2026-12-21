// A product's landing on a desktop map of any width: its columns drawn open with their cards, never an empty frame
// round a row of dots. Its overview where that reads; across the map's width, top first, where the whole of it would be
// too small (a tall product such as Harbor Notes on a map 1050 to 1300 px wide, or at 1440 with Details beside it).
export default async function (t) {
  const { check } = t
  const PRODUCTS = ['p:harbor', 'p:ledgerly', 'p:trailhead']
  /** Each column of the product: whether it is drawn as itself, and whether all its cards are. */
  const columns = (p, product) => p.evaluate(id => window.__zb.children(id).map(c => ({
    id: c.id, drawn: window.__zb.drawn(c.id), cards: window.__zb.children(c.id).every(k => window.__zb.drawn(k.id)),
  })), product)
  const open = cols => cols.length > 0 && cols.every(c => c.drawn && c.cards)

  // The sizes are this suite's own: t.SIZES is shared by every suite of a run, and a suite that goes through all of them
  // would go through these too.
  for (const width of [1050, 1200, 1300, 1440, 1920]) {
    t.SIZES[`w${width}`] = { viewport: { width, height: 900 } }
    try {
      for (const product of PRODUCTS) {
        const p = await t.open(`w${width}`, `?in=${product}`)
        const cols = await columns(p, product)
        check(`desk ${width}: ?in=${product} lands with every column and its cards drawn`, open(cols), JSON.stringify(cols))
        if (width === 1200 && product === 'p:harbor') await t.shot(p, 'desk-1200-harbor')
        await p.context().close()
      }
    } finally { delete t.SIZES[`w${width}`] }
  }

  // A drag that leaves Harbor whole on the map stays there, at its zoom: its few cards are never traded for a neighbour's.
  // (The first 4 px of a press are no drag yet.)
  for (const dx of [40, 100, 283, -100]) {
    const p = await t.open('d1440', '?in=p:harbor')
    const at = () => p.evaluate(() => ({ here: window.__zb.here().at(-1), z: window.__zb.zoom(), x: window.__zb.cardRect('p:harbor')[0] }))
    const was = await at(), box = await p.locator('#canvas').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y, { steps: 5 }); await p.mouse.move(x + dx, y, { steps: 5 })
    await p.waitForTimeout(120); await p.mouse.up(); await t.settle(p)
    const now = await at()
    check(`desk 1440: Harbor dragged ${dx} px rests where it was let go, still the place, at its zoom`, now.here === 'p:harbor' && Math.abs(now.z / was.z - 1) < 0.001 && Math.abs(now.x - was.x - dx) < 5, JSON.stringify({ was, now }))
    await p.context().close()
  }

  // A neighbour's band names it larger than its count (1920 Ledgerly: "0 of 5 done" at 39 px by a 25 px name), and no larger
  // than the place is named.
  for (const [width, height] of [[1440, 900], [1920, 1080]]) {
    for (const at of ['p:harbor', 'p:trailhead']) {
      const p = await t.open('d1440', `?in=${at}`)
      await p.setViewportSize({ width, height }); await t.settle(p)
      const pairs = await p.evaluate(() => {
        const px = role => new Map(window.__zbText().filter(w => w.role === role && w.alpha > 0.5 && w.id.startsWith('p:')).map(w => [w.id, w.px])), names = px('htitle'), counts = px('hfoot')
        return [...names].filter(([id]) => counts.has(id)).map(([id, name]) => ({ id, name, count: counts.get(id) }))
      })
      check(`desk ${width} ${at}: Ledgerly beside it and the product itself are named larger than their counts`, pairs.length === 2 && pairs.every(x => x.name >= x.count * 1.14), JSON.stringify(pairs))
      check(`desk ${width} ${at}: Ledgerly beside it is named no larger than the place`, pairs.every(x => x.name <= pairs.find(y => y.id === at).name + 0.1), JSON.stringify(pairs))
      await p.context().close()
    }
  }

  // Details opened beside the map narrows it: the product stays open, and the card clicked stays drawn and selected.
  {
    const p = await t.open('d1440', '?in=p:harbor')
    await p.focus('#canvas'); await p.keyboard.press('i'); await t.settle(p)
    check('desk 1440: Harbor stays open when Details opens beside it', open(await columns(p, 'p:harbor')))
    await p.keyboard.press('i'); await t.settle(p)
    const r = await p.evaluate(() => window.__zb.cardRect('i:harbor:export-menu')), box = await p.locator('#canvas').boundingBox()
    await p.mouse.click(box.x + r[0] + r[2] / 2, box.y + r[1] + r[3] / 2); await t.settle(p)
    const after = await p.evaluate(() => ({ sel: window.__zb.selected(), drawn: window.__zb.drawn('i:harbor:export-menu'), details: !document.documentElement.hasAttribute('data-inspector-off') }))
    check('desk 1440: a click on a card of Harbor opens Details with the card still drawn and selected', after.sel === 'i:harbor:export-menu' && after.drawn && after.details, JSON.stringify(after))
    await p.focus('#canvas'); await p.keyboard.press('ArrowDown'); await t.settle(p)
    const down = await p.evaluate(() => window.__zb.selected())
    check('desk 1440: Down from the last card of This week stays on it', down === 'i:harbor:export-menu', down)
    await t.shot(p, 'desk-1440-harbor-details')
    await p.context().close()
  }
}
