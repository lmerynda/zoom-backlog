/** The pages are drawn in the dashboard's theme, whose `-fg` colours are the ink for a solid fill (`--danger-fg` on `--danger`): black or white whatever the page behind it. */
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const src = new URL('../src/', import.meta.url)
const styles = readdirSync(src).filter((file) => /\.tsx?$/.test(file)).flatMap((file) =>
  [...readFileSync(new URL(file, src), 'utf8').matchAll(/style=\{\{([\s\S]*?)\}\}/g)].map(([, style]) => ({ file, style })))

/** The `-fg` colours a style writes text in without standing on that colour's own fill. */
function inkOffItsFill(style: string): string[] {
  return [...style.matchAll(/\bcolor:\s*['"`]var\(\s*--([\w-]+)-fg\b/g)]
    .map(([, fill]) => fill)
    .filter((fill) => !new RegExp(`\\bbackground(?:Color)?:\\s*['"\`]var\\(\\s*--${fill}\\s*\\)`).test(style))
    .map((fill) => `--${fill}-fg`)
}

test('the rule catches an error written in --danger-fg on the page, and lets a filled button keep its ink', () => {
  expect(inkOffItsFill(`color: 'var(--danger-fg, #c0392b)', whiteSpace: 'pre-wrap'`)).toEqual(['--danger-fg'])
  expect(inkOffItsFill(`background: 'var(--danger)', color: 'var(--danger-fg)'`)).toEqual([])
  expect(inkOffItsFill(`background: 'var(--accent)', color: 'var(--danger-fg)'`)).toEqual(['--danger-fg'])
  expect(inkOffItsFill(`color: 'var(--text)'`)).toEqual([])
  expect(inkOffItsFill('')).toEqual([])
})

test('no page writes text in a -fg colour away from its fill', () => {
  expect(styles.length).toBeGreaterThan(0)
  expect(styles.flatMap(({ file, style }) => inkOffItsFill(style).map((ink) => `${file}: ${ink}`))).toEqual([])
})
