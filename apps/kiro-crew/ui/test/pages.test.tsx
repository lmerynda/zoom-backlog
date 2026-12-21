// @vitest-environment jsdom
/** Every place of the page by its address, and what a person does there. */
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import manifest from '../../app.json'
import masked from '../../tests/masked.json'
import { groomChat, itemChat } from '../src/chat'
import { atlas, begin, change, item, world } from './backlog'
import { HERE, beginPage, button, endPage, choose, field, fill, goBack, goForward, idOf, leave, pass, place, plain, press, show, slotOf, status, text } from './page'
import { chats, said, server } from './sdk'

const GROOMS = slotOf('groom-atlas')

beforeEach(begin)
afterEach(() => { endPage(); vi.restoreAllMocks() })
const at = async (path: string) => {
  beginPage(path)
  await show()
}
/** The last button of that name: the page's header may carry the same one. */
const last = (label: string) => [...document.querySelectorAll('button')].filter((one) => one.textContent?.trim() === label).at(-1)!
const pressLast = (label: string) => act(async () => last(label).click())
const details = () => document.querySelector('details div')?.textContent ?? ''
const dialog = () => document.querySelector('[role=dialog]')?.textContent ?? null

test('a product, opened from its card, has its address and its name in the tab; Back returns to the cards', async () => {
  await at('/apps/zoom-backlog')
  await press('Atlas')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
  expect(document.title).toContain('Atlas')
  expect(text()).toContain('Start typeahead.')
  expect(text()).toContain('Plan has ended')
  await goBack()
  expect(button('Payments')).toBeTruthy()
})

// ── The way back ────────────────────────────────────────────────────────────

/** The browser's history, by address. */
const steps = () => (window as unknown as { navigation: { entries: () => { url: string }[] } }).navigation.entries().map(({ url }) => plain(url.slice(window.location.origin.length)))

test('every tab that is pressed is a step, and the arrow goes back through them to the cards', async () => {
  await at('/apps/zoom-backlog')
  await press('Atlas')
  await press('Material')
  await press('Changes')
  expect(steps()).toEqual(['', '?product=atlas', '?product=atlas&tab=material', '?product=atlas&tab=changes'].map((one) => `/apps/zoom-backlog${one}`))
  for (const before of ['?product=atlas&tab=material', '?product=atlas', '']) {
    await press('Back')
    await pass(100)
    expect(place()).toBe(`/apps/zoom-backlog${before}`)
  }
  expect(steps()).toHaveLength(4) // nothing was added on the way back
})

test.each([
  ['another page of the dashboard', '/chat'],
  ['another app', '/apps/zoom-backlog-notes'],
])('opened by a link from %s, the arrow leads to the cards and leaves no step behind', async (_, from) => {
  await at(from)
  window.history.pushState({}, '', '/apps/zoom-backlog?product=atlas&tab=changes&pass=run-1')
  await leave()
  await show()
  await press('Back')
  expect(place()).toBe('/apps/zoom-backlog')
  expect(button('Payments')).toBeTruthy()
  expect(steps()).toEqual([from, '/apps/zoom-backlog'])
})

test('a filter changes the step it is in, and is there again on the way back from a tab', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await fill('Find items', 'it-f')
  await press('Changes')
  expect(steps()).toHaveLength(2)
  await goBack()
  expect(field('Find items').value).toBe('it-f')
})

test('a filter that changes leaves the rest of the address in its order, and of two equal names the first, which the page reads', async () => {
  await at('/apps/zoom-backlog?product=atlas&status=all&product=pay&horizon=week')
  expect(document.querySelector('header')!.textContent).toContain('Atlas')
  await fill('Find items', 'it-f')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&status=all&horizon=week&q=it-f')
  await fill('Find items', 'it-fa')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&status=all&horizon=week&q=it-fa')
  expect(document.querySelector('header')!.textContent).toContain('Atlas')
})

/** The address names two products and two sorts of everything: the page reads the first. */
const TWICE = '?product=atlas&product=pay&q=title&q=ledger'
test.each([
  ['a tab', '', 'Material', '?product=atlas&q=title&tab=material'],
  ['an item', '', 'Title of it-fast', '?product=atlas&q=title&item=it-fast'],
  ['an epic', '&status=all', 'Typeahead, epic', '?product=atlas&q=title&status=all&item=it-epic'],
  ['a source', '&tab=material', 'Planning', '?product=atlas&q=title&tab=material&source=src-1'],
  ['a changed item', '&tab=changes', 'Title of it-fast', '?product=atlas&q=title&tab=changes&item=it-fast'],
])('from an address that names two products, %s opens in the one on screen', async (_, more, label, to) => {
  await at(`/apps/zoom-backlog${TWICE}${more}`)
  await press(label)
  expect(place()).toBe(`/apps/zoom-backlog${to}`)
  expect(document.title).not.toContain('Payments')
})

test('an item is read in full at its own address: what it waits for, the quote, and the source at that line', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Title of it-fast')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&item=it-fast')
  expect(dialog()).toContain('Summary of it-fast.')
  expect(dialog()).toContain('Waits forA ledger')
  expect(dialog()).toContain('Zoë: we need it.')
  await press('Planning, line 2')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&source=src-1&line=2-2')
  expect(document.querySelector('[aria-current]')!.textContent).toBe('2Zoë: we need it.')
  expect(dialog()).toContain('What came from it')
})

test('closing goes to the page under the dialogs, however many were opened on the way', async () => {
  await at('/apps/zoom-backlog?product=atlas&q=title')
  await press('Title of it-fast')
  await press('A ledger')
  expect(place()).toBe('/apps/zoom-backlog?product=pay&item=it-ledger')
  expect(dialog()).toContain('Holds upTitle of it-fast')
  await press('Close')
  await pass(100)
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&q=title')
  expect(dialog()).toBe(null)
})

test('an item opened by its link alone closes onto its product', async () => {
  await at('/apps/zoom-backlog?product=atlas&item=it-fast')
  await press('Close')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
})

test.each([
  ['?product=gone', 'This product is not there', 'All products', '/apps/zoom-backlog'],
  ['?product=atlas&item=it-gone', 'This item is not there', 'Show Atlas', '/apps/zoom-backlog?product=atlas'],
  ['?product=atlas&source=src-gone', 'This source is not there', 'Show Atlas', '/apps/zoom-backlog?product=atlas'],
])('%s is said plainly, with a way back', async (address, words, way, back) => {
  await at(`/apps/zoom-backlog${address}`)
  expect(text()).toContain(words)
  await pressLast(way)
  expect(place()).toBe(back)
})
test('items are found across products by words, time, status and product, and the address keeps it', async () => {
  await at('/apps/zoom-backlog?view=items')
  expect(text()).toContain('3 items')
  expect(text()).not.toContain('Finished thing')
  await fill('Find items', 'LEDGER a')
  expect(place()).toBe('/apps/zoom-backlog?view=items&q=LEDGER+a')
  expect(text()).toContain('1 item')
  await fill('Find items', '')
  await fill('Status', 'done')
  expect(text()).toContain('Finished thing')
  await fill('Product', 'pay')
  expect(text()).toContain('No items match')
  await press('Clear the search and filters')
  await fill('When', '2027-Q3')
  expect(text()).toContain('A ledger')
  expect(place()).toBe('/apps/zoom-backlog?view=items&horizon=2027-Q3')
})

