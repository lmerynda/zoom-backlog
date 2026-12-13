#!/usr/bin/env node
// Seeds an imaginary large program into a running server, through the same HTTP API the groomer uses: "Atlas", a
// two-year replatforming of a logistics company, run by 12 teams. Each team is a product with its own transcripts
// (a two-year roadmap offsite, a sprint planning, a retro, and for some an ungroomed steering note), eight quarterly
// epics from Q1 2027 to Q4 2028 with their items (each in its roadmap quarter; the first in this month), a week and a month goal, finished and dropped work, blockers inside
// the team, and dependencies on other teams as real cross-product links ("<product>/<item>" in blockedBy), added once
// every team exists.
// Every item and goal quotes the transcript line it rests on. Content and ids are fixed by the seed, so a run is
// reproducible. Run against an empty data folder:
//   PORT=5290 BACKLOG_DATA=<an empty folder outside the repo> node server/main.ts
//   BACKLOG_URL=http://127.0.0.1:5290 node scripts/seed-program.mjs [--teams 12] [--seed 7]
const BASE = (process.env.BACKLOG_URL ?? 'http://127.0.0.1:5290').replace(/\/$/, '')
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => s.trim().split(/\s+/)))
const TEAMS = Number(args.teams ?? 12)
let seed = Number(args.seed ?? 7)
if (BASE.endsWith(':5190')) { console.error('Refusing to seed the live app on 5190: point BACKLOG_URL at a stress server.'); process.exit(1) }

/** Mulberry32: a small seeded generator, so every run writes the same program. */
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = a => a[Math.floor(rnd() * a.length)]
const chance = p => rnd() < p
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))

