import { Eye, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { pickedBarCopy } from '../copy/components/picked-bar'
import { useCopy } from '../lib/language'
import { PICKED_BAR_ATTR } from '../lib/scroller'
import { cn } from '../lib/utils'
import { Button } from './ui/button'

export function PickedBar({
  count,
  only,
  onOnly,
  onClear,
  children,
}: {
  count: string
  only: boolean
  onOnly: () => void
  onClear: () => void
  children: ReactNode
}) {
  const copy = useCopy(pickedBarCopy)

  return (
    <div
      className={cn(
        'pointer-events-none sticky bottom-0 z-20 w-full shrink-0 px-4 pb-[calc(--spacing(3)+var(--board-inset-bottom,0px))]',
      )}
    >
      <div
        className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-xl border bg-popover py-1.5 ps-3 pe-1.5 shadow-lg/5"
        data-testid="picked-bar"
        {...{ [PICKED_BAR_ATTR]: '' }}
      >
        <span className="me-1.5 text-sm tabular-nums">
          {copy.picked} {count}
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-pressed={only}
          data-pressed={only || undefined}
          onClick={onOnly}
          data-testid="picked-only"
        >
          <Eye />
          {copy.browse}
        </Button>
        {children}
        <Button variant="ghost" size="sm" onClick={onClear} data-testid="picked-clear">
          <X />
          {copy.clear}
        </Button>
      </div>
    </div>
  )
}
