// The change log panel: newest first, who and why, a short readable diff per op, Undo.
import type { Change, Op, ProductState } from '../core/types.ts'
import { invert, undoRoot } from '../core/undo.ts'
import { horizonNodeId, itemId, productNodeId } from '../model.ts'
import { horizonName, isHorizon } from '../core/horizon.ts'
import { clear, h, when, type Ctx } from './dom.ts'
import { cutWords, len, RUN } from './cut.ts'
import { citedLines, groupRows, keptMaterial, plusLine, summarize, undoEffect, type Pass } from './passes.ts'

// A name or value cut for the row at a word boundary (ui/cut.ts): "Stop the white flash of the dark th…" cut inside a word.
const clip = (s: string, n = 60) => cutWords(s, n)
const nice = (k: string, v: unknown): string => {
  if (v == null) return 'none'
  if (k === 'horizon' && typeof v === 'string') return isHorizon(v) ? horizonName(v) : v
  if (Array.isArray(v)) return v.length ? `${v.length} linked` : 'none'
  if (typeof v === 'string') return `"${clip(v)}"`
  return String(v)
}

/**
 * A run of words a text edit kept, removed or added; a kept run far from any change is cut to "…". A removal followed
 * straight by its addition is a replacement, with a `to` between them: "open" and "done" read "open → done" and are
 * heard "open to done", never "opendone".
 */
export type Seg = { k: 'same' | 'del' | 'ins' | 'to'; t: string }

/**
 * A text as words, the spaces between them and punctuation, each a token of its own: "menu," is "menu" and ",", so
 * a comma added after a word marks the comma, not the word. A word keeps its accents and its inner apostrophes and
 * hyphens ("don't", "airplane-mode"); an emoji is a token of its own.
 */
const tokens = (s: string) => s.match(/\s+|[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*|[^\s\p{L}\p{M}\p{N}]+/gu) ?? []
const isWord = (t: string) => /[\p{L}\p{N}]/u.test(t)

/**
 * A name said whole on a line of its own, its words as a text edit left them: the words it added marked ('Stop the white
 * flash of the dark theme at [startup]').
 */
export type Whole = { whole: Seg[] }

/** One line of a change's diff: words, the words a text edit removed or added, and a name said whole under them. */
export type Line = (string | Seg | Whole)[]

/** A rename's new name is said whole, on its own line, up to this many characters; a longer one shows the words it changed. */
const WHOLE_NAME = 80

/** A name as a text edit left it, whole: its kept and added words, the added ones marked. */
export const wholeName = (before: string, after: string): Seg[] => wordDiff(before, after, Infinity).filter(s => s.k === 'same' || s.k === 'ins')

/**
 * The words a text edit changed, with a few kept words either side for context: "Persist the unsent edit queue" to
 * "Persist the edit queue" reads "Persist the [unsent ]edit queue", and a long summary edited at its end shows only
 * its end. Words, the spaces between them and punctuation are compared whole, never split; a kept run longer than
 * `around` words either side of a change is cut to "…".
 */
export function wordDiff(before: string, after: string, around = 3): Seg[] {
  const a = tokens(before), b = tokens(after)
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const x = a.slice(p, a.length - s), y = b.slice(p, b.length - s)
  const runs: { k: Seg['k']; t: string[] }[] = []
  const push = (k: Seg['k'], t: string) => { const last = runs.at(-1); if (last?.k === k) last.t.push(t); else runs.push({ k, t: [t] }) }
  for (const t of a.slice(0, p)) push('same', t)
  // The middle by longest common subsequence; a middle too long to compare is one removal and one addition.
  if (x.length * y.length <= 40000) {
    const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1))
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
    let i = 0, j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { push('same', x[i]); i++; j++ }
      else if (j < y.length && (i >= x.length || L[i][j + 1] >= L[i + 1][j])) push('ins', y[j++])
      else push('del', x[i++])
    }
  } else { for (const t of x) push('del', t); for (const t of y) push('ins', t) }
  for (const t of a.slice(a.length - s)) push('same', t)
  // Removals and additions with only spaces between them read as one replacement: "[a b][x y]", not "[a][x] [b][y]".
  const blank = (t: string[]) => t.every(w => !/\S/.test(w))
  const out: Seg[] = []
  let del = '', ins = ''
  const flush = () => { if (del) out.push({ k: 'del', t: del }); if (del && ins) out.push({ k: 'to', t: 'to' }); if (ins) out.push({ k: 'ins', t: ins }); del = ins = '' }
  runs.forEach((r, k) => {
    const t = r.t.join('')
    if (r.k === 'del') { del += t; return }
    if (r.k === 'ins') { ins += t; return }
    if (blank(r.t) && k > 0 && k < runs.length - 1) { if (del) del += t; if (ins) ins += t; return }
    flush()
    out.push({ k: 'same', t: r.t.join('') })
  })
  flush()
  // A kept run keeps `around` words next to each change and is cut to "…" beyond them.
  const words = (t: string[]) => t.filter(isWord).length
  const head = (t: string[]) => { let n = 0, e = 0; while (e < t.length && n < around) { if (isWord(t[e])) n++; e++ } return t.slice(0, e).join('').trimEnd() }
  const tail = (t: string[]) => { let n = 0, b = t.length; while (b > 0 && n < around) { b--; if (isWord(t[b])) n++ } return t.slice(b).join('').trimStart() }
  return out.map((g, k) => {
    if (g.k !== 'same' || out.length === 1) return g
    const t = tokens(g.t.trim()), lead = /^\s/.test(g.t) ? ' ' : '', trail = /\s$/.test(g.t) ? ' ' : ''
    // Only a run of RUN words or more goes behind "…" ("…the white flash" hid the one word "Stop").
    if (k === 0) return words(t) >= around + RUN ? { k: 'same', t: `…${tail(t)}${trail}` } : g
    if (k === out.length - 1) return words(t) >= around + RUN ? { k: 'same', t: `${lead}${head(t)}…` } : g
    return words(t) >= 2 * around + RUN ? { k: 'same', t: `${lead}${head(t)} … ${tail(t)}${trail}` } : g
  })
}

