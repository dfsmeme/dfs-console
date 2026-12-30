import { cn } from '@dfs/ui/lib/utils'

export function KeptTail({
  parts: [head, tail],
  title,
  className,
  twoLines = false,
}: {
  parts: [string, string]
  title: string
  className?: string
  twoLines?: boolean
}) {
  if (!tail)
    return (
      <span className={cn(twoLines ? 'line-clamp-2 h-10 wrap-anywhere' : 'min-w-0 truncate', className)} title={title}>
        {head}
      </span>
    )
  return (
    <span className={cn('relative flex min-w-0', twoLines && 'h-10 flex-wrap content-start', className)} title={title}>
      <span className="sr-only">{`${head}${tail}`}</span>
      <span className="min-w-0 truncate" aria-hidden="true">
        {head}
      </span>
      <span
        className={cn('shrink-0 truncate whitespace-pre [direction:rtl]', twoLines ? 'max-w-full' : 'max-w-[80%]')}
        aria-hidden="true"
      >
        <bdi dir="ltr">{tail}</bdi>
      </span>
    </span>
  )
}
