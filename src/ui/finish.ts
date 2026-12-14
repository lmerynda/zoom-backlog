// Mark done, as the completion policy allows it (core/finish.ts), wherever an item can be finished: Details (and its
// edit pane at 200%) and What opens up?. A free item has Mark done. A held one, which waits on open work, has only
// "Mark done anyway…": it first says which prerequisites are still open and that the log will record the override,
// then acts on a second, explicit choice. Never a silent finish of something the forecast says cannot be finished.
import type { Change } from '../core/types.ts'
import type { Dep, Deps } from '../core/deps.ts'
import { finishRequest, finishing, prerequisiteNames } from '../core/finish.ts'
import { h, type Ctx } from './dom.ts'

/** How a finish went: the change sent, and whether it overrode open prerequisites. */
export type Finished = (c: Change | null, anyway: boolean) => void

/**
 * The control that finishes `d`, or null when it is closed (done or dropped), for Details or What opens up? (`where`:
 * there it is the view's main action, and its controls are named opens-done, opens-done-anyway…). `done` hears each
 * change sent.
 */
export function finishControl(ctx: Ctx, deps: Deps, d: Dep, done: Finished, where: 'details' | 'opens'): HTMLElement | null {
  const act = (a: string) => (where === 'opens' ? `opens-${a}` : a)
  const f = finishing(deps, d)
  if (f.kind === 'closed') return null
  const send = (anyway: boolean) => {
    const req = finishRequest(d, f, anyway)
    if (req) void ctx.send(d.st.product.id, req).then(c => done(c, anyway))
  }
  if (f.kind === 'free') return h('button', { type: 'button', class: where === 'opens' ? 'primary' : '', 'data-act': act('done'), onclick: () => send(false) }, 'Mark done')
  const open = h('button', { type: 'button', class: 'quiet', 'data-act': act('done-anyway'), onclick: () => ask() }, 'Mark done anyway…')
  const box = h('span', { class: 'finish-anyway' }, open)
  const ask = () => {
    const confirm = h('button', { type: 'button', class: 'warn', 'data-act': act('done-anyway-confirm'), onclick: () => send(true) }, 'Mark done anyway')
    const cancel = h('button', { type: 'button', class: 'quiet', 'data-act': act('done-anyway-cancel'), onclick: () => { box.replaceChildren(open); open.focus() } }, 'Keep waiting')
    const n = f.waitsOn.length
    box.replaceChildren(h('span', { class: 'finish-blocked', role: 'group', 'aria-label': 'Mark done anyway' },
      h('span', { class: 'finish-blocked-words', 'data-act': act('done-anyway-words') },
        `${d.it.title} still waits on ${prerequisiteNames(d, f.waitsOn)}, ${n === 1 ? 'which is' : 'all'} open. `,
        'Marking it done anyway goes past ', n === 1 ? 'it' : 'them', '; the change log records that you did.'),
      h('span', { class: 'finish-blocked-actions' }, confirm, cancel)))
    confirm.focus()
  }
  return box
}
