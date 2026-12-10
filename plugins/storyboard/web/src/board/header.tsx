import { listSeparator } from '@dfs/contracts'
import { Ellipsis, LayoutList, Undo2 } from 'lucide-react'
import { Fragment, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Hint } from '@/components/hint'
import { Button, buttonVariants } from '@/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { GHOST_ICON_AT_END } from '@/lib/ghost-edge'
import type { OwnerState } from '../../../shared/api'
import { headerCopy } from '../copy/board/header'
import { useCopy } from '../lib/language'
import { fitHeader, type HeaderFit } from './header-fit'

export interface HeaderAction {
  key: string
  label: string
  icon: ReactNode
  disabled?: boolean
  pressed?: boolean
  plain?: boolean
  note?: string
  onClick: () => void
  testId: string
}

const COUNT_CLASS = 'shrink-0 text-muted-foreground text-sm tabular-nums'

export function BoardTitle() {
  const copy = useCopy(headerCopy)

  return (
    <span className="flex shrink-0 items-center gap-2 font-medium text-sm">
      <LayoutList className="size-4 text-muted-foreground" />
      {copy.storyboard}
    </span>
  )
}

const ROOMY: HeaderFit = { counts: true, labels: Number.POSITIVE_INFINITY, inline: Number.POSITIVE_INFINITY }

function useHeaderFit(signature: string, menu: boolean) {
  const header = useRef<HTMLElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<HeaderFit>(ROOMY)
  useLayoutEffect(() => {
    const bar = header.current
    const pieces = measure.current
    if (!bar || !pieces || !signature) return
    const decide = () => {
      const style = getComputedStyle(bar)
      const room = bar.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
      const widths = (name: string) =>
        [...pieces.querySelectorAll(`[data-fit="${name}"]`)].map((piece) => piece.getBoundingClientRect().width)
      const next = fitHeader(room, {
        title: widths('title')[0] ?? 0,
        counts: widths('counts')[0] ?? 0,
        fixed: widths('fixed'),
        actions: widths('action'),
        icon: widths('icon')[0] ?? 0,
        menu,
      })
      setFit((now) =>
        now.counts === next.counts && now.labels === next.labels && now.inline === next.inline ? now : next,
      )
    }
    decide()
    const observer = new ResizeObserver(decide)
    observer.observe(bar)
    observer.observe(pieces)
    return () => observer.disconnect()
  }, [signature, menu])
  return { header, measure, fit }
}

function ActionButton({ action, primary, label }: { action: HeaderAction; primary: boolean; label: boolean }) {
  const button = (
    <Button
      variant={primary ? 'default' : 'outline'}
      size={label ? 'sm' : 'icon-sm'}
      disabled={action.disabled}
      onClick={action.onClick}
      aria-label={label ? undefined : action.label}
      aria-pressed={action.pressed}
      data-pressed={action.pressed || undefined}
      data-testid={action.testId}
    >
      {action.icon}
      {label ? <span className="tabular-nums">{action.label}</span> : null}
    </Button>
  )
  return label ? button : <Hint label={action.label}>{button}</Hint>
}

export function BoardHeader({
  counts,
  actions,
  menu = [],
  owner,
  disabled,
  onUndo,
}: {
  counts: string
  actions: readonly HeaderAction[]
  menu?: readonly HeaderAction[]
  owner: OwnerState
  disabled: boolean
  onUndo: () => void
}) {
  const copy = useCopy(headerCopy)

  const { header, measure, fit } = useHeaderFit(
    JSON.stringify([counts, actions.map((action) => action.label), menu.length]),
    menu.length > 0,
  )
  const folded = actions.slice(fit.inline)
  const more = [...folded, ...menu]
  return (
    <header
      ref={header}
      className="relative flex h-12 shrink-0 items-center gap-1.5 overflow-hidden border-b px-4"
      data-testid="board-header"
      data-labels={fit.labels}
    >
      <BoardTitle />
      {fit.counts ? <span className={COUNT_CLASS}>{counts}</span> : null}
      <div className="ms-auto flex shrink-0 items-center gap-1.5">
        {actions.slice(0, fit.inline).map((action, index) => (
          <ActionButton
            key={action.key}
            action={action}
            primary={index === 0 && !action.disabled && !action.plain}
            label={index < fit.labels}
          />
        ))}
        {more.length ? (
          <Menu>
            <Hint label={copy.more(more.map((action) => action.label).join(listSeparator()))}>
              <MenuTrigger
                render={
                  <Button variant="outline" size="icon-sm" aria-label={copy.moreActions} data-testid="header-more" />
                }
              >
                <Ellipsis />
              </MenuTrigger>
            </Hint>
            <MenuPopup align="end" className="w-48">
              {more.map((action, index) => (
                <Fragment key={action.key}>
                  {index === folded.length && index > 0 ? <MenuSeparator /> : null}
                  <MenuItem disabled={action.disabled} onClick={action.onClick} data-testid={`${action.testId}-menu`}>
                    {action.icon}
                    {action.label}
                    {action.note ? <span className="ms-auto text-muted-foreground text-xs">{action.note}</span> : null}
                  </MenuItem>
                </Fragment>
              ))}
            </MenuPopup>
          </Menu>
        ) : null}
        <Hint label={owner.undo ? copy.undoWhat(owner.undo.label) : copy.nothingToUndo}>
          <Button
            variant="ghost"
            size="icon-sm"
            className={GHOST_ICON_AT_END}
            disabled={disabled || !owner.undo}
            onClick={onUndo}
            aria-label={copy.undo}
            data-testid="undo"
          >
            <Undo2 />
          </Button>
        </Hint>
      </div>
      <div aria-hidden="true" className="pointer-events-none invisible absolute top-0 left-0 h-0 overflow-hidden">
        <div ref={measure} className="flex w-max items-center">
          <span data-fit="title">
            <BoardTitle />
          </span>
          <span className={COUNT_CLASS} data-fit="counts">
            {counts}
          </span>
          {actions.map((action) => (
            <span key={action.key} className={buttonVariants({ variant: 'outline', size: 'sm' })} data-fit="action">
              {action.icon}
              <span className="tabular-nums">{action.label}</span>
            </span>
          ))}
          <span className={buttonVariants({ variant: 'outline', size: 'icon-sm' })} data-fit="icon">
            <Undo2 />
          </span>
        </div>
      </div>
    </header>
  )
}
