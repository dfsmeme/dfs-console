import { MessageSquarePlus, X } from 'lucide-react'
import { trayCopy } from '../copy/components/comment-tray'
import type { Comment } from '../lib/kept-comments'
import { useCopy } from '../lib/language'
import { Button } from './ui/button'

export function CommentTray({
  comments,
  where,
  composing,
  onRemove,
  onOpen,
  onSend,
}: {
  comments: readonly Comment[]
  where: (targets: readonly string[]) => string
  composing: boolean
  onRemove: (id: number) => void
  onOpen: (id: string) => void
  onSend: () => void
}) {
  const copy = useCopy(trayCopy)

  if (comments.length === 0) return null
  return (
    <footer
      className="z-30 flex max-h-40 shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-t bg-background px-4 pt-2 pb-[calc(--spacing(2)+var(--host-inset-bottom,0px))]"
      data-testid="tray"
    >
      {comments.map((comment, index) => (
        <span
          key={comment.id}
          className="flex min-w-0 max-w-full items-center gap-1 rounded-lg border px-2 py-1 text-sm"
        >
          <button
            type="button"
            className="min-w-0 cursor-pointer truncate text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => comment.targets[0] && onOpen(comment.targets[0])}
          >
            <span className="me-1.5 text-muted-foreground text-xs tabular-nums">{index + 1}</span>
            {comment.text}
            <span className="ms-1.5 text-muted-foreground text-xs">
              {where(comment.targets)}
              {comment.effect ? copy.referenceName(comment.effect.name) : ''}
            </span>
          </button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={copy.removeAt(index + 1)}
            onClick={() => onRemove(comment.id)}
          >
            <X />
          </Button>
        </span>
      ))}
      <Button className="ms-auto" size="sm" disabled={composing} onClick={onSend} data-testid="tray-send">
        <MessageSquarePlus />
        {copy.fillPrefix}
        {comments.length} {copy.fillSuffix}
      </Button>
    </footer>
  )
}
