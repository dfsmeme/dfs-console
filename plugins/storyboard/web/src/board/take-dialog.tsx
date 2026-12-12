import { spanSeconds } from '@dfs/contracts'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { Hint } from '@dfs/ui/components/hint'
import { Button } from '@dfs/ui/components/ui/button'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronLeft, ChevronRight, ExternalLink, MessageSquarePlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { assetMediaUrl } from '@/lib/api'
import type { PanelView } from '../../../shared/api'
import { takeDialogCopy } from '../copy/board/take-dialog'
import { MediaPlayer, type PlayerHandle } from './media-player'
import { openPlay } from './play-material'
import {
  firstPlayable,
  missingTakesText,
  NO_TAKES,
  playableAfter,
  stopName,
  type TakeScope,
  type TakeStop,
  takeRequest,
  takeSpan,
  takeStops,
  takesTitle,
} from './takes'

function StopList({
  stops,
  at,
  onPick,
}: {
  stops: readonly TakeStop[]
  at: number | null
  onPick: (index: number) => void
}) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (at !== null) current.current?.scrollIntoView({ block: 'nearest' })
  }, [at])
  return (
    <ol className="flex max-h-64 min-h-0 flex-col gap-0.5 overflow-y-auto rounded-lg bg-muted/64 p-1 text-sm">
      {stops.map((stop, index) => (
        <li key={stop.key}>
          <button
            ref={index === at ? current : undefined}
            type="button"
            disabled={!stop.take}
            className={cn(
              'flex w-full min-w-0 cursor-pointer items-baseline gap-2 rounded-md px-2 py-1 text-start outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent',
              index === at && 'bg-background font-medium shadow-xs/5 hover:bg-background',
            )}
            aria-current={index === at || undefined}
            onClick={() => onPick(index)}
            data-testid="take-stop"
          >
            <span className="w-9 shrink-0 text-end text-muted-foreground text-xs tabular-nums">
              {stop.panelAt + 1}.{stop.lineAt + 1}
            </span>
            <span className={cn('min-w-0 flex-1 wrap-anywhere', !stop.take && 'text-muted-foreground')}>
              {stop.text}
            </span>
            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
              {stop.take ? spanSeconds(stop.take.end - stop.take.start) : NO_TAKES()}
            </span>
          </button>
        </li>
      ))}
    </ol>
  )
}

export function TakeDialog({
  panels,
  scope,
  onComment,
  onClose,
}: {
  panels: readonly PanelView[]
  scope: TakeScope
  onComment: (stop: TakeStop) => void
  onClose: () => void
}) {
  const copy = useCopy(takeDialogCopy)

  const stops = takeStops(panels, scope)
  const [at, setAt] = useState(() => firstPlayable(stops))
  const [cue, setCue] = useState(0)
  const player = useRef<PlayerHandle>(null)
  const stop = at === null ? null : (stops[at] ?? null)
  const take = stop?.take ?? null
  const list = scope.kind === 'panels'
  const playable = stops.filter((item) => item.take).length

  const jump = (index: number | null) => {
    if (index === null || !stops[index]?.take) return false
    setAt(index)
    setCue((now) => now + 1)
    return true
  }
  const go = (step: 1 | -1) => (at === null ? false : jump(playableAfter(stops, at, step)))
  const latest = useRef(go)
  latest.current = go

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (isEditableField(target) || target?.closest('[role="slider"],[data-slot="popover-popup"]')) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        latest.current(event.key === 'ArrowLeft' ? -1 : 1)
      } else if (event.key === ',' || event.key === '.') {
        event.preventDefault()
        player.current?.step(event.key === ',' ? -1 : 1)
      } else if (event.key === ' ' && !target?.closest('button')) {
        event.preventDefault()
        player.current?.toggle()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const missing = list ? missingTakesText(stops) : null
  return (
    <BoardDialog
      open
      onClose={onClose}
      width="md"
      testId="take-dialog"
      title={takesTitle(panels, scope, stops)}
      actions={
        <>
          {playable > 1 ? (
            <>
              <Hint label={copy.prevHint}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={copy.prev}
                  disabled={at === null || playableAfter(stops, at, -1) === null}
                  onClick={() => go(-1)}
                  data-testid="take-prev"
                >
                  <ChevronLeft />
                </Button>
              </Hint>
              <Hint label={copy.nextHint}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={copy.next}
                  disabled={at === null || playableAfter(stops, at, 1) === null}
                  onClick={() => go(1)}
                  data-testid="take-next"
                >
                  <ChevronRight />
                </Button>
              </Hint>
            </>
          ) : null}
          {stop && take ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  player.current?.pause()
                  onComment(stop)
                }}
                aria-label={copy.addNote}
                className="max-sm:px-1.5"
                data-testid="take-comment"
              >
                <MessageSquarePlus />
                <span className="max-sm:hidden">{copy.addNote}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  openPlay(takeRequest(take))
                  onClose()
                }}
                aria-label={copy.openInAssets}
                className="max-sm:px-1.5"
                data-testid="take-in-library"
              >
                <ExternalLink />
                <span className="max-sm:hidden">{copy.openInAssets}</span>
              </Button>
            </>
          ) : null}
        </>
      }
    >
      {stop && take ? (
        <>
          <MediaPlayer
            kind="audio"
            src={assetMediaUrl(take.assetId)}
            title={stopName(stop)}
            aspect={null}
            knownDuration={null}
            segment={take}
            cue={cue}
            loopAtStart={false}
            onEnd={() => go(1)}
            handle={player}
          />
          <div className="flex min-w-0 flex-col gap-0.5 text-sm" data-testid="take-current">
            <span className="text-muted-foreground text-xs tabular-nums">
              {list ? `${stopName(stop)} · ` : ''}
              {takeSpan(take)}
            </span>
            <span className="wrap-anywhere">{stop.text}</span>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground text-sm" data-testid="take-none">
          {NO_TAKES()}
        </p>
      )}
      {missing ? (
        <p className="text-muted-foreground text-xs" data-testid="take-missing">
          {missing}
        </p>
      ) : null}
      {list && stops.length > 1 ? <StopList stops={stops} at={at} onPick={jump} /> : null}
    </BoardDialog>
  )
}
