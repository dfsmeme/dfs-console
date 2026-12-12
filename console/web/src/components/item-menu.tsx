import {
  ContextMenu,
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuLinkItem,
  ContextMenuPopup,
  ContextMenuSeparator,
} from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { copyText } from '@dfs/ui/lib/clipboard'
import {
  fromKeyboard,
  isMenuKey,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP,
  MENU_EDGE,
  type MenuOpenedBy,
  movedBeyond,
  wantsNativeMenu,
} from '@dfs/ui/lib/context-menu'
import { cn } from '@dfs/ui/lib/utils'
import type { LucideIcon } from 'lucide-react'
import { Fragment, type ReactNode, type RefObject, useCallback, useEffect, useState } from 'react'
import { copiedToast, type MenuEntry } from '@/lib/context-menu'

interface MenuAnchor {
  getBoundingClientRect: () => DOMRect
}

export interface ItemMenuState<T> {
  target: T
  value: string
  anchor: MenuAnchor
  openedBy: MenuOpenedBy
  opened: number
}

type Root = RefObject<HTMLElement | null>

const KEYBOARD_ECHO_MS = 600
const TOUCH_ECHO_MS = 1000
const RELEASE_CLICK_MS = 400
const SCROLL_GRACE_MS = 300
const MENU_POPUP = '[data-slot="context-menu-popup"]'
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]'
const MENU_COLLISION = { side: 'flip', align: 'flip', fallbackAxisSide: 'none' } as const
export const MENU_OPEN_ATTR = 'data-menu-open'
export const MENU_ROW_CLASS = '[-webkit-touch-callout:none] select-none'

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

export function menuRowOf(attr: string, value: string, root?: Root) {
  const scope = root ? root.current : document
  return scope?.querySelector<HTMLElement>(`[${attr}="${CSS.escape(value)}"]`) ?? null
}

export function focusableOf(row: HTMLElement | null) {
  if (!row) return null
  return row.matches(FOCUSABLE) ? row : row.querySelector<HTMLElement>(FOCUSABLE)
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

export function useItemMenu<T>(attr: string, parse: (value: string) => T | null, root?: Root) {
  const [menu, setMenu] = useState<ItemMenuState<T> | null>(null)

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

    const rowOf = (target: EventTarget | null) => {
      const row = target instanceof Element ? target.closest<HTMLElement>(`[${attr}]`) : null
      if (!row || (root && !root.current?.contains(row))) return null
      return row
    }
    const open = (row: HTMLElement, anchor: MenuAnchor, openedBy: MenuOpenedBy) => {
      const value = row.getAttribute(attr) ?? ''
      const target = parse(value)
      if (target !== null) setMenu({ target, value, anchor, openedBy, opened: performance.now() })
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
      if (!row) return
      const value = row.getAttribute(attr)
      if (press?.row === row) {
        event.preventDefault()
        const start = press
        cancelPress()
        openByTouch(row, start.x, start.y)
        return
      }
      if (wantsNativeMenu(event)) return
      event.preventDefault()
      if (echoes(keyboard, value, KEYBOARD_ECHO_MS) || echoes(touched, value, TOUCH_ECHO_MS)) return
      const keyed = fromKeyboard(event)
      const anchorOf = event.target instanceof Element && row.contains(event.target) ? event.target : row
      open(
        row,
        keyed ? elementAnchor(anchorOf) : pointAnchor(event.clientX, event.clientY),
        keyed ? 'keyboard' : 'mouse',
      )
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isMenuKey(event) || !(event.target instanceof HTMLElement)) return
      const row = rowOf(event.target)
      if (!row || event.target.closest('input, textarea, [contenteditable]')) return
      event.preventDefault()
      keyboard = { value: row.getAttribute(attr) ?? '', at: performance.now() }
      open(row, elementAnchor(event.target), 'keyboard')
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return
      cancelPress()
      const row = rowOf(event.target)
      if (!row) return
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
    const onScrollPress = () => cancelPress()
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerup', onPointerEnd)
    document.addEventListener('pointercancel', onPointerEnd)
    document.addEventListener('scroll', onScrollPress, { passive: true, capture: true })
    return () => {
      cancelPress()
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerEnd)
      document.removeEventListener('pointercancel', onPointerEnd)
      document.removeEventListener('scroll', onScrollPress, { capture: true })
    }
  }, [attr, parse, root])

  useEffect(() => {
    if (!menu) return
    const row = menuRowOf(attr, menu.value, root)
    row?.setAttribute(MENU_OPEN_ATTR, 'true')
    const close = () => setMenu(null)
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest(MENU_POPUP)) return
      close()
    }
    const onScroll = (event: Event) => {
      if (performance.now() - menu.opened < SCROLL_GRACE_MS) return
      const scrolled = event.target
      if (scrolled === document || (scrolled instanceof Node && row && scrolled.contains(row))) close()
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
      row?.removeAttribute(MENU_OPEN_ATTR)
      window.removeEventListener('wheel', onWheel, { capture: true })
      window.removeEventListener('keydown', onEscape, { capture: true })
      window.removeEventListener('blur', close)
      document.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [menu, attr, root])

  const close = useCallback(() => setMenu(null), [])
  return { menu, close }
}

