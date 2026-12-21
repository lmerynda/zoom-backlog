// The canvas: a lean PixiJS renderer for the backlog tree, drawn as zoom-in-architecture's spike draws its map
// (render.ts there), restyled as precision cartography (palette.ts): a midnight ground with faint coordinate lines,
// blue-black cards told apart by depth with a fine edge in their kind's colour, a header band on an open container, and
// routed arrows that light up for the selection. A container opens as its child cards grow legible (a smooth step between two on-screen sizes),
// its children arriving as a wave outward from where the zoom is aimed; recursion goes only into open
// containers, cards under a few pixels are dots, and an edge ends at the deepest ancestor that is drawn.
// The backlog's own moments: a card a change touched lights its edge, then keeps a small marker till you look at it; products and
// epics carry a progress bar of their finished work. Pooled sprites, lenses and trace marks are not carried over.
import { BitmapFont, BitmapText, Cache, Container, Graphics, Rectangle, Sprite, Texture, type AbstractBitmapFont, type Application } from 'pixi.js'
import type { Camera } from './zoom/camera.ts'
import { chipLabel, chipSpot, clearOfRects, DOCK_GAP, dockSpot, clipPolyline, dashSegments, EdgeRouter, leaderPath, offSides, onSide, pathCrosses, strayLink, stubLabel, trimToChip, untilRect, wholeWords } from './zoom/edges.ts'
import { AXIS_STRIP, CARD_H, CARD_W, cardSize, COLUMN_GAP, ELSEWHERE, elsewhereCols, GUTTER, headerShare, hyphenParts, laned, PLACE, openScale, PLACE_NAME_PX, READ_FOOT_PX, type World, WIDE_MAP_PX } from './zoom/layout.ts'
import { aggregateEdges, type Tree } from './zoom/tree.ts'
import { BAND_SHOWN_PX, CHIP_ROOM, clearAreas, type ClosedName, COLUMN_FILLS, findPlace, narrowLinks, pannedPlace, type PannedKinds, type Rect, sharedName } from './zoom/logic.ts'
import { kernings } from './kerning.ts'
import { drawGlyph, GLYPHS, isSymbol, type Glyph } from './glyphs.ts'
import type { Evidence, Horizon, ProductId, Quarter } from './core/types.ts'
import { horizonName, isQuarter } from './core/horizon.ts'
import { axisMarks, DESK_WIDE_W } from './zoom/timeline.ts'
import { NO_ATLAS, sharedPrefix, shortTitle, type Atlas } from './zoom/atlas.ts'
import { isSample } from './sample.ts'

/** A blocked card's words: an item "blocked by 2" (what it waits on); a product "2 blocked" (its This week items waiting). */
/** Which of a blocked count and new material stay on a foot line beside its tally (render foot). */
type FootOn = { blocked: boolean; alert: boolean }
const blockText = (d: NodeData) => (d.kind === 'product' ? `${d.blockers} blocked` : `blocked by ${d.blockers}`)
import { citeText, footNotes, horizonTone, isEndedAlert, itemCard, tallyText, type NodeData } from './model.ts'
import { GOAL_TWO_Y, goalUnder, NAME_OVER, productBand, twoLineGoal } from './bands.ts'
import { Polyline } from './zoom/beads.ts'
import { bandFill, cardFill, COLORS, edgeColor, iconColor, metaColor, mix, quoteEdge, quoteFill, quoteHotFill, staleColor, trackEdge } from './palette.ts'
import { FACES, faceFont, TYPE, type FaceName } from './fonts.ts'

export { COLORS, mix } from './palette.ts'

/**
 * A voice for the map's words: false the regular sans, true its semibold for names, 'serif' a person's words (a quote),
 * 'mono' a date. Each is a bitmap font baked from its face (fonts.ts FACES).
 */
type Face = boolean | 'serif' | 'mono'
const faceOf = (f: Face): FaceName => (f === true ? 'bold' : f === false ? 'regular' : f)
const BITMAP: Record<FaceName, string> = { regular: 'BL-Regular', bold: 'BL-Bold', serif: 'BL-Serif', mono: 'BL-Mono' }

const OPEN_A = 105, OPEN_B = 165
/** A neighbour product with less than this share of its width, and fewer CSS px, on the map is a sliver (sliver). */
const SLIVER_SHARE = 0.35, SLIVER_PX = 280
/**
 * A desktop product's open band (leadBand), in its timeline's units: its padding, name, tally, the gap under a line, its
 * vision, the air before its plans, a plan's label and its goal. model.ts DESK_BAND_UNITS is the height they need.
 */
/** The least a desktop product band's words (leadBand) are drawn at, CSS px. */
const LEAD_FLOOR_PX = 12
/** The least a folded Done's list of what was finished (drawTimeline) is drawn at, CSS px. */
const DONE_NOTE_PX = 12
/** The thickest a band's progress rule is drawn, in CSS px, at any zoom (progress). */
const BAND_RULE_PX = 4
const LEAD = { pad: 16, name: 44, tally: 24, gap: 5, vision: 25, air: 14, label: 24, goal: 31 }
/** A lead band folded to its compact lines (compactLead), in screen px: its name, tally and plans, and the band left unpainted under them. */
const COMPACT = { pad: 10, name: 18, meta: 14, goal: 15, gap: 6, slack: 28 }
/** A closed face's name in its card's units, by kind (face): the size the name caps (nameCap) scale the face by. */
const NAME_UNITS: Record<string, number> = { root: 30, product: 30, horizon: 26, done: 26, epic: 23, item: 23 }
/**
 * A product's horizon columns (a card with a size of its own) open by the width on screen of the row cards they stack
 * (240 of their units: every column of a product draws them at one size), so all of a product's columns (Done
 * included) open together, whatever each holds; a product in view opens at the same widths (productOpen). They open
 * at a smaller card than other containers: a roadmap is read by its columns' bands and its cards' names, and a row
 * card's name (23 units) clears its 9 px floor by the time the inside is drawn whole (about 94 px): a twelve-team
 * program's product of eleven columns opens whole at 1440 x 900 with the dock, Harbor at 1440 and both at 1920.
 */
const COLUMN_OPEN_A = 80, COLUMN_OPEN_B = 105
/**
 * A column's band: its name and, in a smaller size, its dates and goal, in its own units (model.ts COLUMN_BAND is 80):
 * large against its cards, so a program's column names read near 12 px and its goals at their floor at its whole fit.
 */
const COLUMN_TITLE = 26, COLUMN_SUB = 22
/** A column band's window ("30 Nov–6 Dec") is at most this share of its name's size, this many CSS px in from the band's right edge. */
const SUB_K = 0.6, SUB_PAD_PX = 16
/** A window under a small name may take its floor (11 px) up to this share of the name's size, rather than be left out. */
const SUB_K_FLOOR = 0.7
/** On a narrow map's product landing, where a window's floor is READ_FLOOR_PX (goalFloor), it may take up to this share: 390's quarters keep "Apr to Jun" at 12 px under 15.8. */
const SUB_K_READ = 0.78
/** An open product's name is at most this many times its columns' names. */
const COLUMN_TITLE_K = 2.2
/** A band's name is never drawn taller than this many CSS px. */
const BAND_TITLE_PX = TYPE.band
/** A card narrower than this on screen is a dot. */
const DOT = 30
const FONT_PX = 40
/** How long a changed card's edge highlight lasts, in ms; a change you have not looked at leaves a marker after it (unseen). */
const FLASH_MS = 3200
/** A card's corner radius: drawn, not moulded; this many CSS px per card unit, never over CORNER_MAX. */
const CORNER = 0.7, CORNER_MAX = 14
/** The least CSS px a closed product's name is shrunk to so its two lines stay whole (a 200% portfolio names every product at 12 px or more). */
const NAME_MIN_PX = 12
/** A closed product's status (productStatus): at most this many lines, its phrases this many of their size apart, a release's ring this wide, and this much air over them. */
const STATUS_LINES = 2, STATUS_GAP = 0.9, STATUS_RING = 0.85, STATUS_AIR = 4
const corner = (k: number) => Math.min(10 * CORNER * k, CORNER_MAX)
/** A change marker's radius on screen (CSS px): a small bright dot on the card's corner. */
const MARK_PX = 3.5
/** A resting frame that took this many ms or more to reach the screen marks a slow renderer: its glow is spaced out (glowDue). */
const SLOW_FRAME_MS = 40
/** On a slow renderer, a glow's next frame waits this many times what the last frame took: the page is free three quarters of the time. */
const GLOW_SPACING = 3
/** The least share of the stage a place covers that a drag keeps it the place (findHere). */
const PLACE_KEPT = 0.15
/** An unrelated card's surface, edge and arrows while something is selected; its text stays at full strength. */
const DIM = 0.35
/** The strength of the columns beside a column that is the place, or the cards beside an epic that is, and of their cards (asideColumn): 70-75% (council R23 F5). */
const ASIDE = 0.72
/** The strength of such a column the map's side cuts, and of its cards: a neighbour past the edge (council R22 Y3). */
const ASIDE_CUT = 0.55
/**
 * A container opens in phases: below INNER_FROM it is a closed card (a whole face, nothing inside); from there its
 * band and children come in, whole by INNER_FULL. Its name hands over from the face to the header between HAND_A and
 * HAND_B, the one's words fading as the other's arrive; at rest the handoff snaps to one side, so a container
 * always shows exactly one name at full strength.
 */
const INNER_FROM = 0.3, INNER_FULL = 0.6, HAND_A = 0.38, HAND_B = 0.46
/**
 * Where an item opens into its summary and quotes, by its width on screen (CSS px) in a stage this wide: from
 * 400 px, or 0.7 of a narrower stage, fully open at 500 px or 0.8 of the stage. A phone or a 200% window reaches
 * the open face below the zoom ceiling (0.95 of the stage). A leaf fitted to at least the second value (0.8 of a
 * narrow stage) lands open.
 */
export const itemOpenAt = (stageW: number): [number, number] => [Math.min(400, 0.7 * stageW), Math.min(500, 0.8 * stageW)]
/**
 * An open item's text grows into its face up to this scale of the base card's units (quotes near 21 px, its name 36):
 * zooming further adds room, not bigger type.
 */
const ITEM_TEXT_MAX = 1.45
/**
 * A face whose every word fits grows on to this scale (quotes near 26 px, its name 43), and a phone's to WHOLE_NARROW
 * of its width: the face uses its room rather than leave most of it empty.
 */
const WHOLE_TEXT_MAX = 1.8, WHOLE_NARROW = 275
/** An open item's text is never larger than leaves a face this many units wide: room for a quote. */
const OPEN_FACE_W = 460
/** The cue on a quote card's citation line that a click or tap opens the source there. */
const READ_CUE = 'Read ›'
/** An open face's name takes up to this many lines before it is cut: a phone's face with room never cuts its name. */
const OPEN_TITLE_LINES = 3
/** An open face's inset, and its quote and citation sizes, gaps and line heights, in its own units. */
const FACE_PAD = 22
/** How much closer under its summary, and into the foot pad, a short face's lone "No quotes cite this yet." sits (facePlan). */
const NONE_TUCK = 8
/** The most room added under each block of an open face that has more than it needs. */
const FACE_AIR = 18
const FACE = { QS: 14.5, CS: 13, gap: 14, head: 13.5 * 1.2 + 8, moreH: 13.5 * 1.2 + 6, line: 16 * 1.2 }
/** On a map narrower than this many CSS px the open face is laid out at the width it has, text at the card's base size. */
const NARROW_FACE = 300
/**
 * Card text under its floor in CSS px is not drawn; at or above it, it is drawn at full strength once the view rests
 * (a fade is only ever seen in motion), so no settled frame shows faint or tiny text. A name's floor is TITLE_PX, a
 * card's secondary line (a count, a date, a goal, a summary, a quote) META_PX, and an open container's band BAND_PX.
 */
export const TITLE_PX = 9, META_PX = 10, BAND_PX = 10.5
/** The place (and what holds it) is open whole once the cards inside it are named at this many CSS px, from TITLE_PX. */
const PLACE_OPEN_PX = 10.5
/** A product's goal on its closed face reads at this many CSS px at least, up to GOAL_MAX of its units (a compact card). */
const GOAL_PX = 11, GOAL_MAX = 24
/** A product's line of what it holds, under its goal: this share of the goal's size, this many units under it. */
const INSIDE_K = 0.85, INSIDE_GAP = 6, INSIDE_PX = 12
/** A product's strip of mini cards (columnStrip): at most this tall (units), never under STRIP_PX on screen, STRIP_AIR clear above and below. */
const STRIP_MAX = 14, STRIP_PX = 6, STRIP_AIR = 6
/** A card's name shrunk to fit its card whole is never drawn smaller than this many CSS px. */
const SHRUNK_TITLE_PX = 11
/** The name of a card holding the place, in the strip of its band on the map, in CSS px. */
const PARENT_PX = 13
/** A phone column scrolled past its band names itself on one stuck line at its band row's size, kept to this range, CSS px (header). */
const STUCK_PX_MIN = 16, STUCK_PX_MAX = 18
/**
 * The most a band's strip label grows to (stripPx), CSS px: a band the map cuts at its top or foot, taller than a landing's
 * strip (BAND_SHOWN_PX) after a drag, names itself larger in step with what shows of it, up to its own name's size or this
 * (1920 Done: a 310 px slab said "Done" at 13 px).
 */
const STRIP_PX_MAX = 22
/** The name size a card in a column of a desktop product at its landing tries first, CSS px (nameFit). */
const ROW_NAME_PX = 13
/** An epic read by width names itself over its count in its band (header): the count at its name over this, and units of slack. */
const LANED_FOOT = 1.5, LANED_SLACK = 6
/** The strength of a card the map's edge leaves less of than NAMED_W x NAMED_H px: a hint of more beyond. */
const PEEK = 0.4
/** How strongly a narrow map's neighbour band whose words the place caps small is filled (render.ts header). */
const PEEK_BAND = 0.35
/**
 * A peek's mark: its type's icon at this many CSS px, PEEK_PAD px inside the part of it that shows and clear of what floats
 * over the map. A peek with no room for it is only a faint tint of its body, with no edge or shadow: an empty outline reads
 * as a card still loading (1440 week: Later's 33 px sliver drew four blank boxes).
 */
const PEEK_ICON_PX = 12, PEEK_PAD = 8
/**
 * A card or band with this much of it on the map (CSS px wide and tall) says its name there (pinName): no visible thing on
 * the map is a blank box (200% This week: a 391 x 37 px card at the foot; 1440 Q3: 63 x 234 px of a quarter's band a side).
 */
const NAMED_W = 40, NAMED_H = 22
/**
 * A pinned label its spot cannot hold whole says its first whole words and "…", at least this many letters of them
 * (wholeWords): "Cap the / image cache / on older…" in 390's cut This month, where a card drew only its icon; "This…" or "Old…" says nothing (round thirteen: eight letters at least).
 */
const LABEL_LEAST = 8
/** An epic in the place whose items would be named under this many CSS px stays folded (open). */
const FOLD_PX = 14
/**
 * On a map this wide (CSS px: a 1600 px window beside its Details) or wider, or narrower than NARROW_W (a phone), feet and
 * column dates read at READ_FLOOR_PX at least (footPx).
 */
const WIDE_FOOT_W = DESK_WIDE_W, NARROW_W = 500, READ_FLOOR_PX = 12
/** The floor of a text by its role: a card's or open face's name, a band's words (roles 'h…'), or a secondary line. */
const floorOf = (role: string) => (role === 'title' || role === 'otitle' ? TITLE_PX : role[0] === 'h' ? BAND_PX : META_PX)
/** Which cards say their tally in one form (footLevel): an epic's copies ("0 of 3 done · epic in This week") apart from home epics. */
const footKind = (d: NodeData) => (d.copyOf ? 'copy' : d.kind)
/** Whether a card's foot shrinks before it takes a shorter form: an epic's, whose longer form says more ("0 of 5 done · 3 elsewhere"). */
const shrinkFirst = (d: NodeData) => d.kind === 'epic'
/** How far, in a column band's units, its goal's last line keeps above the band's foot: 6 units and 3.5 CSS px at least (`fl`: BAND_PX in its units). */
const goalPad = (fl: number) => Math.max(6, (fl * 3.5) / BAND_PX)
/** A glyph under this many px is not drawn. */
const ICON_PX = 8
/** Icon size and the gap after it, in multiples of the title's font size. */
const ICON = 1.05, ICON_GAP = 0.4
/** A closed product's symbol, in its name's size: a little larger than a card's icon. */
const MARK = 1.3

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** A handoff v (0..1) as the strengths of what goes and what comes: the one gone by halfway, the other only from there. */
const fadeOut = (v: number) => Math.max(0, 1 - 2 * v), fadeIn = (v: number) => Math.max(0, 2 * v - 1)

/** How far, in CSS px, a link's chip may slide along the map's edge from where its line leaves the map. */
const CHIP_REACH = 96
/** A chip further than this many CSS px from where its line leaves the map is joined to the line by a leader. */
const LEADER = 24
/** A chip keeps this many CSS px clear of what floats over the map (Fit, the minimap). */
const CHIP_CLEAR = 12
/**
 * A chip keeps this many CSS px off the selected card's ring as painted (9 px past the card), on every map: where no spot
 * near its card is that clear, its card says "+2 links" (200%: both queue chips sat 3 px off it). And this many off a card,
 * a word or a quote on a narrow map.
 */
const RING_CLEAR = 8, CHIP_PAD = 4
/**
 * A chip, docked or a "+1 link" stub, keeps this many CSS px off every card's edge, its own card's too (200%: "blocks:
 * Merge edits…" sat 4 px under Persist's foot on the epic, and an item face's top chip 4 px over its border).
 */
const CARD_CLEAR = 6
/**
 * How far inside a narrow map's edge a docked chip may go where 12 px leaves it no room: 8 (200%'s item landing leaves 49 px
 * over the card and 50 under it, 2 short of a 22 px chip 12 px in and 8 off the ring).
 */
const DOCK_EDGE_TIGHT = 8
/** How far a docked chip keeps off an open container's band and edge strips: 8 px off its border line (the strips run 3 px either side). */
const FRAME_CLEAR = 5
/** How far, in CSS px, a desktop link's chip may dock from the card its line leaves, joined by a tick, before it goes to the map's edge. */
const DESK_DOCK = 40
/** How far, in CSS px, a narrow map's link chip may dock from its card where none is free within DOCK_GAP (dockChips). */
const DOCK_FAR = 56
/** How far, in CSS px, a wide map's link keeps a run along the map's side off it, where its gutter has room (offSides). */
const LINE_SIDE = 24
/**
 * How far a chip, a stub and a leader keep inside the map's edge, in CSS px, and where a link's line is cut (`line`): on
 * a wide map a chip and a leader 12 (1440: a chip 7 px from it, its leader 3, beside the dock), the line at the edge. A
 * narrow map lays its cards 12 px in, so a chip 12 px in sits on the card its line leaves, docked to its edge (390's queue
 * chips were 2 px from the edge); the line stops, and its leader runs, in the middle of that 12 px gutter, 6 px from the
 * map's edge and 6 from the cards' (they ran 1 and 3 px in).
 */
const edgeIn = (narrow: boolean) => (!narrow ? { chip: 12, tight: 12, leader: 12, line: 1 } : { chip: 12, tight: 2, leader: 6, line: 6 })

interface Label { t: BitmapText; sig: string; lines: number }
/**
 * A link's chip as drawEdges finds it: where its line leaves the map, its colour and strength, the far card's id and what it
 * says; where the line leaves the card on the map (`from`), and the card that link really leaves on this side (`src`, an
 * item inside a folded epic: what Details shows for a "+1 link"). One per link drawn (`key`: two links to one card off the
 * map each keep theirs); `rest` paints the link's other parts on the map, which only a wide map draws.
 */
type Chip = { key: string; x: number; y: number; color: number; alpha: number; id: string; near: number; src: string; from: [number, number]; prefix: string; title: string; more: number; part: number[]; exitAtStart: boolean; draw: (sp: number[]) => void; rest: () => void }
/** Where a card is drawn: its local-unit scale, screen corner and text strength; `dim` when it is not tied to the selection;
 * `clip`, the screen rect its words must lie in (the part of a cut card that shows). */
type Box = { k: number; x: number; y: number; alpha: number; dim?: boolean; clip?: [number, number, number, number] }
/** One phrase of a closed product's status (productStatus): its words, ink, label role and its x in its line (units). */
type StatusPhrase = { text: string; color: number; bold: boolean; role: string; ring: boolean; x: number }

export class Renderer {
  tree!: Tree
  data!: NodeData[]
  world!: World
  router!: EdgeRouter
  selected = -1
  hover = -1
  /** The card that fills the view and the cards holding it, root first. */
  here: number[] = [0]

  private grid = new Graphics()
  private bodies = new Graphics()
  private icons = new Container()
  private lines = new Graphics()
  private marks = new Graphics()
  private texts = new Container()
  private labels = new Map<string, Label>()
  /** The best move drawn into the portfolio (zoom/atlas.ts), set with each new world by the app. */
  atlas: Atlas = NO_ATLAS
  /** History shows one product: while true, products outside the place keep their closed faces, never open beside it. */
  solo = false
  /** The card each label belongs to, for tests. */
  private labelNode = new Map<BitmapText, number>()
  /** Where the selection's ring was last drawn, and whether it stands in for a card drawn nowhere at this zoom, for tests. */
  private ring: { id: string; dashed: boolean; under: boolean; box: [number, number, number, number] } | null = null
  /** How many links leaving the map this frame found no room for a chip and drew a stub, for tests. */
  private stubs = 0
  /** This frame's stubs' painted pills, 5 px round, in screen coordinates: a tap there is the stub's even over words (pickChip). */
  private pills: [number, number, number, number][] = []
  /** The cards drawn with a live change's halo this frame, by id, for tests. */
  private halos: string[] = []
  /** The progress bars on closed faces this frame, with their card, in screen coordinates, for tests. */
  private bars: { id: string; box: [number, number, number, number] }[] = []
  /** The strips of what each closed product's columns hold drawn this frame (columnStrip): a box per column, its tone and cards. */
  private strips: { id: string; groups: { tone: string; n: number; box: [number, number, number, number] }[] }[] = []
  private shown: (BitmapText | Sprite)[] = []
  private glyphTex = new Map<Glyph, Texture>()
  private iconSprites = new Map<string, Sprite>()
  private frameNo = 0
  private openMemo = new Float32Array(0)
  private openStamp = new Int32Array(0)
  private repMemo = new Int32Array(0)
  private repStamp = new Int32Array(0)
  /** The frame each card was last drawn in: the hover ring rings only a card this frame drew. */
  private drawnStamp = new Int32Array(0)
  /** This frame's closed names per container (closedNames), keyed by frame and container. */
  private shareMemo = new Map<number, [string, ClosedName[]]>()
  /** This frame's open face plans (openPlan), by card. */
  private planMemo = new Map<number, { frame: number; plan: ReturnType<Renderer['openPlan']> }>()
  private nameMemo = new Uint8Array(0)
  private nameStamp = new Int32Array(0)
  /** Cards tied to the selection (it, what holds it, what it holds, what it blocks or waits on); the rest dim. */
  private related: Uint8Array | null = null
  private relatedFor = -2
  /**
   * Cards a meeting's footprint or a transcript line lights (src/ui/footprint.ts), by node id (an epic's id lights its
   * copies in other horizons too): while set they, what holds them and what they hold are what the map keeps; the rest
   * dims as it does round a selection, and each lit card is ringed in the quote's colour where it is drawn.
   */
  private lit: Set<string> | null = null
  /** This frame's lit rings, by card id and screen box, for the browser test. */
  litRings: { id: string; box: [number, number, number, number] }[] = []
  setLit(ids: Set<string> | null) { this.lit = ids && ids.size ? ids : null; this.relatedFor = -2 }
  /** Changed cards by id, with when they changed; and this frame's glow per drawn card. */
  private flashes = new Map<string, number>()
  private glow = new Map<number, number>()
  /** This frame's quote cards inside open items, in screen coordinates, for pickQuote. */
  /**
   * Screen rects the page lays over the map (the minimap, the map buttons, a first-visit line), set by the page before
   * each frame: a link's chip keeps out of them.
   */
  avoid: [number, number, number, number][] = []
  /** What floats over the map for a moment (the Undo notice), set by the page: chips keep out of it; words and fits do not. */
  over: [number, number, number, number][] = []
  /** The minimap's rect on the map, set by the page (one of `avoid`): a card's name under it is drawn, and it fades (faded). */
  fade: [number, number, number, number] | null = null
  /** Whether the last frame drew a card's name under the minimap: the page shows the minimap faded while it does. */
  faded = false
  private fading = false
  /**
   * This frame's drawn card bodies with nothing drawn inside them (closed cards, items), in screen coordinates, each with
   * its node: a link's chip never sits in a card it does not belong to.
   */
  private cards: { i: number; r: [number, number, number, number]; peek: null | 'icon' | 'tint'; aside: boolean; cut: boolean }[] = []
  /** This frame's open containers' bands and the strips along their edges, in screen coordinates: a chip sits in a gutter, never on them. */
  private frames: [number, number, number, number][] = []
  /** This frame's open cards' header bands in screen coordinates, each with its node, for tests. */
  private bands: { i: number; r: [number, number, number, number]; fill?: number }[] = []

  /** Whether open card i's header band was drawn on the last frame: an open card whose band is not drawn reads as ground. */
  bandDrawn(i: number): boolean { return this.bands.some(b => b.i === i) }
  /** This frame's drawn words (every card's name, counts, goals, quotes), in screen coordinates: a chip never sits on them. */
  private words: [number, number, number, number][] = []
  /** This frame's foot line per card ("2 quotes", "0 of 3 done"), in screen coordinates: a "+1 link" stub sits on it, at its right. */
  private footOf = new Map<number, [number, number, number, number]>()
  /** This frame's closed name per card: its box in `words`, and each of its lines' own box (a "+1 link" may sit beside its last). */
  private nameOf = new Map<number, { box: [number, number, number, number]; lines: [number, number, number, number][] }>()
  /**
   * This frame's link chips in screen coordinates, each with the id of the card it names (the card at the link's far
   * end, not the card that end is drawn at): a click on a chip goes to that card (pickChip).
   */
  chips: { x: number; y: number; w: number; h: number; id: string; src: string; text: string; near: string; exit: [number, number]; from: [number, number]; leader: boolean; stub: boolean; path: number[] | null; tick: number[] | null; pill: [number, number, number, number] }[] = []
  private quoteCards: { x: number; y: number; w: number; h: number; node: number; productId: ProductId; evidence: Evidence }[] = []
  /** On a narrow map, per card whose link leaves its top: the CSS px over its top its chip docks in, 12 px off a float above. */
  private upRoom = new Map<number, number>()
  private upPlace = -1
  /** This pass's closed epics' summary sizes drawn (CSS px), and the size they share on a desktop's frame (draw). */
  private sums: number[] = []
  private sumCap = Infinity
  /** This frame's stuck line of a phone column scrolled past its band (header): painted over its cards, its words kept out. */
  private stuck: { i: number; r: [number, number, number, number]; color: number; alpha: number } | null = null
  /**
   * The CSS px a notice docked over the map's top keeps above card i so the chip of a link leaving its top still docks
   * over it (390 queue at the ceiling: "blocks: Merge edits…" went down onto the card's foot, over "blocks: Retry…"); 6 where none.
   */
  roomAbove(i: number): number { return Math.max(6, this.upRoom.get(i) ?? 0) }
  private downRoom = new Map<number, number>()
  /** The same below card i, for its foot chip, which an Undo notice over the map's foot keeps clear (main.ts overNote); 6 where none. */
  roomBelow(i: number): number { return Math.max(6, this.downRoom.get(i) ?? 0) }
  /** This frame's "N quotes in the details panel" lines, in screen coordinates, for pickMore. */
  private moreLines: { box: [number, number, number, number]; node: number }[] = []
  private now = 0
  /** Whether this frame is drawn with the view at rest. */
  private resting = true
  /** The links drawn last frame (a blocker arrow, or the dashed line between an epic's home card and its copy), with the parts of each line on the map in screen x, y pairs, for tests. */
  private edgesDrawn: { s: number; t: number; kind: 'blocks' | 'continues'; parts: number[][]; drawn: number[][] }[] = []
  /** This frame's goal size for one product's columns (bandGoal), by product and band. */
  private goalMemo = { frame: -1, key: '', size: 0 }
  private measureCtx = document.createElement('canvas').getContext('2d')!
  private widths = new Map<string, number>()

  private app: Application
  private cam: Camera

  constructor(app: Application, cam: Camera) {
    this.app = app; this.cam = cam
    // Baked once the faces have loaded (main.ts awaits fonts.ts fontsReady first). Latin-1 and Latin Extended-A too, so a
    // name such as Zoë or Łukasz is drawn whole.
    for (const face of Object.keys(BITMAP) as FaceName[]) {
      BitmapFont.install({
        name: BITMAP[face],
        style: { fontFamily: FACES[face].family, fontSize: FONT_PX, fill: '#ffffff', fontWeight: String(FACES[face].weight) as '500' },
        chars: [['a', 'z'], ['A', 'Z'], ['0', '9'], ['¡', 'ÿ'], ['Ā', 'ž'], ' .,:;!?-_/\\()[]{}&+#@\'"…·×|<>=*%$~`^‘’“”–—›'],
        resolution: 2,
        padding: 4,
        skipKerning: true, // kerning.ts
      })
      const font = Cache.get<AbstractBitmapFont<unknown>>(`${BITMAP[face]}-bitmap`)
      this.measureCtx.font = faceFont(face, font.baseMeasurementFontSize)
      for (const [ch, after] of kernings(Object.keys(font.chars), text => this.measureCtx.measureText(text).width)) font.chars[ch].kerning = after
    }
    const frame = new Rectangle(0, 0, 64, 64)
    for (const name of GLYPHS) this.glyphTex.set(name, app.renderer.generateTexture({ target: drawGlyph(name), frame, resolution: 2, antialias: true }))
    app.stage.addChild(this.grid, this.bodies, this.icons, this.lines, this.marks, this.texts)
    // Read-only, for the browser test: a card's corner radius on screen (a link's tick meets it past its curve).
    Object.assign(window, { __zbCorner: (id: string) => { const i = this.tree.byId.get(id); return i == null ? null : this.cornerOf(i).r } })
    // Read-only, for the browser test: the cards the last frame drew a change marker on, and the cards still unseen.
    Object.assign(window, { __zbMarks: () => ({ drawn: [...this.markDrawn], unseen: [...this.unseen] }) })
    // Read-only, for the browser test: the words the last frame drew, with their size and strength.
    Object.assign(window, { __zbText: () => this.shownText(), __zbPlace: () => (this.place > 0 ? this.data[this.place].id : ''), __zbChips: () => this.chips.map(c => ({ ...c })), __zbIcons: () => this.shown.filter(s => s instanceof Sprite).map(s => { const b = s.getBounds(); return [b.x, b.y, b.width, b.height] }), __zbInside: (id: string) => { const i = this.tree.byId.get(id); return i == null ? 0 : this.innerShown(i) }, __zbRing: () => this.ring, __zbStubs: () => this.stubs, __zbHalos: () => this.halos, __zbBars: () => this.bars, __zbStrips: () => this.strips, __zbFrames: () => this.frames, __zbParent: (id: string) => { const i = this.tree.byId.get(id); return i == null || i === 0 ? null : this.data[this.tree.parent[i]].id }, __zbCards: () => this.cards.map(c => ({ id: this.data[c.i].id, box: c.r, peek: c.peek, aside: c.aside, cut: c.cut })), __zbBands: () => this.bands.map(b => ({ id: this.data[b.i].id, box: b.r, fill: b.fill })), __zbBand: (id: string) => { const i = this.tree.byId.get(id); if (i == null) return null; const [x, y, w, h] = this.screenRect(i); return [x, y, w, headerShare(this.tree, i) * h] }, __zbPan: (dx: number, dy = 0) => this.cam.set(this.cam.x - dx / this.cam.z, this.cam.y - dy / this.cam.z, this.cam.z), __zbAtlas: () => this.atlasDrawn, __zbTrails: () => this.trails, __zbEdges: () => this.edgesDrawn.map(e => ({ s: this.data[e.s].id, t: this.data[e.t].id, kind: e.kind, parts: e.parts, drawn: e.drawn })) })
  }

  /** The word every product's name starts with (zoom/atlas.ts sharedPrefix): the map leaves it off their names. */
  private prefix: string | null = null

  /**
   * Card i's name as the map draws it: a product's without the program's word every product shares ("Identity" for
   * "Atlas Identity", Astra 6.3 review 4, flaw 10), the same at every zoom; the page around the map (breadcrumb, Details,
   * search) keeps the whole name. Every other card's title as it is.
   */
  mapName(i: number): string {
    const d = this.data[i]
    return d.kind === 'product' && this.prefix && d.title.startsWith(this.prefix) ? d.title.slice(this.prefix.length) : d.title
  }

  setWorld(tree: Tree, data: NodeData[], world: World) {
    // The place carries over to the new tree by id, as far down as each card is still inside the one before, so
    // findHere's hold on it survives a live change.
    const here = [0]
    for (const i of this.tree ? this.here.slice(1) : []) {
      const n = tree.byId.get(this.data[i].id)
      if (n == null || tree.parent[n] !== here.at(-1)) break
      here.push(n)
    }
    this.tree = tree; this.data = data; this.world = world
    this.prefix = sharedPrefix(data.filter(d => d.kind === 'product' && !isSample(d.productId)).map(d => d.title))
    this.router = new EdgeRouter(tree, world)
    const n = tree.size
    this.openMemo = new Float32Array(n); this.openStamp = new Int32Array(n).fill(-1)
    this.repMemo = new Int32Array(n); this.repStamp = new Int32Array(n).fill(-1); this.drawnStamp = new Int32Array(n).fill(-1)
    this.nameMemo = new Uint8Array(n); this.nameStamp = new Int32Array(n).fill(-1); this.shareMemo.clear(); this.sideMemo.clear()
    for (const l of this.labels.values()) l.t.destroy()
    this.labelNode.clear()
    for (const s of this.iconSprites.values()) s.destroy()
    this.labels.clear(); this.iconSprites.clear(); this.shown = []
    this.selected = -1; this.hover = -1; this.here = here; this.tall = null; this.relatedFor = -2
  }

  /** Cards glowing now, with when their change landed. */
  flashing(): [string, number][] { return [...this.flashes] }

  /** Cards whose content changed: each one's edge lights for a moment, or the drawn card holding it does. */
  flash(ids: string[], now: number) {
    for (const id of ids) {
      // An empty column is no news: a new product's horizons arrive quietly, never as a row of lit signs.
      const i = this.tree?.byId.get(id)
      if (i != null && (this.data[i].kind === 'horizon' || this.data[i].kind === 'done') && this.tree.children[i].length === 0) continue
      this.flashes.set(id, now)
    }
    this.glowNext = 0
  }

  /** Changes made elsewhere (the groomer's, another tab's): each card keeps a small marker once its light fades, till looked at. */
  markUnseen(ids: string[]) { for (const id of ids) this.unseen.add(id) }
  /** Cards with a change not looked at yet, by id. */
  private unseen = new Set<string>()
  /** This frame's drawn cards carrying a marker (theirs, or for a card inside them), and those cards' ids, for tests. */
  private markAt = new Set<number>()
  private markDrawn = new Set<string>()

  /**
   * Whether a glow wants a frame drawn at `now`, asked on every animation frame. A frame of a resting map costs what its
   * whole scene costs to draw: under software GL (headless Chromium, a remote desktop) about 80 ms at 1440 This week, so a
   * glow drawn on every frame kept the page busy for its three seconds (117-183 ms a frame, a click waiting 1.2 s). Where
   * the last frame drawn took SLOW_FRAME_MS or more to reach the screen, the glow's next frame waits GLOW_SPACING times
   * that, leaving the page free most of the time; a GPU's frames keep the display's rate.
   */
  glowDue(now: number): boolean {
    if (this.lastTick > 0 && this.lastDrew === this.lastTick) this.frameCost = now - this.lastTick
    this.lastTick = now
    return (this.flashes.size > 0 && now >= this.glowNext) || now - this.selAt < SELECT_MS + 20
  }
  /** The selection's emphasis (motion vocabulary, Astra 6.3 proposal K): the card last selected, and when. */
  private selWas = -1
  private selAt = -Infinity
  /** Reduced motion: the selection is ringed at once, with no emphasis. */
  still = false
  private lastTick = 0
  private lastDrew = 0
  private frameCost = 0
  private glowNext = 0

  /**
   * The tall item (tallItem) where screen point (sx, sy) is on its drawn card, else -1: below its own card's rect it is
   * still the card under the point (a wheel turned over its quotes zooms by it, not by the card its rect leaves the point on).
   */
  tallAt(sx: number, sy: number): number {
    if (!this.tall) return -1
    const [x, y, w, h] = this.screenRect(this.tall.node)
    return sx >= x && sy >= y && sx <= x + w && sy <= y + h ? this.tall.node : -1
  }

  // ----- geometry -----

  screenRect(i: number): [number, number, number, number] {
    const r = this.world.rect, z = this.cam.z
    return [(r[i * 4] - this.cam.x) * z + this.cam.w / 2, (r[i * 4 + 1] - this.cam.y) * z + this.cam.h / 2, r[i * 4 + 2] * z, this.tall?.node === i ? this.tall.h : r[i * 4 + 3] * z]
  }

  /**
   * The least a card's foot and a column's dates are drawn at, CSS px: META_PX, or READ_FLOOR_PX on a map WIDE_FOOT_W or
   * wider, where 10 px feet under 16 px names read as an afterthought (1920 Atlas Payments).
   */
  private get footPx() { return this.cam.w >= WIDE_FOOT_W ? READ_FLOOR_PX : META_PX }

  /**
   * The least card i's foot is drawn at: footPx, and on a phone READ_FLOOR_PX for the place's own cards (an epic's items, a
   * column's cards, named 16 px or more), where 10 px feet under 16 px names read as small print (390 epic landing). A card
   * deeper than that (a product's overview, its columns' cards two across named at 11 px) keeps META_PX, its foot following
   * its name; so do a portfolio's products, at READ_FLOOR_PX where that costs no goal line (productFootPx). Under a name
   * drawn `name` CSS px, an item's or epic's foot keeps pace with it: 11 px under a 13 px name, 12 under 14 or more (1440
   * Harbor's product landing drew 10 px feet under 13 px names in cards with 30 px to spare).
   */
  private footPxAt(i: number, name = 0) {
    const kind = this.data[i].kind, P = Math.max(0, this.place)
    // In a product read by width that is the place or holds it, every item's and epic's foot reads at READ_FOOT_PX: its
    // cards are sized for that (layout.ts rowCardHeight; 390 Harbor's landing drew 10 px feet, 200% 10.1).
    const read = (kind === 'item' || kind === 'epic') && P > 0 && this.tree.isAncestor(P, i) && this.inReadProduct(P)
    const own = read ? READ_FOOT_PX : this.cam.w < NARROW_W && this.tree.parent[i] === P ? (kind === 'product' ? this.productFootPx() : READ_FLOOR_PX) : this.footPx
    const paced = this.data[i].kind === 'item' || this.data[i].kind === 'epic' ? name : 0
    return Math.max(own, paced >= 14 - 0.05 ? READ_FLOOR_PX : paced >= 13 - 0.05 ? READ_FLOOR_PX - 1 : 0)
  }

  /**
   * The foot of a phone's portfolio products this frame: READ_FLOOR_PX where the grid's cards keep as many goal lines at it
   * as at footPx (goalLinesAt), else footPx: 320 and 200% program portfolios drew 10 px feet under cards with no goal, and
   * on 390's 141 px cards a 12 px foot and its new material leave no line for the goal.
   */
  private productFootPx(): number {
    if (this.footMemo.frame !== this.frameNo) {
      // Set first: the goal lines below read the products' faces at the foot they are given, never at this one.
      this.footMemo = { frame: this.frameNo, px: this.footPx }
      this.footMemo.px = this.goalLinesAt(READ_FLOOR_PX) >= this.goalLinesAt(this.footPx) ? READ_FLOOR_PX : this.footPx
    }
    return this.footMemo.px
  }
  private footMemo = { frame: -1, px: 0 }

  /**
   * The foot line's size in card i's units at scale k for a foot of `px` CSS px least (footPxAt): 15.5, grown up to 30%
   * where that lifts it to its floor; on a phone grown to its floor whatever that takes (390 program portfolio: 11.8 px at 30%).
   */
  private footSize(i: number, k: number, px = this.footPxAt(i)) {
    const floor = Math.ceil((px / k) * 4) / 4
    return Math.max(Math.min(15.5 * 1.3 * Math.max(1, this.unitScale(i) / k), Math.max(15.5, floor)), this.cam.w < NARROW_W ? floor : 0)
  }

  /** This frame's tall item (tallItem): drawn, picked and measured down to the bottom of the clear area. */
  private tall: { node: number; h: number } | null = null
  /** The card the page says the view is in this frame (placeOf), read once this frame's `here` is found. */
  place = 0
  /**
   * Where the page says the view is (main.ts where(): a go-to's destination while the view rests on it, else `here`). Asked
   * after findHere, so a frame that moves the place is drawn with its new place, not the one before it (a neighbour's band
   * named larger than the place on the frame the place changed, and on the last frame at rest).
   */
  placeOf: () => number = () => this.here.at(-1) ?? 0

  /**
   * On a portrait map (a phone), the item that is the place (gone into), its open face whole: it is drawn down to the
   * bottom of what is clear below it (above Fit or a sheet), so its face has the map's height for its quotes instead
   * of its card's shape. The cards it then lies over are not drawn (drawChildren). It stays tall while the view moves
   * within a card holding it (a wheel turned over its lower part leaves the view's centre in the column), so the card
   * under the pointer does not change mid-zoom.
   */
  private tallItem(was: number): { node: number; h: number } | null {
    const i = was > 0 && this.tree.isAncestor(this.place, was) ? was : this.place
    // An item with no quotes is drawn tall too: in its own shape it left 155 px of the cards holding it under it, a stray
    // band and the next card's top (council R23 O4, 390 "Retry sends with backoff"). Its face reads from its top.
    // On a portrait map, and on every phone: a 320 phone's map under its bottom bar is 320 x 366, its item's foot 97 px
    // above the map's.
    if (i <= 0 || this.tree.children[i].length || (this.cam.h < this.cam.w * 1.25 && this.cam.w >= NARROW_W)) return null
    const [x, y, w, h] = this.screenRect(i)
    // Dragged so its top has left the map, it is its own card again and the cards below it are drawn (a phone's item
    // dragged up left a blank stage).
    if (w < itemOpenAt(this.cam.w)[1] || (!this.anchor && y < -1)) return null
    const under = (rs: [number, number, number, number][]) => rs.filter(r => r[0] < x + w && r[0] + r[2] > x && r[1] + r[3] > y + h).map(r => r[1])
    // It stops a chip's room above the map's foot, as its landing leaves one over it (logic.ts CHIP_ROOM): a link that
    // leaves it has a whole chip there (a phone item once Fit left the map: "blocks: Retry sen…" squeezed in at the top).
    // So too above a notice over the map's foot (this.over: 390 ?in=i:harbor:sync-queue, a groomer's notice lay over its foot and its
    // foot chip went into its body).
    const bottom = Math.min(this.cam.h - CHIP_ROOM + 12, ...under(this.avoid), ...under(this.over).map(b => b - CHIP_ROOM + 12)) - 12
    return bottom - y > h ? { node: i, h: bottom - y } : null
  }

  private onScreen(i: number, margin = 0) {
    const [x, y, w, h] = this.screenRect(i)
    // A card the tall item lies over is not drawn (drawChildren): it is off the map, and a link to it ends in a chip, not
    // in an arrow across the tall item's quotes (320: Retry under the queue's open face once an epic's items kept a card's shape).
    const t = this.tall?.node ?? -1
    if (t > 0 && i !== t && !this.tree.isAncestor(i, t) && !this.tree.isAncestor(t, i) && overlap([x, y, w, h], this.screenRect(t))) return false
    return x + w > -margin && y + h > -margin && x < this.cam.w + margin && y < this.cam.h + margin
  }

  /** How far container i's children have opened (0..1), from the on-screen size of a child card. */
  open(i: number): number {
    if (i === 0) return 1
    if (this.openStamp[i] === this.frameNo) return this.openMemo[i]
    const node = this.tree.nodes[i], kind = node.kind, column = !!node.cell && !!node.size
    const card = column ? (this.world.rect[i * 4 + 2] * this.cam.z * CARD_W) / node.size![0] : CARD_W * openScale(this.world, i) * this.cam.z
    const kids = this.tree.children[i]
    let v = !kids.length ? 0
      : column ? smooth(COLUMN_OPEN_A, COLUMN_OPEN_B, card)
      : kind === 'product' ? this.productOpen(i)
      : smooth(OPEN_A, OPEN_B, card)
    if (v < 1 && kids.length) {
      // The place (and what holds it) is open as soon as the cards inside it can be named: the view is about it, so it is
      // never a giant closed card (Harbor at 200%, Atlas Payments wheeled into) while a neighbour the same size is open.
      if (this.here.includes(i) || i === this.place || (this.place > 0 && this.tree.isAncestor(i, this.place))) v = Math.max(v, smooth(COLUMN_OPEN_A, COLUMN_OPEN_B, card), smooth(TITLE_PX, PLACE_OPEN_PX, this.kidNamePx(i)))
      // A card whose closed name would pass its cap (closedCap) opens instead of drawing a poster: a quarter's one epic
      // 700 px wide. A product on the portfolio keeps its closed face (its name capped): the portfolio reads by names.
      if (kind !== 'product') {
        const cap = this.closedCap(i), px = NAME_UNITS[kind] * this.unitScale(i)
        v = Math.max(v, smooth(cap * 0.85, cap, px))
      }
      // An epic in the place (a desktop column landing) whose items would be named under FOLD_PX stays folded with its
      // name, bar and count: never three 130 px items named at 12 px with 10 px feet inside a 520 px card (1440 Payments
      // This week). Its own landing reads them. So does one in a column beside the place: no neighbour open where the place's
      // is folded; and one in a column of the product that is the place (1440 Ledgerly: "Send a / reminder / three days /
      // after due" at 11 px, one word a line, beside 24 px names).
      const col = this.tree.parent[i], P = this.place
      if (kind === 'epic' && P > 0 && (col === P || this.tree.parent[col] === this.tree.parent[P] || this.tree.parent[col] === P) && !laned(this.tree, i) && this.kidNamePx(i) < FOLD_PX) v = 0
    }
    // A card outside the place is never more open than the card of the place's line at its depth (the place, or the card
    // holding it): a neighbour is never open while the place is closed. Products the same size on screen open alike, as
    // the least open of them (Harbor, Ledgerly and Trailhead at 390: 0, 0.55 and 0.71 before).
    if (v > 0 && this.outside(i)) {
      const line = this.placeLine(), a = line[Math.min(this.tree.depth[i], line.length - 1)]
      if (this.tree.children[a].length) v = Math.min(v, this.open(a))
    }
    if (v > 0 && kind === 'product') v = Math.min(v, this.peerOpen(i))
    // In history the product replayed is the only one drawn open: a neighbour as large on screen keeps its portfolio face,
    // its words on the ground, rather than a second timeline of cards beside the one being read.
    if (v > 0 && kind === 'product' && this.solo && this.outside(i)) v = 0
    this.openMemo[i] = v
    this.openStamp[i] = this.frameNo
    return v
  }

  /** The place and the cards holding it, root first. */
  private placeLine(): number[] {
    const out: number[] = []
    for (let a = Math.max(0, this.place); a >= 0; a = this.tree.parent[a]) out.unshift(a)
    return out
  }

  /** On screen, the name of the first card inside container i as its closed face draws it (unitScale times its name's units), CSS px. */
  private kidNamePx(i: number): number {
    const c = this.tree.children[i][0]
    return NAME_UNITS[this.data[c].kind] * this.unitScale(c)
  }

  /**
   * The least base openness (productOpen) of the products drawn the size of product i on screen, it included: products
   * the same size open alike, whichever of them has the larger columns. A product holding the place is left out: it
   * is open as the place.
   */
  private peerOpen(i: number): number {
    return Math.min(1, ...this.peers(i).map(q => this.productOpen(q)))
  }

  /**
   * Whether product i is a neighbour the map's side cuts to a sliver: off the place's line, under SLIVER_SHARE of its
   * width and under SLIVER_PX on the map. At rest it keeps its closed face, its name pinned in the part that shows as a
   * sign at that edge, never its band and columns cut to fragments (Astra 6.3 review 5, rank 13: at 1440 Payments' landing
   * drew 142 px of Identity, a 136 px band round its name alone).
   */
  private sliver(i: number): boolean {
    if (this.data[i]?.kind !== 'product' || this.placeLine().includes(i)) return false
    const [x, , w] = this.screenRect(i), seen = Math.min(x + w, this.cam.w) - Math.max(x, 0)
    return seen > 0 && seen < w * SLIVER_SHARE && seen < SLIVER_PX
  }

  /** The products on screen drawn the size of product i (within a pixel), it included; none for one holding the place. */
  private peers(i: number): number[] {
    if (this.peerStamp !== this.frameNo) {
      this.peerStamp = this.frameNo
      this.peerMemo.clear()
      const line = this.placeLine(), shown = this.tree.children[0].filter(p => !line.includes(p) && this.onScreen(p))
      for (const p of shown) {
        const [, , w, h] = this.screenRect(p)
        this.peerMemo.set(p, shown.filter(q => { const [, , qw, qh] = this.screenRect(q); return Math.abs(qw - w) <= 1 && Math.abs(qh - h) <= 1 }))
      }
    }
    return this.peerMemo.get(i) ?? []
  }
  private peerStamp = -1
  private peerMemo = new Map<number, number[]>()

  /** Card i's scale on screen: CSS px per unit of its own card (cardSize). */
  private unitScale(i: number): number {
    const [, , w, h] = this.screenRect(i), [lw, lh] = cardSize(this.tree, i)
    return Math.min(w / lw, h / lh)
  }

  /**
   * The size an open container's band draws its name at on screen (header): a column's 26 units, an epic's 10.5, a
   * product's sized against its columns, never over BAND_TITLE_PX; shrunk as header's titled() shrinks a name that does
   * not fit its line (`width` px of it, the whole band by default), to four fifths at least.
   */
  private bandTitlePx(i: number, width?: number): number {
    return this.bandFit(i, width).px
  }

  /** bandTitlePx, and whether the name fits its line at that size. */
  private bandFit(i: number, width?: number): { px: number; fits: boolean } {
    const k = this.unitScale(i), d = this.data[i], kind = d.kind, LW = (width ?? this.screenRect(i)[2]) / k
    let size: number, wrap: number
    if (kind === 'product') {
      // Its name beside its tally, as header sets them (productWords); a band with no room for a tally names it alone.
      const { t, band } = this.productWords(i, LW, k, Math.min(BAND_TITLE_PX, this.neighbourCap(i)))
      if (band) return { px: band.name * k, fits: true }
      size = t
      wrap = LW - 18
    } else {
      const column = kind === 'horizon' || kind === 'done'
      // A product's columns are named under its own name, drawn open over them: never as large (a phone's product read by
      // width named Harbor Notes at 16 px over This week at 26).
      const p = this.tree.parent[i]
      const under = column && p > 0 && this.data[p].kind === 'product' && !this.frame(p) && this.innerShown(p) > 0.02 ? this.bandTitlePx(p) / NAME_OVER : Infinity
      const own = column ? COLUMN_TITLE : this.epicName(i, k)
      size = Math.min(own, Math.min(BAND_TITLE_PX, this.neighbourCap(i), under) / k)
      wrap = column ? LW - 18 : Math.min((130 * own) / 10.5, LW - 18)
    }
    const fits = (v: number) => (this.width(this.mapName(i), true) * v) / FONT_PX <= wrap - v * (ICON + ICON_GAP)
    const least = Math.min(size, Math.max(size * 0.8, BAND_PX / k))
    let v = size
    while (v > least && !fits(v)) v = Math.max(least, v - size * 0.04)
    return { px: v * k, fits: fits(v) }
  }

  /**
   * An open epic's band name in its units at scale k: 10.5, or NAME_OVER times the largest its cards' names can be drawn (23
   * units of the first card), up to 0.55 of its band's height: a phone's epic whose cards are read by width (stacked a
   * card a row) names itself over them, never under them.
   */
  private epicName(i: number, k: number): number {
    const kids = this.tree.children[i]
    if (!kids.length) return 10.5
    // Its cards' names as large as they can be: 23 units, or PLACE_NAME_PX where the epic is the place (nameFit).
    const kid = Math.max(NAME_UNITS.item * this.unitScale(kids[0]), i === this.place ? PLACE_NAME_PX : 0)
    const hh = (headerShare(this.tree, i) * this.screenRect(i)[3]) / k, over = (kid * NAME_OVER) / k
    // An epic read by width sets its name over its count (header): the two lines share its band.
    return Math.max(10.5, Math.min(over, laned(this.tree, i) ? (hh - LANED_SLACK) / (1.2 * (1 + 1 / LANED_FOOT)) : hh * 0.55))
  }

  /**
   * The words of product i's open band `LW` units wide at scale k (bands.ts productBand): its name up to half the band's
   * height, COLUMN_TITLE_K times its columns' names and the cap (`capPx`); its tally up to a column's name size, never
   * over the name's share; null `band` where no tally fits beside the name.
   */
  private productWords(i: number, LW: number, k: number, capPx: number) {
    const d = this.data[i], hh = (headerShare(this.tree, i) * this.screenRect(i)[3]) / k, r = (this.world.content[i * PLACE + 7] * this.cam.z) / k
    const t = Math.min(hh * 0.5, COLUMN_TITLE * r * COLUMN_TITLE_K, capPx / k), fl = BAND_PX / k
    const notes = d.progress ? [...new Set([d.foot, tallyText(d.progress, d.foot)])] : [d.foot]
    const per = (s: string, bold: boolean) => this.width(s, bold) / FONT_PX
    const band = productBand({
      width: LW, height: hh, nameMax: t, least: Math.min(t, Math.max(t * 0.7, fl * NAME_OVER)),
      tallyMax: Math.min(COLUMN_TITLE * r, Math.max(COLUMN_SUB * r, fl)), floor: fl,
      nameW: per(this.mapName(i), true), notes: notes.map(n => per(n, false)), alertW: d.alert ? per(d.alert, true) : 0, dotW: per('  ·  ', false),
    })
    return { hh, t, notes, band }
  }

  /**
   * A desktop product's open band (model.ts NodeData.lead, Astra 6.3 review 2 proposal B): its name and tally on the top
   * line, its vision under them, then its week and month plans side by side, each its horizon, its window (or "Plan ended 6
   * Dec") and its goal whole, on up to two lines. Sizes are in its timeline's units (`u` band units each), so they keep their
   * proportions to the columns' names at every zoom; each is drawn whole or not at all (text). False where the product has
   * no such band (a map read by width, the portfolio's faces), which header then draws as before.
   */
  private leadBand(i: number, d: NodeData, o: Box, base: Box & { wrap: number; lx: number }, LW: number, W: number, hh: number, titled: (size: number, ly: number, wrap: number, room?: number, fixed?: boolean) => number, frame: Box, band: number, tone: number, fill: (fh?: number) => void): boolean {
    const n = this.tree.nodes[i]
    if (n.timeline !== 'block' || !n.size || !d.lead) return false
    const u = (this.world.content[i * PLACE + 7] * this.cam.z) / o.k
    // Its words never under LEAD_FLOOR_PX: a product landing short of the map's height (1440 Harbor) drew them at 11.3 px.
    const at = (units: number) => Math.max(units * u, LEAD_FLOOR_PX / o.k)
    const top = LEAD.pad * u, tallyNote = d.progress ? tallyText(d.progress, d.foot) : d.foot
    // Its name's line gone past the map's top (a wheel step in from the landing), or most of it past a side of the map (a
    // neighbour beside the product in view, which drew a 190 px band round its name alone): the band folds to a compact line.
    const cut = Math.min(o.x + LW * o.k, this.cam.w) - Math.max(o.x, 0) < (LW * o.k) / 2
    if (cut || frame.y + top * o.k < this.clearTop(Math.max(frame.y, 0), frame.x, frame.x + W * o.k) - 0.5) return this.compactLead(i, d, o, LW, W, hh, tallyNote, frame, band, tone, fill)
    fill()
    // Its name shrinks to the room beside the tally, to three fifths at most, rather than go: a narrow product at its
    // landing (history at 1440, 416 px wide) drew a 189 px band round a 13 px pinned label.
    // Its tally stays under it at every size: 1920 Ledgerly beside Harbor drew "0 of 5 done" at 39 px by its 25 px name.
    // Beside the place it is named no larger than the place (neighbourCap): 1920 Ledgerly stood at 30 px by Harbor's 27.
    const most = Math.min(LEAD.name * u, Math.min(TYPE.place, this.neighbourCap(i)) / o.k)
    const tallyBy = (name: number) => Math.max(LEAD_FLOOR_PX / o.k, Math.min(LEAD.tally * u, name / NAME_OVER))
    const roomBy = (name: number) => LW - 18 - (this.width(tallyNote, false) * tallyBy(name)) / FONT_PX - 24 * u
    let name = most
    while (name > most * 0.6 && (this.width(this.mapName(i), true) * name) / FONT_PX > roomBy(name) - name * (ICON + ICON_GAP)) name = Math.max(most * 0.6, name - most * 0.04)
    const tally = tallyBy(name), roomW = roomBy(name)
    titled(name, top, roomW, name * 1.2, true)
    this.progress(d, tone, { ...frame, alpha: band, lx: 0, ly: hh - 1.6, len: W, th: 1.6 })
    if (!this.shows(i, 'htitle')) return true
    const lit = Math.pow(this.glow.get(i) ?? 0, 0.6)
    this.text(i, 'hfoot', tallyNote, { ...base, size: tally, color: lit > 0.02 ? mix(COLORS.body, COLORS.fresh, lit) : COLORS.body, ly: top + (name - tally) * 0.8, right: true, lx: LW - 9, wrap: LW / 2 })
    let y = top + name * 1.2 + LEAD.gap * u
    const vs = at(LEAD.vision)
    this.text(i, 'hvision', d.lead.vision, { ...base, size: vs, color: COLORS.body, ly: y, lx: 9, wrap: LW - 18, maxLines: 1, whole: true })
    y += vs * 1.3 + LEAD.air * u
    const plans = d.lead.plans, gutter = 40 * u, colW = (LW - 18 - gutter * (plans.length - 1)) / Math.max(1, plans.length)
    plans.forEach((p, k) => {
      const lx = 9 + k * (colW + gutter), label = horizonName(p.horizon), ls = at(LEAD.label)
      this.text(i, `hplan${k}`, label, { ...base, size: ls, bold: true, color: COLORS[p.horizon], ly: y, lx, wrap: colW, maxLines: 1, whole: true })
      const lw = (this.width(label, true) * ls) / FONT_PX + 12 * u
      this.text(i, `hwhen${k}`, p.when, { ...base, size: ls, face: 'mono', color: p.ended ? staleColor() : COLORS.dim, ly: y + ls * 0.06, lx: lx + lw, wrap: colW - lw, maxLines: 1, whole: true })
      // The goal whole: one line at its size, else two, else smaller until it fits its two lines.
      const g0 = at(LEAD.goal), least = Math.max(g0 * 0.72, LEAD_FLOOR_PX / o.k)
      let gs = g0
      while (gs > least && this.fitsLines(p.goal, gs, colW) > 2) gs = Math.max(least, gs - g0 * 0.04)
      this.text(i, `hgoal${k}`, p.goal, { ...base, size: gs, color: p.ended ? COLORS.body : COLORS.title, ly: y + ls * 1.2 + LEAD.gap * u, lx, wrap: colW, maxLines: 2, whole: true })
    })
    return true
  }

  /**
   * A desktop product's lead band once its top has gone past the map's, or its words past a side of it (Astra 6.3 review 4,
   * proposal B and acceptance test 4: a wheel step in from the landing, and a neighbour beside the product in view, left a
   * 140 to 190 px band round the name alone). At the top of the part that shows: its
   * icon, name and tally on one line, then its week and month plans side by side, each its horizon and goal, where the
   * band's part on the map holds them. The band is painted only to those lines, its progress rule under them: the rest is
   * map, never a vacant slab. Sizes are screen px (COMPACT), the same at every step of the wheel.
   */
  private compactLead(i: number, d: NodeData, o: Box, LW: number, W: number, hh: number, tallyNote: string, frame: Box, band: number, tone: number, fill: (fh?: number) => void): boolean {
    // Its words in the part of it the map shows.
    const C = COMPACT, bottom = Math.min(frame.y + hh * o.k, this.cam.h), x0 = Math.max(o.x + 9 * o.k, 9), x1 = Math.min(o.x + (LW - 9) * o.k, this.cam.w - 9)
    const t0 = this.clearTop(Math.max(frame.y, 0), frame.x, frame.x + LW * o.k), lineA = t0 + C.pad
    if (bottom - t0 < C.name * 1.2 + 2 * C.pad) return true
    const at1 = { k: 1, x: 0, y: 0, alpha: o.alpha, dim: o.dim, lx: 0, ly: 0 }
    const lit = Math.pow(this.glow.get(i) ?? 0, 0.6), tw = (this.width(tallyNote, false) * C.meta) / FONT_PX
    const lead = C.name * (ICON + ICON_GAP)
    this.text(i, 'htitle', this.mapName(i), { ...at1, x: x0 + lead, y: lineA, size: C.name, wrap: x1 - x0 - lead - tw - 24, color: this.titleColor(o), bold: true, lead, whole: true })
    if (!this.shows(i, 'htitle')) return true
    this.icon(i, 'hicon', this.glyph(d), d.blockers ? COLORS.warn : iconColor(tone), { ...at1, x: x0, y: lineA + (C.name * 1.2 - C.name * ICON) / 2, size: C.name * ICON })
    this.text(i, 'hfoot', tallyNote, { ...at1, x: x1, y: lineA + (C.name - C.meta) * 0.8, size: C.meta, color: lit > 0.02 ? mix(COLORS.body, COLORS.fresh, lit) : COLORS.body, right: true, wrap: tw + 4 })
    let end = lineA + C.name * 1.2
    // What the product is for under its name, where the band's part on the map holds it.
    const lineB = end + C.gap
    if (lineB + C.goal * 1.2 + C.pad <= bottom) {
      this.text(i, 'hvision', d.lead!.vision, { ...at1, x: x0, y: lineB, size: C.goal, color: COLORS.body, wrap: x1 - x0, whole: true })
      if (this.shows(i, 'hvision')) end = lineB + C.goal * 1.2
    }
    // Then its week and month plans side by side, where the band's part on the map holds them whole (1440 Identity, a wheel
    // step in from its landing: the folded line sat over 120 px of empty band, Astra 6.3 review 5, flaw 8); its columns'
    // bands then leave them unsaid (header's `stated`), else say them under their names.
    const plans = d.lead!.plans, lineC = end + C.gap * 2, colGap = 28, colW = (x1 - x0 - colGap * (plans.length - 1)) / Math.max(1, plans.length)
    const goalLines = plans.map(p => Math.min(2, this.fitsLines(p.goal, C.goal, colW)))
    if (plans.length && this.shows(i, 'hvision') && lineC + C.goal * 1.2 * (1 + Math.max(...goalLines)) + C.gap + C.pad <= bottom) {
      plans.forEach((p, k) => {
        const lx = x0 + k * (colW + colGap), label = horizonName(p.horizon), lw = (this.width(label, true) * C.goal) / FONT_PX + 10
        this.text(i, `hplan${k}`, label, { ...at1, x: lx, y: lineC, size: C.goal, bold: true, color: COLORS[p.horizon], wrap: colW, maxLines: 1, whole: true })
        this.text(i, `hwhen${k}`, p.when, { ...at1, x: lx + lw, y: lineC + 1, size: C.meta, face: 'mono', color: p.ended ? staleColor() : COLORS.dim, wrap: colW - lw, maxLines: 1, whole: true })
        this.text(i, `hgoal${k}`, p.goal, { ...at1, x: lx, y: lineC + C.goal * 1.2 + C.gap / 2, size: C.goal, color: p.ended ? COLORS.body : COLORS.title, wrap: colW, maxLines: 2, whole: true })
      })
      if (this.shows(i, 'hgoal0')) end = lineC + C.goal * 1.2 * (1 + Math.max(...goalLines)) + C.gap / 2
    }
    // Painted to its words; where that leaves under COMPACT.slack px of band, to the band's foot (no sliver of band).
    const stop = bottom - (end + C.pad) < C.slack ? frame.y + hh * o.k : end + C.pad
    fill(stop - frame.y)
    this.progress(d, tone, { ...frame, alpha: band, lx: 0, ly: (stop - frame.y) / frame.k - 1.6, len: W, th: 1.6 })
    return true
  }

  /**
   * The size in CSS px the open columns of column i's product draw their names at this frame: the smallest any of them
   * fits its whole band at (bandFit), on the map or not, so a row of columns is named at one size and a pan never resizes
   * it; a column the map's side cuts draws its name at that size in the part that shows, or not at all (header).
   */
  private bandRow(i: number): number {
    const p = this.tree.parent[i], hit = this.rowMemo.get(p)
    if (hit && hit[0] === this.frameNo) return hit[1]
    let px = Infinity
    for (const c of this.tree.children[p]) {
      if (this.innerShown(c) <= 0.02 || this.frame(c)) continue
      const f = this.bandFit(c)
      if (f.fits) px = Math.min(px, f.px)
    }
    if (px === Infinity) px = this.bandTitlePx(i)
    this.rowMemo.set(p, [this.frameNo, px])
    return px
  }
  private rowMemo = new Map<number, [number, number]>()

  /**
   * The most a closed face's name may be on screen (CSS px): a band's name (BAND_TITLE_PX), and never larger than the name
   * on the band of the open card holding it. A card the place's frame holds is capped by the place instead (nameCap).
   */
  private closedCap(i: number): number {
    const p = this.tree.parent[i], kind = this.data[i].kind
    // An item's or an epic's name stops at TYPE.name: past it the card grows its room, not its name (face lists what an
    // epic holds there), so a wheel never draws a 40 px card name beside 13 px words (Astra 6.3 review 3, flaw 12).
    const own = kind === 'item' || kind === 'epic' ? TYPE.name : BAND_TITLE_PX
    if (!(p > 0 && !this.frame(p) && this.innerShown(p) > 0.02)) return own
    // An open epic's name stands over its cards' names by NAME_OVER (bands.ts).
    return Math.min(own, this.bandTitlePx(p) / (this.data[p].kind === 'epic' ? NAME_OVER : 1))
  }

  /**
   * Whether card i lies beside the place, in its product, where the place is a column (not on a portrait phone, whose column
   * landing is one column wide) or an epic: another column or a card of one, an epic's sibling. It recedes (ASIDE), so the
   * place reads as the place (council R23 F5/F6: 1440 Later's neighbours, 200%'s This month, 390 Sync's open siblings
   * were as bright as it).
   */
  private asideColumn(i: number): boolean {
    const P = this.place, kind = P > 0 ? this.data[P].kind : ''
    const column = (kind === 'horizon' || kind === 'done') && this.cam.h < this.cam.w * 1.25
    if ((!column && kind !== 'epic') || !this.outside(i)) return false
    const product = this.productOf(P)
    return product > 0 && this.tree.isAncestor(product, i)
  }

  /** The product holding card i, or 0. */
  private productOf(i: number): number {
    let a = i
    while (a > 0 && this.data[a].kind !== 'product') a = this.tree.parent[a]
    return a
  }

  /**
   * Whether aside card i (asideColumn) is cut by the map's left or right edge: the card beside the place that holds it (a
   * column beside a column, a card beside an epic in its column), else the column holding it.
   */
  private asideCut(i: number): boolean {
    const level = this.tree.parent[this.place], product = this.productOf(this.place)
    let c = i
    while (c > 0 && this.tree.parent[c] !== level) c = this.tree.parent[c]
    if (c <= 0) for (c = i; c > 0 && this.tree.parent[c] !== product; ) c = this.tree.parent[c]
    const r = this.screenRect(c)
    return mapPart(r, this.cam.w, this.cam.h)[2] < r[2] - 0.5
  }

  /** Whether the map draws its links as a narrow one does (logic.ts narrowLinks): each ends at a card on it or at a chip docked beside one. */
  private get narrowLinks() { return narrowLinks(this.cam.w, this.cam.h) }

  /** Whether card i is a product read by width (layout.ts readCard: a phone, 200%), whose card has a size of its own, or lies in one. */
  private inReadProduct(i: number): boolean {
    let a = i
    while (a > 0 && this.data[a].kind !== 'product') a = this.tree.parent[a]
    return a > 0 && !!this.tree.nodes[a].size
  }

  /** Whether card i lies outside the place: neither the place, nor a card holding it, nor one inside it. */
  private outside(i: number): boolean {
    const P = this.place
    return P > 0 && i !== P && !this.tree.isAncestor(i, P) && !this.tree.isAncestor(P, i)
  }

  /**
   * This frame's cap on the names of cards outside the place: the place's own name (its band's, when it is drawn open)
   * and the names of the cards inside it, whichever is smaller. A neighbour never outshines the place.
   */
  private placeCap = Infinity
  /** This frame's place's own name size on screen (its band's, drawn open): the cap on its peers. */
  private placeOwn = Infinity
  private findPlaceCap(): number {
    const P = this.place
    if (P <= 0) return Infinity
    const kids = this.tree.children[P]
    // Its name is on its band once the face has handed it over (as drawCard draws it: at rest where its inside is drawn, in
    // motion past the handoff), else on its closed face: the cap is the name the map shows.
    if (kids.length && (this.resting ? this.innerShown(P) > 0.02 : smooth(HAND_A, HAND_B, this.open(P)) >= 0.5)) {
      // Its cards' names as they are drawn, whichever of them is on the map: a row of columns at one size (bandRow), a
      // column's or epic's cards at one size (columnName).
      const first = kids[0], kind = this.data[first].kind
      const child = kind === 'horizon' || kind === 'done' ? (this.innerShown(first) > 0.02 ? this.bandRow(first) : Math.min(COLUMN_TITLE * this.unitScale(first), BAND_TITLE_PX)) : this.columnName(first)
      // Its own name holds its peers only where its band's name is on the map; else the names inside it do.
      const [, py] = this.screenRect(P)
      this.placeOwn = py >= -2 || this.stuckBand(P, this.bandTitlePx(P)) ? this.bandTitlePx(P) : Math.min(this.bandTitlePx(P), child)
      return Math.min(this.placeOwn, child)
    }
    const plan = !kids.length ? this.openPlan(P) : null
    if (plan && smooth(...itemOpenAt(this.cam.w), this.screenRect(P)[2]) >= 0.5) return 24 * plan.kk
    // A closed place: its name as its face draws it, read on its whole card.
    const part = this.facePart(P, true)
    if (!part) return Math.min(this.closedCap(P), NAME_UNITS[this.data[P].kind] * this.unitScale(P))
    const d = this.data[P], W = part.lw - part.p.l - part.p.r
    if (d.kind === 'product') return Math.min(this.productName(P, W, part.k) * part.k, this.productShare())
    if (d.kind === 'item' || d.kind === 'epic') return this.nameFit(P, part.k, [part.lw, part.lh], part.p).size * part.k
    return NAME_UNITS[d.kind] * part.k
  }

  /** The most card i's name may be on screen this frame: its closed cap, and the place's cap where it lies outside the place. */
  private nameCap(i: number): number {
    return Math.min(this.closedCap(i), this.neighbourCap(i))
  }

  /**
   * The place's cap on card i's names (placeCap) where it lies outside the place; a peer of the place (a column beside the
   * column that is the place) reads at the place's own size, so a row of columns names them at one size.
   */
  private neighbourCap(i: number): number {
    if (!this.outside(i)) return Infinity
    const P = this.place
    // Done is a column beside the horizons: a row of columns is named at one size, Done's included (1920's week landing
    // named its row at Done's cap, the cards' names, under its own goals).
    const column = (j: number) => (this.data[j].kind === 'done' ? 'horizon' : this.data[j].kind)
    return this.tree.parent[i] === this.tree.parent[P] && column(i) === column(P) ? this.placeOwn : this.placeCap
  }

  /**
   * A product opens as other containers do, by its cards' width on screen (OPEN_A..B); and once it spans half the view
   * on one axis (the view is about it, not the portfolio) already at COLUMN_OPEN_A..B, so a roadmap of eleven columns
   * opens whole at 1440 while the portfolio's products stay closed faces with their names.
   */
  private productOpen(i: number): number {
    const card = CARD_W * openScale(this.world, i) * this.cam.z, z = this.cam.z, r = this.world.rect
    const span = Math.max((r[i * 4 + 2] * z) / this.cam.w, (r[i * 4 + 3] * z) / this.cam.h)
    return Math.max(smooth(OPEN_A, OPEN_B, card), Math.min(smooth(COLUMN_OPEN_A, COLUMN_OPEN_B, card), smooth(0.4, 0.55, span)))
  }

  /** How strongly container i's inside (its band, children and the arrows between them) is drawn: none until INNER_FROM open. */
  inner(i: number): number {
    return Math.min(1, Math.max(0, (this.open(i) - INNER_FROM) / (INNER_FULL - INNER_FROM)))
  }

  /**
   * How strongly container i's inside is drawn this frame: inner() while the view moves; at rest whole where its name
   * has handed over to its band, else not at all, so a resting card never shows its closed face over faint, wordless
   * children (an epic opening in a program's week at 1440), and what is not drawn cannot be hovered or picked.
   */
  innerShown(i: number): number {
    // Products the same size on screen show their insides alike: all of them, or none (peers).
    const peers = this.data[i]?.kind === 'product' ? this.peers(i) : []
    return peers.length > 1 ? Math.min(...peers.map(p => this.ownShown(p))) : this.ownShown(i)
  }

  private ownShown(i: number): number {
    const v = this.inner(i)
    if (!this.resting || i === 0) return v
    // A card holding the place is drawn open at rest whenever its inside is drawn at all: the place is shown in it, never
    // under its closed face (Harbor's over Later at 320).
    if (this.place > 0 && i !== this.place && this.tree.isAncestor(i, this.place)) return v > 0.02 ? 1 : 0
    if (this.sliver(i)) return 0
    return v > 0.02 && smooth(HAND_A, HAND_B, this.open(i)) >= 0.5 && this.bandNamed(i) && (this.here.includes(i) || this.nameable(i)) ? 1 : 0
  }

  /**
   * Whether every card inside container i that is on the map would show its name (its closed face's name at least
   * TITLE_PX on screen): a neighbour whose cards would be wordless boxes keeps its closed face, and its hit target.
   */
  /**
   * Whether container i's band, drawn open, would carry its name (at BAND_PX or more): a neighbour whose band would be a
   * blank strip over its named cards (Trailhead under Harbor on a phone) keeps its closed face and its name. Its cards
   * that open do so by the same rule, so every band on the map is named.
   */
  private bandNamed(i: number): boolean {
    const [, , w, h] = this.screenRect(i), [lw, lh] = cardSize(this.tree, i), k = Math.min(w / lw, h / lh), kind = this.data[i].kind
    // A product's name on one line beside its tally, as its band sets them (productWords).
    if (kind === 'product') { const { band } = this.productWords(i, w / k, k, BAND_TITLE_PX); return !!band && band.name * k >= BAND_PX - 0.01 }
    return Math.min((kind === 'horizon' || kind === 'done' ? COLUMN_TITLE : 10.5) * k, BAND_TITLE_PX) >= BAND_PX - 0.01
  }

  private nameable(i: number): boolean {
    if (this.nameStamp[i] === this.frameNo) return this.nameMemo[i] === 1
    const ok = this.tree.children[i].every(c => {
      if (!this.onScreen(c)) return true
      const [, , w, h] = this.screenRect(c), [lw, lh] = cardSize(this.tree, c), kind = this.data[c].kind
      const size = kind === 'item' || kind === 'epic' ? 23 : kind === 'product' ? 24 : 26
      return size * Math.min(w / lw, h / lh) >= TITLE_PX
    })
    this.nameMemo[i] = ok ? 1 : 0
    this.nameStamp[i] = this.frameNo
    return ok
  }

  /**
   * The node whose card an edge from i ends at: the deepest ancestor whose parent is well open, or,
   * along the selection, any drawn ancestor. An end off screen collapses to its largest off-screen
   * ancestor, so edges leave the screen toward something nameable.
   */
  rep(i: number): number {
    if (this.repStamp[i] === this.frameNo) return this.repMemo[i]
    const chain: number[] = []
    for (let a = i; a > 0; a = this.tree.parent[a]) chain.push(a)
    const focus = this.selected > 0 ? this.selected : this.hover
    let cur = 0
    for (let k = chain.length - 1; k >= 0; k--) {
      const node = chain[k], parent = this.tree.parent[node]
      const o = this.innerShown(parent)
      const onFocus = (focus > 0 && (parent === 0 || node === focus || this.tree.isAncestor(parent, focus))) || this.here.includes(parent)
      if (o <= 0 || (o < 0.3 && !onFocus)) break
      cur = node
      if (!this.onScreen(node)) break
    }
    this.repMemo[i] = cur
    this.repStamp[i] = this.frameNo
    return cur
  }

  /**
   * The evidence quote card under a screen point, inside an open item (the zoom's last level), as last drawn; null
   * when there is none. A click on one opens the reader at its lines.
   */
  pickQuote(sx: number, sy: number): { node: string; productId: ProductId; evidence: Evidence } | null {
    const q = this.quoteCards.find(c => sx >= c.x && sy >= c.y && sx <= c.x + c.w && sy <= c.y + c.h)
    return q ? { node: this.data[q.node].id, productId: q.productId, evidence: q.evidence } : null
  }

  /**
   * The link chip under a screen point, as last drawn: the card it names (`id`, at the link's far end, off the map), the
   * card its line leaves (`near`) and whether it is a "+1 link" stub; null when no chip is there. A click on a chip goes
   * to the card it names; on a stub, to the link in Details.
   */
  pickChip(sx: number, sy: number): { id: string; near: string; src: string; stub: boolean } | null {
    // On a touch screen a chip (or a stub) takes a tap within 44 px of its middle as well as on it.
    const t = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 22 : 0
    const on = (c: (typeof this.chips)[number], m: number) => sx >= Math.min(c.x, c.x + c.w / 2 - m) && sy >= Math.min(c.y, c.y + c.h / 2 - m) && sx <= Math.max(c.x + c.w, c.x + c.w / 2 + m) && sy <= Math.max(c.y + c.h, c.y + c.h / 2 + m)
    // A tap on a card's words is theirs, not a stub's hit area reaching over them ("1 more quote" beside "Retry send…" at
    // 320 with the sheet open), unless it is on a stub's painted pill.
    const inside = (r: [number, number, number, number]) => sx >= r[0] && sy >= r[1] && sx <= r[0] + r[2] && sy <= r[1] + r[3]
    if (this.words.some(inside) && !this.pills.some(inside) && !this.chips.some(c => !c.stub && on(c, 0))) return null
    const c = this.chips.find(c => on(c, 0)) ?? this.chips.find(c => on(c, t))
    return c ? { id: c.id, near: c.near, src: c.src, stub: c.stub } : null
  }

  /** The id of the item whose "N quotes in the details panel" line is under a screen point; null when none is. */
  pickMore(sx: number, sy: number): string | null {
    const m = this.moreLines.find(({ box: [x, y, w, h] }) => sx >= x && sy >= y && sx <= x + w && sy <= y + h)
    return m ? this.data[m.node].id : null
  }

  /** Screen rects of the "N quotes in the details panel" lines drawn, and their items, for tests. */
  moreRects(): { id: string; box: [number, number, number, number] }[] {
    return this.moreLines.map(m => ({ id: this.data[m.node].id, box: m.box }))
  }

  /** Screen rects of the link chips drawn and the card each names, for tests. */
  chipRects(): { id: string; box: [number, number, number, number] }[] {
    return this.chips.map(c => ({ id: c.id, box: [c.x, c.y, c.w, c.h] }))
  }

  /** Where the pointer is over the map (CSS px), or null once it leaves: a quote card under it is drawn lit. */
  private pointer: [number, number] | null = null

  /** Moves the pointer (null: it left the map); returns whether the quote under it changed, so the map is drawn again. */
  pointAt(sx: number | null, sy = 0): boolean {
    const under = () => (this.pointer ? this.quoteCards.findIndex(c => this.pointer![0] >= c.x && this.pointer![1] >= c.y && this.pointer![0] <= c.x + c.w && this.pointer![1] <= c.y + c.h) : -1)
    const before = under()
    this.pointer = sx == null ? null : [sx, sy]
    return under() !== before
  }

  /** Screen rects of the quote cards drawn inside a node, for tests. */
  quoteRects(id: string): [number, number, number, number][] {
    const i = this.tree.byId.get(id)
    return this.quoteCards.filter(c => c.node === i).map(c => [c.x, c.y, c.w, c.h])
  }

  /** Deepest drawn node under a screen point: a card on screen with its name is one you can click. */
  pick(sx: number, sy: number): number {
    // A tall item (tallItem) reaches below the cards holding it: the part of it past them is still it.
    if (this.tall) {
      const [x, y, w, h] = this.screenRect(this.tall.node)
      if (sx >= x && sy >= y && sx <= x + w && sy <= y + h) return this.tall.node
    }
    let cur = 0
    for (;;) {
      if (this.innerShown(cur) <= 0) return cur
      let next = -1
      for (const c of this.tree.children[cur]) {
        const [x, y, w, h] = this.screenRect(c)
        if (sx >= x && sy >= y && sx <= x + w && sy <= y + h) { next = c; break }
      }
      if (next < 0) return cur
      cur = next
    }
  }

  /**
   * The screen point the user's zoom is about, set by the page: the pointer a wheel turns at, a pinch's centre; null
   * (the view's centre) after a drag, a key or a go-to. The place follows the branch under it (findHere).
   */
  anchor: [number, number] | null = null

  /**
   * The zoom the place was last found or set at (findHere). The page sets it with the place when a go-to rests on its
   * landing, and after it lays the map out again under the view (main.ts useBuild).
   */
  hereZ = NaN

  /** The deepest the place has been since the zoom last changed or the page last set it (findHere, setPlace). */
  private panDepth = 0

  /**
   * The page sets the place (a go-to flying or resting where it landed): a drag from here goes no deeper than it
   * (findHere). Before, the depth kept was the deepest card the renderer itself had found on the landing's first frame:
   * at 320 Harbor's landing kept 4, and a flick named an item two levels under Harbor.
   */
  setPlace(here: number[], kept = false) { this.here = here; this.panDepth = here.length; this.placeSet = true; this.placeKept = kept }
  /** The page set the place for the coming frame (setPlace). */
  private placeSet = false
  /** The place set is where a move came to rest (main.ts settle): drawn as it is, not found again from it. */
  private placeKept = false

  /** How far the view is past card i's landing zoom (a ratio), set by the page on a desktop map only (logic.ts findPlace). */
  landed: ((i: number) => number) | null = null

  /**
   * The deepest card that fills the view, and those holding it (logic.ts findPlace), followed under the zoom's anchor.
   * Only a zoom moves the place: a view moved at the same zoom (a drag, its glide, a step to a card) keeps it while any
   * of its card is on the map, and else goes no deeper than it was (a product dragged off the portfolio's map never
   * makes its neighbour the place).
   */
  private findHere(): number[] {
    const W = this.cam.w, H = this.cam.h, t = this.tree, set = this.placeSet
    this.placeSet = false
    if (set && this.placeKept) { this.hereZ = this.cam.z; return this.here }
    // After a drag a product or a column is named; an epic or an item only over half the stage (logic.ts pannedPlace),
    // unless it is the place already (1920, an item at its ceiling held a notch and the place went back up to its epic).
    const was = this.here
    const kinds: PannedKinds = { card: i => !t.nodes[i].cell && t.nodes[i].kind !== 'product' && !was.includes(i), column: this.landed ? i => !!t.nodes[i].cell : undefined }
    const pan = Math.abs(Math.log(this.cam.z / this.hereZ)) < 1e-6
    // How deep the place was before the view was moved at this zoom: a drag that took it to the portfolio may go back in so far.
    this.panDepth = pan ? Math.max(this.panDepth, this.here.length) : 0
    // A drag keeps the place while it covers PLACE_KEPT of the stage; under that (Trailhead named with 40 px of it shown)
    // the place falls to the deepest card holding it that does, and is found from there.
    let held = this.here
    const seen = (i: number) => { const [x, y, w, h] = this.screenRect(i); return (Math.max(0, Math.min(x + w, W) - Math.max(x, 0)) * Math.max(0, Math.min(y + h, H) - Math.max(y, 0))) / (W * H) }
    while (pan && held.length > 1) {
      if (seen(held.at(-1)!) >= PLACE_KEPT) break
      held = held.slice(0, -1)
    }
    // A drag (no zoom anchor) leaves the place to a card beside it that the picture shows more of: over five points more of the stage, or
    // as much (within five) with more of its cards in view (1440, a long drag off Later: Ledgerly 34%, Harbor 33% and
    // only its empty body, the place still Harbor while Ledgerly's cards were the ones read).
    if (pan && !this.anchor && held.length > 1) {
      const me = held.at(-1)!, kids = (i: number) => this.tree.children[i].reduce((s, c) => s + seen(c), 0)
      const rival = this.tree.children[held.at(-2)!].filter(c => c !== me).reduce((b, c) => (b < 0 || seen(c) > seen(b) ? c : b), -1)
      if (rival > 0 && (seen(rival) > seen(me) + 0.05 || (seen(rival) >= seen(me) - 0.05 && kids(rival) > kids(me) + 0.05))) {
        const map = { rect: (i: number) => this.screenRect(i) as Rect, children: (i: number) => this.tree.children[i] }
        return pannedPlace(map, W, H, [...held.slice(0, -1), rival], Math.max(this.panDepth, held.length), kinds)
      }
    }
    // A place kept by a drag where one of its columns now fills the stage (1440 Trailhead with only This week showing) is
    // that column (logic.ts COLUMN_FILLS); never on the frame the page set the place, and only on a desktop map: a map read
    // by width keeps a product's landing the place under a drag down its columns (320, Harbor; round nine K1).
    if (pan && held === this.here && held.length > 1) {
      const col = set || !this.landed ? -1 : this.tree.children[held.at(-1)!].find(c => !!this.tree.nodes[c].cell && seen(c) > COLUMN_FILLS) ?? -1
      return col > 0 ? [...held, col] : held
    }
    const clearW = Math.max(...clearAreas(W, H, this.avoid).map(a => a[2]))
    const map = { rect: (i: number) => this.screenRect(i) as Rect, children: (i: number) => this.tree.children[i], landed: this.landed ?? undefined }
    const found = findPlace(map, W, H, this.anchor ?? [W / 2, H / 2], clearW, held)
    // The place a drag left falls to a card still holding the view, then goes on into the one card the picture shows (logic.ts pannedPlace).
    if (pan) return pannedPlace(map, W, H, found.slice(0, this.panDepth), this.panDepth, kinds)
    this.hereZ = this.cam.z
    return found
  }

  /** Marks what the selection is tied to: it, its ancestors and descendants, and both ends of its links with theirs. */
  private relate() {
    if (this.relatedFor === this.selected) return
    this.relatedFor = this.selected
    if (this.lit) { this.related = this.litMark(); return }
    if (this.selected <= 0) { this.related = null; return }
    const t = this.tree, sel = this.selected
    const mark = new Uint8Array(t.size)
    const up = (i: number) => { for (let a = i; a >= 0; a = t.parent[a]) mark[a] = 1 }
    const inside = (i: number) => i === sel || t.isAncestor(sel, i) || t.isAncestor(i, sel)
    // An epic drawn in several horizons is one epic: selecting one of its cards keeps the others lit.
    const twin = this.data[sel].kind === 'epic' ? itemCard(this.data[sel]) : null
    const twins = twin ? this.data.flatMap((d, i) => (d.kind === 'epic' && itemCard(d) === twin ? [i] : [])) : [sel]
    for (let i = 1; i < t.size; i++) if (twins.some(w => i === w || t.isAncestor(w, i))) mark[i] = 1
    for (const w of twins) up(w)
    for (let k = 0; k < t.rels.length; k += 2) {
      const s = t.rels[k], e = t.rels[k + 1]
      if (inside(s) || inside(e)) { up(s); up(e) }
    }
    this.related = mark
  }

  /** Whether card i is one the footprint lights: by its own id, or as a copy of a lit epic. */
  private isLit(i: number): boolean {
    const d = this.data[i]
    return !!this.lit && i > 0 && (this.lit.has(d.id) || this.lit.has(itemCard(d) ?? ''))
  }

  /** The lit cards, every card holding one and every card inside one: the rest dims. */
  private litMark(): Uint8Array {
    const t = this.tree, mark = new Uint8Array(t.size)
    for (let i = 1; i < t.size; i++) {
      if (!this.isLit(i)) continue
      for (let a = i; a >= 0; a = t.parent[a]) mark[a] = 1
    }
    for (let i = 1; i < t.size; i++) if (!mark[i]) for (let a = t.parent[i]; a > 0; a = t.parent[a]) if (this.isLit(a)) { mark[i] = 1; break }
    return mark
  }

  // ----- text -----

  private width(text: string, bold: Face): number {
    const key = `${faceOf(bold)}|${text}`
    let w = this.widths.get(key)
    if (w == null) {
      this.measureCtx.font = faceFont(faceOf(bold), FONT_PX)
      w = this.measureCtx.measureText(text).width
      this.widths.set(key, w)
    }
    return w
  }

  /** Greedy wrap to `maxLines`, the last line ending in an ellipsis when the text runs over. `wrap` and `size` in local units. */
  private wrap(text: string, size: number, bold: Face, wrap: number, maxLines: number): string[] {
    const limit = (wrap * FONT_PX) / size
    // A separator dot stays with the word before it and a count ("1 of 3") is one word, and where the line breaks after
    // the dot the dot goes: "can trust" then "1 of 3", never a line opening or ending on "·" ("Planning call, 24 Nov ·"
    // over "line 5") or a count split over two lines.
    const words: string[] = []
    for (const w of text.split(/\s+/).filter(Boolean)) {
      const n = words.length
      // A citation's "line 5" (or "lines 3 to 5") is one word too: never "line" at a line's end and "5" on the next.
      if (n && (w === '·' || (/^\d+$/.test(w) && /(^\d+ of|(^| )lines?|^lines \d+ to)$/.test(words[n - 1])))) words[n - 1] += ` ${w}`
      else if (n && w === 'to' && /^lines \d+$/.test(words[n - 1])) words[n - 1] += ' to'
      else if (n && w === 'of' && /^\d+$/.test(words[n - 1])) words[n - 1] += ' of'
      else words.push(w)
    }
    // A word longer than the line breaks after its hyphens ("Internationalization-/and-localization-/pipeline"), and a
    // piece still longer breaks where the line ends, with a hyphen (layout.ts hyphenParts; 1440 Atlas Payments' 79 px
    // cards cut "Reconci…" and "currenc…"): its pieces join with no space. Only a line too narrow for three letters cuts.
    const parts: [string, string][] = []
    const fits = (s: string) => this.width(s, bold) <= limit
    for (const w of words) {
      const bits = (w.includes('-') && !fits(w) ? w.split(/(?<=-)(?=.)/) : [w]).flatMap(b => (fits(b) ? [b] : hyphenParts(b, fits)))
      bits.forEach((b, n) => parts.push([n ? '' : ' ', b]))
    }
    const lines: string[] = []
    let cur = '', over = false
    for (const [glue, w] of parts) {
      const next = cur ? `${cur}${glue}${w}` : w
      if (this.width(next, bold) <= limit || !cur) { cur = next; continue }
      lines.push(cur); cur = w
      if (lines.length === maxLines) { cur = ''; over = true; break }
    }
    if (cur) lines.push(cur)
    for (let k = 0; k < lines.length - 1; k++) lines[k] = lines[k].replace(/ ·$/, '')
    const out = lines
    if (over && out.length) {
      // The "…" takes whole words off the line's end ("after killing…", never "after killing th…"); only a line that is one
      // word too wide for it is cut inside that word.
      let last = out[out.length - 1]
      while (/\s/.test(last) && this.width(`${last}…`, bold) > limit) last = last.replace(/\s+\S+$/, '').replace(/ ·$/, '')
      while (last.length > 1 && this.width(`${last}…`, bold) > limit) last = last.slice(0, -1).trimEnd()
      out[out.length - 1] = `${last}…`
    }
    // A single word longer than the line is cut, not left to run over the card.
    return out.map(l => { while (l.length > 1 && this.width(l, bold) > limit) l = l.slice(0, -2) + '…'; return l })
  }

  /** How many lines `text` wraps to at `size` in `room` units (bold off). */
  private fitsLines(text: string, size: number, room: number): number {
    return this.wrap(text, size, false, room, 99).length
  }

  /**
   * The size every horizon column of `product` draws its goal at, in their bands `band` units tall: for each, the
   * largest size up to `top` its goal fits whole at, on one line or, where the band holds two at its floor `fl` or
   * more, two; then the smallest of those, never under `fl`. So sibling columns' goals read at one size.
   */
  private bandGoal(product: number, top: number, fl: number, band: number): number {
    const key = `${product}|${top}|${fl}|${band}`
    if (this.goalMemo.frame === this.frameNo && this.goalMemo.key === key) return this.goalMemo.size
    const two = twoLineGoal(band, goalPad(fl))
    let size = top
    for (const c of this.tree.children[product]) {
      const d = this.data[c]
      if (d.kind !== 'horizon' || !d.goal) continue
      const room = cardSize(this.tree, c)[0] - 18
      // One line, as large as fits; or two, the largest size in quarter units its goal wraps whole into: whichever is larger.
      let s = Math.min(top, (room * FONT_PX) / Math.max(1, this.width(d.goal, false)))
      for (let t = Math.floor(Math.min(top, two) * 4) / 4; t > s && t >= fl; t -= 0.25) if (this.fitsLines(d.goal, t, room) <= 2) { s = t; break }
      size = Math.min(size, Math.max(fl, s))
    }
    size = Math.max(fl, Math.floor(size * 4) / 4)
    this.goalMemo = { frame: this.frameNo, key, size }
    return size
  }

  /**
   * The first of `notes` that fits one line `room` units wide, at `size` or shrunk toward `least` (each at the largest
   * size that fits), and that size; the last note at `least` when none fits.
   */
  private fitLine(notes: string[], bold: boolean, size: number, least: number, room: number): [string, number] {
    for (const note of notes) {
      const s = Math.min(size, (room * FONT_PX) / Math.max(1, this.width(note, bold)))
      if (s >= least - 1e-9) return [note, Math.floor(s * 4) / 4 >= least ? Math.floor(s * 4) / 4 : s]
    }
    return [notes[notes.length - 1], least]
  }

  /**
   * Draws a text at local offset (lx, ly) of a card, sized in the card's local units (a card is 240 x 150).
   * Returns the lines it used. A label under its role's floor (floorOf) is not drawn; at rest one is drawn whole or not at all.
   */
  private text(i: number, role: string, str: string, o: Box & { size: number; color: number; lx: number; ly: number; wrap: number; maxLines?: number; bold?: boolean; face?: 'serif' | 'mono'; right?: boolean; upTo?: number; lead?: number; whole?: boolean; breaks?: boolean; slot?: string }): number {
    if (!str) return 0
    const key = `${i}|${role}${o.slot ?? ''}`
    const bold: Face = o.face ?? !!o.bold, maxLines = o.maxLines ?? 1
    // A secondary line with room to spare (up to `upTo` local units) grows to its floor rather than vanish under it.
    const size = o.upTo && o.size * o.k < floorOf(role) ? Math.min(o.upTo, Math.ceil((floorOf(role) / o.k) * 4) / 4) : o.size
    const sig = `${str}|${size}|${Math.round(o.wrap)}|${maxLines}|${bold}`
    let l = this.labels.get(key)
    if (!l || l.sig !== sig) {
      // `breaks`: lines given, split at each newline, not wrapped.
      const lines = o.breaks ? str.split('\n') : this.wrap(str, size, bold, o.wrap, maxLines)
      if (!l) {
        const t = new BitmapText({ text: '', style: { fontFamily: BITMAP[faceOf(bold)], fontSize: FONT_PX, fill: 0xffffff, lineHeight: FONT_PX * 1.2, align: o.right ? 'right' : 'left' } })
        t.visible = false
        this.texts.addChild(t)
        t.label = role
        this.labelNode.set(t, i)
        l = { t, sig, lines: lines.length }
        this.labels.set(key, l)
      }
      l.t.text = lines.join('\n')
      l.sig = sig; l.lines = lines.length
    }
    const px = size * o.k
    if (px < floorOf(role)) return l.lines
    // `whole`: a text its room would cut short ("Expl… payo…") is not drawn at all.
    if (o.whole && l.t.text.includes('…') && !str.includes('…')) return l.lines
    const a = this.settle(o.alpha)
    if (a <= 0.01) return l.lines
    const x = o.x + o.lx * o.k, y = o.y + o.ly * o.k
    const tw = (Math.max(...l.t.text.split('\n').map(s => this.width(s, bold))) * px) / FONT_PX
    const left = o.right ? x - tw : x, box: [number, number, number, number] = [left, y, tw, l.lines * px * 1.2]
    // A name's box holds the icon before it (`lead` units): the two are drawn together or not at all.
    const lead = (o.lead ?? 0) * o.k, whole: [number, number, number, number] = [left - lead, y, tw + lead, box[3]]
    if (role !== 'chip') {
      // Words cut by the map's edge are not drawn: "ark theme at" at the left edge, half a goal under the top bar, read as noise.
      if (whole[0] < -1 || whole[1] < -1 || whole[0] + whole[2] > this.cam.w + 1 || whole[1] + whole[3] > this.cam.h + 1) return l.lines
      // Nor words the minimap, the map buttons or a sheet lie over: no name reads half hidden under Fit. A card's name the
      // minimap lies over is drawn, and the minimap fades while it does (faded), with every word under it (1920 Sync:
      // "Stop the white flash…" was a nameless card under it).
      const name = role === 'title' || role === 'otitle' || role === 'htitle'
      const under = (r: [number, number, number, number]) => !!this.fade && r.every((v, k) => Math.abs(v - this.fade![k]) < 0.5)
      if (name && this.fade && overlap(whole, this.fade)) this.fading = true
      if (this.avoid.some(r => overlap(whole, r) && !(under(r) && (name || this.faded)))) return l.lines
      // Nor words a phone column's stuck line lies over (header).
      if (this.stuck && overlap(whole, this.stuck.r)) return l.lines
      // Nor words past the part of a cut card that shows: a name never spills from a sliver onto the card below.
      if (o.clip && (whole[0] < o.clip[0] - 1 || whole[1] < o.clip[1] - 1 || whole[0] + whole[2] > o.clip[0] + o.clip[2] + 1 || whole[1] + whole[3] > o.clip[1] + o.clip[3] + 1)) return l.lines
    }
    if (role !== 'chip') this.words.push(box)
    if (role === 'foot') this.footOf.set(i, box)
    if (role === 'title') {
      const lines = l.t.text.split('\n').map((s, j): [number, number, number, number] => {
        const lw = (this.width(s, bold) * px) / FONT_PX, at = o.right ? x - lw : x
        return j ? [at, y + j * px * 1.2, lw, px * 1.2] : [at - lead, y, lw + lead, px * 1.2]
      })
      this.nameOf.set(i, { box, lines })
    }
    const t = l.t
    t.tint = o.color
    t.alpha = a
    t.scale.set(px / FONT_PX)
    t.anchor.set(o.right ? 1 : 0, 0)
    t.position.set(x, y)
    t.visible = true
    this.shown.push(t)
    return l.lines
  }

  /** Where card `id`'s own icon (beside its name: a lock while it is blocked) was drawn on the last frame, in stage px; null where none was (ui/unlock.ts). */
  iconRect(id: string): [number, number, number, number] | null {
    const i = this.tree.byId.get(id)
    if (i == null) return null
    for (const role of ['icon', 'oicon', 'hicon', 'sicon', 'peek']) {
      const s = this.iconSprites.get(`${i}|${role}`)
      if (s && this.shown.includes(s)) return [s.x, s.y, s.width, s.height]
    }
    return null
  }

  /** Draws a glyph `size` local units square at (lx, ly) of a card. */
  private icon(i: number, role: string, glyph: Glyph, color: number, o: Box & { lx: number; ly: number; size: number }) {
    const px = o.size * o.k
    const a = this.settle(o.alpha)
    if (px < ICON_PX || a <= 0.01) return
    // A card's icon a phone column's stuck line lies over is not drawn over it (320 Later: a lock sat on "Later").
    if (this.stuck && overlap([o.x + o.lx * o.k, o.y + o.ly * o.k, px, px], this.stuck.r)) return
    const key = `${i}|${role}`
    let s = this.iconSprites.get(key)
    if (!s) { s = new Sprite(this.glyphTex.get(glyph)); this.icons.addChild(s); this.iconSprites.set(key, s) }
    s.texture = this.glyphTex.get(glyph)!
    s.position.set(o.x + o.lx * o.k, o.y + o.ly * o.k)
    s.width = s.height = px
    // A product's own symbol is always its accent: it says which product, never its state (its foot says blocked).
    s.tint = isSymbol(glyph) ? this.data[i].mark?.accent ?? color : color
    s.alpha = a * (o.dim ? 0.6 : 1)
    s.visible = true
    this.shown.push(s)
  }

  /**
   * Whether card i holds the place (findHere's, or the page's) without being it: drawn open only as the frame around it.
   * The card the page says is the place never is (a 320 program product landed with its week filling the map was named
   * only in a 13 px strip, its count and new material gone, while the crumbs and the sheet named the product).
   */
  private frame(i: number) { return i !== this.place && ((this.here.includes(i) && this.here.at(-1) !== i) || (this.place > 0 && this.tree.isAncestor(i, this.place))) }

  /** Whether card i's text in `role` was drawn this frame. */
  private shows(i: number, role: string) { return !!this.labels.get(`${i}|${role}`)?.t.visible }

  /** A strength for words: as given while the view moves; at rest, full or nothing, so no text settles faint. */
  private settle(a: number) { return this.resting ? (a >= 0.5 ? 1 : 0) : a }

  /** Labels drawn this frame with their on-screen size and strength, for tests. */
  shownText(): { text: string; px: number; alpha: number; floor: number; role: string; id: string; box: [number, number, number, number] }[] {
    return this.shown.filter((t): t is BitmapText => t instanceof BitmapText).map(t => { const b = t.getBounds(); return { text: t.text, px: t.scale.y * FONT_PX, alpha: t.alpha, floor: floorOf(t.label), role: t.label, id: this.data[this.labelNode.get(t) ?? 0]?.id ?? '', box: [b.x, b.y, b.width, b.height] } })
  }

  // ----- drawing -----

  private tone(d: NodeData): number { return COLORS[d.tone] }

  private glyph(d: NodeData): Glyph {
    switch (d.kind) {
      case 'product': return d.mark ? `sym${d.mark.symbol}` : 'product'
      case 'root': return 'product'
      case 'horizon': return d.tone === 'quarter' ? 'quarter' : (d.horizon as Glyph | null) ?? 'later'
      case 'done': return 'done'
      case 'epic': return d.sub === 'done' ? 'done' : d.blockers ? 'blocked' : 'epic'
      case 'item': return d.sub === 'done' ? 'done' : d.blockers ? 'blocked' : 'item'
    }
  }

  /** Takes the cards drawn last off the map: their words, icons, bodies and what was recorded of them. */
  private clearCards() {
    for (const t of this.shown) t.visible = false
    this.shown = []
    this.quoteCards = []
    this.cards = []
    this.frames = []
    this.bands = []
    this.moreLines = []
    this.words = []
    this.footOf.clear()
    this.nameOf.clear()
    this.bars = []
    this.strips = []
    this.halos = []
    this.stuck = null
    this.sums = []
    this.bodies.clear()
    // Whether a name lies under the minimap is the drawn cards' alone: a first pass's larger name that the second pass
    // (draw) shrank clear of it does not leave the minimap faded.
    this.fading = false
  }

  /**
   * The place's names as this frame drew them, at the strength a name reads (alpha over half, as settle() keeps at
   * rest): `own`, the least of its own (else `cap`), and `cap`, the least of that and the largest name of a card inside
   * it. Infinity where it drew none.
   */
  private drawnPlaceNames(): { cap: number; own: number } {
    const P = this.place
    if (P <= 0) return { cap: Infinity, own: Infinity }
    let own = Infinity, kids = -Infinity
    for (const t of this.shown) {
      if (!(t instanceof BitmapText) || t.alpha <= 0.5 || (t.label !== 'title' && t.label !== 'otitle' && t.label !== 'htitle')) continue
      const i = this.labelNode.get(t) ?? 0, px = t.scale.y * FONT_PX
      if (i === P) own = Math.min(own, px)
      else if (this.tree.parent[i] === P) kids = Math.max(kids, px)
    }
    const cap = Math.min(own, kids === -Infinity ? Infinity : kids)
    return { cap, own: own < Infinity ? own : cap }
  }

  /**
   * Renders one frame at time `now`. Returns whether another frame is needed: this frame was drawn in motion, so the frame
   * where the view comes to rest is drawn too (its words full or absent). A fading glow asks for its own frames (glowDue).
   */
  draw(now: number): boolean {
    this.frameNo++
    this.now = now
    this.resting = this.cam.settled
    this.clearCards()
    this.lines.clear(); this.marks.clear()
    this.here = this.findHere()
    this.place = this.placeOf()
    const was = this.tall?.node ?? -1
    this.tall = null
    this.tall = this.tallItem(was)
    this.placeCap = this.placeOwn = Infinity
    this.sumCap = Infinity
    this.placeCap = this.findPlaceCap()
    if (this.placeOwn === Infinity) this.placeOwn = this.placeCap
    this.relate()
    this.drawGrid()
    this.atlasDrawn = []
    this.drawAtlas()
    // Each changed card glows where it is drawn: itself, or the card that holds it at this zoom.
    this.glow.clear()
    for (const [id, t0] of this.flashes) {
      const f = 1 - (now - t0) / FLASH_MS
      const i = this.tree.byId.get(id)
      if (f <= 0 || i == null) { this.flashes.delete(id); continue }
      const at = this.rep(i)
      if (at > 0) this.glow.set(at, Math.max(this.glow.get(at) ?? 0, f))
    }
    // Each change not yet looked at marks where it is drawn; selecting the card or going into it is looking at it.
    this.markAt.clear(); this.markDrawn.clear()
    for (const id of this.unseen) {
      const i = this.tree.byId.get(id)
      if (i == null || i === this.selected || i === this.place || this.here.includes(i)) { this.unseen.delete(id); continue }
      const at = this.rep(i)
      if (at > 0) this.markAt.add(at)
    }
    this.drawChildren(0, 1)
    // The caps are read from the place's names before they are drawn (findPlaceCap); where the names it drew are smaller
    // (a name shrunk to fit its card, an epic opening to its band, a face handing over to another), the cards are drawn
    // again under those: a neighbour is never named larger than the place on any frame (1920 This month's "Search that
    // finds things" at 34 px beside This week's 19.5 px names, mid-wheel). The place's own names do not read the caps,
    // so the second pass draws them as the first did.
    const drawn = this.drawnPlaceNames()
    // On a desktop the closed epics' summaries on the map share one size, the least any drew at (1440 This week: 12.6 px
    // in This week, 14.9 px in This month beside it); drawn again at it.
    const sums = this.cam.w >= NARROW_W * 1.2 ? this.sums : [], least = Math.min(...sums)
    if (drawn.cap < this.placeCap - 0.05 || drawn.own < this.placeOwn - 0.05 || Math.max(...sums) - least > 0.05) {
      this.frameNo++
      this.placeCap = Math.min(this.placeCap, drawn.cap)
      this.placeOwn = Math.min(this.placeOwn, drawn.own)
      if (sums.length) this.sumCap = least
      this.clearCards()
      this.drawChildren(0, 1)
    }
    this.drawTimeline()
    this.drawSpreads()
    this.drawElsewhere()
    const chips = this.drawEdges()
    this.drawMarks()
    // Chips last: over the selection ring, so a ring never runs through a chip's words.
    this.drawChips(chips)
    // Every word under the minimap is drawn on the frame after a name there faded it (and dropped once none is).
    const flip = this.faded !== this.fading
    this.faded = this.fading
    this.fading = false
    this.lastDrew = now
    this.glowNext = this.resting && this.frameCost >= SLOW_FRAME_MS ? now + this.frameCost * GLOW_SPACING : now
    return !this.resting || flip
  }

  /**
   * The world grid: a chart's coordinate lines anchored to the map, so a pan or a zoom reads as moving over ground. Two
   * grids a factor of four apart; the finer fades in as it grows into the coarser, so the ground never jumps. Hairlines at
   * the edge of seeing, a small cross where the coarse lines meet; one width on screen at every zoom.
   */
  private drawGrid() {
    const g = this.grid
    g.clear()
    const z = this.cam.z, lv = Math.log(z) / Math.log(4), f = lv - Math.floor(lv)
    const s = 40 * Math.pow(4, f)
    const ox = this.cam.w / 2 - this.cam.x * z, oy = this.cam.h / 2 - this.cam.y * z
    const W = this.cam.w, H = this.cam.h
    for (const [sp, a, cross] of [[s, 0.035 * f, 0], [s * 4, 0.06, 3]] as const) {
      if (a < 0.006) continue
      const x0 = ((ox % sp) + sp) % sp, y0 = ((oy % sp) + sp) % sp
      for (let x = x0; x < W; x += sp) g.rect(Math.round(x), 0, 1, H)
      for (let y = y0; y < H; y += sp) g.rect(0, Math.round(y), W, 1)
      g.fill({ color: COLORS.grid, alpha: a })
      if (!cross) continue
      for (let y = y0; y < H; y += sp) for (let x = x0; x < W; x += sp) g.rect(Math.round(x) - cross, Math.round(y), 2 * cross + 1, 1).rect(Math.round(x), Math.round(y) - cross, 1, 2 * cross + 1)
      g.fill({ color: COLORS.grid, alpha: 0.2 })
    }
  }

  private drawChildren(parent: number, alpha: number) {
    const t = parent === 0 ? 1 : this.innerShown(parent)
    const diag = Math.hypot(this.cam.w, this.cam.h)
    const tall = this.tall ? this.screenRect(this.tall.node) : null
    for (const c of this.tree.children[parent]) {
      if (!this.onScreen(c, 4)) continue
      if (tall && c !== this.tall!.node && !this.tree.isAncestor(c, this.tall!.node) && overlap(this.screenRect(c), tall)) continue
      // An opening container's children arrive as a wave outward from where the zoom is aimed.
      let r = t
      if (t < 1) {
        const [x, y, w, h] = this.screenRect(c)
        const d = Math.hypot(x + w / 2 - this.cam.focusX, y + h / 2 - this.cam.focusY) / diag
        r = Math.min(1, Math.max(0, t * 1.8 - d * 0.8))
      }
      this.drawCard(c, alpha * r)
    }
  }

  private drawCard(i: number, alpha: number) {
    if (alpha <= 0.01) return
    const [x, y, w, h] = this.screenRect(i)
    const d = this.data[i], tone = this.tone(d)
    const g = this.bodies
    if (w < 2) return
    // A closed card the map's edge leaves too little of to name (pinName) fades: it reads as more beyond the edge, not as a
    // blank box. One with more of it showing is named there at full strength. A product too (1920 Ledgerly's week: 52 px of
    // Harbor Notes down the map's edge, an outline with no word and no symbol).
    let peek = false
    if ((d.kind === 'item' || d.kind === 'epic' || d.kind === 'product') && this.innerShown(i) <= 0.02 && w >= DOT) {
      const [, , sw, sh] = mapPart([x, y, w, h], this.cam.w, this.cam.h)
      if ((sw < w - 0.5 || sh < h - 0.5) && (sw < NAMED_W || sh < NAMED_H || !this.holdsLabel(i, [x, y, w, h]))) { alpha *= PEEK; peek = true }
    }
    const mark = peek ? this.peekSpot([x, y, w, h]) : null
    const tint = peek && !mark
    // Where a column (off a phone) or an epic is the place, what lies beside it in its product recedes to ASIDE: the place
    // reads as the place (1440 Later drew Later and its neighbours at one brightness).
    // One the map's side cuts (1440 This week's Later) recedes further: it reads as the neighbour past the edge.
    const aside = this.asideColumn(i)
    const cutAside = aside && this.asideCut(i)
    // Once, on the outermost card beside the place: its cards draw at its strength, not at it twice over (0.72 squared
    // settled the names of 1920 This month's cut This week epic's items to nothing).
    if (aside && !this.asideColumn(this.tree.parent[i])) alpha *= ASIDE
    this.drawnStamp[i] = this.frameNo
    if (this.innerShown(i) <= 0.02) this.cards.push({ i, r: [x, y, w, h], peek: !peek ? null : tint ? 'tint' : 'icon', aside, cut: cutAside })
    else this.bands.push({ i, r: [x, y, w, headerShare(this.tree, i) * h] })
    // A card not tied to the selection recedes by its surface, edge and shadow; its words keep AA contrast.
    const dimmed = !!this.related && !this.related[i]
    const dim = (dimmed ? DIM : 1) * (cutAside ? ASIDE_CUT / ASIDE : 1)
    const a = alpha * dim
    const kids = this.tree.children[i].length > 0
    if (w < DOT) {
      g.roundRect(x, y, Math.max(w, 2), Math.max(h, 2), Math.min(4, w / 4)).fill({ color: mix(tone, COLORS.raised, kids ? 0.72 : 0.5), alpha: a })
      return
    }
    // Local units: a base card is 240 x 150, a stacked column's row card 240 x 110, a column its own size.
    const [lw, lh] = cardSize(this.tree, i)
    const k = Math.min(w / lw, h / lh), r = corner(k)
    const open = kids ? this.open(i) : 0
    const container = d.kind === 'product' || d.kind === 'horizon' || d.kind === 'done' || kids
    const hot = i === this.hover, sel = i === this.selected
    // No shadow: on the night ground a card is lifted by its surface and its fine edge, not by a smudge under it.
    // A live change lights only the card's edge: it brightens to the ink of names and thickens a little, then eases back
    // over FLASH_MS, never a glow round the card. A card drawn open does not light whole (Mark done would light the
    // product round its column): its tally lights instead (header), and the changed card inside lights on its own.
    const f0 = this.innerShown(i) > 0.02 ? 0 : this.glow.get(i) ?? 0, flash = Math.pow(f0, 0.6)
    if (flash > 0.02) this.halos.push(d.id)
    // A dimmed card's body is still opaque enough to hide what is under it, so its text keeps its own background.
    // A closed product is not a window but a place named on the portfolio (Astra 6.3 review 3, rank 4, proposal A): its
    // symbol, name, goal and status lines on the ground, no surface and no outline. Pointed at or selected, its surface
    // shows under it; as it opens, its surface and edge come in with its band (of three prototypes, kept for what the
    // 13-card grid stopped saying: B, against today's boxes A and an accent rule C).
    const place = d.kind === 'product' ? Math.max(open, hot || sel ? 0.6 : 0) : 1
    // An open container (a product's frame, a column, Done, an open epic) is a tray, not a box: its band and its darker
    // ground set it apart, and its outline goes (Astra 6.3 review 3: too many similar rectangular enclosures). Cards that are
    // acted on, closed, keep their hairline.
    const tray = container && this.innerShown(i) > 0.02 ? 1 - Math.min(1, this.innerShown(i) * 2) : 1
    // At product and epic scale a closed epic or item is words on the ground, as a closed product is on the portfolio: no
    // surface, no outline, until the pointer is on it or it is selected (Astra 6.3 review 3, barrier 3: a collection of
    // miniature application windows). A closed column or Done keeps its band, without an outline.
    const work = d.kind === 'epic' || d.kind === 'item' || d.kind === 'horizon' || d.kind === 'done'
    const lit = hot || sel || flash > 0.02
    const fillA = (d.kind === 'epic' || d.kind === 'item') && !this.isPlace(i) ? Math.max(open, lit ? 0.6 : 0) : place
    const strokeA = work && open < 0.02 && !this.isPlace(i) ? (lit ? 1 : 0) : place * tray
    g.roundRect(x, y, w, h, r).fill({ color: cardFill(tone, { container, open, hot }), alpha: alpha * (dimmed ? 0.5 : 1) * fillA })
    if (tint) return
    // The edge reads at 3:1 against the tray the card sits in; it comes in faster than the card as a level opens.
    // A selected card keeps its own edge: its ring outside says it is selected, without a second white outline.
    const edge = mix(hot ? mix(edgeColor(tone), COLORS.title, 0.55) : edgeColor(tone), COLORS.fresh, flash)
    // A frame round the place as wide as the map draws no edge: its hairlines would cross the whole view; a narrower one a
    // muted 1 px edge, so no bright rule of the epic holding an item runs beside the item.
    const framed = this.frame(i)
    // Chips keep off an open card's edge only where it is painted (this.frames): a frame as wide as the map draws none, and
    // its four strips would wall off a 320 item's empty gutter ("blocks: Merge edits…" fell back to "+1 link").
    const edged = !(framed && x <= 0 && x + w >= this.cam.w)
    if (edged && this.innerShown(i) > 0.02) this.frames.push([x - 3, y - 3, w + 6, 6], [x - 3, y + h - 3, w + 6, 6], [x - 3, y - 3, 6, h + 6], [x + w - 3, y - 3, 6, h + 6])
    // Drawn lines, not borders: a hairline at any zoom, a little firmer on a container, plus up to 1 px while lit.
    if (edged && strokeA + flash > 0.01) g.roundRect(x, y, w, h, r).stroke({ width: (framed ? 1 : Math.max(1, Math.min(container ? 1.4 : 1.2, 0.8 * k))) + flash, color: edge, alpha: Math.min(1, alpha * 1.6) * dim * (framed ? 0.45 : 1) * Math.min(1, strokeA + flash) })
    // A change you have not looked at yet: a small bright dot on the card's top right corner, as the edge's light fades,
    // until you select the card or go into it (unseen). On the card that holds it where it is not drawn itself.
    if (edged && this.markAt.has(i) && flash < 0.98) {
      const m = r * (1 - Math.SQRT1_2), cx = x + w - m, cy = y + m
      g.circle(cx, cy, MARK_PX + 1.5).fill({ color: COLORS.stage, alpha: alpha * (1 - flash) }).circle(cx, cy, MARK_PX).fill({ color: COLORS.fresh, alpha: alpha * (1 - flash) })
      if (flash < 0.5) this.markDrawn.add(d.id)
    }
    const o = { k, x, y, alpha, dim: dimmed || cutAside }
    // A container's face hands its name to the header band; past itemOpenAt on screen an item's face hands over to
    // its open face (summary and quotes). Each handoff passes through nothing: the one side fades out before the other
    // fades in, so two names are never legible at once; at rest it snaps to one side.
    const snap = (v: number) => (this.resting ? (v >= 0.5 ? 1 : 0) : v)
    // At rest the name is on the band exactly when the inside is drawn (innerShown): a container kept closed because its
    // cards could not be named keeps its name on its face.
    const head = this.resting ? (kids ? this.innerShown(i) : 0) : smooth(HAND_A, HAND_B, open)
    const [oa, ob] = itemOpenAt(this.cam.w)
    const deep = container ? 0 : snap(smooth(oa, ob, w))
    // The open face takes over only where it can be laid out; otherwise the closed face stays, so a selected item
    // is never a blank card.
    const opened = deep > 0.01 && this.openFace(i, d, tone, { ...o, alpha: alpha * fadeIn(deep) })
    const faceA = fadeOut(head) * (opened ? fadeOut(deep) : 1)
    if (faceA > 0.01) {
      // A card the map's edge cuts lays its face out in its clear part: its name wraps to what shows of it
      // rather than leave a large blank box; only a part too small for the name whole stays bare.
      // An item or epic the map's foot alone cuts keeps its whole card's face (its name's size, icon and lines where they
      // are), the map's foot hiding the rest: 320 Harbor's "Move Export into the note menu" was a 13 px label, 390's
      // "Keyboard shortcuts in the desktop build" lost its icon and moved left.
      const [mx, my, mw, mh] = mapPart([x, y, w, h], this.cam.w, this.cam.h)
      const foot = (d.kind === 'item' || d.kind === 'epic' || d.kind === 'product') && mh > 0 && mx <= x + 0.5 && my <= y + 0.5 && mw >= w - 0.5 && mh < h - 0.5
      const part = this.facePart(i, foot)
      if (part) this.face(i, d, tone, { ...o, k: part.k, x: part.x, y: part.y, alpha: alpha * faceA, clip: foot ? [mx, my, mw, mh] : [part.x, part.y, part.lw * part.k, part.lh * part.k] }, part.lw, part.lh, part.p)
      if (!['title', 'tsticky', 'otitle'].some(r => this.shows(i, r))) this.pinName(i, 'tsticky', [x, y, w, h], { alpha: alpha * faceA, dim: dimmed || cutAside })
    }
    // At the strength the card would have unfaded: a faint icon would settle to nothing at rest.
    if (mark) this.icon(i, 'peek', this.glyph(d), d.blockers ? COLORS.warn : iconColor(tone), { k: 1, x: mark[0], y: mark[1], lx: 0, ly: 0, size: PEEK_ICON_PX, alpha: alpha / PEEK, dim: dimmed || cutAside })
    const inner = this.innerShown(i)
    if (inner > 0.02) {
      // An open card's rings go under its children: no ring line runs across a card inside it.
      if (i === this.hover && i !== this.selected) this.ringMark(g, i, 'hover')
      if (this.selected > 0 && (i === this.selected || this.rep(this.selected) === i)) this.ringMark(g, i, i === this.selected ? 'sel' : 'held')
      this.header(i, d, tone, { ...o, alpha: alpha * fadeIn(head) }, w, h, alpha * inner * (dimmed ? 0.5 : 1))
      this.drawChildren(i, alpha * inner)
      // A stuck line is over the cards scrolled under it, as the band it stands for was (opaque: they do not show through).
      if (this.stuck?.i === i) { const [sx, sy, sw, sh] = this.stuck.r; g.rect(sx, sy, sw, sh).fill({ color: COLORS.base, alpha: this.stuck.alpha }).rect(sx, sy, sw, sh).fill({ color: this.stuck.color, alpha: this.stuck.alpha }) }
    }
  }

  /**
   * An item at the zoom's last level: its name, what blocks it, its summary, and its evidence as violet-edged quote
   * cards (the quote, its source and lines). Text is drawn at the scale faceScale picks: as large as lets the most of
   * the face fit, up to ITEM_TEXT_MAX; a short face (a phone's) drops the quotes' heading and the summary before a
   * whole quote. Each quote card is as tall as its quote's lines; quotes fill the face, two abreast when it
   * is wide, before a line counts the rest. A quote card is drawn only with its words: where they would be under their
   * floor, a line says how many quotes are in the details panel. Returns false when the card is too small on screen
   * for its name to be read, so its closed face stays.
   */
  /**
   * An open face's text scale in a face w x h px, and how much of it fits there (facePlan's level): the largest scale up
   * to ITEM_TEXT_MAX (and up to the width-based cap) that fits the most. Everything at a reading size (quotes at 13 px
   * or more) wins over one row of quotes at a reading size, which wins over everything at a smaller legible size, then
   * one row of quotes so, then the line that counts the quotes. So a wide face grows its text into its room and a
   * phone's short face keeps a whole quote near 14 px rather than shrink it under its floor.
   */
  private faceScale(d: NodeData, w: number, h: number, cardK: number, top = Infinity): { kk: number; level: number; two: boolean } {
    const wide = Math.max(w / OPEN_FACE_W, Math.min(1, w / NARROW_FACE))
    const cap = Math.min(cardK, ITEM_TEXT_MAX, wide, top), whole = Math.min(cardK, WHOLE_TEXT_MAX, Math.max(wide, Math.min(1.3, w / WHOLE_NARROW)), top)
    let best = { kk: Math.min(top, Math.max(TITLE_PX / 24, Math.min(cap, h / 300))), level: 0, two: false }, bestScore = -1
    // On a phone the face's small words keep 12 px whatever its scale (faceSizes): it shrinks no further than its summary did
    // at its 10 px floor, so a smaller scale never fits more by drawing the name smaller under words that stay put.
    const least = Math.max(TITLE_PX / 24, this.cam.w < NARROW_W ? META_PX / 16 : 0)
    for (let kk = Math.floor(Math.max(cap, whole) * 50) / 50; kk >= least - 1e-9; kk -= 0.02) {
      // Quotes stacked in one column first; two abreast only where that fits more, or the same at a larger size.
      for (const two of [false, true]) {
        const level = this.facePlan(d, w, h, kk, two).level
        // Past ITEM_TEXT_MAX (or its width's cap) only where everything fits.
        if (kk > cap + 1e-9 && level < 3) continue
        const score = level + (level >= 2 && FACE.QS * kk >= 13 ? 10 : 0)
        if (score > bestScore) { best = { kk, level, two }; bestScore = score }
      }
    }
    return best
  }

  /**
   * An open face laid out at text scale kk in a face w x h px, in its own units: the wraps and heights openFace draws
   * with, and its level: 3 when everything fits (the summary whole, the heading, every quote), 2 when one row of quotes
   * (and the line counting the rest) fits under the name, two abreast where `two` and the face is wide enough, 1 when only the line counting the quotes does, else 0.
   * Quotes count only where their citation clears its floor.
   */
  private facePlan(d: NodeData, w: number, h: number, kk: number, two: boolean, size = 24) {
    const f = this.faceSizes(kk), { QS, CS, gap, head, moreH, line } = f, pad = FACE_PAD
    const W = w / kk, H = h / kk, wrap = W - 2 * pad, bottom = H - pad
    let y = 18 + this.wrap(d.title, size, true, wrap - size * (ICON + ICON_GAP), OPEN_TITLE_LINES).length * size * 1.2 + 8
    const status = [d.blockers ? `blocked by ${d.blockers}` : '', d.kind === 'epic' ? d.foot : ''].filter(Boolean).join('  ·  ')
    if (status) y += f.ST * 1.2 + 8
    const n = d.quotes.length
    const cols = two && n > 1 && wrap >= 2 * 210 + gap ? 2 : 1, qw = (wrap - (cols - 1) * gap) / cols
    const qtext = d.quotes.map(q => `“${q.evidence.quote}”`)
    // Each citation keeps room for "Read ›" at the end of its line, so the cue is on every quote card (a phone's quote cards
    // dropped it where the citation filled the line). One too long for both keeps its line whole across the card and "Read ›"
    // takes its own row under it: never "line 5" alone under "Planning call, 24 Nov" with the cue beside it (1440 item).
    // `cites` counts each card's rows for both; `citeRoom` is each citation's room.
    const cueRoom = qw - 24 - (this.width(READ_CUE, false) * CS) / FONT_PX - 8
    const citeRoom = d.quotes.map(q => ((this.width(citeText(q), true) * CS) / FONT_PX <= cueRoom ? cueRoom : qw - 24))
    const cites = d.quotes.map((q, k) => this.wrap(citeText(q), CS, true, citeRoom[k], 2).length + (citeRoom[k] === cueRoom ? 0 : 1))
    const qh = qtext.map((t, k) => 10 + this.wrap(t, QS, 'serif', qw - 24, 4).length * QS * 1.2 + 6 + cites[k] * CS * 1.2 + 10)
    const rowH = (r: number) => Math.max(...qh.slice(r * cols, (r + 1) * cols))
    const legible = CS * kk >= META_PX
    let rows = -gap
    for (let r = 0; r * cols < n; r++) rows += rowH(r) + gap
    const summary = this.wrap(d.summary || 'No summary yet.', f.S, false, wrap, 6).length * line + 16
    const fits = y + summary + (n ? head + rows : 0)
    // An item no quote cites says so under its summary, where the face has room for it (council R22 Y2: a 1440 face had
    // 180 px blank under its summary).
    // A short face (a phone's, 200%) drops the line's heading first, then draws the line alone NONE_TUCK units closer under
    // the summary and as much into the face's foot pad (council R23 A5: 390, 320 and 200% said nothing, 40 units free).
    const none: 'head' | 'line' | '' = n ? '' : fits + head + f.H * 1.2 <= bottom ? 'head' : fits + f.H * 1.2 <= bottom + 2 * NONE_TUCK ? 'line' : ''
    const need = fits + (none === 'head' ? head : 0) + (none ? f.H * 1.2 : 0) - (none === 'line' ? 2 * NONE_TUCK : 0)
    const level = (!n || legible) && fits <= bottom ? 3
      : n && legible && y + rowH(0) + (n > cols ? moreH : 0) <= bottom ? 2
      : n && f.H * kk >= META_PX && y + moreH <= bottom ? 1 : 0
    // Room left when everything fits, spread as up to FACE_AIR units under the name, under the summary and between quotes.
    // Room past that (a very large face) sits half above the name and half under the last quote: the face is centred.
    const gaps = 2 + Math.max(0, Math.ceil(n / cols) - 1), air = level === 3 ? Math.max(0, Math.min(FACE_AIR, (bottom - need) / gaps - 0.5)) : 0
    const lift = level === 3 ? Math.max(0, (bottom - need - air * gaps - 1) / 2) : 0
    return { wrap, bottom, status, n, none, cols, qw, qtext, citeRoom, cites, rowH, level, air, lift, f }
  }

  /**
   * An open face's text sizes in its units at text scale kk (FACE): on a phone (a map under NARROW_W) none under
   * READ_FLOOR_PX on screen, so its summary, quotes and citations read at 12 px (390 week: 11.9, 10.7 and 10.7 before).
   */
  private faceSizes(kk: number) {
    const up = (u: number) => (this.cam.w < NARROW_W ? Math.max(u, READ_FLOOR_PX / kk) : u)
    const QS = up(FACE.QS), CS = up(FACE.CS), S = up(16), ST = up(14.5), H = up(13.5)
    return { QS, CS, S, ST, H, gap: FACE.gap, head: H * 1.2 + 8, moreH: H * 1.2 + 6, line: S * 1.2 }
  }

  /**
   * Where item i's open face is laid out this frame and at what scale: in the part of the card on screen (at the zoom's
   * ceiling the card is wider than the view), w x h px from (x0, y0); null where it keeps its closed face.
   */
  private openPlan(i: number): { x0: number; y0: number; w: number; h: number; kk: number; level: number; two: boolean; shared: boolean } | null {
    const hit = this.planMemo.get(i)
    if (hit && hit.frame === this.frameNo) return hit.plan
    const plan = ((): ReturnType<Renderer['openPlan']> => {
      const own = this.ownPlan(i)
      if (!own || this.isPlace(i)) return own && { ...own, shared: false }
      // Open faces side by side (an epic's items at 1920) share one text scale, the smallest of theirs, and one top inset:
      // the place keeps its own, as the others are capped by it. Every sibling that opens at this zoom counts, on the map or
      // not, each at its whole card's scale: a column moved under a finger keeps one text size from rest to rest (390
      // Later: names at 21, then 18, then 23.5 px as the cards at its ends came and went).
      const tall = this.tall ? this.screenRect(this.tall.node) : null
      const sibs = this.tree.children[this.tree.parent[i]].filter(c => c !== i && !this.isPlace(c) && this.opensBySize(c) && !(tall && c !== this.tall!.node && overlap(this.screenRect(c), tall))).map(c => this.wholeScale(c)).filter(s => !!s)
      if (!sibs.length) return { ...own, shared: false }
      const kk = Math.min(own.kk, ...sibs.map(s => s.kk))
      if (kk >= own.kk - 1e-9) return { ...own, shared: true }
      const d = this.data[i], [a, b] = [false, true].map(two => ({ two, level: this.facePlan(d, own.w, own.h, kk, two).level }))
      return { ...own, kk, ...(b.level > a.level ? b : a), shared: true }
    })()
    this.planMemo.set(i, { frame: this.frameNo, plan })
    return plan
  }

  /**
   * A product's closed name in its units on a face W units wide drawn at scale k: 30, shrunk to 24 to take one line (a name
   * longer still takes two), then on to 18 to keep its two lines whole, but never under the 12 CSS px a name is read at.
   */
  private productName(i: number, W: number, k: number): number {
    const fits = (s: number) => (this.width(this.mapName(i), true) * s) / FONT_PX <= W - s * (MARK + ICON_GAP)
    let size = 30
    while (size > 24 && !fits(size)) size -= 1
    // On two lines, whole: a name whose second line would end in "…" ("Atlas Warehouse…") steps down until it fits.
    const whole = (s: number) => !this.wrap(this.mapName(i), s, true, W - s * (MARK + ICON_GAP), 2).at(-1)!.endsWith('…')
    while (size > Math.max(18, NAME_MIN_PX / k) && !fits(size) && !whole(size)) size -= 1
    return size
  }

  /**
   * The name size in CSS px the portfolio's closed products share this frame: the smallest of theirs on their whole cards,
   * on the map or not, so a pan never resizes them.
   */
  private productShare(): number {
    if (this.productMemo.frame === this.frameNo) return this.productMemo.px
    let px = Infinity
    for (const c of this.tree.children[0]) {
      if (this.data[c].kind !== 'product' || this.innerShown(c) > 0.02) continue
      const part = this.facePart(c, true)
      if (part) px = Math.min(px, this.productName(c, part.lw - part.p.l - part.p.r, part.k) * part.k)
    }
    this.productMemo = { frame: this.frameNo, px }
    return px
  }
  private productMemo = { frame: -1, px: Infinity }

  /**
   * A closed product's face in its units at scale k, `lw` x `lh` with insets `p`, top down in one priority order: its name
   * (`size`, on one line or `two`), the foot (its count with the bar over it, new material beside the count or on the line
   * above the bar), then the goal (`gy`, `gs`): `lines` is what is left for the goal between the name and those, so a
   * long name's card drops its goal's last line, never its count. The goal grows where that lifts it to GOAL_PX (a compact
   * card: a phone's or a 200% portfolio), as a foot does. Its foot is  CSS px least (footPxAt).
   */
  private productFace(i: number, k: number, lw: number, lh: number, p: Pads, foot = this.footPxAt(i)) {
    const d = this.data[i], W = lw - p.l - p.r, whole = this.facePart(i, true)!
    const size = Math.min(this.productName(i, whole.lw - whole.p.l - whole.p.r, whole.k), this.productShare() / k)
    const two = (this.width(this.mapName(i), true) * size) / FONT_PX > W - size * (MARK + ICON_GAP), top = p.t - 14
    const gy = top + (two ? 8 + 2 * size * 1.2 : 12 + 36 + 6), gs = Math.min(GOAL_MAX, Math.max(16, Math.ceil((GOAL_PX / k) * 4) / 4))
    // The foot as tail() sets it: its size, its line, the bar 8 units over it, clear of the words above by `gap`.
    const footS = this.footSize(i, k, foot)
    const fs = Math.min(footS, size, Math.max(size * 0.75, Math.ceil((foot / k) * 4) / 4)), gap = Math.min(4, 4 / k)
    // Its status lines (productStatus) on the card's bottom padding: the goal gets what the name and they leave.
    const status = this.productStatus(d, fs, W)
    const bottom = lh - p.b - Math.max(1, status.length) * fs * 1.2 - gap - STATUS_AIR
    return { size, two, top, gy, gs, fs, status, room: bottom - gy, lines: Math.max(0, Math.floor((bottom - gy) / (gs * 1.2))) }
  }

  /**
   * A closed product's status on the portfolio (Astra 6.3 review 3, flaw 5 and proposal A), in lines `W` units wide at
   * `size` units: its phrases by priority, what is blocked (saffron), what the best move frees or lets start here (mint,
   * zoom/atlas.ts), new material or an ended plan (lilac or the stale ink), then how much is done (dim). Each phrase takes
   * its longest form that fits the line it lands on, else a shorter one, else the next line (STATUS_LINES at most), else is
   * left out: no two phrases ever share the same place (13 products at 1440 drew "2 blocked" across "1 new source").
   */
  private productStatus(d: NodeData, size: number, W: number): StatusPhrase[][] {
    const mark = this.atlas.marks.get(d.id)
    const phrases: { forms: string[]; color: number; bold: boolean; role: string; ring?: boolean }[] = []
    if (d.blockers) phrases.push({ forms: [blockText(d)], color: COLORS.warn, bold: true, role: 'block' })
    // A forecast too, like what it would make ready: nothing is freed until the item is finished (Astra 6.3 review 6, flaw 1).
    if (mark?.frees) phrases.push({ forms: [`${shortTitle(mark.frees.title)} would free ${mark.frees.n}`, `Would free ${mark.frees.n}`], color: COLORS.done, bold: true, role: 'frees', ring: true })
    // What would become ready, by name where the line holds it ("Pilot webhooks would become ready", Astra 6.3 review 4 proposal A: the
    // recommendation's commitments on the map), else how many.
    const starts = mark?.couldStart ?? [], n = starts.length
    // Said as the forecast it is, never as a start that has happened (Astra 6.3 review 5, flaw 4).
    if (n) phrases.push({ forms: [...(n === 1 ? [`${shortTitle(starts[0])} would become ready`, `${shortTitle(starts[0], 16)} would become ready`, `${shortTitle(starts[0], 16)} would be ready`] : []), `${n} would become ready`, `${n} would be ready`], color: COLORS.done, bold: false, role: 'could', ring: true })
    if (d.alert) phrases.push({ forms: [d.alert], color: isEndedAlert(d) ? staleColor() : COLORS.source, bold: false, role: 'alert' })
    // One form across the portfolio, its shortest ("3 of 48 done"): a narrow card's short tally beside a wide one's long one
    // read as two different measures (R7 C5).
    if (d.progress) phrases.push({ forms: footNotes(d.progress, d.foot).slice(-1), color: metaColor(COLORS.product), bold: false, role: 'foot' })
    const ring = size * STATUS_RING, gapW = size * STATUS_GAP
    const widthOf = (p: (typeof phrases)[number], s: string) => (this.width(s, p.bold) * size) / FONT_PX + (p.ring ? ring : 0)
    const lines: StatusPhrase[][] = []
    let used = Infinity
    for (const p of phrases) {
      const on = (room: number) => p.forms.find(f => widthOf(p, f) <= room + 1e-6)
      // The best move's phrases name their commitment on a line of their own rather than say a count beside another
      // phrase ("Pilot webhooks would become ready" under "2 blocked", not "2 blocked  1 would become ready").
      const alone = on(W)
      const named = p.ring && lines.length && lines.length < STATUS_LINES && alone != null && alone !== p.forms.at(-1) && widthOf(p, alone) > W - used - gapW
      let text = lines.length && !named ? on(W - used - gapW) : undefined
      if (text != null) { lines.at(-1)!.push({ text, color: p.color, bold: p.bold, role: p.role, ring: !!p.ring, x: used + gapW }); used += gapW + widthOf(p, text); continue }
      if (lines.length >= STATUS_LINES) continue
      text = on(W)
      if (text == null) continue
      lines.push([{ text, color: p.color, bold: p.bold, role: p.role, ring: !!p.ring, x: 0 }])
      used = widthOf(p, text)
    }
    return lines
  }

  /** Draws a closed product's status lines (productStatus) from `fy` down, `fs` units each, at its face's left `lx`. */
  private drawStatus(i: number, base: Box & { lx: number; wrap: number }, status: StatusPhrase[][], fy: number, fs: number, top: number) {
    if (fy < top) return
    status.forEach((line, n) => line.forEach(ph => {
      const ly = fy + n * fs * 1.2, lx = base.lx + ph.x + (ph.ring ? fs * STATUS_RING : 0)
      this.text(i, ph.role, ph.text, { ...base, lx, ly, size: fs, color: ph.color, bold: ph.bold, wrap: base.wrap - ph.x, whole: true })
      // A hollow ring before a release that waits on one thing (the mint outline of What opens up): conditional, not yet real.
      if (ph.ring && this.shows(i, ph.role)) {
        const r = fs * 0.3 * base.k, cx = base.x + (base.lx + ph.x + fs * 0.35) * base.k, cy = base.y + (ly + fs * 0.62) * base.k
        this.bodies.circle(cx, cy, r).stroke({ width: Math.max(1.2, r * 0.38), color: ph.color, alpha: this.settle(base.alpha) })
      }
    }))
  }

  /**
   * The fewest lines any closed product of the portfolio has for its goal this frame on its whole card (productFace): where
   * one card has none, no card draws its goal, so the grid's cards show the same lines.
   */
  private goalLines(): number {
    if (this.goalLinesMemo.frame !== this.frameNo) this.goalLinesMemo = { frame: this.frameNo, n: this.goalLinesAt() }
    return this.goalLinesMemo.n
  }
  private goalLinesMemo = { frame: -1, n: Infinity }

  /**
   * The size (units) every closed product of the portfolio draws its line of what it holds at (insideText), under its whole
   * goal: up to INSIDE_K of its goal's, smaller where its line needs that to be one line, the least any card needs; 0 where
   * one card has no room for it there or it would draw under INSIDE_PX. A row of three at 1440 has it, a dozen cards at 1440
   * do not: one grid shows one face.
   */
  private insideSize(): number {
    if (this.insideMemo.frame !== this.frameNo) {
      const faces = this.tree.children[0].flatMap(c => {
        const d = this.data[c], f = this.facePart(c, true)
        if (d.kind !== 'product' || this.innerShown(c) > 0.02 || !f) return []
        return [{ d, k: f.k, face: this.productFace(c, f.k, f.lw, f.lh, f.p), W: f.lw - f.p.l - f.p.r }]
      })
      let size = this.goalLines() > 0 && faces.length ? Infinity : 0
      for (const { d, face, W } of faces) size = Math.min(size, d.sub ? face.gs * INSIDE_K : 0, (W * FONT_PX) / Math.max(1, this.width(d.sub, false)))
      size = Math.floor(size * 4) / 4
      for (const { d, k, face, W } of faces) {
        const need = Math.min(face.two ? 2 : 3, this.fitsLines(d.goal, face.gs, W))
        if (size * k < INSIDE_PX || face.room < need * face.gs * 1.2 + INSIDE_GAP + size * 1.2) size = 0
      }
      this.insideMemo = { frame: this.frameNo, size: Number.isFinite(size) ? size : 0 }
    }
    return this.insideMemo.size
  }
  private insideMemo = { frame: -1, size: 0 }

  /** Product i's columns that hold cards, in order (not Done): their tone and how many cards each holds (model.ts insideText's counts). */
  private stripGroups(i: number): { tone: string; n: number }[] {
    return this.tree.children[i].filter(c => this.data[c].kind === 'horizon' && this.tree.children[c].length).map(c => ({ tone: this.data[c].tone, n: this.tree.children[c].length }))
  }

  /**
   * The height (units) of the mini cards, and the room under them over the bar, every closed product of the portfolio draws its strip in (columnStrip): from the
   * least room any of them has between its words (goal, line of what it holds) and its bar, a third of it up to
   * STRIP_MAX; 0 where that room is too small for one, or a card would draw them under STRIP_PX. One grid shows one face.
   */
  private stripSize(): { h: number; under: number } {
    if (this.stripMemo.frame !== this.frameNo) {
      let room = Infinity, k = Infinity, any = false
      const gl = this.goalLines(), is = this.insideSize()
      for (const c of this.tree.children[0]) {
        const d = this.data[c], f = this.facePart(c, true)
        if (d.kind !== 'product' || this.innerShown(c) > 0.02 || !f) continue
        const face = this.productFace(c, f.k, f.lw, f.lh, f.p), W = f.lw - f.p.l - f.p.r
        const lines = gl > 0 ? Math.min(face.two ? 2 : 3, this.fitsLines(d.goal, face.gs, W), face.lines) : 0
        if (!lines) { room = 0; continue }
        any = true
        room = Math.min(room, face.room - lines * face.gs * 1.2 - (is > 0 ? INSIDE_GAP + is * 1.2 : 0))
        k = Math.min(k, f.k)
      }
      const h = any ? Math.min(STRIP_MAX, room / 3) : 0
      const ok = h * k >= STRIP_PX && room >= h + 2 * STRIP_AIR
      this.stripMemo = { frame: this.frameNo, h: ok ? h : 0, under: ok ? (room - h) / 2 : 0 }
    }
    return this.stripMemo
  }
  private stripMemo = { frame: -1, h: 0, under: 0 }

  /**
   * A closed product's strip of what its columns hold, in the room between its words (to `top`, units) and its bar (from
   * `bottom`): a mini card per card in each column, in its column's colour, the columns apart (council R23 O3: 90 px blank
   * on each 1920 portfolio card). The cards narrow where a long column needs it, never under square; none where they would.
   */
  private columnStrip(i: number, o: Box, lx: number, W: number, top: number, bottom: number) {
    // At one height over the bar on every card, so a row's strips line up as its bars do.
    const { h, under } = this.stripSize(), groups = this.stripGroups(i)
    if (!h || !groups.length || !this.shows(i, 'title') || bottom - top < h + 2 * STRIP_AIR) return
    const n = groups.reduce((s, g) => s + g.n, 0), gap = h * 0.4, apart = h * 1.4
    const w = Math.min(h * 1.6, (W - (n - groups.length) * gap - (groups.length - 1) * apart) / n)
    if (w < h) return
    const y = o.y + (bottom - under - h) * o.k, g = this.bodies, r = Math.min(h * 0.3, 3 / o.k) * o.k, rec: { tone: string; n: number; box: [number, number, number, number] }[] = []
    let x = o.x + lx * o.k
    for (const { tone, n: m } of groups) {
      const color = COLORS[tone as keyof typeof COLORS] as number, x0 = x
      for (let k = 0; k < m; k++) {
        g.roundRect(x, y, w * o.k, h * o.k, r).fill({ color, alpha: 0.18 * o.alpha }).stroke({ width: 1, color, alpha: 0.8 * o.alpha, alignment: 1 })
        x += (w + gap) * o.k
      }
      rec.push({ tone, n: m, box: [x0, y, x - gap * o.k - x0, h * o.k] })
      x += (apart - gap) * o.k
    }
    if (o.alpha > 0.5) this.strips.push({ id: this.data[i].id, groups: rec })
  }

  /** goalLines with every product's foot at `foot` CSS px least where given, else at its own (footPxAt). */
  private goalLinesAt(foot?: number): number {
    let n = Infinity
    for (const c of this.tree.children[0]) {
      if (this.data[c].kind !== 'product' || this.innerShown(c) > 0.02) continue
      const f = this.facePart(c, true)
      if (f) n = Math.min(n, this.productFace(c, f.k, f.lw, f.lh, f.p, foot ?? this.footPxAt(c)).lines)
    }
    return n
  }

  /** Whether card i is the place the page says the view is in (main.ts where()). */
  private isPlace(i: number) { return this.place === i }

  /** Where item i's open face would go on screen and its card's scale: null where it keeps its closed face by its geometry. */
  private faceRoom(i: number): { x0: number; y0: number; w: number; h: number; k: number } | null {
    const [x, y, cw, ch] = this.screenRect(i), [lw, lh] = cardSize(this.tree, i), k = Math.min(cw / lw, ch / lh)
    const m = 8, x0 = Math.max(x, m), y0 = Math.max(y, m)
    const w = Math.min(x + cw, this.cam.w - m) - x0, h = Math.min(y + ch, this.cam.h - m) - y0
    if (w < 120 || h < 80) return null
    // A neighbour less than half on the map (of as much of it as the map could hold) stays a closed card: no open face
    // peeking from under the map's edge.
    const seen = (Math.min(x + cw, this.cam.w) - Math.max(x, 0)) * (Math.min(y + ch, this.cam.h) - Math.max(y, 0))
    if (i !== this.selected && !this.here.includes(i) && seen < 0.5 * Math.min(cw, this.cam.w) * Math.min(ch, this.cam.h)) return null
    return { x0, y0, w, h, k }
  }

  /** Whether item i draws an open face this frame by its size and room (its scale aside). */
  faceOpen(i: number): boolean {
    if (this.tree.children[i].length) return false
    const [oa, ob] = itemOpenAt(this.cam.w)
    return smooth(oa, ob, this.screenRect(i)[2]) >= 0.5 && !!this.faceRoom(i)
  }


  /**
   * Item i's own open face plan: the scale that fits the most of it (faceScale). Any face but the place's is drawn no
   * larger than its cap (nameCap) and the names of the closed cards beside it (closedShare) allow, by one factor: its
   * name stays the largest word on it (24 units to a summary's 16) rather than shrink alone under its body.
   */
  private ownPlan(i: number): { x0: number; y0: number; w: number; h: number; kk: number; level: number; two: boolean } | null {
    const hit = this.ownMemo.get(i)
    if (hit && hit.frame === this.frameNo) return hit.plan
    const room = this.faceRoom(i)
    let plan: ReturnType<Renderer['ownPlan']> = null
    const whole = room && this.wholeScale(i)
    if (room && whole) {
      // A card the map's edge cuts shows less of its face at its whole card's scale (wholeScale), never smaller words.
      const d = this.data[i], cut = room.w < whole.w - 0.5 || room.h < whole.h - 0.5
      const f = cut ? { kk: whole.kk, ...[true, false].map(two => ({ two, level: this.facePlan(d, room.w, room.h, whole.kk, two).level })).reduce((a, b) => (b.level >= a.level ? b : a)) } : whole
      plan = { x0: room.x0, y0: room.y0, w: room.w, h: room.h, kk: f.kk, level: f.level, two: f.two }
    }
    this.ownMemo.set(i, { frame: this.frameNo, plan })
    return plan
  }
  private ownMemo = new Map<number, { frame: number; plan: ReturnType<Renderer['ownPlan']> }>()

  /** Whether item i opens its face at this zoom by its size alone, wherever it sits (faceOpen asks the map's room too). */
  private opensBySize(i: number): boolean {
    if (this.tree.children[i].length) return false
    const [oa, ob] = itemOpenAt(this.cam.w)
    return smooth(oa, ob, this.screenRect(i)[2]) >= 0.5
  }

  /**
   * Item i's open face scale (faceScale) on its whole card as far as the map holds it, w x h px, wherever the card sits: so
   * a pan never resizes its words (390 Later: names at 21, then 18, then 23.5 px as it was scrolled). Null where its name
   * would be too small to read there, or where its cap draws it so small that its summary would not be read: a large card
   * with only a small name says less than its closed face with its foot. Kept while its size, its cap and its words are.
   */
  private wholeScale(i: number): { kk: number; level: number; two: boolean; w: number; h: number } | null {
    const d = this.data[i], [, , cw, ch] = this.screenRect(i), [lw, lh] = cardSize(this.tree, i), m = 8
    const w = Math.min(cw, this.cam.w - 2 * m), h = Math.min(ch, this.cam.h - 2 * m), k = Math.min(cw / lw, ch / lh)
    const top = this.isPlace(i) ? Infinity : Math.min(this.nameCap(i), this.closedShare(this.tree.parent[i])) / 24
    const key = `${w.toFixed(2)}|${h.toFixed(2)}|${k.toFixed(5)}|${top}|${this.cam.w < NARROW_W}`
    let byKey = this.wholeMemo.get(d)
    if (!byKey) this.wholeMemo.set(d, (byKey = new Map()))
    if (!byKey.has(key)) {
      if (byKey.size > 64) byKey.clear()
      const f = this.faceScale(d, w, h, k, top)
      byKey.set(key, 24 * f.kk < TITLE_PX || (top < Infinity && 16 * f.kk < META_PX) ? null : { ...f, w, h })
    }
    return byKey.get(key)!
  }
  private wholeMemo = new WeakMap<NodeData, Map<string, { kk: number; level: number; two: boolean; w: number; h: number } | null>>()

  private openFace(i: number, d: NodeData, tone: number, card: Box): boolean {
    const plan = this.openPlan(i)
    if (!plan) return false
    const { x0, y0, w, h, kk, level, two } = plan
    const o = { ...card, x: x0, y: y0 }
    // Its name at the size its column's names share in px (columnName), never larger than its own; the place's at its own,
    // as the cards beside it are capped by it (nameCap). Its face was scaled to the share (ownPlan), so the name is still
    // its largest word.
    // At most the type scale's place size on screen (TYPE.place): an open item at the zoom limit grows its room, not its name.
    const size = Math.min(this.isPlace(i) ? 24 : Math.min(24, this.columnName(i) / kk), TYPE.place / kk)
    const p = this.facePlan(d, w, h, kk, two, size), { wrap, bottom, n, cols, qw, qtext, citeRoom, cites, rowH } = p
    const b = { ...o, k: kk }, pad = FACE_PAD
    // A tall item (a phone's open item, drawn to the map's clear height) reads from its top, and faces side by side from one
    // inset; the room left goes below.
    let y = 18 + (this.tall?.node === i || plan.shared ? 0 : p.lift)
    const lead = size * (ICON + ICON_GAP)
    const iconY = y + (size * 1.2 - size * ICON) / 2
    y += this.text(i, 'otitle', this.mapName(i), { ...b, lx: pad + lead, wrap: wrap - lead, size, color: this.titleColor(o), ly: y, maxLines: OPEN_TITLE_LINES, bold: true, lead }) * size * 1.2 + 8 + p.air
    if (this.shows(i, 'otitle')) this.icon(i, 'oicon', this.glyph(d), d.blockers ? COLORS.warn : iconColor(tone), { ...b, lx: pad, ly: iconY, size: size * ICON })
    const { QS, CS, S, ST, H, gap, head, moreH, line } = p.f
    if (p.status) { this.text(i, 'ostatus', p.status, { ...b, lx: pad, wrap, size: ST, color: d.blockers ? COLORS.warn : metaColor(tone), ly: y, bold: !!d.blockers }); y += ST * 1.2 + 8 }
    // Quotes are drawn where a row of them fits (level 2 or more); the heading where it fits with them; the summary in
    // the lines left above what the quotes, or the line that counts them, need.
    const quotes = level >= 2
    const needQ = rowH(0) + (n > cols ? moreH : 0), headOn = quotes && bottom - y >= needQ + head
    const reserve = !n ? 0 : quotes ? 16 + (headOn ? head : 0) + needQ : moreH + 16
    const lines = Math.max(0, Math.min(6, Math.floor((bottom - y - reserve) / line)))
    if (lines > 0) y += this.text(i, 'osummary', d.summary || 'No summary yet.', { ...b, lx: pad, wrap, size: S, color: COLORS.body, ly: y, maxLines: lines }) * line + 16 + p.air
    if (!n) {
      if (p.none && lines > 0) {
        if (p.none === 'head') this.text(i, 'oquotes', 'Why this exists', { ...b, lx: pad, wrap, size: H, color: metaColor(COLORS.quote), ly: y, bold: true })
        this.text(i, 'onone', 'No quotes cite this yet.', { ...b, lx: pad, wrap, size: H, color: COLORS.body, ly: y + (p.none === 'head' ? head : -NONE_TUCK) })
      }
      return true
    }
    const word = (c: number) => (c === 1 ? 'quote' : 'quotes')
    let shown = 0
    if (quotes) {
      const g = this.bodies
      // A quote the minimap or a map button lies over is left to the details panel, not drawn half hidden; a row with
      // none drawn takes no room, and the heading is drawn only over a quote.
      const clear = (k: number, top: number) => {
        const rh = rowH(Math.floor(k / cols)), lx = pad + (k % cols) * (qw + gap)
        return !this.avoid.some(r => overlap([o.x + lx * kk, o.y + top * kk, qw * kk, rh * kk], r))
      }
      const firstRow = Array.from({ length: Math.min(n, cols) }, (_, k) => k)
      if (headOn && firstRow.some(k => clear(k, y + head))) {
        this.text(i, 'oquotes', n === 1 ? 'Why this exists' : `Why this exists: ${n} quotes`, { ...b, lx: pad, wrap, size: H, color: metaColor(COLORS.quote), ly: y, bold: true })
        y += head
      }
      for (let r = 0; r * cols < n; r++) {
        const rh = rowH(r), last = (r + 1) * cols >= n
        if (y + rh + (last ? 0 : moreH) > bottom) break
        const before = shown
        for (let k = r * cols; k < Math.min(n, (r + 1) * cols); k++) {
          const q = d.quotes[k], lx = pad + (k % cols) * (qw + gap)
          const sx = o.x + lx * kk, sy = o.y + y * kk, sw = qw * kk, sh = rh * kk, rr = 6 * kk
          if (!clear(k, y)) continue
          // The quote under the pointer brightens: a click opens it.
          const hot = !!this.pointer && this.pointer[0] >= sx && this.pointer[1] >= sy && this.pointer[0] <= sx + sw && this.pointer[1] <= sy + sh
          g.roundRect(sx, sy, sw, sh, rr).fill({ color: hot ? quoteHotFill() : quoteFill(), alpha: o.alpha }).stroke({ width: hot ? 2 : 1, color: hot ? COLORS.quote : quoteEdge(), alpha: o.alpha })
          // A person's words: a lilac rule down the card's left, as a margin note's.
          g.rect(sx, sy + rr, 2.5 * kk, sh - 2 * rr).fill({ color: COLORS.quote, alpha: o.alpha })
          this.text(i, `q${k}`, qtext[k], { ...b, lx: lx + 14, ly: y + 10, wrap: qw - 24, size: QS, color: COLORS.title, maxLines: 4, face: 'serif' })
          this.text(i, `qc${k}`, citeText(q), { ...b, lx: lx + 14, ly: y + rh - 10 - cites[k] * CS * 1.2, wrap: citeRoom[k], maxLines: 2, size: CS, color: metaColor(COLORS.quote), bold: true })
          // A quiet cue that the card opens its source, at the end of the citation's last line (facePlan keeps it room) or on
          // its own row under it: a touch screen has no hover.
          this.text(i, `qr${k}`, READ_CUE, { ...b, lx: lx + qw - 10, ly: y + rh - 10 - CS * 1.2, wrap: qw, size: CS, color: metaColor(COLORS.quote), right: true })
          if (o.alpha > 0.3 && d.productId) this.quoteCards.push({ x: sx, y: sy, w: sw, h: sh, node: i, productId: d.productId, evidence: q.evidence })
          shown++
        }
        if (shown > before) y += rh + gap + p.air
      }
    }
    const rest = n - shown
    const drawn = this.words.length
    // Only the selected card's quotes are in the details panel: any other card says how many it holds ("1 quote").
    const where = i === this.selected ? ' in the details panel' : ''
    // Under quotes it follows them; alone it is the face's foot, as a closed card's is, never a line under the name with the
    // card empty below it (320 This week: ~50 px under "1 quote"), unless what lies over the map (the minimap) covers that.
    const foot = bottom - H * 1.2, footClear = !this.avoid.some(r => overlap([o.x + pad * kk, o.y + foot * kk, wrap * kk, H * 1.2 * kk], r))
    if (rest > 0) this.text(i, 'omore', shown ? `${rest} more ${word(rest)}${where}` : `${rest} ${word(rest)}${where}`, { ...b, lx: pad, wrap, size: H, color: metaColor(tone), ly: shown || !footClear ? Math.min(y, foot) : foot })
    if (this.words.length > drawn) this.moreLines.push({ box: this.words[drawn], node: i })
    return true
  }

  /** A bar of finished work: a dark track with a light outline (3:1 against the card), the done share in green. In local units of the card. */
  private progress(d: NodeData, tone: number, o: Box & { lx: number; ly: number; len: number; th: number; face?: boolean }) {
    if (!d.progress || d.progress[1] === 0) return
    const [done, total] = d.progress
    // A band's rule is a rule at every zoom: at most BAND_RULE_PX thick, on the band's foot (200% Identity drew a 16 px bar
    // its name ran into). A card face's bar grows with the card.
    const h = o.face ? Math.max(3, o.th * o.k) : Math.min(BAND_RULE_PX, Math.max(3, o.th * o.k))
    const x = o.x + o.lx * o.k, y = o.face ? o.y + o.ly * o.k : o.y + (o.ly + o.th) * o.k - h, w = o.len * o.k
    if (w < 24) return
    const g = this.bodies
    // An epic across horizons (Astra 6.3 review 4, proposal B: one identity): every card of it draws the same row of its
    // items, finished first in the done mint, then its open ones in time order, those in this card's column filled in its
    // ink and the rest hollow. Its home and its continuation read as one piece of work, each lit where it is.
    if (o.face && d.spread && d.horizon) {
      const runs = [{ n: done, kind: 'done' as const }, ...d.spread.map(s => ({ n: s.open, kind: s.horizon === d.horizon ? 'here' as const : 'away' as const }))].filter(r => r.n > 0)
      const n = runs.reduce((s, r) => s + r.n, 0), gap = Math.max(1.5, h * 0.5), seg = (w - gap * (n - 1)) / n
      // One mark an item where each is at least two bar-heights long, else one run a kind, as long as its items.
      const marks = seg >= 2 * h ? runs.flatMap(r => Array.from({ length: r.n }, () => ({ len: seg, kind: r.kind })))
        : runs.map(r => ({ len: ((w - gap * (runs.length - 1)) * r.n) / n, kind: r.kind }))
      let at = x
      for (const m of marks) {
        const r = g.roundRect(at, y, m.len, h, h / 2)
        if (m.kind === 'done') r.fill({ color: COLORS.done, alpha: o.alpha })
        else if (m.kind === 'here') r.fill({ color: trackEdge(tone), alpha: o.alpha })
        else r.fill({ color: COLORS.stage, alpha: 0.6 * o.alpha }).stroke({ width: 1, color: trackEdge(tone), alpha: 0.7 * o.alpha, alignment: 1 })
        at += m.len + gap
      }
      if (o.alpha > 0.5) this.bars.push({ id: d.id, box: [x, y, w, h] })
      return
    }
    g.roundRect(x, y, w, h, h / 2).fill({ color: COLORS.stage, alpha: 0.6 * o.alpha }).stroke({ width: 1, color: trackEdge(tone), alpha: o.alpha, alignment: 1 })
    if (done > 0) g.roundRect(x, y, Math.max(h, (w * done) / total), h, h / 2).fill({ color: COLORS.done, alpha: o.alpha })
    if (o.face && o.alpha > 0.5) this.bars.push({ id: d.id, box: [x, y, w, h] })
  }

  /** The title colour: a dimmed card's title steps down to the body colour, still above 4.5:1 on its fill. */
  private titleColor(o: { dim?: boolean }) { return o.dim ? COLORS.body : COLORS.title }

  /**
   * An item's or epic's name on its closed face at local scale k: it has the card down to its bar, or to its foot when it
   * has none, and takes the lines that room holds (`lines`), then shrinks (to 0.85, then 0.72 of its size, and on while it
   * would still be over 18 px on screen) before it takes the foot's room as well: no card cuts its name while it has
   * room, and none is drawn large. `size` is the largest that fits it whole over its foot, else the largest that fits it
   * whole in all the card (its foot then left out: a name wraps before it is cut), else the smallest. Sizes are read on
   * the whole card; the part of a cut card the map shows (`p`) says only whether a size names it whole there, never where
   * a line holds fewer than eight letters or the name stacks one word a line on three lines (a sliver: "A / ledger /
   * we / trust"), as it is drawn whole or not at all.
   */
  private nameFit(i: number, k: number, [lw, lh]: [number, number], p: Pads): { size: number; lines: (s: number) => number; whole: (s: number) => boolean; overFoot: (s: number) => boolean; footed: number | undefined; long: (s: number) => boolean } {
    const d = this.data[i]
    const W = lw - p.l - p.r, fh = this.faceH(i, lh)
    const footS = this.footSize(i, k), footY = fh - p.b - footS * 1.2 * this.twoRowFoot(i, d, footS, W).rows, BAR_Y = footY - 8
    const room = (d.progress ? BAR_Y - 4 : d.foot || d.blockers ? footY - 4 : fh - p.b - 2) - p.t, all = fh - p.b - p.t
    // A name shrinks no smaller than 11 px on screen (SHRUNK_TITLE_PX), 12 on a map WIDE_FOOT_W or wider (READ_FLOOR_PX: its
    // foot is 12 and never larger than its name, 1920 Done drew 11.7 over 11.7): it is never shrunk to its 9 px floor.
    const floor = this.cam.w >= WIDE_FOOT_W ? READ_FLOOR_PX : SHRUNK_TITLE_PX
    const least = floor / k, ladder = [23, 23 * 0.85, 23 * 0.72]
    for (let s = 23 * 0.72 * 0.9; s * k > 18; s *= 0.9) ladder.push(s)
    // A card inside the place first tries PLACE_NAME_PX and a step under it (16.2 px at 320), over its foot only: its foot
    // keeps its floor before its name grows.
    // A card in a column of a desktop product that is the place tries ROW_NAME_PX, in the room its row card has
    // (model.ts productColumns: taller where the product's card leaves room): 1440 Atlas Payments drew 11 px names.
    const P = this.place, row = P > 0 && this.data[P].kind === 'product' && this.tree.parent[this.tree.parent[i]] === P && !this.inReadProduct(P)
    const grown = this.tree.parent[i] === this.place && 23 * k < PLACE_NAME_PX ? [PLACE_NAME_PX / k, (PLACE_NAME_PX * 0.9) / k].filter(s => s > 23) : row && 23 * k < ROW_NAME_PX ? [ROW_NAME_PX / k] : []
    const sizes = ladder.filter(s => s >= least)
    // A card in the place so small that 23 units is under 11 px (a 320 epic's items two across, 112 px wide) names itself at
    // 11 px, on more lines, rather than under its floor; a neighbour stays under the place's cap.
    if ((least < 23 && least > Math.min(...ladder)) || (!sizes.length && !this.outside(i))) sizes.push(least)
    const fit = (s: number, r: number) => Math.max(1, Math.floor(r / (s * 1.2)))
    const fits = (s: number, n: number) => !this.wrap(this.mapName(i), s, true, W - s * (ICON + ICON_GAP), n).some(l => l.endsWith('…'))
    const wide = (s: number) => !p.cut || W - s * (ICON + ICON_GAP) >= (this.width('abcdefgh', true) * s) / FONT_PX
    // A long name: one that neither fits over its foot at s nor in three lines. It is cut with "…" in the lines its card
    // holds over its foot, `most` at most (three, four on a narrow product's landing), never shrunk under its siblings nor
    // the card's foot (closedShare): 1440 This week drew a 110-letter name at 10.7 px beside 21.4, and 390 Harbor every
    // name at 11.9 for one of 70 letters.
    const most = this.cam.w < NARROW_W && this.data[this.place]?.kind === 'product' ? 4 : 3
    // In an epic read by width a card is as tall as its name needs (layout.ts epicItems): a name of four lines is no long
    // one there, so its siblings share its size (390 Sync drew "Retry sends with backoff" at 18 px beside one of 16.6).
    const long = (s: number) => !fits(s, fit(s, room)) && !fits(s, 3) && !(over != null && this.tree.nodes[this.tree.parent[i]]?.lanes)
    // Over its foot where it fits there; a long name as above (all the card where its foot leaves it one line); else in all
    // the card, three lines at most below 11 px.
    const lines = (s: number) => {
      const n = fit(s, room)
      if (fits(s, n)) return n
      if (long(s)) return Math.min(most, n >= 2 ? n : fit(s, all))
      return Math.max(n, s * k >= floor ? fit(s, all) : Math.min(3, fit(s, all)))
    }
    const stacked = (s: number) => { const ls = this.wrap(this.mapName(i), s, true, W - s * (ICON + ICON_GAP), lines(s)); return p.cut && ls.length >= 3 && ls.every(l => !l.trim().includes(' ')) }
    const whole = (s: number) => wide(s) && fits(s, lines(s)) && !stacked(s)
    const overFoot = (s: number) => wide(s) && fits(s, fit(s, room))
    const over = [...grown, ...sizes].find(s => s * k >= floor - 1e-9 && overFoot(s))
    // A name that keeps its foot only a little under floor takes that size for itself, never for its siblings
    // (closedShare reads `size`): "Stop the white flash…" at 390 dropped its "1 quote" for 2 px.
    const footed = over == null && (d.foot || d.blockers) ? [0.97, (floor - 0.5) / floor].map(f => least * f).find(s => overFoot(s)) : undefined
    return { size: over ?? sizes.find(whole) ?? sizes.at(-1) ?? 23, lines, whole, overFoot, footed, long: (s: number) => wide(s) && long(s) }
  }

  /**
   * The part of card i's closed face that shows (mapPart): its corner on screen, its size in the card's units and its
   * insets; null where none of it does.
   */
  private facePart(i: number, whole = false): { x: number; y: number; lw: number; lh: number; k: number; p: Pads } | null {
    const [x, y, w, h] = this.screenRect(i), [lw, lh] = cardSize(this.tree, i), k0 = Math.min(w / lw, h / lh)
    // `whole`: the face of the whole card, as if the map's edge cut none of it: what its words' sizes are read from.
    const [cx, cy, cw, ch] = whole ? [x, y, w, h] : mapPart([x, y, w, h], this.cam.w, this.cam.h)
    if (cw <= 0 || ch <= 0) return null
    // A face whose name would pass its cap (nameCap) is drawn smaller by one factor, name, goal and foot together, in the
    // room the card has: a neighbour never outshines the place, nor a closed card the band over it.
    const k = Math.min(k0, this.nameCap(i) / NAME_UNITS[this.data[i].kind])
    // A column's face keeps a base card's units; any other card's face takes the card as it is (an epic's tall items), so
    // its foot sits on its base.
    const sized = !!this.tree.nodes[i].size && k === k0
    return { x: cx, y: cy, lw: sized ? lw - (w - cw) / k : cw / k, lh: sized ? lh - (h - ch) / k : ch / k, k, p: facePads(k, { l: cx > x + 0.5, t: cy > y + 0.5, r: cx + cw < x + w - 0.5, b: cy + ch < y + h - 0.5 }) }
  }

  /**
   * Item or epic i's name size on its closed face at scale k in its `lw` x `lh` part with insets p (facePart): the size its
   * siblings share (columnName), or its own on its whole card (nameFit) where that one does not fit it, never shrunk to the
   * part the map's edge leaves of it; `own` its fit on its whole card, `fit` in the part that shows.
   */
  private cardName(i: number, k: number, lw: number, lh: number, p: Pads) {
    const all = this.facePart(i, true)!, own = this.nameFit(i, all.k, [all.lw, all.lh], all.p), share = this.columnName(i) / k
    // A long name (nameFit `long`) takes the shared size too, cut in its lines there with "…".
    const shared = share < Infinity && (own.whole(share) || own.long(share)) ? share : own.size
    // Its foot before the shared size: a name that keeps its foot only a little smaller takes that size (nameFit footed).
    let size = !own.overFoot(shared) && !own.long(shared) && own.footed ? own.footed : shared
    // A name its room over its foot would cut with "…" steps down to nine tenths (not under its floor) where that names it
    // whole there: 390 Sync's "Persist the / unsent edit…" left a line blank above "2 quotes". A name longer still keeps its
    // siblings' size, cut: never further under them (1440's 70-letter name drew 11.4 px beside 13 at four fifths).
    if (own.long(size)) {
      const floor = (this.cam.w >= WIDE_FOOT_W ? READ_FLOOR_PX : SHRUNK_TITLE_PX) / all.k
      for (let s = size * 0.98; s >= Math.max(size * 0.9, floor) - 1e-9; s -= size * 0.02) if (own.overFoot(s)) { size = s; break }
    }
    return { own, size, fit: p.cut ? this.nameFit(i, k, [lw, lh], p) : own }
  }

  /**
   * Whether a closed item or epic in container `parent` that the map's side cuts is its pinned label this frame (its name
   * not whole in the part that shows): then every one the side cuts is (face), so a cut column reads in one style.
   */
  private sideLabels(parent: number): boolean {
    const hit = this.sideMemo.get(parent)
    if (hit && hit[0] === this.frameNo) return hit[1]
    let any = false
    for (const c of this.tree.children[parent]) {
      const kind = this.data[c].kind
      if ((kind !== 'item' && kind !== 'epic') || this.innerShown(c) > 0.02 || this.faceOpen(c)) continue
      const part = this.facePart(c)
      if (!part || !part.p.side) continue
      const { size, fit } = this.cardName(c, part.k, part.lw, part.lh, part.p)
      if (!fit.whole(size)) { any = true; break }
    }
    this.sideMemo.set(parent, [this.frameNo, any])
    return any
  }
  private sideMemo = new Map<number, [number, boolean]>()

  /**
   * The size in CSS px item i's name shares with its siblings' (the items and epics of one column or epic) this frame,
   * closed faces and open ones alike: the largest every sibling fits its name whole at on its whole card (each one's
   * nameFit, on the map or not, cut by its edge or not), and never larger than an open face's own name. So a name's size
   * follows its card's size and the zoom, never where the map's edge is: a pan does not resize it. A card no size fits
   * takes its own size where the shared one does not fit it.
   */
  private columnName(i: number): number {
    const p = this.tree.parent[i], tall = this.tall ? this.screenRect(this.tall.node) : null
    // Every sibling that opens by its size, on the map or not, at its whole card's scale (wholeScale): where the map's edge
    // is never changes it.
    const open = this.tree.children[p].filter(c => this.opensBySize(c) && !(tall && c !== this.tall!.node && overlap(this.screenRect(c), tall)))
    return Math.min(this.closedShare(p), ...open.map(c => { const s = this.wholeScale(c); return s ? 24 * s.kk : Infinity }))
  }

  /**
   * The name size in CSS px the closed item and epic faces drawn in container p share this frame (columnName, closed faces
   * only). In a product that is the place, every open column's cards share one size, the least of theirs: one name size
   * per depth in one place (390 Harbor drew 14, 11 and 11.9 px in its columns side by side; 1920 Atlas Payments 16.3, 13.8
   * and 11.7). A name no larger than the floor on a wide map (nameFit) keeps the least from going under 12 px there.
   */
  private closedShare(p: number): number {
    const q = this.tree.parent[p], kind = this.data[p]?.kind
    const cols = q <= 0 || q !== this.place || (kind !== 'horizon' && kind !== 'done') ? [p] : this.tree.children[q].filter(c => this.innerShown(c) > 0.02)
    return sharedName(cols.flatMap(c => this.closedNames(c)))
  }

  /** Each closed card's name in container p this frame: the size in CSS px it fits whole at, and whether it is long at a size. */
  private closedNames(p: number): ClosedName[] {
    const key = `${this.frameNo}|${p}`
    const hit = this.shareMemo.get(p)
    if (hit && hit[0] === key) return hit[1]
    const tall = this.tall ? this.screenRect(this.tall.node) : null
    const names: ClosedName[] = []
    for (const c of this.tree.children[p]) {
      const kind = this.data[c].kind
      if (kind !== 'item' && kind !== 'epic') continue
      // Not drawn: under the tall item.
      if (tall && c !== this.tall!.node && overlap(this.screenRect(c), tall)) continue
      const kids = this.tree.children[c].length > 0
      if (kids && this.innerShown(c) > 0.02) continue
      // An item that opens by its size is an open face here wherever the map's edge puts it: one scrolled half off the top
      // and drawn closed for a moment never joins the closed names' share (a column's sizes would change mid-scroll).
      if (this.opensBySize(c)) continue
      const part = this.facePart(c, true)
      if (!part) continue
      const fit = this.nameFit(c, part.k, [part.lw, part.lh], part.p)
      if (fit.whole(fit.size)) names.push({ px: fit.size * part.k, long: px => fit.long(px / part.k) })
    }
    this.shareMemo.set(p, [key, names])
    return names
  }
  /**
   * What a closed card says: an icon and its name, then what it holds, in sizes that read once the card is ~105 px wide.
   * One stack from the top: the name, then its goal or window, then the foot and its bar at the bottom only where they
   * fit under the words above with 4 px between, the foot never larger than the name. A card the map's edge
   * cuts is laid out in the part that shows (`lw` x `lh` units), inset only CUT_PAD_PX on a cut side (`p`).
   */
  /**
   * The height (units) card i's closed face is laid out in: a column's reads as a base card's at its top, save a folded
   * Done, whose body lists what was finished (drawTimeline) and whose count sits at its own foot under that list (1440
   * Harbor drew "1 item finished" over the list's "1 finished").
   */
  private faceH(i: number, lh: number): number {
    const folded = this.data[i].kind === 'done' && !this.tree.children[i].length
    return this.tree.nodes[i].cell && !folded ? Math.min(lh, CARD_H) : lh
  }

  private face(i: number, d: NodeData, tone: number, o: Box, lw: number, lh: number, p: Pads) {
    // A column's closed face reads as a base card's at its top; a row card's foot sits at its own bottom.
    const W = lw - p.l - p.r, fh = this.faceH(i, lh), cut = p.cut
    // The foot line is 15.5 units, grown up to 30% where that lifts it to its floor (a row card of a product at its whole
    // fit, which would otherwise leave its foot blank), on the card's bottom padding; a progress bar sits 8 units over it.
    // A face its cap draws smaller (facePart) lets its foot grow by as much, so the foot stays at its floor.
    const footS = this.footSize(i, o.k)
    const base = { ...o, lx: p.l, wrap: W, whole: cut }
    const light = iconColor(tone)
    /** The bottom of the words drawn so far, in units. */
    let low = 0
    const below = (role: string, ly: number, size: number, lines: number) => { if (this.shows(i, role)) low = Math.max(low, ly + lines * size * 1.2) }
    // Title with its icon beside the first line.
    // A whole card's face the map's foot cuts (drawCard): its name keeps the lines its whole card gives it, those the map shows.
    const edge = !cut && !!o.clip && o.clip[1] + o.clip[3] < o.y + lh * o.k - 0.5
    // A product's own symbol stands a little larger than a card's icon: the mark a portfolio is read by (proposal A).
    const mk = d.kind === 'product' ? MARK : ICON
    const titled = (size: number, ly: number, maxLines: number, color: number) => {
      const lead = size * (mk + ICON_GAP)
      let str = this.mapName(i), breaks = false
      if (edge) {
        // Every line wholly on the map. A sliver that holds its first line only higher up holds it at the foot of the part
        // that shows (320 Harbor's "Move Export into" at its siblings' 19 px, not a 13 px label).
        const room = (o.clip![1] + o.clip![3] - o.y) / o.k, all = this.wrap(this.mapName(i), size, true, W - lead, maxLines)
        let shown = Math.floor((room - ly) / (size * 1.2) + 1e-6)
        if (shown < 1 && room >= size * 1.2) { shown = 1; ly = Math.min(ly, room - size * 1.2) }
        // Fewer lines than its whole card's: its whole card's first lines, as they are there (a name its card holds is never
        // cut short, round four C3); where its whole card cuts it too, the last ending "…" after a whole word (round seventeen F1).
        if (shown < all.length) {
          const kept = all.at(-1)!.endsWith('…') && !this.mapName(i).endsWith('…') ? this.wrap(this.mapName(i), size, true, W - lead, Math.max(1, shown)) : all.slice(0, shown)
          str = shown < 1 ? '' : kept.join('\n'); breaks = true; maxLines = Math.max(1, shown)
        }
      }
      const lines = this.text(i, 'title', str, { ...base, lx: p.l + lead, wrap: W - lead, size, color, ly, maxLines, bold: true, lead, whole: cut, breaks })
      // The icon goes with its name: a name under the Fit button or its floor leaves no lone icon.
      if (this.shows(i, 'title')) this.icon(i, 'icon', this.glyph(d), d.blockers ? COLORS.warn : light, { ...o, lx: p.l, ly: ly + (size * 1.2 - size * mk) / 2, size: size * mk })
      below('title', ly, size, lines)
      return lines
    }
    // The foot and its bar go together: both under the words above, clear of them by 4 px (or the 4 units a whole card
    // keeps for them, less on a small card), or neither.
    // Its size keeps pace with the name (footPxAt) where the card has room for that over the words above; else as before.
    const tail = (name: number, bar: boolean) => {
      if (!this.shows(i, 'title') && !this.shows(i, 'tsticky')) return
      const gap = low + Math.min(4, 4 / o.k) - 1e-6, units = (px: number) => Math.ceil((px / o.k) * 4) / 4
      // A tally that says where else its epic is takes two lines where one does not hold it (twoRowFoot).
      const at = (px: number, grow: boolean) => { const fs = Math.min(grow ? Math.max(footS, units(px)) : footS, name, Math.max(name * 0.75, units(px))), fy = fh - p.b - fs * 1.2 * this.twoRowFoot(i, d, fs, W).rows; return { fs, fy, by: fy - 8, px } }
      const paced = at(this.footPxAt(i, name * o.k), true), f = (bar && d.progress ? paced.by : paced.fy) >= gap ? paced : at(this.footPxAt(i), false)
      if (f.fs * o.k < META_PX - 0.01 || (bar && d.progress ? f.by : f.fy) < gap) return
      if (bar) this.progress(d, tone, { ...o, lx: p.l, ly: f.by, len: W, th: 4, face: true })
      this.foot(i, d, tone, base, f.fy, f.fs, lw - p.r, low + Math.min(4, 4 / o.k), f.px)
    }
    /** A name the map's edge, the minimap or the map buttons leave no room for at its size: the pinned label, whole (pinName). */
    const pin = (px: number) => this.pinName(i, 'tsticky', [o.x, o.y, lw * o.k, lh * o.k], o, px, false)
    switch (d.kind) {
      case 'item':
      case 'epic': {
        // At the size its siblings share (columnName), or its own on its whole card (nameFit) where that one does not fit it:
        // never shrunk to the part the map's edge leaves of it.
        const { own, size, fit } = this.cardName(i, o.k, lw, lh, p)
        // A cut card its size does not name whole in the part that shows, in eight letters a line, is never "A / ledger / we /
        // trust" nor a name shrunk under its siblings': cut at its foot it keeps the lines of its name that show, whole where
        // they hold it, else a label pinned in the part that shows at its name's own size (one treatment along a row: 390
        // Payments drew one cut card's 11 px name beside its neighbour's 13 px label), else those lines with the last ending
        // in "…" (more below); cut at a side its name is the pinned label ('tsticky', as a cut band's is), whole or not at all.
        // No visible card is blank (1440's This month beside This week at zoom 16), and none reads "Cap the image cach…" where
        // a label fits. A card the map's side cuts in a column where a sibling cut there is its label is a label too: one
        // style per cut column (200% This week's neighbour drew "Search that finds things" at 22 px over a 13 px label).
        if (p.side && this.sideLabels(this.tree.parent[i])) { pin(Math.min(PARENT_PX, size * o.k)); break }
        if (p.cut && !fit.whole(size)) {
          const rows = Math.floor((lh - p.t - p.b) / (size * 1.2))
          if (p.below && rows >= 1 && rows < own.lines(size)) pin(size * o.k)
          if (p.below && rows >= 1 && !this.shows(i, 'tsticky')) {
            const lead = size * (ICON + ICON_GAP)
            this.text(i, 'title', this.mapName(i), { ...base, lx: p.l + lead, wrap: W - lead, size, color: this.titleColor(o), ly: p.t, maxLines: Math.min(rows, own.lines(size)), bold: true, lead, whole: false })
            if (this.shows(i, 'title')) this.icon(i, 'icon', this.glyph(d), d.blockers ? COLORS.warn : light, { ...o, lx: p.l, ly: p.t + (size * 1.2 - size * ICON) / 2, size: size * ICON })
          } else if (!p.below) pin(Math.min(PARENT_PX, size * o.k))
          break
        }
        titled(size, p.t, fit.lines(size), this.titleColor(o))
        if (!this.shows(i, 'title')) { if (size * o.k >= TITLE_PX) pin(Math.min(PARENT_PX, size * o.k)); break }
        // A folded epic whose name leaves room over its bar says what it is for there: its summary, in the lines that room
        // holds, between its foot's size and its name's. One height serves a product's landing and a column's, and a name
        // of two lines on the first takes one on the second (390 This month: 68 px empty under "Search that finds things").
        // A closed epic says it where the room holds it whole (1920's week landing: 130 px empty under "Search that finds
        // things"), never a line cut short under its name (1440's product landing; 200% "Searching finds notes from the…").
        // Where it is a little long for that room it steps down toward its foot's floor before it is left out, so the place
        // never shows less than a dimmed neighbour drawn smaller (1440 This week dropped "Sync you can trust"'s summary that
        // This month's copy showed whole).
        // An item whose name has stopped growing at TYPE.name says its summary in the room its card grows past it: the card changes
        // what it shows before its words grow uncomfortable (Astra 6.3 review 3, rank 4).
        const capped = size * o.k >= TYPE.name - 0.5
        if ((d.kind === 'epic' || (d.kind === 'item' && capped)) && d.summary && !cut && this.shows(i, 'title')) {
          // Over the foot at the size it keeps pace with the name at (tail).
          const fl = Math.ceil((this.footPxAt(i, size * o.k) / o.k) * 4) / 4, fs = Math.min(Math.max(footS, fl), size, Math.max(size * 0.75, fl)), by = fh - p.b - fs * 1.2 * this.twoRowFoot(i, d, fs, W).rows - 8
          const top = low + 4, room = (s: number) => Math.floor((by - 6 - top) / (s * 1.2))
          let ss = Math.min(Math.max(fs, Math.min(size * 0.8, 16)), this.sumCap / o.k)
          while (ss - 0.5 >= fl && this.fitsLines(d.summary, ss, W) > room(ss)) ss -= 0.5
          if (room(ss) >= 1) below('summary', top, ss, this.text(i, 'summary', d.summary, { ...base, size: ss, color: COLORS.body, ly: top, maxLines: room(ss), whole: true }))
          if (this.shows(i, 'summary') && d.kind === 'epic') this.sums.push(ss * o.k)
        }
        // A folded epic names its items in the room its card leaves over its bar, one a line at 12 px or more, the last saying
        // how many more where they do not all fit, set on its bar (1440 Payments Q3: "Refunds without tickets" left 80 px blank
        // between its goal and its bar under a 135 px band that said "1 epic, 5 items"; 390 Harbor This month: "Search that
        // finds things" 67 px over its bar beside another epic, and Payments Q3's list 52 px over it).
        const kids = this.tree.children[i]
        if (d.kind === 'epic' && kids.length && !cut && this.shows(i, 'title')) {
          const fl = Math.ceil((this.footPxAt(i, size * o.k) / o.k) * 4) / 4, fs = Math.min(Math.max(footS, fl), size, Math.max(size * 0.75, fl)), by = fh - p.b - fs * 1.2 * this.twoRowFoot(i, d, fs, W).rows - 8
          // At its foot's size, stepping down toward 12 px until every name has its line.
          const n = kids.length, top = low + 8, fits = (s: number) => Math.floor((by - 8 - top) / (s * 1.2)), least = READ_FLOOR_PX / o.k
          let ls = Math.max(fs, least)
          while (fits(ls) < n && ls - 0.5 >= least) ls -= 0.5
          const rows = fits(ls), shown = rows >= n ? n : rows >= 3 ? rows - 1 : 0
          if (shown > 0) {
            const lines = kids.slice(0, shown).map(k => `· ${this.data[k].title}`)
            if (shown < n) lines.push(`and ${n - shown} more`)
            const ly = Math.max(top, by - 8 - lines.length * ls * 1.2)
            below('list', ly, ls, this.text(i, 'list', lines.map(l => this.wrap(l, ls, false, W, 1)[0]).join('\n'), { ...base, size: ls, color: COLORS.body, ly, maxLines: lines.length, breaks: true }))
          }
        }
        tail(size, true)
        break
      }
      case 'product': {
        // The goal's two lines are reserved first; the name takes one line, shrinking to fit before it is cut short, and
        // never larger than the names of the portfolio's other cards (productShare): one name size per grid.
        // Its name's size from its whole card, never shrunk to the part the map's edge leaves: a cut card draws its name at
        // that size in the part that shows, whole or not at all. A name that does not fit one line takes two: cut to one
        // line, products that share a prefix ("Atlas Notifications", "Atlas Warehouse Ops") would all read "Atlas…".
        const f = this.productFace(i, o.k, lw, lh, p), { size, two, top, gy, gs } = f
        // No lifetime progress bar on the portfolio (Astra 6.3 review 3, proposal A: twelve near-identical bars said little):
        // its status lines, bottom up, under the words above by 4 px or not at all.
        const status = () => { if (f.fs * o.k >= META_PX - 0.01) this.drawStatus(i, base, f.status, fh - p.b - f.status.length * f.fs * 1.2, f.fs, low + Math.min(4, 4 / o.k)) }
        titled(size, top + (two ? 8 : 12 + (30 - size) * 0.6), two ? 2 : 1, this.titleColor(o))
        // A card the map's foot cuts to less than a line of its name keeps its icon and place across, its name stepped down to
        // the line that shows (320 portfolio: Trailhead's 28 px under its siblings' 27 px names was a 13 px label).
        for (let s = size * 0.95; edge && !this.shows(i, 'title') && s * o.k >= PARENT_PX; s *= 0.95) titled(s, top + 12, 1, this.titleColor(o))
        // A product the map's edge cuts too narrow for its name at its size keeps it as a small label pinned in the part that
        // shows, as a band the top edge cuts does: no product on the map is a nameless sliver (a pinch stopped in a gutter).
        // With CUT_FACE_PX or more of it in view both ways it keeps its bar and foot under that label (390: a 174 x 172 px
        // part of Trailhead after flicks said only its name).
        if (cut && !this.shows(i, 'title')) {
          const kept = Math.min(lw, lh) * o.k >= CUT_FACE_PX
          // Its label there as large as it goes whole, up to its name's size, so its foot is never larger than it.
          let px = PARENT_PX
          if (kept) for (let s = size * o.k; s > PARENT_PX; s *= 0.9) if (this.labelSpots(i, [o.x, o.y, lw * o.k, lh * o.k], s, false).length) { px = s; break }
          pin(px)
          const label = this.labels.get(`${i}|tsticky`)?.t
          if (kept && label?.visible) {
            const b = label.getBounds()
            low = (b.y + b.height - o.y) / o.k
            status()
          }
          break
        }
        if (!this.shows(i, 'title')) break
        // The goal comes last: the lines it needs in what the name and the foot leave (productFace), and none on any card
        // where one card of the grid has none for it (goalLines). A cut card's goal is whole or not drawn.
        const lines = this.goalLines() > 0 ? Math.min(two ? 2 : 3, this.fitsLines(d.goal, gs, W), f.lines) : 0
        if (lines > 0) below('goal', gy, gs, this.text(i, 'goal', d.goal, { ...base, size: gs, color: d.ended ? staleColor() : COLORS.body, ly: gy, maxLines: lines, whole: cut }))
        // What it holds (model.ts insideText), one line under its whole goal, where every closed product has room for it.
        const is = this.insideSize()
        if (lines > 0 && is > 0) below('inside', gy + lines * gs * 1.2 + INSIDE_GAP, is, this.text(i, 'inside', d.sub, { ...base, size: is, color: metaColor(COLORS.product), ly: gy + lines * gs * 1.2 + INSIDE_GAP, whole: true }))
        if (lines > 0 && !cut) this.columnStrip(i, o, p.l, W, gy + lines * gs * 1.2 + (is > 0 ? INSIDE_GAP + is * 1.2 : 0), gy + f.room)
        status()
        break
      }
      case 'horizon': {
        titled(26, p.t - 4, 1, light)
        if (!this.shows(i, 'title')) break
        if (d.sub) below('sub', p.t + 29, 15.5, this.text(i, 'sub', d.sub, { ...base, size: 15.5, color: metaColor(tone), ly: p.t + 29, face: 'mono' }))
        const gy = p.t + (d.sub ? 50 : 34)
        // A cut column's goal takes the lines its part holds above the foot, whole or not at all.
        const lines = cut ? Math.min(d.sub ? 3 : 4, Math.floor((fh - p.b - footS * 1.2 - 4 - gy) / (16 * 1.2))) : d.sub ? 3 : 4
        if (lines > 0) below('goal', gy, 16, this.text(i, 'goal', d.goal, { ...base, size: 16, color: d.ended ? staleColor() : COLORS.body, ly: gy, maxLines: lines, whole: cut }))
        tail(26, false)
        break
      }
      case 'done':
        titled(26, p.t - 4, 1, light)
        tail(26, false)
        break
    }
  }

  /**
   * How far down its forms (footNotes) the tally on every closed card of this kind on the map goes this frame (footKind): the
   * furthest any of them must go to fit its line at its full size on its whole card, so one view says one form, and a sliver
   * the map's edge leaves of a card never shortens the others' (a 260 px epic dropped its "of 3" for a 15 px sliver of another).
   */
  private footLevel(kind: string): number {
    if (this.levelMemo.frame !== this.frameNo) {
      const levels = new Map<string, number>()
      const walk = (parent: number) => {
        for (const c of this.tree.children[parent]) {
          if (!this.onScreen(c, 4)) continue
          if (this.tree.children[c].length && this.innerShown(c) > 0.02) { walk(c); continue }
          const d = this.data[c], notes = footNotes(d.progress, d.foot), part = notes.length > 1 ? this.facePart(c, true) : null
          if (!part || this.footRows(c) === 2) continue
          const full = Math.min(15.5 * 1.3, Math.max(15.5, Math.ceil((this.footPxAt(c) / part.k) * 4) / 4)), W = part.lw - part.p.l - part.p.r
          // An epic's longer form says more (how many of its items are elsewhere, or here): it shrinks to three quarters
          // before it is shortened (shrinkFirst). A product's says only "items": it is shortened first.
          const s = shrinkFirst(d) ? Math.max(Math.ceil((this.footPxAt(c) / part.k) * 4) / 4, full * 0.75) : full
          const at = notes.findIndex(n => this.footLine(d, n, s, W, { blocked: true, alert: true }).fits)
          levels.set(footKind(d), Math.max(levels.get(footKind(d)) ?? 0, at < 0 ? notes.length - 1 : at))
        }
      }
      walk(0)
      this.levelMemo = { frame: this.frameNo, levels }
    }
    return this.levelMemo.levels.get(kind) ?? 0
  }
  private levelMemo = { frame: -1, levels: new Map<string, number>() }

  /**
   * The lines card i's foot may take: two for an epic whose items sit in more than one horizon ("0 of 4 done" over "This
   * week 3 · This month 1": model.ts spreadFoot), on every map, as its card keeps the room (layout.ts rowCardHeight,
   * timeline.ts deskCardHeight): the foot is what says where the rest of the epic is.
   */
  private footRows(i: number): 1 | 2 {
    const d = this.data[i]
    return d.kind === 'epic' && !!d.progress && !!d.spread ? 2 : 1
  }

  /**
   * The lines of a two-row foot (footRows) at `size` units in lines `wrap` wide: its longest form on one line, else its
   * longest broken where its dot was ("0 of 3 done" over "epic in This week"), else its shortest on one.
   */
  private twoRowFoot(i: number, d: NodeData, size: number, wrap: number): { lines: string[]; rows: 1 | 2 } {
    if (this.footRows(i) === 1) return { lines: [], rows: 1 }
    const all = footNotes(d.progress, d.foot), fits = (s: string) => (this.width(s, false) * size) / FONT_PX <= wrap
    // Broken before its dot, the dot dropped: the line break says it (390 "0 of 3 done ·" hung over "1 elsewhere").
    const split = (s: string) => { const k = s.indexOf(' · '); return k < 0 ? [s] : [s.slice(0, k), s.slice(k + 3)] }
    const one = all.find(fits), two = all.find(s => split(s).length === 2 && split(s).every(fits))
    return one === all[0] || !two ? { lines: [one ?? all.at(-1)!], rows: 1 } : { lines: split(two), rows: 2 }
  }

  /**
   * The foot line's tally and size where it fits on one line `wrap` units wide with what goes beside it (a blocked card's
   * "blocked by N", new material: `on` says which of them stay on it), at `full` or shrunk to three quarters, in its
   * shorter forms (footNotes from footLevel; an epic's shrinks before it is shortened); null where it does not (what is
   * left off then needs the line above the bar).
   */
  private footFit(i: number, d: NodeData, full: number, k: number, wrap: number, on: FootOn, floor = this.footPxAt(i)): { note: string; size: number } | null {
    const all = footNotes(d.progress, d.foot), notes = all.slice(Math.min(this.footLevel(footKind(d)), all.length - 1))
    const least = Math.max(Math.ceil((floor / k) * 4) / 4, full * 0.75)
    const sizes = [full, ...[0.9, 0.8, 0.75].map(f => Math.max(least, full * f))]
    const tries = shrinkFirst(d) ? notes.flatMap(note => sizes.map(size => ({ note, size }))) : sizes.flatMap(size => notes.map(note => ({ note, size })))
    return tries.find(c => this.footLine(d, c.note, c.size, wrap, on).fits) ?? null
  }

  /**
   * One foot line at `size` in a line `wrap` units wide, as foot() draws it: "blocked by N" in bold where `on.blocked`, then
   * the tally after its dot ("·  3 of 5 done", `lead` units in, in `room` units), new material on the right where
   * `on.alert`. `fits` is whether the tally is drawn whole there, read off the same wrap text() draws it with, so the
   * measure and the drawing never disagree (the program's "2 blocked" cards were measured to fit and drew no tally at all).
   */
  private footLine(d: NodeData, note: string, size: number, wrap: number, on: FootOn) {
    const blocked = d.blockers && on.blocked ? blockText(d) : ''
    const lead = blocked ? (this.width(`${blocked}  `, true) * size) / FONT_PX : 0
    const room = wrap - lead - (on.alert && d.alert ? (this.width(`${d.alert}  `, true) * size) / FONT_PX : 0)
    const text = blocked ? `·  ${note}` : note
    return { blocked, lead, room, text, fits: room > 0 && !this.wrap(text, size, false, room, 1).some(l => l.includes('…')) }
  }

  /**
   * The foot line: a blocked card's "blocked by N" in amber (the lock is its icon), then the neutral note (a count of
   * quotes, a tally) in the card's meta colour; a product's new material in amber on the right.
   */
  private foot(i: number, d: NodeData, tone: number, base: Box & { lx: number; wrap: number; whole: boolean }, ly: number, full: number, right: number, top: number, floor = this.footPxAt(i)) {
    const two = this.footRows(i) === 2 ? this.twoRowFoot(i, d, full, base.wrap) : null
    // Its two lines set as they are given (twoRowFoot measured each), one label.
    if (two) { this.text(i, 'foot', two.lines.join('\n'), { ...base, size: full, color: d.spread ? COLORS.dim : metaColor(tone), ly, maxLines: two.lines.length, whole: true, breaks: true }); return }
    const blocked = d.blockers ? blockText(d) : ''
    // A tally is never cut: where its line is short (beside new material, in a narrow card) it says "3 of 48 done" for
    // "3 of 48 items done" and "0 of 3 done" for "0 of 3 done · epic in This week" (footNotes), shrinking toward its
    // floor; where even that does not fit beside new material, the alert takes the line above the progress bar. Every card
    // of its kind on the map says its tally in the same form (footLevel): never "3 of 52 done" beside "3 of 53 items done".
    const all = footNotes(d.progress, d.foot), notes = all.slice(Math.min(this.footLevel(footKind(d)), all.length - 1))
    const least = Math.max(Math.ceil((floor / base.k) * 4) / 4, full * 0.75)
    // Each of these in turn: everything on the foot line; the alert on the line above the bar; the blocked count there too,
    // the tally alone on its line (the program's 240-unit cards hold "2 blocked · 3 of 51 done" at no size over its 12 px
    // floor). What goes above goes only where that line clears the words over it (`top`); else the foot line keeps
    // the blocked count and drops the alert, as it always did.
    const ways: FootOn[] = [{ blocked: true, alert: true }, ...(d.alert ? [{ blocked: true, alert: false }] : []), ...(d.blockers ? [{ blocked: false, alert: false }] : [])]
    const fit = ways.flatMap(on => { const p = this.footFit(i, d, full, base.k, base.wrap, on, floor); return p ? [{ ...p, on }] : [] })[0]
    const roomAbove = (size: number) => ly - 11 - size * 1.2 >= top
    const pick = fit && (fit.on.blocked && fit.on.alert || roomAbove(fit.size)) ? fit
      : { ...(this.footFit(i, d, full, base.k, base.wrap, { blocked: true, alert: false }, floor) ?? { note: notes.at(-1)!, size: least }), on: { blocked: true, alert: false } }
    const { note, size, on } = pick, above = ly - 11 - size * 1.2, aboveOk = roomAbove(size)
    // The note ends short of the new-material alert on the right, so the two never run into each other (footLine).
    const line = this.footLine(d, note, size, base.wrap, on)
    if (blocked) this.text(i, 'block', blocked, { ...base, size, color: COLORS.warn, ly: on.blocked ? ly : above, bold: true })
    // The note is whole or not drawn: never "blocked by 1 · 2…".
    if (note) this.text(i, 'foot', line.text, { ...base, lx: base.lx + line.lead, wrap: line.room, size, color: d.spread ? COLORS.dim : metaColor(tone), ly, whole: true })
    // New material is routine, not risk: a quiet lilac mark (the voice not read yet), never the saffron of a blocker.
    if (d.alert && (on.alert || aboveOk)) this.text(i, 'alert', d.alert, { ...base, size, color: isEndedAlert(d) ? staleColor() : COLORS.source, ly: on.alert ? ly : above, right: true, lx: right })
  }

  /**
   * The least a column band's goal, dates and Done's count are drawn at, in its units at scale k in a band hh units tall
   * (quarter units): BAND_PX, and on a narrow map READ_FLOOR_PX in the product that is the place, whose columns are what it
   * reads by (390 Atlas Payments drew 10.5 px goals and 11 px dates under 15.8 px names), save where that costs its goals
   * their second line (twoLineGoal: 200% drew This month's goal whole on two lines at 11.4 px, one cut at 12).
   */
  private goalFloor(i: number, k: number, hh: number) {
    const q = (px: number) => Math.ceil((px / k) * 4) / 4, fl = q(BAND_PX), read = q(READ_FLOOR_PX)
    if (this.cam.w >= NARROW_W || this.tree.parent[i] !== this.place) return fl
    return twoLineGoal(hh, goalPad(fl)) >= fl && twoLineGoal(hh, goalPad(read)) < read ? fl : read
  }

  /**
   * The header band of an open container: icon and name, what it says on the right, a horizon's goal, a progress bar.
   * `band` is the band's own strength; o.alpha is its words', which arrive once the closed face is gone.
   */
  private header(i: number, d: NodeData, tone: number, frame: Box, w: number, h: number, band: number) {
    const hh = (headerShare(this.tree, i) * h) / frame.k
    // A band the map's side cuts sets its words in its clear part (`o`, LW units wide): a cut column
    // keeps its name and goal rather than drop them. A band cut at the top or bottom keeps its own frame.
    const [cx, , cw, ch] = mapPart([frame.x, frame.y, w, hh * frame.k], this.cam.w, this.cam.h)
    const side = cw > 0 && ch >= hh * frame.k - 1
    let o = side ? { ...frame, x: cx } : frame
    const LW = (side ? cw : w) / frame.k
    const g = this.bodies
    const r = corner(o.k)
    // The band: a strip with the card's rounded top corners, filled once so a tint does not double up.
    const bh = hh * o.k, { x: fx, y: fy } = frame
    // Only a band painted keeps chips off it (this.frames): a strip too thin for its name is not drawn, nor walls off a gutter.
    // The height painted is kept on the band (__zbBands' fill), for the browser test of a vacant band.
    const fill = (fh = bh) => { this.frames.push([fx, fy, w, bh]); g.moveTo(fx, fy + fh).lineTo(fx, fy + r).arcTo(fx, fy, fx + r, fy, r).lineTo(fx + w - r, fy).arcTo(fx + w, fy, fx + w, fy + r, r).lineTo(fx + w, fy + fh).closePath()
      .fill({ color: bandFill(tone), alpha: band }); const b = this.bands.findLast(b => b.i === i); if (b) b.fill = fh }
    const light = iconColor(tone), meta = metaColor(tone)
    // Once a card inside is the place, this band is only the frame around it: its words go, so a parent's goal is
    // not drawn huge and cut by the map's top behind the place's own band; the strip of it on the map names it small and
    // muted, so no landing opens under a wordless band. A strip too thin for its name is not drawn at all: its edge
    // would be a rule across the view (a phone's item landing) saying nothing.
    if (this.frame(i)) {
      const left = Math.max(fx, 0) + 12, right = Math.min(fx + w, this.cam.w) - 12, bottom = Math.min(fy + bh, this.cam.h)
      // Its name sits below a notice docked across the map's top over the strip (200%: it cut "This week" in half).
      const under = this.clearTop(Math.max(fy, 0), left, right), top = under > Math.max(fy, 0) ? under + 4 : Math.max(fy, 0)
      if (bottom - top < PARENT_PX * 1.2 + 6) return
      for (const px of new Set([this.stripPx(i, bottom - top), PARENT_PX])) {
        this.text(i, 'hparent', this.mapName(i), { k: 1, x: left, y: top + (bottom - top - px * 1.2) / 2, alpha: frame.alpha, dim: frame.dim, lx: 0, ly: 0, size: px, color: meta, wrap: right - left, whole: true })
        if (this.shows(i, 'hparent')) break
      }
      // A strip whose name is not drawn (under an overlay, or no room beside it) goes with it.
      if (this.shows(i, 'hparent')) fill()
      return
    }
    // Band words stop growing at BAND_TITLE_PX for the name (the rest in step): a band is a heading, not a poster.
    const title = d.kind === 'product' ? 0 : d.kind === 'horizon' || d.kind === 'done' ? COLUMN_TITLE : this.epicName(i, o.k)
    // A neighbour's band is capped by the place (placeCap) as its cards are: it never outshines the place.
    const capPx = Math.min(BAND_TITLE_PX, this.neighbourCap(i))
    const f = title ? Math.min(1, capPx / (title * o.k)) : 1, z = (v: number) => v * f
    // On a narrow map a neighbour peeking past the place whose capped words fill under a third of its band is a faint
    // tint under them, not a slab: 390 Refunds' landing showed the next column as a 140 px band round 11 px words.
    const quiet = this.cam.w < NARROW_W && f < 1 && this.outside(i) && title * f * o.k * 1.2 * 3 < bh
    if (quiet) band *= PEEK_BAND
    // A column scrolled so its name passes under the map's top keeps its icon and name at its band size on one line at the
    // map's top, and its band shrinks to that line: 390 This month after a short drag was a 95 px empty band round a 22 px
    // name with no icon. Where the band's part on the map is shorter than that line, the strip's label (pinName) names it.
    if ((d.kind === 'horizon' || d.kind === 'done') && fy + 4 * o.k < -1) {
      const row = this.bandRow(i), room = (LW - 18) * o.k
      // Shrunk to fit its line as a band's name is, to four fifths at least (titled).
      let px = row
      while (px > row * 0.8 && (this.width(this.mapName(i), true) * px) / FONT_PX > room - px * (ICON + ICON_GAP)) px = Math.max(row * 0.8, px - row * 0.04)
      // Its line starts below a notice docked over the map's top (clearTop), the band filled under the notice too; where the
      // band left below the notice is short of that line, the name steps down to fit it, to a strip label's size at least
      // (320 This week under the two-line notice was a wordless 26 px band).
      const t0 = this.clearTop(0, fx, fx + w)
      if (t0 > 0) while (px > PARENT_PX && !this.stuckBand(i, px)) px = Math.max(PARENT_PX, px - row * 0.04)
      const pad = Math.max(4, px * 0.25), strip = t0 + bandLine(px), lead = px * (ICON + ICON_GAP)
      if (this.stuckBand(i, px)) {
        this.text(i, 'htitle', this.mapName(i), { ...o, k: 1, x: o.x + 9 * o.k, y: t0 + pad, lx: lead, ly: 0, size: px, wrap: (LW - 18) * o.k - lead, maxLines: 1, color: this.titleColor(o), bold: true, lead, whole: true })
        if (this.shows(i, 'htitle')) {
          this.icon(i, 'hicon', this.glyph(d), d.blockers ? COLORS.warn : light, { ...o, k: 1, x: o.x + 9 * o.k, y: t0 + pad, lx: 0, ly: (px * 1.2 - px * ICON) / 2, size: px * ICON })
          this.frames.push([fx, 0, w, strip])
          g.rect(fx, 0, w, strip).fill({ color: bandFill(tone), alpha: band })
          return
        }
      }
      // On a phone a column scrolled past its band, while it is the place, keeps one stuck line over its cards: its icon
      // and name at 16 to 18 px (390 This week scrolled 100 px was a wordless 9 px strip). Its cards' words keep out of it
      // (`stuck`), and it is painted over their bodies once they are drawn (drawCard).
      if (!this.stuckBand(i, px) && i === this.place && this.cam.w < NARROW_W) {
        let sp = Math.min(STUCK_PX_MAX, Math.max(STUCK_PX_MIN, row))
        while (sp > STUCK_PX_MIN && (this.width(this.mapName(i), true) * sp) / FONT_PX > room - sp * (ICON + ICON_GAP)) sp = Math.max(STUCK_PX_MIN, sp - 0.5)
        const spad = Math.max(4, sp * 0.25), sl = t0 + bandLine(sp), slead = sp * (ICON + ICON_GAP)
        this.text(i, 'htitle', this.mapName(i), { ...o, k: 1, x: o.x + 9 * o.k, y: t0 + spad, lx: slead, ly: 0, size: sp, wrap: room - slead, maxLines: 1, color: this.titleColor(o), bold: true, lead: slead, whole: true })
        if (this.shows(i, 'htitle')) {
          this.icon(i, 'hicon', this.glyph(d), d.blockers ? COLORS.warn : light, { ...o, k: 1, x: o.x + 9 * o.k, y: t0 + spad, lx: 0, ly: (sp * 1.2 - sp * ICON) / 2, size: sp * ICON })
          this.frames.push([fx, 0, w, sl])
          this.stuck = { i, r: [fx, 0, w, sl], color: bandFill(tone), alpha: band }
          return
        }
      }
      // Never a wordless remnant of a band at the map's top too thin to name it.
      if (fy + bh < 12) return
    }
    // A column's band is filled once its words are laid out: to them and BAND_AIR_PX more (below the switch); a desktop
    // product's lead band fills itself (leadBand), to its compact line where its top has gone past the map's.
    const leads = d.kind === 'product' && !!d.lead && this.tree.nodes[i].timeline === 'block' && !!this.tree.nodes[i].size
    if (d.kind !== 'horizon' && !leads) fill()
    let wordsU = hh
    const base = { ...o, wrap: LW - 16, lx: 9 }
    // A name that does not fit its line shrinks (to four fifths, not under the band's floor), then takes a second line
    // where the band has room, before it is cut short. Its size and lines are the whole band's (`full` units, the band
    // uncut by the map's side): a band the map's side cuts sets its name at that size in the part that shows, whole or
    // not at all, so a pan never resizes it.
    const LW0 = w / frame.k
    const titled = (size: number, ly: number, wrap: number, room = size * 1.2, fixed = false, full = wrap + LW0 - LW) => {
      const fits = (v: number) => (this.width(this.mapName(i), true) * v) / FONT_PX <= full - v * (ICON + ICON_GAP)
      const least = fixed ? size : Math.min(size, Math.max(size * 0.8, BAND_PX / o.k))
      let v = size
      while (v > least && !fits(v)) v = Math.max(least, v - size * 0.04)
      const two = !fits(v) && room >= 2 * v * 1.2
      if (two) ly = Math.max(1, ly - v * 0.6)
      const lead = v * (ICON + ICON_GAP)
      this.text(i, 'htitle', this.mapName(i), { ...base, lx: 9 + lead, wrap: wrap - lead, size: v, color: this.titleColor(o), ly, bold: true, maxLines: two ? 2 : 1, lead, whole: side })
      // The icon goes with its name: a name cut by the map's edge leaves no lone icon behind.
      if (this.shows(i, 'htitle')) this.icon(i, 'hicon', this.glyph(d), d.blockers ? COLORS.warn : light, { ...o, lx: 9, ly: ly + (v * 1.2 - v * ICON) / 2, size: v * ICON })
      // The width the name takes, icon included, in band units.
      return lead + Math.min(wrap - lead, (this.width(this.mapName(i), true) * v) / FONT_PX)
    }
    switch (d.kind) {
      case 'product': {
        // Sized against its columns' bands, not its own: the name at most COLUMN_TITLE_K times a column's name, its
        // tally at a column's name size, and new material on a second line at a column's date size.
        // The name centred in the band on the left; the tally over the new-material alert, centred on the right, smaller
        // than the name (productWords): new material under the tally where the band holds both lines, else on the tally's
        // line after it ("0 of 4 done · 1 new source"), never across the band's bottom rule. A band with no room for the
        // tally beside the name names the product alone.
        // A desktop's product states its vision and its plans in its band, over its timeline (leadBand).
        if (leads && this.leadBand(i, d, o, base, LW, LW0, hh, titled, frame, band, tone, fill)) break
        // Sized on the whole band (LW0), never the part the map's side leaves: a pan never resizes the name.
        const { t, notes, band: words } = this.productWords(i, LW0, o.k, capPx)
        const name = words ? words.name : t, top = Math.max(1, (hh - 1.6 - name * 1.2) / 2)
        titled(name, top, words ? LW - 18 - words.tallyWidth - words.gap : LW - 18, hh - 1.6 - top, !!words)
        this.progress(d, tone, { ...frame, alpha: band, lx: 0, ly: hh - 1.6, len: w / frame.k, th: 1.6 })
        // One rule per card: a band whose name is not drawn draws none of its words.
        if (!this.shows(i, 'htitle') || !words) break
        const small = words.tally, stacked = words.stacked, note = notes[words.note]
        const rtop = Math.max(0.5, (hh - 1.6 - small * 1.2 * (d.alert && stacked ? 2 : 1)) / 2)
        const alertW = d.alert ? this.width(d.alert, true) : 0, dotW = this.width('  ·  ', false)
        const noteRight = stacked ? LW - 9 : LW - 9 - ((alertW + dotW) * small) / FONT_PX
        // A change inside lights the tally to the names' ink for as long as the changed card's edge is lit.
        const lit = Math.pow(this.glow.get(i) ?? 0, 0.6)
        this.text(i, 'hfoot', stacked ? note : `${note}  ·`, { ...base, size: small, color: lit > 0.02 ? mix(COLORS.body, COLORS.fresh, lit) : COLORS.body, ly: rtop, right: true, lx: stacked ? noteRight : noteRight + (this.width('  ·', false) * small) / FONT_PX, wrap: LW / 2 })
        if (d.alert) this.text(i, 'halert', d.alert, { ...base, size: small, color: isEndedAlert(d) ? staleColor() : COLORS.source, ly: stacked ? rtop + small * 1.2 : rtop, right: true, lx: LW - 9, wrap: LW / 2 })
        break
      }
      // A product's columns have a COLUMN_BAND-unit band: type sized to it, so their names and goals read at the
      // product's fit (a 1440 screen draws a column at about two thirds of a px per unit).
      case 'horizon': {
        // Every column of a product draws its goal at one size: the largest every one of them fits whole at, on one line
        // or two, not under its floor (bandGoal).
        // At the size the product's row of columns shares (bandRow): a column the map cuts keeps it, whole or not at all.
        const name = this.bandRow(i) / o.k, used = titled(name, 4, LW - 18, undefined, true)
        const fl = this.goalFloor(i, o.k, hh), subS = Math.min(z(COLUMN_TITLE), Math.max(z(COLUMN_SUB), fl))
        // Its goal under its name by NAME_OVER at least: a name too small to stand over a goal at its floor leaves it to Details.
        const top = goalUnder(name, subS, fl), s = top == null ? 0 : this.bandGoal(this.tree.parent[i], top, fl, hh)
        // Where its words end, in band units, on the whole band: a neighbour the map's side cuts, its name not drawn, ends
        // where it would have, so a row's bands end alike.
        {
          const two = this.fitsLines(d.goal, s, LW0 - 18) > 1 && s <= twoLineGoal(hh, goalPad(fl)) + 1e-9
          wordsU = top == null ? 4 + name * 1.2 : Math.max(4 + name * 1.2, (two ? GOAL_TWO_Y : 38 + (subS - s) * 0.6) + (two ? 2 : 1) * s * 1.2)
        }
        if (!this.shows(i, 'htitle')) break
        // The window ("30 Nov–6 Dec") sits right of the name on its baseline, at most SUB_K of the name's size (it never
        // competes with it: "Jul to Sep" was 34 px beside a 40 px "Q3 2027"), sized to the room left beside it, where that
        // is at least its floor and 11 px, 6 px clear of the name and SUB_PAD_PX in from the band's edge, or, in a band too
        // narrow for that, as far in as the name is from the other edge (9 units: Harbor's This week at 1440); else the band
        // leaves it to the column's closed face and Details. Under a name whose SUB_K is under that floor, the window takes the
        // floor where that is at most SUB_K_FLOOR of the name: a phone's 15.8 px column names keep their dates.
        const gap = Math.min(9, 6 / o.k), dfl = Math.max(fl, Math.max(11, this.footPx) / o.k), most = Math.max(name * SUB_K, dfl <= name * (fl * o.k >= READ_FLOOR_PX - 1e-6 ? SUB_K_READ : SUB_K_FLOOR) + 1e-9 ? dfl : 0)
        const at = (pad: number) => {
          const fit = d.sub ? Math.min(subS, most, ((LW - pad - (9 + used + gap)) * FONT_PX) / Math.max(1, this.width(d.sub, 'mono'))) : 0
          return { pad, size: fit >= dfl - 1e-9 ? Math.max(dfl, Math.floor(fit * 4) / 4) : 0 }
        }
        const wide = at(Math.max(9, SUB_PAD_PX / o.k)), { pad, size: subAt } = wide.size >= dfl - 1e-9 ? wide : at(9)
        if (subAt >= dfl - 1e-9) this.text(i, 'hsub', d.sub, { ...base, size: subAt, color: meta, ly: 4 + (name - subAt) * 0.9, right: true, lx: LW - pad, wrap: (this.width(d.sub, 'mono') * subAt) / FONT_PX + 4, face: 'mono' })
        // Measured first: two lines where the band holds them clear of its foot (twoLineGoal), else one ending in "…" (its
        // whole goal is in Details), never a line over the band's edge.
        const need = this.fitsLines(d.goal, s, LW - 18), lines = need > 1 && s <= twoLineGoal(hh, goalPad(fl)) + 1e-9 ? 2 : 1
        // A plan its product's band states whole this frame (leadBand) is not said again, cut, under its column's name.
        const stated = (d.horizon === 'week' || d.horizon === 'month') && this.shows(this.tree.parent[i], 'hgoal0')
        if (top != null && !stated) this.text(i, 'hgoal', d.goal, { ...base, size: s, color: d.ended ? staleColor() : COLORS.body, ly: lines === 2 ? GOAL_TWO_Y : 38 + (subS - s) * 0.6, maxLines: lines })
        // Its name drawn and its goal not (stated above, or no room for it whole): the band ends under its name, not where the
        // goal would have ended (1440 Passkeys first's page drew This month's band 130 px deep round its name alone).
        if (!this.shows(i, 'hgoal')) wordsU = 4 + name * 1.2
        break
      }
      case 'done':
        // Done's band says what it holds on a line of its own: "3 finished items".
        titled(this.bandRow(i) / o.k, 4, LW - 18, undefined, true)
        if (!this.shows(i, 'htitle')) break
        // It shrinks toward its floor as a goal does, then says only how many ("4 finished"): never "3 items and 1 epic…".
        {
          // At the size its sibling columns draw their goals.
          const fl = this.goalFloor(i, o.k, hh), top = goalUnder(this.bandRow(i) / o.k, Math.min(z(COLUMN_TITLE), Math.max(z(COLUMN_SUB), fl)), fl)
          if (top == null) break
          const s0 = this.bandGoal(this.tree.parent[i], top, fl, hh)
          const [note, s] = this.fitLine([d.foot, d.sub], false, s0, fl, LW - 18)
          this.text(i, 'hfoot', note, { ...base, size: s, color: meta, ly: 38 + (s0 - s) * 0.6 })
        }
        break
      default:
      if (laned(this.tree, i)) {
        // An epic read by width: its name, then its count under it at its name over LANED_FOOT in the longest form that fits
        // the band's width ("0 of 3 done · 1 elsewhere" whole at 320), the pair centred down the band over its bar.
        const name = z(title), fl = Math.ceil((BAND_PX / o.k) * 4) / 4, fs = Math.max(fl, name / LANED_FOOT)
        const top = Math.max(1, (hh - 1.2 - (name + fs) * 1.2 - 2) / 2)
        titled(name, top, LW - 18, name * 1.2, false, LW0 - 18)
        if (d.progress) this.progress(d, tone, { ...frame, alpha: band, lx: 0, ly: hh - 1.2, len: w / frame.k, th: 1.2 })
        if (!this.shows(i, 'htitle')) break
        const [note, s] = d.blockers ? [`blocked by ${d.blockers}`, fs] : this.fitLine(footNotes(d.progress, d.foot), false, fs, fl, LW - 18)
        this.text(i, 'hfoot', note, { ...base, size: s, color: d.blockers ? COLORS.warn : meta, ly: top + name * 1.2 + 2, lx: 9, wrap: LW - 18, bold: !!d.blockers, whole: true })
        break
      } else {
        // At its 10.5 units, or grown over its cards' names (epicName) with its foot, its room and its place in the band in step.
        const grow = title / 10.5, foot = 8 * grow, nameY = grow > 1 ? Math.max(1, (hh - 1.2 - z(title) * 1.2) / 2) : 5.5, footY = grow > 1 ? Math.max(1, (hh - 1.2 - z(foot) * 1.2) / 2) : 7.5
        const used = titled(z(title), nameY, Math.min(130 * grow, LW - 18), hh - 2, false, Math.min(130 * grow, LW0 - 18))
        if (d.progress) this.progress(d, tone, { ...frame, alpha: band, lx: 0, ly: hh - 1.2, len: w / frame.k, th: 1.2 })
        if (!this.shows(i, 'htitle')) break
        // In a cut band the note on the right keeps clear of the name, or is left out.
        // Its foot in the longest form that fits beside the name ("0 of 3 done · epic in This week", else "0 of 3 done"), whole
        // in that room or not drawn: never cut ("3 of 5 here · epic in This…" at 1440).
        const room = LW - 9 - (9 + used + 8), note = d.blockers ? `blocked by ${d.blockers}` : this.fitLine(footNotes(d.progress, d.foot), false, z(foot), z(foot), room)[0]
        if (side && 9 + used + 8 + (this.width(note, !!d.blockers) * z(foot)) / FONT_PX > LW - 9) break
        this.text(i, 'hfoot', note, { ...base, size: z(foot), color: d.blockers ? COLORS.warn : meta, ly: footY, right: true, lx: LW - 9, wrap: room, bold: !!d.blockers, whole: true })
      }
    }
    // A column's band ends BAND_AIR_PX under its words, not at its layout's depth: 1440 Q3 2027's band stood 120 px empty
    // under "1 epic, 5 items" (council R23 F8). Its cards stay where they are, on the column's body; chips keep off the
    // whole band as before (this.frames), so a link's stub at 200% Q3 stays a stub, not a chip in the freed strip.
    if (d.kind === 'horizon') {
      const fh = Math.min(bh, wordsU * o.k + BAND_AIR_PX), b = this.bands.findLast(b => b.i === i)
      fill(fh)
      if (b) b.fill = fh
    }
    // A band whose name is not drawn (past an edge of the map, under the minimap, too long for the part that shows) is named
    // by a label pinned in the part that shows (pinName): a column wheeled into and panned, a 320 phone's epic band wider
    // than the map, Later's band at the foot of 390's week landing, the quarters beside 1440's Q3.
    if (!this.shows(i, 'htitle')) {
      const shown = Math.min(fy + bh, this.cam.h) - Math.max(fy, 0), cutY = fy < -0.5 || fy + bh > this.cam.h + 0.5
      for (const px of new Set([cutY ? this.stripPx(i, shown) : PARENT_PX, PARENT_PX])) this.pinName(i, 'hsticky', [fx, fy, w, bh], frame, px)
    }
  }

  /** Whether column i's band, its top past the map's top, still has the line on the map its name keeps at `px` there (header). */
  private stuckBand(i: number, px: number): boolean {
    const kind = this.data[i].kind
    if (kind !== 'horizon' && kind !== 'done') return false
    const [x, y, w, h] = this.screenRect(i)
    return y < -0.5 && y + headerShare(this.tree, i) * h >= this.clearTop(0, x, x + w) + bandLine(px)
  }

  /**
   * Where words at height `y` across x0..x1 can start: below what lies over the map there across that whole width (a
   * notice docked over the map's top, page-set in `avoid`), else `y`.
   */
  private clearTop(y: number, x0: number, x1: number): number {
    return Math.max(y, ...this.avoid.filter(a => a[1] <= y && a[1] + a[3] > y && a[0] <= Math.max(x0, 0) && a[0] + a[2] >= Math.min(x1, this.cam.w)).map(a => a[1] + a[3]))
  }

  /**
   * The size of band i's label in a strip `shown` px tall (its frame strip, or what the map's top or foot leaves of it):
   * PARENT_PX in a landing's strip (BAND_SHOWN_PX), larger in step with a taller one, up to its name's size and STRIP_PX_MAX,
   * and never more than the strip holds with 3 px above and below.
   */
  private stripPx(i: number, shown: number): number {
    return Math.max(PARENT_PX, Math.min(STRIP_PX_MAX, this.bandTitlePx(i), (PARENT_PX * shown) / BAND_SHOWN_PX, (shown - 6) / 1.2))
  }

  /**
   * The one rule that no card or band on the map is a blank box: one with NAMED_W x NAMED_H px or more on the map whose own
   * words do not name it (its name past the map's edge, under the minimap or the map buttons, too long for the part that
   * shows) says its name in a `px` label (PARENT_PX) pinned in the part that shows: at its top, else its foot, in the
   * widest stretch of that row clear of what lies over the map (the minimap, the map buttons); on up to three lines whole,
   * else on as many as hold its first whole words and "…" (LABEL_LEAST letters at least): "Sea…" cuts a word and says
   * nothing; a card where no word fits is a peek (holdsLabel), its icon alone. In a strip under two lines tall the label sits on its middle. `cut`: whether a name no row holds
   * whole may end in "…" (a closed face tries its own lines at its own size first).
   */
  private pinName(i: number, role: 'tsticky' | 'hsticky', r: [number, number, number, number], o: { alpha: number; dim?: boolean }, px = PARENT_PX, cut = true) {
    if (this.shows(i, role)) return
    const [x, y, w, h] = mapPart(r, this.cam.w, this.cam.h), clip: [number, number, number, number] = [x, y, w, h], d = this.data[i]
    // A card's label leads with its type's icon, as its face's name does, where the spot holds both: a cut card is then
    // more than a large box with a small word in its corner (1440's cut This month after a re-rest).
    for (const lead of role === 'tsticky' ? [px * (ICON + ICON_GAP), 0] : [0]) {
      for (const s of this.labelSpots(i, r, px, cut, lead)) {
        this.text(i, role, this.mapName(i), { k: 1, x: s.a + lead, y: s.top, alpha: o.alpha, dim: o.dim, lx: 0, ly: 0, size: px, wrap: s.room - lead, maxLines: s.lines, color: this.titleColor(o), bold: true, whole: s.whole, clip })
        if (!this.shows(i, role)) continue
        if (lead) this.icon(i, 'sicon', this.glyph(d), d.blockers ? COLORS.warn : iconColor(this.tone(d)), { k: 1, x: s.a, y: s.top + (px * 1.2 - px * ICON) / 2, alpha: o.alpha, dim: o.dim, lx: 0, ly: 0, size: px * ICON })
        return
      }
    }
  }

  /**
   * Where card i's pinned label (pinName) can go in the part of `r` the map shows, best first: whole on up to three lines,
   * then (`cut`) on as many lines as its first whole words and "…" take, each at the part's top or foot in a stretch of that row
   * clear of what lies over the map. None: the card is a peek (holdsLabel).
   */
  private labelSpots(i: number, r: [number, number, number, number], px: number, cut: boolean, lead = 0): { a: number; top: number; room: number; lines: number; whole: boolean }[] {
    const [x, y, w, h] = mapPart(r, this.cam.w, this.cam.h), out: { a: number; top: number; room: number; lines: number; whole: boolean }[] = []
    if (w < NAMED_W || h < NAMED_H) return out
    const line = px * 1.2, pad = Math.min(CUT_PAD_PX, (h - line) / 2), title = this.mapName(i)
    for (const whole of cut ? [true, false] : [true]) {
      const lines = Math.max(1, Math.min(3, Math.floor((h - 2 * pad) / line))), tall = lines * line
      for (const top of [y + pad, y + h - pad - tall]) {
        // The row's stretches between what lies over it, widest first.
        let spans: [number, number][] = [[x + CUT_PAD_PX, x + w - CUT_PAD_PX]]
        for (const [ax, ay, aw, ah] of this.stuck ? [...this.avoid, this.stuck.r] : this.avoid) {
          if (ay >= top + tall || ay + ah <= top) continue
          spans = spans.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, ax - 1)], [Math.max(a, ax + aw + 1), b]]).filter(([a, b]) => b - a > 0)
        }
        for (const [a, b] of spans.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))) {
          if (b - a - lead < NAMED_W - 2 * CUT_PAD_PX) break
          // Cut, on the most lines that end on a whole word: "Five / new…" where a third line would read "currenci…".
          const n = whole ? (this.wrap(title, px, true, b - a - lead, lines).some(l => l.endsWith('…')) ? 0 : lines)
            : Array.from({ length: lines }, (_, k) => lines - k).find(n => wholeWords(title, this.wrap(title, px, true, b - a - lead, n), LABEL_LEAST)) ?? 0
          if (!n) continue
          out.push({ a, top, room: b - a, lines: n, whole })
        }
      }
    }
    return out
  }

  /** Where a peek `r` on screen sets its icon (PEEK_ICON_PX): at the top of the part that shows, else its foot; null where neither holds it. */
  private peekSpot(r: [number, number, number, number]): [number, number] | null {
    const [x, y, w, h] = mapPart(r, this.cam.w, this.cam.h), s = PEEK_ICON_PX, m = PEEK_PAD
    if (w < s + 2 * m || h < s + 2 * m) return null
    for (const top of [y + m, y + h - m - s]) if (!this.avoid.some(a => overlap([x + m - 4, top - 4, s + 8, s + 8], a))) return [x + m, top]
    return null
  }

  /** Whether closed card n was drawn this frame cut by the map's edge with no name of it drawn: a link does not end there. */
  private nameless(n: number): boolean {
    if (n <= 0 || this.drawnStamp[n] !== this.frameNo || this.innerShown(n) > 0.02) return false
    if (['title', 'tsticky', 'otitle'].some(r => this.shows(n, r))) return false
    const r = this.screenRect(n), [, , sw, sh] = mapPart(r, this.cam.w, this.cam.h)
    return sw < r[2] - 0.5 || sh < r[3] - 0.5
  }

  /** Whether card i, `r` on screen, has a spot for its pinned label (labelSpots): one with none is a peek, not a blank box. */
  private holdsLabel(i: number, r: [number, number, number, number]): boolean {
    return this.labelSpots(i, r, PARENT_PX, true).length > 0
  }

  /** Draws the links shown at this zoom; returns the chips for the links that leave the map (drawn last, drawChips). */
  /**
   * A product's timeline marks (zoom/timeline.ts), once its columns are drawn: over the axis, in its strip, a rule with
   * a tick at each quarter and the year at the first quarter of each year; and the Now group's boundary, a rule in the
   * gutter between This month and the axis (on a desktop down the Now block's side; read by width through the row,
   * "Now" over This week).
   */
  private drawTimeline() {
    const t = this.tree, g = this.lines
    for (const p of t.children[0] ?? []) {
      const shape = t.nodes[p].timeline, a = Math.min(1, this.innerShown(p) * 1.5)
      if (!shape || a <= 0.02) continue
      const [px, py, pw, ph] = this.screenRect(p)
      if (px > this.cam.w || py > this.cam.h || px + pw < 0 || py + ph < 0) continue
      const top = t.children[p].filter(c => t.nodes[c].cell?.[1] === 0 || (shape === 'block' && t.nodes[c].cell?.[0] === 0))
      // Every quarter column, in whichever row of a wrapped axis (timeline.ts timelineCells) it is.
      const axis = t.children[p].filter(c => isQuarter(this.data[c].horizon ?? 'later')).map(c => ({ c, r: this.screenRect(c), row: t.nodes[c].cell?.[1] ?? 0 }))
      const now = top.filter(c => this.data[c].horizon === 'week' || this.data[c].horizon === 'month').map(c => ({ c, r: this.screenRect(c) }))
      const first = axis[0] ?? now[0]
      if (!first) continue
      const k = first.r[2] / t.nodes[first.c].size![0], strip = AXIS_STRIP * k, y = Math.min(...axis.filter(c => c.row === 0).map(c => c.r[1]), Infinity)
      // A year's or "Now"'s label sits in its strip, under the product's band and over the axis rule: never across the
      // band's progress rule (390 and 200% Identity drew "Now" and "2027" through it). Where the strip is shorter than
      // the label at its size, the label steps down to fit it.
      const bandFoot = py + headerShare(t, p) * ph, unitPx = Math.min(COLUMN_TITLE, BAND_TITLE_PX / k)
      const labelAt = (y: number) => Math.max(y - strip + Math.max(2 * k, (strip - 10 * k - COLUMN_TITLE * 1.2 * k) / 2), bandFoot + 3)
      const labelSize = (y: number) => (Number.isFinite(y) ? Math.min(unitPx, Math.max(0, y - 10 * k - 3 - labelAt(y)) / (1.2 * k)) : unitPx)
      const label = labelAt(y)
      const line = (w: number, alpha: number) => g.stroke({ width: Math.min(2, Math.max(1, w * k)), color: COLORS.edge, alpha: alpha * a, cap: 'round' })
      // Each row of the axis has its rule, ticks and years over it in its own strip: a wrapped row opens on its year.
      for (const row of new Set(axis.map(c => c.row))) {
        const cols = axis.filter(c => c.row === row), ry = Math.min(...cols.map(c => c.r[1]))
        const left = Math.min(...cols.map(c => c.r[0])), right = Math.max(...cols.map(c => c.r[0] + c.r[2])), rule = ry - 10 * k
        g.moveTo(left, rule).lineTo(right, rule); line(2, 0.55)
        for (const m of axisMarks(cols.map(c => ({ horizon: this.data[c.c].horizon as Quarter, x: c.r[0] })))) {
          const up = m.kind === 'year' ? strip - 6 * k : 12 * k
          g.moveTo(m.x, rule).lineTo(m.x, rule - up); line(m.kind === 'year' ? 2.5 : 2, m.kind === 'year' ? 0.8 : 0.55)
          if (m.kind === 'year') this.text(p, 'axisyear', m.label, { k, x: m.x + 8 * k, y: labelAt(ry), alpha: a, lx: 0, ly: 0, size: labelSize(ry), wrap: 200, color: COLORS.body, bold: true, slot: `${row}|${m.label}` })
        }
      }
      // A gap quarter's body says it holds nothing where its goal does not, open (hgoal) or on its closed face (goal): the
      // distance in time is drawn, not dropped, and said once.
      for (const { c, r } of axis) {
        if (t.children[c].length || this.labels.get(`${c}|hgoal`)?.t.visible || this.labels.get(`${c}|goal`)?.t.visible) continue
        const band = headerShare(t, c) * r[3]
        this.text(c, 'gapnote', 'Nothing planned', { k, x: r[0] + 12 * k, y: r[1] + band + 14 * k, alpha: a, lx: 0, ly: 0, size: Math.min(22, TYPE.meta / k), wrap: t.nodes[c].size![0] - 24, maxLines: 2, color: COLORS.dim })
      }
      // A folded Done (model.ts buildBacklog, history) names under its band what was finished, newest first, one a line, as
      // many as its body holds and how many more; going in unfolds it (Astra 6.3 review 2: Done was a blank card).
      for (const c of t.children[p]) {
        const dd = this.data[c]
        if (dd.kind !== 'done' || t.children[c].length) continue
        const r = this.screenRect(c), [cw, ch] = t.nodes[c].size!, kc = r[2] / cw, band = headerShare(t, c) * ch
        // At 20 units, and never under DONE_NOTE_PX (1440 Harbor drew it at 9.4 px, under its floor: so not at all).
        const size = Math.max(Math.min(20, TYPE.meta / kc), Math.ceil((DONE_NOTE_PX / kc) * 4) / 4)
        // Each name whole, on up to two lines, while they fit with a line left for how many more, over the card's own foot
        // ("1 item finished") where that is drawn.
        const foot = this.footOf.get(c), above = foot ? (foot[1] - r[1]) / kc - 6 : ch - 12
        const names = dd.summary.split('\n').filter(Boolean), room = Math.floor((above - band - 12) / (size * 1.2))
        const lines: string[] = []
        let n = 0
        for (const s of names) {
          const w = this.wrap(`· ${s}`, size, false, cw - 24, 2)
          if (w.at(-1)!.endsWith('…') || lines.length + w.length + (n + 1 < names.length ? 1 : 0) > room) break
          lines.push(...w); n++
        }
        if (n < names.length) lines.push(n ? `and ${names.length - n} more` : `${names.length} finished`)
        this.text(c, 'donenote', lines.join('\n'), { k: kc, x: r[0] + 12 * kc, y: r[1] + band * kc + 12 * kc, alpha: a, lx: 0, ly: 0, size, wrap: cw - 24, maxLines: lines.length, breaks: true, color: COLORS.dim })
      }
      if (!now.length) continue
      const nowRight = Math.max(...now.map(c => c.r[0] + c.r[2])), next = axis.length ? Math.min(...axis.map(c => c.r[0])) : nowRight + COLUMN_GAP * k
      const x = (nowRight + next) / 2, y0 = shape === 'block' ? Math.min(...now.map(c => c.r[1])) : label, y1 = Math.max(...now.map(c => c.r[1] + c.r[3]))
      g.moveTo(x, y0).lineTo(x, y1); line(3, 0.7)
      if (shape === 'row') this.text(p, 'axisnow', 'Now', { k, x: Math.min(...now.map(c => c.r[0])) + 8 * k, y: label, alpha: a, lx: 0, ly: 0, size: labelSize(y), wrap: 200, color: COLORS.title, bold: true })
    }
  }

  /** This frame's parts of epics' feet naming another horizon of the epic, in screen coordinates, for pickSpread. */
  private spreadHits: { r: [number, number, number, number]; node: string }[] = []

  /**
   * An epic's foot names where its open items are ("This week 3 · This month 1": model.ts spreadFoot). Once it is drawn,
   * the horizon this card is in is drawn again over it in the name's colour, the others left in the foot's muted one,
   * each a place a click or tap goes to: that horizon's card of the epic (pickSpread).
   */
  /**
   * The best move drawn into the portfolio (Astra 6.3 review 3, proposal A and rank 5): from the product holding the move's
   * item to each product it frees work in, a dashed mint route (a release that waits on one thing: the outline, not the
   * fill) along the grid's gutters, under the faces, never across one: down into the gutter under its row, along it to the
   * gutter left of the other's column, along that to the other's middle and in. Drawn while the portfolio is the view and
   * its products closed faces, and quieter while a card not on it is selected.
   */
  private drawAtlas() {
    const { from, to } = this.atlas
    if (!from || !to.length || this.place > 0) return
    const s = this.tree.byId.get(from)
    if (s == null || this.innerShown(s) > 0.02) return
    const products = this.tree.children[0].filter(c => this.data[c].kind === 'product').map(c => this.screenRect(c))
    const [sx, sy, sw, sh] = this.screenRect(s)
    // The grid's gutters on screen: the least gap between two cards side by side, and between two rows.
    const gapOf = (a: number[], b: number[]) => Math.min(Infinity, ...a.flatMap(x => b.map(y => y - x)).filter(v => v > 1))
    const hgap = gapOf(products.map(r => r[0] + r[2]), products.map(r => r[0])), vgap = gapOf(products.map(r => r[1] + r[3]), products.map(r => r[1]))
    const H = Number.isFinite(hgap) ? hgap : 24, V = Number.isFinite(vgap) ? vgap : 24
    const g = this.grid, on = this.selected > 0 && ![from, ...to].includes(this.data[this.selected].id) ? 0.35 : 1
    const color = COLORS.done, rad = Math.min(8, H / 3, V / 3)
    for (const id of to) {
      const t = this.tree.byId.get(id)
      if (t == null || this.innerShown(t) > 0.02) continue
      const [tx, ty, , th] = this.screenRect(t)
      const gy = sy + sh + V / 2, gx = tx - H / 2, my = ty + th / 2
      const pts: [number, number][] = [[sx + sw / 2, sy + sh], [sx + sw / 2, gy], [gx, gy], [gx, my], [tx, my]]
      // Rounded at each turn, dashed: a route that will open, not one that has.
      const path: number[] = [pts[0][0], pts[0][1]]
      for (let k = 1; k < pts.length - 1; k++) {
        const [px, py] = pts[k - 1], [cx, cy] = pts[k], [nx, ny] = pts[k + 1]
        const a = Math.min(rad, Math.hypot(cx - px, cy - py) / 2, Math.hypot(nx - cx, ny - cy) / 2)
        const ux = Math.sign(cx - px), uy = Math.sign(cy - py), vx = Math.sign(nx - cx), vy = Math.sign(ny - cy)
        path.push(cx - ux * a, cy - uy * a)
        const [ax, ay, bx, by] = [cx - ux * a, cy - uy * a, cx + vx * a, cy + vy * a]
        for (let q = 1; q <= 4; q++) { const f = q / 4, m = 1 - f; path.push(m * m * ax + 2 * m * f * cx + f * f * bx, m * m * ay + 2 * m * f * cy + f * f * by) }
      }
      path.push(pts.at(-1)![0], pts.at(-1)![1])
      dashes(g, path, 5, 4)
      g.stroke({ width: 1.5, color, alpha: 0.75 * on, cap: 'round' })
      g.circle(tx, my, 3).stroke({ width: 1.5, color, alpha: 0.9 * on })
    }
    g.circle(sx + sw / 2, sy + sh, 3).fill({ color, alpha: 0.9 * on })
    if (on > 0.5) this.atlasDrawn = [from, ...to]
  }
  /** The products the last frame joined by the best move's routes (drawAtlas), for the browser test. */
  private atlasDrawn: string[] = []

  /**
   * The whole epic on entry (Astra 6.3 review 3, rank 9 and proposal C): an open epic card whose open items also sit in
   * other horizons lists those items in its own body, beside or under its cards, grouped by horizon in time order under
   * the horizon's icon and name ("This month · 1"), each its name and what holds it up or how much evidence it has. So
   * going into "Passkeys first" from This week shows all four of its commitments, not three of them. Each row is a way to
   * that item on its own card (spreadHits, as the foot's horizons are): it keeps its horizon, this only shows it here.
   * Drawn where the body has the room at a reading size (ELSEWHERE.name px names), else left to the foot and Details.
   */
  private drawElsewhere() {
    const P = this.place
    if (P <= 0 || this.data[P].kind !== 'epic' || !this.data[P].spread || this.innerShown(P) < 0.98) return
    const d = this.data[P], kids = this.tree.children[P]
    const groups = d.spread!.filter(s => s.node !== d.id).map(s => ({ s, items: this.tree.children[this.tree.byId.get(s.node) ?? -1] ?? [] })).filter(g => g.items.length)
    if (!groups.length || !kids.length) return
    const [x, y, w, h] = this.screenRect(P), band = headerShare(this.tree, P) * h
    const boxes = kids.map(c => this.screenRect(c)), right = Math.max(...boxes.map(b => b[0] + b[2])), bottom = Math.max(...boxes.map(b => b[1] + b[3]))
    const E = ELSEWHERE, pad = E.pad
    let rowH = E.name * 1.2 + E.meta * 1.2 + E.gap, headH = E.head * 1.2 + 10
    const n = groups.reduce((s, g) => s + g.items.length, 0)
    // Beside the cards where the body has a column's room to their right, else under them across its width. An epic read
    // by width keeps the room for it under its items (layout.ts epicCard), so the list stays inside its card. Any other
    // epic's body fits its cards (1440 Passkeys first left no room in it, with 220 px of empty map under it): the list runs
    // down to the next card or band drawn below, or what floats over the map.
    const side = x + w - right - 2 * pad >= E.col
    let floor = this.cam.h - 8
    if (!side) {
      const across = (r: readonly number[]) => r[0] < x + w && r[0] + r[2] > x && r[1] + r[3] > bottom
      for (const c of [...this.cards, ...this.bands]) if (c.r[1] >= bottom - 0.5 && across(c.r) && !this.tree.isAncestor(P, c.i)) floor = Math.min(floor, c.r[1] - pad)
      for (const r of this.avoid) if (across(r)) floor = Math.min(floor, r[1] - pad)
    }
    const end = laned(this.tree, P) ? Math.min(y + h - pad, floor) : Math.max(y + h - pad, floor)
    const area: [number, number, number, number] = side ? [right + pad, y + band + pad, x + w - right - 2 * pad, y + h - (y + band) - 2 * pad] : [x + pad, bottom + pad, w - 2 * pad, end - bottom - pad]
    const { cols, colW } = side ? { cols: 1, colW: area[2] } : elsewhereCols(w)
    const vis = (r: [number, number, number, number]) => r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= this.cam.w && r[1] + r[3] <= this.cam.h
    // Under cards whose names read larger than a listed row's (1440: 20 px to 15), an item is drawn as they are: its icon,
    // its name and its summary at their sizes, so the fourth commitment weighs what the three over it do, never a small
    // line under them (Astra 6.3 review 5, flaw 9). Where the whole list does not fit so, the short row.
    const drawn = (...roles: string[]) => Math.max(0, ...kids.flatMap(c => roles.map(r => this.labels.get(`${c}|${r}`)?.t)).filter(t => !!t?.visible).map(t => t!.scale.x * FONT_PX))
    const face = { name: drawn('title', 'otitle'), sum: drawn('summary', 'osummary') }
    const faceH = (it: number) => {
      const dd = this.data[it], lead = face.name * (ICON + ICON_GAP)
      return this.wrap(dd.title, face.name, true, colW - lead, 3).length * face.name * 1.2 + 8 + (face.sum ? this.wrap(dd.summary || 'No summary yet.', face.sum, false, colW, 3).length * face.sum * 1.2 + 8 : 0) + E.meta * 1.2 + E.gap
    }
    const weighty = !side && face.name > E.name ? Math.max(...groups.flatMap(g => g.items.map(faceH))) : 0
    const listH = (rh: number) => groups.reduce((s, g) => s + headH + Math.ceil(g.items.length / cols) * rh, 0)
    if (weighty && area[3] >= listH(weighty) && vis([area[0], area[1], Math.min(area[2], colW), headH + weighty])) rowH = weighty
    if (area[3] < headH + rowH || colW < E.col * 0.8 || !vis([area[0], area[1], Math.min(area[2], colW), headH + rowH])) { this.elsewhereInBand(P, groups, [x, y, w, band]); return }
    const g = this.lines, a = this.settle(1)
    // A hairline sets the group apart from the cards: beside them a rule down, under them a rule across.
    if (side) g.moveTo(area[0] - pad / 2, area[1]).lineTo(area[0] - pad / 2, area[1] + area[3]); else g.moveTo(area[0], area[1] - pad / 2).lineTo(area[0] + area[2], area[1] - pad / 2)
    g.stroke({ width: 1, color: COLORS.edge, alpha: 0.6 * a })
    let cy = area[1], shown = 0
    const room = area[1] + area[3]
    for (const { s, items } of groups) {
      if (cy + headH + rowH > room) break
      const tone = COLORS[horizonTone(s.horizon)], head = `${horizonName(s.horizon)} · ${items.length}`
      this.icon(P, `ehicon${s.horizon}`, (isQuarter(s.horizon) ? 'quarter' : s.horizon) as Glyph, iconColor(tone), { k: 1, x: area[0], y: cy, lx: 0, ly: (E.head * 1.2 - E.head * ICON) / 2, size: E.head * ICON, alpha: 1 })
      const lead = E.head * (ICON + ICON_GAP)
      this.text(P, 'ehead', head, { k: 1, x: area[0] + lead, y: cy, lx: 0, ly: 0, size: E.head, color: iconColor(tone), bold: true, wrap: colW - lead, whole: true, alpha: 1, slot: s.horizon })
      const hr: [number, number, number, number] = [area[0], cy, colW, E.head * 1.2]
      this.spreadHits.push({ r: hr, node: s.node })
      cy += headH
      let col = 0, rowY = cy
      for (const it of items) {
        if (rowY + rowH > room) break
        const dd = this.data[it], cx = area[0] + col * (colW + pad), meta = dd.blockers ? `blocked by ${dd.blockers}` : dd.foot
        let my = rowY + E.name * 1.2
        if (rowH === weighty) {
          const lead = face.name * (ICON + ICON_GAP)
          this.icon(it, 'eicon', this.glyph(dd), dd.blockers ? COLORS.warn : iconColor(COLORS[horizonTone(s.horizon)]), { k: 1, x: cx, y: rowY, lx: 0, ly: (face.name * 1.2 - face.name * ICON) / 2, size: face.name * ICON, alpha: 1 })
          my = rowY + this.text(it, 'ename', dd.title, { k: 1, x: cx + lead, y: rowY, lx: 0, ly: 0, size: face.name, color: COLORS.title, bold: true, wrap: colW - lead, maxLines: 3, alpha: 1 }) * face.name * 1.2 + 8
          if (face.sum) my += this.text(it, 'esummary', dd.summary || 'No summary yet.', { k: 1, x: cx, y: my, lx: 0, ly: 0, size: face.sum, color: COLORS.body, wrap: colW, maxLines: 3, alpha: 1 }) * face.sum * 1.2 + 8
        } else this.text(it, 'ename', dd.title, { k: 1, x: cx, y: rowY, lx: 0, ly: 0, size: E.name, color: COLORS.title, bold: true, wrap: colW, whole: false, alpha: 1 })
        if (meta) this.text(it, 'emeta', meta, { k: 1, x: cx, y: my, lx: 0, ly: 0, size: E.meta, color: dd.blockers ? COLORS.warn : COLORS.dim, bold: !!dd.blockers, wrap: colW, whole: true, alpha: 1 })
        this.spreadHits.push({ r: [cx, rowY, colW, rowH - E.gap], node: dd.id })
        shown++
        if (++col >= cols) { col = 0; rowY += rowH }
      }
      cy = col ? rowY + rowH : rowY
    }
    if (shown < n && cy + E.meta * 1.2 <= room) this.text(P, 'emore', `and ${n - shown} more in Details`, { k: 1, x: area[0], y: cy, lx: 0, ly: 0, size: E.meta, color: COLORS.dim, wrap: area[2], whole: true, alpha: 1 })
  }

  /**
   * Where an open epic's body has no room on the map for the rest of it (drawElsewhere; 200%: three items across fill
   * its landing), its band names it under its count, a line a horizon: that horizon's icon, "This month · Document
   * passkeys", each a click to that horizon's card of the epic. The foot's "This month 1" no longer stands for an item
   * the map never names (Astra 6.3 review 5, flaw 9). Only where the band holds the line under its words, on the map.
   */
  private elsewhereInBand(P: number, groups: { s: { node: string; horizon: Horizon }; items: number[] }[], [x, y, w, band]: [number, number, number, number]) {
    const E = ELSEWHERE, size = E.meta, lineH = size * 1.3, pad = 12
    // Under the band's words, at their left edge.
    let under = y, left = Infinity
    for (const [t, n] of this.labelNode) if (n === P && t.visible && t.alpha > 0.5) { const b = t.getBounds(); if (b.y < y + band) { under = Math.max(under, b.y + b.height); left = Math.min(left, b.x) } }
    const x0 = Math.max(left === Infinity ? x + pad : left, 8), x1 = Math.min(x + w - pad, this.cam.w - 8), top = under + 4
    if (top + lineH * groups.length > Math.min(y + band - 2, this.cam.h) || top < 0 || x1 - x0 < E.col * 0.8) return
    groups.forEach(({ s, items }, k) => {
      const tone = COLORS[horizonTone(s.horizon)], ly = top + k * lineH, lead = size * (ICON + ICON_GAP)
      const names = items.map(c => this.data[c].title).join(', ')
      this.icon(P, `ebicon${s.horizon}`, (isQuarter(s.horizon) ? 'quarter' : s.horizon) as Glyph, iconColor(tone), { k: 1, x: x0, y: ly, lx: 0, ly: (size * 1.2 - size * ICON) / 2, size: size * ICON, alpha: 1 })
      this.text(P, 'eband', `${horizonName(s.horizon)} · ${names}`, { k: 1, x: x0 + lead, y: ly, lx: 0, ly: 0, size, color: iconColor(tone), bold: true, wrap: x1 - x0 - lead, maxLines: 1, whole: false, alpha: 1, slot: s.horizon })
      this.spreadHits.push({ r: [x0, ly, x1 - x0, lineH], node: s.node })
    })
  }

  /** The epics whose trajectory the last frame drew, and whether it was brightened, for the browser test (__zbTrails). */
  private trails: { item: string; hot: boolean; beads: number }[] = []

  private drawSpreads() {
    this.spreadHits = []
    this.trails = []
    // An epic's trajectory: its cards across the horizons, joined in time order in its home's colour, from one card's
    // side to the next one's (down from This week to This month where they stack), so an epic reads as one piece of work
    // across the timeline. Only between cards drawn closed on the map: an end off it is the foot's to name. It is a row of
    // beads, never a line: a line with an arrow says one card waits on another; beads say the same work goes on (Astra 6.3
    // review 4, proposal B: the two were too easy to confuse). Hovering or selecting any card of the epic brightens its
    // whole trajectory.
    const drawn = new Map(this.cards.filter(c => !c.peek && !c.cut).map(c => [c.i, c.r]))
    const g = this.lines, seen = new Set<string>()
    const hotItem = (n: number) => (n > 0 ? itemCard(this.data[n]) : null)
    for (const i of drawn.keys()) {
      const d = this.data[i], epic = itemCard(d)
      if (!d.spread || !epic || seen.has(epic)) continue
      seen.add(epic)
      const ends = d.spread.map(s => this.tree.byId.get(s.node) ?? -1).filter(n => drawn.has(n))
      const hot = hotItem(this.hover) === epic || hotItem(this.selected) === epic
      const alpha = (hot ? 1 : 0.75) * Math.min(1, this.innerShown(this.tree.parent[this.tree.parent[i]]) * 1.5)
      if (ends.length < 2 || alpha <= 0.02) continue
      const color = COLORS[this.data[this.tree.byId.get(epic) ?? i].tone]
      for (let k = 1; k < ends.length; k++) {
        const [ax, ay, aw, ah] = drawn.get(ends[k - 1])!, [bx, by, bw, bh] = drawn.get(ends[k])!, below = bx < ax + aw && bx + bw > ax
        // Down the stacked Now group a straight drop would cross what lies between: the cards between (This week's others,
        // This month's above the epic's) or This month's band, its name and goal. There it runs down the columns' left
        // gutter, out of one card's side and into the other's.
        const xm = ax + aw / 2, between = below && (this.tree.parent[ends[k - 1]] !== this.tree.parent[ends[k]]
          || [...drawn].some(([n, r]) => n !== ends[k - 1] && n !== ends[k] && r[0] < xm && r[0] + r[2] > xm && r[1] < by && r[1] + r[3] > ay + ah))
        const pts: [number, number][] = below && !between ? [[xm, ay + ah], [bx + bw / 2, by]] : below ? [[ax, ay + ah / 2], [bx, by + bh / 2]] : [[ax + aw, ay + ah / 2], [bx, by + bh / 2]]
        const path = new Polyline(pts[0])
        if (below && !between) path.to(pts[1])
        else if (below) {
          const edge = Math.min(this.screenRect(this.tree.parent[ends[k - 1]])[0], this.screenRect(this.tree.parent[ends[k]])[0])
          // Past a column's band it runs outside the columns' edge, clear of the band's words (1440 Passkeys first's beads
          // ran down the first letters of This month's goal); between cards of one column, in the column's own margin.
          const [[x0, y0], [x1, y1]] = pts, xg = this.tree.parent[ends[k - 1]] !== this.tree.parent[ends[k]] ? edge - 6
            : Math.min(x0, x1) - Math.max(2, Math.min(8, (Math.min(x0, x1) - edge) / 2))
          const r = Math.min(8, (y1 - y0) / 2, Math.min(x0, x1) - xg)
          path.to([xg + r, y0]).curve([xg, y0], [xg, y0 + r]).to([xg, y1 - r]).curve([xg, y1], [xg + r, y1]).to([x1, y1])
        } else {
          // Out of its card's side into the gutter past its column, along the gutter to the next card's height, and in:
          // round the cards between, never over them.
          const [cx, , cw] = this.screenRect(this.tree.parent[ends[k - 1]]), [[x0, y0], [x1, y1]] = pts
          const xg = Math.min(x1 - 4, cx + cw + (x1 - cx - cw > 0 ? Math.min(14, (x1 - cx - cw) / 2) : 6))
          const r = Math.min(10, Math.abs(y1 - y0) / 2, (xg - x0) / 2, (x1 - xg) / 2), dy = Math.sign(y1 - y0)
          if (Math.abs(y1 - y0) < 2 || r <= 0) path.to([x1, y1])
          else path.to([xg - r, y0]).curve([xg, y0], [xg, y0 + dy * r]).to([xg, y1 - dy * r]).curve([xg, y1], [xg + r, y1]).to([x1, y1])
        }
        const bead = hot ? 2.2 : 1.7, beads = path.beads(bead * 3.4)
        for (const [x, y] of beads) g.circle(x, y, bead).fill({ color, alpha })
        this.trails.push({ item: epic, hot, beads: beads.length })
        for (const [x, y] of pts) g.circle(x, y, 3).stroke({ width: 1.5, color, alpha })
      }
    }
    for (const [i, box] of this.footOf) {
      const d = this.data[i], l = this.labels.get(`${i}|foot`)
      if (!d.spread || !l || !l.t.visible) continue
      const px = l.t.scale.x * FONT_PX, lines = l.t.text.split('\n'), tally = footNotes(d.progress, d.foot).at(-1)!
      if (!d.copyOf && lines[0].startsWith(tally)) this.text(i, 'spreadtally', tally, { k: 1, x: box[0], y: box[1], alpha: l.t.alpha, lx: 0, ly: 0, size: px, wrap: box[2] + 4, color: COLORS.body })
      for (const s of d.spread) {
        const seg = `${horizonName(s.horizon)} ${s.open}`
        lines.forEach((line, j) => {
          const at = line.indexOf(seg)
          if (at < 0) return
          const x = box[0] + (this.width(line.slice(0, at), false) * px) / FONT_PX, y = box[1] + j * px * 1.2, w = (this.width(seg, false) * px) / FONT_PX
          if (s.horizon === d.horizon) this.text(i, 'spreadnow', seg, { k: 1, x, y, alpha: l.t.alpha, lx: 0, ly: 0, size: px, wrap: w + 4, color: COLORS.title, slot: `${j}` })
          else {
            // Underlined in its muted colour: a way to the epic's card there.
            this.lines.moveTo(x, y + px * 1.12).lineTo(x + w, y + px * 1.12).stroke({ width: 1, color: COLORS.dim, alpha: 0.7 * l.t.alpha })
            this.spreadHits.push({ r: [x, y, w, px * 1.2], node: s.node })
          }
        })
      }
    }
  }

  /** The card of an epic in another horizon that the part of an epic's foot under a screen point names; null where none is. */
  pickSpread(sx: number, sy: number): string | null {
    const t = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 8 : 2
    return this.spreadHits.find(h => sx >= h.r[0] - t && sy >= h.r[1] - t && sx <= h.r[0] + h.r[2] + t && sy <= h.r[1] + h.r[3] + t)?.node ?? null
  }

  private drawEdges(): [number, Chip][] {
    const edges = aggregateEdges(this.tree, i => this.rep(i))
    const g = this.lines
    const focus = this.selected
    this.edgesDrawn = []
    const chips: [number, Chip][] = []
    // A narrow map draws a line only from a card on it to a card on it or to its chip (every line ends somewhere it names).
    const narrow = this.narrowLinks
    const on = (n: number) => focus > 0 && (n === focus || this.tree.isAncestor(focus, n) || this.tree.isAncestor(n, focus))
    // An item that is the place draws only its own links: no line, arrowhead or chip of a neighbour's runs past it (the
    // cache item said "waits on: Persist…", the sync epic's link, and the chip flew there).
    const P = this.place, item = P > 0 && !this.tree.children[P].length
    for (const e of edges) {
      if (item && e.s !== P && e.t !== P) continue
      const pts = this.router.route(e.s, e.t)
      if (!pts || pts.length < 4) continue
      const lca = this.tree.lca(e.s, e.t)
      const gut = GUTTER * this.world.content[lca * PLACE + 7] * this.cam.z
      // A link runs from a blocker to what it blocks: amber leaves the selection, cyan comes into it. A link with
      // both ends inside a selected container neither leaves nor enters it: it stays neutral, and undimmed.
      const out = on(e.s) && !on(e.t), into = on(e.t) && !on(e.s)
      const lit = out || into
      const a = Math.min(1, this.innerShown(lca) * 1.5 + (lca === 0 ? 1 : 0)) * (focus > 0 && !lit && !(on(e.s) && on(e.t)) ? DIM : 1)
      if (a <= 0.02 || gut < 3) continue
      // On screen a link is at most 2 px wide, 3 when it is the selection's: at depth it does not swell into a bar.
      const width = lit ? Math.min(3, Math.max(1.5, gut * 0.06)) : Math.min(2, Math.max(1.2, gut * 0.04))
      const color = out ? COLORS.out : into ? COLORS.in : COLORS.edge
      let full: number[] = []
      for (let k = 0; k < pts.length; k += 2) { const [sx, sy] = this.cam.toScreen(pts[k], pts[k + 1]); full.push(sx, sy) }
      // An end the tall item lies over is off the map (onScreen): the link leaves from the tall item's foot down past the map,
      // so it ends in a chip naming the card, never in an arrow drawn across the quotes (320: "blocks: Retry…" under the queue).
      const hid = (n: number) => !!this.tall && n !== this.tall.node && !this.onScreen(n) && overlap(this.screenRect(n), this.screenRect(this.tall.node))
      if (hid(e.s) && hid(e.t)) continue
      if (hid(e.s) || hid(e.t)) {
        const [tx, ty, tw, th] = this.screenRect(this.tall!.node), x = tx + tw / 2
        full = hid(e.t) ? [x, ty + th, x, this.cam.h + 20] : [x, this.cam.h + 20, x, ty + th]
      }
      // On a wide map a run along the map's side keeps LINE_SIDE px off it (the Details panel beside it), clear of every card
      // and of what lies over the map (the map buttons sit in that margin).
      if (!narrow) full = offSides(full, this.cam.w, this.cam.h, LINE_SIDE, [...this.cards.map(c => c.r), ...this.frames], this.avoid)
      else full = this.offColumnSides(full)
      // Only the part on the map is drawn; where the link leaves it, a chip at the edge names the card at its far end.
      // (A line that leaves a card lying in that gutter, the queue filling 320's 187 px strip with the sheet open, is cut
      // at the edge itself: cut at the gutter it would vanish, and its chip with it.)
      const cut = edgeIn(this.narrowLinks).line, inner = clipPolyline(full, cut, cut, this.cam.w - cut, this.cam.h - cut)
      const parts = inner.length ? inner : clipPolyline(full, 1, 1, this.cam.w - 1, this.cam.h - 1)
      if (!parts.length) continue
      let startIn = parts[0][0] === full[0] && parts[0][1] === full[1]
      let endIn = parts[parts.length - 1].at(-2) === full[full.length - 2] && parts[parts.length - 1].at(-1) === full[full.length - 1]
      // A link ends only at a card that says its name: one whose card the map's edge cuts to a part with no name drawn (its
      // icon alone, or a faded peek) stops at that card's edge, and a chip names the card there, as for a card off the map
      // (1440 Q3: the epic's amber arrow ended on Q4's 65 px sliver showing only an icon).
      const rev = (sp: number[]) => sp.flatMap((_, k) => (k % 2 ? [] : [sp[sp.length - 2 - k], sp[sp.length - 1 - k]]))
      if (endIn && this.nameless(e.t)) { parts[parts.length - 1] = untilRect(parts[parts.length - 1], this.screenRect(e.t)); endIn = false }
      if (startIn && this.nameless(e.s)) { parts[0] = rev(untilRect(rev(parts[0]), this.screenRect(e.s))); startIn = false }
      if (parts.some(sp => sp.length < 4)) continue
      // On a wide map the run that leaves it keeps LINE_SIDE px off the map buttons and the minimap: it stops there, and its
      // chip names it there.
      if (!narrow && startIn !== endIn) { const j = endIn ? 0 : parts.length - 1; parts[j] = clearOfRects(parts[j], endIn, this.avoid.filter(r => overlap(r, [0, 0, this.cam.w, this.cam.h])), LINE_SIDE) }
      const first = parts[0], last = parts[parts.length - 1]
      // A link with both ends off the map is drawn only where it crosses the map: a short piece down its edge names nothing.
      // On a narrow map such a line, ending in nothing at both edges, is not drawn at all.
      if (!startIn && !endIn && (narrow || strayLink(parts, this.cam.w, this.cam.h))) continue
      // Both ends lifted onto one epic (its home card and its copy in another horizon): the work blocks work inside
      // the same epic, so it is not an arrow of the epic blocking itself but a neutral dashed "continues" line. So is one
      // whose far end is lifted onto the horizon holding the copy (insideOneEpic: 320 Harbor, This month too small to draw
      // the copy). A link from an item drawn as itself reads the same at every size: the queue's "blocks: Merge edits…"
      // at 1440 is that chip on a phone too, never a grey dashed line out of the map.
      const ds = this.data[e.s], dt = this.data[e.t]
      const continues = (ds.kind === 'epic' && dt.kind === 'epic' && itemCard(ds) === itemCard(dt)) || this.insideOneEpic(e.s, e.t)
      // A narrow map names an epic's "continues" line leaving it only while that epic is selected; else the line is not
      // drawn (390 This week: a dashed line left "Sync you can trust", ran down the edge and stopped on nothing); the
      // epic's foot says where it goes on ("epic in This month").
      if (continues && startIn !== endIn && narrow && focus !== e.s && focus !== e.t) continue
      const head = Math.min(12, Math.max(6, gut * 0.2))
      // One part of the line, with an arrowhead at its end (`tip`) and, for a link both ways, at its start (`back`).
      const part = (sp: number[], tip: boolean, back: boolean) => {
        const n = sp.length
        if (continues) {
          dashes(g, sp, Math.max(4, gut * 0.12), Math.max(3, gut * 0.08))
          g.stroke({ width: Math.max(1.2, width * 0.8), color: COLORS.edge, alpha: 0.8 * a, cap: 'round' })
          return
        }
        // The line stops at the arrowhead's base so the head is a clean triangle; a part cut by the map's edge has no head.
        tip = tip && n >= 4
        const dx = sp[n - 2] - sp[n - 4], dy = sp[n - 1] - sp[n - 3], len = Math.hypot(dx, dy) || 1
        const ux = dx / len, uy = dy / len
        const bx = tip ? sp[n - 2] - ux * head : sp[n - 2], by = tip ? sp[n - 1] - uy * head : sp[n - 1]
        const path = () => { g.moveTo(sp[0], sp[1]); for (let k = 2; k < n - 2; k += 2) g.lineTo(sp[k], sp[k + 1]); g.lineTo(bx, by) }
        // A lit route is cased, as a transport map's lines are: a band of the night ground under it keeps it crisp over cards.
        if (lit) { path(); g.stroke({ width: width + 3, color: COLORS.stage, alpha: 0.85 * a, cap: 'round', join: 'round' }) }
        path()
        g.stroke({ width, color, alpha: (lit ? 1 : 0.8) * a, cap: 'round', join: 'round' })
        if (tip) g.poly([sp[n - 2], sp[n - 1], bx - uy * head * 0.45, by + ux * head * 0.45, bx + uy * head * 0.45, by - ux * head * 0.45]).fill({ color, alpha: a })
        if (back && n >= 4) {
          const ex = sp[2] - sp[0], ey = sp[3] - sp[1], el = Math.hypot(ex, ey) || 1
          const vx = ex / el, vy = ey / el, cx = sp[0] + vx * head, cy = sp[1] + vy * head
          g.poly([sp[0], sp[1], cx - vy * head * 0.45, cy + vx * head * 0.45, cx + vy * head * 0.45, cy - vx * head * 0.45]).fill({ color, alpha: a })
        }
      }
      const draws = (sp: number[]) => part(sp, sp === last && endIn, !!e.both && sp === first && startIn)
      const rec = { s: e.s, t: e.t, kind: continues ? 'continues' as const : 'blocks' as const, parts, drawn: [...parts] }
      this.edgesDrawn.push(rec)
      if (startIn !== endIn) {
        const far = endIn ? e.s : e.t, near = endIn ? e.t : e.s, at = endIn ? first : last, n = at.length
        const [px, py] = endIn ? [at[0], at[1]] : [at[n - 2], at[n - 1]]
        // The chip names the card the link really ends at, not the card that end is lifted to off the map ("This
        // month"); several such cards read as the first and how many more.
        const ends = this.farEnds(far, near)
        // The link is drawn with its chip (drawChips): the part that leaves the map so it can end at the chip, its other
        // parts only on a wide map (320 Payments Q3: a piece of the stubbed link ran from the epic to the map's left edge).
        const tip = at === last && endIn, back = !!e.both && at === first && startIn
        // A chip that names an item says how the two are tied ("waits on:", "blocks:"); "continues" names the epic going on
        // in another horizon, by that horizon: "continues from This week" (1440's Later landing said "continues: Persist the
        // unsent edit queue to disk", a link between two items of one epic read as an epic).
        const epic = continues ? this.farEpic(far, near) : -1
        const says = epic > 0
          ? { id: this.data[epic].id, prefix: `continues ${this.data[epic].copyOf ? 'in' : 'from'} `, title: this.data[this.tree.parent[epic]].title, more: 0 }
          : { id: this.data[ends[0]].id, prefix: endIn ? 'waits on: ' : 'blocks: ', title: this.data[ends[0]].title, more: ends.length - 1 }
        const from: [number, number] = endIn ? [full[full.length - 2], full[full.length - 1]] : [full[0], full[1]]
        chips.push([far, { key: `${e.s}>${e.t}`, x: px, y: py, color: continues ? COLORS.edge : color, alpha: a, near, src: this.data[this.nearEnd(far, near)].id, from, ...says, part: at, exitAtStart: endIn, draw: sp => { rec.drawn = rec.drawn.map(q => (q === at ? sp : q)); part(sp, tip, back) }, rest: () => { for (const sp of parts) if (sp !== at) draws(sp) } }])
        continue
      }
      for (const sp of parts) draws(sp)
    }
    return chips
  }

  /**
   * Whether every link drawn as the line between cards s and t runs from an item in one card of an epic to an item in
   * another card of the same epic (its home card and a copy in another horizon, by the epic's id), with neither item
   * drawn as itself: the line is that epic continuing into another horizon, not one card blocking another.
   */
  private insideOneEpic(s: number, t: number): boolean {
    const rels = this.tree.rels
    let id: string | null = null
    for (let k = 0; k < rels.length; k += 2) {
      const a = rels[k], b = rels[k + 1], ra = this.rep(a), rb = this.rep(b)
      if (!((ra === s && rb === t) || (ra === t && rb === s))) continue
      const ea = this.epicCard(a), eb = this.epicCard(b), ia = ea > 0 ? itemCard(this.data[ea]) : null
      if (!ia || ea === eb || eb < 0 || itemCard(this.data[eb]) !== ia || (id && id !== ia) || ra === a || rb === b) return false
      id = ia
    }
    return id != null
  }

  /** The epic card (a home or a copy in another horizon) holding card n, or n itself; -1 when it is in none. */
  private epicCard(n: number): number {
    for (let a = n; a > 0; a = this.tree.parent[a]) if (this.data[a].kind === 'epic' && this.data[a].itemId) return a
    return -1
  }

  /**
   * The epic card a "continues" link from `near` reaches on the far side: `far` itself, or the card of that epic holding
   * the far end of a link drawn as the line (its home in This week, when the line ends on the This week column).
   */
  private farEpic(far: number, near: number): number {
    if (this.data[far].kind === 'epic' && this.data[far].itemId) return far
    const rels = this.tree.rels
    for (let k = 0; k < rels.length; k += 2) {
      const a = rels[k], b = rels[k + 1]
      const end = this.rep(a) === far && this.rep(b) === near ? a : this.rep(b) === far && this.rep(a) === near ? b : -1
      if (end >= 0 && this.epicCard(end) > 0) return this.epicCard(end)
    }
    return -1
  }

  /** The card the first link drawn as the line between `near` and `far` really leaves on the near side: an item inside a folded `near`, or `near`. */
  private nearEnd(far: number, near: number): number {
    const rels = this.tree.rels
    for (let k = 0; k < rels.length; k += 2) {
      const a = rels[k], b = rels[k + 1]
      if (this.rep(a) === far && this.rep(b) === near) return b
      if (this.rep(b) === far && this.rep(a) === near) return a
    }
    return near
  }

  /**
   * The cards a shown link from `near` to `far` really ends at on the far side: each link's own end whose drawn card is
   * `far`, once each, in link order.
   */
  private farEnds(far: number, near: number): number[] {
    const out: number[] = [], rels = this.tree.rels
    for (let k = 0; k < rels.length; k += 2) {
      const a = rels[k], b = rels[k + 1]
      const end = this.rep(a) === far && this.rep(b) === near ? a : this.rep(b) === far && this.rep(a) === near ? b : -1
      if (end >= 0 && !out.includes(end)) out.push(end)
    }
    return out.length ? out : [far]
  }

  /**
   * A small chip where a link leaves the map, inside its edge, naming the card at the link's far end. It sits only in a
   * gutter or the map's edge strip: off every card (open or closed, the one its line leaves included, except on a narrow
   * map, where it may sit inside that card clear of its words and edge; a stub too), every open
   * container's band and edges, every word, overlay, quote and other chip. Its whole label near its line first, then
   * anywhere along its edge with a leader; on a phone two whole lines before a cut one; then whole on the edge beside its
   * line's, from the corner they share, its leader turned round that corner (the bottom gutter under an item at 200%);
   * then shortened; then the same 2 px from the edge and 1 px off what it avoids; and only then a stub: a small pill in
   * the edge strip still naming the card, short, with a 44 px hit area inside the map that flies there. Its line ends at
   * it. It is opaque, and drawn only with its words: a dimmed chip at rest, whose words would not be drawn, is not drawn at
   * all (its line is).
   */
  private drawChips(chips: [number, Chip][]) {
    // Its words as large as the place's secondary text (chipPx), its pill's insets in step and their room growing with them;
    // where no spot holds it so (a phone item's gutter over its card), every spot again at 12 px.
    const g = this.marks, W = this.cam.w, H = this.cam.h, big = this.chipPx(), inset = edgeIn(this.narrowLinks)
    const placed: [number, number, number, number][] = []
    const quotes = this.quoteCards.map((q): [number, number, number, number] => [q.x, q.y, q.w, q.h])
    // The cards a chip keeps off: every drawn card, except that on a narrow map a chip may sit on the card its line leaves,
    // clear of its words, docked to its edge 12 px in (a 320 item fills the map: its chip went to a stub over its border).
    const narrow = this.narrowLinks
    const cardsFor = (c: Chip, pad: number): [number, number, number, number][] => this.cards.filter(b => !(narrow && b.i === c.near)).map(({ r: [x, y, w, h] }): [number, number, number, number] => [x - (CARD_CLEAR - pad), y - (CARD_CLEAR - pad), w + 2 * (CARD_CLEAR - pad), h + 2 * (CARD_CLEAR - pad)])
    // What floats over the map (Fit, the minimap; not a panel beside it), grown so a chip with `pad` keeps CHIP_CLEAR px
    // from it.
    const floats = (pad: number) => [...this.avoid, ...this.over].filter(r => overlap(r, [0, 0, W, H])).map(([x, y, w, h]): [number, number, number, number] => [x - (CHIP_CLEAR - pad), y - (CHIP_CLEAR - pad), w + 2 * (CHIP_CLEAR - pad), h + 2 * (CHIP_CLEAR - pad)])
    this.chips = []
    this.pills = []
    this.stubs = 0
    // Where it may go, in order: [reach along its edge, room for its label, lines], each 6 px in and 4 px clear, then 2
    // and 1. With no reach limit, the spot along its edge or along the edge beside it (from the corner the two share),
    // whichever its leader reaches sooner.
    const shapes = (u: number) => ([[CHIP_REACH, 360, 1], [Infinity, 360, 1], [CHIP_REACH, 220, 1], [Infinity, 220, 1], ...(narrow ? [[CHIP_REACH, 150, 2], [Infinity, 150, 2]] : []), [CHIP_REACH, 150, 1], [Infinity, 150, 1], [CHIP_REACH, 100, 1], [Infinity, 100, 1]] as [number, number, number][]).map(([r, room, n]): [number, number, number] => [r, room * u, n])
    // Each shape at the chip's size, then at 12 px, before the next: a chip near its line at 12 px over one slid far away.
    const sizes = big > 12 ? [big, 12] : [12], at = (s: [number, number, number], m: number, pad: number) => sizes.map(sz => [s[0], (s[1] * sz) / 12, s[2], m, pad, sz])
    const tries = [...shapes(1).flatMap(s => at(s, inset.chip, 4)), ...shapes(1).filter(s => s[0] === Infinity).flatMap(s => at(s, inset.tight, 1))]
    const reachOf = (c: Chip, box: [number, number, number, number], turn: boolean) => { const p = leaderPath([c.x, c.y], box, W, H, turn, inset.leader); let n = 0; for (let k = 2; k < p.length; k += 2) n += Math.abs(p[k] - p[k - 2]) + Math.abs(p[k + 1] - p[k - 1]); return n }
    // Each spot in turn for every chip still without one, so one chip's far spot never takes another's near one.
    const left: [number, Chip][] = []
    for (const [far, c] of chips) {
      if (this.settle(c.alpha) > 0.01) left.push([far, c])
      else if (!narrow) { c.draw(c.part); c.rest() } else this.undrawn(c)
    }
    const ringOff = this.ringRect(RING_CLEAR)
    if (narrow) {
      // Kept while the place stays: a pinch or a flight under way draws no chip there, and the notice's room is made then.
      if (this.upPlace !== this.place) { this.upRoom.clear(); this.downRoom.clear(); this.upPlace = this.place }
      const bh = Math.floor(big * 1.2 + 2 * big * 0.29)
      for (const [, c] of left) {
        const [, top, , tall] = this.screenRect(c.near)
        if (c.from[1] <= top + 0.5) this.upRoom.set(c.near, CARD_CLEAR + bh + CHIP_CLEAR + 2)
        else if (c.from[1] >= top + tall - 0.5) this.downRoom.set(c.near, CARD_CLEAR + bh + CHIP_CLEAR + 2)
      }
      this.dockChips(left, quotes, floats(0), ringOff, DOCK_GAP, true)
      // A chip docked over its card's top from its side (320 queue: "blocks: Merge edits…" over the card's top right).
      for (const c of this.chips) {
        const i = this.tree.byId.get(c.near)!, top = this.screenRect(i)[1]
        if (!c.stub && c.pill[1] + c.pill[3] <= top) this.upRoom.set(i, Math.max(this.upRoom.get(i) ?? 0, top - c.pill[1] + CHIP_CLEAR + 2))
      }
      return
    }
    // A desktop link too is named beside its card where a spot within DESK_DOCK px is free, not at the end of its line
    // round the map (1440 Persist: a line over the epic and down the map's edge to a chip 290 px from its card).
    placed.push(...this.dockChips(left, quotes, floats(0), ringOff, DESK_DOCK, false))
    const aside = floats(0)
    for (const [reach, room, lines, m, pad, size] of tries) {
      const floating = floats(pad), u = size / 12
      // Where each chip still without a spot would go in this try, and how far its leader runs; the one whose leader is
      // shortest is placed first (a line that passes right by a spot takes it before another's slides there), then again.
      const find = (c: Chip) => {
        // Off the selected card's ring by 8 px too ("blocks: Retry…" sat on Persist's outer glow at 1920).
        const taken = [...floating, ...this.words, ...quotes, ...placed, ...cardsFor(c, pad), ...this.frames, ...ringOff]
        const said = this.chipWords(c, room, lines, size)
        if (!said) return null
        const { text, full, ink, bw, bh } = said
        const spots: { at: [number, number]; turn: boolean }[] = []
        const own = chipSpot(Math.min(W - m - bw, Math.max(m, c.x - bw / 2)), Math.min(H - m - bh, Math.max(m, c.y - bh / 2)), bw, bh, W, H, [taken], reach, m, pad)
        if (own) spots.push({ at: own, turn: false })
        if (reach === Infinity) {
          // The edges beside its line's, each from the corner the two share.
          const side = onSide(c.x, c.y, W, H), left = c.x < W / 2, top = c.y < H / 2
          const starts: [number, number][] = side
            ? [[left ? m : W - m - bw, m], [left ? m : W - m - bw, H - m - bh]]
            : [[m, top ? m : H - m - bh], [W - m - bw, top ? m : H - m - bh]]
          for (const [x0, y0] of starts) { const at = chipSpot(x0, y0, bw, bh, W, H, [taken], Infinity, m, pad, side ? 'x' : 'y'); if (at) spots.push({ at, turn: true }) }
        }
        // A spot whose leader would run along the map's edge within CHIP_CLEAR px of what floats there (round Fit's corner, 2
        // px past it at 200%) is no spot.
        const clear = spots.filter(o => !this.leaderCrosses(c, [...o.at, bw, bh], o.turn, aside))
        if (!clear.length) return null
        const best = clear.map(o => ({ ...o, run: reachOf(c, [...o.at, bw, bh], o.turn) })).reduce((b, o) => (o.run < b.run - 1 ? o : b))
        return { ...best, text, full, bw, bh, ink }
      }
      for (;;) {
        const found = left.flatMap(([, c], j) => { const f = find(c); return f ? [{ j, f }] : [] })
        if (!found.length) break
        const { j, f } = found.reduce((b, o) => (o.f.run < b.f.run ? o : b))
        const [far, c] = left[j], a = this.settle(c.alpha), { text, full, bw, bh, turn, ink } = f, [x, y] = f.at, padX = Math.round(size * 0.58), padY = (bh - text.length * size * 1.2) / 2
        placed.push([x, y, bw, bh])
        left.splice(j, 1)
        // The line ends at the chip where it passes near it, joined to it; else it runs to the edge and a leader along
        // the edge (round the corner, for a chip turned onto the edge beside) joins the two.
        const trim = trimToChip(c.part, c.exitAtStart, [x, y, bw, bh], LEADER)
        let path: number[] | null = null
        if (trim) {
          c.draw(trim.pts); c.rest()
          const [ex, ey] = c.exitAtStart ? [trim.pts[0], trim.pts[1]] : [trim.pts[trim.pts.length - 2], trim.pts[trim.pts.length - 1]]
          if (Math.hypot(trim.to[0] - ex, trim.to[1] - ey) > 1.5) { g.moveTo(ex, ey).lineTo(trim.to[0], trim.to[1]).stroke({ width: 1.5, color: c.color, alpha: a, cap: 'round' }); path = [ex, ey, ...trim.to] }
        } else {
          c.draw(c.part); c.rest()
          path = this.leader(c, [x, y, bw, bh], turn, a)
        }
        const leader = !!path
        g.roundRect(x, y, bw, bh, Math.min(bh / 2, 11 * u)).fill({ color: COLORS.base, alpha: c.alpha }).stroke({ width: 1.5, color: c.color, alpha: c.alpha })
        this.text(far, 'chip', text.length === 2 ? full : text[0], { slot: c.key, k: 1, x: x + padX - (ink ? ink[0] : 0), y: y + padY, alpha: c.alpha, lx: 0, ly: 0, size, color: COLORS.body, wrap: text.length === 2 ? room : 1000, maxLines: text.length })
        this.chips.push({ x, y, w: bw, h: bh, id: c.id, src: c.src, text: text.join('\n'), near: this.data[c.near].id, exit: [c.x, c.y], from: c.from, leader, stub: false, path, tick: null, pill: [x, y, bw, bh] })
      }
    }
    // No room anywhere on either edge for its verb and enough of the name: a stub where the line leaves, a small pill in
    // the edge strip saying how many links leave there ("+1 link", never "Automate r…"), slid along its edge off every word,
    // quote, overlay and open card's band; where the edge has no such room the card says it in a corner of its own
    // (cornerStubs; a chip is never drawn over words: 320 with Details open, "Retry send…" lay over the item's summary). Its
    // hit area is the painted pill and 44 px square inside the map; a tap there selects the card at the link's far end,
    // which Details then shows.
    // On a map read by width (200%) a link's card names it in its own corner before the map's edge strip does (an item landing
    // fills the map: its "+1 link" at the edge lay over the item's face); on a wide map the edge strip comes first.
    const cornered: [number, Chip][] = []
    for (const [far, c] of W < WIDE_MAP_PX ? this.cornerStubs(left, quotes, floats(0), placed) : left) {
      // At 12 px, as every chip's words are at least.
      const s = 12, px = 6, py = 2, m = inset.chip, label = stubLabel(c.more + 1)
      const ink = this.inkOf(label, s), bw = ink[1] - ink[0] + 2 * px, bh = s * 1.2 + 2 * py
      const x0 = Math.min(W - m - bw, Math.max(m, c.x - bw / 2)), y0 = Math.min(H - m - bh, Math.max(m, c.y - bh / 2))
      const floating = floats(1)
      // Nor within CARD_CLEAR px of a card its line does not leave, as every chip keeps (with chipSpot's 1 px, 6 px off it:
      // 1000 x 640 Harbor, a "+1 link" 1 px over Move Export's top), the card it leaves included: on that card it is a
      // corner stub inside it, clear of its words and with no leader (cornerStubs; 200% item landings drew "+1 link" at the
      // map's edge over the item's face and its ring).
      const others = this.cards.map(({ r: [bx, by, bw2, bh2] }): [number, number, number, number] => [bx - (CARD_CLEAR - 1), by - (CARD_CLEAR - 1), bw2 + 2 * (CARD_CLEAR - 1), bh2 + 2 * (CARD_CLEAR - 1)])
      const blocks = [...placed, ...this.words, ...quotes, ...floating, ...others, ...this.frames]
      const at = chipSpot(x0, y0, bw, bh, W, H, [blocks], Infinity, m, 1)
      if (!at) { cornered.push([far, c]); continue }
      const [x, y] = at
      this.stubs++
      placed.push([x, y, bw, bh])
      // Its line ends at it where it passes near it, as a chip's does: never on past it behind + − Fit and off the map (1920
      // Sync epic dragged down: the amber line ran through "+1 link", under the map buttons, to the map's foot).
      const trim = trimToChip(c.part, c.exitAtStart, [x, y, bw, bh], LEADER)
      c.draw(trim ? trim.pts : c.part); c.rest()
      let leader: number[] | null = null
      if (trim) {
        const [ex, ey] = c.exitAtStart ? [trim.pts[0], trim.pts[1]] : [trim.pts[trim.pts.length - 2], trim.pts[trim.pts.length - 1]]
        if (Math.hypot(trim.to[0] - ex, trim.to[1] - ey) > 1.5) { g.moveTo(ex, ey).lineTo(trim.to[0], trim.to[1]).stroke({ width: 1.5, color: c.color, alpha: this.settle(c.alpha), cap: 'round' }); leader = [ex, ey, ...trim.to] }
      } else {
        // Slid along its edge off words, it is joined to its line by a leader as a chip is.
        leader = this.leader(c, [x, y, bw, bh], false, this.settle(c.alpha))
      }
      g.roundRect(x, y, bw, bh, bh / 2).fill({ color: COLORS.base, alpha: c.alpha }).stroke({ width: 1.5, color: c.color, alpha: c.alpha })
      this.text(far, 'chip', label, { slot: c.key, k: 1, x: x + px - ink[0], y: y + py, alpha: c.alpha, lx: 0, ly: 0, size: s, color: COLORS.body, wrap: 1000 })
      const hx = Math.min(Math.max(0, W - 44), Math.max(0, x + bw / 2 - 22)), hy = Math.min(Math.max(0, H - 44), Math.max(0, y + bh / 2 - 22))
      const hx1 = Math.max(hx + Math.min(44, W), x + bw), hy1 = Math.max(hy + Math.min(44, H), y + bh)
      this.pills.push([x - 5, y - 5, bw + 10, bh + 10])
      this.chips.push({ x: Math.min(hx, x), y: Math.min(hy, y), w: hx1 - Math.min(hx, x), h: hy1 - Math.min(hy, y), id: c.id, src: c.src, text: label, near: this.data[c.near].id, exit: [c.x, c.y], from: c.from, leader: !!leader, stub: true, path: leader, tick: null, pill: [x, y, bw, bh] })
    }
    // Where neither holds it the line runs off the map alone.
    for (const [, c] of W < WIDE_MAP_PX ? cornered : this.cornerStubs(cornered, quotes, floats(0), placed)) { c.draw(c.part); c.rest() }
  }

  /**
   * A chip's words in `room` px on `lines` lines at `size` px, and its pill's size; null where they do not fit so: the count
   * of further cards ("+1") is kept whole, only the name is shortened, and two lines only where both are whole.
   */
  private chipWords(c: Chip, room: number, lines: number, size: number): { text: string[]; full: string; ink: [number, number] | null; bw: number; bh: number } | null {
    const padX = Math.round(size * 0.58), padY = size * 0.29
    const full = `${c.prefix}${c.title}${c.more > 0 ? ` +${c.more}` : ''}`
    const one = lines === 1 ? chipLabel(c.prefix, c.title, c.more, room, s => (this.width(s, false) * size) / FONT_PX) : null
    if (lines === 1 && one == null) return null
    const text = one != null ? [one] : this.wrap(full, size, false, room, 2)
    if (lines === 2 && (text.length < 2 || text.some(l => l.endsWith('…')) || text.join(' ') !== full)) return null
    // One line is measured by its ink (inkOf): the pill's insets are even on both sides of the drawn letters.
    const ink = text.length === 1 ? this.inkOf(text[0], size) : null
    const tw = ink ? ink[1] - ink[0] : Math.max(...text.map(l => (this.width(l, false) * size) / FONT_PX))
    // Whole pixels tall, its words centred: a 12 px chip is 21 px, which 390's 33.6 px gutter under the sync epic holds 6 px
    // off the epic's border and the card under it (22.4 px did not: it said "+1 link").
    return { text, full, ink, bw: tw + 2 * padX, bh: Math.floor(text.length * size * 1.2 + 2 * padY) }
  }

  /**
   * A narrow map's link, in screen px, with every run down its middle (not the legs that leave and reach its cards) that lies
   * within 6 px of an open column's side moved to the middle of the gutter beside that side: between it and the next
   * column, or the product's edge (390 Payments: "Refunds without tickets" to "Five new currencies" ran 24 px down each
   * column's border, 1.8 px inside it). Its legs across stretch to meet it; points it leaves in line are dropped.
   */
  private offColumnSides(pts: number[]): number[] {
    const open = this.bands.filter(b => this.data[b.i].kind === 'horizon' || this.data[b.i].kind === 'product').map(b => ({ i: b.i, r: this.screenRect(b.i) }))
    const cols = open.filter(c => this.data[c.i].kind === 'horizon')
    const out = pts.slice(), n = out.length / 2
    for (let k = 1; k + 2 < n; k++) {
      const x = out[2 * k], y0 = Math.min(out[2 * k + 1], out[2 * k + 3]), y1 = Math.max(out[2 * k + 1], out[2 * k + 3])
      if (Math.abs(out[2 * k + 2] - x) > 0.01) continue
      for (const { r: [cx, cy, cw, ch] } of cols) {
        if (Math.min(y1, cy + ch) - Math.max(y0, cy) <= 0) continue
        const side = Math.abs(x - cx) < 6 ? -1 : Math.abs(x - cx - cw) < 6 ? 1 : 0
        if (!side) continue
        const edge = side < 0 ? cx : cx + cw
        // The nearest open card's side across the gutter that faces this one: a column beside it, else its product's edge.
        let far = edge + side * 24
        for (const { r: [ox, oy, ow, oh] } of open) {
          if (Math.min(y1, oy + oh) - Math.max(y0, oy) <= 0) continue
          for (const e of [ox, ox + ow]) if ((e - edge) * side > 1 && (e - far) * side < 0) far = e
        }
        out[2 * k] = out[2 * k + 2] = (edge + far) / 2
        break
      }
    }
    // Points in line with both neighbours say nothing.
    const kept = [out[0], out[1]]
    for (let k = 1; k < n; k++) {
      const [px, py] = kept.slice(-2), x = out[2 * k], y = out[2 * k + 1]
      if (Math.abs(x - px) < 0.01 && Math.abs(y - py) < 0.01) continue
      if (kept.length >= 4) {
        const [ax, ay] = kept.slice(-4, -2)
        if ((Math.abs(ax - px) < 0.01 && Math.abs(px - x) < 0.01) || (Math.abs(ay - py) < 0.01 && Math.abs(py - y) < 0.01)) { kept.splice(-2, 2) }
      }
      kept.push(x, y)
    }
    return kept
  }

  /** Chip c's link is not drawn on this narrow map: its chip, its stub or Details names it (for tests, __zbEdges' drawn). */
  private undrawn(c: Chip) {
    for (const e of this.edgesDrawn) if (`${e.s}>${e.t}` === c.key) e.drawn = []
  }

  /**
   * The selected card's ring (or the dashed one round the card holding it) where this frame drew it, out to its painted
   * edge (ringMark: the faint outer ring's 9 px past the card, the dashed one's 4), grown by `by` px.
   */
  private ringRect(by: number): [number, number, number, number][] {
    const drawn = (i: number) => i > 0 && this.drawnStamp[i] === this.frameNo
    const sel = this.selected > 0 ? (drawn(this.selected) ? this.selected : this.rep(this.selected)) : -1
    if (!drawn(sel)) return []
    const [x, y, w, h] = this.screenRect(sel), out = by + (sel === this.selected ? 9 : 4)
    // A frame's ring (an open card holding the place) is round its edge only: a chip may sit inside it among its cards, `by`
    // px in from that edge (1440, the Sync epic selected behind its open item: every spot inside the epic was taken, and its
    // links said "+1 link").
    if (this.innerShown(sel) > 0.02 && this.frame(sel)) { const t = out + by; return [[x - out, y - out, w + 2 * out, t], [x - out, y + h - by, w + 2 * out, t], [x - out, y - out, t, h + 2 * out], [x + w - by, y - out, t, h + 2 * out]] }
    return [[x - out, y - out, w + 2 * out, h + 2 * out]]
  }

  /** Card i's scale on screen (CSS px per local unit) and its corner radius, as drawCard draws them. */
  private cornerOf(i: number): { k: number; r: number } {
    const [lw, lh] = cardSize(this.tree, i), [, , w, h] = this.screenRect(i), k = Math.min(w / lw, h / lh)
    return { k, r: corner(k) }
  }

  /**
   * On a narrow map (a phone, 200%) a link leaving the map is named beside the card it leaves, never at the map's edge
   * (390 Payments Q3: "blocks: Automate refund flow" 355 px below its epic, 2 px from the edge): its chip docks within
   * DOCK_GAP px of that card, nearest where its line leaves it (dockSpot), 12 px inside the map, off every card (its own
   * included: "blocks: Retry…" lay inside the queue's open face at 390), band, word, quote, overlay and other chip, and off
   * the selected card's ring as painted by 8 px (`ringOff`; 12 px in from the map's edge, else 8 on a narrow map); a short tick in the line's colour joins the two, and the line itself, which only ran to
   * the map's edge, is not drawn. Its whole name first, at the place's chip size and then 12 px, then two lines, then
   * shortened. Where no such spot is near, the card says "+1 link" in a corner of its own, clear of its words, with no
   * line at all (320: a grey line ran on from Persist's edge out of the map beside the stub); where its card has no such
   * corner either, the link draws nothing on this map (Details lists it).
   */
  private dockChips(left: [number, Chip][], quotes: [number, number, number, number][], floating: [number, number, number, number][], ringOff: [number, number, number, number][], gap: number, stubs: boolean): [number, number, number, number][] {
    const g = this.marks, W = this.cam.w, H = this.cam.h, m = edgeIn(this.narrowLinks).chip, big = this.chipPx()
    const grow = (rs: [number, number, number, number][], by: number) => rs.map(([x, y, w, h]): [number, number, number, number] => [x - by, y - by, w + 2 * by, h + 2 * by])
    // An open container's edge strips run 3 px either side of its border: 5 px off them is 8 off the border (1440 Sync epic:
    // a chip 6 px from the epic's border and 4 under its band read as sitting on them).
    const fixed = [...floating, ...grow([...this.words, ...quotes], CHIP_PAD), ...grow(this.cards.map(b => b.r), CARD_CLEAR), ...grow(this.frames, FRAME_CLEAR)]
    const placed: [number, number, number, number][] = []
    const sizes = big > 12 ? [big, 12] : [12]
    const shapes: [number, number, number][] = [...sizes.map((sz): [number, number, number] => [360, 1, sz]), [150, 2, 12], [220, 1, 12], [150, 1, 12], [100, 1, 12]]
    // On a narrow map, where nothing within `gap` is free, a chip docks up to DOCK_FAR px off its card, in the gutter past the
    // epic holding it and 5 px off that epic's border, before its card says "+1 link" (200% and 390, the queue selected in
    // its epic: "+1 link" sat on its foot row; the 34 px gutter under the epic holds the chip only 2 px off the next card).
    // Still CARD_CLEAR off every card there, and as far off a border (its strips run 3 px either side of it).
    const gutter = [...floating, ...grow([...this.words, ...quotes], 2), ...grow(this.cards.map(b => b.r), CARD_CLEAR), ...grow(this.frames, CARD_CLEAR - 3)]
    for (const [reach, blocks] of stubs ? [[gap, fixed], [DOCK_FAR, gutter]] as const : [[gap, fixed]] as const) for (const [room, lines, size] of shapes) for (const edge of stubs ? [m, DOCK_EDGE_TIGHT] : [m]) {
      for (;;) {
        const found = left.flatMap(([, c], j) => {
          const said = this.chipWords(c, Math.min((room * size) / 12, W - 2 * m), lines, size)
          if (!said) return []
          const spot = dockSpot(this.screenRect(c.near), c.from, said.bw, said.bh, W, H, [...blocks, ...ringOff, ...grow(placed, CHIP_PAD)], edge, [this.cornerOf(c.near).r, Math.min(said.bh / 2, size * 0.92)], reach)
          return spot ? [{ j, said, spot, d: Math.hypot(spot.tick[2] - c.from[0], spot.tick[3] - c.from[1]) }] : []
        })
        if (!found.length) break
        const { j, said: { text, full, ink, bw, bh }, spot: { at: [x, y], tick } } = found.reduce((b, o) => (o.d < b.d ? o : b))
        const [far, c] = left[j], a = this.settle(c.alpha), padX = Math.round(size * 0.58), padY = (bh - text.length * size * 1.2) / 2
        left.splice(j, 1)
        placed.push([x, y, bw, bh])
        this.undrawn(c)
        g.moveTo(tick[0], tick[1]).lineTo(tick[2], tick[3]).stroke({ width: 1.5, color: c.color, alpha: a, cap: 'round' })
        g.roundRect(x, y, bw, bh, Math.min(bh / 2, size * 0.92)).fill({ color: COLORS.base, alpha: c.alpha }).stroke({ width: 1.5, color: c.color, alpha: c.alpha })
        this.text(far, 'chip', text.length === 2 ? full : text[0], { slot: c.key, k: 1, x: x + padX - (ink ? ink[0] : 0), y: y + padY, alpha: c.alpha, lx: 0, ly: 0, size, color: COLORS.body, wrap: text.length === 2 ? (room * size) / 12 : 1000, maxLines: text.length })
        this.chips.push({ x, y, w: bw, h: bh, id: c.id, src: c.src, text: text.join('\n'), near: this.data[c.near].id, exit: [c.x, c.y], from: c.from, leader: false, stub: false, path: null, tick, pill: [x, y, bw, bh] })
      }
    }
    // On a desktop the rest go to the map's edge (drawChips).
    if (!stubs) return placed
    // A narrow map's link whose card has no such corner either draws nothing here (Details lists it).
    for (const [, c] of this.cornerStubs(left, quotes, floating, placed)) this.undrawn(c)
    return placed
  }

  /**
   * "+1 link" in the card's own corner, with no line, for links with no chip spot near their card: so a link leaving the
   * map is named somewhere (200% Sync epic: its 22 px gutter held no stub and the line left unnamed). Returns the links
   * whose card has no such corner either, their lines not drawn: the caller says what they do.
   */
  private cornerStubs(left: [number, Chip][], quotes: [number, number, number, number][], floating: [number, number, number, number][], placed: [number, number, number, number][]): [number, Chip][] {
    const unplaced: [number, Chip][] = []
    const g = this.marks, W = this.cam.w, H = this.cam.h, m = edgeIn(this.narrowLinks).chip
    const grow = (rs: [number, number, number, number][], by: number) => rs.map(([x, y, w, h]): [number, number, number, number] => [x - by, y - by, w + 2 * by, h + 2 * by])
    // No spot near its card: "+1 link" in the card's own corner, its foot's first (away from its name), with no line; one
    // for all of a card's links ("+2 links", never two "+1 link" in its two corners).
    const byCard = new Map<number, [number, Chip][]>()
    for (const l of left) byCard.set(l[1].near, [...(byCard.get(l[1].near) ?? []), l])
    for (const group of byCard.values()) {
      const [far, c] = group[0]
      // Whole pixels tall, its words centred: 17 px fits 6 px off a card and its epic's border in a 29.9 px row (390 reminders
      // epic: 18.4 px left its link unnamed).
      const s = 12, px = 6, bh = Math.floor(s * 1.2 + 3), py = (bh - s * 1.2) / 2
      const [ax, ay, aw, ah] = this.screenRect(c.near)
      const x0 = Math.max(ax, m), y0 = Math.max(ay, m), x1 = Math.min(ax + aw, W - m), y1 = Math.min(ay + ah, H - m)
      const ringed = this.selected > 0 && (c.near === this.selected || c.near === this.rep(this.selected))
      const foot = this.footOf.get(c.near), { k } = this.cornerOf(c.near), inner = this.data[c.near].kind === 'epic' && !this.tree.children[c.near].length ? 4 * k + 4 : 0, r = 12
      // 2 px off words: their boxes already hold a line's leading; 4 off a quote's border, as off a card's; off every open
      // container's band and edge (390 Email templates: "+2 links" lay on This week's foot edge under the card); and off its
      // card's foot row, all its width (200% queue: "+1 link" sat on the row beside "2 quotes"), save as a last resort.
      const row: [number, number, number, number][] = foot ? [[ax, foot[1] - 2, aw, foot[3] + 4]] : []
      // Off every progress bar too (200% Payments Q3: "blocks: Automate refund flow" lay across the epic's bar).
      // An item's own name by its lines: beside a short last line is room. An epic's name is its whole box, 6 px off it and
      // its bar (200% Payments Q3: "blocks: Automate refund flow" beside "tickets" lay in the name's box and on the bar; it
      // goes on the foot row, right of "0 of 5 done").
      const epic = this.data[c.near].kind === 'epic', name = this.nameOf.get(c.near), words = name && !epic ? [...this.words.filter(b => b !== name.box), ...name.lines] : this.words
      const rest: [number, number, number, number][] = [...floating, ...this.frames, ...grow([...quotes, ...placed], 4), ...grow(this.bars.map(b => b.box), epic ? 6 : 4), ...grow(this.cards.filter(b => b.i !== c.near).map(b => b.r), CARD_CLEAR)]
      // Clear of its name's whole box first, on its foot row too, before beside a short last line of it (200% Sync: with the
      // queue's summary drawn, "+1 link" went beside "queue to disk", inside the name's box, while its foot row had room).
      const strict = [...rest, ...grow(this.words, epic ? 6 : 2)], loose = [...rest, ...grow(words, epic ? 6 : 2)]
      // One link names its card, cut on a word ("blocks: Merge edits…"), where its card holds that; else, as for several,
      // how many ("+1 link"). Only where neither fits off the foot row does it sit on that row, at its right, past its words
      // (a card with no other room, as a link the map does not show says nothing).
      const lone = group.length === 1 && c.more === 0 ? chipLabel(c.prefix, c.title, 0, x1 - x0 - 2 * r - 2 * px, t => (this.width(t, false) * s) / FONT_PX) : null
      const labels = [...(lone ? [lone] : []), stubLabel(group.reduce((n, [, o]) => n + o.more + 1, 0))]
      const found = [strict, ...(words !== this.words ? [loose] : [])].flatMap(clear => [false, ...(foot ? [true] : [])].map(onRow => [clear, onRow] as const)).flatMap(([clear, onRow]) => labels.map(label => [clear, onRow, label] as const)).flatMap(([clear, onRow, label]) => {
        const blocks = onRow ? clear : [...clear, ...row]
        const ink = this.inkOf(label, s), bw = ink[1] - ink[0] + 2 * px
        // In a corner, its foot's first; it keeps off the card's rounded border: in from the side by 12 px, past the corner's
        // curve (390 Ledgerly: "+2 links" lay on Email templates' corner).
        // CARD_CLEAR px in from its border; first 8 from a ringed card's (the selection's, or the card holding it), off its
        // bright stroke (200% Payments Q3: "+1 link" lay on the held epic's border in its dashed ring), and past an empty
        // epic's inner line, 4 units in.
        const spotsAt = (e: number): [number, number, number][] => [[x1 - r - bw, y1 - e - bh, e], [x0 + r, y1 - e - bh, e], [x1 - r - bw, y0 + e, e]]
        // Last, anywhere up its right side clear of its words, from its foot (320 item landing, the queue's face full of quotes
        // and no room beside it 8 px off its ring: "+2 links" beside "Why this exists", not nothing).
        const e0 = Math.max(CARD_CLEAR, ringed ? RING_CLEAR : 0, inner), side: [number, number, number][] = []
        for (let y = y1 - e0 - bh; y >= y0 + e0; y -= 4) side.push([x1 - e0 - bw, y, e0])
        // The ring's 8 px first, so a stub does not hug its border where its card has room for that (390 Sync epic: "+1 link"
        // 4 px from the queue's corner, 8 once the queue was selected).
        const onFoot = (e: number): [number, number, number] => [x1 - e - bw, Math.min(foot![1] + foot![3] / 2 - bh / 2, y1 - e - bh), e]
        const spots = onRow ? [onFoot(Math.max(RING_CLEAR, inner)), onFoot(e0)] : [...spotsAt(Math.max(RING_CLEAR, inner)), ...spotsAt(e0), ...side]
        const at = spots.find(([x, y, e]) => x >= x0 + e - 1e-9 && y >= y0 + e - 1e-9 && x + bw <= x1 - e + 1e-9 && y + bh <= y1 - e + 1e-9 && !blocks.some(b => overlap([x, y, bw, bh], b)))
        return at ? [{ label, ink, bw, at }] : []
      })[0]
      if (!found) { unplaced.push(...group); continue }
      for (const [, o] of group) this.undrawn(o)
      const { label, ink, bw, at: [x, y] } = found
      this.stubs++
      placed.push([x, y, bw, bh])
      g.roundRect(x, y, bw, bh, bh / 2).fill({ color: COLORS.base, alpha: c.alpha }).stroke({ width: 1.5, color: c.color, alpha: c.alpha })
      this.text(far, 'chip', label, { slot: c.key, k: 1, x: x + px - ink[0], y: y + py, alpha: c.alpha, lx: 0, ly: 0, size: s, color: COLORS.body, wrap: 1000 })
      const hx = Math.min(Math.max(0, W - 44), Math.max(0, x + bw / 2 - 22)), hy = Math.min(Math.max(0, H - 44), Math.max(0, y + bh / 2 - 22))
      const hx1 = Math.max(hx + Math.min(44, W), x + bw), hy1 = Math.max(hy + Math.min(44, H), y + bh)
      this.pills.push([x - 5, y - 5, bw + 10, bh + 10])
      this.chips.push({ x: Math.min(hx, x), y: Math.min(hy, y), w: hx1 - Math.min(hx, x), h: hy1 - Math.min(hy, y), id: c.id, src: c.src, text: label, near: this.data[c.near].id, exit: [c.x, c.y], from: c.from, leader: false, stub: true, path: null, tick: null, pill: [x, y, bw, bh] })
    }
    return unplaced
  }

  /**
   * The size in CSS px a link chip's words are drawn at this frame: the place's secondary text, about half its name
   * (placeOwn), from 12 px to 16 (1440's epic landing named its cards at 34 px beside 10 px chips).
   */
  private chipPx(): number {
    const own = this.placeOwn
    return Number.isFinite(own) ? Math.min(16, Math.max(12, Math.round(own * 0.9) / 2)) : 12
  }

  /** Where a one-line text's ink starts and ends at `size` px, from its origin: the letters' bounds, not its advance. */
  private inkOf(text: string, size: number): [number, number] {
    this.measureCtx.font = faceFont('regular', FONT_PX)
    const m = this.measureCtx.measureText(text)
    return [(-m.actualBoundingBoxLeft * size) / FONT_PX, (m.actualBoundingBoxRight * size) / FONT_PX]
  }

  /**
   * Whether chip c's leader to a pill at `box` crosses any of `rects`: the leader along the map's edge drawChips draws where
   * its line does not pass near the pill (trimToChip) and the pill is more than LEADER px from the line's exit, or turned.
   */
  private leaderCrosses(c: Chip, box: [number, number, number, number], turned: boolean, rects: [number, number, number, number][]): boolean {
    if (trimToChip(c.part, c.exitAtStart, box, LEADER)) return false
    const [x, y, w, h] = box, nx = Math.min(x + w, Math.max(x, c.x)), ny = Math.min(y + h, Math.max(y, c.y))
    if (!turned && Math.hypot(nx - c.x, ny - c.y) <= LEADER) return false
    return pathCrosses(leaderPath([c.x, c.y], box, this.cam.w, this.cam.h, turned, edgeIn(this.narrowLinks).leader), rects)
  }

  /**
   * A chip slid more than LEADER px from where its line leaves the map is joined to it by a thin leader along the map's
   * edge (leaderPath), in the line's colour, so the chip never reads as another line's; a chip `turned` onto the edge
   * beside its line's always is, round the corner the two edges share.
   */
  private leader(c: Chip, box: [number, number, number, number], turned: boolean, alpha: number): number[] | null {
    const [x, y, w, h] = box
    const nx = Math.min(x + w, Math.max(x, c.x)), ny = Math.min(y + h, Math.max(y, c.y))
    if (!turned && Math.hypot(nx - c.x, ny - c.y) <= LEADER) return null
    const g = this.marks, pts = leaderPath([c.x, c.y], box, this.cam.w, this.cam.h, turned, edgeIn(this.narrowLinks).leader)
    g.moveTo(pts[0], pts[1])
    for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1])
    g.stroke({ width: 1.5, color: c.color, alpha, cap: 'round', join: 'round' })
    return pts
  }

  /**
   * The selection's ring, with a faint outer one, and the hover's thin ring; each only around a card this frame drew. A
   * selected card not drawn at this zoom (an item inside a closed epic) is ringed where it is drawn: the card holding
   * it, by a thinner dashed ring that says "in here", never an empty box over another card's words.
   */
  private drawMarks() {
    const g = this.marks
    const drawn = (i: number) => i > 0 && this.drawnStamp[i] === this.frameNo
    const sel = this.selected > 0 ? (drawn(this.selected) ? this.selected : this.rep(this.selected)) : -1
    // An open card's ring was drawn under its children (drawCard); a closed card's goes over everything.
    const under = (i: number) => this.innerShown(i) > 0.02
    if (drawn(this.hover) && this.hover !== sel && !under(this.hover)) this.ringMark(g, this.hover, 'hover')
    if (drawn(sel) && !under(sel)) this.ringMark(g, sel, sel === this.selected ? 'sel' : 'held')
    // A selected card round the whole map (an epic selected behind its open item) has its ring off the map: it is ringed
    // round the strip of its band that names it on the map, over that strip; with no such strip, not at all.
    let box: [number, number, number, number] | null = null
    if (drawn(sel) && this.aroundMap(sel)) {
      const [x, y, w, h] = this.screenRect(sel), [bx, by, bw, bh] = mapPart([x, y, w, headerShare(this.tree, sel) * h], this.cam.w, this.cam.h)
      if (bw > 0 && bh >= PARENT_PX * 1.2 + 6 && (this.shows(sel, 'hparent') || this.shows(sel, 'htitle') || this.shows(sel, 'hsticky'))) {
        box = [bx + 3, by + 3, bw - 6, bh - 6]
        if (sel === this.selected) g.roundRect(...box, 6).stroke({ width: 2.5, color: COLORS.focus, alpha: 1 })
        else { dashes(g, roundRectPath(...box, 6), 7, 5); g.stroke({ width: 1.5, color: COLORS.focus, alpha: 0.9, cap: 'round' }) }
      }
    } else if (drawn(sel)) {
      const [x, y, w, h] = this.screenRect(sel)
      box = [x - 3, y - 3, w + 6, h + 6]
    }
    this.ring = box ? { id: this.data[sel].id, dashed: sel !== this.selected, under: under(sel), box } : null
    this.litRings = []
    if (this.lit) {
      // Each lit card is ringed in the quote's colour where it is drawn, or the card holding it at this zoom, once.
      const done = new Set<number>()
      for (let i = 1; i < this.tree.size; i++) {
        if (!this.isLit(i)) continue
        const at = drawn(i) ? i : this.rep(i)
        if (!drawn(at) || done.has(at) || this.aroundMap(at)) continue
        done.add(at)
        const [x, y, w, h] = this.screenRect(at), r = Math.min(10 * Math.min(w / CARD_W, h / CARD_H), 22)
        g.roundRect(x - 8, y - 8, w + 16, h + 16, r + 8).stroke({ width: 6, color: COLORS.quote, alpha: 0.16 })
        g.roundRect(x - 4, y - 4, w + 8, h + 8, r + 4).stroke({ width: 2, color: COLORS.quote, alpha: 0.95 })
        this.litRings.push({ id: this.data[at].id, box: [x - 4, y - 4, w + 8, h + 8] })
      }
    }
  }

  /**
   * Whether card i's ring, 9 px past it, lies off the map but for its foot: the card is round the map's width from above its
   * top. Its foot alone is no ring, only a line across the map (390, the queue's landing with its epic selected: two 10 px
   * ends beside the open item, mid-map).
   */
  private aroundMap(i: number): boolean {
    const [x, y, w] = this.screenRect(i)
    return x - 9 < 0 && y - 9 < 0 && x + w + 9 > this.cam.w
  }

  /**
   * A ring around card i: the selection's (with a faint outer one), the dashed one round the card that holds a selection
   * drawn nowhere at this zoom ("in here"), or the hover's thin one.
   */
  private ringMark(g: Graphics, i: number, kind: 'sel' | 'held' | 'hover') {
    // Round the whole map, none of it would show (drawMarks rings its band's strip instead).
    if (this.aroundMap(i)) return
    const [x, y, w, h] = this.screenRect(i)
    const r = corner(Math.min(w / CARD_W, h / CARD_H))
    if (kind === 'held') {
      dashes(g, roundRectPath(x - 3, y - 3, w + 6, h + 6, r + 3), 7, 5)
      g.stroke({ width: 1.5, color: COLORS.focus, alpha: 0.9, cap: 'round' })
      return
    }
    g.roundRect(x - 3, y - 3, w + 6, h + 6, r + 3).stroke({ width: kind === 'sel' ? 2 : 1.5, color: COLORS.focus, alpha: kind === 'sel' ? 1 : 0.7 })
    if (kind !== 'sel') return
    // A new selection is emphasised for SELECT_MS: its outer ring starts wider and brighter and settles onto the card.
    const now = performance.now()
    if (this.selected !== this.selWas) { this.selWas = this.selected; this.selAt = this.still ? -Infinity : now }
    const e = 1 - Math.min(1, (now - this.selAt) / SELECT_MS), out = 7 + 7 * e * e
    g.roundRect(x - out, y - out, w + 2 * out, h + 2 * out, r + out).stroke({ width: 4, color: COLORS.focus, alpha: 0.07 + 0.4 * e })
  }
}

/** How long a new selection's emphasis takes, in ms (motion vocabulary: select, 100 to 140 ms). */
export const SELECT_MS = 120

/** Whether two screen rects (x, y, w, h) overlap. */
const overlap = (a: [number, number, number, number], b: [number, number, number, number]) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]

/**
 * The part of screen rect r on the map: r inside the w x h stage; empty (zero wide or tall) where none of it is. Only the
 * map's edge cuts a card's layout: what floats over the map (Fit, the minimap) hides the words under it and never moves
 * a card's content round it.
 */
function mapPart(r: [number, number, number, number], w: number, h: number): [number, number, number, number] {
  const x0 = Math.max(0, r[0]), y0 = Math.max(0, r[1])
  return [x0, y0, Math.max(0, Math.min(w, r[0] + r[2]) - x0), Math.max(0, Math.min(h, r[1] + r[3]) - y0)]
}

/** The height in CSS px of the line a column band scrolled past the map's top shrinks to round its `px` name (header). */
function bandLine(px: number): number {
  return px * 1.2 + 2 * Math.max(4, px * 0.25)
}

/** A closed face's insets in its card's units, whether the map's edge cuts it, whether only its foot is cut (`below`), and whether a side is (`side`). */
type Pads = { l: number; t: number; r: number; b: number; cut: boolean; below: boolean; side: boolean }
/** On a side the map's edge cuts, a closed face keeps only this many CSS px of inset: the part that shows is for words. */
const CUT_PAD_PX = 6
/** A product card the map's edge cuts to its pinned label keeps its bar and foot with this much of it in view both ways, CSS px. */
const CUT_FACE_PX = 120
/** How far under its words a column's band ends, in px (header). */
const BAND_AIR_PX = 24
/** The insets of a closed face at scale k, CUT_PAD_PX on each side that is cut. */
function facePads(k: number, cut: { l: boolean; t: boolean; r: boolean; b: boolean }): Pads {
  const c = CUT_PAD_PX / k
  return { l: cut.l ? c : 16, t: cut.t ? c : 14, r: cut.r ? c : 16, b: cut.b ? c : 8, cut: cut.l || cut.t || cut.r || cut.b, below: cut.b && !cut.l && !cut.t && !cut.r, side: cut.l || cut.r }
}

/** A closed polyline (x, y pairs) around a rounded rect, each corner a quarter circle in six steps. */
function roundRectPath(x: number, y: number, w: number, h: number, r: number): number[] {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  const out: number[] = []
  for (const [cx, cy, a0] of [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + h - r, 0], [x + r, y + h - r, Math.PI / 2], [x + r, y + r, Math.PI]]) {
    for (let s = 0; s <= 6; s++) { const a = a0 + (s / 6) * (Math.PI / 2); out.push(cx + r * Math.cos(a), cy + r * Math.sin(a)) }
  }
  out.push(out[0], out[1])
  return out
}

function dashes(g: Graphics, sp: number[], on: number, off: number) {
  for (const [x0, y0, x1, y1] of dashSegments(sp, on, off)) g.moveTo(x0, y0).lineTo(x1, y1)
}
