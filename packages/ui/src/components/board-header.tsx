import { listSeparator } from '@dfs/contracts'
import { Ellipsis, Undo2 } from 'lucide-react'
import { Fragment, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { boardHeaderCopy } from '../copy/components/board-header'
import { GHOST_ICON_AT_END } from '../lib/ghost-edge'
import { fitHeader, type HeaderFit } from '../lib/header-fit'
import { useCopy } from '../lib/language'
import { Hint } from './hint'
import { Button, buttonVariants } from './ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from './ui/menu'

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

export function BoardTitle({ icon, name }: { icon: ReactNode; name: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2 font-medium text-sm [&_svg]:size-4 [&_svg]:text-muted-foreground">
      {icon}
      {name}
    </span>
  )
}

const ROOMY: HeaderFit = { counts: true, labels: Number.POSITIVE_INFINITY, inline: Number.POSITIVE_INFINITY }

function useHeaderFit(signature: string, menu: boolean) {
  const header = useRef<HTMLElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const view = useRef<HTMLDivElement>(null)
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
        fixed: view.current ? [view.current.getBoundingClientRect().width] : [],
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
    if (view.current) observer.observe(view.current)
    return () => observer.disconnect()
  }, [signature, menu])
  return { header, measure, view, fit }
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
  title,
  counts,
  view,
  actions,
  menu = [],
  undo,
  disabled,
  onUndo,
}: {
  title: ReactNode
  counts: string
  view?: ReactNode
  actions: readonly HeaderAction[]
  menu?: readonly HeaderAction[]
  undo: { label: string } | null
  disabled: boolean
  onUndo: () => void
}) {
  const copy = useCopy(boardHeaderCopy)

  const {
    header,
    measure,
    view: viewBox,
    fit,
  } = useHeaderFit(
    JSON.stringify([counts, actions.map((action) => action.label), menu.length, Boolean(view)]),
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
      {title}
      {fit.counts ? <span className={COUNT_CLASS}>{counts}</span> : null}
      {view ? (
        <div ref={viewBox} className="flex shrink-0 items-center">
          {view}
        </div>
      ) : null}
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
        <Hint label={undo ? copy.undoWhat(undo.label) : copy.nothingToUndo}>
          <Button
            variant="ghost"
            size="icon-sm"
            className={GHOST_ICON_AT_END}
            disabled={disabled || !undo}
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
          <span data-fit="title">{title}</span>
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
