#!/usr/bin/env node
// The groomer's CLI over the server's HTTP API. Usage: node scripts/backlog.mjs <command> ...
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { newId } from '../src/core/ids.ts'

const BASE = (process.env.BACKLOG_URL ?? 'http://127.0.0.1:5190').replace(/\/$/, '')

const USAGE = `backlog.mjs <command>
  products
  state <product>
  sources <product> [--ungroomed]
  source <product> <sourceId>              numbered lines, to quote evidence from
  apply <product> <change.json|->          refusals print their reason and exit 1
  undo <product> <seq>
  add-product <name> <vision>              takes the next free slot
  move <product> <slot>                    its place on the portfolio (0 first, in reading order); a taken slot swaps
  add-source <product> <file> [--kind transcript|notes|document] [--title T] [--on YYYY-MM-DD]
  new-id item|source                       a fresh id for an item.create op
  find <words>                             items in every product whose title has the words, each with the ref
                                           another product's blockedBy names it by (<product>/<item id>)`

function fail(message) {
  console.error(message)
  process.exit(1)
}

async function call(method, path, { json, form } = {}) {
  let res
  try {
    res = await fetch(BASE + path, {
      method,
      headers: json === undefined ? undefined : { 'content-type': 'application/json' },
      body: form ?? (json === undefined ? undefined : JSON.stringify(json)),
    })
  } catch (e) {
    fail(`cannot reach ${BASE}: ${e.cause?.code ?? e.message}`)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) fail(`${res.status} ${body?.error ?? res.statusText}`)
  return body
}

const print = value => console.log(JSON.stringify(value, null, 2))

// One line per array element keeps long backlogs readable.
function printCompact(value) {
  const parts = Object.entries(value).map(([key, v]) => {
    if (Array.isArray(v)) return `  ${JSON.stringify(key)}: [\n${v.map(x => '    ' + JSON.stringify(x)).join(',\n')}\n  ]`
    return `  ${JSON.stringify(key)}: ${JSON.stringify(v)}`
  })
  console.log(`{\n${parts.join(',\n')}\n}`)
}

function flags(args) {
  const rest = []
  const named = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2)
      named[key] = ['ungroomed'].includes(key) ? true : args[++i]
    } else rest.push(args[i])
  }
  return { rest, named }
}

const [command, ...args] = process.argv.slice(2)
const { rest, named } = flags(args)
const need = (n, what) => { if (rest.length < n) fail(`usage: ${what}\n\n${USAGE}`) }

switch (command) {
  case 'products': {
    for (const s of await call('GET', '/api/products')) {
      console.log(`slot ${s.product.slot}  ${s.product.id}  open ${s.openItems}  ungroomed ${s.ungroomedSources}  week: ${s.weekGoal ?? '-'}  month: ${s.monthGoal ?? '-'}`)
    }
    break
  }
  case 'state': {
    need(1, 'state <product>')
    const s = await call('GET', `/api/products/${rest[0]}`)
    const recent = s.changes.slice(-30).map(c => ({
      seq: c.seq, at: c.at, actor: c.actor, runId: c.runId, reason: c.reason, undoes: c.undoes, undoneBy: c.undoneBy,
      ops: c.ops.map(o => o.op + (o.id ? ' ' + o.id : o.item ? ' ' + o.item.id : '')),
    }))
    printCompact({ product: s.product, plans: s.plans, items: s.items, sources: s.sources, changeCount: s.changes.length, recentChanges: recent })
    break
  }
  case 'sources': {
    need(1, 'sources <product> [--ungroomed]')
    const s = await call('GET', `/api/products/${rest[0]}`)
    for (const m of s.sources.filter(x => !named.ungroomed || !x.groomed)) {
      console.log(`${m.id}  ${m.occurredOn}  ${m.kind}  ${m.lineCount} lines  ${m.groomed ? 'groomed' : 'UNGROOMED'}  ${m.title}`)
    }
    break
  }
  case 'source': {
    need(2, 'source <product> <sourceId>')
    const src = await call('GET', `/api/products/${rest[0]}/sources/${rest[1]}`)
    console.log(`# ${src.id} ${src.kind} "${src.title}" ${src.occurredOn}`)
    const width = String(src.lines.length).length
    src.lines.forEach((line, i) => console.log(`${String(i + 1).padStart(width)} | ${line}`))
    break
  }
  case 'apply': {
    need(2, 'apply <product> <change.json|->')
    const raw = rest[1] === '-' ? await new Promise(r => { let d = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', c => (d += c)).on('end', () => r(d)) }) : await readFile(rest[1], 'utf8')
    let change
    try { change = JSON.parse(raw) } catch (e) { fail(`${rest[1]} is not valid JSON: ${e.message}`) }
    const done = await call('POST', `/api/products/${rest[0]}/changes`, { json: change })
    console.log(`applied as change ${done.seq}`)
    break
  }
  case 'undo': {
    need(2, 'undo <product> <seq>')
    const done = await call('POST', `/api/products/${rest[0]}/changes/${rest[1]}/undo`)
    console.log(`undone by change ${done.seq}`)
    break
  }
  case 'add-product': {
    need(2, 'add-product <name> <vision>')
    print(await call('POST', '/api/products', { json: { name: rest[0], vision: rest[1] } }))
    break
  }
  case 'move': {
    need(2, 'move <product> <slot>')
    for (const p of await call('POST', `/api/products/${rest[0]}/slot`, { json: { slot: Number(rest[1]) } })) console.log(`slot ${p.slot}  ${p.id}  ${p.name}`)
    break
  }
  case 'add-source': {
    need(2, 'add-source <product> <file> [--kind K --title T --on YYYY-MM-DD]')
    const form = new FormData()
    form.set('file', new Blob([await readFile(rest[1])]), basename(rest[1]))
    if (named.kind) form.set('kind', named.kind)
    if (named.title) form.set('title', named.title)
    if (named.on) form.set('occurredOn', named.on)
    form.set('actor', 'user')
    const done = await call('POST', `/api/products/${rest[0]}/sources`, { form })
    const id = done.ops[0].source.id
    console.log(`added source ${id} (${done.ops[0].source.lines.length} lines) as change ${done.seq}`)
    break
  }
  case 'find': {
    need(1, 'find <words>')
    const words = rest.join(' ').toLowerCase().split(/\s+/).filter(Boolean)
    let found = 0
    for (const s of await call('GET', '/api/products')) {
      const st = await call('GET', `/api/products/${s.product.id}`)
      for (const it of st.items) {
        if (!words.every(w => it.title.toLowerCase().includes(w))) continue
        console.log(`${s.product.id}/${it.id}  ${it.status}  ${it.horizon}  ${it.title}`)
        found++
      }
    }
    if (!found) fail(`no item's title has "${rest.join(' ')}"`)
    break
  }
  case 'new-id': {
    need(1, 'new-id item|source')
    console.log(newId(rest[0] === 'item' ? 'it' : 'src'))
    break
  }
  default:
    fail(USAGE)
}
