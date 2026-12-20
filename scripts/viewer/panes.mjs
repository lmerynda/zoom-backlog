// Where the map, Details and the log are at each size: what a person presses to see one of them. Shared by the suites.

/**
 * Brings Details into sight: on a phone the sheet opened from its grip, at 200% the bottom bar's Details pane (over the
 * map, which then is out of sight until Map), on a desktop the inspector beside the map, opened with its panel button where
 * it is put away (ui/inspector.ts: off by default at the portfolio and at a product).
 */
export async function details(page) {
  const s = await page.evaluate(() => ({ phone: matchMedia('(max-width: 699px)').matches, zoomed: matchMedia('(min-width: 700px) and (max-height: 599px)').matches, open: document.getElementById('sheet-grip').getAttribute('aria-expanded') === 'true', pane: document.documentElement.dataset.pane, off: document.documentElement.hasAttribute('data-inspector-off') }))
  if (s.phone && !s.open) { await page.locator('#sheet-grip').click(); await page.waitForTimeout(500) }
  if (!s.phone && !s.zoomed && s.off) { await page.locator('#btn-panel').click(); await page.waitForTimeout(300) }
  if (s.zoomed && s.pane !== 'details') { await page.locator('#modebar [data-pane="details"]').click(); await page.waitForTimeout(200) }
}
/** Back to the map from a 200% pane or a phone's Plan (the bottom bar's Map). */
export async function map(page) {
  if (await page.evaluate(() => (document.documentElement.dataset.pane ?? 'map') !== 'map')) { await page.locator('#modebar [data-pane="map"]').click(); await page.waitForTimeout(200) }
}

/**
 * Does something in Details and leaves the window as it was: where the control is out of sight (the inspector put away, a
 * 200% window on its map) Details comes first, and a 200% window is back on its map after.
 */
export async function inDetails(page, selector, act) {
  const control = page.locator(`#details ${selector}`)
  const pane = () => page.evaluate(() => document.documentElement.dataset.pane ?? 'map')
  const before = await pane()
  if (!(await control.isVisible())) await details(page)
  await act(control)
  if (before === 'map' && await pane() === 'details') await map(page)
}
