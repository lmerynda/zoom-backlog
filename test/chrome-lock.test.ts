import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const mod = pathToFileURL(join(process.cwd(), 'scripts/chrome-lock.mjs')).href
/** A process that takes the lock, says "held", and ends after `ms`. */
const holder = (env: Record<string, string | undefined>, ms = 0, times = 1) => {
  const c = spawn(process.execPath, ['--input-type=module', '-e', `import { holdChromeLock } from '${mod}'; for (let k = 0; k < ${times}; k++) await holdChromeLock(); console.log('held'); setTimeout(() => {}, ${ms})`], { env: { ...process.env, CHROME_LOCK: undefined, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  c.stdout.on('data', d => { out += d }); c.stderr.on('data', d => { out += d })
  return { out: () => out, done: new Promise<number>(r => c.on('exit', code => r(code ?? -1))) }
}

describe('chrome lock', () => {
  it('refuses to start with CHROME_LOCK unset', async () => {
    const h = holder({})
    expect(await h.done).toBe(2)
    expect(h.out()).toContain('CHROME_LOCK is not set')
  })
  it('runs at once with CHROME_LOCK=none', async () => {
    const h = holder({ CHROME_LOCK: 'none' })
    expect(await h.done).toBe(0)
    expect(h.out()).toContain('held')
  })
  it('waits while another run holds the lock, then takes it and frees it at exit', async () => {
    const lock = join(mkdtempSync(join(tmpdir(), 'zb-lock-')), 'chrome lock ü')
    mkdirSync(lock)
    const h = holder({ CHROME_LOCK: lock })
    await new Promise(r => setTimeout(r, 1500))
    expect(h.out()).not.toContain('held')
    rmdirSync(lock)
    expect(await h.done).toBe(0)
    expect(h.out()).toContain('held')
    expect(existsSync(lock)).toBe(false)
  }, 20000)
  it('a second hold in the same run does not wait on its own lock', async () => {
    const lock = join(mkdtempSync(join(tmpdir(), 'zb-lock-')), 'lock')
    const h = holder({ CHROME_LOCK: lock }, 0, 2)
    expect(await h.done).toBe(0)
    expect(h.out()).toContain('held')
    expect(existsSync(lock)).toBe(false)
  }, 20000)
})
