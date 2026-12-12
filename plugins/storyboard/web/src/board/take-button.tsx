import { type LineTake, segmentText, takeSeconds } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Headphones, Play } from 'lucide-react'
import { takeButtonCopy } from '../copy/board/take-button'

export function TakeButton({ take, name, onPlay }: { take: LineTake; name: string; onPlay: () => void }) {
  const copy = useCopy(takeButtonCopy)

  return (
    <button
      type="button"
      className="pointer-events-auto relative z-10 ms-1 inline-flex cursor-pointer items-center gap-0.5 rounded-sm px-0.5 align-baseline text-muted-foreground text-xs tabular-nums outline-none after:absolute after:-inset-y-1.5 after:-inset-x-0.5 after:content-[''] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={copy.playTake(name, segmentText(take))}
      title={copy.take(segmentText(take))}
      onClick={(event) => {
        event.stopPropagation()
        onPlay()
      }}
      data-testid="line-take"
    >
      <Play className="size-2.5 fill-current" aria-hidden="true" />
      {takeSeconds(take).toFixed(1)} {copy.secondsUnit}
    </button>
  )
}

export function ListenButton({ className, onListen }: { className?: string; onListen: () => void }) {
  const copy = useCopy(takeButtonCopy)

  return (
    <button
      type="button"
      className={cn(
        "pointer-events-auto relative z-10 flex w-fit cursor-pointer items-center gap-1 rounded-sm px-0.5 text-muted-foreground text-xs outline-none after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      onClick={(event) => {
        event.stopPropagation()
        onListen()
      }}
      data-testid="listen-takes"
    >
      <Headphones className="size-3" aria-hidden="true" />
      {copy.listen}
    </button>
  )
}
