export type MenuOpenedBy = 'mouse' | 'touch' | 'keyboard'

export const MENU_EDGE = 8
export const LONG_PRESS_MS = 500
export const LONG_PRESS_SLOP = 10

export interface Point {
  x: number
  y: number
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

interface FieldLike {
  tagName: string
  isContentEditable?: boolean
  getAttribute: (name: string) => string | null
}

export interface ElementLike {
  closest: (selector: string) => FieldLike | null
}

interface RangeLike {
  getClientRects: () => ArrayLike<Box>
}

export interface SelectionLike {
  isCollapsed: boolean
  rangeCount: number
  getRangeAt: (index: number) => RangeLike
  containsNode: (node: never, partly: boolean) => boolean
}

const NOT_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

export function isMenuKey(event: { key: string; shiftKey: boolean }) {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
}

export function movedBeyond(start: Point, point: Point, slop: number) {
  return Math.abs(point.x - start.x) > slop || Math.abs(point.y - start.y) > slop
}

export function isEditableField(element: ElementLike | null) {
  const field = element?.closest('input, textarea, [contenteditable]') ?? null
  if (!field) return false
  const tag = field.tagName.toLowerCase()
  if (tag === 'textarea') return true
  if (tag === 'input') return !NOT_TEXT_INPUTS.has((field.getAttribute('type') ?? 'text').toLowerCase())
  return field.isContentEditable === true
}

export function insideBoxes(boxes: ArrayLike<Box>, point: Point) {
  for (let index = 0; index < boxes.length; index++) {
    const box = boxes[index]
    if (point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom) return true
  }
  return false
}

export function onSelectedText(selection: SelectionLike | null, point: Point | null, target: unknown) {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false
  if (!point) return target ? selection.containsNode(target as never, true) : false
  for (let index = 0; index < selection.rangeCount; index++) {
    if (insideBoxes(selection.getRangeAt(index).getClientRects(), point)) return true
  }
  return false
}

export function fromKeyboard(event: { clientX: number; clientY: number }) {
  return event.clientX === 0 && event.clientY === 0
}

export function wantsNativeMenu(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null
  if (isEditableField(target)) return true
  const point = fromKeyboard(event) ? null : { x: event.clientX, y: event.clientY }
  return onSelectedText(document.getSelection(), point, target)
}
