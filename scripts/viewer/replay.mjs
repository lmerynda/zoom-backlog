// A groom pass as one story: the live chip, word marks and travel while it lands, the pass card in the log with each
// change's Undo effect, Review on map (step, scrub, Undo, Escape) and Friday's rewind, at every size.
const P = 'harbor', WEEK = `h:${P}:week`

/** The item's title and horizon as the server has them now. */
async function itemNow(t, id) { return (await t.api(`/api/products/${P}`)).items.find(i => i.id === id) }

/** Posts a simulated groom pass with run id `run`: a rename, a move between horizons, a create citing new notes, the read. */
async function pass(t, page, size, run) {
  const added = await t.api(`/api/products/${P}/sources`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'notes', title: `Notes ${size}`, occurredOn: '2026-12-01', text: `Ship the export for ${size}\nNothing else` }) })
  const sid = added.ops[0].source.id
  await page.waitForTimeout(400)
  const ex = await itemNow(t, 'e-sync'), sh = await itemNow(t, 'shortcuts')
  // Each run adds its own word, so a rename always adds words to mark.
  const renamed = `${ex.title.replace(/ on (d1440|p390|z200|still)$/, '')} on ${size}`
  const to = sh.horizon === 'later' ? 'month' : 'later'
  const g = (reason, ops) => t.post(P, { actor: 'groomer', runId: run, reason, ops })
  const c1 = await g('The notes name tablets', [{ op: 'item.update', id: 'e-sync', before: { title: ex.title }, after: { title: renamed } }])
  await page.waitForTimeout(500)
  await page.waitForSelector('.wordmark span', { timeout: 8000 }).catch(() => {})
  // A pass's first change is its own notice; the chip speaks for the pass from its second (one voice at a time).
  const live = { rename: await page.locator('.wordmark span').count(), early: await page.locator('#pass-chip').isVisible() }
  const c2 = await g('Shortcuts move with the desktop build', [{ op: 'item.update', id: 'shortcuts', before: { horizon: sh.horizon }, after: { horizon: to } }])
  await page.waitForTimeout(500)
  await page.waitForSelector('.livemarks .ghost', { timeout: 8000 }).catch(() => {})
  live.chip = await page.waitForSelector('#pass-chip.working', { timeout: 5000 }).then(e => e.innerText()).catch(() => '')
  live.ghost = await page.locator('.livemarks .ghost').count()
  live.route = await page.locator('.livemarks .ghost').first().innerText().catch(() => '')
  const item = { id: `rp-${size}`, productId: P, parentId: null, kind: 'item', title: `Ship the export for ${size}`, summary: '', horizon: 'week', status: 'open', rank: 9, blockedBy: [], evidence: [{ sourceId: sid, from: 1, to: 1, quote: `Ship the export for ${size}` }] }
  const c3 = await g('The notes ask for it this week', [{ op: 'item.create', item }])
  const c4 = await g(`Read ${added.ops[0].source.title}`, [{ op: 'source.groomed', sourceIds: [sid] }])
  return { seqs: [c1.seq, c2.seq, c3.seq, c4.seq], renamed, from: sh.horizon, to, item, live }
}

