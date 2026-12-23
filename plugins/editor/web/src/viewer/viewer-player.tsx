import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { Button } from '@dfs/ui/components/ui/button'
import { Slider } from '@dfs/ui/components/ui/slider'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import {
  blurryInFullscreen,
  FULLSCREEN_BAR,
  FULLSCREEN_IDLE,
  FULLSCREEN_ROOT,
  type Fullscreen,
  useFullscreen,
  useFullscreenKey,
  useIdle,
  useStageClick,
} from '@dfs/ui/lib/fullscreen'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  ChevronFirst,
  ChevronLeft,
  ChevronRight,
  Expand,
  Pause,
  Play,
  Repeat,
  ScanEye,
  Shrink,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Hint } from '@/components/hint'
import { MEDIA_BAR_CLASS, MediaBar, type MediaBarMark, UsedBand, UsedMarkHint } from '@/components/media-bar'
import { TextWithPath } from '@/components/path-text'
import { clockSeconds } from '@/editor/timecode'
import { useElementSize } from '@/editor/use-element-size'
import { playFailureText } from '@/lib/failure'
import { ICON_SM_GHOST_AT_START } from '@/lib/ghost-edge'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import type { SourceRange } from '@/solo/solo'
import { clampTime, loopTarget, percentOf, stepTime, timeAt } from '@/solo/solo'
import { peakBetween, usePeaks } from '@/timeline/media'
import { PEAKS_PER_SECOND } from '../../../shared/api'
import { viewerPlayerCopy } from '../copy/viewer/viewer-player'
import { barMarks, imageZoomOf, type UseMarkRange, type ViewerKind } from './viewer'
import type { ViewerSource } from './viewer-media'

export interface SeekRequest {
  time: number
  nonce: number
}

export interface LoopChoice {
  key: string
  range: SourceRange
  label: string
}

const SHORTCUT_EXEMPT = 'input,textarea,select,button,a,[role="slider"],[role="menuitem"],[contenteditable="true"]'

function Waveform({ url, duration }: { url: string; duration: number | null }) {
  const ref = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(ref)
  const peaks = usePeaks(url)
  const path = useMemo(() => {
    if (!peaks || !duration || width <= 0 || height <= 0) return ''
    const middle = height / 2
    const reach = middle - 2
    const columns = Math.floor(width)
    const parts: string[] = []
    for (let x = 0; x < columns; x++) {
      const from = (x / columns) * duration
      const to = ((x + 1) / columns) * duration
      const amplitude = Math.max(0.5, Math.sqrt(peakBetween(peaks, PEAKS_PER_SECOND, from, to)) * reach)
      parts.push(`M${x + 0.5} ${(middle - amplitude).toFixed(1)}V${(middle + amplitude).toFixed(1)}`)
    }
    return parts.join('')
  }, [peaks, duration, width, height])
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0" aria-hidden="true">
      {path ? (
        <svg
          className="text-muted-foreground"
          width={width}
          height={height}
          aria-hidden="true"
          data-testid="viewer-waveform"
        >
          <path d={path} stroke="currentColor" strokeWidth={1} strokeOpacity={0.6} />
        </svg>
      ) : null}
    </div>
  )
}

