import { copyOf, mediaClock, segmentText, withDetail } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Button } from '@dfs/ui/components/ui/button'
import { Slider } from '@dfs/ui/components/ui/slider'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import {
  blurryInFullscreen,
  FULLSCREEN_BAR,
  FULLSCREEN_IDLE,
  FULLSCREEN_ROOT,
  isPlayKey,
  useFullscreen,
  useFullscreenKey,
  useIdle,
  useStageClick,
} from '@dfs/ui/lib/fullscreen'
import { GHOST_ICON_AT_START } from '@dfs/ui/lib/ghost-edge'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronFirst, Pause, Play, Repeat, Volume2, VolumeX } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Waveform } from '@/components/waveform'
import { useHostVisible } from '@/lib/host'
import type { PlaySegment } from '@/lib/view-state'
import { mediaPlayerCopy } from '../copy/library/media-player'
import {
  clampTime,
  clock,
  type FittedSegment,
  fitSegment,
  fractionOf,
  loopTarget,
  seekKeyTarget,
  timeAt,
} from './player-time'

const PLAY_ERROR = (): string => copyOf(mediaPlayerCopy).playFailed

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

function Scrubber({
  duration,
  time,
  tall,
  children,
  onSeek,
  onScrubStart,
  onToggle,
}: {
  duration: number | null
  time: number
  tall: boolean
  children?: ReactNode
  onSeek: (time: number) => void
  onScrubStart: () => void
  onToggle: () => void
}) {
  const copy = useCopy(mediaPlayerCopy)

  const scrubTo = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    onSeek(timeAt((event.clientX - box.left) / Math.max(1, box.width), duration))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === ' ') {
      event.preventDefault()
      onToggle()
      return
    }
    const next = seekKeyTarget(event.key, event.shiftKey, time, duration)
    if (next === null) return
    event.preventDefault()
    onScrubStart()
    onSeek(next)
  }
  const percent = fractionOf(time, duration) * 100
  return (
    <div
      className={cn(
        'group/scrub relative cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring',
        tall ? 'h-32 overflow-hidden rounded-md border bg-muted wide:h-36' : 'h-7 rounded-sm',
      )}
      role="slider"
      tabIndex={0}
      aria-label={copy.seek}
      aria-valuemin={0}
      aria-valuemax={duration ?? 0}
      aria-valuenow={time}
      aria-valuetext={clock(time)}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        onScrubStart()
        scrubTo(event)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) scrubTo(event)
      }}
      onKeyDown={onKeyDown}
      data-player-scrubber
    >
      {children}
      {tall ? (
        <span
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
          style={{ left: `${percent}%` }}
          data-player-playhead
        />
      ) : (
        <BarTrack percent={percent} />
      )}
    </div>
  )
}

function SegmentBand({ span, duration, tall }: { span: FittedSegment; duration: number | null; tall: boolean }) {
  if (span.outside || duration === null) return null
  const left = fractionOf(span.start, duration) * 100
  const width = fractionOf(span.end, duration) * 100 - left
  return (
    <span
      className={cn('pointer-events-none absolute rounded-sm bg-primary/24', tall ? 'inset-y-0' : 'inset-y-1')}
      style={{ left: `${left}%`, width: `${width}%`, minWidth: '0.375rem' }}
      data-player-segment-band
    />
  )
}

function SegmentRow({
  span,
  duration,
  looping,
  onLooping,
  onRestart,
}: {
  span: FittedSegment
  duration: number | null
  looping: boolean
  onLooping: (next: boolean) => void
  onRestart: () => void
}) {
  const copy = useCopy(mediaPlayerCopy)

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-player-segment>
      <span className="tabular-nums">{copyOf(mediaPlayerCopy).segment(segmentText(span))}</span>
      {span.outside && duration !== null ? (
        <span className="text-warning-foreground">{copyOf(mediaPlayerCopy).outside(mediaClock(duration))}</span>
      ) : (
        <>
          {span.cut && duration !== null ? (
            <span className="text-warning-foreground">{copyOf(mediaPlayerCopy).cut(mediaClock(duration))}</span>
          ) : null}
          <span className="ms-auto flex items-center gap-1">
            <Button variant="ghost" size="xs" onClick={onRestart}>
              {copy.segmentStart}
            </Button>
            <Toggle size="sm" variant="outline" pressed={looping} onPressedChange={onLooping} data-player-loop>
              <Repeat />
              {copy.loopSegment}
            </Toggle>
          </span>
        </>
      )}
    </div>
  )
}

