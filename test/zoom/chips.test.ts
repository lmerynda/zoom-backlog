// A link's chip at the map's edge keeps out from under the map buttons, the minimap, open item faces and other chips.
import { describe, expect, it } from 'vitest'
import { CHIP_NAME_LEAST, chipLabel, chipSpot, clearOfRects, DOCK_GAP, dockSpot, leaderPath, pathCrosses, stubLabel, trimToChip, TICK_INSET, wholeWords } from '../../src/zoom/edges.ts'

type R = [number, number, number, number]
const overlaps = (x: number, y: number, w: number, h: number, [rx, ry, rw, rh]: R) => x < rx + rw && rx < x + w && y < ry + rh && ry < y + h

describe('chipSpot', () => {
  const W = 720, H = 450, fit: R = [370, 328, 38, 34]
  it('keeps a chip where it was placed when nothing is in the way', () => {
    expect(chipSpot(300, 100, 120, 22, W, H, [[fit]])).toEqual([300, 100])
  })
  it('slides a chip on the bottom edge across, out from under the Fit button', () => {
    const at = chipSpot(330, H - 6 - 22, 160, 22, W, H, [[fit]])!
    expect(at[1]).toBe(H - 28)
    expect(overlaps(at[0], at[1], 160, 22, fit)).toBe(false)
  })
  it('slides a chip on a side up or down, off an open item face, to the nearest clear spot', () => {
    const face: R = [12, 90, 700, 180]
    const at = chipSpot(W - 6 - 180, 150, 180, 22, W, H, [[face]])!
    expect(at[0]).toBe(W - 186)
    expect(overlaps(at[0], at[1], 180, 22, face)).toBe(false)
    // The nearest clear spot above the face: 4 px off it.
    expect(at[1]).toBe(62)
  })
  it('never slides a chip further than its reach from its line: it gives up instead', () => {
    const face: R = [12, 90, 700, 180]
    expect(chipSpot(W - 6 - 180, 150, 180, 22, W, H, [[face]], 80)).toBeNull()
    expect(chipSpot(W - 6 - 180, 150, 180, 22, W, H, [[face]], 88)).toEqual([W - 186, 62])
  })
  it('keeps a chip on the top edge off a card name below it by sliding across, within reach', () => {
    const name: R = [280, 4, 90, 20]
    const at = chipSpot(300, 6, 100, 22, W, H, [[name]], 120)!
    expect(at[1]).toBe(6)
    expect(overlaps(at[0], at[1], 100, 22, name)).toBe(false)
    expect(Math.abs(at[0] - 300)).toBeLessThanOrEqual(120)
  })
  it('stacks chips that would sit on one another', () => {
    const first: R = [600, 200, 114, 22]
    const at = chipSpot(600, 200, 114, 22, W, H, [[first]])!
    expect(overlaps(at[0], at[1], 114, 22, first)).toBe(false)
  })
  it('keeps off the later layers only when the first cannot be cleared, and gives up when none can', () => {
    const wall: R = [0, 0, W, H]
    expect(chipSpot(300, 6, 100, 22, W, H, [[wall], [fit]])).toEqual([300, 6])
    expect(chipSpot(300, 6, 100, 22, W, H, [[wall]])).toBeNull()
  })
  it('handles an empty or zero-sized map without placing a chip', () => {
    expect(chipSpot(6, 6, 100, 22, 0, 0, [[]])).toBeNull()
  })
})

