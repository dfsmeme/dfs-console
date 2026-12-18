import { listSeparator } from '@dfs/contracts'
import { BOARD_TOOL } from '@dfs/ui/components/board-tools'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuCheckboxItem, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'
import { Hint } from '@/components/hint'
import { headerActionsCopy } from '../copy/editor/header-actions'

interface ActionBase {
  id: string
  rank: number
  icon: ReactNode
  label: string
  menuLabel?: string
  trail?: ReactNode
  hint: string
  ariaLabel: string
  testId: string
}

export type HeaderAction = ActionBase &
  (
    | { kind: 'toggle'; pressed: boolean; onPressedChange: (pressed: boolean) => void }
    | { kind: 'button'; onClick: () => void; active?: boolean }
  )

const PRESSED = 'data-pressed:bg-muted dark:data-pressed:bg-muted'

export function ActionButton({
  action,
  labeled,
  fit,
}: {
  action: HeaderAction
  labeled: boolean
  fit?: 'action-label' | 'action-icon'
}) {
  const live = fit === undefined
  const content = (
    <>
      {action.icon}
      {labeled ? <span className="tabular-nums">{action.label}</span> : null}
      {labeled ? action.trail : null}
    </>
  )
  const shared = {
    'aria-label': action.ariaLabel,
    'data-testid': live ? action.testId : undefined,
    'data-fit': fit,
    'data-fit-id': fit ? action.id : undefined,
    tabIndex: live ? undefined : -1,
  }
  const element =
    action.kind === 'toggle' ? (
      <Toggle
        size="sm"
        className={cn(labeled ? BOARD_TOOL : 'px-0', PRESSED)}
        pressed={action.pressed}
        onPressedChange={live ? action.onPressedChange : undefined}
        {...shared}
      >
        {content}
      </Toggle>
    ) : (
      <Button
        variant="ghost"
        size={labeled ? 'sm' : 'icon-sm'}
        className={labeled ? BOARD_TOOL : undefined}
        onClick={live ? action.onClick : undefined}
        data-active={action.active ? '' : undefined}
        {...shared}
      >
        {content}
      </Button>
    )
  return live ? <Hint label={labeled && action.hint === action.label ? null : action.hint}>{element}</Hint> : element
}

export function MoreButtonCopy() {
  return (
    <Button variant="ghost" size="icon-sm" tabIndex={-1} data-fit="more">
      <Ellipsis />
    </Button>
  )
}

export function MoreMenu({ actions }: { actions: readonly HeaderAction[] }) {
  const copy = useCopy(headerActionsCopy)

  const names = actions.map((action) => action.menuLabel ?? action.label).join(listSeparator())
  return (
    <Menu>
      <Hint label={copy.more(names)}>
        <MenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={copy.more(names)} data-testid="header-more" />}
        >
          <Ellipsis />
        </MenuTrigger>
      </Hint>
      <MenuPopup align="end" className="w-56">
        {actions.map((action) =>
          action.kind === 'toggle' ? (
            <MenuCheckboxItem
              key={action.id}
              checked={action.pressed}
              onCheckedChange={action.onPressedChange}
              title={action.hint === (action.menuLabel ?? action.label) ? undefined : action.hint}
              data-testid={`${action.testId}-menu`}
            >
              <span className="flex min-w-0 items-center gap-2">
                {action.icon}
                <span className="truncate">{action.menuLabel ?? action.label}</span>
              </span>
            </MenuCheckboxItem>
          ) : (
            <MenuItem
              key={action.id}
              onClick={action.onClick}
              title={action.hint === (action.menuLabel ?? action.label) ? undefined : action.hint}
              data-testid={`${action.testId}-menu`}
            >
              {action.icon}
              <span className="truncate tabular-nums">{action.menuLabel ?? action.label}</span>
            </MenuItem>
          ),
        )}
      </MenuPopup>
    </Menu>
  )
}
