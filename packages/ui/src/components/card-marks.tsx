import { Check, Star } from 'lucide-react'
import { libraryShellCopy } from '../copy/components/library'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'

export function PickMark({ picked, className }: { picked: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-pick-mark={picked ? 'on' : 'off'}
      className={cn(
        'flex size-5 items-center justify-center rounded-md border shadow-sm',
        picked ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/40 bg-background',
        className,
      )}
    >
      {picked ? <Check className="size-3.5" strokeWidth={3} /> : null}
    </span>
  )
}

export function FavoriteMark({ className }: { className?: string }) {
  const copy = useCopy(libraryShellCopy)
  return (
    <span role="img" aria-label={copy.favorited} title={copy.favorited} data-favorite-mark className="shrink-0">
      <Star className={cn('size-3.5 fill-current', className)} aria-hidden="true" />
    </span>
  )
}