// Round five C13: a grouped chip keeps its count; only the card's name is shortened.
describe('chipLabel', () => {
  const measure = (s: string) => s.length * 6
  it('says the whole name and its count where they fit', () => {
    expect(chipLabel('blocks: ', 'Retry sends', 2, 200, measure)).toBe('blocks: Retry sends +2')
  })
  it('shortens the name, never the count of further cards', () => {
    const label = chipLabel('blocks: ', 'Cap the image cache on older tablets', 1, 180, measure)!
    expect(label.endsWith('… +1')).toBe(true)
    expect(label.startsWith('blocks: Cap the')).toBe(true)
    expect(measure(label)).toBeLessThanOrEqual(180)
  })
  it('keeps a two-digit count and a non-ASCII name whole or cut cleanly', () => {
    const label = chipLabel('waits on: ', 'Équipe à Zürich – synchroniser les données', 12, 200, measure)!
    expect(label.startsWith('waits on: Équipe à Zürich')).toBe(true)
    expect(label.endsWith('… +12')).toBe(true)
    expect(measure(label)).toBeLessThanOrEqual(200)
  })
  // Round ten L1: a chip cut to its verb and a few letters ("Automate r…", "Retry sen…") says nothing: there is none.
  // Round eighteen FACES: a chip's name is cut after a whole word ("blocks: Merge edits…"), never inside one.
  it('names a lone card without a count, and gives no label rather than keep under 10 letters of whole words', () => {
    expect(chipLabel('blocks: ', 'Retry', 0, 200, measure)).toBe('blocks: Retry')
    expect(chipLabel('blocks: ', 'Retry sends', 3, 0, measure)).toBeNull()
    expect(chipLabel('blocks: ', 'Retry sends', 0, 65, measure)).toBeNull()
    // "Automate refunds…" is 17 characters; "Automate…" keeps under 10.
    expect(chipLabel('', 'Automate refunds for lost parcels', 0, 17 * 6, measure)).toBe('Automate refunds…')
    expect(chipLabel('', 'Automate refunds for lost parcels', 0, 17 * 6 - 1, measure)).toBeNull()
    expect(chipLabel('blocks: ', 'Retry sends with backoff', 0, 23 * 6, measure)).toBe('blocks: Retry sends…')
    expect(chipLabel('', 'Retry sends with backoff', 0, 16 * 6, measure)).toBe('Retry sends…')
    expect(chipLabel('', 'Retry sends with backoff', 0, 17 * 6, measure)).toBe('Retry sends with…')
    expect(chipLabel('', 'Fourteen chars', 0, 13 * 6, measure)).toBeNull()
    expect(chipLabel('', '', 0, 0, measure)).toBe('')
  })
  it('cuts on a word, never inside one, and drops a dash or comma left before the ellipsis', () => {
    expect(chipLabel('blocks: ', 'Merge edits from two devices', 0, 21 * 6, measure)).toBe('blocks: Merge edits…')
    expect(chipLabel('', 'Équipe à Zürich – synchroniser les données', 0, 18 * 6, measure)).toBe('Équipe à Zürich…')
    expect(chipLabel('', 'Exports, imports and sharing', 0, 17 * 6, measure)).toBe('Exports, imports…')
    expect(chipLabel('', 'Exports, imports and sharing', 0, 16 * 6, measure)).toBeNull()
    // One word longer than the room: no label, never "Internationaliz…".
    expect(chipLabel('', 'Internationalization pipeline', 0, 16 * 6, measure)).toBeNull()
    const title = 'Cap the image cache on older tablets', said = []
    for (let room = 60; room < 240; room += 6) said.push(chipLabel('waits on: ', title, 2, room, measure))
    const cut = said.filter((l): l is string => l != null && l !== `waits on: ${title} +2`)
    expect(cut.length).toBeGreaterThan(3)
    for (const l of cut) expect(wholeWords(title, [l.slice('waits on: '.length, -' +2'.length)], CHIP_NAME_LEAST)).toBe(true)
  })
  it('wholeWords: whole words from the start, a hyphen break joining with no space', () => {
    expect(wholeWords('Cap the image cache on older tablets', ['Cap the', 'image…'])).toBe(true)
    expect(wholeWords('Cap the image cache on older tablets', ['Cap the im…'])).toBe(false)
    expect(wholeWords('Search that finds things', ['Sea…'])).toBe(false)
    expect(wholeWords('Search that finds things', ['Search that', 'finds things'])).toBe(true)
    expect(wholeWords('Internationalization-and-localization pipeline', ['Internationalization-', 'and-…'])).toBe(true)
    expect(wholeWords('Cap the image', ['Cap…', 'image'])).toBe(false)
    expect(wholeWords('Café à Zürich', ['Café à…'], 3)).toBe(true)
    expect(wholeWords('A ledger', ['A…'], 3)).toBe(false)
    expect(wholeWords('', [])).toBe(false)
  })
  it('says how many links a stub stands for', () => {
    expect([1, 2, 12].map(stubLabel)).toEqual(['+1 link', '+2 links', '+12 links'])
  })
})

