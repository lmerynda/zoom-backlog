import { describe, expect, it } from 'vitest'
import { readCaptions, textToLines } from '../src/core/sources.ts'

const CUE = '00:00:01.000 --> 00:00:02.000'
const stored = (text: string) => textToLines(text, 'call.vtt')

describe('captions become lines', () => {
  // What carries no meaning goes: each text leaves nothing but what was said.
  it.each([
    ['plain WebVTT', `\uFEFFWEBVTT\nKind: captions\nLanguage: en-GB\n\n1\n${CUE} align:start position:0%\n<v Zoë>Żółw</v>\n\n2\n${CUE}\nBye.`, ['Zoë: Żółw', 'Bye.']],
    ['SubRip with Windows line ends', '1\r\n00:00:01,000 --> 00:00:02,000 X1:40 Y1:20\r\n<i>Hi</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n<font color="#fff">Bye</font>\r\n', ['Hi', 'Bye']],
    ['a style block', `WEBVTT\n\nSTYLE\n::cue(b) {\n  color: red;\n}\n\n${CUE}\nHi`, ['Hi']],
    ['a region block', `WEBVTT\n\nREGION\nid:fred\nwidth:40%\n\n${CUE} region:fred\nHi`, ['Hi']],
    ['a header right above the first time', `WEBVTT\n${CUE}\nHi`, ['Hi']],
    ['tags of every kind', `${CUE}\n<v.loud Alex Smith><c.yellow>Deploy</c> <00:00:01.500><b>Tuesday</b>.`, ['Alex Smith: Deploy Tuesday.']],
  ])('%s', (_, text, lines) => {
    expect(readCaptions(text)).toMatchObject({ lines, speech: lines, unspoken: [] })
    expect(stored(text)).toEqual(lines)
  })

  // Anything else stays, in its place: it may be a speaker or a decision.
  it.each([
    ['a speaker in the place of a cue name', `WEBVTT\n\nSpeaker2\n${CUE}\nI own the launch.`, ['Speaker2', 'I own the launch.'], ['Speaker2']],
    ['words that begin like a style block', `WEBVTT\n\nSTYLE guide pending approval\nSend to Alex\n\n${CUE}\n<v Alex Smith>Deploy Tuesday.`, ['STYLE guide pending approval', 'Send to Alex', 'Alex Smith: Deploy Tuesday.'], ['STYLE guide pending approval', 'Send to Alex']],
    ['words under STYLE and REGION alone on a line', `STYLE\nSend to Alex\n\nREGION\nEurope first\n\n${CUE}\nHi`, ['STYLE', 'Send to Alex', 'REGION', 'Europe first', 'Hi'], ['STYLE', 'Send to Alex', 'REGION', 'Europe first']],
    ['notes', `WEBVTT\n\nNOTE ask Zoë\nabout it\n\n${CUE}\nHi`, ['NOTE ask Zoë', 'about it', 'Hi'], ['NOTE ask Zoë', 'about it']],
    ['words on the first line, and under it', `WEBVTT launch notes\n\n${CUE}\nHi`, ['WEBVTT launch notes', 'Hi'], ['WEBVTT launch notes']],
    ['a decision under the header', `WEBVTT\nLanguage: Polish first, then German\n\n${CUE}\nHi`, ['Language: Polish first, then German', 'Hi'], ['Language: Polish first, then German']],
    ['a number that is no cue number', `Budget\n400\n${CUE}\nHi\n\n12\n\n${CUE}\n2027`, ['Budget', '400', 'Hi', '12', '2027'], ['Budget', '400', '12']],
    ['the long names Teams gives its cues', `8b2f1c9a-1111/12-0\n${CUE}\nHi`, ['8b2f1c9a-1111/12-0', 'Hi'], ['8b2f1c9a-1111/12-0']],
    ['words on the line of the times', `${CUE} Alex: ship it\nHi`, ['Alex: ship it', 'Hi'], []],
    ['angle brackets someone wrote', `${CUE}\nPut it in <the box>, if a <b and c> d`, ['Put it in <the box>, if a <b and c> d'], []],
    ['NOTE as speech', `${CUE}\nNOTE this is said`, ['NOTE this is said'], []],
  ])('%s', (_, text, lines, unspoken) => {
    expect(readCaptions(text)).toMatchObject({ lines, unspoken })
    expect(stored(text)).toEqual(lines)
  })

  it('counts the stretches of speech, none of them in an ordinary text', () => {
    expect(['', 'Zoë: 1\n2', 'WEBVTT', 'From 9:00 --> 10:00', `${CUE}\nA\n${CUE}\nB`].map((text) => readCaptions(text).cues)).toEqual([0, 0, 0, 0, 2])
  })

  it('leaves the lines of any other text as they are', () => {
    const text = `WEBVTT\n\n1\n${CUE}\n<v Zoë>Hi`
    expect(textToLines(text, 'notes.txt')).toEqual(text.split('\n'))
    expect(textToLines(text)).toEqual(text.split('\n'))
  })
})
