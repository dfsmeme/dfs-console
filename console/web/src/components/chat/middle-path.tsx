import { pathParts } from '@/lib/path-parts'
import { cn } from '@/lib/utils'

export function MiddlePath({ path, className }: { path: string; className?: string }) {
  const { head, tail } = pathParts(path)
  return (
    <span className={cn('inline-flex min-w-0 max-w-full', className)} title={path}>
      {head ? <span className="min-w-0 truncate">{head}</span> : null}
      <span className="min-w-0 shrink-[0.001] truncate">{tail}</span>
    </span>
  )
}
