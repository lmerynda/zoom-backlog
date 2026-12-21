/** What a place's address names. */
import type { Place } from './address'

const VIEWS = ['items', 'map', 'settings']
const ID = /^[a-z0-9][a-z0-9-]{0,199}$/

/** The place an address names, to go on from it: of a name that stands there twice the first value, which the page reads. */
export const placeAt = (params: URLSearchParams): Place => Object.fromEntries([...params.keys()].map((name) => [name, params.get(name)]))

/**
 * What a request for the agent names: the view, and the thing open in it. What a person looked for, the filters and
 * whatever else stands in the address are not the agent's to read.
 */
export function thingAt(params: URLSearchParams): Place {
  const view = params.get('view') ?? ''
  const ids = ['product', 'item', 'source'].flatMap((name) => {
    const id = params.get(name) ?? ''
    return ID.test(id) ? [[name, id]] : []
  })
  return { view: VIEWS.includes(view) ? view : null, ...Object.fromEntries(ids) }
}
