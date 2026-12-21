/** What a place's address names. */
import type { Place } from './address'

const VIEWS = ['items', 'map', 'settings']
const ID = /^[a-z0-9][a-z0-9-]{0,199}$/
const SERVER = /^[0-9a-f]{8}$/

/** The place an address names, to go on from it: of a name that stands there twice the first value, which the page reads. */
export const placeAt = (params: URLSearchParams): Place => Object.fromEntries([...params.keys()].map((name) => [name, params.get(name)]))

/** Whether an address names something of a server's: what has the same name on another one is something else. */
export const namesThing = (params: URLSearchParams): boolean =>
  ['product', 'item', 'source'].some((name) => params.get(name)) || (params.get('view') === 'map' && ['at', 'in', 'cite'].some((name) => params.get(name)))

/**
 * What a request for the agent names: the view, the thing open in it, and the server it is on. What a person looked for, the filters and
 * whatever else stands in the address are not the agent's to read.
 */
export function thingAt(params: URLSearchParams): Place {
  const view = params.get('view') ?? ''
  const named = (name: string, fits = ID) => {
    const value = params.get(name) ?? ''
    return fits.test(value) ? value : null
  }
  const product = named('product')
  const source = product && named('source')
  // Of a source and an item the page opens the source.
  return { view: VIEWS.includes(view) ? view : null, product, item: product && !source ? named('item') : null, source, server: named('server', SERVER) }
}
