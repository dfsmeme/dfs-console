import { Button } from '@dfs/ui/components/ui/button'
import { FrameTitle } from '@dfs/ui/components/ui/frame'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronFirst, ChevronLeft, ChevronRight, Pause, Play, Repeat, X } from 'lucide-react'
import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Hint } from '@/components/hint'
import { MEDIA_BAR_CLASS, MediaBar } from '@/components/media-bar'
import { SectionBody, SectionFrame, SectionHeader } from '@/components/section-frame'
import { clockSeconds } from '@/editor/timecode'
import { playFailureText } from '@/lib/failure'
import { ICON_SM_GHOST_AT_START, ICON_XS_GHOST_AT_END } from '@/lib/ghost-edge'
import { soloPreviewCopy } from '../copy/solo/solo-preview'
import {
  hullOf,
  loopTarget,
  percentOf,
  rangeMarks,
  rangesText,
  startOf,
  stepTime,
  timeAt,
  type UsedRange,
  usedMarkLabel,
} from './solo'

export type SoloKind = 'video' | 'audio' | 'image'

export interface SoloMedia {
  kind: SoloKind
  url: string | null
  waiting: string | null
}

export interface SoloPreviewProps {
  title: string
  media: SoloMedia
  ranges: readonly UsedRange[]
  rangesLabel: string
  fps: number
  length?: number | null
  onClose?: () => void
}

function ImageSolo({ url, title }: { url: string; title: string }) {
  return (
    <img
      src={url}
      alt={title}
      className="max-h-[50cqh] w-full rounded-lg bg-black object-contain"
      data-testid="solo-image"
    />
  )
}