const PEOPLE = ['Maya', 'Dev', 'Sam', 'Priya', 'Jonas', 'Aiko', 'Tomás', 'Ola', 'Ruth', 'Kwame', 'Lena', 'Marek', 'Zoë', 'Ines']
const QUARTERS = ['Q1 2027', 'Q2 2027', 'Q3 2027', 'Q4 2027', 'Q1 2028', 'Q2 2028', 'Q3 2028', 'Q4 2028']
/** The horizon of a roadmap quarter: 'Q3 2027' -> '2027-Q3'. */
const quarterId = q => { const [k, y] = QUARTERS[q].split(' '); return `${y}-${k}` }
const TEAM_LIST = [
  ['Platform Core', 'The services every team builds on are boring, fast and observable.', ['service mesh', 'deploy pipeline', 'config store', 'secrets rotation', 'rate limiter', 'job scheduler', 'tracing', 'region failover'],
    ['Mesh everywhere', 'Deploys in minutes', 'One config store', 'Zero standing secrets', 'Second region live', 'Self-serve capacity', 'Cost per request halved', 'Legacy hosts retired']],
  ['Identity', 'Every person and partner signs in once and is who they say they are.', ['login flow', 'token exchange', 'SSO for partners', 'passkeys', 'session store', 'role model', 'audit trail', 'account recovery'],
    ['Passkeys first', 'Partner SSO', 'Roles you can read', 'Token exchange for services', 'Recovery without support', 'Audit you can search', 'Legacy auth retired', 'Consent everywhere']],
  ['Payments', 'Money moves correctly, on time, in every market we serve.', ['ledger', 'payout batches', 'card vault', 'refund flow', 'currency conversion', 'reconciliation', 'fraud rules', 'invoice export'],
    ['A ledger we trust', 'Payouts in a day', 'Refunds without tickets', 'Five new currencies', 'Reconciliation by noon', 'Fraud rules as code', 'Invoices partners can import', 'Old processor retired']],
  ['Checkout', 'Ordering a shipment takes under a minute on any device.', ['quote form', 'address autocomplete', 'saved cards', 'order summary', 'promo codes', 'tax display', 'guest checkout', 'order confirmation'],
    ['Quotes in one screen', 'Addresses that autocomplete', 'Pay with saved cards', 'Tax shown before pay', 'Guest checkout', 'Promotions that stack', 'Checkout in 40 s', 'Old cart retired']],
  ['Search', 'People find a shipment, a place or a rate by typing what they know.', ['index pipeline', 'query parser', 'typeahead', 'ranking model', 'synonym list', 'geo search', 'saved searches', 'search analytics'],
    ['Typeahead under 100 ms', 'Find by any reference', 'Places on a map', 'Ranking that learns', 'Synonyms per market', 'Saved searches', 'Search in eight languages', 'Old index retired']],
  ['Mobile', 'Drivers and customers run their day from the phone, online or not.', ['offline queue', 'push permissions', 'scanner screen', 'driver route view', 'proof of delivery', 'app startup', 'crash reporting', 'release train'],
    ['Works offline', 'Scan in one tap', 'Routes drivers follow', 'Proof of delivery with photos', 'Start in a second', 'Weekly releases', 'Crash-free 99.9%', 'Old app sunset']],
  ['Data Pipeline', 'Every event lands once, in order, and is queryable within a minute.', ['event schema registry', 'stream ingest', 'change data capture', 'backfill jobs', 'data contracts', 'lake partitions', 'replay tool', 'PII scrubbing'],
    ['One schema registry', 'Streams instead of batches', 'Change capture from every database', 'Contracts with every producer', 'Replay any day', 'PII scrubbed at the edge', 'Lake costs halved', 'Nightly batch retired']],
  ['Analytics', 'Managers answer their own questions from numbers they trust.', ['metric layer', 'dashboard kit', 'KPI definitions', 'cohort reports', 'anomaly alerts', 'export API', 'data catalog', 'self-serve queries'],
    ['One definition per metric', 'Dashboards in a day', 'Cohorts for every market', 'Alerts before customers notice', 'A catalog people read', 'Self-serve queries', 'Exports partners use', 'Spreadsheets retired']],
  ['Notifications', 'People hear about their shipment once, on the channel they chose.', ['template engine', 'email provider', 'SMS gateway', 'push delivery', 'preference center', 'digest scheduler', 'delivery receipts', 'localization'],
    ['Preferences honoured', 'One template engine', 'SMS in every market', 'Digests instead of spam', 'Receipts for every message', 'Twenty languages', 'Push that lands', 'Old mailer retired']],
  ['Partner API', 'Partners integrate in a week with an API that does not surprise them.', ['REST v2', 'webhooks', 'sandbox', 'API keys', 'rate plans', 'SDKs', 'changelog', 'status page'],
    ['v2 in beta', 'Webhooks you can replay', 'A sandbox with data', 'Keys partners rotate', 'SDKs in three languages', 'Rate plans', 'A changelog with dates', 'v1 retired']],
  ['Warehouse Ops', 'Every parcel in a warehouse is where the system says it is.', ['slotting', 'pick lists', 'cycle counts', 'dock scheduling', 'label printing', 'returns intake', 'handheld scanners', 'labour planning'],
    ['Pick lists by zone', 'Docks booked online', 'Cycle counts weekly', 'Labels that never jam', 'Returns in a day', 'Scanners on the new app', 'Labour planned from forecasts', 'Paper retired']],
  ['Design System', 'Every screen speaks one visual language and meets WCAG 2.2 AA.', ['tokens', 'button set', 'form fields', 'data table', 'icon library', 'dark theme', 'motion rules', 'docs site'],
    ['Tokens in every app', 'Forms that pass AA', 'A data table for ops', 'One icon library', 'Dark theme', 'Motion with a reason', 'Docs people use', 'Old kit retired']],
].slice(0, TEAMS)
const VERBS = ['Design', 'Build', 'Migrate', 'Load-test', 'Roll out', 'Instrument', 'Harden', 'Pilot', 'Document', 'Retire the old', 'Localize', 'Automate']
const WHY = ['so support stops escalating it', 'because the old one fails every peak', 'before the second region goes live', 'so partners stop asking for it',
  'because audits flagged it', 'so the numbers match finance', 'because drivers lose time on it', 'so on-call sleeps at night']

