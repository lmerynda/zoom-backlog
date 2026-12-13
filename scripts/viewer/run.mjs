// Runs the per-feature browser suites in scripts/viewer/ (all, or those named) against one fake server and Vite.
import { readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { harness } from './harness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const named = process.argv.slice(2)
const suites = readdirSync(here).filter(f => f.endsWith('.mjs') && !['harness.mjs', 'run.mjs'].includes(f))
  .map(f => f.replace(/\.mjs$/, '')).filter(n => !named.length || named.includes(n)).sort()
if (named.length && suites.length !== named.length) { console.error(`no suite named ${named.filter(n => !suites.includes(n)).join(', ')}`); process.exit(2) }
const { t, close } = await harness()
let crashed = 0
for (const name of suites) {
  console.log(`\n== ${name}`)
  try { await (await import(pathToFileURL(`${here}/${name}.mjs`).href)).default(t) } catch (e) { console.log(`FAIL  ${name} crashed: ${e.stack ?? e}`); crashed++ }
}
t.check('no page errors in any suite', t.errors.length === 0, t.errors.slice(0, 3).join(' | '))
const failures = (await close()) + crashed
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
process.exit(failures ? 1 : 0)
