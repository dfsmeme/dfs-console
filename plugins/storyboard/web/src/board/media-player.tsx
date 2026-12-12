import { copyOf, mediaClock, segmentText } from '@dfs/contracts'
import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { Hint } from '@dfs/ui/components/hint'
import { Button } from '@dfs/ui/components/ui/button'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import {
  FULLSCREEN_BAR,
  FULLSCREEN_IDLE,
  FULLSCREEN_ROOT,
  type Fullscreen,
  useFullscreen,
  useFullscreenKey,
  useIdle,
  useStageClick,
} from '@dfs/ui/lib/fullscreen'
import { onHostHidden } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronFirst, Pause, Play, Repeat, StepBack, StepForward, UnfoldHorizontal } from 'lucide-react'
import {
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { mediaPlayerCopy } from '../copy/board/media-player'
import {
  clampTime,
  type FittedSegment,
  FRAME_SECONDS,
  fitSegment,
  fractionOf,
  loopTarget,
  pastRange,
  type ScrubRange,
  scrubRange,
  seekKeyTarget,
  timeAt,
} from './player-time'
import { needsSeek, SAME_SPOT_SECONDS } from './takes'
import { useWholeScrub } from './whole-scrub'

const PLAY_ERROR = (): string => copyOf(mediaPlayerCopy).playFailed

export interface PlayerHandle {
  toggle: () => void
  step: (frames: 1 | -1) => void
  pause: () => void
}

function useTicker(element: HTMLMediaElement | null, playing: boolean, onTick: (time: number) => void) {
  const tick = useRef(onTick)
  tick.current = onTick
  useEffect(() => {
    if (!playing || !element) return
    let frame = 0
    const run = () => {
      tick.current(element.currentTime)
      frame = requestAnimationFrame(run)
    }
    frame = requestAnimationFrame(run)
    return () => cancelAnimationFrame(frame)
  }, [element, playing])
}

function SegmentBand({ span, range }: { span: FittedSegment; range: ScrubRange }) {
  if (span.outside || range.to === null) return null
  const left = fractionOf(span.start, range) * 100
  const width = fractionOf(span.end, range) * 100 - left
  return (
    <span
      className="pointer-events-none absolute inset-y-0.5 rounded-sm bg-primary/32"
      style={{ left: `${left}%`, width: `${width}%`, minWidth: '0.375rem' }}
      data-testid="player-segment-band"
    />
  )
}

function Scrubber({
  range,
  time,
  span,
  onSeek,
  onScrubStart,
}: {
  range: ScrubRange
  time: number
  span: FittedSegment | null
  onSeek: (time: number) => void
  onScrubStart: () => void
}) {
  const copy = useCopy(mediaPlayerCopy)

  const scrubTo = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    onSeek(timeAt((event.clientX - box.left) / Math.max(1, box.width), range))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = seekKeyTarget(event.key, event.shiftKey, time, range)
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    onScrubStart()
    onSeek(next)
  }
  const percent = fractionOf(time, range) * 100
  return (
    <div
      className="relative h-7 min-w-0 flex-1 cursor-pointer touch-none rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      role="slider"
      tabIndex={0}
      aria-label={copy.position}
      aria-valuemin={range.from}
      aria-valuemax={range.to ?? range.from}
      aria-valuenow={time}
      aria-valuetext={mediaClock(time)}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        onScrubStart()
        scrubTo(event)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) scrubTo(event)
      }}
      onKeyDown={onKeyDown}
      data-testid="player-scrubber"
      data-from={range.from}
      data-to={range.to ?? undefined}
    >
      <span className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-foreground/15">
        <span className="absolute inset-y-0 left-0 bg-foreground/40" style={{ width: `${percent}%` }} />
      </span>
      {span ? <SegmentBand span={span} range={range} /> : null}
      <span
        className="pointer-events-none absolute top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
        style={{ left: `${percent}%` }}
      />
    </div>
  )
}

function atStop(now: number, stop: FittedSegment, edge: ScrubRange | null) {
  if (!edge) return now >= stop.end - SAME_SPOT_SECONDS
  return Math.abs(now - stop.end) < SAME_SPOT_SECONDS || (edge.to !== null && now >= edge.to - SAME_SPOT_SECONDS)
}