const pair = (k: string, before: unknown, after: unknown): Line => {
  if (typeof before === 'string' && typeof after === 'string' && k !== 'horizon') return wordDiff(before, after)
  return [`${nice(k, before)} to ${nice(k, after)}`]
}

/** The cards a change's operations touch, as node ids: an item's card, a plan's horizon, the product for its own fields and its material. */
export function cardsTouched(productId: string, changes: Change[]): string[] {
  const out = new Set<string>()
  for (const c of changes) for (const op of c.ops) {
    switch (op.op) {
      case 'item.create': out.add(itemId(op.item)); break
      case 'item.update': out.add(itemId({ productId, id: op.id })); break
      case 'plan.set': { const hz = op.after?.horizon ?? op.before?.horizon; if (hz) out.add(horizonNodeId(productId, hz)); break }
      case 'source.add': case 'source.groomed': case 'product.update': out.add(productNodeId(productId)); break
    }
  }
  return [...out]
}

/** One short line per thing an op changed: a text edit shows the words it changed. */
export function describeOp(op: Op, st: ProductState): Line[] {
  const title = (id: string) => st.items.find(i => i.id === id)?.title ?? id
  switch (op.op) {
    case 'item.create': return [[`added ${op.item.kind} "${clip(op.item.title)}" to ${horizonName(op.item.horizon)}`]]
    case 'item.update': {
      const keys = Object.keys(op.after).filter(k => k !== 'rank' || Object.keys(op.after).length === 1)
      const before = op.before as Record<string, unknown>, after = op.after as Record<string, unknown>
      return keys.map(k => {
        // A rename says so, by the name the card had, and its new name whole on a line of its own, the words it changed
        // marked (Opus 6: "…: title …theme at launch [on older Android tablets]" had no verb; round seventeen N2: 1440 cut
        // a 49-character new name to '"…dark theme at launch → startup"' in a row it fitted); a name too long for that
        // quotes the words that changed.
        if (k === 'title' && typeof before.title === 'string' && typeof after.title === 'string') {
          const head = `${clip(before.title, 36)}: renamed to `
          return len(after.title) <= WHOLE_NAME ? [head, { whole: wholeName(before.title, after.title) }] : [`${head}"`, ...wordDiff(before.title, after.title), '"']
        }
        return [`${clip(title(op.id), 36)}: ${k} `, ...pair(k, before[k], after[k])]
      })
    }
    case 'plan.set':
      if (!op.after) return [[`${op.before!.horizon} goal removed: ${nice('goal', op.before!.goal)}`]]
      return [[`${op.after.horizon} goal: `, ...(op.before ? pair('goal', op.before.goal, op.after.goal) : [nice('goal', op.after.goal)])]]
    case 'source.add': return [[`added ${op.source.kind} "${clip(op.source.title)}"`]]
    case 'source.groomed': return [[`read ${op.sourceIds.length} ${op.sourceIds.length === 1 ? 'source' : 'sources'}`]]
    case 'product.update': return Object.keys(op.after).map(k => [`${k}: `, ...pair(k, (op.before as Record<string, unknown>)[k], (op.after as Record<string, unknown>)[k])])
  }
}

