/**
 * The text that leaves this app for a chat, and every error it shows, has its secrets masked here, addresses in it too.
 * Rule for rule as backend/mask.py; both turn every case of tests/masked.json, the list all apps share, into its value.
 * What the backlog itself holds is shown as it is. Masking twice changes nothing.
 */

const HIDDEN = '•••'
// "Expected token: x" and "Unexpected token: x" are what a parser says, not secrets.
// A numbered one counts too: TOKEN_2, my_token_3.
const NAME = '[\\w.-]{0,40}(?:(?<!expected )token|secret|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credential)(?:[_-]?\\d{1,3})?'
// A value is quoted (with escaped quotes in it, or cut off before its end), or runs to the next space or the next key.
// In JSON inside JSON the quotes themselves are escaped: \"password\":\"...\".
const QUOTED = `"(?:[^"\\\\]|\\\\.)*(?:"|\\\\?$)|'(?:[^'\\\\]|\\\\.)*(?:'|\\\\?$)|\\\\+"[^"]*(?:"|$)`
const BARE = `(?:[^\\s"',;)}\\]]|[,;)}\\]](?![\\s,;)}\\]"']|$|[\\w.-]+["']?[=:]))+`
// That a secret is missing is no secret, and often the fault itself: "none" as the whole value, not the start of one.
// What is masked already stays as it is: in an address, the next parts are still to be read.
const NOTHING = `(?!${HIDDEN}|(?:null|undefined|none|true|false)(?:[\\s"']|$|[,;)}\\]](?:[\\s,;)}\\]"']|$|[\\w.-]+["']?[=:])))`
const RULES: [RegExp, string][] = [
  // A flag named key or ending in -key, with its value after "=" or a space: --key X, --ssh-key=X. Not --keyring, not -k.
  [new RegExp(`((?<!\\S)--(?:[\\w-]*-)?key(?:=|\\s+))(?!-)(?:${QUOTED}|\\S+)`, 'gi'), `$1${HIDDEN}`],
  // Authorization and cookie headers: everything after the name.
  [/\b((?:proxy-)?authorization|(?:set-)?cookie)(["']?\s*[:=]\s*).+/gi, `$1$2${HIDDEN}`],
  // "Basic" and "Bearer" are plain words too: only as a header's value, or before what can only be a key.
  [/([:=]\s*["']?(?:bearer|basic))\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`],
  [/\b(bearer|basic)\s+(?=\S*\d)(?=\S*[a-z])[\w.~+/=-]{16,}/gi, `$1 ${HIDDEN}`],
  // A server says "expected token: x" too, and then x is a key: long, with a digit in it.
  [/(expected token\s*[=:]\s*)(?=\S*\d)\S{12,}/gi, `$1${HIDDEN}`],
  // --password=value: an argument ends at a space.
  [new RegExp(`((?<!\\S)--?${NAME}=)(?:${QUOTED}|\\S+)`, 'gi'), `$1${HIDDEN}`],
  // NAME=value, NAME: value, "name": "value"
  [new RegExp(`(${NAME}\\\\*["']?\\s*[=:]\\s*)${NOTHING}(?:${QUOTED}|${BARE})`, 'gi'), `$1${HIDDEN}`],
  // --password value, also one that begins with a dash
  [new RegExp(`(--${NAME}\\s+)(?:${QUOTED}|\\S+)`, 'gi'), `$1${HIDDEN}`],
  // Well-known key shapes, whatever stands before them.
  [/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[a-z]-[\w-]{10,}|A[KS]IA[A-Z0-9]{16}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*)/g, HIDDEN],
]

// A whole address, or the query that ends one without a scheme ("GET /callback?code=...").
const ADDRESS = /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s"'<>\\`]+|\?(?=[^\s"'<>\\`]{0,200}=)[^\s"'<>\\`]+/gi
// Up to the "@"; with a password, up to the last one, for it may have "@" and "/" in it. A ":" before a port is no password.
const USER = /^(\w[\w+.-]*:\/\/)(?:[^/?#:]*:(?!\d{1,5}(?:[/?#]|$))[^]*@|[^/?#]*@)/
// What ends the sentence around an address rather than the address.
const AFTER = '.,;:)]}'

/** Nobody but whoever is asked knows which part of an address is a key: no value of its query is shown, and nobody's name or password. */
function maskAddress(found: string): string {
  let length = found.length
  while (AFTER.includes(found[length - 1])) length--
  const [address, end] = [found.slice(0, length), found.slice(length)]
  const [, where, , query, , rest] = /^([^?#]*)(\?([^#]*))?(#([^]*))?$/.exec(address.replace(USER, `$1${HIDDEN}@`)) as RegExpExecArray
  const pairs = (query as string | undefined)?.split('&').map((pair) => (pair.includes('=') ? `${pair.split('=')[0]}=${HIDDEN}` : HIDDEN)).join('&')
  return where + (query === undefined ? '' : `?${pairs}`) + (rest === undefined ? '' : `#${HIDDEN}`) + end
}

export const mask = (text: string): string => RULES.reduce((line, [pattern, to]) => line.replace(pattern, to), text.replace(ADDRESS, maskAddress))

/** Control characters, line breaks and what turns the direction of a text. */
const UNSEEN = /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu
/** A text of somebody else's, such as an item's title, fit to stand in one line: of a request, of a notice. */
export const clean = (text: string): string => mask(text.replace(UNSEEN, ' '))
