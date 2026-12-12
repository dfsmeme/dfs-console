import { ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import { failureDetailCopy } from '../copy/components/failure-detail'
import { failureOf } from '../lib/failure'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'

export function FailureDetail({ detail, className }: { detail: string | null; className?: string }) {
  const copy = useCopy(failureDetailCopy)

  const [open, setOpen] = useState(false)
  const id = useId()
  if (!detail) return null
  return (
    <span className={cn('block', className)} data-testid="failure-detail">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-sm align-top font-normal text-muted-foreground text-xs leading-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight aria-hidden="true" className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        {copy.details}
      </button>
      {open ? (
        <span
          id={id}
          className="mt-1.5 block max-h-48 select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted px-2 py-1.5 text-start font-mono font-normal text-muted-foreground text-xs leading-4"
        >
          {detail}
        </span>
      ) : null}
    </span>
  )
}

export function FailureText({
  message,
  fallback,
  className,
}: {
  message: string
  fallback: string
  className?: string
}) {
  const failure = failureOf(message, fallback)
  return (
    <div className={className}>
      <p>{failure.reason}</p>
      <FailureDetail detail={failure.detail} />
    </div>
  )
}
