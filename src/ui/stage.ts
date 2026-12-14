// Who owns the screen (Astra 6.3 review 2, rank 2 and barrier 4): one presentation state instead of independent layers.
// The map is the ground state. A route (Follow blockers) and a review of history (Review on map, Rewind the week) each
// take the whole map as a scene: only one is ever up, entering one ends the one before, and the live surfaces give way
// while it is (the phone's sheet folds, the first plan's story ends, the live voices hush). History is read only: the
// panels and the global actions are inert while it shows. Leaving a scene returns to the view, sheet and pane it was
// entered from. Checked as a model before it was built (Stage.tla in the continuity build notes; docs/design.md).
//
// Each live voice says itself through this module too, so two never compete: the first plan's story replaces the pass
// chip, the chip replaces a live notice, and none speaks over history.

/** A scene that owns the map: the ground state is 'map'. */
export type Scene = 'map' | 'route' | 'review'

/** What the app does as a scene comes and goes: fold the surfaces that would lie over it, and put them back after. */
export interface StageHost {
  /** The scene `s` is coming up over the ground state: note the view, sheet and pane to return to, and fold the sheet. */
  entering(s: Exclude<Scene, 'map'>): void
  /** The scene went: back to what `entering` noted, unless the scene's own exit already moved the view (`keep`). */
  left(s: Exclude<Scene, 'map'>, keep: boolean): void
}

let host: StageHost | null = null
let scene: Scene = 'map'
let exit: ((keep: boolean) => void) | null = null
const watchers: ((s: Scene) => void)[] = []

export function stageHost(h: StageHost) { host = h }

/** The scene up now. */
export const sceneNow = (): Scene => scene

/** Called with the scene each time it changes. */
export function onScene(f: (s: Scene) => void) { watchers.push(f) }

function set(s: Scene) {
  scene = s
  if (s === 'map') delete document.documentElement.dataset.scene
  else document.documentElement.dataset.scene = s
  for (const f of watchers) f(s)
}

/**
 * Scene `s` takes the map. The scene up before it ends first (its `exit` with keep: the new scene decides the view), so
 * two never lie over each other. The new one takes the surface over as it is, and returns, when it ends by its own hand,
 * to where the first was entered from: nothing comes forward between them (Astra 6.3 review 3, flaw 4: at 200% Follow
 * blockers' Details pane came back over What opens up across teams). `onExit(keep)` is how this scene ends from outside.
 */
export function enterScene(s: Exclude<Scene, 'map'>, onExit: (keep: boolean) => void) {
  if (scene !== 'map') {
    const e = exit
    exit = null
    set('map')
    e?.(true)
  } else host?.entering(s)
  exit = onExit
  set(s)
}

/** Scene `s` ended by its own hand (Exit, Escape): back to the ground state, and with `restore` to where it was entered. */
export function leaveScene(s: Exclude<Scene, 'map'>, restore = true) {
  if (scene !== s) return
  exit = null
  set('map')
  host?.left(s, !restore)
}

/** Ends whatever scene is up (a live go-to elsewhere, a search pick): false when the map was the ground state already. */
export function endScene(keep = true): boolean {
  if (scene === 'map') return false
  const s = scene, e = exit
  exit = null
  set('map')
  e?.(keep)
  host?.left(s, keep)
  return true
}

/** Whether the screen shows history: no live voice speaks and no live edit is reachable. */
export const inHistory = () => scene === 'review'

// ---- the live voices: the first plan's story, the pass chip, a live notice ----

/** A live voice, loudest first: the story of a first plan, the pass chip, a groomer's single change. */
export type Voice = 'story' | 'chip' | 'notice'
const LOUDNESS: Record<Voice, number> = { story: 3, chip: 2, notice: 1 }
const hushes = new Map<Voice, () => void>()
const speaking = new Set<Voice>()

/** How voice `v` is put away when a louder one speaks or history comes up. */
export function voice(v: Voice, hush: () => void) { hushes.set(v, hush) }

/**
 * Voice `v` asks to speak: refused over history and while a louder one speaks; else the quieter ones showing are put
 * away. The caller shows itself only on true, and says `quiet(v)` when it goes.
 */
export function speak(v: Voice): boolean {
  if (inHistory()) return false
  for (const o of speaking) if (LOUDNESS[o] > LOUDNESS[v]) return false
  for (const o of [...speaking]) if (LOUDNESS[o] < LOUDNESS[v]) { speaking.delete(o); hushes.get(o)?.() }
  speaking.add(v)
  return true
}

/** Voice `v` went. */
export function quiet(v: Voice) { speaking.delete(v) }

/** Whether voice `v` is speaking. */
export const speakingNow = (v: Voice) => speaking.has(v)

// A scene ends the first plan's story (it describes the map it covered); history hushes every live voice.
onScene(s => {
  if (s === 'map') return
  for (const o of [...speaking]) if (s === 'review' || o === 'story') { speaking.delete(o); hushes.get(o)?.() }
})
