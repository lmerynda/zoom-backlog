// A stand-in for server/main.ts while developing the viewer: the same HTTP API (src/core/types.ts) over an
// in-memory fixture of three invented products. State is a fold over each product's change log, as in
// docs/design.md, so edits, undo and live events behave like the real thing. Run: node scripts/fake-server.mjs [port]
import { createServer } from 'node:http'
import { undoReason } from '../src/core/undo.ts'

const PORT = Number(process.argv[2] ?? process.env.PORT ?? 5190)

// ---------------------------------------------------------------- fixture

const harborNotes = [
  'Planning call, 24 Nov',
  '',
  'Maya: First thing, the sync bug. People lose edits when they go offline on the train.',
  'Maya: It is the number one complaint in the store reviews this month.',
  'Dev: The queue of unsent edits is only in memory, so a restart drops it.',
  'Dev: We should persist the queue to disk before anything else touches sync.',
  'Maya: Agreed. After that, conflicts. Two phones editing one note should merge, not overwrite.',
  'Dev: Merging needs the persisted queue, so conflicts wait for it.',
  '',
  'Sam: On search, people type three letters and get nothing.',
  'Sam: We need prefix matching and a recent-notes list on the empty search screen.',
  'Maya: Prefix matching this month, recent notes can ride along.',
  'Dev: Highlighting the hit inside the note is a nice extra but not urgent.',
  '',
  'Sam: Sharing a note by link keeps coming up in interviews.',
  'Maya: Real, but later. Sync first, search second.',
  'Dev: Sharing needs accounts, and accounts are a big piece of work.',
  '',
  'Maya: Small things. The dark theme flashes white on launch.',
  'Dev: One line fix, I can do it this week.',
  'Sam: The export button is hidden three menus deep.',
  'Maya: Move it to the note menu, that is easy.',
  'Maya: Goal for the week: nobody loses a note offline.',
  'Maya: Goal for the month: sync you can trust, and search that finds things.',
]

const harborRetro = [
  'Retro notes, 17 Nov',
  '',
  'Release went out on Tuesday, two crashes on older tablets.',
  'The tablet crash is the image cache growing without bound.',
  'Keyboard shortcuts for the desktop build were asked for twice.',
  'Idea: a weekly digest of notes you have not opened.',
]

const ledgerLines = [
  'Customer call, 25 Nov',
  '',
  'Rosa: I send twelve invoices a month and chase half of them by hand.',
  'Rosa: A reminder that goes out by itself three days after the due date would save me an afternoon.',
  'Dev: Reminders need the email templates, which we do not have.',
  'Rosa: Also the PDF cuts off my logo on the right.',
  'Dev: That is a margin bug in the PDF layout, quick to fix.',
  'Rosa: Tax lines. I need two rates on one invoice.',
  'Dev: Two rates means the totals code changes, that is the risky part.',
  'Rosa: Goal for me is simple: get paid faster.',
]

const trailLines = [
  'Founders sync, 26 Nov',
  '',
  'We have the map screen and nothing else. Next is saving a route.',
  'Elevation profile would make the route screen worth opening.',
  'Weather for the trailhead, but only if a free source exists.',
]

const T0 = Date.parse('2026-11-26T09:00:00Z')
const at = n => new Date(T0 + n * 3600e3).toISOString()
// The plans' windows run from this week's Monday (worked out from today, as NEXT_QUARTER is), so the fixture's plans
// are current whatever day it runs; a suite that needs them ended fixes the page's clock past `W.to`.
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const MONDAY = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d })()
const plus = n => { const d = new Date(MONDAY); d.setDate(d.getDate() + n); return iso(d) }
const W = { from: plus(0), to: plus(6) }
const M = { from: plus(0), to: plus(30) }
const NEXT_QUARTER = (() => { const d = new Date(), i = d.getFullYear() * 4 + Math.floor(d.getMonth() / 3) + 1; return `${Math.floor(i / 4)}-Q${(i % 4) + 1}` })()

