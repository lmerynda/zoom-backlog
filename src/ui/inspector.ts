// The desktop's optional inspector (Astra 6.3 review 2, proposals A and B, rank 3): the dock stands beside the map, at its right,
// only while a card deeper than a product is what Details reads (a column, an epic, an item). At the portfolio and
// at a product the map has the whole width, so the roadmap and the brief take the screen; the panel button over the zoom controls (or
// the I key) opens the dock there on request, until the view goes deeper and back again. Phones and 200% keep their
// sheet and panes (ui/layout.ts): there the dock is always theirs.
import type { NodeData } from '../model.ts'
import { DESK } from './desk.ts'

const desk = matchMedia(DESK)
const button = document.getElementById('btn-panel') as HTMLButtonElement

/** When the dock last showed or went (performance.now()): main.ts keeps the picture still for the resize that follows. */
export let inspectorMovedAt = -Infinity
/** What the shown card asks for on its own: deeper than a product. */
let auto = false
/** What the Details button chose since `auto` last changed; null for none. */
let chosen: boolean | null = null
const listeners: (() => void)[] = []

/** Whether the dock shows: always off a desktop; on one, the person's choice, else what the shown card asks. */
export const inspectorShown = () => !desk.matches || (chosen ?? auto)

/** Called when the shown card or the place changes and when the inspector shows or goes. */
export function onInspector(f: () => void) { listeners.push(f) }

/** The card Details reads (`shown`, null at the portfolio): the dock shows by itself for anything deeper than a product. */
export function inspectorFor(shown: NodeData | null) {
  const deep = !!shown && shown.kind !== 'product' && shown.kind !== 'root'
  if (deep === auto) return
  auto = deep
  chosen = null
  apply()
}

/** The Details button and the I key: shows the dock, or puts it away. */
export function toggleInspector() {
  chosen = !inspectorShown()
  apply()
}

function apply() {
  const on = inspectorShown()
  if (on === document.documentElement.hasAttribute('data-inspector-off')) inspectorMovedAt = performance.now()
  document.documentElement.toggleAttribute('data-inspector-off', !on)
  button.setAttribute('aria-pressed', String(on))
  button.title = on ? 'Hide details (I)' : 'Show details (I)'
  for (const f of listeners) f()
}

button.addEventListener('click', toggleInspector)
desk.addEventListener('change', apply)
apply()
