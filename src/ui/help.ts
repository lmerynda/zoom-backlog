// Help: the "?" button and the ? key open the Help dialog with the keys and the colour key (index.html). The first-visit
// line and the lessons after it are src/ui/teach.ts.

const help = document.getElementById('dlg-help') as HTMLDialogElement
const open = () => { if (!help.open) help.showModal() }
document.getElementById('btn-help')!.addEventListener('click', open)
help.querySelector('[data-act="close-help"]')!.addEventListener('click', () => help.close())
// A click on the backdrop (outside the dialog's box) closes it too.
help.addEventListener('click', e => {
  const r = help.getBoundingClientRect()
  if (e.target === help && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) help.close()
})

addEventListener('keydown', e => {
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return
  const t = e.target as HTMLElement | null
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
  if (document.querySelector('dialog[open]') || !document.getElementById('reader')!.hidden) return
  e.preventDefault()
  open()
})
