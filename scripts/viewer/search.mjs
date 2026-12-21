// Search, the navigator (src/ui/search.ts, src/ui/searchindex.ts): Astra 6.3's flaw 5 reproduced through the UI (a
// transcript added, found before grooming, found again after a groomer's change cites it), the arrow keys' preview that
// writes no history and Escape's exact return, the tabs and scope, the combobox wiring, a phone's full screen and 200%.
// It adds material to Trailhead and undoes its groomer change at the end, so later suites see Trailhead's plan as it was.
const LINE = 'This week show the next shuttle at Gate 4.'

export default async function (t) {
  const opts = p => p.evaluate(() => [...document.querySelectorAll('#search [role=option]')].map(o => ({ id: o.id, label: o.getAttribute('aria-label'), sel: o.getAttribute('aria-selected') })))
  const find = async (p, q) => {
    if (await p.locator('#search').isHidden()) await p.locator('#btn-search').click()
    await p.locator('#search input').fill(q)
    // The meetings' lines load once, when the search first opens.
    await p.waitForFunction(() => !document.querySelector('#search .empty') || !/Reading/.test(document.querySelector('#search .empty').textContent))
    await p.waitForTimeout(250)
  }
  const view = p => p.evaluate(() => ({ ...window.__zb.view(), url: location.search, len: history.length }))

  // ---- flaw 5, before grooming: a transcript added through Add material is found by its words, first, at every size
  {
    const p = await t.open('d1440', '?in=p:trailhead')
    await p.locator('#btn-material').click()
    await p.locator('#dlg-material input[name=title]').fill('Shuttle planning')
    await p.locator('#dlg-material textarea[name=text]').fill(['Shuttle planning', '', 'Ana: riders keep asking where the bus is.', LINE, 'Ben: and Gate 42 needs a sign too.'].join('\n'))
    await p.locator('#dlg-material [data-act=save-material]').click()
    await p.locator('#dlg-material').waitFor({ state: 'hidden' })
    await p.context().close()
  }
  for (const size of Object.keys(t.SIZES)) {
    const p = await t.open(size)
    await find(p, 'Gate 4')
    const o = await opts(p)
    t.check(`search ${size}: before grooming, "Gate 4" lists the new transcript's line first, as an exact phrase awaiting grooming`, /^Shuttle planning, line 4, awaiting grooming, Trailhead, line: “This week show the next shuttle at Gate 4\.”, Exact phrase$/.test(o[0]?.label ?? ''), o[0]?.label)
    t.check(`search ${size}: "Gate 42" is no exact match for "Gate 4"`, !o.some(x => x.label.includes('Gate 42') && x.label.endsWith('Exact phrase')), o.map(x => x.label).join(' | '))
    await t.shot(p, `search-before-${size}`)
    if (size === 'p390') await p.locator('#search [role=option]').first().tap()
    else await p.keyboard.press('Enter')
    await p.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).catch(() => {})
    const r = await p.evaluate(() => ({ reader: document.getElementById('reader').hidden ? null : document.getElementById('reader').textContent, line: document.querySelector('#reader li.cited')?.textContent, place: window.__zb.here().at(-1) }))
    t.check(`search ${size}: Enter on the line opens the meeting at it, said as found (not cited), the map on Trailhead`, !!r.reader && r.reader.includes('Found: line 4') && r.line === LINE && r.place === 'p:trailhead', JSON.stringify(r))
    await p.context().close()
  }

  // ---- flaw 5, after a groomer's change cites the line: the exact goal and the quote rank first, Enter goes to the goal
  const st = await t.api('/api/products/trailhead')
  const src = st.sources.find(s => s.title === 'Shuttle planning')
  const ev = { sourceId: src.id, from: 4, to: 4, quote: LINE }
  const groomed = await t.post('trailhead', { actor: 'groomer', runId: 'run-gate4', reason: 'Planned the Gate 4 arrival board from the shuttle call', ops: [
    { op: 'plan.set', before: st.plans.week, after: { ...st.plans.week, goal: 'Show the next shuttle at Gate 4', evidence: [ev] } },
    { op: 'item.create', item: { id: 'next-arrival', productId: 'trailhead', parentId: null, kind: 'item', title: 'Display next arrival', summary: 'The board shows the next shuttle.', horizon: 'week', status: 'open', rank: 9, blockedBy: [], evidence: [ev] } },
    { op: 'source.groomed', sourceIds: [src.id] },
  ] })
  t.check('search: setup, the groomer\'s change is made', typeof groomed.seq === 'number', JSON.stringify(groomed))
  for (const size of Object.keys(t.SIZES)) {
    const p = await t.open(size)
    await find(p, 'Gate 4')
    const o = await opts(p)
    const top = o.slice(0, 2).map(x => x.label)
    t.check(`search ${size}: after grooming, the exact goal ranks first, one decision with the quote it rests on`, top[0]?.startsWith('This week, Horizon, Trailhead, goal: Show the next shuttle at Gate 4') && /, with 1 quote[^:]*: “This week show the next shuttle at Gate 4\.”/.test(top[0] ?? ''), top.join(' | '))
    const rel = await p.evaluate(() => [...document.querySelectorAll('#search li.on .r-rel-line')].map(e => e.textContent))
    t.check(`search ${size}: the goal's row shows what was said under it`, !!rel[0]?.startsWith('Said“This week show the next shuttle'), rel.join(' | '))
    t.check(`search ${size}: the cited line is listed once`, o.filter(x => x.label.includes('“This week show the next shuttle')).length === 1, o.map(x => x.label).join(' | '))
    const sections = await p.evaluate(() => [...document.querySelectorAll('#search .r-head')].map(e => e.textContent))
    t.check(`search ${size}: every exact match is listed first, whatever it is`, sections[0] === 'Exact matches', sections.join(', '))
    const all = await p.evaluate(() => document.querySelector('#search [role=tab][data-tab=all]')?.textContent)
    t.check(`search ${size}: the All tab counts the rows listed, one per decision`, all === `All${o.length}`, `${all} | ${o.length} rows`)
    await t.shot(p, `search-after-${size}`)
    if (size === 'p390') await p.locator('#search [role=option]').first().tap()
    else await p.keyboard.press('Enter')
    await t.settle(p)
    t.check(`search ${size}: Enter goes to the goal's horizon`, (await p.evaluate(() => window.__zb.selected())) === 'h:trailhead:week', await p.evaluate(() => window.__zb.selected()))
    await p.context().close()
  }

  // ---- the preview pane and its actions
  {
    const p = await t.open('d1440')
    await find(p, 'Gate 4')
    // The quote is folded into the goal's decision: its preview is one press from the goal's.
    const rel = p.locator('#search .preview [data-act="pv-related"][data-group="quote"]')
    t.check('search d1440: the goal\'s preview lists the quote of its decision', (await rel.count()) === 1 && /^Said in Shuttle planning, line 4 →$/.test((await rel.textContent()) ?? ''), await rel.textContent().catch(() => ''))
    await rel.click()
    const pane = await p.evaluate(() => ({ text: document.querySelector('#search .preview').innerText, hit: document.querySelector('#search .preview .pv-lines li.hit')?.textContent, acts: [...document.querySelectorAll('#search .preview button')].map(b => b.textContent) }))
    t.check('search d1440: the quote\'s preview shows it in its meeting, the card citing it with its horizon and status, Read meeting and Open on map', pane.hit === LINE && pane.text.includes('Display next arrival') && pane.text.includes('This week · Open') && pane.acts.join() === 'Read meeting,Open on map', JSON.stringify(pane))
    await p.locator('#search [data-act=read-meeting]').click()
    await p.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).catch(() => {})
    const r = await p.evaluate(() => ({ cited: document.querySelector('#reader li.cited')?.textContent, said: document.getElementById('reader').textContent.includes('Cited: line 4'), sel: window.__zb.selected() }))
    t.check('search d1440: Read meeting opens the meeting at the quote, the citing item selected behind it', r.cited?.startsWith(LINE) && r.said && r.sel === 'i:trailhead:next-arrival', JSON.stringify(r))
    await p.context().close()
  }

  // ---- the arrow keys preview on the map with no step in history; Escape returns the exact view and selection
  {
    const p = await t.open('d1440', '?in=p:harbor&at=h:harbor:month')
    const before = await view(p)
    await find(p, 'Gate 4')
    await p.keyboard.press('ArrowDown')
    // A preview is no rest of the view's (it writes no address), so it is waited out by its flight.
    await p.waitForTimeout(400)
    await p.waitForFunction(() => !window.__zb.flying())
    await p.waitForTimeout(250)
    const mid = await view(p)
    const second = await p.evaluate(() => document.querySelector('#search li.on')?.dataset.card)
    t.check('search d1440: an arrow previews the result on the map, selected, with no history entry and the address unchanged', !!second && mid.selected === second && mid.len === before.len && mid.url === before.url, JSON.stringify({ second, before, mid }))
    const card = await p.evaluate(id => window.__zb.cardRect(id), second)
    const box = await p.evaluate(() => document.getElementById('search').getBoundingClientRect().bottom - document.getElementById('stage').getBoundingClientRect().top)
    t.check('search d1440: the previewed card lands in sight below the search, not under it', !!card && card[1] >= box - 1 && card[3] > 20, JSON.stringify({ card, box }))
    await t.shot(p, 'search-preview-d1440')
    await p.keyboard.press('Escape')
    await t.settle(p)
    const after = await view(p)
    const same = Math.abs(after.x - before.x) < 1e-6 && Math.abs(after.y - before.y) < 1e-6 && Math.abs(after.z / before.z - 1) < 1e-9
    t.check('search d1440: Escape returns the exact camera, selection and place, the address and history as they were', same && after.selected === before.selected && after.here === before.here && after.url === before.url && after.len === before.len, JSON.stringify({ before, after }))
    t.check('search d1440: Escape gives focus back to the opener', await p.evaluate(() => document.activeElement?.id === 'btn-search'))
    // After previews, Enter's step leaves from where the search opened: Back returns there.
    await find(p, 'Gate 4')
    await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300); await p.keyboard.press('ArrowUp'); await p.waitForTimeout(300)
    await p.keyboard.press('Enter')
    await t.settle(p)
    await p.keyboard.press('Alt+ArrowLeft')
    await t.settle(p)
    const back = await view(p)
    t.check('search d1440: after previews, Back from the result returns to the view the search opened on', back.here === before.here && back.selected === before.selected, JSON.stringify({ before, back }))
    await p.context().close()
  }

  // ---- the combobox, the tabs and the scope
  {
    const p = await t.open('d1440', '?in=p:trailhead')
    await find(p, 'shuttle')
    await p.keyboard.press('ArrowDown')
    const combo = await p.evaluate(() => { const i = document.querySelector('#search input'); return { role: i.getAttribute('role'), controls: i.getAttribute('aria-controls'), list: document.querySelector('#search [role=listbox]').id, active: i.getAttribute('aria-activedescendant'), expanded: i.getAttribute('aria-expanded') } })
    const o = await opts(p)
    t.check('search: the input is a combobox on the listbox, the active option its descendant and the only one selected', combo.role === 'combobox' && combo.controls === combo.list && combo.expanded === 'true' && combo.active === 'search-opt-1' && o.filter(x => x.sel === 'true').map(x => x.id).join() === 'search-opt-1', JSON.stringify({ combo, sel: o.map(x => x.sel) }))
    const tabs = await p.evaluate(() => [...document.querySelectorAll('#search [role=tab]')].map(b => b.textContent))
    t.check('search: the filter tabs say how many each holds', tabs.length === 5 && tabs[0].startsWith('All') && tabs.some(x => /^Meetings\d+$/.test(x)), tabs.join(' | '))
    await p.locator('#search [role=tab][data-tab=meeting]').click()
    const meet = await opts(p)
    t.check('search: the Meetings tab lists only quotes and meetings', meet.length > 0 && meet.every(x => /line|Material/.test(x.label)), meet.map(x => x.label).join(' | '))
    await p.locator('#search [role=tab][data-tab=all]').click()
    const scope = await p.evaluate(() => [...document.querySelectorAll('#search select.scope option')].map(o => o.textContent))
    t.check('search: the scope offers Everywhere and the product the view is in', scope.join() === 'Everywhere,In Trailhead', scope.join())
    await p.locator('#search select.scope').selectOption({ label: 'In Trailhead' })
    await p.locator('#search input').fill('harbor')
    await p.waitForTimeout(200)
    t.check('search: scoped to Trailhead, Harbor Notes is not found', (await opts(p)).every(x => !x.label.startsWith('Harbor Notes')), (await opts(p)).map(x => x.label).join(' | '))
    // Tab stays in the search: input, scope, the tab, the preview's buttons, Close.
    await p.locator('#search select.scope').selectOption({ label: 'Everywhere' })
    await p.locator('#search input').fill('shuttle')
    await p.waitForTimeout(200)
    await p.locator('#search input').focus()
    const stops = []
    for (let k = 0; k < 6; k++) { await p.keyboard.press('Tab'); stops.push(await p.evaluate(() => { const a = document.activeElement; return a.closest('#search') ? (a.dataset.act ?? a.dataset.tab ?? a.tagName) : 'outside' })) }
    t.check('search: Tab moves through the search\'s own controls and never leaves it', !stops.includes('outside') && stops.includes('SELECT') && stops.includes('all') && stops.includes('open-on-map') && stops.includes('close-search'), stops.join(' > '))
    await p.context().close()
  }

  // ---- a phone: the whole screen, results over one expanded preview; a first tap previews, a second goes
  {
    const p = await t.open('p390')
    await find(p, 'shuttle')
    const geo = await p.evaluate(() => { const s = document.getElementById('search').getBoundingClientRect(), l = document.querySelector('#search .results').getBoundingClientRect(), v = document.querySelector('#search .preview').getBoundingClientRect(); return { s: [s.left, s.top, s.width, s.height], vw: innerWidth, vh: innerHeight, listTop: l.top, listBottom: l.bottom, pvTop: v.top, pvBottom: v.bottom } })
    t.check('search p390: the search is the whole screen, the results over the preview', geo.s[0] === 0 && geo.s[1] === 0 && geo.s[2] === geo.vw && Math.abs(geo.s[3] - geo.vh) < 2 && geo.listBottom <= geo.pvTop + 1 && geo.pvBottom <= geo.vh && geo.pvBottom - geo.pvTop > 120, JSON.stringify(geo))
    const n = (await opts(p)).length
    if (n > 1) {
      await p.locator('#search [role=option]').nth(1).tap()
      const s1 = await p.evaluate(() => ({ open: !document.getElementById('search').hidden, active: document.querySelector('#search input').getAttribute('aria-activedescendant') }))
      t.check('search p390: a first tap on a result previews it and stays in the search', s1.open && s1.active === 'search-opt-1', JSON.stringify(s1))
      await t.shot(p, 'search-phone-preview-p390')
      const go = await p.locator('#search .preview [data-act=open-on-map]').boundingBox()
      t.check('search p390: Open on map is a 44 px touch target', go.height >= 44, JSON.stringify(go))
      await p.locator('#search [role=option]').nth(1).tap()
      await t.settle(p)
      t.check('search p390: a second tap goes', await p.locator('#search').isHidden())
    }
    await p.context().close()
  }

  // ---- 200%: the search fills the window, results beside the preview, both readable
  {
    const p = await t.open('z200')
    await find(p, 'shuttle')
    const geo = await p.evaluate(() => { const s = document.getElementById('search').getBoundingClientRect(), l = document.querySelector('#search .results').getBoundingClientRect(), v = document.querySelector('#search .preview').getBoundingClientRect(); return { s: [s.left, s.top, s.right, s.bottom], vw: innerWidth, vh: innerHeight, l: [l.left, l.width, l.height], v: [v.left, v.width, v.height] } })
    t.check('search z200: the search is inside the window, the list and the preview side by side, each at least 280 by 200', geo.s[0] >= 0 && geo.s[1] >= 0 && geo.s[2] <= geo.vw && geo.s[3] <= geo.vh && geo.v[0] >= geo.l[0] + geo.l[1] - 1 && geo.l[1] >= 280 && geo.v[1] >= 280 && geo.l[2] >= 200 && geo.v[2] >= 200, JSON.stringify(geo))
    await p.context().close()
  }

  // Trailhead's plan as it was for the suites after this one (the added material stays: material cannot be undone).
  const undo = await t.api(`/api/products/trailhead/changes/${groomed.seq}/undo`, { method: 'POST' })
  t.check('search: teardown, the groomer\'s change is undone', typeof undo.seq === 'number', JSON.stringify(undo))

  // ---- a meeting gone to, and the search opened again before its text has loaded: the reader stays out of the way
  {
    const p = await t.open('d1440', '?in=p:harbor')
    await find(p, 'Retro notes')
    const held = []
    let hold = true
    await p.route(/\/api\/products\/harbor\/sources\//, r => { if (hold) held.push(r); else void r.continue() })
    await p.keyboard.press('Enter')
    for (let k = 0; k < 100 && !held.length; k++) await p.waitForTimeout(50)
    await p.keyboard.press('/')
    await p.keyboard.type('sy')
    hold = false
    const loaded = p.waitForResponse(/\/api\/products\/harbor\/sources\//)
    for (const r of held) void r.continue()
    await loaded; await p.waitForTimeout(400)
    await p.keyboard.type('nc')
    const s = await p.evaluate(() => ({ search: !document.getElementById('search').hidden, typed: document.querySelector('#search input').value, reader: !document.getElementById('reader').hidden }))
    t.check('search d1440: opened again while a meeting loads, it keeps the keyboard and no reader opens over it', held.length > 0 && s.search && s.typed === 'sync' && !s.reader, `held ${held.length} ${JSON.stringify(s)}`)
    await p.keyboard.press('Escape')
    await find(p, 'Retro notes'); await p.keyboard.press('Enter')
    const opened = await p.waitForFunction(() => !document.getElementById('reader').hidden, null, { timeout: 5000 }).then(() => true, () => false)
    t.check('search d1440: gone to again, the meeting opens', opened)
    await p.context().close()
  }
}