/**
 * What undoing a change does, in words: a change that undoes an undo redoes the first one, so its button
 * says Redo; the label names the change it acts on ("Undo #9: Moved …", "Redo #9: Moved …").
 */
export function undoWords(c: Change, changes: Change[]): { word: 'Undo' | 'Redo'; label: string } {
  const { root, depth } = undoRoot(c, changes)
  const word = depth % 2 ? 'Redo' : 'Undo'
  return { word, label: `${word} #${root.seq}: ${root.reason}` }
}

function undoButton(ctx: Ctx, productId: string, c: Change, state: ProductState) {
  // Material added or read stays: a change of nothing else has nothing to undo, and the server refuses it.
  if (!invert(c).length) return h('span', { class: 'muted', 'data-act': 'kept' }, 'Material is kept')
  const { word, label } = undoWords(c, state.changes)
  return h('button', { class: 'quiet small', type: 'button', 'data-act': 'undo', 'aria-label': label, title: label, onclick: () => void ctx.undo(productId, c.seq) }, word)
}

export interface LogEntry { productId: string; productName: string; change: Change; state: ProductState }

/** A log row: a change and the undos and redos of it that followed, oldest first. */
export interface Fold { productId: string; productName: string; root: Change; chain: Change[]; state: ProductState }

/**
 * The log's rows: each change with its chain of undos and redos folded into it, one row per chain, where its newest
 * step stands among `entries` (newest first). A chain whose first change is no longer in the product's log starts
 * from the oldest step it still holds.
 */
export function foldLog(entries: LogEntry[]): Fold[] {
  const rows = new Map<string, Fold>()
  for (const { productId, productName, change, state } of entries) {
    const { root } = undoRoot(change, state.changes)
    const key = `${productId}/${root.seq}`
    if (rows.has(key)) continue
    const chain: Change[] = []
    for (let c = root; c.undoneBy != null;) {
      const next = state.changes.find(x => x.seq === c.undoneBy)
      if (!next) break
      chain.push(next); c = next
    }
    rows.set(key, { productId, productName, root, chain, state })
  }
  return [...rows.values()]
}

/**
 * Where the steps after a change leave it, in words: its last step only ("redone #12", never "undone #11, redone #12"
 * growing with every step), naming who took it when it was not the change's author. Empty for no steps.
 */
export function chainWords(root: Change, chain: Change[]): string {
  const c = chain.at(-1)
  return c ? `${chain.length % 2 ? 'undone' : 'redone'}${c.actor === root.actor ? '' : c.actor === 'groomer' ? ' by the groomer' : ' by you'} #${c.seq}` : ''
}

// Between a removal and its addition: an arrow with a narrow space either side that never breaks the line, so
// "open → done" stays together; a screen reader hears "to" instead (style.css .diff .to::before).
const to = () => h('span', { class: 'to' }, h('span', { 'aria-hidden': 'true' }, ' → '))
const seg = (x: Seg) => (x.k === 'same' ? x.t : x.k === 'to' ? to() : h(x.k, null, x.t))
const line = (l: Line) => h('li', null, ...l.map(x => (typeof x === 'string' ? x : 'whole' in x ? h('span', { class: 'whole' }, '"', ...x.whole.map(seg), '"') : seg(x))))
/** A line as plain words: "→" between a removal and its addition, a whole name in its quotes. */
export const plainLine = (l: Line) => l.map(x => (typeof x === 'string' ? x : 'whole' in x ? `"${x.whole.map(s => s.t).join('')}"` : x.k === 'to' ? ' → ' : x.t)).join('')