function BarTrack({ percent }: { percent: number }) {
  return (
    <>
      <span className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-foreground/15 transition-[height] group-hover/scrub:h-1.5 group-active/scrub:h-1.5">
        <span className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${percent}%` }} data-player-played />
      </span>
      <span
        className="pointer-events-none absolute top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground transition-[width,height] group-hover/scrub:h-7 group-hover/scrub:w-[3px] group-active/scrub:h-7 group-active/scrub:w-[3px]"
        style={{ left: `${percent}%` }}
        data-player-playhead
      />
      <span
        className="pointer-events-none absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-background transition-[width,height] group-hover/scrub:size-3.5 group-active/scrub:size-3.5"
        style={{ left: `${percent}%` }}
      />
    </>
  )
}

function VolumeControl({
  volume,
  muted,
  onVolume,
  onMuted,
}: {
  volume: number
  muted: boolean
  onVolume: (next: number) => void
  onMuted: (next: boolean) => void
}) {
  const copy = useCopy(mediaPlayerCopy)

  const label = muted ? copy.unmute : copy.mute
  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger
          render={<Toggle size="sm" pressed={muted} onPressedChange={onMuted} aria-label={label} data-player-mute />}
        >
          {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
        </TooltipTrigger>
        <TooltipPopup>{label}</TooltipPopup>
      </Tooltip>
      <div className="w-20 px-1">
        <Slider
          min={0}
          max={1}
          step={0.05}
          value={volume}
          className="*:data-[slot=slider-control]:min-w-0"
          getAriaLabel={() => copy.volume}
          onValueChange={(next) => onVolume(Array.isArray(next) ? (next[0] ?? 0) : next)}
          data-player-volume
        />
      </div>
    </div>
  )
}

export function MediaPlayer({
  kind,
  src,
  title,
  poster,
  aspect,
  knownDuration,
  peaks,
  source,
  segment = null,
  originalWidth = null,
  actions,
}: {
  kind: 'video' | 'audio'
  src: string
  title: string
  poster?: string
  aspect: number | null
  knownDuration: number | null
  peaks: number[] | null
  source: string
  segment?: PlaySegment | null
  originalWidth?: number | null
  actions?: (view: { blurry: boolean }) => ReactNode
}) {
  const copy = useCopy(mediaPlayerCopy)

  const [element, setElement] = useState<HTMLMediaElement | null>(null)
  const [duration, setDuration] = useState<number | null>(knownDuration)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [looping, setLooping] = useState(true)
  const visible = useHostVisible()
  const span = segment ? fitSegment(segment, duration) : null
  const loop = span && !span.outside && looping ? span : null
  const last = useRef(0)
  const [shownWidth, setShownWidth] = useState<number | null>(null)
  const [shownSrc, setShownSrc] = useState(src)
  const resume = useRef<{ time: number; play: boolean } | null>(null)
  if (shownSrc !== src) {
    setShownSrc(src)
    resume.current = { time, play: playing }
  }
  const fullscreen = useFullscreen()
  const idle = useIdle(fullscreen)
  useFullscreenKey(fullscreen, kind === 'video' && visible)

  useTicker(element, playing, (now) => {
    const back = loopTarget(last.current, now, loop)
    if (back !== null && element) element.currentTime = back
    last.current = back ?? now
    setTime(back ?? now)
  })

  useEffect(() => {
    if (!segment || !element) return
    setLooping(true)
    const start = () => {
      element.currentTime = segment.start
      last.current = segment.start
      setTime(segment.start)
    }
    if (element.readyState >= 1) start()
    else element.addEventListener('loadedmetadata', start, { once: true })
    return () => element.removeEventListener('loadedmetadata', start)
  }, [segment, element])

  useEffect(() => {
    if (!visible) element?.pause()
  }, [visible, element])

  useEffect(() => {
    if (!element) return
    element.volume = volume
    element.muted = muted
  }, [element, volume, muted])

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
    void element.play().catch((caught: Error) => {
      if (caught.name !== 'AbortError') setError(withDetail(PLAY_ERROR(), caught.message))
    })
  }

  const scrubStart = () => element?.pause()
  const stageClick = useStageClick(toggle, fullscreen)

  const keys = useRef({ toggle, root: fullscreen.element })
  keys.current = { toggle, root: fullscreen.element }
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isPlayKey(event, keys.current.root)) return
      event.preventDefault()
      keys.current.toggle()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible])

  const mediaProps = {
    ref: setElement,
    src,
    preload: 'metadata',
    onLoadedMetadata: (event: { currentTarget: HTMLMediaElement }) => {
      const target = event.currentTarget
      setError(null)
      if (Number.isFinite(target.duration)) setDuration(target.duration)
      if (target instanceof HTMLVideoElement && target.videoWidth > 0) setShownWidth(target.videoWidth)
      const back = resume.current
      resume.current = null
      if (back) {
        target.currentTime = back.time
        last.current = back.time
        if (back.play) void target.play().catch(() => {})
      }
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
    'data-player': source,
  } as const

  return (
    <div
      ref={kind === 'video' ? fullscreen.ref : undefined}
      className={cn('flex flex-col gap-2', fullscreen.active && FULLSCREEN_ROOT, idle && FULLSCREEN_IDLE)}
      data-media-player={kind}
      data-fullscreen={fullscreen.active || undefined}
    >
      {kind === 'video' ? (
        <div
          className={cn(
            'relative w-full overflow-hidden bg-black',
            fullscreen.active ? 'absolute inset-0' : 'rounded-xl',
          )}
          style={fullscreen.active ? undefined : { aspectRatio: aspect ?? 16 / 9, maxHeight: 'max(12rem, 60vh)' }}
        >
          <video {...mediaProps} playsInline poster={poster} className="absolute inset-0 size-full object-contain">
            <track kind="captions" />
          </video>
          <button
            type="button"
            className="absolute inset-0 cursor-pointer outline-none"
            aria-label={playing ? copy.pauseName(title) : copy.playName(title)}
            onClick={stageClick}
            data-player-stage
          />
        </div>
      ) : null}
      <div
        className={cn(
          'flex flex-col gap-2',
          fullscreen.active && FULLSCREEN_BAR,
          idle && 'pointer-events-none opacity-0',
        )}
        data-fullscreen-bar={fullscreen.active || undefined}
      >
        {kind === 'video' ? (
          <Scrubber
            duration={duration}
            time={time}
            tall={false}
            onSeek={seekTo}
            onScrubStart={scrubStart}
            onToggle={toggle}
          >
            {span ? <SegmentBand span={span} duration={duration} tall={false} /> : null}
          </Scrubber>
        ) : (
          <>
            <audio {...mediaProps} className="hidden">
              <track kind="captions" />
            </audio>
            <Scrubber duration={duration} time={time} tall onSeek={seekTo} onScrubStart={scrubStart} onToggle={toggle}>
              {span ? <SegmentBand span={span} duration={duration} tall /> : null}
              {peaks ? (
                <div className="pointer-events-none absolute inset-x-2 inset-y-3">
                  <Waveform peaks={peaks} bars={160} progress={fractionOf(time, duration)} className="h-full" />
                </div>
              ) : null}
            </Scrubber>
          </>
        )}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          <div className={cn('flex items-center gap-0.5', GHOST_ICON_AT_START)}>
            <IconAction label={copy.toStart} disabled={!element} onClick={() => seekTo(0)}>
              <ChevronFirst />
            </IconAction>
            <IconAction
              label={playing ? copy.pause : copy.play}
              size="icon"
              disabled={!element}
              onClick={toggle}
              data-player-play
            >
              {playing ? <Pause /> : <Play />}
            </IconAction>
          </div>
          <span className="min-w-0 text-muted-foreground text-xs tabular-nums" data-player-time>
            {clock(time)}
            {duration !== null ? ` / ${clock(duration)}` : ''}
          </span>
          <div className="ms-auto flex items-center gap-1.5">
            <VolumeControl
              volume={volume}
              muted={muted}
              onVolume={(next) => {
                setVolume(next)
                if (next > 0) setMuted(false)
              }}
              onMuted={setMuted}
            />
            {actions?.({ blurry: blurryInFullscreen(fullscreen.active, shownWidth, originalWidth) })}
            {kind === 'video' ? <FullscreenButton fullscreen={fullscreen} disabled={!element} /> : null}
          </div>
        </div>
        {span ? (
          <SegmentRow
            span={span}
            duration={duration}
            looping={looping}
            onLooping={setLooping}
            onRestart={() => seekTo(span.start)}
          />
        ) : null}
        {error ? (
          <p className="text-destructive-foreground text-xs" data-player-error>
            <ErrorText text={error} />
          </p>
        ) : null}
      </div>
    </div>
  )
}
