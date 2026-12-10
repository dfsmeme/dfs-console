import { copyOf } from '@dfs/contracts'
import { contextMenuCopy } from '../copy/lib/context-menu'
export type MenuOpenedBy = 'mouse' | 'touch' | 'keyboard'

export interface MenuEntry<A extends string> {
  action: A
  label: string
  disabled: string | null
}

export type MenuGroups<A extends string> = MenuEntry<A>[][]

export const MENU_EDGE = 8
export const LONG_PRESS_MS = 500
export const LONG_PRESS_SLOP = 10

export function menuEntry<A extends string>(action: A, label: string, disabled: string | null = null): MenuEntry<A> {
  return { action, label, disabled }
}

export function isMenuKey(event: { key: string; shiftKey: boolean }) {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
}

export function movedBeyond(start: { x: number; y: number }, point: { x: number; y: number }, slop: number) {
  return Math.abs(point.x - start.x) > slop || Math.abs(point.y - start.y) > slop
}

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password', 'number'])

export function isTextInputType(type: string) {
  return TEXT_INPUT_TYPES.has(type.toLowerCase())
}

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

export function pointInBoxes(point: { x: number; y: number }, boxes: Iterable<Box>) {
  for (const box of boxes)
    if (point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom) return true
  return false
}

export const COPIED_PREVIEW = 120

function preview(text: string) {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > COPIED_PREVIEW ? `${flat.slice(0, COPIED_PREVIEW)}…` : flat
}

export function copiedToast(copied: boolean, what: string, text: string) {
  return copied
    ? { title: copyOf(contextMenuCopy).copied(what), description: preview(text), type: 'success' as const }
    : { title: copyOf(contextMenuCopy).copyFailed, description: text, type: 'error' as const }
}
