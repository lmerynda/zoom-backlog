import { join } from 'node:path'
import { createApp } from './app.ts'
import { Store } from './store.ts'

const port = Number(process.env.PORT ?? 5190)
const dataDir = process.env.BACKLOG_DATA ?? 'data'

const store = new Store(dataDir)
await store.load()
const server = createApp(store, process.env.BACKLOG_DIST ?? join(import.meta.dirname, '..', 'dist'))
server.listen(port, () => console.log(`zoom-backlog listening on ${port}, data in ${dataDir}`))
