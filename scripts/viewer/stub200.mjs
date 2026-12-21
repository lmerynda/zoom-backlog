// A "+1 link" at 200%: its first click brings Details forward, its pane over the map, with the link's row lit and
// focused; that row goes on to the far card. Details is a pane of its own there, so without it the lit row was out of
// sight and the stub gone, nothing on the map to go on by (Payments' "Automate refund flow").
import { execFileSync } from 'node:child_process'
import { root } from './harness.mjs'

export default async function (t) {
  const { check } = t
  execFileSync(process.execPath, ['scripts/seed-program.mjs'], { cwd: root, env: { ...process.env, BACKLOG_URL: t.API_BASE }, stdio: 'ignore' })
  const p = await t.open('z200', '?in=i:atlas-payments:it-paym-e4')
  const stub = await p.evaluate(() => window.__zbChips().find(c => c.stub))
  check('stub200: the refund flow\'s link leaving the map is a "+1 link" on its card', stub?.near === 'i:atlas-payments:it-paym-4-1', JSON.stringify(stub))
  if (!stub) { await p.context().close(); return }
  const box = await p.locator('#canvas').boundingBox()
  await p.mouse.click(box.x + stub.pill[0] + stub.pill[2] / 2, box.y + stub.pill[1] + stub.pill[3] / 2)
  await t.settle(p); await p.waitForTimeout(100)
  const first = await p.evaluate(() => ({
    pane: document.documentElement.dataset.pane, sel: window.__zb.selected(),
    lit: document.querySelector('#details ul.links button.found')?.dataset.node ?? null, focus: document.activeElement?.dataset?.node ?? null,
  }))
  check('stub200: its first click selects the card, brings the Details pane forward and lights and focuses the link to Design fraud rules',
    first.pane === 'details' && first.sel === 'i:atlas-payments:it-paym-4-1' && first.lit === 'i:atlas-payments:it-paym-3-5' && first.focus === 'i:atlas-payments:it-paym-3-5', JSON.stringify(first))
  await t.shot(p, 'stub200-first-click')
  await p.locator('#details ul.links button.found').click(); await t.settle(p)
  const next = await p.evaluate(() => window.__zb.selected())
  check('stub200: the lit row goes on to Design fraud rules', next === 'i:atlas-payments:it-paym-3-5', next)
  await p.context().close()
}
