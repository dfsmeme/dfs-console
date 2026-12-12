import { copyOf } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import { failureDetailCopy } from '../copy/components/failure-detail'

export function FailureDetail({
  detail,
  label = copyOf(failureDetailCopy).details,
  className,
  testId = 'failure-detail',
}: {
  detail: string | null
  label?: string
  className?: string
  testId?: string
}) {
  useCopy(failureDetailCopy)

  const [open, setOpen] = useState(false)
  const id = useId()
  if (!detail) return null
  return (
    <span className={cn('block', className)} data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-sm align-top font-normal text-muted-foreground text-xs leading-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        data-testid={`${testId}-toggle`}
      >
        <ChevronRight aria-hidden="true" className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        {label}
      </button>
      {open ? (
        <span
          id={id}
          className="mt-1.5 block max-h-48 select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted px-2 py-1.5 text-start font-mono font-normal text-muted-foreground text-xs leading-4"
          data-testid={`${testId}-body`}
        >
          {detail}
        </span>
      ) : null}
    </span>
  )
}