function Scrubber({
  duration,
  time,
  marks,
  fps,
  tall,
  children,
  onSeek,
  onScrubStart,
}: {
  duration: number | null
  time: number
  marks: readonly UseMarkRange[]
  fps: number
  tall: boolean
  children?: ReactNode
  onSeek: (time: number) => void
  onScrubStart: () => void
}) {
  const copy = useCopy(viewerPlayerCopy)

  const scrubTo = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    onSeek(timeAt((event.clientX - rect.left) / Math.max(1, rect.width), duration))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 1 : 1 / Math.max(1, fps)
    const next =
      event.key === 'ArrowLeft'
        ? time - step
        : event.key === 'ArrowRight'
          ? time + step
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? (duration ?? time)
              : null
    if (next === null) return
    event.preventDefault()
    event.stopPropagation()
    onScrubStart()
    onSeek(clampTime(next, duration))
  }
  const percent = percentOf(time, duration)
  const bars = barMarks(marks, duration)
  return (
    <div
      className={
        tall
          ? 'relative h-full min-h-28 cursor-pointer touch-none overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring'
          : MEDIA_BAR_CLASS
      }
      role="slider"
      tabIndex={0}
      aria-label={copy.position}
      aria-valuemin={0}
      aria-valuemax={duration ?? 0}
      aria-valuenow={time}
      aria-valuetext={clockSeconds(time)}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        onScrubStart()
        scrubTo(event)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) scrubTo(event)
      }}
      onKeyDown={onKeyDown}
      data-testid="viewer-scrubber"
    >
      {children}
      {tall ? <WaveMarks marks={bars} percent={percent} /> : <MediaBar marks={bars} percent={percent} />}
    </div>
  )
}

function WaveMarks({ marks, percent }: { marks: readonly MediaBarMark[]; percent: number }) {
  return (
    <>
      {marks.map((mark) => (
        <UsedMarkHint key={mark.key} mark={mark}>
          <span
            className={cn(
              'absolute inset-y-0',
              mark.point ? 'min-w-0.5' : mark.highlighted ? 'z-[1] bg-used-range/20' : 'bg-used-range/10',
              mark.highlighted && 'z-[1]',
            )}
            style={{ left: `${mark.left}%`, width: `${mark.width}%` }}
            data-testid="viewer-use-mark"
            data-highlighted={mark.highlighted || undefined}
          >
            <UsedBand mark={mark} className={mark.point ? 'inset-0' : 'inset-x-0 bottom-1 h-2'} />
          </span>
        </UsedMarkHint>
      ))}
      <span
        className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
        style={{ left: `${percent}%` }}
        data-testid="viewer-playhead"
      />
    </>
  )
}

