// The portfolio's product count is of your products: the sample is named apart, never counted as one (review 3, rank 12).
import { describe, expect, it } from 'vitest'
import { productsLabel } from '../../src/ui/brief.ts'
import { SAMPLE_ID } from '../../src/sample.ts'

describe('the products count', () => {
  it('counts yours, and names the sample apart when it is shown', () => {
    const mine = Array.from({ length: 12 }, (_, k) => ({ id: `p${k}` }))
    expect(productsLabel(mine)).toBe('Products · 12')
    expect(productsLabel([...mine, { id: SAMPLE_ID }])).toBe('Products · 12, and the sample')
    expect(productsLabel([{ id: SAMPLE_ID }])).toBe('Products · 0, and the sample')
    expect(productsLabel([])).toBe('Products · 0')
  })
})
