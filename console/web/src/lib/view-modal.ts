import type { HostMessage } from '@dfs/contracts'
import { MODAL_DISMISS, type ModalDismissReason, parseViewNotification, VIEW_MODAL_CHANGED } from '@dfs/contracts'

export interface HoleRect {
  left: number
  top: number
  width: number
  height: number
}

export function viewModalChange(data: unknown): boolean | null {
  const notification = parseViewNotification(data)
  return notification?.method === VIEW_MODAL_CHANGED ? notification.params.open : null
}

export function modalDismissMessage(reason: ModalDismissReason): HostMessage {
  return { method: MODAL_DISMISS, params: { reason } }
}

export interface ShadeRect {
  side: 'left' | 'right' | 'top' | 'bottom'
  left?: number
  right?: number
  top?: number
  bottom?: number
  width?: number
  height?: number
}

export function shadeRects(hole: HoleRect | null): ShadeRect[] {
  if (!hole || hole.width <= 0 || hole.height <= 0) return []
  const left = Math.max(0, Math.round(hole.left))
  const top = Math.max(0, Math.round(hole.top))
  const right = Math.round(hole.left + hole.width)
  const bottom = Math.round(hole.top + hole.height)
  const rects: ShadeRect[] = [
    { side: 'left', left: 0, top: 0, bottom: 0, width: left },
    { side: 'right', left: right, top: 0, right: 0, bottom: 0 },
    { side: 'top', left, top: 0, width: right - left, height: top },
    { side: 'bottom', left, top: bottom, bottom: 0, width: right - left },
  ]
  return rects.filter((rect) => rect.width !== 0 && rect.height !== 0)
}

export function sameHole(a: HoleRect | null, b: HoleRect | null) {
  if (a === b) return true
  if (!a || !b) return false
  return (
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height)
  )
}
