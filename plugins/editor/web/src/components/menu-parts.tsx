import {
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuLinkItem,
} from '@dfs/ui/components/ui/context-menu'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { type PointerEvent, type ReactNode, type SyntheticEvent, useState } from 'react'
import { type Box, boxAround, type HintPlace, hintPlacement } from '@/lib/context-menu'

const KEEP_SIDE = { side: 'none', align: 'shift' } as const
const OPEN_MENUS = '[data-slot=context-menu-popup][data-open]'

function virtualBox(box: Box) {
  return {
    getBoundingClientRect: () =>
      DOMRect.fromRect({ x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top }),
  }
}

export function DisabledHint({ label, children }: { label: string; children: ReactNode }) {
  const [placement, setPlacement] = useState<HintPlace | null>(null)
  const place = (event: PointerEvent<HTMLSpanElement>) => {
    const target = event.currentTarget
    const document = target.ownerDocument
    const menus = boxAround([...document.querySelectorAll(OPEN_MENUS)].map((menu) => menu.getBoundingClientRect()))
    if (!menus) return
    const view = document.documentElement
    setPlacement(
      hintPlacement(target.getBoundingClientRect(), menus, { width: view.clientWidth, height: view.clientHeight }),
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className="flex w-full" data-slot="disabled-hint" onPointerEnter={place} />}
        data-testid="disabled-hint"
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup
        side={placement?.side ?? 'right'}
        anchor={placement ? virtualBox(placement.anchor) : undefined}
        collisionAvoidance={KEEP_SIDE}
        className="whitespace-pre-line"
        style={{ maxWidth: placement?.maxWidth ?? 288 }}
        data-hint-side={placement?.side ?? 'right'}
      >
        {label}
      </TooltipPopup>
    </Tooltip>
  )
}

export function MenuTitle({ children, full }: { children: ReactNode; full?: string }) {
  return (
    <ContextMenuGroup>
      <ContextMenuGroupLabel className="max-w-full truncate font-medium text-foreground" title={full} data-menu-title>
        {children}
      </ContextMenuGroupLabel>
    </ContextMenuGroup>
  )
}

export interface MenuRowProps {
  id: string
  icon: ReactNode
  label: ReactNode
  disabled: string | null
  inlineReason: boolean
  destructive?: boolean
  keepOpen?: boolean
  link?: { href: string; download?: string } | null
  onRun?: (event: SyntheticEvent) => void
}

export function MenuRow({
  id,
  icon,
  label,
  disabled,
  inlineReason,
  destructive = false,
  keepOpen = false,
  link = null,
  onRun,
}: MenuRowProps) {
  const content = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {disabled && inlineReason ? (
          <span className="block whitespace-normal text-muted-foreground text-xs leading-snug" data-menu-reason>
            {disabled}
          </span>
        ) : null}
      </span>
    </>
  )
  if (link && !disabled)
    return (
      <ContextMenuLinkItem
        href={link.href}
        download={link.download}
        target={link.download === undefined ? '_blank' : undefined}
        rel="noopener noreferrer"
        variant={destructive ? 'destructive' : 'default'}
        data-menu-item={id}
      >
        {content}
      </ContextMenuLinkItem>
    )
  const item = (
    <ContextMenuItem
      disabled={disabled !== null}
      closeOnClick={!keepOpen}
      variant={destructive ? 'destructive' : 'default'}
      onClick={onRun}
      className="w-full"
      aria-description={disabled ?? undefined}
      data-menu-item={id}
    >
      {content}
    </ContextMenuItem>
  )
  if (!disabled || inlineReason) return item
  return <DisabledHint label={disabled}>{item}</DisabledHint>
}