// Round six C6: a tight map gets a closer fit before a stub; a line ends at its chip, never running on past it.
describe('chipSpot on a tight map', () => {
  it('fits a chip 2 px from the edge and 1 px off a name where 6 and 4 leave no room', () => {
    // A 320 px map's top: a chip 22 px tall over a card name at y 25.
    const name: R = [0, 25, 320, 20]
    expect(chipSpot(100, 6, 200, 22, 320, 568, [[name]], 96)).toBeNull()
    expect(chipSpot(100, 2, 200, 22, 320, 568, [[name]], 96, 2, 1)).toEqual([100, 2])
  })
})

describe('trimToChip', () => {
  // A line down the map's right side to the bottom edge, as at 1920 on the epic: x 1517 from y 495 to 972, then out at x 1530.
  const line = [1200, 495, 1517, 495, 1517, 972, 1530, 972]
  it('ends a line that runs through its chip where it first touches the chip', () => {
    const t = trimToChip(line, false, [1311, 857, 213, 22], 24)!
    expect(t.pts.slice(-2)).toEqual([1517, 857])
    expect(t.pts.slice(0, 4)).toEqual([1200, 495, 1517, 495])
    expect(t.to).toEqual([1517, 857])
  })
  it('ends a line that passes beside its chip at the point nearest it, with a joint to the chip', () => {
    const t = trimToChip(line, false, [1300, 700, 200, 22], 24)!
    expect(t.pts.slice(-2)).toEqual([1517, 700])
    expect(t.to).toEqual([1500, 700])
  })
  it('keeps the inside end when the line enters the map at its start', () => {
    const t = trimToChip([1530, 972, 1517, 972, 1517, 495, 1200, 495], true, [1311, 857, 213, 22], 24)!
    expect(t.pts.slice(-4)).toEqual([1517, 495, 1200, 495])
    expect(t.pts.slice(0, 2)).toEqual([1517, 857])
  })
  it('leaves a line whole when its chip is further than its reach: an edge leader joins them', () => {
    expect(trimToChip(line, false, [100, 1000, 200, 22], 24)).toBeNull()
  })
  it('handles an empty line and a one-point line', () => {
    expect(trimToChip([], false, [0, 0, 10, 10], 24)).toBeNull()
    expect(trimToChip([5, 5], false, [0, 0, 10, 10], 24)).toEqual({ pts: [5, 5, 5, 5], to: [5, 5] })
  })
})

// Round nine C6: a leader is never run round Fit's corner (200%: down Fit's right and under it).
describe('pathCrosses', () => {
  const W = 464, H = 374, fit: R = [414, 330, 37, 32]
  const grown = (r: R, m: number): R => [r[0] - m, r[1] - m, r[2] + 2 * m, r[3] + 2 * m]
  it('finds a leader turned round the bottom right corner past Fit, within 12 px of it', () => {
    const path = leaderPath([W, 150], [215, 346, 187, 22], W, H, true)
    expect(pathCrosses(path, [grown(fit, 12)])).toBe(true)
    // Only 2 px clear of Fit's 8 px margin: the old test let it by.
    expect(pathCrosses(path, [grown(fit, 8)])).toBe(false)
  })
  it('lets a leader by that runs nowhere near what floats over the map', () => {
    expect(pathCrosses(leaderPath([W, 150], [246, 25, 212, 22], W, H, false), [grown(fit, 12)])).toBe(false)
  })
  it('finds slanted and zero-length segments in a rect, and none in an empty path or none of rects', () => {
    expect(pathCrosses([0, 0, 100, 100], [[45, 45, 10, 10]])).toBe(true)
    expect(pathCrosses([0, 0, 100, 0], [[45, 1, 10, 10]])).toBe(false)
    expect(pathCrosses([50, 50, 50, 50], [[45, 45, 10, 10]])).toBe(true)
    expect(pathCrosses([], [[0, 0, 10, 10]])).toBe(false)
    expect(pathCrosses([0, 0, 100, 100], [])).toBe(false)
  })
})

