import type { MenuOpenedBy } from '@dfs/ui/lib/context-menu'
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { focusTaken } from '@/lib/context-menu'
import { useHostVisible } from '@/lib/host'
import {
  closeWhenLeaving,
  hasClipMenu,
  isMenuKey,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP,
  movedBeyond,
} from './clip-menu-model'
import type { Selected } from './references'
import { hideTip } from './tooltip'
import type { TimelineItem, Track } from './tracks'

export interface MenuAnchor {
  getBoundingClientRect: () => DOMRect
}

export interface ClipMenuState {
  item: TimelineItem
  anchor: MenuAnchor
  openedBy: MenuOpenedBy
  opened: number
  scroll: { left: number; top: number }
}

const KEYBOARD_ECHO_MS = 600
const SCROLL_GRACE_MS = 300
const SCROLL_SLOP = 2
const RELEASE_CLICK_MS = 400
const MENU_POPUP = '[data-slot="context-menu-popup"]'

function pointAnchor(x: number, y: number): MenuAnchor {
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

export function clipElement(scroller: HTMLElement | null, key: string) {
  return scroller?.querySelector<HTMLElement>(`[data-item="${CSS.escape(key)}"]`) ?? null
}

export function useClipMenu(
  scrollerRef: RefObject<HTMLDivElement | null>,
  tracks: readonly Track[],
  enabled: boolean,
  onSelect: (selected: Selected) => void,
) {
  const [menu, setMenu] = useState<ClipMenuState | null>(null)
  const items = useMemo(
    () => new Map(tracks.flatMap((track) => track.items.map((item) => [item.key, item] as const))),
    [tracks],
  )
  const itemsRef = useRef(items)
  itemsRef.current = items
  const selectRef = useRef(onSelect)
  selectRef.current = onSelect

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || !enabled) return
    let keyboard: { key: string; at: number } | null = null
    let press: { pointer: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null

    const clipOf = (target: EventTarget | null) => {
      const element = target instanceof Element ? target.closest<HTMLElement>('[data-item]') : null
      const item = element ? itemsRef.current.get(element.dataset.item ?? '') : undefined
      return element && item && hasClipMenu(item) ? { element, item } : null
    }
    const open = (item: TimelineItem, anchor: MenuAnchor, openedBy: MenuOpenedBy) => {
      hideTip()
      selectRef.current({ kind: 'reference', item })
      setMenu({
        item,
        anchor,
        openedBy,
        opened: performance.now(),
        scroll: { left: scroller.scrollLeft, top: scroller.scrollTop },
      })
    }
    const cancelPress = () => {
      if (press) clearTimeout(press.timer)
      press = null
    }
    const swallowRelease = () => {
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
    const onContextMenu = (event: MouseEvent) => {
      const found = clipOf(event.target)
      if (!found) return
      event.preventDefault()
      cancelPress()
      if (keyboard?.key === found.item.key && performance.now() - keyboard.at < KEYBOARD_ECHO_MS) return
      const fromKeyboard = event.clientX === 0 && event.clientY === 0
      open(
        found.item,
        fromKeyboard ? elementAnchor(found.element) : pointAnchor(event.clientX, event.clientY),
        fromKeyboard ? 'keyboard' : 'mouse',
      )
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMenuKey(event)) return
      const found = clipOf(event.target)
      if (!found) return
      event.preventDefault()
      keyboard = { key: found.item.key, at: performance.now() }
      open(found.item, elementAnchor(found.element), 'keyboard')
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      const found = clipOf(event.target)
      cancelPress()
      if (!found) return
      const start = { x: event.clientX, y: event.clientY }
      press = {
        pointer: event.pointerId,
        ...start,
        timer: setTimeout(() => {
          press = null
          swallowRelease()
          open(found.item, pointAnchor(start.x, start.y), 'touch')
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
    scroller.addEventListener('contextmenu', onContextMenu)
    scroller.addEventListener('keydown', onKeyDown)
    scroller.addEventListener('pointerdown', onPointerDown)
    scroller.addEventListener('pointermove', onPointerMove)
    scroller.addEventListener('pointerup', onPointerEnd)
    scroller.addEventListener('pointercancel', onPointerEnd)
    return () => {
      cancelPress()
      scroller.removeEventListener('contextmenu', onContextMenu)
      scroller.removeEventListener('keydown', onKeyDown)
      scroller.removeEventListener('pointerdown', onPointerDown)
      scroller.removeEventListener('pointermove', onPointerMove)
      scroller.removeEventListener('pointerup', onPointerEnd)
      scroller.removeEventListener('pointercancel', onPointerEnd)
    }
  }, [scrollerRef, enabled])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!menu || !scroller) return
    const close = () => setMenu(null)
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest(MENU_POPUP)) return
      close()
    }
    const onScroll = () => {
      if (performance.now() - menu.opened < SCROLL_GRACE_MS) return
      const moved =
        Math.abs(scroller.scrollLeft - menu.scroll.left) > SCROLL_SLOP ||
        Math.abs(scroller.scrollTop - menu.scroll.top) > SCROLL_SLOP
      if (moved) close()
    }
    window.addEventListener('wheel', onWheel, { passive: true, capture: true })
    const stopLeaving = closeWhenLeaving(window, close)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true })
      stopLeaving()
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [menu, scrollerRef])

  const visible = useHostVisible()
  useEffect(() => {
    if (!visible) setMenu(null)
  }, [visible])

  const close = useCallback(() => setMenu(null), [])
  const focusTarget = useCallback(() => {
    if (focusTaken(document.activeElement)) return false
    return menu ? clipElement(scrollerRef.current, menu.item.key) : null
  }, [menu, scrollerRef])
  return { menu, close, focusTarget }
}
