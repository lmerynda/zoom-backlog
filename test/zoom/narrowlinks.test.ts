import { describe, expect, it } from 'vitest'
import { narrowLinks } from '../../src/zoom/logic.ts'

describe('narrowLinks', () => {
  it('takes a phone and a 200% window, with Details beside the map or a pane of its own', () => {
    for (const [w, h] of [[320, 366], [390, 642], [400, 354], [720, 354], [599, 900]]) expect(narrowLinks(w, h), `${w}x${h}`).toBe(true)
  })
  it('leaves a desktop map and a half-screen window their led lines', () => {
    for (const [w, h] of [[1050, 848], [1440, 848], [600, 900], [960, 800], [1000, 500]]) expect(narrowLinks(w, h), `${w}x${h}`).toBe(false)
  })
})
