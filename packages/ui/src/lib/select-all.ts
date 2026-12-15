import { useEffect, useRef } from 'react'
import { type ElementLike, isEditableField } from './context-menu'

export type PickAll = 'none' | 'some' | 'all'

export function pickAllOf(total: number, panels: number, shots: number): PickAll {
  if (panels + shots === 0) return 'none'
  return total > 0 && panels === total ? 'all' : 'some'
}

export function afterPickAll(state: PickAll, panelIds: readonly string[]): ReadonlySet<string> {
  return new Set(state === 'none' ? panelIds : [])
}

const OPEN_OVERLAY = [
  '[role=dialog][data-open]',
  '[role=alertdialog][data-open]',
  '[role=menu][data-open]',
  '[role=listbox][data-open]',
].join(',')

export interface EscapeKey {
  key: string
  isComposing: boolean
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  target: ElementLike | null
}

export function clearsOnEscape(event: EscapeKey, overlayOpen: boolean) {
  if (event.key !== 'Escape' || event.isComposing || overlayOpen) return false
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
  return !isEditableField(event.target)
}

export function overlayOpen() {
  return document.fullscreenElement != null || document.querySelector(OPEN_OVERLAY) !== null
}

export function useEscapeClear(active: boolean, onClear: () => void) {
  const latest = useRef(onClear)
  latest.current = onClear
  useEffect(() => {
    if (!active) return
    let clears = false
    const look = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      clears = clearsOnEscape({ ...pickKeys(event), target }, overlayOpen())
    }
    const act = (event: KeyboardEvent) => {
      if (!clears || event.defaultPrevented) return
      clears = false
      latest.current()
    }
    window.addEventListener('keydown', look, true)
    window.addEventListener('keydown', act)
    return () => {
      window.removeEventListener('keydown', look, true)
      window.removeEventListener('keydown', act)
    }
  }, [active])
}

function pickKeys(event: KeyboardEvent) {
  const { key, isComposing, ctrlKey, metaKey, altKey, shiftKey } = event
  return { key, isComposing, ctrlKey, metaKey, altKey, shiftKey }
}
