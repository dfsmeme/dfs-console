export const LONG_PRESS_MS = 500
export const LONG_PRESS_SLOP = 10
export const MENU_EDGE = 8
export const MENU_TARGET = 'data-page-menu'
export const MENU_KEY = 'data-page-menu-key'

export type MenuOpenedBy = 'mouse' | 'touch' | 'keyboard'

export interface Point {
  x: number
  y: number
}

export type HintSide = 'left' | 'right' | 'top' | 'bottom'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface HintPlace {
  side: HintSide
  anchor: Box
  maxWidth: number
}

export const HINT_MIN_ROOM = 160
const HINT_MAX_WIDTH = 288
const HINT_GAP = 8

export function hintPlacement(row: Box, menus: Box, view: { width: number; height: number }): HintPlace {
  const room = { left: menus.left - HINT_GAP, right: view.width - menus.right - HINT_GAP }
  const beside = { left: menus.left, right: menus.right, top: row.top, bottom: row.bottom }
  for (const side of ['right', 'left'] as const) {
    if (room[side] >= HINT_MIN_ROOM)
      return { side, anchor: beside, maxWidth: Math.floor(Math.min(HINT_MAX_WIDTH, room[side] - HINT_GAP)) }
  }
  return {
    side: view.height - menus.bottom >= menus.top ? 'bottom' : 'top',
    anchor: menus,
    maxWidth: Math.floor(Math.min(HINT_MAX_WIDTH, menus.right - menus.left)),
  }
}

export function boxAround(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    top: Math.min(...boxes.map((box) => box.top)),
    right: Math.max(...boxes.map((box) => box.right)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
  }
}

export function isMenuKey(event: { key: string; shiftKey: boolean }) {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
}

export function movedBeyond(start: Point, point: Point, slop: number) {
  return Math.abs(point.x - start.x) > slop || Math.abs(point.y - start.y) > slop
}

const NOT_TYPED = new Set([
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

export function isEditable(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  const field = target.closest('input, textarea, [contenteditable]')
  if (!field) return false
  if (field instanceof HTMLInputElement) return !NOT_TYPED.has(field.type)
  if (field instanceof HTMLTextAreaElement) return true
  return field instanceof HTMLElement && field.isContentEditable
}

export function focusTaken(active: Element | null) {
  return isEditable(active) && !active?.closest('[role="menu"]')
}

export function pointInRects(point: Point, rects: Iterable<Box>) {
  for (const rect of rects)
    if (point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom) return true
  return false
}

function onSelectedText(target: EventTarget | null, point: Point | null) {
  if (!(target instanceof Node)) return false
  const selection = target.ownerDocument?.getSelection() ?? null
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false
  for (let index = 0; index < selection.rangeCount; index += 1) {
    const range = selection.getRangeAt(index)
    if (point ? pointInRects(point, range.getClientRects()) : range.intersectsNode(target)) return true
  }
  return false
}

export function keepsBrowserMenu(target: EventTarget | null, point: Point | null) {
  return isEditable(target) || onSelectedText(target, point)
}

export function pointOf(event: { clientX: number; clientY: number }): Point | null {
  return event.clientX === 0 && event.clientY === 0 ? null : { x: event.clientX, y: event.clientY }
}

export function blockBrowserMenus(view: Pick<Document, 'addEventListener' | 'removeEventListener'>) {
  const onContextMenu = (event: MouseEvent) => {
    if (event.defaultPrevented || keepsBrowserMenu(event.target, pointOf(event))) return
    event.preventDefault()
  }
  view.addEventListener('contextmenu', onContextMenu)
  return () => view.removeEventListener('contextmenu', onContextMenu)
}