test('a filter of a product is kept through reload and left out of the history', async () => {
  await at('/apps/zoom-backlog?product=atlas&status=all&q=finished')
  expect(button('Finished thing')).toBeTruthy()
  expect(button('Title of it-fast')).toBeFalsy()
  expect(field('Find items').value).toBe('finished')
})

test('a change is undone from the list, and one that only marks material groomed cannot be', async () => {
  await at('/apps/zoom-backlog?product=atlas&tab=changes')
  expect(button('Undo: Reason 2')).toBeFalsy()
  await press('Undo: Reason 1')
  expect(world.sent).toEqual([['/products/atlas/changes/1/undo', { server: 'http://127.0.0.1:5190' }]])
})

test.each([
  ['Customer search analytics and reporting for every international division', 500, 1],
  ['Atlas', 50, 0],
])('the title “%s” stays on one line, whole for a screen reader; only where that cuts it, the page says it in full', async (name, wide, times) => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(wide)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  world.state = { ...atlas, product: { ...atlas.product, name } }
  await at('/apps/zoom-backlog?product=atlas')
  const line = document.querySelector<HTMLElement>('h1 .truncate')
  expect([line?.textContent, line?.title]).toEqual([name, name])
  expect([...document.querySelectorAll('p')].filter((one) => one.textContent === name)).toHaveLength(times)
  vi.restoreAllMocks()
})

test('a refused undo says why, next to the change', async () => {
  await at('/apps/zoom-backlog?product=atlas&tab=changes')
  const answer = server.answer
  server.answer = async (method, path, body) => {
    if (method === 'post') throw Object.assign(new Error('409'), { status: 409, body: '{"code":"refused","error":"It was undone already.","detail":null}' })
    return answer(method, path, body)
  }
  await press('Undo: Reason 1')
  expect(document.querySelector('[role=alert]')!.textContent).toContain('It was undone already.')
  await press('Ask the agent to fix it')
  expect(chats.handed[0]).toContain('“Reason 1” in Atlas could not be undone.')
})

test('the link of a bell note opens its run; an unknown run is said', async () => {
  await at('/apps/zoom-backlog?product=atlas&tab=changes&pass=run-1')
  expect(document.querySelector('[aria-label="The linked grooming run"]')!.textContent).toContain('1 added')
  endPage()
  await at('/apps/zoom-backlog?product=atlas&tab=changes&pass=run-9')
  expect(text()).toContain('is not in this product')
})

test('material is pasted into a product, its captions recognised, and shown afterwards', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  expect(last('Add material').disabled).toBe(true)
  await fill('Text', 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nZoë: żółw.')
  await fill('Title', ' Review ')
  await fill('When it was', '2026-12-14')
  await pressLast('Add material')
  expect(world.sent).toEqual([['/products/atlas/sources', {
    server: 'http://127.0.0.1:5190', kind: 'transcript', title: 'Review', occurredOn: '2026-12-14', text: 'Zoë: żółw.',
  }]])
  expect(place()).toBe('/apps/zoom-backlog?product=atlas&tab=material')
  expect(button('Review')).toBeTruthy()
})

test('Groom opens the one chat of the product, with what a person would write and the link as a draft', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Groom')
  expect(chats.created).toEqual([{ slotKey: GROOMS, agent: 'zoom-backlog-groomer', title: 'Groom Atlas' }])
  expect(chats.opened).toEqual([{ slotKey: GROOMS, panelTab: 'about', message: `Groom Atlas\n\n${window.location.origin}/apps/zoom-backlog?product=atlas&${HERE}`, autoSend: false }])
})

test('a grooming chat that has finished leaves Groom to be pressed again', async () => {
  beginPage('/apps/zoom-backlog?product=atlas')
  chats.sessions = [{ key: GROOMS, running: false, waitingForInput: true, pendingApproval: null, needsFullChat: false }]
  await show()
  await press('Groom')
  expect(chats.opened[0].message).toContain('Groom Atlas')
})

test.each([
  ['running', { running: true, pendingApproval: null }, 'Grooming chat · running'],
  ['waiting for an approval', { running: true, pendingApproval: {} }, 'Grooming chat · waits for you'],
])('a grooming chat that is %s shows on the product, and opens as it is', async (_, session, label) => {
  beginPage('/apps/zoom-backlog?product=atlas')
  chats.sessions = [{ key: GROOMS, waitingForInput: false, needsFullChat: false, ...session }]
  await show()
  await press(label)
  expect(chats.opened).toEqual([{ slotKey: GROOMS, panelTab: 'about' }])
})

test('a server that stops is said once; what was read stays, and nothing that needs it can be pressed', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  world.now = { ...world.now, online: false, error: 'Nothing is running at http://127.0.0.1:5190.', stack: '/apps/stack' }
  await pass(4_000)
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(document.querySelector('[role=alert]')!.textContent).toContain('The backlog was last read at 2026-12-19T12:00:00Z')
  expect(button('Title of it-fast')).toBeTruthy()
  for (const label of ['Open the map', 'Add material', 'Groom']) expect(button(label).disabled, label).toBe(true)
  await press('Title of it-fast')
  for (const label of ['Open on the map', 'Ask the agent about it']) expect(button(label).disabled, label).toBe(true)
  await press('Close')
  await press('Open Stack')
  expect(place()).toBe('/apps/stack')
})

test('a failure is told in words, with the raw reason closed, and can be tried again, set right or handed to the agent', async () => {
  world.now = status({ online: false, error: 'Nothing is running at its address.', detail: '[WinError 10061] refused', read_at: null })
  await at('/apps/zoom-backlog')
  expect(text().replace(details(), '')).not.toContain('WinError')
  expect(document.querySelector('details')!.open).toBe(false)
  expect(details()).toBe('[WinError 10061] refused')
  await press('Ask the agent to fix it')
  expect(chats.handed).toEqual([`The Zoom Backlog server is not answering. Find out why, and help me get it running again.\n\n${window.location.origin}/apps/zoom-backlog?${HERE}`])
  await press('Settings')
  expect(place()).toBe('/apps/zoom-backlog?view=settings')
  expect(details()).toBe('[WinError 10061] refused')
  await goBack()
  world.now = status({ products: 2 })
  await press('Retry')
  expect(button('Atlas')).toBeTruthy()
})

