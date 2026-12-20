import type { LucideIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { libraryShellCopy } from '../copy/components/library'
import { useCopy } from '../lib/language'
import { useRevealed } from '../lib/loading-delay'
import { cn } from '../lib/utils'
import { Spinner } from './ui/spinner'

export function LibraryNavItem({
  icon: Icon,
  mark,
  label,
  title,
  count,
  active,
  onSelect,
  attrs,
}: {
  icon?: LucideIcon
  mark?: ReactNode
  label: string
  title?: string
  count?: number | null
  active: boolean
  onSelect: () => void
  attrs?: Record<`data-${string}`, string>
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title ?? label}
      onClick={onSelect}
      {...attrs}
      className={cn(
        'flex h-8 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-start text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11',
        active && 'bg-accent font-medium hover:bg-accent',
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
        {Icon ? <Icon className="size-4" /> : mark}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count === undefined || count === null ? null : (
        <span className="shrink-0 font-normal text-muted-foreground text-xs tabular-nums">{count}</span>
      )}
    </button>
  )
}

export function LibraryNavGroup({
  title,
  action,
  children,
  testId,
}: {
  title?: string
  action?: ReactNode
  children: ReactNode
  testId: string
}) {
  return (
    <section className="flex min-w-0 flex-col gap-0.5" data-library-group={testId} aria-label={title}>
      {title ? (
        <div className="flex h-8 items-center ps-2.5 pe-1">
          <h2 className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function LibraryNavLoading() {
  return useRevealed() ? <Spinner className="ms-2.5 size-4" /> : null
}

export function foldedItems<T>(items: readonly T[], limit: number, isActive: (item: T) => boolean) {
  if (items.length <= limit + 1) return items
  const shown = items.slice(0, limit)
  const active = items.find(isActive)
  return active && !shown.includes(active) ? [...shown, active] : shown
}

export function LibraryNavFold<T>({
  items,
  limit,
  isActive,
  children,
}: {
  items: readonly T[]
  limit: number
  isActive: (item: T) => boolean
  children: (item: T) => ReactNode
}) {
  const copy = useCopy(libraryShellCopy)
  const [open, setOpen] = useState(false)
  const shown = open ? items : foldedItems(items, limit, isActive)
  const rest = items.length - shown.length
  return (
    <>
      {shown.map(children)}
      {rest > 0 || open ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full cursor-pointer items-center rounded-lg ps-9 text-start text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11"
          data-library-more
        >
          {open ? copy.less : copy.rest(rest)}
        </button>
      ) : null}
    </>
  )
}