const sources = {
  harbor: [
    { id: 's1', kind: 'transcript', title: 'Planning call, 24 Nov', occurredOn: '2026-11-24', lines: harborNotes },
    { id: 's2', kind: 'notes', title: 'Retro notes, 17 Nov', occurredOn: '2026-11-17', lines: harborRetro },
  ],
  ledgerly: [{ id: 's1', kind: 'transcript', title: 'Customer call, 25 Nov', occurredOn: '2026-11-25', lines: ledgerLines }],
  trailhead: [{ id: 's1', kind: 'notes', title: 'Founders sync, 26 Nov', occurredOn: '2026-11-26', lines: trailLines }],
}

const cite = (product, sid, needle, extra = 0) => {
  const lines = sources[product].find(s => s.id === sid).lines
  const k = lines.findIndex(l => l.includes(needle))
  if (k < 0) throw new Error(`fixture: ${needle} not in ${product}/${sid}`)
  return { sourceId: sid, from: k + 1, to: k + 1 + extra, quote: lines.slice(k, k + 1 + extra).join('\n') }
}

const it = (product, id, f) => ({ id, productId: product, parentId: null, kind: 'item', title: '', summary: '', horizon: 'later', status: 'open', rank: 1, blockedBy: [], evidence: [], ...f })

function seedHarbor() {
  const p = 'harbor'
  const items = [
    it(p, 'e-sync', { kind: 'epic', title: 'Sync you can trust', summary: 'Edits made offline are never lost and two devices merge instead of overwriting each other.', horizon: 'week', rank: 1, evidence: [cite(p, 's1', 'number one complaint')] }),
    it(p, 'sync-queue', { parentId: 'e-sync', title: 'Persist the unsent edit queue to disk', summary: 'The queue survives a restart or a crash. Done when airplane-mode edits are still there after killing the app.', horizon: 'week', rank: 1, evidence: [cite(p, 's1', 'only in memory'), cite(p, 's1', 'persist the queue')] }),
    it(p, 'sync-retry', { parentId: 'e-sync', title: 'Retry sends with backoff', summary: 'A failed send is retried at growing intervals until the network is back.', horizon: 'week', rank: 2, blockedBy: ['sync-queue'] }),
    it(p, 'sync-merge', { parentId: 'e-sync', title: 'Merge edits from two devices', summary: 'Concurrent edits to one note are merged by paragraph; a true clash keeps both versions.', horizon: 'month', rank: 3, blockedBy: ['sync-queue'], evidence: [cite(p, 's1', 'should merge, not overwrite'), cite(p, 's1', 'conflicts wait for it')] }),
    it(p, 'dark-flash', { title: 'Stop the white flash of the dark theme at launch', summary: 'The splash and first frame use the theme background. Done when launching in dark mode never shows white.', horizon: 'week', rank: 2, evidence: [cite(p, 's1', 'flashes white')] }),
    it(p, 'export-menu', { title: 'Move Export into the note menu', summary: 'Export is one tap from a note instead of three menus deep.', horizon: 'week', rank: 3, evidence: [cite(p, 's1', 'three menus deep', 1)] }),
    it(p, 'e-search', { kind: 'epic', title: 'Search that finds things', summary: 'Searching finds notes from the first letters and the empty screen is useful.', horizon: 'month', rank: 1, evidence: [cite(p, 's1', 'three letters and get nothing')] }),
    it(p, 'search-prefix', { parentId: 'e-search', title: 'Prefix matching in search', summary: 'Typing three letters finds notes whose words start with them.', horizon: 'month', rank: 1, evidence: [cite(p, 's1', 'prefix matching and a recent')] }),
    it(p, 'search-recent', { parentId: 'e-search', title: 'Recent notes on the empty search screen', summary: 'Before typing, the search screen lists the notes opened last.', horizon: 'month', rank: 2, evidence: [cite(p, 's1', 'recent notes can ride')] }),
    it(p, 'search-highlight', { parentId: 'e-search', title: 'Highlight the hit inside the note', summary: 'Opening a result scrolls to and marks the matching words.', horizon: 'month', rank: 3, evidence: [cite(p, 's1', 'Highlighting the hit')] }),
    it(p, 'tablet-crash', { title: 'Cap the image cache on older tablets', summary: 'The cache is bounded by size so older tablets stop crashing.', horizon: 'month', rank: 2, evidence: [cite(p, 's2', 'image cache growing')] }),
    it(p, 'e-share', { kind: 'epic', title: 'Share a note by link', summary: 'A note can be shared with a link that opens it read-only.', horizon: 'later', rank: 1, blockedBy: ['accounts'], evidence: [cite(p, 's1', 'Sharing a note by link')] }),
    it(p, 'accounts', { title: 'Accounts and sign-in', summary: 'People can sign in so notes belong to someone. A large piece of work.', horizon: 'later', rank: 2, evidence: [cite(p, 's1', 'accounts are a big piece')] }),
    it(p, 'shortcuts', { title: 'Keyboard shortcuts in the desktop build', summary: 'The common actions have shortcuts, listed in a help sheet.', horizon: 'later', rank: 3, evidence: [cite(p, 's2', 'Keyboard shortcuts')] }),
    it(p, 'digest', { title: 'Weekly digest of unopened notes', summary: 'A short weekly summary resurfaces notes that were never reopened.', horizon: 'later', rank: 4, evidence: [cite(p, 's2', 'weekly digest')] }),
    it(p, 'release-tues', { title: 'Ship the Tuesday release', summary: 'The release went out.', horizon: 'week', status: 'done', rank: 9, evidence: [cite(p, 's2', 'Release went out')] }),
  ]
  const groom = {
    actor: 'groomer', runId: 'run-1', ops: [], reason: '',
  }
  const changes = []
  const push = (actor, runId, reason, ops, hours) => changes.push({ actor, runId, reason, ops, at: at(hours) })
  push('user', null, 'Added the planning call transcript', [{ op: 'source.add', source: { id: 's1', productId: p, kind: 'transcript', title: sources.harbor[0].title, occurredOn: '2026-11-24', addedAt: at(1), lines: harborNotes } }], 1)
  push('user', null, 'Added the retro notes', [{ op: 'source.add', source: { id: 's2', productId: p, kind: 'notes', title: sources.harbor[1].title, occurredOn: '2026-11-17', addedAt: at(2), lines: harborRetro } }], 2)
  push('groomer', 'run-1', 'Offline sync is the top complaint and unlocks merging: made it an epic for this week', items.filter(i => ['e-sync', 'sync-queue', 'sync-retry', 'sync-merge'].includes(i.id)).map(item => ({ op: 'item.create', item })), 3)
  push('groomer', 'run-1', 'Small fixes the call settled on', items.filter(i => ['dark-flash', 'export-menu'].includes(i.id)).map(item => ({ op: 'item.create', item })), 3)
  push('groomer', 'run-1', 'Search, split into three steps', items.filter(i => i.id.startsWith('search') || i.id === 'e-search').map(item => ({ op: 'item.create', item })), 4)
  push('groomer', 'run-1', 'Items from the retro and later ideas', items.filter(i => ['tablet-crash', 'e-share', 'accounts', 'shortcuts', 'digest', 'release-tues'].includes(i.id)).map(item => ({ op: 'item.create', item })), 4)
  push('groomer', 'run-1', 'The call set both goals', [
    { op: 'plan.set', before: null, after: { horizon: 'week', goal: 'Nobody loses a note offline.', ...W, evidence: [cite(p, 's1', 'Goal for the week')] } },
    { op: 'plan.set', before: null, after: { horizon: 'month', goal: 'Sync you can trust, and search that finds things.', ...M, evidence: [cite(p, 's1', 'Goal for the month')] } },
  ], 5)
  push('groomer', 'run-1', 'Read both sources', [{ op: 'source.groomed', sourceIds: ['s1', 's2'] }], 5)
  push('user', null, 'Moved "Cap the image cache on older tablets" to This month', [{ op: 'item.update', id: 'tablet-crash', before: { horizon: 'later' }, after: { horizon: 'month' } }], 20)
  void groom
  return { product: { id: 'harbor', name: 'Harbor Notes', vision: 'A calm note app for people who write on the move: fast, offline, and never loses a thought.', slot: 0 }, changes }
}

