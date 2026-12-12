import { isIPv6, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createApp } from './app.ts'
import { Store } from './store.ts'

const port = Number(process.env.PORT ?? 5190)
// Where the data lives is deployment, not source: the deployment names it, outside this repo.
const dataDir = process.env.BACKLOG_DATA
if (!dataDir) {
  console.error('Set BACKLOG_DATA to the data folder (outside the repo: transcripts are private).')
  process.exit(2)
}

const store = new Store(dataDir)
await store.load()
// There is no sign-in and the transcripts are private: only this PC by default. HOST opts in to another address.
const host = process.env.HOST || '127.0.0.1'
const server = createApp(store, process.env.BACKLOG_DIST ?? join(import.meta.dirname, '..', 'dist'), host)
server.listen(port, host, () => {
  const { address } = server.address() as AddressInfo
  console.log(`zoom-backlog listening on http://${isIPv6(address) ? `[${address}]` : address}:${port}, data in ${dataDir}`)
})
