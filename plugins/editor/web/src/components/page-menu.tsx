import { ContextMenu, ContextMenuPopup } from '@dfs/ui/components/ui/context-menu'
import {
  isMenuKey,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP,
  MENU_EDGE,
  type MenuOpenedBy,
  movedBeyond,
  type Point,
} from '@dfs/ui/lib/context-menu'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { focusTaken, keepsBrowserMenu, MENU_KEY, MENU_TARGET, pointOf } from '@/lib/context-menu'
import { useHostVisible } from '@/lib/host'

export interface MenuAnchor {
  getBoundingClientRect: () => DOMRect
}

export interface PageMenuTrigger {
  key: string
  element: HTMLElement
  point: Point | null
  openedBy: MenuOpenedBy
  focus: HTMLElement | null
}

export interface PageMenuState extends PageMenuTrigger {
  anchor: MenuAnchor
  opened: number
}

const KEYBOARD_ECHO_MS = 600
const TOUCH_ECHO_MS = 1000
const RELEASE_CLICK_MS = 400
const SCROLL_GRACE_MS = 300
const MENU_POPUP = '[data-slot="context-menu-popup"]'

function pointAnchor({ x, y }: Point): MenuAnchor {
  return { getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) }
}

function elementAnchor(element: Element): MenuAnchor {
  return {
    getBoundingClientRect: () => {
      const rect = element.getBoundingClientRect()
      return DOMRect.fromRect({ x: rect.left + Math.min(16, rect.width / 2), y: rect.bottom, width: 0, height: 0 })
    },
  }
}

function targetOf(kind: string, target: EventTarget | null) {
  const element = target instanceof Element ? target.closest<HTMLElement>(`[${MENU_TARGET}]`) : null
  return element?.getAttribute(MENU_TARGET) === kind ? element : null
}

function swallowRelease() {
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

function focusedElement() {
  return document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement
    : null
}

export function usePageMenu(
  kind: string,
  options: { enabled?: boolean; onTrigger?: (trigger: PageMenuTrigger, show: () => void) => void } = {},
) {
  const enabled = options.enabled ?? true
  const [menu, setMenu] = useState<PageMenuState | null>(null)
  const onTriggerRef = useRef(options.onTrigger)
  onTriggerRef.current = options.onTrigger

  const show = useCallback((trigger: PageMenuTrigger) => {
    const keyboardAt = trigger.openedBy === 'keyboard' ? (trigger.focus ?? trigger.element) : null
    setMenu({
      ...trigger,
      anchor: keyboardAt || !trigger.point ? elementAnchor(keyboardAt ?? trigger.element) : pointAnchor(trigger.point),
      opened: performance.now(),
    })
  }, [])

  useEffect(() => {
    if (!enabled) return
    let keyboard: { element: HTMLElement; at: number } | null = null
    let touched: { element: HTMLElement; at: number } | null = null
    let press: { pointer: number; start: Point; element: HTMLElement; timer: ReturnType<typeof setTimeout> } | null =
      null

    const open = (element: HTMLElement, point: Point | null, openedBy: MenuOpenedBy) => {
      const trigger: PageMenuTrigger = {
        key: element.getAttribute(MENU_KEY) ?? '',
        element,
        point,
        openedBy,
        focus: focusedElement(),
      }
      const handle = onTriggerRef.current
      if (handle) handle(trigger, () => show(trigger))
      else show(trigger)
    }
    const cancelPress = () => {
      if (press) clearTimeout(press.timer)
      press = null
    }
    const openByTouch = (element: HTMLElement, point: Point) => {
      touched = { element, at: performance.now() }
      swallowRelease()
      open(element, point, 'touch')
    }
    const echoes = (echo: { element: HTMLElement; at: number } | null, element: HTMLElement, ms: number) =>
      echo !== null && echo.element === element && performance.now() - echo.at < ms

    const onContextMenu = (event: MouseEvent) => {
      const element = targetOf(kind, event.target)
      if (!element) return
      const point = pointOf(event)
      if (keepsBrowserMenu(event.target, point)) return
      event.preventDefault()
      if (press?.element === element) {
        const start = press.start
        cancelPress()
        openByTouch(element, start)
        return
      }
      if (echoes(keyboard, element, KEYBOARD_ECHO_MS) || echoes(touched, element, TOUCH_ECHO_MS)) return
      open(element, point, point ? 'mouse' : 'keyboard')
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMenuKey(event)) return
      const element = targetOf(kind, event.target)
      if (!element || keepsBrowserMenu(event.target, null)) return
      event.preventDefault()
      keyboard = { element, at: performance.now() }
      open(element, null, 'keyboard')
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      cancelPress()
      const element = targetOf(kind, event.target)
      if (!element || keepsBrowserMenu(event.target, null)) return
      const start = { x: event.clientX, y: event.clientY }
      press = {
        pointer: event.pointerId,
        start,
        element,
        timer: setTimeout(() => {
          press = null
          openByTouch(element, start)
        }, LONG_PRESS_MS),
      }
    }
    const onPointerMove = (event: PointerEvent) => {
      if (
        press?.pointer === event.pointerId &&
        movedBeyond(press.start, { x: event.clientX, y: event.clientY }, LONG_PRESS_SLOP)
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
  }, [kind, enabled, show])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const inMenu = (target: EventTarget | null) => target instanceof Element && target.closest(MENU_POPUP) !== null
    const onWheel = (event: WheelEvent) => {
      if (!inMenu(event.target)) close()
    }
    const onScroll = (event: Event) => {
      if (performance.now() - menu.opened < SCROLL_GRACE_MS || inMenu(event.target)) return
      close()
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    window.addEventListener('keydown', onEscape, { capture: true })
    window.addEventListener('blur', close)
    document.addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      window.removeEventListener('keydown', onEscape, { capture: true })
      window.removeEventListener('blur', close)
      document.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [menu])

  const visible = useHostVisible()
  useEffect(() => {
    if (!visible || !enabled) setMenu(null)
  }, [visible, enabled])

  const close = useCallback(() => setMenu(null), [])
  return { menu, close, show }
}

export function menuTarget(kind: string, key?: string) {
  return key === undefined ? { [MENU_TARGET]: kind } : { [MENU_TARGET]: kind, [MENU_KEY]: key }
}

export function PageMenu({
  menu,
  close,
  testId,
  children,
}: {
  menu: PageMenuState | null
  close: () => void
  testId: string
  children: (menu: PageMenuState) => ReactNode
}) {
  const [shown, setShown] = useState(menu)
  if (menu && menu !== shown) setShown(menu)
  const content = shown ? children(shown) : null
  const empty = menu !== null && content === null
  useEffect(() => {
    if (empty) close()
  }, [empty, close])
  return (
    <ContextMenu
      open={menu !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <ContextMenuPopup
        anchor={shown?.anchor}
        side="bottom"
        align="start"
        sideOffset={2}
        collisionPadding={MENU_EDGE}
        finalFocus={() => (shown?.focus?.isConnected && !focusTaken(document.activeElement) ? shown.focus : false)}
        className="w-60 max-w-[calc(100vw-1rem)]"
        data-testid={testId}
      >
        {content}
      </ContextMenuPopup>
    </ContextMenu>
  )
}
