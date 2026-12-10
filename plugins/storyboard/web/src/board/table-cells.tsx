import { localized } from '@dfs/contracts'
import { ChevronsDownUp, ChevronsUpDown, Ellipsis } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { tableCellsCopy } from '../copy/board/table-cells'
import { useCopy } from '../lib/language'
import { CELL_LABELS, CellEditor, type CellField, type Cells, isEditing } from './cell-edit'

export type PickEvent = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>

export function adding(event: PickEvent) {
  return event.ctrlKey || event.metaKey
}

export function modified(event: PickEvent) {
  return adding(event) || event.shiftKey
}

export const CLAMP_ATTR = 'data-clamp'

function clampOf(full: boolean, lines: 1 | 3) {
  if (full) return 'block'
  return lines === 1 ? 'block truncate' : 'line-clamp-3'
}

export function Clamped({
  full,
  lines = 3,
  className,
  children,
  testId,
}: {
  full: boolean
  lines?: 1 | 3
  className?: string
  children: ReactNode
  testId?: string
}) {
  return (
    <span
      className={cn(lines === 3 && 'whitespace-pre-line wrap-anywhere', clampOf(full, lines), className)}
      {...{ [CLAMP_ATTR]: '' }}
      data-testid={testId}
    >
      {children}
    </span>
  )
}

export function EditCell({
  id,
  field,
  value,
  version,
  cells,
  onPick,
  empty,
  fill = false,
  layered = false,
  className,
  children,
  testId,
}: {
  id: string
  field: CellField
  value: string
  version: number
  cells: Cells
  onPick: (event: PickEvent) => void
  empty: string | null
  fill?: boolean
  layered?: boolean
  className?: string
  children: ReactNode
  testId?: string
}) {
  const copy = useCopy(tableCellsCopy)

  if (isEditing(cells, id, field)) return <CellEditor cell={{ id, field }} cells={cells} target={{ value, version }} />
  const blank = !value
  if (blank && (cells.disabled || !empty)) return null
  const onClick = (event: MouseEvent) => {
    if (!cells.disabled && !modified(event)) cells.start({ id, field })
    onPick(event)
  }
  if (layered && !blank)
    return (
      <div
        className={cn('group relative z-10 -mx-1 min-w-0 rounded-md px-1', className)}
        data-testid={testId}
        data-cell={field}
      >
        <button
          type="button"
          className={cn(
            'absolute inset-0 cursor-text rounded-md outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
            cells.disabled && 'cursor-default',
          )}
          onClick={onClick}
          aria-label={copy.labelValue(localized(CELL_LABELS[field]), value)}
          data-testid={testId ? `${testId}-edit` : undefined}
        />
        <span className="pointer-events-none relative block">{children}</span>
      </div>
    )
  return (
    <button
      type="button"
      className={cn(
        'group relative z-10 -mx-1 min-w-0 cursor-text rounded-md px-1 text-start outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
        cells.disabled && 'cursor-default',
        blank && 'min-h-5',
        blank && fill && 'flex-1',
        className,
      )}
      onClick={onClick}
      aria-label={blank ? localized(CELL_LABELS[field]) : undefined}
      data-testid={testId}
      data-cell={field}
    >
      {blank ? (
        <span
          className="pointer-events-none absolute inset-x-1 top-0 truncate text-muted-foreground/72 italic opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          data-testid="cell-blank-label"
        >
          {empty}
        </span>
      ) : (
        children
      )}
    </button>
  )
}

export function RowMenuButton({
  label,
  onMenu,
}: {
  label: string
  onMenu: (element: Element, keyboard: boolean) => void
}) {
  return (
    <button
      type="button"
      className="absolute end-1 top-1 z-10 flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation()
        onMenu(event.currentTarget, event.detail === 0)
      }}
      data-testid="row-menu"
    >
      <Ellipsis className="size-4" aria-hidden="true" />
    </button>
  )
}

export function FullTextButton({ full, onToggle }: { full: boolean; onToggle: () => void }) {
  const copy = useCopy(tableCellsCopy)

  const label = full ? copy.collapse : copy.expand
  const Icon = full ? ChevronsDownUp : ChevronsUpDown
  return (
    <button
      type="button"
      className="absolute end-1 top-8 z-10 flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={label}
      aria-expanded={full}
      title={label}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      data-testid="row-full"
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  )
}