function ImageStage({
  url,
  title,
  zoomed,
  filled,
  onError,
  onWidth,
}: {
  url: string
  title: string
  zoomed: boolean
  filled: boolean
  onError: () => void
  onWidth: (width: number | null) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  if (!zoomed) {
    return (
      <img
        src={url}
        alt={title}
        className="absolute inset-0 size-full object-contain"
        draggable={false}
        onError={onError}
        onLoad={(event) => onWidth(event.currentTarget.naturalWidth || null)}
        data-testid="viewer-image"
      />
    )
  }
  return (
    <div
      ref={frame}
      className={cn(
        'cursor-grab overflow-auto overscroll-contain active:cursor-grabbing',
        filled && 'absolute inset-0 grid',
      )}
      style={
        filled
          ? { scrollbarColor: THEMED_SCROLLBAR }
          : { maxHeight: STAGE_MAX_HEIGHT, scrollbarColor: THEMED_SCROLLBAR }
      }
      onPointerDown={(event) => {
        if (event.pointerType !== 'mouse' || !frame.current) return
        drag.current = {
          x: event.clientX,
          y: event.clientY,
          left: frame.current.scrollLeft,
          top: frame.current.scrollTop,
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const start = drag.current
        if (!start || !frame.current) return
        frame.current.scrollLeft = start.left - (event.clientX - start.x)
        frame.current.scrollTop = start.top - (event.clientY - start.y)
      }}
      onPointerUp={() => {
        drag.current = null
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      data-testid="viewer-image-zoomed"
    >
      <img
        src={url}
        alt={title}
        className={cn('mx-auto block max-w-none select-none', filled && 'm-auto')}
        draggable={false}
        onError={onError}
        onLoad={(event) => onWidth(event.currentTarget.naturalWidth || null)}
        data-testid="viewer-image"
      />
    </div>
  )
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

export interface ViewerPlayerProps {
  kind: ViewerKind
  title: string
  source: ViewerSource
  aspect: number | null
  fps: number
  knownDuration: number | null
  marks: readonly UseMarkRange[]
  loop: LoopChoice | null
  loopCandidate: LoopChoice | null
  onLoop: (loop: LoopChoice | null) => void
  startOfHighlight: number | null
  seek: SeekRequest | null
  visible: boolean
  waveformUrl: string | null
  onOriginal: (original: boolean) => void
  positionRef?: { current: number }
  wholeFile?: boolean
  originalWidth?: number | null
}

export function ViewerPlayer(props: ViewerPlayerProps) {
  if (props.kind === 'image') return <ImagePlayer {...props} />
  return <TimePlayer {...props} />
}

const STAGE_MAX_HEIGHT = 'max(12rem, 62svh)'
const THEMED_SCROLLBAR = 'color-mix(in srgb, var(--muted-foreground) 55%, transparent) var(--background)'

function StageFrame({
  aspect,
  filled = false,
  children,
}: {
  aspect: number | 'content' | null
  filled?: boolean
  children: ReactNode
}) {
  const ratio = aspect === 'content' ? null : (aspect ?? 16 / 9)
  return (
    <div
      className={cn('relative mx-auto w-full overflow-hidden bg-black', filled ? 'absolute inset-0' : 'rounded-xl')}
      style={
        filled || ratio === null
          ? undefined
          : { aspectRatio: ratio, maxWidth: `calc(${STAGE_MAX_HEIGHT} * ${ratio.toFixed(4)})` }
      }
      data-testid="viewer-stage"
    >
      {children}
    </div>
  )
}

function FullscreenFrame({
  fullscreen,
  idle,
  stage,
  children,
}: {
  fullscreen: Fullscreen | null
  idle: boolean
  stage: ReactNode
  children: ReactNode
}) {
  const active = fullscreen?.active === true
  return (
    <div
      ref={fullscreen?.ref}
      className={cn('flex flex-col gap-2', active && FULLSCREEN_ROOT, idle && FULLSCREEN_IDLE)}
      data-testid="viewer-player"
      data-fullscreen={active || undefined}
    >
      {stage}
      <div
        className={cn('flex flex-col gap-2', active && FULLSCREEN_BAR, idle && 'pointer-events-none opacity-0')}
        data-fullscreen-bar={active || undefined}
      >
        {children}
      </div>
    </div>
  )
}

function SourceNote({ source, error }: { source: ViewerSource; error: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 text-[11px] leading-relaxed">
      {source.note ? (
        <p className={cn('text-muted-foreground', WRAP_AT_PUNCTUATION)}>
          <TextWithPath text={source.note} path={source.notePath} />
        </p>
      ) : null}
      {error ? (
        <p className="text-destructive-foreground" data-testid="viewer-media-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function OriginalToggle({
  source,
  blurry,
  onOriginal,
}: {
  source: ViewerSource
  blurry: boolean
  onOriginal: (original: boolean) => void
}) {
  const copy = useCopy(viewerPlayerCopy)

  return (
    <Hint label={source.canToggle ? null : (source.originalBlocked ?? copy.playingSource)}>
      <Toggle
        variant="outline"
        size="sm"
        pressed={source.original}
        disabled={!source.canToggle}
        onPressedChange={onOriginal}
        className="relative"
        data-testid="viewer-original"
      >
        <ScanEye />
        {source.original ? copy.viewingSource : copy.viewSource}
        {blurry && source.canToggle && !source.original ? (
          <span
            className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-info ring-2 ring-background"
            data-testid="viewer-original-dot"
          />
        ) : null}
      </Toggle>
    </Hint>
  )
}

function ImagePlayer({ title, source, aspect, onOriginal, visible, originalWidth = null }: ViewerPlayerProps) {
  const copy = useCopy(viewerPlayerCopy)

  const [zoomed, setZoomed] = useState(false)
  const [originalForZoom, setOriginalForZoom] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shownWidth, setShownWidth] = useState<number | null>(null)
  const fullscreen = useFullscreen()
  const idle = useIdle(fullscreen)
  useFullscreenKey(fullscreen, visible)
  const stageClick = useStageClick(() => {}, fullscreen)
  const zoom = imageZoomOf(source)
  const changeZoom = (next: boolean) => {
    setZoomed(next)
    if (next && zoom.switchesToOriginal) {
      setOriginalForZoom(true)
      onOriginal(true)
    } else if (!next && originalForZoom) {
      setOriginalForZoom(false)
      onOriginal(false)
    }
  }
  const changeOriginal = (next: boolean) => {
    setOriginalForZoom(false)
    onOriginal(next)
  }
  const { active } = fullscreen
  return (
    <FullscreenFrame
      fullscreen={fullscreen}
      idle={idle}
      stage={
        <StageFrame aspect={zoomed && source.url ? 'content' : aspect} filled={active}>
          {source.url ? (
            <ImageStage
              key={`${source.url}:${zoomed}`}
              url={source.url}
              title={title}
              zoomed={zoomed}
              filled={active}
              onError={() => setError(copy.cantShow)}
              onWidth={setShownWidth}
            />
          ) : (
            <p className="absolute inset-0 grid place-items-center p-4 text-center text-neutral-300 text-sm">
              {source.waiting ?? copy.noFile}
            </p>
          )}
          {source.url && !zoomed ? (
            <button
              type="button"
              className="absolute inset-0 cursor-default outline-none"
              aria-label={title}
              tabIndex={-1}
              onClick={stageClick}
              data-testid="viewer-image-stage"
            />
          ) : null}
        </StageFrame>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Hint label={zoomed ? null : zoom.hint}>
          <Toggle
            variant="outline"
            size="sm"
            pressed={zoomed}
            onPressedChange={changeZoom}
            disabled={!source.url}
            data-testid="viewer-zoom"
          >
            {zoomed ? <Shrink /> : <Expand />}
            {zoomed ? copy.fit : zoom.label}
          </Toggle>
        </Hint>
        <OriginalToggle
          source={source}
          blurry={blurryInFullscreen(active, shownWidth, originalWidth)}
          onOriginal={changeOriginal}
        />
        <div className="ms-auto">
          <FullscreenButton fullscreen={fullscreen} disabled={!source.url} />
        </div>
      </div>
      <SourceNote source={source} error={error} />
    </FullscreenFrame>
  )
}

function TimePlayer({
  kind,
  source,
  aspect,
  fps,
  knownDuration,
  marks,
  loop,
  loopCandidate,
  onLoop,
  startOfHighlight,
  seek,
  visible,
  waveformUrl,
  onOriginal,
  positionRef,
  wholeFile = false,
  originalWidth = null,
}: ViewerPlayerProps) {
  const copy = useCopy(viewerPlayerCopy)

  const [element, setElement] = useState<HTMLVideoElement | HTMLAudioElement | null>(null)
  const [duration, setDuration] = useState<number | null>(knownDuration)
  const [time, setTime] = useState(seek?.time ?? 0)
  const [playing, setPlaying] = useState(false)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const timeRef = useRef(time)
  timeRef.current = time
  if (positionRef) positionRef.current = time
  const loopRef = useRef(loop)
  loopRef.current = loop
  const total = knownDuration ?? duration
  const [shownWidth, setShownWidth] = useState<number | null>(null)
  const video = kind === 'video'
  const fullscreen = useFullscreen()
  const idle = useIdle(fullscreen)
  useFullscreenKey(fullscreen, visible && video)

  useTicker(element, playing, (current) => {
    const jump = loopTarget(current, loopRef.current?.range ?? null)
    if (jump !== null && element) element.currentTime = jump
    setTime(jump ?? current)
  })

  const seekTo = useCallback(
    (next: number) => {
      const target = clampTime(next, total)
      setTime(target)
      if (element) element.currentTime = target
    },
    [element, total],
  )

  const seekNonce = seek?.nonce ?? -1
  const seekTime = seek?.time ?? null
  useEffect(() => {
    if (seekNonce < 0 || seekTime === null) return
    setTime(seekTime)
    if (element && element.readyState >= 1) element.currentTime = seekTime
  }, [seekNonce, seekTime, element])

  useEffect(() => {
    if (!visible) element?.pause()
  }, [visible, element])

  useEffect(() => {
    if (!element) return
    element.volume = volume
    element.muted = muted
  }, [element, volume, muted])

  useEffect(() => {
    if (!scrubbing) return
    const stop = () => setScrubbing(false)
    window.addEventListener('pointerup', stop)
    window.addEventListener('keyup', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('keyup', stop)
    }
  }, [scrubbing])

  const toggle = () => {
    if (!element) return
    if (element.paused) {
      const jump = loopTarget(element.currentTime, loopRef.current?.range ?? null)
      if (jump !== null) element.currentTime = jump
      void element.play().catch((caught: Error) => {
        if (caught.name !== 'AbortError') setError(playFailureText(caught))
      })
    } else element.pause()
  }

  const step = (direction: 1 | -1) => {
    element?.pause()
    seekTo(stepTime(element?.currentTime ?? time, fps, direction, total))
  }

  const stageClick = useStageClick(toggle, fullscreen)

  const keys = useRef({ toggle, step, seekTo, time, root: fullscreen.element })
  keys.current = { toggle, step, seekTo, time, root: fullscreen.element }
  useEffect(() => {
    if (!visible) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const current = keys.current
      const exempt = target?.closest(SHORTCUT_EXEMPT)
      const ownButton = exempt?.tagName === 'BUTTON' && current.root?.contains(exempt) === true
      if (event.defaultPrevented || (exempt && !ownButton)) return
      if (event.key === ' ') {
        event.preventDefault()
        current.toggle()
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        const direction = event.key === 'ArrowLeft' ? -1 : 1
        if (event.shiftKey) current.seekTo(current.time + direction)
        else current.step(direction)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible])

  const MediaTag = kind === 'video' ? 'video' : 'audio'
  const media = source.url ? (
    <MediaTag
      ref={setElement}
      src={source.url}
      preload="auto"
      playsInline
      className={kind === 'video' ? 'absolute inset-0 size-full object-contain' : 'hidden'}
      onLoadedMetadata={(event) => {
        const target = event.currentTarget
        setError(null)
        setDuration(Number.isFinite(target.duration) ? target.duration : null)
        if (target instanceof HTMLVideoElement && target.videoWidth > 0) setShownWidth(target.videoWidth)
        target.currentTime = clampTime(timeRef.current, Number.isFinite(target.duration) ? target.duration : null)
      }}
      onPlay={() => setPlaying(true)}
      onPause={(event) => {
        setPlaying(false)
        setTime(event.currentTarget.currentTime)
      }}
      onSeeked={(event) => {
        if (!playing) setTime(event.currentTarget.currentTime)
      }}
      onEnded={() => setPlaying(false)}
      onError={() =>
        setError(
          source.original && !source.canToggle && source.compressed?.tone === 'warning'
            ? copy.codecUnsupported
            : copy.cantPlay,
        )
      }
      data-testid="viewer-media"
    >
      <track kind="captions" />
    </MediaTag>
  ) : null

  const waiting = source.url ? null : (source.waiting ?? copy.noFile)
  const looping = loop !== null
  const loopChoice = loop ?? loopCandidate
  const stage = video ? (
    <StageFrame aspect={aspect} filled={fullscreen.active}>
      {media}
      {waiting ? (
        <p className="absolute inset-0 grid place-items-center p-4 text-center text-neutral-300 text-sm">{waiting}</p>
      ) : null}
      {source.url ? (
        <button
          type="button"
          className="absolute inset-0 cursor-pointer outline-none"
          aria-label={playing ? copy.pause : copy.play}
          onClick={stageClick}
          data-testid="viewer-stage-toggle"
        />
      ) : null}
    </StageFrame>
  ) : (
    <div className="h-40 sm:h-48">
      {media}
      <Scrubber
        duration={total}
        time={time}
        marks={marks}
        fps={fps}
        tall
        onSeek={seekTo}
        onScrubStart={() => {
          element?.pause()
          setScrubbing(true)
        }}
      >
        {waveformUrl ? <Waveform url={waveformUrl} duration={total} /> : null}
        {waiting ? (
          <p className="absolute inset-0 grid place-items-center p-4 text-center text-muted-foreground text-sm">
            {waiting}
          </p>
        ) : null}
      </Scrubber>
    </div>
  )
  return (
    <FullscreenFrame fullscreen={video ? fullscreen : null} idle={idle} stage={stage}>
      {kind === 'video' ? (
        <Scrubber
          duration={total}
          time={time}
          marks={marks}
          fps={fps}
          tall={false}
          onSeek={seekTo}
          onScrubStart={() => {
            element?.pause()
            setScrubbing(true)
          }}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
        <div className={cn('flex items-center gap-0.5', ICON_SM_GHOST_AT_START)}>
          <Hint
            label={
              wholeFile ? copy.toStartHome : startOfHighlight === null ? copy.positionUnknown : copy.toPositionStart
            }
          >
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={wholeFile ? copy.toStart : copy.toThatStart}
              disabled={(!wholeFile && startOfHighlight === null) || !source.url}
              onClick={() => (wholeFile ? seekTo(0) : startOfHighlight !== null && seekTo(startOfHighlight))}
              data-testid="viewer-to-start"
            >
              <ChevronFirst />
            </Button>
          </Hint>
          <Hint label={copy.prevFrameHint}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.prevFrame}
              disabled={!source.url}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
          </Hint>
          <Hint label={playing ? copy.pauseHint : copy.playHint}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={playing ? copy.pause : copy.play}
              disabled={!source.url}
              onClick={toggle}
              data-testid="viewer-play"
            >
              {playing ? <Pause /> : <Play />}
            </Button>
          </Hint>
          <Hint label={copy.nextFrameHint}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.nextFrame}
              disabled={!source.url}
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
          </Hint>
        </div>
        <span className="min-w-0 text-xs text-muted-foreground tabular-nums" data-testid="viewer-time">
          {clockSeconds(time)}
          {total !== null ? ` / ${clockSeconds(total)}` : ''}
        </span>
        <div className="ms-auto flex flex-wrap items-center justify-end gap-1.5">
          {wholeFile ? null : (
            <Hint label={loopChoice ? null : copy.unknownRange}>
              <Toggle
                variant="outline"
                size="sm"
                pressed={looping}
                disabled={!loopChoice || !source.url}
                onPressedChange={(pressed) => onLoop(pressed ? loopChoice : null)}
                data-testid="viewer-loop"
              >
                <Repeat />
                {looping ? copy.stopLoop : copy.loop}
              </Toggle>
            </Hint>
          )}
          <div className="flex items-center gap-1">
            <Hint label={muted ? copy.unmute : copy.mute}>
              <Toggle
                size="sm"
                pressed={muted}
                onPressedChange={setMuted}
                aria-label={muted ? copy.unmute : copy.mute}
                data-testid="viewer-mute"
              >
                {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
              </Toggle>
            </Hint>
            <div className="w-20 px-1">
              <Slider
                min={0}
                max={1}
                step={0.05}
                value={volume}
                className="*:data-[slot=slider-control]:min-w-0"
                getAriaLabel={() => copy.volume}
                onValueChange={(next) => {
                  const value = Array.isArray(next) ? (next[0] ?? 0) : next
                  setVolume(value)
                  if (value > 0) setMuted(false)
                }}
                data-testid="viewer-volume"
              />
            </div>
          </div>
          {wholeFile ? null : (
            <OriginalToggle
              source={source}
              blurry={blurryInFullscreen(fullscreen.active, shownWidth, originalWidth)}
              onOriginal={onOriginal}
            />
          )}
          {video ? <FullscreenButton fullscreen={fullscreen} disabled={!source.url} /> : null}
        </div>
      </div>
      <SourceNote source={source} error={error} />
    </FullscreenFrame>
  )
}
