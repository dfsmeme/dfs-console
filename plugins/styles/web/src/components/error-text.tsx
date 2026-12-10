import { ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import { cn } from '@/lib/utils'
import { errorParts } from '../../../shared/error-detail'
import { errorTextCopy } from '../copy/components/error-text'
import { useCopy } from '../lib/language'

export function ErrorDetail({ detail, className }: { detail: string; className?: string }) {
  const copy = useCopy(errorTextCopy)

  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span className={cn('block', className)} data-error-detail-block>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        data-error-detail-toggle
        onClick={() => setOpen(!open)}
        className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-sm align-top font-normal text-muted-foreground text-xs leading-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight aria-hidden="true" className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        {copy.details}
      </button>
      {open ? (
        <span
          id={id}
          data-error-detail
          className="mt-1.5 block max-h-48 select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted px-2 py-1.5 text-start font-mono font-normal text-muted-foreground text-xs leading-4"
        >
          {detail}
        </span>
      ) : null}
    </span>
  )
}

export function ErrorText({ text }: { text: string }) {
  const { message, detail } = errorParts(text)
  if (!detail) return message
  return (
    <span>
      {message}
      <ErrorDetail detail={detail} />
    </span>
  )
}
