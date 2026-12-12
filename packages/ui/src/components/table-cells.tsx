import { ChevronsDownUp, ChevronsUpDown, Ellipsis } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { tableCellsCopy } from '../copy/components/table-cells'
import { useCopy } from '../lib/language'
import { CLAMP_ATTR } from '../lib/row-fold'
import { cn } from '../lib/utils'

export type PickEvent = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>

export function adding(event: PickEvent) {
  return event.ctrlKey || event.metaKey
}

export function modified(event: PickEvent) {
  return adding(event) || event.shiftKey
}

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