function seedLedgerly() {
  const p = 'ledgerly'
  const items = [
    it(p, 'pdf-logo', { title: 'Fix the logo cut off in the invoice PDF', summary: 'The PDF margin no longer clips a wide logo.', horizon: 'week', rank: 1, evidence: [cite(p, 's1', 'cuts off my logo'), cite(p, 's1', 'margin bug')] }),
    it(p, 'tpl', { title: 'Email templates for invoices', summary: 'Invoices and reminders go out from editable templates.', horizon: 'week', rank: 2, evidence: [cite(p, 's1', 'email templates')] }),
    it(p, 'e-remind', { kind: 'epic', title: 'Automatic payment reminders', summary: 'A reminder goes out by itself three days after the due date.', horizon: 'month', rank: 1, blockedBy: ['tpl'], evidence: [cite(p, 's1', 'reminder that goes out by itself')] }),
    it(p, 'remind-send', { parentId: 'e-remind', title: 'Send a reminder three days after due', summary: 'A scheduled job emails the client.', horizon: 'month', rank: 1, blockedBy: ['tpl'] }),
    it(p, 'remind-stop', { parentId: 'e-remind', title: 'Stop reminders once the invoice is paid', summary: 'Marking paid cancels pending reminders.', horizon: 'month', rank: 2 }),
    it(p, 'tax2', { title: 'Two tax rates on one invoice', summary: 'Totals handle more than one rate per invoice.', horizon: 'month', rank: 2, evidence: [cite(p, 's1', 'two rates', 1)] }),
  ]
  const changes = [
    { actor: 'user', runId: null, reason: 'Added the customer call', ops: [{ op: 'source.add', source: { id: 's1', productId: p, kind: 'transcript', title: sources.ledgerly[0].title, occurredOn: '2026-11-25', addedAt: at(6), lines: ledgerLines } }], at: at(6) },
    { actor: 'groomer', runId: 'run-1', reason: 'One customer, one goal: get paid faster', ops: items.map(item => ({ op: 'item.create', item })), at: at(7) },
    { actor: 'groomer', runId: 'run-1', reason: 'The customer named the goal', ops: [{ op: 'plan.set', before: null, after: { horizon: 'week', goal: 'Invoices look right and can be emailed.', ...W, evidence: [cite(p, 's1', 'Goal for me')] } }, { op: 'plan.set', before: null, after: { horizon: 'month', goal: 'Get paid faster with automatic reminders.', ...M, evidence: [cite(p, 's1', 'Goal for me')] } }, { op: 'source.groomed', sourceIds: ['s1'] }], at: at(7) },
  ]
  return { product: { id: 'ledgerly', name: 'Ledgerly', vision: 'Invoicing for one-person businesses that want to send a bill and get paid without a spreadsheet.', slot: 1 }, changes }
}

