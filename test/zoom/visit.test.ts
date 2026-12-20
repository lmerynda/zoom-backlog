import { describe, expect, test, vi } from 'vitest'
import { HostedVisit, queryOf, wordsOf } from '../../src/zoom/visit.ts'

/** A page around the map: its history as a list of places, moved by what the visit says of it. */
function page(start = '') {
  const steps = [start]
  let at = 0
  const visit: HostedVisit = new HostedVisit({
    place: (query, push) => { if (push) steps.splice(++at, Infinity, query); else steps[at] = query },
    travel: n => { at += n; visit.arrived(steps[at]) },
  }, start)
  const moved = vi.fn()
  visit.onMove(moved)
  visit.replace('start', start && `?${start}`, '')
  return { visit, moved, steps: () => [...steps], at: () => at, back: () => { at -= 1; visit.arrived(steps[at]) }, forward: () => { at += 1; visit.arrived(steps[at]) }, link: (query: string) => { steps.splice(++at, Infinity, query); visit.arrived(query) } }
}
const heard = () => new Promise<void>(done => queueMicrotask(done))

describe('the words of a place', () => {
  test('are equal text for equal places, with the citation the reader shows', () => {
    expect(queryOf('?in=p:a&at=i:b', '')).toBe(queryOf('?at=i:b&in=p:a', ''))
    expect(queryOf('?embed=1&at=p:a', '#cite=a/s/3')).toBe('at=p%3Aa&cite=a%2Fs%2F3')
    expect(queryOf('', '')).toBe('')
  })
  test('come back from the page as a place and its citation', () => {
    expect(wordsOf('at=p%3Aa&cite=a%2Fs%2F3')).toEqual({ search: '?at=p%3Aa', hash: '#cite=a/s/3' })
    expect(wordsOf('')).toEqual({ search: '', hash: '' })
  })
})

describe('HostedVisit', () => {
  test('a place gone on to is a step of the page, and Back finds it as it was left', () => {
    const p = page()
    p.visit.replace('whole, scrolled', '', '')
    p.visit.push('product', '?in=p:a')
    expect(p.steps()).toEqual(['', 'in=p%3Aa'])
    p.back()
    expect(p.visit.state).toBe('whole, scrolled')
    expect(p.moved).toHaveBeenLastCalledWith('whole, scrolled')
    p.forward()
    expect(p.visit.state).toBe('product')
  })
  test('a place that only changes is the same step', () => {
    const p = page()
    p.visit.replace('selected', '?at=p:a&in=all', '')
    expect(p.steps()).toEqual(['at=p%3Aa&in=all'])
  })
  test('a second look at one place adds no step, and the map steps over it alone', async () => {
    const p = page('in=p%3Aa')
    p.visit.push('route', '?in=p:a')
    p.visit.push('item', '?in=i:b')
    expect(p.steps()).toEqual(['in=p%3Aa', 'in=i%3Ab'])
    p.visit.go(-1)
    expect([p.visit.state, p.at()]).toEqual(['route', 0])
    p.visit.go(-1)
    await heard()
    expect([p.visit.state, p.at()]).toEqual(['start', 0])
  })
  test('that second look gone on to another place is a step after all', () => {
    const p = page('in=i%3Ab')
    p.visit.push('leaving', '?in=i:b')
    p.visit.replace('whole', '', '')
    expect(p.steps()).toEqual(['in=i%3Ab', ''])
    p.back()
    expect(p.visit.state).toBe('start')
  })
  test('a link of the page to a place never seen starts anew there', () => {
    const p = page()
    p.visit.onNew = vi.fn()
    p.link('at=p%3Az')
    expect(p.visit.onNew).toHaveBeenCalledOnce()
    expect([p.visit.state, p.visit.search]).toEqual([null, '?at=p%3Az'])
  })
  test('past either end there is nothing to go to', () => {
    const p = page()
    p.visit.go(-1); p.visit.go(1)
    expect(p.moved).not.toHaveBeenCalled()
  })
})
