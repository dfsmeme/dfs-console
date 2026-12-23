import { listSeparator } from '@dfs/contracts'
import { BOARD_TOOL } from '@dfs/ui/components/board-tools'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from '@dfs/ui/components/ui/menu'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Ellipsis, TriangleAlert } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Hint } from '@/components/hint'
import { TONE_TEXT } from '@/components/tone'
import { headerActionsCopy } from '../copy/editor/header-actions'

export interface HeaderHint {
  key: string
  text: string
  title: string
  testId: string
}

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
  place?: 'menu' | 'main'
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
        variant={action.place === 'main' ? 'outline' : 'ghost'}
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

function MoreMenuItem({ action }: { action: HeaderAction }) {
  const label = action.menuLabel ?? action.label
  const shared = {
    title: action.hint === label ? undefined : action.hint,
    'data-testid': `${action.testId}-menu`,
  }
  const content = (
    <>
      {action.icon}
      <span className="truncate tabular-nums">{label}</span>
    </>
  )
  if (action.kind === 'button')
    return (
      <MenuItem onClick={action.onClick} {...shared}>
        {content}
      </MenuItem>
    )
  return (
    <MenuCheckboxItem variant="switch" checked={action.pressed} onCheckedChange={action.onPressedChange} {...shared}>
      <span className="flex min-w-0 items-center gap-2 [&>svg]:-mx-0.5 [&>svg]:opacity-80">{content}</span>
    </MenuCheckboxItem>
  )
}

export function MoreMenu({
  groups,
  hints,
}: {
  groups: readonly (readonly HeaderAction[])[]
  hints: readonly HeaderHint[]
}) {
  const copy = useCopy(headerActionsCopy)

  const shown = groups.filter((group) => group.length > 0)
  const names = [
    ...hints.map((hint) => hint.text),
    ...shown.flat().map((action) => action.menuLabel ?? action.label),
  ].join(listSeparator())
  return (
    <Menu>
      <Hint label={copy.more(names)}>
        <MenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={copy.more(names)} data-testid="header-more" />}
        >
          <Ellipsis className={hints.length > 0 ? TONE_TEXT.warning : undefined} />
        </MenuTrigger>
      </Hint>
      <MenuPopup align="end" className="w-56">
        {hints.map((hint) => (
          <MenuGroup key={hint.key}>
            <MenuGroupLabel className={cn('flex gap-2', TONE_TEXT.warning)} data-testid={hint.testId}>
              <TriangleAlert className="size-4 shrink-0" />
              <span className="min-w-0 break-words">{hint.text}</span>
            </MenuGroupLabel>
          </MenuGroup>
        ))}
        {shown.map((group, index) => (
          <Fragment key={group[0]?.id}>
            {index > 0 || hints.length > 0 ? <MenuSeparator /> : null}
            {group.map((action) => (
              <MoreMenuItem key={action.id} action={action} />
            ))}
          </Fragment>
        ))}
      </MenuPopup>
    </Menu>
  )
}
