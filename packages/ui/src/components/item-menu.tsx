import type { LucideIcon } from 'lucide-react'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { MENU_EDGE } from '../lib/context-menu'
import type { ContextMenuState } from '../lib/use-context-menu'
import {
  ContextMenu,
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuLinkItem,
  ContextMenuPopup,
} from './ui/context-menu'
import { Tooltip, TooltipPopup, TooltipTrigger } from './ui/tooltip'

const MENU_COLLISION = { side: 'flip', align: 'flip', fallbackAxisSide: 'none' } as const

const InlineReason = createContext(false)

export function ItemMenu({
  menu,
  close,
  focusBack,
  testId,
  children,
}: {
  menu: ContextMenuState | null
  close: () => void
  focusBack: (value: string) => HTMLElement | false
  testId: string
  children: (state: ContextMenuState) => ReactNode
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
        finalFocus={() => (shown ? focusBack(shown.value) : false)}
        className="w-60 max-w-[calc(100vw-1rem)]"
        data-item-menu={testId}
      >
        {shown ? (
          <InlineReason.Provider key={shown.opened} value={shown.openedBy !== 'mouse'}>
            {children(shown)}
          </InlineReason.Provider>
        ) : null}
      </ContextMenuPopup>
    </ContextMenu>
  )
}

export function ItemMenuTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <ContextMenuGroup>
      <ContextMenuGroupLabel
        className="max-w-full truncate font-medium text-foreground"
        title={hint ?? title}
        data-item-menu-title
      >
        {title}
      </ContextMenuGroupLabel>
    </ContextMenuGroup>
  )
}

export function ItemMenuEntry({
  icon: Icon,
  label,
  disabled = null,
  destructive = false,
  closeOnClick = true,
  href,
  download,
  onRun,
  action,
}: {
  icon: LucideIcon
  label: string
  disabled?: string | null
  destructive?: boolean
  closeOnClick?: boolean
  href?: string
  download?: boolean
  onRun?: () => void
  action: string
}) {
  const inlineReason = useContext(InlineReason)
  const content = (
    <>
      <Icon aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {disabled && inlineReason ? (
          <span className="block text-muted-foreground text-xs leading-snug" data-item-menu-reason>
            {disabled}
          </span>
        ) : null}
      </span>
    </>
  )
  if (href && !disabled)
    return (
      <ContextMenuLinkItem
        href={href}
        {...(download ? { download: '' } : { target: '_blank', rel: 'noopener noreferrer' })}
        onClick={onRun}
        data-item-menu-item={action}
      >
        {content}
      </ContextMenuLinkItem>
    )
  const item = (
    <ContextMenuItem
      disabled={disabled !== null}
      variant={destructive ? 'destructive' : 'default'}
      closeOnClick={closeOnClick}
      onClick={onRun}
      className="w-full"
      aria-description={disabled ?? undefined}
      data-item-menu-item={action}
    >
      {content}
    </ContextMenuItem>
  )
  if (!disabled || inlineReason) return item
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex w-full" data-slot="disabled-hint" />}>{item}</TooltipTrigger>
      <TooltipPopup side="right" className="max-w-72" data-item-menu-hint>
        {disabled}
      </TooltipPopup>
    </Tooltip>
  )
}
