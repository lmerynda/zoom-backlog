import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const run = (dir: string) => execFileSync(process.execPath, ['scripts/migrate-slots.mjs', dir], { encoding: 'utf8' })
const folder = (products: unknown[]) => { const d = mkdtempSync(join(tmpdir(), 'zb-slots-')); writeFileSync(join(d, 'products.json'), JSON.stringify(products)); return d }
const read = (d: string) => JSON.parse(readFileSync(join(d, 'products.json'), 'utf8'))

describe('migrate-slots', () => {
  it('gives products slots in file order, keeps a copy, and a second run changes nothing', () => {
    const d = folder([{ id: 'b', name: 'Bé', vision: 'ü' }, { id: 'a', name: 'A', vision: '' }])
    run(d)
    expect(read(d)).toEqual([{ id: 'b', name: 'Bé', vision: 'ü', slot: 0 }, { id: 'a', name: 'A', vision: '', slot: 1 }])
    expect(existsSync(join(d, 'products.json.before-slots'))).toBe(true)
    expect(run(d)).toContain('nothing to do')
  })
  it('an empty portfolio is already migrated', () => {
    expect(run(folder([]))).toContain('nothing to do')
  })
  it('refuses a half-migrated file', () => {
    const d = folder([{ id: 'a', name: 'A', vision: '', slot: 3 }, { id: 'b', name: 'B', vision: '' }])
    expect(() => run(d)).toThrow()
    expect(read(d)[1].slot).toBeUndefined()
  })
})
