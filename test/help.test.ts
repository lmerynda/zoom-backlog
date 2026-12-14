// Help lists each key once: two slices merged one key's row twice, and Help no longer fit 1440x900 whole.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const html = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8')
const keys = html.slice(html.indexOf('<dl class="keys">'), html.indexOf('</dl>'))
const rows = [...keys.matchAll(/<dt class="(\w)">(.*?)<\/dt>/g)].map(m => `${m[1]} ${m[2]}`)

describe('Help', () => {
  it('lists its keys', () => {
    expect(rows.length).toBeGreaterThan(10)
    expect(rows).toContain('k <kbd>B</kbd>')
  })
  it('names each key once for each kind of screen', () => {
    expect(rows.filter((r, k) => rows.indexOf(r) !== k)).toEqual([])
  })
})
