import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fromKeyboard,
  isEditableField,
  isMenuKey,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP,
  type MenuOpenedBy,
  movedBeyond,
  wantsNativeMenu,
} from './context-menu'

export interface MenuAnchor {
  getBoundingClientRect: () => DOMRect
}

export interface ContextMenuState {
  value: string
  anchor: MenuAnchor
  openedBy: MenuOpenedBy
  opened: number
}

const KEYBOARD_ECHO_MS = 600
const TOUCH_ECHO_MS = 1000
const RELEASE_CLICK_MS = 400
const SCROLL_GRACE_MS = 300
const MENU_POPUP = '[data-slot="context-menu-popup"],[data-slot="context-menu-sub-content"]'
const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex="0"]'

export function pointAnchor(x: number, y: number): MenuAnchor {
  return { getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) }
}

export function elementAnchor(element: Element): MenuAnchor {
  return {
    getBoundingClientRect: () => {
      const rect = element.getBoundingClientRect()
      return DOMRect.fromRect({ x: rect.left + Math.min(16, rect.width / 2), y: rect.bottom, width: 0, height: 0 })
    },
  }
}

export function swallowRelease() {
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const stop = () => {
    window.removeEventListener('click', swallow, { capture: true })
    window.removeEventListener('pointerup', later, { capture: true })
    window.removeEventListener('pointercancel', later, { capture: true })
  }
  const later = () => setTimeout(stop, RELEASE_CLICK_MS)
  window.addEventListener('click', swallow, { capture: true })
  window.addEventListener('pointerup', later, { capture: true })
  window.addEventListener('pointercancel', later, { capture: true })
}

function insideMenu(target: EventTarget | null) {
  return target instanceof Element && target.closest(MENU_POPUP) !== null
}

export function blockNativeMenu() {
  const onContextMenu = (event: MouseEvent) => {
    if (!wantsNativeMenu(event)) event.preventDefault()
  }
  document.addEventListener('contextmenu', onContextMenu)
  return () => document.removeEventListener('contextmenu', onContextMenu)
}

export function menuElement(attr: string, value: string) {
  return document.querySelector<HTMLElement>(`[${attr}="${CSS.escape(value)}"]`)
}

export function focusableIn(element: HTMLElement | null) {
  if (!element) return null
  return element.matches(FOCUSABLE) ? element : element.querySelector<HTMLElement>(FOCUSABLE)
}

export function useContextMenu(attr: string) {
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const restoreFocus = useRef(true)

  useEffect(() => {
    let keyboard: { value: string; at: number } | null = null
    let touched: { value: string; at: number } | null = null
    let press: {
      pointer: number
      x: number
      y: number
      row: HTMLElement
      timer: ReturnType<typeof setTimeout>
    } | null = null

    const rowOf = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>(`[${attr}]`) : null
    const open = (row: HTMLElement, anchor: MenuAnchor, openedBy: MenuOpenedBy) => {
      const value = row.getAttribute(attr)
      if (!value) return
      restoreFocus.current = true
      setMenu({ value, anchor, openedBy, opened: performance.now() })
    }
    const cancelPress = () => {
      if (press) clearTimeout(press.timer)
      press = null
    }
    const openByTouch = (row: HTMLElement, x: number, y: number) => {
      touched = { value: row.getAttribute(attr) ?? '', at: performance.now() }
      swallowRelease()
      open(row, pointAnchor(x, y), 'touch')
    }
    const echoes = (echo: { value: string; at: number } | null, value: string | null, ms: number) =>
      echo !== null && echo.value === value && performance.now() - echo.at < ms

    const onContextMenu = (event: MouseEvent) => {
      const row = rowOf(event.target)
      if (!row || wantsNativeMenu(event)) return
      event.preventDefault()
      const value = row.getAttribute(attr)
      if (press?.row === row) {
        const start = press
        cancelPress()
        openByTouch(row, start.x, start.y)
        return
      }
      if (echoes(keyboard, value, KEYBOARD_ECHO_MS) || echoes(touched, value, TOUCH_ECHO_MS)) return
      const keyed = fromKeyboard(event)
      open(row, keyed ? elementAnchor(row) : pointAnchor(event.clientX, event.clientY), keyed ? 'keyboard' : 'mouse')
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMenuKey(event)) return
      const target = event.target instanceof Element ? event.target : null
      const row = rowOf(target)
      if (!row || isEditableField(target)) return
      event.preventDefault()
      keyboard = { value: row.getAttribute(attr) ?? '', at: performance.now() }
      open(row, elementAnchor(row), 'keyboard')
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      cancelPress()
      const row = rowOf(event.target)
      if (!row || isEditableField(event.target instanceof Element ? event.target : null)) return
      const start = { x: event.clientX, y: event.clientY }
      press = {
        pointer: event.pointerId,
        ...start,
        row,
        timer: setTimeout(() => {
          press = null
          openByTouch(row, start.x, start.y)
        }, LONG_PRESS_MS),
      }
    }
    const onPointerMove = (event: PointerEvent) => {
      if (
        press?.pointer === event.pointerId &&
        movedBeyond(press, { x: event.clientX, y: event.clientY }, LONG_PRESS_SLOP)
      )
        cancelPress()
    }
    const onPointerEnd = (event: PointerEvent) => {
      if (press?.pointer === event.pointerId) cancelPress()
    }
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerup', onPointerEnd)
    document.addEventListener('pointercancel', onPointerEnd)
    return () => {
      cancelPress()
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerEnd)
      document.removeEventListener('pointercancel', onPointerEnd)
    }
  }, [attr])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onWheel = (event: WheelEvent) => {
      if (!insideMenu(event.target)) close()
    }
    const onScroll = (event: Event) => {
      if (performance.now() - menu.opened < SCROLL_GRACE_MS || insideMenu(event.target)) return
      close()
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') close()
    }
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    window.addEventListener('keydown', onEscape, { capture: true })
    window.addEventListener('blur', close)
    document.addEventListener('scroll', onScroll, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      window.removeEventListener('keydown', onEscape, { capture: true })
      window.removeEventListener('blur', close)
      document.removeEventListener('scroll', onScroll, { capture: true })
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [menu])

  const close = useCallback(() => setMenu(null), [])
  const openAt = useCallback((value: string, element: Element, openedBy: MenuOpenedBy) => {
    restoreFocus.current = true
    setMenu({ value, anchor: elementAnchor(element), openedBy, opened: performance.now() })
  }, [])
  const keepFocus = useCallback(() => {
    restoreFocus.current = false
  }, [])
  const focusBack = useCallback(
    (value: string) => (restoreFocus.current ? focusableIn(menuElement(attr, value)) : null) ?? false,
    [attr],
  )
  return { menu, close, openAt, keepFocus, focusBack }
}