function seedTrailhead() {
  const p = 'trailhead'
  const items = [
    it(p, 'save-route', { title: 'Save a route and reopen it', summary: 'A drawn route is stored and listed on the home screen.', horizon: 'week', rank: 1, evidence: [cite(p, 's1', 'saving a route')] }),
    it(p, 'elev', { title: 'Elevation profile under the route', summary: 'The route screen shows a gain and loss chart.', horizon: 'month', rank: 1, evidence: [cite(p, 's1', 'Elevation profile')] }),
    it(p, 'weather', { title: 'Weather at the trailhead', summary: 'Only if a free data source exists.', horizon: 'later', rank: 1, evidence: [cite(p, 's1', 'free source')] }),
    // On the roadmap for next quarter (worked out from today, so the fixture never ages into a past quarter).
    it(p, 'offline-maps', { title: 'Offline maps for saved routes', summary: 'A saved route carries its map tiles, so it opens with no signal.', horizon: NEXT_QUARTER, rank: 1, evidence: [cite(p, 's1', 'saving a route')] }),
  ]
  const changes = [
    { actor: 'user', runId: null, reason: 'Added the founders sync notes', ops: [{ op: 'source.add', source: { id: 's1', productId: p, kind: 'notes', title: sources.trailhead[0].title, occurredOn: '2026-11-26', addedAt: at(8), lines: trailLines } }], at: at(8) },
    { actor: 'groomer', runId: 'run-1', reason: 'First pass over the early notes', ops: items.map(item => ({ op: 'item.create', item })).concat([{ op: 'plan.set', before: null, after: { horizon: 'week', goal: 'A route you draw is still there tomorrow.', ...W, evidence: [cite(p, 's1', 'saving a route')] } }]), at: at(9) },
  ]
  return { product: { id: 'trailhead', name: 'Trailhead', vision: 'A hiking planner that starts from the trail, not the map.', slot: 2 }, changes }
}