test.each([
  ['', '/products', 'The products could not be read'],
  ['?view=items', '/items', 'The items could not be read'],
  ['?product=atlas', '/products/atlas', 'This product could not be read'],
  ['?product=atlas&source=src-1', '/products/atlas/sources/src-1', 'The text could not be read'],
])('a place whose read fails names what failed, to the person and to the agent: %s', async (address, path, title) => {
  const { answer } = server
  server.answer = async (method, asked, body) => {
    if (asked.endsWith(path)) throw Object.assign(new Error('500'), { status: 500, body: '{"error":"internal error"}' })
    return answer(method, asked, body)
  }
  await at(`/apps/zoom-backlog${address}`)
  expect(text()).toContain(title)
  expect(text().replace(details(), '')).not.toContain('internal error')
  await press('Ask the agent to fix it')
  expect(chats.handed[0]).toMatch(/could not be read in Zoom Backlog/)
  expect(plain(chats.handed[0]!.split(window.location.origin)[1])).toBe(`/apps/zoom-backlog${address}`)
  server.answer = answer
  await press('Retry')
  expect(text()).not.toContain(title)
})

test('a server that was never reached shows the reason and no empty list', async () => {
  world.now = status({ online: false, error: 'Nothing is running there.', read_at: null, version: '' })
  await at('/apps/zoom-backlog')
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(text()).not.toContain('No products yet')
  expect(button('Open Stack')).toBeFalsy()
})

test('the page follows a change made elsewhere without being asked', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  world.state = { ...atlas, items: [...atlas.items, item('it-new')] }
  world.now = { ...world.now, version: 'v2' }
  await pass(4_000)
  expect(button('Title of it-new')).toBeTruthy()
})

// ── Starting a product, and what stands there before ────────────────────────

test('an empty backlog begins with one button: the product is created in place and opens, ready for its first material', async () => {
  Object.assign(world, { empty: true, now: status({ products: 0 }) })
  await at('/apps/zoom-backlog')
  expect([...document.querySelectorAll('[data-testid=empty] button')].map((one) => one.textContent!.trim())).toEqual(['New product'])
  await press('New product')
  expect(button('Create product').disabled).toBe(true)
  await fill('Name', ' Żółw ')
  expect(dialog()).toContain('Say what it is for.')
  await fill('What it is for', 'Slow and sure.')
  await press('Create product')
  expect(world.sent).toEqual([['/products', { server: 'http://127.0.0.1:5190', name: 'Żółw', vision: 'Slow and sure.' }]])
  expect(place()).toBe('/apps/zoom-backlog?product=zolw')
  expect(dialog()).toBe(null)
  expect(text()).toContain('No material yet')
  expect(button('Groom')).toBeUndefined()
  await press('Add material')
  expect(dialog()).toContain('Add material')
})

test('a product that is refused says why, keeps what was typed, also through Back and another page, until it is discarded', async () => {
  await at('/apps/zoom-backlog?view=items')
  await press('Products')
  await press('New product')
  await fill('Name', 'Atlas')
  await fill('What it is for', 'Again.')
  const { answer } = server
  const gate = soon<void>()
  server.answer = async (method, path, body) => {
    if (method === 'post') await gate.promise
    return answer(method, path, body)
  }
  await press('Create product')
  expect([frozen('Name'), button('Discard').disabled]).toEqual([true, true])
  await goBack()
  await act(async () => gate.reject(Object.assign(new Error('409'), { status: 409, body: '{"error":"There is already a product called “Atlas”.","detail":null}' })))
  expect(place()).toBe('/apps/zoom-backlog?view=items')
  expect(text()).toContain('“Atlas” was not created There is already a product called “Atlas”. Your text is kept under New product.')
  await leave()
  await show()
  await press('New product')
  expect([field('Name').value, field('What it is for').value]).toEqual(['Atlas', 'Again.'])
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  await press('Discard')
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(0)
  await press('New product')
  expect([field('Name').value, button('Cancel') !== undefined]).toEqual(['', true])
})

test('a product that is created after the person went on leaves them where they are', async () => {
  await at('/apps/zoom-backlog')
  await press('Items')
  await press('New product')
  await fill('Name', 'Żółw')
  await fill('What it is for', 'Slow and sure.')
  const gate = holdPosts()
  await press('Create product')
  await goBack()
  await leave()
  await show()
  await act(async () => gate.resolve())
  expect(place()).toBe('/apps/zoom-backlog')
  expect(said.at(-1)).toBe('Created “Żółw”.')
})

test.each([
  ['', 'Zoom Backlog'],
  ['?product=atlas', 'Opening…'],
])('before the first answer the page has the shape of what comes, and nothing to press in vain: %s', async (address, words) => {
  const { answer } = server
  const gate = soon<void>()
  server.answer = async (method, path, body) => { await gate.promise; return answer(method, path, body) }
  await at(`/apps/zoom-backlog${address}`)
  expect(document.querySelector('[role=status]')?.getAttribute('aria-label')).toBe('Loading')
  expect(text()).toContain(words)
  expect(['New product', 'Add material', 'Groom'].filter((label) => button(label))).toEqual([])
  await act(async () => gate.resolve())
  expect(button('Add material')).toBeTruthy()
  expect(document.querySelector('[role=status]')).toBe(null)
})

/** What stands under the tabs while nothing is there yet. */
const waiting = () => [...document.querySelectorAll('[role=status]')].map((one) => one.innerHTML)

test.each(['', '?view=items', '?product=atlas', '?product=atlas&item=it-fast'])(
  'a reload shows the cards the dashboard draws while it loads the page, and the same until there is something to show: %s',
  async (address) => {
    expect(manifest.ui.loading).toEqual({ layout: 'cards' })
    const { answer } = server
    const soonest = { status: soon<void>(), rest: soon<void>() }
    server.answer = async (method, path, body) => { await (path.endsWith('/status') ? soonest.status : soonest.rest).promise; return answer(method, path, body) }
    await at(`/apps/zoom-backlog${address}`)
    const first = waiting()
    expect(first).toHaveLength(1)
    const bars = [...document.querySelectorAll('[role=status] .grid > div')].map((card) => [...card.children].map((bar) => bar.className))
    expect(bars).toEqual(Array(6).fill(['h-4 w-32', 'h-3 w-full', 'h-3 w-2/3', 'h-3 w-24'])) // as AppLoadingFallback draws them
    await act(async () => soonest.status.resolve())
    expect(waiting()).toEqual(first)
    expect(document.querySelector('[data-testid=rows]')).toBe(null)
    await act(async () => soonest.rest.resolve())
  },
)

