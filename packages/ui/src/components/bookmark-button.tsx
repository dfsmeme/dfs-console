import type { CitationSource } from '@dfs/contracts'
import { Bookmark } from 'lucide-react'
import type { ComponentProps } from 'react'
import { bookmarkButtonCopy } from '../copy/components/bookmark-button'
import { useBookmarks } from '../lib/bookmarks'
import { useCopy } from '../lib/language'
import { cn } from '../lib/utils'
import { Hint } from './hint'
import { ItemMenuEntry } from './item-menu'
import { Button } from './ui/button'

export function BookmarkButton({
  source,
  size = 'icon-sm',
  className,
}: {
  source: CitationSource
  size?: ComponentProps<typeof Button>['size']
  className?: string
}) {
  const copy = useCopy(bookmarkButtonCopy)
  const bookmarks = useBookmarks()
  if (!bookmarks) return null
  const on = bookmarks.has(source)
  const label = on ? copy.remove : copy.add
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size={size}
        className={cn('shrink-0', !on && 'text-muted-foreground', className)}
        aria-label={label}
        aria-pressed={on}
        onClick={() => bookmarks.toggle(source)}
        data-testid="bookmark"
      >
        <Bookmark className={cn(on && 'fill-current')} />
      </Button>
    </Hint>
  )
}

export function BookmarkMenuEntry({ source }: { source: CitationSource }) {
  const copy = useCopy(bookmarkButtonCopy)
  const bookmarks = useBookmarks()
  if (!bookmarks) return null
  return (
    <ItemMenuEntry
      icon={Bookmark}
      label={bookmarks.has(source) ? copy.remove : copy.add}
      action="bookmark"
      onRun={() => bookmarks.toggle(source)}
    />
  )
}
