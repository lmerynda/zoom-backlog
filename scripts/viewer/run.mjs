// Runs the per-feature browser suites in scripts/viewer/ (all, or those named), each against a fresh fake server, Vite
// and browser, so what one suite adds (products, material, changes) never changes what the next one sees.
import { readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { harness } from './harness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const named = process.argv.slice(2)
const suites = readdirSync(here).filter(f => f.endsWith('.mjs') && !['harness.mjs', 'panes.mjs', 'run.mjs'].includes(f))
  .map(f => f.replace(/\.mjs$/, '')).filter(n => !named.length || named.includes(n)).sort()
if (named.length && suites.length !== named.length) { console.error(`no suite named ${named.filter(n => !suites.includes(n)).join(', ')}`); process.exit(2) }
let failures = 0
for (const name of suites) {
  console.log(`\n== ${name}`)
  const { t, close } = await harness()
  try { await (await import(pathToFileURL(`${here}/${name}.mjs`).href)).default(t) } catch (e) { console.log(`FAIL  ${name} crashed: ${e.stack ?? e}`); failures++ }
  t.check(`${name}: no page errors`, t.errors.length === 0, t.errors.slice(0, 3).join(' | '))
  failures += await close()
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
