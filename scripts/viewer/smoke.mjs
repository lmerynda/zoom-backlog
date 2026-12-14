// The harness itself: each size opens on the portfolio with no page errors.
export default async function (t) {
  for (const size of Object.keys(t.SIZES)) {
    const page = await t.open(size)
    t.check(`smoke ${size}: opens on the portfolio`, (await t.here(page)).join() === '', (await t.here(page)).join())
    await page.context().close()
  }
}
