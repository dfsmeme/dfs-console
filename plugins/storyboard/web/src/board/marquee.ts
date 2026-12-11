import { type RefObject, useEffect, useRef, useState } from 'react'
import { isEditableField } from '@/lib/context-menu'
import { REF_DRAG_ATTR } from '@/lib/ref-drag'
import { insetOf, isMobileLayout } from '@/lib/view-layout'
import { PANEL_MENU_ATTR } from './panel-menu-model'
import { scrollerOf } from './picked-bar'

export const DRAG_SLOP = 4
const EDGE = 48
const EDGE_SPEED = 18

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface RowBox extends Box {
  id: string
}

export interface RowOrder {
  id: string
  panel: string | null
}

export function touched(box: Box, rows: readonly RowBox[]) {
  return rows
    .filter((row) => row.left <= box.right && row.right >= box.left && row.top <= box.bottom && row.bottom >= box.top)
    .map((row) => row.id)
}

export function rangeOf(order: readonly RowOrder[], from: string, to: string) {
  const start = order.findIndex((row) => row.id === from)
  const end = order.findIndex((row) => row.id === to)
  if (start < 0 || end < 0) return null
  const span = order.slice(Math.min(start, end), Math.max(start, end) + 1)
  const panels = new Set(span.filter((row) => row.panel === null).map((row) => row.id))
  const ids = new Set(span.map((row) => row.id))
  return order.filter((row) => ids.has(row.id) || (row.panel !== null && panels.has(row.panel))).map((row) => row.id)
}

export function edgeSpeed(y: number, top: number, bottom: number) {
  if (y < top + EDGE) return -Math.ceil((EDGE_SPEED * Math.min(EDGE, top + EDGE - y)) / EDGE)
  if (y > bottom - EDGE) return Math.ceil((EDGE_SPEED * Math.min(EDGE, y - bottom + EDGE)) / EDGE)
  return 0
}

function rowElements(container: Element) {
  return [...container.querySelectorAll<HTMLElement>(`[${PANEL_MENU_ATTR}]`)]
}

export function ownBottom(row: Element) {
  const nested = row.querySelector(`[${PANEL_MENU_ATTR}]`)
  return nested ? nested.getBoundingClientRect().top : row.getBoundingClientRect().bottom
}

export function rowOrder(container: Element): RowOrder[] {
  return rowElements(container).map((row) => ({
    id: row.getAttribute(PANEL_MENU_ATTR) ?? '',
    panel: row.dataset.shot ? (row.parentElement?.closest<HTMLElement>('[data-panel]')?.dataset.panel ?? null) : null,
  }))
}

function rowBoxes(container: Element): RowBox[] {
  const origin = container.getBoundingClientRect()
  return rowElements(container).map((row) => {
    const rect = row.getBoundingClientRect()
    return {
      id: row.getAttribute(PANEL_MENU_ATTR) ?? '',
      left: rect.left - origin.left,
      right: rect.right - origin.left,
      top: rect.top - origin.top,
      bottom: ownBottom(row) - origin.top,
    }
  })
}

function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}

interface Latest {
  current: { selected: ReadonlySet<string>; onSelection: (next: ReadonlySet<string>) => void }
}

function startMarquee(container: HTMLElement, event: PointerEvent, latest: Latest, setBox: (box: Box | null) => void) {
  if (event.pointerType !== 'mouse' || event.button !== 0 || isMobileLayout()) return
  if (isEditableField(event.target instanceof Element ? event.target : null)) return
  if (event.target instanceof Element && event.target.closest(`[${REF_DRAG_ATTR}]`)) return
  const scroller = scrollerOf(container)
  const origin = container.getBoundingClientRect()
  const start = { x: event.clientX - origin.left, y: event.clientY - origin.top }
  const base = latest.current.selected
  const adding = event.ctrlKey || event.metaKey
  const pointerId = event.pointerId
  let pointer = { x: event.clientX, y: event.clientY }
  let state: 'pending' | 'dragging' | 'cancelled' = 'pending'
  let frame = 0

  const update = () => {
    if (state !== 'dragging') return
    const rect = container.getBoundingClientRect()
    const x = pointer.x - rect.left
    const y = pointer.y - rect.top
    const next = {
      left: Math.min(start.x, x),
      right: Math.max(start.x, x),
      top: Math.min(start.y, y),
      bottom: Math.max(start.y, y),
    }
    setBox(next)
    const hit = touched(next, rowBoxes(container))
    latest.current.onSelection(new Set(adding ? [...base, ...hit] : hit))
  }
  const tick = () => {
    frame = 0
    if (state !== 'dragging' || !scroller) return
    const bounds = scroller.getBoundingClientRect()
    const speed = edgeSpeed(pointer.y, bounds.top, bounds.bottom - insetOf(scroller))
    if (!speed) return
    scroller.scrollTop += speed
    frame = requestAnimationFrame(tick)
  }
  const end = () => {
    cancelAnimationFrame(frame)
    document.documentElement.style.removeProperty('user-select')
    setBox(null)
  }
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) return
    pointer = { x: move.clientX, y: move.clientY }
    if (state === 'cancelled') return
    if (state === 'pending') {
      if (Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < DRAG_SLOP) return
      state = 'dragging'
      document.getSelection()?.removeAllRanges()
      document.documentElement.style.setProperty('user-select', 'none')
    }
    update()
    if (!frame) frame = requestAnimationFrame(tick)
  }
  const onKey = (key: KeyboardEvent) => {
    if (key.key !== 'Escape' || state !== 'dragging') return
    key.preventDefault()
    key.stopPropagation()
    state = 'cancelled'
    end()
    latest.current.onSelection(base)
  }
  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== pointerId) return
    if (state !== 'pending') swallowNextClick()
    end()
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', onUp, true)
    window.removeEventListener('keydown', onKey, true)
    scroller?.removeEventListener('scroll', update)
  }
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('pointercancel', onUp, true)
  window.addEventListener('keydown', onKey, true)
  scroller?.addEventListener('scroll', update)
}

export function useMarquee(
  ref: RefObject<HTMLElement | null>,
  selected: ReadonlySet<string>,
  onSelection: (next: ReadonlySet<string>) => void,
) {
  const [box, setBox] = useState<Box | null>(null)
  const latest = useRef({ selected, onSelection })
  latest.current = { selected, onSelection }

  useEffect(() => {
    const container = ref.current
    if (!container) return
    const noDrag = (event: DragEvent) => {
      if (event.target instanceof Element && event.target.closest(`[${REF_DRAG_ATTR}]`)) return
      event.preventDefault()
    }
    const noShiftSelect = (event: MouseEvent) => {
      if (event.shiftKey) event.preventDefault()
    }
    const onDown = (event: PointerEvent) => startMarquee(container, event, latest, setBox)
    container.addEventListener('pointerdown', onDown)
    container.addEventListener('mousedown', noShiftSelect)
    container.addEventListener('dragstart', noDrag)
    return () => {
      container.removeEventListener('pointerdown', onDown)
      container.removeEventListener('mousedown', noShiftSelect)
      container.removeEventListener('dragstart', noDrag)
    }
  }, [ref])

  return box
}