describe('dockSpot', () => {
  // A 390 x 700 phone map; an item landed 44 px down, 12 px in, selected (its ring kept 8 px clear).
  const W = 390, H = 700, card: R = [12, 44, 366, 600]
  const grown = (r: R, by: number): R => [r[0] - by, r[1] - by, r[2] + 2 * by, r[3] + 2 * by]
  const gap = ([x, y, w, h]: R, [cx, cy, cw, ch]: R) => Math.hypot(Math.max(0, cx - (x + w), x - (cx + cw)), Math.max(0, cy - (y + h), y - (cy + ch)))
  it('docks a chip right above its card where its line leaves the top, 8 px off the ring and 12 px inside the map, with a tick to the card', () => {
    const d = dockSpot(card, [200, 44], 212, 22, W, H, [grown(card, 8)], 12, [0, 0], DOCK_GAP)!
    expect(d.at[1]).toBe(44 - 8 - 22)
    expect(d.at[1]).toBeGreaterThanOrEqual(12)
    expect(d.at[0] <= 200 && d.at[0] + 212 >= 200).toBe(true)
    expect(d.tick).toEqual([200, 44, 200, 36])
  })
  it('goes to the side nearest where the line leaves: the foot for a line leaving the foot', () => {
    const d = dockSpot(card, [300, 644], 187, 22, W, H, [grown(card, 8)], 12, [0, 0], DOCK_GAP)!
    expect(d.at[1]).toBe(644 + 8)
    expect(d.tick[1]).toBe(644)
  })
  it('never docks inside a face, its own or another, nor on a word or a chip: it takes the next free spot near the card', () => {
    const other: R = [12, 0, 366, 30]
    const d = dockSpot(card, [200, 44], 212, 22, W, H, [grown(card, 4), grown(other, 4)], 12, [0, 0], DOCK_GAP)!
    for (const r of [card, other]) expect(gap([d.at[0], d.at[1], 212, 22], r)).toBeGreaterThanOrEqual(4)
    expect(gap([d.at[0], d.at[1], 212, 22], card)).toBeLessThanOrEqual(DOCK_GAP)
  })
  it('gives up, for a "+1 link" in the card, where no spot within DOCK_GAP px of the card is free (a 12 px gutter, cards above and below)', () => {
    const above: R = [12, 0, 366, 40], below: R = [12, 648, 366, 52]
    expect(dockSpot(card, [12, 300], 212, 22, W, H, [grown(card, 4), grown(above, 4), grown(below, 4)], 12, [0, 0], DOCK_GAP)).toBeNull()
  })
  it('keeps the chip whole inside the map: none beside a card that fills the map', () => {
    expect(dockSpot([0, 0, W, H], [195, 0], 120, 22, W, H, [], 12, [0, 0], DOCK_GAP)).toBeNull()
  })
  it('docks a chip wider than its card across it, sharing all of the card\'s width', () => {
    const narrow: R = [150, 300, 90, 80]
    const d = dockSpot(narrow, [195, 300], 212, 22, W, H, [grown(narrow, 4)], 12, [0, 0], DOCK_GAP)!
    expect(d.at[1]).toBe(300 - 4 - 22)
    expect(d.tick[0] >= 150 && d.tick[0] <= 240).toBe(true)
  })
  it('meets the card and the pill on their flat edges: past a 22 px card corner and an 11 px pill cap, a line leaving at the corner', () => {
    const d = dockSpot(card, [378, 44], 212, 22, W, H, [grown(card, 8)], 12, [22, 11], DOCK_GAP)!
    // Without the radii the tick sat 6 px in from the shared edge, on the card's rounded corner and the pill's cap; it now
    // goes TICK_INSET further in where the flat edge has room (round fourteen: it sat on the corner's tangent).
    expect(dockSpot(card, [378, 44], 212, 22, W, H, [grown(card, 8)], 12, [0, 0], DOCK_GAP)!.tick[0]).toBe(372 - TICK_INSET)
    expect(d.tick[0]).toBeLessThanOrEqual(12 + 366 - 22 - TICK_INSET)
    expect(d.tick[0]).toBeLessThanOrEqual(d.at[0] + 212 - 11)
    expect(d.tick[0]).toBeGreaterThanOrEqual(d.at[0] + 11)
    expect(d.tick[1]).toBe(44)
  })
  it('meets a pill docked beside a card at its cap\'s middle, inside the card\'s flat side', () => {
    const left: R = [200, 300, 178, 60], others: R[] = [[0, 0, W, 280], [0, 380, W, 320], grown(left, 4)]
    const d = dockSpot(left, [200, 310], 120, 22, W, H, others, 12, [14, 11], DOCK_GAP)!
    expect(d.tick[0]).toBe(200)
    expect(d.tick[1]).toBe(d.at[1] + 11)
    expect(d.tick[1] >= 300 + 14 && d.tick[1] <= 360 - 14).toBe(true)
  })
  it('takes no spot where the card\'s and the pill\'s flat edges do not face each other', () => {
    // A card 30 px wide: only its top is free (its sides and foot are taken). With 14 px corners it has 2 px of flat top,
    // where the tick goes; with 16 px corners none, so no chip docks there.
    const tiny: R = [100, 300, 30, 40], taken: R[] = [grown(tiny, 4), [0, 296, 96, 100], [134, 296, W, 100], [0, 340, W, 360]]
    expect(dockSpot(tiny, [115, 300], 40, 22, W, H, taken, 12, [0, 0], DOCK_GAP)).not.toBeNull()
    const d = dockSpot(tiny, [115, 300], 40, 22, W, H, taken, 12, [14, 11], DOCK_GAP)!
    expect(d.tick[0] >= 114 && d.tick[0] <= 116 && d.tick[0] >= d.at[0] + 11 && d.tick[0] <= d.at[0] + 29).toBe(true)
    expect(dockSpot(tiny, [115, 300], 40, 22, W, H, taken, 12, [16, 11], DOCK_GAP)).toBeNull()
  })
})

