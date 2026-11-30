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
const server = createApp(store, process.env.BACKLOG_DIST ?? join(import.meta.dirname, '..', 'dist'))
server.listen(port, () => console.log(`zoom-backlog listening on ${port}, data in ${dataDir}`))
