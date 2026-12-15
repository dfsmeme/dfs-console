import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { Bookmark } from 'lucide-react'
import { itemsCopy } from '../../copy/components/items/items'
import { useCopy } from '../../lib/language'

export function BookmarkToggle({
  on,
  name,
  tabIndex,
  onToggle,
}: {
  on: boolean
  name: string
  tabIndex?: number
  onToggle: () => void
}) {
  const tx = useCopy(itemsCopy)
  const label = on ? tx.unbookmark : tx.bookmark
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      tabIndex={tabIndex}
      className={cn('shrink-0', on ? 'text-foreground' : 'text-muted-foreground')}
      aria-label={`${label} · ${name}`}
      aria-pressed={on}
      title={label}
      onClick={onToggle}
      data-item-bookmark
    >
      <Bookmark className={cn(on && 'fill-current')} />
    </Button>
  )
}
