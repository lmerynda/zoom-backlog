import { describe, expect, test } from 'vitest'
import { loopback, readOrder, readTheme } from '../src/embed.ts'
import { HOST_COLORS } from '../src/hosttheme.ts'

const theme = () => ({ mode: 'dark', colors: Object.fromEntries(HOST_COLORS.map(k => [k, '#0a0b0c'])), sans: '"Space Grotesk", sans-serif', mono: 'monospace', faces: [] })

describe('the page the map answers to', () => {
  test.each(['http://127.0.0.1:5476', 'http://127.1.2.3', 'http://localhost:1', 'http://crew.localhost', 'https://[::1]:8'])('%s is this machine', origin => expect(loopback(origin)).toBe(true))
  test.each(['https://example.com', 'http://127.0.0.1.example.com', 'http://localhost.example.com', 'http://192.168.0.4', 'file://', 'null', ''])('%s is not', origin => expect(loopback(origin)).toBe(false))
})

describe('what the page sends', () => {
  test('a theme is read in full', () => {
    const face = { family: 'Space Grotesk', weight: '400', style: 'normal', data: new ArrayBuffer(2) }
    const t = readTheme({ ...theme(), faces: [face, { family: 'half' }, null] })
    expect(t?.colors[HOST_COLORS[0]]).toBe(0x0a0b0c)
    expect(t?.faces).toEqual([face])
  })
  test.each([
    ['no mode', { mode: 'sepia' }], ['a colour that is none', { colors: { ...theme().colors, [HOST_COLORS[3]]: 'url(x)' } }], ['a colour missing', { colors: {} }],
    ['a family that closes the rule', { sans: 'x; } body { display: none' }], ['no faces', { faces: 'none' }],
  ])('a theme with %s is none', (_, wrong) => expect(readTheme({ ...theme(), ...wrong })).toBeNull())
  test('an order is one of three, whole', () => {
    expect(readOrder({ zoom: 'go', query: 'at=p%3Aa', seq: 2 })).toEqual({ zoom: 'go', query: 'at=p%3Aa', seq: 2 })
    expect(readOrder({ zoom: 'do', act: 'crumb', arg: 'p:a' })).toEqual({ zoom: 'do', act: 'crumb', arg: 'p:a' })
    expect(readOrder({ zoom: 'theme', theme: theme(), link: 'http://127.0.0.1:1/x' })?.zoom).toBe('theme')
  })
  test.each([null, 'go', {}, { zoom: 'go', query: 'x' }, { zoom: 'go', query: 1, seq: 1 }, { zoom: 'do', act: 'delete', arg: '' }, { zoom: 'do', act: 'help' }, { zoom: 'theme', theme: theme() }, { zoom: 'theme', theme: {}, link: '' }])('%j is no order', v => expect(readOrder(v)).toBeNull())
})