test.each(['', '?product=atlas'])('on a phone the buttons come at the lower edge, so nothing above moves as they do: %s', async (address) => {
  beginPage(`/apps/zoom-backlog${address}`)
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  await show()
  expect([...document.querySelectorAll('header button')].map((one) => one.textContent).filter(Boolean)).toEqual([])
  const bar = document.querySelector('[role=toolbar][aria-label=Actions]') as Element
  expect(bar.textContent).toContain('Add material')
  expect(bar.nextElementSibling).toBe(null)
})

/** Lays the tabs out as a browser does: a letter is `letter` px wide, a picture 20, a tab's own edges 20, and what does not fit goes on the next line. */
function measured(letter: number) {
  const now = { room: 0, resized: () => {} }
  const wide = (one: Element) => [...one.children].filter((child) => child.localName === 'svg').length * 20 + one.textContent!.length * letter + 20
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => now.room)
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.parentElement?.localName !== 'nav') return 0
    let end = 0, line = 0
    for (const one of this.parentElement.children) {
      if (end && end + wide(one) > now.room) { end = 0; line += 1 }
      end += wide(one)
      if (one === this) break
    }
    return line * 33
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(seen: () => void) { now.resized = seen }
    observe() {}
    disconnect() {}
  })
  return now
}

test.each([
  // A font of 6 px a letter: in full the four views are 304 px, a product's three 252.
  ['', 'Zoom Backlog views', 6, [[1408, 'ProductsItemsMapSettings', 4], [304, 'ProductsItemsMapSettings', 4], [303, 'Products', 4], [288, 'Products', 4], [358, 'ProductsItemsMapSettings', 4]]],
  ['?product=atlas', 'Atlas views', 6, [[1408, 'BacklogMaterialChanges', 3], [252, 'BacklogMaterialChanges', 3], [251, 'BacklogMaterialChanges', 0], [288, 'BacklogMaterialChanges', 3]]],
  // A wider one: 352 and 296.
  ['', 'Zoom Backlog views', 8, [[328, 'Products', 4], [358, 'ProductsItemsMapSettings', 4]]],
  ['?product=atlas', 'Atlas views', 8, [[288, 'BacklogMaterialChanges', 0], [328, 'BacklogMaterialChanges', 3]]],
] as const)('the tabs of "%s" (%s) stand on one line in a font of %i px a letter: in full where they fit, else in short', async (address, label, letter, rooms) => {
  beginPage(`/apps/zoom-backlog${address}`)
  const now = measured(letter)
  now.room = rooms[0][0]
  await show()
  for (const [room, words, pictures] of rooms) {
    now.room = room
    await act(async () => now.resized())
    await act(async () => now.resized()) // the tabs changed, so they are measured anew
    const tabs = [...document.querySelectorAll<HTMLElement>(`[aria-label="${label}"] button`)]
    expect([room, tabs.map((one) => one.textContent).join(''), tabs.filter((one) => one.querySelector('svg')).length]).toEqual([room, words, pictures])
    expect(tabs.map((one) => one.offsetTop)).toEqual(tabs.map(() => 0))
    expect(tabs.every((one) => one.getAttribute('aria-label'))).toBe(true)
  }
})

test('the header of a product is one line high before and after it is read: what it is for, which may be long, stands under the tabs', async () => {
  const vision = 'Find any order in one search, whatever words the person remembers. '.repeat(4).trim()
  world.state = { ...atlas, product: { ...atlas.product, vision } }
  const { answer } = server
  const read = soon<void>()
  server.answer = async (method, path, body) => { if (path.includes('/products/')) await read.promise; return answer(method, path, body) }
  await at('/apps/zoom-backlog?product=atlas')
  const line = () => document.querySelector('header p')!.textContent
  expect(line()).toBe('\u00a0')
  await act(async () => read.resolve())
  expect(line()).toBe('1 open item')
  expect(text()).toContain(vision)
  expect(document.querySelector('header')!.textContent).not.toContain(vision)
})

// ── Undo of an undo ─────────────────────────────────────────────────────────

test('a change that was undone and redone holds again: it counts, and the button on the redo says Undo', async () => {
  const words = { op: 'item.update' as const, id: 'it-fast', before: { summary: 'a' }, after: { summary: 'b' } }
  world.state = {
    ...atlas,
    changes: [
      change(1, { ops: [words], reason: 'Clearer', undoneBy: 2 }),
      change(2, { ops: [words], runId: null, actor: 'user', reason: 'Undo of change 1: Clearer', undoes: 1, undoneBy: 3 }),
      change(3, { ops: [words], runId: null, actor: 'user', reason: 'Redo of change 1: Clearer', undoes: 2 }),
    ],
  }
  await at('/apps/zoom-backlog?product=atlas&tab=changes&pass=run-1')
  expect(document.querySelector('[aria-label="The linked grooming run"]')!.textContent).toContain('1 changed')
  expect(document.querySelector('[aria-label="The linked grooming run"]')!.textContent).not.toContain('Undone')
  expect([...document.querySelectorAll('button')].map((one) => one.getAttribute('aria-label')).filter((label) => /^(Un|Re)do: /.test(label ?? '')))
    .toEqual(['Undo: Redo of change 1: Clearer'])
})

// ── Adding material: the draft ──────────────────────────────────────────────

const frozen = (label: string) => field(label).matches(':disabled')
const soon = <T,>() => {
  let settle!: { resolve: (value: T) => void; reject: (reason: unknown) => void }
  const promise = new Promise<T>((resolve, reject) => { settle = { resolve, reject } })
  return { promise, ...settle }
}
/** Holds every write back until the test lets it go. */
const holdPosts = () => {
  const { answer } = server
  const gate = soon<void>()
  server.answer = async (method, path, body) => {
    if (method === 'post') await gate.promise
    return answer(method, path, body)
  }
  return gate
}
const down = Object.assign(new Error('502'), { status: 502, body: '{"code":"upstream_unreachable","error":"Nothing is running there.","detail":"[WinError 10061]"}' })

test('a draft survives Back and Forward, a closed dialog and another page of the dashboard, and goes when discarded', async () => {
  await at('/apps/zoom-backlog')
  await press('Atlas')
  await press('Add material')
  await fill('Text', 'Lost via Back')
  await fill('Title', 'Standup')
  await goBack()
  expect(dialog()).toBe(null)
  await goForward()
  await press('Add material')
  expect([field('Text').value, field('Title').value]).toEqual(['Lost via Back', 'Standup'])
  await press('Close')
  expect(said.at(-1)).toContain('is kept')
  await leave()
  await show()
  await press('Add material')
  expect(field('Text').value).toBe('Lost via Back')
  await press('Discard')
  await press('Add material')
  expect(field('Text').value).toBe('')
  expect(button('Cancel')).toBeTruthy()
})