/**
 * A change's headline: its reason, where that is a sentence; a reason of one word ("groomed", as a groom pass marks the
 * sources it read) says nothing on its own, and reads as who did what instead: "Groomer read 3 sources", the others
 * counted ("You dropped …, and 2 more").
 */
export function headline(c: Change, st: ProductState): string {
  const reason = c.reason.trim()
  if (/\s/.test(reason) || !c.ops.length) return c.reason
  const lines = c.ops.flatMap(op => describeOp(op, st)), first = plainLine(lines[0])
  return `${c.actor === 'groomer' ? 'Groomer' : 'You'} ${first}${lines.length > 1 ? `, and ${lines.length - 1} more` : ''}`
}

/**
 * A change's title split before its last word: the last word and the row's "undone" or "redone" pill stay together,
 * so the title runs the row's whole width and the pill ends it, never alone on a line. Trailing spaces are dropped.
 */
export function titleEnd(reason: string): [string, string] {
  const t = reason.trimEnd(), at = t.search(/\S+$/)
  return at <= 0 ? ['', t] : [t.slice(0, at), t.slice(at)]
}

/**
 * One change's row: who, when, its headline, its diff and its Undo. Inside a pass (`inPass`) the row says what its Undo
 * would affect ("Undo: "…" goes back to Q1 2027"), and material it read or added says it is kept.
 */
function changeRow(ctx: Ctx, { productId, productName, root: c, chain, state }: Fold, showProduct: boolean, inPass: boolean) {
  // An odd number of steps leaves the change undone; its one button acts on the newest step (Redo, then Undo again).
  const undone = chain.length % 2 === 1, tip = chain.at(-1) ?? c
  const effect = inPass ? undoEffect(tip, state) : []
  return h('li', { class: `change${undone ? ' undone' : ''}`, 'data-seq': c.seq, 'data-chain': [c, ...chain].map(x => x.seq).join(' '), 'data-product': productId, tabindex: -1 },
    h('div', { class: 'change-head' },
      h('span', { class: `actor ${c.actor}` }, c.actor === 'groomer' ? 'Groomer' : 'You'),
      h('span', { class: 'muted stamp' }, `#${c.seq}, ${when(c.at)}`),
      chain.length ? h('span', { class: 'muted chain' }, `${chainWords(c, chain)}, ${when(tip.at)}`) : null,
      showProduct && !inPass && h('span', { class: 'chip' }, productName)),
    h('p', { class: 'reason' }, chain.length ? (([head, last]) => h('span', null, head, h('span', { class: 'end' }, last, h('span', { class: 'state' }, undone ? 'undone' : 'redone'))))(titleEnd(headline(c, state))) : h('span', null, headline(c, state))),
    h('ul', { class: 'diff' }, ...c.ops.flatMap(op => describeOp(op, state)).map(line)),
    h('div', { class: 'change-foot' },
      effect.length ? h('span', { class: 'effect', 'data-act': 'effect' }, `${undoWords(tip, state.changes).word}: ${effect.join('; ')}.`) : null,
      undoButton(ctx, productId, tip, state)))
}

/** The passes shown expanded, by product and run id: kept across the log's re-renders. */
const expanded = new Set<string>()
const passKey = (p: Pass) => `${p.productId}\u0000${p.runId}`

/** How many "+" lines a pass card shows before "and N more". */
const PLUS = 6

/**
 * A groom pass as one card: its editorial summary, a "+" line per change, the lines it cites and the material it read
 * (kept: Undo never removes it), Review on map and Expand changes; expanded, each change as its own row with its Undo.
 */
