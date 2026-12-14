import { beforeEach, describe, expect, it, vi } from 'vitest'

// The stage keeps one scene on the root element's data-scene; a bare object stands in for the document here.
type Stage = typeof import('../../src/ui/stage.ts')
let stage: Stage, root: { dataset: Record<string, string> }, log: string[]

beforeEach(async () => {
  root = { dataset: {} }
  vi.stubGlobal('document', { documentElement: root })
  vi.resetModules()
  stage = await import('../../src/ui/stage.ts')
  log = []
  stage.stageHost({ entering: s => log.push(`enter ${s}`), left: (s, keep) => log.push(`left ${s}${keep ? ' keep' : ''}`) })
})

describe('one scene owns the map', () => {
  it('starts on the map, with no scene on the root', () => {
    expect(stage.sceneNow()).toBe('map')
    expect(root.dataset.scene).toBeUndefined()
    expect(stage.endScene()).toBe(false)
    expect(log).toEqual([])
  })
  it('a scene notes where it came from and its own exit returns there', () => {
    stage.enterScene('route', () => log.push('route exit'))
    expect(root.dataset.scene).toBe('route')
    stage.leaveScene('route')
    expect(stage.sceneNow()).toBe('map')
    expect(root.dataset.scene).toBeUndefined()
    expect(log).toEqual(['enter route', 'left route'])
  })
  it('leaving without restore keeps the view the exit moved to', () => {
    stage.enterScene('route', () => {})
    stage.leaveScene('route', false)
    expect(log).toEqual(['enter route', 'left route keep'])
  })
  it('leaving a scene that is not up changes nothing', () => {
    stage.enterScene('review', () => {})
    stage.leaveScene('route')
    expect(stage.sceneNow()).toBe('review')
  })
  it('history over a route ends the route first, and returns to where the route was entered from', () => {
    stage.enterScene('route', keep => log.push(`route exit${keep ? ' keep' : ''}`))
    stage.enterScene('review', () => log.push('review exit'))
    expect(stage.sceneNow()).toBe('review')
    expect(stage.inHistory()).toBe(true)
    expect(log).toEqual(['enter route', 'route exit keep'])
    stage.leaveScene('review')
    expect(log).toEqual(['enter route', 'route exit keep', 'left review'])
  })
  it('a scene replacing another takes the surface over as it is: nothing it was entered over comes back between them (flaw 4)', () => {
    stage.enterScene('route', keep => log.push(`follow exit${keep ? ' keep' : ''}`))
    stage.enterScene('route', () => log.push('opens exit'))
    expect(stage.sceneNow()).toBe('route')
    expect(log).toEqual(['enter route', 'follow exit keep'])
    stage.leaveScene('route')
    expect(log).toEqual(['enter route', 'follow exit keep', 'left route'])
  })
  it('a go-to elsewhere ends whatever is up, keeping its view', () => {
    stage.enterScene('review', keep => log.push(`review exit${keep ? ' keep' : ''}`))
    expect(stage.endScene()).toBe(true)
    expect(log.slice(1)).toEqual(['review exit keep', 'left review keep'])
  })
})

describe('one live voice at a time, loudest first', () => {
  it('a louder voice puts the quieter away; a quieter one waits', () => {
    const hushed: string[] = []
    stage.voice('notice', () => hushed.push('notice'))
    stage.voice('chip', () => hushed.push('chip'))
    expect(stage.speak('notice')).toBe(true)
    expect(stage.speak('chip')).toBe(true)
    expect(hushed).toEqual(['notice'])
    expect(stage.speakingNow('notice')).toBe(false)
    expect(stage.speak('notice')).toBe(false)
    stage.quiet('chip')
    expect(stage.speak('notice')).toBe(true)
  })
  it('the story ends the chip, and speaks again after quiet', () => {
    const hushed: string[] = []
    stage.voice('chip', () => hushed.push('chip'))
    stage.voice('story', () => hushed.push('story'))
    stage.speak('chip')
    expect(stage.speak('story')).toBe(true)
    expect(hushed).toEqual(['chip'])
    expect(stage.speak('chip')).toBe(false)
  })
  it('a route ends the story but leaves the chip; history hushes every voice and refuses new ones', () => {
    const hushed: string[] = []
    for (const v of ['story', 'chip', 'notice'] as const) stage.voice(v, () => hushed.push(v))
    stage.speak('story')
    stage.enterScene('route', () => {})
    expect(hushed).toEqual(['story'])
    stage.leaveScene('route')
    stage.speak('chip')
    stage.enterScene('review', () => {})
    expect(hushed).toEqual(['story', 'chip'])
    for (const v of ['story', 'chip', 'notice'] as const) expect(stage.speak(v)).toBe(false)
    stage.leaveScene('review')
    expect(stage.speak('notice')).toBe(true)
  })
})

describe('a first plan in words, counted from the whole pass', () => {
  const plan = { goal: 'g', from: '2026-12-01', to: '2026-12-07', evidence: [] }
  const item = (status: 'open' | 'done', kind: 'item' | 'epic' = 'item') => ({ status, kind })
  const words = async (week: boolean, month: boolean, items: { status: 'open' | 'done'; kind: 'item' | 'epic' }[]) =>
    (await import('../../src/ui/firstrun.ts')).planWords({ plans: { week: week ? plan : null, month: month ? plan : null }, items } as never)
  it('says each kind, singular and plural, joined with "and"', async () => {
    expect(await words(true, true, [item('open'), item('done')])).toBe('2 goals, 1 open item and 1 recorded done')
    expect(await words(true, false, [item('open', 'epic'), item('open'), item('open'), item('done'), item('done')])).toBe('1 goal, 1 epic, 2 open items and 2 recorded done')
  })
  it('one part alone has no "and"; nothing at all says so', async () => {
    expect(await words(false, true, [])).toBe('1 goal')
    expect(await words(false, false, [])).toBe('Nothing yet')
  })
  it('counts past ten in figures', async () => {
    expect(await words(false, false, Array.from({ length: 12 }, () => item('open')))).toBe('12 open items')
  })
})
