import { ChevronDown, Ellipsis, List, type LucideIcon, Search } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { boardToolsCopy } from '../copy/components/board-tools'
import { useWindowBar } from '../lib/host'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'
import { BoardDialog } from './board-dialog'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from './ui/menu'

export interface BoardAction {
  key: string
  label: string
  icon: ReactNode
  disabled?: boolean
  note?: string
  dot?: boolean
  onClick: () => void
  testId: string
}

export const BOARD_TOOL = 'gap-1 px-1.5 text-xs sm:text-xs'

export function BoardTitle({ icon, name }: { icon: ReactNode; name: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2 font-medium text-sm [&_svg]:size-4 [&_svg]:text-muted-foreground">
      {icon}
      {name}
    </span>
  )
}

export function MoreActions({
  actions,
  side = 'bottom',
  testId,
}: {
  actions: readonly BoardAction[]
  side?: 'top' | 'bottom'
  testId: string
}) {
  const copy = useCopy(boardToolsCopy)
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative"
            aria-label={copy.more}
            title={copy.more}
            data-testid={testId}
          />
        }
      >
        <Ellipsis />
        {actions.some((action) => action.dot) ? (
          <span className="absolute end-0.5 top-0.5 size-1.5 rounded-full bg-info" />
        ) : null}
      </MenuTrigger>
      <MenuPopup align="end" side={side}>
        {actions.map((action) => (
          <MenuItem
            key={action.key}
            disabled={action.disabled}
            title={action.note}
            onClick={action.onClick}
            data-testid={action.testId}
          >
            {action.icon}
            {action.label}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  )
}

export interface DirectoryItem {
  id: string
  code: string
  text: string
  time?: string
}

export interface BoardDirectory {
  label: string
  title: string
  items: readonly DirectoryItem[]
  onOpen: (id: string) => void
}

export interface BoardFind {
  placeholder: string
  empty: string
  search: (query: string) => readonly DirectoryItem[]
  onOpen: (id: string) => void
}

function Entries({ items, onOpen }: { items: readonly DirectoryItem[]; onOpen: (id: string) => void }) {
  return items.map((item) => (
    <Button
      className="w-full shrink-0 justify-start"
      key={item.id}
      variant="ghost"
      onClick={() => onOpen(item.id)}
      data-testid="directory-item"
    >
      <span className="text-xs tabular-nums">{item.code}</span>
      <span className="min-w-0 flex-1 truncate text-start">{item.text}</span>
      {item.time ? <span className="text-muted-foreground text-xs tabular-nums">{item.time}</span> : null}
    </Button>
  ))
}

function FindPart({ find, onOpen }: { find: BoardFind; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const results = find.search(query)
  return (
    <>
      <div className="p-3">
        <Input
          autoFocus
          placeholder={find.placeholder}
          aria-label={find.placeholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && results[0]) onOpen(results[0].id)
          }}
          data-testid="find-query"
        />
      </div>
      <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2">
        {results.length ? (
          <Entries items={results} onOpen={onOpen} />
        ) : (
          <span className="p-3 text-sm">{find.empty}</span>
        )}
      </div>
    </>
  )
}

export type FinderView = 'directory' | 'find'

export function BoardFinder({
  view,
  onClose,
  directory,
  find,
}: {
  view: FinderView | null
  onClose: () => void
  directory: Pick<BoardDirectory, 'title' | 'items' | 'onOpen'>
  find: BoardFind
}) {
  const copy = useCopy(boardToolsCopy)
  const go = (open: (id: string) => void) => (id: string) => {
    onClose()
    open(id)
  }
  return (
    <BoardDialog
      open={view !== null}
      title={view === 'find' ? copy.find : directory.title}
      width="sm"
      testId="directory"
      onClose={onClose}
      flush
    >
      {view === 'find' ? <FindPart find={find} onOpen={go(find.onOpen)} /> : null}
      {view === 'directory' ? (
        <div className="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2">
          <Entries items={directory.items} onOpen={go(directory.onOpen)} />
        </div>
      ) : null}
    </BoardDialog>
  )
}

export interface BoardMode<M extends string> {
  value: M
  label: string
  icon: LucideIcon
  testId: string
}

const FITS = {
  two: {
    directory: '@max-[232px]:hidden',
    icon: '',
    mode: '@max-[335px]:hidden',
    find: '@max-[370px]:hidden',
    counts: '@max-[448px]:hidden @max-[700px]/board:hidden',
    pad: 'px-2',
  },
  four: {
    directory: '@max-[290px]:hidden',
    icon: '@min-[340px]:@max-[540px]:hidden',
    mode: '@max-[340px]:hidden',
    find: '@max-[440px]:hidden',
    counts: '@max-[660px]:hidden',
    pad: 'px-2 @max-[200px]:px-1.5',
  },
} as const

export function BoardTools<M extends string>({
  directory,
  counts,
  find,
  modes,
  mode,
  onMode,
  actions,
}: {
  directory: BoardDirectory
  counts: string
  find: BoardFind
  modes: readonly BoardMode<M>[]
  mode: M
  onMode: (mode: M) => void
  actions: readonly BoardAction[]
}) {
  const copy = useCopy(boardToolsCopy)
  const bar = useWindowBar()
  const [dialog, setDialog] = useState<FinderView | null>(null)
  const empty = directory.items.length === 0
  const fit = modes.length > 2 ? FITS.four : FITS.two
  return (
    <header
      className="@container flex h-12 shrink-0 items-center justify-end gap-1 px-2"
      style={bar ? { height: bar.height, paddingInlineStart: bar.left, paddingInlineEnd: bar.right } : undefined}
      data-testid="board-header"
    >
      <Button
        size="sm"
        variant="ghost"
        className={BOARD_TOOL}
        disabled={empty}
        onClick={() => setDialog('directory')}
        aria-label={directory.label}
        title={directory.label}
        data-testid="directory-open"
      >
        <List />
        <span className={fit.directory}>{directory.label}</span>
        <ChevronDown className={cn('size-3', fit.directory)} />
      </Button>
      <span className={cn('me-1 truncate text-muted-foreground text-xs tabular-nums', fit.counts)}>{counts}</span>
      <Button
        size="sm"
        className={BOARD_TOOL}
        variant="ghost"
        disabled={empty}
        onClick={() => setDialog('find')}
        aria-label={copy.find}
        title={copy.find}
        data-testid="find"
      >
        <Search />
        <span className={fit.find}>{copy.find}</span>
      </Button>
      <div className="flex shrink-0 rounded-lg bg-muted p-0.5">
        {modes.map(({ value, label, icon: Icon, testId }) => (
          <Button
            key={value}
            variant="ghost"
            size="xs"
            className={cn(fit.pad, value === mode ? 'bg-background font-semibold shadow-xs' : 'text-muted-foreground')}
            title={label}
            aria-label={label}
            aria-pressed={value === mode}
            disabled={empty}
            onClick={() => onMode(value)}
            data-testid={testId}
          >
            <Icon className={fit.icon} />
            <span className={fit.mode}>{label}</span>
          </Button>
        ))}
      </div>
      <MoreActions actions={actions} testId="board-more" />
      <BoardFinder view={dialog} onClose={() => setDialog(null)} directory={directory} find={find} />
    </header>
  )
}
