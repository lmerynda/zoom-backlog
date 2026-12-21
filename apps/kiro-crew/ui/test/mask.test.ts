/** The one list of secrets that every app masks alike. The backend's half is tests/test_mask.py. */
import { expect, test } from 'vitest'
import cases from '../../tests/masked.json'
import { clean } from '../src/mask'

test.each(Object.entries(cases))('%j is masked as in every app', (text, masked) => {
  expect(clean(text)).toBe(masked)
  expect(clean(masked)).toBe(masked)
})