function passCard(ctx: Ctx, p: Pass, showProduct: boolean) {
  const changes = p.folds.map(f => f.root), s = summarize(p.folds, p.state, p.productName, ctx.backlog.deps)
  const cited = citedLines(changes), kept = keptMaterial(changes, p.state), key = passKey(p), open = expanded.has(key)
  const seqs = p.folds.flatMap(f => [f.root, ...f.chain].map(x => x.seq))
  const plus = p.folds.map(plusLine), newest = p.folds.at(-1)!.root
  const list = h('ol', { class: 'log pass-changes', hidden: !open }, ...[...p.folds].reverse().map(f => changeRow(ctx, f, showProduct, true)))
  const toggle = h('button', { class: 'quiet small', type: 'button', 'data-act': 'expand', 'aria-expanded': open }, open ? 'Fold changes' : 'Expand changes')
  toggle.onclick = () => {
    const now = !expanded.has(key)
    if (now) expanded.add(key); else expanded.delete(key)
    list.hidden = !now
    toggle.setAttribute('aria-expanded', String(now))
    toggle.textContent = now ? 'Fold changes' : 'Expand changes'
  }
  return h('li', { class: 'pass', 'data-run': p.runId, 'data-product': p.productId, 'data-chain': seqs.join(' '), 'data-seq': newest.seq, tabindex: -1 },
    h('div', { class: 'change-head' },
      h('span', { class: 'actor groomer' }, 'Groomer'),
      h('span', { class: 'muted' }, `groom pass, ${changes.length} changes, ${when(newest.at)}`),
      showProduct && h('span', { class: 'chip' }, p.productName)),
    h('p', { class: 'pass-heading' }, s.heading),
    s.lines.length ? h('ul', { class: 'pass-sum' }, ...s.lines.map(l => h('li', null, l))) : null,
    ...s.attention.map(a => h('p', { class: 'pass-attn' }, a)),
    h('ul', { class: 'plus', 'aria-label': 'Changes in this pass' },
      ...plus.slice(0, PLUS).map(l => h('li', { class: `${l.undone ? 'undone' : ''}${l.kept ? ' kept' : ''}`.trim() || null },
        h('span', { class: 'sign', 'aria-hidden': 'true' }, l.kept ? '·' : '+'),
        h('span', { class: 'lbl' }, l.label),
        h('span', { class: 'txt' }, l.text, l.more ? h('span', { class: 'muted' }, ` +${l.more}`) : null, l.undone ? h('span', { class: 'state' }, 'undone') : null))),
      plus.length > PLUS ? h('li', { class: 'more muted' }, `and ${plus.length - PLUS} more`) : null),
    kept.length ? h('p', { class: 'kept' }, h('span', { class: 'kept-tag' }, 'Material kept'), ` ${kept.join(', ')}. Undo never removes material.`) : null,
    h('div', { class: 'pass-foot' },
      h('span', { class: 'muted' }, cited ? `${cited} cited ${cited === 1 ? 'line' : 'lines'}` : 'no cited lines'),
      h('button', { class: 'small', type: 'button', 'data-act': 'review', onclick: () => ctx.replay(p.productId, p.folds.map(f => f.root.seq)) }, 'Review on map'),
      toggle),
    list)
}

/**
 * The row holding change `seq` of a product, ready to act on: a change inside a folded pass card unfolds it, and its own
 * row is given (focus and Undo go there, never to a hidden button). Null where the log holds no such change.
 */
export function rowOf(log: HTMLElement, productId: string, seq: number): HTMLElement | null {
  const sel = `li[data-product="${CSS.escape(productId)}"][data-chain~="${seq}"]`
  const pass = log.querySelector<HTMLElement>(`li.pass${sel.slice(2)}`)
  if (pass) {
    const toggle = pass.querySelector<HTMLButtonElement>('[data-act="expand"]')
    if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
    return pass.querySelector<HTMLElement>(`li.change${sel.slice(2)}`)
  }
  return log.querySelector<HTMLElement>(sel)
}

export function renderLog(root: HTMLElement, ctx: Ctx, entries: LogEntry[], showProduct: boolean) {
  clear(root)
  if (!entries.length) { root.append(h('p', { class: 'muted' }, 'No changes yet. Edits by you and by the groomer are listed here.')); return }
  root.append(h('ol', { class: 'log' }, ...groupRows(foldLog(entries)).map(r => (r.kind === 'pass' ? passCard(ctx, r.pass, showProduct) : changeRow(ctx, r.fold, showProduct, false)))))
}
