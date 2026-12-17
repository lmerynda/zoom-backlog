// Mark done, as the completion policy allows it (core/finish.ts), wherever an item can be finished: Details (and its
// edit pane at 200%) and What opens up?. A free item has Mark done. A held one, which waits on open work, has only
// "Mark done anyway…": it first asks one question (overrideAsk), the same words wherever it is asked, then acts on a
// second, explicit choice. Never a silent finish of something that still waits on open work.
import type { Change } from '../core/types.ts'
import type { Dep, Deps } from '../core/deps.ts'
import { finishRequest, finishing, type Finishing } from '../core/finish.ts'
import { h, type Ctx } from './dom.ts'

/** How a finish went: the change sent, and whether it overrode open prerequisites. */
export type Finished = (c: Change | null, anyway: boolean) => void

const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const Count = (n: number) => NUMBER[n] ?? String(n)
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
/** An item named from `home`'s product: bare at home, with its team elsewhere ("Document ledger (Atlas Payments)"). */
const named = (home: string, d: Dep) => (d.st.product.id === home ? d.it.title : `${d.it.title} (${d.st.product.name})`)

/** The held state of the policy: what it waits on, what finishing releases. */
type Held = Extract<Finishing, { kind: 'held' }>

/**
 * The words of the question, in three sentences (Astra 6.3 review 4, section 0): how many prerequisites are open, which
 * normally come first and that finished work can still be recorded; then what recording it does: what it releases, and
 * that the log keeps it as an exception Undo reverses.
 */
export function overrideWords(d: Dep, f: Held): { head: string; body: string; then: string } {
  const home = d.st.product.id, n = f.waitsOn.length
  const head = n === 1 ? 'One prerequisite is still open.' : `${Count(n)} prerequisites are still open.`
  const body = `${names(f.waitsOn.map(b => named(home, b)))} normally ${n === 1 ? 'comes' : 'come'} first. If the work is already complete, you can record it now.`
  const r = f.releases.length
  const release = !r ? 'If you record it, nothing else would become ready yet'
    : r <= 2 ? `If you record it, ${names(f.releases.map(x => named(home, x)))} would become ready`
    : `If you record it, ${Count(r).toLowerCase()} items would become ready`
  return { head, body, then: `${release}. The change log keeps it as an exception, and Undo reverses it.` }
}

/**
 * The question Mark done anyway asks before it acts, one component wherever it is asked (Details, What opens up?):
 * the words, then Mark done anyway and Keep waiting, and `extra` (the forecast's Exit) after them. `act` names its
 * controls (`done-anyway-confirm` or `opens-done-anyway-confirm`…).
 */
export function overrideAsk(d: Dep, f: Held, act: (a: string) => string, confirm: () => void, cancel: () => void, ...extra: HTMLElement[]): HTMLElement {
  const w = overrideWords(d, f)
  return h('div', { class: 'finish-blocked', role: 'group', 'aria-labelledby': 'override-head', 'data-act': 'override-ask' },
    h('p', { class: 'finish-blocked-head', id: 'override-head' }, w.head),
    h('p', { class: 'finish-blocked-words' }, w.body),
    h('p', { class: 'finish-blocked-then' }, w.then),
    h('div', { class: 'finish-blocked-actions' },
      h('button', { type: 'button', class: 'warn', 'data-act': act('done-anyway-confirm'), onclick: confirm }, 'Mark done anyway'),
      h('button', { type: 'button', class: 'quiet', 'data-act': act('done-anyway-cancel'), onclick: cancel }, 'Keep waiting'),
      ...extra))
}

/** Sends the change that finishes `d` as `f` allows (an override only when `anyway`); `done` hears it. */
export function sendFinish(ctx: Ctx, d: Dep, f: Finishing, anyway: boolean, done: Finished) {
  const req = finishRequest(d, f, anyway)
  if (req) void ctx.send(d.st.product.id, req).then(c => done(c, anyway))
}

/**
 * The control that finishes `d`, or null when it is closed (done or dropped). In Details (`ask` absent) Mark done
 * anyway… opens the question in place of itself; in What opens up? `ask` hands it to the composition, which puts the
 * question where its verdict was. There it is the view's main action, its controls named opens-done, opens-done-anyway…
 */
export function finishControl(ctx: Ctx, deps: Deps, d: Dep, done: Finished, where: 'details' | 'opens', ask?: () => void): HTMLElement | null {
  const act = (a: string) => (where === 'opens' ? `opens-${a}` : a)
  const f = finishing(deps, d)
  if (f.kind === 'closed') return null
  if (f.kind === 'free') return h('button', { type: 'button', class: where === 'opens' ? 'primary' : '', 'data-act': act('done'), onclick: () => sendFinish(ctx, d, f, false, done) }, 'Mark done')
  const open = h('button', { type: 'button', class: 'quiet', 'data-act': act('done-anyway'), onclick: () => (ask ? ask() : inPlace()) }, 'Mark done anyway…')
  const box = h('span', { class: 'finish-anyway' }, open)
  const inPlace = () => {
    const q = overrideAsk(d, f, act, () => sendFinish(ctx, d, f, true, done), () => { box.replaceChildren(open); open.focus() })
    box.replaceChildren(q)
    q.scrollIntoView({ block: 'nearest' })
    q.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }
  return box
}
