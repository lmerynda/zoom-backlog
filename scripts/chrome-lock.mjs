// One headless Chromium at a time on a shared machine: the browser suites take the lock folder CHROME_LOCK names before
// they launch (mkdir is atomic; a folder untouched for 20 minutes is a dead run's and is taken over; a held lock is
// touched every 5 minutes; it is removed when the process ends). CHROME_LOCK=none runs without one, for a machine of
// your own or a caller that already holds it. Unset, the suites refuse to start rather than run unlocked by accident.
import { mkdirSync, rmdirSync, statSync, utimesSync } from 'node:fs'

const STALE_MS = 20 * 60_000, BEAT_MS = 5 * 60_000
let held = false

export async function holdChromeLock() {
  const lock = process.env.CHROME_LOCK
  if (!lock) {
    console.error('CHROME_LOCK is not set: name the lock folder shared by every browser run on this machine, or CHROME_LOCK=none to run without one.')
    process.exit(2)
  }
  if (lock === 'none' || held) return
  for (let waited = false; ; waited = true) {
    try { mkdirSync(lock); break } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > STALE_MS) rmdirSync(lock) } catch { /* taken or gone meanwhile */ }
      if (!waited) console.error(`waiting for the browser lock ${lock}`)
      await new Promise(r => setTimeout(r, 3000))
    }
  }
  held = true
  const beat = setInterval(() => { try { const t = new Date(); utimesSync(lock, t, t) } catch { /* gone */ } }, BEAT_MS)
  beat.unref()
  const free = () => { clearInterval(beat); try { rmdirSync(lock) } catch { /* already free */ } }
  process.on('exit', free)
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { free(); process.exit(130) })
}
