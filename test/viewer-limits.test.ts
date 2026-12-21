import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const { limitCalls, revive, stop, within } = await import(pathToFileURL(join(process.cwd(), 'scripts/viewer/limits.mjs')).href)

const never = () => new Promise<never>(() => {})
class Mouse { move() { return never() } }
class Page {
  mouse = new Mouse()
  evaluate(answer?: string) { return answer === undefined ? never() : Promise.resolve(answer) }
  waitForTimeout(ms: number) { return new Promise(r => setTimeout(r, ms)) }
  waitForFunction(_: string, o: { timeout: number }) { return new Promise((_r, no) => setTimeout(() => no(new Error('its own limit')), o.timeout)) }
  url() { return 'here' }
}
class Browser { newPage() { return Promise.resolve(new Page()) } }

describe('a viewer suite waits for nothing without a limit', () => {
  it('a browser call that never answers fails with its name and the step before it', async () => {
    const page = await limitCalls(new Browser(), 60, () => 'R9 K1 pinch').newPage()
    await expect(page.evaluate()).rejects.toThrow('Page.evaluate, after "R9 K1 pinch", gave no answer in 0.06 s')
    await expect(page.mouse.move()).rejects.toThrow('Mouse.move, after "R9 K1 pinch", gave no answer in 0.06 s')
    const e = await page.evaluate().catch((x: Error) => x) as Error
    expect(e.stack).toContain('viewer-limits.test.ts')
  })
  it('an answer comes through, and a wait has the time it asks for', async () => {
    const page = await limitCalls(new Browser(), 60, () => '').newPage()
    expect(await page.evaluate('answer')).toBe('answer')
    expect(page.url()).toBe('here')
    await page.waitForTimeout(150)
    await expect(page.waitForFunction('', { timeout: 150 })).rejects.toThrow('its own limit')
  })
  it('ending a server that has ended already waits for nothing', async () => {
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
    await within(5000, () => 'the first end', stop(c))
    await within(1000, () => 'the second end', stop(c))
    expect(c.exitCode ?? c.signalCode).not.toBeNull()
  })
  it('a server that ended by itself is started again and said, with how it ended; one that runs is left alone', async () => {
    const said: string[] = [], begin = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
    const dead = spawn(process.execPath, ['-e', 'process.exit(3)'])
    await within(5000, () => 'the end', new Promise(r => dead.once('exit', r)))
    const next = await revive(dead, begin, (how: string) => said.push(how))
    expect(said).toEqual(['code 3'])
    expect(await revive(next, begin, (how: string) => said.push(how))).toBe(next)
    expect(said).toHaveLength(1)
    await stop(next)
  })
})

it('the runner takes the suites alone, none of the files they share', () => {
  const run = spawnSync(process.execPath, ['scripts/viewer/run.mjs', 'harness', 'limits', 'panes', 'run'], { encoding: 'utf8', timeout: 30_000 })
  expect(run.stderr.trim()).toBe('no suite named harness, limits, panes, run')
  expect(run.status).toBe(2)
}, 30_000)
