import { cn } from '@dfs/ui/lib/utils'

export function KeptTail({
  parts: [head, tail],
  title,
  className,
}: {
  parts: [string, string]
  title: string
  className?: string
}) {
  if (!tail)
    return (
      <span className={cn('min-w-0 truncate', className)} title={title}>
        {head}
      </span>
    )
  return (
    <span className={cn('relative flex min-w-0', className)} title={title}>
      <span className="sr-only">{`${head}${tail}`}</span>
      <span className="min-w-0 truncate" aria-hidden="true">
        {head}
      </span>
      <span className="max-w-[80%] shrink-0 truncate whitespace-pre" aria-hidden="true">
        {tail}
      </span>
    </span>
  )
}