test('every product has a draft of its own', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await fill('Text', 'For Atlas')
  await press('Close')
  await press('Back')
  await pass(100)
  await press('Payments')
  await press('Add material')
  expect(field('Text').value).toBe('')
})

test('while it is saved nothing can be changed, and when that fails the whole draft is back', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await fill('Text', 'Original text')
  await fill('Title', 'Review')
  const gate = holdPosts()
  await pressLast('Add material')
  for (const label of ['Text', 'Title', 'When it was', 'Choose a file']) expect(frozen(label), label).toBe(true)
  expect(last('Notes').matches(':disabled')).toBe(true)
  await act(async () => gate.reject(Object.assign(new Error('422'), { status: 422, body: '{"error":"too odd","detail":null}' })))
  expect(dialog()).toContain('too odd')
  expect([frozen('Text'), field('Text').value, field('Title').value]).toEqual([false, 'Original text', 'Review'])
})

test('a save that ends after the person went on leaves them where they are', async () => {
  await at('/apps/zoom-backlog')
  await press('Atlas')
  await press('Add material')
  await fill('Text', 'x')
  await fill('Title', 'Review')
  const gate = holdPosts()
  await pressLast('Add material')
  await goBack()
  await act(async () => gate.resolve())
  expect(place()).toBe('/apps/zoom-backlog')
  expect(said.at(-1)).toContain('Added “Review”')
})

test('a save that fails after the person went on is said on the page until it is tried again or thrown away', async () => {
  await at('/apps/zoom-backlog')
  await press('Atlas')
  await press('Add material')
  await fill('Text', 'x')
  await fill('Title', 'Review')
  const gate = holdPosts()
  await pressLast('Add material')
  await goBack()
  await act(async () => gate.reject(down))
  expect(text()).toContain('“Review” was not added')
  await press('Go there')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
  expect(text()).toContain('“Review” was not added')
  expect(button('Go there')).toBeUndefined()
  await press('Add material')
  expect([text().includes('“Review” was not added'), field('Text').value]).toEqual([false, 'x'])
  await press('Discard')
  expect(text()).not.toContain('was not added')
})

test.each([
  ['/apps/zoom-backlog', 'Ask the agent'],
  ['/apps/zoom-backlog?product=atlas', 'Groom'],
  ['/apps/zoom-backlog?product=atlas&item=it-fast', 'Ask the agent about it'],
])('a chat that does not open is said where it was asked for, until the next try: %s', async (address, label) => {
  await at(address)
  chats.refused = 'no room for another chat'
  await press(label)
  expect(text()).toContain('The chat did not open')
  expect(details()).toBe('no room for another chat')
  chats.refused = null
  await press('Retry')
  expect(text()).not.toContain('The chat did not open')
  expect(chats.opened).toHaveLength(1)
})

test('another file brings its own title and kind; what the person wrote stays', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await choose('alpha_plan.md', Promise.resolve('Alpha meeting'))
  expect(field('Title').value).toBe('alpha plan')
  await choose('beta.txt', Promise.resolve('Beta meeting'))
  expect(field('Title').value).toBe('beta')
  await fill('Title', 'My own')
  await choose('alpha_plan.md', Promise.resolve('Alpha meeting'))
  await pressLast('Add material')
  expect(world.sent[0][1]).toMatchObject({ kind: 'notes', title: 'My own', text: 'Alpha meeting' })
})

test('a refused file blocks the save until the person goes back to what was there', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await choose('alpha.md', Promise.resolve('Alpha meeting'))
  await choose('beta.txt', Promise.resolve('Beta meeting'))
  await choose('gamma.pdf', Promise.resolve('%PDF'))
  expect(dialog()).toContain('gamma.pdf is not a text file')
  expect(last('Add material').disabled).toBe(true)
  await press('Keep beta.txt')
  await pressLast('Add material')
  expect(world.sent[0][1]).toMatchObject({ kind: 'transcript', title: 'beta', text: 'Beta meeting' })
})

test('a slow read of an earlier file never overwrites a newer file, or newer typing', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  const slow = soon<string>()
  await choose('slow.txt', slow.promise)
  expect(last('Add material').disabled).toBe(true)
  expect(dialog()).toContain('Reading slow.txt')
  await choose('quick.txt', Promise.resolve('Quick'))
  await act(async () => slow.resolve('Slow'))
  expect([field('Text').value, field('Title').value]).toEqual(['Quick', 'quick'])
  const later = soon<string>()
  await choose('later.txt', later.promise)
  await fill('Text', 'Typed meanwhile')
  await act(async () => later.resolve('Later'))
  expect(field('Text').value).toBe('Typed meanwhile')
  const gone = soon<string>()
  await choose('gone.txt', gone.promise)
  await act(async () => gone.reject(new Error('NotFoundError')))
  expect(dialog()).toContain('gone.txt could not be read')
})

test('a text pasted over a file is no longer that file; a corrected one is', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await choose('beta.txt', Promise.resolve('Beta meetting on Monday'))
  await fill('Text', 'Beta meeting on Monday')
  expect(dialog()).toContain('From beta.txt')
  await fill('Text', 'Something else entirely, from another day')
  expect(dialog()).not.toContain('From beta.txt')
  expect(field('Title').value).toBe('')
})

const MIXED = 'WEBVTT launch notes\n\nSpeaker2\n00:00:01.000 --> 00:00:02.000\nI own it.'
const sentText = () => world.sent.map(([, body]) => (body as { text: string }).text)

test('of a transcript only the times go by themselves; what else would go is asked for, and named', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  for (const [choice, words] of [
    [null, 'Only the times and cue numbers go. Every other line is kept.'],
    ['Only what was said', 'Also without 2 lines that nobody says: “WEBVTT launch notes” and 1 more.'],
    ['Every line', 'Every line is kept, with the times.'],
  ]) {
    await press('Add material')
    await fill('Title', 'Launch')
    await fill('Text', MIXED)
    if (choice) await press(choice)
    expect(dialog()).toContain(words)
    await pressLast('Add material')
  }
  expect(sentText()).toEqual(['WEBVTT launch notes\nSpeaker2\nI own it.', 'I own it.', MIXED])
})

test('notes are never read as captions', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await fill('Title', 'Launch')
  await fill('Text', MIXED)
  await press('Notes')
  expect(dialog()).not.toContain('Without the times')
  await pressLast('Add material')
  expect(sentText()).toEqual([MIXED])
})

test('captions without a line to lose offer no more than the times', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await fill('Text', MIXED)
  await press('Only what was said')
  await fill('Text', MIXED.replace(' launch notes', '').replace('Speaker2\n', ''))
  expect(button('Only what was said')).toBeUndefined()
  expect(dialog()).toContain('Only the times and cue numbers go.')
})