export function ItemMenu<T>({
  menu,
  close,
  attr,
  root,
  className,
  children,
}: {
  menu: ItemMenuState<T> | null
  close: () => void
  attr: string
  root?: Root
  className?: string
  children: (state: ItemMenuState<T>) => ReactNode
}) {
  const [shown, setShown] = useState(menu)
  if (menu && menu !== shown) setShown(menu)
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
        collisionAvoidance={MENU_COLLISION}
        finalFocus={() =>
          (shown?.openedBy === 'keyboard' ? focusableOf(menuRowOf(attr, shown.value, root)) : null) ?? false
        }
        className={cn('w-60 max-w-[calc(100vw-1rem)]', className)}
        data-menu-popup={attr}
      >
        {shown ? <Fragment key={shown.opened}>{children(shown)}</Fragment> : null}
      </ContextMenuPopup>
    </ContextMenu>
  )
}

export function ItemMenuTitle({ title, full }: { title: string; full?: string }) {
  return (
    <ContextMenuGroup>
      <ContextMenuGroupLabel
        className="max-w-full truncate font-medium text-foreground"
        title={full ?? title}
        data-menu-title
      >
        {title}
      </ContextMenuGroupLabel>
    </ContextMenuGroup>
  )
}

export function ItemMenuEntry({
  entry,
  icon: Icon,
  openedBy,
  destructive = false,
  href = null,
  onRun,
}: {
  entry: MenuEntry<string>
  icon: LucideIcon
  openedBy: MenuOpenedBy
  destructive?: boolean
  href?: string | null
  onRun: () => void
}) {
  const inlineReason = openedBy !== 'mouse'
  const content = (
    <>
      <Icon aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{entry.label}</span>
        {entry.disabled && inlineReason ? (
          <span className="block text-muted-foreground text-xs leading-snug" data-menu-reason>
            {entry.disabled}
          </span>
        ) : null}
      </span>
    </>
  )
  if (href && !entry.disabled)
    return (
      <ContextMenuLinkItem href={href} target="_blank" rel="noopener" data-menu-item={entry.action}>
        {content}
      </ContextMenuLinkItem>
    )
  const item = (
    <ContextMenuItem
      disabled={entry.disabled !== null}
      variant={destructive ? 'destructive' : 'default'}
      onClick={onRun}
      className="w-full"
      aria-description={entry.disabled ?? undefined}
      data-menu-item={entry.action}
    >
      {content}
    </ContextMenuItem>
  )
  if (!entry.disabled || inlineReason) return item
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex w-full" data-slot="disabled-hint" />}>{item}</TooltipTrigger>
      <TooltipPopup side="right" className="max-w-72" data-menu-hint>
        {entry.disabled}
      </TooltipPopup>
    </Tooltip>
  )
}

export function ItemMenuGroups<A extends string>({
  groups,
  openedBy,
  icons,
  destructive,
  hrefOf,
  custom,
  onRun,
}: {
  groups: MenuEntry<A>[][]
  openedBy: MenuOpenedBy
  icons: Record<A, LucideIcon>
  destructive?: ReadonlySet<A>
  hrefOf?: (action: A) => string | null
  custom?: (entry: MenuEntry<A>) => ReactNode | null
  onRun: (action: A) => void
}) {
  return groups.map((group) => (
    <Fragment key={group.map((entry) => entry.action).join(' ')}>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {group.map((entry) => (
          <Fragment key={entry.action}>
            {custom?.(entry) ?? (
              <ItemMenuEntry
                entry={entry}
                icon={icons[entry.action]}
                openedBy={openedBy}
                destructive={destructive?.has(entry.action)}
                href={hrefOf?.(entry.action) ?? null}
                onRun={() => onRun(entry.action)}
              />
            )}
          </Fragment>
        ))}
      </ContextMenuGroup>
    </Fragment>
  ))
}

export function copyWithToast(text: string, what: string) {
  void copyText(text).then((copied) => toastManager.add(copiedToast(copied, what, text)))
}
