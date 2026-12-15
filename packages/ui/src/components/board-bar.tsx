import { CheckSquare, ChevronDown, ChevronUp, Eye, Link2, MessageSquarePlus, X } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { boardBarCopy } from '../copy/components/board-bar'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'
import { type BoardAction, MoreActions } from './board-tools'
import { LinkTray, type LinkTrayProps } from './link-tray'
import { Button } from './ui/button'

export interface BarCurrent {
  code: string
  title: string
  range: string
  onOpen: () => void
}

export interface BarPicked {
  label: string
  only: boolean
  canOnly: boolean
  onOnly: () => void
  onClear: () => void
}

export interface BarLinks {
  label: string
  open: boolean
  onOpen: (open: boolean) => void
  tray: Omit<LinkTrayProps, 'onClose' | 'testId'>
}

export function BoardBar({
  current,
  picked = null,
  mark,
  actions,
  links = null,
  menu = [],
  compact = false,
  onRefer,
}: {
  current: BarCurrent
  picked?: BarPicked | null
  mark?: ReactNode
  actions: readonly BoardAction[]
  links?: BarLinks | null
  menu?: readonly BoardAction[]
  compact?: boolean
  onRefer: (() => void) | null
}) {
  const copy = useCopy(boardBarCopy)
  const toggle = useRef<HTMLButtonElement>(null)
  const linksLabel = links?.open ? copy.fold : links?.label
  const Chevron = links?.open ? ChevronDown : ChevronUp
  return (
    <footer
      className="@container z-20 shrink-0 border-border/40 border-t bg-background pb-(--board-inset-bottom) shadow-[0_-4px_16px_var(--color-muted)]"
      data-testid="board-bar"
    >
      {links?.open ? (
        <LinkTray
          {...links.tray}
          onClose={() => {
            links.onOpen(false)
            toggle.current?.focus()
          }}
          testId="link-tray"
        />
      ) : null}
      <div
        className={cn(
          'flex items-center gap-0.5 px-2 @min-[700px]:gap-1 @min-[700px]:px-4',
          compact ? 'min-h-9' : 'min-h-12 @min-[700px]:min-h-[60px]',
        )}
      >
        {picked ? (
          <>
            <span className="flex-1 truncate font-semibold text-sm" title={picked.label}>
              {picked.label}
            </span>
            {picked.canOnly ? (
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                aria-pressed={picked.only}
                aria-label={picked.only ? copy.showAll : copy.only}
                title={picked.only ? copy.showAll : copy.only}
                onClick={picked.onOnly}
                data-testid="picked-only"
              >
                {picked.only ? <Eye /> : <CheckSquare />}
                <span className="@max-[660px]:hidden">{picked.only ? copy.showAll : copy.only}</span>
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.clear}
              title={copy.clear}
              onClick={picked.onClear}
              data-testid="picked-clear"
            >
              <X />
            </Button>
          </>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              className={cn(
                'flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                compact && '@max-[760px]:flex-col @max-[760px]:items-start @max-[760px]:gap-0.5',
              )}
              title={current.title}
              onClick={current.onOpen}
              data-testid="bar-current"
            >
              <span className={compact ? 'flex min-w-0 max-w-full items-center gap-2' : 'contents'}>
                <strong className={cn('shrink-0 tabular-nums', compact && '@max-[760px]:leading-4')}>
                  {current.code}
                </strong>
                <span className={cn('truncate font-semibold', compact && '@max-[760px]:leading-4')}>
                  {current.title}
                </span>
              </span>
              {current.range ? (
                <span
                  className={cn(
                    'shrink-0 text-muted-foreground text-xs tabular-nums',
                    compact ? '@max-[760px]:text-[11px] @max-[760px]:leading-3' : '@max-[760px]:hidden',
                  )}
                >
                  {current.range}
                </span>
              ) : null}
            </button>
            {mark}
          </div>
        )}
        {actions.map((action) => (
          <Button
            key={action.key}
            size="sm"
            variant="ghost"
            className="px-2 @max-[680px]:text-xs"
            aria-label={action.label}
            title={action.label}
            disabled={action.disabled}
            onClick={action.onClick}
            data-testid={action.testId}
          >
            {action.icon}
            <span className="@max-[535px]:hidden">{action.label}</span>
          </Button>
        ))}
        {links ? (
          <Button
            ref={toggle}
            size="sm"
            variant="secondary"
            className="px-2 @max-[680px]:text-xs"
            title={linksLabel}
            aria-label={linksLabel}
            aria-expanded={links.open}
            onClick={() => links.onOpen(!links.open)}
            data-testid="links-toggle"
          >
            <Link2 />
            <span className="@max-[485px]:hidden">{linksLabel}</span>
            <Chevron className="size-3 @max-[485px]:hidden" />
          </Button>
        ) : null}
        {menu.length ? <MoreActions actions={menu} side="top" testId="picked-more" /> : null}
        {onRefer ? (
          <Button
            size="sm"
            className="px-2 @max-[680px]:text-xs"
            aria-label={copy.refer}
            title={copy.refer}
            onClick={onRefer}
            data-testid="bar-refer"
          >
            <MessageSquarePlus />
            <span className="@max-[440px]:hidden">{copy.refer}</span>
          </Button>
        ) : null}
      </div>
    </footer>
  )
}
