// Reduced motion (Astra 6.3 proposal K): a go-to puts the view there at once, so the map fades in over a moment and a
// label over the map's top names where it now is ("Now in Atlas Identity / This week"), for a little under two seconds.

/** How long the map fades in after a jump, and how long the label stays, in ms. */
export const JUMP_FADE_MS = 180, JUMP_LABEL_MS = 1800

let label: HTMLElement | null = null
let timer = 0

/** The map (`canvas`) jumped to `where`: it fades in, and a label on `stage` names the place. */
export function cueJump(canvas: HTMLElement, stage: HTMLElement, where: string) {
  canvas.animate?.([{ opacity: 0.3 }, { opacity: 1 }], { duration: JUMP_FADE_MS, easing: 'ease-out' })
  if (!label) {
    label = document.createElement('p')
    label.id = 'jump-label'
    label.className = 'float'
    label.setAttribute('role', 'status')
    stage.append(label)
  }
  label.textContent = `Now in ${where}`
  label.hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => { if (label) label.hidden = true }, JUMP_LABEL_MS)
}