export function MediaPlayer({
  kind,
  src,
  title,
  poster,
  aspect,
  knownDuration,
  segment,
  cue = 0,
  loopAtStart = true,
  onEnd,
  handle,
  fullscreen: outer,
}: {
  kind: 'video' | 'audio'
  src: string
  title: string
  poster?: string
  aspect: number | null
  knownDuration: number | null
  segment: { start: number; end: number } | null
  cue?: number
  loopAtStart?: boolean
  onEnd?: () => boolean
  handle?: Ref<PlayerHandle>
  fullscreen?: Fullscreen
}) {
  const copy = useCopy(mediaPlayerCopy)

  const [element, setElement] = useState<HTMLMediaElement | null>(null)
  const [duration, setDuration] = useState<number | null>(knownDuration)
  const [shownSrc, setShownSrc] = useState(src)
  const [time, setTime] = useState(segment?.start ?? 0)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [looping, setLooping] = useState(loopAtStart)
  if (shownSrc !== src) {
    setShownSrc(src)
    setDuration(knownDuration)
  }
  const span = segment ? fitSegment(segment, duration) : null
  const loop = span && !span.outside && looping ? span : null
  const stopAt = span && !span.outside && !looping && onEnd ? span : null
  const [whole, setWhole] = useWholeScrub()
  const zoomable = span !== null && !span.outside
  const range = scrubRange(span, duration, whole)
  const edge = zoomable && !whole ? range : null
  const last = useRef(segment?.start ?? 0)
  const own = useFullscreen()
  const fullscreen = outer ?? own
  const idle = useIdle(fullscreen)
  useFullscreenKey(own, !outer && kind === 'video')

  useTicker(element, playing, (now) => {
    if (stopAt && element && last.current < stopAt.end && now >= stopAt.end) {
      last.current = now
      if (!onEnd?.()) {
        element.pause()
        element.currentTime = stopAt.end
        last.current = stopAt.end
        setTime(stopAt.end)
      }
      return
    }
    if (edge && element && pastRange(last.current, now, edge)) {
      if (looping && span) {
        element.currentTime = span.start
        last.current = span.start
        setTime(span.start)
        return
      }
      element.pause()
      element.currentTime = edge.to ?? now
      last.current = element.currentTime
      setTime(element.currentTime)
      return
    }
    const back = loopTarget(last.current, now, loop)
    if (back !== null && element) element.currentTime = back
    last.current = back ?? now
    setTime(back ?? now)
  })

  const from = segment?.start ?? 0
  const startedCue = useRef(cue)
  useEffect(() => {
    if (!element) return
    const start = () => {
      startedCue.current = cue
      if (needsSeek(element.currentTime, from)) element.currentTime = from
      last.current = from
      setTime(from)
      void element.play().catch(() => {})
    }
    if (element.readyState >= 1) start()
    else element.addEventListener('loadedmetadata', start, { once: true })
    return () => element.removeEventListener('loadedmetadata', start)
  }, [from, cue, element])

  useEffect(() => {
    if (!element) return
    const pause = () => element.pause()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') pause()
    }
    document.addEventListener('visibilitychange', onHidden)
    const stop = onHostHidden(pause)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      stop()
    }
  }, [element])

  const seekTo = (next: number) => {
    const target = clampTime(next, duration)
    last.current = target
    setTime(target)
    if (element) element.currentTime = target
  }

  const toggle = () => {
    if (!element) return
    if (!element.paused) {
      element.pause()
      return
    }
    if (stopAt && atStop(element.currentTime, stopAt, edge)) seekTo(stopAt.start)
    void element.play().catch((caught: Error) => {
      if (caught.name !== 'AbortError') setError(PLAY_ERROR())
    })
  }

  const step = (frames: 1 | -1) => {
    element?.pause()
    seekTo((element?.currentTime ?? time) + frames * FRAME_SECONDS)
  }

  const stageClick = useStageClick(toggle, fullscreen)

  useImperativeHandle(handle, () => ({ toggle, step, pause: () => element?.pause() }))

  const mediaProps = {
    ref: setElement,
    src,
    preload: 'metadata',
    onLoadedMetadata: (event: { currentTarget: HTMLMediaElement }) => {
      setError(null)
      if (Number.isFinite(event.currentTarget.duration)) setDuration(event.currentTarget.duration)
    },
    onPlay: () => setPlaying(true),
    onPause: (event: { currentTarget: HTMLMediaElement }) => {
      setPlaying(false)
      setTime(event.currentTarget.currentTime)
    },
    onSeeked: (event: { currentTarget: HTMLMediaElement }) => {
      if (event.currentTarget.paused) setTime(event.currentTarget.currentTime)
    },
    onEnded: (event: { currentTarget: HTMLMediaElement }) => {
      setPlaying(false)
      setTime(event.currentTarget.currentTime)
    },
    onError: () => setError(PLAY_ERROR()),
  } as const

  return (
    <div
      ref={outer || kind !== 'video' ? undefined : own.ref}
      className={cn(
        'flex flex-col gap-2',
        fullscreen.active && kind === 'video' && cn(FULLSCREEN_ROOT, 'size-full'),
        idle && FULLSCREEN_IDLE,
      )}
      data-testid="media-player"
      data-kind={kind}
      data-fullscreen={fullscreen.active || undefined}
    >
      {kind === 'video' ? (
        <div
          className={cn(
            'relative mx-auto w-full overflow-hidden bg-black',
            fullscreen.active ? 'absolute inset-0' : 'rounded-xl',
          )}
          style={
            fullscreen.active
              ? undefined
              : { aspectRatio: aspect ?? 16 / 9, maxHeight: 'max(12rem, calc(100dvh - 18rem))' }
          }
        >
          <video {...mediaProps} playsInline poster={poster} className="absolute inset-0 size-full object-contain">
            <track kind="captions" />
          </video>
          <button
            type="button"
            className="absolute inset-0 cursor-pointer outline-none"
            aria-label={playing ? copy.pauseTitle(title) : copy.playTitle(title)}
            onClick={stageClick}
            data-testid="player-stage"
          />
        </div>
      ) : (
        <audio {...mediaProps} className="hidden">
          <track kind="captions" />
        </audio>
      )}
      <div
        className={cn(
          'flex flex-col gap-2',
          fullscreen.active && kind === 'video' && FULLSCREEN_BAR,
          idle && 'pointer-events-none opacity-0',
        )}
        data-fullscreen-bar={fullscreen.active || undefined}
      >
        <div className="flex items-center gap-1.5">
          <Scrubber range={range} time={time} span={span} onSeek={seekTo} onScrubStart={() => element?.pause()} />
          {zoomable ? (
            <Hint label={whole ? copy.segmentOnly : copy.wholeBar}>
              <Toggle
                size="sm"
                variant="outline"
                pressed={whole}
                onPressedChange={setWhole}
                aria-label={copy.wholeBar}
                data-testid="player-whole"
              >
                <UnfoldHorizontal />
                {copy.whole}
              </Toggle>
            </Hint>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          <Hint label={span ? copy.toSegmentStart : copy.toStart}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={span ? copy.toSegmentStart : copy.toStart}
              onClick={() => seekTo(span?.start ?? 0)}
            >
              <ChevronFirst />
            </Button>
          </Hint>
          <Hint label={copy.prevFrameHint}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.prevFrame}
              onClick={() => step(-1)}
              data-testid="player-back"
            >
              <StepBack />
            </Button>
          </Hint>
          <Button
            variant="ghost"
            size="icon"
            aria-label={playing ? copy.pause : copy.play}
            onClick={toggle}
            data-testid="player-play"
          >
            {playing ? <Pause /> : <Play />}
          </Button>
          <Hint label={copy.nextFrameHint}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.nextFrame}
              onClick={() => step(1)}
              data-testid="player-next"
            >
              <StepForward />
            </Button>
          </Hint>
          <span className="min-w-0 text-muted-foreground text-xs tabular-nums" data-testid="player-time">
            {mediaClock(time)}
            {duration !== null ? ` / ${mediaClock(duration)}` : ''}
          </span>
          {span ? (
            <span className="ms-auto flex flex-wrap items-center gap-1.5 text-xs">
              <span className={cn('tabular-nums', span.outside && 'text-warning-foreground')}>
                {copy.segment} {segmentText(span)}
                {span.outside ? copy.beyond : ''}
              </span>
              {span.outside ? null : (
                <Toggle size="sm" variant="outline" pressed={looping} onPressedChange={setLooping}>
                  <Repeat />
                  {copy.loop}
                </Toggle>
              )}
            </span>
          ) : null}
          {kind === 'video' ? (
            <span className={cn('flex', !span && 'ms-auto')}>
              <FullscreenButton fullscreen={fullscreen} disabled={!element} />
            </span>
          ) : null}
        </div>
        {error ? <p className="text-destructive-foreground text-xs">{error}</p> : null}
      </div>
    </div>
  )
}
