import { isTextInputType, pointInBoxes } from './context-menu'

function editable(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  const field = target.closest('input, textarea, [contenteditable]')
  if (field instanceof HTMLTextAreaElement) return !field.disabled
  if (field instanceof HTMLInputElement) return !field.disabled && isTextInputType(field.type)
  return field instanceof HTMLElement && field.isContentEditable
}

export function fromKeyboard(event: MouseEvent) {
  return event.clientX === 0 && event.clientY === 0
}

function onSelection(event: MouseEvent) {
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false
  if (fromKeyboard(event)) return event.target instanceof Node && selection.containsNode(event.target, true)
  const point = { x: event.clientX, y: event.clientY }
  for (let index = 0; index < selection.rangeCount; index++)
    if (pointInBoxes(point, selection.getRangeAt(index).getClientRects())) return true
  return false
}

export function keepsBrowserMenu(event: MouseEvent) {
  return editable(event.target) || onSelection(event)
}

export function installBrowserMenuGuard(root: Document = document) {
  const onContextMenu = (event: MouseEvent) => {
    if (!event.defaultPrevented && !keepsBrowserMenu(event)) event.preventDefault()
  }
  root.addEventListener('contextmenu', onContextMenu)
  return () => root.removeEventListener('contextmenu', onContextMenu)
}