describe('dockSpot lines a chip up with its card (round fourteen L2)', () => {
  const grown = (r: R, by: number): R => [r[0] - by, r[1] - by, r[2] + 2 * by, r[3] + 2 * by]
  it('puts a chip narrower than its card on the card\'s left edge, not hanging toward the container (1440 Sync epic: x 62 under a card at 124)', () => {
    const card: R = [124, 248, 359, 216]
    const d = dockSpot(card, [304, 464], 282, 29, 1050, 848, [grown(card, 4), grown(card, 17)], 12, [22, 14.5], 40)!
    expect(d.at[0]).toBe(124)
    expect(d.at[1]).toBeGreaterThanOrEqual(464 + 17)
    expect(d.tick[0]).toBe(304)
  })
  it('puts it on the card\'s right edge where the left is taken, and hangs it past the card only where neither is free', () => {
    const card: R = [124, 248, 359, 216]
    const right = dockSpot(card, [304, 464], 282, 29, 1050, 848, [grown(card, 17), [100, 470, 30, 40]], 12, [22, 14.5], 40)!
    expect(right.at[0]).toBe(124 + 359 - 282)
    // A word under the card's middle takes every spot in line with it; above and beside are taken: the chip hangs right.
    const hung = dockSpot(card, [304, 464], 282, 29, 1050, 848, [grown(card, 17), [250, 470, 50, 40], [0, 0, 1050, 230], [500, 0, 550, 470]], 12, [22, 14.5], 40)!
    expect(hung.at[0]).toBeGreaterThanOrEqual(300)
    expect(hung.at[0]).toBeLessThanOrEqual(483 - 24)
  })
  it('centres a chip wider than its card on it (200% Sync epic: "blocks: Merge edits…" 212 px under a 174 px queue)', () => {
    const card: R = [50, 164, 174, 109]
    const d = dockSpot(card, [137, 273], 212, 22, 464, 374, [grown(card, 4)], 12, [18, 11], DOCK_GAP)!
    expect(d.at[0]).toBe(50 + 87 - 106)
    expect(d.at[1]).toBe(273 + 4)
  })
  it('docks just clear of the ring where the next 4 px step would leave the map: 200% queue landing, 8 px off the painted ring', () => {
    const card: R = [12, 49, 440, 275], ring = grown(card, 9 + 8)
    const top = dockSpot(card, [223, 49], 212, 22, 464, 374, [ring], 8, [18, 11], DOCK_GAP)!
    expect(top.at[1] + 22).toBe(49 - 17)
    expect(top.at[1]).toBeGreaterThanOrEqual(8)
    const foot = dockSpot(card, [433, 324], 187, 22, 464, 374, [ring], 8, [18, 11], DOCK_GAP)!
    expect(foot.at[1]).toBe(324 + 17)
    expect(foot.at[1] + 22).toBeLessThanOrEqual(374 - 8)
    // At 12 px from the map's edge there is no such room, at any step.
    expect(dockSpot(card, [223, 49], 212, 22, 464, 374, [ring, [0, 330, 464, 44]], 12, [18, 11], DOCK_GAP)).toBeNull()
  })
  it('meets the card TICK_INSET px into its flat edge where it has room, and just past the corner where it has not', () => {
    const card: R = [100, 300, 300, 100]
    const d = dockSpot(card, [100, 300], 120, 22, 600, 600, [grown(card, 4)], 12, [22, 11], DOCK_GAP)!
    expect(d.tick[0]).toBe(100 + 22 + TICK_INSET)
    const slim: R = [100, 300, 48, 100]
    const s = dockSpot(slim, [100, 300], 40, 22, 600, 600, [grown(slim, 4)], 12, [22, 0], DOCK_GAP)!
    expect(s.tick[0]).toBe(122)
  })
})

