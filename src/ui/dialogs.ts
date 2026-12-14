// Add material, New product and Move product: three small dialogs.
import type { Product, ProductId, SourceKind } from '../core/types.ts'
import { bySlot, nextSlot } from '../core/portfolio.ts'
import { api, ApiError } from '../api.ts'
import { h } from './dom.ts'

const today = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }

function dialog(id: string, title: string, form: HTMLFormElement) {
  const opener = document.activeElement as HTMLElement | null
  const dlg = h('dialog', { id, 'aria-label': title }, h('h2', { class: 'title' }, title), form)
  dlg.addEventListener('close', () => {
    dlg.remove()
    // Focus goes back to the button that opened the dialog; on a phone that button is in the More menu, closed by
    // now, so focus goes to More.
    const back = [opener, document.getElementById('btn-more')].find(e => e?.isConnected && e.checkVisibility())
    back?.focus()
  })
  document.body.append(dlg)
  dlg.showModal()
  return dlg
}

/** Puts a form's error in its line, naming the field it is about (`for`), or clears it (null). */
function say(err: HTMLElement, text: string | null, field?: string) {
  err.textContent = text ?? ''
  if (field) err.dataset.for = field
  else delete err.dataset.for
}

/**
 * A field's error goes as soon as the user answers it: the first character that is not a space, or a chosen file
 * ("Paste some text or choose a file" stayed under a filled box). `missing` says, per field, whether it is still empty.
 */
function answered(form: HTMLFormElement, err: HTMLElement, missing: Record<string, () => boolean>) {
  const check = () => { const f = err.dataset.for; if (f && missing[f] && !missing[f]()) say(err, null) }
  form.addEventListener('input', check)
  form.addEventListener('change', check)
}

/**
 * Add material for `chosen`, or, with none (the portfolio, nothing selected), for the product picked in its first field:
 * the header's main action wherever the view is, never a refusal to zoom in first.
 */
export function addMaterialDialog(products: readonly Product[], chosen: ProductId | null, done: (id: ProductId) => void, notice: (t: string) => void) {
  const fixed = products.find(p => p.id === chosen) ?? (products.length === 1 ? products[0] : null)
  const pick = h('select', { name: 'product', required: true },
    h('option', { value: '' }, 'Choose a product'), ...bySlot(products).map(p => h('option', { value: p.id }, p.name)))
  const kind = h('select', { name: 'kind' },
    h('option', { value: 'transcript' }, 'Meeting transcript'), h('option', { value: 'notes' }, 'Notes'), h('option', { value: 'document' }, 'Document'))
  const title = h('input', { name: 'title', type: 'text', required: true, placeholder: 'e.g. Planning call' })
  const date = h('input', { name: 'occurredOn', type: 'date', required: true, value: today() })
  const PASTE = 'Paste the text here, or choose a file below.'
  const text = h('textarea', { name: 'text', rows: 9, placeholder: PASTE })
  const file = h('input', { name: 'file', type: 'file', accept: '.txt,.md,.vtt,.srt' })
  const err = h('p', { class: 'form-error', role: 'alert' })
  // A chosen file stands in for the pasted text; clearing the choice gives the paste box back.
  file.addEventListener('change', () => {
    const f = file.files?.[0]
    if (f && !title.value) title.value = f.name.replace(/\.[^.]+$/, '')
    text.disabled = !!f
    text.placeholder = f ? `${f.name} will be uploaded.` : PASTE
  })
  const submit = h('button', { type: 'submit', 'data-act': 'save-material' }, 'Add material')
  const form = h('form', { method: 'dialog', class: 'form', novalidate: true },
    fixed ? h('p', { class: 'muted' }, `For ${fixed.name}. The groomer reads it on its next pass.`) : h('label', null, 'Product', pick),
    h('label', null, 'Kind', kind), h('label', null, 'Title', title), h('label', null, 'Date of the meeting or document', date),
    h('label', null, 'Text', text), h('label', null, 'Or a file (.txt, .md, .vtt, .srt)', file), err,
    h('div', { class: 'actions' }, submit, h('button', { type: 'button', class: 'quiet', onclick: () => dlg.close() }, 'Cancel')))
  const dlg = dialog('dlg-material', 'Add material', form)
  const missing = { product: () => !fixed && !pick.value, title: () => !title.value.trim(), occurredOn: () => !date.value, text: () => !file.files?.length && !text.value.trim() }
  answered(form, err, missing)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    say(err, null)
    const meta = { kind: kind.value as SourceKind, title: title.value.trim(), occurredOn: date.value }
    const f = file.files?.[0]
    const product = fixed ?? products.find(p => p.id === pick.value)
    if (missing.product() || !product) { say(err, 'Choose the product it is for.', 'product'); pick.focus(); return }
    if (missing.title()) { say(err, 'Give the material a title.', 'title'); title.focus(); return }
    if (missing.occurredOn()) { say(err, 'Give the date of the meeting or document.', 'occurredOn'); date.focus(); return }
    if (missing.text()) { say(err, 'Paste some text or choose a file.', 'text'); text.focus(); return }
    submit.disabled = true
    try {
      if (f) await api.uploadSource(product.id, f, meta)
      else await api.addSource(product.id, { ...meta, text: text.value })
      dlg.close()
      notice(`Added "${meta.title}" to ${product.name}.`)
      done(product.id)
    } catch (x) {
      say(err, x instanceof ApiError ? x.message : 'Could not reach the server.')
      submit.disabled = false
    }
  })
  if (fixed) title.focus()
  else pick.focus()
}

