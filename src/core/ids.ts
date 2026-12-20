import { randomBytes } from 'node:crypto'

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

export function newId(prefix: 'it' | 'src'): string {
  const bytes = randomBytes(6)
  let tail = ''
  for (const b of bytes) tail += ALPHABET[b % 36]
  return `${prefix}-${tail}`
}

// "Zażółć gęślą" -> "zazolc-gesla"; ł and ø do not decompose, so they are mapped by hand.
export function slug(name: string): string {
  const base = name.toLowerCase().replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/đ/g, 'd')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return base || 'product'
}

/** Whether two names are the same to a reader: case, spaces and punctuation aside. Letters of every script count. */
export const sameName = (a: string, b: string): boolean => plain(a) === plain(b)
const plain = (name: string) => name.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu)?.join(' ') ?? name.trim()