async function call(method, path, json, form) {
  const res = await fetch(BASE + path, { method, headers: json ? { 'content-type': 'application/json' } : undefined, body: form ?? (json ? JSON.stringify(json) : undefined) })
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${body?.error ?? res.statusText}`)
  return body
}
const addSource = async (pid, title, kind, on, lines, actor = 'user') => {
  const form = new FormData()
  form.set('file', new Blob([lines.join('\n')]), `${title}.txt`)
  form.set('kind', kind); form.set('title', title); form.set('occurredOn', on); form.set('actor', actor)
  const done = await call('POST', `/api/products/${pid}/sources`, null, form)
  return done.ops[0].source
}
const change = (pid, reason, ops, runId = 'seed') => call('POST', `/api/products/${pid}/changes`, { actor: 'groomer', runId, reason, ops })
/** Evidence for the first line that contains `needle`, quoted exactly as the server stored it. */
const cite = (src, needle) => {
  const k = src.lines.findIndex(l => l.includes(needle))
  if (k < 0) throw new Error(`no line in ${src.title} contains ${needle}`)
  return { sourceId: src.id, from: k + 1, to: k + 1, quote: src.lines[k] }
}

const t0 = performance.now()
let items = 0, changes = 0
const teamNames = TEAM_LIST.map(t => t[0])
/** Each team's product and plan by its name, and the items that wait on another team: linked once every team exists. */
const teams = new Map(), crossDeps = []
for (const [team, vision, nouns, themes] of TEAM_LIST) {
  const product = await call('POST', '/api/products', { name: `Atlas ${team}`, vision })
  const pid = product.product?.id ?? product.id ?? product.ops?.[0]?.after?.id
  const key = team.toLowerCase().replace(/[^a-z]+/g, '').slice(0, 4)
  // The plan: per quarter an epic and 4 to 7 items, each with a roadmap line the offsite transcript says.
  const plan = themes.map((theme, q) => ({ q, theme, epicId: `it-${key}-e${q + 1}`, kids: Array.from({ length: int(4, 7) }, (_, k) => {
    const title = `${pick(VERBS)} ${nouns[(q + k) % nouns.length]}${k % 3 === 2 ? ` for ${pick(['EU', 'US', 'APAC', 'LATAM'])}` : ''}`
    return { id: `it-${key}-${q + 1}-${k + 1}`, title, why: pick(WHY), dep: chance(0.12) ? pick(teamNames.filter(n => n !== team)) : null }
  }) }))
  const offsite = [`Two-year roadmap offsite, ${team}, 20 Nov 2026`, '']
  for (const p of plan) {
    offsite.push(`${pick(PEOPLE)}: ${p.q.toString() === '0' ? 'First' : 'Then'}, ${QUARTERS[p.q]}: ${p.theme}.`)
    for (const k of p.kids) offsite.push(`${pick(PEOPLE)}: In ${QUARTERS[p.q]} we ${k.title.charAt(0).toLowerCase()}${k.title.slice(1)} ${k.why}.`)
    offsite.push('')
  }
  const src = await addSource(pid, `Roadmap offsite, 20 Nov`, 'transcript', '2026-11-20', offsite)
  const sprintLines = [`Sprint planning, ${team}, 30 Nov 2026`, '', `${pick(PEOPLE)}: Goal for the week: start ${plan[0].theme.toLowerCase()}.`,
    `${pick(PEOPLE)}: Goal for the month: ${plan[0].theme.toLowerCase()} done and ${plan[1].theme.toLowerCase()} designed.`,
    ...plan[0].kids.map(k => `${pick(PEOPLE)}: This sprint I take ${k.title.charAt(0).toLowerCase()}${k.title.slice(1)}.`)]
  const sprint = await addSource(pid, 'Sprint planning, 30 Nov', 'transcript', '2026-11-30', sprintLines)
  const retro = await addSource(pid, 'Retro, 27 Nov', 'notes', '2026-11-27', [`Retro, ${team}`, '', `Went well: shipped ${nouns[0]} fixes.`, `To change: fewer surprise dependencies on ${pick(teamNames.filter(n => n !== team))}.`, `Done this month: ${nouns[1]} cleanup and ${nouns[2]} spike.`])

  // Finished last quarter: a small Q4 2026 epic, done.
  const doneEpic = `it-${key}-e0`
  const doneOps = [{ op: 'item.create', item: { id: doneEpic, productId: pid, parentId: null, kind: 'epic', title: `Q4 2026: ${nouns[1]} cleanup`, summary: `Cleanup finished in Q4 2026.`, horizon: 'month', status: 'done', rank: 0, blockedBy: [], evidence: [cite(retro, 'Done this month')] } }]
  for (let k = 0; k < 3; k++) doneOps.push({ op: 'item.create', item: { id: `${doneEpic}-${k}`, productId: pid, parentId: doneEpic, kind: 'item', title: `${pick(VERBS)} ${nouns[(k + 1) % nouns.length]} (Q4 2026)`, summary: 'Finished.', horizon: 'month', status: 'done', rank: k, blockedBy: [], evidence: [cite(retro, 'Done this month')] } })
  await change(pid, 'Q4 2026 work the retro records as done', doneOps); changes++

  // One groom change per quarter: its epic and items, with blockers inside the team.
  let prevLast = null
  for (const p of plan) {
    const epicHorizon = p.q === 0 ? 'month' : quarterId(p.q)
    const ops = [{ op: 'item.create', item: { id: p.epicId, productId: pid, parentId: null, kind: 'epic', title: p.theme, summary: `${p.theme}, planned for ${QUARTERS[p.q]} at the offsite.`, horizon: epicHorizon, status: 'open', rank: p.q, blockedBy: [], evidence: [cite(src, `${QUARTERS[p.q]}: ${p.theme}`)] } }]
    p.kids.forEach((k, n) => {
      const horizon = p.q === 0 ? (n < 3 ? 'week' : 'month') : p.q === 1 && n === 0 ? 'month' : quarterId(p.q)
      const blockedBy = []
      if (n > 0 && chance(0.3)) blockedBy.push(p.kids[n - 1].id)
      if (n === 0 && prevLast && chance(0.35)) blockedBy.push(prevLast)
      const summary = `Done when the ${nouns[(p.q + n) % nouns.length]} change is live for every market ${k.why}.${k.dep ? ` Waits on ${k.dep}.` : ''}`
      const evidence = [cite(src, `we ${k.title.charAt(0).toLowerCase()}${k.title.slice(1)}`)]
      if (p.q === 0) { const s = sprint.lines.findIndex(l => l.includes(k.title.slice(1))); if (s >= 0) evidence.push({ sourceId: sprint.id, from: s + 1, to: s + 1, quote: sprint.lines[s] }) }
      ops.push({ op: 'item.create', item: { id: k.id, productId: pid, parentId: p.epicId, kind: 'item', title: k.title, summary, horizon, status: 'open', rank: n, blockedBy, evidence } })
      if (k.dep) crossDeps.push({ pid, id: k.id, title: k.title, q: p.q, dep: k.dep, blockedBy })
      items++
    })
    prevLast = p.kids.at(-1).id
    await change(pid, `${QUARTERS[p.q]} from the roadmap offsite`, ops); changes++
    items++
  }
  // A few loose items, and one dropped.
  const loose = Array.from({ length: int(2, 5) }, (_, n) => ({ op: 'item.create', item: { id: `it-${key}-l${n}`, productId: pid, parentId: null, kind: 'item', title: `${pick(['Fix', 'Tidy', 'Speed up', 'Explain'])} ${pick(nouns)} ${pick(['alerts', 'docs', 'errors', 'dashboards', 'tests'])}`, summary: `Small, outside the quarterly epics.`, horizon: pick(['week', 'month', 'later', 'later']), status: n === 0 ? 'dropped' : 'open', rank: 100 + n, blockedBy: [], evidence: [cite(retro, 'To change')] } }))
  await change(pid, 'Loose work from the retro', loose); changes++; items += loose.length

  const today = new Date('2026-11-30')
  const iso = d => d.toISOString().slice(0, 10)
  const plus = n => iso(new Date(today.getTime() + n * 864e5))
  await change(pid, 'Week and month goals from the sprint planning', [
    { op: 'plan.set', before: null, after: { horizon: 'week', goal: `Start ${plan[0].theme.toLowerCase()}.`, from: plus(0), to: plus(6), evidence: [cite(sprint, 'Goal for the week')] } },
    { op: 'plan.set', before: null, after: { horizon: 'month', goal: `${plan[0].theme} done; ${plan[1].theme.toLowerCase()} designed.`, from: plus(0), to: plus(29), evidence: [cite(sprint, 'Goal for the month')] } },
  ]); changes++
  await change(pid, 'groomed', [{ op: 'source.groomed', sourceIds: [src.id, sprint.id, retro.id] }]); changes++
  // Some teams have steering notes nobody groomed yet.
  if (chance(0.5)) await addSource(pid, 'Steering committee, 1 Dec', 'notes', '2026-12-01', ['Steering committee', '', `Ask: can ${team} pull ${plan[2].theme.toLowerCase()} into ${QUARTERS[1]}?`, `Risk: ${pick(teamNames.filter(n => n !== team))} is late on its dependency.`])
  console.log(`${team}: ${plan.reduce((n, p) => n + p.kids.length + 1, 0)} roadmap items as ${pid}`)
  teams.set(team, { pid, plan })
}
// The links across teams, once every team exists: an item that waits on another team waits on that team's first item
// of the quarter before its own (of the first quarter, for one in it), so the work it needs is planned earlier.
let links = 0
for (const x of crossDeps) {
  const other = teams.get(x.dep)
  if (!other) continue
  const target = other.plan[Math.max(0, x.q - 1)].kids[0]
  await change(x.pid, `${x.title} waits on ${x.dep}: ${target.title}`, [{ op: 'item.update', id: x.id, before: { blockedBy: x.blockedBy }, after: { blockedBy: [...x.blockedBy, `${other.pid}/${target.id}`] } }])
  changes++; links++
}
if (links) console.log(`linked ${links} items to the teams they wait on`)
console.log(`seeded ${TEAMS} teams, ${items} open roadmap items and epics, ${changes} groom changes, in ${Math.round(performance.now() - t0)} ms`)
