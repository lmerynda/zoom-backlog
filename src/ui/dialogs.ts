// Add material and New product: two small dialogs.
import type { Product, ProductId, SourceKind } from '../core/types.ts'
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

export function addMaterialDialog(product: Product, done: () => void, notice: (t: string) => void) {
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
    h('p', { class: 'muted' }, `For ${product.name}. The groomer reads it on its next pass.`),
    h('label', null, 'Kind', kind), h('label', null, 'Title', title), h('label', null, 'Date of the meeting or document', date),
    h('label', null, 'Text', text), h('label', null, 'Or a file (.txt, .md, .vtt, .srt)', file), err,
    h('div', { class: 'actions' }, submit, h('button', { type: 'button', class: 'quiet', onclick: () => dlg.close() }, 'Cancel')))
  const dlg = dialog('dlg-material', 'Add material', form)
  const missing = { title: () => !title.value.trim(), occurredOn: () => !date.value, text: () => !file.files?.length && !text.value.trim() }
  answered(form, err, missing)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    say(err, null)
    const meta = { kind: kind.value as SourceKind, title: title.value.trim(), occurredOn: date.value }
    const f = file.files?.[0]
    if (missing.title()) { say(err, 'Give the material a title.', 'title'); title.focus(); return }
    if (missing.occurredOn()) { say(err, 'Give the date of the meeting or document.', 'occurredOn'); date.focus(); return }
    if (missing.text()) { say(err, 'Paste some text or choose a file.', 'text'); text.focus(); return }
    submit.disabled = true
    try {
      if (f) await api.uploadSource(product.id, f, meta)
      else await api.addSource(product.id, { ...meta, text: text.value })
      dlg.close()
      notice(`Added "${meta.title}" to ${product.name}.`)
      done()
    } catch (x) {
      say(err, x instanceof ApiError ? x.message : 'Could not reach the server.')
      submit.disabled = false
    }
  })
  title.focus()
}

export function newProductDialog(done: (id: ProductId) => void) {
  const name = h('input', { name: 'name', type: 'text', required: true, placeholder: 'e.g. Harbor Notes' })
  const vision = h('textarea', { name: 'vision', rows: 3, placeholder: 'One or two sentences on what this product is for.' })
  const err = h('p', { class: 'form-error', role: 'alert' })
  const submit = h('button', { type: 'submit', 'data-act': 'save-product' }, 'Create product')
  const form = h('form', { method: 'dialog', class: 'form', novalidate: true },
    h('label', null, 'Name', name), h('label', null, 'Vision', vision), err,
    h('div', { class: 'actions' }, submit, h('button', { type: 'button', class: 'quiet', onclick: () => dlg.close() }, 'Cancel')))
  const dlg = dialog('dlg-product', 'New product', form)
  const missing = { name: () => !name.value.trim() }
  answered(form, err, missing)
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (missing.name()) { say(err, 'Give the product a name.', 'name'); name.focus(); return }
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