// ── A draft, or an undo, belongs to one server ──────────────────────────────

const OTHER = 'http://192.0.2.7:5190'
/** The address is changed in another tab. */
const changeServer = async (url: string, product = 'atlas') => {
  world.now = { ...world.now, backlog_url: url, server_id: idOf(url), version: `of ${url}` }
  world.state = { ...world.state, server: url, server_id: idOf(url), product: { ...atlas.product, id: product } }
  await pass(4_000)
}

test.each(['?product=atlas', ''])('a draft begun on %s waits when the page follows another server, and goes there only when told to', async (from) => {
  await at(`/apps/zoom-backlog${from}`)
  await press('Add material')
  if (!from) await fill('Product', 'atlas')
  await fill('Text', 'For server A only')
  await fill('Title', 'A only')
  await changeServer(OTHER)
  expect(dialog()).toContain(`It is meant for http://127.0.0.1:5190. The page now follows ${OTHER}. Your text is kept`)
  expect([last('Add material').disabled, field('Text').value]).toEqual([true, 'For server A only'])
  await press('Close')
  await press('Add material')
  expect(last('Add material').disabled).toBe(true)
  await changeServer('http://127.0.0.1:5190')
  expect(last('Add material').disabled).toBe(false)
  await changeServer(OTHER)
  await press(`Use it for ${OTHER}`)
  if (!from) await fill('Product', 'atlas')
  await pressLast('Add material')
  expect(world.sent).toEqual([['/products/atlas/sources', expect.objectContaining({ server: OTHER, text: 'For server A only' })]])
})

test('a new product begun for one server is not created on another, unless the person says so', async () => {
  await at('/apps/zoom-backlog')
  await press('New product')
  await fill('Name', 'Draft for A')
  await fill('What it is for', 'Only for A.')
  await changeServer(OTHER)
  expect(dialog()).toContain(`It is meant for http://127.0.0.1:5190. The page now follows ${OTHER}. Your text is kept`)
  expect([button('Create product').disabled, field('Name').value]).toEqual([true, 'Draft for A'])
  // Typing on does not take it over, nor does closing the dialog.
  await fill('What it is for', 'Still only for A.')
  await press('Close')
  await press('New product')
  expect(button('Create product').disabled).toBe(true)
  await changeServer('http://127.0.0.1:5190')
  expect(button('Create product').disabled).toBe(false)
  await changeServer(OTHER)
  await press(`Use it for ${OTHER}`)
  await press('Create product')
  expect(world.sent).toEqual([['/products', { server: OTHER, name: 'Draft for A', vision: 'Still only for A.' }]])
})

test('a new product with nothing written, or nothing left of it, follows the page', async () => {
  await at('/apps/zoom-backlog')
  await press('New product')
  await fill('Name', 'x')
  await fill('Name', '')
  await changeServer(OTHER)
  expect(dialog()).not.toContain('another server')
  await fill('Name', 'B')
  await fill('What it is for', 'For B.')
  await press('Create product')
  expect(world.sent).toEqual([['/products', { server: OTHER, name: 'B', vision: 'For B.' }]])
})

test('a draft without a word in it follows the page', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await changeServer(OTHER)
  expect(dialog()).not.toContain('another server')
  await fill('Text', 'x')
  await fill('Title', 'B')
  await pressLast('Add material')
  expect(world.sent[0][1]).toMatchObject({ server: OTHER })
})

test('what another server answered before does not stand on the page of this one', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  expect(button('Title of it-fast')).toBeTruthy()
  world.now = { ...world.now, backlog_url: OTHER, server_id: idOf(OTHER), online: false, error: 'Nothing is running there.', version: '', read_at: null }
  await pass(4_000)
  expect(text()).toContain('Nothing is running there.')
  expect(button('Title of it-fast')).toBeUndefined()
})

test('an open dialog knows that the server is down, and forgets it when the server is back', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  await press('Add material')
  await fill('Text', 'x')
  await fill('Title', 'Review')
  const { answer } = server
  server.answer = async (method, path, body) => {
    if (method === 'post') throw down
    return answer(method, path, body)
  }
  await pressLast('Add material')
  expect(dialog()).toContain('Nothing is running there.')
  world.now = { ...world.now, online: false, error: 'Nothing is running there.' }
  await pass(4_000)
  expect(last('Add material').disabled).toBe(true)
  expect(dialog()).toContain('The Zoom Backlog server is not answering. Your text is kept.')
  server.answer = answer
  world.now = status({ products: 2 })
  await pass(4_000)
  expect(dialog()).not.toContain('Nothing is running there.')
  expect(last('Add material').disabled).toBe(false)
})

// ── Reads that fail ─────────────────────────────────────────────────────────

test('a read that fails keeps the old data, says that it is old, and is made again until it works', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  const { answer } = server
  server.answer = async (method, path, body) => {
    if (path.endsWith('/products/atlas')) throw new TypeError('Failed to fetch')
    return answer(method, path, body)
  }
  world.state = { ...atlas, items: [item('it-new')] }
  world.now = { ...world.now, version: 'v2' }
  await pass(4_000)
  expect(button('Title of it-fast')).toBeTruthy()
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(1)
  expect(text()).toContain('This is not up to date')
  server.answer = answer
  await pass(4_000)
  expect(button('Title of it-new')).toBeTruthy()
  expect(document.querySelectorAll('[role=alert]')).toHaveLength(0)
})

test('an answer that comes after a later one is not used', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  const { answer } = server
  const slow = soon<unknown>()
  server.answer = async (method, path, body) => (path.endsWith('/products/atlas') ? slow.promise : answer(method, path, body))
  world.now = { ...world.now, version: 'v2' }
  await pass(4_000)
  server.answer = answer
  world.state = { ...atlas, items: [item('it-new')] }
  world.now = { ...world.now, version: 'v3' }
  await pass(4_000)
  await act(async () => slow.resolve(atlas))
  expect(button('Title of it-new')).toBeTruthy()
  // Nor is it what stands there at first when the product is opened again.
  server.answer = async (method, path, body) => (path.endsWith('/products/atlas') ? new Promise(() => undefined) : answer(method, path, body))
  await press('Back')
  await press('Atlas')
  expect(button('Title of it-new')).toBeTruthy()
})

// ── Coming back, and the chats ──────────────────────────────────────────────

test('coming back from an item finds the row again, also far down behind Show more', async () => {
  world.state = { ...atlas, items: Array.from({ length: 250 }, (_, n) => item(`it-${n}`, { rank: n })) }
  await at('/apps/zoom-backlog?view=items')
  await press('Show 100 more')
  await press('Title of it-199, Atlas')
  await press('Close')
  await pass(100)
  expect(place()).toBe('/apps/zoom-backlog?view=items')
  expect(document.activeElement).toBe(button('Title of it-199, Atlas'))
})

