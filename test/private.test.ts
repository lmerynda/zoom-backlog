// Source only: no private details in any tracked file. Where this app runs (machine paths, the data folder, network
// addresses) and who runs it belong with the deployment, outside the repo.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')

/** What counts as private: an absolute machine path, a tailnet hostname, an email address. */
const PRIVATE: [string, RegExp][] = [
  ['a Windows path', /(?<![A-Za-z])[A-Za-z]:(?:\\|\/(?!\/))/],
  ['a home folder', /\/(?:home|Users)\/[A-Za-z]/],
  ['a tailnet hostname', /\.ts\.net\b/i],
  // Not who signs in to an address: https://user:pw@example.com.
  ['an email address', /(?<!:\/\/[^\s/@]*)[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i],
]

/** The private details in a text, as "line: what". */
export function privateDetails(text: string): string[] {
  return text.split('\n').flatMap((line, k) => PRIVATE.filter(([, re]) => re.test(line)).map(([what]) => `${k + 1}: ${what}`))
}

describe('private details', () => {
  it('are caught: paths, tailnet addresses, emails', () => {
    expect(privateDetails('data in `D:\\work\\data`')).toEqual(['1: a Windows path'])
    expect(privateDetails('x\nconst SHOTS = \'E:/work/shots\'')).toEqual(['2: a Windows path'])
    // As a string in source, its backslashes escaped.
    expect(privateDetails('const dataDir = env.DATA ?? \'D:\\\\work\\\\data\'')).toEqual(['1: a Windows path'])
    expect(privateDetails('open https://somepc.tail0000.ts.net:8450')).toEqual(['1: a tailnet hostname'])
    expect(privateDetails('cd /home/someone/app')).toEqual(['1: a home folder'])
    expect(privateDetails('ask someone@example.org')).toEqual(['1: an email address'])
  })

  it('are not seen in ordinary source: URLs, scoped packages, ports, times', () => {
    expect(privateDetails('https://example.org/a http://127.0.0.1:5190 @types/node 18:47 a:b ∞ Zürich')).toEqual([])
    expect(privateDetails('https://user:pw@example.com/a')).toEqual([])
    expect(privateDetails('')).toEqual([])
  })

  it('are in no tracked file', () => {
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(f => f && f !== 'package-lock.json' && f !== 'test/private.test.ts')
    expect(files.length).toBeGreaterThan(20)
    const found = files.flatMap(f => privateDetails(readFileSync(join(root, f), 'utf8')).map(d => `${f}:${d}`))
    expect(found).toEqual([])
  }, 30_000) // Reads every tracked file: under the full suite's parallel load that passes 5 s.
})