/**
 * Move product: the portfolio's places in reading order, each named by the product in it (or "Free"), one free place
 * after the last. Choosing a taken place swaps the two products; a free one moves it there. `done` gets the place it
 * left and the one it took, for the notice's Undo.
 */
export function moveProductDialog(product: Product, products: readonly Product[], done: (from: number, to: number) => void) {
  const at = new Map(products.map(p => [p.slot, p]))
  const place = h('select', { name: 'slot' }, ...Array.from({ length: nextSlot(products) + 1 }, (_, s) => {
    const there = at.get(s)
    return h('option', { value: String(s), selected: s === product.slot }, `${s + 1}: ${there ? (there.id === product.id ? `${there.name} (here now)` : `${there.name} (swap)`) : 'Free'}`)
  }))
  const err = h('p', { class: 'form-error', role: 'alert' })
  const submit = h('button', { type: 'submit', 'data-act': 'save-move' }, 'Move')
  const form = h('form', { method: 'dialog', class: 'form', novalidate: true },
    h('p', { class: 'muted' }, `Where ${product.name} sits on the portfolio, counted in reading order. Every other product keeps its place.`),
    h('label', null, 'Place', place), err,
    h('div', { class: 'actions' }, submit, h('button', { type: 'button', class: 'quiet', onclick: () => dlg.close() }, 'Cancel')))
  const dlg = dialog('dlg-move', `Move ${product.name}`, form)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    const to = Number(place.value)
    if (to === product.slot) { dlg.close(); return }
    submit.disabled = true
    try {
      await api.moveProduct(product.id, to)
      dlg.close()
      done(product.slot, to)
    } catch (x) {
      say(err, x instanceof ApiError ? x.message : 'Could not reach the server.')
      submit.disabled = false
    }
  })
  place.focus()
}

export function newProductDialog(done: (id: ProductId) => void) {
  const name = h('input', { name: 'name', type: 'text', required: true, placeholder: 'e.g. Harbor Notes' })
  const vision = h('textarea', { name: 'vision', rows: 3, required: true, placeholder: 'One or two sentences on what this product is for.' })
  const err = h('p', { class: 'form-error', role: 'alert' })
  const submit = h('button', { type: 'submit', 'data-act': 'save-product' }, 'Create product')
  const form = h('form', { method: 'dialog', class: 'form', novalidate: true },
    // Both are required, and say so before Create: the vision is what the product's face shows until it has a plan for the
    // week, and what a groom pass weighs new material against (Astra 6.3 review 2, rank 18).
    h('p', { class: 'muted form-note' }, 'Both are needed. The vision shows on the product until it has a plan for the week.'),
    h('label', null, h('span', null, 'Name ', h('span', { class: 'req' }, 'required')), name),
    h('label', null, h('span', null, 'Vision ', h('span', { class: 'req' }, 'required')), vision), err,
    h('div', { class: 'actions' }, submit, h('button', { type: 'button', class: 'quiet', onclick: () => dlg.close() }, 'Cancel')))
  const dlg = dialog('dlg-product', 'New product', form)
  const missing = { name: () => !name.value.trim(), vision: () => !vision.value.trim() }
  answered(form, err, missing)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (missing.name()) { say(err, 'Give the product a name.', 'name'); name.focus(); return }
    if (missing.vision()) { say(err, 'Say in a sentence what the product is for.', 'vision'); vision.focus(); return }
    submit.disabled = true
    try {
      const p = await api.createProduct(name.value.trim(), vision.value.trim())
      dlg.close()
      done(p.id)
    } catch (x) {
      say(err, x instanceof ApiError ? x.message : 'Could not reach the server.')
      submit.disabled = false
    }
  })
  name.focus()
}