test('items of the same id in two products are two rows, and two chats', async () => {
  const { answer } = server
  server.answer = async (method, path, body) => {
    const found = await answer(method, path, body)
    if (path.endsWith('/items')) return [...(found as object[]), { ...item('it-fast', { productId: 'pay', title: 'The other' }) }]
    if (path.endsWith('/products/pay')) return { ...(found as object), items: [item('it-fast', { productId: 'pay', title: 'The other' })] }
    return found
  }
  for (const [product, title] of [['atlas', 'Title of it-fast'], ['pay', 'The other']]) {
    await at(`/apps/zoom-backlog?view=items`)
    expect(button('The other, Payments')).toBeTruthy()
    endPage()
    await at(`/apps/zoom-backlog?product=${product}&item=it-fast`)
    await press('Ask the agent about it')
    expect(chats.created).toEqual([{ slotKey: slotOf(`item-${product}.it-fast`), agent: 'zoom-backlog-groomer', title }])
    if (product === 'atlas') endPage()
  }
})

test.each([
  ['the request as it was', 'Groom Atlas\n\nhttp://localhost/apps/zoom-backlog?product=atlas'],
  ['the person’s own text', 'Wait, not yet'],
  ['a text the dashboard recovered', { text: 'Groom Atlas', applied: ['a'] }],
])('a chat that holds %s, not sent, is opened as it is', async (_, draft) => {
  await at('/apps/zoom-backlog?product=atlas')
  localStorage.setItem('mc-chat-drafts', JSON.stringify({ [GROOMS]: draft }))
  await press('Groom')
  expect(chats.opened).toEqual([{ slotKey: GROOMS, panelTab: 'about' }])
})

test('a chat whose text was sent or deleted is given the request again', async () => {
  await at('/apps/zoom-backlog?product=atlas')
  localStorage.setItem('mc-chat-drafts', JSON.stringify({ [slotOf('groom-pay')]: 'x', [GROOMS]: ' ' }))
  await press('Groom')
  expect(chats.opened[0].message).toContain('Groom Atlas')
})

const THERE = { running: false, waitingForInput: true, pendingApproval: null, needsFullChat: false }
test.each([[false], [true]])('a chat that is there keeps the name the person gave it (list still loading: %s)', async (loading) => {
  await at('/apps/zoom-backlog?product=atlas')
  Object.assign(chats, { loading, sessions: [{ key: GROOMS, title: 'My launch followup', ...THERE }] })
  await press('Groom')
  expect(chats.sessions[0].title).toBe('My launch followup')
  expect(chats.opened[0].message).toContain('Groom Atlas')
})

test.each(['{', 'null', `{"${GROOMS}":{}}`, `{"${GROOMS}":7}`])('unsent texts stored as %s cannot be read: the chat opens, and nothing is added', async (stored) => {
  await at('/apps/zoom-backlog?product=atlas')
  localStorage.setItem('mc-chat-drafts', stored)
  await press('Groom')
  expect(chats.opened).toEqual([{ slotKey: GROOMS, panelTab: 'about' }])
})

test.each([
  ['?product=atlas&tab=changes', 'Groom', 'Groom Atlas', '?product=atlas'],
  ['', 'Ask the agent', 'Which products need grooming, and what is planned for this week?', ''],
  ['?product=atlas&item=it-fast', 'Ask the agent about it', 'Where does “Title of it-fast” in Atlas stand, and what holds it up?', '?product=atlas&item=it-fast'],
])('the request made on %s by “%s” is a sentence and one link, which says its server, and waits for the person to send it', async (from, label, words, link) => {
  await at(`/apps/zoom-backlog${from}`)
  await press(label)
  const [{ message, autoSend }] = chats.opened
  expect(message).toBe(`${words}\n\n${window.location.origin}/apps/zoom-backlog${link}${link ? '&' : '?'}${HERE}`)
  expect(autoSend).toBe(false)
})

// ── A link belongs to one server ────────────────────────────────────────────

test.each(['?product=atlas&tab=changes', '?product=atlas&item=it-fast', '?view=map&at=p%3Aatlas'])('a link of another server opens nothing of the same name here, and says what to do: %s', async (address) => {
  await at(`/apps/zoom-backlog${address}&server=${idOf(OTHER)}`)
  expect(text()).toContain('This link is of another Zoom Backlog server')
  expect(text()).toContain('This page follows http://127.0.0.1:5190 now.')
  expect(text()).not.toContain('Start typeahead.')
  expect([document.querySelector('iframe'), dialog(), button('Groom')]).toEqual([null, null, undefined])
  await press('All products')
  expect(place()).toBe('/apps/zoom-backlog')
  await press('Atlas')
  expect(place()).toBe('/apps/zoom-backlog?product=atlas')
})

test('a link opens when its server is followed again, and a page that names no thing goes with the server', async () => {
  await at(`/apps/zoom-backlog?product=atlas&server=${idOf(OTHER)}`)
  await changeServer(OTHER)
  expect(text()).toContain('Start typeahead.')
  expect(place(`server=${idOf(OTHER)}`)).toBe('/apps/zoom-backlog?product=atlas')
  endPage()
  await at(`/apps/zoom-backlog?view=items&q=a&server=${idOf('http://127.0.0.1:1')}`)
  expect(place(`server=${idOf(OTHER)}`)).toBe('/apps/zoom-backlog?view=items&q=a')
})

test('Groom on another server is another chat, with its own request; the draft for the first one stays as it is', async () => {
  for (const [from, label, about] of [['?product=atlas', 'Groom', 'groom-atlas'], ['?product=atlas&item=it-fast', 'Ask the agent about it', 'item-atlas.it-fast'], ['', 'Ask the agent', 'everything']]) {
    await at(`/apps/zoom-backlog${from}`)
    localStorage.setItem('mc-chat-drafts', JSON.stringify({ [GROOMS]: 'for A' }))
    await changeServer(OTHER)
    await press(label)
    const [{ slotKey, message }] = chats.opened
    expect(slotKey).toBe(slotOf(about, OTHER))
    expect(slotKey).not.toBe(slotOf(about))
    expect(message).toContain(`server=${idOf(OTHER)}`)
    expect(JSON.parse(localStorage.getItem('mc-chat-drafts')!)).toEqual({ [GROOMS]: 'for A' })
    if (from) endPage()
    if (from) begin()
  }
})

test('a product that is open goes with the page to the other server; what was open before is not opened there by Back', async () => {
  await at('/apps/zoom-backlog?product=pay')
  await press('Back')
  await press('Atlas')
  await press('Changes')
  await changeServer(OTHER)
  expect(place(`server=${idOf(OTHER)}`)).toBe('/apps/zoom-backlog?product=atlas&tab=changes')
  await press('Back')
  await pass(100)
  expect(text()).toContain('This link is of another Zoom Backlog server')
})