// ---------------------------------------------------------------- state

/** @type {Map<string, {product: any, changes: any[]}>} */
const logs = new Map()
for (const s of [seedHarbor(), seedLedgerly(), seedTrailhead()]) {
  logs.set(s.product.id, { product: s.product, changes: s.changes.map((c, k) => ({ seq: k + 1, undoes: null, ...c })) })
}

const clone = v => structuredClone(v)

function fold(log) {
  const items = new Map(), srcs = new Map(), plans = { week: null, month: null }, groomed = new Set()
  let product = clone(log.product)
  for (const c of log.changes) {
    for (const op of c.ops) {
      if (op.op === 'item.create') items.set(op.item.id, clone(op.item))
      else if (op.op === 'item.update') Object.assign(items.get(op.id), clone(op.after))
      else if (op.op === 'plan.set') { if (op.after) plans[op.after.horizon] = clone(op.after); else plans[op.before.horizon] = null }
      else if (op.op === 'plan.clear') plans[op.horizon] = null
      else if (op.op === 'source.add') srcs.set(op.source.id, clone(op.source))
      else if (op.op === 'source.groomed') op.sourceIds.forEach(s => groomed.add(s))
      else if (op.op === 'product.update') Object.assign(product, clone(op.after))
    }
  }
  return { product, items: [...items.values()], plans, srcs, groomed }
}

const changesOf = log => log.changes.map(c => ({ ...c, undoneBy: log.changes.find(u => u.undoes === c.seq)?.seq ?? null }))

function stateOf(log) {
  const f = fold(log)
  return {
    product: f.product, items: f.items, plans: f.plans,
    sources: [...f.srcs.values()].map(({ lines, ...m }) => ({ ...m, lineCount: lines.length, groomed: f.groomed.has(m.id) })),
    changes: changesOf(log),
  }
}