export default async function (t) {
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size, `?in=p:${P}`)
    const run = `replay-${size}`, p = await pass(t, page, size, run)
    t.check(`replay ${size}: the chip counts the pass from its second change, the first its own notice`, !p.live.early && /Groomer is updating Harbor Notes, 2 changes so far/.test(p.live.chip), JSON.stringify(p.live))
    t.check(`replay ${size}: a rename marks the words it added on the map`, p.live.rename > 0, `${p.live.rename} marks`)
    t.check(`replay ${size}: a move sends a ghost from the old column to the new one`, p.live.ghost === 1 && p.live.route.includes('→'), `${p.live.ghost} ghost: ${p.live.route.split(String.fromCharCode(10)).join(' / ')}`)
    await page.waitForFunction(() => document.querySelector('#pass-chip.ready'), null, { timeout: 15000 }).catch(() => {})
    const chip = await page.locator('#pass-chip').innerText()
    t.check(`replay ${size}: the chip says the pass landed, with Review on map`, /Harbor Notes/.test(chip) && /4 changes/.test(chip) && /Review on map/.test(chip), chip.replace(/\n/g, ' '))

    // The log: one card for the pass, your own source a row of its own.
    const card = page.locator(`li.pass[data-run="${run}"]`)
    // The log draws the pass once its last change is in: four changes, the read among them.
    await page.waitForFunction(r => document.querySelector(`li.pass[data-run="${r}"]`)?.dataset.chain?.split(' ').length === 4, run, { timeout: 15000 }).catch(() => {})
    const head = await card.locator('.pass-heading').innerText().catch(() => '')
    const sum = await card.locator('.pass-sum').innerText().catch(() => '')
    const plus = await card.locator('ul.plus li').count()
    t.check(`replay ${size}: the pass is one card with a summary and a + line per change`, /Harbor Notes has been updated/.test(head) && /1 item added/.test(sum) && /renamed/.test(sum) && plus >= 3, `${head} | ${sum.replace(/\n/g, ' · ')} | ${plus} lines`)
    const foot = await card.locator('.pass-foot').innerText().catch(() => '')
    t.check(`replay ${size}: the card counts its cited lines`, /1 cited line/.test(foot), foot.replace(/\n/g, ' '))
    const own = await page.locator('#log li.change:not(li.pass li)').filter({ hasText: `Notes ${size}` }).count()
    t.check(`replay ${size}: your own change stays a row`, own === 1, `${own}`)
    await card.locator('[data-act="expand"]').evaluate(b => b.click())
    const effects = await card.locator('.effect').allInnerTexts()
    t.check(`replay ${size}: expanded, each change says what its Undo does`, effects.some(e => e.includes('is renamed back to')) && effects.some(e => /goes back to|comes back to/.test(e)) && effects.some(e => e.includes('dropped') || e.includes('removed')), effects.join(' | '))
    if (size === 'd1440') await t.shot(page, `replay-${size}-log`)

    // Review on map: before, step, scrub, Undo at a step, Escape.
    await page.locator('[data-act="review-pass"]').click()
    await page.waitForSelector('#replay:not([hidden])')
    await page.waitForFunction(() => document.querySelector('.replay-count')?.textContent?.startsWith('Before'))
    const kids = async () => (await page.evaluate(id => window.__zb.children(id), WEEK)).map(c => c.id)
    t.check(`replay ${size}: the map folds back to before the pass`, !(await kids()).includes(`i:${p.item.productId}:${p.item.id}`), (await kids()).join())
    await page.locator('#replay [data-act="step"]').click()
    await page.waitForFunction(() => document.querySelector('.replay-count')?.textContent === 'Change 1 of 4')
    // A phone and 200% show the step's line and the transport; Why unfolds what it did, its reasoning, words and Undo.
    if (await page.locator('#replay .replay-more[hidden]').count()) await page.locator('#replay [data-act="replay-why"]').click()
    const deck = await page.locator('#replay').innerText()
    t.check(`replay ${size}: a step shows its change, its reason and its Undo effect`, deck.includes('The notes name tablets') && deck.includes('is renamed back to'), deck.split('\n').slice(0, 4).join(' | '))
    await t.shot(page, `replay-${size}-step1`)
    await page.locator('#replay [data-act="playhead"]').evaluate(r => { r.value = '3'; r.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.waitForFunction(() => document.querySelector('.replay-count')?.textContent === 'Change 3 of 4', null, { timeout: 15000 })
    await page.waitForTimeout(300)
    t.check(`replay ${size}: the playhead scrubs to a step, the map with it`, (await kids()).includes(`i:${p.item.productId}:${p.item.id}`), (await kids()).join())
    await page.locator('#replay [data-act="replay-undo"]').click()
    await page.waitForFunction(seq => document.querySelector('#replay')?.textContent?.includes('undone since'), p.seqs[2], { timeout: 10000 }).catch(() => {})
    const log = (await t.api(`/api/products/${P}`)).changes
    t.check(`replay ${size}: Undo at a step undoes that change in the live log`, log.some(c => c.undoes === p.seqs[2]), `${log.at(-1).reason}`)
    await page.keyboard.press('Escape')
    await page.waitForSelector('#replay', { state: 'hidden' })
    await page.waitForTimeout(800)
    t.check(`replay ${size}: Escape returns to the live map, the undo kept`, !(await kids()).includes(`i:${p.item.productId}:${p.item.id}`), (await kids()).join())

    if (size === 'd1440') {
      await t.details(page)
      await page.locator('#btn-rewind').click()
      await page.waitForSelector('#replay:not([hidden])')
      await page.locator('#replay [data-act="playhead"]').evaluate(r => { r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })) })
      await page.waitForFunction(() => /^Change (\d+) of \1$/.test(document.querySelector('.replay-count')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => {})
      const end = await page.locator('#replay .replay-sum').innerText().catch(() => '')
      t.check(`replay ${size}: Friday's rewind ends in what was finished, committed, newly possible and still waiting`, /the last 7 days/i.test(end) && /^Finished$/mi.test(end) && /^Committed$/mi.test(end) && /^Now possible$/mi.test(end) && /^Still waiting$/mi.test(end) && end.includes(`Ship the export for`) === false, end.replace(/\n/g, ' | ').slice(0, 200))
      await t.shot(page, `replay-${size}-rewind`)
      await page.locator('#replay-bar [data-act="exit"]').click()
    }
    await page.context().close()
  }

  // Reduced motion: the ghost appears where the card went and holds; Play steps rather than animates.
  const ctx = await t.browser.newContext({ ...t.SIZES.d1440, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.goto(`${t.BASE}/?in=p:${P}`)
  await page.waitForFunction(() => window.__zb?.ready())
  await t.settle(page)
  const p = await pass(t, page, 'still', 'replay-still')
  const still = await page.locator('.livemarks .ghost.still').count()
  t.check('replay reduced motion: the ghost stands where the card went, no travel', still === 1, `${still}`)
  await ctx.close()
  void p
}