test('after a reload an item still returns to its row, far down, once the rows are there', async () => {
  world.state = { ...atlas, items: Array.from({ length: 250 }, (_, n) => item(`it-${n}`, { rank: n })) }
  await at('/apps/zoom-backlog?view=items')
  await press('Show 100 more')
  await press('Title of it-199, Atlas')
  await leave() // a reload: what the page held is gone, the browser's history is not
  const { answer } = server
  const gate = soon<void>()
  server.answer = async (method, path, body) => {
    if (path.endsWith('/items')) await gate.promise
    return answer(method, path, body)
  }
  await show()
  await press('Close')
  await pass(100)
  expect(button('Title of it-199, Atlas') ?? button('Title of it-fast, Atlas')).toBeUndefined()
  await act(async () => gate.resolve())
  await pass(100)
  expect(document.activeElement).toBe(button('Title of it-199, Atlas'))
})

test('rows that arrive late do not take the focus from what the person does meanwhile', async () => {
  await at('/apps/zoom-backlog?view=items')
  await press('Title of it-fast, Atlas')
  await leave()
  const { answer } = server
  const gate = soon<void>()
  server.answer = async (method, path, body) => {
    if (path.endsWith('/items')) await gate.promise
    return answer(method, path, body)
  }
  await show()
  await press('Close')
  await pass(100)
  window.dispatchEvent(new Event('pointerdown'))
  expect(button('Title of it-199, Atlas') ?? button('Title of it-fast, Atlas')).toBeUndefined()
  await act(async () => gate.resolve())
  await pass(100)
  expect(button('Title of it-fast, Atlas')).toBeTruthy()
  expect(document.activeElement).toBe(document.body)
})

test('a late answer about the server does not overrule a later one', async () => {
  await at('/apps/zoom-backlog')
  const { answer } = server
  const slow = soon<unknown>()
  server.answer = async (method, path, body) => (path.endsWith('/status') ? slow.promise : answer(method, path, body))
  await pass(4_000)
  server.answer = answer
  await pass(4_000)
  await act(async () => slow.reject(new TypeError('Failed to fetch')))
  expect(text()).not.toContain('The dashboard is not answering')
})

// ── What a request for the agent names ──────────────────────────────────────

const broken = (path: string) => {
  const { answer } = server
  server.answer = async (method, asked, body) => {
    if (asked.endsWith(path)) throw Object.assign(new Error('502'), { status: 502, body: '{"code":"upstream_error","error":"It answers with an error.","detail":"password=DEMO_3"}' })
    return answer(method, asked, body)
  }
}
const SECRET = 'q=token%3DDEMO_1&api_key=DEMO_2'
test.each([
  [`?view=items&${SECRET}&horizon=week`, '/items', '?view=items'],
  [`?product=atlas&${SECRET}&tab=changes`, '/products/atlas', '?product=atlas'],
  [`?product=atlas&source=src-1&line=2-2&${SECRET}`, '/products/atlas/sources/src-1', '?product=atlas&source=src-1'],
  ['?view=DEMO_1&item=token%3DDEMO_2', '/products', ''],
])('a request about a failure names the view and the thing, and nothing else of the address: %s', async (address, path, named) => {
  broken(path)
  await at(`/apps/zoom-backlog${address}`)
  await press('Ask the agent to fix it')
  expect(chats.handed).toHaveLength(1)
  expect(chats.handed[0]!.split('\n').at(-1)).toBe(`${window.location.origin}/apps/zoom-backlog${named}${named ? '&' : '?'}${HERE}`)
  expect(chats.handed[0]).not.toMatch(/DEMO/)
})

test('a chat opened from an address full of other things gets only the thing', async () => {
  await at(`/apps/zoom-backlog?product=atlas&item=it-fast&${SECRET}`)
  await press('Ask the agent about it')
  expect(JSON.stringify(chats.opened)).not.toMatch(/DEMO/)
})

// ── A list without a part ───────────────────────────────────────────────────

test.each([
  ['?product=atlas', '/items', 'What waits for what could not be read', 'Title of it-fast'],
  ['?product=atlas&item=it-fast', '/items', 'What waits for what could not be read', 'Summary of it-fast.'],
  ['?view=items', '/products', 'The names of the products could not be read', 'Title of it-fast'],
])('what came is shown, and the part that did not is named: %s', async (address, path, missing, shown) => {
  const { answer } = server
  broken(path)
  await at(`/apps/zoom-backlog${address}`)
  expect(text()).toContain(missing)
  expect(text()).toContain(shown)
  expect([...document.querySelectorAll('details')].every((one) => !one.open && one.textContent!.includes('password=•••'))).toBe(true)
  server.answer = answer
  await press('Retry')
  expect(text()).not.toContain(missing)
})

test('a dialog that cannot list the products says so', async () => {
  await at('/apps/zoom-backlog?view=items')
  endPage()
  broken('/products')
  await at('/apps/zoom-backlog?view=items')
  await press('Add material')
  expect(text()).toContain('The products could not be read')
})

// ── What leaves the app, masked ─────────────────────────────────────────────

const CASES = Object.entries(masked)
test('a chat and its request have the names of things masked by the list every app shares', () => {
  for (const [name, clean] of CASES) {
    const product = { id: 'p', name }
    expect(groomChat('s', product)).toMatchObject({ title: `Groom ${clean}`, request: `Groom ${clean}` })
    expect(itemChat('s', product, { id: 'i', title: name })).toMatchObject({ title: clean, request: `Where does “${clean}” in ${clean} stand, and what holds it up?` })
  }
})

test('a failure is masked where it is shown and in what the agent is asked; the page’s own names are not', async () => {
  const [name, clean] = ['API_TOKEN=DUMMY make, then go', 'API_TOKEN=••• make, then go']
  world.state = { ...atlas, product: { ...atlas.product, name }, changes: [change(1, { reason: name })] }
  await at('/apps/zoom-backlog?product=atlas&tab=changes')
  const { answer } = server
  server.answer = async (method, path, body) => {
    if (method === 'post') throw Object.assign(new Error('502'), { status: 502, body: JSON.stringify({ code: 'x', error: `It said ${name}`, detail: name }) })
    return answer(method, path, body)
  }
  await press(`Undo: ${name}`)
  const notice = document.querySelector('[role=alert]')!.textContent
  expect(notice).toContain(`It said ${clean}`)
  expect(details()).toBe(clean)
  expect(notice).not.toContain('DUMMY')
  await press('Ask the agent to fix it')
  expect(chats.handed[0]).toContain(`“${clean}” in ${clean} could not be undone.`)
  expect(document.querySelector('header')!.textContent).toContain(name)
  expect(document.title).toContain(name)
})