describe('clearOfRects', () => {
  // 1920 Sync epic dragged down 340 px: the queue's link leaves the map down its right gutter past + − Fit.
  const fit: R = [1480, 906, 38, 110]
  const path = [443, 666, 443, 629, 1401, 629, 1401, 770, 1506, 770, 1506, 1027]
  it('stops the run that leaves the map 24 px short of what lies over it', () => {
    const cut = clearOfRects(path, false, [fit], 24)
    expect(cut.slice(0, -2)).toEqual(path.slice(0, -2))
    expect(cut.at(-2)).toBe(1506)
    expect(906 - 24 - cut.at(-1)!).toBeGreaterThanOrEqual(0)
    expect(906 - 24 - cut.at(-1)!).toBeLessThanOrEqual(1)
  })
  it('cuts a link that enters the map at its start the same way, keeping its inside end', () => {
    const rev: number[] = []
    for (let k = path.length - 2; k >= 0; k -= 2) rev.push(path[k], path[k + 1])
    const cut = clearOfRects(rev, true, [fit], 24)
    expect(cut.slice(2)).toEqual(rev.slice(2))
    expect(cut[0]).toBe(1506)
    expect(cut[1]).toBeGreaterThanOrEqual(881)
    expect(cut[1]).toBeLessThanOrEqual(882)
  })
  it('leaves a run that keeps clear, a part with no rects, and one whose inside end is already that near', () => {
    expect(clearOfRects(path, false, [[0, 900, 200, 180]], 24)).toBe(path)
    expect(clearOfRects(path, false, [], 24)).toBe(path)
    expect(clearOfRects([1506, 890, 1506, 1027], false, [fit], 24)).toEqual([1506, 890, 1506, 1027])
    expect(clearOfRects([1506, 1027], false, [fit], 24)).toEqual([1506, 1027])
  })
  it('with no gap stops just outside the rect itself', () => {
    const cut = clearOfRects([1499, 0, 1499, 1027], false, [fit], 0)
    expect(cut[3]).toBeLessThanOrEqual(906)
    expect(cut[3]).toBeGreaterThanOrEqual(905)
  })
})
