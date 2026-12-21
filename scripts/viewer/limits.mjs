// A time limit on what a viewer suite waits for: a browser call or a server's end that never comes fails with the name of
// the step. Playwright limits its own waits; evaluate, the mouse, the keys, a CDP send and close() have none of their own.

const wrapped = new WeakSet()
const PLAIN = new Set(['Object', 'Array', 'Buffer', 'Uint8Array', 'Map', 'Set', 'Promise', 'Error', 'EventEmitter', 'Function'])
/** The time a call asks for itself ({ timeout } or waitForTimeout's ms), which its limit comes on top of. */
const asked = (name, args) => (name === 'waitForTimeout' ? args[0] : args.find(a => typeof a?.timeout === 'number')?.timeout ?? 0)

/** `promise`, or after `ms` an error saying that `what` gave no answer; the error's stack is the caller's. */
export const within = (ms, what, promise, error = new Error()) => {
  let timer
  const late = new Promise((_, reject) => { timer = setTimeout(() => { error.message = `${what()} gave no answer in ${ms / 1000} s`; error.stack = `${error.message}\n${error.stack.split('\n').slice(1).join('\n')}`; reject(error) }, ms) })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

/**
 * Puts the limit on every call of a Playwright object and of what its calls hand back (a browser's contexts, their pages,
 * a page's mouse, a CDP session): on the class, once. `step()` says where the suite is.
 */
export const limitCalls = (object, ms, step) => {
  const each = value => {
    if (!value || typeof value !== 'object') return value
    for (let proto = Object.getPrototypeOf(value); proto && !PLAIN.has(proto.constructor?.name); proto = Object.getPrototypeOf(proto)) {
      if (wrapped.has(proto)) continue
      wrapped.add(proto)
      const kind = proto.constructor.name.replace(/^_/, '')
      for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(proto))) {
        if (name === 'constructor' || name.startsWith('_') || typeof d.value !== 'function') continue
        Object.defineProperty(proto, name, {
          ...d,
          value (...args) {
            const out = d.value.apply(this, args)
            if (typeof out?.then !== 'function') return each(out)
            const limit = ms + asked(name, args)
            return within(limit, () => `${kind}.${name}, after "${step()}",`, out, new Error()).then(each)
          },
        })
      }
    }
    for (const part of ['mouse', 'keyboard', 'touchscreen']) if (value[part] && !wrapped.has(Object.getPrototypeOf(value[part]))) each(value[part])
    return value
  }
  return each(object)
}

const ended = child => child.exitCode !== null || child.signalCode !== null

/** The server `child` while it runs; where it ended by itself, `say` is told how and `begin` starts it again. */
export const revive = async (child, begin, say) => {
  if (!ended(child)) return child
  say(child.signalCode ?? `code ${child.exitCode}`)
  return begin()
}

/** Ends a child process, one that has ended already included. */
export const stop = async (child, ms = 10000) => {
  if (ended(child)) return
  const gone = new Promise(resolve => child.once('exit', resolve))
  child.kill()
  await within(ms, () => `the end of ${child.spawnargs.slice(1).join(' ')}`, gone)
}