function summaryOf(log) {
  const st = stateOf(log)
  return { product: st.product, weekGoal: st.plans.week?.goal ?? null, monthGoal: st.plans.month?.goal ?? null, openItems: st.items.filter(i => i.kind === 'item' && i.status === 'open').length, ungroomedSources: st.sources.filter(s => !s.groomed).length, lastChangeAt: log.changes.at(-1)?.at ?? null }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function append(log, req, undoes = null) {
  const change = { seq: log.changes.length + 1, at: new Date().toISOString(), actor: req.actor, runId: req.runId ?? null, reason: req.reason, ops: req.ops, undoes }
  log.changes.push(change)
  for (const client of clients) client.write(`data: ${JSON.stringify({ productId: log.product.id, seq: change.seq })}\n\n`)
  return { ...change, undoneBy: null }
}

class Refused extends Error { constructor(status, message) { super(message); this.status = status } }

function validate(log, req) {
  if (!req || !['user', 'groomer'].includes(req.actor) || typeof req.reason !== 'string' || !Array.isArray(req.ops) || !req.ops.length) throw new Refused(422, 'a change needs an actor, a reason and ops')
  const f = fold(log)
  // A blockedBy entry names an item of this product, or another product's as "<product>/<item>" (src/core/deps.ts).
  const refs = list => {
    for (const ref of list ?? []) {
      const k = ref.indexOf('/'), pid = k < 0 ? log.product.id : ref.slice(0, k), id = ref.slice(k + 1)
      const other = pid === log.product.id ? f : logs.get(pid) && fold(logs.get(pid))
      const made = pid === log.product.id && req.ops.some(o => o.op === 'item.create' && o.item.id === id)
      if (!made && (!other || !other.items.some(i => i.id === id))) throw new Refused(422, `blockedBy ${ref} does not exist`)
    }
  }
  for (const op of req.ops) {
    if (op.op === 'item.update' || op.op === 'item.create') refs(op.op === 'item.update' ? op.after.blockedBy : op.item.blockedBy)
    if (op.op === 'item.update') {
      const cur = f.items.find(i => i.id === op.id)
      if (!cur) throw new Refused(422, `no item ${op.id}`)
      for (const k of Object.keys(op.before)) if (!same(cur[k], op.before[k])) throw new Refused(409, `${op.id}.${k} is now ${JSON.stringify(cur[k])}`)
      if (op.after.horizon && !['week', 'month', 'later'].includes(op.after.horizon) && !/^\d{4}-Q[1-4]$/.test(op.after.horizon)) throw new Refused(422, 'unknown horizon')
      if (op.after.status && !['open', 'done', 'dropped'].includes(op.after.status)) throw new Refused(422, 'unknown status')
    } else if (op.op === 'item.create') {
      if (f.items.some(i => i.id === op.item.id)) throw new Refused(422, `item ${op.item.id} exists`)
      for (const ev of op.item.evidence) {
        const src = f.srcs.get(ev.sourceId)
        if (!src || src.lines.slice(ev.from - 1, ev.to).join('\n') !== ev.quote) throw new Refused(422, 'evidence quote does not match its source lines')
      }
    }
  }
}

function inverse(log, target) {
  const ops = []
  for (const op of [...target.ops].reverse()) {
    if (op.op === 'item.update') ops.push({ op: 'item.update', id: op.id, before: op.after, after: op.before })
    else if (op.op === 'item.create') ops.push({ op: 'item.update', id: op.item.id, before: { status: op.item.status }, after: { status: 'dropped' } })
    else if (op.op === 'plan.set') ops.push({ op: 'plan.set', before: op.after, after: op.before })
    else if (op.op === 'product.update') ops.push({ op: 'product.update', before: op.after, after: op.before })
  }
  return ops
}

// ---------------------------------------------------------------- http

const clients = new Set()

const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

const readBody = req => new Promise(resolve => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => resolve(Buffer.concat(c))) })

/** Plain-text lines of an uploaded or pasted text; a caption file loses its cue numbers and timestamps. */
function plainLines(name, text) {
  let lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (/\.(vtt|srt)$/i.test(name)) {
    lines = lines.filter(l => !/^(WEBVTT|NOTE|\d+)\s*$/.test(l) && !/-->/.test(l)).filter((l, k, a) => l.trim() || (k && a[k - 1].trim()))
  }
  while (lines.length && !lines.at(-1).trim()) lines.pop()
  return lines
}