function TimeSolo({
  media,
  ranges,
  fps,
  rangesLabel,
  length = null,
}: Omit<SoloPreviewProps, 'title' | 'onClose'> & { url: string }) {
  const copy = useCopy(soloPreviewCopy)

  const element = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  const [played, setDuration] = useState<number | null>(null)
  const duration = length ?? played
  const [time, setTime] = useState(startOf(ranges))
  const [playing, setPlaying] = useState(false)
  const [looping, setLooping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loop = looping ? hullOf(ranges) : null
  const loopRef = useRef(loop)
  loopRef.current = loop
  const started = useRef(false)

  const seek = useCallback((next: number) => {
    const target = element.current
    if (!target) return
    target.currentTime = next
    setTime(next)
  }, [])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const target = element.current
      if (target) {
        const jump = loopTarget(target.currentTime, loopRef.current)
        if (jump !== null) target.currentTime = jump
        setTime(target.currentTime)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const toggle = () => {
    const target = element.current
    if (!target) return
    if (target.paused) {
      const jump = loopTarget(target.currentTime, loopRef.current)
      if (jump !== null) target.currentTime = jump
      void target.play().catch((caught: Error) => setError(playFailureText(caught)))
    } else target.pause()
  }

  const step = (direction: 1 | -1) => {
    element.current?.pause()
    seek(stepTime(element.current?.currentTime ?? time, fps, direction, duration))
  }

  const scrubTo = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    seek(timeAt((event.clientX - rect.left) / Math.max(1, rect.width), duration))
  }

  const marks = ranges.flatMap((range) =>
    rangeMarks([range], duration).map((mark) => ({
      ...mark,
      key: `${mark.left}-${mark.width}`,
      highlighted: false,
      label: usedMarkLabel(range, fps),
    })),
  )
  const MediaTag = media.kind === 'video' ? 'video' : 'audio'
  return (
    <div className="flex flex-col gap-2" data-testid="solo-player">
      <MediaTag
        ref={element}
        src={media.url ?? undefined}
        preload="auto"
        playsInline
        className={cn(media.kind === 'video' ? 'max-h-[50cqh] w-full rounded-lg bg-black object-contain' : 'hidden')}
        onLoadedMetadata={(event) => {
          const target = event.currentTarget
          setDuration(Number.isFinite(target.duration) ? target.duration : null)
          if (started.current) return
          started.current = true
          target.currentTime = startOf(ranges)
          setTime(target.currentTime)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false)
          setTime(element.current?.currentTime ?? 0)
        }}
        onSeeked={(event) => setTime(event.currentTarget.currentTime)}
        onError={() => setError(copy.cantPlay)}
        data-testid="solo-media"
      >
        <track kind="captions" />
      </MediaTag>
      <div
        className={MEDIA_BAR_CLASS}
        role="slider"
        tabIndex={0}
        aria-label={copy.position}
        aria-valuemin={0}
        aria-valuemax={duration ?? 0}
        aria-valuenow={time}
        aria-valuetext={clockSeconds(time)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          element.current?.pause()
          scrubTo(event)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) scrubTo(event)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') step(-1)
          else if (event.key === 'ArrowRight') step(1)
          else return
          event.preventDefault()
          event.stopPropagation()
        }}
        data-testid="solo-scrubber"
      >
        <MediaBar percent={percentOf(time, duration)} marks={marks} />
      </div>
      <div className={cn('flex flex-wrap items-center gap-0.5', ICON_SM_GHOST_AT_START)}>
        <Hint label={copy.prevFrame}>
          <Button variant="ghost" size="icon-sm" aria-label={copy.prevFrame} onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
        </Hint>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={playing ? copy.pause : copy.play}
          onClick={toggle}
          data-testid="solo-play"
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <Hint label={copy.nextFrame}>
          <Button variant="ghost" size="icon-sm" aria-label={copy.nextFrame} onClick={() => step(1)}>
            <ChevronRight />
          </Button>
        </Hint>
        <Hint label={ranges.length ? copy.toUsedStart : copy.unknownRange}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copy.toUsedStart}
            onClick={() => seek(startOf(ranges))}
            disabled={!ranges.length}
          >
            <ChevronFirst />
          </Button>
        </Hint>
        <Hint label={ranges.length ? null : copy.unknownRange}>
          <Toggle
            variant="outline"
            size="sm"
            className="ms-1"
            pressed={looping}
            disabled={!ranges.length}
            onPressedChange={setLooping}
            data-testid="solo-loop"
          >
            <Repeat />
            {looping ? copy.stopLoop : copy.loopUsed}
          </Toggle>
        </Hint>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums" data-testid="solo-time">
          {clockSeconds(time)}
          {duration !== null ? ` / ${clockSeconds(duration)}` : ''}
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {ranges.length ? copy.rangesText(rangesLabel, rangesText(ranges, fps)) : copy.rangesUnknown(rangesLabel)}
      </p>
      {error ? <p className="text-xs text-destructive-foreground">{error}</p> : null}
    </div>
  )
}

export function SoloPreview(props: SoloPreviewProps) {
  const copy = useCopy(soloPreviewCopy)

  const { media, title, onClose } = props
  return (
    <SectionFrame aria-label={copy.solo} data-testid="solo-preview">
      <SectionHeader className="gap-2">
        <FrameTitle className="min-w-0 flex-1 truncate text-xs" title={title}>
          {copy.soloPrefix} {title}
        </FrameTitle>
        {onClose ? (
          <Hint label={copy.closeSolo}>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_XS_GHOST_AT_END}
              aria-label={copy.closeSolo}
              onClick={onClose}
            >
              <X />
            </Button>
          </Hint>
        ) : null}
      </SectionHeader>
      <SectionBody className="flex flex-col gap-2">
        {media.url ? (
          media.kind === 'image' ? (
            <ImageSolo url={media.url} title={title} />
          ) : (
            <TimeSolo key={media.url} {...props} url={media.url} />
          )
        ) : (
          <p className="text-xs text-muted-foreground">{media.waiting ?? copy.noFile}</p>
        )}
      </SectionBody>
    </SectionFrame>
  )
}