function parseMultipart(buf, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType)?.slice(1).find(Boolean)
  const out = {}
  const text = buf.toString('utf8')
  for (const part of text.split(`--${boundary}`).slice(1)) {
    if (part.startsWith('--')) break
    const [head, ...rest] = part.replace(/^\r\n/, '').split('\r\n\r\n')
    const body = rest.join('\r\n\r\n').replace(/\r\n$/, '')
    const name = /name="([^"]+)"/.exec(head)?.[1]
    const file = /filename="([^"]*)"/.exec(head)?.[1]
    if (name) out[name] = file != null ? { filename: file, text: body } : body
  }
  return out
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const path = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  try {
    if (path[0] !== 'api') return send(res, 404, { error: 'not found' })
    if (path[1] === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      res.write(': hello\n\n')
      clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 15000)
      req.on('close', () => { clearInterval(ping); clients.delete(res) })
      return
    }
    if (path[1] !== 'products') return send(res, 404, { error: 'not found' })
    if (path.length === 2) {
      if (req.method === 'GET') return send(res, 200, [...logs.values()].map(summaryOf))
      if (req.method === 'POST') {
        const b = JSON.parse((await readBody(req)).toString() || '{}')
        if (!b.name?.trim()) throw new Refused(422, 'Give the product a name.')
        if (!b.vision?.trim()) throw new Refused(422, 'Say in a sentence what the product is for.')
        const id = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `p${logs.size + 1}`
        if (logs.has(id)) throw new Refused(422, `a product called ${id} exists`)
        // As server/store.ts: the slot after the last taken.
        const slot = Math.max(-1, ...[...logs.values()].map(l => l.product.slot)) + 1
        const product = { id, name: b.name.trim(), vision: b.vision.trim(), slot }
        logs.set(id, { product, changes: [] })
        for (const c of clients) c.write(`data: ${JSON.stringify({ products: true })}\n\n`)
        return send(res, 200, product)
      }
    }
    const log = logs.get(path[2])
    if (!log) return send(res, 404, { error: `no product ${path[2]}` })
    if (path.length === 3 && req.method === 'GET') return send(res, 200, stateOf(log))
    // As server/app.ts: a move to a slot another product holds swaps the two.
    if (path[3] === 'slot' && path.length === 4 && req.method === 'POST') {
      const { slot } = JSON.parse((await readBody(req)).toString() || '{}')
      if (!Number.isInteger(slot) || slot < 0 || slot > 255) throw new Refused(422, 'slot must be a whole number from 0 to 255')
      const was = log.product.slot
      for (const l of logs.values()) if (l !== log && l.product.slot === slot) l.product.slot = was
      log.product.slot = slot
      for (const c of clients) c.write(`data: ${JSON.stringify({ products: true })}\n\n`)
      return send(res, 200, [...logs.values()].map(l => clone(l.product)).sort((a, b) => a.slot - b.slot))
    }
    if (path[3] === 'sources' && path.length === 5 && req.method === 'GET') {
      const src = fold(log).srcs.get(path[4])
      return src ? send(res, 200, src) : send(res, 404, { error: `no source ${path[4]}` })
    }
    if (path[3] === 'sources' && req.method === 'POST') {
      const raw = await readBody(req)
      const type = req.headers['content-type'] ?? ''
      let meta, name = '', text = ''
      if (type.startsWith('multipart/')) {
        const f = parseMultipart(raw, type)
        meta = f; name = f.file?.filename ?? ''; text = f.file?.text ?? ''
      } else { meta = JSON.parse(raw.toString()); text = meta.text ?? '' }
      if (!meta.title || !['transcript', 'notes', 'document'].includes(meta.kind) || !meta.occurredOn) throw new Refused(422, 'a source needs a kind, a title and a date')
      const lines = plainLines(name, text)
      if (!lines.length) throw new Refused(422, 'the text is empty')
      const id = `s${fold(log).srcs.size + 1}`
      const now = new Date().toISOString()
      const source = { id, productId: log.product.id, kind: meta.kind, title: meta.title, occurredOn: meta.occurredOn, addedAt: now, lines }
      return send(res, 200, append(log, { actor: 'user', runId: null, reason: `Added "${meta.title}"`, ops: [{ op: 'source.add', source }] }))
    }
    if (path[3] === 'changes' && path.length === 4 && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString())
      validate(log, body)
      return send(res, 200, append(log, body))
    }
    if (path[3] === 'changes' && path[5] === 'undo' && req.method === 'POST') {
      const seq = Number(path[4])
      const target = log.changes.find(c => c.seq === seq)
      if (!target) throw new Refused(404, `no change ${seq}`)
      if (log.changes.some(c => c.undoes === seq)) throw new Refused(409, `change ${seq} is already undone`)
      // As server/app.ts: a change that only adds or grooms sources has nothing to undo.
      const ops = inverse(log, target)
      if (!ops.length) throw new Refused(422, `change ${seq} only adds or grooms sources; that cannot be undone`)
      return send(res, 200, append(log, { actor: 'user', runId: null, reason: undoReason(target, log.changes), ops }, seq))
    }
    send(res, 404, { error: 'not found' })
  } catch (e) {
    if (e instanceof Refused) return send(res, e.status, { error: e.message })
    console.error(e)
    send(res, 500, { error: String(e) })
  }
})

server.listen(PORT, '127.0.0.1', () => console.log(`fake backlog server on http://127.0.0.1:${PORT}`))
